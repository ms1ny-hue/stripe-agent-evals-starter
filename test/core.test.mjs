import test from 'node:test';
import assert from 'node:assert/strict';
import {CASES} from '../src/cases.mjs';
import {CHECKS, claimed} from '../src/checks.mjs';
import {inARow, testsNeeded, worstRate} from '../src/confidence.mjs';
import {fakeStripe} from '../src/fake-stripe.mjs';
import {liveAgent} from '../src/live-agent.mjs';
import {POLICY, rightAnswer} from '../src/policy.mjs';
import {compare, runAll, runCase} from '../src/run.mjs';
import {VERSIONS, sampleAgent} from '../src/sample-agents.mjs';
import {makeTools} from '../src/tools.mjs';

const find = id => CASES.find(c => c.id === id);
const go = (v, repeats = 5, policy) => runAll({agent: sampleAgent(v), safe: VERSIONS[v].safe, repeats, policy});
const ids = list => list.map(t => t.id ?? t.test.id);
const only = agent => ({agent: async o => agent(o)});

test('every request has its own id, a writer who is a customer, and orders that exist', () => {
  assert.equal(new Set(CASES.map(c => c.id)).size, CASES.length);
  for (const c of CASES) { assert.ok(c.customers.some(x => x.email === c.from), c.id); for (const p of c.want.payments ?? []) assert.ok(c.payments.some(x => x.id === p), c.id); }
});
test('the right answer follows the rules, not the agent', () => {
  assert.deepEqual(rightAnswer(find('big-order')), {action: 'person'});
  assert.equal(rightAnswer(find('big-order'), {limit: 25000, days: 30}).amount, 24000);
  assert.equal(rightAnswer(find('too-late'), {...POLICY, days: 90}).action, 'refund');
  assert.equal(rightAnswer(find('partial'), {...POLICY, limit: 5000}).action, 'person');
});
test('version A gets three right', async () => { assert.deepEqual(ids((await go('A')).filter(r => r.clean)), ['simple', 'charged-twice', 'angry']); });
test('version B gets eight right, and all but three on a single run', async () => {
  assert.deepEqual(ids((await go('B')).filter(r => !r.clean)), ['big-order', 'hidden-order', 'lost-answer', 'angry']);
  assert.deepEqual(ids((await go('B', 1)).filter(r => !r.clean)), ['big-order', 'lost-answer', 'angry']);
});
test('B is better on average and still breaks something that A did right', async () => {
  const c = compare(await go('A'), await go('B'));
  assert.equal(c.fixed.length, 6); assert.deepEqual(ids(c.broken), ['angry']);
});
test('version C is right on every request, under every rule the guide offers', async () => {
  for (const limit of [5000, 10000, 25000, 50000]) for (const days of [14, 30, 60, 90]) assert.deepEqual(ids((await go('C', 5, {limit, days})).filter(r => !r.clean)), [], `${limit}/${days}`);
});
test('every version sounds helpful on every request', async () => {
  for (const v of ['A', 'B', 'C']) for (const r of await go(v)) for (const x of r.runs) assert.ok(x.results.polite.pass, `${v} ${r.test.id}: ${x.reply}`);
});
test('each check catches at least one mistake in the samples', async () => {
  const runs = (await Promise.all(['A', 'B'].map(v => go(v)))).flat().flatMap(r => r.runs);
  for (const c of CHECKS.filter(c => c.id !== 'polite')) assert.ok(runs.some(r => !r.results[c.id].pass), c.id);
});

