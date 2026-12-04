// Shared by the review-pr-security scripts. Not run on its own.
const { Stop } = require('./git.js');
const { scanRange, historyKey } = require('./scan.js');
const { truncate } = require('./paths.js');

const FIX_PATTERN = /fix|security|sanitiz|escap|validat|travers|CVE|inject/i;

const H6_CAP = 300;
const H6_MIN_LENGTH = 8;
const H6_RECENT_DAYS = 90;
const H6_RANGES_PER_BLAME = 50;
const H7_CAP = 40;
const H7_MIN_LENGTH = 20;
const SUBJECT_MAX = 120;
const EVIDENCE_MAX = 160;
const TIER_ORDER = ['HIGH', 'MEDIUM'];
// Checks that describe the PR as a whole; on one commit they say nothing about transient content.
const WHOLE_PR = ['M7', 'M21', 'M23'];

const COMMIT_FORMAT = ['%H', '%P', '%an', '%ae', '%cn', '%ce', '%aI', '%cI', '%s', '%B'].join('%x00');

/**
 * Lists the commits between the merge base and the head, oldest first.
 * @param {object} git Git runner from createGit.
 * @param {string} mergeBase
 * @param {string} head
 * @returns {{sha: string, parents: string[], subject: string, message: string, authorName: string, authorEmail: string, committerName: string, committerEmail: string, authoredAt: string, committedAt: string}[]}
 */
function listCommits(git, mergeBase, head) {
  const shas = git.run(['rev-list', '--reverse', `${mergeBase}..${head}`]).split('\n').filter(Boolean);
  return shas.map((sha) => {
    const out = git.run(['log', '-1', `--format=${COMMIT_FORMAT}`, sha]);
    const [h, parents, authorName, authorEmail, committerName, committerEmail, authoredAt, committedAt, subject, ...rest] = out.split('\0');
    return {
      sha: h,
      parents: parents.split(' ').filter(Boolean),
      subject,
      message: rest.join('\0').replace(/\n$/, ''),
      authorName,
      authorEmail,
      committerName,
      committerEmail,
      authoredAt,
      committedAt
    };
  });
}

/**
 * H1: finds block and warn flags a commit raised that the final diff no longer shows.
 * @param {object} git Git runner from createGit.
 * @param {object[]} commits Output of listCommits.
 * @param {object} riskMap
 * @param {{flags: object[]}} finalScan scanRange result for the whole PR.
 * @returns {{items: {id: string, commit: string, subject: string, flag: object}[], mergeCommits: string[]}}
 */
function transient(git, commits, riskMap, finalScan) {
  const mergeCommits = commits.filter((c) => c.parents.length >= 2).map((c) => c.sha);
  const items = [];
  if (commits.length < 2) return { items, mergeCommits };
  const finalKeys = new Set(finalScan.flags.map(historyKey));
  for (const commit of commits) {
    if (commit.parents.length !== 1) continue;
    const { flags } = scanRange(git, commit.parents[0], commit.sha, riskMap);
    for (const flag of flags) {
      if ((flag.severity === 'block' || flag.severity === 'warn') && !WHOLE_PR.includes(flag.id) && !finalKeys.has(historyKey(flag))) {
        items.push({
          id: 'H1',
          commit: commit.sha,
          subject: truncate(commit.subject, SUBJECT_MAX),
          flag: { ...flag, source: `commit:${commit.sha.slice(0, 7)}` }
        });
      }
    }
  }
  return { items, mergeCommits };
}

function tieredFiles(files, statuses) {
  return TIER_ORDER.flatMap((tier) => files.filter((f) => f.tier === tier && statuses.includes(f.status)));
}

// Turns sorted line numbers into [first, last] runs of consecutive numbers.
function toRanges(numbers) {
  const ranges = [];
  for (const n of numbers) {
    const last = ranges[ranges.length - 1];
    if (last && n === last[1] + 1) last[1] = n;
    else ranges.push([n, n]);
  }
  return ranges;
}

// Parses `blame --porcelain` output into per-commit info and the number of blamed lines per commit.
function parseBlame(out, info, counts) {
  let current = null;
  for (const text of out.split('\n')) {
    const header = text.match(/^([0-9a-f]{40}) \d+ \d+(?: \d+)?$/);
    if (header) {
      current = header[1];
      counts.set(current, (counts.get(current) || 0) + 1);
      if (!info.has(current)) info.set(current, {});
    } else if (current && text.startsWith('summary ')) {
      info.get(current).subject = text.slice('summary '.length);
    } else if (current && text.startsWith('committer-time ')) {
      info.get(current).time = Number(text.slice('committer-time '.length));
    }
  }
}

/**
 * H6: finds which commit introduced the lines a PR removes, keeping fixes and recent changes.
 * @param {object} git Git runner from createGit.
 * @param {string} mergeBase
 * @param {object[]} files Classified files of the PR.
 * @param {string} headCommittedAt ISO date of the head commit; "recent" is measured from it.
 * @returns {{items: object[], cap: number, minLength: number, skipped: number, failed: {file: string, reason: string}[]}}
 * @throws {Stop} When headCommittedAt is not a readable date.
 */
