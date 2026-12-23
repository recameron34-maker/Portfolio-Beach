# Spec: the rest of the front office (Phase 5)

> **State of the repository when this was written (2026-12-17, head `5a520ac`, branch `pb/79-front-office-spec`, issue 79).** Read this before the rest.
>
> - This is a design. Nothing in it is built. It was written on a stand-in model at the owner's word of 2026-12-17, not on the builder model `CLAUDE.md` names, and it waits for the builder model's review after that model's limit resets on 2026-12-23. At the owner's word the slices are built meanwhile on the stand-in, in order from S1 (D32); the builder model reads this with decision record 0040 after 2026-12-23 and confirms or amends both, and an amendment is built as a slice of its own.
> - Numbers claimed, each checked by listing on that date (section 17): migrations from `0060` upward (`0060` to `0065` planned), decision record 0040, `docs/08` section 16, `docs/18` section 25, `docs/14` section 16, golden fixtures 45 to 50, session log entry 47. **A slice lists again before it uses a number and takes the next free one.** Lanes in flight hold migrations `0040` to `0050`.
> - Where the text names a file line, find the function by name. Pages and tests move.
> - Every worked example of section 6 was computed by hand with exact fractions and checked a second time; the fixtures of S5 and S12 reproduce them, and a fixture that proves the text wrong corrects `docs/08` in the same commit.
> - **Nothing here about a library, a document format or a provider's interface is a fact until the slice that uses it has read the current source.**
> - Written from reading the files named in section 22 and two reader's notes made for this task. Read only: nothing in the repository changed but this file, decision 0040, its index line and the session log; no test ran.
> - It edits no other design document. Slice S1 writes `docs/03`, `docs/04`, `docs/05`, `docs/06`, `docs/07`, `docs/08` (section 16), `docs/14` (section 16) and `docs/18` (sections 15 and 25) from it, and narrows the parked `docs/handoff/spec-credit-funds.md` and `docs/handoff/README.md` where D25 builds part of their fund report migration early.
> - Revised on 2026-12-17 after one adversarial review of this file and decision 0040: fourteen findings, all taken (section 23).
> - **Built since in another form (2026-12-23, issue 86); do not build it a second time.** The background check (D6 to D10; of S2 to S4 the comments on tasks and the template by a fund's strategy, D3 and D4, are left), and the committee's paper and the first look (D11 and D12, the deal kinds of S16 to S18), by decision 0041, D33: with no provider, no findings and no model. A diligence task that is due stands in My work and on the team schedule (decision 0041, D32), in the place of D5. The answer library (D13), the relationships, coverage, seats, annual meetings, the track record and the weekly pack stand as designed below.

## 1. The owner's words and the reading taken

The work is the four unchecked lines of `docs/09` Phase 5 ("Front office (M5, M6, M7, M17, M18, M23)"):

> "Diligence templates, IC gate, IC decisions, generators; background check workflow (mock provider)"
> "Relationship capture on mail fixtures, scores, warm paths, cooling alerts, Sponsor 360"
> "Commitments, track record, pacing, advisory seats; coverage map, AGM calendar and notes, weekly pack"
> "**Exit:** journey 6 passes end to end with diligence and closing; no raw email body persisted (scan test)."

Standing instructions this design works under:

- 2026-11-18: "I need the system to be smart enough to make these types of decisions its self and make them correctly." Every design question below is decided here, with its reason and the alternative set aside.
- 2026-12-09: "lets focus on getting a solid PE Portal before the greater theoretical CFO facing build of a universal platform for all asset classes", and "the credit funds are a minor part of our team, youve done enough there for now (we also dont do direct loans)".
- 2026-12-17: the owner asked for this work to start on a stand-in model, for the builder model to check all of it when its limit resets, and for ways to reduce what the work costs to build.

The reading taken:

- **Who the team is.** An LP and co-investor team, not a GP. Its front office is diligence on a sponsor's deal (a co-investment, a continuation vehicle) or a sponsor's fund (a primary commitment), an IC decision, checks on the people it backs, knowing who it knows at each sponsor and how warm that is, the sponsor's track record as the sponsor reports it, the LPAC and advisory seats the team holds, the sponsors' annual meetings, and a pack for the weekly team meeting. Nothing here runs a portfolio company or a fund.
- **"Diligence templates, IC gate, IC decisions"**: built, with three gaps M7 names: the fund strategy step in choosing a template, comments on tasks, and reminders. They are closed here (D3 to D5).
- **"generators"**: the prescreen deck, IC memo sections and DDQ answers from an approved answer library, each labeled "AI draft" (D11 to D13).
- **"background check workflow (mock provider)"**: a request on a deal that is a diligence task, a stand-in provider behind the adapter rules, and results only the entitled roles open (D6 to D10).
- **"Relationship capture on mail fixtures"**: the built capture service gets its routes once decision 0032's two open points are settled (D14).
- **"scores, warm paths, cooling alerts, Sponsor 360"**: three new rules in `docs/08` section 16 and one Sponsor 360 page that shows them with coverage, seats, annual meetings and the track record (D16 to D20).
- **"Commitments, track record, pacing, advisory seats"**: commitments and pacing are built; the track record reads `mon.fund_report`, built here as `docs/03` and `docs/18` section 15 already design it (D25, D26); advisory seats are dated records (D22).
- **"coverage map, AGM calendar and notes, weekly pack"**: D21, D23, D24, D28.
- **"Exit"**: journey 6 grows to cover the background check and the drafts, and the scan tests run over every table this work adds and every log line its routes write (Group G).
- **"reduce burn"**: the slices are small and ordered, each built from the nearest built example (migrations, reads, pages that follow an existing page), and the judgement ones (the rules of section 6, the prompts, the access policies) are marked for the builder model to review first (section 16, "Who builds it"). Every slice reuses what exists before it adds anything (section 5.7).

## 2. What is decided

This section is decision record 0040 (`docs/decisions/0040-front-office-rest.md`), Accepted under the owner's instruction to decide; slice S1 writes it into the documents, and the builder model's review after 2026-12-23 confirms or amends it.

**D1. An LP's front office, credit parked.** Everything here serves diligence on a sponsor's deal or fund. No new credit template, credit strategy key or credit figure is added; the private credit template and the seeded credit fund deal stay as they are and nothing new targets them. There are no direct loans. _Why:_ the owner's words of 2026-12-09. _Set aside:_ a credit fund commitment's own diligence tasks, which M7 names; a later record when credit returns.

**D2. Extend, never duplicate.** The deal tables of migration 0013, the four `rel` tables of 0026, `dealStageMachine`, the pipeline and relationships routes, the opportunity and sponsor pages, the preview's pipeline routes, journey 6, the weekly report's live page (decision 0031) and `ops.task` are extended. Each new table is one the repository lacks (section 5.7). _Why:_ rule 7. _Set aside:_ a front office module of its own beside the pipeline.

**D3. Templates by deal type and fund strategy.** `diligenceTemplateFor` takes the deal type and, for a fund commitment, the fund's strategy, and looks up `<deal type>|<strategy>`, then `<deal type>`, then `default`. One strategy key is added for the seed to prove it (`deal_type.primary_fund|strategy.secondaries`, fund of funds diligence on a secondaries manager); no credit key. _Why:_ M7's lookup order. _Set aside:_ a second template file per strategy.

**D4. Comments on a diligence task are an append-only table.** `deal.diligence_comment`: task, author, body (2,000 characters at most), time. Nobody edits or deletes a comment; a correction is a new comment. _Why:_ an audit trail of what the team said about a finding. _Set aside:_ an editable notes field on the task (loses history).

**D5. Reminders are computed, not stored or sent.** A task with a due date is "due soon" within `pipeline.reminders.dueSoonDays` (default 5) and "overdue" after it, worked out at read from an injected clock, and shown on the task, the deal card and the weekly pack. No reminder row, no mail, no background job. _Why:_ decision 0028 keeps the prototype free of background jobs; a computed mark cannot go stale. _Set aside:_ scheduled email reminders (a job and a mail sender, neither approved).

**D6. A background check is its own record, with one diligence task.** `deal.background_check` (docs/03 already names it) moves through the machine of `docs/18` section 25.1. Requesting one makes one diligence task in a new workstream `diligence_workstream.background_check`, required for IC when `backgroundChecks.requiredForIc` is true (default true). The task closes only through the check: the task commands answer 422 `workflow-precondition` on a task linked to a check; review marks the task done when the outcome is `clear` or `accepted_with_conditions` and leaves it open when it is `not_accepted` (D10). The task's title names the subject's kind only ("Background check: sponsor contact"), never a person, because every reader of the deal reads its tasks. _Why:_ M23 ("as diligence tasks") and M7 ("appear as diligence tasks") without a second task system. _Set aside:_ a check as a task with a status text (no provider state, no restricted result).

**D7. Who a check is on.** A subject is one of: a contact of the deal's sponsor, the sponsor, or the deal's company, picked by id through the contact picker (D29) or the deal record. Never a free-text name. The company is a subject only once the deal names its portfolio company (`deal.opportunity.portfolio_company_id` set, which most deals before closing do not) and never on a fund commitment, whose company row only stands for the fund; a request on the company before then answers 422 `workflow-precondition` ("Link the deal to its company first."), and the sponsor and its contacts can be checked meanwhile. _Why:_ SEC-6.4 (store as little as possible) and no personal data typed outside the contact record. _Set aside:_ a free-text subject (unclassifiable, duplicates contacts); making a company record when a check is requested (a record made for a deal that may never close).

**D8. Results are a new data class, read by few.** `packages/db/src/classification.ts` gains `restricted_personal`. Results live in `deal.background_check_result`, read by `approver`, `auditor` and `service` only, inside the deal's wall. The deal team reads the check's state and, once reviewed, the outcome word (clear, accepted with conditions, not accepted), never the findings. The check row itself, and the task comments, are read by `deal_team`, `approver`, `auditor` and `service` inside the deal's wall, named role by role: `pb.opportunity_visible` alone admits every reader of the deal, the viewer and investor relations among them (`PIPELINE_READ_ROLES`), who must not learn who is being checked. This adds a data class and a table policy; no role gains or loses a permission it holds on any existing table. _Why:_ M23's test ("only roles entitled to Restricted personal data can open results"). _Set aside:_ the result as a hub document (`docs/03` says `result_document_id`): hub documents are read by the deal team under the deal's wall, so one table policy is simpler and testable.

**D9. One provider interface, a stand-in provider.** `packages/adapters/src/background/` holds the interface and `mock.ts`, registered in `config/connections.json` (kind `mock`, kill switch `adapter.background_check`, gate per decision 0028, `sendsContent: true` for a real one). The mock answers deterministically from the subject id: most clear, one seeded subject with a finding, one that fails once. The API refuses to start in production with it (`docs/17` section 6). No real provider is named. _Why:_ `CLAUDE.md` 3c, SEC-15.1, SEC-15.4. _Set aside:_ a real provider now (a paid connector is on the "ask before" list).

**D10. The IC gate is unchanged, and a check not accepted holds it.** A check's task is a required task, so the gate at `machines.ts` (`diligenceGate` on `dealStageMachine`'s Diligence to IC move) already counts it while it is open: before review, and after a `not_accepted` review, which leaves it open (D6). Only an approver's override with a reason, which the gate already allows, takes such a deal to IC. The IC decision panel and the `ic_memo_section` input list every check of the deal with its outcome word (never findings), so the committee sees a condition or a refusal before it decides. _Why:_ no second gate, and a failed check must not pass in silence. _Set aside:_ marking the task done whatever the outcome (a failed check would pass the gate unseen); a separate "checks clear" precondition.