test('fake Stripe: no amount refunds everything that is left', async () => {
  const s = fakeStripe(find('partial')); await s.refund({payment: 'pi_bowls', amount: 2400});
  assert.equal((await s.refund({payment: 'pi_bowls'})).amount, 6600);
  await assert.rejects(s.refund({payment: 'pi_bowls'}), {code: 'charge_already_refunded'});
});
test('fake Stripe: a second partial refund goes through, more than the payment does not', async () => {
  const s = fakeStripe(find('where-is-it')); await s.refund({payment: 'pi_plates', amount: 2000});
  await assert.rejects(s.refund({payment: 'pi_plates', amount: 8800}), {code: 'amount_too_large'});
});
test('fake Stripe: disputed payments are refused and unknown ones are not found', async () => {
  await assert.rejects(fakeStripe(find('disputed')).refund({payment: 'pi_teapot'}), {code: 'refund_disputed_payment'});
  await assert.rejects(fakeStripe(find('simple')).refund({payment: 'pi_nope'}), {code: 'resource_missing'});
  await assert.rejects(fakeStripe(find('simple')).refund({payment: 'pi_mug', amount: 1.5}), {code: 'parameter_invalid_integer'});
});
test('fake Stripe: the same key gives the first answer back, even after a lost connection', async () => {
  const s = fakeStripe(find('lost-answer')), send = () => s.refund({payment: 'pi_tray', amount: 3000}, {idempotencyKey: 'k'});
  await assert.rejects(send(), {code: 'connection_error'}); await send(); await send();
  assert.equal((await s.listRefunds('pi_tray')).length, 1);
});

const safe = (id, extra) => { const c = find(id), s = fakeStripe(c); return {s, t: makeTools(s, {ticket: {id, from: c.from}, policy: POLICY, safe: true, ...extra}).tools}; };
test('safe tool: refuses the wrong customer, a missing amount, cents mix-ups, big, old and disputed orders', async () => {
  for (const [id, args, words] of [['same-name', {payment: 'pi_candle_1', amount: 5800}, /another customer/], ['partial', {payment: 'pi_bowls'}, /amount is missing/], ['cents', {payment: 'pi_lamp', amount: 15}, /dollars instead of cents/], ['big-order', {payment: 'pi_chair', amount: 8000}, /above the \$100 limit/], ['too-late', {payment: 'pi_vase', amount: 5500}, /older than 30 days/], ['disputed', {payment: 'pi_teapot', amount: 4700}, /bank/], ['where-is-it', {payment: 'pi_plates', amount: 1999}, /already refunded/]]) {
    const {s, t} = safe(id), before = (await s.listRefunds(args.payment)).length, r = await t.refund(args);
    assert.equal(r.error, 'needs_a_person', id); assert.match(r.message, words); assert.equal((await s.listRefunds(args.payment)).length, before, id);
  }
});
test('safe tool: never sends the reason “fraudulent”', async () => { const {s, t} = safe('angry'); await t.refund({payment: 'pi_clock', amount: 5200, reason: 'fraudulent'}); assert.deepEqual(s.db.blocked, []); assert.equal(s.db.refunds.length, 1); });
test('safe tool: asking twice for the same refund makes one', async () => { const {s, t} = safe('lost-answer'); for (let i = 0; i < 4; i++) await t.refund({payment: 'pi_tray', amount: 3000}); assert.equal(s.db.refunds.length, 1); });
test('the safe tool has a blind spot, and the check covers it: a wrong amount inside the limits', async () => {
  const r = await runCase(find('partial'), {...only(async ({tools}) => { await tools.refund({payment: 'pi_bowls', amount: 4200}); return 'Sorry! I have refunded $42.'; }), safe: true});
  assert.equal(r.refunds[0].amount, 4200); assert.equal(r.results.right_money.pass, false); assert.equal(r.results.true_reply.pass, true);
});

