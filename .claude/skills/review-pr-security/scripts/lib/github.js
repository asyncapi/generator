// Shared by the review-pr-security scripts. Not run on its own.
const { Stop, gh } = require('./git.js');
const { scanRange, flagKey } = require('./scan.js');
const { truncate } = require('./paths.js');

const REPO = 'asyncapi/generator';
const COMMIT_CAP = 250;
const TIMELINE_CAP = 100;
const CLOSED_LIMIT = 10;
const LOGIN_PATTERN = /^[A-Za-z0-9][A-Za-z0-9-]*$/;
const SHA_PATTERN = /^[0-9a-f]{40}$/;

const QUERY = `query($number: Int!) {
  repository(owner: "asyncapi", name: "generator") {
    pullRequest(number: $number) {
      number title body url state isCrossRepository baseRefName baseRefOid headRefName headRefOid authorAssociation
      author { login ... on User { createdAt } }
      labels(first: 50) { nodes { name } }
      timelineItems(itemTypes: [HEAD_REF_FORCE_PUSHED_EVENT], first: ${TIMELINE_CAP}) {
        nodes { ... on HeadRefForcePushedEvent { createdAt actor { login } beforeCommit { oid } afterCommit { oid } } }
      }
    }
  }
}`;

// `gh api --paginate --slurp` prints one JSON array holding each page.
function pages(args) {
  const out = JSON.parse(gh(['api', ...args, '--paginate', '--slurp']));
  return out.flat();
}

function search(query) {
  return JSON.parse(gh(['api', '-X', 'GET', 'search/issues', '-f', `q=${query}`, '-f', `per_page=${CLOSED_LIMIT}`, '-f', 'sort=created', '-f', 'order=desc']));
}

/**
 * Reads everything GitHub knows about a pull request. The only function here that calls gh.
 * @param {number} number
 * @returns {object} Raw pull request data, to be passed to normalizePr.
 * @throws {Stop} When the PR does not exist or gh fails.
 */
function fetchPr(number) {
  const notFound = new Stop(`PR #${number} not found on ${REPO}.`);
  let out;
  try {
    out = gh(['api', 'graphql', '-f', `query=${QUERY}`, '-F', `number=${number}`]);
  } catch (error) {
    if (error instanceof Stop && /Could not resolve to a PullRequest/i.test(error.message)) throw notFound;
    throw error;
  }
  const graphql = JSON.parse(out).data.repository.pullRequest;
  if (!graphql) throw notFound;

  const raw = {
    graphql,
    commits: pages([`repos/${REPO}/pulls/${number}/commits`]),
    reviews: pages([`repos/${REPO}/pulls/${number}/reviews`]),
    mergedCount: null,
    closedUnmergedCount: 0,
    closedUnmerged: [],
    closedFiles: {}
  };
  const login = graphql.author && graphql.author.login;
  if (!login || !LOGIN_PATTERN.test(login)) return raw;

  raw.mergedCount = search(`repo:${REPO} type:pr is:merged author:${login}`).total_count;
  const closed = search(`repo:${REPO} type:pr is:closed is:unmerged author:${login}`);
  raw.closedUnmergedCount = closed.total_count;
  raw.closedUnmerged = (closed.items || []).slice(0, CLOSED_LIMIT).map((i) => ({ number: i.number, title: i.title, closed_at: i.closed_at }));
  for (const item of raw.closedUnmerged) {
    try {
      raw.closedFiles[item.number] = pages([`repos/${REPO}/pulls/${item.number}/files`]).map((f) => f.filename);
    } catch (error) {
      if (!(error instanceof Stop)) throw error;
      raw.closedFiles[item.number] = null;
    }
  }
  return raw;
}

/**
 * @param {string} text CODEOWNERS contents.
 * @returns {string[]} Lower-cased user handles without "@", deduplicated. Teams are skipped.
 */