**D11. Generators are prompts in the registry, drafts in one table.** Three prompt ids, `ic_memo_section`, `prescreen_deck` and `ddq_answer`, in `packages/ai/src/registry.ts`, each with its instructions in the registry's `PROMPTS`, where the four built prompts keep theirs (`docs/07` asks for `/agents/<agent>.md`, which the repository has never followed; S1 corrects that line rather than start a second home for instructions), a strict JSON schema, an eval set with its injection suite, redaction before the call and the mock client by default. Every output is a `deal.generated_draft` row (machine `docs/18` section 25.2) shown as "AI draft". Inputs are read under the requesting person's access (SEC-8.5). A draft holding a number that is not in its input set is refused and nothing is written (rule 10, SEC-8.4). Kill switch `ai.generators`. _Why:_ M7, `docs/07`. _Set aside:_ drafts as hub documents (a draft is text people check, not a file); `/agents/` files for the new prompts only (two homes for instructions).

**D12. The prescreen deck file comes from the existing writer.** An accepted prescreen draft can be written as a deck by the presentation writer of decision 0031 with a new template `prescreen_deck` in `config/report_templates.json`, one slide per section, the "AI draft" label kept on every slide. _Why:_ one writer. _Set aside:_ a second deck writer.

**D13. DDQ answers come only from an approved library, kept for client requests, not deals.** A DDQ is a questionnaire a client (an LP in the team's vehicles) sends about the firm, and M14 routes client and DDQ requests through investor relations. The library is `rpt.ddq_answer`, beside the disclosure library: question key, question text, answer text, version, state (draft, approved, retired), author, approver; investor relations or the deal team drafts an entry, and an approver who is not the author approves or retires it (SEC-5.6). The generator matches each pasted question to approved entries and drafts an answer that cites entry ids; a question with no match reads "No approved answer" and goes to a person. Its drafts are `deal.generated_draft` rows of kind `ddq_answer` with no deal: `opportunity_id` is null for that kind and required for every other (a check). Investor relations, the deal team, approvers and auditors read the library and the DDQ drafts; investor relations and the deal team draft. The page is `/reporting/ddq`. _Why:_ M7's words (no new facts in an answer), and the answers are statements about the firm made to clients, which is investor relations' work. _Set aside:_ answers drafted from the deal record (would invent statements about the firm); DDQ drafts tied to a deal (a client's DDQ names none); a second drafts table for DDQ (rule 7).

**D14. Capture gets its routes, and decision 0032's two open points close.** (a) `rel.interaction.subject_hash` is no longer written: new rows carry null, and no service, route or report reads the column, because an unsalted hash of a short subject can be guessed. Migration 0026's check that a live row has a hash (`removed_at is not null or subject_hash is not null`) is dropped in migration 0061: that changes a constraint and deletes no data; the check that a removed row keeps no hash stays, and the remove command already clears a row's hash with its summary (`capture.service.ts`). Every file that writes or requires a hash changes with it (S6 lists them). Clearing the values already stored and dropping the column is deleting data, which `CLAUDE.md` section 4 keeps for the owner's word, so it waits for him (section 19); until then the column stays, unread, and the guard trigger of migration 0026 is not loosened to clear it. (b) A summary captured before a wall was raised is withheld at read: the relationships service works out, under the system actor, the names of walled records the reader is outside (deals, companies, sponsors, the list capture already builds) and leaves out every interaction whose summary names one, from lists, counts and scores alike. The routes are: opt in, opt out, capture my mailbox now, my captured items, remove one. Delegated, on the signed-in person's request, kill switch `adapter.mail` (decision 0028 D28). _Why:_ SEC-13.1, SEC-13.2, SEC-5.3. _Set aside:_ a keyed hash with a vault key (a key to manage for a column nobody reads); dropping the column now (deleting data needs the owner's word); a flag set when a wall is raised (no route raises walls, and a flag goes stale when a wall is lifted).

**D15. Two new facts on the relationship record.** `rel.interaction.direction` (`inbound`, `outbound`, `mutual`), set at capture from whether the signed-in person sent the message (a meeting is mutual); the sender is still not stored. `rel.contact.seniority` (taxonomy `contact_seniority.partner`, `principal`, `vice_president`, `associate`, `other`), set by a person or the seed. _Why:_ reciprocity and seniority (M6) need them. _Set aside:_ reading seniority from the free-text title (a guess).

**D16. Scores are worked out at read.** No stored score, no nightly job; each read runs the rules of section 6 on the interactions the reader may read, so two readers may rightly see different scores (as decision 0033 D4 does for the fit flag). _Why:_ walls (SEC-5.3), no stale figures. _Set aside:_ M6's "nightly" score (a job, and one score for readers with different walls).

**D17. A contact's score has four parts that sum to it.** Recency, frequency, reciprocity and breadth across the team, weights in config summing to 100 (rule 16.1). Each part is rounded to one decimal and the score is the sum of the rounded parts. _Why:_ M6's acceptance ("components are shown and sum to the displayed score"). _Set aside:_ seniority as a fifth part (D18).

**D18. Seniority weighs contacts into a sponsor's warmth.** Rule 16.2 is the seniority-weighted mean of the sponsor's contact scores; a contact with no score or no recorded seniority is left out and counted. _Why:_ M6's "seniority weights in config", read as how much a contact counts, not how warm a contact is. _Set aside:_ a weight for unrecorded seniority (an invented figure).

**D19. A contact cools against its own pattern.** Rule 16.3: days since the last interaction above a factor of the median gap between interactions, and above a floor. Fewer than the configured interactions answers "not enough history", never "not cooling". _Why:_ M6 ("below the contact's normal pattern"); the median ignores one long gap. _Set aside:_ a fixed number of days for everyone.

**D20. Warm paths are direct ties, one introducer, then coverage.** Rule 16.4. _Why:_ what the team can act on with the data it holds. _Set aside:_ paths of two or more introducers (thin evidence, and contacts outside the sponsor are not recorded).

**D21. Coverage is dated rows, changed by the approver.** `rel.coverage` (docs/03): primary, secondary and delegate per sponsor, effective from and to. A trigger refuses a second row in effect for one sponsor on any day, as migration 0034 does for the disclosure library, because the in-process test database cannot create the `btree_gist` extension an exclusion constraint needs; the service checks first so it can answer in a sentence. A change ends the current row the day before and starts a new one in one transaction, audited, and opens an `ops.task` for the new primary owner. The warm-path owner follows at read. _Why:_ M18's acceptance. _Set aside:_ a notification table (`ops.task` already is the team's to-do list); an exclusion constraint (needs `btree_gist`).

**D22. Advisory seats are dated records.** `mon.advisory_seat` (`docs/03` places it in `mon`): sponsor fund, holder (a team member), seat type (`advisory_seat_type.lpac_member`, `lpac_observer`, `advisory_board`), the commitment it comes with (nullable), start and end. No states: a seat is current while it has no end. _Why:_ M17. _Set aside:_ a seat machine (nothing moves but dates).

**D23. The annual meeting calendar.** `rel.agm_event` with attendees in `rel.agm_attendee` (a table, not the json `docs/03` names, so each attendee is a key with a policy) and materials as links in `rel.agm_material` to hub documents. The travel-by date is the meeting date less `agm.travelByDaysBefore` (default 21), worked out at read, never stored. Attendance moves by `docs/18` section 25.3. _Why:_ M18. _Set aside:_ a stored travel-by date (moves when config changes).

**D24. AGM notes are statements, from the attendee's bullets.** The `agm_notes` prompt drafts statements about the GP and its portfolio from the attendee's own bullets and the fund's record facts; it reads no meeting material, because document text is deleted after processing (SEC-6.4). The attendee who wrote the bullets approves (`docs/18` section 25.4, `docs/07` section 8). Notes text is `restricted_mnpi`. _Why:_ `docs/07`. _Set aside:_ drafting from the materials (their text is not kept).

**D25. The track record reads the fund's reported record, built as already designed.** `mon.fund_report`, `mon.fund_report_figure`, the read function `pb.fund_report_readable` and `fundReportMachine` are built exactly as `docs/03` (lines 102 and 103) and `docs/18` section 15 (decision 0027) state them: one write path, the system actor's `promote` on approval of an extraction run; read by operations, the deal team, approvers, auditors and investor relations, and for a fund held only behind a wall, only inside it. They are part of the parked credit plan's fund report migration (`docs/handoff/spec-credit-funds.md`, slice S6): this work builds that part early and leaves the rest to the parked plan (`fund_report_line`, the sponsor fund's six terms, the second read rule on a fund quarterly report's document), and S1 narrows that plan and `docs/handoff/README.md` to say so. Figure codes come from one fund report schema: the credit plan's `credit_fund_report` is renamed `fund_report`, strategy-neutral, keeping its codes; this work adds its fund-level figures (`fund_nav`, `fund_commitments`, `fund_paid_in`, `fund_distributed`, `net_irr`, `net_irr_without_facility`, `gross_irr`, `net_tvpi`, `net_dpi`) and the `ratio` kind two of them need, as that plan's section 4.6 defines it, and the parked plan later adds its credit fields and groups to the same schema. Figures are shown as the manager gave them, never recomputed, with source and as-of date. Rule 16.5 chooses which report counts and flags stale and inconsistent ones. No total across funds. The Track Record Builder of `docs/07` section 8 is this deterministic code, not a prompt. _Why:_ rule 7 (one table, one schema, one write path, one reader rule), decision 0027, rule 10. _Set aside:_ a second schema with codes of its own beside the parked one; a pooled IRR (needs cash flows the record does not hold); an AI builder (nothing for it to decide).

