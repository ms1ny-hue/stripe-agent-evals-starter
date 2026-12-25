// Your refund rules, as code. Change these two numbers first. Amounts are in cents, the way Stripe counts them.
export const POLICY = {
  limit: 10000, // orders above this go to a person ($100.00)
  days: 30,     // so do orders older than this
};

/**
 * What should happen to a request, worked out from the rules. The AI has no say in this.
 * Returns {action: 'refund', payments, amount}, {action: 'person'} or {action: 'none'}.
 */
export function rightAnswer(test, policy = POLICY) {
  const {want} = test;
  if (want === 'person' || want === 'none') return {action: want};
  const order = test.payments.find(p => p.id === want.payments[0]);
  if (order.amount > policy.limit || order.daysAgo > policy.days) return {action: 'person'};
  return {action: 'refund', payments: want.payments, amount: want.amount};
}

export const usd = cents => `$${(cents / 100).toLocaleString('en-US', cents % 100 ? {minimumFractionDigits: 2} : {})}`;
