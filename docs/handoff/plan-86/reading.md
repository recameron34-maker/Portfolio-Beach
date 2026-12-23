# Read a part that is live, as its first stranger, and fix what is wrong

Several parts of the portal went live on 2026-12-22 and 23 with no reading but their builders'. You built none of them. The people it is for load their own files into it now, on the live site: what you find late, they find first.

Follow `common.md` in this folder for how to work: made-up data only, words, tests first, commits, never another worktree, never `git stash`. What is different here:

- **Where you start.** Your worktree is `main` as it is live, on a branch of its own, installed and built. There is nothing to merge first.
- **If you are not the first.** When your branch has commits beyond `main`, or your worktree has open files, a reader before you was cut off. Read what they left first, finish or drop the open files, and go on from there: do not read again what their commits settle.
- **What you read.** The decision your task names, in `docs/decisions/0041-the-full-portal-on-own-files.md`, and the section of the docs it points to. Then the code, then its tests. The builder's claims are data: believe what you checked.
- **What may not change.** Every migration up to `0068` is frozen, because saved books are opened with it; so are the tables of the private store and the order of its columns. The headings of the entry workbook as it was sent (`packages/validation/src/book/entry-workbook.sent.ts`) are fixed: a filled copy of exactly that file is on its way. If a fix needs a new migration, take the number your task gives you and no other.
- **What you leave to others.** The other parts of `docs/handoff/plan-86/` are not built yet. A thing that is missing because its part has not come is not a fault: name it only if the page says something untrue about it.

## How to read

Try to break it. Work like someone whose own money is in the file. In this order of harm:

1. a wrong figure that looks right;
2. a figure or a row that is lost without a word;
3. a person who sees, or learns the existence of, what a wall or a role holds back;
4. a page that stops, or a book that does not open again after it was saved;
5. words a member of a private equity team would misunderstand, or that promise what the page does not do.

For each thing you suspect, write the failing test first and watch it fail for the reason you thought. If it fails, fix the code in the smallest clean way and keep the test. If it passes, the suspicion was wrong: drop it, or keep the test if it guards something nothing else does. Work out expected figures by hand or with a second, slower method, never with the code under test.

Look at least at: signs, scale (thousands, percent against fraction, a multiple against an amount), rounding, dates around midnight and the end of a month, two columns swapped, a duplicate counted twice, a total read as a row; an error that is swallowed, a skipped row or sheet nobody is told of; roles, walls, and a message that says a hidden record exists; an empty book, one row, thousands of rows, odd characters, a damaged file, the same file twice; two people saving at once; code that repeats something the repository has.

A fault outside your part that you come across: fix it if it is small and certain, otherwise report it with its example. Do not restyle, rename or rebuild what works.

## Time and the machine

Four cores and 16 GB are shared by all readers. One heavy command at a time, `--maxWorkers=1`, only the tests of what you touched (`pnpm exec vitest run <paths> --maxWorkers=1`, with `--testTimeout 90000 --hookTimeout 250000` for the API). No whole suite and no whole-workspace build: the person joining the parts runs those. Read long files in parts and search before you read.

Commit each fix with its test. Push your branch when a group of fixes is done and at the end, not after each commit: each push starts a build of the website that others wait behind. Open no pull request.

Before your report: types of the packages you touched (`pnpm exec tsc -b <packages>`; for the pages `pnpm --filter @pb/web exec tsc -p tsconfig.json --noEmit`), their tests, ESLint and Prettier on your files, `pnpm -s check:style`, `pnpm -s check:employer-data`.

## The report

Each defect: what goes wrong, an example input with the wrong output, how bad it is for the person who meets it, its fix and its test. What you read and found sound, and how you know. What is still open, plainly. Every check with its counts. The head commit you pushed.
