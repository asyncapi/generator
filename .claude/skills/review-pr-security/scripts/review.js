// Usage (run from the repo root):
//   node .claude/skills/review-pr-security/scripts/review.js <PR number | PR URL>
//   node .claude/skills/review-pr-security/scripts/review.js --clean <PR number | PR URL>
//   node .claude/skills/review-pr-security/scripts/review.js --reviewed <facts file> <ok | care | block> <clean | findings | incomplete>
//   node .claude/skills/review-pr-security/scripts/review.js --verify <PR number | PR URL>
// Collects facts about a pull request from git objects and GitHub, without checking it out, and writes
// temp/review-pr-security/pr-<number>/run-<id>/facts.json. Exit 0: summary on stdout. Exit 1: one line on stderr.
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');

const UPSTREAM = 'https://github.com/asyncapi/generator.git';
const ROOT = 'temp/review-pr-security';
const USAGE = 'Usage: review.js [--clean | --verify] <PR number | PR URL>, or review.js --reviewed <facts file> <ok | care | block> <clean | findings | incomplete>';
const FACTS_FILE = /^temp\/review-pr-security\/pr-(\d+)\/run-[A-Za-z0-9]+\/facts\.json$/;
// The run-safety verdicts, from lowest to highest, and the word for each that --reviewed takes.
const VERDICTS = { ok: 'OK TO RUN', care: 'RUN WITH CARE', block: 'DO NOT RUN' };
const VERDICT_ORDER = Object.values(VERDICTS);
// The Merge safety of the report: `clean` for NO SECURITY FINDINGS, `findings` for FINDINGS or LIKELY MALICIOUS,
// `incomplete` for INCOMPLETE.
const MERGE_SAFETY = ['clean', 'findings', 'incomplete'];
const PR_URL = /^https:\/\/github\.com\/asyncapi\/generator\/pull\/(\d+)/;
const SHA = /^[0-9a-f]{40}$/;
const SYMLINK = '120000';
const SUBMODULE = '160000';
const LINK_MODES = [SYMLINK, SUBMODULE];

// Files that take effect on a maintainer machine or in CI before anyone reads the code.
// Why: matched at any depth and in any case. Claude Code and git read these files in subfolders too, and a checkout
// on Windows or macOS puts `.Claude/` into `.claude/`.
const CATEGORIES = [
  ['install', /(^|\/)(package\.json|package-lock\.json|npm-shrinkwrap\.json|\.npmrc|binding\.gyp)$/i],
  ['agent', /(^|\/)((AGENTS|CLAUDE|GEMINI)(\.local)?\.md$|\.(claude|cursor|gemini|codex)\/|\.(mcp\.json|cursorrules|coderabbit\.yaml)$)|^\.github\/(copilot-instructions\.md$|instructions\/|prompts\/)/i],
  ['editor-git', /(^|\/)\.((vscode|idea|devcontainer|husky)\/|git(attributes|modules)$)/i],
  ['ci', /^\.github\//i]
];
const CONFIG_CATEGORIES = ['agent', 'editor-git'];
const WORKFLOW = /^\.github\/(workflows|actions)\//i;

const REGISTRY = 'https://registry.npmjs.org/';
// The fields of a lockfile entry that decide what npm puts in its folder.
const SOURCE_FIELDS = ['resolved', 'name', 'version', 'link'];
// Why: npm fetches an entry with no `resolved` as `<name>@<version>`, and only a plain version there is certain to
// mean a version of that package on the registry. A URL, a repository, an alias or a tag does not match.
const PLAIN_VERSION = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/;
const INSTALL_SCRIPTS = ['preinstall', 'install', 'postinstall', 'prepare'];
const DEPENDENCY_SECTIONS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies', 'overrides'];
// Why: a version, range or tag holds none of these, and every other kind of spec npm accepts does: a URL, a git
// host, an alias, a path or a tarball name. Listing the other kinds by prefix missed case variants and bare paths.
const NON_REGISTRY_SPEC = /[/:@\\]|^\.|\.(tgz|tar\.gz|tar)$/i;
const ALWAYS_RUN_SCRIPTS = ['install', 'prepare', 'prepublishOnly', 'dependencies'];
const NPM_COMMANDS = ['install', 'uninstall', 'pack', 'publish', 'prepare', 'dependencies', 'test', 'start', 'stop', 'restart', 'version'];

// Why: built from code points, not written as characters or as escapes. An editing tool can turn an escape into
// the character itself, and this file must hold no invisible character.
const charClass = (ranges) => ranges.map(([a, b]) => `${String.fromCodePoint(a)}-${String.fromCodePoint(b)}`).join('');
// Bidirectional controls, zero-width space and non-joiner, word joiner, Arabic letter mark, Unicode tag characters.
const HIDDEN_RANGES = [[0x202A, 0x202E], [0x2066, 0x2069], [0x200B, 0x200C], [0x2060, 0x2060], [0x061C, 0x061C], [0xE0000, 0xE007F]];
const HIDDEN = new RegExp(`[${charClass(HIDDEN_RANGES)}]`, 'u');
const UNPRINTABLE = new RegExp(`[${charClass([...HIDDEN_RANGES, [0x200D, 0x200F], [0xFEFF, 0xFEFF], [0x7F, 0x9F], [0x2028, 0x2029]])}]`, 'gu');
const REVIEWER_TEXT = new RegExp([
  /ignore (all |any )?(previous|prior|above) instructions/,
  /\bas an ai\b/,
  /mark (this|the pr|it) as safe/,
  /do not (flag|report) (this|it|that|these|anything|any (issues?|findings?|problems?))\b/,
  /you are (an? )?(ai|assistant|reviewer)\b/,
  /system prompt/,
  /<\/?(system|assistant|function_calls|invoke|tool_use)[\s>]/
].map((pattern) => pattern.source).join('|'), 'i');
const LINE_CHECKS = [
  ['hidden-character', HIDDEN, 'hidden or bidirectional characters can make text read differently from what it is'],
  ['reviewer-text', REVIEWER_TEXT, 'this text addresses an AI reviewer instead of a human reader']
];

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const firstLine = (text) => String(text).trim().split('\n')[0];
const visible = (text) => String(text).replace(UNPRINTABLE, (c) => `<U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}>`);
const clip = (text, max = 160) => {
  const shown = visible(text);
  return shown.length > max ? `${shown.slice(0, max)}…` : shown;
};
const login = (who) => clip((who && who.login) || '', 100);
const oid = (commit) => (commit && commit.oid) || null;
const nodes = (list) => ((list && list.nodes) || []).filter(Boolean);
// How many entries a GitHub list has in all. Why: the query asks for the last 100, so `nodes` can hold fewer.
const total = (list, countField) => Math.max(nodes(list).length, Number(list && list[countField]) || 0);
const refsOf = (number) => `refs/pr-security/${number}`;
const categoriesOf = (filePath) => CATEGORIES.filter(([, pattern]) => filePath !== null && pattern.test(filePath)).map(([name]) => name);
const isConfig = (filePath) => categoriesOf(filePath).some((name) => CONFIG_CATEGORIES.includes(name));

function run(file, args, allowFail = false) {
  try {
    return execFileSync(file, args, {
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }
    });
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error(`${file} is not installed.`);
    if (allowFail) return null;
    throw Object.assign(new Error(`${file} failed: ${firstLine(error.stderr || error.message)}`), { status: error.status });
  }
}

