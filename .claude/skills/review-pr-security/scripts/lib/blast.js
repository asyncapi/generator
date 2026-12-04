// Shared by the review-pr-security scripts. Not run on its own.
const { globToRegExp } = require('./classify.js');

const TEMPLATES_ROOT = 'packages/templates/';
const GENERATOR_PACKAGE = '@asyncapi/generator';
const SHARED_DIRS = ['packages/helpers/', 'packages/components/', 'apps/keeper/'];
const SOURCE_GLOBS = ['*.js', '*.jsx', '*.ts', '*.tsx'];
const NAME_PATTERN = /^[A-Za-z_$][\w$]*$/;
const NOT_SHIPPED_IN_TEMPLATES = ['test', 'node_modules', '__transpiled'];
const MAX_TEXT = 1024 * 1024;
const MAX_NAMES = 200;
const SAFE_STEM = /^[A-Za-z0-9_.@-]+$/;
const CODE_FILE = /.(?:[cm]?[jt]sx?)$/i;
const MAX_GLOB = 200;

const isCode = (p) => CODE_FILE.test(p);
const dirOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
const baseOf = (p) => p.slice(p.lastIndexOf('/') + 1);
const stem = (p) => baseOf(p).replace(/\.[^.]*$/, '');
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, (c) => `\\${c}`);

function parseJson(text) {
  try {
    const value = JSON.parse(text);
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

// Collects exported names from the head version of a CommonJS or ES module file.
function exportedNames(text) {
  const source = text.slice(0, MAX_TEXT);
  const found = new Set();
  const add = (name) => {
    if (typeof name === 'string' && NAME_PATTERN.test(name)) found.add(name);
  };
  for (const m of source.matchAll(/\bexport\s+(?:async\s+)?(?:function\s*\*?|const|let|var|class)\s+([A-Za-z_$][\w$]*)/g)) add(m[1]);
  for (const m of source.matchAll(/\bexport\s+default\s+(?:async\s+)?(?:function\s*\*?|class)\s+([A-Za-z_$][\w$]*)/g)) add(m[1]);
  for (const m of source.matchAll(/\bexport\s*\{([^}]*)\}/g)) {
    for (const part of m[1].split(',')) add(part.trim().split(/\s+as\s+/).pop());
  }
  for (const m of source.matchAll(/\bmodule\.exports\s*=\s*\{([^}]*)\}/g)) {
    for (const part of m[1].split(',')) add(part.split(':')[0].trim());
  }
  for (const m of source.matchAll(/\b(?:module\.)?exports\.([A-Za-z_$][\w$]*)\s*=/g)) add(m[1]);
  return [...found].slice(0, MAX_NAMES);
}

