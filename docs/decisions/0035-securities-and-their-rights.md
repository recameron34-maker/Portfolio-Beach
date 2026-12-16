# 0035: Securities held in a company, and their rights

- **Status:** Proposed: prepared at the owner's request by a session on another model; the builder model CLAUDE.md names reads it and the specification, confirms or amends them, and builds.
- **Date:** 2026-12-16
- **Deciders:** the build, at the owner's request of 2026-12-16 and under their standing instruction of 2026-11-18 (decide, record, build). Slice S1 of the specification confirms this record, or amends it with reasons, before anything is built.
- **Specification:** `docs/handoff/spec-security-terms.md` (issue 63). Each decision below is stated in full in its section 2 (D1 to D32), with the reason, the alternative set aside and how it stands against the starting design that came with the request.

## Context

On 2026-12-16 the owner asked:

> "One other thing I'd like to add: being able to see what types of securities are owned in a company (i.e. common or preferred) and if preferred what the rights are, cost per share, etc. think of things like PIK, liquidation pref, and convertible rates such as 2:1.. be thorough on that when you get to itt"

What the record holds today: a position names its company (`core.investment`); a mark is a Locked `mon.valuation`; a reported quarter carries the sponsor's `ev` and `net_debt` (`mon.quarterly_performance`); a direct loan has its terms (`mon.credit_terms`); and `capitalizePik` rolls a loan's PIK. Nothing records which classes of a company's securities a position holds, what their rights are, what was paid per share, or how the company's capital is stacked, so nothing can say what a preference is worth at a given company value.

The standing instructions this record works under:

- The private equity portal comes first, and credit funds are parked with no direct loans (owner, 2026-12-09).
- Design questions are decided by the build, with the reason and the alternative set aside (owner, 2026-11-18).
- Each part of a build gets one adversarial review and one final verification (owner, 2026-12-09).
- Real data reaches the portal through fixed rules, staging and approval, not through a model (decision 0034, on `main` as Proposed; if it changes when the owner chooses, the entry paths follow it).

## The decision in short

The team's securities in a portfolio company are recorded class by class, with every right the documents give. From those records the product works out, by written and tested rules, what each class and our holding would receive if the company were sold at a given value, and shows where that agrees with the mark. The specification holds the detail of every point.

