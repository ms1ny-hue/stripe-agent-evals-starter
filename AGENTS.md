# For AI coding tools

- Sandbox only. Never add support for live Stripe keys here.
- `npm test` must pass. `npm run demo` must run with no keys and no packages, so keep `src/` free of package imports, except `src/judge.mjs`.
- Amounts are whole cents everywhere. The right answer comes from `src/policy.mjs`, never from a model.
- A check reads what happened in Stripe. It never trusts the agent's reply.
- The rules that protect money live in `src/tools.mjs`, not in a prompt.
- Never weaken a check or change an expected answer to make a run pass.
- Test data is made up. Never add real customer names, emails or messages.
