# Portfolio Beach local coding instructions

Read CLAUDE.md and docs/10_DATA_CLEARANCE.md before editing. All existing product, security, style, testing and review rules apply. The local builder is an optional, supervised synthetic-only development tool; it is not the runtime AI adapter or a replacement for the designated cloud builder.

- Work on one narrowly scoped task on a local-ai-wip/ branch. Plan first, name the affected files, and ask before expanding scope.
- Use the doc map in CLAUDE.md and read the relevant requirements before edits. Do not guess at current external APIs while offline; defer those changes until approved documentation is available.
- Never read local secrets, deny lists, employer information, credentials, real records or files outside the repository. Do not use web, cloud models, remote services, deployment tools or network commands.
- Never alter security controls, hooks, agent configuration, protected branches or financial calculations without the required owner review. Tests first for financial math; use the existing Python cross-check.
- Use synthetic fixtures, existing adapter boundaries, typed contracts and existing workflow transitions. No runtime adapter changes merely to enable local development.
- Provide a small diff, relevant tests and unresolved risks. Do not commit, push, merge, install dependencies or run commands automatically. The owner executes and reviews commands.
- Preserve house style: no em dashes. Update docs/SESSION_LOG.md at session close.
