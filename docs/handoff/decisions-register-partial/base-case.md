# Deal performance against the underwritten base case

Part of the register of decided questions (decision 0025 (not written yet)). Decided 2026-11-25. 27 questions.

## BC-1. With more than one confirmed base case, which one is a position compared with by default: the entry case, the latest re-underwriting, or both?

**Decided.** Both are shown and one is judged. The entry case (the Confirmed version with the earliest case date) stays the default and is the only case whose status is badged and travels (card, watchlist, roll-up). When a Confirmed case with a later case date exists, the read also answers the same comparison against the latest of them, and the card shows it as one row under the tiles, "Against the case re-underwritten <date>": the percent or gap and the status in words for EBITDA, revenue, net debt and gross IRR, no badge. No switch of yardstick: when the entry plan has ended the entry tiles say so and the extra row carries the company figures, while the IRR is still judged against the entry case. The reader's pick goes in the address. Labels say only what is true: "Entry case" when the earliest standing case is dated within underwriting.entryCaseWindowDays (120) of the position's entry date, otherwise "Earliest case on record, dated <date>"; a case that was confirmed and later retired counts as having stood, so a later case keeps "Re-underwritten <date>" and the card says which case was retired, when and why. The default itself is a rule, not a config key.

**Why.** A limited partner holds a deal to what was first underwritten; moving the bar to the latest plan is how a shortfall leaves a report, and a revision takes only two deal team members. The latest plan is the better forward view, so it is shown without a click. docs/08 section 11 takes one case per comparison: two calls of one function, no new math. Today the earliest standing case is called the entry case whatever its date, and retiring the entry case silently relabels a re-underwriting as the entry case.

**Set aside.** The latest case as the default (a revision would reset the bar). The product view's rule that a later case leads once the entry plan has ended: it is a second rule about which yardstick is judged, applied exactly to the positions held longest past plan, and the IRR gap against the entry case still stands there. The control view's pick only, with no second reading: the system can show both, so the reader should not have to find a dropdown.

**To build** (medium; configuration, API, pages, static preview, documents). config: underwriting.entryCaseWindowDays 120 in config/definitions.json, no default in code (reader beside tolerancesOf in apps/api/src/underwriting/comparison.ts). contracts (packages/contracts/src/underwriting.ts): UnderwritingVersionRef gains everConfirmed; underwritingKindOf counts a Withdrawn version that was confirmed as having stood (full kind rule in BC-4); new isDatedAtEntry(caseDate, entryDate, windowDays); underwritingRead gains entryDate, latest { version, comparison } or null (answered only when no version is named), thresholds.entryCaseWindowDays. api: UnderwritingService.read and rows.ts loadVersions fill them; the read's audit details gain latestVersion. web: versionLabels and a retired note in apps/web/src/pages/deal/underwriting.ts; the extra row, the retired line and the pick as a search parameter of the deal route (as Suggestions.tsx does with useSearch) in UnderwritingCard.tsx. preview: apps/web/src/preview/routes/underwriting.ts answers the same fields. tests: contracts (retired then relabelled, the window on its edge), API (latest beside entry, a read after a retirement), card, preview, apps/web/e2e/underwriting.spec.ts (a reload keeps the pick).

**The rule the product applies.** The product picks the judged case by rule: the Confirmed version with the earliest case date. From the versions, the position's entry date and underwriting.entryCaseWindowDays it labels that case truthfully, shows the latest Confirmed case beside it and says when an earlier case was retired. Nothing is asked of a person; a position held past the end of every Confirmed plan is listed for the deal team (BC-18).

**The record to correct.** docs/decisions/0022: 'Options considered' item 2 and the first bullet of 'Open for the owner' become decided, pointing at record 0025. docs/18 section 13, the paragraph under the table (label rule, retired case, both readings). docs/04 M9 line 152. docs/08 section 11 opening (one case per comparison, two comparisons on one read).

## BC-2. Between two plan dates, is the plan read on a straight line by days, or is a position compared only on the dates the sponsor gave a figure for?

**Decided.** The rule stands as built: on a plan date the sponsor's own figure; between two neighbouring plan dates a straight line by days, flagged; never extrapolated and never taken from a further point; the status is given on a straight-line figure as on a sponsor figure. One change of words: the tile itself says when its plan figure is a straight line ("plan read on a straight line between <date> and <date>, not a sponsor figure"), and the flag goes wherever the status goes (the watchlist message of BC-17, the roll-up row of BC-18).

**Why.** Revenue and EBITDA are twelve-month figures, so a straight line between two year ends is the ordinary pro-rata reading of an annual plan; comparing on plan dates only gives one reading a year and would leave every judged seeded position with no status this quarter. Rule 10 is kept: the line runs only between two sponsor figures and gives a reason at every gap. What is missing is that the tile does not say the figure is ours: metricTile never reads the flag, though decision 0022 says it is flagged wherever it is used.

**Set aside.** Compare on plan dates only (the product would decide nothing in most quarters). The product view's second tile line with the last plan-date comparison: the chart and its table twin already show it. A constant growth line: a second rule for the same status (43.64m against about 43.49m in worked example 1).

**To build** (small; pages, documents). web: metricTile in apps/web/src/pages/deal/underwriting.ts reads row.interpolated and names the two plan dates, taken from the metric's series (the nearest points either side of the quarter with a plan figure and interpolated false); card tests (the words are there on a straight-line figure and absent on a plan date). No contract or rule change.

**The rule the product applies.** planAt decides from the plan points and the quarter's date whether the plan figure is the sponsor's or a straight line, and flags the line. Nothing goes to a person.

**The record to correct.** docs/decisions/0022: 'Options considered' item 1, Consequences line 61 (drop 'the owner may prefer') and the second bullet of 'Open for the owner' become decided. docs/08 section 11 rule 1 stands unchanged.

## BC-3. Is a second person's confirmation on the record itself enough for a base case, or must it go through staging and approval, and who may the second person be?

**Decided.** Confirmed as built: no staging table. A case is a Draft until a second person confirms it on the record; the confirmer is a deal team member or an approver and never the person who last changed the figures; operations cannot confirm; the confirmer is not narrowed to approvers. Two additions make the record true at every line. (1) The database holds the role of each move, as the machine and the API do: editing or withdrawing a Draft needs the deal team, retiring a Confirmed case needs an approver, and a case becomes Superseded only in a transaction that also confirms a later version with the same case date. (2) A test fails if a report, a reporting package, the report engine or the accounting import or export reads the base case or the behind-plan flag. If that test ever has to change, rule 5 and SEC-9.3 apply and this decision is taken again.

**Why.** Rule 5 names valuations, quarterly performance and positions; a base case is none of them, goes to no accounting system and no client output (checked: only app.module.ts and tests name it outside its module). SEC-9.1 is met by Draft, the checks of BC-8 and BC-13, the second person and Confirmed as the only state compared. This is the maker and checker control used for reference data, and the right checker of a sponsor's model is a second person on the deal. SEC-5.1 asks the same rule at the data layer, and the access matrix shows a deal team member can retire a Confirmed case at the database today.

