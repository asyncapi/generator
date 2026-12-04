// Shared by the review-pr-security scripts. Not run on its own.

const CARE_CONTEXTS = ['install', 'maintainer-exec', 'agent', 'editor-git'];

// A step that does not apply is null; a step that failed is also named in facts.failedSteps.
const h1Items = (facts) => (facts.history.H1 && facts.history.H1.items) || [];
const h2Entries = (facts) => facts.history.H2 || [];

/**
 * Triage depth (spec 7.9 step 6). A force-push that is not inspectable does not raise it; it is a coverage line.
 * A step that failed makes it Deep, because its evidence is missing rather than absent.
 * @param {{files: {tier: string}[], flags: {severity: string}[], history: object, failedSteps?: string[]}} facts
 * @returns {'Quick'|'Standard'|'Deep'}
 */
function depthOf(facts) {
  const h3 = facts.history.H3;
  if ((facts.failedSteps || []).length > 0
    || facts.files.some((f) => f.tier === 'HIGH')
    || facts.flags.some((f) => f.severity === 'block')
    || h1Items(facts).length > 0
    || h2Entries(facts).some((e) => e.flags.length > 0)
    || (h3 && h3.commits.length > 0)) return 'Deep';
  if (facts.files.every((f) => f.tier === 'LOW') && facts.flags.length === 0) return 'Quick';
  return 'Standard';
}

/**
 * Run-safety verdict (spec 7.10), decided from the final diff's flags only. History flags (H1, H2) raise
 * the depth and are reported, but they describe content the final tree does not hold.
 * @param {{files: {path: string, contexts: string[]}[], flags: object[]}} facts
 * @returns {{verdict: 'DO NOT RUN'|'RUN WITH CARE'|'OK TO RUN', reasons: object[]}} The reasons are the flags behind the verdict.
 */
function runSafetyOf(facts) {
  const blocks = facts.flags.filter((f) => f.severity === 'block');
  if (blocks.length > 0) return { verdict: 'DO NOT RUN', reasons: blocks };

  const contextsOf = new Map(facts.files.map((f) => [f.path, f.contexts || []]));
  const care = facts.flags.filter((f) => f.severity === 'warn'
    && (contextsOf.get(f.file) || []).some((c) => CARE_CONTEXTS.includes(c)));
  if (care.length > 0) return { verdict: 'RUN WITH CARE', reasons: care };
  return { verdict: 'OK TO RUN', reasons: [] };
}

module.exports = { depthOf, runSafetyOf };
