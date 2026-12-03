// Usage: node .claude/skills/resolve-review-comments/scripts/harvest-threads.js <pr_number>
// Fetches every review thread on the PR (all pages, all replies), keeps the unresolved ones, and
// writes them in question order to <work_dir>/threads.json. Prints JSON: threads_file, counts, and
// an index of the items without their comment text. Stops without writing on an incomplete fetch.
const fs = require('node:fs');
const path = require('node:path');
const { OWNER, REPO, stop, graphql, workDir, cli } = require('./common.js');

const BOT = 'coderabbitai';
const SEVERITIES = ['Critical', 'Major', 'Minor', 'Trivial'];

const COMMENT_FIELDS = 'pageInfo { hasNextPage endCursor } nodes { author { login } body databaseId url }';
const THREADS_QUERY = `query($owner: String!, $name: String!, $number: Int!, $after: String) { repository(owner: $owner, name: $name) { pullRequest(number: $number) { reviewThreads(first: 50, after: $after) { pageInfo { hasNextPage endCursor } nodes { id isResolved isOutdated path line originalLine startLine originalStartLine comments(first: 100) { ${COMMENT_FIELDS} } } } } } }`;
const COMMENTS_QUERY = `query($threadId: ID!, $after: String) { node(id: $threadId) { ... on PullRequestReviewThread { comments(first: 100, after: $after) { ${COMMENT_FIELDS} } } } }`;

// Collapsible blocks CodeRabbit attaches that are not part of the claim: its own tool runs, and
// prompts written for an agent to follow. The skill never follows those, so they are not kept.
const DROPPED_BLOCKS = /^(analysis chain|supported by static analysis|tools|prompt for ai agents|prompt to fix issue|prompt for all review comments with ai agents)$/i;