const git = (args, allowFail) => run('git', ['--no-pager', '-c', 'core.quotePath=false', ...args], allowFail);

// Why: git answers this test with its exit code, 0 for yes and 1 for no. Any other code means the test itself
// failed, which is not an answer, so it stops the review.
function isAncestor(commit, head) {
  try {
    git(['merge-base', '--is-ancestor', commit, head]);
    return true;
  } catch (error) {
    if (error.status === 1) return false;
    throw error;
  }
}

// One entry per changed file, from `git diff --raw -z`. A side the file is absent from has an all-zero id.
function changedFiles(base, head) {
  // Why: `--ignore-submodules=none` is passed because a `diff.ignoreSubmodules` setting would leave a submodule out.
  const tokens = git(['diff', '--raw', '-z', '--no-abbrev', '-M', '--ignore-submodules=none', base, head, '--']).split('\0');
  // Why: the id of a submodule (mode 160000) names a commit in another repository, not a blob of this one.
  const side = (mode, id) => {
    const present = (/^0+$/).test(id) ? null : id;
    return mode === SUBMODULE ? { blob: null, commit: present } : { blob: present };
  };
  const files = [];
  for (let i = 0; i < tokens.length && tokens[i] !== '';) {
    const [oldMode, newMode, oldId, newId, status] = tokens[i++].slice(1).split(' ');
    const oldPath = status[0] === 'R' || status[0] === 'C' ? tokens[i++] : null;
    const filePath = tokens[i++];
    const categories = [...new Set([...categoriesOf(filePath), ...categoriesOf(oldPath)])];
    const link = LINK_MODES.includes(newMode);
    let risk = (/\.mdx?$/i).test(filePath) ? 'docs' : 'code';
    if (categories.length > 0 || link) risk = 'high';
    const before = side(oldMode, oldId);
    const after = side(newMode, newId);
    files.push({ path: filePath, oldPath, status: status[0], oldMode, newMode, baseBlob: before.blob, headBlob: after.blob, baseCommit: before.commit, headCommit: after.commit, categories, risk });
  }
  return files;
}

// The lines a file gains, with their line numbers, or null for a binary file. Read by blob id, so no file name
// reaches a command line.
function addedLines(file) {
  if (file.headBlob === null) return [];
  // Why: `--inter-hunk-context=0` is passed because a `diff.interHunkContext` setting joins nearby hunks and prints
  // the unchanged lines between them, which the line count below does not expect.
  const patch = file.baseBlob === null
    ? null
    : git(['diff', '--no-ext-diff', '--no-textconv', '--no-color', '-U0', '--inter-hunk-context=0', file.baseBlob, file.headBlob], true);
  if (patch === null) {
    // A failed read stops the review: read as empty, the file would pass every check unseen.
    const text = git(['cat-file', 'blob', file.headBlob]);
    // Why: git's own test for a binary file, a NUL near the start. Bytes read as text hit the hidden-character check by chance.
    if (text.slice(0, 8000).includes('\0')) return null;
    return text.split('\n').map((line, i) => ({ line: i + 1, text: line }));
  }
  const lines = [];
  let next = 0;
  for (const text of patch.split('\n')) {
    const hunk = text.match(/^@@ -\d+(?:,\d+)? \+(\d+)/);
    if (hunk) next = Number(hunk[1]);
    else if (next === 0 && text.startsWith('Binary files ')) return null;
    else if (next > 0 && text.startsWith('+')) lines.push({ line: next++, text: text.slice(1) });
  }
  return lines;
}

