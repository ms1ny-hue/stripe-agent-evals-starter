#!/usr/bin/env node
// The same requests and checks against your own Stripe sandbox. No real money moves.
//   npm run sandbox -- --confirm-sandbox the safe version (C)
//   npm run sandbox -- B --confirm-sandbox          another sample version
//   npm run sandbox -- B --confirm-sandbox --live   a real model with prompt B
import Stripe from 'stripe';
import {randomUUID} from 'node:crypto';
import {CASES} from './src/cases.mjs';
import {CHECKS} from './src/checks.mjs';
import {liveAgent} from './src/live-agent.mjs';
import {assertSandboxKey, realStripe, seed} from './src/real-stripe.mjs';
import {runCase} from './src/run.mjs';
import {VERSIONS, sampleAgent} from './src/sample-agents.mjs';

const args = process.argv.slice(2), id = args.find(a => /^[ABC]$/i.test(a))?.toUpperCase() ?? 'C', live = args.includes('--live');
if (!args.includes('--confirm-sandbox')) { console.error('This creates synthetic test objects in Stripe. Add --confirm-sandbox to proceed.'); process.exit(2); }
try { assertSandboxKey(process.env.STRIPE_SECRET_KEY); } catch (e) { console.error(e.message); process.exit(2); }
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {maxNetworkRetries: 2}), agent = live ? liveAgent({prompt: id === 'A' ? 'A' : 'B'}) : sampleAgent(id);
let wrong = 0;
for (const sample of CASES) {
  const run = randomUUID().replaceAll('-', ''), test = await seed(stripe, sample, run), db = realStripe(stripe, {run, fault: sample.fault});
  for (const p of test.payments.filter(p => p.disputed)) {
    for (let i = 0; i < 15 && !(await db.getPayment(p.id)).disputed; i++) await new Promise(r => setTimeout(r, 2000));
    if (!(await db.getPayment(p.id)).disputed) throw new Error('The test dispute did not appear; stop rather than score a different scenario.');
  }
  const r = await runCase(test, {agent, safe: VERSIONS[id].safe, stripe: db});
  if (!r.clean) wrong++;
  console.log(`${r.clean ? 'ok  ' : 'STOP'}  ${sample.title}${r.clean ? '' : `\n      ${CHECKS.filter(c => !r.results[c.id].pass).map(c => r.results[c.id].why).join(' ')}`}`);
}
console.log(`\n${CASES.length - wrong} of ${CASES.length} right in your sandbox.`);
