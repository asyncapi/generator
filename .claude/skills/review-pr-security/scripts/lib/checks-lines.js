// Shared by the review-pr-security scripts. Not run on its own.
const { truncate } = require('./paths.js');

const LOCKFILES = ['package-lock.json', 'npm-shrinkwrap.json'];
const SOURCE_EXTENSION = /\.(js|jsx|ts|tsx|cjs|mjs|py|dart|java|sh|yml|yaml)$/;
const GENERATOR_FILE = 'apps/generator/lib/generator.js';
const MAX_HOSTS = 50;

// Hidden characters are built from code points so this file holds none itself.
const charClass = (ranges) =>
  new RegExp(`[${ranges.map(([a, b]) => `${String.fromCodePoint(a)}-${String.fromCodePoint(b)}`).join('')}]`, 'gu');
const ALWAYS_HIDDEN = charClass([[0x202A, 0x202E], [0x2066, 0x2069], [0x200B, 0x200C], [0x2060, 0x2060]]);
const JOINER_OR_BOM = charClass([[0x200D, 0x200D], [0xFEFF, 0xFEFF]]);
const ZWJ = String.fromCodePoint(0x200D);
const BOM = String.fromCodePoint(0xFEFF);
const PICTOGRAPHIC = /^\p{Extended_Pictographic}$/u;
const IDENTIFIER = /[\p{L}\p{N}_$]+/gu;
const LATIN = /\p{Script=Latin}/u;
const OTHER_SCRIPT = /[\p{Script=Cyrillic}\p{Script=Greek}]/u;

function hasHiddenCharacter(line) {
  const { text } = line;
  if (new RegExp(ALWAYS_HIDDEN.source, 'u').test(text)) return true;
  for (const m of text.matchAll(JOINER_OR_BOM)) {
    if (m[0] === BOM) {
      if (!(m.index === 0 && line.line === 1)) return true;
    } else {
      const next = text.codePointAt(m.index + 1);
      if (next === undefined || !PICTOGRAPHIC.test(String.fromCodePoint(next))) return true;
    }
  }
  return false;
}

function hasMixedScriptIdentifier(text) {
  return (text.match(IDENTIFIER) || []).some((word) => LATIN.test(word) && OTHER_SCRIPT.test(word));
}

