// Shared by the resolve-review-comments scripts. Not run on its own.
const { spawnSync } = require('node:child_process');
const os = require('node:os');
const path = require('node:path');

const OWNER = 'asyncapi';
const REPO = 'generator';

// A condition the skill stops on. Its message is the one line shown to the user.
class Stop extends Error {}

function stop(message) {
  throw new Stop(message);
}

function firstLine(text) {
  return String(text || '').trim().split('\n')[0] || 'no error output';
}

// Runs a program with an argument array and no shell, so no argument is re-parsed as shell text.
function run(cmd, args, input) {
  const result = spawnSync(cmd, args, { encoding: 'utf8', input, maxBuffer: 64 * 1024 * 1024 });
  return { ok: result.status === 0, stdout: result.stdout || '', error: firstLine(result.error ? result.error.message : result.stderr) };
}

// Runs a command that must succeed and returns its stdout.
function must(cmd, args) {
  const result = run(cmd, args);
  if (!result.ok) stop(`\`${cmd} ${args.slice(0, 2).join(' ')}\` failed: ${result.error}`);
  return result.stdout;
}

// Runs a GraphQL query through gh. Numbers are sent typed (-F), strings raw (-f).
function graphql(query, variables) {
  const args = ['api', 'graphql', '-f', `query=${query}`];
  for (const [name, value] of Object.entries(variables)) {
    if (value !== null) args.push(typeof value === 'number' ? '-F' : '-f', `${name}=${value}`);
  }
  return JSON.parse(must('gh', args)).data;
}

// The folder a run keeps its files in, outside the repository so the working tree stays clean.
// Forward slashes on every platform, so the path can be pasted into a shell command.
function workDir(prNumber) {
  return path.join(os.tmpdir(), 'resolve-review-comments', `pr-${prNumber}`).replaceAll('\\', '/');
}

// Runs a script's main: prints its result as JSON, or the reason it stopped and exit code 1.
function cli(main) {
  try {
    console.log(JSON.stringify(main(process.argv.slice(2)), null, 2));
  } catch (error) {
    if (!(error instanceof Stop)) throw error;
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { OWNER, REPO, stop, run, must, graphql, workDir, cli };
