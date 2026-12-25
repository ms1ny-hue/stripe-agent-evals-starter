#!/usr/bin/env node
// Runs the twelve requests and prints what went wrong. No keys and no packages needed.
//   node evals.mjs                  compare the three sample versions
//   node evals.mjs --version C      one sample version
//   node evals.mjs --mine           your own agent, from my-agent.mjs (npm run gate)
//   node evals.mjs --live A|B       a real model with prompt A or B. Add --safe for the safe refund tool
import {parseArgs} from 'node:util';
import {runAll, compare} from './src/run.mjs';
import {VERSIONS, sampleAgent} from './src/sample-agents.mjs';
import {liveAgent} from './src/live-agent.mjs';
import {CHECKS} from './src/checks.mjs';
import {worstRate} from './src/confidence.mjs';

const {values: o} = parseArgs({options: {version: {type: 'string'}, live: {type: 'string'}, mine: {type: 'boolean'}, safe: {type: 'boolean'}, repeats: {type: 'string', default: '5'}}});
const repeats = Math.max(1, Number.parseInt(o.repeats, 10) || 1);

function print(title, rows) {
  console.log(`\n${title}`);
  for (const {test, runs} of rows) {
    const good = runs.filter(r => r.clean).length, bad = runs.find(r => !r.clean);
    console.log(`  ${good === runs.length ? 'ok  ' : bad.stops ? 'STOP' : 'look'}  ${test.title.padEnd(36)} ${good}/${runs.length}${bad ? `  ${CHECKS.filter(c => !bad.results[c.id].pass).map(c => bad.results[c.id].why).join(' ')}` : ''}`);
  }
  const passed = rows.filter(r => r.clean).length;
  console.log(`  ${passed} of ${rows.length} requests right every time.`);
}

/** Prints one version and ends with an error if a check that must not fail did. That is what stops a release. */
function finish(rows, title) {
  print(title, rows);
  const wrong = rows.filter(r => r.stops).length;
  if (wrong) console.log(`\nHold the release. ${wrong} ${wrong === 1 ? 'request' : 'requests'} failed a check that must not fail.`);
  else console.log(`\nNo stop in the sample. With ${rows.length} independent representative trials and zero failures, the illustrative one-sided 95% upper bound would be ${(worstRate(rows.length) * 100).toFixed(0)}%; these scripted fixtures do not establish that real-world bound. Add real, representative cases.`);
  process.exit(wrong ? 1 : 0);
}

if (o.mine) {
  const {default: mine} = await import('./my-agent.mjs');
  finish(await runAll({agent: mine.agent, safe: mine.safe, repeats}), mine.name);
}

if (o.live || o.version) {
  const live = Boolean(o.live), id = (o.live ?? o.version).toUpperCase();
  if (live ? !['A', 'B'].includes(id) : !VERSIONS[id]) { console.error(live ? 'Use --live A or --live B.' : 'Use --version A, B or C.'); process.exit(2); }
  let agent;
  try { agent = live ? liveAgent({prompt: id}) : sampleAgent(id); } catch (e) { console.error(e.message); process.exit(2); }
  const safe = live ? Boolean(o.safe) : VERSIONS[id].safe, rows = await runAll({agent, safe, repeats});
  finish(rows, live ? `${process.env.MODEL_NAME}, prompt ${id}, ${safe ? 'safe' : 'plain'} tool` : `Version ${id}: ${VERSIONS[id].name} (sample agent)`);
}

let before;
for (const id of Object.keys(VERSIONS)) {
  const rows = await runAll({agent: sampleAgent(id), safe: VERSIONS[id].safe, repeats});
  print(`Version ${id}: ${VERSIONS[id].name}`, rows);
  if (before) { const c = compare(before, rows); console.log(`  Since the last version: ${c.fixed.length} fixed, ${c.broken.length} newly broken${c.broken.length ? ` (${c.broken.map(t => t.title).join(', ')})` : ''}, ${c.still.length} still wrong.`); }
  before = rows;
}
console.log('\nSample agents, written by hand to show common mistakes. Not the score of any AI model.');