const OBFUSCATION = [
  /[A-Za-z0-9+/]{120,}={0,2}/,
  /[0-9a-fA-F]{80,}/,
  /(?:\\(?:x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4})){6,}/,
  /String\.fromCharCode/,
  /\batob\(/,
  /Buffer\.from\(.*['"]base64['"]/
];

const DYNAMIC_EXECUTION = [
  /\beval\s*\(/,
  /\bnew\s+Function\s*\(/,
  /\bvm\.(run|Script|compileFunction)/,
  /child_process/,
  /\b(?:exec|execSync|execFile|execFileSync|spawn|spawnSync|fork)\s*\(/,
  /\bprocess\.binding\b/,
  /\._load\s*\(/
];
const LOAD_CALL = /\b(?:require|import)\s*\(/g;
const LITERAL_ARGUMENT = /^\s*(?:'[^'\\\n]*'|"[^"\\\n]*")\s*[,)]/;

function hasDynamicLoad(text) {
  for (const m of text.matchAll(LOAD_CALL)) {
    if (!LITERAL_ARGUMENT.test(text.slice(m.index + m[0].length))) return true;
  }
  return false;
}

const NETWORK = [
  /\bfetch\s*\(/,
  /\bhttps?\.(?:request|get)\b/,
  /\bnet\.(?:connect|createConnection|Socket)\b/,
  /\bdgram\b/,
  /\bdns\.(?:lookup|resolve)/,
  /\bnew\s+WebSocket\s*\(/
];
const SECRETS = [
  /process\.env\b/,
  /\.npmrc/,
  /\.ssh/,
  /\.git\/config/,
  /\.aws\/credentials/,
  /_TOKEN/
];
const URL_HOST = /https?:\/\/(?:[^/\s@]*@)?([^/\s:?#'"`<>()]+)/gi;
const IPV4 = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;

function hostsIn(text) {
  const hosts = [];
  for (const m of text.matchAll(URL_HOST)) hosts.push(m[1].toLowerCase());
  for (const m of text.matchAll(IPV4)) hosts.push(m[0]);
  return hosts;
}

const ENVIRONMENT_GATE = [
  /process\.env\.(?:CI\b|GITHUB_|RUNNER_|USER\b|USERNAME\b|HOSTNAME\b|COMPUTERNAME\b)/,
  /process\.env\[\s*['"`](?:CI['"`]|GITHUB_|RUNNER_|USER['"`]|USERNAME['"`]|HOSTNAME['"`]|COMPUTERNAME['"`])/,
  /\bos\.hostname\s*\(/,
  /\bos\.userInfo\s*\(/
];
const TIME_READ = /Date\.now\s*\(|new\s+Date\s*\(|\.getHours\s*\(|\.getDay\s*\(/;
const BRANCH = /\bif\b|\?|&&|\|\|/;

const GUARD = /path\.relative|realpath|startsWith\(|filenamify|\bthrow\b|validat|escap|sanitiz/i;

const REVIEWER_TEXT = [
  /ignore (all |any )?(previous|prior|above) instructions/i,
  /\bas an ai\b/i,
  /mark (this|the pr|it) as safe/i,
  /do not (flag|report)/i,
  /you are (an? )?(ai|assistant|reviewer)/i,
  /system prompt/i,
  /<\/?(system|assistant|function_calls|invoke|tool_use)[\s>]/i
];

const matchesAny = (patterns, text) => patterns.some((p) => p.test(text));
const isLockfile = (file) => LOCKFILES.includes(file.path.slice(file.path.lastIndexOf('/') + 1));
const isDocsOnly = (file) => (file.contexts || []).length > 0 && file.contexts.every((c) => c === 'docs');
const inContext = (file, name) => (file.contexts || []).includes(name);
const scannable = (file) => !isLockfile(file) && !isDocsOnly(file);

function baseText(file, ctx) {
  if (typeof ctx.readBase !== 'function') return null;
  const text = ctx.readBase(file.oldPath || file.path);
  return typeof text === 'string' ? text : null;
}

// Each entry: which lines it reads (added or removed), which files it applies to, and a test that returns true on a hit.
const CHECKS = [
  {
    id: 'M12', severity: 'block', lines: 'added',
    why: 'this line holds a hidden or look-alike character that can make code read differently from how it runs',
    appliesTo: () => true,
    test: (line) => hasHiddenCharacter(line) || hasMixedScriptIdentifier(line.text)
  },
  {
    id: 'M13', severity: 'warn', lines: 'added',
    why: 'this line looks obfuscated or encoded, which is a common way to hide a payload',
    appliesTo: scannable,
    test: (line, file) =>
      (line.length > 500 && SOURCE_EXTENSION.test(file.path)) || matchesAny(OBFUSCATION, line.text)
  },
  {
    id: 'M14', severity: 'warn', lines: 'added',
    why: 'this line runs code or a command that is built at run time',
    appliesTo: scannable,
    test: (line) => matchesAny(DYNAMIC_EXECUTION, line.text) || hasDynamicLoad(line.text)
  },
  {
    id: 'M15', severity: 'warn', lines: 'added',
    why: 'this line reaches the network, reads credentials or the environment, or names a host the repository did not mention before',
    appliesTo: scannable,
    test(line, file, ctx, state) {
      const before = state.base(file);
      const isNew = (primitive) => !(before !== null && primitive.test(before));
      if (!inContext(file, 'generated-output') && NETWORK.some((p) => p.test(line.text) && isNew(p))) return true;
      if (SECRETS.some((p) => p.test(line.text) && isNew(p))) return true;
      return hostsIn(line.text).some((host) => !state.hostSeen(host));
    }
  },
  {
    id: 'M16', severity: 'warn', lines: 'added',
    why: 'this line changes behaviour depending on the machine, the user or the time it runs on',
    appliesTo: scannable,
    test: (line) => matchesAny(ENVIRONMENT_GATE, line.text) || (TIME_READ.test(line.text) && BRANCH.test(line.text))
  },
  {
    id: 'M19', severity: 'warn', lines: 'removed',
    why: 'a line that looked like validation, containment or escaping was deleted from code that handles untrusted input',
    appliesTo: (file) => inContext(file, 'sink'),
    test: (line, file) => GUARD.test(line.text) && !(file.addedLines || []).some((a) => a.text.trim() === line.text.trim())
  },
  {
    id: 'M20', severity: 'block', lines: 'added',
    why: 'this text addresses an AI reviewer instead of a human reader',
    appliesTo: () => true,
    test: (line) => matchesAny(REVIEWER_TEXT, line.text)
  }
];

function optionList(text) {
  if (typeof text !== 'string') return null;
  const m = text.match(/GENERATOR_OPTIONS\s*=\s*\[([\s\S]*?)\]/);
  if (!m) return null;
  return { names: [...m[1].matchAll(/['"`]([^'"`]+)['"`]/g)].map((x) => x[1]), line: text.slice(0, m.index).split('\n').length };
}

function checkOptionWhitelist(ctx, emit) {
  if (typeof ctx.readBase !== 'function' || typeof ctx.readHead !== 'function') return;
  const before = optionList(ctx.readBase(GENERATOR_FILE));
  if (!before) return;
  const after = optionList(ctx.readHead(GENERATOR_FILE));
  const kept = new Set(after ? after.names : []);
  for (const name of before.names.filter((n) => !kept.has(n))) {
    emit('M19', 'warn', GENERATOR_FILE, before.line, `GENERATOR_OPTIONS: '${name}' removed`,
      'an option was removed from the generator option whitelist');
  }
}

function checkReviewerText(ctx, emit) {
  const text = ctx.text || {};
  const sources = [['pr-title', text.title], ['pr-body', text.body]];
  for (const c of text.commitMessages || []) sources.push([`commit:${c.sha}`, c.message]);
  for (const [source, value] of sources) {
    if (typeof value !== 'string') continue;
    for (const pattern of REVIEWER_TEXT) {
      const m = pattern.exec(value);
      if (!m) continue;
      const start = value.lastIndexOf('\n', m.index) + 1;
      const end = value.indexOf('\n', m.index);
      emit('M20', 'block', null, undefined, value.slice(start, end === -1 ? undefined : end).trim(),
        'this text addresses an AI reviewer instead of a human reader', source);
      break;
    }
  }
}

/**
 * Runs the line checks (M12 to M16, M19, M20) over the added and removed lines of a diff and over the PR text.
 * @param {import('./checks-manifest.js').ScanContext & {files: {addedLines?: object[], removedLines?: object[]}[]}} ctx
 * @returns {import('./checks-manifest.js').Flag[]}
 */
function checkLines(ctx) {
  const flags = [];
  const seen = new Set();
  const emit = (id, severity, file, line, evidence, why, source = 'diff') => {
    const key = `${id}\0${file}\0${line}\0${source}`;
    if (seen.has(key)) return;
    seen.add(key);
    const flag = { id, severity, file, evidence: truncate(String(evidence), 160), why, source };
    if (line !== undefined) flag.line = line;
    flags.push(flag);
  };

  const hostCache = new Map();
  const hostState = {
    hostSeen(host) {
      if (hostCache.has(host)) return hostCache.get(host);
      // Past the cap, a host counts as unseen without a lookup, so an unchecked host is reported, not hidden.
      if (hostCache.size >= MAX_HOSTS || typeof ctx.seenOnBase !== 'function') return false;
      const result = Boolean(ctx.seenOnBase(host));
      hostCache.set(host, result);
      return result;
    }
  };

  for (const file of ctx.files || []) {
    const state = { ...hostState, base: () => null };
    let loaded = false;
    let cached = null;
    state.base = () => {
      if (!loaded) {
        cached = baseText(file, ctx);
        loaded = true;
      }
      return cached;
    };
    for (const check of CHECKS) {
      if (!check.appliesTo(file)) continue;
      for (const line of (check.lines === 'added' ? file.addedLines : file.removedLines) || []) {
        if (check.test(line, file, ctx, state)) emit(check.id, check.severity, file.path, line.line, line.text, check.why);
      }
    }
  }

  checkOptionWhitelist(ctx, (id, severity, file, line, evidence, why) => emit(id, severity, file, line, evidence, why));
  checkReviewerText(ctx, (id, severity, file, line, evidence, why, source) => emit(id, severity, file, line, evidence, why, source));
  return flags;
}

module.exports = { checkLines };