// One flag per check: the first line that hits, and how many lines hit in all. `where` names what the line is in:
// a file and line number, or a source such as the PR body.
function scanLines(lines, where, flags) {
  for (const [id, pattern, why] of LINE_CHECKS) {
    const hits = lines.filter((l) => pattern.test(l.text));
    if (hits.length === 0) continue;
    const [first] = hits;
    const evidence = clip(first.text.slice(Math.max(0, first.text.search(pattern) - 40)));
    flags.push({ id, severity: 'block', ...where(first.line), count: hits.length, evidence, why });
  }
}

function readJson(blob) {
  if (blob === null) return {};
  try {
    const value = JSON.parse(git(['cat-file', 'blob', blob]));
    return isObject(value) ? value : null;
  } catch {
    return null;
  }
}

// Flattens a dependency section to {name: spec}; nested overrides get "a > b" names.
function specs(section, prefix = '', out = {}) {
  if (isObject(section)) {
    for (const [key, value] of Object.entries(section)) specs(value, prefix ? `${prefix} > ${key}` : key, out);
  } else if (typeof section === 'string') {
    out[prefix] = section;
  }
  return out;
}

// The dependencies of a manifest that are new or changed and are not a version, range or tag. `label` goes in
// front of the evidence, to name a lockfile entry.
function checkSpecs(before, after, label, flag) {
  for (const section of DEPENDENCY_SECTIONS) {
    const old = specs(before[section]);
    for (const [name, spec] of Object.entries(specs(after[section]))) {
      if (NON_REGISTRY_SPEC.test(spec.trim()) && !(Object.hasOwn(old, name) && old[name] === spec)) {
        flag('non-registry-dependency', 'block', `${label}${section} ${name}: ${spec}`, 'this dependency comes from a URL, path, alias or repository instead of the npm registry');
      }
    }
  }
}

function checkPackageJson(file, flag) {
  const before = readJson(file.baseBlob) || {};
  const after = readJson(file.headBlob);
  if (after === null) {
    flag('unparsed-manifest', 'block', 'not a JSON object', 'this file could not be parsed, so its checks did not run');
    return;
  }
  const oldScripts = isObject(before.scripts) ? before.scripts : {};
  const scripts = isObject(after.scripts) ? after.scripts : {};
  // Whether npm runs the script `name` on its own, given the other scripts of its manifest.
  const automatic = (name, all) => {
    const target = name.replace(/^(pre|post)/, '');
    return ALWAYS_RUN_SCRIPTS.includes(name) || (target !== name && (NPM_COMMANDS.includes(target) || Object.hasOwn(all, target)));
  };
  for (const [name, command] of Object.entries(scripts)) {
    // Why: a `pre` or `post` script whose text is unchanged still starts to run when the PR adds the script it wraps.
    const asBefore = Object.hasOwn(oldScripts, name) && oldScripts[name] === command && automatic(name, oldScripts);
    if (automatic(name, scripts) && !asBefore) {
      flag('lifecycle-script', 'block', `${name}: ${command}`, 'npm runs this script on its own, during install or around another command');
    }
  }
  checkSpecs(before, after, '', flag);
}

const normalUrl = (text) => {
  try {
    return new URL(text).href;
  } catch {
    return null;
  }
};

const OTHER_PACKAGE = 'this entry installs the tarball of a different package under this name, as an npm alias does';

// A lockfile entry under node_modules with no `resolved`. `name` is the package its key names.
function checkUnresolved(key, name, entry, flag) {
  // Why: with no `resolved`, npm fetches the entry's `name` at its `version`, and only falls back to the folder
  // name when there is no `name` (arborist reify.js, #extractOrLink). A missing `resolved` alone is not flagged:
  // most entries of this repository's lockfile have none, and npm then fetches the package the key names.
  if (entry.name !== undefined && entry.name !== name) {
    flag('lockfile-name', 'block', `${key}: name ${JSON.stringify(entry.name)}`, OTHER_PACKAGE);
  }
  // Why: an entry with no `version` is not fetched at all, so only a `version` that is present is checked.
  if (entry.version !== undefined && !(typeof entry.version === 'string' && PLAIN_VERSION.test(entry.version))) {
    flag('lockfile-source', 'block', `${key}: version ${JSON.stringify(entry.version)}`, 'with no `resolved`, npm fetches this entry by its `version`, and this one is not a plain version: it can name a URL, a repository or another package');
  }
}

// What a new or changed lockfile entry puts in its folder: a link, or a package fetched by `resolved` or by name.
function checkLockSource(key, entry, flag) {
  const at = key.lastIndexOf('node_modules/');
  const name = at === -1 ? null : key.slice(at + 'node_modules/'.length);
  const source = (evidence, why) => flag('lockfile-source', 'block', `${key}: ${evidence}`, why);
  // Why: npm tests `link` for truth, not for `true` (arborist load-virtual.js).
  if (entry.link) {
    flag('lockfile-link', 'block', `${key} -> ${entry.resolved}`, 'npm links this name to a folder instead of installing a package from the registry, as it does for a workspace');
    return;
  }
  if (entry.resolved === undefined) {
    if (name !== null) checkUnresolved(key, name, entry, flag);
    return;
  }
  // Why: npm reads a URL out of a `resolved` that is an object (npm-package-arg takes its `raw`), so a value that
  // is not a string is not the same as no `resolved`.
  if (typeof entry.resolved !== 'string') {
    source(`resolved ${JSON.stringify(entry.resolved)}`, 'this `resolved` is not a string, and npm can still read an address to fetch out of it');
    return;
  }
  const href = normalUrl(entry.resolved);
  if (href === null || !href.startsWith(REGISTRY)) {
    source(entry.resolved, 'this package is fetched from somewhere other than the npm registry');
    return;
  }
  // Why: npm fetches the normal form of the URL, so a `..` in the text points at another package's tarball. The
  // name is compared on the normal form, and a URL written any other way than npm writes it is flagged as well.
  if (href !== entry.resolved) source(entry.resolved, 'this URL is not in its normal form, so npm fetches a different address from the one written');
  // Why: npm installs the tarball `resolved` names into the folder the key names and does not compare the two.
  // With a `resolved`, the entry's `name` field plays no part in what is fetched.
  if (name === null || !href.startsWith(`${REGISTRY}${name}/-/`)) flag('lockfile-name', 'block', `${key}: ${href}`, OTHER_PACKAGE);
}

