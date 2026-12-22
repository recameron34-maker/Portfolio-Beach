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

**D3. The store.** The private store (`TeamBook`) gains tables and changes none: saved books and uploaded files, each in parts. A save names the version it was made from and is refused when someone else saved in between; the engine then opens the newer book, applies the person's own unsaved requests to it again in order, and saves; what no longer applies is shown to them, never dropped in silence. The last 50 versions are kept, and the last of each day for 90 days; when these take more than 300 MB, the newest five come first, then the last of each day, then the others, and never fewer than ten. Going back to a version writes it as a new version, so going back can be undone. Files are kept once by their SHA-256.

**Two people with one record.** What a person entered is put on top of a colleague's version only where it still does what they approved. Someone who approved "from 110 to 112" never approved "from 125 to 112", so the figure that was saved first stands. The other person is told the record, the figure and what they had entered, and enters it again if it is still right. Two different facts about one record are both kept, and so is the same change made by both. A form that was open meanwhile is held to it too: it says what it showed in the fields it sends, and the API writes over nothing else (412, with the fields); the form then shows what stands there now, and a second Save takes its place. The rows of a file are held to the same rule when they are approved. Set aside: letting the later one win, which would replace a Locked value with a figure nobody compared with it; and asking at once which of the two is right, which would hold up everything else that person entered.

**D4. Files of the app.** The app and the engine are static files under a prefix the Worker never serves without a session: any request for it from outside is a 404.

**D5. Who a person is.** The private area's sign-in and its seats stay the only way in. A seat's role gives the app roles: an editor prepares (operations, deal team, investor relations), a reviewer approves (deal team, approver), a reader views, and the owner has all of them. Rules that need two people stay: whoever prepares a value cannot approve it (SEC-5.6). A team of one could then lock nothing, so the owner may act in a second, named seat, "second look". The audit trail shows which seat did what, and that both belong to one person. It is a second look, not a second person, and the app says so where it matters.

**D6. One way to write a record.** Everything the team records, from a file or a form, is one row of one kind (`packages/validation/src/book/kinds.ts`): read, linked, staged in `stg.intake_row`, approved by a person, written in one transaction with its audit event (rules 5 and 6). A form is a file of one row, staged and approved in one step by whoever may approve it. The sources are `book` and `entry`.

**D7. Reading the team's own files.** Decision 0034 allowed only fixed templates and refused everything else. The owner asks for their files to go in as they are, so for this source that rule is replaced by four:
1. A sheet is recognized from its headings, wherever they are, by a written list of the words people use. What was understood is shown first: each column with its heading, its field and three of its cells, and every row left out with the reason. The person can change any of it.
2. Nothing is guessed about a figure. What cannot be read is a problem on that row, naming the cell. A dash or "n/a" is a gap, never a zero. A figure with more decimals than money has is rounded to the cent and the row says so. A stated total is compared with the rows it covers. A row of the product's own workbook that names whose it is and gives neither its day nor a figure is not filled in yet: it is left out with that reason, not called a mistake (D17).
3. A name links to a record only when it is the same name or a recorded other name. A close name is asked about, once, and the answer is remembered.
4. What the file does not say and the record needs (a currency, a date, a vehicle) is asked once for the sheet. A record that would be opened is listed before it is opened.

**D8. What others state about our positions.** A schedule and a capital account statement give totals to a date, not dated flows. They are kept as stated, in one table, `mon.position_statement` (an investment or a commitment, the date, the balances, the source). The rule for figures (`docs/08` section 18): dated, approved cash flows are the source whenever there are any; with none, paid in and distributions come from the latest approved statement on or before the date and say so; the multiple is worked out from them; an IRR needs dates and reads "not calculable" until the flows are in. When both exist they are compared, and a difference is shown, not corrected.

**D9. A value someone else states.** The closing balance of a capital account statement, or the value in an approved schedule, is the administrator's or the sponsor's figure. Approving the row or the statement records it as the Locked value for its date: no one here prepared it, so the preparer is empty, and the approver and the source are on it. Changing a value already Locked needs an approver and a reason, and keeps the earlier version. Values the team works out itself go through the existing steps, unchanged.

**D10. PDFs.** `@pb/pdf` already reads the text and positions of ordinary PDFs (checked on files made by three different programs). A reader made of labels and rules, with no AI model, answers in the place of the recorded answers: capital account statements, capital calls, distribution notices and quarterly reports. Each figure carries its page and the words it was read from, and waits for a person on the existing review page. What it cannot find is a gap. A scanned page has no text and is said to have none; its figures are typed in by the person beside the page.

