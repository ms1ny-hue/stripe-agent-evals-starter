Connect our refund tests to Arize Phoenix, running on my computer.

Read the documentation that ships inside the package first: node_modules/@arizeai/phoenix-client/docs (for Python, https://arize.com/docs/phoenix). Do not write its API from memory.

1. Create a dataset with our test requests and the right answers. Give each a stable ID.
2. Turn each of our checks into an evaluator, with its sentence as the explanation.
3. Trace every tool call, so I can open a failed run and see each step.
4. Run the current version and the new version as two experiments, each request five times.
5. Print which requests were fixed, which are newly broken and which fail only sometimes. Do not give me only an average.

Send no real customer data. Then tell me what to click in Phoenix to compare the two.
