// Shared by the review-pr-security scripts. Not run on its own.
const { truncate } = require('./paths.js');

/**
 * @typedef {object} Flag
 * @property {string} id Check id, for example "M3".
 * @property {'block'|'warn'|'info'} severity
 * @property {string} file Path in the PR tree.
 * @property {number} [line] Omitted for manifest flags.
 * @property {string} evidence Short quoted snippet, already truncated and made visible.
 * @property {string} why One plain sentence for a maintainer.
 * @property {string} source 'diff', 'pr-title', 'pr-body', 'commit:<sha7>' (the first 7 characters) or 'force-push:<k>'.
 */

/**
 * @typedef {object} ScanContext
 * @property {object[]} files ClassifiedFile entries (path, oldPath, status, oldMode, newMode, contexts, tier).
 * @property {(path: string) => (string|null)} readBase File text on the base side, or null when absent.
 * @property {(path: string) => (string|null)} readHead File text on the head side, or null when absent.
 * @property {(path: string) => boolean} headHas Whether the path exists in the head tree.
 * @property {(text: string) => boolean} seenOnBase Whether a literal string occurs anywhere in the base tree.
 * @property {{title: (string|null), body: (string|null), commitMessages: {sha: string, message: string}[]}} text PR text.
 */

const INSTALL_KEYS = ['install', 'prepare', 'prepublishOnly'];
const LOCKFILES = ['package-lock.json', 'npm-shrinkwrap.json'];
const SPEC_SECTIONS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies', 'overrides'];
const LIST_SECTIONS = ['bundleDependencies', 'bundledDependencies', 'workspaces'];
const PUBLISH_FIELDS = ['main', 'bin', 'exports', 'files', 'publishConfig', 'private'];
const NON_REGISTRY_SPEC = /^(git[+:]|github:|gitlab:|bitbucket:|gist:|https?:|file:|link:|npm:|git@[^\s:]+:|\.{1,2}\/|\/|~\/)/;
const SHORTHAND_SPEC = /^[\w.-]+\/[\w.-]+(#.*)?$/;
const REGISTRY = 'https://registry.npmjs.org/';

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const base = (p) => p.slice(p.lastIndexOf('/') + 1);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function parse(text) {
  if (text === null || text === undefined) return { value: {}, valid: true };
  try {
    return { value: JSON.parse(text), valid: true };
  } catch {
    return { value: {}, valid: false };
  }
}

// Flattens a section into {name: string}; nested objects (overrides) get "a > b" names, arrays map item to item.
function flatten(value, prefix, out = Object.create(null)) {
  if (Array.isArray(value)) {
    for (const item of value) out[prefix ? `${prefix} > ${item}` : String(item)] = String(item);
  } else if (isObject(value)) {
    for (const k of Object.keys(value)) flatten(value[k], prefix ? `${prefix} > ${k}` : k, out);
  } else if (value !== undefined) {
    out[prefix] = typeof value === 'string' ? value : JSON.stringify(value);
  }
  return out;
}

function checkManifests(ctx) {
  const flags = [];
  const flag = (id, severity, file, evidence, why) =>
    flags.push({ id, severity, file, evidence: truncate(String(evidence), 160), why, source: 'diff' });

  let lockChanged = false;
  let depChanged = false;
  const pkgsWithDepChange = [];

  for (const f of ctx.files) {
    const name = base(f.path);
    const isPkg = name === 'package.json';
    const isLock = LOCKFILES.includes(name);
    const before = f.oldPath || f.path;

    if (name === '.npmrc') {
      flag('M9', 'block', f.path, `.npmrc ${f.status === 'A' ? 'added' : f.status === 'D' ? 'deleted' : 'changed'}`,
        'an .npmrc can change the registry, script handling or credentials for every install');
      continue;
    }
    if (name === '.npmignore') {
      flag('M8', 'warn', f.path, `.npmignore ${f.status === 'A' ? 'added' : f.status === 'D' ? 'deleted' : 'changed'}`,
        'this changes which files get published to npm');
      continue;
    }
    if (!isPkg && !isLock) continue;

    const oldText = f.status === 'A' ? null : ctx.readBase(before);
    const newText = f.status === 'D' ? null : ctx.readHead(f.path);
    const unreadable = f.status !== 'D' && newText === null;
    if (!unreadable && oldText === newText) continue;
    const oldP = parse(oldText);
    const newP = parse(newText);
    const oldV = isObject(oldP.value) ? oldP.value : {};
    const newV = isObject(newP.value) ? newP.value : {};

    if (isLock) lockChanged = true;

    const notObject = newText !== null && newP.valid && !isObject(newP.value);
    if (unreadable || !newP.valid || notObject || (isLock && newText !== null && !isObject(newV.packages))) {
      flag('M0', 'block', f.path, unreadable ? 'unreadable' : !newP.valid ? 'invalid JSON' : notObject ? 'not a JSON object' : 'no "packages" object',
        'this file could not be parsed, so its checks did not run');
      continue;
    }

    if (isLock) {
      const oldPk = isObject(oldV.packages) ? oldV.packages : {};
      const newPk = isObject(newV.packages) ? newV.packages : {};
      for (const key of Object.keys(newPk)) {
        const n = newPk[key];
        if (!isObject(n)) continue;
        const o = has(oldPk, key) && isObject(oldPk[key]) ? oldPk[key] : null;
        if (o && same(o, n)) continue;
        if (typeof n.resolved === 'string' && !n.resolved.startsWith(REGISTRY) && n.link !== true) {
          flag('M3', 'block', f.path, `${key}: ${n.resolved}`, 'this lockfile entry is fetched from somewhere other than the npm registry');
        }
        if (o && o.version === n.version && o.integrity !== n.integrity) {
          flag('M4', 'block', f.path, `${key}: integrity ${o.integrity} → ${n.integrity}`,
            'the package contents changed while its name and version stayed the same');
        }
        if (n.hasInstallScript === true && !(o && o.hasInstallScript === true)) {
          flag('M5', 'block', f.path, `${key}: hasInstallScript`, 'this package runs a script when it is installed');
        }
      }
      continue;
    }

    // package.json
    const oldS = isObject(oldV.scripts) ? oldV.scripts : {};
    const newS = isObject(newV.scripts) ? newV.scripts : {};
    for (const key of new Set([...Object.keys(oldS), ...Object.keys(newS)])) {
      const inNew = has(newS, key);
      if (inNew && has(oldS, key) && oldS[key] === newS[key]) continue;
      const lifecycle = INSTALL_KEYS.includes(key) || /^(pre|post)./.test(key);
      if (lifecycle && inNew) {
        flag('M1', 'block', f.path, `${key}: ${newS[key]}`, 'this script runs automatically during install, publish or another npm command');
      } else {
        flag('M2', 'warn', f.path, inNew ? `${key}: ${newS[key]}` : `${key}: (removed)`, 'a package script was added, changed or removed');
      }
    }

    let pkgDepChange = false;
    for (const section of [...SPEC_SECTIONS, ...LIST_SECTIONS]) {
      const o = flatten(oldV[section], '');
      const n = flatten(newV[section], '');
      for (const dep of new Set([...Object.keys(o), ...Object.keys(n)])) {
        if (has(o, dep) && has(n, dep) && o[dep] === n[dep]) continue;
        pkgDepChange = true;
        const spec = has(n, dep) ? n[dep] : null;
        const risky = spec !== null && SPEC_SECTIONS.includes(section) && (NON_REGISTRY_SPEC.test(spec) || SHORTHAND_SPEC.test(spec));
        flag('M6', risky ? 'block' : 'warn', f.path, `${dep}: ${has(o, dep) ? o[dep] : '(none)'} → ${spec === null ? '(none)' : spec}`,
          risky ? 'this dependency is fetched from a URL, path, alias or repository instead of the registry' : `${section} changed`);
      }
    }
    if (pkgDepChange) {
      depChanged = true;
      pkgsWithDepChange.push(f.path);
    }

    for (const field of PUBLISH_FIELDS) {
      if (same(oldV[field], newV[field])) continue;
      flag('M8', 'warn', f.path, `${field}: ${JSON.stringify(oldV[field]) ?? '(none)'} → ${JSON.stringify(newV[field]) ?? '(none)'}`,
        'this changes what the package publishes or exposes');
    }
  }

  if (lockChanged && !depChanged) {
    for (const f of ctx.files.filter((x) => LOCKFILES.includes(base(x.path)))) {
      flag('M7', 'warn', f.path, `${base(f.path)} changed`, 'the lockfile changed but no package.json dependency did');
    }
  }
  if (depChanged && !lockChanged) {
    for (const file of pkgsWithDepChange) {
      flag('M7', 'warn', file, 'dependencies changed', 'a package.json dependency changed but no lockfile did');
    }
  }
  return flags;
}

module.exports = { checkManifests };
