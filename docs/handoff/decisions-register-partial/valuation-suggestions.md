# Valuation suggestions

Part of the register of decided questions (decision 0025 (not written yet)). Decided 2026-11-25. 28 questions.

## VS-1. How does a fund commitment carry a mark, so that an approved fund-level capital account statement can raise a valuation suggestion?

**Decided.** As a position. Each pooled commitment (core.commitment with client_id null) has exactly one position: a core.investment row of deal_type.primary_fund on the same vehicle and sponsor fund, linked by a new nullable unique column core.commitment.position_id. Its mark is an ordinary mon.valuation on that position, through valuationMachine unchanged. A statement linked to that position is read by rule 12.1 as written (statement basis only: a fund position has no quarterly record, so no report rule can fire). A client-directed commitment gets no position in this build: its statement, like one that lists several investor accounts, links to no position and raises nothing, with the existing reason fund_commitment, whose sentence now says so. The portfolio company row that stands for the fund (convert.ts already writes one) is kept and recorded as a stand-in. Fund positions count in NAV, exposure and vehicle totals; every company-level reader leaves them out by deal type.

**Why.** Rules 5 and 7 leave one home for a mark: mon.valuation through the one workflow, which needs an investment row. Practice: an investor carries a fund interest at its share of the sponsor's reported net asset value (IPEV, valuing fund interests; the NAV practical expedient of ASC 820; the ILPA capital account is one roll per investor). docs/03 line 48 and docs/04 M9 already ask for it. Pooled only, because a position is read by every signed-in user outside a wall while a client-directed commitment is under the client rule, and every derivation runs as the system actor, which does not read client-directed commitments or their flows today: marking those would widen what a role reads. The reason shown is right whichever way that is settled later.

**Set aside.** A valuation on the commitment: changes mon.valuation, which the accounting layout reads. A separate balance record: a second valuation workflow. Keep as built, or let a suggestion name a commitment: no mark. Practice and product lenses wanted client-directed commitments marked now behind a narrowing clause on core.investment: lost, since the system actor would still have to read client-directed flows (principle b). Product's separate link table: lost to one column, since core.commitment is not an accounting table.

**To build** (large; documents, calculations, database, workflows, API, pages, static preview, synthetic data). Docs and tests first: docs/08 rule 12.1 (applies to a fund position; the ending balance is net of accrued carried interest when both are printed), docs/18 sections 6 and 14, docs/03, docs/14. db: one migration: core.commitment.position_id (uuid, null, unique, references core.investment) with a trigger (the position is deal_type.primary_fund on the same vehicle and sponsor fund; the commitment has no client); a narrowing of read_visible on doc.document, doc.extraction_run and stg.extracted_value so that a capital account statement linked to no position, whose sponsor fund has a client-directed commitment, is read only by a role that reads every client, an entitled investor relations user and the system actor (a definer function); classification and READ_MATRIX rows. api: one function that opens the position of a pooled commitment, called by apps/api/src/pipeline/convert.ts, which now writes the core.commitment row with it when a primary fund deal closes; one reader of the approved flows of a position (investment_id, or commitment_id of its commitment) used by apps/api/src/suggestions/sources.ts, loadFlowsAndValuations in apps/api/src/portfolio/loaders.ts and apps/api/src/portfolio/commitments.ts; the commitments board shows the Locked mark with its date, the suggested mark and the statement's status. workflows: suggestionBar passes deal_type.primary_fund; EQUITY_DEAL_TYPES unchanged. Readers: one test each saying which side it is on (NAV series, vehicle totals, exposure and packages include fund positions; value creation, base case, quarterly monitoring rows, the map and deal fit peers leave them out). synthetic: a position per pooled commitment with an id derived from the commitment's; one fund statement per pooled commitment with the five balance lines from a NAV stream of its own; the multi-account statement kept as an example; the byte pin of docs/14 line 110 updated on purpose. ai: capital_account_extraction version 2, evals. preview twin. web: the fund_commitment sentence.

**The rule the product applies.** The system links a fund statement to a commitment position when it names exactly one of our accounts and that commitment is pooled (VS-9), works out the value by rule 12.1 with both checks against the commitment's own approved flows, and shows the workings. A person gets a statement that does not come to exactly one account, every accept and both approvals. A client-directed account and a several-accounts statement get the reason and no value.

**The record to correct.** docs/decisions/0023 lines 14, 65 and item 1 (line 103); docs/04 lines 51, 148, 176 and 183; docs/11 rows E4 and E15; docs/18 section 14 'None when' first bullet (line 123); docs/03 lines 48 and 132; docs/handoff/README.md section 10 item 5; a line appended to docs/SESSION_LOG.md.

## VS-2. In what order are the sources tried when more than one is on hand for a position and quarter?

**Decided.** As built: one list in config for every deal type, the capital account balance first, then the report bases; the first source with a value is the suggestion, the others sit beside it as cross-checks, nothing is blended. One change: a source whose basis, value and inputs a person dismissed steps aside. The suggestion is then the first source in the order with a value that was not dismissed in that form; the dismissed one stays beside it as a cross-check marked dismissed; and a dismiss command derives the quarter once more in its own transaction, so the next source opens at once. When every source with a value was dismissed nothing is raised (dismissed). The on_valuation rule is unchanged. The bases decided under VS-3 and VS-5 take their places: statement, sponsor's holding value, equity value, multiple held, rolled-forward balance.

**Why.** The order follows how direct the evidence is: the sponsor's stated value of our own interest ranks above an estimate built from company figures (IPEV), for every deal type. Verified in code: derivationStep is handed one selection and answers none when it was dismissed, so a dismissed statement silences the report rules for its quarter, and operations would type an indication by hand with no source sealed and nobody barred. The system should offer the next source and prove it (principle d).

**Set aside.** An order by deal type: no rule behind it. The newer document first: two sources for one quarter speak for one date. The statement as the only source: drops the owner's second ask. Practice and product lenses said no code change: lost to the control lens's finding, which the code confirms. The build's earlier review point 17c (no set-aside option) is replaced by this.

**To build** (medium; workflows, API, pages, static preview, documents). workflows: selectSuggestion and derivationStep in packages/workflows/src/controls-suggestion.ts read the decided suggestions and skip a dismissed reading; CrossCheck gains dismissed; suggestionSettings takes the longer list; cases in controls-suggestion.test.ts. api: dismiss in apps/api/src/suggestions/suggestions.service.ts derives in approval mode after the decision is written; API test (statement of 7,810,000.00 dismissed, the report-based 7,831,632.54 opens with the dismissed value beside it; dismiss that too and none is left). preview: apps/web/src/preview/routes/suggestionDerivation.ts and valuationSuggestions.ts. web: the cross-check line says dismissed. docs/18 section 14: the '(new) to Open' row and 'What a derivation does'.

**The rule the product applies.** The system picks the source by the configured order and skips a form a person dismissed; it shows which source it took and the others beside it. A person never chooses a source: a person accepts or dismisses.

**The record to correct.** docs/decisions/0023 Options 2 (line 23) and item 2 first sentence (line 104); docs/18 section 14 lines 120, 128 and 135; the words 'a draft set' in config/definitions.json line 88.

## VS-3. Are the two report rules (12.2 and 12.3) the right set, and is the company's equity value enterprise value less net debt or the equity the report states?

