// Shared by the review-pr-security scripts. Not run on its own.
const { execFileSync } = require('node:child_process');

const ALLOWED = ['diff', 'show', 'cat-file', 'log', 'blame', 'rev-parse', 'rev-list', 'merge-base', 'fetch', 'update-ref', 'for-each-ref', 'ls-tree', 'ls-files', 'grep', 'remote'];
const DRIVER_FREE = ['diff', 'show', 'log'];
const MAX_BUFFER = 256 * 1024 * 1024;
const LINE_CAP = 2000;
const ABSENT = /^0+$/;

class Stop extends Error {
  constructor(message) {
    super(message);
    this.name = 'Stop';
  }
}

function buildArgs(args) {
  const [sub, ...rest] = args;
  const extra = DRIVER_FREE.includes(sub) ? ['--no-ext-diff', '--no-textconv'] : [];
  return ['--no-pager', '-c', 'core.quotePath=false', sub, ...extra, ...rest];
}

function runFile(file, argv, cwd, input) {
  return execFileSync(file, argv, {
    cwd,
    input,
    encoding: 'utf8',
    maxBuffer: MAX_BUFFER,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    stdio: ['pipe', 'pipe', 'pipe']
  });
}

function gh(args) {
  try {
    return runFile('gh', args, undefined, undefined);
  } catch (error) {
    if (error.code === 'ENOENT') throw new Stop('gh is not installed.');
    const detail = String(error.stderr || error.message).trim().split('\n')[0];
    throw new Stop(`gh failed: ${detail}`);
  }
}

function mode(value) {
  return value.padStart(6, '0');
}

// Parses `git diff --raw -z --no-abbrev` output into one entry per changed file.
function parseRaw(out) {
  const tokens = out.split('\0');
  const entries = [];
  for (let i = 0; i < tokens.length && tokens[i] !== '';) {
    const meta = tokens[i++].split(' ');
    const status = meta[4][0];
    // A side the file is absent from has an all-zero id.
    const blob = (id) => (ABSENT.test(id) ? null : id);
    const entry = { status, oldMode: mode(meta[0].slice(1)), newMode: mode(meta[1]), oldBlob: blob(meta[2]), newBlob: blob(meta[3]), oldPath: null };
    if (status === 'R' || status === 'C') {
      entry.oldPath = tokens[i++];
    }
    entry.path = tokens[i++];
    entries.push(entry);
  }
  return entries;
}

// Parses `git diff --numstat -z` output; `-` counts mean a binary file.
function parseNumstat(out) {
  const tokens = out.split('\0');
  const entries = [];
  for (let i = 0; i < tokens.length && tokens[i] !== '';) {
    const [added, deleted, rest] = tokens[i++].split('\t');
    if (rest === '') i += 2; // a rename or copy lists the old and new path as the next two tokens
    const binary = added === '-' && deleted === '-';
    entries.push({ added: binary ? 0 : Number(added), deleted: binary ? 0 : Number(deleted), binary });
  }
  return entries;
}

function lineEntry(line, text) {
  return { line, text: text.slice(0, LINE_CAP), length: text.length };
}

// Collects added and removed lines from one `diff --git` chunk of a -U0 patch.
function parseChunk(chunk) {
  const addedLines = [];
  const removedLines = [];
  let oldLine = 0;
  let newLine = 0;
  let inHunk = false;
  for (const text of chunk.split('\n')) {
    const header = text.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (header) {
      oldLine = Number(header[1]);
      newLine = Number(header[2]);
      inHunk = true;
    } else if (inHunk && text.startsWith('+')) {
      addedLines.push(lineEntry(newLine++, text.slice(1)));
    } else if (inHunk && text.startsWith('-')) {
      removedLines.push(lineEntry(oldLine++, text.slice(1)));
    }
  }
  return { addedLines, removedLines };
}

function createGit(cwd) {
  function run(args, opts = {}) {
    if (!ALLOWED.includes(args[0])) {
      throw new Stop(`git ${args[0]} is not allowed here.`);
    }
    try {
      return runFile('git', buildArgs(args), cwd, opts.input);
    } catch (error) {
      if (error.code === 'ENOENT') throw new Stop('git is not installed.');
      if (opts.allowFail) return null;
      throw error;
    }
  }

  function rev(name) {
    if (typeof name !== 'string' || name.startsWith('-')) {
      throw new Stop(`Not a usable revision name: ${String(name)}`);
    }
    const out = run(['rev-parse', '--verify', '--end-of-options', `${name}^{commit}`], { allowFail: true });
    if (out === null) throw new Stop(`Cannot resolve ${name} to a commit.`);
    return out.trim();
  }

  function diffRange(base, head) {
    const range = [base, head, '--'];
    const raw = parseRaw(run(['diff', '--raw', '-z', '--no-abbrev', '-M', ...range]));
    const numstat = parseNumstat(run(['diff', '--numstat', '-z', '-M', ...range]));
    const patch = run(['diff', '-U0', '--no-color', '-M', ...range]);
    // Why: split at LF only; a multiline ^ also matches after a CR or a line separator inside file content.
    const chunks = `\n${patch}`.split('\ndiff --git ').slice(1);
    // Why: git reports a type change (file to symlink and back) as one raw entry, but its patch holds two sections
    // for the same path, the old content deleted and the new content added.
    const expectedChunks = raw.reduce((n, entry) => n + (entry.status === 'T' ? 2 : 1), 0);
    if (numstat.length !== raw.length || chunks.length !== expectedChunks) {
      throw new Stop('git diff output did not line up; refusing to guess.');
    }
    let next = 0;
    return raw.map((entry, i) => {
      const parsed = parseChunk(chunks[next++]);
      if (entry.status === 'T') {
        const second = parseChunk(chunks[next++]);
        parsed.addedLines.push(...second.addedLines);
        parsed.removedLines.push(...second.removedLines);
      }
      return {
        path: entry.path,
        oldPath: entry.oldPath,
        status: entry.status,
        oldMode: entry.oldMode,
        newMode: entry.newMode,
        oldBlob: entry.oldBlob,
        newBlob: entry.newBlob,
        added: numstat[i].added,
        deleted: numstat[i].deleted,
        binary: numstat[i].binary,
        ...parsed
      };
    });
  }

  function show(ref, path) {
    return run(['cat-file', 'blob', `${ref}:${path}`], { allowFail: true });
  }

  function has(ref, path) {
    return run(['cat-file', '-e', `${ref}:${path}`], { allowFail: true }) !== null;
  }

  function mergeBase(a, b) {
    const out = run(['merge-base', a, b], { allowFail: true });
    return out === null ? null : out.trim();
  }

  function isAncestor(a, b) {
    return run(['merge-base', '--is-ancestor', a, b], { allowFail: true }) !== null;
  }

  return { run, rev, diffRange, show, has, mergeBase, isAncestor };
}

module.exports = { Stop, createGit, buildArgs, gh, ALLOWED };
