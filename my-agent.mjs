// Your own agent goes here. `npm run gate` tests this file.
// Until you change it, it is sample version C, so the gate always passes.
//
// `agent` receives the tools, the request and your rules. It calls the tools and returns its reply to the customer:
//   agent: async ({tools, ticket, policy}) => {
//     const [customer] = await tools.find_customer({text: ticket.from});
//     ...
//     return 'I have refunded your $38.';
//   }
// For a real model, use: agent: liveAgent({prompt: 'B'}) from ./src/live-agent.mjs
import {VERSIONS, sampleAgent} from './src/sample-agents.mjs';

export default {name: 'My agent (still sample version C)', safe: VERSIONS.C.safe, agent: sampleAgent('C')};
