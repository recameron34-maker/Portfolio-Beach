# @pb/calc

Financial calculations for Portfolio Beach, specified in `docs/08_CALCULATIONS_SPEC.md`.

- Pure, deterministic functions over exact decimals (`decimal.js`, 34 digits). Money, rates and multiples enter as strings or Decimals; JS numbers are rejected.
- Every function returns `null` (rendered as the missing placeholder) instead of a misleading value, with the null rules from the spec.
- `CALC_VERSION` is stored next to every persisted result (SEC-9.6).

## Layout
| File | Covers |
|---|---|
| `decimal.ts` | The private Decimal (34 digits, half up), input checks and `toDecimalString`, the contract decimal string |
| `irr.ts` | XIRR: the flows of a day added up, Newton's steps in decimals with bisection fallback, the reasons there is no rate, short-period flag |
| `irr-search.ts` | Where an IRR lies, in floating point: every change of sign of NPV in the range, and the place the decimals start from; not exported from the package |
| `multiples.ts` | Paid-in, DPI, RVPI, TVPI, MOIC, gain, unfunded, holding period, value change |
| `value.ts` | A position on a date: its latest Locked mark brought to the day by the cash since, what is still owed once it is sold, and what moved between two days |
| `payments.ts` | What was paid in and received by a day, from the payments on record or from totals stated without their dates, and when some are missing |
| `fund.ts` | A commitment on a date: our value in the fund, what is still to call, and its figures from a statement's totals |
| `dates.ts` | Dates as ISO text: the calendar, days, months and years forward and back, quarter ends and the one a mark reports for, a date and a quarter in words |
| `zones.ts` | The day a moment was in a time zone: the one place where a moment becomes a date (decision 0041, D47), and which names are zones |
| `operating.ts` | EV/EBITDA, net debt/EBITDA, margin, YoY, growth since entry, multiple delta |
| `periods.ts` | Same quarter prior year, latest approved period, entry snapshot |
| `units.ts` | Declared-unit conversion to dollars and the unit sanity flag |
| `rollforward.ts` | NAV roll-forward, QTD gain/loss, prior-report tie-out |
| `pme.ts` | Kaplan-Schoar PME and Direct Alpha |
| `attribution.ts` | Value creation attribution by sequential substitution |
| `bridge.ts` | EBITDA bridge (EBITDA growth, multiple expansion, debt paydown), measures since entry, our entry stake and our gain by driver at that stake with the remainder (`other`) |
| `cohorts.ts` | Entry metric bands in turns, the cohorts they are listed under and the weighted average of a cohort |
| `pooled.ts` | Pooled returns over a set of positions: the multiples over the sums, the IRR over the pooled flows with its flag |
| `rollup.ts` | The roll-up of the value creation views over position rows as they travel: the portfolio sums and the cohorts; the API calls it for the whole book and a page for a filtered set |
| `terms.ts` | The names the value creation views, the base case comparison and the valuation suggestions share with the API contract: the not-calculable reasons in order, the key of the cohort with no entry figure, the plan metrics, the statuses against plan, the forms of a base case and the reasons its progress and its path have no figure; the bases of a suggested mark with their methods, the reasons a source gives no value in the order they are decided, and the reasons a statement's contributions are not checked |
| `liquidity.ts` | Takahashi-Alexander cash flow model |
| `credit.ts` | Private credit: all-in coupon, current yield, yield to maturity, coverage, leverage, LTV, DSCR, PIK |
| `underwriting.ts` | Performance against the sponsor's underwritten base case: the plan at a date (a plan figure, or a flagged straight line between two), the variance of the current quarter against it and its status by a tolerance; the planned EBITDA bridge and the share of each driver earned; the gross IRR against the underwritten IRR and the gross MOIC against the underwritten path. `underwritingComparison` answers all of it over rows as they travel: the API calls it, and so does a page that works the comparison out in the browser |
| `suggestion.ts` | Valuation suggestions: the mark a position-level capital account statement gives (its ending balance at our share, with the tie-out of its lines by the unit read and its contributions against the record), the mark a sponsor's report gives (our last Locked mark scaled by the change in equity value, with the earlier multiple held when the report states no enterprise value), a value beside the mark on record (change, the board's variance flag, the change net of the quarter's flows) and beside another source; which Locked marks and cash flows count for a quarter. A value is the exact figure to the cent, above zero, or a reason |
| `securities.ts` | Securities held in a company (`docs/08` section 15, rules 15.1 to 15.6 and 15.10): what a class has accrued and what it is owed first in a sale, period by period over the versions of its terms; a dividend paid in shares with its fractional rule and cash in lieu; the conversion ratio on a date and as-converted shares; the price an anti-dilution clause proposes; the shares of each class outstanding on a date (the latest table rolled forward by the events after it), the tie-out of a staged table against the one before it, our holding by class with look-through, per-share terms restated for splits, and the findings a split or a holding raises; the as-converted and fully diluted totals of a stack with our two fractions; what each purchase cost a share, the average cost of a share held and the value of a share over it. Every answer carries its reason and the records and terms it found missing. Golden files 36 to 40 and 44 |
| `waterfall.ts` | The waterfall at one company value (`docs/08` section 15, rule 15.7): `allocateWaterfall` works a prepared stack (claims paid by rank and in proportion within one, the price per common share solved exactly on its segment, the classes that convert found in one pass, what each class and our holding are paid); `waterfallStack` prepares the stack of a company's record on a date, or gives the first reason there is none with the records, terms, classes and rights behind it; `waterfallOnDate` is the two together |
| `securities-record.ts` | The readers of a company's record that `securities.ts` and `waterfall.ts` share (figures, codes, the versions in effect on a date, the list of what records lack); not exported from the package |
| `fixtures/` | Golden files shared with the Python cross-check |

