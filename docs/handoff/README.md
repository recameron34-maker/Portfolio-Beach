# Handoff: where the build stands and how to pick it up

Written 2026-11-18, about 17:10 UTC, by the build session, because the week's usage was running low. The owner's instruction for the rest of this session: push as much finished product as possible, write down how to resume, and run the full review process later.

Read this before `docs/SESSION_LOG.md` when you pick the work up. Update or delete it when it no longer describes the state. Last brought up to date on 2026-12-02, at the close of the review run: every gate of section 6 ran that day on the final code (`docs/SESSION_LOG.md`, session 16). The reviews of the Packages pages and of the UI pass, and the fixes of both, are of 2026-11-25.

**Who builds what (the owner, 2026-11-18):** the work listed in section 10 is to be built by Fable only, the builder model `CLAUDE.md` names. A session on any other model works within section 11 (UI work) and leaves section 10 alone.

## 1. State in one table

| Work | State | Where |
|---|---|---|
| Everything up to valuation suggestions (decisions 0016 to 0023) | Built, reviewed three ways, fixed, merged into `main` on 2026-11-19 | Pull request 18, commits up to `44104ff` |
| Reporting, Packages pages (decision 0024) | Built, merged, then reviewed and fixed on 2026-11-25: 22 findings, all fixed, each with a test that failed first. What was found, what was decided and what was left are in decision 0024, "After the verification" | Section 2 |
| The review of every open design question | Paused after collecting. 177 questions listed, none decided | Section 4 |
| The UI pass, the ledger look (decision 0026) | All fourteen slices built and merged on 2026-11-19. Reviewed in two rounds and fixed: slices 1 to 9 on 2026-11-19, slices 10 to 14 on 2026-11-25 (27 findings: 23 fixed, 1 kept and recorded as a decision, 2 fixed in part, 1 not taken because it needs the preview's probe changed). Closed on 2026-12-02; what remains of it is listed | Section 11 |
| The website (`apps/site`) | Restyled in the UI pass. Its screenshots, its brochures and four of its six recordings were made again from the restyled app on 2026-11-25; two recordings still show the old look | Section 7 |
| The demo artifact | Version 22, published from `main` on 2026-11-19: it has the ledger look and the Packages pages, and none of the fixes of 2026-11-25 | Section 3 |
| Pull requests | 18, 22 and 24 are merged into `main`. Everything after `92a126a` (the fixes of both reviews, and the close) is pushed to the branch and is not in `main` until a pull request carries it there. None is open yet. A human merges | Section 5 |
| The dependency audit | Green with no exception listed since 2026-12-02, after three new advisories turned it red that day (decision 0016) | Section 5 |

Branch: `claude/gifted-tesla-eg7s85` (the only branch the session may push to). Run `git log --oneline 92a126a..HEAD` to see what landed after the last merge into `main`.

Next free numbers when this was written: decision record 0025 (0024 is the Packages pages, written in its slice 8), migration 0024, `docs/08` section 13, golden fixture 32, `docs/18` section 15, capability row E16. Check before using one. (Migration 0024 was used on 2026-11-25 for the submitter of a package; the next free migration is 0025. Decision record 0026 is the UI pass.)

## 2. Reporting, Packages pages: built, reviewed and fixed

**Done.** Every slice is committed and merged, the review ran on 2026-11-25 with its fixes, and every gate passed on the fixed code on 2026-12-02. Nothing in this section is waiting.

What the review found, in two lines. A package read a Locked mark only when it was dated on the quarter end itself, so the position whose sponsor closes its books three days early had no begin NAV, no gain and three failed checks in every package. And the gate kept apart only whoever started the Draft: a person holding investor relations and approver could generate, override, submit, approve and release a package alone, for a client they were not entitled to. The other findings were at the boundary (blank reasons, an as-of date after today, the list answering the whole stored row) and on the pages (keyboard focus, a released package's way to its corrected version, wording). All 22 are fixed, each with a test that failed first. What was decided, and the six things left with their options, are in decision 0024, "After the verification"; the session log has the detail (session 14).

The rest of this section is kept as the record of how a feature is built and reviewed here, for the next one.

Specification: `docs/handoff/spec-report-packages-web.md` (eight slices, section 11 of the file; where it says decision 0022 read 0024).

Committed slices:

| Slice | Commit | What |
|---|---|---|
| 1 | `82f7dd8` | Shared pieces, no behaviour change (`canonicalJson`, `flowKindOf`, `snapshotRequestOf`) |
| 2 | `f6b64b3` | `changeLog` in the contract and the API |
| 3 | `633ce30` | The static preview: the four simulated routes |
| 4 | `e3c91b3` | `StepStrip`, `packages.ts` (words, steps, formats), `formatUsdExact`, the config key |
| 5 | `df97986` | The list page, the start form, the Packages tab, the role focus |
| 6 | `384a82f` | The package page's read only cards |
| 7 | `7fc2225` | The commands: buttons by role and state, the override dialog, the explanations dialog, If-Match |
| 8 | `62fb769`, `5503e38` | `failingPackageCase`, the browser journey, the probe walk, decision record 0024, the roadmap line, the session log |
| Review fixes | `f55a6b4` to `1811ef3`, record `23c52b1` | The 22 findings of the review, each with a test that failed first |

How a feature is reviewed. Every feature so far went through this and each review found real defects, so do not skip it:

1. Every gate from a clean tree (list in section 6), with the whole browser suite.
2. Three independent reviews of the diff since `44104ff`: gates and specification (walk every section of the spec against the code); maths, data and workflow (recompute worked examples, try every forbidden transition, probe the API with scratch tests); access, the static preview and the pages (who can read what, the preview against the API, loading, empty and unavailable states, page copy).
3. Fix what they find, each fix with a test that failed before it, then run the gates again.

The workflow script that does all of this is `docs/handoff/workflow-build-feature.js.txt` (builders in sequence, three verifiers in parallel, one fixer). In the session that started it, it resumes with `resumeFromRunId: 'wf_f3536058-54c'` and the same arguments. A new session has no cache, so pass the script inline with only the slices that remain in `groups`, for example:

```json
{
  "key": "report-packages-web",
  "title": "The Reporting, Packages pages",
  "spec": "docs/handoff/spec-report-packages-web.md",
  "base": "44104ff",
  "groups": [{ "label": "finish", "slices": "whichever of slices 7 and 8 has no commit yet" }]
}
```

With every slice committed, pass one group whose `slices` text says "no slice remains: confirm the tree is clean and report", and the script goes straight to its verifiers.

## 3. The demo artifact

`https://claude.ai/artifact/UmZvjUFs6NYWwbMbxUFepW`, the owner's, Version 22, published from `main` on 2026-11-19 (the owner has shared it by link; it holds synthetic data only). It does not have the fixes of 2026-11-25; republish it when the owner or the orchestrator asks. To republish after a change:

1. `pnpm --filter @pb/api build && pnpm --filter @pb/web build:preview`
2. From `apps/web`: `node scripts/probe-preview.mjs` (239 checks pass on 2026-12-02).
3. List the artifact's published files, compare with `apps/web/dist-preview/publish.json` by content hash, and publish `apps/web/dist-preview/artifact.html` to the same URL with a `files` map of the files that changed (the hashed assets, `preview/book.json`, `preview/fixtures.json`, any new sample document), setting each stale hashed asset to null.

Never run `pnpm --filter @pb/site build` for this: it re-records the website's media (section 7 says how the media is made again on purpose).

## 4. The owner's standing instruction, and the paused review

The owner, 2026-11-18, word for word: "I need the system to be smart enough to make these types of decisions its self and make them correctly." It was his answer to a list of design questions the build had left for him. It is recorded in `CLAUDE.md` section 4.

The build's reading of it (ours, not his words):

1. The build decides design and product questions itself, records each decision with its reason and the alternative set aside, and builds it.
2. The product, when it runs, settles whatever the data on hand can prove with a rule that is written down and tested, shows why, and sends a person only what it cannot settle.

What does not change: the non-negotiable rules of `CLAUDE.md` (the system never writes or approves a mark, a cash flow or a client figure without a person; never invents a number), and the "ask before" list of its section 4. Prefer the option that avoids those; a decision that narrows access may be taken, one that widens it may not.

The review that was to decide every open question was paused to save usage:

- `docs/handoff/open-questions-collected.md`: the 177 open questions, by theme, each with where it is recorded, what the code does today, the alternatives and the context a decision touches. Also the three lens reviews (practice, control, product) of two themes: the base case and valuation suggestions. **No judge had run. Nothing in that file is a decision.**
- `docs/handoff/workflow-decide-open-questions.js.txt` and its arguments, `workflow-decide-open-questions.args.json.txt`: per theme a collector, three lenses, a judge, an adversary and one revision; then a completeness critic; then a build specification and a register of decisions, reviewed twice. In the session that started it: `resumeFromRunId: 'wf_dee9e4e9-370'` with the same script and arguments replays the twelve finished agents. In a new session, change the script so each theme's questions are read from `open-questions-collected.md` instead of collected again.
- What follows the review: build its specification with the build script. Its first slice is the record: decision record 0025 (who decides what), and each "Open for the owner" section of the earlier records rewritten as decided.

Cost, for planning: about 35 agents were left in the review, and the build after it is larger than the valuation suggestions build.

## 5. Pull requests and CI

Pull requests 18 (everything since 12 November, with slices 1 to 13 of the UI pass), 22 (slice 14) and 24 (the record of the merge) were merged into `main` on 2026-11-19 at the owner's request; every repository check, the whole browser suite included, passed on pull request 22. A merge into `main` publishes the website. The commits after `92a126a` (the fixes of both reviews, and the close) are on the branch and need a pull request of their own; none is open yet. The workflow starts on a pull request and on a push to `main`, so a push to the branch alone runs no check on GitHub: nothing there has checked these commits, only the local gates of section 6 have. Open the pull request, then read its checks.

- The repository was made public on 2026-11-18 (the owner means to make it private again). Public, GitHub starts the jobs and also runs CodeQL and the dependency review. While it was private, GitHub started no job from 13 to 18 November, before a runner was assigned: the account's included Actions minutes were most likely used up. That will return when it is private again. One push costs about 40 runner minutes, most of it the browser suite.
- On every head since `33f568c` the guard, `security`, `ci` and CodeQL passed, and the `e2e` job passed on pull request 22. A new push cancels the run in progress, and the suite takes about 25 minutes there: do not push while it is running unless you must, and read its result on the last push.
- The dependency audit excepts no advisory since 2026-12-02 (decision 0016, the entry of that date): the two old exceptions (minimatch, picomatch) are gone, and one version is forced in `pnpm-workspace.yaml`, ws 8.23.1 under wrangler's miniflare, which pins a version with an advisory. Remove that override when miniflare asks for ws 8.23 or later itself. The audit reads the advisory databases on the day it runs, so it can go red with no change in the repository: it did on 2026-12-02, on three advisories published after 2026-11-25. The remedy is an update; an exception only where no fixed version can be installed.
- Dependabot's pull request 25 (twenty minor and patch updates, opened 2026-11-25, its checks green that day) is open against `main`. It carries the two lint tool updates the close took on 2026-12-02 (eslint 10.15.0, typescript-eslint 8.73.0) and others it did not. After the branch's pull request is merged, comment `@dependabot rebase` on it by hand (the session's comment tool breaks the mention), then read its checks again. Pull requests 2 to 6, 10 and 21 are as session 13 left them.
- "Workers Builds: portfolio-beach" (Cloudflare) fails on every push to this branch. It is not part of the gate, its log is only in the Cloudflare dashboard, and it is explained in the pull request's comments. Production builds from `main` work.

## 6. Gates (what "verified" means here)

```bash
pnpm typecheck && pnpm lint
pnpm exec vitest run
pnpm test:calc && pnpm test:rls && pnpm test:workflows && pnpm test:evals
pnpm --filter @pb/db build && pnpm check:classification
bash scripts/check-style.sh && pnpm check:employer-data
pnpm openapi:generate            # then git status must be clean
pnpm check:dependencies
pnpm --filter @pb/api build && pnpm --filter @pb/web build:preview
( cd apps/web && node scripts/probe-preview.mjs )
( cd apps/web && PB_E2E_API_PORT=3141 PB_E2E_WEB_PORT=5184 PB_E2E_DIR=<an empty scratch folder> pnpm exec playwright test --trace off --reporter=line )
```

In the cloud sandbox set `PW_CHROMIUM_PATH=/opt/pw-browsers/chromium-1243/chrome-linux64/chrome` for the last two. The whole browser suite takes 25 to 30 minutes. Run it with nothing else heavy on the machine: with several suites sharing four processors a page load through the Vite dev server can take longer than an assertion waits, and a journey then fails on the first assertion after a `page.goto` with nothing wrong in the app (seen once on 2026-11-25, in `e2e/journey3.spec.ts`). Outside CI an assertion now waits 15 seconds for that reason (`apps/web/playwright.config.ts`); CI keeps the default. Last full local runs: 78 passed on the merged tree (`92a126a`) on 2026-11-25, before the review fixes; 78 passed in 27 minutes on 2026-12-02 on the code with the fixes of both reviews (`8f4901d`); and 78 passed in 26 minutes at the close that day, on the same code with the lint tools updated (`2f3b7ca`). Both runs of 2026-12-02 had the machine to themselves.

The website has four checks of its own, run at a close: `pnpm --filter @pb/site typecheck`, `pnpm --filter @pb/site test`, `pnpm --filter @pb/site build:site-only` and `pnpm --filter @pb/site check` (never `build`, section 3). `pnpm --filter @pb/site deploy:dry-run` shows that wrangler still reads the built folder.

## 7. Small things waiting

- Two of the website's six recordings, `deal` and `value-creation`, still show the look from before the UI pass. The screenshots, the brochures and the other four recordings were made again on 2026-11-25; these two could not be, because `apps/site/scripts/record-demos.mjs` presses controls the restyled pages no longer have under those names: the button "Advance, <deal>" on the pipeline board (the stage commands moved to an opportunity's header) and the switch `/^Open EBITDA growth/` (now "Split EBITDA growth into revenue and margin"). Fix those two steps, then `node scripts/record-demos.mjs --only deal,value-creation` from `apps/site` (its README says what the recorder needs here: `PW_CHROMIUM_PATH`, and a `PLAYWRIGHT_BROWSERS_PATH` whose ffmpeg can write VP9), build with `build:site-only`, run `check`, and commit `apps/site/media` by itself. The captions did not change, so the spoken clips are in `apps/site/.cache` where the machine still has it; elsewhere the first run downloads the voice model.
- The site's media still does not show the map, the fit card, the base case card, the Suggestions tab or the Packages pages: the capture and recording scripts do not walk them.
- The website (`apps/site/src/content/site.ts`) and the product overview brochure still list "Reporting packages" as planned. The package record, its release gate and the Packages pages are built (decision 0024); the reports from templates are not. The wording is the site's content, which the UI pass did not change.
- One uppercase strip is left in the app: the labels of the base case card's figures on a deal's performance tab (`apps/web/src/pages/deal/deal.css`, `.pb-deal-plan-tiles .pb-stat-label`). It stays only because `apps/web/scripts/probe-preview.mjs` reads the first label as rendered (`afterConfirm.includes('EBITDA AGAINST PLAN')`). In a session that may change the probe: compare without regard to case on that line, delete the rule, rebuild the preview and run the probe. The same kind of session can rename the flag switch (its accessible name is still `{key} enabled` for the probe) and the test id `data-health-tiles` (`docs/handoff/ui-pass-plan.md`, section 8, items 6 and 8).
- The 404 page's heading is "Nothing on this stretch of shore.", the one beach line on a site whose scene was removed. It is copy the UI pass was told to keep. Options: keep it, as a small nod to the name; or a plain line such as "This page is not here.".
- The UI pass's plan asked for one short clip of the app with motion on, for the owner (home, a tab change, a chart entering, a command result, the map opening). It was never recorded. A Playwright context with `recordVideo` over the built preview makes it in a few minutes.
- The override that forces ws 8.23.1 under wrangler's miniflare (`pnpm-workspace.yaml`, section 5): remove it when a wrangler release brings a miniflare that asks for ws 8.23 or later.
- Synthetic scenarios `qtd_ytd_basis` and `sign_flip` are specified and not generated. Counts on the role work list.
- The later Phase 4 slices (`docs/09`): the template engine and the client reports themselves.

## 8. What only the owner can do

- Merge the pull request that carries the commits after `92a126a`, once it is opened and its checks are green (the session cannot merge). A merge into `main` publishes the website, with the new screenshots, brochures and recordings.
- Say whether the 404 page keeps its shore line (section 7).
- GitHub Actions minutes or a spending limit, for when the repository is private again.
- In Cloudflare: switch off builds for branches other than `main`, or read the log of a failed branch build.
- Listen to the narration of the demo videos.
- The four questions of decision 0019 (Microsoft 365): they turn on the firm's own tenant and licences.
- Set the repository back to private, then run the employer-data check over its history once (the rule is a private repository; it has been public since 2026-11-18 at his choice, for the length of the build).
- Tell the firm's IT and his manager that the repository exists, and ask whether it can live in the firm's own GitHub organization. Nothing in the build waits on the answer.
- For installing and connecting (`spec-install-connect.md`, its section on what only the owner or the firm's IT can do): the conversation with IT and a subscription to install into; opening any data clearance gate; the firm's house rules for infrastructure, which go in the one values file; which licences the firm holds; whether Teams allows custom apps; whether a development tenant will exist (every Microsoft connection marked not built yet waits on one); consent to permissions and the security group for each role; which sites, mailboxes and shares are in scope; how each other system can deliver its files; and the first-run checks in the real tenant. It also proposes four command lines and two rows for `CLAUDE.md`, which the build does not edit.
- For credit funds (section 3 of `spec-credit-funds.md`), four things the build keeps closed until he says otherwise: whether the firm's fund agreements and side letters let a manager's reports be read by the approved AI service and let a manager's portfolio statistics be shown to the firm's own clients (the build uses the mock extractor only and prints no manager statistic in a package); whether the system actor may read client-directed commitments (it widens what a system role reads, so a mark, a tracker row and a pipeline close for a client-directed commitment all wait on it); the firm's real alert limits and the labels its managers use (config only, real values go in `config/local`); and two lines of `CLAUDE.md` (16 and 23) that still describe credit as positions (suggested words are in the specification).

## 9. Files in this folder

| File | What |
|---|---|
| `spec-report-packages-web.md` | The specification being built (section 2) |
| `spec-valuation-suggestions.md`, `spec-underwriting-base-case.md` | The specifications of the two features built before it, kept as the model for the next one |
| `workflow-build-feature.js.txt` | The build, review and fix workflow |
| `workflow-decide-open-questions.js.txt`, `workflow-decide-open-questions.args.json.txt` | The paused review of open questions and its arguments |
| `open-questions-collected.md` | What that review had collected and reviewed when it was paused |
| `spec-credit-funds.md` | The specification for the owner's direction of 2026-11-25, outside credit funds first and direct loans second: 28 decisions, 25 slices in five groups, three migrations (section 10, item 2). Written, reviewed twice and revised; not built yet |
| `practice-credit-funds.md` | The public practice the credit funds specification rests on, with its limits: every source was read through search summaries, so a field list, a transaction type or a date is checked against the primary document before it is coded |
| `spec-install-connect.md` | The specification for the owner's second direction of 2026-11-25, easy to install and easy to connect: 29 decisions, 43 slices in nine groups (A to I), one migration, decision record 0028. Written, reviewed twice and revised; not built yet |
| `map-install-connect.md`, `practice-install-connect.md` | What that specification rests on: what the repository holds today for adapters, identity, switches and hosting (and what misleads), and the vendors' current documentation with how each source was read |
| `decisions-register-partial/` | The 144 open design questions judged once on 2026-11-25, each with its decision, reason, alternative set aside and what to build. Working material, not yet the record: its first page says what is missing (33 questions, and the adversary check of every decision) |
| `ui-pass-plan.md` | The plan of the UI pass: its rules, the look it decided, the fourteen slices, the close and the open items (section 11) |

The scripts are saved as `.txt` so the lint gate does not read them as source. In the copy of the build script the email address of the commit attribution line is replaced by a placeholder (the employer-data guard blocks any address that is not an example): use the attribution lines the session itself gives.

## 10. What still needs to be built: Fable only

By the owner's instruction of 2026-11-18, everything in this section is built by Fable only, the builder model `CLAUDE.md` names. A session running on any other model does not start, continue, review or change this work, and does not run or resume the workflows in this folder. If such a session finds a fault in this work, it writes it in `docs/SESSION_LOG.md` under open items and leaves the code as it is.

In order:

1. **Reporting, Packages pages: the review.** Done: reviewed and fixed on 2026-11-25, every gate green on the fixed code on 2026-12-02 (decision 0024, "After the verification"). What it left open is listed there with options: where focus goes after a start opens a package's page, a table-level check on who overrides, the words of a refusal for a two-role reader, a stored snapshot from before `endNavMarkDate` and a package from before migration 0024 (neither exists), and the two items that were already open (a package inherits the walls of its positions; a way back with a reason). All of these were raised after the 177 questions of item 3 were collected: add them to that list when it starts.
2. **The owner's two directions of 2026-11-25. This is next.** His words: "I'd also note that the majorority of credit fund work it should help with is for credit funds outside the firm; not individual direct deals. Also the app should be easily installed and easy to connect to the Microsoft and other servers". Credit funds first: build `spec-credit-funds.md` with `workflow-build-feature.js.txt`, one group at a time in the order A to E (the groups share one tree), Group A being slices S1 to S5. Its first slice writes decision record 0027. Then installing and connecting: build `spec-install-connect.md` the same way, its groups in the order A to I (decision record 0028 in its first slice). Its groups B and E make every seeded switch stop its adapter's calls: Admin says today that off stops an integration at once, and no code reads the six adapter switches yet. The two builds claim different numbers (migrations 0025 to 0027 and 0028); whichever starts a slice second lists again and takes the next free one.
3. **The open design questions.** Decide the 177 collected questions (section 4), then build what the decisions change: decision record 0025 first, then the slices of the specification that review writes. On 2026-11-25 the review had judged 144 of the 177 once (45 stand, 95 change, 4 go to the owner); the 33 on the Packages pages and on analytics, and the adversary check of every decision, had not run. Ten of the judged decisions overlap the credit funds specification, which says how (its opening note).
4. **The rest of Phase 4** (`docs/09`): the template engine with layout locks and the external change log; the weekly report; the client reports themselves (PowerPoint, Word, Excel) with mover commentary, the disclosure library, approved statistics and the distribution log; the reporting views for analytics. The Phase 4 exit journey needs the template engine.
5. **Phases 5 to 8** as `docs/09` lists them: front office (pipeline, diligence and IC, relationship capture, commitments and pacing); analytics, access and assistants (exposures, benchmarking, liquidity, the read API, Ask Portfolio Beach); Beach Ops; merge readiness.
6. **Data and rules left over:** the synthetic scenarios `qtd_ytd_basis` and `sign_flip`; the counts on the role work list; a fund commitment carrying a mark, so that a fund-level statement can raise a suggestion (question 1 of decision 0023, one of the 177).
7. **Microsoft 365 integration** (decision 0019), once the owner has answered its four questions. The install and connect specification decides what can be decided without them.

What marks this work: it touches a financial rule, a state machine, the database and its access policies, the API and its contracts, extraction, the synthetic data, or the static preview's simulation of the API. Those are the layers where a mistake produces a wrong number or shows a figure to the wrong person, and where the tests-first and review process of `CLAUDE.md` applies in full.

## 11. A UI session on another model

The UI pass ran in a separate session (the roadmap line "A UI pass with motion", `docs/09`, asked 2026-11-12, and `docs/06`). It is closed; the rules below stand for any later UI work on another model.

**Where to start from.** `main` has everything up to the merge of 2026-11-19; the fixes of 2026-11-25 and the close are on `claude/gifted-tesla-eg7s85` until their pull request is merged. Branch from whichever is ahead.

May change: layout, spacing, type, colour within the brand tokens, components, motion, wording and accessibility, in `apps/web/src/components`, the `.tsx` and `.css` files under `apps/web/src/pages` and `apps/web/src/app`, and the website's look in `apps/site`.

Leaves alone:

- `packages/` (calc, workflows, contracts, db, ai, validation, report-engine), `apps/api`, `apps/worker-py`, `tools/`, every migration, `docs/08` and `docs/18`.
- `apps/web/src/preview/routes` and `apps/web/scripts`: the static preview simulates the API there, rule for rule.
- Values in `config/` that are rules (thresholds, tolerances, role lists) and the number formats in `apps/web/src/lib/format.ts`.
- What a page does: which requests it sends, which figures it shows, who is offered which action. This holds for the Packages pages as for every other: they are reviewed now (section 2), and a UI session restyles them without changing their logic.

Rules a page keeps (`docs/06`, `CLAUDE.md` section 3):

- No arithmetic on money in a page. A missing value shows the placeholder with its reason, never a zero.
- Who may see or do something comes from the contract's role lists, never from a rule written in a component. Role focus orders and describes; it never grants or hides.
- Page copy never names a file, a config key, a code identifier or the build guide (`lib/copy-guard.test.ts`). No em dashes. Plain words.
- Motion is decoration: it stops under the reduced-motion setting and never carries meaning alone. Every chart keeps its table twin.

Checks for a UI change: `pnpm typecheck && pnpm lint`; `pnpm exec vitest run --project web` (many tests assert visible words, so a wording change updates its test in the same commit); `bash scripts/check-style.sh`; the preview build and its probe (section 3); the accessibility spec, `apps/web/e2e/a11y.spec.ts`; and the whole browser suite once before the session ends (section 6). Record what changed in `docs/SESSION_LOG.md`.

The UI session's plan is `docs/handoff/ui-pass-plan.md` (fourteen slices and a close, built from an audit of 174 screenshots and the owner's direction of 2026-11-18 that the app look "less like a standard anthropic build, throughout"). Its section 4 lists the slices; `git log` shows which are committed.

**The UI pass is closed.** All fourteen slices are built and merged (slice 14 is `1b82e50`; pull requests 18 and 22, merged on 2026-11-19 at the owner's request). Both rounds of review ran: slices 1 to 9 on 2026-11-19 (fixes `8ae26a3` and `9dcebbc`), slices 10 to 14 on 2026-11-25, with three readings of the merged tree (the gates and the specification, the behaviour and scope of the slices, their look against the before screenshots) and one fixer. Of the 27 findings on slices 10 to 14, 23 are fixed, one was kept and recorded as a decision, two are fixed in part and one was not taken (`d5993ac` to `be23de5`; what each was is in `docs/SESSION_LOG.md`, session 15, and the three things the slices decided beyond a restyle are in decision 0026).

The close ran on 2026-12-02 (`docs/SESSION_LOG.md`, session 16): every gate of section 6 on the final code, the whole browser suite among them (78 passed), the preview's probe (239 passed) and the website's four checks. All 174 after screenshots were retaken that day by the fixer, from the same app code. The close did not republish the demo artifact (section 3, on request).

What remains of the pass, none of it blocking (decision 0026, "What was left"; the options are in section 7 and in sessions 15 and 16 of the log):

- The website's media: two of six recordings in the old look, and no picture of the map, the fit card, the base case card, the Suggestions tab or the Packages pages.
- Three things only a session that may change the preview's probe can finish: the strip of capitals on a deal's performance tab, the flag switch's accessible name, and the test id `data-health-tiles`.
- For the owner: the 404 page's shore line, and the site's wording that still lists reporting packages as planned.
- The clip of the app's motion that the plan's close asked for was not recorded (section 7).
- From the plan's section 8, for a build session: six pages decide who may act with a role list written in the component, the Activity timeline repeats its kind, one unused assistant line names a configuration file, and the scene tokens nothing paints are still formulas.