**Set aside.** A staging table with an approval step (a queue for a record typed once per deal that protects nothing a client sees). The approver role as the only confirmer (it narrows, but it puts data checking at the head of the team for no added independence). The practice view's 'nothing to build for the control': it lost to the control view on the database line, which the matrix confirms.

**To build** (small; database, API, documents). db: one new migration (next free number, shared with BC-5): replace mon.guard_underwriting_case so that inside a user transaction Draft to Draft and Draft to Withdrawn need pb.has_role('deal_team') and Confirmed to Withdrawn needs pb.has_role('approver'); a deferred constraint trigger refuses a commit that leaves a Superseded case with no Confirmed version of the same position and case date and a higher version number; the owner connection stays exempt. packages/db/src/guards.test.ts; packages/db/src/rls/matrix.ts (the row 'withdraw the confirmed base case of the open investment' becomes approver only; new refused rows: an approver edits a Draft, a case is superseded with no correction). api: a source guard test under apps/api/src/test that fails when a file under apps/api/src/reports, apps/api/src/packages, apps/api/src/intake or packages/report-engine/src imports apps/api/src/underwriting or names schema.underwritingCase or the behind_plan flag.

**The rule the product applies.** The product refuses the last editor at three lines and shows its checks (BC-8, BC-13) to the person confirming. It never confirms a case itself: a person does.