function blastRadius(git, headSha, files, riskMap) {
  const cache = new Map();
  const memo = (key, make) => {
    if (!cache.has(key)) cache.set(key, make());
    return cache.get(key);
  };

  const manifestAt = (dir) => memo(`pkg:${dir}`, () => {
    const text = git.show(headSha, dir ? `${dir}/package.json` : 'package.json');
    return text === null ? null : { json: parseJson(text) };
  });

  // The nearest ancestor package.json that parses, has a name and is not private: npm packs nested
  // folders with the enclosing package, so an unusable or private manifest on the way up is skipped.
  function packageDirOf(filePath) {
    return memo(`pkgdir:${dirOf(filePath)}`, () => {
      let dir = dirOf(filePath);
      for (;;) {
        const manifest = manifestAt(dir);
        const json = manifest && manifest.json;
        if (json && json.private !== true && typeof json.name === 'string' && json.name.length > 0 && json.name.length <= 214 && ![...json.name].some((c) => c.charCodeAt(0) < 32)) {
          return { dir, json, name: json.name };
        }
        if (dir === '') return null;
        dir = dirOf(dir);
      }
    });
  }

  const templateFolders = memo('templates', () => {
    const out = git.run(['ls-tree', '-r', '-z', '--name-only', headSha, '--', TEMPLATES_ROOT], { allowFail: true });
    if (out === null) return [];
    return out.split('\0').filter((p) => baseOf(p) === '.ageneratorrc').map(dirOf).sort();
  });
  const templateOf = (filePath) => templateFolders
    .filter((folder) => filePath.startsWith(`${folder}/`))
    .sort((a, b) => b.length - a.length)[0] || null;

  function npmIgnoreLines(dir) {
    return memo(`ignore:${dir}`, () => {
      const text = git.show(headSha, dir ? `${dir}/.npmignore` : '.npmignore');
      if (text === null) return [];
      return text.split(/\r?\n/).map((l) => l.trim().replace(/^\//, '')).filter((l) => l && !l.startsWith('#'));
    });
  }

  const stripEntry = (entry) => entry.replace(/^\.?\//, '').replace(/(?:\/\*\*)?(?:\/\*)?\/?$/, '');

  function entryPaths(json) {
    const bin = json.bin && typeof json.bin === 'object' ? Object.values(json.bin) : [json.bin];
    return [json.main, ...bin].filter((e) => typeof e === 'string' && e.length > 0).map((e) => e.replace(/^\.?\//, ''));
  }

  function tarballState(filePath, pkg) {
    if (filePath.startsWith(TEMPLATES_ROOT)) {
      const rel = filePath.slice(TEMPLATES_ROOT.length);
      return NOT_SHIPPED_IN_TEMPLATES.some((word) => rel.includes(word)) ? 'no' : 'yes';
    }
    if (!pkg || !pkg.json || !pkg.name) return 'no';
    const rel = pkg.dir ? filePath.slice(pkg.dir.length + 1) : filePath;
    if (entryPaths(pkg.json).includes(rel)) return 'yes';
    let files = pkg.json.files;
    if (typeof files === 'string') files = [files];
    if (Array.isArray(files)) {
      const entries = files.filter((e) => typeof e === 'string' && e.length > 0 && e.length <= MAX_GLOB && !e.startsWith('!')).map(stripEntry);
      const covers = (e) => rel === e || rel.startsWith(`${e}/`) || globToRegExp(e).test(rel) || globToRegExp(`${e}/**`).test(rel);
      if (entries.some(covers)) return 'yes';
      if (rel.startsWith('src/') && entries.includes('lib')) return 'built';
      return 'no';
    }
    return npmIgnoreLines(pkg.dir).some((line) => rel.startsWith(line)) ? 'no' : 'yes';
  }

  // Paths of the files at headSha that contain every given fixed string, when `names` is a list they may match any one.
  function grepFiles(key, patterns, pathspecs, wholeWord, regex) {
    return memo(key, () => {
      const args = ['grep', '-l', '-z', '-I', regex ? '-E' : '-F'];
      if (wholeWord) args.push('-w');
      for (const p of patterns) args.push('-e', p);
      args.push(headSha, '--', ...pathspecs);
      const out = git.run(args, { allowFail: true });
      if (out === null) return [];
      const prefix = `${headSha}:`;
      return out.split('\0').filter(Boolean).map((p) => (p.startsWith(prefix) ? p.slice(prefix.length) : p));
    });
  }

  function textAt(filePath) {
    return memo(`text:${filePath}`, () => {
      const text = git.show(headSha, filePath);
      return text === null ? null : text.slice(0, MAX_TEXT);
    });
  }

  function importersOf(file, pkg) {
    const filePath = file.path;
    let importerFiles = [];
    const isShared = SHARED_DIRS.some((d) => filePath.startsWith(d));
    if (!isCode(filePath)) {
      importerFiles = [];
    } else if (isShared) {
      if (pkg && pkg.name) {
        const text = textAt(filePath);
        const names = text === null ? [] : exportedNames(text);
        if (names.length > 0) {
          const candidates = new Set(grepFiles('pkgusers:' + pkg.name, [pkg.name], SOURCE_GLOBS, false));
          const named = grepFiles('names:' + filePath, names, SOURCE_GLOBS, true);
          importerFiles = named.filter((p) => candidates.has(p));
        }
      }
    } else {
      const name = stem(filePath);
      let scope = templateOf(filePath);
      if (!scope) scope = filePath.startsWith(TEMPLATES_ROOT) ? TEMPLATES_ROOT.replace(/\/$/, '') : (pkg ? pkg.dir : dirOf(filePath));
      if (SAFE_STEM.test(name)) {
        // POSIX ERE: a relative path ending in the module name, with or without an extension.
        const pattern = '[\'"]\.{1,2}/([^\'"]*/)?' + name.replace(/\./g, '\.') + '(\.[cm]?[jt]sx?)?[\'"]';
        const pathspec = scope ? ':(literal)' + scope : ':(literal).';
        importerFiles = grepFiles('near:' + scope + ':' + name, [pattern], [pathspec], false, true).filter(isCode);
      }
    }
    importerFiles = importerFiles.filter((p) => p !== filePath);
    const templates = [...new Set(importerFiles.map(templateOf).filter(Boolean))].sort();
    return { count: importerFiles.length, templates };
  }

  function reachOf(file, inTarball, importers) {
    const p = file.path;
    if (inTarball === 'no') return 'not shipped';
    if ((p.startsWith('apps/generator/lib/') && !p.startsWith('apps/generator/lib/templates/bakedInTemplates/'))
      || p.startsWith('apps/react-sdk/src/') || p.startsWith('apps/hooks/src/')) return 'every template';
    if (templateOf(p)) return 'one template';
    if (importers.templates.length === 0) return 'no known importer';
    if (importers.templates.length === 1) return 'one template';
    return importers.templates.length === templateFolders.length ? 'every template' : 'several templates';
  }

  function testsChanged(file) {
    const wanted = stem(file.path);
    return files.some((other) => other.path !== file.path && other.path.includes('test') && baseOf(other.path).startsWith(wanted));
  }

  return files.filter((f) => f.tier === 'HIGH' || f.tier === 'MEDIUM').map((file) => {
    const underTemplates = file.path.startsWith(TEMPLATES_ROOT);
    const pkg = packageDirOf(file.path);
    const packageName = underTemplates ? GENERATOR_PACKAGE : (pkg && pkg.name);
    const inTarball = tarballState(file.path, pkg);
    const importers = importersOf(file, pkg);
    return {
      file: file.path,
      package: packageName || null,
      inTarball: packageName ? inTarball : 'no',
      runsWhere: [...new Set(riskMap.contexts.filter((c) => file.contexts.includes(c.name) && c.runsWhere).map((c) => c.runsWhere))],
      importers,
      reach: reachOf(file, packageName ? inTarball : 'no', importers),
      testsChanged: testsChanged(file)
    };
  });
}

module.exports = { blastRadius };
