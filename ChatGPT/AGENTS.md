# Working on Portfolio Beach locally

Read the root CLAUDE.md and the docs relevant to the requested change. The local profile is an opt-in development tool. The core project documents its existing builder and its separate runtime model policy.

- Work with synthetic records. Keep credentials, model weights, sessions, real business data and local databases outside source control.
- Put this workspace's changes under ChatGPT/. The Lab uses the existing theme and fonts from the checkout. Its routes live under /secret.
- Make a small reviewable change. Check the affected behavior using its normal entry point, inspect the diff and report what ran.
- For the Lab, run `python3 -m unittest discover -s ChatGPT/lab/secret -v`. Its README documents the full browser journey. For core package checks, use the scripts in the root package.json.
- Leave commits and pushes to the operator of the local Aider session.
