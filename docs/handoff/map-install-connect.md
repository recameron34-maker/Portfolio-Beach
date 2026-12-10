# Map of the repository for the direction "Easy to install, easy to connect to Microsoft and to other servers"

Written 2026-11-25. Read only: nothing in the repository was changed. Facts only, no design.

**How this was read.** Branch `claude/gifted-tesla-eg7s85`. Another workflow was fixing the website in the same working tree while this was written. The head moved from `c739b9a` to `c4e4263` during the work: two commits that touch `apps/site` only (brochures, the 404 page, icons, `site.test.ts`, re-recorded media). Nothing under `docs`, `packages`, `apps/api`, `apps/web/src`, `tools`, `config`, `scripts` or `.github` changed in them. At the end the working tree still held uncommitted edits to `apps/web/README.md`, `apps/web/playwright.config.ts`, `docs/06_BRAND_AND_UI.md`, `docs/decisions/0026-the-ledger-look.md` and `docs/handoff/README.md`. For those five files the line numbers below are the committed ones (`git show HEAD:<path>`), and for `docs/handoff/README.md` both are given where they differ. No file was untracked: no migration, decision record, fixture or guide document was in flight.

**Nothing was run with pnpm.** One count ("104 routes") was read from the built `packages/contracts/dist` (built earlier the same day), imported read only. The check "is terraform, bicep or az installed" was `command -v`.

**The picture in short.**

- *Connect.* The seam exists and is sound: every outside system is an interface in `packages/adapters` with a mock, each adapter names itself (`mock` or `real`) and its kill switch, the API refuses to start in production with a mock, `/health/ready` reports each adapter, and the Admin row of the web app already has an "Integration health" tab and a "Flags" tab. What does not exist: any real adapter; any way to choose an adapter other than editing `apps/api/src/composition.ts` (every adapter is constructed there as a mock, unconditionally); any record of what a connection needs (permissions, settings); any "test connection" action; any state beyond "OK" or "Degraded". Of the kill switches, the API enforces three (`ai.extraction`, `ai.classifier`, `valuation.suggestions`); the six seeded `adapter.*` switches are read by no code, and the resilience wrapper that would enforce them (`withResilience`) has no caller outside its own test.
- *Install, sense (a), the firm's IT.* Nothing exists: no `infra/` folder, no Bicep or Terraform file, no Dockerfile, no compose file, no parameters file, no preflight, no install guide, no runbook folder, no canary. Neither terraform nor bicep nor az is installed in the sandbox. A decision judged earlier the same day (PL-32 in the decided-partial file, 09:20 UTC) says to write none in the prototype; the owner's words came later the same day (recorded 18:56 UTC).
- *Install, sense (b), a person.* The web app is a plain single-page app: `apps/web/index.html` is 13 lines with a title and no icon, there is no `public/` folder, no web app manifest, no service worker, no icon files, no Teams manifest and no `apps/teams-app`. It is already laid out for a phone (accessibility checks run at 390 pixels wide).
- *Decision 0019* (Microsoft 365) is Proposed with four questions for the owner. The decided-partial file already decides all four (PL-1 to PL-7), none of it built and none through its challenge round.

---

## 1. What exists today that bears on the direction

### 1.1 The guide text that sets the reading

| Where | What it says |
|---|---|
| `CLAUDE.md:11` | "custom-built on Azure inside the firm's Microsoft tenant and integrated with Microsoft 365" |
| `CLAUDE.md:59` (rule 2) | No secrets, connection strings, tokens or tenant IDs in code; "Secrets live in Azure Key Vault and are reached through managed identities" |
| `CLAUDE.md:60` (rule 3) | Delegated permissions by default; an app-level permission "needs a decision record before the adapter for it is built" |
| `CLAUDE.md:67` (rule 8) | "infrastructure via Bicep/Terraform (`infra/`)"; "No manual changes in Azure portals or databases, ever" |
| `CLAUDE.md:68` (rule 9) | Real values later in `config/local/` (gitignored) "without code changes once approved" |
| `CLAUDE.md:72` (rule 13) | Refuse to start in production with any mock adapter or mock identity |
| `CLAUDE.md:90` to `92` (3c) | Every service: structured telemetry, health endpoints, a synthetic canary; every repeatable fix "a named, tested runbook in `ops/runbooks/`"; "New integrations ship with a kill switch, a health check and an Integration Health probe" |
| `CLAUDE.md:97`, `:137` | No credentials; never deploy; "The prototype has no cloud deployment" |
| `CLAUDE.md:107` | Ask before: "adding app-level permissions, adding a new paid connector or license" |
| `CLAUDE.md:116`, `:134` | `docker compose up -d` (local machine only); `cd infra && terraform validate  # or: bicep build` |
| `docs/02:6` to `11` | Six guiding decisions: everything in the firm's tenant and subscription; PostgreSQL the system of record; SharePoint stays the document home; code over configuration screens; "Microsoft 365 is the front door. Entra ID single sign-on, an Outlook add-in, a Teams app, Power BI"; staging then approval |
| `docs/02:16` to `38` | The system diagram: web app, Outlook add-in, Teams app, Power BI; "Integration workers: Graph (mail, calendar, SharePoint, Teams), the accounting system files, Ops drops, the look-through data provider extract"; "Events: Azure Service Bus. Secrets: Key Vault. Telemetry: App Insights." |
| `docs/02:42` to `49` | Four environments (build sandbox, DEV, TEST, PROD); "Each environment is a separate resource group (or subscription) with its own Key Vault, database and identity. It is deployed only through the pipeline." |
| `docs/02:55` to `83` | The repository layout the guide expects (section 7 below lists what of it does not exist) |
| `docs/02:87` to `97` | Integration contracts, one row per system: Graph mail and calendar (in; "Change notifications (webhooks) for opted-in mailboxes, scoped by an Exchange application access policy. Outlook add-in for manual logging"); SharePoint (both; "Graph delta queries + webhooks; metadata written back as columns"); Teams (out, interactive; "Bot + adaptive cards"); the accounting system (in and out; "Scheduled export files in; generated upload files out (API later if licensed)"); the document collection service (in; "Export or email drop into SharePoint intake"); Ops workbooks (in; "SharePoint drop folder"); the look-through data provider (in; "Periodic extract"); Anthropic models (out; "Approved endpoint only"); Power BI (out; "Reporting schema / read replica with RLS") |
| `docs/02:100`, `:104` | "Entra app roles map to Portfolio Beach roles"; "Feature flags: every real-data connector checks the data clearance gate (`docs/10`)" |
| `docs/13:3` | "designed to run inside a firm's own Microsoft tenant and Azure subscription when it is deployed" |
| `docs/13:21` to `37` | The stack table: Azure Flexible Server or Azure SQL; Azure AI Search; SharePoint via Graph; Temporal or Durable Functions; Service Bus; "Azure Container Apps + Front Door with WAF, private networking"; "Entra ID OIDC (MSAL), app roles; a mock identity provider in the prototype"; "Graph (mail, calendar, SharePoint, Teams), Outlook add-in, Teams app"; "Power BI on a reporting schema"; "Azure Key Vault + managed identities"; "Bicep or Terraform; GitHub Actions with OIDC" |
| `docs/13:40` to `49` | The adapter table: seven adapters (Identity, Documents, Mail and calendar, Accounting system, Look-through data, AI model, Benchmarks), each with its prototype mock and "Production (decided at merge)" |
| `docs/05:51` to `58` (SEC-4) | Entra single sign-on only; MFA and Conditional Access; app roles by security group; PIM; server-side token validation, "No tokens in local storage"; managed identities for service calls; access review; break-glass |
| `docs/05:76` (SEC-5.4) | "Configuration rights do not grant data access" (Platform Admin) |
| `docs/05:93` to `99` (SEC-7) | Private endpoints; Front Door with WAF; egress allow-list (Microsoft Graph, the approved AI endpoint); minimal non-root images pinned by digest; "infrastructure as code only. Manual changes in the portal are blocked by policy"; Defender; separate subscriptions |
| `docs/05:102`, `:115` (SEC-8.1, SEC-8.10) | "an approved endpoint registry" for models; "a kill switch per AI feature (config flag)" |
| `docs/05:137` (SEC-10.7) | "the Outlook add-in and Teams app use Entra single sign-on (nested app authentication), request least-privilege Graph scopes, and are deployed centrally by IT (not sideloaded)" |
| `docs/05:160` to `162` (SEC-13.1 to 13.3) | Mail and calendar capture is opt-in per user; "Graph application permissions, if used, are restricted to opted-in mailboxes through an Exchange application access policy (or RBAC for Applications)" |
| `docs/05:173` (SEC-15.1) | An inventory of every external service, each with a vendor risk assessment |
| `docs/05:178` to `180` (SEC-16.1, 16.3) | Two people minimum can deploy, restore and rotate keys; "runbooks for deploy, rollback, restore, key rotation, incident response, user onboarding and offboarding, and quarter-end" |
| `docs/05:186` (SEC-17.6) | "mock adapters and mock identity can never run in production: build exclusion plus a startup assertion, both tested" |
| `docs/05:194` to `200` (SEC-18) | Ops agents act only through named, tested, reversible runbooks; a global ops kill switch |
| `docs/05:203` to `214` | The go-live acceptance list (twelve lines), the nearest thing in the repository to a post-install check list |
| `docs/15:12` to `21` | "Step zero: design so there is less to operate": managed services only; managed identities, no stored secrets; managed certificates; "Infrastructure as code + Azure Policy deny on manual changes ... any environment can be rebuilt from Git"; "Feature flags and kill switches for every integration and AI feature: incidents contained in one click"; "Graph webhook subscriptions renewed by a scheduled job"; "Synthetic canary transactions every 15 minutes (log in, open a deal, run a test extraction on synthetic data)" |
| `docs/15:28` to `29` | Flipping a kill switch off is L2 (an agent may); re-enabling a disabled integration is L3 (a person approves) |
| `docs/15:48` | The Integration Health agent: "Checks Graph subscription renewals, Entra app consent and permission status, the AI endpoint (latency, errors, model deprecation notices), SharePoint webhook health and certificate/key expiry dates" |
| `docs/15:54` | "Runbooks live in `ops/runbooks/` as code (workflow engine or Azure Automation), with tests"; examples `restart_revision`, `retry_job`, `renew_graph_subscription`, `set_feature_flag(flag, off)`, `open_incident`, `query_logs` |
| `docs/15:66` | "Global ops kill switch (`BEACH_OPS_AUTONOMY=observe`)" |
| `docs/15:80`, `:82` | Firm IT owns "Entra tenant, network and firewall policy, Defender and SIEM configuration"; the ask to IT |
| `docs/16:19` to `23` | The cloud session: restricted network, no secrets, `scripts/cloud-setup.sh` |
| `docs/16:38` to `39` | "No deployments from the prototype ... If you want a hosted demo, ask IT for a sandbox Azure subscription ... Production deployment design (`docs/02`, OIDC, protected environments) is implemented after merge." |
| `docs/17:46` to `51` | "Every adapter call has a timeout, retry with exponential backoff and jitter (only for idempotent operations), and a circuit breaker"; "Kill switch (feature flag) per adapter and per AI feature, checked on every call" |
| `docs/17:54` to `55` | Mocks "live in `packages/adapters/*/mock` and are excluded from production builds by a build-time flag"; the startup refusal |
| `docs/17:58` to `61` | Structured logs; OpenTelemetry traces; "Health endpoints: `/health/live`, `/health/ready` (checks DB, queue, critical adapters)" |
| `docs/17:83` | "Runbooks in `ops/runbooks/` are executable and tested, with a short README each" |
| `docs/10:4` to `9`, `:22` to `29`, `:32` to `38` | The prototype rule; the data tiers T0 to T5 and gates G0 to G4; the seven-line checklist before merge |
| `docs/04:36`, `:47`, `:54`, `:101` to `106`, `:135`, `:198` to `199`, `:256` to `257`, `:265` | Per module, which adapter the prototype uses: file drops on the local folder adapter (M2); the document adapter, "SharePoint in production" (M3); mail and calendar adapters and the Outlook add-in "post-merge for real mailboxes" (M6); "Teams cards post-merge" (M8); Power BI "PBIP project (post-merge)" (M13); read API, Excel add-in, warehouse feed (M21); a background check provider adapter, "mock in prototype" (M23) |
| `docs/09:13`, `:15` | P0-7 ticked: adapters, mocks and the production guard. P0-9 ticked: "Telemetry, health endpoints, feature flags and kill switches (... OpenTelemetry traces and the synthetic canary are Phase 7 with Beach Ops)" |
| `docs/09:69` to `71` | Phase 7, unticked: "Runbook library with tests; Sentinel, Data Flow Monitor and Integration Health at L0/L1 against the local stack" |
| `docs/09:74` to `77` | Phase 8, merge readiness, unticked |
| `docs/09:84` | Microsoft 365 integration: "Not started: it waits on those answers" |
| `docs/11:112`, `:113`, `:152` | H6 "Data clearance gates enforced in code": P ("connector gates with the connectors"). H7 "Backup admin, runbooks, cost tracking": N. J12 "Graph subscription, certificate and AI endpoint health": N |
| `docs/12:24`, `:34` | Critical journey 1 signs in "as each role (mock identity)"; "No network in unit or integration tests" |