**The record to correct.** docs/decisions/0022: 'Options considered' item 3 and the 'Approval' bullet become decided, with the premise named as a tested condition. docs/18 section 13 last paragraph (the database holds each move's role). docs/03 row for underwriting_case. The header comment of migration 0021 is left; the new migration says what changed.

## BC-4. When is a base case entered (only once the position exists, or earlier), and does a missing one block or flag anything?

**Decided.** A case is entered on the position, after the closing, as built; nothing in the pipeline or the closing waits for it and no checklist item is added. Two changes. (1) The product says by itself what is missing. For every position that takes a base case it works out on read, never stored, one state: confirmed; draft waiting (with its age in days and who entered it); expected (held, no Confirmed case, entered at most underwriting.expectedWithinDays, 45, ago); missing (held, longer than that); no standing case (everything recorded was withdrawn). The card says it in place of the bare 'No base case recorded.', the roll-up of BC-18 lists it, and the deal team's work list gains one line that opens that list. (2) A Draft may carry any case date. The date of a Confirmed case makes it a correction of that case; any other date stands beside the others, so an original case can be recorded after a later one. What a version is (entry, correction, re-underwriting) is read from the case dates of the versions that stand or stood, not from the order they were entered; a revision still needs its reason and its second person, and the Draft's heading says when confirming it changes the case the position is judged by.

**Why.** A closing is a legal and cash event and is not held for a monitoring record, but one unopened card saying nothing is recorded is no control: the entry date and the clock settle which positions lack a case and for how long. The date rule as built stops a team that recorded this year's plan first from ever adding the original case, except by having an approver retire a correct case as confirmed in error, which puts a false statement on the audit trail.

**Set aside.** A closing checklist item (the generator reads config/closing_checklist.json, so it would move every seeded closing and block nothing). A case on the opportunity at investment committee (an opportunity link and a carry-over for a figure the pipeline does not use). Reading a Draft out of the sponsor's model (later; a person still becomes the enterer and a second confirms). The control view's keeping of isCaseDateAllowed: its worry, an earlier case slipped under a standing one, is met by the reason, the second person, the audit event and the honest label of BC-1. The practice view's second threshold for a waiting Draft: its age is shown as a number. Pasting plan rows into the form: a convenience that changes no rule, not decided here.

**To build** (medium; configuration, API, pages, static preview, synthetic data, documents). config: underwriting.expectedWithinDays 45, no default in code; config/role_focus.json, one deal_team work line to /analytics/against-plan. contracts (packages/contracts/src/underwriting.ts): isCaseDateAllowed and UNDERWRITING_REFUSALS.caseDate go; underwritingKindOf by date: correction when an earlier-numbered Confirmed or Superseded version has the same case date, otherwise re-underwriting when another version that stands or once stood (Confirmed, Superseded, or Withdrawn after confirmation) has an earlier case date, otherwise entry; new pure caseStateOf(versions, isActive, entryDate, asOf, expectedWithinDays); underwritingRead gains caseState. api: create and edit in underwriting.service.ts drop the date refusal; the confirm audit event says when the confirmed case becomes the judged case. web: versionLabels, draftLabel and the empty states of UnderwritingCard.tsx. preview: the route twin. synthetic: tools/synthetic/src/verify.ts drops 'dated after all of them' and keeps 'a Superseded case has its correction'. tests: contracts (kind by date, the state on its edge day), API (the 'date out of line' case is now accepted; an earlier case becomes the judged case once confirmed), preview, card.

**The rule the product applies.** From the versions, whether the position is held, its entry date, the as-of date and underwriting.expectedWithinDays the product decides each position's state. The deal team is sent the positions that are missing a case, the Drafts that wait and the positions with no standing case; only people record and confirm.

**The record to correct.** docs/18 section 13: first row of the table (the case date clause) and the paragraph under it. docs/decisions/0022: the 'Timing and source' bullet becomes decided. docs/14 section 12 'The check'. docs/04 M9.

## BC-5. What counts as the source of a base case: is a note on where the model is held enough, or must it be a document of the position with a page or a sheet and cell?

**Decided.** A document of the position or a note both stay valid sources: whether a sponsor's model is ever filed on the platform is a fact of the outside world, and the product is right either way. Two tightenings. A case that names a document must also name the place in it (a page, or a sheet and cell) before it is confirmed. And wherever a case is shown its source is said for what it is: a linked document with its place, or 'A note, not a document on the platform', which the roll-up also counts.

**Why.** SEC-9.4 is click to source: a document cited with no place in it does not let the second person open the figures they confirm. A note is acceptable only because no reported number rests on the case (BC-3), and the reader should see that it is a note.

**Set aside.** A document always (sponsors often keep the model in a data room the firm cannot copy). The practice view's rule keyed on a document type: none of the present types is a sponsor model or a committee memo, so the system cannot tell that a filed document holds the base case and would make people cite the wrong one. The product view's 'N documents are filed for this position' flag: every position has filed reports, so it would always show.

**To build** (small; workflows, database, API, pages, static preview, documents). workflows: precondition hasSourcePlace on confirm in underwritingCaseMachine (packages/workflows/src/machines.ts), with its rejection test. api: the record handed to the machine in UnderwritingService.command; the confirm audit event gains sourceKind (document or note). db: in the migration of BC-3, a check on mon.underwriting_case: outside a Draft a row with source_document_id has source_page or a non-blank source_locator. web: SourceValue in UnderwritingCard.tsx and the form's hint that a place goes with a document; preview twin. tests: machines.test.ts, guards.test.ts, API test (a bare document is refused at confirmation).

**The rule the product applies.** At confirmation the product checks that a named document is one of the position's, readable by the caller, and carries a page or a sheet and cell; a note is let through and labelled as a note. A person names the source and the second person opens it.

**The record to correct.** docs/18 section 13, the confirm row. docs/decisions/0022: the SEC-9.4 line and the 'Timing and source' bullet. docs/03 row for underwriting_case.

## BC-6. Are the two tolerances right (5% of plan for EBITDA, revenue and net debt; 2 points for the gross IRR), and is one share for all three company figures the right shape?

**Decided.** The two values stand as decided starting values: 0.05 of the plan figure for revenue and EBITDA and 0.02 (2 points) for the gross IRR. They are configuration the firm edits and the product is right whatever they are, so this is not the owner's. One share for revenue and EBITDA stands. Net debt changes shape: it is judged by its distance from plan in turns of plan EBITDA at the same date, (plan net debt less actual net debt) / plan EBITDA, on plan within underwriting.netDebtToleranceTurns (0.25) either way; no status, with a reason, when the plan EBITDA at the date is missing or not above zero. The percent of plan net debt stays on the tile as information where the plan figure is above zero. The card shows in one line the limits it judged by. No band by deal type, none that narrows toward the exit, none tied to the watchlist's year-on-year key.

**Why.** A percent of plan net debt gives no status at all for a plan in net cash (seeded INV-0008 stands 79.0m worse than a net cash plan and the tile says only that the plan figure is zero or less) and a false alarm on a small base. Owners and lenders read debt in turns of EBITDA. No public standard sets a band: the ILPA reporting templates ask for the figures and leave the band to the firm. In worked example 1 the new rule gives 3,640,000 / 43,640,000 = 0.08 turns, on plan, as today.

**Set aside.** The control view's one share for all three: it leaves the seeded net cash case unjudged where the data on hand settles it. Judging actual leverage against plan leverage: it puts the EBITDA shortfall into the debt reading and counts it twice. Tying the band to watchlist.ebitdaYoYDeclinePct: a fall against last year and a gap to plan are two rules.

**To build** (medium; calculations, configuration, API, pages, static preview, synthetic data, documents). docs first: docs/08 section 11 'The tolerances', rules 2 and 3 and worked example 1. calc: packages/calc/src/underwriting.ts (the net debt row gains varianceTurns and is judged by it; a reason in packages/calc/src/terms.ts for a plan EBITDA that is missing or not above zero); packages/calc/fixtures/27_plan_tracking.json (under, over, each edge, a plan in net cash, plan EBITDA of zero); apps/worker-py/src/calc_check/underwriting.py. config: underwriting.netDebtToleranceTurns 0.25, and the _note rewritten. api and contracts: UnderwritingTolerances, tolerancesOf, thresholds, planMetricRow.varianceTurns, apps/api/openapi.json. web: metricTile for net debt and one line of limits read from thresholds. preview route; tools/synthetic/src/settings.ts and verify.ts; recordings rebuilt.

**The rule the product applies.** The product judges revenue and EBITDA by their percent of plan and net debt by its turns of plan EBITDA against the config limits, and answers the limits it used. It needs the plan figures at the quarter's date and the quarter's actuals; where the scale is missing it gives a reason and no status. Nothing goes to a person.

**The record to correct.** docs/decisions/0022: 'Configuration' and the 'Tolerances' bullet become decided. config/definitions.json underwriting._note loses 'a draft'. docs/08 section 11 as above.

## BC-7. Before the exit, what is a held position's gross MOIC set against, and should the MOIC gap be judged?

**Decided.** For a held position, as built: the gross MOIC is set against the MOIC on the underwritten path (our own flows compounded at the underwritten IRR), with the exit target beside it and no status, because while a position is held the MOIC gap and the IRR gap always have the same sign. One addition: for a realized position, where the two can disagree, the MOIC is judged: (gross MOIC less underwritten MOIC) / underwritten MOIC by planStatus with underwriting.moicTolerance (0.05).

**Why.** Set against the exit multiple, every young position reads behind; a second badge on a held position repeats the IRR badge. At exit the record's reason (the two say the same thing) no longer holds: underwritten 2.07x and 20% over four years, realized after two years at 1.60x, reads 26.5% IRR and a badge 'Ahead of plan' while the money returned is 23% short and unbadged.

**Set aside.** The underwritten MOIC at exit as the only yardstick while held. A status on the held MOIC gap. A path read from the plan (it needs a multiple at every date that no sponsor gave). The control and product views' no change at all: neither weighed the realized case, which the practice view showed.

**To build** (small; calculations, configuration, API, pages, static preview, documents). docs first: docs/08 section 11 rule 5 with a worked example. calc: returnsAgainstPlan in packages/calc/src/underwriting.ts answers moicStatus, null while held; fixture 28; apps/worker-py/src/calc_check/underwriting.py (returns). config: underwriting.moicTolerance 0.05. contracts: planReturns.moicStatus and thresholds. web: moicTile shows the badge for a realized position only. preview route and recordings.

**The rule the product applies.** For a realized position the product judges the final MOIC against the underwritten MOIC by the config tolerance; for a held one it shows the path and judges the IRR alone. Nothing goes to a person.

**The record to correct.** docs/decisions/0022: 'Options considered' item 4 and the last bullet of 'Open for the owner' become decided. docs/08 section 11 rule 5 ('The MOIC gap carries no status' becomes 'while held').

## BC-8. Should the seeded ahead, on plan and behind examples be rebuilt as plans a sponsor could have underwritten, and should the product itself check that a case's own figures tie?

**Decided.** Both. (1) The product checks every case against itself, as flags and never a block: docs/08 section 11 gains rule 7, one pure function in @pb/calc, answered for each version by the read. 7.1 equity: the MOIC the plan's own exit pays, (exit multiple x exit EBITDA less exit net debt) / (entry EV less entry net debt) from the entry snapshot on record, against the MOIC entered; differs beyond underwriting.checks.moicTolerance (0.15 of the MOIC entered). 7.2 equity: the IRR the entered MOIC stands for, MOIC^(365 / days(position entry date, planned exit)) less 1, against the IRR entered; differs beyond underwriting.checks.irrTolerance (0.03, in points). 7.3 a loan: the underwritten yield less the annual loss rate against the IRR entered (same points), and the MOIC entered inside 1 + IRR x years to (1 + IRR)^years, years being days(entry, expected repayment) / 365, widened by the MOIC tolerance. 7.4 is BC-13. Each check answers ties, differs with both figures, or not checked with its reason, never a zero. It is shown on the form's review step, on a Draft above Confirm, in the confirmation's audit event (which checks differed) and on the card of a Confirmed case with a check that differs. (2) The three status scenarios are rebuilt as ordinary plans in every respect but EBITDA growth: the larger of 2% a year and the host's own annualised rate less 8 points (ahead), at that rate (on plan) or plus 8 points (behind); the MOIC and IRR are derived from the plan's own exit as ordinary cases are, and the IRR shift goes. A host is taken only if its headline then reads as tagged under the config tolerances, preferring one whose IRR status agrees. Every seeded Confirmed case must pass 7.1 to 7.3 except the superseded version of underwriting_corrected, and the dataset check asserts it. The re-underwritten scenario prefers a held position. One dataset change, with the scenarios of BC-13 and BC-20.

**Why.** Validation is the weak leg of SEC-9.1 today: the second person confirms figures the system has not looked at, and the check they do by hand is arithmetic. The seed proves the check: the superseded INV-0014 case, with an exit multiple typed three turns high, pays 3.94x on its own plan against 2.85x entered. The seeded 'ahead' plan has EBITDA falling from 16.43m to 14.76m with 1.70x underwritten while its own exit pays 1.09x, which no sponsor underwrites.

**Set aside.** Refusing a case that does not tie (a real case differs honestly: dividends, dilution, fees) and changing a figure so that it ties (rule 10). The practice view's floors on the underwritten IRR and scenario positions of their own: they would move the dataset without the base cases, and the ordinary seeded cases carry no such floor either. Leaving the seed as written in docs/14.

**To build** (large; calculations, configuration, API, pages, static preview, synthetic data, documents). docs first: docs/08 section 11 rule 7 with a worked example; a new golden fixture (next free number, 32 when this was written); apps/worker-py/src/calc_check/underwriting.py. calc: underwritingCaseChecks in packages/calc/src/underwriting.ts, its reasons in terms.ts. config: underwriting.checks.moicTolerance 0.15 and underwriting.checks.irrTolerance 0.03, no default in code. contracts and api: underwritingCaseVersion.checks, filled by the read from the entry snapshot and the position's entry date; the confirm audit details gain the checks that differed. web: the review step of UnderwritingForm.tsx, the Draft block and CaseBlock of UnderwritingCard.tsx, the words in underwriting.ts. preview: the route twin. synthetic: tools/synthetic/src/underwriting.ts (the status scenarios, UNDERWRITING_IRR_SHIFT removed, the refusal naming the tolerance keys when no host reads as tagged), verify.ts (the tie assertions, the tag judged on the headline), docs/14 section 12, the pin of the equity cases in underwriting.test.ts set again, the recordings, the API test 'reads each seeded scenario as the scenario says', the preview test and the probe.

**The rule the product applies.** From the case, the entry snapshot on record and the position's entry date the product works out each check and shows ties, differs (with both figures) or not checked (with the reason) to the person entering and the person confirming. A person decides whether a difference is a typing error or a true feature of the sponsor's case. The product never changes a figure and never refuses a case for it.

**The record to correct.** docs/14 section 12 (the three status scenarios and 'The check'). docs/SESSION_LOG.md line 564 is answered by a new entry, not rewritten. docs/decisions/0022 Verification and 'Synthetic data'. docs/04 M9 acceptance.

## BC-9. Is a loan's yield to maturity priced on the fair value of the latest approved credit quarter or on our own latest Locked mark?

**Decided.** It stays priced on the fair value of the latest approved credit quarter, in the one function, as built, and stays unjudged. Added in the same function: when our latest Locked mark is for that same quarter end and differs from the reported fair value by more than rollForwardToleranceUsd, a second yield is answered, the same contractual flows priced on our mark, and all three pages (Credit terms, the Analytics credit book, the base case card) show both, each labelled 'at the reported fair value' and 'at our mark'. When the two values agree the page says the reported fair value is also our mark, and the standing caveat goes. A mark of another date is never used.

**Why.** One loan has two approved values for one date, and the IRR and MOIC beside the yield already use ours; credit reporting names a yield by its basis. Showing one hides either our view or the source. The second figure is additive, so no figure on any page changes, which was the objection in the session log. Neither is judged: a yield rises as value falls.

**Set aside.** Pricing on our mark only (it changes the Credit terms figure and drops the sponsor's basis). Pricing on the mark in the base case card alone (two different figures under one name on one page, against rule 7). Leaving it with a note.

**To build** (medium; calculations, API, pages, static preview, synthetic data, documents). docs first: docs/08 section 10 (the yield row) and section 11 rule 6; packages/calc/fixtures/14_credit_yield.json and fixture 28 worked example 4 (the second yield for the loan marked at 9,000,000.00); apps/worker-py/src/calc_check/credit.py. api: creditYieldToMaturity and loadCreditYieldToMaturity in apps/api/src/performance/performance.service.ts answer the reported yield, the yield at our mark (or null) and whether the two values agree, reading the latest Locked valuation of the credit row's quarter end. contracts: the credit terms detail in packages/contracts/src/schemas.ts and underwritingComparison gain yieldToMaturityAtMark; openapi. web: the Credit terms card in pages/deal/PerformanceTab.tsx, pages/analytics/CreditTab.tsx, yieldTiles and YIELD_NOTE in pages/deal/underwriting.ts. preview route; loanYieldToMaturity in tools/synthetic/src/underwriting.ts and verify.ts. Built with BC-19.

**The rule the product applies.** The product compares our Locked mark with the reported fair value of the same quarter end. Within the dollar tolerance it shows one yield and says the value is also our mark; otherwise it shows two labelled yields. Nothing is asked of a person.

**The record to correct.** docs/08 section 10 and section 11 rule 6. docs/decisions/0022 'The calculation', last bullet. docs/04 M9 acceptance line 165. The session log's line 565 is answered by a new entry.

## BC-10. Should a primary fund position hold a base case of its own kind, or none as built, and if none should the page say so?

**Decided.** None, as built, and a create stays refused. The page says so in one line in place of nothing: the card, with its anchor, reads 'A primary fund position holds no sponsor base case: there is no single company plan to compare it with.' A fund form is not a third kind of this record: what a commitment is underwritten on (net IRR, net multiple, the pace of calls and distributions) is our own view of a blind pool, and it waits on a mark for a commitment (VS-1) and on net returns of a position (BC-15). A multi-asset continuation vehicle takes the equity form on purpose: the form follows the positions that report quarterly company figures.

**Why.** There is no sponsor plan for one company to track on a fund commitment, and the inputs a fund comparison needs do not exist. Since the UI pass the Performance tab carries a 'Base case' jump link, which leads nowhere when the card renders nothing, and a reader cannot tell an absent card from one that failed to load.

**Set aside.** A fund form on this table (new financial math on inputs nobody has; a different record under a different name when it comes). Silence, as built.

**To build** (small; pages, documents). web: UnderwritingCard.tsx, the branch for form null (line 903) renders a one-line Card with test id and id 'base-case'; a card test. preview: nothing recorded changes. docs: decision 0022 'Forms'.

**The rule the product applies.** The product decides the form from the deal type. Nothing goes to a person.

**The record to correct.** docs/decisions/0022 'Forms' (the page says so; the two things a fund comparison waits on; the multi-asset vehicle). docs/04 M9 line 164 stands. docs/18 section 13 first row stands.

## BC-11. docs/18 says every transition emits an outbox event and none does: should the events be written now, or should the text say what is true?

**Decided.** No outbox row is written now, by the base case or by any other workflow, and the text is corrected to say what is true: a transition writes its audit event in the same transaction, with the state before and after. The outbox row and its relay are built once, for every machine, in the audit callback of DbService.run, when the first consumer needs them, with a payload of ids, machine, command and states only. This is one decision for all machines, the same as EE-20 and VS-23, and is recorded once.

**Why.** Rule 14 is that every transition goes through the tables, which holds, and SEC-11.1 is met by audit.event. Nothing reads or relays ops.outbox; rows with no reader fix a payload before any consumer has said what it needs and would be sent stale the day a relay starts; a real queue is a new service, which the build may not add. Found on the way, for EE-20: ops.outbox has no row in the access matrix and its insert policy admits every signed-in user, as audit.event's does, so the writer's design must settle who may insert before a relay trusts a row.

**Set aside.** Write rows now with no relay. A writer with a mock relay, kill switch and probe now (nothing consumes an event). Leaving the deviation written in each feature's record.

**Stands as built.**

**The record to correct.** docs/18 line 3 ('and emit an outbox event'). packages/workflows/README.md line 5. docs/17 section 5 line 47 and docs/02 line 103 (the outbox is the pattern for the first consumer, not yet written). docs/decisions/0022 Consequences line 58 and docs/decisions/0023 line 75 point at the one decision.

## BC-12. Should the comparison carry one overall verdict for a position, or stay with EBITDA against plan as the headline and the other figures beside it?

**Decided.** No blended score and no merged verdict. A position has two named readings that are never added together: the company against plan (the status of EBITDA) and our return against plan (the status of the gross IRR, and for a realized position the MOIC status of BC-7). The headline is the one judged figure of the form: the EBITDA status for an equity case and, new, the IRR status for a loan, where it is null today. Lists read both readings from the comparison, so no page works out a verdict of its own. The card keeps its tiles with the headline's first; no extra badge in its header.

**Why.** Weights would be invented numbers. 'The weakest decides' hides which thing is wrong and lets a cautious mark of ours paint a company that beats its plan as behind. The overall rating of a position is the deal lead's and the committee's judgment; the system supplies the readings. The headline field is in the contract and read by no page, and the watchlist and the roll-up need one status per reading.

**Set aside.** A blended score with weights in config. A verdict by the weakest figure. The practice and product views' badge in the card header: it repeats the badge of the first tile. Removing the headline field.

**To build** (small; calculations, API, static preview, documents). docs first: docs/08 section 11 rules 3 and 6. calc: the credit branch of underwritingComparison in packages/calc/src/underwriting.ts answers headline as returns.irrStatus; fixture 28; apps/worker-py/src/calc_check/underwriting.py (headline). contracts: the comment on underwritingComparison.headline. preview recordings; tests of the calc and the API for a loan.

**The rule the product applies.** The product gives the two readings from the comparison. It gives no overall rating of a position: a person does.

**The record to correct.** docs/decisions/0022 'Options considered' item 5. docs/08 section 11 rule 3 ('The status of EBITDA is the headline') and rule 6.

## BC-13. A sponsor's model may define EBITDA differently from its quarterly reports: should the system detect and show a difference in basis, or compare the two as given?

**Decided.** Detect and show, never adjust, and keep judging. It is check 7.4 of the rule of BC-8: at the entry snapshot's date the plan figure by rule 1 (the point's own, or a straight line, flagged) is set against the snapshot's EBITDA, revenue and net debt on record, each on its own; it differs when the gap is more than underwriting.checks.entryTolerance (0.02) of the figure on record; it is not checked, with the reason, when the plan has no figure at that date or the record lacks one. The result is shown to the person entering and the person confirming, on the card beside the source, under the drivers table (the planned bridge starts from the snapshot on record, not from the plan's own start), and it travels with the status to the watchlist message and the roll-up row. The plan is never rescaled and no basis label is typed.

