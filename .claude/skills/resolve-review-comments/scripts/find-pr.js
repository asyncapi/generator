// Usage: node .claude/skills/resolve-review-comments/scripts/find-pr.js [<pr number or URL>]
// Finds the asyncapi/generator PR (from the argument, or from the current branch) and checks that
// this checkout is ready to work on it. Prints JSON: pr_number, pr_title, head_branch, head_sha,
// head_repo, base_ref, push_url. On a failed check it prints one line on stderr and exits 1.
const { OWNER, REPO, stop, run, must, cli } = require('./common.js');

const SLUG = `${OWNER}/${REPO}`;
const FIELDS = 'number,title,state,headRefName,headRefOid,headRepositoryOwner,headRepository,baseRefName,baseRefOid';

// Reduces a GitHub remote URL to lowercase "owner/repo", or null when it is not a github.com URL.
function repoSlug(url) {
  const match = (/^(?:git@github\.com:|ssh:\/\/git@github\.com\/|https:\/\/github\.com\/)([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i).exec(url);
  return match ? `${match[1]}/${match[2]}`.toLowerCase() : null;
}

function findPr(arg, branch) {
  if (arg) {
    const match = new RegExp(`^(?:https://github\\.com/${SLUG}/pull/)?(\\d+)(?:[/?#].*)?$`, 'i').exec(arg);
    if (!match) stop(`\`${arg}\` is not a PR number or an ${SLUG} pull request URL.`);
    const view = run('gh', ['pr', 'view', match[1], '-R', SLUG, '--json', FIELDS]);
    if (!view.ok) stop(`PR #${match[1]} was not found in ${SLUG}.`);
    const pr = JSON.parse(view.stdout);
    if (pr.state !== 'OPEN') stop(`PR #${pr.number} is ${pr.state.toLowerCase()}; this skill works on open PRs.`);
    return pr;
  }
  if (!branch) stop('HEAD is detached. Check out the PR branch or pass a PR number.');
  // --head matches fork PRs by branch name; `gh pr view` without a number does not.
  const found = JSON.parse(must('gh', ['pr', 'list', '-R', SLUG, '--state', 'open', '--head', branch, '--json', FIELDS]));
  if (found.length === 0) stop(`No open PR found for branch \`${branch}\`. Create one with \`gh pr create\` or pass a PR number.`);
  if (found.length > 1) stop(`Several open PRs use branch \`${branch}\`: ${found.map((pr) => `#${pr.number}`).join(', ')}. Pass the PR number.`);
  return found[0];
}

function main(argv) {
  if (argv.length > 1) stop('Usage: find-pr.js [<pr number or URL>]');
  if (!run('gh', ['auth', 'status']).ok) stop('gh is not authenticated. Run `gh auth login` first.');

  const branch = must('git', ['branch', '--show-current']).trim();
  const pr = findPr(argv[0], branch);
  if (!pr.headRepository || !pr.headRepositoryOwner) stop(`The head repository of PR #${pr.number} no longer exists.`);
  const headRepo = `${pr.headRepositoryOwner.login}/${pr.headRepository.name}`;

  // Untracked skills are allowed: a skill that is not merged yet may only exist locally.
  // --untracked-files is passed because status.showUntrackedFiles=no would hide every untracked file.
  const dirty = must('git', ['status', '--porcelain', '--untracked-files=all']).split('\n').filter((line) => line.trim() && !line.startsWith('?? .claude/skills/'));
  if (dirty.length > 0) stop(`Working tree is not clean (${dirty.length} changed path(s), first: ${dirty[0].slice(3)}). Commit or stash them first.`);
  if (branch !== pr.headRefName) {
    stop(`On branch \`${branch || '(detached)'}\`, but PR #${pr.number} is on \`${pr.headRefName}\`. Run \`gh pr checkout ${pr.number} -R ${SLUG}\` first.`);
  }
  // Ahead of the PR head is fine (an unpushed earlier run). Behind or diverged is a stale checkout
  // or a branch of the same name from another fork.
  if (!run('git', ['merge-base', '--is-ancestor', pr.headRefOid, 'HEAD']).ok) {
    stop(`This checkout does not contain the PR head ${pr.headRefOid.slice(0, 7)}. Pull the PR head first.`);
  }

  const remotes = must('git', ['remote', '-v']).split('\n').filter(Boolean).map((line) => {
    const [name, url, kind] = line.trim().split(/\s+/);
    return { name, url, kind };
  });
  // An exact owner/repo match: "octo/generator" must not match a remote for "octo/generator-mirror".
  const push = remotes.find((remote) => remote.kind === '(push)' && repoSlug(remote.url) === headRepo.toLowerCase());
  // The PR's base branch on the remote that points at asyncapi/generator, else the base sha.
  const upstream = remotes.find((remote) => repoSlug(remote.url) === SLUG);
  const upstreamRef = upstream && `${upstream.name}/${pr.baseRefName}`;
  let baseRef = null;
  if (upstreamRef && run('git', ['rev-parse', '--verify', '--quiet', `${upstreamRef}^{commit}`]).ok) baseRef = upstreamRef;
  else if (run('git', ['cat-file', '-e', `${pr.baseRefOid}^{commit}`]).ok) baseRef = pr.baseRefOid;

  return {
    pr_number: pr.number,
    pr_title: pr.title,
    head_branch: pr.headRefName,
    head_sha: pr.headRefOid,
    head_repo: headRepo,
    base_ref: baseRef,
    push_url: push ? push.url : null,
  };
}

cli(main);