### 1.2 Tables and migrations

Migrations are `packages/db/migrations/0001_baseline.sql` to `0024_package_submitter.sql` (24 files). Typed mirror in `packages/db/src/schema/`.

- **`ops.feature_flag`** (`0003_audit_ops.sql:24` to `31`): `key` text primary key, `enabled` boolean default false, `description`, the standard columns, `row_version`. History table (`0006_history_rls.sql:43`). Read by every authenticated user (`0006:185`); written by `platform_admin` and `service` (`0006:186`). Classified `internal`, kept permanently (`packages/db/src/classification.ts:280`). Rows, all inserted by migrations:

  | Key | Seeded | Where | Read by code |
  |---|---|---|---|
  | `ai.extraction` | off | `0003:33` | API: `apps/api/src/extraction/runner.ts:199`, `:407` |
  | `ai.assistant` | off | `0003:34` | the web page only: `apps/web/src/pages/assistants/Assistants.tsx:66` |
  | `adapter.mail` | off | `0003:35` | nothing |
  | `adapter.documents` | on | `0003:36` | nothing |
  | `adapter.accounting` | on | `0003:37` | nothing |
  | `adapter.lookthrough` | on | `0003:38` | nothing |
  | `ops.autonomy.observe_only` | off | `0003:39` | nothing |
  | `adapter.weekly_drop`, `adapter.ops_drop` | on | `0010_phase1_intakes.sql:112` to `114` | nothing |
  | `ai.classifier` | on | `0011_documents.sql:259` to `260` | API: `apps/api/src/documents/documents.service.ts:205` |
  | `valuation.suggestions` | on | `0023_valuation_suggestion.sql:236` to `237` | API: `apps/api/src/suggestions/derivation.service.ts:140` |

  Two kill switch keys are declared by adapters and have no row: `adapter.identity` (`packages/adapters/src/identity/mock.ts:17`) and `adapter.benchmarks` (`benchmarks/mock.ts:11`). `FlagsService.isEnabled` answers false for a key with no row (`apps/api/src/flags/flags.service.ts:31` to `33`). No route creates a flag: `PATCH /flags/{key}` updates an existing row or answers 404 (`flags.service.ts:42` to `44`, `flags.controller.ts:40` to `53`), so a new switch is a migration.
- **`ops.job`** (`0003:75` to `88`): `job_type`, `requested_by`, `state` (queued, running, succeeded, failed, dead_letter), `progress`, `result_ref`, `error_code`, `idempotency_key`. Used only for extraction batches (`apps/api/src/extraction/extraction.service.ts:53`, `:148`). No `run_at`, no schedule.
- **`ops.outbox`** (`0003:104` to `111`): `topic`, `payload`, `published_at`. No code writes it.
- **`ops.task`** (`0003:41` to `53`), **`ops.systems_issue`** (`0003:90` to `101`), **`ops.data_exception`** with an `external_ticket` text column (`0003:56` to `72`): the only place an outside ticket system is referred to in data, as free text.
- **`ops.schema_migration`**: created by the migration runner itself (`packages/db/src/migrate.ts:45` to `53`): id, name, hash, applied_at. An applied migration whose content hash changed is an error (`migrate.ts:61` to `66`).
- **`core.app_user`** (`0002_core.sql:4` to `13`): `external_id` unique, `display_name`, `email` unique and lower case, `is_active`. Read by every authenticated user, written by `platform_admin` and `service` (`0006:96` to `97`). The system actor is inserted by `0006:6`. Every other user comes from the synthetic seed (`packages/db/src/seed.ts:635`). No API route creates, deactivates or lists users. Roles are not stored: they arrive on the principal from the identity adapter (`packages/adapters/src/types.ts:21` to `27`) and are set per transaction (`packages/db/src/context.ts:46` to `49`).
- **`audit.event`** (`0003:5` to `22`): append-only; a flag change writes `feature_flag.set` with the reason (`apps/api/src/flags/flags.controller.ts:45` to `50`).
- **`doc.document.source_system`** (`0011_documents.sql:41`, unique with `source_item_id` at `:73`): the store a document came from. The API writes the constant `'local_folder'` (`apps/api/src/documents/rows.ts:27`), not the adapter's own name.
- **No table** records a connection, its settings, its permissions, its last check or its state. The `rel` schema is created (`0001_baseline.sql:8`) and holds no table, so `rel.capture_optin` (`docs/03:104`, the per-user mail opt-in of SEC-13.1) does not exist.

### 1.3 Contracts (`packages/contracts/src`)

- The route table `ROUTES` (`routes.ts:17`) has 104 routes (counted from the built package). Three need no sign-in: `GET /health/live` (`routes.ts:18` to `26`), `GET /health/ready` (`:27` to `35`, "Readiness: database and adapters"), `GET /api/v1/auth/mock-users` (`:45` to `53`, "prototype only, never in production").
- `GET /api/v1/auth/me` (`:36` to `44`) answers `principal` with `mockIdentity: boolean` (`schemas.ts:100` to `108`).
- `GET /api/v1/flags` (`:54` to `62`, any signed-in user) and `PATCH /api/v1/flags/{key}` (`:63` to `72`, `platform_admin`). Schemas `featureFlag` (key, enabled, description), `featureFlagList`, `featureFlagPatch` (`enabled`, `reason` of 3 to 500 characters, strict) at `schemas.ts:128` to `136`.
- `healthLive` and `healthReady` (`schemas.ts:121` to `126`): `status` ok or degraded, `version`, `checks` as a record of name to `{ ok, detail? }`. There is no field for the kind of adapter (mock or real), its kill switch, what it needs or when it was last checked.
- `RouteDefinition` (`route.ts:12` to `38`): method, path, summary, tags, roles, auth, query, body, response, `idempotent`, `ifMatch`. No route has a tag for connections or setup. Tags in use: health 2, auth 2, ops 2 (the flags), admin 2 (the audit trail, walls), data 6, and the business tags.
- OpenAPI 3.1 is generated from the table (`openapi.ts:14` to `19`, `:151`; one security scheme, HTTP bearer, `:163`), written by `apps/api/src/openapi-cli.ts` to the gitignored `apps/api/openapi.json`. There is no second, smaller document for a connector (decision 0019 Proposal 2).
- A parity test reflects on the controllers (`apps/api/src/routes.ts:13`, `apps/api/src/app.module.ts:85` to `114`): a route in the table with no controller, or the reverse, fails.

### 1.4 API (`apps/api/src`)

- **Configuration from the environment** (`config.ts:4` to `19`): `NODE_ENV` (development, test, production; default development), `PORT` (3001), `PB_DATABASE_URL` (optional; a connection string), `PB_PGLITE_DIR` (`.pglite/dev`), `PB_MOCK_IDENTITY` (`true` or `false`; default `true`), `PB_MOCK_USERS` (`.synthetic/dataset.json`), `PB_CONFIG_DIR` (`config`), `PB_DOCUMENT_ROOT`, `PB_ACCOUNTING_ROOT`, `PB_DROP_ROOT` (folders under `.synthetic`), `PB_LOG_LEVEL`, `PB_VERSION`. "No secrets are read here" (line 3). One secret is read elsewhere, straight from the process environment: `PB_FIELD_KEY_HEX`, the 64 hex character key of the wire register's field cipher (`common/fieldCipher.ts:26` to `31`; `packages/db/src/fieldCrypto.ts:57` to `66`), "loaded from Key Vault by the deployment" (`fieldCipher.ts:6` to `7`).
- **Composition** (`composition.ts:247` to `335`, `buildRuntime`). The adapter set is built at lines 266 to 278: `MockIdentityProvider`, `LocalFolderDocumentStore`, `FixtureMailSource([])` (an empty list), `LocalFolderAccountingSystem`, two `LocalFolderDrop`s, `LocalFolderLookThroughProvider`, `MockAiClient`, `SyntheticBenchmarkProvider`, then `...overrides.adapters`. `overrides` is a test argument (`RuntimeOverrides`, `:71` to `79`); `main.ts:6` passes none. No configuration value selects an adapter. `PB_MOCK_IDENTITY` selects nothing either: it is read only by the guard (`packages/adapters/src/registry.ts:66`).
- **The production guard** runs at `composition.ts:279` to `282`, before the database is opened: `assertProductionSafe` (`registry.ts:61` to `68`) throws `ProductionGuardError` naming every adapter whose `info.kind` is `mock` and the mock identity flag. The field key is guarded the same way (`composition.ts:285`; `fieldCipher.ts:29`, offender text at `:19`). Because composition builds only mocks, a start with `NODE_ENV=production` always refuses today. The guard does not look at the database kind: `dbConfigFromEnv` falls back to PGlite when `PB_DATABASE_URL` is unset (`packages/db/src/client.ts:59` to `66`).
- **Config files are checked at startup** and a bad one stops the process naming the file and the path, never a value (`composition.ts:137` to `148`, `loadStrict`; `:309` to `319`).
- **The database is migrated at every API start** (`composition.ts:290` to `302`), as the connection's own role. Business queries run as `pb_app` inside a transaction (`packages/db/src/context.ts:46`).
- **Health** (`health/health.controller.ts`): public (`@Public()`, line 9). `live` answers ok and the version (`:18` to `21`). `ready` (`:24` to `36`) pings the database and calls `healthOf(adapters)` (`registry.ts:71` to `86`): each adapter's `healthCheck()` in turn, one after another, with a catch and no timeout, whatever its kill switch says. The check names are the adapters' `info.name`s.
- **Flags** (`flags/flags.service.ts`, `flags.controller.ts`): a five-second cache (`flags.service.ts:18`); `isEnabled` (`:31`); list (`:35`); the audited change (`flags.controller.ts:31` to `56`, platform admin, reason required).
- **Sign-in** (`auth/identity.middleware.ts:20` to `34`): `Authorization: Bearer <credential>` of at most 4,096 characters goes to `adapters.identity.authenticate`; a principal carrying the `service` role is never signed in (`:29`). `auth/auth.controller.ts:24` to `41`: the mock user list answers 404 when `NODE_ENV` is production or the identity adapter is not a mock. `auth/principal.ts:39` to `64`: the global guard (401 unless public; 403 on a role miss).
- **Which adapters the API calls, and how.** Directly, with no wrapper: `adapters.documents` (`documents/documents.service.ts:206`, `:345`, `:672`; `extraction/runner.ts:421`; `extraction/extraction.service.ts:363`; `capital/capital.service.ts:792`), `adapters.accounting.listExports` and `readExport` (`intake/intake.service.ts:122` to `131`), `adapters.weeklyDrop` (`intake/weekly/weekly.service.ts:240` to `249`), `adapters.opsDrop` (`intake/ops-drop/ops-drop.service.ts:113` to `125`), `adapters.lookThrough.fetchExposures` (`intake/lookthrough/lookthrough.service.ts:162`), `adapters.ai.complete` (`documents/documents.service.ts:460`; `extraction/runner.ts:451`), `adapters.clock` (many). **Never called:** `adapters.mail`, `adapters.benchmarks`, `AccountingSystem.writeUpload`.
- **Which switches the API enforces:** `ai.extraction` (`extraction/runner.ts:199`, `:407`; 409 `kill-switch`, `:142`), `ai.classifier` (`documents/documents.service.ts:205`), `valuation.suggestions` (`suggestions/derivation.service.ts:140`). No `adapter.*` key appears in `apps/api/src` outside one test fixture (`test/identity.test.ts:22`).
- **Logging** (`common/logging.ts`): pino, `service: 'pb-api'`, a deep redaction of forbidden keys (`:9` to `33`, `:53` to `67`); one content-free line per request (`app.ts:42` to `59`). No OpenTelemetry package is installed, no trace is emitted, and nothing in the repository is a canary.
- **HTTP hardening** (`app.ts:25` to `41`): helmet with a content security policy of `default-src 'self'` and `frame-ancestors 'none'` on the API's own answers (asserted at `test/api.test.ts:224`); `Cache-Control: no-store` on every answer. No CORS is enabled anywhere, and the web app calls relative paths (`apps/web/src/api/client.ts:57`), so the web bundle and the API must share one origin (in development Vite proxies `/api` and `/health`, `apps/web/vite.config.ts:8` to `19`). The API does not serve the web bundle.

