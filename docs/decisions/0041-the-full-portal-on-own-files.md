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
2. Nothing is guessed about a figure. What cannot be read is a problem on that row, naming the cell. A dash or "n/a" is a gap, never a zero. A figure with more decimals than money has is rounded to the cent and the row says so. A stated total is compared with the rows it covers.
3. A name links to a record only when it is the same name or a recorded other name. A close name is asked about, once, and the answer is remembered.
4. What the file does not say and the record needs (a currency, a date, a vehicle) is asked once for the sheet. A record that would be opened is listed before it is opened.

**D8. What others state about our positions.** A schedule and a capital account statement give totals to a date, not dated flows. They are kept as stated, in one table, `mon.position_statement` (an investment or a commitment, the date, the balances, the source). The rule for figures (`docs/08` section 18): dated, approved cash flows are the source whenever there are any; with none, paid in and distributions come from the latest approved statement on or before the date and say so; the multiple is worked out from them; an IRR needs dates and reads "not calculable" until the flows are in. When both exist they are compared, and a difference is shown, not corrected.

**D9. A value someone else states.** The closing balance of a capital account statement, or the value in an approved schedule, is the administrator's or the sponsor's figure. Approving the row or the statement records it as the Locked value for its date: no one here prepared it, so the preparer is empty, and the approver and the source are on it. Changing a value already Locked needs an approver and a reason, and keeps the earlier version. Values the team works out itself go through the existing steps, unchanged.

**D10. PDFs.** `@pb/pdf` already reads the text and positions of ordinary PDFs (checked on files made by three different programs). A reader made of labels and rules, with no AI model, answers in the place of the recorded answers: capital account statements, capital calls, distribution notices and quarterly reports. Each figure carries its page and the words it was read from, and waits for a person on the existing review page. What it cannot find is a gap. A scanned page has no text and is said to have none; its figures are typed in by the person beside the page.

**D11. What stays off here.** Outlook, Teams, SharePoint, the look-through provider and AI assistants say "not connected". Bank details are not kept: the register of wire instructions is off, because its key would have to live beside the data.

**D12. The small portal.** It stays where it is until the full portal holds what it holds. Its saved rows and tables can be brought over. It is then removed, so that one portal is left (rule 7).

**D13. More than one currency.** A position is recorded in its own currency. A total across currencies needs a rate on record for the date; with none it reads "not calculable" and names the rate that is missing. Until that slice is built, a row in another currency than the book's is held with that reason, never added up.

**D16. A sale is worth what is still owed.** A position sold on or before a date counted as 0 from that day on, whatever was on record. With 10.0M paid in, 14.0M marked on 2023-06-30, a sale dated 2023-09-28 and 14.4M marked on 2023-09-30 and paid on 2023-10-10, every page said 0.00x and a loss of 10.0M on 2023-09-30, the client package for September showed a loss of 14.0M, and no later package ever carried the 14.4M. Money held back after a sale (an escrow, an earn-out) was never counted at all. A team that loads its sold investments with their exit dates meets both. Decided:

- **An exit date alone never makes a gain or a loss.** A value given for the day of the sale or later says what is still owed, and zero that nothing is. Without one the last value stands until the sale is paid, for 90 days at the most. After that what the sale brought is missing and is said to be, until the payment or a value of zero settles it (`docs/08` section 2, "After a sale", and rule 18.4 (d); golden file 55). The four numbers of the rule (90 days, a half, a tenth and twice) stand beside it in `packages/calc/src/value.ts`, each with its reason: they say when a payment is a sale's price, which is no preference of one firm.
- **"Held" keeps its meaning.** A sold position is in no count and no list of active ones. In a sum of values it counts while something is owed for it, so the parts still add up to the total: the portfolio, a vehicle, a sponsor, a client, the trend by quarter, every cut of the exposure, the largest positions, the base of the target ranges and of the deal fit rooms. The pages say how much of a NAV is owed on sales. The weekly report's figures stay those of the positions held, and each sale still owed is named under them.
- **A client package says what moved between the two days a line runs between, or leaves it open** (`docs/08` section 7 and rule 18.10): the payments on record while they are all there are, else the totals of one source on both days, where a statement that gives its own period also states the totals it opened with (rule 18.5), else nothing. An amount nobody knows is empty in the line, its gain with it, and the roll-forward check stops the package and says what to add. A sold position keeps its line while something was owed for it or money moved.
- **Every position is counted, sold or not,** where a package proves that its preparer sees them all (migration 0056): only a position's own record says whether it still has a line. A preparer outside the wall of a position sold long ago is refused too, which is the safe side.
- **What is owed can be entered** as any value can: by file, by form, and as a version on the valuation board. Zero is taken there from the day of the sale on and refused while the position is held.

Set aside:

- *0 from the exit date on*, as it was: a loss nobody had, for as long as the money is on its way.
- *No value until somebody gives one:* a vehicle would have no total for weeks after each of its sales.
- *Any statement dated after the sale settles it.* A statement of September 30 that says nothing was received, two days after a sale, would show a total loss until the money of October 10 is on record. A statement settles a sale by what it says was received, and by its date alone only when it is dated more than 90 days after the sale.
- *With no value before the sale, any money received settles it.* One old dividend would turn the sale into a near total loss. What was paid in stands in for the last value instead, and the same two tests are asked of it.
- *Settled after 90 days when anything at all came in.* Less than a tenth of what was left is a last dividend or a refund, so the money of the sale is still missing, and a value of zero is how a person says that nothing more is coming.

Known to be weak: a first instalment of a tenth or more is read as the whole price. What is still to come then has to be given as a value.

## Consequences

- **Security, what holds.** A person outside sees nothing: no page, no file, no book (SEC-5.3). The book and files are in the host's encrypted storage, reached only with a key and an authenticator code. Every change is in the audit trail with its source. No AI model reads anything. Nothing of the owner's is in the repository, its tests or a build session.
- **Security, what does not hold.** The whole book is opened in each person's browser, so the app's roles decide what a person is shown and may do, but they do not keep a determined member of the team from reading the rest. Access is therefore given only to people who may see the whole book, and the page that invites them says so. In the firm's Azure the same rules run on a server and hold fully. This is the main reason the Azure installation stays the destination.
- **Cost.** None new. The store counts toward the host's storage; the app shows how much is used.
- **Operations.** A release changes the app for everyone on their next visit. A book is never changed by a release until someone saves; an older version can always be opened.
- **Migration.** One migration, 0055: `mon.position_statement`, the two new intake sources, other names for vehicles, sponsors and clients, and whether an investment's entry date was stated. A second one, 0056, replaces the body of one function and stores nothing (D16). The book moves to Azure as it is: it is a Postgres database.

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