## Commands
```bash
pnpm --filter @pb/calc test          # golden fixtures + property tests
pnpm --filter @pb/calc build         # emits dist/ (needed by cross-check)
pnpm --filter @pb/calc cross-check   # random cases recomputed by apps/worker-py; must report 0 mismatches
```

## Key decisions
- The search for an IRR runs in floating point, for speed; every returned rate is solved in decimals inside the bracket found. The search sets what comes in against what goes out by the logarithm of one over the other. Its slope is the days between their mean dates and can only bend by so much, so each look tells how far the sign must hold: a few dozen looks, or some hundred where money goes out and back day after day, find what a look at each of the 3,393 rates of the range finds. The signs found decide whether there is a rate at all, so one that rounding could have turned is worked out in decimals. Flows shaped like a book's ask for that only when their rate is itself one of those looked at.
- With days as whole numbers NPV is a sum of amount x q^day, so an IRR is solved for the factor of a day `q`, by multiplications alone, and only the answer is turned into a yearly rate. The work is done in 48 digits: over ten thousand days the rounding of every multiplication together stays beyond the 43rd, and an answer holds 34. The slope of Newton's steps comes from the search, because it decides how fast they close in and never on what; where they stop is read from the steps themselves.
- `test-kit/` holds what the tests alone may import: the IRR solver as it was before issue 91, which the present one is held against, and the answers on stated totals and on sales as they travel, asked in one way by the golden files and by the random cases of the cross-check.
- Period selection is date-based with a configurable tolerance; it never falls back to the nearest period.
- The parts of our gain by driver are held to the ten places a result travels with, and the remainder takes what is left, so the parts a reader receives sum to the gain exactly and a roll-up over travelling rows loses nothing.
- A suggested mark is rounded once: the quotient is worked out in arithmetic wide enough to be exact for any figures the record can hold, then rounded half up to the cent, so the Python cross-check agrees on it to the letter. The variance flag is one function (`atOrAboveVarianceFlag`), which the valuation board calls too.
- The securities rules return figures at full precision, because the waterfall of rule 15.7 reads them, and `figuresAsTheyTravel` rounds them once, to ten places. A whole regular compounding period at one rate calls `capitalizePik` (a test spies on it); a period split by a change of terms sums each part's rate times its counted days and divides once, so a version that changes no term moves no figure. The Python twin works in exact fractions, so the cross-check sets this 34-digit chain against exact arithmetic.
- A share count is set against zero, another count or a tolerance at the eight places a record holds it with (`SHARE_COUNT_PLACES`), so the third of a share a consolidation leaves is no difference; a split step is the count times `split_to` over `split_from` in one division. One order of events serves every securities rule (`CAPITAL_EVENT_ORDER`): date, the sequence the documents give, kind, record key. Golden files 39 and 40 name their records once (`input.records`) and each case states only what differs, so a file stays reviewable.
- The waterfall works an allocation in the wide arithmetic (`wide`, 120 digits) and brings each figure it answers back to 34 digits (`narrow`), so a rank paid in proportion and a price solved on a segment are each one quotient. A class is read as exactly at its threshold, where it does not convert, when the residual exceeds what the participants take at that price by no more than the company value times 10^-30, because a ratio held to a finite number of digits lands a chosen value a hair to one side. The quotient of the conversion ratio is taken in the wide arithmetic for the same reason: a count times 4/3 is then the whole number it should be, and the Python cross-check, which works in exact fractions, agrees to the letter.
- The package declares `sideEffects: false`: a bundle takes only the modules it imports from, so the web app's entry chunk does not carry the roll-up or the IRR solver, which load with the analytics tabs that use them.