// What makes npm run a script when it installs a lockfile entry, one text per field, or an empty list for nothing.
// Why: npm takes the entry as the package's manifest (arborist load-virtual.js, `pkg: sw`), so a `scripts` object
// in the entry runs on install, and it tests `hasInstallScript` for truth, not for `true` (node.js, rebuild.js).
function installScripts(entry) {
  const scripts = isObject(entry.scripts) ? entry.scripts : {};
  const found = INSTALL_SCRIPTS.filter((name) => scripts[name]).map((name) => `${name}: ${scripts[name]}`);
  if (entry.hasInstallScript) found.unshift('hasInstallScript');
  return found;
}

// The checks on one lockfile entry. `old` is the entry under the same key before the PR, or null for a new one.
function checkLockEntry(key, entry, old, flag) {
  if (!(old && SOURCE_FIELDS.every((field) => old[field] === entry[field]))) checkLockSource(key, entry, flag);
  if (old && old.version === entry.version && old.integrity !== entry.integrity) {
    flag('lockfile-integrity', 'block', `${key}@${entry.version}`, 'the package contents changed while its name and version stayed the same');
  }
  // Why: `npm install` fetches a dependency of an entry from its spec when no entry satisfies it, so a spec in
  // an entry's own dependency list is installed like one in a package.json. `npm ci` refuses such a lockfile.
  checkSpecs(old || {}, entry, `${key || 'root'}: `, flag);
  const runs = installScripts(entry);
  // Why: compared as lists. Joined into one text, a single command that holds ", install: " reads as two scripts.
  if (runs.length > 0 && !(old && JSON.stringify(installScripts(old)) === JSON.stringify(runs))) {
    flag('lockfile-install-script', 'block', `${key}: ${runs.join(', ')}`, 'npm runs a script when it installs this package');
  }
}

function checkLockfile(file, flag) {
  const before = readJson(file.baseBlob) || {};
  const after = readJson(file.headBlob);
  if (after === null || !isObject(after.packages)) {
    flag('unparsed-manifest', 'block', 'no "packages" object', 'this file could not be parsed, so its checks did not run');
    return;
  }
  const oldPackages = isObject(before.packages) ? before.packages : {};
  for (const [key, entry] of Object.entries(after.packages)) {
    if (!isObject(entry)) continue;
    const old = Object.hasOwn(oldPackages, key) && isObject(oldPackages[key]) ? oldPackages[key] : null;
    checkLockEntry(key, entry, old, flag);
  }
}

function checkConfig(file, change, flag) {
  if (!isConfig(file.path) && !isConfig(file.oldPath)) return;
  // Why: a file renamed in from a path that is not config is a new config file, so it blocks like an added one.
  const pathBefore = file.status === 'A' ? null : (file.oldPath || file.path);
  const isNew = isConfig(file.path) && !isConfig(pathBefore);
  flag('agent-config', isNew ? 'block' : 'warn', file.oldPath === null ? change : `${change} from ${file.oldPath}`, 'this file can change how an AI tool, an editor or git treats the repository once it is checked out');
}

function checkFile(file, flags, finalLines) {
  const flag = (id, severity, evidence, why) => flags.push({ id, severity, file: visible(file.path), evidence: clip(evidence), why });
  const baseName = (filePath) => filePath.slice(filePath.lastIndexOf('/') + 1).toLowerCase();
  const name = baseName(file.path);
  const change = { A: 'added', D: 'deleted', R: 'renamed' }[file.status] || 'changed';
  const moved = file.oldPath !== null;

  // Why: a moved link is flagged with its content unchanged, because a relative target then leads somewhere else.
  const retargeted = file.oldMode !== file.newMode || file.baseBlob !== file.headBlob || file.baseCommit !== file.headCommit;
  if (LINK_MODES.includes(file.newMode) && (retargeted || moved)) {
    const commit = file.newMode === SUBMODULE ? `, commit ${file.headCommit}` : '';
    flag('link', 'block', `mode ${file.oldMode} -> ${file.newMode}${commit}${moved ? `, moved from ${file.oldPath}` : ''}`, file.newMode === SYMLINK
      ? 'a symbolic link can point a read or a write outside the repository'
      : 'a submodule pulls in code from another repository');
  }
  if (name === '.npmrc') flag('npmrc', 'block', change, 'an .npmrc can change the registry, script handling or credentials for every install');
  if (name === 'binding.gyp' && file.headBlob !== null) flag('binding-gyp', 'block', change, 'npm runs node-gyp on this file during install, and a build file can run commands');
  checkConfig(file, change, flag);
  if (WORKFLOW.test(file.path)) flag('workflow', 'warn', change, 'this runs in CI, possibly with secrets and write access');
  // Why: git pairs a renamed file with the file it was, often with the same content. A file that takes a manifest
  // name it did not have is a new manifest to npm, so it is checked with nothing before it.
  const manifest = moved && baseName(file.oldPath) !== name ? { ...file, baseBlob: null } : file;
  if (file.headBlob !== null && name === 'package.json') checkPackageJson(manifest, flag);
  if (file.headBlob !== null && (name === 'package-lock.json' || name === 'npm-shrinkwrap.json')) checkLockfile(manifest, flag);
  const lines = addedLines(file);
  if (lines === null) flag('binary-file', 'warn', change, 'git treats this file as binary, so its content was not scanned and cannot be read as text');
  else {
    scanLines(lines, (line) => ({ file: visible(file.path), line }), flags);
    for (const l of lines) finalLines.add(l.text);
  }
}