// Blanks out fenced code, keeping every offset, so a tag printed inside a code block is not
// mistaken for markup.
function maskFences(text) {
  let fence = null;
  return text.split('\n').map((line) => {
    const run = (/^ {0,3}(`{3,}|~{3,})/).exec(line);
    if (fence) {
      if (run && run[1][0] === fence[0] && run[1].length >= fence.length && line.trim() === run[1]) fence = null;
      return ' '.repeat(line.length);
    }
    if (!run) return line;
    fence = run[1];
    return ' '.repeat(line.length);
  }).join('\n');
}

function removeRanges(text, ranges) {
  let result = '';
  let position = 0;
  for (const [start, end] of [...ranges].sort((a, b) => a[0] - b[0])) {
    if (start < position) continue;
    result += text.slice(position, start);
    position = end;
  }
  return result + text.slice(position);
}

function matchRanges(text, pattern) {
  return [...maskFences(text).matchAll(pattern)].map((match) => [match.index, match.index + match[0].length]);
}

// Ranges of the <details> blocks whose summary is in DROPPED_BLOCKS. Returns none when the tags
// do not pair up, because guessing where a block ends could cut the claim itself.
function droppedBlockRanges(text) {
  const masked = maskFences(text);
  const open = [];
  const blocks = [];
  for (const tag of masked.matchAll(/<details\b[^>]*>|<\/details>/gi)) {
    if (tag[0].startsWith('</')) {
      if (open.length === 0) return [];
      const start = open.pop();
      blocks.push({ start: start.index, bodyStart: start.index + start[0].length, end: tag.index + tag[0].length });
    } else {
      open.push(tag);
    }
  }
  if (open.length > 0) return [];
  return blocks
    .filter((block) => {
      const summary = (/^\s*<summary>([\s\S]*?)<\/summary>/i).exec(masked.slice(block.bodyStart, block.end));
      const label = summary ? summary[1].replace(/<[^>]+>/g, '').replace(/^[^A-Za-z]+/, '').trim() : '';
      return DROPPED_BLOCKS.test(label);
    })
    .map((block) => [block.start, block.end]);
}

// The comment as a person reads it: no agent prompt, no tool output, no hidden markers, no icons.
function cleanBody(body) {
  let text = String(body || '').replaceAll('\r\n', '\n');
  text = removeRanges(text, matchRanges(text, /<!-- ai-agent-prompt:start -->[\s\S]*?<!-- ai-agent-prompt:end -->/g));
  text = removeRanges(text, droppedBlockRanges(text));
  text = removeRanges(text, matchRanges(text, /<!--[\s\S]*?-->|<picture>[\s\S]*?<\/picture>/g));
  return text.replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
}

// CodeRabbit's first line is a tag row, either `_category_ | _severity_ | _effort_` or
// `**severity** · **category** · **effort**`. Anything else is not a header.
function headerLine(cleaned) {
  const first = cleaned.split('\n').find((line) => line.trim() !== '') || '';
  return (/[|·]/).test(first) ? first : null;
}

function parseSeverity(body) {
  const header = headerLine(cleanBody(body));
  // Not \b: the old header wraps each tag in underscores, and "_" counts as a word character.
  const match = header && (/(?<![A-Za-z])(Critical|Major|Minor|Trivial)(?![A-Za-z])/i).exec(header);
  return match ? SEVERITIES.find((severity) => severity.toLowerCase() === match[1].toLowerCase()) : 'n/a';
}

function titleOf(cleaned, tier) {
  const header = tier === 1 ? headerLine(cleaned) : null;
  const rest = cleaned.split('\n').map((line) => line.trim()).filter((line) => line !== '' && line !== (header || '').trim());
  const bold = tier === 1 && rest.map((line) => (/^\*\*([^*]+)\*\*$/).exec(line)).find(Boolean);
  const title = bold ? bold[1] : rest[0] || '';
  return title.length > 100 ? `${title.slice(0, 97)}...` : title;
}

function lineOf(thread) {
  const line = thread.line ?? thread.originalLine;
  if (line === null || line === undefined) return null;
  const start = thread.startLine ?? thread.originalStartLine;
  return start && start !== line ? `${start}-${line}` : String(line);
}

function toItem(thread) {
  const first = thread.comments.nodes[0];
  const author = first.author ? first.author.login : 'ghost';
  const tier = author === BOT ? 1 : 2;
  const comments = thread.comments.nodes.map((comment) => ({
    author: comment.author ? comment.author.login : 'ghost',
    body: cleanBody(comment.body),
  }));
  return {
    tier,
    severity: tier === 1 ? parseSeverity(first.body) : 'n/a',
    path: thread.path,
    line: lineOf(thread),
    is_outdated: thread.isOutdated,
    author,
    title: titleOf(comments[0].body, tier),
    thread_id: thread.id,
    comment_db_id: first.databaseId,
    url: first.url,
    comments,
  };
}

// Question order: CodeRabbit threads by severity, then human threads.
function rank(item) {
  if (item.tier !== 1) return SEVERITIES.length + 1;
  const index = SEVERITIES.indexOf(item.severity);
  return index === -1 ? SEVERITIES.length : index;
}

function fetchThreads(io, prNumber) {
  const threads = [];
  let after = null;
  do {
    const data = graphql(io, THREADS_QUERY, { owner: OWNER, name: REPO, number: prNumber, after });
    const pr = data.repository && data.repository.pullRequest;
    if (!pr) stop(`PR #${prNumber} was not found in ${OWNER}/${REPO}.`);
    threads.push(...pr.reviewThreads.nodes);
    after = pr.reviewThreads.pageInfo.hasNextPage ? pr.reviewThreads.pageInfo.endCursor : null;
  } while (after);

  for (const thread of threads) {
    let page = thread.comments.pageInfo;
    while (page.hasNextPage) {
      const data = graphql(io, COMMENTS_QUERY, { threadId: thread.id, after: page.endCursor });
      thread.comments.nodes.push(...data.node.comments.nodes);
      page = data.node.comments.pageInfo;
    }
  }
  return threads;
}

function main(argv, io) {
  if (argv.length !== 1 || !(/^\d+$/).test(argv[0])) stop('Usage: harvest-threads.js <pr_number>');
  const prNumber = Number(argv[0]);

  const threads = fetchThreads(io, prNumber);
  const open = threads.filter((thread) => !thread.isResolved && thread.comments.nodes.length > 0);
  const items = open.map(toItem).sort((a, b) => rank(a) - rank(b)).map((item, index) => ({ id: index + 1, ...item }));
  const counts = {
    total: threads.length,
    resolved: threads.length - open.length,
    open: open.length,
    tier1: items.filter((item) => item.tier === 1).length,
    tier2: items.filter((item) => item.tier === 2).length,
  };

  const dir = workDir(prNumber, io.tmpdir);
  fs.mkdirSync(dir, { recursive: true });
  const threadsFile = path.posix.join(dir, 'threads.json');
  fs.writeFileSync(threadsFile, `${JSON.stringify({ pr_number: prNumber, counts, items }, null, 2)}\n`);

  return {
    threads_file: threadsFile,
    counts,
    items: items.map(({ id, tier, severity, path: file, line, is_outdated, author, title }) => ({ id, tier, severity, path: file, line, is_outdated, author, title })),
  };
}

module.exports = { main, parseSeverity, cleanBody, titleOf };

if (require.main === module) cli(main);
