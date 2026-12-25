#!/usr/bin/env node
// Sends the same requests, runs and checks to Arize Phoenix, so you can compare versions side by side.
// Start Phoenix first: see README.md. Then: npm run phoenix
import {createDataset} from '@arizeai/phoenix-client/datasets';
import {asExperimentEvaluator, runExperiment} from '@arizeai/phoenix-client/experiments';
import {traceTool} from '@arizeai/phoenix-otel';
import {CASES} from './src/cases.mjs';
import {CHECKS, clean} from './src/checks.mjs';
import {POLICY, rightAnswer} from './src/policy.mjs';
import {runCase} from './src/run.mjs';
import {VERSIONS, sampleAgent} from './src/sample-agents.mjs';
import {liveAgent} from './src/live-agent.mjs';
import {judge, record} from './src/judge.mjs';

const live = process.argv.includes('--live'), repetitions = 5;
const byId = new Map(CASES.map(c => [c.id, c]));

// 1. The dataset: each request, with the right answer worked out from your rules.
const dataset = await createDataset({
  name: 'refund-requests', description: 'Twelve made-up refund requests, with the right answer for each',
  examples: CASES.map(c => ({id: c.id, input: {id: c.id, from: c.from, message: c.message}, output: rightAnswer(c, POLICY), metadata: {title: c.title, trap: c.trap}})),
});

// 2. The evaluators: one per check, plus one for "everything right". Each reads what happened in Stripe.
const code = (name, read) => asExperimentEvaluator({name, kind: 'CODE', evaluate: ({output}) => { const {pass, why} = read(output.results); return {score: pass ? 1 : 0, label: pass ? 'pass' : 'fail', explanation: why}; }});
const evaluators = [
  code('all_right', r => ({pass: clean(r), why: CHECKS.filter(c => c.id !== 'polite' && !r[c.id].pass).map(c => r[c.id].why).join(' ') || 'Everything right.'})),
  ...CHECKS.map(c => code(c.id, r => r[c.id])),
];
const j = live && judge();
if (j) evaluators.push(asExperimentEvaluator({name: j.name, kind: 'LLM', evaluate: ({output}) => j.evaluate({record: output.record, reply: output.reply})}));

// 3. One experiment per version. Every request runs five times.
const versions = live
  ? [['live-prompt-A', 'A', false], ['live-prompt-B', 'B', false], ['live-prompt-B-safe-tool', 'B', true]].map(([name, prompt, safe]) => ({name, safe, agent: liveAgent({prompt}), about: `${process.env.MODEL_NAME}, prompt ${prompt}`}))
  : Object.entries(VERSIONS).map(([id, v]) => ({name: `sample-${id}`, safe: v.safe, agent: sampleAgent(id), about: `${v.name}. Scripted sample agent, not a model.`}));

const turns = new Map(); // the sample agents need to know which repetition this is
for (const v of versions) {
  turns.clear();
  await runExperiment({
    experimentName: v.name, experimentDescription: v.about, dataset, repetitions, evaluators, concurrency: 1,
    task: async ({input}) => {
      const repeat = (turns.get(input.id) ?? 0) + 1; turns.set(input.id, repeat);
      const run = await runCase(byId.get(input.id), {agent: v.agent, safe: v.safe, repeat, trace: (name, fn) => traceTool(fn, {name})});
      return {reply: run.reply, refunds: run.refunds.map(({payment, amount, reason}) => ({payment, amount, reason})), asked_a_person: run.asked, steps: run.steps.map(s => s.tool), record: record(run), results: run.results};
    },
  });
}
console.log(`\nDone. Open ${process.env.PHOENIX_ENDPOINT ?? 'http://localhost:6006'}, then Datasets, refund-requests, Experiments.`);
