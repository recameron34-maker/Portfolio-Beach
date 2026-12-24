# 17: Engineering Standards

## 1. Repository and tooling
- pnpm workspaces; Node 22 LTS (`.nvmrc`); Python 3.12 or later with `uv`; TypeScript `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`.
- ESLint + Prettier; Ruff + mypy (strict) for Python.
- **Conventional Commits** (`feat:`, `fix:`, `chore:`...) with the issue number; squash merge.
- Semantic versioning for the app; a `CHANGELOG.md` generated from commits.

## 2. Package scripts contract (root `package.json`)
`dev`, `build`, `typecheck`, `lint`, `test`, `test:calc`, `test:rls`, `test:workflows`, `test:evals`, `test:e2e`, `test:a11y`, `test:perf`, `db:migrate`, `db:reset`, `db:seed:synthetic`, `synth`, `synth:verify`, `check:style`, `check:employer-data`, `openapi:generate`. Claude Code must keep these names stable; CI depends on them.

## 3. API conventions
- REST with OpenAPI 3.1 generated from code; contracts shared in `packages/contracts`.
- **Errors:** RFC 9457 problem details (`type`, `title`, `status`, `detail`, `instance`, `request_id`). No stack traces or data values in error bodies.
- **Not found vs. forbidden:** return 404 for records the caller may not see (no existence leaks).
- **Pagination:** cursor-based, `limit` max 200.
- **A route that answers a file** (decision 0031, D11): the bytes, `Content-Type` of the format, `Content-Disposition: attachment` with the file name, `Cache-Control: no-store`. Each download writes one audit event with the code, the format, the SHA-256 and the size. A reader who may not see the record or any part of it gets 404, never 403. No content and no name of a company or a client goes to a log or an audit event.
- **A list that is taken away** (decision 0041, D31) is written by the page out of the answers its reader was given, so no route reads a list twice. Before a byte is written the page asks `POST /exports` with the list, its filters and the number of rows: 201 with who made it, when, the currency and the classification for the first sheet, and one `list.export` event; 422 `reason-needed` for more rows than `exports.reasonAboveRows` without a reason; 403 for a role that may not read the list, 404 for a record its reader may not see. `POST /exports/everything` answers the data of the one file that has every record, and `POST /audit/evidence` the events with their hash. They are writes, since each keeps an event, and take no `Idempotency-Key`: asked twice, the file was made twice.
- **What a list may be asked** stands once, in `packages/contracts/src/lists.ts`: for each list its title, its route, its page and its filters by the names they have in an address. The pages, the search, the kept views, the export route and the first sheet of a file all read it. A new list is added there first.
- **A route that takes a file in** (decision 0041): the file as base64 text in the JSON body, on a route the table marks `carriesFile`. Such a body may hold 24 MB of file (`MAX_FILE_BYTES`; config sets the limit a person meets, `documents.maxFileBytes`), any other body 8 MB. A file's kind is read from its first bytes and must agree with the ending of its name. One rule for a server and for the browser engine: `apps/api/src/common/request-rules.ts`. Two of these routes only look at the file and write nothing: `POST /book/readings` (what it says) and `POST /book/pages` (its pages as they are drawn to be pointed at, five at a time). The private portal therefore makes no copy of the book after them.
- **Concurrency:** `ETag` = `row_version`; updates require `If-Match`; mismatch returns 412. As built (one parser for the API and the preview, `packages/contracts/src/row-version.ts`):
  - A route that reads the header is marked `ifMatch` in the route table with the kind of record it guards. Today these are the command routes of valuations, valuation suggestions, capital notices, wire instructions, change requests, opportunities, closings, reporting packages and underwritten base cases, and the corrections of a Draft valuation and of a Draft base case.
  - Every record carries its `rowVersion`; the routes that answer one guarded record also send it as the `ETag` header (the number in double quotes). A base case is read together with the other versions of its position (`GET /investments/{id}/underwriting`), so that read has no single tag: each version carries its own `rowVersion`, and every write of a base case answers the version it wrote with its `ETag`.
  - The header may name one or more entity tags, each a quoted or bare row version, weak ones (`W/"3"`) included. When none of them is the record's, the answer is 412 `stale-row-version` and the detail names the row version the record is at. Nothing is changed.
  - Anything else in the header is 400 `validation` with the path `If-Match`, so a malformed header never reads as no header.
  - The API does not enforce the header yet: without it, or with `*`, the command runs on the record as it stands (the row is locked, and the write is guarded on the state and row version that were read).
