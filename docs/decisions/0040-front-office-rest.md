# 0040: The rest of the front office (diligence, background checks, generators, relationships, coverage, annual meetings, track record, weekly pack)

- **Status:** Accepted for the prototype under the owner's instruction of 2026-11-18 to decide, record and build. Nothing is built. This record and its specification were written on a stand-in model at the owner's word of 2026-12-17, and both wait for the builder model's review after its limit resets on 2026-12-23; its slice S1 confirms or amends each decision with its reason.
- **Date:** 2026-12-17
- **Deciders:** the build, under the owner's standing instruction of 2026-11-18.
- **Specification:** `docs/handoff/spec-front-office.md` (issue 79). Each decision below is its D with the same number; the specification holds the full text, the rules and the slices.

## Context

`docs/09` Phase 5 has four unchecked lines: diligence templates, the IC gate, IC decisions, generators and the background check workflow; relationship capture, scores, warm paths, cooling alerts and Sponsor 360; commitments, track record, pacing, advisory seats, the coverage map, the AGM calendar and notes and the weekly pack; and the exit (journey 6 end to end, and no raw email body persisted). The pipeline, the pass log, allocations, the fit flag, IC decisions with conditions as tasks (0033), contacts and interactions with the capture service (0032) and pacing (0033) are built. The team is an LP and co-investor team: its front office is diligence on a sponsor's deal or fund. Credit is parked and there are no direct loans (the owner, 2026-12-09).

## Decisions

