// Usage (run from the repo root):
//   node .claude/skills/review-pr-security/scripts/review.js <PR number | PR URL> [--self-check-acknowledged]
//   node .claude/skills/review-pr-security/scripts/review.js --local <base>..<head> [--self-check-acknowledged]
//   node .claude/skills/review-pr-security/scripts/review.js --clean <PR number | local-xxxxxxx>
// Exit 0: facts written, summary on stdout. Exit 1: a precondition failed, one line on stderr.
// Exit 2: the skill's own files differ from the base commit; nothing written unless acknowledged.
const fs = require('node:fs');
const path = require('node:path');
const { Stop, createGit, gh } = require('./lib/git.js');
const { workDir, writeFile, removeDir, visible, truncate } = require('./lib/paths.js');
const { loadRiskMap } = require('./lib/classify.js');
const { scanRange } = require('./lib/scan.js');
const { listCommits, transient, removedOrigins, reintroduced } = require('./lib/history.js');
const github = require('./lib/github.js');
const { blastRadius } = require('./lib/blast.js');
const { depthOf, runSafetyOf } = require('./lib/verdict.js');

const ROOT = 'temp/review-pr-security';
const SKILL_DIR = '.claude/skills/review-pr-security';
const SELF_CHECK_PATHS = [SKILL_DIR, 'AGENTS.md', 'CLAUDE.md'];
const ACK = '--self-check-acknowledged';
const PR_URL = /^https:\/\/github\.com\/asyncapi\/generator\/pull\/(\d+)/;
const REPO_URL = /[:/]asyncapi\/generator(\.git)?$/;
const UPSTREAM_URL = 'https://github.com/asyncapi/generator.git';
const SHA = /^[0-9a-f]{40}$/;
const GH_MIN = [2, 48];
const LOCAL_NOTE = 'author standing, reviews, force-pushes, identity: local range, no GitHub data';
const USAGE = 'Usage: review.js <PR number | PR URL> | --local <base>..<head> | --clean <PR number | local-xxxxxxx>';

const firstLine = (error) => String((error && error.message) || error).split('\n')[0];
const lines = (out) => out.split('\0').filter(Boolean);

// Top-level arrays written one entry per line, so a long PR stays short enough to read in a few parts.
const COMPACT = ['files', 'commits', 'blast'];

// Every string is made visible again on the way out, so no hidden or bidirectional character reaches a reader.
// The PR body alone keeps its newlines (normalizePr already kept them), so it stays readable.
function serialize(value) {
  const prBody = value && value.pr;
  const replacer = function replacer(key, v) {
    if (typeof v !== 'string') return v;
    return visible(v, { keepNewlines: this === prBody && key === 'body' });
  };
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return `${JSON.stringify(value, replacer, 2)}\n`;
  const fields = Object.keys(value).filter((key) => value[key] !== undefined).map((key) => {
    const v = value[key];
    const text = COMPACT.includes(key) && Array.isArray(v) && v.length > 0
      ? `[\n${v.map((entry) => `    ${JSON.stringify(entry, replacer)}`).join(',\n')}\n  ]`
      : JSON.stringify(v, replacer, 2).split('\n').join('\n  ');
    return `  ${JSON.stringify(key)}: ${text}`;
  });
  return fields.length === 0 ? '{}\n' : `{\n${fields.join(',\n')}\n}\n`;
}

function print(value) {
  process.stdout.write(serialize(value));
}

function checkRoot(git) {
  const top = git.run(['rev-parse', '--show-toplevel'], { allowFail: true });
  const real = (p) => {
    try {
      return fs.realpathSync.native(p);
    } catch {
      return null;
    }
  };
  const here = real(process.cwd());
  if (top === null || here === null || real(top.trim()) !== here) throw new Stop('Run this from the repository root.');
}

function prNumber(digits) {
  const n = Number(digits);
  if (!Number.isSafeInteger(n)) throw new Stop(`PR number out of range: ${digits}`);
  return n;
}