- **Idempotency:** all POSTs that create financial records or trigger jobs accept an `Idempotency-Key` header; repeats return the original result. As built (the rules both sides share are in `packages/contracts/src/idempotency.ts`, the store is `apps/api/src/common/idempotency.ts`):
  - **Which routes:** those the route table marks `idempotent: true`, and no other: every command, create and correction of the control routes (valuations, valuation suggestions, capital notices, the wire register, change requests, the pipeline and closings), of the reporting packages and of a position's underwritten base case, whether POST, PUT or PATCH. The intakes are idempotent by content instead (the file hash). `POST /extraction/batches` triggers jobs and is not marked yet.
  - **The key:** 1 to 200 visible ASCII characters (0x21 to 0x7E, so no space). Anything else, an empty value included, is 400 `validation` with `errors` `[{ path: "Idempotency-Key", message: "Expected 1 to 200 visible ASCII characters" }]`; the key is never echoed. The check runs after 401 and 403 and before the body is validated. Without the header a route behaves as it always did.
  - **Scope:** a key belongs to the person, the method and the path. Two people may choose the same key, and the same key on another path is another request.
  - **Replay:** the first request reserves the key, runs, and stores its 2xx answer. A repeat with the same body answers the stored status and body, the stored `ETag` where there was one, and the response header `Idempotency-Replayed: true`. Nothing runs and nothing is audited. Bodies are compared as canonical JSON, so the order of the keys and the spacing do not matter.
  - **422 `idempotency-key-reuse`:** the same key with a different body. Nothing runs.
  - **409 `idempotency-key-in-progress`:** a repeat that arrives while the first request is still running, or whose completion was never recorded. It is never run beside the first one. The caller waits, reads the record again, and sends a new key if the change is still needed.
  - **A refused request** (any answer outside 2xx) stores nothing, so the corrected request may use the same key.
  - **What is stored:** the request as a sealed fingerprint only, and the answer without bank details in clear. The replay of a wire instruction answer therefore carries `bankDetails: null`; the details are read again on the instruction, where each clear read is audited (SEC-12.2).
  - **A path longer than 500 characters** with a key is 404: it names no record.
  - **The web** sends a key on every one of these routes (`apps/web/src/api/idempotency.ts`): one key per action, the same key when that action is tried again while its outcome is unknown, for at most five minutes, and never the same key for another body.
  - **The preview** simulates the store in the browser with the same rules, except the 409: it answers one request at a time, so a repeat always finds the first one finished.
  - The OpenAPI document describes both headers and their problems on the routes that take them.
- **Caching:** no answer is stored and no read is conditional. Every response carries `Cache-Control: no-store` (answers hold restricted data), and the API ignores `If-None-Match` and `If-Modified-Since`, so it never answers 304: the ETag of a record is its row version, a concurrency token for `If-Match`, and a detail carries child rows that tag does not cover.
- **Validation:** Zod at every boundary; reject unknown fields. A refusal is 400 `validation` with one `errors` entry per issue (`path` and `message`, never the value); the web shows each field and its message. A body the server cannot read is answered in fixed words (400 `validation`, "The body is not valid JSON"; 413 for one over the size limit), after the request has its id and its log line: the parser's own message spells out the body and is never passed on.
- **Versioning:** `/api/v1`; breaking changes need a new version.
- **Problem codes for connections and sign-in** (decision 0028). Specified here; each is built in the slice of that decision named in the last column, and until then the API does not answer it, except `kill-switch`, which the extraction runner and the valuation suggestions already answer for their own switches. The `detail` is written by the API in words from the connection's name in the registry, for example "The Document store connection is switched off."; the precise cause of a refused token goes to the log event only, never to the caller.