**D11. What stays off here.** Outlook, Teams, SharePoint, the look-through provider and AI assistants say "not connected". Bank details are not kept: the register of wire instructions is off, because its key would have to live beside the data.

**D12. The small portal.** It stays where it is until the full portal holds what it holds. Its saved rows and tables can be brought over. It is then removed, so that one portal is left (rule 7).

**D13. More than one currency.** A position is recorded in its own currency. A total across currencies needs a rate on record for the date; with none it reads "not calculable" and names the rate that is missing. Until that slice is built, a row in another currency than the book's is held with that reason, never added up.

**D17. One page says what is missing.** A book loaded from one workbook leaves figures out, and each page said its own gap: "over 31 of 38 positions" beside a multiple, a dash for an IRR, "not calculable" on the value creation page. Nothing said what to add to close them, for which positions, and what each would bring. And what a manager's statement says was on record and on no page. Now "What is missing", under Data, says how many positions, commitments and client shares have each thing the figures need, and then every gap, the ones that hold back most figures first: whom it is about, since when, why, and the form of the record that closes it, with everything known filled in. A card "As stated" on a position's page sets what its statements say over our record.
- *One rule.* What is missing is worked out by the functions the figures use: `positionMetrics` and what shows that payments are missing (`docs/08` rule 18.4), how a first date is known, the reasons of value creation and of the base case. There is no second rule for "is it missing" (rule 7). It is read with the reader's own rights, so a position behind a wall is in no count and no gap (SEC-5.3). A gap says what it holds back; a line only counts.
- *Late is not missing.* The page is about what was never given. What is due and has not come is for the watchlist to say.
- *One gap, one record.* A gap names the kind of record that closes it, the fields that are known and the ones to fill in. A payment that is missing is a cash flow; what a schedule left out is that schedule's; a commitment that lacks more than its value is asked for the manager's statement, which gives them together. What no form closes leads to where it is settled: a value on its way through its approvals, and the base case, which the deal team draws up and a second person confirms.
- *The quarter an investment is measured from.* Nothing in the product could say which one it is, so a team's own book never reached value creation. A company's quarter now has the field "At entry" (`docs/18` section 2). Whoever records quarters may name the first; from then on only an approver changes it, with a reason, since every growth since entry moves with it.
- *Dates nobody stated stay open.* Where a first date is only the first one on record (`first_on_record`), forms and workbooks leave it empty. Showing it as if somebody had given it would have it stated by the next person who saves the form. The page asks for the date of an investment only while a payment is missing: with every payment on record, the first one says when it was bought, as it says since when it is held (`docs/08` rule 18.8). It always asks for the date of a commitment, which is made before anything is called.
- *As a workbook.* The gaps can be had as the product's own entry workbook, with the sheets that have rows alone and a row for each record: two gaps that one record closes are one row. A cell we know is filled in and a cell we do not is empty, so nobody writes over the record by accident. Added again as it was downloaded it changes nothing: a row that still gives neither its day nor a figure is set aside as not filled in yet (D7), and a row that names an investment and nothing else to change says what it still lacks.
- *Where it is met.* In the Data menu, in the work of operations and the deal team, from the note under a pooled figure that does not cover every position, and on the page of a position, which shows its own gaps and nothing when it has none. Home says "What to add next", the first three gaps, only while a gap keeps a position out of the pooled figures above it, and only to those who can add a record. The page, Home and a position's page share one answer about the whole book.
- *As stated.* Each approved statement of a position, the newest first, has two lines: what its source states, and what our record gives on the same date. Paid in and received of ours are what the payments on record add up to by that date, not the totals our figures may rest on, which would be set beside themselves. Where one of the two differs by more than the 2% of `docs/08` rule 18.2, words say by how much and where the difference comes from: it is not on record, it is on record as fees, it moved after the date, or more is on record than was stated. A stated multiple or IRR is the source's own: it stands on the source's line and never in the place of ours. A client's own commitment shows the value its statement gives, with its date and source, in the list of commitments and on the client's page, and is in no total (rule 18.9).
- *In the demo* the page says what the made-up book lacks, and offers no form.
- *Set aside:* a list of required fields kept apart from the figures, which would drift from what the pages can show. A percentage of completeness: one number cannot say what to do next, and a book without base cases may be as complete as its team wants it. Filling an empty cell of the workbook with the first date on record, or with a dash, which would read as an answer. Showing Home's card for as long as anything is missing, which would nag about base cases a team may never record.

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
