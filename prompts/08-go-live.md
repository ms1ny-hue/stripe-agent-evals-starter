Prepare our refund agent for live use, in steps. Read https://docs.stripe.com/keys and https://docs.stripe.com/account/approvals first. Change nothing in our live Stripe account yourself. Write down what I must click.

1. A separate agent key with only the permissions it needs. List them, and say which call needs each.
2. An approval rule for refunds. At first a person approves every one. Later it may use two conditions, an amount and too many refunds in a short time. Join them with "or". The rule sees single refunds, not orders, so our own limit per order stays in the tool.
3. How our code handles Stripe's approval_required answer. It must tell the customer that a colleague is looking at it, and never say that the refund was made.
4. A daily list: refunds made, amounts, how many went to a person, how many a person turned down, and repeat refunds to one customer.
5. A switch that stops the agent's refunds at once. Test it.
6. The numbers that must be true before we raise the limit, and the ones that make us lower it again.

End with a checklist for me and a list of what you could not verify.
