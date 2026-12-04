// Shared by the review-pr-security scripts. Not run on its own.
const { truncate } = require('./paths.js');
const { loadRiskMap, classify } = require('./classify.js');

const LINK_MODES = ['120000', '160000'];
const EXECUTABLE = '100755';
const SCRIPT_EXTENSION = /\.(js|cjs|mjs|ts|sh|bat|cmd|ps1|py|exe)$/i;
const WORKFLOW_FILE = /^\.github\/(workflows|actions)\/.+\.ya?ml$/i;
const PRIVILEGED_TRIGGER = /\b(pull_request_target|workflow_run|issue_comment)\b/;
const PR_HEAD_REFERENCE = /github\.event\.(?:pull_request\.head|workflow_run\.head)|github\.event\.pull_request\.merge_commit_sha|github\.head_ref\b|refs\/pull\//;
const WRITE_ALL = /^\s*(-\s+)?["']?permissions["']?:\s*["']?write-all\b/;
const WRITE_SCOPE = /^\s*(-\s+)?["']?[\w-]+["']?:\s*["']?write["']?\s*(#.*)?$/;
const WRITE_INLINE = /\bpermissions["']?:\s*\{[^}]*:\s*["']?write\b/;
const UNTRUSTED_INPUTS = /\binputs\b/i;
// The github context is untrusted as a whole; only named members other than event and head_ref are safe to read.
const GITHUB_CONTEXT = /\bgithub\b(?!\s*\.\s*(?!event\b|head_ref\b)[A-Za-z_]\w*)/i;
const WHOLE_SECRETS = /\bsecrets\b(?!\s*[.[])/i;
const NAMED_SECRET = /\bsecrets\s*(?:\.\s*([A-Za-z_]\w*)|\[\s*''\s*\])/gi;
// Second reading, over text where quotes are not understood: a secrets word right after a quote is a string, not a use.
const PLAIN_WHOLE_SECRETS = /(?<!['"])\bsecrets\b(?!\s*[.[])/i;
const PLAIN_NAMED_SECRET = /(?<!['"])\bsecrets\s*(?:\.\s*([A-Za-z_]\w*)|\[\s*['"]([^'"]*)['"]\s*\])/gi;
const MAPPING_KEY = /^([ \t]*)((?:-[ \t]+)*)(?:"([^"]*)"|'([^']*)'|([A-Za-z0-9_.-]+))[ \t]*:(?:[ \t]+(.*)|[ \t]*)$/;
const BLOCK_HEADER = /^[|>][+\-0-9]*[ \t]*(#.*)?$/;
const FLOW_SINK_KEY = /[[{,]\s*["']?(?:run|script)["']?\s*:/i;
// The shapes a normally read line may take. A key is a plain or quoted name made of these characters only, so no
// escape, tag, anchor, alias, merge or explicit key can stand in for a run or script key.
const KEY_LINE = /^(?:[A-Za-z0-9_][A-Za-z0-9_.-]*|"[A-Za-z0-9_.-]*"|'[A-Za-z0-9_.-]*') *:(?: +(.*))?$/;
const LIST_MARKER = /^-(?: +|$)/;
const DOCUMENT_MARKER = /^(?:---|\.\.\.) *$/;
const SUSPECT_VALUE_START = '!&*?@`%,';
const BOM = String.fromCodePoint(0xfeff);
// Why: YAML breaks lines at a lone CR (and YAML 1.1 readers at NEL, LS and PS too); this reader splits only at LF.
const OTHER_LINE_BREAK = new RegExp(`\\r(?!\\n)|[${String.fromCodePoint(0x85, 0x2028, 0x2029)}]`);
const SECRETS_INHERIT = /^\s*(-\s+)?["']?secrets["']?:\s*["']?inherit\b/i;
const SCOPED_TITLE = /^(docs|test)(\(.+\))?!?:/i;
const SCOPE_CONTEXTS = ['install', 'ci', 'ships', 'agent'];
const TEMPLATE_LIST = 'apps/generator/lib/templates/BakedInTemplatesList.json';
const HOOKS_KEY = /^\s*"?hooks"?\s*:/;
const MAX_FILES = 100;
const MAX_LINES = 5000;

const base = (p) => p.slice(p.lastIndexOf('/') + 1);
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const readOr = (fn, p) => {
  const text = typeof fn === 'function' ? fn(p) : null;
  return typeof text === 'string' ? text : null;
};

// Every folder name above the file, so `docs/` matches at any depth.
const folders = (p) => p.split('/').slice(0, -1);

let riskMap;
// Whether a path was already an agent or editor file; used for a rename or copy into such a path.
function hadAgentContext(oldPath) {
  riskMap = riskMap || loadRiskMap();
  const { contexts } = classify({ path: oldPath, oldPath: null, oldMode: '100644', newMode: '100644' }, riskMap);
  return contexts.some((c) => c === 'agent' || c === 'editor-git');
}

function checkAgentAndModes(f, flag) {
  const link = LINK_MODES.includes(f.newMode);
  if (f.contexts.some((c) => c === 'agent' || c === 'editor-git') && !link) {
    if (f.status === 'A' || ((f.status === 'R' || f.status === 'C') && f.oldPath && !hadAgentContext(f.oldPath))) {
      flag('M10', 'block', f.path, `${f.path} (${f.status === 'A' ? 'added' : `${f.status === 'R' ? 'renamed' : 'copied'} from ${f.oldPath}`})`,
        'this agent or editor file did not exist on base, so it can change how an AI tool or editor treats the repository');
    } else {
      flag('M10', 'warn', f.path, `${f.path} (${f.status === 'D' ? 'deleted' : f.status === 'R' ? 'renamed' : 'changed'})`,
        'this agent or editor file changed, and it can change how an AI tool or editor treats the repository');
    }
  }
  if (link) {
    flag('M11', 'block', f.path, `mode ${f.oldMode} -> ${f.newMode}`,
      f.newMode === '120000' ? 'a symbolic link can point a read or write outside the repository' : 'a submodule pulls in code from another repository');
  } else if (f.newMode === EXECUTABLE && f.oldMode !== EXECUTABLE) {
    flag('M11', 'warn', f.path, `mode ${f.oldMode} -> ${f.newMode}`, 'this file gained the executable bit');
  }
}

function checkMisplaced(f, flag) {
  if (f.status === 'D') return;
  const dirs = folders(f.path);
  const fixtureLike = dirs.some((d) => d === '__fixtures__' || d === '__snapshots__');
  if (f.binary) {
    flag('M17', 'warn', f.path, `${f.path} (binary)`, 'a binary file cannot be read in a diff');
  } else if (SCRIPT_EXTENSION.test(f.path) && (dirs.includes('docs') || fixtureLike)) {
    flag('M17', 'warn', f.path, f.path, 'a script or program sits where only documentation or test data belongs');
  } else if (fixtureLike && f.newMode === EXECUTABLE) {
    flag('M17', 'warn', f.path, `${f.path} (mode ${f.newMode})`, 'an executable file sits where only test data belongs');
  }
}

const VALUE_START = ' \t:[{,-';

// Scans one line of YAML (expressions already blanked). Reports where a comment starts, whether a quoted scalar opens
// and does not close, and whether flow brackets fail to balance.
function scanLine(line) {
  let quote = null;
  let depth = 0;
  const result = { comment: -1, unclosed: false, unbalanced: false };
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    const before = i === 0 ? ' ' : line[i - 1];
    if (quote === "'") {
      if (c === "'") {
        if (line[i + 1] === "'") i++; else quote = null;
      }
    } else if (quote === '"') {
      if (c === '\\') i++; else if (c === '"') quote = null;
    } else if (c === '#' && /\s/.test(before)) {
      result.comment = i;
      break;
    } else if ((c === "'" || c === '"') && VALUE_START.includes(before)) {
      quote = c;
    } else if (c === '{' || c === '[') {
      depth++;
    } else if (c === '}' || c === ']') {
      if (--depth < 0) result.unbalanced = true;
    }
  }
  result.unclosed = quote !== null;
  if (depth !== 0) result.unbalanced = true;
  return result;
}

// Index just past the quoted scalar that opens at `start`, or -1 when it does not close on the line.
function quotedEnd(text, start) {
  const quote = text[start];
  for (let i = start + 1; i < text.length; i++) {
    if (quote === '"' && text[i] === '\\') i++;
    else if (text[i] === quote) {
      if (quote === "'" && text[i + 1] === "'") i++; else return i + 1;
    }
  }
  return -1;
}

// A flow collection that closes on its line, with nothing after it, and no tag, anchor, alias, explicit key or
// escaped quoted key at the start of any of its items.
function plainFlow(text) {
  let depth = 0;
  let tokenStart = true;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === ' ' || c === '\t') continue;
    if (depth === 0 && i > 0) return false;
    if (tokenStart && SUSPECT_VALUE_START.includes(c) && c !== ',') return false;
    if (c === '"' || c === "'") {
      const end = quotedEnd(text, i);
      if (end === -1) return false;
      if (c === '"' && text.slice(i, end).includes('\\') && /^[ \t]*:/.test(text.slice(end))) return false;
      i = end - 1;
      tokenStart = false;
    } else if (c === '{' || c === '[') {
      depth++;
      tokenStart = true;
    } else if (c === '}' || c === ']') {
      depth--;
      tokenStart = false;
    } else if (c === ',' || (c === ':' && /[ \t,\]}]/.test(text[i + 1] || ' '))) {
      tokenStart = true;
    } else {
      tokenStart = false;
    }
  }
  return depth === 0;
}

// Whether a value (the text after a key or a list marker) has a plain shape the reader can place.
function plainValue(value) {
  const v = value.replace(/^[ \t]+/, '').replace(/[ \t]+$/, '');
  if (v === '') return true;
  const c = v[0];
  if (SUSPECT_VALUE_START.includes(c) || /^[:-](?:[ \t]|$)/.test(v)) return false;
  if (c === '|' || c === '>') return BLOCK_HEADER.test(v);
  if (c === '"' || c === "'") return quotedEnd(v, 0) === v.length;
  if (c === '{' || c === '[') return plainFlow(v);
  return true;
}

// The allowlist for a line read as YAML (comment cut, expressions blanked): blank, a document marker, list markers
// and a key with a plain value, or list markers and a plain value. Any other line cannot be placed with certainty.
function plainLine(line) {
  if (line.trim() === '' || DOCUMENT_MARKER.test(line)) return true;
  let rest = line.replace(/^ +/, '');
  let markers = 0;
  for (let m = LIST_MARKER.exec(rest); m && rest !== ''; m = LIST_MARKER.exec(rest)) {
    rest = rest.slice(m[0].length);
    markers++;
  }
  if (rest === '') return markers > 0;
  const key = KEY_LINE.exec(rest);
  if (key) return plainValue(key[1] || '');
  // A list item that is not a key line must not hold a key either.
  return markers > 0 && plainValue(rest) && !/:(?:[ \t]|$)/.test(/^[{["']/.test(rest) ? '' : rest);
}

// Blanks every ${{ ... }} expression in a line, keeping its length, so quotes and hashes inside one are not read as YAML.
function withoutExpressions(line) {
  let out = line;
  for (const e of expressionsIn(line)) out = out.slice(0, e.start) + ' '.repeat(e.end - e.start) + out.slice(e.end);
  return out;
}

// Reads the head file once, top to bottom. Returns the 1-based numbers of every line that is part of a run: or script:
// value, and the segments in which expressions are read. A key that owns a value (a sink key, or any other key with a
// block scalar) owns every following blank line and every line indented deeper than the key; those lines are never
// read as YAML, and the key line with its body is one segment, read raw. Every other line is a segment of its own with
// its YAML comment removed. Anything the reader cannot place with certainty (a line break other than LF or CRLF, a
// normally read line outside the plainLine allowlist, a quoted scalar that does not close on its line, unbalanced flow
// brackets) makes the file ambiguous: one raw segment in which every line is a sink.
function readStructure(text) {
  const source = text.startsWith(BOM) ? text.slice(BOM.length) : text;
  const rows = source.split('\n').map((l) => l.replace(/\r$/, ''));
  const sink = new Set();
  const segments = [];
  let owner = null;
  let ambiguous = OTHER_LINE_BREAK.test(source);
  rows.forEach((line, index) => {
    const n = index + 1;
    const indent = line.length - line.trimStart().length;
    if (owner && (line.trim() === '' || indent > owner.keyColumn)) {
      owner.segment.lines.push(line);
      if (owner.isSink) sink.add(n);
      return;
    }
    owner = null;
    // Why: YAML forbids tabs in indentation, so a tab-indented line cannot be placed and is treated as a sink line.
    if (/^ *\t/.test(line)) {
      sink.add(n);
      segments.push({ first: n, lines: [line] });
      return;
    }
    const noExpressions = withoutExpressions(line);
    const scan = scanLine(noExpressions);
    const cut = scan.comment === -1 ? noExpressions : noExpressions.slice(0, scan.comment);
    if (scan.unclosed || scan.unbalanced || !plainLine(cut)) ambiguous = true;
    const stripped = scan.comment === -1 ? line : line.slice(0, scan.comment);
    const m = MAPPING_KEY.exec(cut);
    if (m) {
      const key = (m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : m[5]).toLowerCase();
      const keyColumn = m[1].length + m[2].length;
      const isSink = key === 'run' || key === 'script';
      if (isSink || BLOCK_HEADER.test((m[6] || '').trim())) {
        const segment = { first: n, lines: [line] };
        segments.push(segment);
        owner = { keyColumn, isSink, segment };
        if (isSink) sink.add(n);
        return;
      }
    }
    if (FLOW_SINK_KEY.test(noExpressions)) sink.add(n);
    if (stripped.trim() !== '') segments.push({ first: n, lines: [stripped] });
  });
  if (ambiguous) {
    rows.forEach((_, i) => sink.add(i + 1));
    return { sink, segments: [{ first: 1, lines: rows }], ambiguous };
  }
  return { sink, segments, ambiguous };
}

// Reads every dollar-brace-brace expression out of a text that may span several lines. A single-quoted string literal
// ends at the next quote that is not doubled; a closing pair of braces inside a literal does not end the expression.
// code is the body with each literal replaced by '', so a token inside a literal is never matched; literals holds
// their values.
function expressionsIn(text) {
  const found = [];
  let from = text.indexOf('${{');
  while (from !== -1) {
    let i = from + 3;
    let code = '';
    const literals = [];
    let end = text.length;
    while (i < text.length) {
      if (text[i] === "'") {
        let j = i + 1;
        let value = '';
        while (j < text.length && !(text[j] === "'" && text[j + 1] !== "'")) {
          if (text[j] === "'") j++;
          value += text[j];
          j++;
        }
        literals.push(value);
        code += "''";
        i = j + 1;
      } else if (text[i] === '}' && text[i + 1] === '}') {
        end = i + 2;
        break;
      } else {
        code += text[i++];
      }
    }
    found.push({ start: from, end: Math.min(end, text.length), code, literals });
    from = text.indexOf('${{', end);
  }
  return found;
}

// The second reading of an expression: from the opening to the next closing pair of braces, ignoring quotes
// (or to the end of the text). Used together with expressionsIn, so a quote trick cannot hide a token from both.
function plainExpressionsIn(text) {
  const found = [];
  let from = text.indexOf('${{');
  while (from !== -1) {
    const close = text.indexOf('}}', from + 3);
    const end = close === -1 ? text.length : close;
    found.push({ start: from, body: text.slice(from + 3, end), bodyStart: from + 3 });
    from = text.indexOf('${{', end);
  }
  return found;
}

// Replaces the inside of each closed single-quoted literal with spaces (newlines kept), so a token in a literal is not read.
function blankLiterals(body) {
  let out = '';
  let i = 0;
  while (i < body.length) {
    if (body[i] !== "'") {
      out += body[i++];
      continue;
    }
    let j = i + 1;
    while (j < body.length && !(body[j] === "'" && body[j + 1] !== "'")) j += body[j] === "'" ? 2 : 1;
    if (j >= body.length) {
      out += body.slice(i);
      break;
    }
    out += "'" + body.slice(i + 1, j).replace(/[^\n]/g, ' ') + "'";
    i = j + 1;
  }
  return out;
}

const isUntrusted = (code) => UNTRUSTED_INPUTS.test(code) || GITHUB_CONTEXT.test(code);
const untrustedOffsets = (code) =>
  [...code.matchAll(/\binputs\b/gi), ...code.matchAll(new RegExp(GITHUB_CONTEXT.source, 'gi'))].map((m) => m.index);

// Per line facts about a workflow text: lines in a run or script value, lines covered by an untrusted expression,
// and the secrets each line uses (a lower-case name, or '*' for every secret at once). Both readings of an
// expression count.
function analyze(text) {
  const { sink, segments } = readStructure(text);
  const untrusted = new Set();
  const secrets = new Map();
  const use = (n, name) => secrets.set(n, (secrets.get(n) || new Set()).add(name));
  for (const segment of segments) {
    const body = segment.lines.join('\n');
    const lineAt = (offset) => segment.first + (body.slice(0, offset).match(/\n/g) || []).length;
    for (const e of expressionsIn(body)) {
      const first = lineAt(e.start);
      const last = lineAt(Math.max(e.start, e.end - 1));
      if (isUntrusted(e.code)) for (let n = first; n <= last; n++) untrusted.add(n);
      for (const m of e.code.matchAll(NAMED_SECRET)) {
        // Why: code holds literals as '', so a bracketed name is found by counting the literals before it.
        const name = m[1] !== undefined ? m[1] : e.literals[(e.code.slice(0, m.index).match(/''/g) || []).length];
        if (name !== undefined) use(first, name.toLowerCase());
      }
      if (WHOLE_SECRETS.test(e.code.replace(NAMED_SECRET, ''))) use(first, '*');
    }
    for (const e of plainExpressionsIn(body)) {
      for (const offset of untrustedOffsets(blankLiterals(e.body))) untrusted.add(lineAt(e.bodyStart + offset));
      for (const m of e.body.matchAll(PLAIN_NAMED_SECRET)) {
        const name = m[1] !== undefined ? m[1] : m[2];
        if (name !== undefined) use(lineAt(e.start), name.toLowerCase());
      }
      if (PLAIN_WHOLE_SECRETS.test(e.body)) use(lineAt(e.start), '*');
    }
    segment.lines.forEach((line, i) => { if (SECRETS_INHERIT.test(line)) use(segment.first + i, '*'); });
  }
  return { sink, untrusted, secrets };
}

function workflowChecks(f, ctx, flag, wholeFile) {
  const head = readOr(ctx.readHead, f.path);
  const baseText = wholeFile ? null : readOr(ctx.readBase, f.oldPath || f.path);
  const headLines = head === null ? null : head.split('\n');
  const added = wholeFile ? (headLines || []).map((text, i) => ({ line: i + 1, text })) : (f.addedLines || []);
  const privileged = PRIVILEGED_TRIGGER.test(head === null ? added.map((a) => a.text).join('\n') : head);
  const baseSecrets = new Set();
  if (baseText !== null) for (const names of analyze(baseText).secrets.values()) for (const name of names) baseSecrets.add(name);
  const headFacts = head === null ? null : analyze(head);

  for (const line of added) {
    const text = line.text;
    // The head file gives the surrounding structure; when the added line does not match it, read the line alone.
    const known = headLines !== null && headLines[line.line - 1] !== undefined
      && headLines[line.line - 1].replace(/\r$/, '') === text.replace(/\r$/, '');
    const facts = known ? headFacts : analyze(text);
    const n = known ? line.line : 1;
    const reasons = [];
    if (PRIVILEGED_TRIGGER.test(text)) {
      reasons.push('a new trigger lets a workflow run with repository secrets on input from a pull request or an issue');
    }
    if (facts.sink.has(n) && facts.untrusted.has(n)) {
      reasons.push('text a pull request controls is placed straight into a shell command or script');
    }
    if (WRITE_ALL.test(text) || WRITE_SCOPE.test(text) || WRITE_INLINE.test(text)) {
      reasons.push('the workflow is granted write permission');
    }
    if ([...(facts.secrets.get(n) || [])].some((name) => !baseSecrets.has(name))) {
      reasons.push('the workflow uses a secret the file did not use before');
    }
    if (privileged && PR_HEAD_REFERENCE.test(text)) {
      reasons.push('a workflow with a privileged trigger reads the pull request head, which is code the author controls');
    }
    if (reasons.length) flag('M18', 'block', f.path, text.trim(), reasons[0], line.line);
  }
}

function parseList(text) {
  try {
    return { value: JSON.parse(text), valid: true };
  } catch {
    return { value: null, valid: false };
  }
}

function templateListChecks(f, ctx, flag) {
  const head = readOr(ctx.readHead, f.path);
  if (head === null) return;
  const parsed = parseList(head);
  if (!parsed.valid || !Array.isArray(parsed.value)) {
    flag('M22', 'warn', f.path, 'the template list is not a JSON array',
      'the template list cannot be read, so its entries could not be checked');
    return;
  }
  const baseText = readOr(ctx.readBase, f.oldPath || f.path);
  const before = baseText === null ? { valid: false } : parseList(baseText);
  const baseEntries = new Map();
  if (before.valid && Array.isArray(before.value)) {
    for (const e of before.value) if (isObject(e) && typeof e.name === 'string') baseEntries.set(e.name, e);
  }
  for (const entry of parsed.value) {
    if (!isObject(entry)) {
      flag('M22', 'warn', f.path, truncate(JSON.stringify(entry), 160), 'a template list entry is not an object');
      continue;
    }
    const before = typeof entry.name === 'string' ? baseEntries.get(entry.name) : undefined;
    if (has(entry, 'path') && !(before && has(before, 'path'))) {
      flag('M22', 'warn', f.path, `${entry.name}: path ${JSON.stringify(entry.path)}`,
        'a template list entry gained a path field that points the generator at another folder');
    }
    if (typeof ctx.headHas === 'function') {
      const part = (v) => (typeof v === 'string' ? v : '');
      const folder = `packages/templates/${part(entry.type)}s/${part(entry.protocol)}/${part(entry.target)}${entry.stack ? `/${part(entry.stack)}` : ''}`;
      if (!ctx.headHas(folder)) {
        flag('M22', 'warn', f.path, `${entry.name}: ${folder}`, 'a template list entry names a folder that does not exist in the pull request');
      }
    }
  }
}

/**
 * Runs the per-file and workflow checks (M10, M11, M17, M18, M21, M22, M23) over the changed files and the PR title.
 * @param {import('./checks-manifest.js').ScanContext} ctx
 * @returns {import('./checks-manifest.js').Flag[]}
 */
function checkFiles(ctx) {
  const flags = [];
  const files = ctx.files || [];
  const make = (source) => (id, severity, file, evidence, why, line) => {
    const flag = { id, severity, file, evidence: truncate(String(evidence), 160), why, source };
    if (line !== undefined) flag.line = line;
    flags.push(flag);
  };
  const flag = make('diff');

  for (const f of files) {
    checkAgentAndModes(f, flag);
    checkMisplaced(f, flag);
    if (WORKFLOW_FILE.test(f.path)) {
      // Why: a file renamed or copied into the workflow folder is in effect a new workflow, but its lines are not diff additions.
      const moved = (f.status === 'R' || f.status === 'C') && f.oldPath && !/^\.github\/workflows\//i.test(f.oldPath);
      workflowChecks(f, ctx, flag, Boolean(moved));
    }
    if (f.path === TEMPLATE_LIST) templateListChecks(f, ctx, flag);
    if (base(f.path) === '.ageneratorrc') {
      for (const line of f.addedLines || []) {
        if (HOOKS_KEY.test(line.text)) {
          flag('M22', 'warn', f.path, line.text.trim(), 'a template configuration gained hooks, which run code during generation', line.line);
        }
      }
    }
  }

  const title = ctx.text && ctx.text.title;
  if (typeof title === 'string' && SCOPED_TITLE.test(title.trim())) {
    for (const f of files) {
      if (f.contexts.some((c) => SCOPE_CONTEXTS.includes(c))) {
        make('pr-title')('M21', 'warn', f.path, title, 'the title says documentation or tests, but this file installs, builds, ships or steers tools');
      }
    }
  }

  const lines = files.reduce((n, f) => n + (f.added || 0) + (f.deleted || 0), 0);
  if (files.length > MAX_FILES || lines > MAX_LINES) {
    flag('M23', 'info', null, `${files.length} files, ${lines} changed lines`, 'the change is large, so the review of it will be partial');
  }
  return flags;
}

module.exports = { checkFiles, readStructure };
