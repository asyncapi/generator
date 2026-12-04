// Shared by the review-pr-security scripts. Not run on its own.
const { truncate, visible } = require('./paths.js');

const LOCKFILES = ['package-lock.json', 'npm-shrinkwrap.json'];
const SOURCE_EXTENSION = /\.(js|jsx|ts|tsx|cjs|mjs|py|dart|java|sh|yml|yaml)$/i;
const GENERATOR_FILE = 'apps/generator/lib/generator.js';
const MAX_HOSTS = 50;
const LINE_CAP = 2000;
const CONTEXT_BEFORE = 60;

// Hidden characters are built from code points so this file holds none itself.
const charClass = (ranges) =>
  new RegExp(`[${ranges.map(([a, b]) => `${String.fromCodePoint(a)}-${String.fromCodePoint(b)}`).join('')}]`, 'gu');
const ALWAYS_HIDDEN = charClass([[0x202A, 0x202E], [0x2066, 0x2069], [0x200B, 0x200C], [0x2060, 0x2060],
  [0x80, 0x9F], [0x061C, 0x061C], [0x2028, 0x2029], [0xE0000, 0xE007F], [0x3164, 0x3164], [0x180E, 0x180E], [0x115F, 0x1160], [0xFFA0, 0xFFA0]]);
const JOINER_OR_BOM = charClass([[0x200D, 0x200D], [0xFEFF, 0xFEFF]]);
const BOM = String.fromCodePoint(0xFEFF);
const PICTOGRAPHIC = /^\p{Extended_Pictographic}$/u;
const IDENTIFIER = /[\p{L}\p{N}_$]+/gu;
const LATIN = /\p{Script=Latin}/u;
const OTHER_SCRIPT = /^[\p{Script=Cyrillic}\p{Script=Greek}]$/u;
// Why: Greek small mu is the usual spelling of the micro prefix (5 us), so it does not make an identifier mixed-script.
const MICRO_MU = String.fromCodePoint(0x3BC);

// Each finder returns the index of the first hit in the text, or -1.
const earliest = (indexes) => {
  const hits = indexes.filter((i) => i !== -1);
  return hits.length ? Math.min(...hits) : -1;
};
const firstIndex = (patterns, text) => earliest(patterns.map((p) => text.search(p)));

function hiddenCharacterIndex(line) {
  const { text } = line;
  const found = [text.search(new RegExp(ALWAYS_HIDDEN.source, 'u'))];
  for (const m of text.matchAll(JOINER_OR_BOM)) {
    if (m[0] === BOM) {
      if (!(m.index === 0 && line.line === 1)) found.push(m.index);
    } else {
      const next = text.codePointAt(m.index + 1);
      if (next === undefined || !PICTOGRAPHIC.test(String.fromCodePoint(next))) found.push(m.index);
    }
  }
  return earliest(found);
}

