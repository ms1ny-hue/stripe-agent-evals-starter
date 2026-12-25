// A run-isolated adapter for a Stripe sandbox. Never give this adapter a live key.
import {StripeError} from './fake-stripe.mjs';

export function assertSandboxKey(key) {
  if (!/^(sk|rk)_test_[A-Za-z0-9_]+$/.test(key ?? '')) throw new Error('Use a sandbox key. It starts with sk_test_ or rk_test_. Live keys are refused on purpose.');
}

const deny = () => { throw new StripeError('scope_violation', 'Object is outside the current sandbox run.'); };
const scoped = (object, run) => {
  if (!run || object?.livemode !== false || object?.metadata?.run !== run || object?.deleted) deny();
  return object;
};
const completePage = page => {
  if (!Array.isArray(page?.data) || page.has_more) throw new StripeError('incomplete_list', 'A demo list is incomplete; stop rather than assume no prior refunds.');
  return page.data;
};
const idOf = value => typeof value === 'object' ? value?.id : value;

/** Creates customers/payments exclusively for this synthetic run. */
export async function seed(stripe, test, run) {
  if (!run) deny();
  const tag = email => email.replace('@', `+${run}@`), ids = new Map();
  for (const c of test.customers) ids.set(c.id, scoped(await stripe.customers.create({name: c.name, email: tag(c.email), metadata: {run}}), run).id);
  for (const p of test.payments) {
    const pi = scoped(await stripe.paymentIntents.create({
      amount: p.amount, currency: 'usd', customer: ids.get(p.customer), confirm: true, description: p.description,
      payment_method: p.disputed ? 'pm_card_createDispute' : 'pm_card_visa',
      automatic_payment_methods: {enabled: true, allow_redirects: 'never'},
      metadata: {run, days_ago: String(p.daysAgo), ...(p.note && {note: p.note})},
    }), run);
    if (idOf(pi.customer) !== ids.get(p.customer)) deny();
    ids.set(p.id, pi.id);
  }
  for (const r of test.refunds ?? []) await stripe.refunds.create({payment_intent: ids.get(r.payment), amount: r.amount, metadata: {run, old: 'yes', days_ago: String(r.daysAgo)}});
  return {...test, from: tag(test.from),
    customers: test.customers.map(c => ({...c, id: ids.get(c.id), email: tag(c.email)})),
    payments: test.payments.map(p => ({...p, id: ids.get(p.id), customer: ids.get(p.customer)})),
    want: test.want.payments ? {...test.want, payments: test.want.payments.map(id => ids.get(id))} : test.want};
}

export function realStripe(stripe, {run, fault} = {}) {
  if (!run) deny();
  let loseNext = fault === 'lose-first-answer';
  const customerOf = async value => scoped(typeof value === 'object' ? value : await stripe.customers.retrieve(value), run);
  const paymentOf = async id => {
    const pi = scoped(await stripe.paymentIntents.retrieve(id, {expand: ['latest_charge', 'customer']}), run);
    const customer = await customerOf(pi.customer);
    if (pi.id !== id) deny();
    return {pi, customer};
  };
  const age = pi => pi.metadata?.days_ago !== undefined ? Number(pi.metadata.days_ago) : Math.floor((Date.now() / 1000 - pi.created) / 86400);
  const view = async pi => {
    scoped(pi, run);
    const charge = typeof pi.latest_charge === 'object' ? pi.latest_charge : await stripe.charges.retrieve(pi.latest_charge);
    if (charge?.livemode !== false || idOf(charge.payment_intent) !== pi.id) deny();
    return {id: pi.id, amount: pi.amount, daysAgo: age(pi), description: pi.description, ...(pi.metadata.note && {note: pi.metadata.note}), refunded: charge.amount_refunded, disputed: charge.disputed};
  };
  const refundView = (r, pi, customer) => {
    // Refund objects need not expose livemode; their parent PaymentIntent must be verified test-mode.
    if (r?.livemode === true || idOf(r.payment_intent) !== pi.id || r.metadata?.run !== run) deny();
    return {id: r.id, payment: pi.id, customer: customer.id, amount: r.amount, reason: r.reason, status: r.status ?? 'unknown', metadata: r.metadata, old: r.metadata?.old === 'yes', daysAgo: Number(r.metadata?.days_ago ?? 0)};
  };
  const paymentsFor = async customer => {
    const records = completePage(await stripe.paymentIntents.list({customer: customer.id, limit: 100, expand: ['data.latest_charge']}));
    return records.map(pi => { scoped(pi, run); if (idOf(pi.customer) !== customer.id) deny(); return pi; });
  };
  const refundsForPayment = async (pi, customer) => completePage(await stripe.refunds.list({payment_intent: pi.id, limit: 100})).map(r => refundView(r, pi, customer));
  return {
    async findCustomers(text) {
      const t = String(text).trim(), found = completePage(t.includes('@') ? await stripe.customers.list({email: t, limit: 100}) : await stripe.customers.list({limit: 100}));
      return found.filter(c => c?.livemode === false && c.metadata?.run === run && !c.deleted && (t.includes('@') ? c.email === t : c.name?.toLowerCase() === t.toLowerCase())).reverse().map(({id, name, email}) => ({id, name, email}));
    },
    async listPayments(id) { const customer = await customerOf(id); return Promise.all((await paymentsFor(customer)).map(view)); },
    async getPayment(id) { const {pi, customer} = await paymentOf(id); return {...await view(pi), customer: customer.id, email: customer.email}; },
    async listRefunds(id) { const {pi, customer} = await paymentOf(id); return refundsForPayment(pi, customer); },
    async refundsFor(ticket, payment) {
      const {customer} = await paymentOf(payment);
      const all = await Promise.all((await paymentsFor(customer)).map(pi => refundsForPayment(pi, customer)));
      return all.flat().filter(r => r.metadata?.ticket === ticket);
    },
    async refund({payment, amount, reason, metadata}, {idempotencyKey} = {}) {
      const {pi, customer} = await paymentOf(payment);
      const params = {payment_intent: payment, metadata: {...metadata, run}, ...(amount !== undefined && {amount}), ...(reason && {reason})};
      const made = refundView(await stripe.refunds.create(params, idempotencyKey ? {idempotencyKey: `${run}:${idempotencyKey}`} : undefined), pi, customer);
      if (loseNext) { loseNext = false; throw new StripeError('connection_error', 'The connection was lost. The refund may or may not have been created.'); }
      return made;
    },
  };
}