1. **Positions covered (D1).** Co-investments and continuation vehicles (single asset, and the one company a multi-asset position names), plus the company's whole stack where a complete capitalization table is recorded. A fund commitment or a private credit position is refused; a loan note inside an equity strip is one class of the equity position, never a `mon.credit_terms` row.
2. **Nine instrument types (D2):** common, preferred, shareholder loan note, convertible note, SAFE, warrant, option, profits interest and other. Voting and non-voting common are one type with votes per share; `other` is shown and never modeled.
3. **A class, dated versions of its terms, and itemized rights (D3).** Every term a rule or a page uses is a typed column. Every other right is a row in plain words with its page and one flag: whether it changes who gets what in a sale today. A Current right so flagged makes the waterfall not calculable.
4. **Holdings are movements (D4),** with signed shares and signed cost. Cost relieved on a disposal is entered from the accounting record, never computed.
5. **Through a vehicle (D5),** our look-through shares are the vehicle's holding times our share of the vehicle (`mon.vehicle_interest`). A capital account statement's figure for the same date is compared with it, never copied into it.
6. **Capitalization tables (D6)** are dated counts per class with at most four holder groups and no other holder's name, marked complete or partial. Only a complete one feeds the waterfall, and each must tie to the one before it, rolled forward by the events between.
7. **Capital events (D7)** record every change of a count or a term, down to dividend elections, option events, changes to the unissued option pool and an unexplained difference with its reason, in the order the documents give within a date.
8. **Nothing derived is stored (D8).** Results are computed at read time from Current records; only an approved valuation or a published report freezes one.
9. **Three cost-per-share figures (D9),** shown apart: the price paid on each purchase (restated for later splits), the average cost per share held (PIK shares at no cost) and the class's original issue price.
10. **Conversion as the document states it (D10):** a conversion price, or a ratio only when only a ratio is stated, shown as "2:1" when whole. An anti-dilution adjustment is an event that changes the conversion price from its date, and the rule's price is shown beside the price in the company's notice. A split restates the per-share terms from its date.
11. **Dividends and PIK in full (D11):** rate, cumulative or not, form (cash, PIK accreting, PIK in shares, or an election and its default), compounding, day count, accrual start, first compounding date, whether accrued dividends sit in the preference and what happens to them on conversion (given up, converted or paid), the PIK issue price and the fractional-share rule, each recorded from the documents and none defaulted.
12. **The liquidation preference in full (D12):** multiple, base, seniority rank (equal rank is pari passu, paid in proportion), participation (none, full or capped), the cap and what it is measured on, a minimum multiple and a minimum return.
13. **One allocation method (D13):** the current value method, each class converting when that pays it more, by a defined equilibrium that always stops (on every random stack tried, any other equilibrium paid exactly the same).
14. **Not calculable rather than a guess (D14).** A partial table, a missing term, a kind not modeled or a flagged right gives no figure, and the page lists what is missing, class by class.
15. **The payoff curve is its exact breakpoints (D15):** where a rank is paid, a class converts, a cap is reached or an option comes into the money; not a sampled grid.
16. **The mark both ways (D16):** the company value at which our holding is worth its Locked mark, with every class's value per share there; and the waterfall at the position's reported company value, compared with the position's mark within a configured tolerance and never adjusted to it.
17. **A valuation suggestion, never a mark (D17):** a new basis `securities_waterfall` on `mon.valuation_suggestion`, last in the source order, so it is the suggestion only where no document basis gives a value and a cross-check otherwise; accepted onto a Draft valuation only by the existing flow. This amends decision 0023, whose bases each needed a document run, and its source order (four bases, each once).
18. **Every path lands in the staging tables that exist (D18).** A second person approves or flags the row back, and neither the submitter nor anyone who changed the row may approve (SEC-5.6). Two additive changes to the shared staging machine carry this; the existing sources keep every move they have.
19. **Versions are Current, Superseded or Withdrawn (D19).** A correction is a new version with a reason; terms that change from a later date are a new class version with that effective date, each Current version governing its own dates (a rate that changes within a compounding period splits that period's growth between the two rates and adds no compounding date); a record promoted in error is withdrawn by an approver with a reason; nothing is edited in place or deleted.
20. **Three entry paths (D20):** a form, a fixed spreadsheet template read by fixed rules, and an AI reading of term documents that runs on synthetic documents only, behind a switch that is off.
21. **Who reads what (D21):** every record, a company's included, by the wall of the position it was entered through, and only by the working roles (SEC-5.4); 404 for anyone else. No page or route totals our holdings across positions in one company, and a deal in the pipeline opens nothing.
22. **Ownership measures carry their own names (D22).** Fully diluted and as-converted ownership are new, and stay apart from the attribution stake, the sponsor's reported ownership and a client's share of a vehicle.
23. **Value to cost by class, not a class MOIC (D23).** MOIC stays at the position, where the cash is recorded.
24. **Number types and display (D24):** exact decimals throughout, USD only, and display rules joined to `docs/06`.
25. **Sixteen taxonomy domains (D25)** in `core.taxonomy_term`, each code with its plain words in a new column of that table.
26. **The PIK roll is reused and the calculation version stays (D26):** `capitalizePik` for every whole period, no copy, and no existing result moves.
27. **Where it shows (D27):** a Securities tab on the position, a class page, a capital structure page for the position with the waterfall and the curve, a block on the one-pager, and term help.
28. **Synthetic cases (D28):** a buyout strip, a growth stack with a 2:1 ratio after a full ratchet, a continuation vehicle with a structured preferred tranche, profits interests, an unmodeled ratchet, a partial table, and one company held by an open and a walled position.
29. **Operations (D29):** counters with no business content, a health line, a canary, two named and tested runbooks and two switches; no new entry in the connection registry of decision 0028.
30. **Later groups (D30):** report packages, the Ask Portfolio Beach agent and the Power BI model read Current records only.
31. **Not built (D31):** a share register, option pricing, forecasts, fund-level waterfalls, loan positions, vesting, tax, currencies other than USD, a gate on closing, and legal advice (the specification's section 20).
32. **Order and size (D32):** 22 slices in seven groups, each at most about 800 changed lines, each reviewed once adversarially and verified once, with this record and the documents first.

## Alternatives set aside

- A bag of terms in JSON: no contract, check or classification could reach it (D3).
- Lots with a cost relief method chosen here: a second answer to a figure the accounting system owns (D4).
- Our share of a vehicle from statements alone, or commitment over fund size: empty for most positions, or an invented number (D5).
- Loan notes as `mon.credit_terms` rows: that table is a direct loan's, and the team holds no direct loans (D1).
- A new staging table, or records confirmed in place as decision 0022 does: `stg.intake_row` already does the job, and the test of decision 0022 fails here because positions, reports and suggestions read these records (D18).
- The option-pricing and probability-weighted methods: their volatility, time to exit and scenario weights appear in no document (D13).
- A sampled payoff grid: it misses the kinks that matter (D15).
- A class-level MOIC: it needs cash by class, which the record does not hold (D23).
- A total of our holdings per company, and reading by a pipeline deal: either would reveal what a wall hides (D21).
- One set of records per company: read by whoever reads any position naming the company, it shows a reader outside a wall what the walled team entered; read only by whoever reads every such position, access vanishes when a walled position appears, which reveals it (D21).
- Holder names in capitalization tables: no rule needs them (D6, SEC-6.4).
- Stored results: they would go stale with the next event (D8).
- The AI reading on real documents now: decision 0034's principle (D20).

## Consequences

- **Schema.** Migrations 0040 to 0042 add eight `mon` tables (`security_class`, `security_class_version`, `security_right`, `capital_table`, `capital_table_line`, `capital_event`, `holding_movement`, `vehicle_interest`), each record carrying the position it was entered through, sixteen taxonomy domains, a plain-words column on `core.taxonomy_term` and two switches; they narrow the read policies of `stg.intake_file` (for securities sources) and `ops.data_exception` (for an exception about a capital table). Migration 0043 lets `mon.valuation_suggestion` take the new basis without a document run, by a check per basis, and replaces its guard trigger so the run check applies to the other bases and source comparisons treat null as a value.
- **Workflow.** `docs/18` section 24 adds a record machine (Current, Superseded, Withdrawn). The shared staging machine gains a makers precondition on `approve` and a move of `flag` from `validated`, both additive, with a regression test that the accounting intake is unchanged.
- **Calculations.** `docs/08` section 15, golden fixtures 36 to 44 and the Python twin. `CALC_VERSION` does not change, because no existing result moves.
- **Unchanged.** `mon.quarterly_performance`, the accounting import and export, `mon.credit_terms`, `deal.legal_term`, closing and its rules, every role and every problem code.
- **Configuration.** `config/securities.json` (the tie-out tolerances, the curve's reach, the stale-table age) and `config/securities_template.json`; the API refuses to start without them. `valuationSuggestions.sourceOrder` in `config/definitions.json` gains the new basis last.
- **AI.** One new prompt, `security_terms_extraction`, off by default, with an eval set of synthetic term sheets.
- **Documents.** Slice S1 writes `docs/03`, `docs/04`, `docs/06`, `docs/08` section 15, `docs/14` section 15 and `docs/18` section 24, and brings this record's line in `docs/decisions/README.md` (added as proposed with the record) to the status it gives the record. This record and the specification change none of the others.
- **Numbers.** The migration, fixture and section numbers above were free on 2026-12-16 (the specification's section 17). Each slice lists them again before use and takes the next free one if another branch got there first.
- **The owner alone** clears real capitalization tables and term documents under `docs/10`, assigns roles and walls, decides later whether the AI reading may run on real documents, and decides whether a client's reports print security terms.

## Security

SEC-2.1, SEC-5.1, SEC-5.2, SEC-5.3, SEC-5.4, SEC-5.5, SEC-5.6, SEC-6.4, SEC-8.1, SEC-8.3, SEC-8.4, SEC-8.5, SEC-8.6, SEC-8.7, SEC-8.8, SEC-8.9, SEC-8.10, SEC-9.1, SEC-9.2, SEC-9.3, SEC-9.4, SEC-9.6, SEC-10.2, SEC-10.3, SEC-11.1, SEC-11.4 and SEC-16.2, each with what the design does in the specification's section 8. No role is added or changed.

## How this record was checked

- Every worked example in the specification was computed with exact fractions by scripts kept outside the repository. The waterfall's properties (all value paid out, no payout falling as the value rises, no class better off switching alone, caps held, pari passu in proportion, every equilibrium paying the same) held on 300 random stacks of up to nine classes.
- A review pass checked the design against the repository and recomputed every worked example with a second implementation written from the text; the rules it amended (accrual between compounding dates, unpaid cumulative dividends, elections, splits, the pool, caps, profits interests after distributions and the implied value past the curve's end) were computed again by a third, and the two agree on every figure they changed.
- A final verification recomputed 207 figures from the text with an implementation of its own. The nine small points it raised were fixed before the pull request, among them the payoff curve's breakpoints for a class that keeps its accrued dividends on conversion and accrual across a change of rate within a period, each with a new fixture case computed with exact fractions.
- The repository was read, not changed: no test ran; besides this record and the specification, the pull request that added them touched only the decision index, the handoff and the session log.