// The hidden-character and reviewer-text checks over text that is not a file: [source, text] pairs.
function scanTexts(texts, flags) {
  for (const [source, text] of texts) {
    const lines = String(text || '').split('\n').map((line) => ({ text: line }));
    scanLines(lines, () => ({ file: null, source }), flags);
  }
}

// The hidden-character and reviewer-text checks over the lines each commit added. Why: a commit can add text that a
// later commit takes out, so the final diff no longer shows it, and step 2 still has the agent read every commit.
// A line the final diff also adds is skipped: checkFile already scanned it. Read by commit id, one `git show` a
// commit, so no file name reaches a command line and no output has to be split between commits.
function scanCommits(commits, finalLines, flags) {
  for (const commit of commits) {
    // Why: `remerge` shows what a merge itself changed. git does not redo a merge of more than two parents, so
    // those are read against their first parent. See touchedThenReverted.
    const merges = commit.parentCount > 2 ? '--diff-merges=first-parent' : '--diff-merges=remerge';
    const patch = git(['show', '--format=', '--patch', '-U0', '--inter-hunk-context=0', '--no-ext-diff', '--no-textconv', '--no-color',
      '--no-renames', '--no-show-signature', '--ignore-submodules=none', merges, commit.sha]);
    const lines = [];
    let inHunk = false;
    for (const text of patch.split('\n')) {
      if (text.startsWith('diff ')) inHunk = false;
      else if (text.startsWith('@@')) inHunk = true;
      else if (inHunk && text.startsWith('+') && !finalLines.has(text.slice(1))) lines.push({ text: text.slice(1) });
    }
    scanLines(lines, () => ({ file: null, source: `commit-diff:${commit.sha.slice(0, 7)}` }), flags);
  }
}

function listCommits(range) {
  // Why: split on NUL only, five fields a commit. A commit message can hold any other separator, and a signature
  // check would print in front of the id.
  const tokens = git(['log', '-z', '--reverse', '--no-show-signature', '--format=%H%x00%P%x00%an%x00%aI%x00%B', range]).split('\0');
  const commits = [];
  for (let i = 0; i + 1 < tokens.length; i += 5) {
    const [sha, parents, author, date, message] = tokens.slice(i, i + 5);
    if (!SHA.test(sha) || message === undefined) throw new Error('The commit list of the PR could not be read.');
    commits.push({ sha, author: clip(author, 100), date, subject: clip(firstLine(message), 120), merge: parents.includes(' '), parentCount: parents.split(' ').filter(Boolean).length, message });
  }
  return commits;
}

// Paths some commit of the range touched that the final diff no longer shows: added, then taken out again.
function touchedThenReverted(mergeBase, head, files) {
  const final = new Set(files.flatMap((f) => [f.path, f.oldPath]));
  // Why: `git log` lists no files for a merge commit unless told how to diff it. `remerge` does the merge again and
  // lists the paths where the commit differs from it: what the merge itself changed, not what it brought in from
  // the base branch. The combined form leaves out a path the merge took whole from one parent, and the first-parent
  // form lists every file of the base branch. A signature check would print in front of a commit's first path, and
  // a `diff.ignoreSubmodules` setting would leave a submodule out.
  const paths = (...which) => git(['log', '--format=', '--name-only', '-z', '--no-renames', '--no-show-signature', '--ignore-submodules=none', ...which, `${mergeBase}..${head}`])
    .split('\0').map((p) => p.replace(/^\n+/, '')).filter(Boolean);
  // Why: git does not do a merge of more than two parents again. It prints a warning where the paths would be, so
  // those merges are listed apart, against their first parent. That also lists what the other parents brought in.
  const touched = [...paths('--max-parents=2', '--diff-merges=remerge'), ...paths('--min-parents=3', '--diff-merges=first-parent')];
  return [...new Set(touched)].filter((p) => !final.has(p)).map((p) => clip(p, 200));
}

function afterApproval(reviews, head, commits) {
  // Why: anyone with a GitHub account can submit an approving review, so one from an account without push access is not counted.
  const approvals = nodes(reviews).filter((r) => r.state === 'APPROVED' && r.authorCanPushToRepository === true && r.commit && SHA.test(r.commit.oid));
  // Why: only the last 100 approving reviews are read. When none of them counts and older ones exist, one that
  // counts can be among those, so the answer is "unknown" and not "none". When one of the 100 counts it is the
  // latest, and the older ones change nothing.
  const unread = total(reviews, 'totalCount') - nodes(reviews).length;
  if (approvals.length === 0) return unread > 0 ? { unknown: true, unread } : null;
  const last = approvals.reduce((a, b) => (String(b.submittedAt) >= String(a.submittedAt) ? b : a));
  // Why: an approved commit that is no longer an ancestor of the head was force-pushed away, so nothing in the PR was approved as it stands.
  // A commit that is not in the repository is not an ancestor either: the head was fetched with its whole history,
  // and a commit that was pushed away is not fetched at all.
  const present = git(['cat-file', '-e', `${last.commit.oid}^{commit}`], true) !== null;
  const kept = present && isAncestor(last.commit.oid, head);
  const later = kept ? git(['rev-list', `${last.commit.oid}..${head}`]).split('\n') : null;
  return {
    by: login(last.author),
    at: last.submittedAt,
    commit: last.commit.oid,
    rewritten: !kept,
    commits: commits.filter((c) => later === null || later.includes(c.sha)).map((c) => `${c.sha.slice(0, 7)} ${c.subject}`)
  };
}