**Why.** A sponsor's model usually runs on adjusted or pro forma EBITDA, so a gap of basis reads as behind plan from the first quarter and nobody learns why; the gap at entry can be established from data on hand. Earnings compared on a like basis is the principle the IPEV guidelines set for multiples, and it holds for plan against actual. Rescaling would invent numbers (rule 10).

**Set aside.** The control view's withholding of the status beyond the tolerance: the system can establish a gap at entry, not that the two bases differ for the life of the plan, and since adjusted models are the common case it would silence the judgement and the watchlist for most real positions. A typed basis label (nothing to compare it with). Requiring the plan to start on the snapshot date (sponsor plans are dated to fiscal year ends).

**To build** (small; calculations, configuration, API, pages, static preview, synthetic data, documents). Built as part of BC-8's rule, fixture and cross-check (cases: on the tolerance, beyond it, no plan figure at the date, a straight-line figure). config: underwriting.checks.entryTolerance 0.02. contracts: the entry check inside underwritingCaseVersion.checks. web: the words on the review step and the card, and one sentence in progressNotes in apps/web/src/pages/deal/underwriting.ts. synthetic: one new scenario underwriting_basis_gap (an ordinary case whose first plan point holds EBITDA 12% above the entry snapshot), placed after the existing scenarios so no host moves, by the existing host rule; verify.ts asserts it differs on 7.4 and that every other seeded case ties; docs/14 section 12.

