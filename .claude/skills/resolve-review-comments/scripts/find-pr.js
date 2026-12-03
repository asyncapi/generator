// Usage: node .claude/skills/resolve-review-comments/scripts/find-pr.js [<pr number or URL>]
// Finds the asyncapi/generator PR (from the argument, or from the current branch), checks that this
// checkout is ready to work on it, and prints the facts the later steps need as JSON:
// pr_number, pr_title, url, head_branch, head_sha, head_repo, base_ref, push_url, commit_type,
// disclosure_ok, work_dir. On a failed check it prints one line on stderr and exits 1.
const fs = require('node:fs');
const { OWNER, REPO, SLUG, stop, must, lines, repoSlug, workDir, cli } = require('./common.js');

const PR_FIELDS = 'number,title,state,url,body,headRefName,headRefOid,headRepositoryOwner,headRepository,baseRefName,baseRefOid';

function parsePrArgument(argv) {
  if (argv.length > 1) stop('Usage: find-pr.js [<pr number or URL>]');
  if (argv.length === 0) return null;
  const arg = argv[0];
  if ((/^\d+$/).test(arg)) return Number(arg);
  const url = new RegExp(`^https://github\\.com/${OWNER}/${REPO}/pull/(\\d+)(?:[/?#].*)?$`, 'i').exec(arg);
  if (!url) stop(`\`${arg}\` is not a PR number or an ${SLUG} pull request URL.`);
  return Number(url[1]);
}

function findPr(io, prNumber, branch) {
  if (prNumber !== null) {
    const view = io.run('gh', ['pr', 'view', String(prNumber), '-R', SLUG, '--json', PR_FIELDS]);
    if (view.status !== 0) stop(`PR #${prNumber} was not found in ${SLUG}.`);
    const pr = JSON.parse(view.stdout);
    if (pr.state !== 'OPEN') stop(`PR #${prNumber} is ${pr.state.toLowerCase()}; this skill works on open PRs.`);
    return pr;
  }
  if (!branch) stop('HEAD is detached. Check out the PR branch or pass a PR number.');
  // --head matches fork PRs by branch name; `gh pr view` without a number does not.
  const found = JSON.parse(must(io, 'gh', ['pr', 'list', '-R', SLUG, '--state', 'open', '--head', branch, '--json', PR_FIELDS]));
  if (found.length === 0) {
    stop(`No open PR found for branch \`${branch}\`. Create one with \`gh pr create\` or pass a PR number.`);
  }
  if (found.length > 1) {
    const list = found.map((pr) => `  #${pr.number} ${pr.headRepositoryOwner ? pr.headRepositoryOwner.login : 'unknown'}:${pr.headRefName} ${pr.url}`);
    stop(`Several open PRs use branch \`${branch}\`. Pass the PR number.\n${list.join('\n')}`);
  }
  return found[0];
}

function checkCleanTree(io) {
  // Untracked skills are allowed: a skill that is not merged yet may only exist locally.
  const dirty = lines(must(io, 'git', ['status', '--porcelain'])).filter((line) => !line.startsWith('?? .claude/skills/'));
  if (dirty.length > 0) {
    stop(`Working tree is not clean (${dirty.length} changed path(s), first: ${dirty[0].slice(3)}). Commit or stash them first.`);
  }
}

function remotes(io) {
  return lines(must(io, 'git', ['remote', '-v'])).map((line) => {
    const [name, url, kind] = line.split(/\s+/);
    return { name, url, kind };
  });
}

// The ref to diff the branch against: the PR's base branch on the remote that points at
// asyncapi/generator, then on origin (a fork's copy can lag), then the base sha GitHub reports.
function findBaseRef(io, pr, remoteList) {
  const upstream = remoteList.find((remote) => remote.kind === '(fetch)' && repoSlug(remote.url) === SLUG);
  const candidates = [...new Set([upstream && upstream.name, 'origin'].filter(Boolean))].map((name) => `${name}/${pr.baseRefName}`);
  for (const ref of candidates) {
    if (io.run('git', ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]).status === 0) return ref;
  }
  if (io.run('git', ['cat-file', '-e', `${pr.baseRefOid}^{commit}`]).status === 0) return pr.baseRefOid;
  return null;
}

// Same rule as .github/workflows/verify-ai-disclosure.yml: a non-empty `Generated-by:` value or a
// checked "No AI assistance" box, with HTML comments ignored.
function hasDisclosure(body) {
  const stripped = String(body || '').replace(/<!--[\s\S]*?-->/g, '');
  if ((/- \[x\]\s*No AI assistance/i).test(stripped)) return true;
  return [...stripped.matchAll(/Generated-by:[ \t]*([^\n]*)/gi)].some((match) => match[1].replaceAll('`', '').trim().length > 0);
}

function main(argv, io) {
  const prNumber = parsePrArgument(argv);

  if (io.run('gh', ['auth', 'status']).status !== 0) {
    stop('gh is not authenticated. Run `gh auth login` first.');
  }
  const branch = must(io, 'git', ['branch', '--show-current']).trim();
  const pr = findPr(io, prNumber, branch);
  if (!pr.headRepository || !pr.headRepositoryOwner) {
    stop(`The head repository of PR #${pr.number} no longer exists.`);
  }
  const headRepo = `${pr.headRepositoryOwner.login}/${pr.headRepository.name}`;

  checkCleanTree(io);
  if (branch !== pr.headRefName) {
    stop(`On branch \`${branch || '(detached)'}\`, but PR #${pr.number} is on \`${pr.headRefName}\`. Run \`gh pr checkout ${pr.number} -R ${SLUG}\` first.`);
  }
  // Ahead of the PR head is fine (an unpushed earlier run). Behind or diverged is a stale checkout
  // or a branch of the same name from another fork.
  if (io.run('git', ['merge-base', '--is-ancestor', pr.headRefOid, 'HEAD']).status !== 0) {
    stop(`This checkout does not contain the PR head ${pr.headRefOid.slice(0, 7)}. Pull the PR head first.`);
  }

  const remoteList = remotes(io);
  const pushRemote = remoteList.find((remote) => remote.kind === '(push)' && repoSlug(remote.url) === headRepo.toLowerCase());
  const type = (/^([a-z]+)(?:\([^)]*\))?!?:/i).exec(pr.title);
  const dir = workDir(pr.number, io.tmpdir);
  fs.mkdirSync(dir, { recursive: true });

  return {
    pr_number: pr.number,
    pr_title: pr.title,
    url: pr.url,
    head_branch: pr.headRefName,
    head_sha: pr.headRefOid,
    head_repo: headRepo,
    base_ref: findBaseRef(io, pr, remoteList),
    push_url: pushRemote ? pushRemote.url : null,
    commit_type: type ? type[1].toLowerCase() : null,
    disclosure_ok: hasDisclosure(pr.body),
    work_dir: dir,
  };
}

module.exports = { main };

if (require.main === module) cli(main);