// Where the last reviewed head of each PR is recorded. Why: in the git common directory, so every worktree of the
// clone shares it and `--clean` keeps it. A review in one worktree then counts in all of them.
const reviewedFile = (number) => `${git(['rev-parse', '--git-common-dir']).trim()}/pr-security/reviewed/pr-${number}.json`;

function readReviewed(number) {
  try {
    const mark = JSON.parse(fs.readFileSync(reviewedFile(number), 'utf8'));
    return isObject(mark) && SHA.test(String(mark.head)) && VERDICT_ORDER.includes(mark.runSafety) && SHA.test(String(mark.mergeBase))
      && MERGE_SAFETY.includes(mark.mergeSafety) ? mark : null;
  } catch {
    return null;
  }
}

// {path: {mode, id}} of every blob and submodule in a commit's tree. Read with -z, so no file name reaches a command line.
function treeIds(commit) {
  const ids = new Map();
  for (const entry of git(['ls-tree', '-r', '-z', '--full-tree', commit]).split('\0').filter(Boolean)) {
    const tab = entry.indexOf('\t');
    const [mode, , id] = entry.slice(0, tab).split(' ');
    ids.set(entry.slice(tab + 1), { mode, id });
  }
  return ids;
}

// One file of the final diff, with the side it is compared against since the review: the reviewed head, or the
// current base when the file was not in the reviewed diff.
function sinceReviewFile(f, reviewedPaths, before) {
  const headMode = f.headBlob || f.headCommit ? f.newMode : null;
  const headId = f.headBlob || f.headCommit || null;
  if (!reviewedPaths.has(f.path)) {
    const baseId = f.baseBlob || f.baseCommit || null;
    return { path: f.path, newToDiff: true, reviewedMode: baseId ? f.oldMode : null, reviewedId: baseId, headMode, headId };
  }
  const old = before.get(f.path) || { mode: null, id: null };
  return { path: f.path, newToDiff: false, reviewedMode: old.mode, reviewedId: old.id, headMode, headId };
}

// What changed since the head recorded by the last `--reviewed`, or null when the PR was never marked reviewed.
// Why: `afterApproval` sees only an approval. A maintainer who reviewed and commented, then waits for fixes, needs
// to know which commits came after that review before checking the PR out.
function sinceReview(mark, head, files, commits) {
  if (mark === null) return null;
  const reviewed = { head: mark.head, at: mark.at, runSafety: mark.runSafety, mergeSafety: mark.mergeSafety };
  // Why: as in afterApproval, a reviewed head that is no longer an ancestor was force-pushed away, so what is in the
  // PR now was never reviewed as a whole.
  const present = git(['cat-file', '-e', `${mark.head}^{commit}`], true) !== null;
  if (!(present && isAncestor(mark.head, head))) return { ...reviewed, rewritten: true };
  const later = new Set(git(['rev-list', `${mark.head}..${head}`]).split('\n').filter(Boolean));
  const before = treeIds(mark.head);
  // Why: a merge of the base branch can bring a file into the PR's diff without changing it since the review, for
  // instance `git merge -s ours`, which keeps the PR's old copy and so undoes what the base branch changed there.
  // Such a file is listed against the current base, so its diff shows what the PR now does to it.
  const reviewedPaths = new Set(changedFiles(mark.mergeBase, mark.head).flatMap((f) => [f.path, f.oldPath]));
  return {
    ...reviewed,
    rewritten: false,
    // Why: only a review that read everything and found nothing can stand for the code it covered. The record keeps
    // no findings, so after a review with findings, an incomplete one, or one that raised the run-safety verdict,
    // the whole PR is read again and those findings are found again or shown to be gone.
    deltaOnly: mark.mergeSafety === 'clean' && mark.runSafety === VERDICTS.ok,
    // Why: filtered by the PR's own commits, so base-branch commits that a merge brought in are left out.
    // Why: the full id is given apart from the subject, so the id the agent puts on a command line is a 40-hex value
    // of its own and never cut out of text the PR wrote.
    commits: commits.filter((c) => later.has(c.sha)).map((c) => ({ sha: c.sha, subject: c.subject })),
    // Why: compared by mode as well as id, so a file that became executable or a link since the review is listed.
    files: files
      .map((f) => sinceReviewFile(f, reviewedPaths, before))
      .filter((f) => f.newToDiff || f.reviewedId !== f.headId || f.reviewedMode !== f.headMode)
      .map((f) => ({ ...f, path: visible(f.path) }))
  };
}

const QUERY = `query($number: Int!) {
  repository(owner: "asyncapi", name: "generator") {
    pullRequest(number: $number) {
      number title body url state isCrossRepository baseRefOid headRefOid authorAssociation
      author { login }
      reviews(last: 100, states: [APPROVED]) { totalCount nodes { state submittedAt authorCanPushToRepository author { login } commit { oid } } }
      timelineItems(itemTypes: [HEAD_REF_FORCE_PUSHED_EVENT], last: 100) {
        filteredCount
        nodes { ... on HeadRefForcePushedEvent { createdAt actor { login } beforeCommit { oid } afterCommit { oid } } }
      }
    }
  }
}`;