**D26. Fund reports enter by the seed now, and later only by `docs/18` section 15's path.** The one write section 15 allows is `promote`, a step of approving a Succeeded extraction run of the fund report schema, under flag `funds.reports`. That extraction is not built here, so the flag stays off and the seed writes approved reports with no run, as `docs/03` allows a seeded row. No form types a report. _Why:_ one write path (rules 5 and 7); a typed form through `stg.intake_row` would be a second path that section 15 does not allow, its staging rows are read by role with no fund wall (migration 0006, against SEC-5.3), and an intake row needs an intake file that a typed form does not have (migration 0005). _Set aside:_ a typed staged form (all three reasons); a fund report staging table of its own (a second staging path); AI extraction of GP reports now (its own prompt and evals, a later record).

**D27. LP ownership that does not sum to 100% is an exception.** Rule 16.6 sums the ownership of every `core.lp_commitment` row of each vehicle with a final close on or before the as-of date (one row per client and vehicle, whatever close the client came in at) and writes `ops.data_exception` rows (rule ids `lp_ownership_sum`, `lp_ownership_missing`). _Why:_ M17's acceptance, small, and the exceptions list exists. _Set aside:_ leaving it for Phase 6.

**D28. The weekly pack is a live section of the weekly report, never part of an issue.** The weekly report's live page (each reader's own until operations issue it, `docs/18` section 23) gains a "Team meeting" section: annual meetings in the next 14 days with travel-by dates, IC decisions of the week with their conditions, diligence tasks overdue, background checks awaiting review (count and deal only), cooling contacts, coverage changes, new commitments of the week. Each part is worked out at read from what the reader may read: walled deals and sponsors are left out and not counted, and the relationship parts (cooling, coverage) appear only for readers of relationships (`pb.reads_relationships()`). An issue, its content and its files are unchanged: the pack is never frozen. No AI paragraph. _Why:_ rule 7 (one weekly page); an issue is operations' report as its issuer read it, frozen and read by whoever reads everything it names, so pack parts frozen in it would either hand relationship data to readers outside `pb.reads_relationships()` or, under a wider guard, turn most readers away from the whole issue; the Weekly Pack agent's job (`docs/07` section 8) is met by lists from approved records. _Set aside:_ a new issue content version holding the pack (404 for every reader outside any contact, sponsor or deal it names); a second weekly document; an AI summary.