function parseArgs(argv) {
  const ack = argv.includes(ACK);
  const rest = argv.filter((a) => a !== ACK);
  if (rest[0] === '--clean') {
    if (rest.length !== 2 || ack) throw new Stop(USAGE);
    return { mode: 'clean', target: rest[1] };
  }
  if (rest[0] === '--local') {
    const at = rest.length === 2 ? rest[1].indexOf('..') : -1;
    if (at <= 0 || at + 2 >= rest[1].length) throw new Stop(USAGE);
    return { mode: 'local', base: rest[1].slice(0, at), head: rest[1].slice(at + 2), ack };
  }
  if (rest.length !== 1) throw new Stop(USAGE);
  const digits = /^\d+$/.test(rest[0]) ? rest[0] : (rest[0].match(PR_URL) || [])[1];
  if (!digits) throw new Stop(USAGE);
  return { mode: 'pr', number: prNumber(digits), ack };
}

function clean(git, target) {
  let key;
  let refs = [];
  if (/^\d+$/.test(target)) {
    const n = prNumber(target);
    key = `pr-${n}`;
    refs = git.run(['for-each-ref', '--format=%(refname)', `refs/pr-security/${n}/`]).split('\n').filter(Boolean);
  } else if (/^local-[0-9a-f]{7}$/.test(target)) {
    key = target;
  } else {
    throw new Stop('--clean takes a PR number or a local-xxxxxxx key.');
  }
  for (const ref of refs) git.run(['update-ref', '-d', ref]);
  const existed = fs.existsSync(workDir(key));
  removeDir(key);
  print({ removed: { refs, work_dir: existed ? `${ROOT}/${key}` : null } });
  return 0;
}

// PR mode only: gh checks, the repository check, the GitHub read and the fetch into private refs.
function collectPr(git, number) {
  const version = (gh(['--version']).match(/gh version (\d+)\.(\d+)\.(\d+)/) || []).slice(1).map(Number);
  // Every patch release of 2.48 qualifies, so comparing major then minor is enough.
  const order = version.length === 3 ? (version[0] - GH_MIN[0]) || (version[1] - GH_MIN[1]) : -1;
  if (order < 0) throw new Stop('gh 2.48 or newer is required. Update gh.');
  try {
    gh(['auth', 'status', '--hostname', 'github.com']);
  } catch (error) {
    if (error instanceof Stop) throw new Stop('gh is not authenticated. Run gh auth login.');
    throw error;
  }

  const remote = git.run(['remote', '-v']).split('\n')
    .map((l) => l.match(/^\S+\t(\S+) \(fetch\)$/))
    .find((m) => m && REPO_URL.test(m[1]) && !m[1].startsWith('-'));
  if (!remote) {
    let parent = null;
    try {
      parent = JSON.parse(gh(['repo', 'view', '--json', 'parent'])).parent;
    } catch (error) {
      if (!(error instanceof Stop) && !(error instanceof SyntaxError)) throw error;
    }
    if (!parent || !parent.owner || `${parent.owner.login}/${parent.name}` !== 'asyncapi/generator') {
      throw new Stop('This is not asyncapi/generator or a fork of it.');
    }
  }
  const fetchUrl = remote ? remote[1] : UPSTREAM_URL;

  const raw = github.fetchPr(number);
  const baseSha = raw.graphql.baseRefOid;
  const headSha = raw.graphql.headRefOid;
  if (!SHA.test(String(baseSha)) || !SHA.test(String(headSha))) throw new Stop(`GitHub returned no usable base or head for PR #${number}.`);
  const fetched = git.run(['fetch', '--no-write-fetch-head', '--no-tags', '--no-recurse-submodules', fetchUrl,
    `+refs/pull/${number}/head:refs/pr-security/${number}/head`, `+${baseSha}:refs/pr-security/${number}/base`], { allowFail: true });
  if (fetched === null) throw new Stop(`Could not fetch PR #${number} from ${fetchUrl}.`);
  if (git.rev(`refs/pr-security/${number}/head`) !== headSha) throw new Stop(`PR #${number} changed while it was being read. Run again.`);
  return { raw, base: git.rev(`refs/pr-security/${number}/base`), head: headSha, fetchUrl };
}