**The rule the product applies.** Where the plan has a figure at the entry snapshot's date, the product sizes the gap to the record and says it at entry, at confirmation and beside every status that rests on the plan. A person decides what it means and fixes it by the existing paths: a corrected case (a new version) or a correction of the snapshot through its own workflow.

**The record to correct.** docs/decisions/0022 Consequences line 60 (compared as given becomes detected and shown). The comment in migration 0021 that plan figures are on the basis the actuals use is answered in docs/03 (checked at entry, not assumed). docs/08 section 11 rule 4 gains the sentence on where the planned bridge starts.

## BC-14. Is refusing every currency other than US dollars the right behaviour for a base case in the prototype?

**Decided.** Yes, and it stays. The gap on the other side of the comparison is closed: a position not held in US dollars, or whose approved quarters are not in US dollars, gets no comparison, with the reason not_usd said in words on the card, and a base case cannot be recorded on a position not held in US dollars (422). Nothing is converted.

**Why.** docs/03 section 1 keeps the prototype in US dollars and says mixed-currency math must fail loudly. The case is held to US dollars by a constraint, but nothing reads the currency of the position or of its quarters, so a dollar plan can today be set silently against figures in another currency. The valuation suggestions already bar this with the same reason.

**Set aside.** The practice view's nothing to build: it did not see that the position side is unchecked. A case in the currency the company reports in, compared without conversion: right for later, when the book holds another currency. Conversion at a rate: it needs a rate source, a new connector, which is not the build's to add.

