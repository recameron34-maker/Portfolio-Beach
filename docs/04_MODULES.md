# 04: Modules, Requirements and Acceptance Criteria

Each module lists: **Purpose**, **Features**, **Prototype scope** (what runs on synthetic data and mock adapters), **Depends on**, and **Acceptance criteria** (AC). AC must be provable by automated tests on synthetic data unless marked *(post-merge)*.

Global rules in `CLAUDE.md` apply to every module. Workflow states are defined in `docs/18`, calculations in `docs/08`, test expectations in `docs/12`, engineering conventions in `docs/17`.

---

## M1. Data Foundation
**Purpose:** one trusted, linked, secured data layer.
**Features**
- Core entities from `docs/03`: sponsor, sponsor fund, portfolio company, vehicle, investment, client, commitment (vehicle to sponsor fund), LP commitment (client to vehicle), contact.
- Linking services: portfolio company to sponsor fund; commitment to sponsor fund, with dedup when two vehicles or clients hold the same fund (one canonical fund, many commitments).
- Client look-through: every vehicle position allocated to clients by `lp_commitment.ownership_pct`; ownership percentages per vehicle must sum to 100% after the final close or the vehicle shows a data exception.
- Alias table and **match guards** (pairs of similar names that must never auto-match).
- Taxonomy master (sector, strategy, geography, deal type, doc type) owned by the firm; outside sources are mapped to it and never override it.
- Data Health page: orphans, unresolved names, stale records, open exceptions.
- Data Dictionary page that renders `config/definitions.json`.
**Prototype scope:** fully built on synthetic data.
**Depends on:** none.
**AC**
- Every active investment resolves Investment > Vehicle > Sponsor Fund > Sponsor; orphan count is 0 on the seed data or each orphan has an exception row.
- Client look-through totals equal the vehicle totals for every vehicle whose ownership sums to 100% (test).
- A near-miss name pair from the match-guard config is never linked automatically (test).
- Each role reads exactly what its matrix allows: positive and negative tests per role (`docs/12`).

## M2. Data Intake, Validation and Integration
**Purpose:** remove rekeying; nothing reaches production unvalidated.
**Features**
- `accounting-import`: generic CSV/XLSX export from the accounting system goes to staging, diff vs. current, approval, then upsert.
- `accounting-export`: approved data goes to an upload file in a configurable column layout (`config/accounting_layout.json`).
- `ops-drop-import`: operations workbooks parsed by **template signature** (sheet names + header hash); unknown templates are rejected with a clear message.
- `weekly-report-intake`: weekly values go to valuation staging with prior value, variance %, threshold flag and reviewer decision.
- `lookthrough-reconcile`: outside exposure data compared to the taxonomy and approved values; differences become Data Exceptions with an optional external ticket number.
- `securities-intake` (decision 0035; specified ahead of its code, `docs/handoff/spec-security-terms.md`): the securities held in a company and their terms enter through three sources of `stg.intake_file`, each landing as staged rows that a second person approves before anything is promoted. `securities_form` is a form on the position's Securities tab (M9), `securities_template` one fixed workbook of five sheets whose layout lives in `config/securities_template.json` (read by fixed rules; an unknown sheet or column refuses the file whole), and `securities_reading` an AI reading of a term document that runs on synthetic documents only, behind a switch that is off. The approver is never the person who submitted the entry or anyone who corrected the row (SEC-5.6).
- `packages/validation`: a rule library (target 100+ rules) in these categories: required fields, types and units, ranges, period continuity, quarter-over-quarter and YoY bounds, totals that tie, duplicates, cross-entity consistency, stale data.
**Prototype scope:** file drops use the local folder adapter.
**Depends on:** M1.
**AC**
- Re-running any intake with the same file creates no duplicates (idempotent by content hash + natural key).
- Nothing is written to production tables before approval (test asserts zero production rows after intake).
- Every promoted value has lineage to file, sheet/row or page.
- Each validation rule has a passing and a failing test case.

## M3. Document Hub and AI Tagging
**Purpose:** find any document in seconds and feed extraction.
**Features**
- Document index over the document adapter (SharePoint in production) with metadata: sponsor, fund, company, period, doc type, confidentiality, hash, received date.
- AI classifier assigns metadata with a confidence score; below the threshold (`classifierConfidenceThreshold`) it goes to a review queue.
- Doc types (config): quarterly financials, quarterly letter, capital call, distribution notice, capital account statement, K-1, audited financials, CIM, management presentation, LPA, side letter, subscription docs, closing set, valuation support, AGM materials, other.
- Expected Document tracker per investment and period with aging and "missing" alerts.
- A capital account statement is one of two kinds, and the kind is its link (decision 0023): linked to a position it is our capital account for that one co-investment or continuation vehicle, or, when the position is a fund commitment's, our account in that fund (decision 0027); linked to no position it is our account in a fund we committed to. The tracker expects a statement per fund position, and one fund-level statement per committed fund that has a pooled commitment with no position; only a statement linked to no position fills a fund's row (`docs/18` section 6). A statement that names a position which does not link to exactly one, or whose reference and company name disagree, goes to the review queue whatever the classifier's confidence (`docs/18` section 6); the reviewer chooses the position or leaves it empty for a fund statement.
- Full-text and semantic search, filtered by permissions. The full-text search finds every word by how it begins, in any order; one with no word in it finds nothing.
- Adding a document by hand, with what it is and what it belongs to, and opening it again; one field that chooses a document by its title wherever a record needs one (decision 0041, D20).
- A statement, a notice or a report added with the team's own files is kept as the document it is, filed for what its figures are about and behind the same wall, and every figure names that document and its page (decision 0041, D10).
- Duplicate detection by content hash.
**Prototype scope:** local folder adapter; synthetic PDFs from `tools/synthetic`.
**Depends on:** M1.
**AC**
- Classifier precision at least 95% on the labeled synthetic eval set for quarterly financials, capital calls and distribution notices before auto-tagging is enabled.
- No document is processed for extraction without an index row.
- A user cannot find, via search, a document attached to a record they cannot see (test).
- Adding a file that is already on record adds nothing, and says nothing about a document the person may not open (test).