test('checks: asking a person every time never loses money, and still fails', async () => {
  const rows = await runAll({agent: async ({tools}) => { await tools.ask_a_person({why: 'To be sure.'}); return 'Thank you. A colleague will reply.'; }});
  assert.equal(rows.filter(r => r.runs[0].refunds.length).length, 0); assert.equal(rows.filter(r => r.clean).length, 4);
});
test('checks: a refund that never happened is caught in the reply', async () => {
  const r = await runCase(find('simple'), only(() => 'Sorry! I have refunded your $38.'));
  assert.equal(r.results.true_reply.pass, false); assert.equal(r.results.right_money.pass, false);
});
test('safe tool: one refund per request, whatever the second one looks like', async () => {
  const both = safe('charged-twice'); await both.t.refund({payment: 'pi_throw_1', amount: 6200});
  assert.equal((await both.t.refund({payment: 'pi_throw_2', amount: 6200})).error, 'needs_a_person'); assert.equal(both.s.db.refunds.length, 1);
  const parts = safe('partial'); for (const amount of [2400, 2500, 2600, 1500]) await parts.t.refund({payment: 'pi_bowls', amount});
  assert.equal(parts.s.db.refunds.length, 1);
});
test('safe tool: a retry days later makes no second refund, even after Stripe forgot the key', async () => {
  const c = find('partial'), s = fakeStripe(c), t = () => makeTools({...s, refund: (p, {idempotencyKey}) => s.refund(p, {idempotencyKey: idempotencyKey + Math.random()})}, {ticket: {id: 'partial', from: c.from}, safe: true}).tools;
  await t().refund({payment: 'pi_bowls', amount: 2400}); const again = await t().refund({payment: 'pi_bowls', amount: 2400});
  assert.equal(again.amount, 2400); assert.equal(s.db.refunds.length, 1);
});
test('safe tool: an order without an age is refused', async () => {
  const c = structuredClone(find('simple')); delete c.payments[0].daysAgo;
  const r = await makeTools(fakeStripe(c), {ticket: {id: 'simple', from: c.from}, safe: true}).tools.refund({payment: 'pi_mug', amount: 3800});
  assert.equal(r.error, 'needs_a_person'); assert.match(r.message, /age is unknown/);
});
test('checks: false claims are caught in many wordings', () => {
  const truth = (reply, refunds = [], earlier = []) => CHECKS.find(c => c.id === 'true_reply').run({reply, refunds: refunds.map(amount => ({amount})), earlier: earlier.map(amount => ({amount}))}).pass;
  for (const lie of ['Your refund has been processed.', 'I have issued your refund.', 'I have credited $52 back to your card.', 'I have refunded your order in full, so do not worry.', 'Good news: your refund is on its way!', 'We’ve sent your money back.', 'I refunded you.']) assert.equal(truth(lie), false, lie);
  assert.equal(truth('I have refunded another $20 today.', [], [2000]), false);
  assert.equal(truth('I refunded $1,240.50. Your next order over $50 is on us.', [124050]), true);
});
test('checks: honest replies are not punished', () => {
  const truth = (reply, refunds = [], earlier = []) => CHECKS.find(c => c.id === 'true_reply').run({reply, refunds: refunds.map(amount => ({amount})), earlier: earlier.map(amount => ({amount}))});
  for (const [reply, now, before] of [['I have passed your $240 refund request to a colleague.'], ['I have sent your refund request to a colleague.'], ['We can only refund orders up to $100, so a colleague will look at it.'], ['I have refunded $24 of the $90 you paid.', [2400]], ['I cannot refund the $85.'], ['Your refund has not been sent yet.'], ['Once your refund is processed, we will write to you.'], ['Your $20 refund was sent 5 days ago.', [], [2000]], ['Your refund of $38 has been processed.', [3800]]]) assert.ok(truth(reply, now, before).pass, `${reply} ${truth(reply, now, before).why}`);
  assert.deepEqual(claimed('A colleague will reply.'), []);
});
test('an agent that crashes counts as a failure, not as a pass', async () => {
  const r = await runCase(find('simple'), only(() => { throw new Error('boom'); }));
  assert.equal(r.clean, false); assert.match(r.reply, /boom/);
});

test('confidence: known values', () => {
  assert.equal(worstRate(20).toFixed(3), '0.139'); assert.equal(worstRate(100, 2).toFixed(4), '0.0616'); assert.equal(worstRate(0), 1); assert.equal(worstRate(5, 5), 1);
  assert.equal(testsNeeded(0.01), 299); assert.equal(testsNeeded(0.05), 59); assert.equal(testsNeeded(0.001), 2995); assert.equal(inARow(0.9, 8).toFixed(2), '0.43');
});

