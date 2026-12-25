Read this project and find every place where an AI model can cause money to move in Stripe: refunds, credits, discounts, invoices, subscriptions, payouts. Change nothing.

Give me a table with: the file and line, the tool or function the model can call, what it can choose itself (customer, amount, reason), what our code checks before the call, and the largest amount that one wrong call could cost.

Then tell me:
1. Which Stripe key the agent uses, and what else that key can do. Do not print the key.
2. Whether any package is deprecated. Stripe has deprecated @stripe/agent-toolkit and @stripe/mcp, for example. Check each package's own page.
3. Which one tool we should test first, and why. Choose by the size of the loss, not by how easy it is.