**To build** (small; API, pages, static preview, documents). contracts: UNDERWRITING_NOT_CALCULABLE gains not_usd and UNDERWRITING_REFUSALS a sentence for a position not held in US dollars. api: UnderwritingService.create and read load core.investment.currency and the currency of the approved quarters (apps/api/src/portfolio/loaders.ts, loadOperatingRows) and apply the test of packages/workflows/src/controls-suggestion.ts. web: the card's words. preview twin. tests: an API test with a position held in another currency (create refused, the read gives the reason, nothing compared). No schema change.

**The rule the product applies.** From the currency of the position and of its approved quarters the product refuses the record and the comparison with a reason. Nothing goes to a person.

**The record to correct.** docs/decisions/0022 'The record' (US dollars only) and 'Left out for now' become decided: refused on both sides. docs/11 row E14.

## BC-15. Should a base case hold and be compared on net IRR and MOIC as well as gross?

**Decided.** Gross only, as built. A base case holds and is compared on the gross MOIC and the gross IRR. Underwritten net figures are added to the case only when a net return of a position exists to set them against (fee and carry inputs and new math under rule 12), not before.

**Why.** A sponsor's base case for a co-investment is stated gross at the deal level, so gross against gross is the like comparison; the ILPA templates keep gross and net apart for the same reason. No net return of a position is worked out anywhere, and a field with nothing beside it invites a reader to set it against gross.

**Set aside.** Optional net fields shown without a comparison. Building net returns of a position first: a feature of its own, decided when it is asked for.

**Stands as built.**

**The record to correct.** docs/decisions/0022 'Left out for now': net returns become decided as gross only, with the condition above. docs/09 base case line (87 today) and docs/11 row E14.

## BC-16. Should a position hold more than the base case (a downside, an upside) and be shown between them?

**Decided.** No: one base case per position and case date, as built. If a downside is ever wanted it is a labelled scenario drawn beside the base case, and the base case stays the only case judged.

**Why.** The owner asked for the base case, and monitoring against the base case is the norm. More cases are more yardsticks to choose from and triple what the deal team types, and nothing in the product reads a downside.

**Set aside.** A scenario label with the unique index widened. Two extra downside figures on the base case.

**Stands as built.**

**The record to correct.** docs/decisions/0022 'Left out for now': a downside case becomes decided as not held. docs/11 row E14.

## BC-17. Should a position that is behind its base case be put on the watchlist by rule?

**Decided.** Yes, as one more watchlist rule, for held equity and continuation vehicle positions only. Flag behind_plan, severity watch, when the EBITDA of the current quarter stands at or below minus watchlist.ebitdaBehindPlanPct (0.15) against the plan of the entry case, read from the same comparison the card shows. The message carries the two figures, the case judged, the limit and, when they apply, the straight-line flag (BC-2) and the entry gap (BC-13). No flag where there is no status (no case, a Draft only, the plan not started or ended, a missing figure, not in US dollars): those are listed on the roll-up and never counted as clear by this rule. No flag for loans. It is worked out for each reader inside the watchlist read, so a walled position's flag stays inside its wall, and no report or package prints it (the guard test of BC-3).

**Why.** EBITDA well under plan is a standard watchlist trigger for an equity position, and a system that knows a position is 20% under plan and leaves it off the list is not doing the work. The limit must be wider than 'behind' or most of the book is listed: five of the eight judged seeded positions are more than 5% behind. In the example of docs/08, 40.5m against 43.64m is 7.2% under: behind, not flagged; 36.0m would be 17.5% under: flagged.

**Set aside.** The product view's second rule for loans on the IRR gap: a loan's IRR gap moves with our own mark, which the markdown rule already judges, and a credit watchlist runs on covenant, payment, leverage, maturity and markdown (the unbuilt ones are EE-21). The card's 5% band as the trigger. Behind for several quarters in a row (it needs stored statuses; the comparison is worked out on read).

**To build** (medium; configuration, API, pages, static preview, documents). config: watchlist.ebitdaBehindPlanPct 0.15, no default in code. contracts: watchFlagCode gains behind_plan (packages/contracts/src/schemas.ts). api: apps/api/src/analytics/analytics.service.ts (Thresholds, evaluateFlags, a batched loader of the entry cases and their points beside loadOperatingRows; the quarter chosen by entryAndCurrent and the figure by planMetrics, as the card has them). web: the thresholds list of pages/portfolio/Watchlist.tsx in the reader's units; Home counts. preview route and recordings. tests: apps/api/src/test/analytics.test.ts for each condition and for the wall (counts outside the wall do not move), config.test.ts, Watchlist.test.tsx.

**The rule the product applies.** Each time the watchlist is read the product judges every held equity position the reader can see against its entry case and flags those at or beyond the limit, saying why in the flag. It needs the Confirmed entry case, the current quarter and the config limit. A person reads the list and decides what to do about the position; nothing is written to a financial record.

**The record to correct.** docs/decisions/0022 'Left out for now': the watchlist flag becomes decided and built. docs/04 M9 (watchlist rules). docs/09 base case line and docs/11 row E14.

## BC-18. Should the platform show how the book stands against its base cases across positions?

**Decided.** Yes: an Analytics tab 'Against plan' (/analytics/against-plan), internal only and never in a reporting package. One row per equity, continuation vehicle and credit position the reader can see: the case judged and its label (BC-1), its source kind (BC-5), its state (BC-4), the company reading (EBITDA variance and status, with the straight-line and entry-gap flags), the revenue and net debt statuses, the return reading (IRR gap and status; for a realized position the MOIC status), the share of planned time passed, and whether the case's checks tie (BC-8). Counts by company reading and by return reading, never summed together, each with invested capital, and with NAV where every held position counted has a Locked mark (otherwise missing, with its reason). A position with no comparison is counted in a named group of its own (no case: expected or missing; draft waiting; no standing case; entry plan ended; not in US dollars; not calculable, by reason) and never as on plan. A filter 'needs a person' (missing, draft waiting, no standing case, held past the end of every Confirmed plan, a check that differs) is what the deal team's work list line opens. Each reader's rows and counts are over what that reader can see.

**Why.** Performance against underwriting is a standing page of a portfolio review, and without it someone opens every Performance tab to learn where the book stands. The inputs are already loaded in batches for the value creation view and the comparison is a pure function over them. It is also the one place the product puts what it cannot settle in front of a person.

**Set aside.** A weighted score of statuses (new math on invented weights). A line in a client or weekly report (it would make the base case a figure a client could see and bring rule 5, rule 6, SEC-9.3 and SEC-9.4 into play, undoing BC-3). The product view's 'last quarter' column (the as-of date already moves the whole page).

**To build** (large; calculations, API, pages, static preview, configuration, documents). docs first: the roll-up rule in docs/08 (counts and sums only, the pooled NAV rule of section 8), a new golden fixture (next free number) and the Python cross-check, with the property that it adds up over any split. calc: underwritingRollup in packages/calc. contracts and api: GET /api/v1/analytics/underwriting?asOf= with the roles of the value creation route, one audit event, batched loads (loadInvestmentsWithMetrics, loadOperatingRows, the cases); apps/api/openapi.json. web: the tab under apps/web/src/pages/analytics with its table and the filter in the address, apps/web/src/app/nav.ts, the work list line of config/role_focus.json (BC-4). preview: the route twin and a probe walk. tests: API counts by actor with the walled position; a position with no case is never in 'on plan'; a browser journey.

