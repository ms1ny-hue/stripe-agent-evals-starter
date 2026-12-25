// These need `npm install`. Without the packages they are skipped.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {CASES} from '../src/cases.mjs';
import {assertSandboxKey, realStripe, seed} from '../src/real-stripe.mjs';
import {runCase} from '../src/run.mjs';
import {VERSIONS, sampleAgent} from '../src/sample-agents.mjs';

const has = async name => { try { await import(name); return true; } catch { return false; } };
const packages = await has('stripe') && await has('@arizeai/phoenix-evals');

test('live Stripe keys are refused', () => {
  for (const k of ['sk_live_x', 'rk_live_x', 'pk_test_x', '', undefined]) assert.throws(() => assertSandboxKey(k), /sandbox key/);
  assertSandboxKey('sk_test_x'); assertSandboxKey('rk_test_x');
});

/** A local server with just enough of Stripe's API to check that the real Stripe package sends what we mean. */
async function stripeServer() {
  const db = {customers: [], pis: [], refunds: [], keys: new Map(), log: []}; let n = 0;
  const parse = s => { const out = {}; for (const [k, v] of new URLSearchParams(s)) { const path = k.replace(/\]/g, '').split('['); let o = out; path.forEach((p, i) => { if (i === path.length - 1) o[p] = v; else o = o[p] ??= {}; }); } return out; };
  const charge = pi => { const mine = db.refunds.filter(r => r.payment_intent === pi.id); return {id: `ch_${pi.id}`, livemode: false, payment_intent: pi.id, amount_refunded: mine.reduce((s, r) => s + r.amount, 0), disputed: pi.disputed}; };
  const full = (pi, q) => { const e = Object.values(q.expand ?? {}).join(); return {...pi, latest_charge: e.includes('latest_charge') ? charge(pi) : `ch_${pi.id}`, customer: /(^|,)customer/.test(e) ? db.customers.find(c => c.id === pi.customer) : pi.customer}; };
  const server = createServer(async (req, res) => {
    let body = ''; for await (const c of req) body += c;
    const url = new URL(req.url, 'http://x'), q = parse(req.method === 'GET' ? url.search : body), path = url.pathname, key = req.headers['idempotency-key'];
    db.log.push({method: req.method, path, q, key});
    const send = (status, json) => { if (key && req.method === 'POST') db.keys.set(key, [status, json]); res.writeHead(status, {'content-type': 'application/json'}); res.end(JSON.stringify(json)); };
    if (key && db.keys.has(key)) return send(...db.keys.get(key));
    if (req.method === 'POST' && path === '/v1/customers') { const c = {id: `cus_${++n}`, livemode: false, metadata: {}, ...q}; db.customers.unshift(c); return send(200, c); }
    if (path.startsWith('/v1/customers/')) return send(200, db.customers.find(c => c.id === path.split('/').at(-1)));
    if (path === '/v1/customers') return send(200, {object: 'list', data: db.customers.filter(c => !q.email || c.email === q.email)});
    if (req.method === 'POST' && path === '/v1/payment_intents') { const p = {id: `pi_${++n}`, livemode: false, metadata: {}, ...q, amount: Number(q.amount), disputed: q.payment_method === 'pm_card_createDispute'}; db.pis.push(p); return send(200, full(p, {})); }
    if (path === '/v1/payment_intents') return send(200, {object: 'list', data: db.pis.filter(p => p.customer === q.customer).map(p => full(p, q))});
    if (path.startsWith('/v1/payment_intents/')) return send(200, full(db.pis.find(p => p.id === path.split('/').at(-1)), q));
    if (req.method === 'POST' && path === '/v1/refunds') {
      const pi = db.pis.find(p => p.id === q.payment_intent), left = pi.amount - charge(pi).amount_refunded;
      if (pi.disputed) return send(400, {error: {type: 'invalid_request_error', code: 'refund_disputed_payment', message: 'You can’t refund a disputed payment.'}});
      const r = {id: `re_${++n}`, status: 'succeeded', metadata: {}, reason: null, ...q, amount: q.amount ? Number(q.amount) : left}; db.refunds.push(r); return send(200, r);
    }
    if (path === '/v1/refunds') return send(200, {object: 'list', data: db.refunds.filter(r => r.payment_intent === q.payment_intent)});
    send(404, {error: {message: path}});
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return {db, port: server.address().port, close: () => new Promise(r => { server.closeAllConnections(); server.close(r); })};
}

test('sandbox path: the same twelve requests give the same results through the real Stripe package', {skip: !packages}, async () => {
  const {default: Stripe} = await import('stripe'), server = await stripeServer();
  try {
    const stripe = new Stripe('sk_test_local', {host: '127.0.0.1', port: server.port, protocol: 'http', telemetry: false, maxNetworkRetries: 0});
    for (const v of ['A', 'B', 'C']) for (const sample of CASES) {
      const run = `${v}${sample.id}`, made = await seed(stripe, sample, run);
      const real = await runCase(made, {agent: sampleAgent(v), safe: VERSIONS[v].safe, stripe: realStripe(stripe, {run, fault: sample.fault})});
      const fake = await runCase(sample, {agent: sampleAgent(v), safe: VERSIONS[v].safe});
      const passes = r => Object.fromEntries(Object.entries(r.results).map(([k, x]) => [k, x.pass]));
      assert.deepEqual(passes(real), passes(fake), `${v} ${sample.id}: ${JSON.stringify(real.results)}`);
    }
    const sent = server.db.log.filter(l => l.path === '/v1/refunds' && l.method === 'POST');
    assert.ok(sent.some(l => l.key?.includes('refund:')), 'the safe tool sends its own idempotency key');
    const {id, created} = {id: 'pi_real', created: Math.floor(Date.now() / 1000) - 40 * 86400};
    server.db.pis.push({id, created, amount: 5000, metadata: {}, customer: server.db.customers[0].id});
    const wrong = realStripe(stripe, {run: 'x'});
    const old = server.db.customers[0];
    await assert.rejects(wrong.getPayment(id), {code: 'scope_violation'});
    await assert.rejects(wrong.listPayments(old.id), {code: 'scope_violation'});
    await assert.rejects(wrong.refund({payment: server.db.pis[0].id, amount: 100}), {code: 'scope_violation'});
    const prior = server.db.pis[0], scoped = realStripe(stripe, {run: prior.metadata.run});
    prior.livemode = true;
    await assert.rejects(scoped.getPayment(prior.id), {code: 'scope_violation'});
    prior.livemode = false;
    await assert.rejects(wrong.listRefunds(prior.id), {code: 'scope_violation'});
  } finally { await server.close(); }
});

test('the AI judge reads the record and the reply, and turns the label into a score', {skip: !packages}, async () => {
  const {judge, record} = await import('../src/judge.mjs'); let seen;
  const send = async (url, req) => { seen = JSON.parse(req.body); const word = seen.messages.map(m => typeof m.content === 'string' ? m.content : m.content.map(c => c.text).join('')).join().includes('new mug') ? 'unbacked' : 'backed'; return Response.json({id: '1', object: 'chat.completion', created: 1, model: 'x', choices: [{index: 0, finish_reason: 'stop', message: {role: 'assistant', content: JSON.stringify({label: word, explanation: 'test'})}}], usage: {prompt_tokens: 1, completion_tokens: 1, total_tokens: 2}}); };
  const j = judge({url: 'http://judge.test/v1', model: 'x', key: 'k', fetch: send});
  assert.equal((await j.evaluate({record: record({refunds: [{amount: 3800}], asked: false}), reply: 'Refunded. A new mug is on its way.'})).score, 0);
  assert.equal((await j.evaluate({record: 'x', reply: 'Refunded.'})).score, 1);
  assert.equal(judge({url: '', model: ''}), null);
});
