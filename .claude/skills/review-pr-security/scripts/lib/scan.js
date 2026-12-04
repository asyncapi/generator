// Shared by the review-pr-security scripts. Not run on its own.
const { classify } = require('./classify.js');
const { checkManifests } = require('./checks-manifest.js');
const { checkLines } = require('./checks-lines.js');
const { checkFiles } = require('./checks-files.js');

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

const idNumber = (id) => Number(String(id).replace(/\D/g, ''));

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
  const flags = [...checkManifests(ctx), ...checkLines(ctx), ...checkFiles(ctx)].sort(compareFlags);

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

module.exports = { scanRange, flagKey };