| Status and code | When | Built in |
|---|---|---|
| 409 `kill-switch` | A call through a connection whose switch is off. Nothing is sent to the other system | S8, S21 |
| 409 `not-connected` | A call through a connection where nothing is connected (its implementation is `none`) | S8 |
| 503 `connection-unavailable` | The other system timed out, the breaker is open or the retries ran out. Carries `Retry-After` | S8 |
| 409 `not-built` | "Test connection" on an entry that has nothing built | S9 |
| 429 `too-many-tests` | A second test of the same connection inside the cooldown. Carries `Retry-After` | S9 |
| 409 `critical-connection` | Switching a critical connection (sign-in is the only one) from the page; answered before the state machine (`docs/18` section 16) | S10 |
| 503 `sign-in-closed` | Any request that needs a signed-in person while sign-in is switched off. The health endpoints, the sign-in configuration and sign-out keep answering | S10 |
| 401 `token-invalid` | A token that fails any check | S15, S16 |
| 401 `token-expired` | An expired token; the browser fetches a fresh one and tries once more | S15, S16 |
| 401 `token-too-large` | A credential longer than the sign-in connection's limit | S15, S16 |
| 403 `no-role`, `account-inactive`, `account-incomplete`, `account-conflict` | A valid token that is refused (`docs/05` SEC-4.9; `docs/18` section 17). Audited as `signin.refused`, at most once per person per reason per day | S16 |

  An adapter failure that is a programming error (a write sent for retry) stays a 500. Today any adapter failure is an unexplained 500; slice S8 maps them as above.

## 4. Money, numbers and time
- Money and ratios use a decimal library (for example `decimal.js` in TS, `Decimal` in Python). JS `number` is forbidden for money (lint rule).
- Clock is injected (`Clock` interface). No `new Date()` in domain code.
- All stored times UTC; business dates are `date` types.
- The day of a moment is never the first ten characters of its text: it comes from the clock (`today()`, `dayOf()`), and on a page from `dayOf` of `apps/web/src/lib/day.ts`, in a time zone by its name (decision 0041, D47). A day the API will judge is offered from the API's own answer, never worked out on the page: a server can be in another zone than its reader. The day of a note is the one exception: the form offers the reader's own day, and the API takes one day ahead of its own. A business date has no hour and is never moved into a zone. An offset is never given to Postgres for a zone: it reads the sign the other way round.

## 5. Resilience patterns
- Every adapter call has a **timeout**, **retry with exponential backoff and jitter** (only for idempotent operations), and a **circuit breaker**.
  - **Applied in composition, in one place** (decision 0028, D6; built in slices S8 and S21). Composition wraps each adapter in a guard that runs every method of its slot through `withResilience`, with that connection's switch, timeout, retries and breaker settings from the connection registry. Each slot's methods are listed once, each marked a read or a write: reads are retried, writes are not. An adapter a test gives as an override is wrapped like any other. Until those slices land, `withResilience` and the breaker in `packages/adapters/src/resilience.ts` are tested and called by nothing, and only the AI features check their switch.
- **Outbox pattern** for events: DB change and event row commit together; a relay publishes.
- **Dead-letter** queue for jobs failing after retries, surfaced on the exceptions page.
- **Kill switch** (feature flag) per adapter and per AI feature, checked on every call.
  - **Off stops the call, and never falls back** (decision 0028). A call through a connection that is off, or where nothing is connected, is refused at once and never reaches the other system (section 3). Nothing answers in its place: not a stand-in, not the last good answer, not another period (`CLAUDE.md` rule 10).
  - **The one exception to "checked on every call"** (decision 0028, D25; built in slice S9). "Test connection" may run while a switch is off, and only for a connection whose check sends no content to anyone, which the registry states per entry. It is manual, by a platform admin, audited, limited to one per connection per cooldown, and takes nothing from the browser but the connection's key (`docs/05` SEC-10.8). It exists so that a person can test a connection before switching it on. A connection whose check does send content (the AI endpoint) answers 409 `kill-switch` to a test while it is off.
  - **Checks never write, and there are two kinds** (D25). A *local* check never leaves the process or its mounts; readiness and the rows written at start use it, so nothing outside the process can make the service unready. A *reach* check goes as far as the other system; "Test connection" and the scheduled check use it.
- **Rate and cost limits** for AI calls: per-job token budget, per-day budget; exceeding pauses the job and alerts.
- **Graceful degradation:** if AI is unavailable, intake continues and items queue for later extraction.
- **Migrations a release behind can live with** (decision 0028, D17; `docs/05` SEC-14.5). In a real installation the migration job runs before the new image is started, so for a while the release before runs against the new schema. A migration is therefore written so that the release before still works: add first, and remove only in a later release, once nothing reads what is removed. In production the API never migrates itself; when the schema is behind the code it answers "not ready" with the reason, and it neither migrates nor crashes in a loop (built in slices S11 and S34).

