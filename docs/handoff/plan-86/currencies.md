# More than one currency: what is left

The part is built: decision 0041, D26 says what was decided, `docs/08` section 19 has the rules, migration 0101 the table. What stands here was left out. None of it puts a wrong figure on a page: a figure is refused, left open or named in words. A line is taken out by the change that settles it.

## In the database

- Nothing in the database holds the figures of a position to the currency of the position. The importer, the forms and the workflows do, and `recordsInAnotherCurrency` (`apps/api/src/test/currency-book.ts`) asks whole books for a record that breaks it. The rule for the database: a foreign key from (`investment_id`, `currency`) to the investment, and the same for a commitment and for a client's commitment and its vehicle, added as `not valid` and then validated, in a migration of its own that comes after every part that writes those tables.

## Loading

- The currency of a position or a commitment that has amounts cannot be changed. One that was loaded in the wrong currency is taken back with its file and loaded again (D39).
- A list of rates with a column for each currency (Date, EUR, GBP) is not read, nor one that names pairs (EUR/USD). It has to be written as rows: day, currency, rate.
- A list that gives each amount twice, in the currency of the investment and in that of the report (Local cost, Base cost), is read in that of the report where its figures are given there. A position opened by it is then kept in US dollars, at the rates of whoever made the list, and needs no rate on record. Whoever wants it in its own currency chooses the other columns by hand.
- In such a list a row that fills only the column left out (Cost EUR and no Cost USD) is held. Its words ask for the amount and do not say that it stands in the other column.
- A company's quarters from the accounting file or from an extraction are in US dollars, because neither names a currency. Over a quarter in another currency they are refused when they are approved, and not when they are read.
- A list of amounts somebody converted that names no currency and states no total over them is read in the currency of each investment (D26, "A file that names no currency"). Every row and the sheet say so; whoever knows better gives the currency of the sheet. A total is looked at sheet by sheet, so one on another sheet, or a sum in the text of a paper, proves nothing yet.
- A list that gives the currency of each investment beside amounts that are converted already is asked about where a total over them, a title, a second column of currencies or a column of exchange rates speaks for it (D26, "Amounts under several currencies can all be in one"). Without any of the four it is read by its column. So is a list with a company and each of its securities under it, because its total counts the company once and is no sum of its rows.
- Beside a column for each vehicle a converted total is known by its words ("Total (USD)", "USD equivalent", "Converted to USD"). Under a name that could be anybody's ("Aggregate (USD)", "Whole programme (USD)") it is read as one more vehicle, and its rows wait because nobody knows it. A second line of headings that gives the currency under each name is not read yet, and the sheet says so.
- Where such a list names no currency and adds up vehicles that are kept in two, an amount that no total adds to another one, on its row or at the foot, is read in the currency of its vehicle though the others are held.
- Of a payment whose type names its currency the currency is always heard, but the type itself is asked about where it says "Capital call (US$)" or "in US dollars", and a unit there ("EUR m") is not taken for that of the amount. A remark that is nothing but a currency on some rows, among other remarks, is not heard.
- "Cost (vehicle currency)" and "Cost in investment currency" are not known as the cost. The page names such a column and says to choose what it is.
- A currency in a title or a tab is heard behind words for the rows ("Holdings EUR"), in front of them and in the name of a vehicle. "Holdings.EUR" and "Holdings EUR/USD" are not heard. On a cover, "EUR holdings" is only named beside the sheets that say nothing, and the name of a vehicle is heard where a label says that it is one, or where the currency stands in brackets. Under "Holdings EUR" and, further down, "Holdings" with no currency, the second list is read in euros too.
- A list without a column for the currency over vehicles that are named by theirs ("... EUR" and "... USD") is asked about once for the whole sheet, which has one answer. Where the vehicles are on record in those currencies, or on another sheet of the file, nothing is asked: so the vehicles go first.
- A list with a day, a currency and a "Rate" on each row that is nowhere called exchange rates waits until a person says what it is, because rates of interest look the same.
- A deal has one currency for all its lines. A vehicle kept in another currency than the deal gets a position in the currency of the deal.

## Figures

- No value is suggested for a position in another currency, nor from the quarters of a company that reports in another one than the position is kept in.
- What the exchange rate did is shown for a position and for all of them, by its own part of value created. A line of a client package says at which rates it was converted and not how much of its gain they made. The summary deck does not list the rates; the workbook and the document do.
- An open figure names every rate its row waits for (three days and the number of the others), not only the one it waits for itself.
- By how much the roll forward of a client package may be out (`rollForwardToleranceUsd`) counts in the currency of the package.
- A money column in the Word document of a package holds up to 99,999,999.99 (decision 0031), and a larger figure refuses the approval. In a currency of small units an amount passes that sooner.
- The target of a deal that waits for a rate names it on the deal, in the card of how it fits, and not under "What is missing", which asks for the rates that positions and commitments wait for.
- The file of the entry bands (Analytics, Entry metrics) leaves a figure open without its reason, which the page gives in a note under the table.
- A book whose own currency is not the US dollar: `book.currency` is read everywhere the figures are worked out, and rates are always in US dollars, so its totals would be right. Its words are not ready: some labels, the templates of the weekly report and the deck print "$" or "(USD)" for the currency of the book.
- Direct loans keep their terms and quarters without a currency (credit is parked, `CLAUDE.md` section 4).

## For the parts that join after this one

These were built on a book in one currency and are not on `main` yet. Each adds up or names amounts in a way that is right in such a book alone. Whoever joins one of them settles its line and takes it out. `loadInvestments...`, `loadCommitments` and `loadCommitmentRows` ask for the currency of their answer now, so a caller that names none does not compile; a sum written in SQL or over `sumCalculable` does, and is wrong.

- *One ledger* (`pb/86-ledger`): `totalsOf` in `apps/api/src/ledger/ledger.service.ts` adds up the payments of each type in the database, whatever their currency, and calls it the currency of the book. Each payment is put into that currency at the rate of its own day first (`loadExchange` of `portfolio/money.ts`, `exchanged` of `@pb/calc`) and what waits for a rate is named, or each currency gets sums of its own. `listedBy` there is in the currency of the position and is taken from figures in that of the book.
- *Deals in full* (`pb/86-deals`): `apps/api/src/deals/funds.ts` and `paper-sections.ts` name the currency of the fund for amounts that are answered in the one asked for, and an amount can be open for want of a rate.