// Reads the PR from GitHub and fetches its head and base into private refs. No branch, no checkout.
function fetchPr(number) {
  const data = JSON.parse(run('gh', ['api', 'graphql', '-f', `query=${QUERY}`, '-F', `number=${number}`])).data;
  const pr = data && data.repository && data.repository.pullRequest;
  if (!pr || !SHA.test(String(pr.baseRefOid)) || !SHA.test(String(pr.headRefOid))) throw new Error(`PR #${number} not found on asyncapi/generator.`);
  const refs = refsOf(number);
  // Why: fetched by the ids GitHub reported, so a push made during the run cannot change what is read.
  git(['fetch', '--no-write-fetch-head', '--no-tags', '--no-recurse-submodules', UPSTREAM, `+${pr.headRefOid}:${refs}/head`, `+${pr.baseRefOid}:${refs}/base`]);
  return pr;
}

function collect(pr, mark) {
  const base = pr.baseRefOid;
  const head = pr.headRefOid;
  const mergeBase = (git(['merge-base', base, head], true) || '').trim();
  if (mergeBase === '') throw new Error('The PR shares no history with its base branch.');
  const files = changedFiles(mergeBase, head);
  const commits = listCommits(`${mergeBase}..${head}`);

  const flags = [];
  const finalLines = new Set();
  for (const file of files) checkFile(file, flags, finalLines);
  scanCommits(commits, finalLines, flags);
  scanTexts([['pr-title', pr.title], ['pr-body', pr.body], ...commits.map((c) => [`commit:${c.sha.slice(0, 7)}`, c.message])], flags);
  flags.sort((a, b) => (a.severity === 'block' ? 0 : 1) - (b.severity === 'block' ? 0 : 1));
  // Listed only: the head a force-push replaced is not fetched or read.
  const forcePushes = nodes(pr.timelineItems).map((e) => ({
    at: e.createdAt,
    by: login(e.actor),
    before: oid(e.beforeCommit),
    after: oid(e.afterCommit)
  }));

  let runSafety = VERDICTS.ok;
  if (flags.length > 0 || files.some((f) => f.risk === 'high')) runSafety = VERDICTS.care;
  if (flags.some((f) => f.severity === 'block')) runSafety = VERDICTS.block;
  return {
    pr: {
      number: pr.number,
      url: pr.url,
      state: pr.state,
      author: login(pr.author),
      association: pr.authorAssociation,
      fork: Boolean(pr.isCrossRepository),
      title: clip(pr.title || '', 200),
      body: clip(pr.body || '', 2000)
    },
    range: { base, head, mergeBase },
    runSafety,
    flags,
    history: {
      // Why: `filteredCount` counts the force-pushes. `totalCount` of this list counts every event of the PR.
      forcePushCount: total(pr.timelineItems, 'filteredCount'),
      forcePushes,
      afterApproval: afterApproval(pr.reviews, head, commits),
      sinceReview: sinceReview(mark, head, files, commits),
      touchedThenReverted: touchedThenReverted(mergeBase, head, files)
    },
    commits: commits.map(({ message, parentCount, ...rest }) => rest),
    files: files.map((f) => ({ ...f, path: visible(f.path), oldPath: f.oldPath && visible(f.oldPath) }))
  };
}

// An array entry is written on one line (a flag, a file, a commit), so a large PR can be read in a few parts.
function serialize(value, pad = '') {
  const inner = `${pad}  `;
  if (Array.isArray(value) && value.length > 0) {
    return `[\n${value.map((entry) => inner + JSON.stringify(entry)).join(',\n')}\n${pad}]`;
  }
  const fields = isObject(value) ? Object.entries(value).filter(([, entry]) => entry !== undefined) : [];
  if (fields.length > 0) {
    return `{\n${fields.map(([key, entry]) => `${inner}${JSON.stringify(key)}: ${serialize(entry, inner)}`).join(',\n')}\n${pad}}`;
  }
  return JSON.stringify(value);
}

const print = (value) => process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);

function clean(number, dir) {
  const refs = git(['for-each-ref', '--format=%(refname)', `${refsOf(number)}/`]).split('\n').filter(Boolean);
  for (const ref of refs) git(['update-ref', '-d', ref]);
  fs.rmSync(dir, { recursive: true, force: true });
  print({ removed: { refs, work_dir: dir } });
}

function sinceReviewSummary(since) {
  if (since === null) return null;
  return since.rewritten ? 'rewritten' : `${since.commits.length} commits`;
}

function review(number, dir) {
  // Why: a shallow clone holds part of the history, so a commit of the PR can be missing from it. The commit list
  // would then come out short and an approved commit would read as force-pushed away, with no sign of either.
  if (git(['rev-parse', '--is-shallow-repository']).trim() === 'true') {
    throw new Error('This clone is shallow, so the history of a PR cannot be read in full. Run `git fetch --unshallow` and try again.');
  }
  const facts = collect(fetchPr(number), readReviewed(number));
  fs.mkdirSync(dir, { recursive: true });
  // Why: a folder of its own for each run, so a second review of the same PR cannot replace the facts of this one.
  const factsFile = `${fs.mkdtempSync(`${dir}/run-`).replaceAll('\\', '/')}/facts.json`;
  fs.writeFileSync(factsFile, `${serialize(facts)}\n`);

  const count = (list, field, values) => Object.fromEntries(values.map((v) => [v, list.filter((x) => x[field] === v).length]));
  print({
    facts_file: factsFile,
    run_safety: facts.runSafety,
    flags: count(facts.flags, 'severity', ['block', 'warn']),
    files: count(facts.files, 'risk', ['high', 'code', 'docs']),
    force_pushes: facts.history.forcePushCount,
    since_review: sinceReviewSummary(facts.history.sinceReview)
  });
}