## 6. Mock adapters must never reach production
- Mocks live in `packages/adapters/*/mock` and are excluded from production builds by a build-time flag.
- The API refuses to start if `NODE_ENV=production` and any adapter resolves to a mock, or if mock identity is enabled (startup assertion + test).

As built today, and as decision 0028 changes it. Today only the second line is true: the start-up assertion exists and is tested. The mocks are one entry point of the adapters package (`@pb/adapters/mocks`). Since slice S4 of decision 0028, composition no longer imports that entry point statically: the stand-ins come through one door, loaded by dynamic import, and a source scan holds every other file to that. What is still untrue until slice S36 is the first line: nothing leaves the door or the mock entry point out of a build. Decision 0028 makes both lines true and adds four rules. Each is specified here and built in the slice named.

- **Absent adapters** (D3; S5). Every slot except sign-in has an implementation `none` of a third kind, `absent`, beside `mock` and `real`: it holds no data, every method refuses with `not_connected`, and its health check says so. A real installation can therefore start with a connection honestly not connected, instead of with a stand-in. An absent adapter returns nothing by construction, and the guard's tests name kinds, so a mock relabelled `absent` fails.
- **Build exclusion** (D5; S4, S36). Stand-ins live behind one door, `apps/api/src/connections/factories.mock.ts`, loaded by dynamic import only when a stand-in is selected. Composition keeps no static import of the mock entry point, a source scan fails if any other file under `apps/api/src` (tests aside) imports it, and the production image is built without that file and without the mock entry point. Selection is checked against the registry before anything is imported, so a refusal still names every offender.
- **The two-lock rule for sign-in** (D4; S5). Which sign-in runs is chosen from the registry like any connection, and `PB_MOCK_IDENTITY` stays the guard's second lock, exactly as built: start is refused anywhere when the flag and the selection disagree, and in production unless the flag is `false`. A real installation cannot select the stand-in list of people, and the product never falls back to it.
- **The clearance refusals** (D24; S6). Start is refused, naming the connection and the gate in words, when a real implementation is selected while gate G0 of `docs/10` is false for the installation; when a real implementation's own gate is false and the installation is not marked synthetic only; when a real data connection is selected while sign-in is a stand-in; and when a real implementation is selected with the prototype's field key (or, from S34, on the in-process database).
- **Every refusal names every offender.** The order of the start checks is fixed and tested: the production refusals first, as today's `ProductionGuardError`; then the rest, as a `StartRefusedError`. Each lists every offender in words, not the first one found.
- **Production mode is set where it cannot be forgotten.** The image and the app template both set it, and a structural test of each proves it (S32, S36), so a real installation cannot be started in a mode where the production refusals do not apply.

## 7. Logging and telemetry
- Structured JSON logs with `request_id`, `user_id` (internal ID only), `action`, `entity`, `entity_id`, `status`, `duration_ms`.
- **Never log** document text, email content, AI prompts or outputs, money values or bank details. A log-redaction unit test scans for forbidden fields.
- OpenTelemetry traces across web, API, workers and adapters.
- Health endpoints: `/health/live`, `/health/ready` (checks DB, queue, critical adapters).

## 8. Performance budgets (seeded default profile)
| Action | Budget (p95) |
|---|---|
| Portfolio grid (200 rows, server paging) | 800 ms API, 2 s page |
| Deal one-pager | 1.5 s |
| Search | 1 s |
| Calc refresh for one investment | 200 ms |
| Full portfolio calc refresh (200 investments) | 30 s (background job) |

## 9. Accessibility and UI quality
WCAG 2.1 AA; keyboard navigation for all workflows; visible focus; tables with proper headers; no information by color alone.

## 10. Dependencies
- New dependencies need a reason in the PR (purpose, license, maintenance health, alternatives).
- License allow-list: MIT, Apache-2.0, BSD-2/3, ISC, MPL-2.0 (file-level). No GPL/AGPL in shipped code.
- Lockfiles committed; `pnpm install --frozen-lockfile` in CI.

## 11. Documentation as code
- Each module has a `README.md` (purpose, how to run, key decisions).
- Decision records in `docs/decisions/` using the template.
- Runbooks in `ops/runbooks/` are executable and tested, with a short README each.
