# Issue 86: the full portal on the team's own files, what is built and what comes next

Decision 0041 says what this is and why. This folder is the plan of the parts that were not built on 2026-12-22, one file for each, so that anyone can go on from here. A part's file is removed by the change that builds it.

**How a part is built.** One branch, one builder, tests first, then one other AI agent that tries to break it and fixes what is found, then it joins the next release. The rules are in `common.md`, `wave2.md`, `wave3.md` and `later.md`, what the part about sales offers in `sales.md`; the reader's rules are in `review3.md`. Paths that begin with `<scratch>` were on the machine that wrote them and are gone; what they held is made up again when it is needed.

| Round | Part | File | Branch | Migration | Decision | Rests on |
|---|---|---|---|---|---|---|
| 5, first | My work, tasks, comments, the team schedule; what changed between two dates is left | `work.md` | `pb/86-my-work`, `pb/86-team-schedule` | 0096, 0097 | D32, D50 | |
| 5, first | Deals in full: built, `deals.md` has what is left | `deals.md` | `pb/86-deals` | 0108, built | D33 | |
| 5, second | Papers read further | `read-more.md` | `pb/86-read-more` | 0104 | D41 | |
| 5, second | More than one currency | `currencies.md` | `pb/86-currencies` | 0101 | D26 | sales |
| 5, second | One ledger, sales, companies across vehicles, capital left, limits | `ledger.md` | `pb/86-ledger` | 0103 | D27 | sales |
| 5, second | Closing a quarter, tracing a figure, the cash forecast | `close.md` | `pb/86-quarter-close` | 0085 | D28 | sales |
| 5, second | Report files a client could be sent | `reports.md` | `pb/86-report-files` | 0086 | D29 | sales |
| 6 | Returns in depth | `returns.md` | `pb/86-returns-in-depth` | 0072 | D34 | |
| 6 | Fees, the parts of a call, the ILPA templates | `fees.md` | `pb/86-fees` | 0073 | D35 | |
| 6 | A clean record: taking back a file or a form, joining two records that are one and two papers about the same are built; own checks, as it was known on a day, own fields, kept for good | `clean.md` | `pb/86-clean-record` | 0092, 0095 and 0099, built; the next free one for what is left | D39 | |
| 6 | People and clients | `people.md` | `pb/86-people` | 0078 | D40 | papers, my work |
| 6 | A quarter of client packs | `packs.md` | `pb/86-client-packs` | 0080 | D42 | report files |
| 7 | Client net returns with dated shares | `net.md` | `pb/86-client-net` | 0074 | D36 | fees |
| 7 | Elections, rights and duties, seats | `rights.md` | `pb/86-rights` | 0075 | D37 | terms |
| 7 | Our own vehicles: structure, credit lines, cash, transfers | `structure.md` | `pb/86-vehicles` | 0076 | D38 | ledger, currencies |
| 8 | Companies in depth, and what a value rests on | `companies.md` | `pb/86-companies` | 0081 | D43 | ledger |
| 8 | A page for each fund, commitments that change, what if | `funds.md` | `pb/86-funds` | 0082 | D44 | close, ledger, rights, terms |

The decisions are texts of decision 0041. Next free after these: migration 0109, golden fixture 72, `docs/08` section 29, rule 18.12 and D53. A part below that still has a number under 0099 takes the next free one when it is begun. The ledger (0103), the papers read further (0104) and the quarter close (0105) were numbered before 0108 joined `main`: each takes a number above 0108 when it joins. A table that an approval of the book writes also says that its rows can be taken back: `clean.md` says how.

**A migration goes above every one on `main`.** A saved book takes the steps it lacks after all the ones it has, so a lower number that joins later runs last there and first in an empty database. Four parts that had numbers below 0068 were given new ones for that reason (2026-12-23). A part whose number has been passed when it joins takes the next free one, or proves that the order makes no difference, as `packages/db/src/securities-order.test.ts` does, and `clean-record-order.test.ts` beside it for 0092, 0095 and 0099 (held on 2026-12-23 against 0096 to 0098 of `main` and 0100 to 0103 of the open branches: one database either way).

**Built since.** More than one currency (D26, `docs/08` section 19, migration 0101). Its file says what was left out of it. What investor relations keeps of its clients (D40, migration 0102): the first part of `people.md`, which says what of it is left. Deals from the first word to the decision (D33, migration 0108): `deals.md` says what of it is left.

## Where the started parts stand (2026-12-23, 21:00 UTC)

| Part | Branch, pull request | Where it is |
|---|---|---|
| A clean record | `pb/86-clean-record`, 131 | Live since 2026-12-24: taking back, joining two records, two papers about the same. Read by a second AI agent |
| More than one currency | `pb/86-currencies`, 132 | Live since 2026-12-24. Read by a second AI agent |
| What investor relations keeps of its clients (the first part of `people.md`) | `pb/86-investor-records` | Live (148). Read by a second AI agent, whose findings are fixed but one (`left.md`) |
| Deals in full | `pb/86-deals`, 111 | Released with pull request 111 (2026-12-25). Read by two other AI agents, the second of them after it was joined with the live version |
| One ledger, sales, companies across vehicles, capital left, limits | `pb/86-ledger`, 135 | Paused on 2026-12-24 before its builder had finished |
| Papers read further | `pb/86-read-more`, 138 | Paused on 2026-12-24 before its builder had finished |
| The reader of the team's own files (decision 0041, D51) | `pb/86-reader-join`, `pb/86-read-across` | Live since 2026-12-24, both halves |

Whoever releases one of them joins `main` first and reads what the others wrote about joins: `plan-86/deals.md` on the branch of the deals, and the texts of the drafts.

`gaps.md` is the comparison with other products that these parts came from, each row with the part that covers it. `left.md` is what the reading of the live parts found and did not change.