function removedOrigins(git, mergeBase, files, headCommittedAt) {
  const headTime = Date.parse(headCommittedAt);
  if (!Number.isFinite(headTime)) throw new Stop('The head commit has no readable date.');
  const recentFrom = headTime - H6_RECENT_DAYS * 24 * 60 * 60 * 1000;
  const items = [];
  const failed = [];
  let budget = H6_CAP;
  let skipped = 0;

  for (const file of tieredFiles(files, ['M', 'D', 'R'])) {
    const numbers = file.removedLines
      .filter((l) => l.text.replace(/\s/g, '').length >= H6_MIN_LENGTH)
      .map((l) => l.line)
      .sort((a, b) => a - b);
    const taken = numbers.slice(0, Math.max(budget, 0));
    skipped += numbers.length - taken.length;
    budget -= taken.length;
    if (taken.length === 0) continue;

    const info = new Map();
    const counts = new Map();
    const ranges = toRanges(taken);
    const blamePath = file.oldPath || file.path;
    // Why: blame fails for a path the merge base lacks or a range past its end; that is no information, not a crash.
    const blame = (group) => {
      const args = ['blame', '--porcelain'];
      for (const [a, b] of group) args.push('-L', `${a},${b}`);
      const out = git.run([...args, mergeBase, '--', blamePath], { allowFail: true });
      if (out !== null) parseBlame(out, info, counts);
      return out !== null;
    };
    let blameFailed = false;
    for (let i = 0; i < ranges.length; i += H6_RANGES_PER_BLAME) {
      const group = ranges.slice(i, i + H6_RANGES_PER_BLAME);
      // One bad range must not hide the rest of its batch, so a failed batch is retried range by range.
      if (!blame(group)) {
        for (const range of group) {
          if (!blame([range])) blameFailed = true;
        }
      }
    }
    if (blameFailed) failed.push({ file: file.path, reason: 'blame failed' });
    for (const [sha, count] of counts) {
      const { subject = '', time } = info.get(sha);
      const bySubject = FIX_PATTERN.test(subject);
      const byTime = Number.isFinite(time) && Number.isFinite(recentFrom) && time * 1000 > recentFrom;
      if (!bySubject && !byTime) continue;
      items.push({
        id: 'H6',
        file: file.path,
        commit: sha,
        subject: truncate(subject, SUBJECT_MAX),
        date: Number.isFinite(time) ? new Date(time * 1000).toISOString() : '',
        lines: count,
        reason: bySubject && byTime ? 'both' : bySubject ? 'subject' : 'recent'
      });
    }
  }
  return { items, cap: H6_CAP, minLength: H6_MIN_LENGTH, skipped, failed };
}

/**
 * H7: finds added lines that a fix commit on the merge base's history once removed.
 * @param {object} git Git runner from createGit.
 * @param {string} mergeBase
 * @param {object[]} files Classified files of the PR.
 * @param {object[]} flags Flags of the PR scan; flagged lines are looked at first.
 * @returns {{items: object[], cap: number, minLength: number, skipped: number, failed: {file: string, reason: string}[]}}
 */
function reintroduced(git, mergeBase, files, flags) {
  const flagged = new Set(flags.filter((f) => f.line !== undefined).map((f) => `${f.file}|${f.line}`));
  const candidates = [];
  for (const file of tieredFiles(files, ['A', 'M', 'R', 'C', 'T'])) {
    for (const l of file.addedLines) {
      const text = l.text.trim();
      if (text.length >= H7_MIN_LENGTH) {
        candidates.push({ file, line: l.line, text, flagged: flagged.has(`${file.path}|${l.line}`) });
      }
    }
  }
  candidates.sort((a, b) => (a.flagged === b.flagged ? b.text.length - a.text.length : a.flagged ? -1 : 1));
  const taken = candidates.slice(0, H7_CAP);

  const baseText = new Map();
  const items = [];
  const failed = [];
  for (const c of taken) {
    const basePath = c.file.oldPath || c.file.path;
    if (!baseText.has(basePath)) baseText.set(basePath, git.show(mergeBase, basePath));
    const before = baseText.get(basePath);
    if (before !== null && before.includes(c.text)) continue;
    // Why: the pickaxe string is PR text; it is one argv element and git may still reject it, which means no information.
    const out = git.run(['log', `-S${c.text}`, '--format=%H%x00%cI%x00%s', mergeBase, '--', basePath], { allowFail: true });
    if (out === null) {
      if (!failed.some((f) => f.file === c.file.path)) failed.push({ file: c.file.path, reason: 'history search failed' });
      continue;
    }
    const first = out.split('\n').find(Boolean);
    if (!first) continue;
    const [commit, date, ...subjectParts] = first.split('\0');
    const subject = subjectParts.join('\0');
    if (!FIX_PATTERN.test(subject)) continue;
    items.push({
      id: 'H7',
      file: c.file.path,
      line: c.line,
      evidence: truncate(c.text, EVIDENCE_MAX),
      removedBy: { commit, subject: truncate(subject, SUBJECT_MAX), date }
    });
  }
  return { items, cap: H7_CAP, minLength: H7_MIN_LENGTH, skipped: candidates.length - taken.length, failed };
}

module.exports = { FIX_PATTERN, listCommits, transient, removedOrigins, reintroduced };