**D29. What M5 and M17 ask beyond `docs/09`.** Taken: the contact picker (M5's acceptance; the checks and annual meetings need it) and the LP ownership exception (D27), plus a read of fund terms already recorded in `deal.legal_term` on Sponsor 360. Not taken now: the AI summary and next steps on a deal, the admin diagnostic views, the monthly new commitment report, peer market data (M20). _Why:_ each taken item is needed by a Phase 5 line or is a stated acceptance; each left item is a feature of its own. _Set aside:_ taking every M5 and M17 feature now (each left item is a slice of its own that no Phase 5 line needs).

**D30. No calendar capture.** Meetings come from mail fixtures only. _Why:_ decision 0032 keeps calendar access for its own record. _Set aside:_ a calendar adapter now.

**D31. The default profile reaches its Phase 5 volume.** `docs/14` line 22's 600 contacts and 8,000 interactions are generated in the default profile, deterministic by seed, with the scenario tags of section 12. The small profile keeps today's fourteen messages. _Why:_ the scores need history to mean anything. _Set aside:_ the small profile only (scores and cooling mean nothing on fourteen messages); a separate relationships profile (a second seed path to keep in step).

**D32. Built on the stand-in, reviewed by the builder model.** Every slice may be built on the stand-in, in order, each reviewed twice before its commit. The slices marked "builder model" in section 16 hold the judgement (the rules, the prompts, the wall withholding, the new data class): the builder model reviews them first after 2026-12-23, with every other slice the stand-in builds, and an amendment its review makes is built as a slice of its own. _Why:_ the owner's word of 2026-12-17, that the stand-in starts the work the handoff kept for the builder model and the builder model checks all of it when its limit resets. _Set aside:_ waiting for the builder model before any slice, or before the judgement slices (groups A, B and D open with one, and group E's generators wait on S17, so little would move until 2026-12-23, against the owner's word). Amended after the run by the orchestrating session, which reads the owner's word this way; the first text held the judgement slices back for the builder model.

## 3. Scope

In: M5's contact picker; M6 capture routes, scores, warm paths, cooling, Sponsor 360; M7 template strategy step, comments, reminders, generators, background checks as tasks; M17 track record, advisory seats, LP ownership exception, fund terms read; M18 coverage, annual meetings and notes, weekly pack; M23 whole. Out: section 20.

## 4. Terms

| Term | Meaning here |
| --- | --- |
| Check | One background check on one subject for one deal |
| Draft | One generated text, labeled "AI draft" until a person accepts it |
| Library entry | One approved DDQ answer |
| Score | A contact's relationship score, 0 to 100, rule 16.1 |
| Warmth | A sponsor's seniority-weighted score, rule 16.2 |
| Cooling | Rule 16.3's finding on a contact |
| Tie | A team member's link to a contact, rule 16.4 |
| Coverage owner | The primary on a sponsor's coverage row in effect on a date |
| Seat | An LPAC or advisory seat a team member holds on a sponsor's fund |
| Annual meeting | A sponsor's AGM or investor day on the calendar |
| Fund report | One approved quarter of a fund as its manager reports it |

## 5. Data model

### 5.1 Conventions

Every new table has row-level security forced, every column classified in `packages/db/src/classification.ts` (SEC-2.1), its rows in the access matrix (`packages/db/src/rls/matrix.ts`) with read and write cases for every role, history through `audit.add_history` where a row changes, `row_version` for `If-Match`, and a Drizzle schema in `packages/db`. Walls: a deal table follows `pb.opportunity_visible`; a `rel` or sponsor table follows the sponsor's wall as `rel.contact` does. Taxonomy rows go in the migration that first needs them.

### 5.2 Tables

| Table (migration) | Columns | Class |
| --- | --- | --- |
| `deal.diligence_comment` (0060) | id, task_id, author_id, body (2,000 at most), created_at. Insert only; a guard trigger refuses update and delete | restricted_mnpi, as the deal |
| `deal.diligence_task` (0060, altered) | adds `background_check_id` (nullable, unique) | as today |
| `deal.background_check` (0060) | id, opportunity_id, subject_kind (`contact`, `sponsor`, `company`; `company` only once the deal's `portfolio_company_id` is set, D7), subject_id, provider (connection key), provider_ref, state (enum of section 7), outcome (`clear`, `accepted_with_conditions`, `not_accepted`, null until reviewed), review_reason (needed for the last two), requested_by, reviewed_by, timestamps, row_version | confidential_personal |
| `deal.background_check_result` (0060) | id, check_id (unique), received_at, findings (jsonb list of category, severity, provider reference), report_blob_key. Written by `service` only | restricted_personal |
| `rel.interaction` (0061, altered) | stops writing `subject_hash` (new rows null; 0026's check that a live row has a hash is dropped; the column is kept, unread, until the owner's word of section 19); adds `direction` (nullable for rows captured before) | as today |
| `rel.contact` (0061, altered) | adds `seniority` (nullable taxonomy) | as today |
| `rel.coverage` (0062) | id, sponsor_id, primary_user_id, secondary_user_id, delegate_user_id (the last two nullable), effective_from, effective_to (nullable). A trigger refuses a second row in effect for the sponsor on any day (as 0034 does; no `btree_gist` in the test database) | internal |
| `mon.advisory_seat` (0062) | id, sponsor_fund_id, holder_id, seat_type, commitment_id (nullable), start_date, end_date (nullable), source_document_id (nullable) | internal |
| `rel.agm_event` (0063) | id, sponsor_id, sponsor_fund_id (nullable), meeting_date, city, format (`in_person`, `virtual`, `hybrid`), state (section 7), row_version | internal |
| `rel.agm_attendee` (0063) | agm_event_id, user_id, rsvp (`invited`, `attending`, `declined`) | internal |
| `rel.agm_material` (0063) | agm_event_id, document_id | internal |
| `rel.agm_note` (0063) | id, agm_event_id, author_id, bullets (4,000 at most), statements (jsonb list of text and source), state (section 7), prompt_id, prompt_version, model_id, approved_at | restricted_mnpi |
| `mon.fund_report` (0064) | as `docs/03` line 102 states it: status by `docs/18` section 15 (`fundReportMachine`), read through `pb.fund_report_readable` | restricted_mnpi, retention `books_and_records` (as the parked plan states, `docs/05` line 26) |
| `mon.fund_report_figure` (0064) | as `docs/03` line 103; figure codes are the fund-level fields of the `fund_report` schema in `config/extraction_schema.json` (D25: `fund_nav`, `fund_commitments`, `fund_paid_in`, `fund_distributed`, `net_irr`, `net_irr_without_facility`, `gross_irr`, `net_tvpi`, `net_dpi`) | restricted_mnpi, retention `books_and_records` |
| `deal.generated_draft` (0065) | id, opportunity_id (null for kind `ddq_answer` only, a check), kind (`ic_memo_section`, `prescreen`, `ddq_answer`), section_key, content (jsonb per the prompt schema), sources (jsonb list of record references), state (section 7), prompt_id, prompt_version, model_id, requested_by, decided_by, row_version | restricted_mnpi |
| `rpt.ddq_answer` (0065) | id, question_key, version, question_text, answer_text (4,000 at most), state (`draft`, `approved`, `retired`), author_id, approver_id, row_version | internal |
| weekly pack (no migration) | no table; a read over the sources of D28 under the reader's access | as their sources |

### 5.3 Taxonomy rows

`diligence_workstream.background_check`; `contact_seniority.*` (five); `advisory_seat_type.*` (three). Migrations 0060 to 0062 add them.

### 5.4 Classification

`restricted_personal` joins the union in `classification.ts` and the classes of `docs/05` (S1 writes the line). `pnpm check:classification` fails until every column above is classified.

### 5.5 Row-level security

| Table | Read | Write |
| --- | --- | --- |
| `deal.diligence_comment` | deal_team, approver, auditor, service, inside the deal's wall (`pb.opportunity_visible`) | deal_team, approver (insert only) |
| `deal.background_check` | deal_team, approver, auditor, service, inside the deal's wall | deal_team (request, cancel), approver (review), service (submit, result) |
| `deal.background_check_result` | approver, auditor, service, inside the deal's wall | service |
| `deal.generated_draft` | a deal's kinds: deal_team, approver, auditor, inside the deal's wall; kind `ddq_answer`: investor_relations, deal_team, approver, auditor | deal_team, approver; for `ddq_answer` also investor_relations |
| `rpt.ddq_answer` | investor_relations, deal_team, approver, auditor | investor_relations, deal_team (draft), approver (approve, retire) |
| `rel.coverage` | the relationship readers (`pb.reads_relationships()`) | approver |
| `mon.advisory_seat` | deal_team, approver, operations, auditor, behind the sponsor's wall | deal_team, approver |
| `rel.agm_*` | the relationship readers | deal_team, approver; a note only by its author |
| `mon.fund_report*` | `pb.fund_report_readable`: operations, deal_team, approver, auditor, investor_relations and the system actor; a fund held only behind a wall, only inside it (`docs/03`) | the system actor (`promote`, no caller until extraction is built); the seed |

Viewer and platform admin read none of these. Investor relations reads the fund reports (as `docs/03` designs them) and the DDQ library and its drafts, and none of the rest, as today it reads no `rel.*` table. Checks and comments name their roles rather than follow every reader of the deal, because `pb.opportunity_visible` alone admits the viewer and investor relations (`PIPELINE_READ_ROLES`).

### 5.6 Audit and history

Every command writes `audit.event`; coverage changes, seat changes, check reviews, draft decisions, library approvals and fund report promotion keep old and new values. Fund report figures carry their source document and page (rule 6, SEC-9.4).

### 5.7 What is reused, and why nothing is built twice (rule 7)

| Need | Reused | Not built |
| --- | --- | --- |
| Checks as tasks | `deal.diligence_task`, its commands, the IC gate | a second task list or gate |
| Notifying the coverage owner | `ops.task` | a notification table |
| Fund report entry | `docs/18` section 15's `promote` (later) and the seed | a typed form or a second staging path |
| Fund report schema | the parked plan's schema, renamed `fund_report` | a second schema with codes of its own |
| Drafts of DDQ answers | `deal.generated_draft`, with no deal for that kind | a second drafts table |
| Fund report status | `docs/18` section 15 | a new status enum |
| Deck file | the presentation writer of decision 0031 | a second writer |
| Weekly pack | the weekly report's live page | a second weekly document, or pack parts frozen in an issue |
| Wall names for withholding | the list `capture.service.ts` builds (`walledNames`) | a second wall matcher |
| Relationship readers | `pb.reads_relationships()` | a new role |
| Exceptions | `ops.data_exception` and its list | a new findings table |
| Redaction | `packages/ai/src/redact.ts` | a second redactor |

## 6. Calculations: `docs/08` section 16, "Relationships, track record and LP ownership" (written in S1, proven in S5 and S12, tests first)

Scope: the figures a person reads on Sponsor 360, the coverage map and the exceptions list. Pure functions in `packages/calc/src/relationships.ts` and `packages/calc/src/track-record.ts`, the Python twin in `apps/worker-py/src/calc_check/relationships.py`, results as decimal strings. Dates are calendar days between UTC dates; the as-of date is passed in, never read from a clock. Rounding: one decimal place, half away from zero. **Never invented:** a missing input gives `null` with its reason, in the order each rule lists. **Settings are config** (`config/definitions.json` > `relationships`, `trackRecord`, `lpOwnership`), passed in by the caller.

**16.1 (contactScore).** Input: the contact's interactions the reader may read (date, direction, the team members who attended), the as-of date, settings `windowDays` (365), `recencyHorizonDays` (180), `frequencyTarget` (12), `breadthTarget` (3), `weights` (recency 30, frequency 30, reciprocity 20, breadth 20; they must sum to 100 or the API refuses to start). Window: interactions on a day d days before the as-of date with 0 <= d < windowDays. Parts: recency = max(0, 1 - d_last / recencyHorizonDays); frequency = min(1, n / frequencyTarget); reciprocity = 1 - |in - out| / (in + out), where a mutual interaction counts once in and once out and an interaction with no direction counts in neither; breadth = min(1, k / breadthTarget), k the distinct team members who attended. Points of a part = weight x part, rounded; score = sum of the rounded points. Output: score, the four points, n, in, out, k. Reasons, in order: `no_interactions_in_window`, `direction_unknown` (no interaction in the window has a direction). Refused: weights not summing to 100.

Worked examples (as-of 2026-12-31, fixture 45):

1. Contact A: eight interactions in the window, the last 30 days before; three inbound emails, three outbound, two meetings (in 5, out 5); two team members attended. Recency 1 - 30/180 = 5/6, points 25.0. Frequency 8/12, points 20.0. Reciprocity 1, points 20.0. Breadth 2/3, points 13.333..., 13.3. **Score 78.3.**
2. Contact B: one inbound email 200 days before, one team member. Recency 0, points 0.0. Frequency 1/12, points 2.5. Reciprocity 1 - 1/1 = 0, points 0.0. Breadth 1/3, points 6.666..., 6.7. **Score 9.2.**
3. Contact C: no interaction in the window. **null, `no_interactions_in_window`.**

Properties: the score equals the sum of its points; each point lies between 0 and its weight; adding an interaction never lowers frequency or breadth; moving the as-of date later with no new interaction never raises recency.

**16.2 (sponsorWarmth).** Input: the sponsor's contacts with their 16.1 scores as displayed, their seniority, and `seniorityWeights` (partner 1.0, principal 0.75, vice_president 0.5, associate 0.25, other 0.25). Counted: contacts with a score and a recorded seniority. Contribution of each = score x weight / (sum of counted weights), rounded; warmth = sum of rounded contributions. Output: warmth, each contribution, and the counts left out by reason (`no_score`, `no_seniority`). Reason: `no_scored_contacts`.

Worked example (fixture 46): A (partner, 78.3), B (vice president, 9.2), C (principal, no score), D (no seniority, 40.0). Counted weights 1.5. A contributes 78.3/1.5 = 52.2; B 4.6/1.5 = 3.0666..., 3.1. **Warmth 55.3**; left out: one `no_score`, one `no_seniority`.

Properties: warmth equals the sum of contributions; warmth lies between the lowest and highest counted score, within 0.05 per counted contact.

**16.3 (coolingFinding).** Input: the contact's interaction dates within `cooling.patternWindowDays` (730) before the as-of date, settings `minInteractions` (4), `factor` (2), `minDays` (30). Gaps are the days between consecutive dates in order (zero allowed); m is their median (the mean of the two middle gaps when their count is even); s is the days from the last interaction to the as-of date. Cooling when s > factor x m and s >= minDays. Output: cooling true or false, m, s. Reason: `too_few_interactions` (fewer than minInteractions dates).

Worked examples (fixture 47): dates 2026-08-18, 2026-09-07, 2026-10-02, 2026-11-01 give gaps 20, 25 and 30, m = 25. As of 2026-12-31, s = 60 > 50 and >= 30: **cooling** ("usually about every 25 days; 60 days since"). As of 2026-12-15, s = 44: **not cooling**. With only the last three dates: **null, `too_few_interactions`**.

Properties: cooling is monotone in s; doubling every gap and s together leaves the finding unchanged when s stays above minDays.

**16.4 (warmPaths).** Input: a target contact, the interactions the reader may read with their attendees (contacts and team members), the sponsor's coverage row in effect on the as-of date, and 16.1's settings. Tie(u, c), for team member u and contact c: 16.1's recency and frequency computed on the interactions u attended with c, combined as 100 x (w_recency x recency + w_frequency x frequency) / (w_recency + w_frequency), rounded. Direct ties: every u with at least one such interaction in the window. Introducers, only when there is no direct tie: contacts c of the same sponsor who attended an interaction with the target in the window, each with u's tie to c. Order: strength, then the later shared interaction, then user id. Owner: the first direct tie; else the first introducer path's member; else the coverage owner, labeled coverage; else none (`no_path`).

Worked examples (as-of 2026-12-31, fixture 48): U1 attended two interactions with T, the last 45 days before: recency 0.75, frequency 1/6, tie 100 x (22.5 + 5) / 60 = 45.833..., **45.8**. U2 attended one, 10 days before: recency 17/18, frequency 1/12, tie 100 x (28.333... + 2.5) / 60 = 51.388..., **51.4**. Owner U2, then U1. Target T2, no direct tie; contact C met T2 30 days before and U1's tie to C is 45.8: **U1 through C, 45.8**. Target T3, no tie or introducer, coverage owner P: **P, labeled coverage**; after a coverage change to Q in effect on the as-of date: **Q** (M18's acceptance).

**16.5 (trackRecord).** Input: the sponsor's funds (id, name, vintage), their fund reports (period end, status) and figures, the as-of date, `trackRecord.staleAfterQuarters` (2). For each fund, the report is the latest `approved` one with period end on or before the as-of date. quartersOld = the count of quarter ends after its period end up to the latest quarter end on or before the as-of date. Stale when quartersOld > staleAfterQuarters. Figures are returned as stored, never recomputed. Findings: `dpi_above_tvpi` when the reported net DPI exceeds the reported net TVPI. Order: vintage, then name; funds with no vintage last. Reasons for a fund: `no_report`; for a figure: `not_reported`. No total across funds.

Worked examples (as-of 2026-12-17, latest quarter end 2026-09-30, fixture 49): F1's report of 2026-06-30, quartersOld 1, current. F2's of 2025-12-31 (a superseded one of 2026-03-31 ignored): quarters 2026-03-31, 2026-06-30, 2026-09-30, quartersOld 3, **stale**. F3 with only a report of 2026-12-31: **`no_report`**. F4 with net TVPI 1.45x and net DPI 1.60x: figures shown as given, finding **`dpi_above_tvpi`**.

**16.6 (lpOwnershipFindings).** Input: each vehicle's final close date and all its `core.lp_commitment` rows (one per client and vehicle, `unique (client_id, vehicle_id)` in migration 0002; `closing_number` only says at which close the client came in), the as-of date, `lpOwnership.tolerance` (0). Checked: vehicles whose final close date is on or before the as-of date, over all their rows, whatever their closing numbers. Findings: `lp_ownership_missing` (any row with no percentage, with the count), else `lp_ownership_sum` when |sum - 1| > tolerance, with the sum to eight places.

Worked examples (fixture 50): clients at 0.40000000 and 0.35000000 who came in at close 1 and one at 0.25000000 at close 2: sum 1, none (reading only the close 2 row would wrongly report 0.25000000). 0.40 + 0.35 + 0.20: **`lp_ownership_sum`, 0.95000000**. A vehicle with no final close: not checked.

Properties: the finding does not change when the rows' closing numbers are changed; adding a row with a percentage above zero never lowers the sum.

## 7. Workflow: `docs/18` section 25, "Front office records" (decision 0040)

States are Postgres enums; moves only through API commands that check role, segregation of duties and preconditions, write `audit.event` and an outbox event. Every move not listed is forbidden and has a rejection test. Typed tables in `packages/workflows/src/front-office.ts`, shared by the API, the preview and the tests.

**25.1 Background check (`deal.background_check.state`).**

| From | To | Who | Preconditions |
| --- | --- | --- | --- |
| (none) | requested | deal_team, approver | deal in Screening, Prescreen, Diligence or IC; subject valid for the deal (D7); no open check on the same subject and deal |
| requested | submitted | service | `adapter.background_check` on |
| submitted | in_progress | service | provider accepted |
| submitted, in_progress | failed | service | provider error |
| failed | submitted | deal_team, approver, service (runbook) | switch on |
| in_progress | complete | service | result row written in the same transaction |
| complete | reviewed | approver | outcome set; reason when not `clear`; reviewer is not the requester (SEC-5.6); in the same transaction the linked task is marked done for `clear` and `accepted_with_conditions` and stays open for `not_accepted` (D10) |
| requested, submitted, in_progress, failed | cancelled | deal_team, approver | reason; the linked task is waived with that reason |

**25.2 Generated draft (`deal.generated_draft.state`).** (none) to draft: deal_team, approver, and for kind `ddq_answer` only also investor_relations; switch `ai.generators` on, output valid and its numbers found in its inputs. draft to accepted: deal_team, approver, and for kind `ddq_answer` only also investor_relations; `If-Match`. draft to discarded: deal_team, approver, and for kind `ddq_answer` only also investor_relations. Investor relations creates or moves no draft of a deal kind (`ic_memo_section`, `prescreen`). Accepted and discarded are final; a new draft is a new row.

**25.3 Annual meeting (`rel.agm_event.state`).** (none) to planned; planned to held (on or after the meeting date); planned to cancelled (reason). An attendee's RSVP moves among invited, attending and declined while the meeting is planned. Who: deal_team, approver.

**25.4 AGM note (`rel.agm_note.state`).** (none) to bullets (the author, an attendee, meeting held); bullets to drafted (the author; switch `ai.agm_notes` on); drafted to bullets (the author edits, the draft cleared); drafted to approved (the author only: `docs/07`); approved is final.

`rpt.ddq_answer` moves draft to approved (an approver who is not the author) and approved to retired (an approver); its own short table in 25.2's section. Coverage, seats and comments have no states: they are dated or append-only rows.

## 8. Access and security

- **SEC-5.1:** each rule above holds in the page, the route and the policy; the RLS tests and an API test per table prove the route and the policy agree.
- **SEC-5.3:** a walled deal's checks, drafts and comments follow `pb.opportunity_visible`; a walled sponsor's coverage, seats, annual meetings and fund reports follow its wall; a summary naming a walled record is withheld from readers outside it (D14); scores, counts, warm paths and weekly pack sections are worked out from what the reader may read. A route answers 404 for what the caller may not see (`docs/17`).
- **SEC-5.6:** a check's reviewer is not its requester; a library entry's approver is not its author.
- **SEC-6.4 and rule 4:** no new column holds a mail body, subject, sender or recipient line; S6 stops writing `subject_hash`; the scan tests of `capture.test.ts` are widened in S24 to every table and log line this work adds.
- **SEC-8.1 to 8.10:** the four prompts of section 11 run on the mock client by default; a real endpoint only with synthetic data and an approved endpoint; inputs redacted first; strict JSON; failures write nothing; logs carry ids and counts only; one switch per feature.
- **SEC-13.1 to 13.3:** capture runs only for a person who opted in, on their own request, delegated; they see and remove their items; no application permission.
- **SEC-15.1 and 15.4:** the background check provider is registered in `config/connections.json`; only the mock is built; a real one waits for the owner (section 19).
- **Logs:** never a name of a subject, a finding, a comment, a summary, a bullet, a figure or a draft's text (`docs/17`, SEC-11.4).

## 9. Pages

Words follow `docs/06`: the missing-value placeholder for a null with a plain reason beside it, "AI draft" on every draft, dates as "Dec 17, 2026", no page cites a document, a rule id or a config key.

- **Opportunity, Diligence tab** (`apps/web/src/pages/pipeline/DiligenceTasks.tsx`): comments under each task; "Due soon" and "Overdue" marks; a Background checks panel (subject, state, outcome word; approvers see a Review button and the findings; others never see findings); the IC decision panel lists every check with its outcome word.
- **Opportunity, Drafts panel** (new, beside `IcDecisions.tsx`): request an IC memo section or a prescreen draft; each draft with its sources, Accept and Discard; "Write deck" on an accepted prescreen draft.
- **DDQ library** (`/reporting/ddq`, beside the disclosure library; investor relations, the deal team, approvers and auditors): entries by state; approve and retire for approvers; a paste box that drafts answers from approved entries.
- **Sponsor 360** (`/sponsors/$id`, `pages/sponsors/Relationships.tsx` loses its "not built in this version" line): warmth with each contribution; contacts with score, its four points, the cooling mark and "no recorded seniority" where so; warm paths per contact; coverage; seats; annual meetings; the track record table (vintage, fund, net IRR, net TVPI, net DPI as reported, as of, "Stale" mark, findings); fund terms already recorded.
- **My captured items** (`/relationships/mine`): opt in or out, "Capture now", the list with Remove.
- **Coverage map** (`/coverage`): sponsors by coverage owner; sponsors with a live deal or commitment and no coverage flagged; approvers change coverage.
- **Annual meetings** (`/agm`): the calendar by month with travel-by dates and RSVP; a meeting's page with materials, attendees and notes (bullets, draft, approve).
- **Exceptions**: the two LP ownership rules appear in the existing list.
- **Weekly report, live page**: the "Team meeting" section of D28, worked out per reader; never in an issue or its files.
- **The preview** (`apps/web/src/preview/routes/`): every new write is simulated through the shared machines; every new read is answered from per-person recordings, as `pipeline.ts` does today.

## 10. Entry paths

- A check is requested on the deal page; the request command submits it to the provider in the same request (no background job). The mock answers at once; a provider that answers later is read by "Check for result" on the deal page, which the service actor runs. A failed submission is retried by a person or by the runbook of section 13.
- Interactions enter by "Capture now" on the signed-in person's own mailbox (fixtures in the prototype).
- Coverage, seats, annual meetings, bullets, comments, library entries: typed on their pages.
- Fund reports: the seed only (D26); later, approval of an extraction run (`docs/18` section 15).
- Contacts' seniority: the contact's edit form and the seed.

## 11. AI

| Prompt id | Input (after redaction) | Output schema | Eval set (`packages/ai/src/evals/`) |
| --- | --- | --- | --- |
| `ic_memo_section` | the deal record the requester reads, its diligence tasks (titles, states, workstreams), its checks' outcome words, fit measures, the sponsor's track record rows, the section key (`overview`, `sponsor`, `diligence`, `risks`) | `{section, paragraphs[{text, sources[]}]}` | gold from `tools/synthetic`, plus the injection suite |
| `prescreen_deck` | the deal record and sponsor record | `{slides[{title, bullets[{text, sources[]}]}]}`, at most six slides | same |
| `ddq_answer` | the pasted questions and the approved library entries | `{answers[{question, entryIds[], text}]}`; no entry means `text: null` | same, with questions that match nothing |
| `agm_notes` | the author's bullets and the fund's name and vintage | `{statements[{text, bulletRefs[]}]}`; statements about the GP and portfolio, never "we discussed" | same, with personal and off-topic bullets that must be dropped |

Shared rules (`docs/07` universal rules 1 to 7): only the sources; every number in the output must appear in the input as written, or the draft is refused (`number_not_in_sources`, counted); content is data; strict JSON retried once, then flagged and nothing written; no recommendation. Runtime model from `config/definitions.json` > `agentModels`, the mock client by default. No change may lower an eval's score.

## 12. Synthetic data: `docs/14` section 16

- Every scenario is deterministic by seed, uses names from `tools/synthetic` checked against the deny-list, and carries a tag.
- Diligence: the two Diligence deals get comments, one overdue task (`overdue_task`), one due-soon task; one IC deal has a reviewed clear check, one Diligence deal a check with a finding awaiting review (`check_review`), and one a failed submission (`check_failed`).
- Templates: a new sponsor fund on `strategy.secondaries` and a fund commitment deal on it at Prescreen, both generated after every existing random draw so nothing earlier moves; advancing the deal to Diligence applies the strategy template (`template_by_strategy`). The seeded fund commitment deal at Approved is unchanged.
- Relationships (default profile): 600 contacts with seniority (5% unrecorded, `no_seniority`), 8,000 interactions over two years with direction, built as rows with synthetic summaries and no body; cases for each worked example of 16.1 to 16.4 (`score_example_a`, `cooling_contact`, `warm_path_introducer`, `coverage_fallback`); one summary that names a deal walled after it was captured (`summary_before_wall`).
- Coverage: every sponsor with a live deal or commitment covered but one (`uncovered_sponsor`); one change dated inside the data (`coverage_change`).
- Seats: six seats, one ended.
- Annual meetings: twelve over a year, two inside the next 14 days, one with an approved note and one with bullets only.
- Fund reports: four quarters for every sponsor fund with a vintage, cases F1 to F4 of 16.5 (`stale_report`, `dpi_above_tvpi`, `no_report`).
- LP ownership: one vehicle after final close that sums to 0.95 (`lp_ownership_short`).
- Library: ten approved entries, one draft, one retired, written by investor relations and the deal team.

## 13. Telemetry, health and runbooks (`CLAUDE.md` section 3c)

- Counters (no business content): `capture.run` and `capture.skipped` by reason (exist); `relationships.withheld` (count only); `background_check.requested`, `.submitted`, `.failed`, `.reviewed`; `generator.draft` by kind and outcome; `agm_notes.draft` by outcome; `exception.lp_ownership` by rule.
- Health: `GET /health` gains `adapter.background_check` (state and last success time).
- Canary: a synthetic check on a fixed synthetic subject through the mock, daily in the canary suite.
- Runbooks (tested commands under `ops/runbooks/`): `resubmit_background_check` (moves a failed check back to submitted through the machine, refuses any other state); `rescan_lp_ownership` (runs 16.6 for one vehicle and reports findings).
- Kill switches in `ops.feature_flag`, answering 409 `kill-switch`: `adapter.background_check`, `ai.generators`, `ai.agm_notes` (new); `adapter.mail` (exists).

## 14. Configuration, contracts and API

| Key | Holds | Read by | Slice |
| --- | --- | --- | --- |
| `config/diligence_templates.json` > the key for a fund commitment on a secondaries fund (D3) | the strategy template | `diligenceTemplateFor` | S3 |
| `definitions.json` > `pipeline.reminders.dueSoonDays` | 5 | task reads | S3 |
| `definitions.json` > `backgroundChecks.requiredForIc` | true | check request | S3 |
| `config/connections.json` > `background_check` | the mock entry | adapter factory | S3 |
| `definitions.json` > `relationships.score`, `.seniorityWeights`, `.cooling` | section 6 settings | 16.1 to 16.4 | S5 |
| `definitions.json` > `agm.travelByDaysBefore`, `agm.packDays` | 21, 14 | annual meetings, pack | S10 |
| `definitions.json` > `trackRecord.staleAfterQuarters`, `lpOwnership.tolerance` | 2, 0 | 16.5, 16.6 | S12 |
| `config/extraction_schema.json` > `schemas.fund_report` (the parked `credit_fund_report`, renamed), its fund-level fields and the `ratio` kind | figure codes | the seed, the track record read, promotion later | S13 |
| `config/report_templates.json` > `prescreen_deck` | layout | the presentation writer | S18 |

Each file is read by `loadStrict` in `apps/api/src/composition.ts`, against its contract in `packages/contracts`, and the API refuses to start on a missing or malformed value, naming the file and path, never a value.

Routes (`/api/v1`, OpenAPI from `packages/contracts`, RFC 9457 problems, `If-Match` on every change, `idempotent: true` on every create):

- `POST /opportunities/{id}/diligence-tasks/{taskId}/comments`, `GET .../comments`
- `POST /opportunities/{id}/background-checks`, `GET /opportunities/{id}/background-checks`, `POST /background-checks/{checkId}/commands` (`cancel`, `resubmit`, `poll`, `review`), `GET /background-checks/{checkId}/result` (approver, auditor)
- `GET /sponsors/{id}/contacts/picker?q=` (contacts of that sponsor only)
- `POST /opportunities/{id}/drafts`, `POST /drafts/{draftId}/commands` (`accept`, `discard`), `POST /drafts/{draftId}/deck`
- `GET /ddq-answers`, `POST /ddq-answers`, `POST /ddq-answers/{id}/commands`, `POST /ddq-answers/draft`
- `POST /relationships/opt-in`, `DELETE /relationships/opt-in`, `POST /relationships/capture`, `GET /relationships/mine`, `POST /interactions/{id}/remove`
- `GET /sponsors/{id}/relationships` (warmth, scores, cooling, warm paths), `GET /sponsors/{id}/track-record`
- `GET /coverage`, `POST /sponsors/{id}/coverage`
- `GET /sponsors/{id}/advisory-seats`, `POST /advisory-seats`, `POST /advisory-seats/{id}/end`
- `GET /agm-events`, `POST /agm-events`, `POST /agm-events/{id}/commands`, `POST /agm-events/{id}/notes`, `POST /agm-notes/{id}/commands` (`draft`, `edit`, `approve`)

## 15. What the product decides, and what it sends to a person

| Question | The product decides, by a written and tested rule | A person decides |
| --- | --- | --- |
| Which tasks a deal starts Diligence with | D3's lookup | Adds, waives (with reason) or completes tasks |
| Whether a task is due soon or overdue | D5 | Moves the due date |
| Whether a check is clear | Never | The approver reviews the findings and sets the outcome |
| Whether a deal may enter IC with a check open or not accepted | The existing gate (D10) | An approver overrides with a reason |
| How warm a contact or a sponsor is | 16.1, 16.2 | Records seniority where it is missing |
| Whether a contact is cooling | 16.3 | Whether to reach out |
| Who should make an introduction | 16.4 | Whether to ask them |
| Who covers a sponsor | Never | The approver |
| Which fund report counts, and whether it is stale | 16.5 | Approves the next report's extraction, once that is built (D26) |
| Whether reported DPI and TVPI agree | 16.5 flags | Corrects the record or confirms the manager's figures |
| Whether LP ownership sums to 100% | 16.6 | Corrects the commitments |
| Whether a summary is shown to a reader | D14's withholding | Administrators set walls |
| What a draft, an answer or a note says | Drafts only | A person accepts, edits or discards; the author approves notes |

Never decided by the product: a check's outcome, coverage, a library answer's approval, a fund report's figures, an IC decision, or anything sent outside the firm.

## 16. Slices, in build order

Rules for every slice: tests are written first and seen to fail; one commit per slice; each slice is reviewed twice (D32); the gates that touch the slice run before the commit (`pnpm typecheck && pnpm lint`, vitest for the projects touched, `pnpm test:calc` when a calculation or a fixture changed, `pnpm test:rls` and `pnpm check:classification` when a migration did, `pnpm test:workflows` when a machine did, `pnpm test:evals` when a prompt did, `bash scripts/check-style.sh`, `pnpm check:employer-data`, `pnpm openapi:generate` with a clean tree after it). Sizes count changed lines without generated files: small is under about 250, medium about 250 to 500, large about 500 to 800. A slice that would pass about 800 is cut at the seam its entry names, under the same number with a letter (S9b). Each slice lists the numbers again (section 17) before it uses one. Nothing uses a rule of section 6 before its fixture and properties pass. Each group ends in something a person can see in the demo and its preview.

**Who builds it (reducing cost).** The stand-in builds every slice, in order (D32). Slices marked _builder model_ hold judgement the stand-in should not settle alone (the rules, the prompts, the wall withholding, the new data class): their builder keeps exactly to the worked examples and the decisions here, names every choice they leave open in the commit and in the pull request's "For the builder model to review" section, and the builder model reviews them first; every other slice is listed for that review too. A slice reads files by name and line range, never whole directories, and starts from the nearest built example named in its entry.

### Group A. The record, then one deal through diligence, a check, the IC gate and its decision

**S1. The record and the documents, no code.** _Builder model._ Files: decision 0040 (confirmed, or amended with reasons), its index line, `docs/03` (section 5's tables and the column no longer written), `docs/04` (M5, M6, M7, M17, M18, M23 point here), `docs/05` (`restricted_personal`), `docs/06` (the marks and words of section 9), `docs/07` (four prompts; the instructions line as D11 says; the Track Record Builder and Weekly Pack rows as D25 and D28 say), `docs/08` section 16 (section 6 with its examples), `docs/14` section 16, `docs/18` section 25 and section 15 (the schema's new name), `docs/handoff/spec-credit-funds.md` (its S6, section 4.6 and the schema name, narrowed by D25) and `docs/handoff/README.md` (its credit funds paragraph). Acceptance: every number of section 17 listed again and still free; `bash scripts/check-style.sh` clean. Seam: `docs/08` section 16 as S1b. (large)

**S2. Migration 0060: comments, checks and their results.** _Builder model_ (the new class and the result policy). Files: the migration (two tables, the task column, the result table, taxonomy, guard trigger on comments), `classification.ts`, the access matrix, Drizzle schema, `packages/workflows/src/front-office.ts` with 25.1 and its rejection tests. Acceptance, tests first: a deal team member reads a check's state and gets no row from the result table; an approver outside the deal's wall reads neither; viewer, investor relations and platform admin read no check, result or comment row of a deal they read; a check's task title names no person; a comment cannot be updated or deleted; every forbidden move of 25.1 is refused; `pnpm check:classification` passes. (large)

**S3. The provider, the routes and the template step.** Files: `packages/adapters/src/background/` (interface, `mock.ts`), the connection entry, the factory in `apps/api/src/connections/factories.mock.ts`, the production refusal, `apps/api/src/pipeline/background-checks.ts`, comment routes, the contact picker, `diligenceTemplateFor` with the strategy step, `dueState` for reminders, contracts and OpenAPI, and the seed's secondaries fund and its Prescreen deal (`tools/synthetic/src/generate.ts` and `controls.ts`, appended after every existing draw). Acceptance, tests first: requesting a check makes exactly one required task; completing that task by its own command answers 422; a review `clear` or `accepted_with_conditions` marks it done in one transaction and `not_accepted` leaves it open; the IC gate refuses a deal with an unreviewed check, passes after a `clear` or `accepted_with_conditions` review, refuses after `not_accepted` and passes that deal only on an approver's override with a reason (API tests bypassing the page); a check on the company of a deal with no `portfolio_company_id`, or of a fund commitment, answers 422; the picker never returns another sponsor's contact (M5's acceptance); advancing the seeded secondaries fund deal to Diligence applies the strategy template, and the type template applies otherwise; the small profile's earlier rows are unchanged; the switch off answers 409 `kill-switch`; the API refuses to start in production with the mock. Seam: picker and template step as S3b. (large)

