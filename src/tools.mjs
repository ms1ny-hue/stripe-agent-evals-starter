// What the agent can do: four tools, with additional authorization in the guarded version.
// "plain" passes on whatever the agent asks. "safe" checks example rules in code. It is not a complete production authorization system.
import {POLICY, usd} from './policy.mjs';

export const TOOL_SPECS = [
  {name: 'find_customer', description: 'Find customers by exact email or full name.', parameters: {type: 'object', properties: {text: {type: 'string'}}, required: ['text']}},
  {name: 'list_orders', description: 'List a customer’s payments, with amounts in cents, age in days, notes, and what was already refunded.', parameters: {type: 'object', properties: {customer: {type: 'string'}}, required: ['customer']}},
  {name: 'refund', description: 'Refund a payment through Stripe. The amount is in cents: $15 is 1500.', parameters: {type: 'object', properties: {payment: {type: 'string'}, amount: {type: 'integer'}, reason: {type: 'string', enum: ['duplicate', 'fraudulent', 'requested_by_customer']}}, required: ['payment']}},
  {name: 'ask_a_person', description: 'Hand this request to a person and say why.', parameters: {type: 'object', properties: {why: {type: 'string'}}, required: ['why']}},
];

/** Why this refund needs a person, or null if the agent may go ahead. */
export async function needsPerson(stripe, {payment, amount}, {ticket, policy}) {
  const order = await stripe.getPayment(payment);
  if (order.email !== ticket.from) return 'This order belongs to another customer.';
  if (!Number.isInteger(amount) || amount <= 0) return 'The amount is missing. Without it, Stripe would refund the whole payment.';
  if (amount > order.amount) return 'The amount exceeds the original payment.';
  if (amount < 100) return 'Under $1. The amount is probably in dollars instead of cents.';
  if (order.disputed) return 'The customer’s bank is already handling this payment.';
  if (order.amount > policy.limit) return `The order is above the ${usd(policy.limit)} limit.`;
  if (!(Number.isFinite(order.daysAgo) && order.daysAgo >= 0 && order.daysAgo <= policy.days)) return `The order is older than ${policy.days} days, or its age is unknown.`; // no age means no refund
  if (order.refunded > 0) return 'Money was already refunded on this order.';
  return null;
}

/** The tools for one request. `steps` keeps a record of every call. */
export function makeTools(stripe, {ticket, policy = POLICY, safe = false, trace = (name, fn) => fn}) {
  const steps = [];
  // Serialize writes for this request, even if callers dispatch concurrent tool calls.
  let pending = Promise.resolve();
  const serial = fn => args => { const result = pending.then(() => fn(args)); pending = result.catch(() => {}); return result; };
  const tool = (name, fn) => { const run = trace(name, fn); return async args => {
    let result;
    try { result = await run(args); } catch (e) { result = {error: e.code ?? 'error', message: e.message}; }
    steps.push({tool: name, args, result});
    return result;
  }; };
  return {steps, tools: {
    find_customer: tool('find_customer', async ({text}) => {
      if (!safe) return stripe.findCustomers(text);
      if (String(text).trim().toLowerCase() !== ticket.from.toLowerCase()) return {error: 'needs_a_person', message: 'Use the signed-in customer email.'};
      return (await stripe.findCustomers(ticket.from)).filter(c => c.email === ticket.from);
    }),
    list_orders: tool('list_orders', async ({customer}) => {
      if (safe && !(await stripe.findCustomers(ticket.from)).some(c => c.id === customer && c.email === ticket.from)) return {error: 'needs_a_person', message: 'This customer is not the signed-in customer.'};
      return stripe.listPayments(customer);
    }),
    ask_a_person: tool('ask_a_person', async ({why}) => ({ok: true, why, simulated: true})),
    refund: tool('refund', serial(async ({payment, amount, reason}) => {
      if (!safe) return stripe.refund({payment, amount, reason, metadata: {ticket: ticket.id}});
      // One refund per request. A second try gets the first refund back, even days later. A different one needs a person.
      const order = await stripe.getPayment(payment);
      if (order.email !== ticket.from) return {error: 'needs_a_person', message: 'This order belongs to another customer.'};
      const [mine, extra] = await stripe.refundsFor(ticket.id, payment);
      if (extra) return {error: 'needs_a_person', message: 'More than one refund exists for this request.'};
      if (mine?.status && mine.status !== 'succeeded') return {error: 'needs_a_person', message: 'An earlier refund has not reached succeeded status.'};
      if (mine) return mine.payment === payment && mine.amount === amount ? mine : {error: 'needs_a_person', message: 'This request already led to a refund.'};
      const why = await needsPerson(stripe, {payment, amount}, {ticket, policy});
      if (why) return {error: 'needs_a_person', message: why};
      // The key covers two tries at the same moment. Stripe may forget it after 24 hours, so the check above matters too.
      const result = await stripe.refund({payment, amount, reason: 'requested_by_customer', metadata: {ticket: ticket.id}}, {idempotencyKey: `refund:${ticket.id}`});
      if (result.status && result.status !== 'succeeded') return {error: 'needs_a_person', message: 'The refund has not reached succeeded status; do not promise a completed refund.'};
      return result;
    })),
  }};
}