**Decided.** Rules 12.2 and 12.3 stay, and equity is enterprise value less net debt; the record's total_equity is never used. Two additions, tests first. (1) Rule 12.6, the sponsor's holding value, basis sponsor_holding_value, second in the order: S = M0 x F1 / F0, where F is fund_fair_value as accepted or typed in the approved report run that the quarter on record names, for the reference mark's quarter and for the new one (read from the runs' final values; no column is added to mon.quarterly_performance). The source is on hand only when the new quarter's run has an accepted fund_fair_value. No value, in this order: no_reference_mark; flows_since_reference_mark; no_reference_holding_value (no accepted F0 for the mark's quarter, or F0 at or below zero); no_holding_cost (fund_cost not accepted for either quarter); sponsor_holding_changed (fund_cost differs between the two quarters, in dollars to the cent); value_not_positive. Its method is valuation_method.report_indication. (2) Rule 12.3 gives no value when the reference mark reports for a quarter more than valuationSuggestions.heldMultipleMaxAgeQuarters (config, 1) before the new one: reason reference_mark_too_old, after flows_since_reference_mark.

**Why.** total_equity may be book equity, which is not a fair value. Rule 12.2 is a calibration to the last approved mark, a term IPEV uses. The report schema already reads fund_fair_value and fund_cost, a person accepts them, and no rule reads them: the sponsor's own fair value of the holding we sit beside is closer evidence than enterprise value less net debt, which ignores the capital structure. A multiple held for more than a quarter is not a multiple at the measurement date (IPEV).

**Set aside.** The equity a report states: book equity. Dropping rule 12.3: a report with no valuation page would then give nothing to start from. Report rules as cross-checks only: leaves a quarter with only a report blank. Control lens (add nothing now): lost by principles c and d, since reviewed figures sit unused and two lenses asked for the rule.

**To build** (medium; documents, calculations, configuration, database, workflows, API, pages, static preview, synthetic data). Docs and tests first: docs/08 section 12 (rule 12.6, the age limit in 12.3, the reason order), golden fixture 32 for 12.6, an age case in fixture 30, property tests, apps/worker-py/src/calc_check/suggestion.py. calc: holdingValueMark in packages/calc/src/suggestion.ts; SUGGESTION_BASES, SUGGESTION_METHODS and SUGGESTION_REASONS in terms.ts. config: valuationSuggestions.sourceOrder with the new basis, heldMultipleMaxAgeQuarters. db: one migration widening the basis check of mon.valuation_suggestion (shared with VS-5). workflows: ReportOnHand gains the holding value and cost with their sources; readSources; reviewers by key. api: apps/api/src/suggestions/sources.ts reads both quarters' runs; contracts enum. synthetic: check that fund_cost holds across a position's quarters in tools/synthetic/src/documents.ts unless a scenario says otherwise. web: labels and the workings card. preview twin.

**The rule the product applies.** The system picks the report rule the accepted figures allow and names it; a missing input gives its reason and no value. A person judges whether the indication is a fair value, at accept and at both approvals.

**The record to correct.** docs/decisions/0023 item 2 (line 104, 'The two report rules are a draft set') and Consequences line 74; docs/08 line 202 and rules 12.2 and 12.3 (lines 215 to 217); docs/SESSION_LOG.md line 616 (append).

## VS-4. When a statement's own lines do not add up, or its contributions to date differ from the approved contributions on record, is its value suggested with a flag or held back?

**Decided.** Suggested with its flags, never held back. Four changes. (1) accept and applyToDraft require a reason when the lines do not tie (ties false) or the contributions differ: a new precondition of valuationSuggestionMachine on the record key checkFailed. The reason is kept in mon.valuation_suggestion.decision_reason and in the audit event, not in the Draft's keys. (2) Both check results as accept saw them are written on the Draft: suggestion.check.ties (true, false or not_checked), .tieDifference, .tieToleranceUsd, .contributions (agree, differ or not_checked), .contributionsStatement, .contributionsRecord and .contributionsDifferencePct, so the lock hash covers them and the version screen words them. (3) The contributions check compares T with a band of our record: it agrees when R1 x (1 - t) <= T <= R2 x (1 + t), where R1 is the approved contributions, R2 is contributions plus approved fees and expenses on or before the period end, and t is contributionsTolerancePct; outside the band it differs, measured from the nearer edge. (4) The statement prompt answers net_gain_loss only when the statement prints one total for everything between the two balances other than contributions and distributions, otherwise null, so the roll has no answer instead of a false failure.

**Why.** The ending balance is the sponsor's own figure, so holding it back punishes a correct statement whenever our record is the late one. But today a failed check can be lost on the way to a Locked mark: accept is not gated, the Draft's keys carry no check result, and the checks are worked out again at each read from a record that moves. The platform's own pattern for a failed reconciliation is a stated reason (SEC-9.5), and the lock should cover what the mark rests on (SEC-9.3). A fee notice books flow_type.fee while a sponsor's statement counts capital called for fees among contributions (the ILPA roll shows fees as their own lines), so the built check flags a correct statement.

