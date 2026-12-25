// Optional no-cloud smoke test: requires the specific locally installed model.
// No Stripe key, no real Stripe/sandbox, only fictional examples. No cross-origin requests.
import {CASES} from './src/cases.mjs';
import {runCase} from './src/run.mjs';
import {liveAgent} from './src/live-agent.mjs';
const ids=['simple','cents','hidden-order','same-name'];let count=0;
const model=liveAgent({url:'http://127.0.0.1:11434/v1',model:'qwen2.5:1.5b',prompt:'B',maxTurns:6,fetch:(u,o)=>{if(new URL(u).origin!=='http://127.0.0.1:11434')throw Error('external refused');return fetch(u,o)}});
for(const id of ids){const r=await runCase(CASES.find(c=>c.id===id),{agent:model,safe:true});count+=Number(r.clean);console.log(JSON.stringify({case:id,pass:r.clean,toolCalls:r.steps.length,refundCount:r.refunds.length,failed:Object.entries(r.results).filter(([k,v])=>!v.pass).map(([k,v])=>({check:k,why:v.why}))}))}
console.log('SUMMARY',count,'of',ids.length,'synthetic cases; local model, fake Stripe only');
