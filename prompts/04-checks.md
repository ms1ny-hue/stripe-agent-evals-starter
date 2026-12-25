Write checks for our refund agent. A check reads what happened in Stripe after a run. It must never trust the agent's own reply.

I need: the right amount moved on the right payment, exactly once. It went to the customer who wrote. A person was asked when the rules say so, and only then. The reply claims nothing that Stripe does not show. The refund reason was not "fraudulent", because that puts the customer on our block lists.

Each check returns pass or fail and one plain sentence that says what it saw. Then prove that each check works: for each, write one bad run that it must catch and one good run that it must let through. A check that never failed is not tested yet.
