// Shared by the review-pr-security scripts. Not run on its own.
const fs = require('node:fs');
const path = require('node:path');

const RANK = { LOW: 0, MEDIUM: 1, HIGH: 2 };
const LINK_MODES = ['120000', '160000'];

function loadRiskMap() {
  return JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'risk-map.json'), 'utf8'));
}

// Anchored at the repository root. `**/` is zero or more folders, a trailing `**` is everything
// below, `*` stays inside one segment, `{a,b}` is alternation, dotfiles match like any other name.
function globToRegExp(pattern) {
  let out = '';
  let inBraces = false;
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '*' && pattern[i + 1] === '*') {
      if (pattern[i + 2] === '/') {
        out += '(?:.*/)?';
        i += 2;
      } else {
        out += '.*';
        i += 1;
      }
    } else if (c === '*') {
      out += '[^/]*';
    } else if (c === '{' && !inBraces) {
      inBraces = true;
      out += '(?:';
    } else if (c === '}' && inBraces) {
      inBraces = false;
      out += ')';
    } else if (c === ',' && inBraces) {
      out += '|';
    } else {
      const backslash = String.fromCharCode(92);
      out += (c === backslash || '.+?^$()|[]{}'.includes(c)) ? backslash + c : c;
    }
  }
  return new RegExp(`^${out}$`);
}

function matches(context, filePath) {
  const hit = (list) => list.some((p) => globToRegExp(p).test(filePath));
  return hit(context.patterns) && !hit(context.except || []);
}

function classify(file, riskMap) {
  const paths = [file.path, file.oldPath].filter(Boolean);
  const contexts = riskMap.contexts.filter((c) => paths.some((p) => matches(c, p))).map((c) => c.name);
  if (LINK_MODES.includes(file.oldMode) || LINK_MODES.includes(file.newMode)) {
    if (!contexts.includes('editor-git')) contexts.push('editor-git');
  }
  const tiers = contexts.map((name) => riskMap.contexts.find((c) => c.name === name).tier);
  if (!riskMap.contexts.some((c) => paths.some((p) => matches(c, p)))) {
    contexts.push('unknown');
    tiers.push(riskMap.unknownTier);
  }
  const tier = tiers.reduce((a, b) => (RANK[b] > RANK[a] ? b : a), 'LOW');
  return { contexts, tier };
}

module.exports = { loadRiskMap, globToRegExp, classify };
