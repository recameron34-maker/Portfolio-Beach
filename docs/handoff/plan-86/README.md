# Issue 86: the full portal on the team's own files, what is built and what comes next

Decision 0041 says what this is and why. This folder is the plan of the parts that were not built on 2026-12-22, one file for each, so that anyone can go on from here. A part's file is removed by the change that builds it.

**How a part is built.** One branch, one builder, tests first, then one other reader who tries to break it and fixes what is found, then it joins the next release. The rules are in `common.md`, `wave2.md`, `wave3.md` and `later.md`, what the part about sales offers in `sales.md`; the reader's rules are in `review3.md`. Paths that begin with `<scratch>` were on the machine that wrote them and are gone; what they held is made up again when it is needed.

| Round | Part | File | Branch | Migration | Decision | Rests on |
|---|---|---|---|---|---|---|
| 5, first | Search, downloads of every list, the data workbook, kept views | `lists.md` | `pb/86-lists` | 0100 | D31 | |
| 5, first | My work, tasks, comments, the team schedule; what changed between two dates is left | `work.md` | `pb/86-my-work`, `pb/86-team-schedule` | 0096, 0097 | D32, D50 | |
| 5, first | Deals in full | `deals.md` | `pb/86-deals` | 0102 | D33 | |
| 5, second | Papers read further | `read-more.md` | `pb/86-read-more` | 0079 | D41 | |
| 5, second | More than one currency | `currencies.md` | `pb/86-currencies` | 0101 | D26 | sales |
| 5, second | One ledger, sales, companies across vehicles, capital left, limits | `ledger.md` | `pb/86-ledger` | 0084 | D27 | sales |
| 5, second | Closing a quarter, tracing a figure, the cash forecast | `close.md` | `pb/86-quarter-close` | 0085 | D28 | sales |
| 5, second | Report files a client could be sent | `reports.md` | `pb/86-report-files` | 0086 | D29 | sales |
| 6 | Returns in depth | `returns.md` | `pb/86-returns-in-depth` | 0072 | D34 | |
| 6 | Fees, the parts of a call, the ILPA templates | `fees.md` | `pb/86-fees` | 0073 | D35 | |
| 6 | A clean record: take back a file, merge doubles, own checks | `clean.md` | `pb/86-clean-record` | 0099 | D39 | |
| 6 | People and clients | `people.md` | `pb/86-people` | 0078 | D40 | papers, my work |
| 6 | A quarter of client packs | `packs.md` | `pb/86-client-packs` | 0080 | D42 | report files |
| 7 | Client net returns with dated shares | `net.md` | `pb/86-client-net` | 0074 | D36 | fees |
| 7 | Elections, rights and duties, seats | `rights.md` | `pb/86-rights` | 0075 | D37 | terms |
| 7 | Our own vehicles: structure, credit lines, cash, transfers | `structure.md` | `pb/86-vehicles` | 0076 | D38 | ledger, currencies |
| 8 | Companies in depth, and what a value rests on | `companies.md` | `pb/86-companies` | 0081 | D43 | ledger |
| 8 | A page for each fund, commitments that change, what if | `funds.md` | `pb/86-funds` | 0082 | D44 | close, ledger, rights, terms |

The decisions are texts of decision 0041. Next free after these: migration 0103, golden fixture 70, `docs/08` section 27, rule 18.12 and D51. A part below that still has a number under 0099 takes the next free one when it is begun.

**A migration goes above every one on `main`.** A saved book takes the steps it lacks after all the ones it has, so a lower number that joins later runs last there and first in an empty database. Four parts that had numbers below 0068 were given new ones for that reason (2026-12-23). A part whose number has been passed when it joins takes the next free one, or proves that the order makes no difference, as `packages/db/src/securities-order.test.ts` does.

## Where the started parts stand (2026-12-22, 23:00 UTC)

Each branch was cut from the fifth release or before it. None has been read by a second person. A last commit called "Work in progress" is what its builder had open when the work stopped: its tests were not all run.

| Part | Branch, pull request | What is on it | What is left |
|---|---|---|---|
| Deals in full | `pb/86-deals`, 111 | All of it, on the state of main of 2026-12-23: `deals.md` says what | The three points of `deals.md`: what a vehicle has left to invest (it comes with the ledger), which client was offered a deal and said no, and a new deal in another currency (once the part about currencies is in) |
| My work, tasks, team schedule | `pb/86-my-work`, 114 | All of it, on the state of the second reading: `work.md` says what (2026-12-23) | Items 6 to 9 of `work.md`, in a later release |
| Search, downloads, kept views | `pb/86-lists`, 115 | One search, a download of every list, kept views, the data workbook, its documents | `ci` failed at 2451558: the last commit begins the repair |

`gaps.md` is the comparison with other products that these parts came from, each row with the part that covers it. `left.md` is what the reading of the live parts found and did not change.
