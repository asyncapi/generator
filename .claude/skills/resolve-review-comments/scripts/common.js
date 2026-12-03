// Shared by the resolve-review-comments scripts: the command runner, gh helpers and path helpers.
// Not run on its own.
const { spawnSync } = require('node:child_process');
const os = require('node:os');
const path = require('node:path');

const OWNER = 'asyncapi';
const REPO = 'generator';
const SLUG = `${OWNER}/${REPO}`;

// A condition the skill stops on. Its message is the one line shown to the user.
class Stop extends Error {}

function stop(message) {
  throw new Stop(message);
}

// Runs a program with an argument array and no shell, so no argument is ever re-parsed as shell text.
function run(cmd, args, opts = {}) {
  const result = spawnSync(cmd, args, { encoding: 'utf8', input: opts.input, cwd: opts.cwd, maxBuffer: 64 * 1024 * 1024 });
  if (result.error) {
    return { status: 127, stdout: '', stderr: `${cmd}: ${result.error.message}` };
  }
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

function firstLine(text) {
  return String(text || '').trim().split('\n')[0] || 'no error output';
}

// Runs a command that must succeed and returns its stdout.
function must(io, cmd, args, opts) {
  const result = io.run(cmd, args, opts);
  if (result.status !== 0) {
    stop(`\`${cmd} ${args.slice(0, 3).join(' ')}\` failed: ${firstLine(result.stderr)}`);
  }
  return result.stdout;
}

function lines(text) {
  return text.split('\n').map((line) => line.trimEnd()).filter(Boolean);
}

// Runs a GraphQL query through gh. Numbers are sent typed (-F) and strings raw (-f); a variable
// whose value is null or undefined is left out, which GraphQL reads as null.
function graphql(io, query, variables = {}) {
  const args = ['api', 'graphql', '-f', `query=${query}`];
  for (const [name, value] of Object.entries(variables)) {
    if (value === null || value === undefined) continue;
    args.push(typeof value === 'number' ? '-F' : '-f', `${name}=${value}`);
  }
  const response = JSON.parse(must(io, 'gh', args));
  if (response.errors && response.errors.length > 0) {
    stop(`GitHub GraphQL error: ${response.errors[0].message}`);
  }
  return response.data;
}

// Reduces a GitHub remote URL to lowercase "owner/repo", or null when it is not a github.com URL.
function repoSlug(url) {
  const match = (/^(?:git@github\.com:|ssh:\/\/git@github\.com\/|https:\/\/github\.com\/)([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i).exec(String(url).trim());
  return match ? `${match[1]}/${match[2]}`.toLowerCase() : null;
}

// The folder a run keeps its files in, outside the repository so the working tree stays clean.
// Forward slashes on every platform, so the path survives being pasted into a shell command.
function workDir(prNumber, tmpdir = os.tmpdir()) {
  return path.join(tmpdir, 'resolve-review-comments', `pr-${prNumber}`).replaceAll('\\', '/');
}

// Entry point for a script run from the command line: prints the result as JSON, or the reason
// it stopped on stderr with exit code 1.
function cli(main) {
  try {
    const result = main(process.argv.slice(2), { run, root: process.cwd(), tmpdir: os.tmpdir() });
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    if (!(error instanceof Stop)) throw error;
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { OWNER, REPO, SLUG, Stop, stop, run, must, lines, firstLine, graphql, repoSlug, workDir, cli };
