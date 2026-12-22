# Register of decided questions (partial, working material)

> **State, 2026-12-02. Read this first.** This is working material of the review of open design questions (`docs/handoff/README.md` section 10), kept here so it survives the session that made it. It is not yet the record: decision 0025 is not written, and nothing below is built unless the code says so.
> - 144 of the 177 collected questions were judged once, on 2026-11-25, each from three independent views (practice, control, product or engineering) by one judge. The 33 questions on the Reporting, Packages pages and on analytics, the deal fit measures and the map were not judged.
> - No decision here has had its adversary check: the step where a second agent tries to refute each decision, and the completeness check after it, had not run. A decision may change when they do.
> - The owner's two directions of 2026-11-25 came after these were judged. Ten entries overlap the credit funds specification (`../spec-credit-funds.md`), which says how in its opening note; where the two differ, the specification is the later text.
> - The four entries marked "With the owner" are in `docs/handoff/README.md` section 8 in plain words.
> - When the review is finished, the register moves to `docs/decisions/` with decision record 0025, and this folder is deleted.

The questions the build had left open, each decided on 2026-11-25 under decision 0025 (not written yet). Every entry gives the decision, the reason, the alternative set aside and what follows.

144 questions: 45 stand as built, 95 change something, 4 are with the owner.

Status reads: **Stands as built** (nothing to build beyond the record), **To build** (decided, not yet built), **Built** (decided and built; the entry names the commit), **With the owner** (only he can do or know it).


## Deal performance against the underwritten base case

Full entries: [base-case.md](base-case.md)