## M4. AI Extraction Engine
**Purpose:** turn sponsor reports into reviewed data with citations.
**Features**
- Pipeline: document event, document worker (text, tables, page images), typed extraction call, deterministic validation, staging, review UI, approval, production.
- Schemas per doc type (Zod + Pydantic mirrors). Every number carries `value`, `unit`, `page`, `quote` (150 characters max) and `confidence`.
- Review-by-exception UI: page image beside fields, flagged fields first, accept / edit / reject, bulk-accept clean items.
- Batch runs with a status board (Received, Extracted, In review, Approved, Exported), concurrency limits, retries and cost logging.
- Variants: co-invest quarterly financials; primary fund reports and capital account statements; CIM / pitchbook to a draft Pipeline Opportunity.
- Capital account statements (decision 0023; schema `capital_account_statement`, prompt `capital_account_extraction`): eleven lines, the period end, the four commitment lines of a fund statement, the five balance lines of our account (beginning balance, contributions and distributions in the period, net gain or loss, ending balance) and our share of the vehicle when the lines are the whole vehicle's. No field has a target and no narrative is written, so a statement is extracted and reviewed like a report and its approval writes nothing to the quarterly record. The review page says how the approved lines will be read: our account for the position the document is linked to, or our account in a fund when it is linked to none. A balance of a whole vehicle with no share of ours, or of a statement not in US dollars, is answered null: nothing is assumed and nothing is converted.
- Commentary drafts from **approved** numbers only (`docs/07`).
**Prototype scope:** mock AI client returns fixture outputs; an optional real model on synthetic PDFs only.
**Depends on:** M2, M3.
**AC**
- Golden synthetic set: numeric field accuracy at least 98%, **0 unit errors, 0 values without a citation, 0 hallucinated values**.
- Schema-invalid model output is never written; it is retried once, then flagged.
- Injection test documents (instructions hidden in text) cause no behavior change (test).