function selfCheck(git, base) {
  const diff = git.run(['diff', '--name-only', '-z', base, '--', ...SELF_CHECK_PATHS]);
  // Ignored files count too: an agent reads a file in the skill folder whether git ignores it or not.
  const untracked = git.run(['ls-files', '--others', '-z', '--', ...SELF_CHECK_PATHS]);
  const differing = [...new Set([...lines(diff), ...lines(untracked)])].sort();
  return { ok: differing.length === 0, differing };
}

function emailDomain(email) {
  return typeof email === 'string' && email.includes('@') ? truncate(email.slice(email.lastIndexOf('@') + 1), 100) : null;
}

// Local commits reduced to the keys normalizePr gives in PR mode; no full email address is kept.
function localCommit(c) {
  return {
    sha: c.sha,
    login: null,
    authorName: truncate(c.authorName, 100),
    authorEmailDomain: emailDomain(c.authorEmail),
    committerEmailDomain: emailDomain(c.committerEmail),
    authoredAt: c.authoredAt || null,
    committedAt: c.committedAt || null,
    verified: null,
    subject: truncate(c.subject, 120),
    maintainerMatch: null
  };
}

// PR mode only: H2 to H5 and the PR, commit, review and standing facts.
function githubFacts(git, ctx, scan, riskMap, attempt, unavailable) {
  const { pr, number } = ctx;
  const maintainers = attempt('codeowners', 'CODEOWNERS', () => {
    const codeowners = git.show(pr.base, 'CODEOWNERS') ?? git.show(pr.base, '.github/CODEOWNERS');
    if (codeowners === null) unavailable.push('CODEOWNERS: not found on the base commit, so no maintainer matching');
    return codeowners === null ? [] : github.parseCodeowners(codeowners);
  }) || [];
  const norm = attempt('github', 'GitHub facts', () => github.normalizePr(pr.raw, maintainers));
  if (norm === null) {
    return { pr: null, commits: [], reviews: null, standing: null, H2: null, H3: null, H4: null, H5: null };
  }
  unavailable.push(...norm.unavailable.map((u) => `${u}: not read from GitHub`));
  const highPaths = scan.files.filter((f) => f.tier === 'HIGH').flatMap((f) => [f.path, f.oldPath]).filter(Boolean);
  return {
    pr: norm.pr,
    commits: norm.commits,
    reviews: norm.reviews,
    standing: github.standingFacts(norm.standing, highPaths),
    H2: attempt('H2', 'H2 force-pushes', () => github.inspectForcePushes(git, number, norm.forcePushes, pr.base, pr.fetchUrl, riskMap, scan)),
    H3: attempt('H3', 'H3 commits after approval', () => github.commitsAfterApproval(git, pr.head, norm.commits, norm.reviews)),
    H4: attempt('H4', 'H4 identity', () => github.identityFacts(norm.pr, norm.commits)),
    H5: attempt('H5', 'H5 author standing', () => github.earlierClosed(norm.standing, highPaths))
  };
}