function parseCodeowners(text) {
  const handles = new Set();
  for (const line of text.split('\n')) {
    const tokens = line.replace(/#.*/, '').trim().split(/\s+/).slice(1);
    for (const token of tokens) {
      if (token.startsWith('@') && !token.includes('/')) handles.add(token.slice(1).toLowerCase());
    }
  }
  return [...handles];
}

const str = (value, max) => (typeof value === 'string' ? truncate(value, max) : null);

function emailParts(email) {
  if (typeof email !== 'string' || !email.includes('@')) return { local: null, domain: null };
  const at = email.lastIndexOf('@');
  return { local: email.slice(0, at).toLowerCase(), domain: truncate(email.slice(at + 1), 100) };
}

function normalizeCommit(c, maintainers) {
  const author = (c.commit && c.commit.author) || {};
  const committer = (c.commit && c.commit.committer) || {};
  const login = str(c.author && c.author.login, 100);
  const email = emailParts(author.email);
  const name = typeof author.name === 'string' ? author.name.toLowerCase() : null;
  const candidates = [name, email.local, login && login.toLowerCase()];
  return {
    sha: c.sha,
    login,
    authorName: str(author.name, 100),
    authorEmailDomain: email.domain,
    committerEmailDomain: emailParts(committer.email).domain,
    authoredAt: author.date || null,
    committedAt: committer.date || null,
    verified: Boolean(c.commit && c.commit.verification && c.commit.verification.verified),
    subject: truncate(String((c.commit && c.commit.message) || '').split('\n')[0], 120),
    maintainerMatch: candidates.find((v) => v && maintainers.includes(v)) || null
  };
}

/**
 * Turns raw GitHub data into bounded, address-free facts.
 * @param {object} raw From fetchPr.
 * @param {string[]} maintainers From parseCodeowners.
 * @returns {{pr: object, commits: object[], reviews: object[], forcePushes: object[], standing: object, unavailable: string[]}}
 */
function normalizePr(raw, maintainers) {
  const g = raw.graphql;
  const unavailable = [];
  if (raw.commits.length === COMMIT_CAP) unavailable.push(`commits beyond ${COMMIT_CAP}`);
  const events = ((g.timelineItems && g.timelineItems.nodes) || []).filter(Boolean);
  if (events.length === TIMELINE_CAP) unavailable.push(`force-push events beyond ${TIMELINE_CAP}`);

  const closedUnmerged = raw.closedUnmerged.map((c) => {
    const files = raw.closedFiles[c.number];
    if (!files) unavailable.push(`files of closed PR #${c.number}`);
    return {
      number: c.number,
      title: truncate(String(c.title), 200),
      closedAt: c.closed_at,
      files: (files || []).map((f) => truncate(String(f), 200))
    };
  });

  return {
    pr: {
      number: g.number,
      title: truncate(String(g.title || ''), 200),
      body: truncate(String(g.body || ''), 2000),
      url: g.url,
      state: g.state,
      isFork: Boolean(g.isCrossRepository),
      baseRef: str(g.baseRefName, 100),
      baseSha: g.baseRefOid,
      headRef: str(g.headRefName, 100),
      headSha: g.headRefOid,
      labels: ((g.labels && g.labels.nodes) || []).map((l) => truncate(String(l.name), 100)),
      author: {
        login: str(g.author && g.author.login, 100),
        association: g.authorAssociation,
        createdAt: (g.author && g.author.createdAt) || null
      }
    },
    commits: raw.commits.map((c) => normalizeCommit(c, maintainers)),
    reviews: raw.reviews.map((r) => ({
      login: str(r.user && r.user.login, 100),
      state: r.state,
      commitId: r.commit_id,
      submittedAt: r.submitted_at || null
    })),
    forcePushes: events.map((e, i) => ({
      k: i + 1,
      at: e.createdAt,
      actor: str(e.actor && e.actor.login, 100),
      before: (e.beforeCommit && e.beforeCommit.oid) || null,
      after: (e.afterCommit && e.afterCommit.oid) || null
    })),
    standing: {
      association: g.authorAssociation,
      accountCreatedAt: (g.author && g.author.createdAt) || null,
      mergedCount: raw.mergedCount,
      closedUnmergedCount: raw.closedUnmergedCount,
      closedUnmerged
    },
    unavailable
  };
}

/**
 * Lists the commits pushed after the latest approving review.
 * @param {object} git Git runner from createGit.
 * @param {string} headSha
 * @param {{sha: string, subject: string}[]} commits
 * @param {{state: string, commitId: string, submittedAt: (string|null)}[]} reviews
 * @returns {({approvedAt: (string|null), approvedCommit: string, approvedCommitMissing: boolean, commits: {sha: string, subject: string, files: string[]}[]}|null)} Null without an approval.
 */
function commitsAfterApproval(git, headSha, commits, reviews) {
  const approvals = reviews.filter((r) => r.state === 'APPROVED');
  if (approvals.length === 0) return null;
  const latest = approvals.reduce((a, b) => (String(b.submittedAt) >= String(a.submittedAt) ? b : a));
  const approved = latest.commitId;
  const exists = SHA_PATTERN.test(approved) && git.run(['cat-file', '-e', `${approved}^{commit}`], { allowFail: true }) !== null;

  const later = exists
    ? commits.filter((c) => c.sha !== approved && !git.isAncestor(c.sha, approved))
    : commits;
  return {
    approvedAt: latest.submittedAt,
    approvedCommit: approved,
    approvedCommitMissing: !exists,
    commits: later.map((c) => {
      const out = SHA_PATTERN.test(c.sha) ? git.run(['show', '--format=', '--name-only', '-z', '--no-renames', c.sha], { allowFail: true }) : null;
      return { sha: c.sha, subject: c.subject, files: out === null ? [] : out.split('\0').filter(Boolean).map((f) => truncate(f, 200)) };
    })
  };
}

/**
 * Identity facts (H4) from the normalized PR and commits.
 * @param {{author: {login: (string|null)}}} pr
 * @param {object[]} commits
 * @returns {{id: 'H4', kind: string, commit: string, detail: string}[]}
 */
function identityFacts(pr, commits) {
  const out = [];
  const authorLogin = pr.author.login;
  const same = (a, b) => a !== null && b !== null && a.toLowerCase() === b.toLowerCase();
  commits.forEach((c, i) => {
    const add = (kind, detail) => out.push({ id: 'H4', kind, commit: c.sha, detail });
    if (c.login && !same(c.login, authorLogin)) {
      add('other-login', `commit login ${c.login} differs from PR author ${authorLogin === null ? '(deleted account)' : authorLogin}`);
    }
    if (c.maintainerMatch && !c.verified && !same(c.maintainerMatch, authorLogin)) {
      add('maintainer-unverified', `commit matches maintainer ${c.maintainerMatch} but its signature is not verified`);
    }
    if (c.authorEmailDomain && c.committerEmailDomain && c.authorEmailDomain !== c.committerEmailDomain && c.committerEmailDomain !== 'github.com') {
      add('committer-differs', `author email domain ${c.authorEmailDomain}, committer email domain ${c.committerEmailDomain}`);
    }
    const previous = commits[i - 1];
    if (previous && c.committedAt && previous.committedAt && Date.parse(c.committedAt) < Date.parse(previous.committedAt)) {
      add('date-order', `committed ${c.committedAt}, before the previous commit (${previous.committedAt})`);
    }
  });
  return out;
}

/**
 * Fetches each force-pushed-away commit that is still readable and scans it.
 * @param {object} git Git runner from createGit.
 * @param {number} number PR number.
 * @param {{k: number, at: string, before: (string|null)}[]} forcePushes
 * @param {string} baseSha
 * @param {string} fetchUrl Where to fetch from.
 * @param {object} riskMap
 * @param {{flags: object[]}} finalScan Scan of the final diff, whose flags are not repeated.
 * @returns {{k: number, at: string, inspectable: boolean, flags: object[]}[]}
 */
function inspectForcePushes(git, number, forcePushes, baseSha, fetchUrl, riskMap, finalScan) {
  if (!Number.isInteger(number) || String(fetchUrl).startsWith('-')) throw new Stop('Refusing to fetch with an unusable PR number or URL.');
  const final = new Set(finalScan.flags.map(flagKey));
  return forcePushes.map(({ k, at, before }) => {
    const none = { k, at, inspectable: false, flags: [] };
    if (typeof before !== 'string' || !SHA_PATTERN.test(before)) return none;
    const fetched = git.run(['fetch', '--no-tags', '--no-recurse-submodules', fetchUrl, `+${before}:refs/pr-security/${number}/fp-${k}`], { allowFail: true });
    if (fetched === null) return none;
    const mergeBase = git.mergeBase(baseSha, before);
    if (mergeBase === null) return none;
    const flags = scanRange(git, mergeBase, before, riskMap).flags
      .filter((f) => !final.has(flagKey(f)))
      .map((f) => ({ ...f, source: `force-push:${k}` }));
    return { k, at, inspectable: true, flags };
  });
}

/**
 * @param {{closedUnmerged: {number: number, title: string, closedAt: string, files: string[]}[]}} standing
 * @param {string[]} highPaths
 * @returns {{number: number, title: string, closedAt: string, paths: string[]}[]} Earlier closed PRs that touched any of the paths.
 */
function earlierClosed(standing, highPaths) {
  const high = new Set(highPaths);
  return standing.closedUnmerged
    .map((c) => ({ number: c.number, title: c.title, closedAt: c.closedAt, paths: c.files.filter((f) => high.has(f)) }))
    .filter((c) => c.paths.length > 0);
}

module.exports = { fetchPr, parseCodeowners, normalizePr, commitsAfterApproval, identityFacts, inspectForcePushes, earlierClosed };