### 1.5 Adapters (`packages/adapters/src`)

- **The shape every adapter has** (`types.ts:4` to `19`): `info: { name, kind: 'mock' | 'real', killSwitch }` and `healthCheck(): Promise<{ ok, detail? }>`.
- **Interfaces** (`types.ts`): `IdentityProvider.authenticate(credential)` (29); `DocumentStore.list`, `read`, `put` (43); `MailSource.listMessages(mailbox, sinceIso)` answering messages with their body in memory only (50 to 62; no calendar method, no send, no subscribe); `AccountingSystem.listExports`, `readExport`, `writeUpload` (70); `FileDrop.listFiles`, `readText`, `readBytes` (81); `LookThroughProvider.fetchExposures(asOf)` (97); `AiModelClient.complete(request, schema)` with `tools?: never` (101 to 126); `BenchmarkProvider.indexSeries` (133); `KillSwitchReader.isEnabled(key)` (138). `Clock` in `clock.ts`.
- **The set** (`registry.ts:15` to `28`, `AdapterSet`): clock, identity, documents, mail, accounting, weeklyDrop, opsDrop, lookThrough, ai, benchmarks. The list the guard and the health read walk is written out by hand at `registry.ts:42` to `54` (`adaptersOf`): a tenth adapter must be added to the interface, to that list and to `composition.ts`.
- **Implementations, all `kind: 'mock'`:**

  | Adapter name (`info.name`) | Class and file | Kill switch key | Health answer |
  |---|---|---|---|
  | `identity.mock` | `MockIdentityProvider`, `identity/mock.ts:16` | `adapter.identity` (no row) | ok, "N mock users" |
  | `documents.local_folder` | `LocalFolderDocumentStore`, `documents/mock.ts:7` | `adapter.documents` | ok, or "document root missing" |
  | `mail.fixtures` | `FixtureMailSource`, `mail/mock.ts:4` | `adapter.mail` | ok, "N fixture messages" |
  | `accounting.local_folder` | `LocalFolderAccountingSystem`, `accounting/mock.ts:6` | `adapter.accounting` | always ok |
  | `drop.local_folder.weekly`, `drop.local_folder.ops_drop` | `LocalFolderDrop`, `drops/local-folder.ts:11` | `adapter.weekly_drop`, `adapter.ops_drop` | ok, "inbox empty", or "inbox not readable" |
  | `lookthrough.local_folder`, `lookthrough.fixtures` | `lookthrough/local-folder.ts:31`, `lookthrough/mock.ts:4` | `adapter.lookthrough` | ok, "no extracts yet", or "extract folder not readable" |
  | `ai.mock` | `MockAiClient`, `ai/mock.ts:22` | `ai.extraction` (the classifier's own switch `ai.classifier` is not on the adapter) | ok, "N fixtures" |
  | `benchmarks.synthetic` | `SyntheticBenchmarkProvider`, `benchmarks/mock.ts:7` | `adapter.benchmarks` (no row) | always ok |

- **No real adapter exists.** `packages/adapters/README.md:8`: "Real implementations (Entra ID, SharePoint via Graph, Graph mail, the firm's accounting layout, the licensed data and benchmark providers, the approved AI endpoint) are written after merge against the same interfaces."
- **No adapter exists at all** for: Teams, Power BI, calendar, the document collection service, the task tool, a background check provider (`docs/04:265`), a Copilot Studio agent (`AgentRuntime` of decision 0019), a job runner, a key vault.
- **Resilience** (`resilience.ts:92` to `156`, `withResilience`): kill switch first (`:97` to `106`, throws `AdapterError` code `kill_switch`), then attempts with a timeout, retries with backoff and jitter for idempotent calls only, and a circuit breaker (`CircuitBreaker`, `:30` to `66`). Called by nothing but `adapters.test.ts`.
- **Package** (`package.json`): two entry points, `@pb/adapters` and `@pb/adapters/mocks`; one dependency, `@pb/db`. The mocks are imported statically by the API's composition (`apps/api/src/composition.ts:5` to `15`) and by `auth/auth.controller.ts:3` (a type). No build flag excludes them.

### 1.6 Calculation rules (`docs/08`, `packages/calc`)

None bears on this direction. `docs/08` has sections 1 to 12 and `packages/calc/fixtures` files 01 to 24 and 27 to 31 (25 and 26 are cases inside `packages/report-engine` tests). Nothing in install or connect computes a figure. One neighbouring rule: `docs/08` and rule 10 forbid an invented number, which is why a missing input shows a placeholder; a connection that is off or failing leaves inputs missing rather than estimated (for example `apps/api/src/intake/lookthrough/lookthrough.service.ts:162`, where a missing extract answers no rows).

### 1.7 Workflows (`docs/18`, `packages/workflows`)

- `docs/18` has sections 1 to 14; `packages/workflows/src/machines.ts` exports thirteen machines (valuation `:37`, staging `:95`, capital notice `:147`, deal stage `:269`, reporting package `:367`, document classification `:435`, extraction run `:488`, change request `:520`, exception `:564`, wire instruction `:626`, closing `:682`, underwriting case `:733`, valuation suggestion `:829`). None is for a connection, a feature flag, a job or a task.
- A flag change is not a state machine today: it is one audited update by a platform admin with a reason (1.4).
- `docs/18:3`: every transition writes `audit.event` "and emit[s] an outbox event"; no code writes the outbox (1.2).
- `docs/18:91` to `93`: "Long-running flows (capital notice, extraction batches, report generation) run in the workflow engine with durable timers for reminders". No workflow engine is installed and no timer exists.
- `docs/15:28` to `29` gives the two directions of a kill switch different levels (off: an agent may; on again: a person approves). The flags route treats both alike.

### 1.8 Pages and their copy (`apps/web/src`)

- **The Admin row** (`app/nav.ts:68` to `77`, `ADMIN_TABS`): Flags, Audit trail, Access and walls, Integration health, Data health, Data dictionary, Taxonomy, Intake. Routes at `app/router.tsx:222` to `225`. The main navigation's "Admin" link opens `/admin/flags` (`nav.ts:13`).
- **Integration health** (`pages/admin/Admin.tsx:289` to `377`, `HealthPage`, route `/admin/health`). Title "Integration health"; meta "Readiness of the database and every adapter, with the kill switch for each integration" (`:296` to `297`); a badge "Ready" or "Degraded" (`:300` to `302`). Card "Readiness checks" (`:307` to `332`): one row per check from `/health/ready`, named in words by `checkWords` (`pages/data-display.tsx:50` to `70`: a table of eleven names such as "Sign-in, mock identity", "Document store, local folder", "AI model, mock client"; a name not in the table is split into words), result "OK" or "Degraded", the adapter's detail with references removed. Card "Kill switches" (`:333` to `374`): the flags whose key starts `adapter.` (`:292`), by description, with "On" or "Off", no control; the closing line (`:370` to `373`): "Off stops the integration at once. Platform admins change these under Flags, with a reason; the switches for the assistant and AI processing are there too." The page has no action, shows no permission, no setting and no time of the last check, and does not pair a check with its switch.
- **Flags** (`pages/AdminFlags.tsx:83` to `178`, route `/admin/flags`). Title "Feature flags and kill switches"; a reason field that unlocks the switches (`:120` to `139`, at least three characters at `:158`); one row per flag by description (the key is never shown; the switch's accessible name is `{key} enabled`, `:65`); the result line (`:96` to `98`) "... is now on (audited)" or, in the preview, "(simulated in this preview, not audited)".
- **Access and walls** (`Admin.tsx:208` to `284`): the role table from `pages/admin/roles.ts:13` to `54`, with "Prototype users: ..." under each role from the mock user list (`:268`).
- **Sign-in** (`pages/SignIn.tsx:16` to `92`, route `/sign-in`): the list of mock users from `GET /auth/mock-users`; "Choose a synthetic user. Each one holds a role, and each role sees only what it is entitled to." (`:82`); "In production, Microsoft Entra ID single sign-on replaces this picker." (`:86`). The credential is the user's external id, kept in session storage for the tab (`app/session.ts:9` to `27`). There is no other sign-in path and no MSAL package.
- **The shell** (`components/AppShell.tsx`): the mock banner "Mock identity and synthetic data only. No employer information is present anywhere in this system." (`:177`, shown while `mockIdentity` is true, `:232`); the role switcher (`:134` to `137`).
- **Role focus** (`config/role_focus.json:307` to `341`, platform admin): area "Administration"; "Run the platform: feature flags, access, integrations and reference data. This role does not read deal workflows."; a work line "Integration health: The state of each adapter and its last check" (`:324` to `328`). The auditor's navigation also lists `/admin/health` (`:265`).
- **Other copy that names an outside system:** `pages/deal/LaterTabs.tsx:15`, "This tab will list the position's tasks from the task tool, with owners, due dates and reminders, and the approvals waiting on you."; `pages/assistants/Assistants.tsx:66` (the assistant behind `ai.assistant`).
- **The copy rules** (`docs/06`, section 6, HEAD lines 82 to 88): a page never cites a document path, a control number, a module or phase, a section number, a configuration key or file, a code identifier or a build command; "Admin pages are no exception. Flags, kill switches, readiness checks, the data dictionary and the role table show descriptions and words, never keys" (line 86). Two guards: `lib/copy-guard.test.ts` (the source) and `pages/rendered-copy.test.tsx` (the rendered pages), both on `test/copy-patterns.ts:10` to `14`.
- **The website** (`apps/site`) has its own guard: `src/site.test.ts:143` to `148` fails when the site's copy or a brochure names a product, with the list `Excel|PowerPoint|Power BI|Outlook|SharePoint|Teams|Azure|Entra|Microsoft|Cloudflare|GitHub|Anthropic|Claude`. Its security section says (`src/content/site.ts:415` to `416`, `:420`): "The application refuses to start in production mode with any mock adapter or mock identity" and "Not part of the prototype: single sign-on with multi-factor authentication, private networking, managed encryption keys and security monitoring. They are specified in the security requirements and belong to deployment inside a firm's own environment." The same sentence is in `brochures/controls-and-security.html:185`.

### 1.9 The static preview and the demo artifact

- `apps/web/scripts/build-preview.mjs` records the real API over the small synthetic profile (seed 42) for every mock user and builds the app in preview mode (`VITE_PB_PREVIEW=true`, `apps/web/src/app/env.ts:2`). The public paths recorded are `/health/live`, `/health/ready` and `/api/v1/auth/mock-users` (`apps/web/scripts/preview-plan.mjs:26`), so the preview's Integration health page shows the mock adapters as recorded.
- Simulated in the browser: `PATCH /api/v1/flags/{key}` (`src/preview/routes/flags.ts:13` to `40`), which changes the session's flag map; the extraction, classifier and suggestion switches are honoured by the simulated routes (`src/preview/routes/extraction.ts:121`, `:553`; `documents.ts:95`, `:727`; `suggestionDerivation.ts:95`, `:130`). Nothing in the preview simulates a readiness check or a connection.
- The build writes `dist-preview/index.html`, `artifact.html` (a fragment for publishing) and `publish.json` (`build-preview.mjs:278`, `:355` to `362`); recordings are capped at 8 MB (`:28`). The published demo artifact and how to republish it: `docs/handoff/README.md` section 3.
- The probe (`apps/web/scripts/probe-preview.mjs`) clicks the flag switch by its accessible name (`:255`); the accessibility suite lists `/admin/health` (`apps/web/e2e/a11y.spec.ts:366`) and runs at 1280 and 390 pixels wide (`:524`).

### 1.10 What a person would install today (sense b)

- `apps/web/index.html` (13 lines): charset, viewport, `color-scheme`, the title "Portfolio Beach", the root element and the module script. No icon link, no manifest link, no `theme-color`.
- No `apps/web/public/` folder. No `*.webmanifest`, no service worker, no `beforeinstallprompt` handling, no icon image anywhere under `apps/web`. A search of the sources for `webmanifest`, `serviceWorker`, `apple-touch-icon`, `workbox`, `vite-plugin-pwa`, `msal`, `@azure/`, `teams-js` and `@microsoft/` finds nothing outside generated coverage pages and the site's favicon.
- Marks that exist as code: `apps/web/src/components/Wordmark.tsx` (an ink square with three bars, and the name) and, on the site, `apps/site/src/render/mark.ts` and `render/favicon.ts` (an SVG favicon emitted at build, `apps/site/vite.config.ts:85` to `95`). Changed since this map was made: the app's wordmark draws the stamp and `apps/web/index.html` carries it as its tab icon (decision 0029, 2026-12-05), and the site reads that icon for its own mark and favicon and draws no three bars (decision 0030, 2026-12-09).
- The layout already serves a phone: `docs/06` HEAD lines 33 and 53 (tables and the shell under 760 pixels); the accessibility suite at 390 pixels.
- Facts a design for an installed app must meet: every API answer is `no-store` (`apps/api/src/app.ts:39`; `docs/17:36`, "answers hold restricted data"); the credential lives in session storage for the tab and never in local storage (`apps/web/src/app/session.ts:3` to `8`, SEC-4.5); the API's answers forbid framing (`app.ts:27`); the web bundle has no content security policy of its own in the repository; the entry script is about 2.4 MB (decision EE-47 in section 5 records 2,420,151 bytes).
- No `apps/teams-app`, `apps/outlook-addin`, Teams manifest or Office add-in manifest exists.

### 1.11 Synthetic data (`tools/synthetic`, `docs/14`)

- **Users** (`tools/synthetic/src/generate.ts:154` to `166`): eleven, by external id: `viewer.one`, `deal.one`, `deal.two`, `deal.three`, `ops.one`, `ops.two`, `head.one`, `ir.one` (two clients), `ir.two` (one client), `admin.one` (the one platform admin), `audit.one`. Email addresses are on the example domain (`names.ts:233`). The API reads them from the dataset file as the mock sign-in list, checking each role by value (`apps/api/src/composition.ts:86` to `117`).
- **Mail and calendar fixtures:** `docs/14:80` to `81` (section 5) specifies "JSON fixtures shaped like Microsoft Graph message and event objects". The generator has no file for them and the API wires an empty list (`composition.ts:270`).
- **Files the mocks read**, written by `pnpm synth:exports`, `synth:drops` and `synth:documents` (`docs/14:90` to `99`): accounting exports under `.synthetic/accounting/in`, weekly, look-through and workbook files under `.synthetic/drops`, PDFs and their truth sidecars under `.synthetic/documents`.
- **Scenario tags:** none concerns a connection, an outage or a failed check. The scenario list is `docs/14:28` to `71`; `docs/15:97` asks Beach Ops to replay "synthetic incidents (wrong environment config, unapplied changes, schema drift, unit scaling errors, missed files)", and none is generated.
- **Tests that pin a seed's output by hash or count** (they move if the dataset moves; adding users, flags or adapters does not touch the first two):
  - `tools/synthetic/src/underwriting.test.ts:37` to `40` and `:47` to `50`: SHA-256 of the seed 42 dataset, small and default.
  - `tools/synthetic/src/documents.test.ts:596` to `608`, `:1186`: hashes of the generated statements.
  - `tools/synthetic/src/generate.test.ts:71`, `:78`, `:79` (small: 20 positions, 7 vehicles, 3 clients), `:234` to `235` (default: 200 positions, 40 sponsors).
  - The preview recordings, the probe and the site's media replay the small profile. The probe's count is in `docs/handoff/README.md` section 3: 223 checks in the committed text (HEAD line 72), 239 on 2026-11-25 in the uncommitted edit (working tree line 70).
  - `packages/db/src/migrate.test.ts:136` to `140`, `:168` to `172`, `:840` to `842` pin the seeded values of `adapter.weekly_drop`, `adapter.ops_drop`, `ai.classifier`, `ai.extraction` and `valuation.suggestions`; `apps/api/src/test/api.test.ts:661` pins `ai.extraction` off.
  - `apps/web/src/pages/admin/Admin.test.tsx:150` to `202` pins the words of every readiness check and that no `adapter.` key is on the page (`:174`, `:193`).

### 1.12 Configuration

- `config/` holds eleven JSON files and `config/local/` (gitignored but for `README.md` and `match_guards.example.json`; `.gitignore:8` to `10`). `config/local/README.md` describes only the owner's deny-list. No code reads anything from `config/local` to override a committed file.
- `config/definitions.json`: `agentModels` (`:18` to `22`: `default: "mock"`, `ops: "mock"`), `platformStack` (`:23`), `aiBudgets` (`:77`). None of the three is read by any code. There is no `integrations`, `connections`, `adapters`, `identity` or `jobs` key.
- `config/data_clearance.json` (11 lines): `prototypeSyntheticOnly: true`, gates `G0_transferAndToolingApproved` to `G5_productionGoLive` all false, `approvals: []`. No code reads this file.
- `config/accounting_layout.json`, `lookthrough_mapping.json`, `ops_drop_templates.json`: the neutral sample layouts the three file adapters' intakes read; the first says "Replace with the real system's layout only after merge".
- `.claude/settings.json`: denies reading `.env`, `secrets/**`, key files, `config/local/denylist.txt` and `./data/**` (`:4` to `11`); denies `curl`, `wget`, `az *`, `terraform apply*`, `terraform plan*`, `psql *`, `gh secret*` (`:12` to `24`); asks before `pnpm add` and installs (`:27` to `33`); allows `terraform validate*` and `terraform fmt*` (`:51` to `52`). There is no rule for `bicep`.
- `wrangler.toml` (repository root): publishes the static website only (`apps/site/dist`), on a domain of the owner's written at line 18. It is the one deployment configuration in the repository and has nothing to do with Azure.
- Environment variables the product reads are listed in 1.4. `PB_ALLOW_SEED_POSTGRES` guards the synthetic seed against a real Postgres (`packages/db/src/cli/seed.ts:11` to `16`).

### 1.13 CI, scripts and the documents made for IT

- `.github/workflows/ci.yml`: jobs `guard` (employer-data and style), `ci` (typecheck, lint, tests, RLS, workflows, calc, evals, classification), `e2e` (pull requests), `security` (CodeQL where offered, licences, audits). No job validates infrastructure code, builds an image or deploys. `.github/workflows/site.yml` builds and checks the website by hand and publishes nothing.
- `.github/CODEOWNERS:7`, `:9` to `11` name `/apps/api/src/payments/`, `/apps/ops-agents/`, `/ops/runbooks/` and `/infra/`, none of which exists. `.github/dependabot.yml:13` to `15` has a `docker` entry with no Dockerfile in the repository.
- `scripts/`: `cloud-setup.sh` (install tools, run the employer-data check), `check-employer-data.sh`, `check-style.sh`, `check-python-audit.sh`, `install-hooks.sh`, `pin-actions.sh`, `not-in-phase.mjs` (the answer of scripts whose phase has not come, `package.json` `test:perf`), and `bundle-guide.sh`.
- `scripts/bundle-guide.sh` is the only thing that makes a document for IT today: it concatenates `README.md`, `CLAUDE.md`, the eighteen guide documents, every decision record and the prompts into the gitignored `.bundle/Portfolio_Beach_Build_Guide.md` (`README.md:37`: "To share the guide as one file (for IT, Legal or a reviewer)"). Its file list is written out by hand (`:10` to `31`).
- Root `package.json` scripts contract (`docs/17:10`): no `infra:*`, `install:*`, `preflight`, `canary` or `runbook` script exists.
- Tools in the sandbox on 2026-11-25: node 22.23.4, pnpm, python3, uv, a docker client with no daemon (decision 0003). Not installed: terraform, bicep, az, tflint, checkov, the Power Platform CLI.

### 1.14 Tests that cover what exists

- `packages/adapters/src/adapters.test.ts` (488 lines): `withResilience` (`:24` to `153`: timeout, retries only for idempotent calls, the circuit, the kill switch refusal at `:91`); the production guard (`:155` to `229`: every mock named, mock identity refused even with real adapters, mocks allowed outside production, health per adapter at `:203`, the drop folders and the folder look-through provider refused by name at `:211`); each mock (`:231` to `394`); the drop folders (`:396` to `488`).
- `apps/api/src/test/guards.test.ts:8` to `31`: a production runtime with the prototype mocks is refused; the mock identity flag is refused; bad log levels and ports are refused. `:33` to `66`: log redaction.
- `apps/api/src/test/composition.test.ts:25` to `85` (the mock users file) and `:87` to `137` (the field key: production without it refuses to start; never echoed; the prototype key outside production only).
- `apps/api/src/test/identity.test.ts:39` to `48`; `apps/api/src/test/api.test.ts:114` to `120` (health live and ready parse against the contract), `:222` to `224` (security headers), `:661` (flags).
- `packages/db/src/rls/matrix.ts:205` (who may update a flag), `packages/db/src/migrate.test.ts` (the seeded flags, 1.11).
- Web: `pages/AdminFlags.test.tsx`, `pages/admin/Admin.test.tsx:140` to `214` (integration health), `pages/SignIn.test.tsx`, `components/AppShell.test.tsx`, `lib/copy-guard.test.ts`, `pages/rendered-copy.test.tsx`; the preview's `routes/index.test.ts` and `shim.test.ts:218` to `228` (the flag patch by role).
- Browser: `apps/web/e2e/journey1.spec.ts` (sign in as each role), `a11y.spec.ts:366` (the health page).

---

## 2. What assumes the old reading and would be wrong or misleading under the owner's words

The old reading, in one sentence: installing and connecting are work for after the merge, done by the firm's IT with nothing in this repository to guide them, and the Microsoft 365 work waits for the owner's answers. Each line below rests on it.

### 2.1 Guide documents and records

| Where | What it says or does | Why it misleads now |
|---|---|---|
| `docs/16:38` to `39` | "Production deployment design (`docs/02`, OIDC, protected environments) is implemented after merge." | Under the direction the install is designed and validated now, though never run. The rule "no deployments from the prototype" in the same lines still stands. |
| `docs/decisions/0001-platform-stack.md:7` | "Azure hosting design applies after merge." | Same. |
| `docs/13:37` | "Bicep or Terraform" | No tool is chosen and no file exists; "one guided install from infrastructure as code with one parameters file" needs one tool named. |
| `docs/13:41`, header of the adapter table | "Production (decided at merge)" for every adapter | The direction asks for each connection to say now what it needs and how it is connected. |
| `docs/13:48` | AI model: "Mock client + optional personal API key for synthetic data only" | A key pasted into an environment setting is the pattern the direction rules out for the app ("never asks a person to paste a secret into the app"). `docs/16:20` says the same key is "stored in the environment's secret settings". |
| `docs/02:89` | Mail and calendar by "Change notifications (webhooks) for opted-in mailboxes, scoped by an Exchange application access policy" | An application access policy is the control for application permissions. The direction says Graph mail and calendar "under delegated permissions". `docs/05:162` (SEC-13.3) hedges with "if used"; `CLAUDE.md:60` requires a decision record first. The two readings are not reconciled anywhere. |
| `docs/02:91` | Teams: "Bot + adaptive cards for approvals and alerts" | The direction names "a Teams personal app" (a tab), which is a different thing from a bot. `docs/05:137` requires central deployment by IT, "not sideloaded", which bounds what "a person gets the app into Microsoft 365" can mean. |
| `docs/02:92` | Accounting system: "API later if licensed" | Names a licence dependency; the direction says nothing may need a paid licence. |
| `docs/02:93`, `:94` | The document collection service and Ops workbooks arrive by "SharePoint intake" and a "SharePoint drop folder" | In code they are a separate `FileDrop` adapter on a local folder; there is no adapter for the document collection service at all (1.5). |
| `docs/02:104` | "every real-data connector checks the data clearance gate" | No code reads `config/data_clearance.json` (1.12). |
| `docs/02:55` to `83` | The layout lists `apps/worker-ts`, `apps/outlook-addin`, `apps/teams-app`, `apps/ops-agents`, `ops/runbooks`, `packages/ui`, `infra/`, `powerbi/`, `tests/` | None exists (section 7). A specification that names one of these paths names a folder it must create. |
| `docs/17:46` to `49` | "Every adapter call has a timeout, retry ... and a circuit breaker"; a kill switch "per adapter ... checked on every call" | No adapter call in `apps/api` goes through `withResilience`; no `adapter.*` switch is read (1.4). A Connections page that shows a kill switch as working would repeat a claim the code does not keep. |
| `docs/17:54` | Mocks "are excluded from production builds by a build-time flag" | No such flag exists; only the startup assertion does. `docs/05:186` and `docs/decisions/0005-phase0-toolchain.md:23` repeat it. |
| `docs/17:61` | `/health/ready` "checks DB, queue, critical adapters" | It checks the database and every adapter; there is no queue. |
| `docs/15:66` | The global ops kill switch is `BEACH_OPS_AUTONOMY=observe` (an environment variable) | The database seeds a flag `ops.autonomy.observe_only` for the same purpose (`0003:39`). Two names, neither read by code. |
| `docs/15:54` | Runbooks "as code (workflow engine or Azure Automation)" | Neither is in the repository; decision PL-31 (section 5) sets the workflow engine aside. |
| `docs/09:15` | P0-9 ticked: "feature flags and kill switches" | True for the table, the routes and three switches; not for the adapters' switches. |
| `docs/09:84`; `docs/handoff/README.md` HEAD `:134` and `:159` (working tree `:133`, `:158`) | Microsoft 365: "Not started: it waits on those answers"; "The four questions of decision 0019 ... they turn on the firm's own tenant and licences"; "once the owner has answered its four questions" | The standing instruction and PL-1 to PL-7 (section 5) decide the four. Only facts about the firm's tenant and licences stay his. |
| `docs/decisions/0019-microsoft-365-integration.md:3`, `:66` to `71` | "Status: Proposed. Nothing here is built. It waits on the owner's answers"; "Questions for the owner" 1 to 4 | Same. |
| `docs/decisions/0019:31` | "The firm's IT registers two applications at merge" | Stands as a fact, and is exactly the kind of step a connection guide would carry; today it is one clause of a decision record. |
| `docs/decisions/0019:26`, `:62` | A standalone Power Apps or Power Automate plan for a custom connector; a Copilot Studio licence | Both are paid plans. The direction's "nothing that needs a paid licence" and `CLAUDE.md:107` bear on any design that leans on them. |
| `docs/decisions/0013-phase3-controls.md:15` ("a mock key in the prototype, Key Vault in production") and `docs/SESSION_LOG.md:276` ("Key Vault wiring is production work") | The field key's home is put off to production | The field key is the one secret the app reads; the direction asks for vault references in the guided connection. |
| `docs/10:32` to `38` | The checklist before merge: seven lines on approvals and transfer | It has no line on installing or connecting. PL-4, PL-5 and PL-6 each add lines to it (section 5). |
| `docs/11:112`, `:113`, `:152` | H6 P "connector gates with the connectors"; H7 N; J12 N | The rows that would carry this direction's work; their wording assumes later phases. |
| `packages/adapters/README.md:8` | "Real implementations ... are written after merge against the same interfaces." | PL-1 builds the server half of the Entra adapter now. |
| `README.md:21` to `29` | Quick start is for a developer on synthetic data | It is the only "how to run it" text in the repository; there is no text for IT. |

### 2.2 Code

| Where | What it does | Why it is wrong or misleading for this direction |
|---|---|---|
| `apps/api/src/composition.ts:266` to `278` | Constructs every adapter as a mock, with no choice | "One config-driven registry, so adding another server is one adapter and one entry" has nothing to hang on: today a new adapter is an edit to `types.ts`, `registry.ts` (two places), `mocks.ts`, `composition.ts`, a migration for its switch, and `pages/data-display.tsx` for its words. |
| `apps/api/src/config.ts:10` | `PB_MOCK_IDENTITY` defaults to `true` and selects nothing | The name reads as a switch; setting it to `false` still gives the mock, and in production still refuses to start. |
| `packages/adapters/src/registry.ts:42` to `54` | The guard's and the health read's adapter list is written by hand | An adapter left out of this list is neither guarded nor reported. |
| `packages/adapters/src/registry.ts:71` to `86` | `healthOf`: no timeout, runs in turn, ignores the kill switch | A real adapter whose endpoint hangs would hang the public readiness route; an integration switched off still reports "OK". |
| `apps/api/src/health/health.controller.ts:9` | `/health/ready` is public and returns each adapter's name and detail | Fine for mocks ("11 mock users"). With real connections the details are read by anyone who can reach the address. |
| `packages/adapters/src/types.ts:4` to `14` | `AdapterInfo` and `HealthStatus` carry a name, a kind, a switch key, `ok` and a free-text detail | No place for what a connection is in words, what it needs, how it is connected, or the difference between "off", "not configured" and "failing". The four states the direction lists (mock, off, connected, failing) cannot be told apart from this shape plus the flag list. |
| `packages/adapters/src/ai/mock.ts:23` | The AI client's kill switch is `ai.extraction` | The classifier uses the same client under `ai.classifier`. One adapter, two switches, neither named `adapter.*`, so neither is in the Integration health page's switch list (`Admin.tsx:292`). |
| `packages/adapters/src/drops/local-folder.ts:12` to `27` | A file drop is its own adapter kind with its own switch per drop | `docs/02:93` to `94` treats drops as SharePoint folders. A registry entry per "server" and an adapter per "drop" are different granularities. |
| `apps/api/src/documents/rows.ts:27` | `SOURCE_SYSTEM = 'local_folder'`, a constant | A document's source system would not follow the adapter that is connected. |
| `apps/api/src/flags/flags.service.ts:32` | An unknown switch reads as off | `adapter.identity` and `adapter.benchmarks` have no row, so the day they are checked they are off. |
| `apps/api/src/flags/flags.controller.ts:31` to `56` | On and off are one route for one role | `docs/15:28` to `29` separates them (off is L2, on again is L3 with approval). |
| `apps/api/src/composition.ts:290` to `302` | Migrates the database on every start, as the connection's role | An install guide has to say which identity owns the schema; `docs/decisions/0005-phase0-toolchain.md:21` says the API connects "as a non-owner role" in production, which cannot run migrations. |
| `packages/db/src/client.ts:59` to `66` | The database is a connection string from `PB_DATABASE_URL`, else PGlite | A connection string is a secret (`CLAUDE.md:59`); nothing supports a managed identity login, and nothing refuses PGlite in production. |
| `apps/api/src/common/fieldCipher.ts:26` to `31` | The field key comes from an environment variable | The one secret the app needs today; the direction asks that a person never paste one. Decision EE-34 (section 5) adds a second of the same kind, `PB_IDEMPOTENCY_KEY_HEX`. |
| `apps/api/src/auth/auth.controller.ts:29` to `31` with `apps/web/src/pages/SignIn.tsx:27` to `33` | With a real identity adapter the mock list is 404 and the sign-in page shows "Sign-in unavailable. The sign-in service did not answer." | The web app has no way to sign in except the picker. PL-1 leaves the browser half unbuilt on purpose. |

### 2.3 Page copy

| Where | Copy | Why it misleads |
|---|---|---|
| `apps/web/src/pages/admin/Admin.tsx:370` to `373` | "Off stops the integration at once." | No `adapter.*` switch is read by the API. Switching "Accounting import and export adapter" off changes nothing. |
| `apps/web/src/pages/admin/Admin.tsx:296` to `297` | "Readiness of the database and every adapter, with the kill switch for each integration" | The switch list is "flags whose key starts `adapter.`": six rows for nine adapters, with no row for sign-in, the AI model or benchmarks, and not set beside their checks. |
| `config/role_focus.json:327` | "The state of each adapter and its last check" | No time of a check is kept or shown; the page reads the checks when it opens. |
| `apps/web/src/pages/data-display.tsx:50` to `62` | Words for eleven mock adapter names | A real adapter (say `identity.entra`) falls to the splitter and reads "Identity entra". |
| `apps/web/src/pages/SignIn.tsx:86` | "In production, Microsoft Entra ID single sign-on replaces this picker." | True as a plan; nothing in the web app can do it yet. |
| `apps/web/src/pages/deal/LaterTabs.tsx:15` | "This tab will list the position's tasks from the task tool" | Promises a connection to a system that has no adapter. Decisions EE-18 and EE-19 build tasks inside the tool instead. |
| `apps/web/src/pages/admin/Admin.tsx:268` | "Prototype users: ..." under each role | Depends on the mock user list; with a real identity adapter the line disappears and nothing replaces it. |
| `apps/site/src/content/site.ts:420`; `apps/site/brochures/controls-and-security.html:185` | "Not part of the prototype: single sign-on ... They ... belong to deployment inside a firm's own environment." | If the Entra adapter's server half is built (PL-1) and an install is designed, the sentence needs to say what is designed and validated and what is not run. The site's product-name guard (`apps/site/src/site.test.ts:143` to `148`) forbids naming Microsoft, Entra, Teams, Azure, SharePoint, Outlook or Power BI in the site's copy. |

---

## 3. What can be reused as it is, and what would be duplicated if a new thing were built beside it (rule 7)

### 3.1 Already there and general enough

| Need of the direction | What exists | Where |
|---|---|---|
| Each outside system behind an adapter with a mock | The `Adapter` shape, eight interfaces, ten slots in `AdapterSet`, a mock for each | `packages/adapters/src/types.ts`, `registry.ts`, `mocks.ts` |
| "Its state (mock ...)" | `info.kind` on every adapter | `types.ts:6` |
| A health check per connection | `healthCheck()` on every adapter; `healthOf` | `types.ts:18`; `registry.ts:71` |
| The Integration Health probe | `healthOf` is described in code as "for /health/ready and Integration Health (docs/15)" | `registry.ts:70` |
| A kill switch per connection | `info.killSwitch`; `ops.feature_flag`; `FlagsService` (a `KillSwitchReader`); the audited `PATCH /flags/{key}` with a reason; the wrapper that refuses a call when the switch is off | `types.ts:8`; `0003:24`; `flags.service.ts:13`; `flags.controller.ts:31`; `resilience.ts:97` |
| Timeout, retry and circuit breaker around a connection | `withResilience`, `CircuitBreaker` (tested, unused) | `resilience.ts` |
| Refusing production with a mock | `assertProductionSafe`, `ProductionGuardError`, the field key guard, and their tests | `registry.ts:61`; `fieldCipher.ts:26`; `adapters.test.ts:155`; `guards.test.ts:8`; `composition.test.ts:87` |
| A check after the install | `/health/live` and `/health/ready`, public, in the contract | `health.controller.ts`; `routes.ts:18` to `35` |
| A place in Admin | The Admin tab row, the Integration health page, the Flags page, the shared page pieces (`PageHeader`, `TabNav`, `Card`, `CheckList`, `Badge`, `EmptyState`, `UnavailableState`) | `nav.ts:68`; `Admin.tsx:289`; `AdminFlags.tsx:83`; `components/ui.tsx` |
| Who may change a connection | The `platform_admin` role, which has configuration rights and no data access (SEC-5.4); the role guard; the RLS matrix cell for the flag table | `docs/05:76`; `auth/principal.ts:25`; `packages/db/src/rls/matrix.ts:205` |
| An audit of every change | `DbService.run`'s audit callback | `apps/api/src/db/db.service.ts:25` to `40` |
| Config checked at startup, refusing a bad file by path and never by value | `loadStrict` | `composition.ts:137` to `148` |
| Config contracts as zod schemas shared with the web | `packages/contracts/src/schemas.ts` (for example `lookthroughMapping`, `opsDropTemplates`) | imported at `composition.ts:24` to `35` |
| Documents generated from one source so they cannot drift | The pattern exists twice: OpenAPI from the route table (`openapi.ts`, `openapi-cli.ts`, with `git status` clean as a gate, `docs/handoff/README.md` section 6) and the Data Dictionary page from `config/definitions.json` (`docs/03:126`) | |
| A single file for IT | `scripts/bundle-guide.sh` | 1.13 |
| Saying an adapter's name in words on a page | `checkWords`, `withoutReferences`, `plain-words.ts` | `pages/data-display.tsx:65`; `lib/references.ts`; `components/plain-words.ts` |
| A phone layout | The shell and tables under 760 pixels | `docs/06` HEAD `:33`, `:53` |
| An app mark for an icon | `Wordmark.tsx`; the site's `render/mark.ts` and `render/favicon.ts` | 1.10 |
| A job table for a scheduled check or a canary | `ops.job` with its states | `0003:75` |
| The preview simulating an admin change | `flagRoute` and the session's flag map | `apps/web/src/preview/routes/flags.ts` |
| Scripts whose phase has not come answering plainly | `scripts/not-in-phase.mjs` | `package.json`, `test:perf` |

### 3.2 What has no home today

- A description of a connection: what it is, what it needs (the exact permissions), how it is connected, whether it is configured.
- A choice of adapter by configuration.
- A "test connection" action (a write route that runs one check on demand and records the result), and any stored result or time of a check.
- Any infrastructure code, parameters file, preflight or post-install check script.
- A runbook, the `ops/runbooks/` folder, and a way to run one.
- A canary.
- A first-run state: nothing tells a fresh database from a set-up one, and no route creates the first user or lists users (`core.app_user` is filled only by the synthetic seed).
- Anything that makes the web app installable (manifest, icons, service worker), and any Teams or Office manifest.
- Any real adapter, and any adapter for Teams, Power BI, calendar, the document collection service, the task tool, a key vault or a job runner.
- An install guide and a connection guide.

### 3.3 What would be a duplicate if built beside what exists

| If a design adds | It would duplicate | Note |
|---|---|---|
| A second page listing connections beside "Integration health" | `HealthPage` (`Admin.tsx:289`) and its route `/admin/health`, already in `ADMIN_TABS`, the platform admin's and the auditor's role focus (`config/role_focus.json:265`, `:325`), the accessibility suite and the preview recordings | Two pages for one job. |
| A second table of switches for connections | `ops.feature_flag` and the Flags page | The `adapter.*` rows are already "the kill switch for each integration"; the gap is that nothing reads them. |
| A second route to turn a connection off | `PATCH /api/v1/flags/{key}` | Audited, reason required, platform admin only. |
| A second list of adapters (a config registry kept apart from `AdapterSet`) | `AdapterSet` and `adaptersOf` (`registry.ts:15` to `54`) and the hand-written `CHECK_WORDS` (`data-display.tsx:50`) | Today there are already three lists that must agree (the interface, the walk list, the words) plus the flag rows; a fourth would make drift more likely, not less. |
| A second health endpoint for connections | `/health/ready` and `healthReady` | The contract can grow; a parallel route would report the same checks twice. |
| A second production guard | `assertProductionSafe` | The field key guard already shows how another precondition joins the same error (`fieldCipher.ts:29`). |
| A second retry or timeout helper inside a real adapter | `withResilience` | Unused today, so the first real adapter decides whether it is used or stays dead code. |
| A second document generator beside OpenAPI's | `buildOpenApi` and `openapi-cli.ts` | Same pattern: a pure function over one table, a CLI that writes a file, a gate that the tree is clean. |
| A new role for whoever installs or connects | `platform_admin` | Changing security roles is on the ask-before list (`CLAUDE.md:107`). |
| A second job mechanism for a scheduled probe or canary | `ops.job`, and the `JobRunner` adapter decision PL-31 already specifies | PL-31 names "a kill switch, a health check and an Integration Health probe" for the runner itself and a new flag `adapter.jobs`. |
| A second tasks or alerts channel for "a connection is failing" | `ops.data_exception` (the exceptions queue under Data) and the `ops.task` delivery decisions EE-18 and EE-19 build | PL-31: "dead-lettered jobs open a data exception". |
| A new Entra adapter design | Decision PL-1 (section 5), which fixes the file (`packages/adapters/src/identity/entra.ts`), the name `identity.entra`, the three environment variables, the token checks, the library and the tests | Not built; a second design beside it would conflict. |
| A second OpenAPI document for connectors now | Decision PL-2: not now, with Phase 6 and module M21 | |
| An `AgentRuntime` adapter now | Decision PL-3: not now, with Phase 6 and module M15 | |
| A second place for secrets handling | `fieldKeyFromEnv` and `fieldCipherFor`; decision EE-36 ("the deployment supplies the key from Key Vault to the process environment. No key adapter ... is built now") | |

---

## 4. The tables the accounting import and export read or write

Named from the code, so that a design can leave them alone. This direction has no need to touch any of them: a connection, a flag, a job, a user and a document's source system are none of these.

**The accounting import** (`POST /api/v1/intake/accounting`, `packages/contracts/src/routes.ts:316`; the workbook drop stages and promotes through the same code):

| Step | Code | Tables |
|---|---|---|
| Read the file | `apps/api/src/intake/intake.service.ts:122` to `131`; adapter `AccountingSystem.listExports`, `readExport` | none (the drop folder) |
| Stage | `apps/api/src/intake/stage.ts:127` to `130`, `:207`, `:260` | writes `stg.intake_file`, `stg.intake_row`; one `audit.event` |
| Link | `apps/api/src/intake/directory.ts:17` to `51`; `stage.ts:500` to `507` | reads `core.investment`, `core.portfolio_company`, `core.company_alias`, `core.match_guard` |
| Diff and validate | `stage.ts:130`, `:698`; `packages/validation` | reads `mon.quarterly_performance` and `mon.valuation` (the Locked mark a file's fair value is compared with; never written from a file) |
| Exceptions | `stage.ts:313` | writes `ops.data_exception` |
| Review | `intake.service.ts:241` to `266` | updates `stg.intake_row`, `stg.intake_file` |
| Promote | `apps/api/src/intake/promote.ts:21`, `:230` to `232` | **writes `mon.quarterly_performance`**; writes `audit.event` |
| Same transaction | `promote.ts:240` | refreshes the Open rows of `mon.valuation_suggestion` (reading `mon.cash_flow`, `mon.valuation`, `doc.extraction_run`, `stg.extracted_value`) |

**The accounting export.** The layout is `config/accounting_layout.json` (`export.columns`): `InvestmentNumber` from `investment.investment_number`, `CompanyName` from `portfolio_company.name`, `PeriodEnd`, `RevenueLTM`, `EBITDALTM`, `EnterpriseValue`, `NetDebt` from `quarterly_performance`, and `FairValue` from `valuation.fair_value` where the valuation is Locked; import keys `InvestmentNumber` and `PeriodEnd`. So the export depends on **`core.investment`, `core.portfolio_company`, `mon.quarterly_performance` and `mon.valuation`**. No API route writes the upload file: `AccountingSystem.writeUpload` (`packages/adapters/src/types.ts:73`) has no caller in `apps/api` (`tools/synthetic/src/accounting-export.ts` writes sample files in the layout).

**Neighbouring intakes:** the weekly values intake reads `core.investment` and `mon.valuation`, writes `stg.valuation` and, on approval, a Draft `mon.valuation`; the look-through reconcile reads `core.investment` and `core.portfolio_company`, writes `stg.intake_row` and `ops.data_exception`.

**Not read or written by either, and where this direction's data would sit:** `ops.feature_flag`, `ops.job`, `ops.outbox`, `ops.task`, `ops.schema_migration`, `core.app_user`, `audit.event` (written by every command, read by neither), `doc.document`.

**One thing on the connection side that is the accounting system's:** the adapter `accounting.local_folder`, its switch `adapter.accounting` and `config/accounting_layout.json`. Changing the adapter or the switch changes no table; changing the layout file changes which columns the import accepts and the export writes.

---

## 5. Decisions already taken that bear on this

### 5.1 The decided-partial file

The register of decided questions (`decisions-register-partial/` in this folder): 144 decisions judged on 2026-11-25 at 09:20 UTC (BC 27, VS 28, EE 54, PL 35), **before** the owner's words on install and connect (recorded 18:56 UTC the same day), not yet through their challenge round, none built. Outcome is `change` (something is built), `stands` (the record is corrected, no code) or `owner`.

**The four questions of decision 0019, already decided:**

| Id | Outcome | One line |
|---|---|---|
| PL-1 | change, medium | Build the server half of the Entra sign-in now: `packages/adapters/src/identity/entra.ts` (`identity.entra`, kind real, switch `adapter.identity`), selected by `PB_MOCK_IDENTITY=false`, with `PB_ENTRA_TENANT_ID`, `PB_ENTRA_AUDIENCE`, `PB_ENTRA_SCOPE` required then; RS256 only through the `jose` library at a pinned version; issuer, audience, tenant, expiry, a delegated scope (an application-only token is refused) and an active `core.app_user` by `oid`; app roles one to one, `client.<client id>` roles as entitlements; tested against tokens signed in the test; a new config key `identity.clockSkewSeconds`. The web app is unchanged: no MSAL, the picker stays. |
| PL-2 | stands | No second API description now. With Phase 6 and M21: a Swagger 2.0 file of read routes marked `connector`, GET only, under 1,000,000 bytes. |
| PL-3 | stands | No `AgentRuntime` adapter now. With Phase 6 and M15: mock first, `ai.assistant` as its switch, a probe through `healthOf`; the real Copilot Studio adapter only against a real environment and only with the delegated permission. |
| PL-4 | stands | Where the AI runs (shape A, B or C): the code stays neutral, A is the working assumption, IT names it at gate G0 (answers questions 1 and 2). |
| PL-5 | stands | Power Apps, Power Automate and Copilot Studio get read access only through the connector document; "Nothing in Portfolio Beach may depend on a Power Platform or Copilot Studio plan being present, so the build adds no licence" (answers question 3). |
| PL-6 | stands | No tenant is assumed or ever connected from this repository; three checks only a real tenant can give become lines of the merge checklist in `docs/10` section 4, each with what passing looks like (answers question 4). |
| PL-7 | stands | Any Copilot Studio agent or Power App the product depends on lives in the repository as files; nothing is laid out until one exists. |

**Decisions the owner's later words bear on directly:**

| Id | Outcome | One line |
|---|---|---|
| **PL-32** | stands | "No infrastructure code, Dockerfile or compose file is written in the prototype, and no tool is chosen now. The tool is IT's house tool, asked at gate G0; if the firm has none, Bicep." Its reason: code that can be neither planned nor applied cannot be verified. Set aside: "Validate-only code now: unverifiable here and likely in the wrong tool." **This is the decision the direction's "one guided install from infrastructure as code ... validated and linted only" runs against.** Its record fixes (`docs/13:37`, `docs/02:44` and `:53` to `83`) are unbuilt. |
| PL-27 | owner | Telling IT and the manager, the employer's GitHub organization and gate G0 are the owner's. "Three facts only IT has": the database estate, where scheduled jobs are hosted, and the house infrastructure tool. |
| PL-30 | stands | PostgreSQL is the engine; a move to Azure SQL would be a port, not a setting. |
| PL-31 | change, medium | No workflow engine product. One `JobRunner` adapter in `packages/adapters` over `ops.job`, in process, "with retry and backoff, dead_letter after the configured attempts, a kill switch, a health check and an Integration Health probe"; a `jobMachine` and a new `docs/18` section; a migration adding `run_at`, `attempts` and `payload` to `ops.job`; config `jobs`; flag `adapter.jobs`. In Azure "scheduled Container Apps jobs with Service Bus for the outbox". |
| EE-17 | change, medium | Every AI switch off in the schema (a migration sets `ai.classifier` to false; the synthetic seed turns the two on); `agentModels` becomes the one place that names the model client, read strictly by `composition.ts`: `mock` gives the mock, any other value stops the process until an adapter exists. This is the first "adapter chosen by configuration" in the record. |
| EE-18, EE-19 | change, medium | Alerts are delivered inside the tool (`GET /tasks`, a done command, a list on Home; `ops.task` read by its owner only; a task machine and a new `docs/18` section). Teams approval cards, alert dispatch outside the app, a real model, semantic search and OCR are "later work with a home ... with merge readiness and decision 0019, each behind an adapter with a mock, a kill switch and a health probe". "No mail or Teams adapter ... now." |
| EE-20, BC-11, VS-23 | stands | No outbox row is written until a consumer exists; `docs/18:3` is corrected. |
| EE-34 | change, medium | The idempotency fingerprint gets its own key, `PB_IDEMPOTENCY_KEY_HEX`, a second secret read from the environment, guarded in production like the field key. |
| EE-36 | stands | The development field key outside production stands; "In production the deployment supplies the key from Key Vault to the process environment. No key adapter and no random key per database is built now." |
| EE-39 | change, small | The flag switch's accessible name becomes "<flag description> enabled" and the probe clicks it by test id `flag-switch-<key>`. |
| EE-40 | change, medium | One module says every table name, audit action and run error code in words (`apps/web/src/lib/record-words.ts`), applied to the admin audit trail among others. |
| EE-46 | change, small | The static preview may only be built from the in-memory synthetic database, as a tested rule. |
| EE-47 | change, medium | Routes split into chunks by navigation area, admin and data included; the preview build fails over a size budget. Bears on an installable app's start-up weight. |
| EE-49 | stands | A new decision record "The stack as built" (no number given) lists three departures from `docs/13`; "Which engine and services IT approves stays a line of `docs/10` section 4 at gate G0". |
| EE-50, PL-28 | stands, change | Decision 0003 (the cloud session) is brought up to date; Docker is listed as installed by the vendor's pages but no daemon answers. |
| EE-51 | owner | Four standing owner acts: telling IT, the repository settings, the local deny-list, the merge checklist. |
| PL-8 to PL-13 | mixed | The website: branch builds are not wanted (PL-8, owner's setting); the domain stays one line of `wrangler.toml` (PL-9); the site stays hidden from search (PL-10); `docs/16` section 5 names the one exception to "no deployment", the static website published on merge to `main` (PL-11); the media and the private artifact are republished by rule (PL-12, PL-13). |
| PL-15 | owner | The repository is public against SEC-17.5; only the owner can end that. Every commit and pull request text is written as readable by anyone. |
| PL-16 to PL-24, PL-29 | change | CI: what runs when; actions pinned to full commits and checked; the branch ruleset as a file; no new analysis tool; the licence check reads Python too; audits weekly; `CODEOWNERS` names real paths and keeps `/ops/runbooks/` and `/infra/` as comments (PL-22); the Dependabot `docker` entry is removed until a Dockerfile exists (PL-23); work lands a slice at a time, about 800 changed lines (PL-24); the pre-push hook installs with `pnpm install` (PL-29). A direction that adds `infra/`, a Dockerfile or `ops/runbooks/` reverses two of these record fixes (PL-22, PL-23). |
| PL-25 | change | Decision record 0025, "Who decides what", and what the working documents say after it; no record keeps a section called "Questions for the owner". |
| PL-26 | change, small | `apps/api/src/data/` is renamed `data-health/`; a guard fails on any tracked folder named `data`. |
| PL-35, EE-43 | change, medium | Counts on the Home work list from `GET /api/v1/work/counts`; platform admin lines carry no count. |
| EE-33 | change, small | A platform admin no longer reads the wire register: the one place the admin role is narrowed. |

### 5.2 Records in `docs/decisions/`

| Record | Status | What bears |
|---|---|---|
| 0001 platform stack | Accepted for the prototype; "to be re-confirmed with IT at merge" | "All outside systems sit behind adapters so production integrations are configuration plus adapter code." "Azure hosting design applies after merge." |
| 0002 database engine | Proposed | PostgreSQL, Postgres-only features kept inside `packages/db`; revisit at merge. PL-30 accepts it. |
| 0003 Claude Code cloud | Accepted for the prototype | No Docker daemon; outbound traffic through a proxy; no secrets; `.claude/settings.json` denies `az` and `terraform apply`. |
| 0005 Phase 0 toolchain | Accepted for the prototype | Plain SQL migrations tracked in `ops.schema_migration`; PGlite in tests, node-postgres as "the production path"; "mock exclusion is a build flag plus a startup assertion" (the flag does not exist). |
| 0008 shared read models and the preview engine | Accepted | Line 27: the static preview "demonstrates row-level security, walls and entitlements, and does not enforce them"; "a preview over real data would need a server and real authentication"; "The production bundle is checked for simulation code on every preview build." |
| 0009, 0010 intakes | Accepted | The local folder adapters for the accounting export, the weekly values, the workbook drop and the look-through extract; walls hold on every intake. |
| 0012 documents and extraction | Accepted | The local folder document store and the dependency-free PDF reader. `docs/09:32` and `docs/11:60` record under this decision that OCR, semantic search, a real model and the SharePoint adapter stay out of the prototype. |
| 0013 controls | Accepted | Teams approval cards and "field encryption through Key Vault" are out of the prototype; the field cipher and its key. |
| 0015 public site and hosting | Accepted for the prototype | The one deployment that exists: the static website, by the host's own build on a push to `main`, "by the owner's own choice". "The application itself is still not deployed anywhere." Nothing here touches Azure. |
| 0016 security checks on a private repository | Accepted for the prototype | Free equivalents of code scanning and dependency review: the security rules in `pnpm lint`, `pnpm check:dependencies` (licence deny list GPL-2.0, GPL-3.0, AGPL-3.0; `pnpm audit`; `pip-audit`). The owner chose free tools over a paid licence ("A new paid licence for a prototype, which the working agreement says to ask about first; the owner did not want it"). New dependencies and any infrastructure or container scanner would pass through these gates; SEC-10.4 also asks for "container and IaC scanning", which nothing does today. |
| **0019 Microsoft 365 integration** | **Proposed** | Proposal 1 (line 31): the Entra `IdentityProvider`, MSAL with the authorization code flow and PKCE, two app registrations by IT. Proposal 2 (33): one connector document. Proposal 3 (35): the `AgentRuntime` adapter. Proposal 4 (37 to 45): shapes A, B, C. Proposal 5 (47): low-code assets as files. Lines 49 to 55: what can be built with no tenant. Line 59: "New permissions, all delegated: the API's own scope, and `CopilotStudio.Copilots.Invoke` ... No application-level permission is proposed." Line 62: the two paid plans. **The four questions (lines 68 to 71):** (1) which AI work must be built in Copilot Studio; (2) whether a model served from the firm's own Azure tenant counts as inside its Microsoft 365 ecosystem; (3) what Power Apps should do with the product and whether plans that allow custom connectors are available; (4) whether there will be a development tenant. Microsoft pages read on 2026-11-12 are listed at lines 21 to 27; two were preview documentation. |
| 0021 role focus | Accepted (PL-34) | The platform admin's area and work lines live in `config/role_focus.json`. |
| 0024 reporting packages pages | Accepted | The model of a feature built with pages, preview routes and a browser journey. |
| 0026 the ledger look | Accepted | The page vocabulary a new Admin page would use. |

No record covers: feature flags as such (they came with Phase 0, `docs/09:15`), the adapters package as such (0001 and `docs/13` section 3), an installable web app, a Teams app, infrastructure code, runbooks, or a canary.

---

## 6. Next free numbers (verified by listing on 2026-11-25 at `c4e4263`, no untracked file)

| Thing | Last used | Next free by listing | After the credit funds specification's claims |
|---|---|---|---|
| Migration (`packages/db/migrations`) | `0024_package_submitter.sql` | **0025** | That specification (`directions/spec-credit-funds.md:4`, written the same evening, nothing of it in the repository) claims 0025, 0026 and 0027, so **0028**. Decided-partial changes that each need a migration and name no free number: EE-17 (it names "0024 (check the number is free)", which is taken), EE-18 and EE-19 (`ops.task`), EE-33 (the wire register), PL-31 (`ops.job`), VS-14 (history policies). |
| Decision record (`docs/decisions`) | 0026; 0025 is absent and reserved for "who decides what" | **0027** | The credit funds specification claims 0027, so **0028** (`directions/RUNS.md` lists 0027 and 0028 as free). PL-1 and EE-49 each ask for a new record and name no number. |
| `docs/08` section | 12 | **13** | Credit funds claims 13, so 14. This direction has no financial rule. |
| Golden fixture (`packages/calc/fixtures`) | `31_reference_marks.json` (25 and 26 are cases inside `packages/report-engine` tests, with no file) | **32** | Credit funds claims 32 to 34, so 35. This direction has none. |
| `docs/18` section | 14 | **15** | Credit funds claims 15, so **16**. PL-31 (a job machine) and EE-19 (a task machine) each ask for "a new section" with no number. |
| Capability checklist row (`docs/11`) | A8, B10, C8, D8, E15, F12 (written out of order: F12 at line 89, F11 at line 90), G8, H8, I15, J13 | **A9, B11, C9, D9, E16, F13, G9, H9, I16, J14** | Credit funds claims C9, E16 and I16. The sections this direction's rows would fall in are H ("Team operations and controls", next **H9**) and J ("IT operations by AI agents", next **J14**); both are untouched by that specification. |
| `docs/14` section | 12 | **13** | Credit funds claims 13, so 14. |
| `docs/04` module | M23 | **M24** | |
| Guide document (`docs/NN_*.md`) | 18 | **19** | No install or connection guide exists under any name. |
| `docs/05` requirement family | SEC-18 (to 18.7). Sections 19 ("Go-live security acceptance") and 20 ("Per-change security checklist") carry no SEC ids | A new family would be numbered after 18 and would collide with the heading number 19 unless those two sections move | Decision 0019 line 64 expects "a section for connector and agent access" in `docs/05`. |
| Feature flag keys in use | the eleven of 1.2 | free: anything else; `adapter.identity`, `adapter.benchmarks` are declared by adapters and unseeded; `adapter.jobs` is named by PL-31 | |

---

## 7. What the repository says it has but does not

**Bearing directly on this direction**

1. `CLAUDE.md:67` and `:134` name `infra/` ("infrastructure via Bicep/Terraform", "cd infra && terraform validate  # or: bicep build"); `CLAUDE.md:141` puts "infra" in the definition of done. **No `infra/` folder, no `.bicep`, `.tf` or parameters file exists**, and neither terraform nor bicep is installed in the sandbox.
2. `CLAUDE.md:91`, `docs/02:66` to `67`, `docs/15:54`, `docs/17:83` and SEC-16.3 name `ops/runbooks/`. **No `ops/` folder exists** and no runbook is written anywhere, as code or as prose.
3. `CLAUDE.md:116` names `docker compose up -d` and `docs/02:44` "a local machine (Docker Compose)". There is no compose file and no Dockerfile. `.github/dependabot.yml:13` to `15` watches a `docker` ecosystem that is not there.
4. `docs/02:55` to `83` lists `apps/worker-ts`, `apps/outlook-addin`, `apps/teams-app`, `apps/ops-agents`, `ops/runbooks`, `packages/ui`, `infra/`, `powerbi/` and `tests/`. None exists. What exists: `apps/{api,site,web,worker-py}`, `packages/{adapters,ai,calc,contracts,db,pdf,report-engine,validation,workflows,xlsx}`, `tools/{dependency-check,synthetic}`, `config/`, `scripts/`, `prompts/`. `.github/CODEOWNERS:7`, `:9` to `11` names four of the missing paths.
5. `docs/17:49` and `packages/adapters/README.md:10` ("the API reads `ops.feature_flag` and `withResilience` refuses the call when the flag is off"): **no adapter call in `apps/api` goes through `withResilience`, and none of the six seeded `adapter.*` switches is read by any code.** The page says "Off stops the integration at once" (`apps/web/src/pages/admin/Admin.tsx:371`).
6. `docs/17:46`: "Every adapter call has a timeout, retry ... and a circuit breaker". None has; the wrapper exists and is tested (`packages/adapters/src/resilience.ts`, `adapters.test.ts:24` to `153`).
7. `docs/17:54`, `docs/05:186` (SEC-17.6) and `docs/decisions/0005-phase0-toolchain.md:23`: mocks "excluded from production builds by a build-time flag", "both tested". There is no build flag; the composition imports the mocks statically (`apps/api/src/composition.ts:5` to `15`). Only the startup assertion exists and is tested. `docs/17:54` also places mocks at `packages/adapters/*/mock`; they are at `packages/adapters/src/<name>/mock.ts`, and two mock-kind adapters are named `local-folder.ts`.
8. `CLAUDE.md:90`: "Every service emits structured telemetry ..., health endpoints and a synthetic canary". Structured logs and the two health endpoints exist. **No canary exists** and no OpenTelemetry trace (`docs/17:60`); `docs/09:15` defers both to Phase 7.
9. `CLAUDE.md:92`: "New integrations ship with a kill switch, a health check and an Integration Health probe". There is no probe as a thing of its own: `healthCheck()` on the adapter and `healthOf` are what the code calls "Integration Health" (`packages/adapters/src/registry.ts:70`). The Integration Health agent of `docs/15:48` is not built (`docs/11:152`, J12, N; there is no `apps/ops-agents`).
10. `docs/02:104`: "every real-data connector checks the data clearance gate". `config/data_clearance.json` is read by no code (`docs/11:112`, H6, says so in other words).
11. `docs/14:80` to `81`: synthetic mail and calendar fixtures "shaped like Microsoft Graph message and event objects". None is generated; the mail adapter is wired with an empty list (`apps/api/src/composition.ts:270`) and nothing calls it.
12. `docs/13:45` and `packages/adapters/README.md:3` speak of a "mail and calendar" adapter. `MailSource` has one method, `listMessages`; there is no calendar interface.
13. `docs/03:104` `rel.capture_optin` and every other `rel.*` table: the schema exists and is empty, so the per-user opt-in SEC-13.1 requires before any mail capture has no table.
14. `docs/04:31` and `docs/09:23` (ticked "Accounting import/export"): the export is not built; `AccountingSystem.writeUpload` has no caller.
15. `docs/04:256` to `257` (M21) "Prototype scope: API + add-in against the local stack; extract to files": no Excel add-in, no read API apart from the app's own routes, no extract (`docs/11:128` to `129`, I7 and I8, N).
16. `docs/04:198` to `199` (M13) "reporting schema (views) for Power BI with row-level security": no migration creates a view; `docs/09:52` is unticked.
17. `docs/07:3`: "Store every agent's instructions in `/agents/<agent>.md` with a version header." No `agents/` folder exists; the prompt registry is `packages/ai/src/registry.ts`.
18. `docs/15:66` names the ops kill switch `BEACH_OPS_AUTONOMY=observe`; the database seeds `ops.autonomy.observe_only` (`0003:39`). Neither is read by code.
19. `docs/17:10` lists `test:perf` in the scripts contract; it runs `scripts/not-in-phase.mjs`. `docs/17:7` names a generated `CHANGELOG.md`; there is none.
20. `config/definitions.json:18` to `23` `agentModels` and `platformStack`, and `:77` `aiBudgets`: read by no code. `docs/07:3` and `docs/15:52` say the runtime model "is set in config (`agentModels`)".
21. `apps/api/src/config.ts:10` `PB_MOCK_IDENTITY`: documented as the prototype's switch for mock identity; it switches nothing (the guard reads it, the composition does not).
22. `docs/decisions/0005-phase0-toolchain.md:21`: production "where the API connects as a non-owner role". The API migrates the schema at start with whatever role its connection has (`apps/api/src/composition.ts:296` to `297`), and nothing in the repository creates or documents a second, owning role or connection.
23. `config/role_focus.json:327`: Integration health shows "its last check". No time of a check is stored or shown.
24. `apps/web/README.md` (HEAD) row for `/pipeline`, `/documents`: "Phase pages naming the phase and modules"; both are built pages now. Not this direction's, noted because the same file is where a Connections page would be listed.

**General, for a specification writer who will name paths**

25. The decided-partial file holds about twenty unbuilt changes that each name files this direction would also touch: `apps/api/src/composition.ts` (PL-1, PL-31, EE-17, EE-34), `apps/api/src/config.ts` (PL-1), `packages/adapters/src/index.ts` (PL-1), `packages/db/migrations` (section 6), `apps/web/src/pages/AdminFlags.tsx` (EE-39), `apps/web/src/pages/admin/Admin.tsx` (EE-40), `apps/web/src/app/router.tsx` (EE-47), `config/definitions.json` (PL-1, PL-31, EE-17, EE-34), `.github/CODEOWNERS` (PL-22), `.github/dependabot.yml` (PL-23), `.github/workflows/ci.yml` (PL-16, PL-17, PL-20, PL-21, PL-22), `docs/10` section 4 (PL-4, PL-5, PL-6), `docs/13`, `docs/02`, `docs/16`, `docs/17`.
26. `docs/handoff/README.md` gives next free numbers as they stood on 2026-11-18 with a correction in brackets (HEAD line 21, working tree line 23); section 6 above is the current list.
27. `docs/decisions/README.md:5` to `22` indexes records 0006 to 0019, 0022 to 0024 and 0026; 0001 to 0005, 0020 and 0021 are not in the index (PL-25 adds them).
28. `docs/08:129` says every golden fixture is a file under `packages/calc/fixtures`; 25 and 26 are not.
