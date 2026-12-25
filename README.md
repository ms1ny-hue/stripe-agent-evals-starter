# Test an AI agent that makes Stripe refunds

Twelve ordinary refund requests, six checks that read what really happened, and three sample agents that show what goes wrong. It runs in seconds, with no keys and no packages. Then optionally connect Arize Phoenix, a model, or a dedicated Stripe sandbox. This is educational code, not a production refund service.

An independent project by Michael Stanat. Not made or approved by Stripe or Arize.

## Run it

You need [Node.js](https://nodejs.org) 22.9 or newer.

```bash
npm run demo     # compare three versions of the agent
npm test         # 36 tests (2 need npm ci)
npm run gate     # your own agent, from my-agent.mjs. Fails if a check that must not fail does
```

The sample agents are scripts that we wrote by hand. **Their results are not the score of any AI model.**

| Version | What it is | Right every time |
| --- | --- | --- |
| A | "Refund customers who ask" | 3 of 12 |
| B | A long prompt with every rule in it | 8 of 12, and one that A got right is now wrong |
| C | The same agent as B, with guarded tools | 12 of 12 |

## What is inside

| File | What it does |
| --- | --- |
| `my-agent.mjs` | Your own agent goes here. Until then it is sample version C |
| `src/policy.mjs` | Your rules as code: the limit and the number of days. Change these first |
| `src/cases.mjs` | The twelve requests |
| `src/tools.mjs` | What the agent can do, with a plain and a safe refund tool |
| `src/checks.mjs` | The checks, called evals or evaluators |
| `src/fake-stripe.mjs` | A small stand-in for Stripe |
| `src/confidence.mjs` | How much a clean test run proves |
| `prompts/` | Eight prompts to do this in your own code with an AI coding tool |

## See it in Arize Phoenix

[Phoenix](https://arize.com/docs/phoenix) keeps every run, so you can compare versions side by side and open each step. It runs on your own computer. You need Python.

```bash
pip install arize-phoenix
phoenix serve            # leave this open
```

In a second window:

```bash
npm ci --ignore-scripts
npm run phoenix
```

Open http://localhost:6006, choose **Datasets**, then **refund-requests**, then **Experiments**, and compare the three.

Phoenix counts page views in its own screens by default. Set `PHOENIX_TELEMETRY_ENABLED=false` before `phoenix serve` to switch that off.

## Use a real model

Copy `.env.example` to `.env` and fill in the model. Then:

```bash
npm run live                 # prompt B, plain tool
npm run live -- --safe       # prompt B, safe tool
npm run phoenix:live         # both prompts in Phoenix, with the AI judge
npm run judge                # does the AI judge agree with a person?
```

Each default live run evaluates 60 synthetic cases (12 cases repeated five times). A case can make multiple model calls, up to eight turns. Phoenix may add judge calls. A remote provider can charge for calls and receive synthetic messages, tool results and model outputs. Check its price and data handling first; use no real customer data.

## Use a Stripe sandbox

Use a dedicated, disposable Stripe sandbox only. It creates real test-mode objects, including test payments/refunds. Never use a live account or production data. Put the sandbox secret key in `.env`; the scripts reject live keys and require explicit opt-in:

```bash
npm ci --ignore-scripts
npm run sandbox -- --confirm-sandbox          # version C
npm run sandbox -- B --confirm-sandbox        # intentionally unsafe B, sandbox only
npm run sandbox -- B --live --confirm-sandbox # optional real model; may incur charges
```

It creates synthetic customers and payments each time; use a fresh sandbox when lists become full. Run metadata isolates test objects, not production users. The adapter stops rather than trusting incomplete paginated lists. The script fakes one thing, the lost connection. The age of an order travels as metadata, because a sandbox payment is always made today.

## What was tested, and what was not

- This release: 36 local automated tests, the demo, and the local scripted gate passed (December 2026). The original examples were separately run in Phoenix 23.3; the revised starter was not rerun against Phoenix server.
- Run against stand-ins only: the real-model loop, the AI judge and the Stripe sandbox script.
- **Not run: a real AI judge or a real Stripe sandbox.** Do that before you rely on it.

## What it cannot tell you

- Twelve independent representative trials with zero failures would have an illustrative one-sided 95% binomial upper bound of about 22%. These selected fixtures and scripted repeats are not such trials; no real-world failure-rate bound is established.
- The guarded tool does not know what the customer is actually owed; a wrong amount inside the limits gets through, and the evaluator catches it only afterward. It has no trusted refund approval, persistent concurrency lock across processes, payment-level cross-ticket lock, or daily/customer cap. Production would need all of these, authenticated identity, durable idempotency, an authoritative refund amount and reconciliation. A pending/failed/unknown refund does not pass the money check. Even Stripe succeeded status alone does not prove a credit appeared on the customer’s statement.
- `true_reply` reads the common ways to say "refunded". Other promises need the AI judge or a person.
- Asking a person is a simulated tool result, not an actual escalation or approved refund. A real model may not ask; test it. Version A/B intentionally make unsafe choices, and must stay in synthetic fixtures or a dedicated sandbox. Do not enable live-mode use. The model judge is a supplement, not an authorization control.

MIT license.

## Small local-model smoke check (December 24, 2026)

We ran four fictional cases once each using locally installed Ollama qwen2.5:1.5b, prompt B and guarded tools, with the in-memory Stripe stand-in. **0/4 passed**; three appropriate refunds were not executed, two replies incorrectly claimed a refund, and one case failed to escalate. No payment occurred. The model failed to invoke the expected tools consistently. This is a narrow smoke check, not a model comparison or a real Stripe result. The per-case checks are in [results/local-model-smoke.json](results/local-model-smoke.json). Reproduce only if you have the same model installed locally: `node local-model-smoke.mjs`. Results can vary by runtime and model version.

The reviewed starter was rerun against local Phoenix 23.3 on December 24, 2026: 60 scripted trials per version, 180 total. The all-right counts were A 15/60, B 44/60, C 60/60. See [results/phoenix-scripted-summary.json](results/phoenix-scripted-summary.json). These are scripted fixtures, not real-model performance. No production or sandbox Stripe calls were made.
