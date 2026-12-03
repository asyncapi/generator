// Usage: node .claude/skills/resolve-review-comments/scripts/plan-checks.js [--base <ref>]
// Reads the files changed or created since HEAD and prints, as JSON, what to run before committing:
// checks (cwd + command, in order), snapshot_regen commands, docs files that must be in the diff,
// the changeset each published package needs, notes, and changed paths no rule covers.
// With --base, only changesets this branch adds since <ref> count. Runs nothing itself.
// This file is the one place to update when a package gains or renames a script.
const fs = require('node:fs');
const path = require('node:path');
const { stop, must, lines, cli } = require('./common.js');

const TEMPLATES = 'packages/templates/';
const COMPONENTS = 'packages/components';
const REACT_SDK = 'apps/react-sdk';
const NPM_TEST = 'npm test';
const NPM_LINT = 'npm run lint';
const NPM_UPDATE = 'npm run test:update';
const TEST_UPDATE = 'test:update';

// Packages outside packages/templates. `test`, `lint` and `docs` are [cwd, command]; `docs` runs
// only when a file matching `docsWhen` changed and must leave `doc` in the diff.
const PACKAGES = [
  {
    // Before the templates: their integration tests transpile against packages/components/lib,
    // which `npm test` here rebuilds.
    dir: `${COMPONENTS}/`,
    test: [COMPONENTS, NPM_TEST],
    docs: [COMPONENTS, 'npm run docs'],
    docsWhen: (file) => file.startsWith(`${COMPONENTS}/src/`),
    doc: 'apps/generator/docs/api_components.md',
    lint: ['.', 'npm run components:lint'],
    // Not `npm run components:test -- -u`: turbo does not pass the flag through.
    snapshot: [COMPONENTS, NPM_UPDATE],
  },
  { dir: 'packages/helpers/', test: ['.', 'npm run helpers:test'], lint: ['.', 'npm run helpers:lint'] },
  {
    dir: 'apps/generator/',
    test: ['.', 'npm run generator:test:unit'],
    docs: ['.', 'npm run generator:docs'],
    // jsdoc2md scans only this file (AGENTS.md 2.4).
    docsWhen: (file) => file === 'apps/generator/lib/generator.js',
    doc: 'apps/generator/docs/api.md',
    lint: ['.', 'npm run generator:lint'],
  },
  {
    dir: `${REACT_SDK}/`,
    test: [REACT_SDK, NPM_TEST],
    lint: [REACT_SDK, NPM_LINT],
    docs: [REACT_SDK, 'npm run docs'],
    docsWhen: (file) => file.startsWith(`${REACT_SDK}/src/`),
    doc: 'apps/react-sdk/API.md',
    docsLast: true,
  },
  { dir: 'apps/keeper/', test: ['.', 'npm run keeper:test'], lint: ['.', 'npm run keeper:lint'] },
  { dir: 'apps/hooks/', test: ['.', 'npm run hooks:test'], lint: ['apps/hooks', NPM_LINT] },
];

// AGENTS.md 2.5: the published package each path ships through. packages/templates/* are private
// and reach users inside @asyncapi/generator.
const PUBLISHED = [
  ['packages/templates/', '@asyncapi/generator'],
  ['apps/generator/', '@asyncapi/generator'],
  [`${COMPONENTS}/`, '@asyncapi/generator-components'],
  ['packages/helpers/', '@asyncapi/generator-helpers'],
  ['apps/keeper/', '@asyncapi/keeper'],
  [`${REACT_SDK}/`, '@asyncapi/generator-react-sdk'],
];

// The package names in a changeset's frontmatter. The summary below it is ignored.
function parseChangeset(text) {
  const frontmatter = (/^---\r?\n([\s\S]*?)\r?\n---/).exec(text);
  if (!frontmatter) return [];
  return frontmatter[1].split('\n')
    .map((line) => (/^\s*["']?([^"':\s]+)["']?\s*:/).exec(line))
    .filter(Boolean)
    .map((match) => match[1]);
}

// The protocol's integration suite for one client: its own script when the suite has one per
// client, the whole suite otherwise.
function integrationCommands(integrationDir, client, suite) {
  const checks = [];
  const snapshot = [];
  if (suite[`test:${client}`]) checks.push([integrationDir, `npm run test:${client}`]);
  else if (suite.test) checks.push([integrationDir, NPM_TEST]);
  if (suite[`test:${client}:update`]) snapshot.push([integrationDir, `npm run test:${client}:update`]);
  else if (suite[TEST_UPDATE]) snapshot.push([integrationDir, NPM_UPDATE]);
  return { checks, snapshot };
}

// The nearest folder at or above the file, inside packages/templates, that has a package.json.
function owningPackage(file, ctx) {
  let dir = path.posix.dirname(file);
  while (dir.startsWith(TEMPLATES) && !ctx.packageScripts(dir)) dir = path.posix.dirname(dir);
  return dir.startsWith(TEMPLATES) ? dir : null;
}

