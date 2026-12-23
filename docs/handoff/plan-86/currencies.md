# More than one currency: what is left

The part is built: decision 0041, D26 says what was decided, `docs/08` section 19 has the rules, migration 0101 the table. What stands here was left out. None of it puts a wrong figure on a page: a figure is refused, left open or named in words. A line is taken out by the change that settles it.

## In the database

- Nothing in the database holds the figures of a position to the currency of the position. The importer, the forms and the workflows do, and `recordsInAnotherCurrency` (`apps/api/src/test/currency-book.ts`) asks whole books for a record that breaks it. The rule for the database: a foreign key from (`investment_id`, `currency`) to the investment, and the same for a commitment and for a client's commitment and its vehicle, added as `not valid` and then validated, once the parts that write those tables have joined (take back a file, join doubles).

## Loading

- The currency of a position or a commitment that has amounts cannot be changed. One that was loaded in the wrong currency is taken back with its file and loaded again (part: a clean record).
- A list of rates with a column for each currency (Date, EUR, GBP) is not read. It has to be written as rows: day, currency, rate.
- A list that gives each amount twice, in the currency of the investment and in that of the report (Local cost, Base cost), is read in that of the report where its figures are given there. A position opened by it is then kept in US dollars, at the rates of whoever made the list, and needs no rate on record. Whoever wants it in its own currency chooses the other columns by hand.
- A company's quarters from the accounting file or from an extraction are in US dollars, because neither names a currency. Over a quarter in another currency they are refused when they are approved, and not when they are read.
- A deal has one currency for all its lines. A vehicle kept in another currency than the deal gets a position in the currency of the deal.

## Figures

- No value is suggested for a position in another currency, nor from the quarters of a company that reports in another one than the position is kept in.
- What the exchange rate did is shown for a position and for all of them, by its own part of value created. A line of a client package says at which rates it was converted and not how much of its gain they made. The summary deck does not list the rates; the workbook and the document do.
- An open figure names every rate its row waits for (three days and the number of the others), not only the one it waits for itself.
- By how much the roll forward of a client package may be out (`rollForwardToleranceUsd`) counts in the currency of the package.
- A book whose own currency is not the US dollar: `book.currency` is read everywhere the figures are worked out, and rates are always in US dollars, so its totals would be right. Its words are not ready: some labels, the templates of the weekly report and the deck print "$" or "(USD)" for the currency of the book.
- Direct loans keep their terms and quarters without a currency (credit is parked, `CLAUDE.md` section 4).
