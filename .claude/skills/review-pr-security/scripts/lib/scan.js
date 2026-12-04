// Shared by the review-pr-security scripts. Not run on its own.
const { classify } = require('./classify.js');
const { checkManifests } = require('./checks-manifest.js');
const { checkLines } = require('./checks-lines.js');
const { checkFiles } = require('./checks-files.js');
const { truncate } = require('./paths.js');

const SEVERITY_RANK = { block: 0, warn: 1, info: 2 };
const RAISED_TIER = { block: 'HIGH', warn: 'MEDIUM' };
const EMPTY_TEXT = { title: null, body: null, commitMessages: [] };

/**
 * @param {{id: string, file: (string|null), evidence: string}} flag
 * @returns {string} Identity of a flag across scans.
 */
function flagKey(flag) {
  return `${flag.id}|${flag.file}|${flag.evidence}`;
}

// Flags whose evidence names a file status ("(added)", "(changed)") or a count rather than the content.
const STATUS_ONLY = ['M0', 'M7', 'M9', 'M10', 'M21', 'M23'];
// M8 on an .npmignore carries a status word; M8 on a package.json field carries the field's values, which is content.
const statusOnly = (flag) => STATUS_ONLY.includes(flag.id) || (flag.id === 'M8' && String(flag.evidence).startsWith('.npmignore '));

/**
 * Identity of a flag when a per-commit or force-push scan is compared with the final scan: a status-only flag
 * on the same file is the same finding whatever status word its evidence carries.
 * @param {{id: string, file: (string|null), evidence: string}} flag
 * @returns {string}
 */
function historyKey(flag) {
  return statusOnly(flag) ?`${flag.id}|${flag.file}` : flagKey(flag);
}

const idNumber =(id) => Number(String(id).replace(/\D/g, ''));

function compareFlags(a, b) {
  if (a.severity !== b.severity) return SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
  if (idNumber(a.id) !== idNumber(b.id)) return idNumber(a.id) - idNumber(b.id);
  if (a.file !== b.file) {
    if (a.file === null) return -1;
    if (b.file === null) return 1;
    return a.file < b.file ? -1 : 1;
  }
  return (a.line === undefined ? -1 : a.line) - (b.line === undefined ? -1 : b.line);
}

/**
 * Runs each check module on its own, so one that throws costs only its own results.
 * @param {object} ctx
 * @param {[string, function][]} modules Name and function pairs.
 * @returns {import('./checks-manifest.js').Flag[]}
 */
function runChecks(ctx, modules) {
  const flags = [];
  for (const [name, fn] of modules) {
    try {
      flags.push(...fn(ctx));
    } catch (error) {
      flags.push({
        id: 'M0',
        severity: 'block',
        file: null,
        evidence: truncate(String(error && error.message).split('\n')[0], 160),
        why: `The ${name} checks failed to run, so their results are missing.`,
        source: 'diff'
      });
    }
  }
  return flags;
}

/**
 * Classifies every file changed between two commits and runs all checks over them.
 * @param {object} git Git runner from createGit.
 * @param {string} baseSha
 * @param {string} headSha
 * @param {object} riskMap
 * @param {{title: (string|null), body: (string|null), commitMessages: object[]}} [text] PR text.
 * @returns {{files: object[], flags: import('./checks-manifest.js').Flag[]}}
 */
function scanRange(git, baseSha, headSha, riskMap, text = EMPTY_TEXT) {
  const files = git.diffRange(baseSha, headSha).map((f) => ({ ...f, ...classify(f, riskMap) }));
  const ctx = {
    files,
    readBase: (p) => git.show(baseSha, p),
    readHead: (p) => git.show(headSha, p),
    headHas: (p) => git.has(headSha, p),
    // git grep -q exits 1 when nothing matches, which allowFail turns into null.
    seenOnBase: (needle) => git.run(['grep', '-q', '-F', '-e', needle, baseSha, '--'], { allowFail: true }) !== null,
    text
  };
  const flags = runChecks(ctx, [['manifest', checkManifests], ['line', checkLines], ['file', checkFiles]]).sort(compareFlags);

  const raised = new Map();
  for (const flag of flags) {
    const tier = RAISED_TIER[flag.severity];
    if (flag.file !== null && tier && raised.get(flag.file) !== 'HIGH') raised.set(flag.file, tier);
  }
  return {
    files: files.map((f) => (f.tier === 'LOW' && raised.has(f.path) ? { ...f, tier: raised.get(f.path) } : f)),
    flags
  };
}

module.exports = { scanRange, flagKey, historyKey, runChecks };
