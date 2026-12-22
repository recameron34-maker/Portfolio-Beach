# 0042: A value and its cash on one date

- **Status:** Accepted for the prototype. Built by issue 87.
- **Date:** 2026-12-22
- **Deciders:** the build, under the owner's standing instruction of 2026-11-18 (decide, record, build)

## Context

A sponsor reports a value once a quarter, weeks after the quarter ends, and cash moves in between. Every return in the app counted the cash up to the day a page was read and added the last Locked mark as it stood. That made two faults, on the pages of a position, of a commitment and of every pool:

1. **Money that came back after the mark was counted twice**, once as a distribution and once more inside the mark. A position worth 1.20x read as 1.40x. A call paid after the mark did the opposite and read as a loss.
2. **The IRR placed the mark on the day the page was read.** The same value reached months later is a lower return, so an IRR fell a little every day in which nothing had happened, and agreed with no report made for a quarter end.

Neither shows on made-up data that ends on a quarter end, which is why the tests held. Both show on the first real book, where the last mark is always older than the last payment.

Client packages already brought an earlier mark forward by the cash since (`docs/08` section 7, "End NAV"), so one figure had two rules (rule 7).

## Options considered

1. **Leave the mark as it stands and date the figures to it.** Correct for one position, and no answer for a pool, whose marks carry different dates, or for a page that says "as of today" beside a distribution paid last week. Set aside.
2. **Bring the mark forward by the cash since, on every page** (chosen). It is what a fund investor does with a capital account between statements: beginning balance, plus contributions, less distributions.
3. **Bring it forward and let it grow at the last known return.** An estimate nobody reported (rule 10). Set aside.

## Decision

The rule is `docs/08` section 2, "Value on a date", one function in `packages/calc/src/value.ts`, read by every page, the reports and the packages.

1. **The value on a date** is the latest Locked mark on or before it, plus what was paid in and less what was received since, never below zero. Cash alone never makes a gain or a loss.
2. **The IRR runs to the date the mark is counted from,** with the mark as its last flow. It is the return at the last valuation, it does not move from one day to the next while nothing is reported, and it agrees with a report made for that date. Set aside: the brought-forward value on the day the page is read, which counts the time since the valuation as time without return.
3. **A pool sums values on one date and runs its IRR over every position's own flows,** each value on its own date. Set aside: one common date for the pool, which either drops the newest marks or invents the missing ones.
4. **A mark given for the first payment is counted from that payment.** A deal is valued at its closing and paid for days later, and a statement counts a call due just after its quarter. When nothing was paid in or received up to the mark, and the first contribution follows within 30 days, the payment is not added to the mark a second time. Thirty days because a call is paid within about two weeks of its notice. Set aside: no exception, which doubles the value of every deal valued at its closing; no limit, which understates a value whose earlier payments are not on record; a whole quarter, which takes in an ordinary later call. It is a constant beside the rule and not a setting: another number would be another rule, and the date a value is counted from travels with the answer, so no page needs it.
5. **More received than the mark can hold leaves the value at zero** and marks it used up. The return is then the cash alone. The watchlist asks for the exit to be recorded or a new valuation entered ("No value left").
6. **A mark above zero with no payment on record up to it is on the watchlist** ("Payments missing"): its multiple leaves out what was paid for it. This is what a history loaded part way looks like. The first mark above zero is the one judged, so the flag stays until those payments are loaded: a later payment or a later mark does not put them on record.
7. **Interest received counts as received,** as it already did in a package. Set aside: leaving it out of the value, as an earlier draft of this rule had it (`docs/handoff/decisions-register-partial/everything-else.md`, EE-24), because a coupon is income and not a return of the value. That holds for a loan carried at par, which the team does not make (the owner, 2026-12-09). For a shareholder note or a fund, interest paid out was part of what the mark counted, and leaving it in would count it twice. The cost of this choice is a value that can read low by one coupon until the next mark, never high.
8. **The facts travel with the figure.** The answer of a position and of a commitment carries `reported`: the mark, its date, the date it is counted from, what was paid in and received since, and whether it is used up. A page says "Locked Mar 31, 2025", or "$26.9M Locked Mar 31, 2025, less $3.0M received since", under the value, and the date its flows run to under the IRR.
9. **What compares marks still reads marks:** the look-through reconcile, the valuation board, the prior a weekly value is set against, the stale and markdown flags, the movers, the valuation suggestions, the income yield and the manager's own figures of a credit fund.

## Consequences (security, cost, operations, migration)

- No migration and no new table, route or role. Row-level security decides what is summed, as before.
- Three figures change on the made-up book, all for the reason above: positions with cash after their last mark, the pools that hold them, and every IRR read on a day after the last valuation. Golden fixtures 23, 28 and 32 state the new expected values, and fixture 54 is new.
- A position loaded from a file with a value and no dated payments has no multiple and no IRR, and now says why on the watchlist.
- Not built here: an as-of date to choose on the pages; movers and the markdown flag net of cash (for a fund position the rule is written, `docs/08` section 13.9, and nothing reads it yet); a value at cost offered when a deal closes, so one new position does not leave the whole NAV "not calculable".

## SEC IDs affected

None changed. SEC-5.3 (walls) and SEC-11.1 (audited reads) hold as before: the new facts are of records the reader already reads.

## Verification (what was checked, docs/versions consulted)

- Tests first: fixture 54, property tests and the Python twin (`apps/worker-py/src/calc_check/on_date.py`), and the cross-check over random cases in both languages.
- The API's oracles (`nav-oracle.ts`, `value-creation-oracle.ts`) work the new rule out a second way from the rows.
- Session log, entry 56, lists the runs.
