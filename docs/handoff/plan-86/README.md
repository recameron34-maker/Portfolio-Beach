# Issue 86: the full portal on the team's own files, what is built and what comes next

Decision 0041 says what this is and why. This folder is the plan of the parts that were not built on 2026-12-22, one file for each, so that anyone can go on from here. A part's file is removed by the change that builds it.

**How a part is built.** One branch, one builder, tests first, then one other reader who tries to break it and fixes what is found, then it joins the next release. The rules are in `common.md`, `wave2.md`, `wave3.md` and `later.md`, what the part about sales offers in `sales.md`; the reader's rules are in `review3.md`. Paths that begin with `<scratch>` were on the machine that wrote them and are gone; what they held is made up again when it is needed.

| Round | Part | File | Branch | Migration | Decision | Rests on |
|---|---|---|---|---|---|---|
| First of all | The parts that are live, read by someone who did not build them. Its first fixes went out with session 67; the readers go on | `reading.md` | `pb/86-second-reading` | 0087 to 0090, where a fix needs one | D48 | |
| 5, first | The day of the firm: in the evening the portal is a day ahead | `day.md` | `pb/86-day` | 0091 | D47 | |
| 5, first | Search, downloads of every list, the data workbook, kept views | `lists.md` | `pb/86-lists` | 0069 | D31 | |
| 5, first | My work, tasks, comments, calendar, what changed | `work.md` | `pb/86-my-work` | 0070 | D32 | |
| 5, first | Deals in full | `deals.md` | `pb/86-deals` | 0071 | D33 | |
| 5, second | Papers read further | `read-more.md` | `pb/86-read-more` | 0079 | D41 | |
| 5, second | More than one currency | `currencies.md` | `pb/86-currencies` | 0083 | D26 | sales |
| 5, second | One ledger, sales, companies across vehicles, capital left, limits | `ledger.md` | `pb/86-ledger` | 0084 | D27 | sales |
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

The decisions are texts of decision 0041. Next free after these: a migration above every one on `main` and in a branch (0092, 0095 and 0099 are the clean record, 0093 currencies, 0094 the lists), golden fixture 70, `docs/08` section 27, `docs/18` section 29, rule 18.12 and D49. A table that an approval of the book writes also says that its rows can be taken back: `clean.md` says how.

**A migration goes above every one on `main`.** A saved book takes the steps it lacks after all the ones it has, so a lower number that joins later runs last there and first in an empty database. Four parts that had numbers below 0068 were given new ones for that reason (2026-12-23). A part whose number has been passed when it joins takes the next free one, or proves that the order makes no difference, as `packages/db/src/securities-order.test.ts` does, and `clean-record-order.test.ts` beside it for 0092, 0095 and 0099 (held on 2026-12-23 against 0096 to 0098 of `main` and 0100 to 0103 of the open branches: one database either way).

## Where the started parts stand (2026-12-22, 23:00 UTC)

Each branch was cut from the fifth release or before it. None has been read by a second person. A last commit called "Work in progress" is what its builder had open when the work stopped: its tests were not all run.

| Part | Branch, pull request | What is on it | What is left |
|---|---|---|---|
| Deals in full | `pb/86-deals`, 111 | The tables, the rules, the API, the pages, the documents and the website's text | The last fixes, then all checks |
| My work, tasks, calendar | `pb/86-my-work`, 114 | Tasks and comments on any record, what is awaited from each manager, the list of what waits, in the API and on most pages | The pages of my work and the calendar, documents, all checks |
| Search, downloads, kept views | `pb/86-lists`, 115 | One search, a download of every list, kept views, the data workbook, its documents | `ci` failed at 2451558: the last commit begins the repair |

`gaps.md` is the comparison with other products that these parts came from, each row with the part that covers it.