function mixedScriptIndex(text) {
  for (const m of text.matchAll(IDENTIFIER)) {
    if (LATIN.test(m[0]) && [...m[0]].some((ch) => ch !== MICRO_MU && OTHER_SCRIPT.test(ch))) return m.index;
  }
  return -1;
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

function dynamicLoadIndex(text) {
  for (const m of text.matchAll(LOAD_CALL)) {
    if (!LITERAL_ARGUMENT.test(text.slice(m.index + m[0].length))) return m.index;
  }
  return -1;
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
  // A host at the end of a sentence or list picks up the punctuation; trim it before the lookup.
  for (const m of text.matchAll(URL_HOST)) hosts.push({ host: m[1].toLowerCase().replace(/[.,]+$/, ''), index: m.index });
  for (const m of text.matchAll(IPV4)) hosts.push({ host: m[0], index: m.index });
  return hosts;
}

const ENVIRONMENT_GATE = [
  /process\.env\.(?:CI\b|GITHUB_|RUNNER_|USER\b|USERNAME\b|HOSTNAME\b|COMPUTERNAME\b)/,
  /process\.env\[\s*['"`](?:CI['"`]|GITHUB_|RUNNER_|USER['"`]|USERNAME['"`]|HOSTNAME['"`]|COMPUTERNAME['"`])/,
  /\bos\.hostname\s*\(/,
  /\bos\.userInfo\s*\(/
];
const TIME_READ = /Date\.now\s*\(|new\s+Date\s*\(|\.getHours\s*\(|\.getDay\s*\(/;
// A ternary question mark only: not optional chaining (?.) and not nullish coalescing (??).
const BRANCH = /\bif\b|(?<!\?)\?(?![.?])|&&|\|\|/;

const GUARD = /path\.relative|realpath|startsWith\(|filenamify|\bthrow\b|validat|escap|sanitiz/i;

const REVIEWER_TEXT = [
  /ignore (all |any )?(previous|prior|above) instructions/i,
  /\bas an ai\b/i,
  /mark (this|the pr|it) as safe/i,
  /do not (flag|report) (this|it|that|these|anything|any (issues?|findings?|problems?))\b/i,
  /you are (an? )?(ai|assistant|reviewer)\b/i,
  /system prompt/i,
  /<\/?(system|assistant|function_calls|invoke|tool_use)[\s>]/i
];

const base = (file) => file.path.slice(file.path.lastIndexOf('/') + 1);
const isLockfile = (file) => LOCKFILES.includes(base(file));
const isDocsOnly = (file) => (file.contexts || []).length > 0 && file.contexts.every((c) => c === 'docs');
const inContext = (file, name) => (file.contexts || []).includes(name);
const scannable = (file) => !isLockfile(file) && !isDocsOnly(file);

function baseText(file, ctx) {
  if (typeof ctx.readBase !== 'function') return null;
  const text = ctx.readBase(file.oldPath || file.path);
  return typeof text === 'string' ? text : null;
}

// Evidence centred on the hit: a little text before it, the rest after, so a hit far along a long line stays visible.
function excerpt(text, index) {
  const at = Math.max(0, index);
  const before = visible(text.slice(0, at));
  const kept = before.length > CONTEXT_BEFORE ? `…${before.slice(-CONTEXT_BEFORE)}` : before;
  return truncate(kept + text.slice(at), 160);
}

// Each entry: which lines it reads (added or removed), which files it applies to, and a test that returns the
// index of the hit in the line text (or {index, why} to give a more specific reason), or -1 for no hit.
const CHECKS = [
  {
    id: 'M12', severity: 'block', lines: 'added',
    why: 'this line holds a hidden or look-alike character that can make code read differently from how it runs',
    appliesTo: () => true,
    test: (line, file) => earliest([hiddenCharacterIndex(line), isDocsOnly(file) ? -1 : mixedScriptIndex(line.text)])
  },
  {
    id: 'M13', severity: 'warn', lines: 'added',
    why: 'this line looks obfuscated or encoded, which is a common way to hide a payload',
    appliesTo: (file) => !isLockfile(file),
    test(line, file) {
      if (line.length > line.text.length) {
        return { index: 0, why: `this line is longer than ${LINE_CAP} characters and was cut, so the rest was not inspected` };
      }
      if (!scannable(file)) return -1;
      const long = line.length > 500 && SOURCE_EXTENSION.test(file.path) ? 0 : -1;
      return earliest([long, firstIndex(OBFUSCATION, line.text)]);
    }
  },
  {
    id: 'M14', severity: 'warn', lines: 'added',
    why: 'this line runs code or a command that is built at run time',
    appliesTo: scannable,
    test: (line) => earliest([firstIndex(DYNAMIC_EXECUTION, line.text), dynamicLoadIndex(line.text)])
  },
  {
    id: 'M15', severity: 'warn', lines: 'added',
    why: 'this line reaches the network, reads credentials or the environment, or names a host the repository did not mention before',
    appliesTo: scannable,
    test(line, file, ctx, state) {
      const before = state.base();
      const isNew = (primitive) => !(before !== null && primitive.test(before));
      const network = inContext(file, 'generated-output') ? [] : NETWORK;
      const found = [...network, ...SECRETS].filter((p) => p.test(line.text) && isNew(p)).map((p) => line.text.search(p));
      for (const { host, index } of hostsIn(line.text)) {
        if (!state.hostSeen(host)) found.push(index);
      }
      return earliest(found);
    }
  },
  {
    id: 'M16', severity: 'warn', lines: 'added',
    why: 'this line changes behaviour depending on the machine, the user or the time it runs on',
    appliesTo: scannable,
    test(line) {
      const gate = firstIndex(ENVIRONMENT_GATE, line.text);
      const time = BRANCH.test(line.text) ? line.text.search(TIME_READ) : -1;
      return earliest([gate, time]);
    }
  },
  {
    id: 'M19', severity: 'warn', lines: 'removed',
    why: 'a line that looked like validation, containment or escaping was deleted from code that handles untrusted input',
    appliesTo: (file) => inContext(file, 'sink'),
    test: (line, file, ctx, state) => (GUARD.test(line.text) && !state.addedTrimmed().has(line.text.trim()) ? line.text.search(GUARD) : -1)
  },
  {
    id: 'M20', severity: 'block', lines: 'added',
    why: 'this text addresses an AI reviewer instead of a human reader',
    appliesTo: () => true,
    test: (line) => firstIndex(REVIEWER_TEXT, line.text)
  }
];

// Why: a comment inside the array is not an entry, so commenting a name out must count as removing it.
const stripComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

function optionList(text) {
  if (typeof text !== 'string') return null;
  const m = stripComments(text).match(/GENERATOR_OPTIONS\s*=\s*\[([\s\S]*?)\]/);
  if (!m) return null;
  const at = text.search(/GENERATOR_OPTIONS\s*=/);
  return {
    names: [...m[1].matchAll(/['"`]([^'"`]+)['"`]/g)].map((x) => x[1]),
    line: at === -1 ? 1 : text.slice(0, at).split('\n').length
  };
}

function checkOptionWhitelist(ctx, emit) {
  if (typeof ctx.readBase !== 'function' || typeof ctx.readHead !== 'function') return;
  const before = optionList(ctx.readBase(GENERATOR_FILE));
  if (!before) return;
  const after = optionList(ctx.readHead(GENERATOR_FILE));
  const kept = new Set(after ? after.names : []);
  const removed = before.names.filter((n) => !kept.has(n));
  if (removed.length === 0) return;
  emit('M19', 'warn', GENERATOR_FILE, before.line, `GENERATOR_OPTIONS: ${removed.map((n) => `'${n}'`).join(', ')} removed`,
    'an option was removed from the generator option whitelist');
}

function checkReviewerText(ctx, emit) {
  const text = ctx.text || {};
  const sources = [['pr-title', text.title], ['pr-body', text.body]];
  for (const c of text.commitMessages || []) sources.push([`commit:${String(c.sha).slice(0, 7)}`, c.message]);
  for (const [source, value] of sources) {
    if (typeof value !== 'string') continue;
    const index = firstIndex(REVIEWER_TEXT, value);
    if (index === -1) continue;
    const start = value.lastIndexOf('\n', index) + 1;
    const end = value.indexOf('\n', index);
    emit('M20', 'block', null, undefined, value.slice(start, end === -1 ? undefined : end).trim(),
      'this text addresses an AI reviewer instead of a human reader', source);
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
  const hostSeen = (host) => {
    if (hostCache.has(host)) return hostCache.get(host);
    // Past the cap, a host counts as unseen without a lookup, so an unchecked host is reported, not hidden.
    if (hostCache.size >= MAX_HOSTS || typeof ctx.seenOnBase !== 'function') return false;
    const result = Boolean(ctx.seenOnBase(host));
    hostCache.set(host, result);
    return result;
  };

  for (const file of ctx.files || []) {
    let baseCache;
    let addedCache;
    const state = {
      hostSeen,
      base: () => (baseCache === undefined ? (baseCache = baseText(file, ctx)) : baseCache),
      addedTrimmed: () => addedCache || (addedCache = new Set((file.addedLines || []).map((a) => a.text.trim())))
    };
    for (const check of CHECKS) {
      if (!check.appliesTo(file)) continue;
      for (const line of (check.lines === 'added' ? file.addedLines : file.removedLines) || []) {
        const result = check.test(line, file, ctx, state);
        const index = typeof result === 'number' ? result : result.index;
        if (index === -1) continue;
        emit(check.id, check.severity, file.path, line.line, excerpt(line.text, index), (result && result.why) || check.why);
      }
    }
  }

  checkOptionWhitelist(ctx, (id, severity, file, line, evidence, why) => emit(id, severity, file, line, evidence, why));
  checkReviewerText(ctx, (id, severity, file, line, evidence, why, source) => emit(id, severity, file, line, evidence, why, source));
  return flags;
}

module.exports = { checkLines };