function collect(git, ctx) {
  const { range, pr } = ctx;
  const riskMap = loadRiskMap();
  const unavailable = [];
  const failedSteps = [];
  // A step that throws (other than Stop) is recorded as failed and the run goes on. The facts get a fixed
  // reason, so they stay byte-identical and free of local paths; the real error goes to stderr.
  const attempt = (step, what, fn) => {
    try {
      return fn();
    } catch (error) {
      if (error instanceof Stop) throw error;
      unavailable.push(`${what}: the step failed`);
      if (!failedSteps.includes(step)) failedSteps.push(step);
      process.stderr.write(`${visible(`${what} failed: ${firstLine(error)}`)}\n`);
      return null;
    }
  };

  const commits = listCommits(git, range.mergeBase, range.head);
  const title = pr && typeof pr.raw.graphql.title === 'string' ? pr.raw.graphql.title : null;
  const body = pr && typeof pr.raw.graphql.body === 'string' ? pr.raw.graphql.body : null;
  const text = { title, body, commitMessages: commits.map((c) => ({ sha: c.sha, message: c.message })) };
  const scan = scanRange(git, range.mergeBase, range.head, riskMap, text);

  const headDate = git.run(['log', '-1', '--format=%cI', range.head]).trim();
  const H1 = attempt('H1', 'H1 transient content', () => transient(git, commits, riskMap, scan));
  const H6 = attempt('H6', 'H6 removed code origins', () => removedOrigins(git, range.mergeBase, scan.files, headDate));
  const H7 = attempt('H7', 'H7 re-introduction', () => reintroduced(git, range.mergeBase, scan.files, scan.flags));

  let gf;
  if (pr) {
    gf = githubFacts(git, ctx, scan, riskMap, attempt, unavailable);
  } else {
    unavailable.push(LOCAL_NOTE);
    gf = { pr: null, commits: commits.map(localCommit), reviews: null, standing: null, H2: null, H3: null, H4: null, H5: null };
  }
  const blast = attempt('blast', 'blast radius', () => blastRadius(git, range.head, scan.files, riskMap));

  const facts = {
    schema: 1,
    mode: pr ? 'pr' : 'local',
    pr: gf.pr,
    range: { base: range.base, head: range.head, mergeBase: range.mergeBase },
    selfCheck: ctx.selfCheck,
    commits: gf.commits,
    reviews: gf.reviews,
    standing: gf.standing,
    files: scan.files.map((f) => ({
      path: f.path, oldPath: f.oldPath, status: f.status, oldMode: f.oldMode, newMode: f.newMode, baseBlob: f.oldBlob, headBlob: f.newBlob,
      added: f.added, deleted: f.deleted, binary: f.binary, contexts: f.contexts, tier: f.tier
    })),
    flags: scan.flags,
    history: { H1, H2: gf.H2, H3: gf.H3, H4: gf.H4, H5: gf.H5, H6, H7 },
    blast,
    unavailable,
    failedSteps,
    partial: failedSteps.length > 0,
    depth: null,
    runSafety: null
  };
  facts.depth = depthOf(facts);
  facts.runSafety = runSafetyOf(facts);
  return facts;
}

function summary(facts, key) {
  const count = (list, field, values) => Object.fromEntries(values.map((v) => [v, list.filter((x) => x[field] === v).length]));
  const dir = `${ROOT}/${key}`;
  return {
    work_dir: dir,
    facts_file: `${dir}/facts.json`,
    report_file: `${dir}/report.md`,
    depth: facts.depth,
    run_safety: facts.runSafety.verdict,
    flags: count(facts.flags, 'severity', ['block', 'warn', 'info']),
    files: count(facts.files, 'tier', ['HIGH', 'MEDIUM', 'LOW']),
    partial: facts.partial
  };
}

// An exit 1 or 2 must not leave the facts or report of an earlier run looking current.
function dropStaleOutput(key) {
  for (const name of ['facts.json', 'report.md']) fs.rmSync(path.join(workDir(key), name), { force: true });
}

function main(argv) {
  const git = createGit(process.cwd());
  checkRoot(git);
  const args = parseArgs(argv);
  if (args.mode === 'clean') return clean(git, args.target);

  let pr = null;
  let base;
  let head;
  let key;
  if (args.mode === 'pr') {
    key = `pr-${args.number}`;
    dropStaleOutput(key);
    pr = collectPr(git, args.number);
    ({ base, head } = pr);
  } else {
    base = git.rev(args.base);
    head = git.rev(args.head);
    key = `local-${head.slice(0, 7)}`;
    dropStaleOutput(key);
  }
  const mergeBase = git.mergeBase(base, head);
  if (mergeBase === null) throw new Stop('The two commits share no history.');

  const check = selfCheck(git, pr ? base : mergeBase);
  if (!check.ok && !args.ack) {
    print({ self_check: check });
    return 2;
  }

  const facts = collect(git, { range: { base, head, mergeBase }, pr, number: args.number, selfCheck: check });
  writeFile(path.join(workDir(key), 'facts.json'), serialize(facts));
  print(summary(facts, key));
  return 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  const message = error instanceof Stop ? error.message : `review.js failed: ${firstLine(error)}`;
  process.stderr.write(`${visible(message.split('\n')[0])}\n`);
  process.exitCode = 1;
}
