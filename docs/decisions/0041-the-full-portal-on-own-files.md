# 0041: The full portal on the owner's own files

- **Status:** Accepted on 2026-12-22 as the build plan. The rule texts in the section "Words for the owner" are proposals and none is applied.
- **Date:** 2026-12-22
- **Deciders:** the repo owner (what the portal must do, and that their data may be used on the site); the builder, under the owner's standing instruction of 2026-11-18, for everything else.
- **Issue:** 86

## Context

The owner, 2026-12-22, as typed:

- "For context; I'm allowed to use our data on the site now, i just need to make it injest detail without using the MCP at the moment, as i don't have access to the entra admin"
- "I also want the full on regular PE portal to work with the data I give it, including if we start giving it pcaps and quarterly report files. I also want to make sure you have programmed all the needed capabilities"
- "You may also search the web and take a look at competing portfolio management softwares and make sure this is a thorough offering; consider how to approach any missing capabilities"

What was there that day:

1. **The main app** (`apps/web`, `apps/api`): every module, but no place to run on the owner's data. The website shows it as a recorded demo. Its API could not open a vehicle, a sponsor, a fund, a company, an investment, a commitment or a client: they existed only in the made-up dataset. It read capital account statements only by looking up recorded answers.
2. **The private area of the website** (`ChatGPT/hosting`, `/secret/team`): a working sign-in (key, authenticator code, seats, roles) and a private store, with a second, smaller portal that keeps its own copy of the record as arrays. Its import refused 15 of 18 ordinary ways of writing a schedule: a dollar sign, a title above the headings, "Fair Value ($)", a dash for an empty cell, a value with more than four decimals.

So the owner had a full portal with no way in, and a way in with a small portal behind it.

## Options considered

1. **Grow the small portal** until it does what the main app does. Every rule, page and calculation would be written a second time (CLAUDE.md rule 7), and the two would drift.
2. **Run the main app in the firm's Azure** (decisions 0001, 0028, 0034 Option B). Still where it should end up. It needs the firm's IT and an Entra administrator, which the owner does not have.
3. **Run the main app's API on the website's host.** The host is a Cloudflare Worker with 128 MB of memory, and the database engine alone starts with 128 MB. A rented database would be a new paid service holding the record at another company.
4. **Run the main app's API and its database in the browser, and keep the book in the private store.** Chosen.

