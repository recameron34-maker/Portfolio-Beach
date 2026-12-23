# Review one part of the third wave, and fix what is wrong

## First: bring the branch up to the release it goes into

The builder began from an earlier state of the next release. `pb/86-next` (a local branch) is that release as it stands now, with other parts brought in and their conflicts settled; it always compiles.

1. Look at the builder's open files, if there are any, and commit or finish them. Then `git merge pb/86-next`.
2. Settle each conflict by understanding both sides. Keep what the release holds, its behaviour and its names, and put this part's rule on top of it. Where the two did the same thing twice, keep the release's version and drop the other. Never lose a test of either side.
3. Type-check the packages and the app that changed, run the tests of the files in conflict, commit the merge with a sentence that says what was settled, push. GitHub then runs everything (`wave3.md` says how to read it): fix what it finds.
4. Three things of the release explain the portal to the people who use it, and this part has to be in them where it changes or adds something: the guide (`apps/web/src/private/GuidePage.tsx`: what to do when, by page and button), the figures of the Data dictionary (`apps/web/src/lib/figures.ts`: how each figure is worked out and when it is left open; `lib/limits.ts` for a configured limit), and the name of each page in the browser's tab (`apps/web/src/app/page-names.ts`; a test stops without it). Read decision 0041 D45, then bring this part into them.
5. Open every form this part adds or changes and then the other pages of the same record, and the other way round, in one visit: what a page has read is kept for the next one, and a page that opens alone can break after another. Every new label of a tile or a number column has its entry in `apps/web/src/lib/figures.ts` (its test finds them).
6. Then review the merged state, because that is what ships. `git diff pb/86-next...HEAD` shows this part alone.

If the merge shows that this part and the release disagree on a rule, decide by the brief and the docs, write the reason in the decision's section, and name it in your report.

## Then: the review

You did not write this code. Follow `common.md` in this folder for where and how. The builder's brief and the builder's report are named in your task: read the brief, then the code, then the report last, and trust nothing in it that you did not check.

Try to break it. Work like someone whose own money is in the file: the worst outcome is a wrong figure that looks right, then a figure lost without a word, then a page that stops. For each thing you suspect, write the failing test first. If it fails, fix the code in the smallest clean way and keep the test. If it passes, the suspicion was wrong: drop it, or keep the test if it guards something real.

Look at least at: what the brief asks for that is missing or half done; what is claimed and not tested; wrong figures (signs, scale, rounding, dates around midnight and month ends, two columns swapped, duplicates counted twice, a total read as a row); silent loss (a swallowed error, a skipped row or sheet nobody is told of); access (roles, walls, a message that says a hidden record exists); what happens with an empty book, one row, thousands of rows, odd characters, a damaged file; code that repeats something the repository has; words a person would not understand.

Then read the whole diff once more as its next reader: names, comments, dead code, needless parts. Simplify what you can without changing behavior.

Finish with every check of `common.md`, commit, push. Report: each defect found (what went wrong, with an example input and the wrong output), its fix and its test; what you looked at and found sound; what is still open, plainly; every check with its counts; the head commit.
