# One ledger, sales in the app, and the views across vehicles: what is left

**Built** on `pb/86-ledger` (migration 0103, decision 0041 D27, `docs/08` section 27, `docs/18` section 1, `docs/04` M5, M6, M9, M16 and M17): every payment in one place, a sale recorded in the app, companies across vehicles and funds, what each vehicle has left to invest, and limits. What stands here was left out. None of it puts a wrong figure on a page: a figure is left open or named in words. A line is taken out by the change that settles it.

## What is left

1. **A commitment to a fund that is sold.** "Record a sale" is for an investment. A commitment that goes to somebody else is a transfer (`structure.md`, D38).
2. **What a part sold does to the shares held.** The form keeps the share sold, its cost and what came in. The count of shares by class and our ownership stay as they are on record: a movement of shares has its own form, and nothing asks for it after a sale.
3. **A limit on one named thing.** A limit is on any one company, sponsor, sector, region or fund. "At most 20% in healthcare", "at most 30% outside North America" and "at most 10% in one country" are not recorded. A table with a column for each limit is not read either: the sheet Limits has a row for each. A limit has no level of its own at which it warns (it is 90% for all, in config), nobody can record that a client agreed to go over one, and a deal over a limit is not held at a gate.
4. **Money that may be called again.** What a client may be asked for a second time, and what we called from our own clients, are on record nowhere (`structure.md`). What a vehicle has left to invest is worked out without them, and its page says so.
5. **An earlier day.** The shares of a deal and the share of a client in a vehicle have no dates, so a page asked for an earlier day reads them as they stand today.
6. **A payment set to nothing in its own form** leaves the ledger as one taken out there does, without being asked why. "Take out" on the ledger asks.
7. **The demo has no form.** Its book has one part sold, one reserve and six limits to look at. Its funds state no values, so nothing there shows our part of what a fund holds.
8. **Search.** What a search finds of companies opens the page of a company for everybody. The line under it, "All 14 companies", leads to the list of records, so only those who read records have it. Portfolio > Companies cannot take its place: it lists what somebody holds or has held, and a company known through a deal alone is not there.

## When a clean record joins (`clean.md`, D39)

Both tables of this part are written by an approval of the book. While 0103 is not on `main` it is changed itself, since it runs after 0092, 0095 and 0099. Once it is on `main`, a new migration does it.

1. `mon.vehicle_reserve` and `mon.exposure_limit` call `pb.may_be_taken_out`, their three unique keys count the rows with `taken_out_by is null`, and their two guards stand aside for a correction (`when (not pb.corrects())`), as `mon.pacing_plan` does. The system actor reads both whole, so neither calls `pb.read_while_correcting`. They join the list of the test "0092".
2. They join `OUT_TABLES` and `TABLE_OF` in `apps/api/src/take-back/tables.ts`, each with a slot, for a reserve and a limit are restated as a plan is: `vehicle_id, as_of`, and `vehicle_id, client_id, measure, as_of`. In `titles.ts` a limit is named by its vehicle or its client and by what it is on: two limits of one day differ in nothing else. `share_sold` and `cost_sold` of a statement get words there; `sale_flow_id` and `sale_notice_id` say nothing to a person.
3. A limit names a client, and two clients can be joined: `mon.exposure_limit` calls `pb.may_be_moved` for `client_id` and joins `LINKS`, `MEETINGS` (beside `measure` and `as_of`, `alike`) and `SAYS` (`share`) in `apps/api/src/join/tables.ts`.
4. A sale is one form whatever it wrote, so it goes back whole: the exit date from the history of the investment, the part sold, the payment, the notice and the value of the day. A payment that came with another file and was named in a sale is held by it, because the statement names it: the page of that file says so.
5. "Take out" on the ledger is a correction to nothing with a reason, because one row of a larger file is not taken back alone. A payment that came by a form of its own could go back with that form. Decide then which of the two the ledger offers for it, and say it in one way.
6. A deal finds its company by name, and the closing (`apps/api/src/pipeline/convert.ts`) then follows the other names on record too, so that a deal finds the company that stayed after two were joined. `knownBy` in `apps/api/src/limits/counted.ts` and `dealsAbout` in `apps/api/src/pipeline/about.ts` compare the name alone, as the closing does without that part. They have to follow it: otherwise such a deal counts in a limit as a company of its own, and the page of the company does not list it. One function for the three is best.

## When currencies join (`currencies.md`, D26)

What is loaded by `loadInvestments...` and `loadCommitments` asks for its currency then and does not compile without one. These add amounts up themselves, and are wrong without a word in a book with two currencies:

1. **The ledger.** `totalsOf` in `apps/api/src/ledger/ledger.service.ts` sums each type in the database. Sum it by currency and day too, put each sum into the currency asked for at the rate of its day, and name what waits for a rate; the sums of `cashFlowTotals` can then be open. A list narrowed to one vehicle is in the currency of that vehicle. `ledgerTotals` and `shownTogether` (`packages/workflows/src/controls-ledger.ts`) are shared with the demo.
2. **What a vehicle has left.** `loadVehicleHoldings` in `apps/api/src/capital-left/holdings.ts` puts beside each other what an investment paid, committed and was called for, its cost, the commitments to funds, the deals agreed and the reserve. Each is put into the currency of the vehicle at the rate of the day asked for. One that waits for a rate is a gap, and there is no total, as with any other gap.
3. **Limits.** `apps/api/src/limits/counted.ts` counts the same holdings: for a vehicle in its currency, for a client in that of the book. An amount that waits for a rate is one that is not known, which it can already be, and the limit then promises nothing.
4. **Companies.** `countedPart` in `apps/api/src/companies/across.ts` leaves a fund that reports in another currency out of the sums and the page says so. With rates it counts, at the rate of the day the fund stated it.
5. **Parts sold.** `partsSoldTogether` adds up parts of several positions. Each part is in the currency of its position, its money at the rate of the day it came.
6. The planner of a reserve calls `plan.currency`, which is gone then: a reserve is an amount in the currency of its vehicle. The form of a sale names the currency of the book (`saleStartOf`), and has to name that of the position.

## When deals in full joins (`deals.md`, D33)

`loadCapitalLeft` in `apps/api/src/pipeline/capital-left.ts` gives nothing yet. It is filled by `loadVehicleHoldings` and `leftOf`, for the vehicles asked for:

1. **Without the deal itself.** From Approved on, a deal is among those the figure takes away. The policy would share what is left after its own answer. It needs the id of the deal, and leaves its lines out.
2. **As the person who asks may read it.** The page of a vehicle works the figure out from what the reader may open. One that counted what stands behind a wall would differ from that page and tell of it (SEC-5.3). A split keeps the figures it was made with, so an approver sees those of whoever prepared it.
3. A vehicle with a gap, or kept in another currency than the deal, stays out of the answer, as the function asks.
4. The page of a split has no figure yet for a vehicle a person adds by hand, and the demo says that nobody has one (`DealSplit.tsx`, `preview/routes/deals.ts`).
5. That part adds sheets to the workbook of everything and to the blank one, as this one does. What was released first keeps its place, and the new ones follow in the order they reach `main`.