// Commands for one file under packages/templates, read from the package.json files around it, so
// a new client or protocol needs no change here. Returns null when nothing can be run for the file.
function templateCommands(file, ctx) {
  // packages/templates/<type>/<protocol> owns one integration suite, with a script per client.
  const protocolDir = file.split('/').slice(0, 4).join('/');
  const integrationDir = `${protocolDir}/test/integration-test`;
  const suite = ctx.packageScripts(integrationDir);

  // The protocol's shared fixtures belong to no package, and every client's snapshots read them.
  if (file.startsWith(`${protocolDir}/test/__fixtures__/`)) {
    if (!suite || !suite.test) return null;
    return { checks: [[integrationDir, NPM_TEST]], snapshot: suite[TEST_UPDATE] ? [[integrationDir, NPM_UPDATE]] : [] };
  }

  const dir = owningPackage(file, ctx);
  if (!dir) return null;
  const scripts = ctx.packageScripts(dir);
  const isClient = suite && !dir.startsWith(`${protocolDir}/test/`);
  const client = dir.slice(protocolDir.length + 1).replaceAll('/', '-');
  const { checks, snapshot } = isClient ? integrationCommands(integrationDir, client, suite) : { checks: [], snapshot: [] };
  if (scripts.test) checks.push([dir, NPM_TEST]);
  if (scripts.lint) checks.push([dir, NPM_LINT]);
  if (scripts[TEST_UPDATE]) snapshot.push([dir, NPM_UPDATE]);
  return checks.length > 0 ? { checks, snapshot } : null;
}

function addCommand(list, [cwd, command]) {
  if (!list.some((entry) => entry.cwd === cwd && entry.command === command)) list.push({ cwd, command });
}

// Files that never run a package's tests, whatever folder they are in. Returns the note to show
// ('' for none), or null when the file is ordinary code.
function standaloneNote(file) {
  if (file.startsWith('.changeset/')) return '';
  if (file.startsWith('.claude/skills/')) return 'Skill files: no test step. Re-read a changed SKILL.md once for placeholders and header order, and run a changed script once to see that it still works.';
  if (file.startsWith('.github/workflows/')) return 'Workflows: run `actionlint` if it is installed; otherwise tell the user that CI runs it.';
  if (file.endsWith('.md')) return 'Markdown: no local step. CodeRabbit runs markdownlint in CI; the repo has no markdownlint dependency, so do not fetch one with npx.';
  return null;
}

function planPackage(pkg, files, changed, result) {
  const needsDocs = Boolean(pkg.docs) && files.some(pkg.docsWhen);
  addCommand(result.checks, pkg.test);
  if (needsDocs && !pkg.docsLast) addCommand(result.checks, pkg.docs);
  addCommand(result.checks, pkg.lint);
  if (needsDocs && pkg.docsLast) addCommand(result.checks, pkg.docs);
  if (needsDocs) result.docs.push({ doc: pkg.doc, in_diff: changed.includes(pkg.doc) });
  if (pkg.snapshot) addCommand(result.snapshot_regen, pkg.snapshot);
}

function planChangesets(changed, changesets) {
  const required = [];
  // Markdown is left out: a regenerated docs file lives under apps/generator but ships nothing new.
  for (const file of changed.filter((entry) => !entry.endsWith('.md'))) {
    const published = PUBLISHED.find(([prefix]) => file.startsWith(prefix));
    if (!published || required.some((entry) => entry.package === published[1])) continue;
    const changeset = changesets.find((entry) => entry.packages.includes(published[1]));
    required.push({ package: published[1], changeset: changeset ? changeset.file : null });
  }
  const invalid = changesets.flatMap((changeset) => changeset.packages
    .filter((name) => name.startsWith('core-template-'))
    .map((name) => ({ file: changeset.file, package: name })));
  return { required, invalid };
}

function plan(changed, ctx) {
  const result = { changed, checks: [], snapshot_regen: [], docs: [], changesets: planChangesets(changed, ctx.changesets), notes: [], unmatched: [] };
  const covered = new Set();

  for (const file of changed) {
    const note = standaloneNote(file);
    if (note === null) continue;
    covered.add(file);
    if (note && !result.notes.includes(note)) result.notes.push(note);
  }
  const code = changed.filter((file) => !covered.has(file));

  for (const pkg of PACKAGES) {
    const files = code.filter((file) => file.startsWith(pkg.dir));
    if (files.length === 0) continue;
    files.forEach((file) => covered.add(file));
    planPackage(pkg, files, changed, result);
  }

  for (const file of code.filter((entry) => entry.startsWith(TEMPLATES))) {
    const commands = templateCommands(file, ctx);
    if (!commands) continue;
    covered.add(file);
    commands.checks.forEach((check) => addCommand(result.checks, check));
    commands.snapshot.forEach((check) => addCommand(result.snapshot_regen, check));
  }

  result.unmatched = changed.filter((file) => !covered.has(file));
  return result;
}

function main(argv, io) {
  let base = null;
  if (argv.length === 2 && argv[0] === '--base') base = argv[1];
  else if (argv.length !== 0) stop('Usage: plan-checks.js [--base <ref>]');

  // `git diff` alone misses files a fix created, because they are untracked until `git add`.
  const changed = [...new Set([
    ...lines(must(io, 'git', ['diff', '--name-only', 'HEAD'])),
    ...lines(must(io, 'git', ['ls-files', '--others', '--exclude-standard'])),
  ])];

  const packageScripts = (dir) => {
    const file = path.join(io.root, dir, 'package.json');
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).scripts || {} : null;
  };

  const changesetDir = path.join(io.root, '.changeset');
  let changesetFiles = fs.existsSync(changesetDir)
    ? fs.readdirSync(changesetDir).filter((name) => name.endsWith('.md') && name !== 'README.md').sort().map((name) => `.changeset/${name}`)
    : [];
  if (base) {
    // Changesets already on the base branch belong to other PRs waiting for a release.
    const added = new Set([...changed, ...lines(must(io, 'git', ['diff', '--name-only', `${base}...HEAD`, '--', '.changeset']))]);
    changesetFiles = changesetFiles.filter((file) => added.has(file));
  }
  const changesets = changesetFiles.map((file) => ({ file, packages: parseChangeset(fs.readFileSync(path.join(io.root, file), 'utf8')) }));

  return plan(changed, { packageScripts, changesets });
}

module.exports = { main, plan, parseChangeset };

if (require.main === module) cli(main);
