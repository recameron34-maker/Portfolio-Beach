# The second wave: how to work

Read `common.md` in this folder first; everything in it holds here (made-up data only, words, tests first, commits and their trailer, never another worktree, never `git stash`, never a pull request). What is different:

- Your branch starts from the joined portal (`pb/86-join`), which already holds the file reader, the book's API, the pages, the engine in the browser and the figures from stated totals. Do not merge anything into your branch; the person joining the parts does that. Your report names the head commit.
- The figures you will see on screen came from a walk of the joined portal in a real browser with a filled entry workbook. What confused a reader there is why your part exists. Keep that reader in mind: someone in a private equity team who loads one workbook, looks at Home, and decides within a minute whether to trust it.
- `packages/*` and `apps/api` are read from `dist` by most tests: after changing a package run `pnpm exec tsc -b packages/<name>` (and `apps/api` for the engine) before vitest. The calc project's own tests read `src`.
- The machine has four cores and up to eight people on it. Run only the tests you touched while working, with `--maxWorkers=2 --testTimeout 60000`; a test that only fails by time under load is run again alone before you believe it. At the end run the whole project you changed once (`--project api`, `web`, `calc`, ...), in parts of about a minute or two.
- A file under `apps/api/src/data/` cannot be opened with the Read tool (a deny rule for `./data/**` also matches it); `sed -n` in the shell is how it is read. Do not touch `config/local/`, `.env*`, `ChatGPT/hosting/owner.json` or `ChatGPT/hosting/team/owner.json`.
- New reserved numbers: ask nobody, take none. No migration unless your brief gives you its number.
- Docs are part of the work: the paragraph of `docs/18`, `docs/08`, `docs/04`, `docs/03` or `docs/06` your change makes untrue is corrected in the same branch, and your decision goes where your brief says. `docs/SESSION_LOG.md` is written by the person joining the parts: leave it.