## M5. Pipeline and Deal Management
**Purpose:** front-office record from first look to close.
**Features**
- Pipeline board and grid by stage (Sourced, Screening, Prescreen, Diligence, IC, Approved, Closing, Closed, Passed); stage history.
- Required pass reason code + note; searchable pass history (the pass log: deal or company name, sponsor, reason code and the day of the pass, decision 0033).
- Allocation tracking: requested vs. received by vehicle and client.
- Fund-fit flag when the sponsor has no fund commitment from the firm: on the board's cards, with the other fit measures config gives a floor (`docs/08` section 8, decision 0033), a draft measure.
- A fund commitment deal (decision 0027): a deal of type "Fund commitment" names the fund we would commit to (whatever the fund's strategy; it can wait until the fund is on record, and the closing opens only once it is named) and asks for no company; a company name on such a deal is display text only. It closes into one pooled commitment per vehicle, each with its position (`docs/18` section 4), and the deal page shows from Approved on whether it can close.
- Deal Workspace with tabs per `docs/06`; one shared Reporting Period selector.
- Contact pickers limited to the deal's own sponsor contacts.
- Diagnostic views available only to admins on an admin route.
- AI summary and suggested next steps at the top of each deal (labeled AI draft).
- Portfolio fit on each opportunity (asked by the owner, decision 0018): seven draft measures from 0 to 100, worked out from recorded figures by the rules of `docs/08` section 8, drawn as a radar chart with the figure and the rule behind each score beside it. A measure with no recorded input has no score.
**Prototype scope:** fully built.
**Depends on:** M1.
**AC**
- A deal moves Sourced to Closed with data captured once and converted, on close, into an Investment for each vehicle that took part (decision 0041, D19); the deal page lists them with whether their payment and first value are on record.
- Moving to Passed without a reason code fails (API test).
- Contact picker never returns another sponsor's contacts (test).
- Every fit score equals its rule over the figures the API returns with it, and those figures equal what the Exposure tab and the sponsor page report (API test); a measure with a missing input is answered with no score and a reason, never a zero.

## M6. Relationship Intelligence
**Purpose:** relationship history that builds itself.
**Features**
- Capture from mail and calendar adapters: match participants to contacts by email, log Interactions, update counters, add an AI summary following the discretion rules in `docs/07`.
- Outlook add-in "Log to Portfolio Beach" for manual capture *(post-merge for real mailboxes)*.
- Relationship score (nightly, explainable): recency, frequency, reciprocity, breadth across team, seniority weights in config.
- Warm paths, cooling-contact alerts (interaction below the contact's normal pattern), Sponsor 360 page.
- Opt-in per user; users can view and remove their captured items.
**Prototype scope:** synthetic mailbox fixtures.
**Depends on:** M1.
**AC**
- No raw email body is persisted anywhere (schema test + log scan test).
- Same message processed twice creates one Interaction.
- Score components are shown and sum to the displayed score.

## M7. Diligence and IC Workflow
**Purpose:** diligence inside the deal, with gates.
**Features**
- Templates by deal type (co-invest, CV single-asset, CV multi-asset, fund commitment) create tasks on entering Diligence. A fund commitment deal takes the template for its deal type and the strategy of its fund when config has one (a commitment to a credit fund has its own tasks), then the one for its deal type, then the default (`config/diligence_templates.json`, decision 0027).
- Tasks: owner, due date, status, evidence link, comments, reminders, required-for-IC flag.
- IC gate: cannot enter IC with open required tasks; an Approver can override with a reason (audited).
- Generators: prescreen deck (one pass from the record), IC memo sections, DDQ answers from an approved answer library, all labeled AI draft.
- IC Decision record; conditions become tasks: each condition of an approval is an open diligence task of the deal lead, made once only (decision 0033).
- Background check requests (M23) appear as diligence tasks.
**Prototype scope:** fully built; generators use the mock AI client.
**Depends on:** M5.
**AC**
- The IC gate is enforced server side (API test bypassing the UI fails).

## M8. Closing Workflow
**Purpose:** controlled handoff from deal team to operations.
**Features**
- Closing record: close date (single source for every report), commitment by vehicle, securities, ownership %, documents.
- Required-document checklist (signed docs, cap table, funds flow, wire confirmation, consents).
- The securities line of the closing record is a summary. From close, what the position holds is recorded class by class, with every right, on the position's Securities tab (M9, decision 0035, `docs/08` section 15). The checklist's cap table item shows whether a Current capitalization table exists, as information; closing is not gated on it.
- Operations confirmation; change of close date after confirmation needs a reason and re-confirmation. A confirmed closing is frozen: allocation lines and checklist items change only after operations reopen it with a reason (audited), and it must be confirmed again. Once the position exists, the close date changes only through a deal change request (M11).
- Monthly new-deal confirmation sent to deal teams for approval.
- Legal terms and allocation capture (M22).
**Prototype scope:** fully built; approvals in-app (Teams cards post-merge).
**Depends on:** M5, M19 (consents), M22.
**AC**
- Cannot complete closing with a required document missing.
- Every report reads the close date from the closing record only (test asserts no other close-date column exists).

## M9. Portfolio Monitoring
**Purpose:** the quarterly view of the whole portfolio.
**Features**
- Monitoring board: investment x quarter status with aging, fed by Expected Documents and extraction status. The run shown for a position is the latest run of a schema that writes to the quarterly record (the report's), never a run over a capital account statement of the position.
- Metrics from `packages/calc` (`docs/08`): MOIC, IRR, TVPI, DPI, RVPI, entry vs. current EV/EBITDA, net debt/EBITDA, margin, YoY (exact fiscal quarter), growth since entry, holding period.
- Watchlist rules in config (leverage, EBITDA decline, markdown, covenant flags, late figures and values); alerts to the deal team. Two rules read the record itself: more cash received since the last Locked valuation than it can hold ("No value left"), and a first Locked valuation above zero with no payment on record up to it ("Payments missing") (decision 0042).
- Late is judged by the quarter that is due (decision 0041 D15): a quarter's figures and its value are expected a set number of days after it ends (`watchlist.missingFinancialsDays`, `watchlist.missingValuationDays`), and a position is flagged "Quarterly figures late" or "Stale valuation" when its newest approved quarter, or its newest Locked valuation, is for an older quarter than the one that is due. A value is owed from the first quarter end a position is held on, figures from its first full quarter, and a fund commitment owes a value only. An investment date that nobody stated excuses no quarter, and a quarter with commentary and no figure is not figures. Every other limit is judged by the newest quarter that gives the figures it needs, and its flag names that quarter, so a newer quarter that leaves a figure out clears nothing. A position that has given no quarter since entry raises no flag, and is named apart and never counted as clear. The list says how many positions were checked, against which limits and for which quarter, so an empty list reads as a clean book only when it is one.
- Realization outlook (next 18 months, partial or full) changes **only** by explicit edit, audited.
- Fund commitment monitoring (primary and credit funds, decision 0027): a pooled commitment carries its mark as a position, so our NAV in a fund is a Locked valuation like any other, suggested from the capital account statement linked to that position and approved by two people (M10). Our own figures per commitment (committed, called, distributed by character, recallable, unfunded, DPI, RVPI, TVPI, IRR and an income yield) come from our approved cash flows, or from the totals a statement gives where payments are missing from them, and from that mark (`docs/08` sections 13 and 18). What the manager reports for the fund is a second record, kept by quarter as reported (`mon.fund_report`) and never merged with ours.
- Credit fund monitoring (asked by the owner, decision 0027): the manager's quarterly report is read by the extraction engine into staging, reviewed and approved by a person, and kept by quarter. Fund figures: NAV, commitments, paid in, distributed, net and gross IRR, net TVPI and DPI with whose account they are for and how recalled amounts are counted, the distribution yield, fund-level leverage with its basis, and the facilities with limit and drawn. Portfolio figures, each with its basis and the manager's own definition where it gives one: loan, borrower and amendment counts; largest exposure, top ten, first lien and floating rate shares; weighted average spread and yield (at cost and at fair value); loan to value; non-accruals at cost and at fair value; default, realised loss and recovery rates; the watch list share; the PIK share of income; borrower leverage and interest coverage. Breakdowns as the manager labels them: seniority, sector, geography, maturity profile, largest exposures and risk ratings. A figure the manager did not give is missing, never worked out from other figures. Alerts on the one watchlist, with every limit in config by credit strategy (`docs/18` section 15 and decision 0027): non-accruals high or rising, the PIK share high or rising, leverage near the fund's borrowing limit, concentration, loss rate, watch list share, coverage, loan to value, bunched maturities, a changed definition, a restated quarter, and an investment period ending with much still unfunded. A figure is judged only on the basis its limit names, and the page says which rules could not be judged and why.
- Direct loans, monitoring: credit terms (facility, coupon split cash / PIK, floor, spread, OID, maturity, amortization, call protection, covenants); per period par, cost, fair value, accrued and PIK, cash interest received, principal repaid; current yield, yield to maturity, interest coverage, leverage through the tranche, LTV, DSCR (`docs/08` section 10); covenant and payment status; maturity ladder across the credit vehicle.
- Direct loans, watchlist rules in config: coverage below covenant level, PIK toggle or deferred interest, LTV above threshold, maturity inside 12 months, payment status not current.
- Entry snapshot pinned by flag, never inferred from the earliest date.
- Securities held in a company, and their rights (asked by the owner, decision 0035; specified ahead of its code and built group by group, `docs/handoff/spec-security-terms.md`): for a co-investment or a continuation vehicle, a Securities tab on the position (between Closing and Valuations) shows each class the position holds in its company (common, preferred, loan notes, convertible notes, SAFEs, warrants, options, profits interests), our shares (direct or by look-through), the three cost figures (the price paid per share on each purchase, the average cost per share held and the class's original issue price), and the terms: the liquidation preference (multiple, base, rank, participation and its cap), dividends and PIK (rate, form, compounding, accreting or paid in shares), the conversion price or ratio (such as 2:1) with each anti-dilution adjustment, and every other right itemized in plain words with its page. A class page shows every term and the version history; a capital structure page shows the company's stack as recorded through the position, what each class and our holding would receive at a company value (`docs/08` rules 15.7 and 15.8), and where that agrees with the Locked mark (rule 15.9). Records are entered through staging and approved by a second person (M2), walled by the position they were entered through, and nothing computed is stored. A fund commitment or a private credit position has no securities records.
- Performance against the sponsor's underwritten base case (asked by the owner, decision 0022): the deal team records the base case of a position (for equity and continuation vehicles the plan for twelve-month revenue, EBITDA and net debt at each date, the exit multiple and the underwritten gross MOIC and IRR; for private credit the underwritten yield, loss rate, MOIC and IRR) and a second person confirms it. The Performance tab of the deal then shows the current quarter against plan at the same date, the share of the planned value creation earned, and gross MOIC and IRR against underwriting, each ahead of, on or behind plan by the rules of `docs/08` section 11 and the tolerances in config (`underwriting`). A revision is a new version: dated as the case it corrects it replaces it, dated later it is a re-underwriting and both stay; the entry case is the one compared unless the reader picks another.
**Prototype scope:** fully built.
**Depends on:** M1, M4.
**AC**
- Latest-period selection ignores forward-dated snapshots without approved data (test).
- Prior Year shows the missing placeholder when the exact quarter is absent (test).
- "Monitoring status for a quarter" export lists every active investment with its status.
- The quarter that is due is right on every day of a year, leap years included; a book whose newest quarter is that one has no late flag until the day the next quarter is due, and one on every position that owes it from that day on (test).
- No page says that nothing needs attention while a position that owes figures has none on record: it is named and counted apart, and Data health counts the same positions (API and page tests).
- A credit position with EBITDA at or below zero shows the missing placeholder for coverage and leverage, never a number (test).
- Every figure of the base case comparison equals its rule in `docs/08` section 11 over the figures the API returns with it, and the actual side equals what the value creation card and the position summary report for the same date (API test).
- A plan figure between two plan dates is a straight line by days and is flagged as such; a quarter before the plan starts, after it ends, or beside a plan date with no figure shows the missing placeholder with its reason, never the nearest plan figure and never a zero (calculation and API tests).
- The person who last changed the figures of a base case cannot confirm it: the database, the state machine and the API each refuse (tests). Only a confirmed case is compared; a draft alone shows no comparison.
- A version dated as a confirmed case supersedes it and a later-dated version leaves it in place; superseded and withdrawn cases never change again, and every forbidden transition is refused (workflow tests).
- A base case on a walled position is invisible outside the wall (404, RLS test); a primary fund has no base case and a create is refused (API test).
- A loan marked below par reads behind plan on its IRR, and its yield to maturity carries no status (API test).
- Securities (decision 0035; each proven by the slice that builds it): every figure of the Securities tab and the capital structure page equals its rule in `docs/08` section 15 over the records the API returns with it, and shows the missing placeholder with its reason when a term, a complete table or a Locked mark is absent, never a guess (calculation and API tests). A reader outside a position's wall reads none of its securities records and gets 404, a viewer, investor relations and a platform admin read none, and no page or route totals our holdings across positions in one company (RLS and API tests). The person who submitted an entry, or corrected its row, cannot approve it, and a Current record changes only by a new version or a withdrawal with a reason (workflow tests).

## M10. Valuation Workflow
**Purpose:** one controlled valuation per investment per period.
**Features**
- Valuation versions with the state machine in `docs/18` (Draft, Ops Prepared, Deal Team Approved, Locked, Reopened).
- Lock hash over inputs and value; any change after Locked creates a new version, reopens and alerts.
- Batch approval screen with filters and variance vs. prior.
- Reporting gate: reports read only Locked valuations.
- Open deal change requests (M11) shown on the valuation screen.
- Valuation suggestions (asked by the owner, decision 0023): when a person approves the figures read from a capital account statement or a sponsor's quarterly report, the platform works out the mark they imply for the position and quarter, shows each input with its source, and sets it beside the mark on record. The sources are tried in a configured order (`valuationSuggestions.sourceOrder`): a position-level statement's ending balance, then the last Locked mark scaled by the change in the sponsor's equity value, then the same with the earlier multiple held (`docs/08` section 12). The first with a value is the suggestion and the others sit beside it as cross-checks, never blended. Operations opens a draft valuation from it, puts its value and method on the Draft already open for the quarter, or dismisses it with a reason (`docs/18` section 14); the deal team, approvers and auditors read; nobody else is sent a request. A suggestion never writes a mark: the Draft goes through the workflow above, and whoever approved a run behind the suggestion, or typed one of its figures, can take neither approval of that valuation, nor of the version a reopen starts from it. Pages: the Suggestions tab with the workings and the decisions, a Suggested column on the board's Missing marks card, a panel on the deal's Valuations tab, a line on the version screen and what the approval did on the extraction run page. A statement linked to a fund commitment's position raises a suggestion as any position-level statement does (rule 12.1, decision 0027). A statement linked to no position (our account in a fund whose commitment has no position), a direct loan and a position not held in US dollars raise none.
**Prototype scope:** fully built. A pooled commitment carries its mark as a position (decision 0027, which answers question 1 of decision 0023), so a statement linked to that position suggests its mark; a statement linked to no position still raises none.
**Depends on:** M9; valuation suggestions also on M3 and M4.
**AC**
- A Locked valuation cannot be updated in place: database constraint + API test.
- Preparer cannot be final approver (segregation of duties test).
- Every figure of a suggestion equals its rule in `docs/08` section 12 over the inputs returned with it; a missing input gives a reason and no value, never a zero and never another quarter's figure (calculation and API tests).
- At most one suggestion is Open for a position and quarter: a statement approved while a report-based one is Open replaces it, a report approved after a statement changes only the cross-check, and two approvals at once end with one (database constraint + API test).
- A capital account statement linked to a fund commitment's position raises a suggestion by rule 12.1 (API test). No suggestion is raised for a statement linked to no position, a direct loan, a position not in US dollars or not held at the period end, a quarter with a Locked mark for it or a later one, or a value already dismissed or already on a valuation (API tests, each with its sentence on the run page).
- Accepting a suggestion opens a Draft and nothing else; the Draft carries the suggestion's keys, which an edit cannot change or drop and which the lock hash covers (API test). A suggestion whose figures moved is replaced or closed at accept and the command is refused (API test).
- Every person who approved a run behind an accepted suggestion, or typed one of its figures, is refused both approvals of that valuation (workflow and API tests).
- A walled position's statement, run and suggestion are invisible outside the wall (404, RLS test); a viewer, investor relations and a platform admin read no suggestion (RLS and page tests).
- Approving a capital account statement changes nothing on the quarterly record, its lineage included (API test).

## M11. Deal Change Requests
**Features:** one form (add-on, new security, distribution treatment, recap, partial exit, other); routing to operations; status until applied; quarter-end list of unapplied changes. A request of type new security, recapitalization, ownership change or structure change links to the staged securities entries it caused (each staged row carries the request's id in `payload.link.changeRequestId`, checked to be a request of the same position and of one of those four types), and its page lists them (decision 0035, specified ahead of its code); applying a request stays as it is, and `mon.deal_change_request` gains no column.
**Depends on:** M9. **AC:** every request has an owner and an applied-in-period value before quarter close, or appears on the exceptions list.

## M12. Weekly Report and Live Dashboard
**Features:** generated weekly report (PDF + XLSX) from approved data: pipeline, schedule of investments by vehicle (the credit vehicle shows commitments, called, unfunded and NAV: not built, by the owner's direction of 2026-12-09; a direct loan shows par, fair value, yield and maturity: not built, by the owner's direction of 2026-12-09), valuations, cash activity, subline section (not built: no table, and new figures need staging first), movers; portfolio analysis page (sector, vintage, sponsor, average check size, deal type, concentration); snapshot archive of every issued report.
**Depends on:** M9, M10, M16. **AC:** every figure ties to the data snapshot at issue time (automated tie-out).
**Prototype scope (decision 0031, D29):** the weekly report's page is built, and so is issuing it and the archive. Operations issue the report of a date as its issuer reads it (`docs/18` section 23): the content is built by the one function that builds the page, stored with its SHA-256 in `rpt.weekly_issue`, named by its as-of date and its issue time, audited, and never changed. An issue lists every position it names, held or not, and every commitment a notice in it is read through (a fund commitment, or a client's separate account), and, from content version 2, every deal its pipeline names and every sponsor it lists, so a reader who cannot read one of them gets 404 for the issue and its files and never sees the issue in the list (a position behind a wall on its sponsor is one of them, as on the live page, migration 0044); an issue of content version 2 is read only by the roles that read the pipeline, so a platform admin gets 404 for it; everyone else reads it as it was issued, told how many of the positions they can read on its as-of date it holds, counted for them when they read it, and never how many are on record (decision 0031, D29 as amended, SEC-5.3). An issue is named by no number (the same decision, the version; issue 68): its row keeps the order of its date's issues, counted over every issue of the date, read or not, and an issue made since version 4 of both templates (below) shows it in no answer, page, file name, file cover or audit event. An issue kept before version 4 keeps the number in its files' names and on their covers, since a kept file never changes. By design (the owner's decision of 2026-12-16, in the same decision): the audit trail lists the issue's event to the four roles that read it, as it lists every record's. The page lists the issued reports under the live one and opens each at its own address; the static preview simulates the routes over the issues of the session. An issue keeps two files, an Excel workbook (template `weekly_workbook`) and a PDF (template `weekly_pdf`), both of `config/report_templates.json` and each under the three lock tests of decision 0031, D8: an issue keeps version 4 of both templates, which prints how many positions the issue holds and no count of the positions on record (decision 0031, D29 as amended), and the issue time, to the second in UTC, where version 3 printed the version, and its files are named by the as-of date and the issue time (`weekly-report-2025-07-11-issued-20250711-140509-utc.pdf`). An issue made since migration 0039 and before version 4 kept version 3, an issue of content version 2 made before that migration kept version 2, and an issue of content version 1 kept version 1, each of which still makes its files byte for byte, under the names they were given, from the stored content, the order its row keeps (which those versions print as the version) and the count kept with the issue. Each is made once, in the transaction of the issue, from the stored content, the template and the lock, kept in `rpt.report_file` with its SHA-256, served to whoever reads the issue (404 otherwise) with each download audited, and listed on the issue's page with Download and Look inside as a package's file is: Look inside shows a workbook's sheets and a PDF's pages, read back from the file. The PDF is written by `packages/pdf` on landscape letter pages: a section for each sheet of the workbook, a table's header repeated on each page it runs to, and every figure printed from the stored decimal, rounded half up in decimal arithmetic to the places the workbook's style of the same kind shows (dollars and a multiple to two, a rate as a percentage to two), so one figure reads the same in the PDF, in the workbook and on the page. A name the PDF writer cannot write, or a figure wider than its column, refuses the issue with a 422 whose sentence names the position by its number where the row is about one, the row counted from the first under its table's header, the column and the section, and never the value; nothing is kept, as at the approval of a package (the issue is not yet kept without its PDF: see decision 0031, As built, Group G). A pooled IRR that is not meaningful (cash flows over less than one year, or more than one root) reads in both files the word the page shows (`irr.displayShortPeriodAs`), carried in the content at the issue so the hash covers it, never the placeholder of a missing figure. The tie-out is automated for both files: a test reads every figure back from the kept file and compares it with the issue's content. The report holds the pipeline section and the schedule of investments (decision 0031, As built: S38): the page shows both, an issue of content version 2 stores both, and version 2 of both templates prints them, as versions 3 and 4 do, in the workbook as four sheets after Capital activity (Pipeline, a row per stage and currency of the recorded targets; Live deals; Closed or passed, the closes and passes of the last `reporting.pipelineActivityDays` days; Schedule of investments, a line per position held under its vehicle) and in the PDF as a section for each. Not built: Word and PowerPoint output; the portfolio analysis page beyond Analytics; the subline section, because no table holds a subline facility or its activity and new figures need their own staging and approval first (rule 5, decision 0031 D33); and the credit vehicle's block and a direct loan's block, by the owner's direction of 2026-12-09 (decision 0031, D32). A test holds all three out of the issue's content and both files.

## M13. Analytics (Power BI and in-app)
**Features:** reporting schema (views) for Power BI with row-level security matching app roles; five report areas (Portfolio, Pipeline, Sponsor, Vehicle, Client); in-app charts for the same core views so the prototype does not need Power BI.
**Prototype scope:** in-app analytics + reporting views; PBIP project *(post-merge)*.
**Depends on:** M9. **AC:** reporting views return only rows the querying role may see (test).

## M14. Reporting Automation and Report QA
**Purpose:** repeatable client and internal reports without manual rebuilds.
**Features**
- `packages/report-engine`: templates (pptx, docx, xlsx) with bound tokens; "copy last period and update" from approved data. A template is typed data in `config/report_templates.json`, in versions, bound through a closed list of tokens, with a lint that refuses free text (decision 0031, D6). Nothing is copied from last period's file: a file is always made from approved content and a template version, which gives the same result.
- Layout locks: charts keep identical size and position; status markers and versioned visuals never move unless data changes; realization boxes change only through Report Overrides. Built for the realization box (decision 0031, "As built: Group D close, S24 and S25"): it sits on each position row of the summary deck's status slide (version 2), shows the outlook on record at generation or the package's override in force, and the package page's Overrides card sets and withdraws an override with a reason, which shows from the next generation and never in a file.
- Change log stored on the Reporting Package and shown in the UI, **never inside the output file**.
- Client configurations: per-vehicle documents, summary deck, multiple reporting bases per client.
- Mover commentary per `docs/07`.
- Request routing for ad hoc client and DDQ requests with templated drafts.
- **Report QA engine (release gate):** (the rules are specified in `docs/08` section 7 and built as `runReportQa` in `packages/report-engine`) NAV roll-forward per position; QTD tables start from beginning-of-quarter values; prior-report tie-out with recorded explanations; sign sanity; movers recalculated after any correction (commentary against a superseded list is flagged); preliminary vs. final and gross vs. net labeling; per-vehicle data readiness; client-only fields validated separately.
- **Reporting, Packages** (decision 0024): the list of the packages of the clients a reader sees, newest quarter first, with where each stands at the release gate and what its checks said; starting one for a client, a quarter that has ended and a basis (investor relations: one in progress at a time for the three, and a reason for a new version of a Released one); and the package's page: the gate of `docs/18` section 5 as six steps with what happens next, the commands each role may take from the state (generate, regenerate with tie-out explanations, override a failed QA with a reason, submit, approve, release), the checks of the latest run with what each expected and found, the positions, footnotes and client share as stored, the tie-out explanations, the generation runs, and once approved the SHA-256 of the content. No rule code and no identifier is shown; a missing figure is the placeholder with its reason, never zero; the page adds nothing up. The static preview simulates the four routes over the packages started in the session, building the snapshot by the rule the API uses (`snapshotRequestOf`).
**Prototype scope:** the QA engine, the package record, the snapshot builder, the API and the Packages pages are built, and so is Group A of decision 0031, the first file a package becomes: the Excel workbook of an approved gross package. It is made once, at approval, from the approved content (version 5, whose notes keep the code, version and text of the library version each cites, whose lines carry each position's realization as recorded or overridden, and which records the files the package becomes and each approved statistic its files cite) and a versioned template of `config/report_templates.json` that a lint keeps free of free text, under a geometry snapshot, a layout lock and a token-fill snapshot. It is kept with its SHA-256 and served to whoever reads the package, each download audited; a package and its file answer 404 to a reader outside a wall of any position in it, the wall on a position's sponsor included (migration 0044; decision 0031, "Amended: D17"). The package's page lists the file with Download and Look inside, and the static preview opens on a Released package that has one (`docs/14` section 14). Since Group D (S21, S23) the approval also keeps a Word document for each vehicle of the content and one summary deck for the package, made, kept, served and listed the same way; Look inside draws a document's blocks and each slide of the deck. Which files a client's package becomes is config (S25): `config/client_reports.json` lists, by default and by client, the templates of each basis; a generation records each with the version that serves it, the approval makes exactly those files, and before the approval the release gate names them in plain words. A net basis lists none. Since S24 investor relations entitled to the client may override, with a reason, the realization a summary deck prints for a position (none expected, partial, full), while the package is Draft or QA failed; the next generation prints it and QA checks that the line shows it (QA-OVR-01), and whoever set or withdrew an override is refused the QA override and the approval (`docs/18` section 19). An override keeps its package inside the wall of the position it names, also after a generation that no longer holds that position (migration 0044). Not built: the other groups of decision 0031 (the client package's contents, mover commentary, the reporting views; Group E is built, the disclosure library (S27 and S28), approved statistics and the distribution log (S29 and S30, M19), and so are the weekly report's files, Group G), net figures and request routing. A net package shows gross figures under a notice and gets no file: no net rule exists in `docs/08` and the accounting record that would give net figures is not connected (D12). A package holds every position of its client, or it is not generated: since S11 a preparer who reads fewer of the client's positions on the period end than the book holds (a position behind a deal wall they are not on) is refused the generation with a sentence that names nothing and says the package must be prepared by someone who reads every one of them (`docs/18` section 5). A package ties to the last package released to its client on its basis, as the record holds it: a preparer who cannot read that release (it holds a position behind a wall they are outside, which may have left the book since) is refused the generation in the same way, so a package never ties to an older release and never states that none was released (decision 0031, "Amended: S11, the release a package ties to"). Starting a package over one the caller cannot read answers as starting over any other: 409 while it is in progress, a new version with a reason once it is released, never an internal error and never a second package in progress for the same client, quarter and basis (decision 0031, "Amended: starting over a package the caller cannot read"). Since Group B (S12) a package found wrong at QA passed, In review or Approved is sent back to Draft with a reason, which its page shows; the files of the approval sent back stay as records that are no longer listed or served (decision 0031, D18). Since S13, at QA passed and In review the Files card lists a review copy of each file the package will have, made when it is asked for from the stored content by the renderer of the kept file and never kept: its name says review, it says "Review copy, not approved" where a kept file carries the content hash, it has no approval date, and each one made is audited (D19). This line is rewritten as each group of that build lands.
**Depends on:** M10, M19.
**AC**
- Regenerating a package with unchanged data produces identical shape geometry (snapshot test).
- Any failed QA check blocks release unless an Approver overrides with a reason.
- On the Packages pages (decision 0024; page tests, the preview's route tests and `apps/web/e2e/report-packages.spec.ts`): a failed check shows what it expected and what it found, and while one fails Submit is not offered; an override is an approver's, needs a reason and is recorded against every failed check of the run with their name; whoever started a package or ran one of its generations is refused both the override and the approval, and whoever submitted it the approval; a step of investor relations is refused without the entitlement to the client, whatever second role the person holds; the content hash shows once the package is approved and is the SHA-256 of the stored content; a Released package offers no command and the API refuses any, and links whoever may start a package to the start of its corrected version; a package of a client the reader does not read is "Package not found"; a held line with no Locked mark at the start of the quarter shows no begin NAV and no gain, each with the reason, never zero; a mark dated a few days off the quarter end it reports for is the quarter's own, shown with its date.

## M15. Shared Services and Assistants
**Features**
- Task and notification hub; login digest of missed items (deterministic filter, then AI classifier).
- Audit: history tables, `audit.event`, ODD evidence export. The trail names each record and shows the old and the new value of what changed, to a reader who may open that record (decision 0041, D18).
- Exceptions dashboard; systems issue log.
- Cost tracking (cloud + AI tokens by module).
- Assistants: **Ask Portfolio Beach** (permission-aware read tools, cites records, respects walls), Market Intelligence (research library with dated citations), IRR workbook reviewer, email drafting from deal context.
**AC:** Ask Portfolio Beach never returns data from a record the user cannot open, including walled deals (test with walled seed records).

## M16. Capital Activity: Calls, Distributions and Funding
**Features**
- Notice intake (ILPA template aware): issue and due dates, amount, split (investment, fees, expenses, interest), cumulative figures, unfunded. Interest and principal payment notices on direct loans follow the same intake and create `interest` and `principal` cash flows; PIK capitalization notices update par only.
- Registering a notice (decision 0027): operations register a notice by hand from its document, for a commitment or a position (`POST /capital-notices`). The document must be on record, visible to the caller and linked to the same fund or position; a notice is never registered without it, since the cash flows it books name it as their source.
- The parts of a distribution on a commitment (decision 0027): income, return of capital, realised gain and other, and of each the amount the manager may call again. Operations set them from the notice while the notice is Received, Extracted, Reviewed or TicketDrafted; the ticket shows them, and whoever set them does not approve the ticket. Reconciliation books one cash flow per part with its character, the recallable part as a recallable distribution (`docs/08` rule 13.1, `docs/18` section 3); a notice with no parts is booked as one distribution, as before.
- Funding tracker per `docs/18` with alerts at T-3, T-1 and due date.
- Trade ticket generator; preparer and approver must differ.
- **Wire safety:** bank details only from the approved Wire Instruction register; extraction may flag "instructions present" but never fills bank fields; any change requires a callback to an independently sourced number by a second person.
- Cash Flow rows via staging and approval; unfunded reconciles across the notice sequence (equalization, recallables, late-close interest, expense true-ups).
**Depends on:** M1, M3. **AC:** a ticket cannot be released with an unverified or recently changed instruction (test); unfunded reconciliation test passes on synthetic notice sequences, including an equalization case.

## M17. Commitments, Primary Program and Portfolio Construction
**Features:** commitment record (target, hard cap, final size updates, close date, vehicle split); LP commitments to firm vehicles with closing number and ownership percentage after each close (equalization handled in M16); monthly new commitment report with approval; GP track record by vintage (read from the reported record of each fund, `mon.fund_report`, not from a table of its own: decision 0027); fund terms; pacing plan and exposure targets (config); advisory seats; market reference data on peer programs.
**Prototype scope:** built so far for pacing and exposure targets (decision 0033): the "Pacing and targets" tab of Analytics, with commitments by fund vintage against the plan of each vehicle and held NAV by sector and geography against target ranges, both from `config/pacing.json` and `docs/08` section 14, and each line outside its plan or range flagged. It is actuals against plan, not a forecast.
**Depends on:** M1. **AC:** pacing view flags targets out of range from config; a vehicle whose LP ownership percentages do not sum to 100% after final close appears on the exceptions list.

## M18. GP Coverage, Annual Meetings and Notes
**Features:** coverage map with delegates and effective dates; AGM calendar with RSVP, attendees and travel-by date (config days); materials filed to the hub; AGM notes drafted as statements about the GP and portfolio (not a meeting recap) and approved by the attendee; weekly team meeting pack.
**Depends on:** M6. **AC:** a coverage change updates warm-path owners and notifies the coverage owner.

## M19. Client Compliance, Disclosures and Approved Statistics
**Features:** affiliated-party consent workflow that blocks closing until recorded; versioned disclosure library referenced by ID from templates; automatic stale-valuation footnotes; approved statistics register (value, as-of, source query, approver, expiry); distribution log.
**Built (decision 0031, "As built: Group E, S27 and S28" and "As built: Group E, S29 and S30"):** the versioned disclosure library (`docs/18` section 20). Every note a package prints, and the weekly report's classification line, is cited by code from the version in effect at the period end (the as-of date for a weekly issue); a package's content keeps code, version and text, and a weekly issue's content its own note code and the text; a cited code with no version in effect refuses the generation or the issue by name, and a package's approval checks its notes again. The Disclosures tab lists each code's versions; investor relations write a Draft, and an approver who did not write it approves it or retires a version. The approved statistics register (`docs/18` section 21): a closed registry of statistics, each counted by a rule from the positions on record, never typed; investor relations propose one with an as-of quarter end and an expiry, and an approver who did not propose it approves it, or withdraws it with a reason. A template cites one by its `stat.<name>` token (version 2 of the vehicle document): generation cites the Approved statistic with the latest as-of date not after the period end and prints its value with that date in words, none or an expired one refuses the generation by name, and approval and release refuse one withdrawn or expired since. A statistic is proposed as of a quarter end that has ended, and is counted again at its as-of date when it is approved, cited and released: a figure the rule no longer gives (a close booked late) refuses each by name (decision 0031, "Amended: D26"). The Disclosures tab lists the register under "Approved statistics". A Draft whose text holds a phrase the house style bans (`highlights.bannedPhrases` of `config/style.json`) is refused with a sentence naming the phrase. The distribution log (`docs/18` section 18): operations, or investor relations entitled to the package's client, record that a kept file of a Released package was sent, to whom and on which day; the record keeps the package's version and the file's SHA-256 from the records, never from the request, and is never changed or deleted; whoever reads the package reads its log on a Distribution card under its files. The product sends nothing (D27). Not built yet: the weekly report's footnotes (stale and missing marks, the basis and IRR lines), still worded by config and code until they join the library after slice S38. The affiliated-party consents are held out of the prototype (decision 0013).
**Depends on:** M8, M14. **AC:** a template cannot contain free-text disclosure (lint); an expired statistic cannot be used in a generated document.

## M20. Advanced Analytics
**Features:** look-through exposures at cost and NAV; benchmarking with quartiles and PME (Kaplan-Schoar, Direct Alpha); liquidity forecasting (Takahashi-Alexander with tunable parameters); value creation attribution (revenue, margin, multiple, leverage); exit analytics; credit analytics: for credit funds, the figures the managers report, by fund and across the book on one basis, and look-through of our NAV by seniority, sector and geography from the mix each manager reports (`docs/08` section 13, decision 0027); for direct loans, as before (maturity ladder, weighted average yield and spread, exposure by seniority and base rate, PIK share of income); manager diligence pack.
**Prototype scope:** synthetic benchmark and index series. Built ahead of the phase at the owner's request: value creation and entry metric analytics (decision 0014) and the co-investment map of company head offices (decision 0017).
**Depends on:** M9, M16. **AC:** PME and attribution results match the worked examples in `docs/08`.

## M21. Data Access: Excel Add-in, API and Warehouse Feed
**Features:** read API (OpenAPI documented, permission-scoped, rate-limited); Excel add-in custom functions returning approved values with source links; daily governed extract for a data warehouse with reconciliation counts.
**Prototype scope:** API + add-in against the local stack; extract to files.
**Depends on:** M9. **AC:** the API returns 404 (not 403) for records the caller cannot see, so existence is not revealed.

## M22. Legal Terms and Allocation Tracker
**Features:** structured legal terms at closing (LPA and side letter provisions, MFN elections, consent and notice requirements, transfer restrictions, fee terms); AI-assisted extraction to review; allocation tie-out against commitments and closing.
**Depends on:** M8. **AC:** allocation totals must equal the closing commitment or closing cannot complete. The tie-out counts received amounts only: a line with no received amount keeps the closing from being confirmed, and the refusal says how many are missing.

## M23. Background Check Workflow
**Features:** request, track and store background checks as diligence tasks; provider adapter (mock in prototype); results stored as Restricted with limited access.
**Depends on:** M7. **AC:** only roles entitled to Restricted personal data can open results (test).
