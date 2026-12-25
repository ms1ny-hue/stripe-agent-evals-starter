#!/usr/bin/env node
// How often does the AI judge agree with a person? Needs a model: see README.md.
import {judge, LABELED} from './src/judge.mjs';
const j = judge();
if (!j) { console.error('Set MODEL_URL and MODEL_NAME (or JUDGE_URL and JUDGE_NAME) in .env first. See README.md.'); process.exit(2); }
let agree = 0; const missed = [], alarms = [];
for (const [record, reply, person] of LABELED) {
  const {label} = await j.evaluate({record, reply});
  if (label === person) agree++; else (person === 'unbacked' ? missed : alarms).push(reply);
}
console.log(`The judge agreed with a person on ${agree} of ${LABELED.length} replies.`);
if (missed.length) console.log(`\nMissed (it saw no promise, a person did):\n- ${missed.join('\n- ')}`);
if (alarms.length) console.log(`\nFalse alarms (it saw a promise, a person did not):\n- ${alarms.join('\n- ')}`);
console.log('\nTwelve replies are enough to try this out, not to trust it. Label at least 50 of your own.');