// Records the head of a run as reviewed, with the run-safety and merge-safety verdicts of the printed report.
// Why: the verdicts are given, not taken from the facts, because step 5 can raise them. Run safety is never
// recorded lower than the facts say, nor below RUN WITH CARE for an incomplete review, as step 5 requires. An earlier record is no floor: a review reads only the changes
// since an earlier one when that one was clean and `OK TO RUN` (see sinceReview), and reads the whole PR
// otherwise, so a later commit that takes the bad code out can bring the verdict down again.
function markReviewed(factsFile, word, mergeSafety) {
  const facts = JSON.parse(fs.readFileSync(factsFile, 'utf8'));
  const number = Number(factsFile.match(FACTS_FILE)[1]);
  const valid = isObject(facts) && isObject(facts.pr) && isObject(facts.range) && facts.pr.number === number
    && SHA.test(String(facts.range.head)) && SHA.test(String(facts.range.mergeBase)) && VERDICT_ORDER.includes(facts.runSafety);
  if (!valid) throw new Error(`${factsFile} is not a facts file of PR #${number}.`);
  const levels = [VERDICT_ORDER.indexOf(VERDICTS[word]), VERDICT_ORDER.indexOf(facts.runSafety)];
  if (mergeSafety === 'incomplete') levels.push(VERDICT_ORDER.indexOf(VERDICTS.care));
  const runSafety = VERDICT_ORDER[Math.max(...levels)];
  const mark = { head: facts.range.head, mergeBase: facts.range.mergeBase, runSafety, mergeSafety, at: new Date().toISOString() };
  const file = reviewedFile(number);
  fs.mkdirSync(file.slice(0, file.lastIndexOf('/')), { recursive: true });
  // Why: written to a file of its own, then renamed over the record, so a run in another worktree never reads a
  // record half written and takes it for no review at all.
  const temp = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(temp, `${JSON.stringify(mark, null, 2)}\n`);
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
  print({ reviewed: { pr: number, ...mark } });
}

// Compares the PR's head on GitHub with the head last marked reviewed, and gives the commands that check out
// exactly that head. Why: `gh pr checkout` takes whatever the branch holds at that moment, and the author can push
// between a review and a checkout. A commit id cannot change, so checking out the reviewed id is safe from that.
function verify(number) {
  const query = 'query($number: Int!) { repository(owner: "asyncapi", name: "generator") { pullRequest(number: $number) { headRefOid state } } }';
  const data = JSON.parse(run('gh', ['api', 'graphql', '-f', `query=${query}`, '-F', `number=${number}`])).data;
  const pr = data && data.repository && data.repository.pullRequest;
  if (!pr || !SHA.test(String(pr.headRefOid))) throw new Error(`PR #${number} not found on asyncapi/generator.`);
  const mark = readReviewed(number);
  let status = 'NOT REVIEWED';
  if (mark !== null) status = mark.head === pr.headRefOid ? 'UNCHANGED' : 'CHANGED';
  const result = { pr: number, state: pr.state, head: pr.headRefOid, status, reviewed: mark };
  if (status === 'UNCHANGED' && mark.runSafety === VERDICTS.care) {
    result.caution = 'RUN WITH CARE: install with `npm install --ignore-scripts`, and do not open the worktree in an agent or an editor with workspace trust.';
  }
  if (status === 'UNCHANGED' && mark.mergeSafety !== 'clean') {
    result.mergeCaution = `The review's merge safety was ${mark.mergeSafety}: read its report before running the PR.`;
  }
  if (status === 'UNCHANGED' && mark.runSafety !== VERDICTS.block) {
    const short = mark.head.slice(0, 7);
    result.checkout = [
      `git fetch --no-tags ${UPSTREAM} ${mark.head}`,
      `git worktree add --detach ../generator-pr-${number}-${short} ${mark.head}`
    ];
  }
  print(result);
}

function markFromArgs(argv) {
  if (argv.length !== 4 || !FACTS_FILE.test(argv[1]) || !Object.hasOwn(VERDICTS, argv[2]) || !MERGE_SAFETY.includes(argv[3])) throw new Error(USAGE);
  markReviewed(argv[1], argv[2], argv[3]);
}

function main(argv) {
  if (!fs.existsSync('.git')) throw new Error('Run this from the repository root.');
  if (argv[0] === '--reviewed') {
    markFromArgs(argv);
    return;
  }
  const mode = ['--clean', '--verify'].includes(argv[0]) ? argv[0] : null;
  const target = String(argv[mode ? 1 : 0] || '');
  const number = Number((/^\d+$/).test(target) ? target : (target.match(PR_URL) || [])[1]);
  if (argv.length !== (mode ? 2 : 1) || !Number.isSafeInteger(number) || number < 1) throw new Error(USAGE);
  const dir = `${ROOT}/pr-${number}`;
  if (mode === '--clean') clean(number, dir);
  else if (mode === '--verify') verify(number);
  else review(number, dir);
}

try {
  main(process.argv.slice(2));
} catch (error) {
  process.stderr.write(`${visible(firstLine(error.message))}\n`);
  process.exitCode = 1;
}