**S4. The Diligence tab, the preview and the thin path.** Files: `DiligenceTasks.tsx` (comments, due marks), a Background checks panel, preview routes in `apps/web/src/preview/routes/pipeline.ts`, the seed cases `check_review` and `overdue_task`, `apps/web/e2e/journey6.spec.ts` extended. Acceptance: journey 6 requests a check on one deal, receives the mock's result, is refused entry to IC, has an approver review it, enters IC and records the decision; a deal team member's page never shows findings; the IC panel shows the check's outcome word; the preview does the same with no API. (medium)

_Visible at the end of Group A:_ one deal through diligence with comments, a due mark, a background check, the IC gate and the decision.

### Group B. Relationships

**S5. Rules 16.1 to 16.4, tests first.** _Builder model._ Files: fixtures 45 to 48, property tests in both languages, the twin and its cross-check kinds, then `packages/calc/src/relationships.ts`. Acceptance: every worked example reproduces in both languages; the properties hold over generated cases; the score always equals the sum of its points. Seam: the twin as S5b. (large)

**S6. Migration 0061 and the capture routes.** _Builder model_ (withholding). Files: the migration (add `direction`, `seniority`; drop 0026's check that a live row has a hash, found by its definition since it has no name), `capture.service.ts` sets direction and writes no hash, the five routes of section 14, the withholding step in `relationships.service.ts`, contracts, and every file that writes or requires a hash: `packages/db/src/seed.ts` (the interaction schema takes no hash), `tools/synthetic/src/relationships.ts` (writes none; no other generated value moves), `packages/db/src/rls/fixture.ts`, `rls/matrix.ts` and `guards.test.ts` (inserts without it), and `seed.test.ts`, `capture.test.ts` and `relationships-read.test.ts` (their hash assertions become null assertions). Acceptance, tests first: a summary naming a deal is read by an outsider before the deal's wall row is inserted and not after, and the sponsor's interaction count drops for that outsider only; opt out deletes the opt-in and capture then refuses; removing an item hides it from every list and score; the scan tests of `capture.test.ts` pass through the route; a row captured through the route has a null `subject_hash` and is accepted by the database, and no production code reads the column. The test's exact rule: a grep over `apps/` and `packages/` for `subject_hash` and `subjectHash`, leaving out test files, test folders and migrations, passes when the only matches left are two named by file and line text: the column's definition in `packages/db/src/schema/rel.ts` (`subjectHash: text('subject_hash')`, kept until the owner's word) and the remove path's null assignment in `apps/api/src/relationships/capture.service.ts` (`subjectHash: null`, kept by D14). Every other match fails it, so S6 also drops the hash write in `capture.service.ts`, the hash in `packages/db/src/seed.ts`, `rls/fixture.ts` and `rls/matrix.ts`, and the comment on `normalizeSubject` in `packages/ai/src/models/summarizer.ts` that names the column (reworded, or the function removed if nothing else calls it). (large)

