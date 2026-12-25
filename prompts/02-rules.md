Write our refund rules as code, in one small file with no other logic.

First ask me these, one at a time, and suggest a default for each: up to what amount may the agent refund alone, how old may an order be, who must be asked above that, and what is never refundable.

Then write a function that takes a request and an order, and returns exactly one of: refund this amount on this payment, ask a person, or do nothing. It must not call a model. Use whole cents. Add tests for the edges: exactly at the limit, one cent above, the last allowed day and the day after.