| Id | Decision | Size | Status |
| --- | --- | --- | --- |
| BC-1 | Both are shown and one is judged. The entry case (the Confirmed version with the earliest case date) stays the default and is the only case whose status is badged and ... | medium | To build |
| BC-2 | The rule stands as built: on a plan date the sponsor's own figure; between two neighbouring plan dates a straight line by days, flagged; never extrapolated and never ... | small | To build |
| BC-3 | Confirmed as built: no staging table. A case is a Draft until a second person confirms it on the record; the confirmer is a deal team member or an approver and never the ... | small | To build |
| BC-4 | A case is entered on the position, after the closing, as built; nothing in the pipeline or the closing waits for it and no checklist item is added. Two changes. (1) The ... | medium | To build |
| BC-5 | A document of the position or a note both stay valid sources: whether a sponsor's model is ever filed on the platform is a fact of the outside world, and the product is ... | small | To build |
| BC-6 | The two values stand as decided starting values: 0.05 of the plan figure for revenue and EBITDA and 0.02 (2 points) for the gross IRR. They are configuration the firm ... | medium | To build |
| BC-7 | For a held position, as built: the gross MOIC is set against the MOIC on the underwritten path (our own flows compounded at the underwritten IRR), with the exit target ... | small | To build |
| BC-8 | Both. (1) The product checks every case against itself, as flags and never a block: docs/08 section 11 gains rule 7, one pure function in @pb/calc, answered for each ... | large | To build |
| BC-9 | It stays priced on the fair value of the latest approved credit quarter, in the one function, as built, and stays unjudged. Added in the same function: when our latest ... | medium | To build |
| BC-10 | None, as built, and a create stays refused. The page says so in one line in place of nothing: the card, with its anchor, reads 'A primary fund position holds no sponsor ... | small | To build |
| BC-11 | No outbox row is written now, by the base case or by any other workflow, and the text is corrected to say what is true: a transition writes its audit event in the same ... |  | Stands as built |
| BC-12 | No blended score and no merged verdict. A position has two named readings that are never added together: the company against plan (the status of EBITDA) and our return ... | small | To build |
| BC-13 | Detect and show, never adjust, and keep judging. It is check 7.4 of the rule of BC-8: at the entry snapshot's date the plan figure by rule 1 (the point's own, or a ... | small | To build |
| BC-14 | Yes, and it stays. The gap on the other side of the comparison is closed: a position not held in US dollars, or whose approved quarters are not in US dollars, gets no ... | small | To build |
| BC-15 | Gross only, as built. A base case holds and is compared on the gross MOIC and the gross IRR. Underwritten net figures are added to the case only when a net return of a ... |  | Stands as built |
| BC-16 | No: one base case per position and case date, as built. If a downside is ever wanted it is a labelled scenario drawn beside the base case, and the base case stays the ... |  | Stands as built |
| BC-17 | Yes, as one more watchlist rule, for held equity and continuation vehicle positions only. Flag behind_plan, severity watch, when the EBITDA of the current quarter stands ... | medium | To build |
| BC-18 | Yes: an Analytics tab 'Against plan' (/analytics/against-plan), internal only and never in a reporting package. One row per equity, continuation vehicle and credit ... | large | To build |
| BC-19 | Yes: the yield says why it is missing, from the one function, on both the Credit terms card and the base case card. The reasons are past_maturity, no_priced_quarter (no ... | small | To build |
| BC-20 | Yes, one is seeded, in the same dataset change as BC-8. Scenario loan_marked_down is applied to the first held loan in dataset order that is inside its term and has been ... | medium | To build |
| BC-21 | As built: the API is the one place the revenue bounds are checked, and the form does not check them. The review step already shows every figure in full before it is ... |  | Stands as built |
| BC-22 | As built: the API sets entered_at from its injected clock on every edit, and the database does not require it to move. |  | Stands as built |
| BC-23 | Refusing is right, as built: a scenario that no position can carry is left out, the check reports it and the generator refuses that seed; scenarios never share a ... |  | Stands as built |
| BC-24 | Settled by what happened: the feature reached main inside pull request 18, merged with a merge commit on 2026-11-19 at the owner's word, with pull requests 22 and 24 ... |  | Stands as built |
| BC-25 | The published demo already shows the card: the demo artifact (Version 22) was rebuilt from main and republished on 2026-11-19, and the website's private preview with it. ... | small | To build |
| BC-26 | Yes: history follows the wall of its record. For the two base case history tables the read policy keeps its three roles (operations, approver, auditor) and adds the ... | small | To build |
| BC-27 | All five stand as built: (1) the database enforcing more than the design asked, extended by BC-3 to the role of each move; (2) the reason no_invested_capital; (3) no ... |  | Stands as built |

## Valuation suggestions

Full entries: [valuation-suggestions.md](valuation-suggestions.md)

| Id | Decision | Size | Status |
| --- | --- | --- | --- |
| VS-1 | As a position. Each pooled commitment (core.commitment with client_id null) has exactly one position: a core.investment row of deal_type.primary_fund on the same vehicle ... | large | To build |
| VS-2 | As built: one list in config for every deal type, the capital account balance first, then the report bases; the first source with a value is the suggestion, the others ... | medium | To build |
| VS-3 | Rules 12.2 and 12.3 stay, and equity is enterprise value less net debt; the record's total_equity is never used. Two additions, tests first. (1) Rule 12.6, the sponsor's ... | medium | To build |
| VS-4 | Suggested with its flags, never held back. Four changes. (1) accept and applyToDraft require a reason when the lines do not tie (ties false) or the contributions differ: ... | medium | To build |
| VS-5 | Three parts. (1) The report rules (12.2, 12.3 and 12.6) give no value, with the reason flows_since_reference_mark, and a scaled mark is never rolled forward. (2) Only a ... | large | To build |
| VS-6 | Four labels, by distance from what the sponsor stated. capital_account_balance (a fund position included): valuation_method.sponsor_mark, 'Sponsor mark'. ... | small | To build |
| VS-7 | Refused both, as built: whoever approved a run behind an accepted suggestion, or typed one of its figures, takes neither dealTeamApprove nor lock on any version of the ... | medium | To build |
| VS-8 | Tracked by history, by a rule the system reads from its own documents. When a quarter's rows are generated, a held position of an equity deal type gets a ... | medium | To build |
| VS-9 | Who issued it and whom it is for, matched exactly; a statement that does not come to exactly one account goes to a person, and 'fund statement' is never the default. The ... | large | To build |
| VS-10 | By a relink that is allowed whatever was approved on the document. A new command sendBackToReview: Classified to NeedsReview, operations, reason required, on a document ... | large | To build |
| VS-11 | No, as built: suggestionBar answers private_credit before any source is read, and the run page says so. A credit statement is read and reviewed like any other. |  | Stands as built |
| VS-12 | No, as built: suggestionBar answers not_usd from the position's currency, nothing is converted, and every Draft is written in USD. The position's currency is the ... |  | Stands as built |
| VS-13 | Every role that reads the valuation, as built: the stored inputs in every state and the lock text once Locked. The suggestion itself stays with the four roles. The check ... |  | Stands as built |
| VS-14 | Yes, now, for every table audit.add_history covers. A history row is read by operations, approvers and auditors as today, and only when the base table's own read rule ... | large | To build |
| VS-15 | By a new review decision, not_stated: a named reviewer says the document does not state a field the model answered. For the share of the vehicle it means the lines are ... | medium | To build |
| VS-16 | Operations alone accept, apply to a Draft and dismiss, as built, in the machine, at the route and in the database. The deal team, approvers and auditors read. Viewers, ... |  | Stands as built |
| VS-17 | It refreshes and raises none, as built: promoteQuarterlyPerformance derives each Open suggestion of the position again inside the promotion, and a refresh never creates ... |  | Stands as built |
| VS-18 | Yes. The transaction that approves a cash flow for a position (the reconcile step that writes mon.cash_flow) refreshes that position's Open suggestions, as a lock, a ... | small | To build |
| VS-19 | Yes, as built: applyToDraft puts the value, the method and the keys on the open Draft, which keeps its date. The key suggestion.periodEnd holds the statement's quarter ... |  | Stands as built |
| VS-20 | Yes, as built: valuationVarianceFlag (0.1) through atOrAboveVarianceFlag is the one test for the Variance badge and for 'Sources differ'. 'Sources differ' is advisory: ... |  | Stands as built |
| VS-21 | The contributions tolerance stays 0.02, measured against the band of VS-4. The tie tolerance changes form: it is worked out from the figures as printed. For each of the ... | medium | To build |
| VS-22 | It stays a constant in code: LOCK_WAIT_MS = 5000 in apps/api/src/suggestions/derivation.service.ts. |  | Stands as built |
| VS-23 | Neither an outbox event nor a task for a suggestion in this build. The audit trail, the Suggestions tab, the board's Suggested column, the deal tab, the run page and the ... |  | Stands as built |
| VS-24 | In the prototype it is measured on the prototype extractor only, and every record says so in those words. Before a real model's reading is relied on, the same gold set ... | medium | To build |
| VS-25 | Every item moves to decided. Decision record 0025 holds each decision with its reason and the alternative set aside. Decision 0023 keeps its text; its Status becomes ... |  | Stands as built |
| VS-26 | The preview already does: the published demo was rebuilt from main and republished on 2026-11-19 (Version 22) and carries the suggestions with their walkthrough. The ... |  | Stands as built |
| VS-27 | Settled by events for what was built: the feature went to main in pull request 18, merged at the owner's request on 2026-11-19 with the slices as its commits, after ... |  | Stands as built |
| VS-28 | No longer. A statement approved for a quarter whose own mark is Locked is always compared with that mark (rule 12.8: difference S - L, percent over L). Within ... | medium | To build |

## Data operations, documents, monitoring, portfolio, access, pages and the preview

Full entries: [everything-else.md](everything-else.md)

| Id | Decision | Size | Status |
| --- | --- | --- | --- |
| EE-1 | Only marked. On approve the quarter on record is read again in the approval transaction, as today. When the four figures the file carries all equal it as decimals (the ... | small | To build |
| EE-2 | Hold it. A new command `hold` moves a row validated > flagged, for operations and the deal team (the roles that may approve), with a required reason. It adds the finding ... | medium | To build |
| EE-3 | The machines stay as they are: no deal team member is given reject, start or apply, inside a wall or outside it. A wall that holds a position needs an operations user ... | medium | To build |
| EE-4 | A staged cell is never edited in the product. The row "flagged > validated (after edit)" is replaced by two served rows. (1) `revalidate`, by the service, precondition ... | medium | To build |
| EE-5 | No re-import and no person's step: the product takes the comparison again itself. Intake stays idempotent by content. At approve, each target's quarter on record is read ... | medium | To build |
| EE-6 | No. Approving a weekly row is an operations step, because what it does is open a Draft valuation and docs/18 section 1 gives that to operations alone. The weekly approve ... | medium | To build |
| EE-7 | (1) The move tested against `intake.weeklyVarianceThresholdPct` is always the move against the position's carrying value on the report date, read from the one function ... | medium | To build |
| EE-8 | All three stand. (a) A label the mapping does not list is never put in a bucket; the mapping is config, and the firm adds a line for Other if its taxonomy ever has a ... | medium | To build |
| EE-9 | They stay, for what they do: reading inbound workbooks and text PDFs with every cell as text, hard limits and the same code in the API, the preview and the generator, ... |  | Stands as built |
| EE-10 | The code already settles it and the table keeps no person's row from Received. A document indexed while `ai.classifier` is off does not stay Received: the index moves it ... |  | Stands as built |
| EE-11 | None becomes a column and no side table is added. They stay on the approved run in stg.extracted_value, each with its page, quote and the reviewer's decision, read ... | medium | To build |
| EE-12 | Yes to both. The run detail replaces the bare `highlights` and `commentary` with `narrative.highlights` and `narrative.commentary`, each carrying the drafted text, the ... | medium | To build |
| EE-13 | Config rules, in one place. `retryBudget` in the extraction run machine reads the two limits from the record it is handed (`schemaRetryLimit`, `transientRetryLimit`), ... | small | To build |
| EE-14 | Not config. It is a constant in code, in one place: `EQUITY_DEAL_TYPES` in packages/workflows/src/controls-suggestion.ts (equity co-investment and the two continuation ... | small | To build |
| EE-15 | The system marks it cleared and operations close it; the system does not change the state. Operations stay the only role that resolves an exception, and the machine, the ... | medium | To build |
| EE-16 | Yes, now. A failed classifier call is logged with the error's name and a bounded code, as the extraction runner does, never its message. The runner's `errorSummary` ... | small | To build |
| EE-17 | Every AI switch is off in the schema: `ai.extraction` and `ai.assistant` stay false and a new migration sets `ai.classifier` to false, so a new database, production ... | medium | To build |
| EE-18 | None is a question for the owner. One is a gap to close now: the alerts the workflows already write (a reopened valuation writes an ops.task row for each prior approver) ... | medium | To build |
| EE-19 | Inside the tool, with no outside channel. (1) Watchlist flags and capital notice alerts stay worked out at read time (evaluateFlags; the notice alerts of ... | medium | To build |
| EE-20 | No command writes ops.outbox in the prototype and none is added now. The opening sentence of docs/18 is corrected: a transition writes audit.event, and emits an outbox ... |  | Stands as built |
| EE-21 | Add three rules to evaluateFlags, each on the latest approved credit quarter and each silent when an input is missing. (1) ltv_above_max: loanToValue(net debt through ... | medium | To build |
| EE-22 | No. A position with no row in mon.realization_outlook answers 'not set': GET /api/v1/monitoring/outlook/{investmentId} returns outlook null, horizonMonths null, note ... | small | To build |
| EE-23 | Yes to the policy, applied in two steps. (a) From entry to the first quarter end a position is held at, it is carried at its approved contributions less its approved ... | medium | To build |
| EE-24 | One rule in packages/calc, used by every read: carriedNav. For an as-of date it is the latest Locked mark dated on or before it, plus approved contributions, less ... | large | To build |
| EE-25 | The headline total stays all or nothing: invested, distributions, NAV and gross MOIC are null while any vehicle share is null, with the reason, as built. Beneath it the ... | small | To build |
| EE-26 | No. A vehicle's total is stated only from lines the reader is shown. While any line of the deal is hidden from a reader, every vehicle total is the placeholder with its ... |  | Stands as built |
| EE-27 | Not today. No write path for LP commitments or for a final close date exists (they come from the seed alone), so there is no event to open an exception on and nobody who ... |  | Stands as built |
| EE-28 | The route stays open to every signed-in role with counts under the caller's own row-level security, and the page says the counts cover the records the reader can see. ... | small | To build |
| EE-29 | Yes. asOf goes through the shared as-of query schema with parseOrProblem: a malformed or impossible date answers 400 validation, an absent one means the clock's today. ... | small | To build (built in part) |
| EE-30 | Config is the one home of every threshold, and a key nothing reads is deleted. (1) irr.minHoldYearsForDisplay: read by one strict reader and passed into packages/calc; ... | medium | To build |
| EE-31 | It is the firm's definitions and thresholds in words, for every signed-in role, as the UI pass left the page (names in words, build notes and file paths not shown). Two ... | small | To build |
| EE-32 | No. The system step stays, and no column grant is given to deal_team on mon.deal_change_request or to approver on mon.capital_notice. A step is taken only after the ... |  | Stands as built |
| EE-33 | Confirmed as built and proven cell by cell in packages/db/src/rls/matrix.ts, with one narrowing: a platform admin no longer reads the wire register. A new migration ... | small | To build |
| EE-34 | (1) Replay window: config key api.idempotencyReplayHours (24). Inside it a repeat replays. After it the key is spent: a request with that key answers 422 ... | medium | To build |
| EE-35 | Yes. On every route marked ifMatch, a request with no If-Match, or with '*', answers 428 precondition-required and changes nothing. A named row version works as today: ... | medium | To build |
| EE-36 | It stands. Outside production an unset PB_FIELD_KEY_HEX falls back to the documented development key; production refuses to start without a key, and that refusal is ... |  | Stands as built |
| EE-37 | Yes, in streams of its own so no other value moves. (1) The walled_deal wall gains ops.two. (2) The walled position's seeded marks are prepared by ops.two and deal-team ... | medium | To build |
| EE-38 | (1) One position per vehicle. Closing > Closed writes one core.investment for each vehicle whose allocation lines have a received total above zero, read as the system ... | medium | To build |
| EE-39 | All thirteen listed places are already reworded and guarded by the UI pass (slice 14, commit 1b82e50); nothing more is built for them. Three leftovers are closed in one ... | small | To build |
| EE-40 | Every table name, audit action name, actor type and run error code a page prints is said in words by one module, apps/web/src/lib/record-words.ts, with a generated ... | medium | To build |
| EE-41 | Yes, and no form keeps a typed id. (1) One component, apps/web/src/components/DocumentPicker.tsx: a combobox of titles (type and date under each) from GET ... | large | To build |
| EE-42 | The pass is done but for one leftover. Settled by decision 0026 and docs/06: Home is titled 'Home' with no greeting; an empty state is one title and one reason; the deal ... | small | To build |
| EE-43 | One read, GET /api/v1/work-queues, answers every count for the caller. A count is the number of records the caller can open that sit in a state from which one of the ... | medium | To build |
| EE-44 | Yes. config/role_focus.json stands as the standing default: each role's areas, tab orders, home sections and work lines as written, and the fixed precedence approver, ... |  | Stands as built |
| EE-45 | qtd_ytd_basis and sign_flip are tags on existing positions, chosen by a property and adding no row. qtd_ytd_basis: an active position held since before the prior year ... | medium | To build |
| EE-46 | Yes, for synthetic data only, as decision 0008 says: the preview demonstrates access rules and does not enforce them, and it keeps the role switcher and one shared ... | small | To build |
| EE-47 | Yes. Each navigation area loads as its own chunk through TanStack Router's lazyRouteComponent in apps/web/src/app/router.tsx: pipeline; portfolio with the deal workspace ... | medium | To build |
| EE-48 | The rule: a rule has one production home; a test may restate it only as an oracle, says so in a comment and reads thresholds from config; two statements that cannot ... | small | To build |
| EE-49 | The record is brought in line with what is built; no code changes. docs/13 section 2 keeps its table as the production target and gains what the prototype built for ... |  | Stands as built |
| EE-50 | It had not been; it was read on 2026-11-25 and is recorded in decision 0003 with that date. Retention: consumer plans keep data 5 years when the model-improvement ... |  | Stands as built |
| EE-51 | Four, recorded as the owner's acts and not as unfinished build work: (1) telling IT and the manager that the repository exists and asking whether it can live in the ... |  | With the owner |
| EE-52 | From the next feature on: one pull request per feature (one decision record), opened when its first slice is green and merged by the owner before the next feature's pull ... | small | To build |
| EE-53 | Yes, by record changes only. (1) docs/11 keeps its legend N, P, B; the nine rows marked Y (A5, B6, C3, C4, E3, E8, E9, E10, E14) become B where the row names the test ... |  | Stands as built |
| EE-54 | All nine listed items are closed in code as read today, and only the record changes: (1) a 401 from /api/v1/auth/me signs the person out; (2) the intake file list counts ... |  | Stands as built |

## Platform: Microsoft 365, the site, CI, the repository and standing records

Full entries: [platform.md](platform.md)

| Id | Decision | Size | Status |
| --- | --- | --- | --- |
| PL-1 | Build the server half now; leave the browser half until there is an authority to run it against. (1) PB_MOCK_IDENTITY=false selects a new EntraIdentityProvider (kind ... | medium | To build |
| PL-2 | Not now. The OpenAPI 3.1 document stays the only one until Phase 6 builds the read API of module M21. With it, a second generator in packages/contracts writes a Swagger ... |  | Stands as built |
| PL-3 | Not now. Ask stays as built (eight template answers from the reader's own queries, switch ai.assistant off by default) until Phase 6 builds the assistant of module M15. ... |  | Stands as built |
| PL-4 | The code stays neutral to the three shapes and the build does not ask. Typed work (tagging, extraction, commentary) stays in packages/ai behind AiModelClient with schema ... |  | Stands as built |
| PL-5 | Power Apps, Power Automate and Copilot Studio get read access only, through the connector document of PL-2, acting as the signed-in user. No write in the first version; ... |  | Stands as built |
| PL-6 | No tenant is assumed, waited for, or ever connected from this repository. Stand-ins: tokens signed in the test with a made-up issuer (PL-1), the generated connector ... |  | Stands as built |
| PL-7 | Nothing is laid out now: no folder and no pipeline step. The rule is fixed for the day an asset exists: any Copilot Studio agent or Power App that Portfolio Beach ... |  | Stands as built |
| PL-8 | Branch builds are not wanted, and the build runs no experiment to make them pass. The check 'Workers Builds: portfolio-beach' is not part of the gate and is never to be ... |  | With the owner |
| PL-9 | The domain stays where it is: the one routes line of wrangler.toml, and the site stays on the domain the owner named. The repository names it because it is ... |  | Stands as built |
| PL-10 | It stays hidden. SITE.findable remains false, and the build never sets it true. Only the owner turns that switch. docs/16 section 5 says why in one sentence, in the same ... |  | Stands as built |
| PL-11 | Amend docs/16 section 5, title and text, to name the one exception: the static website (the pages, generated media and recorded demo of apps/site, synthetic data only) ... |  | Stands as built |
| PL-12 | Storage stays as built: the media is committed under apps/site/media, in a commit that holds nothing else. No Git LFS, no second branch, no publish from Actions. It is ... | small | To build |
| PL-13 | Both outlets stay, each with one job. The site's demo is main. The private artifact is the head of the open pull request, so the owner can look before he merges. The ... | record | To build |
| PL-14 | One entry script is acceptable for the prototype; no route is split now. Splitting is taken up in Phase 6 with the performance budgets of docs/17 section 8, and done ... |  | Stands as built |
| PL-15 | The rule does not move: SEC-17.5 and docs/16 line 7 ask for a private repository, and no record is edited to say public is acceptable. The record states the fact: public ... |  | With the owner |
| PL-16 | (1) The gate is GitHub's CI on the head commit of a pull request that is not a draft: guard, ci, security, and e2e where it applies. Nothing run in a session replaces ... | small | To build |
| PL-17 | The build pins them now, and CI checks the pin. Every 'uses:' in .github/workflows/ci.yml and site.yml becomes owner/repo@<full 40 character commit> with the tag as a ... | small | To build |
| PL-18 | Main requires four checks, named as GitHub reports them: `employer-data and style guard`, `ci`, `security`, `e2e`. Never `CodeQL` and never `Workers Builds: ... | small | To build |
| PL-19 | No new analysis tool. The class the lint rules miss is closed with rules and tests the repository owns. (1) In `eslint.config.js`, product code may not call `replace` ... | medium | To build |
| PL-20 | Yes. `pnpm check:licenses` reads the Python worker too. tools/dependency-check gains a reader of the worker's installed environment (each `*.dist-info/METADATA` under ... | small | To build |
| PL-21 | The two audits run in three places: on every pull request (as now), on every push to main, and once a week on a schedule. A new check, `pnpm check:audit:exceptions`, ... | small | To build |
| PL-22 | Yes. CODEOWNERS names the repository owner's GitHub handle (the account name in the repository's address) on every line now, lists only paths that exist, and marks the ... | small | To build |
| PL-23 | No major-version pull request stays open undecided. Rule: when a major's `ci` fails, the next session either takes it in a slice of its own or adds an `ignore` for that ... | small | To build |
| PL-24 | Work lands one slice at a time. (1) A slice is cut in its specification to about 800 changed lines or fewer, not counting generated files (the lockfile, apps/site/media, ... | small | To build |
| PL-25 | One new decision record, 0025 'Who decides what', states the owner's instruction word for word, the build's reading of it, the order of principles a to f, and the list ... | record | To build |
| PL-26 | The code moves; the permission rule is not touched. `apps/api/src/data/` is renamed `apps/api/src/data-health/` with `git mv` (the controller keeps its file name and its ... | small | To build |
| PL-27 | This is the owner's. Nothing in the build waits on it and nothing in the build changes with the answer: every outside system sits behind an adapter with a mock, and no ... |  | With the owner |
| PL-28 | Yes, now, from what is read and not from memory, and again at each phase exit, before gate G0, and whenever a session meets a blocked host or finds the environment ... | record | To build |
| PL-29 | The hook becomes part of every clone that installs dependencies, and the deny-list pass is tied to the review. (1) A tracked hook, `.githooks/pre-push`, runs ... | small | To build |
| PL-30 | PostgreSQL is the engine: decision 0002 becomes 'Accepted for the prototype; re-confirmed with IT at merge', as 0001 reads. No engine-neutral layer is built. The record ... |  | Stands as built |
| PL-31 | No workflow engine product, in the prototype or as a design assumption. A workflow's state lives in its table and moves only through its transition table inside one ... | medium | To build |
| PL-32 | No infrastructure code, Dockerfile or compose file is written in the prototype, and no tool is chosen now. The tool is IT's house tool, asked at gate G0 (PL-27); if the ... |  | Stands as built |
| PL-33 | They stand as built: voice bf_emma, speed 1, a 350 ms gap after each caption, the two spoken forms. It is not an open item and nothing waits on it. If the owner hears ... |  | Stands as built |
| PL-34 | The arrangement stands as decided: the seven roles' areas, tab orders, home sections and work lines in `config/role_focus.json` are the standing default, each line stays ... | small | To build |
| PL-35 | Yes, for the lines where the transition tables make the role the next actor, and from one route. (1) `@pb/workflows` gets one list, `WORK_QUEUES`: each queue names a ... | medium | To build |