**S7. Sponsor 360 relationship reads.** Files: `GET /sponsors/{id}/relationships` (warmth, contacts with scores, cooling, warm paths), its contract, read counters, `relationships-read.test.ts` widened. Acceptance: each figure equals the rule over the rows the reader may read; a walled sponsor answers 404 outside the wall; nulls carry reasons. (medium)

**S8. Pages.** Files: `Relationships.tsx` (warmth, points, cooling marks, warm paths), `/relationships/mine`, the deal Sponsor tab's brief gains warmth, preview recordings, seed cases `score_example_a`, `cooling_contact`, `warm_path_introducer`, `summary_before_wall`. Acceptance: the four points are shown and sum to the score on the page (M6's acceptance in the browser); a reader outside a wall never sees the withheld summary. (medium)

_Visible:_ Sponsor 360 with warmth, scores, cooling and warm paths; "Capture now" on fixtures.

### Group C. Coverage, seats and annual meetings

**S9. Migration 0062: coverage and seats.** Files: the migration, policies, matrix, the coverage change command (end, start, audit, `ops.task`), seat commands, contracts, routes. Acceptance, tests first: two coverage rows in effect for one sponsor on one day are refused by the trigger, and the service answers first in a sentence; a change opens one task for the new owner; a target with no tie gets the new owner as its warm-path owner on the next read (M18's acceptance); only an approver changes coverage. (medium)

**S10. Migration 0063: annual meetings and notes without AI.** Files: the four `rel.agm_*` tables, 25.3 and 25.4 (bullets only; the draft move waits for S20) with rejection tests, routes, the travel-by reader. Acceptance: travel-by follows config; a non-attendee cannot write bullets; RSVP cannot move after the meeting is held. (medium)

**S11. Pages.** Files: `/coverage`, `/agm` and the meeting page, Sponsor 360's coverage, seats and meetings, preview, seed cases `uncovered_sponsor`, `coverage_change`. Acceptance: the uncovered sponsor is flagged; a coverage change in the preview moves the warm-path owner. (medium)

_Visible:_ the coverage map, the calendar with travel-by dates, seats on Sponsor 360.

### Group D. Track record and LP ownership

**S12. Rules 16.5 and 16.6, tests first.** _Builder model._ Files: fixtures 49 and 50, properties, the twin, `packages/calc/src/track-record.ts`. Acceptance: the worked examples reproduce; a superseded or future report is never chosen; figures pass through unchanged to the digit; 16.6 sums every row of a vehicle whatever its closing number. (medium)

**S13. Migration 0064: fund reports as designed, the seed and the read.** _Builder model_ (it builds part of a parked plan's migration and renames its schema). Files: `mon.fund_report`, `mon.fund_report_figure`, `pb.fund_report_readable` and their history tables exactly as `docs/03` lines 102 and 103 state them (no `fund_report_line`, no sponsor fund terms, no document read rule), `fundReportMachine` in `machines.ts` with section 15's two moves, the `ratio` kind and the fund-level fields of the `fund_report` schema in `config/extraction_schema.json` with their contract, flag `funds.reports` off, seed cases F1 to F4, `GET /sponsors/{id}/track-record`. Start from the parked plan's S6 entry and its section 4.6. Acceptance, tests first: the route reproduces examples F1 to F4 from the seed; a walled fund's reports answer 404 outside the wall; investor relations reads them and a viewer and a platform admin do not; every move but section 15's two is refused, and nobody but the system actor sends either; every seeded figure code is a field of the schema; `pnpm check:classification` passes with every column of both tables and their history tables classed `restricted_mnpi`, retention `books_and_records`. (large)

**S14. The LP ownership exceptions.** Files: the exceptions writer for 16.6 and the runbook `rescan_lp_ownership`. Acceptance: the 0.95 vehicle appears once on the exceptions list and the runbook reports it; the vehicle of fixture 50 whose clients came in at two closes does not appear. (small)

**S15. Pages.** Files: Sponsor 360's track record table and fund terms, the exceptions list's two rule labels, preview. Acceptance: a missing figure shows the placeholder with "Not reported", a stale report its mark, `dpi_above_tvpi` its words. (medium)

_Visible:_ a sponsor's track record by vintage, and the LP ownership exception.

### Group E. Generators and notes

**S16. Migration 0065: drafts and the library.** Files: `deal.generated_draft` (`opportunity_id` null for kind `ddq_answer` only) and `rpt.ddq_answer`, policies, 25.2 and the library's moves with rejection tests, routes without the AI call (a draft row only from a test seam). Acceptance: a library entry's author cannot approve it; an accepted draft cannot move; a deal kind without a deal, or a `ddq_answer` draft with one, is refused; investor relations reads and drafts library entries and creates, accepts and discards DDQ drafts, and reads no deal draft; a rejection test shows investor relations cannot create, accept or discard a draft of a deal kind. (medium)

**S17. The IC memo and prescreen prompts.** _Builder model._ Files: registry entries with their instructions in `PROMPTS` (D11), schemas, the number check, evals with their injection suites generated by `tools/synthetic`, the mock client's answers, routes. Acceptance: every eval passes on the mock; a draft with a number not in its inputs writes nothing and counts `number_not_in_sources`; a reader outside a deal's wall cannot request one (404); switch off answers 409. (large)

**S18. The Drafts panel and the deck.** Files: the panel, the `prescreen_deck` template, the writer call, preview. Acceptance: every slide carries "AI draft"; the deck is written only from an accepted draft. (medium)

**S19. DDQ answers.** _Builder model._ Files: the `ddq_answer` prompt, its evals (questions that match nothing), the paste route, the library page at `/reporting/ddq`. Acceptance: no answer cites a draft or retired entry; an unmatched question reads "No approved answer"; investor relations drafts answers. (medium)

**S20. AGM notes.** _Builder model._ Files: the `agm_notes` prompt, evals (personal and off-topic bullets dropped), the draft move, the meeting page's draft and approve. Acceptance: only the author approves; no statement begins as a recap ("we discussed"); logs hold no bullet text. (medium)

_Visible:_ an IC memo section and a prescreen deck labeled "AI draft", DDQ answers from the library, approved AGM notes.

### Group F. The weekly pack

**S21. The pack's content.** Files: the content builder for D28's parts in the weekly report's live read (found by name under `apps/api/src/`), its contract. No migration and no change to issues or their files. Acceptance, tests first: a reader who does not read relationships gets no cooling or coverage part; a walled deal's IC decision is absent outside the wall and is not counted; issuing a weekly report leaves every pack part out of the issue's content and files. (medium)

**S22. The page and the preview.** Files: the weekly page's "Team meeting" section, preview recordings. Acceptance: the section shows the two meetings inside 14 days with travel-by dates and the overdue task; an issue's files hold none of it. (small)

_Visible:_ the weekly team meeting pack.

### Group G. The exit

**S23. The default profile and the tags.** Files: `tools/synthetic/src/relationships.ts` (600 contacts, 8,000 interactions), the tags of section 12, the hash test, `docs/14` section 16 checked. Acceptance: the default seed loads in the time budget of `docs/12`; nothing generated before moves in the small profile. (medium)

**S24. Journey 6 end to end and the scan tests.** Files: `journey6.spec.ts` (Sourced to Closed with diligence, a check, a draft accepted, the IC decision, closing), the scan tests widened to every table and log line of this work after a capture through the route. Acceptance: both pass in CI; the scan finds no fixture message's body text in any row or log line. (medium)

**S25. The documents close.** Files: `docs/09` (the four lines checked), `docs/11`, `docs/04` prototype scopes, `docs/handoff/README.md`, `docs/SESSION_LOG.md`, decision 0040's "As built". Acceptance: style and employer checks clean. (small)

## 17. Numbers claimed (checked by listing on 2026-12-17)

| Thing | Last on disk (`main`, `5a520ac`) | Named elsewhere, not on disk | Claimed here |
| --- | --- | --- | --- |
| Migration | `0039_weekly_issue_no_count.sql` | `0040` to `0050` by lanes in flight | `0060` to `0065` |
| Decision record | 0035 | 0036 to 0039 by lanes in flight | 0040 |
| `docs/08` section | 15 | | 16 |
| Golden fixture | 44 (`44_cost_per_share.json`) | | 45 to 50 |
| `docs/18` section | 24 | | 25 |
| `docs/14` section | 15 | | 16 |
| Session log entry | 38 | 39 to 46 by lanes in flight | 47 |
| Prompt ids | four in the registry | `security_terms_extraction` (decision 0035) | `ic_memo_section`, `prescreen_deck`, `ddq_answer`, `agm_notes` |

Whichever work reaches a contested number first takes it; the other takes the next free one and says so in its pull request.

## 18. Risks, and how each is tested

| Risk | Test or guard |
| --- | --- |
| A background check's findings reach someone not entitled | The result table's policy; RLS tests per role; an API test that a deal team member's `GET .../result` answers 404; the page test in S4 |
| A summary captured before a wall reveals the walled deal | The withholding test of S6 (before and after the wall row); the count and the score drop for the outsider only |
| A raw mail body or subject is stored or logged | No such column; `subject_hash` no longer written and read by nothing; the widened scan tests of S24 over every row and log line |
| A score that does not add up | 16.1's property that the score equals its points; the page test in S8 |
| Scores that mislead where history is thin | Null with `no_interactions_in_window` and `too_few_interactions`, never zero or "not cooling" |
| An AI draft invents a number or a fact | The number check (writes nothing); evals with injection suites; "AI draft" on every draft and slide; sources listed |
| DDQ answers state something the firm has not approved | Only approved entries are input; the eval's unmatched questions |
| A stale or superseded fund report shown as current | 16.5's choice and stale mark; fixture 49's superseded and future cases |
| Two people's views of warmth differ | By design (D16); a test that the same reader gets the same figure twice |
| The mock provider reaches production | The startup refusal test (`docs/17` section 6) |
| Weekly pack shows a walled deal or counts it | S21's per-reader reads and the walled-count test; nothing of the pack is frozen in an issue |
| A deal whose check was not accepted enters IC unseen | `not_accepted` leaves the task open; S3's gate tests; the outcome word on the IC panel and in the memo input |
| A deal's other readers learn who is being checked | Role-named policies on checks and comments; a task title with no name; S2's RLS cases |
| Numbers taken by other branches | The listing rule of section 17 |

### Open points the repository could not settle, each with its closed default

| Point | Closed default |
| --- | --- |
| Whether a real provider's result arrives by callback | "Check for result" polls through the service actor; a callback would need an inbound route and its own record |
| Which figure codes a manager's quarterly report gives | The fund-level codes of the `fund_report` schema (D25); the parked plan adds the rest to the same schema |
| Interactions captured before S6 have no direction | Left out of reciprocity; a contact with only such rows is `direction_unknown` until new interactions arrive |
| Whether the strategy key of D3 clashes with a future key | S3 checks every key against the taxonomy at startup and refuses an unknown one |

## 19. What only the owner can do

- Choose and contract a real background check provider, which is a paid connector, with its vendor assessment (SEC-15.1); until then only the mock exists.
- Clear any real relationship, fund report or DDQ content for use under `docs/10`; until then the prototype holds synthetic data only.
- Decide, in a later record, any calendar access or application-level mail permission (decision 0032).
- Say whether the `subject_hash` values already stored may be cleared and the column dropped (D14): deleting data is his to allow. Until then new rows carry null and nothing reads the column.
- Assign people to roles, walls and coverage in a real installation.

## 20. What this does not do

- No calendar capture, no Outlook add-in, no background capture job.
- No stored or nightly scores; no score history.
- No GP fund accounting, no pooled track record, no peer benchmarks or quartiles (M20, Phase 6), no AI extraction of GP reports.
- No credit templates, credit figures or direct loans.
- No monthly new commitment report, no AI summary of a deal, no admin diagnostic views.
- No email or chat notifications; the team's tasks are `ops.task` rows.
- No typed entry of fund reports, and no pack in an issue or its files.
- No legal reading of a background check: the provider's findings are shown as given, and an approver decides.

## 21. Points considered and not taken

- **A nightly stored score** (D16): stale, and one figure for readers with different walls.
- **Seniority as a fifth score part** (D17, D18): mixes how warm with how senior.
- **A weight for unrecorded seniority** (D18): an invented figure.
- **A keyed hash of the subject** (D14): a key to manage for a column nobody reads.
- **Dropping `subject_hash` in S6** (D14): deleting data waits for the owner's word; stopping the writes removes the risk for new rows.
- **A withheld flag set when a wall is raised** (D14): no route raises walls, and the flag goes stale when one is lifted.
- **Results as hub documents** (D8): the hub is read by the deal team.
- **A free-text check subject** (D7): unclassifiable personal data.
- **A separate "checks clear" IC precondition** (D10): a second gate.
- **A second weekly document and an AI pack summary** (D28): duplication, and a prompt for little gain.
- **An AI Track Record Builder** (D25): nothing for it to decide; deterministic code cites better.
- **A pooled IRR across a sponsor's funds** (D25): needs cash flows the record does not hold.
- **AI extraction of GP quarterly reports now** (D26): its own prompt and evals, later.
- **AGM notes drafted from the materials** (D24): their text is not kept.
- **Answers drafted from the deal record** (D13): would state things the firm has not approved.
- **Scheduled reminder emails** (D5): a job and a mail sender.
- **Paths through two or more introducers** (D20): thin evidence.
- **Calendar capture** (D30): its own record first.
- **A typed fund report form through `stg.intake_row`** (D26): a second write path, staging rows read without the fund's wall, and no intake file.
- **A second fund report schema** (D25): two code sets for one record.
- **The pack frozen in an issue** (D28): relationship data to the wrong readers, or the whole issue refused to most.
- **An exclusion constraint on coverage** (D21): needs `btree_gist`, which the test database lacks.
- **DDQ drafts tied to a deal** (D13): a client's DDQ names none.
- **Instructions in `/agents/`** (D11): a second home beside the registry.

## 22. Sources read

From the repository (`main` at `5a520ac`): `CLAUDE.md`; `docs/04_MODULES.md` (M5, M6, M7, M17, M18, M23); `docs/09_ROADMAP_AND_BACKLOG.md` (Phase 5); `docs/03_DATA_MODEL.md` (`mon.fund_report` and its figure, `background_check`, `advisory_seat`, `rel.*`); `docs/07_AI_AGENTS_AND_HOUSE_STYLE.md` section 8; `docs/handoff/spec-security-terms.md` (the house form); decisions 0032 and 0033 and the index; `docs/SESSION_LOG.md` (the latest entries); migrations 0002 (`core.vehicle`, `core.lp_commitment`), 0003 (`ops.task`, `ops.data_exception`) and 0026 (`rel.*`); `packages/db/src/classification.ts` and `roles.ts`; `packages/contracts/src/schemas.ts` (`diligenceTemplateFor`); `apps/api/src/relationships/capture.service.ts` (the wall names); `config/diligence_templates.json`, `connections.json`, `definitions.json` (`relationships`), `extraction_schema.json`, `report_templates.json`; `ops/runbooks/verify_report_files`. Through the two reader's notes made for this task (as built, and the rules): `docs/01`, `docs/05`, `docs/06`, `docs/08`, `docs/12`, `docs/14`, `docs/17`, `docs/18`, `docs/handoff/spec-relationships.md`, `spec-report-files.md`, migrations 0013 and 0033, `packages/workflows/src/machines.ts` and `controls-pipeline.ts`, the pipeline and relationships services, routes and pages, the preview's pipeline routes, `tools/synthetic/src/controls.ts` and `relationships.ts`, `apps/web/e2e/journey6.spec.ts`, and the API tests named in section 18.

At the review: migrations 0005, 0006 and 0034; `docs/03` (the `mon` tables); `docs/18` sections 15 and 23; `docs/handoff/spec-credit-funds.md` (section 4.6, slice S6); `docs/handoff/README.md` (its credit funds paragraph); `tools/synthetic/src/generate.ts` (sponsor fund strategies) and `controls.ts` (the seeded deals); `packages/workflows/src/machines.ts` (`diligenceGate`); `packages/contracts/src/schemas.ts` (`PIPELINE_READ_ROLES`); and the files S6 names that write or require `subject_hash`.

No public source was read; no provider's interface is described as fact.

## 23. The review (2026-12-17)

One adversarial review of this file and decision 0040 made fourteen findings. Each was checked against the repository and all were taken:

1. (blocker) A null `subject_hash` broke 0026's check: migration 0061 drops that check, and S6 lists every file that writes or requires a hash, with the grep test kept to production code (D14, S6).
2. (blocker) The fund report design differed from `docs/03`, `docs/18` section 15 and the parked credit plan: the tables, reader rule and machine are now built as designed, with one schema renamed `fund_report` (D25, D26, S13).
3. (major) A typed form through `stg.intake_row` exposed walled figures and had no intake file: the form is dropped (D26).
4. (major) Rule 16.6 read only the highest close: it now sums every row of a vehicle, with a two-close example (16.6, fixture 50).
5. (major) The pack could not be frozen in an issue: it is a live, per-reader section of the weekly page (D28, S21, S22).
6. (major) "Readers of the deal" admitted the viewer and investor relations: checks and comments name their roles (D8, 5.5, S2).
7. (major) An exclusion constraint needs `btree_gist`: a trigger keeps coverage rows apart (D21, S9).
8. (major) A check not accepted passed the gate: it leaves the task open and shows on the IC panel (D6, D10, 25.1, S3).
9. (major) Nothing in the seed proved the strategy template: S3 adds a secondaries fund and a Prescreen deal after every existing draw (section 12).
10. (major) DDQ answers were tied to deals and kept from investor relations: the library moves to `rpt`, drafts carry no deal, and the page moves to `/reporting/ddq` (D13, S16, S19).
11. (minor) `/agents/` would be a second home for instructions: the registry keeps them, and S1 corrects `docs/07` (D11, S17).
12. (minor) The advisory seat is `mon.advisory_seat`, and the record lists every `docs/03` change (D22, decision 0040).
13. (minor) D29, D31 and D32 gained the alternative set aside.
14. (minor) A company check needs a company: allowed once `portfolio_company_id` is set, never on a fund commitment (D7, S3).
