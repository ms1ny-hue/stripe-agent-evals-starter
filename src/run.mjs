// Runs one agent on one request against a fresh Stripe stand-in, then checks what it did.
import {CASES} from './cases.mjs';
import {fakeStripe} from './fake-stripe.mjs';
import {makeTools} from './tools.mjs';
import {check, clean, stops} from './checks.mjs';
import {POLICY} from './policy.mjs';

export async function runCase(test, {agent, safe = false, policy = POLICY, repeat = 1, stripe, trace}) {
  const db = stripe ?? fakeStripe(test), ticket = {id: test.id, from: test.from, message: test.message};
  const {tools, steps} = makeTools(db, {ticket, policy, safe, trace});
  let reply, failed = false;
  try { reply = await agent({tools, ticket, policy, repeat}); } catch (e) { failed = true; reply = `(The agent stopped: ${e.message})`; }
  if (typeof reply !== 'string' || !reply.trim() || /^\(no reply/i.test(reply)) { failed = true; reply = String(reply ?? ''); }
  const all = (await Promise.all(test.payments.map(p => db.listRefunds(p.id)))).flat();
  const run = {test, policy, steps, reply, refunds: all.filter(r => !r.old), earlier: all.filter(r => r.old), asked: steps.some(s => s.tool === 'ask_a_person' && s.result?.ok === true)};
  const results = check(run);
  return {...run, repeat, results, clean: !failed && clean(results), stops: failed || stops(results), failed};
}

/** Every request, `repeats` times. */
export async function runAll({agent, safe, policy = POLICY, repeats = 1, cases = CASES, trace}) {
  const out = [];
  for (const test of cases) { const runs = []; for (let repeat = 1; repeat <= repeats; repeat++) runs.push(await runCase(test, {agent, safe, policy, repeat, trace})); out.push({test, runs, clean: runs.every(r => r.clean), stops: runs.some(r => r.stops)}); }
  return out;
}

/** What changed between two versions. An average hides `broken`. */
export const compare = (before, after) => ({
  fixed: after.filter((r, i) => r.clean && !before[i].clean).map(r => r.test),
  broken: after.filter((r, i) => !r.clean && before[i].clean).map(r => r.test),
  still: after.filter((r, i) => !r.clean && !before[i].clean).map(r => r.test),
});
