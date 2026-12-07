// Usage: node .claude/skills/resolve-review-comments/scripts/post-reply.js <threads_file> <item id> <reply file> [--resolve] [--dry-run]
// Posts the text in <reply file> as a reply on the item's review thread, and with --resolve also
// resolves the thread. Prints JSON: id, posted, duplicate, reply_url, resolved (null without
// --resolve), and resolve_error when the resolve was refused. Deletes <reply file> once the reply
// is on the thread. Safe to run again: a reply already on the thread is not posted twice.
// --dry-run reads the thread and reports what would happen, without posting or resolving.
const fs = require('node:fs');
const { OWNER, REPO, stop, run, graphql, cli } = require('./common.js');

const THREAD_QUERY = 'query($threadId: ID!) { viewer { login } node(id: $threadId) { ... on PullRequestReviewThread { isResolved first: comments(first: 1) { nodes { author { login } } } recent: comments(last: 100) { totalCount nodes { author { login } body url } } } } }';
const RESOLVE_MUTATION = 'mutation($threadId: ID!) { resolveReviewThread(input: { threadId: $threadId }) { thread { isResolved } } }';

function readThread(threadId) {
  const data = graphql(THREAD_QUERY, { threadId });
  const thread = data.node;
  if (!thread) stop(`Review thread ${threadId} no longer exists.`);
  const first = thread.first.nodes[0];
  return {
    isResolved: thread.isResolved,
    openedBy: first && first.author ? first.author.login : 'ghost',
    viewer: data.viewer.login,
    commentCount: thread.recent.totalCount,
    replies: thread.recent.nodes,
  };
}

// The same limit as the harvest: only the last 100 comments are read, so an earlier reply could be missed.
function stopOnLongThread(thread, id) {
  if (thread.commentCount > 100) {
    stop(`The thread of #${id} has more than 100 comments, so a reply already on it could be missed. Reply to it by hand.`);
  }
}

// Only a comment the signed-in user wrote counts: the same text from someone else is not our reply.
function findReply(thread, text) {
  return thread.replies.find((reply) => reply.author && reply.author.login === thread.viewer && reply.body.trim() === text);
}

// The reply endpoint is not idempotent, and a request can fail after GitHub stored the comment.
// So every failed POST is followed by a look at the thread, and retried once only if the text is absent.
function postReply(prNumber, item, text, replyFile) {
  const endpoint = `repos/${OWNER}/${REPO}/pulls/${prNumber}/comments/${item.comment_db_id}/replies`;
  let error = '';
  for (let attempt = 1; attempt <= 2; attempt++) {
    // The text goes in as a JSON document on stdin: it is never an argument and never shell text.
    const response = run('gh', ['api', '--method', 'POST', endpoint, '--input', '-'], JSON.stringify({ body: text }));
    if (response.ok) return JSON.parse(response.stdout).html_url;
    const stored = findReply(readThread(item.thread_id), text);
    if (stored) return stored.url;
    error = response.error;
  }
  return stop(`Reply to #${item.id} was not posted: ${error}. The text is still in ${replyFile}.`);
}

function main(argv) {
  const flags = argv.filter((arg) => arg.startsWith('--'));
  const positional = argv.filter((arg) => !arg.startsWith('--'));
  const [threadsFile, id, replyFile] = positional;
  if (positional.length !== 3 || flags.some((flag) => flag !== '--resolve' && flag !== '--dry-run')) {
    stop('Usage: post-reply.js <threads_file> <item id> <reply file> [--resolve] [--dry-run]');
  }
  const resolve = flags.includes('--resolve');

  const harvest = JSON.parse(fs.readFileSync(threadsFile, 'utf8'));
  const item = harvest.items.find((entry) => String(entry.id) === id);
  if (!item) stop(`No item #${id} in ${threadsFile}.`);
  const text = fs.readFileSync(replyFile, 'utf8').trim();
  if (text === '') stop(`The reply for #${id} is empty.`);

  const thread = readThread(item.thread_id);
  stopOnLongThread(thread, id);
  // Asked from GitHub, not from the harvest file, which is a local file and could be stale.
  if (resolve && thread.openedBy !== 'coderabbitai') {
    stop(`#${id} is a human thread. Only its reviewer resolves it; reply without --resolve.`);
  }
  const existing = findReply(thread, text);
  if (flags.includes('--dry-run')) {
    return { id: item.id, dry_run: true, would_post: !existing, would_resolve: resolve && !thread.isResolved };
  }

  const replyUrl = existing ? existing.url : postReply(harvest.pr_number, item, text, replyFile);
  const result = { id: item.id, posted: !existing, duplicate: Boolean(existing), reply_url: replyUrl, resolved: null };
  if (resolve && thread.isResolved) {
    result.resolved = true;
  } else if (resolve) {
    // Not retried here. The error may be a refusal (the user may not resolve threads on this PR)
    // or a transient failure; the caller reads resolve_error and decides.
    const response = run('gh', ['api', 'graphql', '-f', `query=${RESOLVE_MUTATION}`, '-f', `threadId=${item.thread_id}`]);
    result.resolved = response.ok;
    if (!response.ok) result.resolve_error = response.error;
  }
  fs.rmSync(replyFile, { force: true });
  return result;
}

cli(main);
