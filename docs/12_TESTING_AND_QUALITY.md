# 12: Testing and Quality

## 1. Test layers
| Layer | Tool | What it proves | Runs in |
|---|---|---|---|
| Unit | Vitest, pytest | Functions and components behave | Session + CI |
| Calc golden + property | Vitest + fast-check, Hypothesis; Python cross-check | Financial math is exact and consistent across two implementations | Session + CI |
| Database | Vitest on in-process Postgres (PGlite or embedded) | Migrations apply, constraints and RLS work | Session + CI |
| **Security / RLS matrix** | Generated tests: every role x every table x read/write | Positive **and negative** access, walls, client entitlements | Session + CI |
| API contract | OpenAPI schema tests; Zod round-trips | Contracts match between web, API and add-ins | CI |
| Workflow | Temporal test environment or Durable Functions emulator | State machines in `docs/18` (every allowed and forbidden transition) | Session + CI |
| AI evals | Eval harness with mock and recorded fixtures | Accuracy, citations, no hallucinated values, injection resistance, style rules | Mock in CI; real model on synthetic data optional |
| End to end | Playwright | Critical journeys (section 3) | CI |
| Private area of the website | Node's test runner; Playwright over the site's real Worker (decision 0041, D25) | What was saved there before still opens, its committed pages are what their sources give, and an owner and a reader walk the full portal, every page of its menu on a screen and on a phone, in the engines of Chrome, Safari and Firefox | `pnpm check:area` in CI and in a session; `pnpm --filter @pb/site check:private` and the walk in the two other engines in the CI job "private portal in a browser" |
| Demo on the website | Playwright over the built demo (`apps/web/scripts/probe-preview.mjs`) | Every page opens for six of its people with no answer missing from the recording, the simulated workflows answer as the API does, and no bank detail is in what is published | `pnpm --filter @pb/web probe:preview` in the same CI job |
| Accessibility | axe-core in Playwright | WCAG 2.1 AA, zero critical issues | CI |
| Report snapshots | Three tests on every template version (decision 0031, D8). Geometry is what the layout reader reads back from a produced file: sheet order and names, column widths, the frozen pane, the cell and style of every fixed block, and each table's header row with each column's style and number format; not how many rows a table has. **Geometry snapshot:** the geometry of a file made from a fixed fixture equals a committed snapshot. **Layout lock:** a second fixture with changed figures, an added line and a removed line gives the same geometry. **Token-fill snapshot:** the grid of cells read back for the fixed fixture equals a committed grid. Beside them: the same content gives the same bytes twice, and their hash equals a committed value | Layouts never move between runs | CI |
| Report files, second reader | openpyxl, python-docx and python-pptx under pytest (development only); Vitest keeps the samples | A workbook, a document and a deck the engine makes from its fixture open in an independent implementation and read back every figure as an exact decimal, every missing figure as the placeholder and every text (decision 0031, D2); the samples test fails when the engine's output moves | Session + CI |
| Performance | k6 or autocannon on seeded data | Budgets in `docs/17` | Nightly |
| Mutation (calc, validation, auth) | Stryker | Tests actually catch defects (score at least 80%) | Weekly |

## 2. Coverage targets
- `packages/calc`, `packages/validation`, auth and RLS policies: **100% branch coverage**.
- Other packages: 85% lines. Coverage is a floor, not a goal; mutation score matters more for critical code.

## 3. Critical journeys (e2e, all on synthetic data)
1. Sign in as each role (mock identity) and see only permitted records, including a walled deal hidden from non-members.
2. Drop a synthetic quarterly report, extract, review flagged fields, approve, see the one-pager update with citations.
3. Prepare, approve and lock a valuation; attempt an edit after lock (new version created, approver alerted).
4. Receive a capital call, draft a trade ticket, try to release with a changed wire instruction (blocked), complete callback, release.
5. Generate a client package, fail a QA check, fix data, regenerate with identical layout, release.
6. Move a deal from Sourced to Closed, with diligence gate and closing checklist.
7. Ask Portfolio Beach a question about a walled deal as a non-member (no leakage).

## 4. Rules
- Tests use only synthetic data from `tools/synthetic` (deterministic seed).
- No network in unit or integration tests. AI calls use the mock client or recorded fixtures.
- Flaky tests are quarantined within 24 hours with an issue, never ignored.
- Every bug fix adds a regression test that fails before the fix.
- Time is injected (a clock interface), never read directly, so date logic is testable.
- A day is tested in more than one time zone (decision 0041, D47). A test says where it is, because its process has one zone and cannot take another: `clock` of the API's harness, `computerIn` of `apps/web/src/test/zone.ts` for a page. Every test that says nothing, every browser journey and the probe of the demo have their reader in UTC, wherever the machine stands.
- What may not grow with the rows of a book is held by a test that counts, not one that times: the statements a step asks of the database, the calls of a function, the sums added up (decision 0041 D30; `apps/api/src/test/statements.ts`). A limit in milliseconds fails on a busy machine and passes on a quick one.
- A component test waits for what it asserts. A status message is the page's own state and can land before the data it reports, so the assertion after a command uses `findBy` or `waitFor`, and a row action is clicked once it is offered again.

## 5. CI gates (required to merge)
typecheck, lint, unit, db + RLS matrix, calc golden + property + Python cross-check, workflow tests, mock evals, style check (em dash, banned phrases, employer-data patterns), CodeQL, dependency review, secret scan. Where GitHub does not offer CodeQL and dependency review (a private repository without its paid code security), their free equivalents are the gate: the security rules in `pnpm lint` and `pnpm check:dependencies` (decision 0016). E2E, accessibility and report snapshots are required on PRs that touch the web app or report engine. The unit and database tests run in three parts side by side, and the browser tests in four, each part with an API and a made-up book of its own; the private portal is walked in two parts, the engine of Chrome with the demo in one and the engines of Safari and Firefox in the other. The check `ci` stands for the first with everything beside them, the check `e2e` for the browser tests and the private portal, and each is green only when all its parts are. The CI job "infrastructure templates" (`infra` in `.github/workflows/ci.yml`) runs `pnpm check:infra` on every pull request and every push to `main` (decision 0028, D14): the structural tests of `infra/`, then, with the pinned Bicep binary that `scripts/install-bicep.sh` installs and refuses on a wrong checksum, a build and lint of the templates, a build of the example parameter files and a comparison of each template with its golden snapshot. A session can run those binary steps only when its cloud environment has installed the binary.