1. **An LP's front office, credit parked.** No new credit template, key or figure. Reason: the owner's words. Set aside: a credit fund commitment's own tasks.
2. **Extend, never duplicate.** The deal and `rel` tables, `dealStageMachine`, the pipeline and relationships routes and pages, the preview, journey 6, the weekly issue and `ops.task` are extended. Reason: rule 7. Set aside: a front office module of its own.
3. **Templates by deal type and fund strategy**, then deal type, then default; one secondaries key for the seed, no credit key. Reason: M7's order. Set aside: a template file per strategy.
4. **Task comments are append-only rows.** Reason: an audit trail of findings. Set aside: an editable notes field.
5. **Reminders are computed at read** (due soon within config days, overdue); no stored reminder, mail or job. Reason: decision 0028 keeps the prototype free of background jobs. Set aside: scheduled reminder emails.
6. **A background check is its own record with one required diligence task**, closed only through the check. Reason: M7 and M23 without a second task system. Set aside: a check as a task with a status text.
7. **A check's subject is a contact of the deal's sponsor, the sponsor or the deal's company, by id.** Reason: SEC-6.4. Set aside: a free-text name.
8. **Results are a new data class, `restricted_personal`, in their own table read by approver, auditor and service**; the deal team sees the state and the outcome word only. No role gains or loses a permission on an existing table. Reason: M23's test. Set aside: results as hub documents, which the deal team reads.
9. **One provider interface and a stand-in provider**, registered in `config/connections.json` with a kill switch and health probe, refused in production. Reason: `CLAUDE.md` 3c, SEC-15.1, SEC-15.4. Set aside: a real provider now (a paid connector, the owner's call).
10. **The IC gate is unchanged**: a check's task is a required task. Reason: no second gate. Set aside: a "checks clear" precondition.
11. **Generators are prompts in the registry** (`ic_memo_section`, `prescreen_deck`, `ddq_answer`) with evals, redaction and the mock client by default; drafts live in `deal.generated_draft`, labeled "AI draft"; a draft with a number not in its inputs writes nothing. Reason: M7, `docs/07`. Set aside: drafts as hub documents.
12. **The prescreen deck file comes from the existing presentation writer.** Reason: one writer. Set aside: a second deck writer.
13. **DDQ answers come only from approved library entries**, approved by someone other than the author; an unmatched question goes to a person. Reason: M7's words. Set aside: answers drafted from the deal record.
14. **Capture gets its routes, and decision 0032's two open points close**: `subject_hash` is no longer written or read, and clearing and dropping it waits for the owner's word (deleting data); a summary naming a record behind a wall the reader is outside is withheld at read, from lists, counts and scores. Reason: SEC-13.1, 13.2, 5.3. Set aside: a keyed hash; a flag set when a wall is raised.
15. **Interaction direction and contact seniority are recorded.** Reason: reciprocity and seniority need them. Set aside: seniority guessed from the title.
16. **Scores are worked out at read** from what the reader may read. Reason: walls, and no stale figures. Set aside: M6's nightly stored score.
17. **A contact's score is recency, frequency, reciprocity and breadth, weights in config summing to 100, and equals the sum of its rounded parts** (`docs/08` 16.1). Reason: M6's acceptance. Set aside: seniority as a fifth part.
18. **Seniority weighs contacts into a sponsor's warmth** (16.2); a contact with no score or no seniority is left out and counted. Reason: M6's "seniority weights". Set aside: a weight for unrecorded seniority.
19. **A contact cools against the median gap of its own history** (16.3); too little history answers "not enough history". Reason: M6's "normal pattern". Set aside: one fixed number of days.
20. **Warm paths are direct ties, then one introducer at the same sponsor, then the coverage owner** (16.4). Reason: what the data can support. Set aside: longer paths.
21. **Coverage is dated rows changed by the approver**, with an `ops.task` for the new owner; the warm-path owner follows at read. Reason: M18's acceptance. Set aside: a notification table.
22. **Advisory seats are dated records without states.** Reason: nothing moves but dates. Set aside: a seat machine.
23. **The annual meeting calendar** has attendees and materials as tables, and a travel-by date computed from config. Reason: M18; keys with policies. Set aside: attendees as json and a stored travel-by date.
24. **AGM notes are drafted from the attendee's bullets only and approved by that attendee.** Reason: `docs/07`; meeting material text is not kept (SEC-6.4). Set aside: drafting from the materials.
25. **The track record reads `mon.fund_report` and its figures, migrated as `docs/03` states** (not `fund_report_line`); figures as reported, no total across funds; the builder is code, not a prompt (16.5). Reason: decision 0027, rule 10. Set aside: a pooled IRR; an AI builder.
26. **Fund reports enter by the seed and a staged form approved by a second person.** Reason: rule 5 without a new staging table. Set aside: AI extraction of GP reports for now.
27. **LP ownership that does not sum to 100% after final close is an exception** (16.6). Reason: M17's acceptance. Set aside: leaving it to Phase 6.
28. **The weekly pack is the weekly issue with more sections**, each read under its source's roles and walls, with no AI paragraph. Reason: rule 7. Set aside: a second weekly document; an AI summary.
29. **Beyond `docs/09`, the contact picker, the LP ownership exception and a read of recorded fund terms are taken**; the AI deal summary, diagnostics, the monthly new commitment report and peer data are not. Reason: each taken item serves a Phase 5 line or a stated acceptance.
30. **No calendar capture.** Reason: decision 0032 keeps calendar access for its own record.
31. **The default profile reaches 600 contacts and 8,000 interactions.** Reason: the scores need history.
32. **Built on the stand-in, reviewed by the builder model**: each slice reviewed twice, judgement slices marked for the builder model. Reason: the owner's word of 2026-12-17.

## Consequences

- Migrations `0060` to `0066` (each listed again before use), `docs/08` section 16, `docs/18` section 25, `docs/14` section 16, golden fixtures 45 to 50, four prompt ids.
- One new data class (`restricted_personal`); no new role; no change to an existing role's permissions.
- `docs/03` changes: `rel.interaction.subject_hash` no longer written (dropped only on the owner's word); `background_check` results move to their own table; `rel.agm_event` attendees become a table and its travel-by date is computed.
- What only the owner can do: a real background check provider, clearing real data, any calendar or application mail permission, and allowing the stored `subject_hash` values to be cleared and the column dropped.