**The rule the product applies.** On each read the product works out the comparison and the state of every position the reader can see and counts them. People are sent only the filtered list: record a case, confirm a Draft, record a re-underwriting, look at a case that does not tie.

**The record to correct.** docs/decisions/0022 'Left out for now': the roll-up becomes decided and built. docs/04 M13 and M20. docs/11: a new capability row beside E14. docs/09 base case line.

## BC-19. When a loan's yield to maturity is missing, should the card say which reason applies?

**Decided.** Yes: the yield says why it is missing, from the one function, on both the Credit terms card and the base case card. The reasons are past_maturity, no_priced_quarter (no approved credit row with a fair value and par on or before the date), non_positive_fair_value, unknown_payment_frequency and no_single_rate. 'Not calculable this quarter.' goes from the yield tile.

**Why.** Decision 0022 says a figure that cannot be worked out says why, and every other figure of the comparison does. A held loan past its maturity is a credit event that 'not calculable this quarter' hides, and the words are untrue, since the quarter is not the cause. The seed has the case on a card: INV-0013 matured on 2024-10-22 and is still held.

**Set aside.** Passing only pastMaturity through to the base case read (one reason of five, and a second place for the rule). Leaving the placeholder alone.

**To build** (small; calculations, API, pages, static preview, documents). docs first: docs/08 section 10, the 'Null when' column of the yield row. calc: yieldToMaturity in packages/calc/src/credit.ts answers a reason with a null; packages/calc/fixtures/14_credit_yield.json, one case per reason; apps/worker-py/src/calc_check/credit.py. api: creditYieldToMaturity in apps/api/src/performance/performance.service.ts. contracts: yieldNotCalculable on the credit terms detail (schemas.ts) and on underwritingComparison; openapi. web: yieldTiles in pages/deal/underwriting.ts and the Credit terms card ('The loan is past its maturity of <date>.'). preview route. tests: an API test on the seeded loan past maturity. Built with BC-9.

**The rule the product applies.** The one function that works out the yield answers the reason when it cannot, and both cards say it. Nothing goes to a person; the watchlist's maturity rule already lists the loan.

**The record to correct.** docs/08 section 10. docs/decisions/0022 'The calculation' (the list of reasons). The session log's line 533 is answered by a new entry.

## BC-20. Should the synthetic data carry a loan marked below the reported value, or are the fixture and the API test enough?

**Decided.** Yes, one is seeded, in the same dataset change as BC-8. Scenario loan_marked_down is applied to the first held loan in dataset order that is inside its term and has been held a year or more (INV-0009 in the small profile under seed 42): its latest Locked mark becomes 90% of that quarter's reported fair value, to the cent, and every earlier mark stays as it was. It is drawn from no random stream, so no other draw moves. Its card then reads the IRR behind plan and shows the two labelled yields of BC-9, and the dataset check asserts both. The digest of the dataset without the base cases is set again once, with the difference shown in the commit to be that mark, what the generator derives from it and the scenario log.

**Why.** Without it no seeded page, recording or dataset check ever shows the second yield of BC-9 or a loan that is behind plan because of our own mark: every seeded mark equals its reported fair value to the cent. A credit book with no mark below the reported value is not a real book. The cost named for leaving it out, that recorded totals move, is paid once, together with BC-8's change and the rebuilt recordings.

**Set aside.** The control and product views' not seeded: their reason was the cost of moving totals, and the proof they point to (fixture 28 and the API test) stays but puts nothing in the demo. The practice view's new position of its own: more generator work and a changed position count for the same card. Proof only in the browser journey.

**To build** (medium; synthetic data, static preview, documents). synthetic: tools/synthetic/src (the scenario applied after the valuations are built; the scenario log), verify.ts (the loan reads behind on its IRR and carries two yields), docs/14 sections 3 and 12 ('No marked-down loan is seeded' goes), the pin of the dataset without the base cases in tools/synthetic/src/underwriting.test.ts set again. preview: recordings and the probe line for the loan. tests: the API tests that read INV-0009 follow the dataset's own oracle; any fixed total that moves is updated in the same commit.

**The record to correct.** docs/14 section 12 'A loan case', last sentence, and the scenario list of section 3. The session log's line 534 is answered by a new entry.

## BC-21. Should the form check a plan's revenue against the unit bounds before it sends, or is the API's refusal enough?

**Decided.** As built: the API is the one place the revenue bounds are checked, and the form does not check them. The review step already shows every figure in full before it is sent, and the refusal names the row and gives the bounds in the form's own unit. If earlier feedback is ever wanted, the only allowed shape is the read answering the bounds and the form calling the shared underwritingBodyIssues; the web app never holds its own copy of a threshold.

**Why.** A figure typed in the wrong unit is caught twice before it can be saved, and the threshold stays in one place (rule 9).

**Set aside.** The product view's bounds answered with the read now: it keeps one rule in one place, but adds a contract field for a third catch of an error two catches already stop.

**Stands as built.**

**The rule the product applies.** The API refuses a plan point whose revenue is outside the config bounds and never guesses the unit. The person retypes it.

**The record to correct.** The session log's line 566 ('Not taken, and why') is answered as decided in record 0025 and a new session log entry.

## BC-22. Should the database itself move entered_at on every edit of a Draft, or is it enough that the API always sets it?

**Decided.** As built: the API sets entered_at from its injected clock on every edit, and the database does not require it to move.

**Why.** The two-person rule rests on entered_by, which the database enforces. The history table and the audit event already carry the database's own time and actor for every change, so the true time exists whatever the API wrote. docs/17 section 4 gives the clock to the application, and a database rule would disagree with a fixed clock in tests.

**Set aside.** A trigger that sets entered_at to the transaction time, or one that requires it not to go back.

**Stands as built.**

**The record to correct.** The session log's line 567 is answered as decided in record 0025 and a new session log entry.

## BC-23. The generator refuses the small profile under seed 14 because the scenarios do not fit: should scenarios be allowed to go missing or share a position, or is refusing right?

**Decided.** Refusing is right, as built: a scenario that no position can carry is left out, the check reports it and the generator refuses that seed; scenarios never share a position and none is bent to fit. Seed 42 in both profiles must carry every scenario. After the dataset change of BC-8, BC-13 and BC-20 the list of passing small-profile seeds in the generator's test is derived again.

**Why.** A check that passes by dropping what it checks is worse than one that refuses, and a card that shows two scenarios at once makes both tests ambiguous. Nothing in the product depends on a seed other than 42.

**Set aside.** A warning in place of a failure on small datasets. Scenarios sharing a position. More positions in the small profile (it moves every small dataset).

**Stands as built.**

