# Outside practice and current documentation: a commitment to a credit fund run by an outside manager

Prepared 2026-11-25 for the direction "Outside credit funds first, direct loans second". Public sources only. No search carried a name, figure or phrase from the repository.

## How this was gathered, and its limits (read this first)

- **Every source below was read through web search result summaries on 2026-11-25. No source document was opened.** Page fetches failed in this session for two hosts in a row (ilpa.org, then katten.com: both outside the session's allowed network domains), so I stopped fetching. A search summary quotes or paraphrases the page it found, but it is not the page.
- Each statement carries one of three marks:
  - **[P]** a search summary of the primary document itself (the standard, the regulator's page, the filing).
  - **[S]** a secondary account (a law firm, an auditor, a vendor, a manager's education page). Good for direction, not for wording or field names.
  - **[U]** unconfirmed: I could not find it in a source, or sources disagree. Do not build on it until someone reads the primary.
- Anything that fixes a field list, a transaction type or an effective date should be checked against the primary file before it is coded. The ILPA spreadsheets in particular were not opened.
- Sources are numbered S1 to S47 at the end, with title, publisher, address and the version or date named in the result.

---

## Topic 1. How an institutional limited partner monitors a credit fund commitment each quarter

### What practice says

**The documents that arrive.** For a closed-end credit fund the limited partner gets, as for a private equity fund: capital call and distribution notices through the quarter, a quarterly report, a capital account statement for its own account, and audited annual accounts. The ILPA Reporting Template is itself a capital account statement: it rolls the partner's capital forward for the period and reconciles the unfunded commitment from the start of the period to the end, with one column for the single investor and one for the whole fund, and it must agree with the fund's financial statements [S, S1]. ILPA's own overview lists private credit funds among the fund types the templates cover [S, S6].

**Fund-level figures a limited partner tracks.** Net asset value, commitment, called, distributed, unfunded (with recallable amounts added back), net IRR, TVPI and DPI, and for a credit fund also: the income the fund pays out, the fund's own borrowing (subscription line, asset-based or NAV facility, other financing), and net performance shown with and without the subscription line [P for the with and without requirement, S7, S16; S for the list, S31, S22].

**Portfolio-level figures.** No limited-partner standard for the credit statistics page was found (see Topic 2). What managers publish, and what investors are told to ask for, converges on one list:
- size and spread of the book: number of borrowers and loans, number of industries, average position size, the ten largest exposures as a share of the book [P, public filings of a listed lending fund, S24];
- mix: first lien share, seniority, sector, geography, floating against fixed rate [P, S24; S, S31];
- pricing: weighted average spread and weighted average yield, each on a stated basis [P, S24];
- borrower health: weighted average borrower EBITDA, net leverage through the tranche, interest coverage, loan to value [P, S24; S, S22];
- stress: non-accruals at cost and at fair value, the PIK share of income, defaults, realised losses net of gains, the spread of the manager's internal risk ratings, and loans marked well below cost [P, S24; S, S22, S31];
- early signals a careful reader adds: loan amendments (material modifications), switches from cash interest to PIK, maturity extensions, and spread step-ups, which tend to come before a loan is placed on non-accrual [S, S29, S42; P for PIK and amendments as tracked signals, S26].

**How much of this a limited partner actually receives varies a lot.** A data provider reports that a sizeable number of managers do not disclose borrower-level financials (EBITDA, leverage, coverage) to their investors at all [S, S30]. A manager's own research note calls reporting inconsistent across managers even inside one segment, with valuation practice, portfolio make-up and risk measures all differing [S, S32]. The Financial Stability Board names the lack of harmonised definitions and of granular fund and loan data as a problem for supervisors too [S of P, S26]. A 2026 survey of a large fund domicile names dependable loan-level data and consistent valuation practice as the two essentials [S, S43].

**How this differs from a private equity fund.**
1. Income is paid out all through the life of the fund, so distributions must be split into income and capital, and DPI builds early for reasons that have nothing to do with exits.
2. Recycling inside the investment period is normal, so paid-in can exceed the commitment and recallable amounts matter to the unfunded balance [P, S16].
3. Fund-level borrowing is often part of the strategy and not only a bridge to a capital call, so the same loans produce different net returns in a levered and an unlevered sleeve. A consultant's point: an 8% net IRR can be a good or a poor result depending on the leverage and the strategy behind it [S, S29].
4. The book is hundreds of loans, reported as totals, mixes and top exposures, not company by company.
5. Marks move less than equity marks and are set by the manager's models: loans rarely trade, are often marked only quarterly, and have shown smaller markdowns in stress than traded loans of weaker quality [P, S27].
6. "Private credit" is several businesses. A consultant sorts them into capital preservation (senior lending) and return maximising (distressed, some mezzanine, which behave more like private equity), and says speciality finance must be judged case by case because its return comes from the assets and their servicing more than from a company's credit [S, S29]. Asset-based lending is watched through collateral measures (advance rates, delinquencies, seasoning, recoveries, concentration caps, reserves), not borrower EBITDA [S, S41].
7. Some credit funds are open-ended (units, subscriptions and redemptions). The industry due diligence questionnaire has separate closed-end and open-end modules [S, S34]. The ILPA capital call template is described as built for closed-end funds [S, S4].

### What it means for a design

- Keep two records per fund and quarter, never merged: **our account** (from the capital account statement and the notices) and **the fund as the manager reports it** (fund-level figures and the portfolio statistics). The first ties to our own cash records; the second cannot be checked by arithmetic and is the manager's statement.
- The portfolio page is a dated snapshot of **reported** figures. Many will be absent for a given manager. Absent means the placeholder, never a figure carried from another quarter and never one worked out from fragments.
- Record how much of the book each average covers when the manager says so (for example "excludes recurring-revenue loans").
- Hold strategy as a field with at least: senior direct lending, mezzanine or junior, distressed or special situations, speciality or asset-based finance, and structure as closed-end or open-ended. Alert thresholds and the set of expected figures should hang off strategy in config, since one set of thresholds does not fit all.
- Capture amendments, PIK switches and extensions as counts or shares when reported: they are the earlier signal.
- Treat a late or missing quarterly report or statement as an alert of its own (the expected-document check the product already has for fund statements).

---

## Topic 2. The public reporting standards and templates that apply

| Standard | What it says | Mark | For a design |
|---|---|---|---|
| **ILPA Reporting Template v2.0** (released 22 January 2025, first revision since 2016) [S1] | Same overall structure as 2016: a capital account statement with a NAV reconciliation and a commitment reconciliation, then fees, expenses, offsets and carried interest. One uniform level of detail replaces the old two levels; lines may not be repurposed, reordered or added. Adds finer partnership expenses, internal chargebacks and subscription line interest. Applies from Q1 2026 to funds still in their investment period and to funds starting on or after that date. | S | A report in this format maps line to line. Align the staging schema's names to the template's lines so an ILPA file needs no interpretation. Older funds will keep sending the 2016 layout or their own. Field names not verified. |
| **ILPA Performance Template** (January 2025, v1.1 April 2025) [S2] | Two methods. Granular: every capital and subscription line drawdown classified by use. Gross-up: totals adjusted each quarter for fees, expenses and carry, for structures that cannot classify (a fund of funds is the example given). Fund net performance is shown with and without the subscription line. Treatment of recallable distributions and recycling varies by manager and is to be disclosed; the template is built gross of recallables. | P for method and recallables, S for the rest | Store which method and which recallables basis a manager's figures use. Never assume. |
| **ILPA Capital Call and Distribution Template v2.0** (September 2025) [S3, S4, S5] | Transaction types aligned to the Performance Template. **The "recallable distribution" and "inside or outside commitment" types are removed: recallability is read from the transaction's effect on the partner's unfunded commitment.** Realised gain and realised loss distributions merged. A return of excess capital called is a negative contribution: it lowers paid-in and raises unfunded. A recallable distribution is a distribution with a matching rise in unfunded. | P for the removal, S for the mechanics | A notice line needs two things recorded: its type and **its effect on unfunded commitment**. Do not rely on the word "recallable" appearing. |
| Effective date of the above | One law firm says all three templates are expected from 2026; a fund administrator says first required delivery is Q1 2027. | **U** | Do not state a date in the product. |
| **ILPA guidance on subscription lines** (June 2020; earlier paper June 2017) [S7] | Quarterly: facility size and balance, share of unfunded commitments financed by it, average days a drawing stays outstanding, net IRR with and without the facility. Annual: fuller terms, including the lender. ILPA does not prescribe how to compute "without". | S of P | Fields for facility size, drawn, as-of date, and both IRRs. The manager's "without" figure is reported, not recomputed. |
| **ILPA guidance on NAV-based facilities** (July 2024) [S8, S9] | Recommends standard disclosures once a facility is in place (rationale, size, drawn, loan to value at first borrowing, costs, terms) and says such borrowing should count against the fund's borrowing limits. **Its scope is private equity funds only: it does not address private credit, secondaries or closed-end real estate.** | P for scope | Use its disclosure list as a shape for a credit fund's facility record, but do not cite it as the standard for credit funds. |
| **ILPA guidance specific to private credit** | None found. The newest ILPA guidance found (organisational expenses, May 2026; continuation vehicles, final October 2026) is not about credit fund reporting. | U (absence of evidence) | The credit statistics schema is the build's own choice. Say so in the decision record. |
| **Invest Europe Investor Reporting Guidelines** (2018 edition; a 2024 file exists, not read) [S35] | No fill-in template. Fund facilities: lender, key terms, drawings, interest. Portfolio detail six-monthly with quarterly updates on significant events. Its glossary notes paid-in can exceed commitment. | S | European managers will not send an ILPA file. The schema cannot require one. |
| **IPEV Valuation Guidelines**, December 2022 (periods from 1 January 2023) [S10] and **December 2025** (published 11 December 2025; said to apply to quarterly periods beginning on or after 1 April 2026) [S11, S12] | A fund interest: the last reported NAV is often the starting point, sound only if the fund's assets are at fair value; adjust for known changes when the dates differ, for waived fees and for agreement terms not in the NAV; a secondary price needs judgement and a secondary discount does not by itself show the NAV is wrong; failing that, discount the fund's future cash flows. Debt without a traded price: usually a yield analysis on credit quality, coupon and term; par or cost is not fair value by default. The 2025 edition is described as a clarification, with more on debt and hybrid instruments, and **new text on AI: a tool may help, the valuer stays accountable for inputs, process and conclusion, and no tool can be certified as compliant**. | P for 2022 fund interest and debt; S for 2025 | Our stake starts from the manager's NAV in our capital account. An adjustment is a person's judgement with a reason. The 2025 effective date is from secondary sources. |
| **US GAAP, the NAV practical expedient** (ASC 820-10-35-59 to 35-62) [S13, S14] and the **SEC staff statement on fair value for private assets** (late September 2026) [S15] | An investor may measure a fund interest at the fund's NAV when the interest has no readily determinable fair value and the fund is an investment company; the choice is optional and made investment by investment; it is barred when a sale at another amount is probable. When the NAV obtained is not as of the investor's measurement date, the investor has to consider adjusting the most recent NAV so that it estimates NAV at its own date. The staff statement adds: management reassesses as information arrives, and **a lack of timely information does not excuse the duty to estimate fair value**. | S of P | The roll-forward the product has for fund statements (last reported balance, plus contributions, less distributions since) is the accepted mechanical base, shown as stale and never as final. Whether more is needed is a person's call. |
| The mechanics of that adjustment in AICPA Technical Questions and Answers section 2220 (contributions, distributions, market changes) | Not found in any result. | **U** | Do not cite it. |
| **GIPS Standards 2020**, firms and asset owners [S16] | Since-inception money-weighted return with paid-in capital, distributions, committed capital, TVPI, DPI, the paid-in multiple and RVPI. With a subscription line, returns with and without it, unless the line was repaid within 120 days from called capital and funded no distribution. Recallable distributions count as distributions when received; if recalled they are additional paid-in capital, so cumulative paid-in can exceed commitment. | P | The product's own DPI and unfunded rules already match this. Keep them. |
| **SEC Marketing Rule staff FAQs** (19 March 2025; earlier 2023) [S17] | Gross and net IRR must treat a subscription facility the same way. A net IRR that includes the facility needs the comparable figure without it or clear disclosure. Yield and coupon rate may be shown gross only under conditions; IRR, MOIC and total return may not. | S | A manager's quoted yield is very likely gross of fees. Record gross or net for every reported return or yield. |
| **AIFMD II** (EU, loan-originating funds) [S18] | Leverage caps of 175% (open-ended) and 300% (closed-ended) of NAV by the commitment method; a 20% single-borrower limit for certain borrower types; 5% retention on transferred loans; transition for older funds into 2029. A reporting section for loan-originating funds covers borrower concentration, loan to value, the non-performing share, seniority and collateral. | S | "Leverage" from a European manager may be exposure over NAV by a regulatory method, not debt over equity. Another reason to store the definition with the number. |
| **US Investment Company Act asset coverage** (sections 18 and 61) [S19] | Asset coverage is total assets less liabilities that are not senior securities, over senior debt. The floor for a listed lending fund is 200%, or 150% after approval (about 1 to 1 and 2 to 1 debt to equity). | S | Asset coverage and debt to equity are two faces of one fact only under this definition. Convert only when the definition is recorded as this one. |
| **AIMA and Alternative Credit Council due diligence questionnaire** for private credit managers (2023; corporate lending version 2025) [S34] | Modules: overview, governance, operations, a direct lending strategy module, and separate open-end and closed-end fund modules. Members only. | S | The pipeline's diligence template for a credit fund commitment can follow these module headings. Content not read. |
| A European public investor's reporting manual for senior private credit funds [S45] | Exists (44 pages, a quarterly report format). Contents not read. | U | Worth reading before the schema is fixed: it is the nearest thing found to a limited partner's credit template. |

---

## Topic 3. Definitions of the credit figures, and where managers differ

The common finding: **none of these has one definition.** A product that recomputes or compares them across managers without the definition will produce wrong numbers that look right.

| Figure | Usual meaning | Where managers differ | Mark |
|---|---|---|---|
| **Non-accrual** | The lender has stopped recognising interest because collection is in doubt; accrued interest is reversed and discount is no longer accreted. | Trigger: many use 90 days past due plus judgement; some use judgement alone; some 120 days; some exempt well-secured loans in collection. A review of 124 policies sorted them into five grades from forward-looking to lagging. Reported as a share at cost **and** at fair value, and the two diverge sharply (the fair value share can fall as the problem worsens, because the loan is marked down). Denominator: debt investments or all investments. | P for filings [S20, S24]; S for the review [S20] |
| **Default rate** | Share of loans or borrowers in default over a period. | Whether covenant breaches count (some index providers include them, others count payment defaults only); whether distressed exchanges and restructurings count (one regulator's summary: about 1% outright, about 5% with restructurings); trailing twelve months or a point in time; by count or by size; one index measures losses, not defaults. | S [S21, S26, S25] |
| **Loss rate and recovery** | Realised losses, usually net of realised gains, over a base. | Base (average NAV, cost, or par); annualised or cumulative; net or gross of gains. One benchmark uses trailing twelve month realised loss net of gains over average NAV. Recovery measured at ultimate workout or at a trading price after default. | S [S22, S25]; recovery basis **U** [S46] |
| **PIK share of income** | Non-cash interest added to principal, as a share of income. | Denominator: total investment income or interest income only. PIK agreed at origination against PIK added or raised by amendment after stress ("good" against "bad"), which three sources each draw differently. Accrued against capitalised. | S [S23, S22] |
| **Weighted average yield** | Annual stated rate plus amortised discount and fees on debt, over the debt. | At amortised cost or at fair value (the same book gives two figures); non-accrual loans in or out of numerator and denominator; non-income-producing assets in or out (one filer shows half a point between the two); stated-rate yield or trailing total yield; yield to maturity, to a three-year life, or current yield; gross or net of fees; levered or unlevered. | P for filings [S24]; S for quoting conventions [S39] |
| **Weighted average spread** | Margin over the base rate, weighted. | Weight (par, cost or fair value); floors in or out; fixed-rate loans in or out. | U (inferred from the yield sources; no source read on spread alone) |
| **Interest coverage** | Borrower EBITDA over interest. | EBITDA as reported or adjusted with add-backs (the most contested item); cash interest only or with PIK; trailing or run-rate after a rate change; some report fixed charge coverage (capex, taxes, scheduled principal) under the same heading. | S [S38, S30] |
| **Borrower leverage** | Net debt through the tranche over EBITDA. | Same EBITDA question; net or gross debt; through our tranche or total. | S [S24, S38] |
| **Loan to value** | Debt through the tranche over enterprise value, or over collateral value for asset-based loans. | Value at origination or current; whose valuation; enterprise value or collateral. | S [S24, S41] |
| **Fund-level leverage** | Fund borrowings against fund equity or assets. | Debt to equity; debt to total assets; asset coverage (US statute); exposure over NAV by the commitment method (EU). Whether a subscription line, a holding-company facility or securitised financing counts: ILPA notes some managers treat a facility in a subsidiary as outside the fund's cap. | S [S19, S18, S8, S44] |
| **Watch list or internal rating** | The manager's own scale. | Number of grades, which end is best, what triggers a move. Not comparable across managers without a mapping. | P for one filer's scale [S24] |

Sources agree on the remedy: read each manager's footnote for the basis before comparing [S24, S38, S39].

### What it means for a design

- Every reported credit figure is stored as **value, as-of date, basis attributes, the manager's own words for the definition, source page, and who approved it**. Basis attributes are a small closed set per figure (for example for non-accrual: at cost or at fair value; over debt or over all investments).
- The product **does not recompute** a portfolio statistic from parts and **does not convert** between bases, with one exception worth a tested rule: asset coverage to debt to equity when the definition is recorded as the statutory one.
- A comparison across funds shows a figure only beside others on the same basis, and says so when bases differ. Rolling several funds into one "portfolio non-accrual rate" is only sound on one basis with stated weights; otherwise show the funds side by side.
- A change in a manager's definition text from one quarter to the next is itself a flag: the series has a break.
- The existing direct-loan metrics (coupon, yield to maturity, coverage, leverage through the tranche, loan to value from terms and borrower figures) are defined by the product and computed from its own inputs. They are a different kind of number from a manager's reported average and should not share a column.

---

## Topic 4. Income distributions, return of capital, recallable distributions and recycling in performance figures

### What the documentation says

- **A distribution is a distribution whatever it is made of.** For IRR, TVPI and DPI, income and returned capital both count as money back. The split does not change those three figures. It changes the yield, the cost basis, and what is left to call [P, S16; S, S3].
- **Recallable distributions**: counted as a distribution when received; the unfunded commitment rises by the recallable amount; if later recalled, the recall is new paid-in capital. Cumulative paid-in can therefore exceed the commitment [P, S16; S, S4].
- **A return of excess capital called** is different: a negative contribution. Paid-in falls and unfunded rises, and it is not a distribution [S, S4].
- **Recycling inside the fund** (the manager reinvests proceeds without distributing them) produces no cash flow to the limited partner and does not enter the limited partner's DPI or paid-in at all. It shows up only in the fund's invested capital and, in time, in NAV [S, S47].
- **Managers differ**: some compute performance gross of recallables (distribution and re-contribution both counted), some net (the two netted off). ILPA accepts either with disclosure and builds its template gross [P, S2]. A net basis gives a lower paid-in and lower distributions, the same NAV, and a different DPI and TVPI from the gross basis on identical cash.
- **Subscription lines** move the timing of calls and so raise IRR without changing multiples much. Three separate bodies want the figure with and without: ILPA (2020), GIPS (2020, with the 120-day exception) and the SEC staff [S7, S16, S17].
- **Yield has no standard.** "Distribution yield" taken as all distributions over contributed capital does not isolate income, because distributions can include returned capital [S, S39]. Managers quote asset yields gross of fees and often unlevered; a benchmark index is unlevered and gross of fees and is not an investor's net return [S, S25, S39].
- **A fund's reported net IRR is the fund's**, for all partners, on its dates and its fee terms. Our own IRR from our own dated flows and our capital account balance will differ, legitimately (closing date, fee terms, equalisation).

### What it means for a design

- Keep the product's present rules, which already match GIPS: unfunded is commitment less contributions plus recallable distributions; DPI counts recallable distributions; a recall is a contribution. Add the negative contribution (return of excess capital) as its own flow type, with a test that it lowers paid-in and is not in DPI.
- Each distribution line carries its parts as the notice states them (income, return of capital, realised gain, and the amount that raises unfunded). The split is the manager's, read into staging and approved. When a notice gives no split, the parts are missing, not guessed.
- Compute from our own flows, with tests first, a golden fixture and the Python cross-check: paid-in, DPI, RVPI, TVPI, net IRR, unfunded. If an income yield of our own is wanted, define one precisely (for example income distributions received over the trailing four quarters over the average of our opening and closing capital balance), return nothing when any quarter lacks a split, and label it as ours.
- Store the manager's reported net IRR, TVPI and DPI beside ours as reported figures with their basis (with or without the line, gross or net of recallables, fund or our account). A difference is information, shown with the reason it can arise, not an error to be reconciled away. A tolerance check is useful only between like bases.
- Do not compute a "without the line" IRR. It needs the fund's facility cash flows, which a limited partner does not have.

---

## Topic 5. What a limited partner would not automate when reading a credit fund's report

Each item is a judgement that the sources place with a named, accountable person.

1. **Taking the manager's NAV as our carrying value.** The reporting entity is responsible for its own estimate; missing or late information does not remove that duty; the choice to rely on NAV is made investment by investment and reassessed [S of P, S15, S13]. The valuation standard says the same of any tool, AI included: it supports, the valuer answers for the conclusion [S, S11, S12]. A product may propose the capital account balance; a person accepts it.
2. **Adjusting that NAV** for events after the statement date, for a secondary price, or for doubt about the manager's marks. Regulators describe credit marks as model-based, infrequent and slow to fall [P, S27; S, S26], a UK review found weak spots in conflicts, independence and out-of-cycle revaluation [P, S28], an auditor notes that marks built mainly on private data sets are hard for an outsider to replicate [S, S40], and reported NAVs reach the investor a quarter or more late [S, S36]. That is a reason for a person to look, not for a formula to apply a haircut. The valuation standard is explicit that a secondary discount alone does not show the NAV is wrong [S, S11].
3. **Paying a capital call, and above all accepting changed bank details.** Capital call fraud by impersonation is a known pattern, with requests far larger than ordinary payment fraud, and in one documented case the false message came from a genuine compromised mailbox. The control is a call back to a number already on file and a second approver [S, S37].
4. **Deciding what a distribution is** when the notice is unclear: income or capital, recallable or not. It moves unfunded, cost and every multiple. With the "recallable" label gone from the new ILPA template, the reader must look at the effect on unfunded [P, S3].
5. **Deciding that two managers' figures mean the same thing.** Mapping a manager's non-accrual, default, yield or leverage definition onto a house basis is a one-time judgement per manager, recorded with the manager's wording [S, S20, S21, S24].
6. **Reading a rise in PIK, amendments or extensions as stress or as design.** The same number is benign in one book and a warning in another [S, S23, S42, S29].
7. **Accepting a restatement** of an earlier quarter, and deciding whether what clients were shown must change.
8. **Escalation**: putting a fund on the watch list, raising a concern with the manager, a vote on the advisory committee, a consent, a key-person or borrowing-limit matter.
9. **Concluding anything from the manager's narrative** about named troubled borrowers. A summary can be drafted; the conclusion is a person's.
10. **Releasing a figure to a client.**

What can safely be automatic, because the data on hand proves it: the arithmetic of the capital account roll-forward and of the commitment reconciliation; our cumulative contributions and distributions against our own approved cash records; the opening balance against last quarter's closing balance; completeness and lateness of expected documents; staleness labels; threshold alerts on approved reported figures; quarter-on-quarter change; detection that a definition, a basis or a prior-period figure changed.

---

## What a design should take from this

1. **A credit fund commitment is a fund commitment.** It carries the same capital account, notices, roll-forward, unfunded and DPI rules as a primary fund commitment, and the standards (ILPA, GIPS, the NAV expedient, IPEV) treat it the same way. What is new is a second record: the fund and its loan book as the manager reports them.
2. **Reported, not recomputed.** Every credit statistic is the manager's, stored with value, date, basis, the manager's definition, page and approver. No conversion between bases, no aggregation across bases, no ranking of managers on unlike figures.
3. **Missing is normal.** Many managers will not report borrower-level figures. The placeholder is the expected state for many cells.
4. **Notices: record the effect on unfunded commitment per line**, and the parts of a distribution as stated. Add return of excess capital as a negative contribution. Do not depend on a "recallable" label.
5. **Two sets of performance figures, side by side**: ours from our flows (tested, cross-checked) and the manager's as reported, each with its basis (with or without the line, gross or net of recallables, gross or net of fees, levered or unlevered).
6. **Our stake starts from the capital account balance.** Between statements, the existing roll-forward gives a stale, labelled figure. Accepting it, or adjusting it, is a person's act with a reason and an audit entry.
7. **Fund borrowing is a first-class record** for a credit fund: facility type, size, drawn, date, the manager's leverage figure with its definition, and the limit in the fund agreement when known.
8. **Strategy and structure are fields** that select expected figures and thresholds from config: senior lending, mezzanine, distressed, asset-based; closed-end or open-ended.
9. **Alerts worth having, thresholds in config per strategy**: non-accrual share (both bases), PIK share and its change, realised loss rate, fund leverage against its limit, largest and top-ten exposure, watch-listed share, coverage and loan to value where reported, amendments and extensions, a maturity bunching, NAV change, unfunded against the time left to invest, a late or missing report, a changed definition, a restatement.
10. **Look-through** uses our share of the fund's NAV times the mix the manager reports, mapped from the manager's labels to the house taxonomy by a recorded mapping, and each exposure must be traceable to its source, classification and date [S, S33]. Where the manager reports no mix, the fund is one line marked as not looked through.
11. **Payment instructions are never taken from a document by the system.** A changed-details notice is held for a person.
12. **Things to verify against primaries before coding**: ILPA field and transaction type names; the capital call template's effective date; the IPEV 2025 effective date; the NAV expedient wording; the European credit reporting manual [S45].

---

## Sources (all read as search result summaries on 2026-11-25; none opened)

ILPA and reporting templates
- S1. ILPA Reporting Template (v. 2.0) and Suggested Guidance, released January 2025. ILPA. https://ilpa.org/resource/ilpa-reporting-template-v-2-0/ and https://ilpa.org/wp-content/uploads/2025/01/ILPA-Reporting-Template-v.-2.0-Suggested-Guidance.pdf . Commentary: ACA Group, https://www.acaglobal.com/industry-insights/ilpas-revised-reporting-template-private-equity-industry/
- S2. ILPA Performance Template, Suggested Guidance and Definitions, Granular and Gross Up Methodology, January 2025, v1.1 April 2025. ILPA. https://ilpa.org/wp-content/uploads/2025/04/ILPA-Performance-Template-Suggested-Guidance-Granular-Methodology-v1.1.pdf and https://ilpa.org/wp-content/uploads/2025/04/ILPA-Performance-Template-Suggested-Guidance-Gross-Up-Methodology-v1.1.pdf
- S3. ILPA Capital Call and Distribution Template (v. 2.0), Suggested Guidance and Definitions, September 2025. ILPA. https://ilpa.org/wp-content/uploads/2025/09/ILPA-Suggested-Guidance-2025-Final.pdf and https://ilpa.org/wp-content/uploads/2025/09/Capital-Call-Template-Definitions.pdf
- S4. "ILPA Updates Capital Call and Distribution Template: Implications for GPs and LPs". Katten, 2025. https://katten.com/insights/advisories/ilpa-updates-capital-call-distribution-template-implications-for-gps-and-lps
- S5. "ILPA Releases New Capital Call and Distribution Template, Effective Q1 2027". Gen II Fund Services, 2025. https://gen2fund.com/news/ilpa-releases-new-capital-call-and-distribution-template-effective-q1-2027/
- S6. Combined Overview of ILPA Templates, September 2025. ILPA. https://ilpa.org/wp-content/uploads/2025/09/Combined-Overview-ILPA-Templates.pdf
- S7. "Enhancing Transparency Around Subscription Lines of Credit", June 2020, and "Subscription Lines of Credit and Alignment of Interests", June 2017. ILPA. https://ilpa.org/wp-content/uploads/2020/06/ILPA-Guidance-on-Disclosures-Related-to-Subscription-Lines-of-Credit_2020_FINAL.pdf . Summary: Reed Smith, https://www.reedsmith.com/en/perspectives/2020/06/ilpa-guidance-on-subscription-line-transparency
- S8. "NAV-Based Facilities: Guidance for Limited Partners and General Partners", July 2024. ILPA. https://ilpa.org/wp-content/uploads/2024/07/ILPA-Guidance-on-NAV-Facilities-2024.pdf
- S9. "ILPA Guidance on NAV Facilities", Proskauer, 2024, https://www.proskauer.com/alert/ilpa-guidance-on-nav-facilities ; "ILPA Issues Guidance on Net Asset Value Based Credit Facilities", Morgan Lewis, September 2024, https://www.morganlewis.com/pubs/2024/09/ilpa-issues-guidance-on-net-asset-value-based-credit-facilities
- S35. Investor Reporting Guidelines. Invest Europe, 2018 edition and a file dated April 2024. https://www.investeurope.eu/media/3ydbhksh/investor-reporting-guidelines-pdf_240403.pdf
- S45. Portfolio reporting manual for senior private credit funds under an EU investment programme. European Investment Fund. https://www.eif.org/attachments/ieu-private-credit-ddf-eif-portfolio-reporting-manual.pdf (existence only)

Valuation and accounting
- S10. International Private Equity and Venture Capital Valuation Guidelines, December 2022. IPEV Board. https://www.privateequityvaluation.com/Portals/0/Documents/Guidelines/IPEV%20Valuation%20Guidelines%20-%20December%202022.pdf
- S11. International Private Equity and Venture Capital Valuation Guidelines, December 2025. IPEV Board. https://www.privateequityvaluation.com/Portals/0/Documents/Guidelines/2025%20IPEV%20Valuation%20Guidelines.pdf
- S12. Commentary on the 2025 edition: KPMG, January 2026, https://kpmg.com/dp/en/insights/2026/01/ipev-2025.html ; Lincoln International, https://www.lincolninternational.com/perspectives/articles/qa-update-to-international-private-equity-and-venture-capital-valuation-guidelines-ipev/
- S13. Roadmap: Fair Value Measurements and Disclosures, section 2.2 Practicability Exceptions (excerpt of ASC 820-10-35-59 to 35-62). Deloitte. https://dart.deloitte.com/USDART/home/codification/broad-transactions/asc820-10/roadmap-fair-value-measurements-disclosures/chapter-2-scope/2-2-practicability-exceptions
- S14. Financial reporting developments: Fair value measurement, September 2026 update. EY. https://www.ey.com/content/dam/ey-unified-site/ey-com/en-us/technical/accountinglink/documents/ey-frdbb1462-09-28-2026.pdf
- S15. Statement on Fair Value Measurement and Disclosure Considerations for Private Assets, SEC staff, late September 2026. https://www.sec.gov/newsroom/speeches-statements/hohl-daley-statement-fair-value-measurement-disclosure-considerations-private-assets-092806 . Summaries: Mayer Brown, October 2026, https://www.mayerbrown.com/en/insights/publications/2026/10/sec-staff-statement-on-fair-value-measurement-and-disclosure-considerations-for-private-assets ; KPMG, https://kpmg.com/us/en/frv/reference-library/2026/fair-value-disclosure-considerations-private-assets.html
- S40. "Private credit valuation perspective". Deloitte. https://www.deloitte.com/us/en/industries/financial-services/articles/private-credit-valuation-perspective.html
- S36. "Volatility Laundering: Public Pension Funds and the Impact of NAV Adjustments". CFA Institute Enterprising Investor, 30 January 2025. https://blogs.cfainstitute.org/investor/2025/01/30/volatility-laundering-public-pension-funds-and-the-impact-of-nav-adjustments/ (reported NAVs lag by a quarter or more)

Performance
- S16. GIPS Standards for Firms 2020 and GIPS Standards for Asset Owners 2020. CFA Institute. https://www.gipsstandards.org/wp-content/uploads/2021/03/2020_gips_standards_firms.pdf and https://www.gipsstandards.org/wp-content/uploads/2021/02/2020_gips_standards_asset_owners.pdf
- S17. SEC Marketing Rule staff FAQs of 19 March 2025, as summarised by Gibson Dunn, https://www.gibsondunn.com/new-sec-guidance-eases-requirements-for-presentation-of-gross-performance-by-advisers , and Greenberg Traurig, https://www.gtlaw.com/en/insights/2025/3/secs-marketing-rule-updates-may-provide-relief-for-investment-managers
- S47. Glossary, Investor Reporting Guidelines. Invest Europe. https://www.investeurope.eu/investor-reporting-guidelines/glossary/ ; with a vendor explainer on recycling, https://altstreet.investments/reference/mechanics/recycling-provision (secondary)
- S39. "Private Credit's Evolution and Role in a Diversified Portfolio". HPS Investment Partners. https://www.hpspartners.com/insights-and-news/private-credits-evolution-and-role-in-a-diversified-portfolio (yield quoting conventions); general glossaries returned by the same search are secondary

Regulation of fund leverage
- S18. "Countdown to the loan origination regime in AIFMD II", Macfarlanes, https://www.macfarlanes.com/insights/102mo5u/countdown-to-the-loan-origination-regime-in-aifmd-ii ; "AIFMD II: practical impact for credit funds", Ropes and Gray, https://www.ropesgray.com/en/insights/viewpoints/102mof5/aifmd-ii-practical-impact-for-credit-funds
- S19. 15 U.S.C. 80a-60 (Investment Company Act section 61), Cornell Legal Information Institute, https://www.law.cornell.edu/uscode/text/15/80a-60 ; "Three Things to Know About BDCs", Sidley, April 2018, https://www.sidley.com/en/insights/newsupdates/2018/04/three-things-to-know-about-bdcs
- S44. "Private Credit: Characteristics and Risks", FEDS Notes, Federal Reserve Board, 23 February 2024. https://www.federalreserve.gov/econres/notes/feds-notes/private-credit-characteristics-and-risks-20240223.html

Definitions
- S20. Review of non-accrual policies across listed lending funds, Octus, address as returned by the search: https://octus.com/?p=46634 ; an example policy note in a public filing, SEC EDGAR, https://www.sec.gov/Archives/edgar/data/1782524/000110465924005208/R52.htm
- S21. "Whose Default Is It? Default Disparities Across Private and Public Credit". Golub Capital education, November 2025. https://education.golubcapital.com/resource/whose-default-is-it-default-disparities-across-private-and-public-credit/
- S22. "The state of private credit benchmark report", Q1 and Q2 2026 editions (metric definitions). Heron Finance. https://heronfinance.com/blog/the-state-of-private-credit-benchmark-report-q1-2026/
- S23. "Inside Private Credit: Understanding Payment-in-Kind", PGIM, https://www.pgim.com/hk/en/intermediary/insights/thought-leadership/alternatives/int/understanding-payment-in-kind ; "Painting a PIKture", iCapital, https://icapital.com/insights/private-credit/painting-a-pikture-the-benefits-and-risks-of-pik-in-private-credit/
- S24. Public filings of listed lending funds on SEC EDGAR (yield definitions at cost and at fair value, non-accruals on both bases, portfolio statistics, risk ratings), for example https://www.sec.gov/Archives/edgar/data/0001544206/000119312517176643/d252051dn2.htm and https://www.sec.gov/Archives/edgar/data/1782524/000110465924005208/none-20240116xn2a.htm
- S25. Cliffwater Direct Lending Index definitions and report on US direct lending. Cliffwater. https://cliffwater.com/DefinitionsCDLI and https://cliffwater.com/files/cdli/docs/Cliffwater_Report_on_US_DirectLending.pdf
- S38. "In Direct Lending, Cash Flow (Coverage) is King". Jefferies. https://www.jefferies.com/insights/boardroom-intelligence/in-direct-lending-cash-flow-coverage-is-king/
- S46. "Box A: Global Recovery Rates on Corporate Defaults", Financial Stability Review, Reserve Bank of Australia, March 2010. https://www.rba.gov.au/publications/fsr/2010/mar/box-a.html (recoveries with and without distressed exchanges)

Monitoring practice, risk and regulators
- S26. Report on Vulnerabilities in Private Credit, Financial Stability Board, 6 May 2026. https://www.fsb.org/uploads/P060526.pdf . Summary: A and O Shearman, https://finreg.aoshearman.com/fsb-report-on-vulnerabilities-in-private-credit
- S27. Global Financial Stability Report, April 2024, chapter 2 "The Rise and Risks of Private Credit", and the companion blog of 8 April 2024. IMF. https://www.imf.org/en/Publications/GFSR/Issues/2024/04/16/Global-Financial-Stability-Report-April-2024
- S28. "Private market valuation practices", multi-firm review, 5 March 2025. Financial Conduct Authority. https://www.fca.org.uk/publications/multi-firm-reviews/private-market-valuation-practices
- S29. "Private Credit Strategies: An Introduction" (2017), "Private Credit Benchmarks: A User's Guide" (2019), "Private Credit Primer" (May 2024). Cambridge Associates. https://publishedresearch.cambridgeassociates.com/wp-content/uploads/2017/09/Private-Credit-Strategies-An-Introduction.pdf ; https://www.cambridgeassociates.com/insight/private-credit-benchmarks-a-users-guide/ ; https://publishedresearch.cambridgeassociates.com/wp-content/uploads/2024/05/2024-05-Private-Credit-Primer.pdf
- S30. "Why LPs in Private Credit Deserve Clearer Borrower Reporting", 22 October 2025. MSCI. https://www.msci.com/research-and-insights/blog-post/why-lps-in-private-credit-deserve-clearer-borrower-reporting
- S31. "Making Sense of Private Credit". KKR. https://www.kkr.com/alternatives-unlocked/private-credit/making-sense-of-private-credit
- S32. "Private Credit and Direct Lending: Elevated Risk, Limited Spillover". William Blair. https://im.williamblair.com/insights/articles/private-credit-and-direct-lending-elevated-risk-limited-spillover
- S33. "What is look-through reporting and why do LPs increasingly expect it". Alter Domus. https://alterdomus.com/insight/what-is-look-through-reporting-and-why-do-lps-increasingly-expect-it/
- S34. Illustrative Questionnaire for the Due Diligence of Private Credit Managers (2023) and the Private Credit Corporate Lending DDQ (2025). AIMA and the Alternative Credit Council. https://acc.aima.org/compass/ddqs/private-credit-corporate-lending/individual-modules.html and https://www.aima.org/article/new-private-credit-corporate-lending-ddq.html
- S37. "Business Email Compromise for Private Equity Firm" (case study), FTI Consulting, https://www.fticonsulting.com/insights/case-studies/business-email-compromise-private-equity-firm ; "Wall Street targeted by new capital call investment email scammers", Tripwire, https://www.tripwire.com/state-of-security/wall-street-targeted-by-new-capital-call-investment-email-scammers
- S41. White paper on asset-backed finance, Monroe Capital, January 2026, https://monroecap.com/wp-content/uploads/2026/01/Monroe-White-Paper-Asset-Backed-Finance.pdf ; "Asset-backed finance in private markets", Alter Domus, https://alterdomus.com/insight/asset-backed-finance-in-private-markets/
- S42. "The Private Credit Radar: what it is, what it shows, and what comes next". Sascha Steffen. https://www.sascha-steffen.de/commentary/the-private-credit-radar/
- S43. 2026 Private Debt Fund Survey (Luxembourg). KPMG with the fund industry association. https://assets.kpmg.com/content/dam/kpmgsites/lu/pdf/2026/2026-private-debt-fund-survey-secured.pdf.coredownload.inline.pdf (loan-level data and consistent valuation named as essentials)

## Unconfirmed, in one place

- The exact line and transaction type names of the three ILPA templates (files not opened).
- The effective date of the ILPA capital call template (2026 against Q1 2027).
- The effective date and the extent of change in the IPEV 2025 edition (secondary sources only, and they differ on how much changed for debt).
- The wording of ASC 820-10-35-60 on adjusting a NAV not at the measurement date, and any AICPA text on the mechanics.
- Whether any ILPA or trade body template for credit portfolio statistics exists (none found; absence is not proof).
- The contents of the European credit fund reporting manual (S45) and of the AIMA questionnaire modules (S34).
- A sourced definition of weighted average spread, and of recovery at workout against recovery at trading price.
- Any consultant's written checklist for quarterly monitoring of a credit fund from the limited partner's side (searched for, not found; Topic 1 rests on manager, data-provider and regulator sources plus public filings).
- Figures after mid-2026 quoted by search summaries (default rates, PIK shares) were deliberately left out: the summaries disagreed with each other.
