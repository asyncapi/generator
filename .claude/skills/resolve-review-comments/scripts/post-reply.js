// Usage: node .claude/skills/resolve-review-comments/scripts/post-reply.js <threads_file> <item id> <reply file> [--resolve] [--dry-run]
// Posts the text in <reply file> as a reply on the item's review thread, and with --resolve also
// resolves the thread. Prints JSON: id, posted, duplicate, reply_url, resolved (null without
// --resolve), and resolve_error when the resolve was refused. Deletes <reply file> once the reply
// is on the thread. Safe to run again: a reply already on the thread is not posted twice.
const fs = require('node:fs');
const { OWNER, REPO, stop, firstLine, graphql, cli } = require('./common.js');

const BOT = 'coderabbitai';
const THREAD_QUERY = 'query($threadId: ID!) { node(id: $threadId) { ... on PullRequestReviewThread { isResolved first: comments(first: 1) { nodes { author { login } } } recent: comments(last: 100) { nodes { body url } } } } }';
const RESOLVE_MUTATION = 'mutation($threadId: ID!) { resolveReviewThread(input: { threadId: $threadId }) { thread { isResolved } } }';

function parseArguments(argv) {
  const flags = argv.filter((arg) => arg.startsWith('--'));
  const positional = argv.filter((arg) => !arg.startsWith('--'));
  if (positional.length !== 3 || flags.some((flag) => flag !== '--resolve' && flag !== '--dry-run')) {
    stop('Usage: post-reply.js <threads_file> <item id> <reply file> [--resolve] [--dry-run]');
  }
  const [threadsFile, id, replyFile] = positional;
  return { threadsFile, id: Number(id), replyFile, resolve: flags.includes('--resolve'), dryRun: flags.includes('--dry-run') };
}

function readThread(io, threadId) {
  const thread = graphql(io, THREAD_QUERY, { threadId }).node;
  if (!thread) stop(`Review thread ${threadId} no longer exists.`);
  const first = thread.first.nodes[0];
  return {
    isResolved: thread.isResolved,
    openedBy: first && first.author ? first.author.login : 'ghost',
    replies: thread.recent.nodes,
  };
}

function findReply(thread, text) {
  return thread.replies.find((reply) => reply.body.trim() === text) || null;
}

// The reply endpoint is not idempotent, and a request can fail after GitHub stored the comment.
// So a failed POST is followed by a look at the thread, and retried once only if the text is absent.
function postReply(io, args, item, prNumber, text) {
  const endpoint = `repos/${OWNER}/${REPO}/pulls/${prNumber}/comments/${item.comment_db_id}/replies`;
  // The text goes in as a JSON document on stdin: it is never an argument and never shell text.
  const post = () => io.run('gh', ['api', '--method', 'POST', endpoint, '--input', '-'], { input: JSON.stringify({ body: text }) });

  let response = post();
  if (response.status !== 0) {
    const stored = findReply(readThread(io, item.thread_id), text);
    if (stored) return stored.url;
    response = post();
  }
  if (response.status !== 0) {
    stop(`Reply to #${item.id} was not posted: ${firstLine(response.stderr)}. The text is still in ${args.replyFile}.`);
  }
  return JSON.parse(response.stdout).html_url;
}

// Not retried: a refusal means the user may not resolve threads on this PR.
function resolveThread(io, threadId) {
  const resolve = io.run('gh', ['api', 'graphql', '-f', `query=${RESOLVE_MUTATION}`, '-f', `threadId=${threadId}`]);
  const errors = resolve.status === 0 ? JSON.parse(resolve.stdout).errors : null;
  if (resolve.status === 0 && !errors) return { resolved: true };
  return { resolved: false, resolve_error: errors ? errors[0].message : firstLine(resolve.stderr) };
}

function main(argv, io) {
  const args = parseArguments(argv);
  const harvest = JSON.parse(fs.readFileSync(args.threadsFile, 'utf8'));
  const item = harvest.items.find((entry) => entry.id === args.id);
  if (!item) stop(`No item #${argv[1]} in ${args.threadsFile}.`);
  const text = fs.readFileSync(args.replyFile, 'utf8').trim();
  if (text === '') stop(`The reply for #${item.id} is empty.`);

  const humanThread = `#${item.id} is a human thread. Only its reviewer resolves it; reply without --resolve.`;
  if (args.resolve && item.tier !== 1) stop(humanThread);
  const thread = readThread(io, item.thread_id);
  // Asked again from GitHub: the harvest file is a local file and could be stale or edited.
  if (args.resolve && thread.openedBy !== BOT) stop(humanThread);

  const existing = findReply(thread, text);
  if (args.dryRun) {
    return { id: item.id, dry_run: true, would_post: !existing, would_resolve: args.resolve && !thread.isResolved };
  }

  const replyUrl = existing ? existing.url : postReply(io, args, item, harvest.pr_number, text);
  const result = { id: item.id, posted: !existing, duplicate: Boolean(existing), reply_url: replyUrl, resolved: null };

  if (args.resolve && thread.isResolved) result.resolved = true;
  else if (args.resolve) Object.assign(result, resolveThread(io, item.thread_id));

  fs.rmSync(args.replyFile, { force: true });
  return result;
}

module.exports = { main };

if (require.main === module) cli(main);