What was measured before choosing (2026-12-22, this container's Chromium, made-up data): the real API with all of its migrations is ready in 3.5 seconds inside a background worker, under a content policy that allows only the site's own files. All 42 list addresses answered 200, most in under 50 milliseconds. The page uses about 280 MB. The whole book of the small dataset (69 tables with rows) is written out in 0.13 seconds and is 187 KB compressed; read back into a fresh database it gives the same text, byte for byte, in 0.23 seconds.

## Decision

**D1. The engine.** `apps/engine` runs the unchanged API (`AppModule`, every guard, every row-level policy) in a web worker over the in-process Postgres the tests already use. An adapter answers the page's requests in place of Express. Nothing in `apps/api` knows where it runs. Node modules the API uses are answered by small real stand-ins (hashes, ids, paths, in-memory files, compression); one that is not needed is absent and refuses, never a fake.

**D2. The book.** A saved book is one compressed file: the id of the last migration it was written under, every row of every table as `COPY` text, and the sequence values. To open one, the engine builds the schema up to that migration, loads the rows with triggers off (they are the rows of a consistent database), then runs the later migrations as an installation would. The book holds the record and its audit trail and history, not the files.

**D3. The store.** The private store (`TeamBook`) gains tables and changes none: saved books and uploaded files, each in parts. A save names the version it was made from and is refused when someone else saved in between; the engine then opens the newer book, applies the person's own unsaved requests to it again in order, and saves; what no longer applies is shown to them, never dropped in silence. The last 50 versions are kept, the last of each hour for a week, and the last of each day for 90 days (every change is a version, and one busy quarter of an hour made fifty of them); when these take more than 300 MB, the newest five come first, then the last of each day, then the last of each hour, then the others, and never fewer than ten. Going back to a version writes it as a new version, so going back can be undone. Files are kept once by their SHA-256.

**Two people with one record.** What a person entered is put on top of a colleague's version only where it still does what they approved. Someone who approved "from 110 to 112" never approved "from 125 to 112", so the figure that was saved first stands. The other person is told the record, the figure and what they had entered, and enters it again if it is still right. Two different facts about one record are both kept, and so is the same change made by both. A form that was open meanwhile is held to it too: it says what it showed in the fields it sends, and the API writes over nothing else (412, with the fields); the form then shows what stands there now, and a second Save takes its place. The rows of a file are held to the same rule when they are approved. Set aside: letting the later one win, which would replace a Locked value with a figure nobody compared with it; and asking at once which of the two is right, which would hold up everything else that person entered.

**D4. Files of the app.** The app and the engine are static files under a prefix the Worker never serves without a session: any request for it from outside is a 404.

**D5. Who a person is.** The private area's sign-in and its seats stay the only way in. A seat's role gives the app roles: an editor prepares (operations, deal team, investor relations), a reviewer approves (deal team, approver), a reader views, and the owner has all of them. Rules that need two people stay: whoever prepares a value cannot approve it (SEC-5.6). A team of one could then lock nothing, so the owner may act in a second, named seat, "second look". The audit trail shows which seat did what, and that both belong to one person. It is a second look, not a second person, and the app says so where it matters.

**D6. One way to write a record.** Everything the team records, from a file or a form, is one row of one kind (`packages/validation/src/book/kinds.ts`): read, linked, staged in `stg.intake_row`, approved by a person, written in one transaction with its audit event (rules 5 and 6). A form is a file of one row, staged and approved in one step by whoever may approve it. The sources are `book` and `entry`.

**D7. Reading the team's own files.** Decision 0034 allowed only fixed templates and refused everything else. The owner asks for their files to go in as they are, so for this source that rule is replaced by four:
1. A sheet is recognized from its headings, wherever they are, by a written list of the words people use. What was understood is shown first: each column with its heading, its field and three of its cells, and every row left out with the reason. The person can change any of it.
2. Nothing is guessed about a figure. What cannot be read is a problem on that row, naming the cell. A dash or "n/a" is a gap, never a zero. A figure with more decimals than money has is rounded to the cent and the row says so. A stated total is compared with the rows it covers.
3. A name links to a record only when it is the same name or a recorded other name. A close name is asked about, once, and the answer is remembered.
4. What the file does not say and the record needs (a currency, a date, a vehicle) is asked once for the sheet. A record that would be opened is listed before it is opened.

**D8. What others state about our positions.** A schedule and a capital account statement give totals to a date, not dated flows. They are kept as stated, in one table, `mon.position_statement` (an investment or a commitment, the date, the balances, the source). The rule for figures is `docs/08` section 18: the dated flows on record are the source while they hold what the latest approved statement says was paid in and received; where they fall short of it, some payments are not on record, and its totals are the source, with the flows since added to them. The multiple is worked out either way; an IRR needs every date and reads "not calculable" until the flows are in; each figure says which of the two it rests on, and a difference is shown, not corrected. The first wording made the dated flows the source "whenever there are any". Set aside: the first later call to be recorded would then have stood for the whole of what was ever paid in, and a holding of 10 million at 1.2x would have read as a holding of 1 million at 12x.

**D9. A value someone else states.** The closing balance of a capital account statement, or the value in an approved schedule, is the administrator's or the sponsor's figure. Approving the row or the statement records it as the Locked value for its date: no one here prepared it, so the preparer is empty, and the approver and the source are on it. Changing a value already Locked needs an approver and a reason, and keeps the earlier version. Values the team works out itself go through the existing steps, unchanged.

**D10. A PDF is a file of rows.** `@pb/pdf` already reads the text and positions of ordinary PDFs (checked on files made by three different programs). A reader made of labels and rules, with no AI model (`packages/statements`), finds what a capital account statement, a capital call, a distribution notice and a quarterly report say. It gives rows of the kinds of record, as a workbook does, and they go the same way: shown first, each figure with its page and the words it was read from, then linked, staged and approved together (D6). With forty statements a quarter a person sees one table in which each row says whether it adds up and whether it matches the record. What the reader cannot find is a gap. A scanned page has no text and is said to have none; its figures are typed in. Set aside: the existing review page of the extraction, one document at a time, which stays as it is for the day an AI model reads (its switch, `ai.extraction`, is off here).

*The paper itself is kept.* A PDF that gave rows becomes a document of the hub when it is taken in, not when it is approved, so whoever approves its figures can open it. Every figure read from it names that document and the page it stands on (rule 6).
- *Filed by the person who takes it in*, as what it was read as (a statement, a capital call, a distribution notice, a quarterly report), so it never waits in the review queue for a second answer to the same question. The same content is one document, however often it is added.
- *For what its rows are about.* A statement or a notice of our account in a fund is the fund's and names no position (decision 0023: that is what the tracker of expected statements waits for); it is found under the position that carries the commitment all the same. One of a co-investment or a continuation vehicle is the position's, and a company that two vehicles hold has its report filed for the first of them. A paper whose rows open what they are about, or wait for it, is linked when they are approved.
- *Behind the wall its rows stand behind* (SEC-5.3). The link is written with the row, by the system, whoever adds the paper. One link holds one wall, so a paper about two walled records, or about a walled sponsor's fund, is not kept, and nothing is said of it.
- *Not a client's own account* (SEC-5.2): everyone who signs in may open a document that names no position. The file says that it is not kept; its figures are.
- *Not a workbook*: it may hold the figures of every vehicle, and no one position is what it is about.

**D11. What stays off here.** Outlook, Teams, SharePoint, the look-through provider and AI models say "not connected". Bank details are not kept: the register of wire instructions is off, because its key would have to live beside the data. What only works through one of these is left out of the menu, the tabs and the links to work (one list, `NOT_IN_PRIVATE` in `apps/web/src/app/nav.ts`); its pages still answer at their addresses. The assistant's fixed questions stay on: they are answered from the record by rules, no model reads or writes anything, so they carry no "AI draft" mark. A person who holds the roles of every desk, as an editor does, gets a menu of their own (`everyDesk` in `config/role_focus.json`) that leads with adding files. The lists offer no direct loan (the owner, 2026-12-09); the words stay on them for a record that has one.

**D12. The small portal.** It stays where it is until the full portal holds what it holds. Its saved rows and tables can be brought over. It is then removed, so that one portal is left (rule 7).

**D13. More than one currency.** A position is recorded in its own currency. A total across currencies needs a rate on record for the date; with none it reads "not calculable" and names the rate that is missing. Until that slice is built, a row in another currency than the book's is held with that reason, never added up.

**D14. A notice is settled by its payment.** The private portal releases no money (D11), so a notice there could never be finished: a trade ticket needs a verified wire. A notice loaded from a file, whose payment is on record as a cash flow, read as overdue for ever, and a team that loads its past notices saw a wall of false alarms. The team pays through its own bank or its administrator; the portal only has to know that it was paid. So the cash flow on record that answers a notice settles it: of the same commitment or investment, going the same way, for the whole amount to the cent, from the day of the notice to 45 days after its due date, and the only one it can be. Where a second payment or a second notice is nearly as close, less than a week further off, the portal settles nothing and the page of the notice asks which it is. A payment that is corrected and does not answer the notice any more opens it again. The exact rule, the two commands and their audit events are in `docs/18` section 3; the two numbers are in `config/definitions.json` (`capitalActivity`). It holds in every build, since it releases nothing; only the private portal shows a notice as received, reviewed and paid.

- *Set aside: marking a notice paid by hand, without a payment.* It would say that a figure is settled which no record shows. Whoever knows that a notice was paid records the payment, from the notice's own page with the form filled in, and the rule does the rest.
- *Set aside: matching by the nearest amount, or by a payment of a part of it.* A difference of a cent may be a bank charge or another call; a guess would hide it.
- *Set aside: choosing the nearest of two payments whatever stands beside it.* Two equal calls in one quarter are common, and each payment would settle the other's notice as often as not.
- *Set aside: opening a notice again at the state it was settled from.* One of the two records was wrong, so it is reviewed again; and the state is in the audit trail, not on the notice, where a column would have to keep it.
- *Set aside: settling again what a person opened again.* The rule never overrules a person: it stays open until something new is on record.

**D15. Late is judged by the quarter that is due.** The watchlist called a company's figures stale once the newest quarter was more than 75 days old. Companies report by quarter, so it flagged every position from day 76 after a quarter end until the next quarter was approved, about two thirds of the year: a clean book of September's figures, loaded on December 22, read "Stale valuation" on every line. A value was stale from the very day a quarter ended, when nobody can have one yet. Now a quarter is *due* a set number of days after it ends, the quarter that is due on a day is the latest one that ended at least that long before, and a position is late when the newest quarter it has on record is older than that one, to the few days a sponsor may close its books early (`priorYearPeriodEndToleranceDays`).
- *One rule* (`dueQuarter` and `quarterlyStanding` in `packages/workflows`) over the same rows answers for the watchlist and for Data health. It says what a person should look at and works out no figure of `docs/08`, so it has no Python twin.
- *Two names.* `late_financials` ("Quarterly figures late") is about a company's figures or a loan's; `stale_valuation` stays for values. Each has its own number of days (`watchlist.missingFinancialsDays`, which keeps its 75, and `watchlist.missingValuationDays`, 75 as well: no document asks for another), and each sentence names the quarter that is due, since when, and the newest one on record.
- *What a position owes.* A value from the first quarter end it is held on, since the NAV of that day counts it. Figures from its first full quarter: a company bought in August owes none for September. A fund commitment owes a value and no company figures. Only an investment date that somebody stated excuses a quarter: without one `entry_date` is the first day the book knows of (`first_on_record`), which in a first book is often the date of its value, and a holding of many years would owe nothing for that quarter.
- *What counts as figures.* A quarter of a company counts once it holds its revenue, EBITDA, enterprise value or net debt. A quarter approved with its commentary alone ("the company reports in January") has not come.
- *What a quarter leaves out clears nothing.* Each limit is judged by the newest quarter that gives the figures it needs, and its sentence names that quarter. A September with revenue alone leaves June's net debt of 8 times EBITDA on the list, and a loan's breach stands until a newer quarter says how its covenants stand. No figure is put in another quarter's place by this (rule 10): the deal page shows the newest quarter with its gaps.
- *A gap is not a warning.* A quarter a year earlier that is not on record left the watchlist; the deal page and its Performance tab say that growth is not calculable, and why. A position whose company or loan has given no quarter since entry is no flag either, since nothing of it was ever on record to be late.
- *A gap is not a clean bill either.* The watchlist names those positions apart (`withoutFigures`) and counts the ones without a flag as neither flagged nor clear (`unknown`), and Data health counts them with the late ones. "Nothing needs attention" is said only where every position that owes figures has given some; otherwise Home, the watchlist and the assistant say how many could not be checked on what their companies report.
- *A clean list says so.* Home and the watchlist say how many positions the reader can see were checked, against which limits and for which quarter, in place of an empty table.
- *In the made-up book* one position has no company figures for its last two quarters (`figures_behind`, `docs/14`) and shows late figures on the book's own as-of date. The position made for the missing June mark is no longer flagged on June 30: it is from September 13, when June's value is due. No position shows a late value on June 30 itself: that would be a mark missing at the start of the quarter, which the client packages refuse, and the book has its one case of that already (`roll_forward_break`).
- *What keeps its own question.* The document tracker asks whether a report has arrived (due on day 45, late after day 60, missing after day 120, `documents` in config), which leaves about two weeks to read and approve one before its figures count as late. The weekly report's list of stale values, `QA-STALE-01` and the intake rules ask whether a value or a file is for the period in hand. None of them changed.
- *Set aside:* a longer limit counted from the newest quarter (about 166 days): quarters of 90 to 92 days move it, and it cannot name the quarter that is awaited. The tracker's status as the measure: it knows files, and a book filled from a workbook has none. A flag, or a severity of its own, for a position without figures: a first book would again be flagged on every line, for what its files never held. Counting such a position as clear: the page would then say that all is well of a company nobody has heard from.

**D18. What the audit trail says.** It names each record and shows the old and the new value of what changed, in the words and the format of the pages, so that a reader sees "Value, 12,000,000.00 to 12,400,000.00" and not a pair of hashes (rule 6). The names and the values are given only to a reader who may open the record itself; anyone else of the four roles that read the trail sees that something happened to a record they cannot open, as before (SEC-5.3, and the owner's decision of 2026-12-09 on who reads it). The API therefore answers more than it did, `record` and `changes`. Openings and downloads are left out unless asked for: they were most of the list. SEC-11.4 keeps values out of logs; the trail is the record itself, kept in the database under row-level policies, and what it kept for its own proof, the hashes, the request ids and the rest of the details, stays there and is not answered. Set aside: showing the names to every reader of the trail, which would name a deal behind an information wall.

**D19. What a closed deal becomes.** One position for each vehicle that received something of it, and for a deal into a fund each vehicle's commitment with its position (`docs/18` section 4). Until now a deal became one position, in the vehicle with the largest allocation: the money of every other vehicle was on nobody's record, and a deal into a fund left no commitment at all. Found by walking the portal; it answers question EE-38 of `docs/handoff/open-questions-collected.md`. The payment and the first value are offered on the deal's page, filled in from the closing, and never written by themselves: an allocation says what a vehicle was given of a deal, not that money moved or what the stake is worth (rules 5 and 10). Set aside:
- Writing both from the closing without a person. Money often moves on another day than the close date, and a ledger line nobody approved breaks rule 5.
- Taking cost as the value until the first valuation. `docs/08` section 2 never counts a missing value as anything; a value at cost that a person enters keeps that rule and gives the same figures.
- Raising a commitment on record from the pipeline when a vehicle commits more to the same fund. A closed deal has a position of its own, so the deal says to raise the commitment where it is kept.
- Refusing a client's separate account. A file and a form already record such a vehicle's commitment as its own; the pipeline does the same.

**D20. Documents are added by hand, and chosen by their title.** The hub took documents only from a store that is indexed, and three forms asked a person to type a document's id. Now:
- A person of the deal team or operations adds a file (PDF, Excel, Word, PowerPoint or CSV) and can say what it is, the position or fund it belongs to and its date. Left unsaid, the type is read from its text; when that is not certain the file waits in the review queue until a person says. The same file is kept once, by its content.
- Every form that needs a document has one field: it finds a document by its title and can take a new file in on the spot. The search finds every word by how it begins, so "Alder rep" finds "Trial Alder report".
- **A file added from a page is filed for the position of that page.** A wall reaches a document only through its position (`doc.document.investment_id`); a document of no position is open to everyone who is signed in. A field that knows no position therefore offers no way to add a file, or the paper of a deal behind a wall would be open to all. The private portal has no walls, so there the button is always shown.
- When the same content is already here as a document the person may not open, they are told only that it is kept among documents they cannot open: no name, no position (SEC-5.3).

Set aside: a link from a document to a deal, which would let a deal's own papers follow its wall and move to the position at the close. It needs a column and a policy of its own and follows in a later slice.

## Consequences

- **Security, what holds.** A person outside sees nothing: no page, no file, no book (SEC-5.3). The book and files are in the host's encrypted storage, reached only with a key and an authenticator code. Every change is in the audit trail with its source. No AI model reads anything. Nothing of the owner's is in the repository, its tests or a build session.
- **Security, what does not hold.** The whole book is opened in each person's browser, so the app's roles decide what a person is shown and may do, but they do not keep a determined member of the team from reading the rest. Access is therefore given only to people who may see the whole book, and the page that invites them says so. In the firm's Azure the same rules run on a server and hold fully. This is the main reason the Azure installation stays the destination.
- **Cost.** None new. The store counts toward the host's storage; the app shows how much is used.
- **Operations.** A release changes the app for everyone on their next visit. A book is never changed by a release until someone saves; an older version can always be opened.
- **Migration.** One migration, 0055: `mon.position_statement`, the two new intake sources, other names for vehicles, sponsors and clients, and whether an investment's entry date was stated. The book moves to Azure as it is: it is a Postgres database.

## Words for the owner

`CLAUDE.md` rule 1, `docs/05` SEC-6.6 and `docs/10` still say real data may exist only in the firm's Azure. The owner says they have approval for the site. The build does not change those texts. If the owner wants the record to match, these words would do it, in `docs/10`:

> The firm's own portfolio data may be kept in the private area of the website, put there by the owner or by people the owner invites. The repository, its tests, its logs and every build session stay on made-up data only.

## Slices

| Slice | What | Where |
|---|---|---|
| S1 | The kinds of record, the API shapes, this record | `packages/validation/src/book/kinds.ts`, `packages/contracts/src/book.ts` |
| S2 | The engine: adapter, stand-ins, opening and writing a book | `apps/engine` |
| S3 | The store, its routes, the private build of the app, saving, the two seats | `ChatGPT/hosting/team`, `apps/web`, `apps/site/scripts` |
| S4 | Reading workbooks and CSV files | `packages/validation/src/book` |
| S5 | Staging, approval, forms and lists for every kind; migration 0055; `docs/08` section 18 | `apps/api/src/book`, `packages/db`, `packages/calc` |
| S6 | The pages: add files, check what was read, records and their forms | `apps/web/src/pages/book` |
| S7 | Reading statements, notices and quarterly reports; uploading a document | `packages/statements`, `apps/api/src/documents` |
| S8 | More than one currency | `packages/calc`, `apps/api/src/portfolio` |
| S9 on | The gaps against other products, in order of importance | `docs/11` |

## SEC IDs affected

SEC-2.1 (new columns classified), SEC-4.5 (no token in the page; the session is an HTTP-only cookie), SEC-5.3, SEC-5.6 (two seats, D5), SEC-6.3 (no bank details, D11), SEC-6.6 (the words above), SEC-9.1 and SEC-9.4 (staging, approval, source), SEC-11.1 (audit), SEC-12.2 (off here).

## Verification

- The measurements above, run on 2026-12-22 with PGlite 0.6.1, NestJS 12 and Chromium 1243 on the small made-up dataset.
- `@pb/pdf` read a statement printed by Chromium, one written by LibreOffice and one written by ReportLab, every label and amount, with positions.
- The import of the private area on the same day: 3 of 18 ordinary schedules read. The new reader is tested against the same 18.