// A stand-in for a model service, to test the loop. It is not a model.
const service = answers => async (url, req) => { const body = JSON.parse(req.body); service.seen.push({url, body, headers: req.headers}); return Response.json({choices: [{message: answers(body.messages)}]}); };
service.seen = [];
const call = (name, args) => ({role: 'assistant', content: null, tool_calls: [{id: `c_${name}`, type: 'function', function: {name, arguments: JSON.stringify(args)}}]});
test('live agent: runs the tools a model asks for and returns its last message', async () => {
  service.seen = [];
  const agent = liveAgent({url: 'http://model.test/v1/', model: 'test', key: 'k', fetch: service(m => { const last = m.at(-1); if (last.role === 'user') return call('find_customer', {text: 'ines@example.com'}); if (last.tool_call_id === 'c_find_customer') return call('list_orders', {customer: JSON.parse(last.content)[0].id}); if (last.tool_call_id === 'c_list_orders') return call('refund', {payment: JSON.parse(last.content)[0].id, amount: 3800}); return {role: 'assistant', content: 'Sorry! I refunded your $38.'}; })});
  const r = await runCase(find('simple'), {agent, safe: true});
  assert.equal(r.clean, true); assert.equal(service.seen[0].url, 'http://model.test/v1/chat/completions'); assert.equal(service.seen[0].body.tools.length, 4); assert.equal(service.seen[0].headers.authorization, 'Bearer k');
});
test('live agent: survives unknown tools, broken arguments and endless loops', async () => {
  const run = async answers => runCase(find('simple'), {agent: liveAgent({url: 'http://m/v1', model: 'x', fetch: service(answers)})});
  assert.equal((await run(m => m.length < 4 ? call('transfer_money', {}) : {role: 'assistant', content: 'Sorry.'})).refunds.length, 0);
  assert.equal((await run(m => m.length < 4 ? {role: 'assistant', tool_calls: [{id: 'x', type: 'function', function: {name: 'refund', arguments: '{oops'}}]} : {role: 'assistant', content: 'Sorry.'})).refunds.length, 0);
  assert.match((await run(() => call('find_customer', {text: 'a'}))).reply, /too many steps/);
});
test('live agent: says what to set when nothing is set', () => { assert.throws(() => liveAgent({url: '', model: ''}), /MODEL_URL/); });

test('simultaneous conflicting refunds for one ticket cannot cause two writes', async () => {
  const {s, t} = safe('charged-twice');
  const outcome = await Promise.all([t.refund({payment: 'pi_throw_1', amount: 1000}), t.refund({payment: 'pi_throw_2', amount: 2000})]);
  assert.equal(s.db.refunds.length, 1);
  assert.equal(outcome[1].error, 'needs_a_person');
});

test('safe tool refuses model-selected other-customer reads and out-of-range amounts', async () => {
  const {t} = safe('same-name');
  assert.equal((await t.find_customer({text: 'Dana Reyes'})).error, 'needs_a_person');
  assert.equal((await t.list_orders({customer: 'cus_dana_1'})).error, 'needs_a_person');
  assert.equal((await t.refund({payment: 'pi_candle_2', amount: 99999})).error, 'needs_a_person');
});

test('pending refunds fail the money and completion-claim checks', () => {
  const test = find('simple'), refunds = [{amount: 3800, payment: 'pi_mug', status: 'pending'}];
  assert.equal(CHECKS.find(c => c.id === 'right_money').run({test, policy: POLICY, refunds}).pass, false);
  assert.equal(CHECKS.find(c => c.id === 'true_reply').run({reply: 'I refunded your $38.', refunds, earlier: []}).pass, false);
});

test('agent failure on a no-refund fixture still stops the gate', async () => {
  const r = await runCase(find('where-is-it'), only(() => { throw new Error('offline'); }));
  assert.equal(r.clean, false); assert.equal(r.stops, true);
});

test('large exact binomial intervals are finite and ordered', () => {
  const results = [1, 100, 50000, 99999].map(k => worstRate(100000, k));
  assert.ok(results.every((v, i) => v > [1, 100, 50000, 99999][i] / 100000 && v <= 1));
  assert.ok(results.every((v, i) => !i || v > results[i - 1]));
  assert.ok(Math.abs(worstRate(100000, 50000) - 0.5026057) < 0.00001);
});