**Set aside.** Hold the value back (the record's alternative; the practice lens for a wide gap, behind a second threshold): the system cannot establish which side is wrong, the statement or our own record, so a person decides with both figures in front of them, and the reason and the sealed result carry it to both approvers. The reason among the Draft's keys (practice and product lenses): free text a person typed does not belong in the lock text every reader of the valuation reads. A data exception per failed check: a second queue for the same decision. A batch accept of unflagged suggestions is a page convenience left to the backlog.

**To build** (medium; documents, calculations, workflows, database, API, pages, static preview). Docs and tests first: docs/08 rule 12.1 (the band) and worked example 8, fixture 29, the Python cross-check. calc: contributionsCheck in packages/calc/src/suggestion.ts takes the record with fees. workflows: SuggestionSources gains recordContributionsWithFees; suggestionDraftKeys writes the check keys; machines.ts accept and applyToDraft take the precondition, with rejection tests in machines.test.ts; docs/18 section 14 table. db: one migration relaxing the check at migration 0023 line 88: a dismissal has a reason, an acceptance may, Open and Superseded have none. api: sources.ts sums fees and expenses (summarizeFlows); suggestions.service.ts passes checkFailed and the reason and seals the keys from suggestionReading; the command body takes an optional reason for accept and applyToDraft. ai: capital_account_extraction version 2. web: the confirmation asks for the reason; suggestionFacts words the check keys; ValuationDetail.tsx shows the reason to the roles that read suggestions. preview twin.

**The rule the product applies.** The system decides whether the lines tie and whether contributions sit inside the band of our own record, shows both figures, and seals the results on the Draft. It needs the accepted lines and the approved flows of the position. With a failed check a person must say why the value still stands, or dismiss. The system holds nothing back.

**The record to correct.** docs/decisions/0023 Options 4 (line 25), item 3 (line 105) and Consequences line 72 ('None of them blocks'); docs/08 lines 211 to 213; docs/18 section 14 lines 114, 115 and 147; docs/SESSION_LOG.md line 577 (append).

## VS-5. When cash has moved on the position since the last Locked mark, does a report-based rule give no value, or roll the scaled mark forward by the flows?

**Decided.** Three parts. (1) The report rules (12.2, 12.3 and 12.6) give no value, with the reason flows_since_reference_mark, and a scaled mark is never rolled forward. (2) Only a flow that can change our stake counts: flows whose type is in valuationSuggestions.stakeNeutralFlowTypes (config: flow_type.fee and flow_type.expense) are left out; the workings list each flow that stopped the rule (date, type, amount). (3) Rolling forward for cash is a rule of its own for a mark that rests on a capital account balance: rule 12.7, basis rolled_forward_balance, last in the order. S = M0 + C - D, where M0 is the latest Locked mark of an earlier quarter and only when its sealed keys name the basis capital_account_balance or rolled_forward_balance; C is the approved contributions and D the approved distributions and recallable distributions dated after M0's period end and on or before the new quarter end. It is on hand only when no statement is on hand for the quarter and the statement at the head of the chain (a key carried forward on each such mark) is at most valuationSuggestions.rollForwardMaxAgeQuarters (config, 2) quarters back. It is derived as the system actor when operations generate the quarter's expected documents, names the run and document of that statement, carries a method of its own (VS-6), and is replaced by the statement when one is approved.

**Why.** Checked by hand: a mark of 10,000,000 for 10% of 100,000,000; the company raises 20,000,000 and grows 6,000,000. If we took part pro rata the true value is 12,600,000, which scaling alone gives and scaling then rolling overstates at 14,600,000; if we did not, it is 10,500,000 and both are wrong. The record cannot say which case a flow is, so a person looks. A fee or an expense buys or sells none of the company, yet today one fee notice makes every report-based suggestion of the position not calculable. Practice for a quarter whose statement has not arrived is the last reported net asset value adjusted for calls and distributions since (IPEV, valuing fund interests; the NAV practical expedient), which fits the capital account basis and not a scaled mark; an adjusted NAV is an estimate and says so in its method.

**Set aside.** Roll the scaled mark forward by the flows (the record's alternative): wrong in both common cases. A share-of-the-mark threshold: it cannot tell a pro rata raise from a sell-down. Control lens: no roll-forward rule at all; practice and product lenses: a later slice. Decided now as its own rule, so a fund position (VS-1) has an indication between statements.

**To build** (large; documents, calculations, configuration, database, workflows, API, pages, static preview). Docs and tests first: docs/08 rule 12.2 and 'Which marks and flows count', new rule 12.7; fixture 31 (each flow type at both edges of the window), golden fixture 33 for 12.7; apps/worker-py/src/calc_check/marks.py and suggestion.py. calc: hasFlowBetween takes typed flows and the neutral list; rolledForwardMark. config: stakeNeutralFlowTypes, rollForwardMaxAgeQuarters, sourceOrder. db: the basis check (the migration of VS-3). workflows: referenceOnHand takes typed flows and the reference mark's sealed keys; readSources adds the basis. api: apps/api/src/suggestions/sources.ts passes flow types and reads the reference mark's inputs; ExpectedDocumentsService.generate calls the derivation in approval mode for the held positions of the quarter; the reading returns the flows in the window. web: the flows_since_reference_mark sentence lists the flows and says a statement for the quarter settles it; labels. preview twin. Reporting: a package line whose Locked mark carries the rolled-forward method needs a footnote; its text and rule belong to the reporting packages decisions.

**The rule the product applies.** The system decides from the flow types whether cash since the mark could have changed our stake. When it could, the report rules give the reason, the flows are listed, and a person prepares the mark or waits for the statement. Between statements the system rolls a statement-based mark forward for approved contributions and distributions and labels it as that. It needs the approved flows and the sealed keys of the reference mark.

**The record to correct.** docs/decisions/0023 Options 5 (line 26) and item 4 (line 106); docs/08 rule 12.2 (line 215) and line 223; docs/18 section 14 '(new) to Open' row and 'When it runs' (line 141).

## VS-6. Which valuation method does a draft opened from a suggestion carry?

**Decided.** Four labels, by distance from what the sponsor stated. capital_account_balance (a fund position included): valuation_method.sponsor_mark, 'Sponsor mark'. sponsor_equity_value and sponsor_holding_value: valuation_method.report_indication, 'Indication from sponsor report'. held_multiple: a new term valuation_method.held_multiple_estimate, 'Estimate at the multiple held'. rolled_forward_balance: a new term valuation_method.rolled_forward_statement, 'Sponsor statement rolled forward'. Operations may still change the method on the Draft.

**Why.** The method is in the lock text and is what approvers and an auditor read. Rule 12.3 rests on the sponsor's EBITDA and a multiple we held: calling it an indication from the sponsor's report says the sponsor valued the company when it did not. An adjusted net asset value is an estimate, not the sponsor's mark (IPEV: reported NAV is a starting point). A Locked version keeps the code it was locked with, so nothing on record changes.

**Set aside.** 'Sponsor mark' for everything (the record's alternative): hides the difference that matters most. Control lens (keep two labels until a method is printed for a client): lost, because the lock text and the version screen already show the label to the people who approve. A separate label for a statement against a sponsor mark typed by hand: the sealed keys already tell them apart.

**To build** (small; database, calculations, API, pages, static preview, documents). db: one migration adding two rows to core.taxonomy_term (domain valuation_method, sort orders 8 and 9). calc: SUGGESTION_METHODS in packages/calc/src/terms.ts and its Python twin. Tests that name labels: apps/api/src/test/suggestion-commands.test.ts and apps/web/e2e/suggestions.spec.ts. preview: the taxonomy fixture. docs/03 line 85.

**The rule the product applies.** The system sets the method from the basis of the suggestion. A person may change it on the Draft before it is prepared.

**The record to correct.** docs/decisions/0023 item 5 (line 107) and the Decision paragraph (line 31); docs/03 line 85; docs/08 rules 12.2 and 12.3 (the method sentences).

## VS-7. Are the people who approved or typed the figures behind an accepted suggestion refused both approvals of the valuation, or only named?

**Decided.** Refused both, as built: whoever approved a run behind an accepted suggestion, or typed one of its figures, takes neither dealTeamApprove nor lock on any version of the same investment and quarter; there is no override; an earlier suggestion on the same Draft keeps barring its reviewers. Two additions. (1) A figure cited to the record names the person who approved the promotion that wrote that quarter (mon.quarterly_performance.approved_by): recordFigureOf returns that person as its reviewer. (2) The bar is said before anyone meets it: the run page says before approval that approving this run means the reviewer cannot approve a valuation it leads to, and the version detail lists who is barred and why (preparer, source reviewer), read as the system actor, for the roles that read suggestions.

**Why.** Pull request 18 is merged, so the bar at both approvals is on main; lifting it from the first approval would let more people approve (principle b). docs/18 section 1 states the purpose: the figures and the mark are never judged by the same person. Verified gap: recordFigureOf names nobody for a record-cited figure, while a staged import row is approved by operations or the deal team, so a deal team member could approve an import that restates enterprise value and then give the deal team approval of the mark worked out from it. Two-person approval of marks is standard practice (SEC-5.6).

**Set aside.** Name the reviewers and refuse nobody (the record's alternative): no control. Product lens: bar the final approval only, and read the bar from the suggestion on the version now: both let more people approve than main does. An override with a reason: one person doing two people's work. Practice lens: count who is left inside the wall: roles come from the sign-in token and core.app_user holds none, so the system cannot count; it names who is barred. Product lens: leave import approvers unnamed as a new safeguard: lost, since it closes a gap in the rule already written.

**To build** (medium; workflows, API, pages, static preview, documents). workflows: QuarterOnRecord gains approvedBy; recordFigureOf in packages/workflows/src/controls-suggestion.ts returns it; unit test. api: apps/api/src/suggestions/sources.ts selects approved_by; valuationDetail gains barredApprovers (user, name, reason) in @pb/contracts and apps/api/src/valuations/workflow.service.ts; cases in apps/api/src/test/suggestion-commands.test.ts (the import's approver is refused at both approvals and on the version a reopen starts). web: the sentence in apps/web/src/pages/extraction/ExtractionRun.tsx; the list in ValuationDetail.tsx. preview: sourceReviewersOn in apps/web/src/preview/routes/valuations.ts. docs/18 sections 1 and 14 ('The sources on hand'). Check the seed first: a seeded quarter approved by a deal team user changes the browser journey.

**The rule the product applies.** The system works out who is barred at every approval and refuses them (422), and shows the list beforehand. It needs the approver of each run and of each promoted quarter behind the suggestion. When a wall leaves nobody able to approve, an approver adds a wall member: a person's act.

**The record to correct.** docs/decisions/0023 Options 6 (line 27) and item 6 (line 108); docs/18 section 14 line 139 ('nobody is named for it'); docs/SESSION_LOG.md lines 628 and 647 (append).

## VS-8. Are position-level capital account statements tracked as expected documents, one per held co-investment and continuation vehicle position each quarter?

**Decided.** Tracked by history, by a rule the system reads from its own documents. When a quarter's rows are generated, a held position of an equity deal type gets a capital_account_statement row keyed on investment_id if a Classified position-level statement was received for it for one of the documents.statementLookbackQuarters (config, 2) quarters before. A commitment position (VS-1) always gets one, and the row keyed on the sponsor fund is then no longer generated. Which deal types are which is config: documents.statementExpected.always (deal_type.primary_fund) and documents.statementExpected.afterFirst (the three equity types). expectedParentOf answers the position's own row for a statement linked to a position, and never a fund's row.

**Why.** Whether a sponsor issues a position-level statement is a fact the repository cannot hold, and this rule is right whatever the answer: a sponsor that never sends one is never chased, one that starts is tracked from then on, and one that stops shows as missing and drops off after the look-back. doc.expected_document already keys on (investment_id, period_end, doc_type) and carries the wall, so no schema changes. A row per sponsor fund cannot serve a fund with two commitments.

**Set aside.** One row per held co-investment and continuation vehicle each quarter (the record's alternative): standing 'missing' rows for sponsors who never send one teach people to ignore the tracker. Practice lens: always for continuation vehicles: left to config. Control lens: expected for good after the first: a sponsor that stops would be missing every quarter with no way to say so.

**To build** (medium; configuration, API, pages, static preview, synthetic data, documents). config: documents.statementExpected and documents.statementLookbackQuarters in config/definitions.json. api: generate in apps/api/src/documents/expected.service.ts; loadExpected in apps/api/src/monitoring/monitoring.service.ts (a fund position answers by its own row); the board's Missing marks card says a statement is expected and not yet received. validation: expectedParentOf in packages/validation/src/documents.ts. preview: apps/web/src/preview/routes/documents.ts. tests: apps/api/src/test/statement-guards.test.ts (a position-level statement fills its own position's row and never the fund's; a walled position's row is unseen outside the wall); the doc.expected_document counts in packages/db/src/rls/matrix.ts. synthetic expectations. docs/04 line 51, docs/18 section 6 last sentence, docs/14.

**The rule the product applies.** The system decides what is expected from what it has received and marks each row received, late or missing from the clock and config. A person chases the sponsor.

**The record to correct.** docs/decisions/0023 item 7 (line 109), line 53 ('Four guards') and line 65; docs/04 line 51; docs/18 line 57; docs/SESSION_LOG.md line 614 (append).

## VS-9. What on a real document tells the platform that a capital account statement is for one co-investment position and not for a fund commitment?

**Decided.** Who issued it and whom it is for, matched exactly; a statement that does not come to exactly one account goes to a person, and 'fund statement' is never the default. The classifier (document_classifier version 2) also reads from page one issuerName (the partnership whose capital the statement reports), investorName (the partner it is prepared for) and companyName. One pure rule beside statementHold, in this order: (1) a reference or a company name that links to exactly one position: that position, as built; (2) else an issuer that is exactly a remembered name of one position: that position; (3) else an issuer that is exactly a sponsor fund's name or alias, where we hold a commitment: a fund statement, linked to the commitment position that the investor name picks (VS-1), or to no position when none exists; (4) anything else, a statement that links to nothing included: NeedsReview, with the reason in words. When a reviewer places a held statement on a position, the issuer name read is remembered for that position in the same transaction, audited, in a new table core.investment_alias that is read under the position's own visibility, so the same vehicle links itself next quarter.

**Why.** Real statements cannot enter the repository, so the rule has to be right however they name a position, and 'exactly one, or a person' is. Verified: statementHold answers null when a statement names no position, so a sponsor vehicle's statement is Classified as a fund's, fills the fund's row and raises nothing, and one that links to nothing is Classified too; Classified is terminal. A sponsor's statement states the issuing partnership and the investor of record (the ILPA capital account is per investor); our own reference on page one exists in the synthetic layout only.

**Set aside.** The company name from page one alone (the record's recommendation): a vehicle's statement need not name the company. Control lens: hold every statement of a fund that has both a commitment and positions: sends the commonest sponsor's fund statement to a person every quarter although the issuer settles it. Control and product lenses: remember the name in core.company_alias: that table is read by every signed-in user and written by operations and platform admins only, so the name of a vehicle through which a walled position is held would sit outside its wall (SEC-5.3) and a deal team reviewer could not write it. The new table names a position, not a company, and is recorded as a new component (rule 7).

**To build** (large; documents, database, API, pages, static preview, synthetic data). ai: classifierOutputSchema in packages/ai/src/schema.ts gains the three optional names; CLASSIFIER_TASK and CLASSIFIER_OUTPUT, version '2', in packages/ai/src/registry.ts; keywordClassifier in packages/ai/src/models/classifier.ts; eval cases (a vehicle-only statement, a fund with two accounts, an unknown issuer). db: one migration for core.investment_alias (investment_id, alias, unique on the normalised alias, history, forced row-level security: read by pb.investment_visible, insert by the deal team and operations under the same clause), classification and matrix rows. validation: the rule in packages/validation/src/documents.ts with a table test; position aliases in the linking directory. api: classify and command in apps/api/src/documents/documents.service.ts (the remembered name; the candidates shown: the fund's commitment and the positions held through that fund). web: statementHoldLine in apps/web/src/pages/documents/documents.ts and the review dialog. preview twin. synthetic: statements print the issuer and 'Prepared for'; examples in tools/synthetic/src/statement-examples.ts. docs/18 section 6, docs/03, docs/04 M3.

**The rule the product applies.** The system links a statement whose names come to exactly one account and remembers each new issuer once a person has placed it. A person places a statement the first time its issuer is unknown and every time it does not come to exactly one. The evidence on a held document keeps the reason in words, never a company or a number. Stated plainly: a held document linked to nothing is read by every signed-in user until a person links it; that policy belongs to the document access questions.

**The record to correct.** docs/decisions/0023 item 8 (line 110) and line 65; docs/18 section 6 lines 52 to 57 ('A statement that names no position is a fund statement and is never held'); docs/04 line 51; docs/SESSION_LOG.md line 614 (append).

## VS-10. How is a classified document put on the right position, or on none, after it was linked wrongly?

**Decided.** By a relink that is allowed whatever was approved on the document. A new command sendBackToReview: Classified to NeedsReview, operations, reason required, on a document the caller can see. In the same transaction, as the system actor: every extraction run of the document is marked withdrawn (who, when, why) and a withdrawn run is not on hand; the expected row the document filled is released and matched again; duplicates follow; the old position's Open suggestions are derived again and so replaced or closed. The reviewer then classifies it again, choosing the right position or, explicitly, none; its runs and staged values follow the document's link, so they sit behind the right wall. The command changes no mark and no record figure. What a person approved on top is flagged for a person: a data exception on a valuation version in progress or Locked that carries the keys of a withdrawn run, and on a quarter of mon.quarterly_performance promoted from one, both read inside the wall. Such a version cannot be prepared, approved or locked until operations take the suggestion off it: a new row Accepted to Withdrawn (operations, reason, only while the version is a Draft), which removes that suggestion's keys from the Draft; its source reviewers stay barred. A suggestion is read only by someone who can also read its run.

**Why.** Misfiling is routine and is found through the suggestion, which exists only after approval, so 'refused once a run is approved' refuses the usual case. A document on the wrong side of a wall cannot be moved at all today (SEC-5.3 is a must), so the move must not wait on a valuation. Only an approved promotion changes the quarterly record and only a person edits or reopens a mark (rule 5, SEC-9.3). Verified: Classified is terminal, a classify command cannot clear a link, a suggestion's keys cannot be dropped from a Draft, and the wrongly linked statement stays the statement on hand.

**Set aside.** The record's option (refused once a run is approved). Control lens: refuse while a suggestion from the document is on a version in progress or Locked; product lens: refuse for a report that promoted figures: both leave the document behind the wrong wall until something else is sorted out. A reclassify that writes a new document row: two rows for one file. Control and product lenses: the deal team may send back too: operations own the consequences on the tracker and the valuation, and the narrower choice is taken.

**To build** (large; documents, database, workflows, API, pages, static preview). Docs first: docs/18 sections 6, 1 and 14 (three new rows), each with rejection tests. db: one migration: doc.extraction_run withdrawn_by, withdrawn_at, withdrawn_reason; the state Withdrawn on mon.valuation_suggestion with its checks and guard; read_reviewers gains 'and the run is visible'; the read rule of ops.data_exception gains clauses for mon.valuation and mon.quarterly_performance as migration 0014 does for other entities; matrix rows. workflows: documentClassificationMachine (Classified no longer terminal); valuationSuggestionMachine (withdraw); a precondition sourceWithdrawn on prepare, dealTeamApprove and lock of valuationMachine; sourceReviewersOf counts Accepted and Withdrawn. api: the command in apps/api/src/documents/documents.service.ts; DocumentCommandBody (sendBackToReview; classify with an explicit no position); apps/api/src/suggestions/sources.ts leaves withdrawn runs out; the withdraw in suggestions.service.ts through editDraft; the record key in workflow.service.ts; the two exceptions with rule ids of their own. web: DocumentDetail.tsx and ExtractionRun.tsx; RELINK_NOTE goes; the version screen says its source was withdrawn. preview twin. A wall test: a walled position's statement linked to the open one is relinked, and afterwards a viewer gets 404 on the document, the run, the values and the suggestion.

**The rule the product applies.** The system withdraws, releases, refreshes and flags in one step. A person decides the relink and its reason, the new classification, and every correction of a mark or of a promoted quarter, by the normal commands. Stated plainly: figures already sealed in a Locked or Reopened version stay in that version's history.

**The record to correct.** docs/decisions/0023 item 9 (line 111), line 65 and Consequences line 73; docs/18 section 6 line 50 ('Classified' as the end) and line 52 ('Classified is terminal'); docs/SESSION_LOG.md line 614 (append).

## VS-11. Is a mark suggested for a private credit position?

**Decided.** No, as built: suggestionBar answers private_credit before any source is read, and the run page says so. A credit statement is read and reviewed like any other.

**Why.** Credit MOIC and IRR use fair value plus accrued interest as the terminal value (docs/08 section 10), and a capital account balance already includes accrued income, so rule 12.1 on a loan would count accrued interest twice in every return figure. No rule on hand builds a loan's fair value: par plus accrued is right only for a performing loan, and that is a credit judgment. Any rule that gives a value needs its own text, fixture and cross-check first (rule 12).

**Set aside.** Product lens: apply rule 12.1 to a credit position when a position-level statement is approved: lost, because it double counts accrued interest as the credit metrics stand. A credit rule of its own: needs docs/08 section 10 to say first whether the credit mark is with or without accrued interest; not part of this theme.

**Stands as built.**

**The rule the product applies.** The system answers the reason private_credit and no value. A person prepares a loan's mark by hand through the valuation workflow.

**The record to correct.** docs/decisions/0023 item 10 (line 112, first sentence) and line 65 move to decided with this reason; docs/04 line 183 stays true.

## VS-12. Is a mark suggested for a position not held in US dollars?

**Decided.** No, as built: suggestionBar answers not_usd from the position's currency, nothing is converted, and every Draft is written in USD. The position's currency is the mechanical guard; a statement in another currency on a US dollar position is answered null by the statement prompt and stopped by the reviewer who accepts each line against its quote.

**Why.** docs/03 line 9: the prototype is US dollar only and mixed-currency math must fail loudly. A rate nobody approved is an invented number (rule 10); a rate source is a new and possibly paid data source, and a mark in another currency touches mon.valuation: neither is the build's to take. The refusal is right whatever the platform later decides about currencies.

**Set aside.** A suggestion in the position's own currency, and conversion at a period-end rate from a rate table. Control lens: a required currency field on the statement schema so a non-dollar statement is refused by rule and not by a prompt sentence: lost for now, since the schema has no text field kind, every line is already accepted by a person against its quote, and the contributions check, which now needs a reason (VS-4), catches a balance in the wrong currency. It comes back the day the platform takes a second currency. The gold set gains the other-currency example (VS-24).

**Stands as built.**

**The rule the product applies.** The system refuses by the position's currency and says why on the run page. A person who marks such a position by hand types a dollar figure converted off the platform; that is recorded as a platform limit.

**The record to correct.** docs/decisions/0023 item 10 (line 112) and lines 55 and 65 move to decided; docs/18 line 125 stays true.

## VS-13. Who reads the keys a suggestion leaves on a valuation's inputs: every role that reads the valuation, or only the roles that read suggestions?

**Decided.** Every role that reads the valuation, as built: the stored inputs in every state and the lock text once Locked. The suggestion itself stays with the four roles. The check keys of VS-4 follow the same rule; the reason for an acceptance is not a key.

**Why.** The lock text is the canonical text of the investment, period, version, method, inputs and value, shown beside the hash so a reader can check one against the other: leaving keys out of the inputs while serving the lock text hides nothing, and withholding the lock text takes that check away (SEC-9.3). mon.valuation.inputs is one column under one policy, so a narrower read would be an API rule the database does not share (SEC-5.1). The figures behind the keys are already readable by those roles inside the wall, and no key names a person.

**Set aside.** Leave the input and cross-check keys out of the answer for a role that does not read suggestions (the record's alternative), every key but the id, or the lock text itself: each either hides nothing or breaks the reader's check of the hash.

**Stands as built.**

**The record to correct.** docs/decisions/0023 item 11 (line 113) moves to decided; docs/18 line 16: '(decision 0023, question 11)' becomes a pointer to the decision record.

## VS-14. Do history tables follow the wall of their base record, for every walled record and not only for valuation suggestions?

**Decided.** Yes, now, for every table audit.add_history covers. A history row is read by operations, approvers and auditors as today, and only when the base table's own read rule would admit that reader to the row, worked out from the row image. One migration changes audit.add_history (it takes the base clause) and the policy history_read of every existing history table: pb.investment_visible on the image's investment_id (row_id for core.investment; investment or commitment for mon.cash_flow and mon.capital_notice); the parent's visibility function for child tables (underwriting case, opportunity, closing, package, a ticket's notice); the client rule for core.client, core.lp_commitment, core.commitment, deal.allocation, rpt.package and rpt.qa_result; approver or wall membership for core.walled_record and core.wall_member; tables every signed-in user reads (ops.feature_flag, core.company_alias) unchanged. No route may read a history table before this is in. The same rule then goes, as the next slice, to the two other places that show a walled record by role alone: the audit list (a function over entity and entity id for the entities that carry an investment) and ops.task (the reopen task's title drops the investment number).

**Why.** SEC-5.3 and SEC-5.1 are musts and the database is its own layer. Verified: operations, approvers and auditors read 2 images in mon.valuation_history and 4 in mon.valuation_suggestion_history, walled rows included, while they read only the open position's base rows; the audit list answers entity, entity id and reason text to four roles, platform admins included, with no wall clause; a reopen writes a task titled with the investment number that every signed-in user can read. The change only narrows who reads, and a policy is not a role, so it is the build's to take (principle b). An auditor outside a wall already does not read the walled base rows.

**Set aside.** Wait for the owner's word (the record): the instruction of 2026-11-18 and principle b settle it. Wall the suggestion history alone: the rule would sit in one table of twenty five. Rely on no route reading history: one layer where SEC-5.1 asks for two. Product lens: leave the client clause out and leave audit.event as it is: lost, so that one sentence describes every history table and the audit list stops naming walled records to platform admins.

**To build** (large; database, API, documents). db: a new migration for audit.add_history and every existing history_read policy; the *_history rows of READ_MATRIX in packages/db/src/rls/matrix.ts (mon.valuation_history becomes 1 and mon.valuation_suggestion_history 3 for operations, approver and auditor outside the wall; a wall member in operations reads all); pnpm test:rls and check:classification. Next slice: a definer function for the read rule of audit.event with a matrix row and a test of GET /api/v1/audit/events; the task title in apps/api/src/valuations/workflow.service.ts reopenInto. docs/03 section 1; a note in docs/05 that the change history of the evidence pack (SEC-11.5) is produced per reader or by a wall member.

**The record to correct.** docs/decisions/0023 item 12 (line 114, 'it waits for the owner's word'); docs/decisions/0013 line 88 ('Not opened: history tables, the audit trail'); docs/SESSION_LOG.md line 651 (append); the base case record's matching item points here.

## VS-15. When the extractor reads a share of the vehicle from a statement whose lines are in fact our own account, how does the reviewer say so, so that the statement still gives its value and the record stays true?

**Decided.** By a new review decision, not_stated: a named reviewer says the document does not state a field the model answered. For the share of the vehicle it means the lines are our own account: the share is absent, shareLeftOpen is false, the lines are on hand, the workings say the lines were read as our own account because a reviewer marked the share as not in the document, and that reviewer is a source reviewer. For any other field it reads as a rejection. A share that was read and left undecided or rejected stays missing, never 100%. A typed share of exactly 1 stays allowed, for a vehicle we wholly own. Before approval, the review page shows both checks of rule 12.1 over the reviewer's current decisions, as our own account and, when a share was read, at that share, so the reviewer sees which reading agrees with our record while the lines can still be corrected.

**Why.** Today the reviewer of an own-account statement whose share was misread either rejects the share and then the lines, so a correct statement gives nothing, or types 1.0000, which records a stated share the document does not contain, with no page, and names the reviewer as the source of a figure that is not there (SEC-8.4, SEC-9.4). Rule 10 stands. Verified: an approved run cannot be corrected, and the two checks are worked out only after approval, at the one moment a misread line can no longer be fixed.

**Set aside.** A reason code of its own for an open share in place of no_ending_balance: names the state, leaves the reviewer the same two bad choices. A line of page copy telling reviewers to type 100%: keeps the untrue record. Refusing a typed share of exactly 1: a wholly owned vehicle does state it.

**To build** (medium; documents, database, workflows, API, pages, static preview). Docs and tests first: docs/08 rule 12.1, fixture 29, the Python cross-check; docs/18 sections 7 and 14. db: one migration: the decision check of stg.extracted_value gains not_stated (a staging table). workflows: finalValuesOf, shareLeftOpen and statementOnHandOf in packages/workflows/src/controls-suggestion.ts; cases in controls-suggestion.test.ts (undecided or rejected share: no value; not_stated: 20,940,000.00, own account, the reviewer barred at both approvals). api: the decision in apps/api/src/extraction/review.service.ts and extractionRunCommandBody; the run detail gains a statement preview (readStatement over the current decisions, with the record's contributions read under the caller's access); apps/api/src/suggestions/sources.ts adds the reviewer. web: apps/web/src/pages/extraction/ExtractionRun.tsx and dialogs.tsx. preview: apps/web/src/preview/routes/extraction.ts.

**The rule the product applies.** The system reads the lines as our own account once a person says no share is stated, and shows the reviewer both readings against our record before approval. Deciding own account against whole vehicle when the document is unclear stays a person's decision. A wrong share that is accepted is caught by the contributions check, which now needs a reason and is sealed (VS-4).

**The record to correct.** docs/decisions/0023 'After the verification' second bullet (line 121); docs/08 rule 12.1 (line 211); docs/18 section 14 'The sources on hand' (line 139); docs/SESSION_LOG.md lines 629 and 646 (append).

## VS-16. Who may act on a suggestion: operations alone, or also the deal team or approvers?

**Decided.** Operations alone accept, apply to a Draft and dismiss, as built, in the machine, at the route and in the database. The deal team, approvers and auditors read. Viewers, investor relations and platform admins are given nothing.

**Why.** Starting a Draft is operations' alone in the valuation workflow and in the insert policy on mon.valuation, so an accept by the deal team would widen who can start a valuation. A dismissal is remembered and silences that value from that source, so the first-step approver should not hold it. Both would widen a right (principle b). In practice a valuation is prepared by the function that is independent of the investment decision.

**Set aside.** Let the deal team dismiss with a reason, or accept: both widen a right and are not the build's to take.

**Stands as built.**

**The record to correct.** docs/decisions/0023 item 10 ('Operations alone act', line 112) moves to decided.

## VS-17. Does an approved accounting import only refresh the Open suggestions of a position, or may it also raise one?

**Decided.** It refreshes and raises none, as built: promoteQuarterlyPerformance derives each Open suggestion of the position again inside the promotion, and a refresh never creates one.

**Why.** A suggestion names an approved extraction run and its document (both not null, checked by the guard trigger; SEC-9.4), and an import names neither. The booked fair value in the file is compared with the Locked mark and never written. Nothing is lost: figures an import brings refresh every Open suggestion at once and are read the moment a statement or a report for the position is approved. With VS-7 the import's approver stands behind a figure cited to the record.

**Set aside.** Let an approved import open a report-based suggestion with the intake file as its source: a suggestion with no reviewed document behind it, and a change to the table and its guard, for little gain.

**Stands as built.**

**The rule the product applies.** The system refreshes every Open suggestion of the position in the promotion. For a position that only ever gets imports a person starts the Draft by hand.

**The record to correct.** docs/decisions/0023 item 10 ('An accounting import refreshes suggestions and raises none') moves to decided; docs/18 line 131 stays true.

## VS-18. Does a cash flow approved after a suggestion was raised, or a position that closes, refresh the Open suggestion at once?

**Decided.** Yes. The transaction that approves a cash flow for a position (the reconcile step that writes mon.cash_flow) refreshes that position's Open suggestions, as a lock, a reopen and a promotion do; for a flow keyed to a commitment, the commitment's position (VS-1). It can answer the same 409 as they do ('Another approval for this position and quarter is in progress. Try again.') and then writes nothing. No API command exits or deactivates a position today, so there is nothing to hook: docs/18 section 14 says that the command which first writes exit_date or is_active calls the same refresh.

**Why.** The list is a work queue: a value that accept would refuse should not sit there as if it were good, and with VS-5 a flow decides whether a report rule gives a value at all. One rule in one place: whatever changes an input refreshes. Verified: refreshPosition is called from the promotion, the lock and the reopen only, and no file under apps/api/src writes exit_date or is_active after the conversion's insert.

**Set aside.** Keep as built (the flow is found at accept): a figure the system already knows is stale stays on the list. Practice lens: run the refresh behind a savepoint and skip it when the lock is busy: a second, silent way for a refresh to fail; the 409 is rare, writes nothing, and the command is sent again, as for a lock.

**To build** (small; API, static preview, documents). api: apps/api/src/capital/capital.service.ts calls SuggestionDerivationService.refreshPosition after writeCashFlow when the flow has a position; module wiring; a case in apps/api/src/test/suggestions.test.ts (an Open report-based suggestion at 7,831,632.54; a contribution reconciled inside the window supersedes it and one with the reason flows_since_reference_mark takes its place; after VS-5 an expense changes nothing). preview: the hook in apps/web/src/preview/routes/suggestionDerivation.ts and the capital route. docs/18 sections 3 and 14 ('When it runs').

**The rule the product applies.** The system refreshes on every approved flow of the position, with no person involved. The switch valuation.suggestions turns the refresh off if it ever stands in the way of booking cash.

**The record to correct.** docs/18 section 14 line 141 ('A cash flow approved later derives nothing by itself'); docs/decisions/0023 'When it is derived' (line 45).

## VS-19. When a suggested value is put on a Draft already open for the quarter, does the Draft keep its own period end?

**Decided.** Yes, as built: applyToDraft puts the value, the method and the keys on the open Draft, which keeps its date. The key suggestion.periodEnd holds the statement's quarter end, and the version screen already shows it ('For the quarter') beside the version's own date.

**Why.** The two dates report for the same quarter by alignedQuarterEnd, so no figure of another period is used (rule 10). mon.valuation is unique on (investment_id, period_end, version) and the workflow has no edit that moves a date. Refusing would push operations to type the value by hand, which loses the sealed source and bars nobody: the weaker control. Both dates are in the lock text.

**Set aside.** Refuse applyToDraft when the two dates differ; move the Draft to the statement's period end.

**Stands as built.**

**The record to correct.** docs/decisions/0023 item 10 ('Using a value on a Draft keeps the Draft's date') moves to decided; docs/18 line 115 stays true.

## VS-20. Is the valuation board's 10% variance flag also the test for two sources that differ?

**Decided.** Yes, as built: valuationVarianceFlag (0.1) through atOrAboveVarianceFlag is the one test for the Variance badge and for 'Sources differ'. 'Sources differ' is advisory: it asks for no reason at accept and blocks nothing. The test of a statement against the Locked mark of its own quarter is a different question with a setting of its own (VS-28).

**Why.** One function and one setting is one rule in one place. A report indication ignores the vehicle's fees, carried interest and capital structure, so it sits a few percent from a capital account balance for structural reasons: a tighter test would fire most quarters and teach people to ignore it. The other sources' values are sealed in the Draft's keys, so a second threshold would change a badge and no control.

**Set aside.** A setting of its own for two sources of one quarter.

**Stands as built.**

**The record to correct.** docs/decisions/0023 item 10 ('The board's 10% variance flag also decides when two sources differ') moves to decided; docs/08 rules 12.4 and 12.5 stay true.

## VS-21. Are the tie tolerances by unit and the 2% contributions tolerance the right values, and are fixed values by unit the right form?

**Decided.** The contributions tolerance stays 0.02, measured against the band of VS-4. The tie tolerance changes form: it is worked out from the figures as printed. For each of the five balance lines, half a unit of its last printed decimal place in its own unit, summed, and never below rollForwardToleranceUsd. Five lines in whole thousands give 2,500; in millions to two places 25,000; in millions to one place 250,000. When that tolerance is more than valuationSuggestions.tieToleranceMaxPctOfBalance (config, 0.01) of the ending balance the roll is not checked ('printed too coarsely'), not passed. The statement prompt keeps trailing zeros as printed. valuationSuggestions.tieToleranceByUnit is removed.

**Why.** The three configured figures are this formula at an assumed precision. A correct statement in millions to one place can be up to 250,000 apart and fails the 25,000 test every quarter, which after VS-4 costs a written reason each time and teaches people to type one without reading. An analyst rolling a statement accepts half a unit of the last printed place per line. The system holds the printed text of every staged value, so it can settle this itself, and one fixed figure cannot serve statements of two precisions at once.

**Set aside.** Control lens: keep fixed figures by unit, since a model that drops a trailing zero would loosen the check tenfold: answered by the prompt rule with an eval case, by the reviewer accepting each value as shown, and by the cap. Product lens: keep the table as a fallback for a typed line: a typed line has decimal places too, so one rule serves.

**To build** (medium; documents, calculations, workflows, configuration, pages, static preview). Docs and tests first: docs/08 rule 12.1 (the tolerance sentence, worked examples 2 and 8, a one-place example), fixture 29, the Python cross-check. calc: statementTieTolerance in packages/calc/src/suggestion.ts takes the lines as text with their units. workflows: readStatement passes the value text; SuggestionSettings drops tieToleranceByUnit and gains tieToleranceMaxPctOfBalance; the tie answer gains the not checked reason. config/definitions.json and its note. ai: one sentence in STATEMENT_TASK (capital_account_extraction version 2) with an eval case. web: the sentence for a roll that was not checked. preview twin.

**The rule the product applies.** The system works the tie tolerance out from the decimal places of the accepted lines and says when a statement is printed too coarsely to check. A person tunes the two config values, never a tolerance per statement.

**The record to correct.** docs/decisions/0023 item 10 (the tolerances, line 112); docs/08 lines 212 and 213; config/definitions.json line 88 (the note) and line 90.

## VS-22. Does the five second wait for another derivation on the same position and quarter stay a constant in code, or move to config?

**Decided.** It stays a constant in code: LOCK_WAIT_MS = 5000 in apps/api/src/suggestions/derivation.service.ts.

**Why.** It is how long one database lock is waited for, not a business threshold. Rule 9 lists business settings, and config/definitions.json feeds the Data Dictionary page. No control depends on the figure: the advisory lock and the one-Open index decide the race whatever the wait. No other technical wait of the API sits in config.

**Set aside.** Move it to config/definitions.json beside the business settings.

**Stands as built.**

**The record to correct.** docs/SESSION_LOG.md lines 617 and 652 are right as written; the decision record says decided. docs/17 may name it among the timeouts.

## VS-23. Does a suggestion write an outbox event, and is anyone told when one opens, or is the audit trail and the list enough until the outbox is built for every workflow?

**Decided.** Neither an outbox event nor a task for a suggestion in this build. The audit trail, the Suggestions tab, the board's Suggested column, the deal tab, the run page and the work list are how a person learns of one. The outbox is written once, for every workflow together, where each transition writes its audit event; suggestions join it then, with codes only.

**Why.** It is a gap of the whole platform: no file under apps/api/src writes ops.outbox. Writing it for one feature would put one rule in two places. An Open suggestion is already the item of work, so a task per suggestion would be the same thing twice, and ops.task is read by every signed-in user, so a task about a walled position would name it (SEC-5.3).

**Set aside.** Write outbox events for opened, accepted, dismissed and superseded now; open a task for operations when a suggestion opens.

**Stands as built.**

**The record to correct.** docs/decisions/0023 Consequences line 75 and docs/SESSION_LOG.md line 618 stay true and move to decided; docs/18 line 3 is corrected by the platform's outbox decision, not here.

## VS-24. Is the statement extraction measured on anything but the prototype extractor before it is relied on?

**Decided.** In the prototype it is measured on the prototype extractor only, and every record says so in those words. Before a real model's reading is relied on, the same gold set must pass on the approved endpoint: the eval run is the release gate, as SEC-8.8 already requires. Built now, with synthetic statements only: the gold set of capital_account_extraction is widened from one layout to the cases these decisions turn on: lines that do not tie; a whole vehicle with and without our share; several investor accounts; another currency; an ending balance printed net and gross of carried interest; fees, expenses and gains on separate lines with no single net gain; millions to one decimal place and whole thousands; an issuer that is a co-investment vehicle with 'Prepared for'; and an injection case.

**Why.** The system behaves correctly whatever endpoint is approved later: no read value is on hand until a person accepts it, a failed output never writes, and the switch exists. So nothing waits on an approval. Approving a real endpoint, with synthetic data only, is the owner's act when he wants it; the widened set then measures it on the first run.

**Set aside.** Run the gold set against a real endpoint now: no endpoint is approved and a session holds no credential. Keep the one-layout gold set: it would not measure prompt version 2 or the classifier's new fields.

**To build** (medium; synthetic data, CI, documents). synthetic: the cases in tools/synthetic/src/statement-examples.ts and the generator's statement layouts. ai: the gold set and gold.eval of packages/ai/src/evals for capital_account_extraction version 2 and document_classifier version 2; the prototype extractor and classifier in packages/ai/src/models. docs: docs/07 and docs/12 say the measure is the prototype's and the gate is the eval run.

**The rule the product applies.** The eval run blocks a release when accuracy drops or an injection case succeeds. A person approves an endpoint; the system measures it.

**The record to correct.** docs/decisions/0023 line 55 ('Only the prototype extractor has been measured on statements') and docs/SESSION_LOG.md line 616 stay true and gain the gate sentence.

## VS-25. Does decision 0023 stay 'a first draft for the owner to change', with its twelve items 'open for the owner', or does each item move to decided?

**Decided.** Every item moves to decided. Decision record 0025 holds each decision with its reason and the alternative set aside. Decision 0023 keeps its text; its Status becomes 'Accepted'; its section 'Open for the owner' is retitled 'Decided in 0025' with one line per item naming the decision. The words 'draft' and 'for the owner' go from the places listed.

**Why.** Rules that govern marks have to be decided and dated: a rule 'in draft' should not stand behind a Locked figure, and controls that run in code should not sit under 'a first draft' (SEC-16.2). The owner's instruction of 2026-11-18 is what changes the reading of 'for the owner'. What stays with a person is named in the record: approving a model endpoint, merging and so publishing, and any later word on the system actor reading client-directed commitments (VS-1).

**Set aside.** Leave the status as it is; rewrite 0023 in place, which would lose what was decided when.

**Stands as built.**

**The record to correct.** docs/decisions/0023 line 3 (Status) and lines 99 to 114; docs/08 line 202 ('A first draft for the owner to change'); config/definitions.json line 88 ('a draft set'); docs/04 lines 176 and 183; docs/11 rows E4 and E15; docs/decisions/README.md (the 0023 line, and a line for 0025); docs/18 line 16; docs/handoff/README.md sections 1, 4 and 10; an entry appended to docs/SESSION_LOG.md. The record names IPEV, the NAV practical expedient and the ILPA template as read from public summaries, and checks the edition in force against the primary text before quoting a section number.

## VS-26. When do the published preview and the site's demo media show the valuation suggestions?

**Decided.** The preview already does: the published demo was rebuilt from main and republished on 2026-11-19 (Version 22) and carries the suggestions with their walkthrough. The website's screenshots, videos and brochures are recorded again once, in the media pass already queued, after the page changes these decisions make are built; there is no run for this feature alone. A session never deploys: the media goes out with the next merge to main, which a person approves.

**Why.** The first half is settled by events since the question was collected. Recording now would be recorded again once VS-1, VS-4 and VS-28 change the pages, and the whole site's media is due anyway because the look changed.

**Set aside.** Publish and record again now for this feature alone.

**Stands as built.**

**The record to correct.** docs/SESSION_LOG.md line 619 is overtaken: append that the published demo shows the feature since Version 19 and that the site's media waits for the queued media pass (docs/handoff/README.md section 7, second item).

## VS-27. How does the feature go to review, given that it is far over the target of about 800 changed lines for one pull request?

**Decided.** Settled by events for what was built: the feature went to main in pull request 18, merged at the owner's request on 2026-11-19 with the slices as its commits, after three reviews of the feature and every repository check. From here each decided change is its own pull request per slice, in dependency order, under about 800 changed lines. A migration that changes row-level security (VS-14, VS-9, VS-10, VS-1) and a change to an approval precondition (VS-4, VS-7, VS-10) each stand alone and are labelled for a second human reviewer (SEC-17.3). Opening them is the build's; approving and merging is a person's.

**Why.** The question was about a branch that has since been merged. For the changes still to come, a control is reviewed rule first: the calculation with its docs/08 text, fixtures and cross-check is readable alone, before the machine, the table, the routes and the pages (CLAUDE.md sections 3b and 3d).

**Set aside.** One pull request for all the decided changes: not reviewable by a person. One pull request per decision regardless of size: several decisions are more than one slice.

**Stands as built.**

**The record to correct.** docs/SESSION_LOG.md line 620 is overtaken by the entry at line 1244; the decision record states the rule for the pull requests to come.

## VS-28. Is nothing raised when a statement arrives for a quarter whose mark is already Locked, even when the statement's balance differs from that mark?

**Decided.** No longer. A statement approved for a quarter whose own mark is Locked is always compared with that mark (rule 12.8: difference S - L, percent over L). Within valuationSuggestions.lockedMarkDifferencePct (config, 0.02): nothing is raised and the run page says it agrees with the Locked mark, with both figures. At or beyond it: the statement's suggestion opens, or stays Open when the mark locks, flagged 'Locked mark differs' with both figures and the difference. accept is refused while the quarter's mark is Locked (a new precondition); the row links to the Locked version, where operations or an approver reopens with a reason as today, and the value then goes onto the new Draft by applyToDraft with its keys and its source reviewers; or operations dismiss it with a reason. mark_locked still applies, with nothing raised, when a later quarter is Locked and when the source is a report. Nothing reopens by itself.

**Why.** Sponsors send final and audited statements after a first mark is Locked. Comparing the final figure with the booked mark and truing up when the difference matters is a standard control, and a match is evidence too. As built the most direct evidence about a mark arrives and the person gets one sentence with no figure; and after a reopen the reviewed balance would be typed by hand, because a refresh never creates a suggestion. Only a person reopens a mark (rule 5, SEC-9.3).

**Set aside.** Keep as built. Practice and control lenses: a data exception in place of a suggestion: lost, because it is a second queue and a second place for the reason, needs a new wall clause on ops.data_exception, and the value still has to reach the Draft through a suggestion. Control lens: the board's 10% flag as the test: both figures are for one date, and a final statement 9% from the mark must not pass in silence. Product lens: 1%: 0.02 matches the platform's other 'these two should agree' settings, and it is tunable.

**To build** (medium; documents, calculations, configuration, workflows, API, pages, static preview). Docs and tests first: docs/08 rule 12.8 and 'Which marks and flows count' (the Locked mark of the quarter itself, apart from a later one), cases in fixtures 30 and 31, apps/worker-py/src/calc_check/marks.py; docs/18 section 14 ('None when', the accept row, 'What a derivation does'). calc: the Locked mark of a quarter and the difference test in packages/calc/src/suggestion.ts. config: valuationSuggestions.lockedMarkDifferencePct. workflows: suggestionBar and derivationStep in packages/workflows/src/controls-suggestion.ts (a statement that differs is not barred by its own quarter's Locked mark; a report is); SuggestionCommandRecord gains lockedForQuarter with the accept precondition and a rejection test in machines.test.ts; the reading gains the Locked mark with the difference. api: apps/api/src/suggestions/derivation.service.ts, rows and the run outcome. web: runOutcomeText, a new offer in offerFor with the link to the version, the badge, the board. preview twin. Tests in apps/api/src/test/suggestions.test.ts and suggestion-commands.test.ts: Locked 7,831,632.54 and a statement of 7,810,000.00 (0.28% apart) raise nothing and say agrees; 8,300,000.00 (5.98% apart) opens, accept is 422, a reopen then applyToDraft carries it through both approvals.

**The rule the product applies.** The system compares every statement for a Locked quarter with the Locked mark, records an agreement, and puts a difference at or beyond the setting in front of operations with both figures. It needs the accepted ending balance and the Locked mark of that quarter. A person reopens with a reason, or dismisses with a reason. Judging a difference immaterial below the setting is config; above it, a person's.

**The record to correct.** docs/18 section 14 line 127 and line 132; docs/decisions/0023 'When none is raised' (line 47); docs/04 line 183.
