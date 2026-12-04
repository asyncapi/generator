// Shared by the review-pr-security scripts. Not run on its own.
const { truncate } = require('./paths.js');

const LINK_MODES = ['120000', '160000'];
const EXECUTABLE = '100755';
const SCRIPT_EXTENSION = /\.(js|cjs|mjs|ts|sh|bat|cmd|ps1|py|exe)$/i;
const WORKFLOW_FILE = /^\.github\/(workflows|actions)\/.+\.ya?ml$/i;
const PRIVILEGED_TRIGGER = /\b(pull_request_target|workflow_run|issue_comment)\b/;
const UNTRUSTED_EXPRESSION = /\$\{\{[^}]*?\b(github\.event\.|github\.head_ref|inputs\.)/;
const PR_HEAD_REFERENCE = /github\.event\.(pull_request|workflow_run)\.head|refs\/pull\//;
const WRITE_ALL = /^\s*(-\s+)?permissions:\s*write-all\b/;
const WRITE_SCOPE = /^\s*(-\s+)?[\w-]+:\s*write\s*(#.*)?$/;
const WRITE_INLINE = /\bpermissions:\s*\{[^}]*:\s*write\b/;
const SECRET_REFERENCE = /\bsecrets(?:\.([A-Za-z_]\w*)|\[\s*['"]([^'"]+)['"]\s*\])/g;
const RUN_LINE = /^\s*(-\s+)?run:/;
const SCOPED_TITLE = /^(docs|test)(\(.+\))?!?:/i;
const SCOPE_CONTEXTS = ['install', 'ci', 'ships', 'agent'];
const TEMPLATE_LIST = 'apps/generator/lib/templates/BakedInTemplatesList.json';
const HOOKS_KEY = /^\s*"?hooks"?\s*:/;
const MAX_FILES = 100;
const MAX_LINES = 5000;

const base = (p) => p.slice(p.lastIndexOf('/') + 1);
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const indentOf = (text) => text.length - text.trimStart().length;
const readOr = (fn, p) => {
  const text = typeof fn === 'function' ? fn(p) : null;
  return typeof text === 'string' ? text : null;
};

// Every folder name above the file, so `docs/` matches at any depth.
const folders = (p) => p.split('/').slice(0, -1);

function checkAgentAndModes(f, flag) {
  const link = LINK_MODES.includes(f.newMode);
  if (f.contexts.some((c) => c === 'agent' || c === 'editor-git') && !link) {
    if (f.status === 'A') {
      flag('M10', 'block', f.path, `${f.path} (added)`,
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

function insideRun(headLines, lineNumber) {
  let cursor = lineNumber - 1;
  let indent = indentOf(headLines[cursor]);
  // Why: a nested line inside a shell script has an earlier script line with smaller indentation, so climb until the run: key is reached.
  while (indent > 0 && cursor > 0) {
    let up = cursor - 1;
    while (up >= 0 && (headLines[up].trim() === '' || indentOf(headLines[up]) >= indent)) up--;
    if (up < 0) return false;
    if (RUN_LINE.test(headLines[up])) return true;
    cursor = up;
    indent = indentOf(headLines[up]);
  }
  return false;
}

function secretNames(text) {
  const names = new Set();
  for (const m of text.matchAll(SECRET_REFERENCE)) names.add((m[1] || m[2]).toLowerCase());
  return names;
}

function workflowChecks(f, ctx, flag) {
  const head = readOr(ctx.readHead, f.path);
  const baseText = readOr(ctx.readBase, f.oldPath || f.path);
  const added = f.addedLines || [];
  const headLines = head === null ? null : head.split('\n');
  const privileged = PRIVILEGED_TRIGGER.test(head === null ? added.map((a) => a.text).join('\n') : head);
  const baseSecrets = secretNames(baseText || '');

  for (const line of added) {
    const text = line.text;
    const reasons = [];
    if (PRIVILEGED_TRIGGER.test(text)) {
      reasons.push('a new trigger lets a workflow run with repository secrets on input from a pull request or an issue');
    }
    if (UNTRUSTED_EXPRESSION.test(text)) {
      const known = headLines !== null && headLines[line.line - 1] !== undefined
        && headLines[line.line - 1].replace(/\r$/, '') === text.replace(/\r$/, '');
      if (RUN_LINE.test(text) || (known && insideRun(headLines, line.line))) {
        reasons.push('text a pull request controls is placed straight into a shell command');
      }
    }
    if (WRITE_ALL.test(text) || WRITE_SCOPE.test(text) || WRITE_INLINE.test(text)) {
      reasons.push('the workflow is granted write permission');
    }
    if ([...secretNames(text)].some((name) => !baseSecrets.has(name))) {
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
    if (WORKFLOW_FILE.test(f.path)) workflowChecks(f, ctx, flag);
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
  if (typeof title === 'string' && SCOPED_TITLE.test(title)) {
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

module.exports = { checkFiles };
