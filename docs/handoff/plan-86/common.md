# What every builder of issue 86 follows

You build one part of Portfolio Beach, a portal for a private equity co-investor team. The owner has a portal with every page but no way to put their own data in. This work gives them that: the real app runs in the browser on files they upload. The plan is `docs/decisions/0041-the-full-portal-on-own-files.md`. Read it first, then `packages/validation/src/book/kinds.ts`, `packages/validation/src/book/reading.ts` and `packages/contracts/src/book.ts`. Then read what your own brief names.

**Where.** Work only in the git worktree and on the branch your brief names. Start every shell command with `cd <your worktree> &&`. Other builders are working at the same time in other worktrees: never touch those, never use `git stash`, never switch branches. The three shared files above are the contract between the parts. Do not change them unless your part cannot work otherwise; then make the smallest additive change and name it in your report.

**Data.** Made-up data only, everywhere (tests, examples, comments, commit messages). Names are plainly invented ("Example Growth Partners III", "Sample Beach Co-Invest I", "Trial Cedar Holdings"). If you search the web, use generic words only and never mention this project or its owner. Never read `.env*`, `secrets/`, `config/local/denylist.txt`, `data/`, `ChatGPT/hosting/owner.json` or `ChatGPT/hosting/team/owner.json`.

**Code.** TypeScript strict, no `any`, relative imports end in `.js`, explicit return types on exported functions. `packages/validation/src` and `packages/xlsx/src` are domain code for ESLint: no argless `new Date()`, `Date.now()`, `Math.random()` or `parseFloat`; no regular expression built from data; no super-linear regular expression. Money is decimal text through `@pb/calc`'s `D`, never a JS number. No new dependency unless your brief names it. Reuse what exists (rule 7): look before you write a helper. Comments say why, in the calm voice of the files around them; keep them short.

**Words.** No em dash and no en dash anywhere, not even in comments (`pnpm check:style` fails on them). Never a phrase of the banned list in `config`. Text a person reads is plain and says what to do next. Never invent a figure: a gap stays a gap and is said to be one.

**Tests.** Write the failing test first. Never skip, loosen or delete a test to get green; if an existing test is wrong because the behavior was decided to change, say so in the report. Four cores are shared by several builders: while working run only what you touched (`pnpm exec vitest run <paths> --maxWorkers=2`), and never leave a process running. A command should finish in about a minute; split a longer one.

**Before you finish**, all of these pass in your worktree, and you say so with the counts: `pnpm exec tsc -b`, the tests of every package you touched, `pnpm exec eslint <your files>`, `pnpm exec prettier --check <your files>`, `pnpm check:style`, `pnpm check:employer-data`.

**Commits.** Small, each one passing. The subject says what changed in plain words and ends with "(issue 86, <slice>)". The author and the last lines are those the session is given.

Push your branch after each commit: `git push -q origin <your branch>`. Never push anywhere else, never force, never open a pull request, never deploy, never run `pnpm --filter @pb/site build`.

**If you are cut off**, what is committed and pushed is what survives: commit often.

**Your last message** is read by the person putting the parts together, not by the owner. Give: what is built; the exact signatures others call; what you decided and why; what is not done or not sure; every check you ran with its result, honestly; the head commit.