**The record to correct.** docs/14 section 12, the paragraph after the scenario list: the counts and the list of seeds are stated again after the dataset change. The session log's line 569 is answered as decided.

## BC-24. The feature is far over the target of about 800 changed lines for one pull request: how is it opened for review?

**Decided.** Settled by what happened: the feature reached main inside pull request 18, merged with a merge commit on 2026-11-19 at the owner's word, with pull requests 22 and 24 after it, so nothing of it waits for review as a pull request. What this theme's decisions change is opened as separate pull requests in build order, rules first (docs/08, calc, fixtures, the Python check), each as near the target as its slice allows. The pull request that carries the database guard, the source constraint and the history policies (BC-3, BC-5, BC-26) is opened by itself and says it touches row-level security, so the second human review SEC-17.3 asks for can be given. Merging stays the owner's act. The standing rule for landing large features is stated once, under PL-24 and EE-52.

**Why.** The branch is level with main and its history is in main, so the question as asked no longer has an object. The follow-up slices are small enough to meet the target, and the access changes deserve a request of their own.

**Set aside.** Cutting the merged feature again into one pull request per slice or per layer: there is nothing left to cut.

**Stands as built.**

**The record to correct.** docs/handoff/README.md: the row 'Pull request 18: Open. Not merged' in section 1, section 5 and the first bullet of section 8 are stale since the merge. The session log's line 568 is answered by a new entry.

## BC-25. The published preview and the site's demo media were made before the base case card existed: when are they rebuilt and published?

**Decided.** The published demo already shows the card: the demo artifact (Version 22) was rebuilt from main and republished on 2026-11-19, and the website's private preview with it. The site's screenshots, videos and brochures are older than the card and than the new look; they are recorded once, not twice: after the decisions of this theme that change what a seeded card shows (BC-1, BC-2, BC-6, BC-8, BC-9, BC-20) and the Against plan tab are built, in the one media run PL-12 schedules. After each built slice the build rebuilds the preview, runs its probe and republishes the demo artifact, as the handoff describes. The preview guide gains a walkthrough of its own for the base case. The website itself goes out when the owner merges to main.

**Why.** Recording before the seeded cards change means recording twice, and the media also has to follow the UI pass. The preview half of the question is settled by the republish.

**Set aside.** A media run now and another later.

**To build** (small; static preview, website, documents). preview: a walkthrough 'Against the sponsor's base case' in apps/web/src/components/PreviewGuide.tsx (a position ahead of plan; the re-underwritten one with both readings; the corrected one with the check that would have caught it; the marked-down loan with its two yields; the Against plan tab), in place of the one step under Monitoring, with its probe walk in apps/web/scripts/probe-preview.mjs. site: the media run through the apps/site scripts, with PL-12, never through the site build used for a preview republish.

**The record to correct.** docs/handoff/README.md section 7, second bullet (the media list now waits on this theme's build). The session log's line 542 is answered by a new entry: the preview shows the card since Version 22.

## BC-26. Should the base case history tables follow the wall of their position, instead of being read by role alone?

**Decided.** Yes: history follows the wall of its record. For the two base case history tables the read policy keeps its three roles (operations, approver, auditor) and adds the visibility of the position, read from the row image because a plan point can be deleted: mon.underwriting_case_history by pb.investment_visible((row_image->>'investment_id')::uuid), and mon.underwriting_case_point_history by pb.underwriting_case_visible((row_image->>'case_id')::uuid). It is done in the one migration that walls the history of every walled record (the same decision as VS-14), with the access matrix to match. It narrows who reads and adds no role, so it is the build's to take. An auditor who must read a walled record's history is named a member of its wall. No route may read a history table before this is in.

**Why.** SEC-5.1 makes the database a line of its own and SEC-5.3 says only named users see a walled record. Today operations, approvers and auditors outside a wall can read the full row image of a walled position's base case, figures and people included, while decision 0022 says it is invisible outside the wall. An information barrier covers every copy of the data. Found beside it, for the same cross-cutting decision and not decided here: audit.event is also read by role alone and reaches a route, so the audit list names a walled position's base case events, their actor and their reason to four roles outside the wall.

**Set aside.** Walling only the history of tables added since walls existed (two rules for one thing). Leaving it and only forbidding routes (one line where SEC-5.1 asks for two). Waiting for the owner, as decision 0023 recorded: the change only narrows.

**To build** (small; database, documents). db: in the migration of VS-14 (next free number), history_read on the two tables as above, and audit.add_history taking the clause for tables to come. packages/db/src/rls/matrix.ts: mon.underwriting_case_history and mon.underwriting_case_point_history become 2 and 2 for operations, approver and auditor outside the wall (the open position's images, from 5 and 6), with a row for an approver inside the wall who reads all 5 and 6; pnpm test:rls. docs: decision 0022 SEC-5.1 and SEC-5.3 line.

**The rule the product applies.** The database decides each read of a history row from the reader's role and the wall of the position named in the row image. Nothing goes to a person.

**The record to correct.** docs/decisions/0022 'SEC IDs affected', the SEC-5.1 and SEC-5.3 line (what was true of history and what is true now). docs/decisions/0023 'Open for the owner' item 12 becomes decided. The comment above the history rows of packages/db/src/rls/matrix.ts ('reads like every history table').

## BC-27. Do the remaining recorded differences from the written design stand as built, and does the record stop calling the feature a first draft once its questions are decided?

**Decided.** All five stand as built: (1) the database enforcing more than the design asked, extended by BC-3 to the role of each move; (2) the reason no_invested_capital; (3) no single ETag on a read that lists versions, each version carrying its row version; (4) rates typed in percent and the last plan row being the planned exit; (5) withdrawing a Draft with one deal team member, and retiring a Confirmed case with one approver and a reason, the retirement now said on the card and counted on the roll-up (BC-1, BC-18), so it cannot quietly change the case a position is judged by. The record stops calling the feature a first draft: decision 0022 is accepted and decided, its open list rewritten as decided with each reason and the choice set aside, pointing at decision record 0025.

**Why.** Each difference is a stricter or clearer form of the design and is already in docs/08, docs/17 or docs/18. A retirement creates no figure and is audited with its reason; what it lacked was being visible where the comparison is read. A record that still says 'for the owner to change' after the owner said to decide is wrong.

**Set aside.** A second person for a retirement: with the retirement shown on the card and the roll-up, a second approver adds a queue for a correction and nothing the audit trail and the page do not already give.

**Stands as built.**

**The record to correct.** docs/decisions/0022: the Status line (line 3), 'Left out for now' (line 53), Consequences line 62 and the whole of 'Open for the owner' (lines 81 to 90). docs/08 section 11, the last sentence of its first paragraph ('A first draft for the owner to change'). config/definitions.json underwriting._note ('a draft'). docs/decisions/README.md line 19. docs/09 base case line (87 today). docs/11 row E14. A new entry in docs/SESSION_LOG.md; earlier entries are left as written. docs/handoff/README.md section 4 once record 0025 exists.
