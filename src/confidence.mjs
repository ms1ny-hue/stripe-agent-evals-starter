// One-sided exact binomial upper limit (Clopper-Pearson).
// Assumes independent, representative Bernoulli trials with a common failure probability.
// Repeated fixed synthetic fixtures do not satisfy those assumptions.
const logAdd = (a, b) => {
  const max = Math.max(a, b);
  return max === -Infinity ? max : max + Math.log1p(Math.exp(Math.min(a, b) - max));
};
// O(k) terms in log space, with a complementary upper tail when k is large.
const lowerTail = (k, n, p) => {
  if (p === 0 || k >= n) return 1;
  if (p === 1 || k < 0) return 0;
  const ratio = Math.log(p) - Math.log1p(-p);
  let term = n * Math.log1p(-p), sum = term;
  for (let i = 1; i <= k; i++) {
    term += Math.log(n - i + 1) - Math.log(i) + ratio;
    sum = logAdd(sum, term);
  }
  return Math.min(1, Math.exp(sum));
};
const atMost = (k, n, p) => k <= n - k - 1 ? lowerTail(k, n, p) : 1 - lowerTail(n - k - 1, n, 1 - p);

export function worstRate(tests, mistakes = 0, sure = 0.95) {
  if (!Number.isSafeInteger(tests) || tests < 0 || !Number.isSafeInteger(mistakes) || mistakes < 0 || mistakes > tests || !(sure > 0 && sure < 1)) throw new RangeError('Invalid binomial inputs.');
  if (!tests || mistakes >= tests) return 1;
  if (!mistakes) return -Math.expm1(Math.log1p(-sure) / tests);
  let lo = mistakes / tests, hi = 1;
  for (let i = 0; i < 50; i++) { const mid = (lo + hi) / 2; if (atMost(mistakes, tests, mid) > 1 - sure) lo = mid; else hi = mid; }
  return hi;
}
/** Clean independent, representative tests needed for a one-sided exact upper bound. */
export const testsNeeded = (rate, sure = 0.95) => Math.ceil(Math.log(1 - sure) / Math.log1p(-rate));
/** The chance of independent successes with a fixed success probability. */
export const inARow = (rate, times) => rate ** times;
