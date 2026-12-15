// Usage: node .claude/skills/resolve-review-comments/scripts/harvest-threads.js <pr_number>
// Fetches every review thread on the PR, keeps the unresolved ones, and writes them in question
// order (CodeRabbit by severity, then human threads) to threads.json in a folder of its own outside
// the repository. Prints JSON: work_dir, threads_file, counts. Stops without writing if the fetch is
// incomplete.
const fs = require('node:fs');
const { OWNER, REPO, stop, graphql, workDir, cli } = require('./common.js');

const SEVERITIES = ['Critical', 'Major', 'Minor', 'Trivial'];
const QUERY = 'query($owner: String!, $name: String!, $number: Int!, $after: String) { repository(owner: $owner, name: $name) { pullRequest(number: $number) { reviewThreads(first: 50, after: $after) { pageInfo { hasNextPage endCursor } nodes { id isResolved isOutdated path line originalLine startLine originalStartLine comments(first: 100) { pageInfo { hasNextPage } nodes { author { login } body databaseId url } } } } } } }';

// Markdown code: a fenced block, or an inline span closed by a backtick run of the same length
// before the paragraph ends.
const FENCED = /^[ \t]*(?<fence>`{3,}|~{3,})[^\n]*\n[\s\S]*?^[ \t]*\k<fence>[`~]*[ \t\r]*$/;
const INLINE = /(?<!`)(?<ticks>`+)(?!`)(?:(?!\n[ \t\r]*\n)[\s\S])*?(?<!`)\k<ticks>(?!`)/;
// What a reader does not see or need: CodeRabbit's prompt for agents (the skill never follows
// it), hidden HTML comments, and icons.
const HIDDEN = /<!-- ai-agent-prompt:start -->[\s\S]*?<!-- ai-agent-prompt:end -->|<!--[\s\S]*?-->|<picture>[\s\S]*?<\/picture>/;
// One pass over the body, so whichever starts first wins: markup quoted inside code is part of the
// review's evidence and stays, and a code block inside the agent prompt goes with the prompt.
const CODE_OR_HIDDEN = new RegExp(`${FENCED.source}|${INLINE.source}|${HIDDEN.source}`, 'gm');

// Drops the hidden markup that sits outside Markdown code.
function cleanBody(body) {
  return String(body || '')
    .replace(CODE_OR_HIDDEN, (match, fence, ticks) => (fence || ticks ? match : ''))
    .trim();
}

// CodeRabbit's first line is a row of tags, `_category_ | _severity_ | _effort_` in its older
// format and `**severity** · **category** · **effort**` in its newer one.
function severityOf(body) {
  const header = body.split('\n')[0];
  const match = (/[|·]/).test(header) && (/(?<![A-Za-z])(Critical|Major|Minor|Trivial)(?![A-Za-z])/i).exec(header);
  return match ? SEVERITIES.find((severity) => severity.toLowerCase() === match[1].toLowerCase()) : 'n/a';
}

// Outdated threads have a null `line`; a multi-line comment becomes "<start>-<line>".
function lineOf(thread) {
  const line = thread.line ?? thread.originalLine;
  const start = thread.startLine ?? thread.originalStartLine;
  if (line === null) return null;
  return start && start !== line ? `${start}-${line}` : String(line);
}

function toItem(thread) {
  const comments = thread.comments.nodes.map((comment) => ({
    author: comment.author ? comment.author.login : 'ghost',
    body: cleanBody(comment.body),
  }));
  const tier = comments[0].author === 'coderabbitai' ? 1 : 2;
  return {
    tier,
    severity: tier === 1 ? severityOf(comments[0].body) : 'n/a',
    path: thread.path,
    line: lineOf(thread),
    is_outdated: thread.isOutdated,
    thread_id: thread.id,
    comment_db_id: thread.comments.nodes[0].databaseId,
    url: thread.comments.nodes[0].url,
    comments,
  };
}

// Question order: CodeRabbit threads by severity, then human threads.
function rank(item) {
  if (item.tier === 2) return SEVERITIES.length + 1;
  return item.severity === 'n/a' ? SEVERITIES.length : SEVERITIES.indexOf(item.severity);
}

function main(argv) {
  if (argv.length !== 1 || !(/^\d+$/).test(argv[0])) stop('Usage: harvest-threads.js <pr_number>');
  const prNumber = Number(argv[0]);

  const threads = [];
  let after = null;
  do {
    const page = graphql(QUERY, { owner: OWNER, name: REPO, number: prNumber, after }).repository.pullRequest.reviewThreads;
    threads.push(...page.nodes);
    after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
  } while (after);

  // Resolved threads are dropped below, so a long one cannot make the harvest incomplete.
  const truncated = threads.find((thread) => !thread.isResolved && thread.comments.pageInfo.hasNextPage);
  if (truncated) stop(`A thread on ${truncated.path} has more than 100 comments, so this harvest would be incomplete. Handle PR #${prNumber} by hand.`);

  const open = threads.filter((thread) => !thread.isResolved && thread.comments.nodes.length > 0);
  const items = open.map(toItem).sort((a, b) => rank(a) - rank(b)).map((item, index) => ({ id: index + 1, ...item }));
  const counts = {
    total: threads.length,
    open: items.length,
    tier1: items.filter((item) => item.tier === 1).length,
    tier2: items.filter((item) => item.tier === 2).length,
  };

  // A folder per harvest: a later harvest numbers the items again, and must not replace the file
  // an earlier run asked its questions from. mkdtemp adds a random suffix, so two harvests in the
  // same millisecond still get a folder each.
  const base = workDir(prNumber);
  fs.mkdirSync(base, { recursive: true });
  const dir = fs.mkdtempSync(`${base}/${Date.now()}-`).replaceAll('\\', '/');
  const threadsFile = `${dir}/threads.json`;
  fs.writeFileSync(threadsFile, `${JSON.stringify({ pr_number: prNumber, items }, null, 2)}\n`);
  return { work_dir: dir, threads_file: threadsFile, counts };
}

cli(main);
