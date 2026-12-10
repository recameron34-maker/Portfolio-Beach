# 11: Master Capability Checklist (what the Portal must be able to do)

This is the single list used to check that the build is complete. Every line maps to a module (`docs/04`). Claude Code (Fable) should update the Status column as work completes. Sources: common LP / co-investor workflows.

Status: N = not started, P = partial, Y = built. Phase 0 built the foundations (data layer, calculations, workflow tables, adapters, API and web shell); module capabilities begin in Phase 1.

## A. Deal origination and pipeline
| # | Capability | Module | Status |
|---|---|---|---|
| A1 | Log an opportunity from email or a CIM (AI draft record) | M5, M4 | N |
| A2 | Stage board (Sourced to Closed or Passed), owners, key dates | M5 | P (the Pipeline board by stage with owners, received dates and aging against `pipeline.stageAgingDays`, the opportunity page with stage actions through `dealStageMachine`, stage history and the conversion into a position on close; a Portfolio fit card with seven draft measures and a radar chart, the fund relationship among them, decision 0018; the pass log search and the fund-fit flag on the board are built (A3, A4, decision 0033) and the AI summary is not; decision 0013) |
| A3 | Fund-fit check: co-invest only alongside GPs we back | M5 | P (a draft fit flag on the board's cards for each fit measure at or below its floor in config, the fund commitment with the sponsor among them: `dealFit.flagAtOrBelow`, `docs/08` section 8, decision 0033; a flag in words, not a gate: nothing stops a deal on it) |
| A4 | Required pass reason + note, searchable history | M5 | Y (a pass needs a `pass_reason.*` code and takes a note, both on the record and in the stage history; the pass log on the Pipeline page searches every passed deal through the route by deal or company name, sponsor, reason and the day of the pass, decision 0033) |
| A5 | Allocation requested vs. received, split by vehicle and client | M5 | Y (the allocations editor on the opportunity page, lines by vehicle and client, requested and received, the exact tie-out against the closing commitment) |
| A6 | Prescreen deck build guide (one pass, deal team from record) | M7 | N |
| A7 | Deal analysis support: entry multiple, leverage, growth-to-margin bridge, key risks and "reasons to pass" checklist | M5, M9 | P (on a held position: entry multiple and net leverage against current, and the value creation bridge with EBITDA growth opened into revenue and margin, on the deal's Performance tab; pass reasons on the pipeline; the pre-deal analysis skeleton and key risks pending) |
| A8 | Duplicate / near-miss name guard on new records | M1 | P (match guards stored and seeded; enforcement on record creation arrives with M1 linking services) |

## B. Diligence, IC and closing
| # | Capability | Module | Status |
|---|---|---|---|
| B1 | Diligence templates by deal type, tasks, gates | M7 | P (`config/diligence_templates.json` names the tasks per deal type, created on first entering Diligence; complete, waive with a reason, reopen; the IC gate needs every required task done or an approver's override with a reason; the DDQ library and the generators are Phase 5) |
| B2 | DDQ library + AI drafting in house style, with sources | M7 | N |
| B3 | Legal document tracker (LPA, side letter, sub docs, consents) with open questions | M7, M8 | N |
| B4 | IC deck / memo section drafting from the record | M7 | N |
| B5 | IC decision + conditions converted to tasks | M7 | Y (the IC decision record with conditions, accepted at IC by an approver; the Approved gate needs an approved decision; each condition of an approval becomes an open diligence task of the deal lead, once only, decision 0033) |
| B6 | Closing checklist with required docs; single closing date | M8 | Y (`config/closing_checklist.json` items on every closing, received against a hub document or waived with a reason, confirmation refused while a required item is open; `deal.closing.close_date` is the only close date column (information_schema test) and the one-pager and reports read it from there) |
| B7 | **New:** closing pack (subscription agreement, LPA, wire instructions, contact sheet, W-9) filed and sent to Ops | M8 | N |
| B8 | **New:** trade ticket and deal metrics sheet generated and signed off | M16 | P (the trade ticket drafted by operations and approved by a different person against the active Verified instruction, with its release blockers in words; the deal metrics sheet is reporting work) |
| B9 | **New:** affiliated client / interested party consent workflow blocks closing | M19 | N |
| B10 | Monthly new-deal confirmation to deal teams | M8 | N |

## C. Capital activity (New)
| # | Capability | Module | Status |
|---|---|---|---|
| C1 | Capture capital call and distribution notices (ILPA template aware) | M16 | P (notices through the docs/18 machine from Extracted to Reconciled, bank fields never extracted; the ILPA-aware intake of a new notice from a document is extraction work) |
| C2 | Due date tracker with alerts; preferred funding date | M16 | P (the attention panel and days to due from config; the notice carries the due-within-two-business-days, changed-instruction, urgency-language and unverified-instruction alerts; alert dispatch and look-alike domains pending) |
| C3 | Wire instruction register + change-triggered callback verification (two people) | M16 | Y (versioned register per counterparty, bank details encrypted at rest and masked for every role but operations and approvers with each clear read audited, a new version verified only by a second person's confirming callback to an independently sourced number, the previous active version superseded, a change returning the ticket to draft and flagging the notice) |
| C4 | Cash Flow rows from approved notices (feeds IRR, unfunded, weekly report) | M16 | Y (the reconcile of a funded notice writes the approved cash flow with its source notice, lineage and approver; unfunded, IRR and the weekly report read it) |
| C5 | Equalization, recallable, interest and expense true-up handling; unfunded reconciliation | M16 | P (unfunded with recallable distributions from packages/calc on the commitments board, including the equalization sequence; true-up handling pending) |
| C6 | Follow-on, preemptive rights and other LP elections with deadlines | M11, M16 | N |
| C7 | Deal economics received (e.g., shared monitoring fees, fee offsets) | M11 | N |
| C8 | Interest, principal and PIK notices on credit positions create the right cash flows and par changes | M16 | N |
| C9 | **New (decision 0027):** calls and distributions on a fund commitment: registered, parts of a distribution (income, return of capital, recallable), unfunded with recalls | M16 | N (specified in decision 0027 with `docs/08` rule 13.1 and `docs/18` section 3; the status is set as its slices land) |

## D. Commitments and primary program (New)
| # | Capability | Module | Status |
|---|---|---|---|
| D1 | Commitment record incl. target / hard cap / final fund size updates | M17 | P (commitment views with called, distributed, recallable and unfunded, and since decision 0027 the NAV of a commitment that names a position, from its Locked mark, or the reason there is none; edits pending) |
| D2 | Monthly new commitment report with approval | M17 | N |
| D3 | GP track record by vintage (promised vs. delivered), re-up history | M17 | P (sponsor 360 lists funds, aliases, our positions and commitments; the record a track record is read from is `mon.fund_report`, the fund as its manager reports it by quarter, not a table of its own (decision 0027); promised vs delivered pending) |
| D4 | Portfolio construction targets, vintage pacing, sizing, exposure | M17 | P (the Pacing and targets tab of Analytics: commitments by fund vintage against the plan of each vehicle, and held NAV by sector and geography against target ranges, both from `config/pacing.json`, with every line outside its plan or range flagged in words; actuals against plan, not a forecast, built only from what the reader may read, with nothing marked as left out because a wall never reveals a record (SEC-5.3), and a plan shown only to a reader of its vehicle's commitments or of every client (`docs/08` section 14, decision 0033); position sizing targets pending) |
| D5 | Advisory board / LPAC seats, votes and consents | M17 | N |
| D6 | Fund-of-funds market reference data (terms, sleeve mix) | M17 | N |
| D7 | Commitment linking and multi-client dedup | M1 | P (one canonical fund, many commitments; vehicle and client-directed commitments modeled and seeded) |
| D8 | LP commitments to firm vehicles, ownership after each close, client look-through of every position | M1, M17 | P (table, RLS entitlement, ownership gap check, vehicle detail and client look-through read views under entitlement) |

## E. Portfolio monitoring and valuation
| # | Capability | Module | Status |
|---|---|---|---|
| E1 | Document hub with AI tagging + expected document tracker | M3 | P (Documents hub over the local folder store with full-text search, filters, indexing with duplicate detection by hash, the keyword classifier with a confidence threshold and the review queue, the expected-document tracker with derived expected, late and missing status; semantic search and the SharePoint adapter are production work; decision 0012) |
| E2 | Quarterly extraction (15 fields + commentary) | M4 | P (`config/extraction_schema.json` names the 15 fields; batches run through `extractionRunMachine` with retry and token budgets, every value carries unit, page, quote and confidence, ten validation rules in `packages/ai`, approval promotes into `mon.quarterly_performance` with lineage; the prototype model is the fixture extractor over the synthetic truth, a real model needs an approved key) |
| E3 | Review by exception with page citations | M4 | Y (the run review page lists flagged and invalid values first, draws the cited page from the document layout with the quote highlighted, and offers accept, edit, reject, accept clean, approve and promote, retry) |
| E4 | Primary fund report extraction | M4 | P (capital account statements, fund-level and position-level, are generated, indexed, classified and extracted with the `capital_account_statement` schema, reviewed and approved with nothing promoted, decision 0023; fund reports and the reading of a fund-level statement into a commitment's record are not built; since decision 0027 a statement linked to the position of a pooled commitment suggests that position's mark, row E16) |
| E5 | Deal workspace one-pager (Overview, Performance, Sponsor & Contacts, Tasks, Documents) | M5, M9 | P (workspace tabs: Overview, Performance, Sponsor, Diligence, Closing, Valuations, Capital activity, Documents, Tasks and Activity; Tasks lists the open work on the position from the built modules, with who the next step is with by the transition tables; the Sponsor tab shows the sponsor's contacts and latest interactions in brief since issue 41; the task hub with reminders, M15, is pending) |
| E6 | Entry vs. current multiple analysis, leverage, growth | M9 | P (quarterly series with ratios, prior-year YoY and since-entry comparison in the performance endpoint and tab) |
| E7 | Watchlist rules and alerts | M9 | P (rules from config thresholds evaluated in the API and shown on the watchlist and home; alert dispatch pending) |
| E8 | Realization outlook (next 18 months) changed only by explicit edit | M9 | Y (the outlook card on the Performance tab; the deal team edits it with a reason, audited with before and after, behind the `realizationFlagEditableOnlyManually` config guard) |
| E9 | Valuation staging, approvals, lock / reopen, batch approve | M10 | Y (the commands served for real through `valuationMachine` with the SHA-256 lock text, the preparer never the approver, a reopen into a new Draft version with a task for each prior approver, the batch bar, the version screen with its approvals; decision 0013) |
| E10 | Deal change requests routed to Ops | M11 | Y (the one form on the deal workspace, routed to an operations owner, worked to Applied in a quarter end or Rejected with a reason, open requests shown on the valuation screen, the quarter-end check opening an exception per unapplied request) |
| E11 | **New:** NAV roll-forward when sponsor marks are late, with automatic footnote | M9, M19 | P (the weekly report footnotes a position carried at an earlier Locked mark, wording from config; the roll-forward itself is pending) |
| E12 | Sublines: balance, usage, paydowns, documented support for paydown sources | M12 | N |
| E13 | Direct loan monitoring: terms, par / cost / fair value, PIK, coverage, leverage, LTV, DSCR, covenant and payment status, maturity ladder | M9 | P (tables, calculations, scenarios, API, one-pager, credit book view and watchlist flags; DSCR inputs and the ladder view pending) |
| E14 | **New (asked by the owner):** performance of a position against the sponsor's underwritten base case: plan against actual, value creation earned against planned, gross IRR and MOIC against underwriting | M9 | Y (the base case recorded by the deal team and confirmed by a second person, kept in versions with its source; the card on the Performance tab with revenue, EBITDA and net debt against plan at the same date, the planned bridge against the one earned, gross IRR and MOIC against underwriting, each ahead of, on or behind plan by `docs/08` section 11 and the tolerances in config; a private credit position judged on its IRR alone, with its yield to maturity beside the underwritten yield and loss rate; a primary fund holds none; decision 0022, a first draft for the owner to change. Other currencies, net returns, a downside case, a watchlist flag and a roll-up across positions are left out) |
| E15 | **New (asked by the owner):** valuation updates suggested from capital account statements and sponsor reports as they are approved | M10, M4 | P (a suggestion for a co-investment or continuation vehicle position and quarter, from a position-level statement's ending balance or, failing that, from the sponsor report's equity value or the earlier multiple held, by the rules of `docs/08` section 12 with the order of sources and the tolerances in config; every input with its source, the two checks of a statement and the other sources as cross-checks; operations opens a draft valuation from it, puts it on the open Draft or dismisses it, and its source reviewers are refused both approvals; the Suggestions tab, the board, the deal tab, the version screen and the run page; decision 0023. Since decision 0027 a statement linked to the position of a pooled commitment suggests its mark by the same rule (row E16); a fund-level statement linked to no position raises none, and direct loans and positions not in US dollars are left out) |
| E16 | **New (asked by the owner, decision 0027):** credit fund monitoring: our account, the mark from the capital account, the manager's quarterly report by quarter, alerts by strategy | M9, M10, M4 | P (Group A of five, 2026-12-02: a pooled commitment can name the position that carries its mark, `core.commitment.position_id`, and follows that position's wall with its notices and cash flows (migration 0025); the commitment row answers our account by `docs/08` rule 13.2, called, distributed, recallable and unfunded from its approved flows and the NAV from its position's Locked mark; a fund position is read by every reader of positions and left out by the company-level ones; an approved capital account statement linked to it suggests its mark by rule 12.1, which a person accepts and two more approve; its workspace and one-pager show Committed, Called, Unfunded and NAV and no company section. Proven in tests on one hand-built commitment: the seed holds no fund position, and nothing a person does in the app opens one until a fund commitment deal closes into a commitment. Not built: the manager's quarterly report by quarter, the parts of a distribution, our return and yield figures on a page, alerts by strategy, the fund page and the Credit tab; decision 0027, `docs/08` section 13, `docs/18` section 15; the status moves as the later groups land) |

## F. Reporting
| # | Capability | Module | Status |
|---|---|---|---|
| F1 | Weekly report generated from data; live Power BI version | M12 | P (report assembled server side from the figures with template commentary and footnotes; an issued report keeps an Excel workbook and a PDF, each made once from the stored content and a versioned template, hashed, tied out by test and served to the issue's readers with every download audited; Word and PowerPoint output and Power BI pending) |
| F2 | Portfolio analysis page (sector, vintage, sponsor, average check size, deal type, concentration) | M12 | P (exposures, NAV and cash-flow series, top positions from the analytics endpoint; average check and concentration limits pending) |
| F3 | Internal quarterly co-invest reports updated from last quarter, stable visuals, separate change log | M14 | P (the Excel workbook of an approved gross package is made from the approved content and a versioned template, never from last period's file, and a geometry snapshot, a layout lock and a token-fill snapshot hold its layout still while the figures change; the change log stays on the package and no file holds it; Word and PowerPoint, charts and the change log between periods pending, decision 0031) |
| F4 | **New:** report QA engine (roll-forward, QTD basis, prior-report tie-out, sign check) | M14 | P (ten rules in `packages/report-engine` run on a package's stored snapshot when it is generated: roll-forward, quarter start, sign, the tie-out to the last released package with recorded explanations, stale marks and their footnote, movers, labels and client share; a mark dated within the tolerance of a quarter end is read as that quarter's, so a sponsor's early close is not a stale mark; a failed check blocks the gate until an approver who did not prepare the package overrides it with a reason; the Packages pages show what each check expected and found, decision 0024, reviewed and fixed on 2026-11-25. The `qtd_ytd_basis` and `sign_flip` scenarios are not generated yet, and commentary is checked only once it exists) |
| F5 | Mover commentary in house style; recalculated after data corrections | M14 | N |
| F6 | Client reporting packs (Word per vehicle + PowerPoint) | M14 | P (an approved gross package keeps, beside its workbook, one Word document for each vehicle of its content and one summary deck for the package. Each is made from a versioned template of `config/report_templates.json` (`vehicle_quarterly_document`, `client_summary_deck`) in the approval's own transaction, kept in `rpt.report_file` with its SHA-256 and served by the one file route to whoever reads the package, 404 otherwise. The Files card lists each with Download and Look inside, which draws a document's blocks and each slide of the deck at scale, and the preview's Released package has them; decision 0031, "As built: Group D, S21" and "S23". Not built: which files a client gets is still one rule for every client until the client report specs of S25, and the deck has no totals, top movers or commentary because the content holds none yet, Groups C and E) |
| F7 | Multiple reporting bases per client; deal status deck | M14 | P (the status half: the summary deck's "Position status" slide lists every position of the package with its gain or loss, the date of its mark and a marker in the colour of the mark's state, current, carried forward or none, the colours from `config/brand.json` through the template; a marker never moves when the figures change, held by the layout lock. Not built: more than one basis for a client. A net package still gets no file, decision 0031, D12) |
| F8 | **New:** disclosure library and approved statistics register | M19 | P (the library is built: every note a package prints and the weekly report's classification line is a versioned row approved by someone who did not write it, cited by code from the version in effect at the period end, and a package's content keeps code, version and text; Reporting, Disclosures lists the versions, and investor relations write a Draft that an approver approves or retires; decision 0031, "As built: Group E, S27 and S28". Not built: the weekly report's footnotes, still in config and code until after S38, and the approved statistics register) |
| F9 | Reporting package tracker, distribution log | M14, M19 | P (Reporting, Packages lists every package of the clients a reader sees with its quarter, basis, label, version, state at the release gate and what its checks said, and a package's page shows who prepared, approved and released it with the content hash, decision 0024; whoever started, generated or submitted a package does not approve it, and the submitter is on record, migration 0024; the distribution log is pending) |
| F10 | Ad hoc client / DDQ answer library | M14 | N |
| F12 | Reporting views with row-level security; in-app analytics; Power BI model (post-merge) | M13 | P (in-app analytics under RLS, including the value creation and entry metric views of decision 0014; Power BI post-merge) |
| F11 | IRR workbook reviewer agent | M15 | N (designed) |
| F13 | **New:** the kept file of an approved package: made once at approval, hashed, served to its readers, every download audited | M14 | P (the Excel workbook of a gross package, kept in `rpt.report_file` with its SHA-256 and the content hash it was made from, answered only to whoever reads the package and every position in it, each download one audit event that names the file and holds nothing of it; listed on the package's page with Download and Look inside; the static preview opens on a Released package with its file; Word and PowerPoint, files per vehicle and the distribution log pending, decision 0031) |

## G. Relationships and market knowledge
| # | Capability | Module | Status |
|---|---|---|---|
| G1 | Zero-entry email capture with AI summary (own mailbox) | M6 | P (issue 41, decision 0032: the capture service on the mock mailbox, opt-in, redaction before the model, one interaction per message, no body stored or logged, walls kept, all under test; no route or button starts a capture, and no real mailbox is connected) |
| G2 | Sent items and meeting capture | M6 | N |
| G3 | Relationship score, warm paths, Sponsor 360 | M6 | P (Sponsor 360: funds, aliases, positions, commitments, and since issue 41 the contacts and the interaction timeline with draft summaries, also in brief on a deal; the score, warm paths, cooling alerts and a capture button are not built) |
| G4 | **New:** GP coverage map with delegates during leave | M18 | N |
| G5 | **New:** AGM calendar, RSVP, travel-by date, attendees | M18 | N |
| G6 | **New:** AGM notes agent (statements about the GP, not a recap) | M18 | N |
| G7 | Market Intelligence agent in the Portal | M15 | N |
| G8 | Email drafting from deal / sponsor context (concise, tactful, no em-dashes) | M15 | N |

## H. Team operations and controls
| # | Capability | Module | Status |
|---|---|---|---|
| H1 | Task and notification hub, missed-items digest | M15 | N |
| H2 | **New:** Weekly team meeting pack auto-generated | M18 | N |
| H3 | Audit trail and ODD evidence export | M15 | P (append-only audit.event, full-row history and an audit trail view for the four permitted roles; evidence export pending) |
| H4 | Exceptions dashboard (the look-through data provider, the accounting system, extraction, reports) | M2, M15 | P (Data > Exceptions: the queue every intake feeds (accounting, ops drop, weekly values, look-through), filtered by state, source and severity, with acknowledge, resolve and won't fix through `exceptionMachine` and an external ticket number; walled rows' exceptions stay behind the wall; a failed extraction run and an unreadable document open exceptions too (sources `extraction` and `documents`); report exceptions arrive with M12) |
| H5 | Systems issue intake (problem, lane, scores, decision log) | M15 | N |
| H6 | Every real connection refuses to start until its data clearance gate is true | docs/10 | P (employer-data and style guards in CI, production guard against mocks; nothing reads the clearance file at run time yet. Decision 0028 specifies the gate: the file read strictly at start, a gate named on every connection, and four refusals that name the connection and the gate in words, its slice S6. Since its slice S3 (2026-12-02) the file has a strict contract with tests, `packages/contracts/src/clearance.ts`, and every entry of the connection registry names its gate; no start is refused by either yet) |
| H7 | Backup admin, runbooks, cost tracking | M15 | P (runbooks become a package of named, tested runbooks under decision 0028, row J14; the package `ops/runbooks` holds its first, `verify_report_files`, built with decision 0031's slice S14 on 2026-12-10; backup admin and cost tracking not started) |
| H8 | Ask Portfolio Beach (permission-aware Q&A) | M15 | P (mock assistant in the preview answers fixed questions from the current user's own figures by template, labelled as mock; no model call) |
| H9 | Connections and people: one registry of connections with a page each (state, the permission it needs, a test, an off switch), sign-in with a Microsoft work account, the people list with its switch, the connector document for Power Apps, Power Automate and Copilot Studio, the installable web app and the Teams personal app | M15 | P (decision 0028; built in its slices S3 to S29, S41 and S42. Group A of nine, 2026-12-02, built only the ground, and nothing of it reaches a person yet: the registry, `config/connections.json`, with three entries (sign-in, the document store, Power BI) and its strict contract with the rule that works out a connection's state, `packages/contracts/src/connections.ts`, which nothing reads at run time; and the stand-ins loaded through one file, so a later image can leave them out. Not built: any page, any switch that stops a call, Test connection, Microsoft sign-in, the people list, the connector document, the installable app and the Teams app) |

## Out of scope (confirmed)
Fund-accounting general ledger, investor onboarding / KYC, fixing the look-through data provider or the document collection service themselves, the accounting system licensing, and personal (non-firm) tax or accounting workflows.

## I. Advanced capabilities
| # | Capability | Module | Status |
|---|---|---|---|
| I1 | Click-to-source on every reported number | M4, SEC-9.4 | P (every quarter on the Performance tab links to its source document and page and to the run that read it; the other reported numbers (valuations, cash flows, credit metrics) do not carry a source yet) |
| I2 | 100+ automated validations; restatement history | M2 | P (`packages/validation`: 62 rules across the accounting import (34), the weekly values intake (15) and the look-through reconcile (13), each with a passing and a failing test and the exact set of findings asserted per case, run on every staged row in the API and in the preview; the document and report rule sets and restatement history pending) |
| I3 | Look-through exposures on our taxonomy | M20 | P (exposure buckets by sector, geography, deal type, vehicle, sponsor and vintage; client look-through by ownership) |
| I4 | Benchmarking, PME, quartiles | M20 | N |
| I5 | Liquidity and cash flow forecasting | M20 | N |
| I6 | Value creation attribution; exit analytics | M20 | P (value creation by EBITDA growth, multiple expansion, debt paydown and a mark-and-timing remainder at our entry stake, per deal and for the portfolio with exact filters; valuation growth against EBITDA growth; performance by entry multiple and entry leverage band; decision 0014. Exit analytics pending) |
| I7 | Excel add-in with live approved data | M21 | N |
| I8 | Read API and daily feed to the enterprise data warehouse | M21 | N |
| I9 | Legal terms and allocation tracker (replaces the legal tracker updates) | M22 | P (legal terms captured in draft on the closing with a type from the taxonomy and a source document, confirmed once; allocations tie out against the closing commitment; AI-assisted extraction of terms is out of the prototype) |
| I10 | Background check workflow | M23 | N |
| I11 | Cooling-contact alerts and AI relationship summaries | M6 | N |
| I12 | Client / LP request routing with templated drafts | M14 | N |
| I13 | Information barriers (walled deals) in search and AI | SEC-5.3 | P (walls enforced by RLS, the API and the UI with tests; search and AI retrieval arrive in Phases 2 and 6) |
| I14 | Self-serve client view: investments, dates, performance, calls, distributions | M14, M16 | P (client look-through by ownership for entitled users under row-level security; calls and distributions per client pending) |
| I15 | Direct loan analytics: weighted yield and spread, exposure by seniority and base rate, PIK share of income | M20 | N |
| I16 | **New (decision 0027):** credit fund analytics: reported figures by fund and across the book on one basis, look-through by seniority, sector and geography | M20 | N (specified in decision 0027 with `docs/08` rules 13.6 and 13.8; the status is set as its slices land) |

## J. IT operations by AI agents (docs/15)
| # | Capability | Module | Status |
|---|---|---|---|
| J1 | Self-healing incident triage and allow-listed remediation | Sentinel | N |
| J2 | Automated dependency and platform patch PRs with full test runs | Patch Pilot | N |
| J3 | Security finding triage and fix PRs | Shield | N |
| J4 | Release checks, freeze enforcement, canary watch, auto rollback | Release Captain | N |
| J5 | Data pipeline monitoring and missing-file detection | Data Flow Monitor | N |
| J6 | Access review prep and leaver detection | Access Steward | N |
| J7 | Automated restore tests and DR drill scripts | Recovery Tester | N |
| J8 | Cost tracking and anomaly alerts | FinOps Agent | N |
| J9 | Teams help desk with ticket creation | Help Desk | N |
| J10 | Monthly control evidence and ODD pack drafts | Evidence Clerk | N |
| J11 | Runbook and documentation drift detection | Scribe | N |
| J12 | Graph subscription, certificate and AI endpoint health | Integration Health | N (decision 0028 specifies a health check and a recorded check log for every connection, row J14; it builds no Graph subscription and no certificate, because mail capture is not built and sign-in holds no secret, so those two wait on their own slices) |
| J13 | Weekly review of agent actions and accuracy | Ops Reviewer | N |
| J14 | Install and run: infrastructure and identity templates checked without a cloud, one guided installer that a pipeline runs, a health check and a scheduled check for every connection, a canary, and named, tested runbooks | docs/15, M15 | P (decision 0028; the toolchain is its slice S2, the runbooks S18, S23, S36 and S37, the templates S30 to S34, the image and the installer S35 to S40. Group A of nine, 2026-12-02, built the toolchain only: one Bicep binary pinned by SHA-256, `pnpm check:infra` and the CI job that runs it (restore, build, lint, parameter files and two snapshots compared with golden files, with no account), proven on two templates that declare one resource group, one log workspace and one registration and are there only to prove the tools. Not built: any real template, the installer, the image, a health check or a scheduled check for any connection, the canary and every runbook of this build; the first runbook in `ops/runbooks`, `verify_report_files`, came with decision 0031's slice S14 on 2026-12-10) |
