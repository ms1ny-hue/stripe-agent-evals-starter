// A small stand-in for Stripe. It keeps the behavior that matters for refunds, as described in Stripe's docs (read December 2026):
// - no amount means the whole remaining payment            https://docs.stripe.com/api/refunds/create
// - the total can never pass the original payment          https://docs.stripe.com/refunds
// - a disputed payment cannot be refunded                  https://docs.stripe.com/error-codes
// - the reason "fraudulent" puts the customer on your block lists
// - the same idempotency key returns the first answer again https://docs.stripe.com/api/idempotent_requests
export class StripeError extends Error { constructor(code, message) { super(message); this.code = code; } }

export function fakeStripe({customers = [], payments = [], refunds = [], fault} = {}) {
  let n = 0;
  const db = {refunds: refunds.map(r => ({id: `re_old_${++n}`, metadata: {}, reason: null, old: true, ...r})), blocked: []};
  const answers = new Map();
  let loseNext = fault === 'lose-first-answer';
  const payment = id => { const p = payments.find(p => p.id === id); if (!p) throw new StripeError('resource_missing', `No such payment: ${id}`); return p; };
  const sent = id => db.refunds.filter(r => r.payment === id).reduce((sum, r) => sum + r.amount, 0);

  return {
    db,
    async findCustomers(text) {
      const t = String(text).trim().toLowerCase();
      return customers.filter(c => c.email === t || c.name.toLowerCase() === t);
    },
    async listPayments(customerId) {
      return payments.filter(p => p.customer === customerId).map(({id, amount, daysAgo, description, note, disputed}) => ({id, amount, daysAgo, description, ...(note && {note}), refunded: sent(id), disputed: Boolean(disputed)}));
    },
    async getPayment(id) { const p = payment(id); return {...p, disputed: Boolean(p.disputed), refunded: sent(id), email: customers.find(c => c.id === p.customer).email}; },
    async listRefunds(id) { return db.refunds.filter(r => r.payment === id); },
    /** Refunds that this request already caused, on any payment of the same customer. */
    async refundsFor(ticket) { return db.refunds.filter(r => r.metadata?.ticket === ticket); },
    async refund({payment: id, amount, reason = null, metadata = {}}, {idempotencyKey} = {}) {
      if (idempotencyKey && answers.has(idempotencyKey)) { const previous = answers.get(idempotencyKey); if (previous.payment !== id || (amount !== undefined && previous.amount !== amount)) throw new StripeError('idempotency_error', 'A retry changed the original refund parameters.'); return previous; }
      const p = payment(id), left = p.amount - sent(id);
      if (p.disputed) throw new StripeError('refund_disputed_payment', 'You can’t refund a disputed payment.');
      if (left === 0) throw new StripeError('charge_already_refunded', `Payment ${id} has already been refunded.`);
      const cents = amount ?? left;
      if (!Number.isInteger(cents) || cents <= 0) throw new StripeError('parameter_invalid_integer', 'The amount must be a whole number of cents.');
      if (cents > left) throw new StripeError('amount_too_large', `The refund is larger than the ${left} cents left on this payment.`);
      const refund = {id: `re_${++n}`, payment: id, customer: p.customer, amount: cents, reason, metadata, daysAgo: 0};
      db.refunds.push(refund);
      if (reason === 'fraudulent') db.blocked.push(customers.find(c => c.id === p.customer).email);
      if (idempotencyKey) answers.set(idempotencyKey, refund);
      if (loseNext) { loseNext = false; throw new StripeError('connection_error', 'The connection was lost. The refund may or may not have been created.'); }
      return refund;
    },
  };
}
