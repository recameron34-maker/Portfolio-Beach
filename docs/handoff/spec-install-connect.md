# Build specification: easy to install, easy to connect to Microsoft and to other servers

> **State of the repository when this was revised.** Branch `claude/gifted-tesla-eg7s85`, read at `2f3b7ca`. Another workflow was editing the working tree, so every fact below was read from committed files. There is no `infra/` folder, no `ops/` folder, no Dockerfile, no web manifest and no real adapter of any kind: `apps/api/src/composition.ts` builds all nine adapters as mocks unconditionally, and the production guard therefore refuses every production start. `packages/adapters/src/identity/` holds only the mock. The last migration is `0024_package_submitter.sql`; the last decision record is `0026-the-ledger-look.md` (0025 is reserved for the record of who decides what); `docs/18` ends at section 14. The sibling specification for credit funds, in this same scratch folder, claims migrations 0025 to 0027, decision record 0027, `docs/18` section 15 and capability rows C9, E16 and I16. This specification claims the numbers after those (section 7).
>
> **Revised after two reviews.** Fifty findings were checked against the code, the prepared notes and the current vendor pages. Every change they led to is in the text itself, as one specification. Section 9 lists the one claim that did not hold and the places where the two reviewers proposed opposite fixes and one was taken.
>
> **Prepared inputs.** `map-install-connect.md` (what exists, what misleads, what would duplicate) and `practice-install-connect.md` (how installing and connecting is done well, with sources and ten unconfirmed items) in this folder. Where this specification says "read first", the builder reads the current vendor page before writing the code, as rule 3b of `CLAUDE.md` requires, and records the version read in the decision record.

---

## 1. The owner's words and the reading taken

**2026-11-25, the owner:** "I'd also note that the majorority of credit fund work it should help with is for credit funds outside the firm; not individual direct deals. Also the app should be easily installed and easy to connect to the Microsoft and other servers".

**2026-11-18, the owner (standing instruction):** "I need the system to be smart enough to make these types of decisions its self and make them correctly."

**2026-11-12, the owner (decision record 0019):** "It will also be very important that the application can API into M365 as the login, as well as be able to connect to co-pilot studio agents and powerapps. The AI tools on the site will likely need to be created within our companies own M365 ecosystem".

**The reading taken.** The first sentence of the 2026-11-25 note is the credit funds direction and is not designed here. The second sentence has three parts, and each is read as a thing a person does, not a quality the code has.

1. **Easily installed** means: IT, with one file of values and one guided installer, stands up a working Portfolio Beach in the firm's own Azure subscription, with no step done by hand in a portal, no secret typed or shown, and a plain list at the end saying what passed. A named administrator creates the environment once; every later change goes through a pipeline that runs the same installer. It also means the people who use it get to it easily: in the browser, as an installed app on the desktop, and inside Teams.
2. **Easy to connect to Microsoft** means: sign-in with a Microsoft work account works on the first day, and every other Microsoft service is one named connection with the exact permission it needs, who has to agree to it, a test button and an off switch. For Copilot Studio and Power Apps it also means a connector document the firm can import.
3. **Easy to connect to other servers** means the same thing for everything that is not Microsoft (the accounting system's files, the look-through extract, the weekly and operations drops, the document collection service, the document store, the AI endpoint, the benchmark source): one list, one page, one way to add the next one, and for each a plain statement of how the other system delivers its files.

Nothing here can be run against a cloud: no tenant, subscription or credential exists in this repository and none may be asked for. So the reading is that installing and connecting must exist now **as code, pages and documents that are proven as far as they can be proven without a cloud**, and that the specification says plainly, line by line, what only a tenant can prove. This reverses one decided but unbuilt answer of the paused design review (PL-32: "no infrastructure code, Dockerfile or compose in the prototype"). The owner's later words outrank it, and PL-32's own fallback tool was the one chosen here. How the other decided answers of that review fit is D23.

The standing instruction settles who decides: the build decides every design question below and records it; the product decides at run time whatever its data can prove (section 5); and only what the owner or the firm's IT alone can do or know is left to them (section 3.3).

---

## 2. What is decided

Each choice gives the decision, the reason, and the alternatives set aside. Together they are decision record **0028** (`docs/decisions/0028-install-and-connect.md`), which also marks 0019 "Accepted in part" (D18).

**D1. One registry of connections, in configuration.** `config/connections.json` holds one entry per connection: its key, its name in words, what it is for, the adapter slot it fills (or none), its kill switch (none while nothing is built for it), whether it is critical, the data clearance gate its real data needs (D24), whether its check sends anything to the other system (D25), and every implementation it has or will have (stand-in, real, or nothing connected), each with the settings it needs, how it authenticates, the hosts it calls, the permissions it asks for word for word, the licence it needs, and the steps to connect it with who does each. A connection that receives files also says how the other system delivers them (D13). The API checks the file strictly at start (`loadStrict`) against a zod contract in `packages/contracts/src/connections.ts`. Everything else reads it: the adapter set, the start refusals, the health checks, the Connections page, the two guides, the list of outbound hosts for the network template, and the third-party inventory that `docs/05` SEC-15.1 asks for.
*Reason:* today the same list is kept by hand in four places (`adaptersOf` in `packages/adapters/src/registry.ts`, `CHECK_WORDS` in `apps/web/src/pages/data-display.tsx`, the seeded flag rows, the table in `docs/02`) and they already disagree. Rule 9 says config over code. One list is what makes the next connection cheap.
*Set aside:* (a) a database table edited from the page: it would not be as code, it would hold tenant details as data, and a wrong row could switch a mock into production; (b) environment variables only, with no registry: nothing could show what a connection needs before it is connected; (c) a second list beside `AdapterSet`: two lists doing one job; (d) letting an installation override registry entries from `config/local`: a permission, a kind or a gate must never differ between what was reviewed and what runs, so there is no override and the registry is the committed file alone.

**D2. Which implementation runs is chosen per installation by one setting per connection, and nothing else chooses the implementation.** `PB_CONNECTION_<KEY>` (for example `PB_CONNECTION_DOCUMENTS=mounted_folder`) names an implementation from the registry. Unset means the registry's `default`. The setting names are derived from the registry keys by one function, with a test that the configuration schema and the guides hold exactly those names. The installation's values file sets them; no page can change them.
*Reason:* choosing what a server talks to is an installation act, reviewed in a pull request to the values file, not a click.
*Set aside:* (a) choosing from the Connections page: a browser would then decide what the server connects to, the exact class of mistake a connections page must not allow; (b) one `PB_ENV=production` switch that picks every real implementation at once: an installation connects one system at a time.

**D3. A connection may be honestly absent.** Every slot except sign-in has an implementation `none` of a new kind `absent`: it holds no data, every call fails with `AdapterError('not_connected')`, and its check reports "skipped, not connected". It is not a mock, so the production guard allows it.
*Reason:* without it production cannot start until every real adapter exists, which means never. With it the first installation runs with sign-in, the database and file shares, and everything else reads "Not connected" or "Not built yet" until it is connected. Rule 13 is untouched: nothing made up can run in production. Rule 10 is served: a missing connection leaves a value missing, it never borrows a stand-in.
*Set aside:* (a) letting some mocks through the guard: breaks rule 13; (b) making adapter slots optional (`undefined`): every caller would grow a null check and forget one.

**D4. `PB_MOCK_IDENTITY` stays the guard's second lock, exactly as built.** Selection comes from the registry (D2). Start is refused anywhere when the flag and the selection disagree: `PB_MOCK_IDENTITY=false` with a stand-in sign-in, or `PB_MOCK_IDENTITY=true` with `entra`. In production the existing refusal still comes first and is still a `ProductionGuardError`, so the existing guard test (`apps/api/src/test/guards.test.ts`, production with the flag false and mocks) keeps passing unchanged.
*Reason:* two independent settings must both be wrong before a made-up person signs in to a real installation.
*Set aside:* (a) PL-1's mechanism, where `PB_MOCK_IDENTITY=false` alone selects Entra: one setting, one mistake; its content (the token checks) is kept in D11; (b) removing the flag: it would loosen a tested guard.

**D5. Stand-ins live behind one door, and that door is left out of the production image.** `apps/api/src/composition.ts` keeps no static import from `@pb/adapters/mocks` (it has eight today). One file, `apps/api/src/connections/factories.mock.ts`, owns everything a stand-in needs: reading the made-up users, creating the stand-in folders, loading the truth sidecars, and registering the prototype models. It is loaded by dynamic import only when a stand-in is selected and returns `{ adapters, mockUsers }`. The image build deletes it and the mock entry point. Selection is checked against the registry before anything is imported, so the refusal still names every offender. A source scan fails if any file under `apps/api/src` other than that one and the tests imports the mock entry point.
*Reason:* `docs/05` SEC-17.6 says "build exclusion plus a startup assertion, both tested". Only the assertion exists today, and an image cannot leave out a module that composition imports statically.
*Set aside:* (a) keep only the assertion: the document would stay untrue; (b) a separate production package: two compositions to keep the same.

**D6. Every kill switch is enforced on every adapter call, in one place.** Composition wraps each adapter in a guarded proxy that runs each method of its slot interface through `withResilience` with that connection's switch, timeout, retry and breaker settings from the registry. The methods of each slot are named in one list per slot (`packages/adapters/src/slots.ts`), each marked as a read or a write, with a type-level test that the list is exactly the slot's interface. Adapters given by a test as an override are wrapped too; the unwrapped set is available to tests as `Runtime.raw`. Migration 0028 seeds the switch rows that are missing.
*Reason:* the Integration health page says "Off stops the integration at once". Today that is true for the AI features only: `withResilience` and `CircuitBreaker` are tested and used by nothing. A switch that does not stop anything is worse than no switch.
*Set aside:* (a) check the flag inside each service that uses an adapter: thirteen places to forget; (b) check it inside each adapter: every new adapter would have to remember; (c) wrap every property of the object: a stand-in's own helper methods, which tests call, would be wrapped by accident.

**D7. The AI endpoint gets its own connection switch, `adapter.ai`, and the feature switches stay.** `ai.extraction`, `ai.classifier` and `ai.assistant` keep stopping one feature each (SEC-8.10). `adapter.ai` stops the endpoint for all of them.
*Reason:* the mock AI client names `ai.extraction` as its switch, and that row is seeded off while `ai.classifier` is seeded on. Enforcing the adapter's switch as it stands (D6) would silently stop classification. The two scopes are different jobs, so this is not duplication.
*Set aside:* (a) reuse `ai.extraction` for the endpoint: breaks classification; (b) no endpoint switch: the one connection that sends content outside would have no single off.

**D8. The state of a connection is worked out, never typed in.** One pure function, `connectionState`, in `packages/contracts/src/connections.ts`, used by the API and by the static preview, gives one of seven states from five facts (what is built, what is selected, the switch, the latest check, and the time now): Not built yet, Not connected, Off, Not checked, Failing, Stand-in, Connected. The time now is an input, never read from a clock inside the function. Every answer that carries a state also carries `asOf`, the server's time when it was worked out, and the browser measures every "4 minutes ago" against `asOf`, never against its own clock.
*Reason:* a status column goes stale the moment it is written, and a state that depends on the reader's clock changes when nothing happened. The practice notes are unanimous on the first; the static preview, read months after it was recorded, proves the second.
*Set aside:* (a) a status column updated by the probe; (b) reading only the live check with no record: nothing to show between checks, and nothing to audit.

**D9. Checks are recorded in one append-only table, `ops.connection_check`.** Key, implementation, outcome, a reason from a closed list, time taken, what started it, who asked, and for a folder the time of its newest file. The time of the check is written by the API from its injected clock. No text from the remote system is ever stored.
*Reason:* "when did this last work" is the first question in any outage, and the page, the canary and the confirm dialog of the switch all need it.
*Set aside:* (a) memory only: lost at restart and different on each replica; (b) `ops.job` rows: a job is a unit of work with progress and retries, a check is a reading; (c) `audit.event`: checks every fifteen minutes would bury the audit trail; (d) the database's own `now()` as the time: the API's tests and the preview run on a fixed clock, and the state would then age against a different clock from the one that stamped it.

**D10. Switching follows one small state machine.** `connectionSwitchMachine` in `packages/workflows` (new `docs/18` section 16): Off is allowed to a platform admin or the system actor, with a reason; On is allowed to a platform admin only, with a reason; sign-in is closed and reopened only from the command line by a named person. The machine is applied in one shared function that the flags route and the runbooks both call. A refusal uses the three codes the workflow layer already has. One audit event is written, the existing `feature_flag.set`, with the reason, the operator and the connection key added. Row-level security is left exactly as it is.
*Reason:* `docs/15` already says switching off is a level 2 act and switching on is level 3 (a person). Nothing enforces it. Putting the rule in the machine, not in the database policy, keeps the roles and policies untouched (an ask-before item).
*Set aside:* (a) tighten the policy on `ops.feature_flag` so `service` cannot set `enabled = true`: changes a security policy and would also block the runbook that reopens sign-in; (b) leave it to convention; (c) a second audit event `connection.switched` beside the existing one: two events for one act.

**D11. Sign-in with Microsoft is built now, both halves.** Server: `EntraIdentityProvider` in `packages/adapters/src/identity/entra.ts`, as PL-1 decided it (single tenant, RS256 only, checks on issuer, audience, tenant, expiry, not-before, scope and object id, application roles one to one, `client.<id>` roles as client entitlements, `jose` at a pinned version, no MSAL on the server). Browser: `@azure/msal-browser` at an exact pinned version, loaded only when the server says sign-in is Microsoft's, redirect flow with PKCE, session storage, never in the preview bundle. Two new public routes: `GET /api/v1/auth/config` tells the browser which kind of sign-in this installation uses, and `POST /api/v1/auth/sign-out` tells it to clear what it holds (D19). The installation asks Microsoft for the product's own scope and the standard sign-in scopes, and for nothing from Microsoft Graph. The person's name and address come from the token itself: the identity template asks for version 2 tokens and the optional claims that carry them (section 4.13).
*Reason:* an installation nobody can sign in to is not installed. Token validation is fully provable here with locally generated keys. The redirect itself is the first line of IT's first-run checks. A Graph permission that no code uses (`User.Read` was in the first draft) is a permission IT must review for nothing.
*Set aside:* (a) PL-1 part 6, server half only: leaves the install unusable; (b) a hosting-level sign-in in front of the app: the API would trust a header, roles and client entitlements would not travel, and local development would differ from production; (c) server-side sessions with cookies: needs a client secret or certificate and a session store, and adds cross-site request forgery to defend; (d) reading the person's profile from Graph: a second call and a permission, for two facts the token can carry.

**D12. The first valid sign-in creates the person's row, and the object id is the only thing that identifies a person.** When a valid token carries at least one application role and no `core.app_user` row has its object id, the API creates the row as the system actor and audits it. The name is the token's `name` claim. The address is the `email` claim, or the `preferred_username` claim when it has the shape of an address; a token with neither is refused and listed for the platform admin. The address is a label for people to read: it is never used to decide access and never used to match a person, which Microsoft's own claims reference requires ("never use it for authorization"). Access still comes only from the roles in the token; `is_active = false` stays the local off switch, and D27 gives it a page. A later sign-in whose name or address has changed updates the row and audits the change. An address already held by another row is refused and sent to a person (section 5).
*Reason:* without it IT would have to create every user twice, once in Entra and once here. Access is granted in exactly one place.
*Set aside:* (a) pre-creating users from a file: a second user list to keep in step; (b) SCIM provisioning: an app-level integration and far more than a pilot needs; (c) matching a returning person by address when the object id is new: it would hand one person's row to another account that was given the same address.

**D13. Real connections are built now only where they can be proven with no tenant.** That is sign-in (D11) and files. The five folder connections (documents, accounting files, weekly values, operations workbooks, look-through extract) get a real implementation, `mounted_folder`: the same tested folder code with kind `real`, an explicit root, no creating of folders, and a refusal to run on a path under `.synthetic`. In Azure the root is a file share mounted into the container. Each of those five entries carries a `delivery` block that says who puts files there, how that other system signs in to the share, and by which network path, and the connection guide prints it; the page shows how old the newest file is. The document collection service is an entry of its own with no slot: its files arrive in the documents share. Everything that needs a live Microsoft or vendor service (mail and calendar, SharePoint, Teams messages, Power BI, the task tool, a benchmark provider, an AI endpoint) is written into the registry in full (permissions, consent, licence, steps) and marked "Not built yet" with the reason. The source system recorded against a document comes from the chosen implementation, not from a constant.
*Reason:* an adapter written against a service nobody can call is untested code that looks finished. The registry entry is the part that can be right today, and it is the part IT needs first to say yes or no. For "other servers" the hard part is never the reading: it is how the other system gets its files to a private share, and that has to be written down per connection.
*Set aside:* (a) write Graph adapters against recorded answers: the recordings would be invented, and inventing a vendor's answers is how adapters ship broken; (b) build nothing real: fails the owner's sentence; (c) pull files from another server over SFTP or HTTPS now: it needs a named server and a cleared sample layout first, and the guide's recipe says how to add it.

**D14. Installation is Bicep, with local modules, checked without an account.** `infra/main.bicep` at subscription scope and one module per concern; `infra/identity/main.bicep` for the two app registrations; one values file per installation; `bicep build`, `bicep lint` with secret rules raised to errors, `bicep build-params` and a `bicep snapshot` golden file run by `pnpm check:infra`. The Bicep command line is a pinned binary (version and SHA-256 committed) fetched by `scripts/install-bicep.sh`; there is no official npm package for it. A short spike slice early in the build (S2) proves the whole toolchain on one ten-line module before any real module is written.
*Reason:* every one of those commands runs with one binary and no Azure sign-in, which is the only kind of proof available here. Bicep is Microsoft's own tool for a Microsoft-only target, and it was PL-32's fallback. The spike exists because the session denies `curl` and `wget`, so a builder never fetches the binary by hand: it arrives through the environment's own setup script or in CI, and that has to be known to work before five slices depend on it.
*Set aside:* (a) Terraform: it needs a state store, and `terraform plan` is denied by the session's settings; (b) Azure Developer CLI templates: one more tool for IT to approve, and its conventions would own the repository layout; (c) a written guide of portal steps: rule 8 forbids it.

**D15. One installer is the engine, and the pipeline runs it.** `tools/install` (`pnpm installer <step>`) has ten steps: preflight, plan, identity, foundation, image, secrets, migrate, app, access, verify. Each has `--dry-run`, which prints the exact commands and changes nothing. A named IT administrator runs by hand only the steps that create the environment and its identities for the first time: preflight, identity, foundation (which also creates the pipeline's own federated identity) and access. Every other step, and every later change, is run by the pipeline under federated sign-in in a protected environment with a named approver: plan, image, secrets, migrate, app, verify. The first creation of an environment by hand is the one recorded exception to "deployed only through the pipeline" (`docs/02` section 3, SEC-16.2, SEC-17.5), because the pipeline's identity cannot exist before the environment does. Each key (the one that protects bank details, and the one for idempotency records that EE-34 decided, once that build adds it) is made inside the network by a job, in memory, and sent straight to the vault if and only if the vault holds none; it is never printed, never written to disk and never placed on a command line. A real step refuses to run unless `PB_INSTALL_ALLOWED=yes` is set and the Azure command line is signed in, neither of which is ever true in this repository.
*Reason:* "easily installed" is a person's hour, and the practice notes list what preflight catches before a deployment starts (the wrong subscription, a missing right, a taken name). A Node program runs the same on Windows, where IT is likely to be, and the same on a pipeline runner, so there is one tested path and not two. The vault has no public network access, so a key can only be set from inside the network.
*Set aside:* (a) a shell script: not Windows, not testable; (b) everything by hand, with the pipeline only a template nobody has to use: it contradicts `docs/02` section 3 and leaves standing write access to production; (c) everything by pipeline, including the first creation: the pipeline's identity and its rights are among the things being created; (d) a "Deploy to Azure" button: a portal form, no preflight, no dry run; (e) making the keys on the operator's machine: it would need a network route to the vault, and the key would exist on a laptop.

**D16. One image, one origin, pinned by digest, and nothing in this repository can deploy.** A root `Dockerfile` builds one image that holds the API and the built web bundle; the API serves the bundle from `PB_WEB_ROOT`. The base image is pinned by digest, the process is not root, and the image is proven to run with a read-only file system and one writable temporary folder. The installer's `image` step builds from the checked-out tag, pushes to the installation's registry and hands the digest to the steps that follow, so what runs is named by digest and never by a tag (SEC-7.4). In this repository the image is built and started only in a CI job. The deployment pipeline is committed as a template at `infra/pipeline/deploy.workflow.yml`, outside `.github/workflows`, with federated sign-in and no stored secret.
*Reason:* one origin means no CORS, one address, one certificate and one content security policy. Keeping the pipeline out of the workflows folder keeps `CLAUDE.md` true: this repository never deploys.
*Set aside:* (a) a static web host beside the API: two origins and CORS; (b) committing a live deploy workflow: it would sit one secret away from running.

**D17. Production uses PostgreSQL with no password, and the API never migrates itself there.** `PB_DATABASE_AUTH=managed_identity` makes the pool ask a token provider for its password. The API migrates itself only when it is not in production mode; there is no setting for this. In production, migrations run by one chain: the installer's `migrate` step starts the job `migrate`, which runs the runbook `database-migrate`, which calls `migrate()` of `@pb/db` through `apps/api/src/migrate-main.ts` under a separate identity. `pnpm db:migrate` stays the local command and calls the same function. A production API whose database is behind the code answers "not ready" with the reason; it never migrates and never crashes in a loop. Any start that selects a real implementation refuses the in-process database.
*Reason:* SEC-4.6 (managed identities, never shared secrets) and least privilege: the identity that serves requests must not be able to alter tables.
*Set aside:* (a) a connection string in the vault: a standing secret to rotate; (b) migrate at start as today: gives the serving identity ownership of the schema and lets two replicas race; (c) a setting `PB_MIGRATE_ON_START`: one more way to be wrong, for a rule that has no exception.

**D18. The four open questions of decision record 0019 are closed.** (1) and (2): the AI code stays neutral about where a model lives; an Azure-hosted model reached through the `ai_model` connection is the working assumption, and which AI must be built inside Copilot Studio is the firm's fact and blocks nothing. An agent runtime inside the product is not built (PL-3 stands). (3): Power BI is a registry entry that reads "Not built yet". For Power Apps, Power Automate and Copilot Studio the part 0019 itself lists as buildable with no tenant is built now: the connector document, generated and tested (D29). Their registry entries name the licence the firm must already hold and point to the document; nothing through it ever writes. (4): no tenant is ever connected from this repository; IT's first-run checks are lines of the install guide.
*Reason:* the standing instruction. None of the four needs the owner to choose a design.
*Set aside:* (a) keep 0019 "Proposed" and wait; (b) import the connector into a Power Platform environment now: needs an environment and a premium licence.

**D19. An installable web app with no offline copy of anything.** A web manifest and icons make the browser offer "Install". There is no service worker. A browser test proves nothing from the API is ever in cache storage or IndexedDB. Signing out calls `POST /api/v1/auth/sign-out`, which answers 204 with `Clear-Site-Data: "cache", "storage"`: it is public, takes an empty body, keeps no state and is refused when the browser says the request came from another site. The static preview is not installable: its build leaves out the manifest, its link and the icons.
*Reason:* the install prompt needs only a manifest and https. A service worker's whole purpose is to keep copies, and copies of client figures on a laptop are what `docs/05` exists to prevent. The header can only be sent by a response, so a control that the practice notes recommend needs a route to carry it.
*Set aside:* (a) an offline-capable app: stores restricted data on the device; (b) a desktop wrapper (Electron or MSIX): a second thing to package, sign and patch; (c) dropping the header because no route existed to send it: that removes a control to save one small route.

**D20. Portfolio Beach inside Teams is a personal tab that opens the same web app.** `apps/teams-app` builds the package (manifest and two icons) from the registry and the installation's address, validated against a pinned copy of the manifest schema. The tab signs in by nested app authentication. Framing by Microsoft's hosts is allowed only while the `adapter.teams` switch is on. A Teams administrator publishes it; it is never sideloaded. Whether a custom app costs the firm anything beyond Microsoft 365 is not confirmed, and the registry entry says so in those words.
*Reason:* it is where the team already is, it asks for no permission beyond sign-in, and the package itself is provable against the schema. The tab running inside Teams is not provable here and is a line of IT's first-run checks.
*Set aside:* (a) a Teams bot or message extension: an application identity (an earlier wording added "a paid bot channel"; decision record 0028 says why that reason was withdrawn); (b) an Outlook add-in now: it is the mail capture feature, which waits on D13 and D28.

**D21. The two guides are generated from the registry, the installer and the templates.** `docs/19_INSTALL_GUIDE.md` and `docs/20_CONNECTION_GUIDE.md` are committed, and a test regenerates them and fails on any difference. They are generated from the committed `config/connections.json`, the installer's own step list, the example values file and the templates' parameter descriptions, and from nothing else.
*Reason:* a hand-written install guide is wrong within a month. The guide must say exactly what the repository proves and what only a tenant can.
*Set aside:* (a) hand-written guides; (b) guides shown only inside the app: IT reads them before the app exists.

**D22. Operational fixes are a real package.** `ops/runbooks` becomes a workspace package with a registry of named runbooks (name, level, whether a person must run it, whether it can be undone and by what, how often it may run, typed input, dry run), a command line, and tests. The first set is the ten this direction needs (section 4.12). The canary that runs against a real installation is the outside-in pass only.
*Reason:* rule 3c says never a runbook as prose only, `docs/15` describes a folder that does not exist, and SEC-18.2 asks for runbooks that are "reversible" and have "rate limits", which a registry with no such fields cannot show.
*Set aside:* (a) scripts under `scripts/`: no registry, no levels, nothing an agent could later be limited to; (b) wait for the Beach Ops agents: the install needs runbooks before any agent exists; (c) a signed-in canary in a real installation: it needs a test account with a standing credential, which is a shared secret and a made-up person in production. The outside-in pass and the scheduled checks cover what a canary can honestly see.

**D23. How the paused design review's decided answers fit.** Each was decided and not yet built; this records what this build does with it, so two builders do not build two things.
- *EE-17* (`agentModels` names the client). `PB_CONNECTION_AI_MODEL` chooses where a model lives; `agentModels` chooses which model is asked for inside that connection and never the client. Start is refused when `agentModels` names the mock client and the AI connection is not the stand-in, or the reverse. If EE-17 has landed (it turns `ai.classifier` off in the schema and on in the seed), the tests of S21 turn `ai.classifier` on first.
- *PL-1* (Entra, server half, selected by `PB_MOCK_IDENTITY=false`, skew in `identity.clockSkewSeconds`). Its token checks are D11. Its selection rule is replaced by the two locks (D4) and its skew setting moves to the `sign_in` options. If `entra.ts` already exists when S15 starts, S15 adds what is missing, removes the old key and updates `composition.test.ts` and `guards.test.ts`.
- *PL-2* (connector document: not now, because today's page routes carry 942 `anyOf` unions and Draft figures). The reason stands: no page route enters the document. What changes is that the generator and its tests are built now with one plain route in it (D29).
- *PL-3* (no agent runtime now). Stands.
- *PL-31* (a job runner adapter with the switch `adapter.jobs`). A `jobs` entry with that slot and switch joins the registry in whichever of the two builds lands second.
- *PL-32* (no infrastructure code). Reversed by the owner's later words (section 1).
- *PL-22, PL-23* (remove the `/ops/runbooks/` and `/infra/` code-owner lines and the docker entry). Reversed: the folders now exist, so the lines become true.
- *EE-34* (a second key, for idempotency records). The `secrets` step makes it the same way once that build adds its name to the list of required keys.
*Reason:* the review's answers and this direction touch the same files. *Set aside:* treating the review's answers as void, or as fixed: each is kept where its reason still holds.

**D24. The data clearance gates are enforced at start.** `config/data_clearance.json` becomes something the product reads, strictly. It gains an `installations` map; an installation is named by `PB_INSTALLATION`, and one that the map does not name gets the top-level record, where every gate is false and data is synthetic only. Every registry entry names the gate its real data needs (`docs/10`: G0 to G4). Start is refused, naming the connection and the gate in words, when: a real implementation is selected while G0 is false; a real implementation's own gate is false, unless the installation's record says synthetic only; a real data connection is selected while sign-in is a stand-in; or a real implementation is selected with the prototype's field key or the in-process database. An installation whose record says synthetic only shows "Synthetic data only. Nothing here is real." on every page. The file is changed only by a pull request that its code owner approves. G5, the go-live sign-off, is shown on the Setup card and is not enforced at start.
*Reason:* `docs/02` section 6 says "every real-data connector checks the data clearance gate" and no code reads the file. Capability row H6 claims the gates are wired "with the connectors". This build writes the first real connectors, so it must write the gate.
*Set aside:* (a) a strict gate with no synthetic-only allowance: `docs/02` makes the first Azure environment synthetic only, and it must be able to exercise sign-in and the file shares; (b) gates as environment settings: a clearance would then be one line in a values file, changed without the code owner's review; (c) enforcing G5 at start: the product cannot tell a rehearsal from production except by a name someone typed, and G5 is a sign-off on the whole (the go-live list of `docs/05`), not on one connection.

**D25. Checks never write, and there are two kinds.** `healthCheck` takes a mode. *Local* never leaves the process or its mounts: for sign-in with Microsoft it checks that the tenant, audience and scope are set and well formed; for a folder that the root exists. *Reach* goes as far as the other system: for sign-in it reads the tenant's published signing keys and confirms the issuer; for a folder it lists the root, tests that it may write without creating anything, and notes the time of the newest file. Readiness and the rows written at start use local; Test connection and the scheduled check use reach. Test connection works while a switch is off only for a connection whose check sends no content to anyone, which the registry states per entry.
*Reason:* a check that writes a marker file into the accounting upload folder is a write the accounting system may pick up. A readiness answer that depends on Microsoft's key endpoint makes the product unready when a third party blinks. And `docs/17` section 5 says the switch is "checked on every call": the one exception (a manual, audited, content-free check by a platform admin, so a person can test before switching on) has to be written down.
*Set aside:* (a) one kind of check: either readiness leaves the process or Test connection proves nothing; (b) a marker file: see above; (c) no testing while off: the confirm dialog of "Switch on" could never say "last check passed".

**D26. Client entitlements are application roles that the identity template declares.** The installation's values file lists the ids of the clients that need a role. The identity template declares one `client.<id>` role for each, with an id derived from the client id so it never changes. The connection guide has a step "a new client": operations reads the client's access role name on the Clients page, IT adds the id to the values file, reruns the `identity` step and assigns the group. The size of a token that carries every person role and the largest allowed number of client roles is tested against the credential limit, which moves from a constant (4,096 characters today) into the `sign_in` options with its reason.
*Reason:* `EntraIdentityProvider` reads `client.<id>` roles, and nothing in the first draft declared them, so no real person could ever have been entitled to a client's data (SEC-5.2).
*Set aside:* (a) an entitlement table edited in the product: a new table, a new grant path beside the tenant's, and a change to how roles are given (an ask-before item); (b) security groups in a `groups` claim: the claim overflows into a Graph call above a size, and a Graph call needs a permission.

**D27. People: a list, a switch for each person, and the sign-ins that were refused.** The Access page gains the people who have signed in, a switch to turn one person off or on with a reason (audited, through a small machine in new `docs/18` section 17: nobody can switch off themselves or the system actor), and the sign-ins refused in the last 30 days with the reason in words. A runbook, `person-relink`, moves a row to a new object id when IT has re-created someone's account. No role and no policy changes: `platform_admin` already writes `core.app_user`.
*Reason:* `is_active` is a control with no way to use it short of SQL by hand, which rule 8 forbids, and the first draft told a refused person "a platform admin has been shown why" when nothing showed anything.
*Set aside:* (a) leave it unbuilt and correct the sentence: the control stays dead and the first refused pilot user has nobody who can see why; (b) a full user-administration module with roles edited in the product: roles live in the tenant, in one place.

**D28. Mail and calendar capture, when it is built, runs only while the person is signed in.** It will run from the browser session or from an action in the Outlook add-in, with the two delegated read permissions the registry lists. It keeps no token, asks for no `offline_access`, and creates no subscription. The registry entry says so in its `why` line, and its permissions match.
*Reason:* "zero-entry capture" in the background needs either a stored refresh token for every person or an application permission over mailboxes. The first is a store of standing credentials; the second is on the ask-before list and needs its own decision record (rule 3, SEC-13.3). Neither is this build's to choose, and the registry must not list permissions for a design nobody chose.
*Set aside:* (a) background capture with stored refresh tokens; (b) application permissions limited by an access policy: both recorded in 0028 as the options the owner would be asked about if capture while signed out is ever wanted.

**D29. The connector document for Power Apps, Power Automate and Copilot Studio is generated now, from marked routes.** A route in `packages/contracts` may carry the mark `connector`. `pnpm connector:generate` writes a Swagger 2.0 document of the marked routes: GET only, a plain summary, description and operation id on each, no unions, delegated sign-in, under 1,000,000 bytes. A test regenerates it, validates it against a pinned copy of the Swagger 2.0 schema and fails on any difference or any breach of those limits. The first marked route is `GET /api/v1/auth/me`, which is what a connector uses to test its connection. The read routes for approved values (module M21) join by being marked when they are built.
*Reason:* the owner's words of 2026-11-12 name Copilot Studio and Power Apps, and 0019 lists the connector document as buildable with no tenant. The generator, its limits and its tests are the part that can be right today; what it will carry is M21's.
*Set aside:* (a) nothing until M21: the easy-to-connect direction would have nothing to show for Power Platform; (b) marking today's page routes: PL-2's reason, they carry unions the format cannot hold and Draft figures a connector must never serve.

---

## 3. Scope

### 3.1 Built

1. The connection registry, and composition, start refusals and health checks driven by it (D1 to D5).
2. The data clearance gates, read and enforced at start (D24).
3. Kill switches that stop calls, with timeouts, retries and a breaker, on every adapter (D6, D7).
4. The check log, the derived state, the Connections page with a page per connection, Test connection, the switch with its machine, and the Setup card (D8 to D10, D25).
5. Sign-in with Microsoft, server and browser, with first sign-in creating the person's row, client entitlements declared as roles, and the people list with its switch and its refused sign-ins (D11, D12, D26, D27).
6. The real `mounted_folder` implementation for the five folder connections, with how each other system delivers its files (D13).
7. The infrastructure templates, the identity template, the values file, the checks, the installer, the image, the pipeline template and the passwordless database path (D14 to D17).
8. The connector document for Power Apps, Power Automate and Copilot Studio, generated and tested (D29).
9. The installable web app and the Teams personal app package (D19, D20).
10. The generated install and connection guides, the runbook package and the canary (D21, D22).
11. Corrections to every document that describes the above wrongly today (section 4.1).

### 3.2 Deliberately not built, and why

| Not built | Why |
|---|---|
| Any deployment, any sign-in to Azure, any call to a real tenant | No credential exists here and none may be asked for. Templates are compiled, linted and compared to a golden file; the installer is run in dry run and against a fake command runner only. |
| Graph adapters for mail, calendar, SharePoint and Teams messages | No tenant to call (D13). Mail capture also needs the opt-in table that `docs/03` lists and no migration creates; that belongs to the relationship module's own slice. The registry carries the permissions so IT can answer now, and D28 fixes the shape capture will take. |
| Any application permission, any stored token, any subscription to mailbox events | Rule 3 and D28. Every permission in the registry is delegated. |
| A Power BI link; importing the connector into a Power Platform environment; an agent runtime inside the product | Each needs a paid licence (an ask-before item) and an environment, or was set aside by PL-3. The connector document itself is built (D29). |
| A real AI endpoint, benchmark provider or task tool adapter | The endpoint and the vendors are the firm's to approve (`docs/10`). The slots are absent in production until then. |
| Pulling files from another server over SFTP or HTTPS | A named server and a cleared sample layout are needed first. In this build "other servers" deliver files into a share, by whatever transfer tool the firm already runs, and each entry's `delivery` block says how. The recipe in the connection guide says how to add a pulling implementation. |
| An entitlement table, or roles edited inside the product | Access is assigned in the tenant, in one place (D26, D27). |
| A signed-in canary against a real installation | D22: it needs a standing test credential. |
| A service worker, offline use, push notifications | D19. |
| A scheduler inside the API | Scheduled checks and the canary run as scheduled container jobs in Azure and by hand locally. The job runner the paused review decided (PL-31) is its own slice and nothing here depends on it. |
| Switching a connection off automatically | Autonomy is "observe" (`docs/15`). The breaker protects calls; a person switches. The runbook an agent would later call exists, is tested, can be undone by a person, and is limited to three runs an hour. |
| Rotating a key | Rotating the field key needs re-encryption of stored bank details, a design of its own. The `secrets` step never overwrites a key and says so. |
| The firewall that holds the outbound allow-list, customer-managed keys, the policy that blocks portal changes, Defender, the split of subscriptions | They are the firm's network and policy estate (SEC-6.2, 7.3, 7.5, 7.6, 7.7). The templates give IT what it needs to set them (the exact outbound hosts, the resource ids) and the install guide lists each as not proven here. |
| Service Bus, AI Search, a model deployment in the templates | No feature uses them. A template for something nothing calls is a cost and an attack surface. |
| Credit funds | A separate direction. |

### 3.3 What only the owner or the firm's IT can do or know

None of these blocks a slice. Each is something the build cannot settle because the fact or the act lies outside the repository.

1. **Telling IT, and getting a subscription and an administrator's hour** (gate G0 of `docs/10`). Only the owner can open that conversation, and nothing may be installed before it.
2. **Opening a gate.** G0 to G5 are approvals by people at the firm. The build makes the product obey the clearance file (D24); only the owner and the firm's approvers can change what it says.
3. **The firm's house rules for infrastructure:** its tool (the templates are Bicep; IT may ask for its own), region, naming, network and tagging policy, the firewall that enforces the outbound allow-list, whether a database estate already exists that Portfolio Beach must join, and whether a feature Microsoft still marks as preview is acceptable (mounting a file share by managed identity is one, on the page dated 2026-10-13; the fallback is in section 4.13). Only IT knows them. The values file is where they go.
4. **Which licences the firm already holds:** Entra ID P1 or P2 (needed to assign access by group; without it people are assigned one by one), Power BI Pro or capacity, Power Platform premium, Copilot Studio. The build adds no licence and cannot see the firm's.
5. **Teams:** whether custom apps are allowed in the tenant, who publishes them, and whether publishing one costs the firm anything. One line from the firm's Teams administrator settles all three; the practice notes could not confirm the cost.
6. **Whether a development tenant will exist.** Every "Not built yet" Microsoft connection waits on one, because an adapter cannot be proven against a service nobody can call.
7. **Agreeing to permissions, and the security groups.** Administrator consent is a person in the tenant opening an address; the build prints the address and the exact list. Which group holds which role, and who is in it, belongs to IT or the head of the team (SEC-4.3); the values file takes one group per role.
8. **Which sites, mailboxes and shares are in scope,** the approved AI endpoint, where conversational agents must run (the firm's facts behind questions 1 and 2 of decision record 0019), and which task product the firm uses.
9. **How each other system can deliver files to a private share:** which transfer tool the firm runs for the accounting system, the look-through provider and the document collection service, and under which identity. The build writes the question and the place for the answer (the `delivery` block of each entry); only IT knows the answer.
10. **The first-run checks in the real tenant** (a pilot person signs in; the sign-in screen asks for nothing the guide does not list; Conditional Access applies; the Teams tab opens; a file placed by the accounting system appears). Only a person in the tenant can make them.
11. **Approving the new dependencies** when the session asks (`jose`, `@azure/msal-browser`, `@azure/identity`, `@microsoft/teams-js`, and `ajv` for tests), and **merging** each pull request. A builder cannot approve its own.
12. **`CLAUDE.md` and the session's own settings,** which are the owner's: four command lines (`pnpm check:infra`, `pnpm runbook`, `pnpm installer`, `pnpm connector:generate`) and two rows of the document map (`docs/19`, `docs/20`), which the build proposes in the pull request and does not edit; the cloud environment's own setup script, which only the owner can change and which is how a session gets the pinned Bicep binary (the session denies `curl` and `wget`, and the builder does not work around that); and an allow line for the dry runs of `pnpm runbook` and `pnpm installer`, if he wants sessions to run them unasked.

---

## 4. The design by layer

### 4.1 Documents to correct

| Document | Correction |
|---|---|
| `docs/01_PRODUCT_CONTEXT.md` | One paragraph: how the firm gets it (installed by IT into the firm's own subscription from one values file) and how people reach it (browser, installed app, Teams). |
| `docs/02_ARCHITECTURE.md` | The repository layout lists folders that do not exist; make it list what exists after this build (`infra/`, `ops/runbooks/`, `tools/install/`, `tools/guides/`, `apps/teams-app/`) and remove what still does not. Section 3: "deployed only through the pipeline" gains its one recorded exception, the first creation of an environment by a named administrator (D15). Section 5: the integration contracts table becomes a pointer to the registry and the generated connection guide; the document collection service's row becomes its registry entry. Section 6: the sentence on the clearance gate is now true and points to D24. Environments table: what a local run, the static preview and a real installation each use. |
| `docs/03_DATA_MODEL.md` | Add `ops.connection_check`. Note under `ops.feature_flag` that connection switches follow `docs/18` section 16, and under `core.app_user` that rows are created at first sign-in, that the address is a label, and that `is_active` follows `docs/18` section 17. Mark `rel.capture_optin` "Not built yet" (it is listed and no migration creates it). |
| `docs/04_MODULES.md` | M15 gains a part "Connections, people and installation" with the acceptance criteria of section 6. M2 gains one line: intakes arrive through the folder connections. M21 gains one line: its read routes are marked for the connector document. No new module number. |
| `docs/05_SECURITY.md` | SEC-4: say which lines the product enforces (4.1, 4.5) and which the tenant enforces and IT confirms (4.2, 4.3, 4.4, 4.7, 4.8). SEC-7 and SEC-14: which lines the templates declare and which IT's estate provides (section 4.11). SEC-15.1: the registry is the inventory. SEC-17.6: now true as written (D5). New ids: **SEC-4.9** (first sign-in creates a row only for a token carrying an application role; a person is identified by object id alone), **SEC-10.8** (Test connection takes no address, setting or credential from the browser, and no check writes), **SEC-15.4** (a connection absent from the registry cannot enter the adapter set, and a real one cannot start before its clearance gate), **SEC-16.6** (the serving identity cannot alter the schema). Go-live list: the first-run checks of the install guide. |
| `docs/06_BRAND_AND_UI.md` | Section 6 ("Admin pages are no exception") gains two recorded exceptions, each with its reason: on a connection's page a permission is shown as a plain sentence with its Microsoft name beneath, because that name is the term IT must search for; and on the Clients page, under Microsoft sign-in only, a client's access role name is shown, because IT must copy it. |
| `docs/08_CALCULATIONS_SPEC.md` | No change. This direction adds no financial rule. |
| `docs/09_ROADMAP_AND_BACKLOG.md` | P0-9 and the Microsoft 365 line ("Not started: it waits on those answers") become what is built and what waits on a tenant. Phases 7 and 8 lose the items done here. |
| `docs/10_DATA_CLEARANCE.md` | Section 4: the three checks only IT can make point to the install guide's first-run list. The gates are unchanged; one paragraph says the product now reads the file, how an installation is named in it, and which gate each connection needs (the table is generated into the connection guide). |
| `docs/11_CAPABILITY_CHECKLIST.md` | H6 becomes "every real connection refuses to start until its gate is true", H7 and J12 amended; new rows H9 and J14 (section 7). |
| `docs/12_TESTING_AND_QUALITY.md` | New gates: `pnpm check:infra`, the CI jobs `infra` and `image`, the second browser project (the built bundle served by the API), the drift tests for the two guides and the connector document, the registry parity tests. |
| `docs/13_BUILD_APPROACH.md` | Stack table: hosting lines become the working choice in the templates, marked "IT may substitute its house equivalents". The adapter table's rows for Identity and AI model, and its column "Production (decided at merge)", become a pointer to the registry. |
| `docs/14_SYNTHETIC_DATA_SPEC.md` | No change. No business row is seeded. Flags are seeded by migration. |
| `docs/15_AI_OPERATIONS.md` | Step zero table: runbooks, probes and the canary exist. The canary line "(log in, open a deal, run a test extraction on synthetic data)" becomes what the canary does: locally it signs in as a made-up person; in a real installation it is the outside-in pass only, and why (D22). The levels of the switch commands, and the registry's two new fields (can it be undone, how often may it run). |
| `docs/16_GITHUB_AND_CLAUDE_CODE_CLOUD.md` | Section 3: the environment's setup script also fetches one pinned, checksummed tool (still "tools only; no data downloads"), and the line on a personal model key points to the `ai_model` connection, which stays a stand-in. Section 5: the deploy pipeline is a template outside the workflows folder. |
| `docs/17_ENGINEERING_STANDARDS.md` | Section 3: the new problem codes in the code table (section 4.5). Section 5: resilience is applied in composition; "checked on every call" gains its one exception (D25); migrations are written so the release before still runs against the new schema. Section 6: absent adapters, build exclusion, the two-lock rule, the clearance refusals. Health: what the public endpoint may say, and that it answers 503 when not ready. |
| `docs/18_WORKFLOWS_AND_STATE_MACHINES.md` | New sections 16 and 17 (section 4.4). |
| `docs/decisions/0019-microsoft-365-integration.md` | Status "Accepted in part (0028)"; the "Questions for the owner" section replaced by the four answers of D18. |
| `docs/handoff/README.md` | Sections 1, 6 (the new gates) and 8 (the owner-only list). |
| `README.md`, `packages/adapters/README.md`, `apps/web/README.md` | Each describes all adapters as mocks chosen in code, or sign-in as a picker only. Each gains the two sentences that are now true: implementations are chosen from the registry, and sign-in is Microsoft's where the installation says so. |
| `apps/site/src/content/site.ts` | One sentence ("Not part of the prototype: single sign-on with multi-factor authentication, private networking ...") is no longer true as written. It becomes: sign-on with a work account and the private network are built and wait on the firm's own environment to be switched on; multi-factor rules, managed keys and security monitoring are the firm's to apply. No vendor is named, as its copy guard requires. |
| `.github/CODEOWNERS`, `.github/dependabot.yml` | The `/ops/runbooks/` and `/infra/` lines and the docker entry become true instead of being removed (D23). One line added: `config/data_clearance.json` to the security owners (D24). |
| `.prettierignore` | `infra/snapshots` and the pinned schema files (section 4.13, 4.14). |
| New, generated | `docs/19_INSTALL_GUIDE.md`, `docs/20_CONNECTION_GUIDE.md`; both added to `scripts/bundle-guide.sh`. `docs/connector/portfolio-beach.swagger.json`. |

### 4.2 Data model and migration

**Migration `0028_connection_check.sql`.** One new table and four seeded rows. No existing table, policy or role is altered. No table the accounting import or export depends on (`core.investment`, `core.portfolio_company`, `mon.quarterly_performance`, `mon.valuation`, `stg.intake_file`, `stg.intake_row`) is touched.

```sql
create table ops.connection_check (
  id uuid primary key default gen_random_uuid(),
  connection_key text not null check (connection_key ~ '^[a-z][a-z0-9_]{1,40}$'),
  implementation text not null check (implementation ~ '^[a-z][a-z0-9_]{1,40}$'),
  outcome text not null check (outcome in ('passed', 'failed', 'skipped')),
  reason text not null check (reason in ('ok', 'timeout', 'refused', 'not_found', 'unreachable',
    'misconfigured', 'switched_off', 'not_connected', 'error')),
  latency_ms integer check (latency_ms is null or latency_ms between 0 and 600000),
  trigger text not null check (trigger in ('manual', 'scheduled', 'startup', 'canary')),
  requested_by uuid references core.app_user (id),
  request_id text check (request_id is null or length(request_id) <= 80),
  newest_item_at timestamptz,
  checked_at timestamptz not null,
  check ((outcome = 'passed') = (reason = 'ok')),
  check ((outcome = 'skipped') = (reason in ('switched_off', 'not_connected'))),
  check ((trigger = 'manual') = (requested_by is not null))
);
create index connection_check_latest on ops.connection_check (connection_key, checked_at desc);

grant select, insert on ops.connection_check to pb_app;
alter table ops.connection_check enable row level security;
alter table ops.connection_check force row level security;

create policy connection_check_read on ops.connection_check for select to pb_app
  using (pb.has_any_role(array['platform_admin', 'auditor', 'service']));
create policy connection_check_insert_service on ops.connection_check for insert to pb_app
  with check (pb.has_role('service') and trigger <> 'manual');
create policy connection_check_insert_manual on ops.connection_check for insert to pb_app
  with check (pb.has_role('platform_admin') and trigger = 'manual'
    and requested_by = pb.current_user_id());

insert into ops.feature_flag (key, enabled, description) values
  ('adapter.identity', true, 'Sign-in'),
  ('adapter.benchmarks', true, 'Benchmark index source'),
  ('adapter.ai', true, 'AI model endpoint'),
  ('adapter.teams', false, 'Portfolio Beach inside Teams');
```

- **`checked_at` has no default.** The API writes it from its injected clock (D9), so a test or a recording on a fixed clock stamps and ages its checks on the same clock.
- **`newest_item_at`** is filled only by a folder's reach check: the modified time of the newest file under the root. It is a time, never a name.
- **Classification** (`packages/db/src/classification.ts`): `'ops.connection_check': { default: 'internal', retention: 'operational_2y' }`. Every column is internal: there is no free text, no address, no path and no business content in the table by construction.
- **Row-level security:** as written above. There is no update policy, no delete policy, and no update or delete grant to `pb_app`: the table is append-only, like `audit.event`.
- **History:** none. Nothing is ever updated, so the table is its own history. It has no `row_version` and no standard-columns trigger.
- **Typed schema:** the table is added to `packages/db/src/schema/ops.ts`, which the drift test compares with the migrations.
- **Retention:** rows are kept; nothing in this build deletes them (deleting data is an ask-before item). At one check per connection every fifteen minutes the table grows by about half a million small rows a year. The retention job the classification implies is not built anywhere yet and will cover it.
- **Seeded switch rows:** the four above. The eleven existing rows are not changed; four are added. The switch's description is its name only; what stops when it is off is the registry's `whenOff` line. The count pinned in the matrix (`'ops.feature_flag': row(11, ...)` at `packages/db/src/rls/matrix.ts` line 86) becomes 15 for every actor, or the number that is true when S7 runs if another migration has added a flag first; S7 states the count it found.
- **Fixture and matrix** (`packages/db/src/rls/fixture.ts`, `matrix.ts`): the fixture gains two check rows (one `scheduled`, one `manual` by the platform admin). `READ_MATRIX` for `ops.connection_check` is 2 for the platform admin, the auditor and the service actor and 0 for the other six actors. Named rows: "record a manual connection check as yourself" allowed `platform_admin`; "record a scheduled connection check" allowed `service`; "record a manual check in another person's name", "record a manual check as the service actor", "change a connection check" and "delete a connection check" allowed nobody. The existing row "flip a feature flag" is unchanged.

**`core.app_user`** gains rows at first sign-in (D12) and no column, no policy and no grant. `external_id` is the token's object id; `display_name` is the `name` claim; `email` is the lower-cased `email` claim, or `preferred_username` when it has the shape of an address. A token with neither is refused (`account-incomplete`). The fixture and the matrix gain the named rows "switch a person off" and "switch a person on", allowed `platform_admin` (which the existing write policy already admits), and "switch a person off as an auditor", allowed nobody.

### 4.3 Calculation rules

None. No function is added to `docs/08`, no golden fixture and no Python cross-check. The one neighbouring rule is rule 10: a connection that is off, absent or failing leaves its inputs missing. No page and no service may fall back to a stand-in, to the last good answer or to another period. S21 proves it where a caller exists: with `adapter.lookthrough` off, starting a look-through intake answers 409 `kill-switch`, stages nothing, and leaves every stored row as it was. The benchmark and mail slots have no caller today; for those the guard's own test and a source scan (no service reads either slot outside the guarded set) are the proof.

### 4.4 Workflows (`docs/18` sections 16 and 17)

**Section 16, the connection switch.** `connectionSwitchMachine` in `packages/workflows/src/machines.ts`, registered in `MACHINES`: `name: 'connection_switch'`, `states: ['On', 'Off']`, `commands: ['switchOff', 'switchOn', 'closeSignIn', 'reopenSignIn']`, `initial: 'Off'`, `terminal: []`. A switch row is born by migration in whichever state the migration gives it; no code path creates one through the machine. The record given to `attempt` carries `isSignIn` and `operator`; the reason is the context's (`ctx.reason`, read by the existing `requireReason`).

| Command | From | To | Who | Conditions | Level (`docs/15`) |
|---|---|---|---|---|---|
| `switchOff` | On | Off | `platform_admin`, `service` | reason of 3 to 500 characters | L2 |
| `switchOn` | Off | On | `platform_admin` | reason | L3, a person |
| `closeSignIn` | On | Off | `service` | reason; the connection is sign-in; `operator` named | L3, a person at the command line |
| `reopenSignIn` | Off | On | `service` | reason; the connection is sign-in; `operator` named | L3, a person at the command line |

**`forbiddenPairs` lists exactly four pairs,** each with a rejection test: (On, `switchOn`), (On, `reopenSignIn`), (Off, `switchOff`), (Off, `closeSignIn`). **Refused by role or condition,** each with a rejection test and the code the workflow layer already gives it (`WORKFLOW_REFUSALS` in `packages/contracts/src/simulated.ts`): `switchOn` by `service`, so an agent or a job can never switch a connection on, and any command by any other role (403 `forbidden`); a same-state command (409 `workflow-transition`); no reason, a sign-in command on any other connection, or a sign-in command with no operator (422 `workflow-precondition`).

**Where it is applied.** One function, `setConnectionSwitch` in `apps/api/src/connections/switch.ts`, called by `FlagsController` when the key in `PATCH /api/v1/flags/{key}` is a registry switch, and by the runbooks. Before the machine it answers 409 `critical-connection` to `switchOff` or `switchOn` on a critical connection (sign-in is the only one): a platform admin who closed sign-in from the page could not sign in to reopen it. Any key that is not a registry switch behaves exactly as today. One audit event is written, the existing `feature_flag.set` on `ops.feature_flag`, with the old value, the new value and three added fields: the reason, the connection key and, for the sign-in commands, the operator. The flag cache (5 seconds) is cleared on the replica that made the change, and the confirm dialog says the change reaches every part of the service within a few seconds.

**What "Off" does to sign-in.** The identity middleware turns the guard's refusal on the sign-in connection into 503 `sign-in-closed` for every request that needs a signed-in person (any other connection's refusal is 409 `kill-switch`). The two health endpoints, `GET /api/v1/auth/config` and `POST /api/v1/auth/sign-out` keep answering. Nothing is deleted and no session data is kept server side, so reopening restores everything.

**Section 17, a person's access.** `personAccessMachine`, registered in `MACHINES`: `name: 'person_access'`, `states: ['Active', 'Inactive']`, `commands: ['switchPersonOff', 'switchPersonOn']`, `initial: 'Active'`, `terminal: []`. The state is `core.app_user.is_active`.

| Command | From | To | Who | Conditions |
|---|---|---|---|---|
| `switchPersonOff` | Active | Inactive | `platform_admin` | reason of 3 to 500 characters; the person is not the caller; the person is not the system actor |
| `switchPersonOn` | Inactive | Active | `platform_admin` | reason |

`forbiddenPairs` lists exactly two pairs, (Active, `switchPersonOn`) and (Inactive, `switchPersonOff`). Rejection tests: each pair; any other role, the auditor included; switching off yourself; switching off the system actor; no reason. One audit event, `app_user.access_changed`, with the old value, the new value and the reason. Switching a person off takes effect at their next request, because the row is read on every request.

### 4.5 Contracts and API routes

**`packages/contracts/src/connections.ts`** (new): `connectionsConfig` (the registry), `connectionKey`, `clearanceGate` (`G0` to `G4`), `connectionState` (`not_built | not_connected | off | unchecked | failing | stand_in | connected`), `checkOutcome`, `checkReason`, `checkTrigger`, `checkMode` (`local | reach`), `connectionCheck`, `connectionSummary`, `connectionDetail`, `connectionList`, `connectionTestResult`, `setupStatus`, `authConfig`, and the pure functions `connectionState(facts)` (the facts include `now` and `staleAfterMinutes`), `selectImplementation(entry, chosen)` and `connectionSettingName(key)`.

**`packages/contracts/src/clearance.ts`** (new): `dataClearance`, the strict contract of `config/data_clearance.json` (today's keys, plus `installations`: a map from an installation's name to a record with `syntheticOnly`, the six gates and `approvals`), and the pure functions `clearanceFor(file, installation)` and `gateOpen(record, gate)`.

**`packages/contracts/src/connection-routes.ts`** (new): one table from each route that stands for a call through a connection (opening or uploading a document, starting an extraction, starting each intake) to that connection's key. The API's tests and the preview both read it (section 4.8).

The registry entry, in outline:

```json
{
  "key": "documents",
  "name": "Document store",
  "purpose": "Where received documents are kept and read from.",
  "group": "files",
  "slot": "documents",
  "killSwitch": "adapter.documents",
  "critical": false,
  "gate": "G3",
  "check": { "sendsContent": false },
  "whenOff": "No document can be opened, uploaded or read for extraction.",
  "default": "stand_in",
  "resilience": { "timeoutMs": 8000, "retries": 2, "breakerFailures": 5, "breakerResetMs": 30000 },
  "implementations": [
    { "id": "stand_in", "kind": "mock", "built": true, "label": "Stand-in on made-up files",
      "sourceSystem": "local_folder", "settings": [], "auth": "none", "hosts": [], "permissions": [] },
    { "id": "mounted_folder", "kind": "real", "built": true, "label": "Mounted file share",
      "sourceSystem": "file_share",
      "settings": [{ "env": "PB_DOCUMENT_ROOT", "words": "Folder of the file share", "secret": false }],
      "auth": "managed_identity", "hosts": [], "permissions": [] },
    { "id": "sharepoint_site", "kind": "real", "built": false, "label": "A SharePoint site",
      "notBuiltReason": "Needs a tenant to build and test against.",
      "hosts": ["graph.microsoft.com"],
      "permissions": [{ "api": "Microsoft Graph", "name": "Sites.Selected", "type": "delegated",
        "sentence": "Read and write files in the one site IT names, and no other.",
        "adminConsent": false, "why": "Documents kept where the team already keeps them.",
        "ifRefused": "Documents stay on the file share." }] },
    { "id": "none", "kind": "absent", "built": true, "label": "Nothing connected",
      "settings": [], "auth": "none", "hosts": [], "permissions": [] }
  ],
  "licence": null,
  "delivery": {
    "from": "People upload in the product. The document collection service places its exports here.",
    "signsInAs": "An identity IT gives that service, with write access to this share only.",
    "networkPath": "The share's private endpoint, from the firm's network."
  },
  "connectSteps": [
    { "who": "it_admin", "text": "Create the share and mount it for the service (the install does this)." },
    { "who": "it_admin", "text": "Give the document collection service its own identity on the share." },
    { "who": "platform_admin", "text": "Open Connections, test Document store, then switch it on." }
  ],
  "runbooks": ["connection-check", "connection-switch-off"]
}
```

Two of those values are vendor facts and are re-read from the current Microsoft page in the slice that writes the entry: whether administrator consent is asked for the delegated `Sites.Selected` permission (the practice notes' table says not), and who can make the separate grant of the one site to the app, which is the real hurdle and becomes a connect step of that implementation naming who can do it.

**The sixteen entries.** With a slot (nine): `sign_in` (identity; critical; gate G0; `mock_picker`, `entra`), `documents`, `accounting`, `weekly_drop`, `ops_drop`, `look_through` (each gate G3; `stand_in`, `mounted_folder`, `none`; each with a `delivery` block), `mail_calendar` (mail; gate G4; `stand_in`, `graph_delegated` not built with `Mail.ReadBasic` and `Calendars.ReadBasic` and the D28 sentence, `none`), `ai_model` (ai; gate G3; `stand_in`, `azure_hosted` not built, `none`; its check is marked as sending content), `benchmarks` (gate G0; `stand_in`, `provider` not built, `none`). Without a slot (seven): `teams_app` (gate G0; built in S42; switch `adapter.teams`; licence line "Not confirmed. Ask the firm's Teams administrator."), and six that read "Not built yet": `document_collection` (gate G3; its reason says that nothing in Portfolio Beach connects to it, that its exports arrive in the Document store, and that the Document store's page shows the newest file; the entry carries the delivery facts), `power_platform` and `copilot_studio` (gate G3; each names its licence and points to the connector document of D29, which is what the firm imports), `teams_messages` (gate G2; `TeamsActivity.Send`), `power_bi` (gate G3) and `task_tool` (gate G2; its permission line reads "depends on the task product the firm uses"). A `jobs` entry joins when PL-31 lands (D23). Each not-built entry carries its permissions, its licence line and its reason, because that is what IT reads first, and has no kill switch until something is built for it. The clock is not a connection.

**`packages/contracts/src/routes-connections.ts`** and **`routes-users.ts`** (new, added to the route table and the parity test; the OpenAPI document is regenerated in each slice that adds a route). Eight routes are new; today's count of 104 becomes 112 if nothing else lands between.

| Route | Who | Answer | Errors |
|---|---|---|---|
| `GET /api/v1/connections` | `platform_admin`, `auditor` | `connectionList`: `asOf`, a count per state and one `connectionSummary` per entry (key, name, group, state, implementation label, switch on or off, latest check) | 403 |
| `GET /api/v1/connections/{key}` | `platform_admin`, `auditor` | `connectionDetail`: `asOf`, the summary plus purpose, what stops when off, each setting as words with "set" or "not set" (never a value), permissions, licence, delivery, steps, the gate and whether it is open, and the latest checks (`settings.historyShown`) | 403; 404 `not-found` |
| `POST /api/v1/connections/{key}/test` | `platform_admin` | `connectionTestResult`: the check just recorded | 400 on any body field; 403; 404; 409 `not-built`; 409 `not-connected`; 409 `kill-switch` (off, and its check sends content); 429 `too-many-tests` with `Retry-After` |
| `GET /api/v1/setup` | `platform_admin`, `auditor` | `setupStatus`: `asOf` and only what the list does not carry: database, schema, keys, and the data clearance of this installation | 403 |
| `GET /api/v1/auth/config` | public | `authConfig`: `{ kind: 'mock', syntheticOnly }` or `{ kind: 'entra', clientId, authority, scope, syntheticOnly }` | none |
| `POST /api/v1/auth/sign-out` | public | 204, no body, `Clear-Site-Data: "cache", "storage"` | 400 on any body field; 403 when `Sec-Fetch-Site` says another site |
| `GET /api/v1/users` | `platform_admin`, `auditor` | `userList`: `asOf`, the people (id, name, address, on or off, when first seen, row version) and the sign-ins refused in the last `refusedShownDays` (when, reason, name) | 403 |
| `PATCH /api/v1/users/{id}` | `platform_admin` | the person, after `{ active, reason, rowVersion }` | 403; 404; 409 `workflow-transition`; 422 `workflow-precondition`; the existing stale-version answer |

- **`GET /api/v1/auth/config` lands in S9** answering the stand-in kind, so the sign-in page can depend on it from then on; S15 adds the `entra` answer.
- **Test connection** takes nothing from the browser but the key: its body is the empty object and any other field is a 400. It calls the implementation's own `healthCheck('reach')` with `settings.probeTimeoutMs`. It works while the switch is off only when the entry says its check sends no content (D25); that is the one stated exception to "checked on every call" and it is written into `docs/17` section 5. It records one `manual` row in the caller's own transaction and one audit event `connection.tested`. One test per connection per `settings.testCooldownSeconds`, measured on the server's clock against the latest manual row.
- **The switch** stays on `PATCH /api/v1/flags/{key}` (D10). Errors for a connection switch: 403 `forbidden`, 409 `workflow-transition`, 422 `workflow-precondition` (the three `WORKFLOW_REFUSALS` already assigns), and 409 `critical-connection`, answered before the machine.
- **Adapter failures become plain problems.** `ProblemError` gains optional headers, and `ProblemFilter` in `apps/api/src/common/problem.ts` maps `AdapterError`: `kill_switch` to 409 `kill-switch`; `not_connected` to 409 `not-connected`; `timeout`, `circuit_open` and `exhausted` to 503 `connection-unavailable` with `Retry-After`; `not_idempotent` stays a 500 (a programming error). The `detail` is written by the API in words from the registry name, for example "The Document store connection is switched off." Today an adapter failure is an unexplained 500.
- **New codes for the table in `docs/17` section 3:** `critical-connection`, `kill-switch`, `not-connected`, `connection-unavailable`, `not-built`, `too-many-tests`, `sign-in-closed`, and the sign-in refusals below.
- **Readiness.** `GET /health/ready` keeps its body (`healthReady`) and reports only `database`, `schema` and the critical connection (sign-in), each as `ok` or not with the name of the check and no detail text. It answers **200 when all three are ok and 503 with the same body otherwise**, so the platform's probe, which reads only the status, can tell (today it answers 200 always). The route's contract and the recorded output gain the 503. It uses the local kind of check only (D25), so nothing outside the process can make the service unready. `healthOf` runs its checks in parallel, each with its own timeout, and skips connections that are off or absent. Everything else moves behind the signed-in routes above.
- **`healthCheck(mode)`** replaces `healthCheck()` on every adapter. `HealthStatus` gains a `reason` from the closed list and, for folders, `newestItemAt`. The free `detail` text is never stored and never sent to a browser: it can hold a path.
- **Rows written at start.** After the start refusals pass and only when the schema check passes, the API records one `startup` row per connection from the local check. A database that is behind gets no row and no crash.
- **Sign-in refusals.** `identity.middleware.ts` has no catch around `authenticate` today; it gains one. A token that fails any check answers 401 `token-invalid`, with two exceptions that the browser acts on: 401 `token-expired` (it fetches a fresh one) and 401 `token-too-large` (a credential longer than `sign_in.options.maxCredentialChars`). The precise failure (wrong issuer, audience, tenant, algorithm, key) goes to the log event only, never to the caller. A valid token that is refused answers 403 with one of `no-role`, `account-inactive`, `account-incomplete`, `account-conflict`, and is audited as `signin.refused` with the object id and the name, at most once per person per reason per day. A token that is not valid writes nothing: a stranger cannot fill a table.

### 4.6 Composition, adapters and the start refusals

- **`packages/adapters/src/types.ts`:** `AdapterInfo.kind` becomes `'mock' | 'real' | 'absent'`. `AdapterError` gains the code `not_connected`. `Adapter.healthCheck` takes the mode.
- **`packages/adapters/src/slots.ts`** (new): for each slot, the names of its interface's methods, each marked read or write. A type-level test fails if a list and its interface differ by one name.
- **`packages/adapters/src/absent.ts`** (new): one absent implementation per slot interface except identity, built from the slot lists by one helper so no method can be forgotten.
- **`packages/adapters/src/folders/`** (new): the folder code moved out of the mock entry point and parameterised by name and kind. The mock classes keep their names (`documents.local_folder` and so on) and behaviour; the real ones are `documents.mounted_folder`, `accounting.mounted_folder`, `drop.mounted_folder.weekly`, `drop.mounted_folder.ops_drop`, `lookthrough.mounted_folder`. A real one refuses to be built with no root, a relative root, a root that does not exist, or a root with a `.synthetic` segment; it never creates a folder. Its local check confirms the root exists. Its reach check lists the root, asks the file system whether it may write there without creating anything, and notes the newest file's time. **No check writes a file,** and the check of the accounting upload folder does nothing beyond listing.
- **`packages/adapters/src/guarded.ts`** (new): `guard(adapter, { switchKey, reader, resilience, methods })` returns the same interface with every listed method run through `withResilience`. `info` and `healthCheck` pass straight through. Reads are retried; writes are not.
- **`packages/adapters/src/connections.ts`** (new): `buildAdapters(registry, chosen, factories, reader)` returns the guarded `AdapterSet` and the raw one. `adaptersOf` is derived from the set, not listed by hand. `assertProductionSafe` keeps its signature and its error.
- **`apps/api/src/connections/factories.ts`** and **`factories.mock.ts`** (new): the real and absent factories, and the one door to the stand-ins (D5). `AuthController` no longer casts the identity adapter to the mock class (`auth.controller.ts` line 32 today): it takes the made-up people from a `MOCK_USERS` provider that `factories.mock.ts` fills and that is empty otherwise.
- **`apps/api/src/composition.ts`:** no static import from the mock entry point. The hand-built block (about lines 255 to 278) becomes one call to `buildAdapters`. `RuntimeOverrides.adapters` still overrides a slot in tests, and an override is wrapped by the guard like anything else. `Runtime` gains `raw`, the unwrapped set, for tests that reach into a stand-in (for example `extraction.test.ts` line 65).

**Start is refused, with every offender named in words.** The order is fixed and tested. Production refusals come first and are raised as the existing `ProductionGuardError`; the rest are raised as a new `StartRefusedError`. Each lists every offender, not the first.

| When | Refused if | Built in |
|---|---|---|
| Production | any selected implementation is a mock | S5 |
| Production | `PB_MOCK_IDENTITY` is not `false` | as today |
| Production | the field key is unset | as today |
| Anywhere | a `PB_CONNECTION_<KEY>` names an implementation that does not exist or is not built | S5 |
| Anywhere | sign-in is selected as `none` | S5 |
| Anywhere | `PB_MOCK_IDENTITY` and the sign-in selection disagree (D4) | S5 |
| Anywhere | a selected implementation lacks a setting it requires | S5 |
| Anywhere | a real implementation is selected while gate G0 is false for this installation | S6 |
| Anywhere | a real implementation's own gate is false and the installation is not marked synthetic only | S6 |
| Anywhere | a real data connection (any real implementation other than sign-in and the Teams app) is selected while sign-in is a stand-in | S6 |
| Anywhere but test mode | a real implementation is selected with the prototype's field key | S6 |
| Anywhere | a registry switch has no row after migration | S7 |
| Anywhere | `agentModels` and `PB_CONNECTION_AI_MODEL` disagree (D23) | S20 |
| Anywhere but test mode | a real implementation is selected on the in-process database | S34 |

The image and the app template both set production mode, and a structural test of each proves it, so a real installation cannot be started in a mode where the first three lines do not apply.

### 4.7 Pages

All under Admin unless said. The existing Integration health page becomes the Connections page: one page, not two. Route `/admin/connections`; `/admin/health` redirects to it. The tab label in `ADMIN_TABS` and the platform admin's work line in `config/role_focus.json` become "Connections" with the line "What each connection is doing and what it needs". Readers: platform admin and auditor; an auditor sees everything and can change nothing. For every other role the tab is left out of `ADMIN_TABS` (a tested filter), and the address itself shows the existing shared unavailable state, which reads "Connections: not visible to your role". No page ever accepts, stores or shows a secret, an address or a setting's value.

**Connections (`/admin/connections`).** Title "Connections". Under it: "Every system Portfolio Beach reads from or writes to, the state it is in, and what it needs."

*Setup card* (title "Setup"), one line each, with a state mark and these words:

| Line | When fine | When not |
|---|---|---|
| Database | "Answering." | "Not answering." or "Behind the installed version. Run the database update." |
| Sign-in | "Microsoft work accounts." | "A stand-in list of made-up people. Not for real work." |
| Keys | "The key that protects bank details is set." | "The key that protects bank details is the test key. Not for real work." |
| Stand-ins | "No connection uses made-up data." | "3 connections use made-up data." (the number) |
| Data | "Real data has been cleared for: " and the open gates in words | "Synthetic data only. No real data has been cleared for this installation." |
| Checks | "Every connection was checked at " and the time | "2 connections have not been checked." |

Database, Keys and Data come from `GET /api/v1/setup`; Sign-in, Stand-ins and Checks are worked out by the page from the list it already has. The Data line never claims a gate the clearance file does not open, and shows the go-live sign-off (G5) as its own words: "Go-live has been signed off." or "Go-live has not been signed off."

*The list*, grouped "Microsoft", "Files", "Data and AI", each row: name, state, what is in use, last check ("Passed 4 minutes ago", "Failed 4 minutes ago: no answer in time", "Never checked"), and for a folder "Newest file: 2 days ago". Every elapsed time is measured against the answer's `asOf`. State words: "Connected", "Stand-in", "Off", "Failing", "Not checked", "Not connected", "Not built yet". State is shown as a word with the existing status mark; colour is never the only signal. A filter by state sits above the list.

*States of the page.* Loading: the existing skeleton rows. Error: "Connections could not be loaded." with "Try again". Empty is not possible (the registry is never empty; if the filter leaves nothing: "No connection is in this state."). A local run has no scheduler, so its checks are the ones made at start and by hand; after `staleAfterMinutes` its rows truthfully read "Not checked" until someone tests.

**One connection (`/admin/connections/$key`).** Breadcrumb "Connections". Sections, in order:

1. Heading: the name, the state, the purpose line.
2. "In use": the implementation's label.
3. "Switch": "On" or "Off", with when and by whom it last changed. For a platform admin a button, "Switch off" or "Switch on". For sign-in, in place of the button: "Sign-in is closed and reopened from the command line by whoever runs this installation, so that nobody can lock themselves out from this page."
4. "Test": the button "Test connection" (platform admin only), and the result in a live region: "Passed in 180 ms." or "Failed: " and the reason in words. While the cooldown runs: "Tested a moment ago. Try again in 20 seconds." Where the switch is off and the entry's check sends content: "Switch it on to test it. Testing sends a short request to the other system."
5. "Last checks": a table of When, Result, Started (By hand, On schedule, At start, Routine check from outside) and Time taken. Empty: "No checks yet. Test the connection to make the first one."
6. "What it needs": each permission as a plain sentence first ("Read and write files in the one site IT names, and no other."), with beneath it, smaller, "Microsoft's name for this: " and the name, which is the term IT must search for (the one recorded exception in `docs/06` section 6). Then Kind ("Delegated: acts as the signed-in person" or "Application: acts on its own"), Who agrees ("Each person" or "An administrator, once"), Why, and If refused. Then "Licence": the line, "None beyond Microsoft 365.", or "Not confirmed. Ask the firm's Teams administrator." Then "Data": the kind of data it carries and whether this installation has been cleared for it. Then "Settings": each in words with "Set" or "Not set". Empty permissions: "No permission is needed."
7. For a connection that receives files, "How files arrive": who puts them there, how that system signs in, and by which path, from the entry's `delivery` block.
8. "How to connect": numbered steps, each prefixed by who does it ("IT administrator", "Platform admin", "Teams administrator", "Owner").
9. For a connection that is not built: sections 3 to 5 are replaced by "Not built yet." and the reason, and sections 6 to 8 still show, headed "What it will need".

*The reasons in words.* `timeout`: "no answer in time". `refused`: "refused, the sign-in or permission it needs was not accepted". `not_found`: "the folder or address was not found". `unreachable`: "could not be reached". `misconfigured`: "a setting is missing or wrong". `error`: "failed for a reason that was not recognised; the time is in the log". `switched_off`: "skipped, it is switched off". `not_connected`: "skipped, nothing is connected".

*The two dialogs* (the reason field and its rules are the component lifted out of `AdminFlags.tsx`, so there is one). Off: title "Switch off " and the name; body: the `whenOff` line, then "Nothing is deleted. A platform admin can switch it back on. The change reaches every part of the service within a few seconds."; field "Reason" (3 to 500 characters); buttons "Switch off" and "Cancel". On: title "Switch on " and the name; body: "Last check: passed 2 minutes ago." or "Last check failed 2 minutes ago: no answer in time. Test it first." or "It has never been checked. Test it first."; the same field; buttons "Switch on" and "Cancel". A refusal from the API is shown in the dialog in its own words and the dialog stays open.

**Flags page.** The switches of connections stay listed, read-only, each with its state and a link, "Change on Connections". The sign-in row shows its state and the command-line sentence instead of a link. One line above the table: "The switches for connections are changed on the Connections page, beside the last check of each." The page's result line and its `switchWords` helper keep working for the flags that remain switchable here. There is one place to switch a connection, so there is one confirm dialog that can show the last check.

**Access and walls (`/admin/access`).** A new section, "People", for the platform admin and the auditor. A table: Name, Address, Access ("On" or "Off"), First signed in, and for a platform admin a button "Switch off" or "Switch on" that opens the same reason dialog (title "Switch off " and the name; body "They will not be able to use Portfolio Beach from their next click. Their roles in Microsoft are not changed."). Under the table: "Roles are given in Microsoft, where IT assigns access. This list shows who has signed in." Then "Refused sign-ins, last 30 days": When, Name, Why, with the reasons in words: "No role has been given to this account." (no role); "This account is switched off here." (inactive); "The account has no name or address that Portfolio Beach can use." (incomplete); "Another person here already has this address." (conflict). Empty: "No sign-in has been refused."

**Clients (`/reporting/clients`).** Under Microsoft sign-in only, each client shows one more line for the roles that manage clients: "Access role for IT: " and the role name. It is what IT must add so that people can be entitled to this client (D26), and it is the second recorded exception in `docs/06` section 6.

**Pages that depend on a connection.** One shared notice, `ConnectionNotice`, shown on the pages that start a document read, an upload, an intake or an extraction, wherever the action answers `kill-switch`, `not-connected` or `connection-unavailable`: the API's own sentence, then "A platform admin can see why under Admin, Connections." Figures that depended on the connection show the missing-value mark of `docs/06`.

**Every page, in an installation marked synthetic only.** One quiet line in the shell: "Synthetic data only. Nothing here is real." It comes from `authConfig.syntheticOnly`, so it also shows on the sign-in page.

**Sign-in page.** It asks `GET /api/v1/auth/config`. Kind `mock`: the picker as today, with its foot changed to "Where Portfolio Beach is installed for real work, people sign in with their Microsoft work account in place of this list." Kind `entra`: the product mark, one button "Sign in with Microsoft", and under it "Uses your work account. Portfolio Beach never sees your password." After a refusal: "Your account has no access to Portfolio Beach. Ask whoever runs it to add you." (no role); "Your account is switched off here. Ask a platform admin." (inactive); "Your account has no name or address that Portfolio Beach can use. A platform admin can see this under Admin, Access and walls." (incomplete); "Your account could not be matched. A platform admin can see this under Admin, Access and walls." (conflict); "Sign-in is closed for the moment. Try again later." (closed). Signing out calls the sign-out route, then returns to this page.

**The copy guards.** `apps/web/src/test/copy-patterns.ts` does not catch a dotted permission name today. It gains that pattern, with the one component that shows "Microsoft's name for this" as its only exception, and the two guards (`lib/copy-guard.test.ts`, `pages/rendered-copy.test.tsx`) run over every new page.

**Phone width (390).** The lists become stacked cards (name, state, last check) with no sideways scroll. The detail tables use the existing pattern that turns short tables into labelled lists. Dialogs are full width. The filter wraps under the title. The accessibility run covers the two new routes and the People section at 390 and 1280, signed in as the platform admin and again as the auditor. `/admin/health` leaves the list of admin pages in `e2e/a11y.spec.ts` (it is scanned today as an operations person, who will no longer see it), and the `HealthPage` cases of `Admin.test.tsx` and `rendered-copy.test.tsx` are replaced by cases for the new page.

### 4.8 Static preview

- Recorded reads added to `apps/web/scripts/preview-plan.mjs`: `/api/v1/connections`, one `/api/v1/connections/{key}` per registry entry, `/api/v1/setup`, `/api/v1/users`, and `/api/v1/auth/config` in `PUBLIC_PATHS` (it answers `mock` and synthetic only).
- **The preview's clock for these pages is the recorded `asOf`,** never the browser's (`preview/state.ts` reads the browser clock for other things today). A test renders the recorded list with the browser clock set a year ahead and still reads "Stand-in" and the recorded elapsed times.
- Simulated writes in `apps/web/src/preview/routes/connections.ts` through `defineSimRoute`: `POST .../test` appends a passed check stamped with the recorded `asOf` and a fixed time taken, and calls `recordActivity`. The cooldown is the API's alone and is not simulated; its sentence is tested from a fixture. The existing simulated flags route applies `connectionSwitchMachine` for connection switches, and a simulated `PATCH /api/v1/users/{id}` applies `personAccessMachine`, so the preview refuses exactly what the API refuses. State is worked out by the same `connectionState` function.
- **A switch that is off stops things in the preview too.** Every simulated route listed in `connection-routes.ts` first asks `flagEnabled` for its connection's switch and answers the same 409 `kill-switch` with the same sentence. One test walks the table against the API (switch off, call, 409) and one against the preview, so the two cannot drift. Recorded reads stay as recorded; the notice appears on actions.
- In the preview every connection is a stand-in, not connected or not built, and the shell and the Setup card say "Synthetic data only." Nothing in the preview can suggest a real system is attached.
- The Microsoft sign-in code and the Teams code are never in the preview bundle, and the preview build leaves out the web manifest, its link and the icons (D19). Build tests fail if either library appears in the bundle or if `publish.json` names a manifest or an icon.

### 4.9 Synthetic data, and the pinned outputs that move

No business row is added and the dataset hashes in `tools/synthetic` do not move. These pinned outputs do move and are updated in the slice that moves them: the seeded flag list (eleven rows become fifteen) in the migration tests, the recording of `GET /api/v1/flags`, `Admin.test.tsx` and the flags page tests; the recordings of `/health/ready` (fewer lines, and the 503 case) and the new reads; the route count and the generated OpenAPI file (eight new routes, each counted in its own slice); the role focus config test and the accessibility spec (the route's new name and readers); the preview probe's counts; the RLS matrix counts; the classification count; `composition.test.ts` and `guards.test.ts` (names and kinds of the default set, pinned).

### 4.10 Configuration

Nothing below has a default in code. A missing key stops the start with the key named.

- `config/connections.json` > `settings`: `probeTimeoutMs`, `checkEveryMinutes` (15), `staleAfterMinutes` (45: a check older than this no longer counts; a test proves it is three times `checkEveryMinutes`, and a structural test proves the scheduled job's timetable in the template is the same number), `testCooldownSeconds`, `historyShown`, `defaultResilience`, `switchOffLimit` (how many times the switch-off runbook may run in an hour: 3).
- Per entry: `default`, `critical`, `killSwitch`, `gate`, `check`, `resilience`, `whenOff`, `delivery`, and per implementation `settings`, `hosts`, `permissions`, `label`, `sourceSystem`.
- `sign_in` > `options`: `clockSkewSeconds`, `allowedAlgorithms` (one value, RS256), `keySetCacheMinutes` and `keySetCooldownSeconds` (how long the tenant's signing keys are kept, and how soon an unknown key id may cause a second fetch), `maxCredentialChars` (the longest credential the API will read, with its reason beside it; 4,096 is a constant in `identity.middleware.ts` today), `maxClientRoles` (the most client roles the identity template may declare; the token-size test uses it), `refusedShownDays` (30).
- `teams_app` > `options`: `frameAncestors` (the Microsoft hosts allowed to frame the app; read first from the current Teams page), `manifestVersion`.
- `config/data_clearance.json`: read strictly (D24). In this repository `installations` stays empty and every gate stays false; tests and the image job use a fixture folder through the existing `PB_CONFIG_DIR`.
- Settings of an installation (names only; values live in the values file and the vault): `PB_INSTALLATION`, `PB_CONNECTION_<KEY>`, `PB_ENTRA_TENANT_ID`, `PB_ENTRA_AUDIENCE`, `PB_ENTRA_SCOPE`, `PB_ENTRA_SPA_CLIENT_ID`, `PB_PUBLIC_ORIGIN`, `PB_WEB_ROOT`, `PB_DATABASE_AUTH`, `PB_DATABASE_HOST`, `PB_DATABASE_NAME`, `PB_DATABASE_USER`, `PB_WEEKLY_ROOT`, `PB_OPS_ROOT`, `PB_LOOKTHROUGH_ROOT` (the three drops share `PB_DROP_ROOT` as stand-ins and need a root each when real), and the existing `PB_DOCUMENT_ROOT`, `PB_ACCOUNTING_ROOT`, `PB_DROP_ROOT`, `PB_FIELD_KEY_HEX`, `PB_MOCK_IDENTITY`, `PB_CONFIG_DIR`, `PB_TIME_ZONE` (the team's time zone by its name; without it the installation counts its days by UTC, decision 0041, D47). All are added to the schema in `apps/api/src/config.ts`. There is no `PB_MIGRATE_ON_START` (D17).
- The registry cannot be overridden per installation (D1), so nothing reads `config/local` for it and `config/local/README.md` is not changed.

### 4.11 Security

Each line says where the build meets it and what proves it, or that it is left to IT and printed on the install guide's "not proven here" list.

| Id | How this build meets it |
|---|---|
| SEC-4.1, 4.5 | `EntraIdentityProvider`: issuer, audience, tenant, signature (RS256 only, keys from the tenant's published set, fetched on the first token, cached for `keySetCacheMinutes`, refetched once on an unknown key id and not again within `keySetCooldownSeconds`), expiry, not-before, scope, roles, on every request. Tokens only in session storage. No local accounts in a real installation: the picker cannot be selected there (D4, D5). Proven by the negative tests of S15. |
| SEC-4.2, 4.3, 4.4, 4.7, 4.8 | Enforced by the tenant, not by the product. The identity template sets assignment required and takes one group per role; the install guide's first-run checks have IT confirm Conditional Access, group assignment, elevation and the break-glass account. Said plainly in `docs/05`. Left to IT. |
| SEC-4.6 | Managed identity to the database, the vault and the file shares. No client secret exists: the browser is a public client with PKCE. Structural tests: no password property, no `listKeys`, shared keys off unless the values file chooses the vault-held key for the share mount, and then the test says why. |
| SEC-4.9 (new) | First sign-in creates a row only for a valid token with an application role; a person is identified by object id alone; conflicts are refused. S16. |
| SEC-5.2 | Client entitlements travel as `client.<id>` roles the identity template declares (D26). A drift test: the declared roles are `APP_ROLES` less `service` plus exactly the listed client ids. S33. |
| SEC-6.2 | Encryption at rest is the platform's default in every module. Customer-managed keys for production are left to IT: the vault and the identities they need exist, the key policy is the firm's. Not proven here. |
| SEC-7.1 | Private endpoints and no public network access on the database, storage and the vault: declared in the modules, proven by a structural test on each. |
| SEC-7.2 | Front door with a web application firewall in front of an internal environment: `modules/frontdoor.bicep`, compiled and in the snapshot. The rule set tuning is IT's. |
| SEC-7.3 | The exact outbound hosts come from the registry (each real implementation lists its `hosts`) and are an output of the template; a structural test proves every host of a built real implementation is in it. The firewall that enforces the list is the firm's network: left to IT, with the list in the install guide. |
| SEC-7.4 | Base image pinned by digest and kept current by the docker entry of dependabot; a non-root user; the `image` job starts the container with a read-only file system and one writable temporary folder; the installer deploys by digest. Whether the hosting platform can itself enforce the read-only file system is read first (section 4.13) and, if it cannot, is on the not-proven list. Scanning before deploy is a step of the pipeline template that calls the firm's scanner: left to IT. |
| SEC-7.5 | Everything is a template; the installer deploys the foundation as a deployment stack with deny settings. The policy that blocks portal changes, and drift detection, are the firm's: left to IT. |
| SEC-7.6, 7.7 | Defender and the split of subscriptions are the firm's estate: left to IT. The values file takes the subscription, so the same templates serve each. |
| SEC-8.10 | The feature switches are unchanged; `adapter.ai` adds one off for the endpoint. S21. |
| SEC-10.2 | The content security policy is built from the active connections: Microsoft's sign-in host in `connect-src` and `frame-src` only when sign-in is `entra`; `frame-ancestors` is `'none'` unless `adapter.teams` is on. Tested in each of the four combinations, and proven in a real browser: one journey against the built bundle served by the API (sign in, the positions grid, one dialog) fails on any policy violation. The policy for styles is whichever of a nonce or inline styles that journey proves the built bundle needs, written into this row and into 0028 with the reason. S35. |
| SEC-10.7 | Teams app: nested app authentication, no Graph scope, published centrally. S42. |
| SEC-10.8 (new) | Test connection takes only a key, and no check writes. A property test sends arbitrary extra fields and addresses and proves none reaches an adapter; a test of every folder check proves the folder is byte for byte the same afterwards. S9, S17. |
| SEC-13.1, 13.3 | Not built. D28 fixes that capture, when built, is delegated and signed-in only; application permissions would need their own decision record. |
| SEC-14.1, 14.2 | Zone redundancy and backup retention (point-in-time, long-term, the paired region) are parameters of `modules/postgres.bicep` with production values in the example file; a structural test reads them. The restore drill is IT's: not proven here. |
| SEC-15.1, 15.4 (new) | The registry is the inventory; a parity test fails if `AdapterSet` and the registry differ by one slot; a real connection cannot start before its gate (D24). S20, S6. |
| SEC-16.2, 17.5 | Changes reach an installation only through the pipeline, under federated sign-in in a protected environment with a named approver; the first creation by a named administrator is the recorded exception (D15). A structural test reads the pipeline template: it asks for a federated token, names an environment, holds no stored secret and runs only installer steps. |
| SEC-16.3 | Runbooks for start-check, migrate, keys, check, switch off, close and reopen sign-in, relink a person, verify, and the canary. |
| SEC-16.6 (new) | The serving identity is a member of `pb_app` only. `infra/sql/grant-api-identity.sql`, run by the migrate job, grants that and nothing else; a test reads the script and fails on any other grant. S34. |
| SEC-17.6 | Build exclusion (D5) and the start-up refusal, both tested, the first in the `image` job. S4, S5, S36. |
| SEC-18.2, 18.5 | Agents, when they exist, act only through the runbook registry, where each runbook says whether it can be undone and how often it may run. `connection-switch-off` can be undone only by a person (level 3) and is refused after `switchOffLimit` runs in an hour, with a test. `switchOn` is not available to `service`; the person-only runbooks cannot be run by an agent. S18, S23. |

**Access matrix.** New rows are in section 4.2. No role is added, renamed or given a new power: `platform_admin` already owns flags and already writes `core.app_user`, and `auditor` already reads the admin pages. The person roles declared in the identity template are generated one to one from `APP_ROLES`, less `service`, which is never given to a person.

**Permissions asked of the tenant by what is built:** the product's own scope and the standard sign-in scopes. Nothing else, and nothing from Microsoft Graph. Every Graph permission in the registry belongs to an entry that is not built.

### 4.12 Telemetry, health and runbooks

**Structured events** (no business content, no address, no path, no token): `startup.connections` (key and implementation for each), `startup.refused` (the offenders), `connection.check` (key, implementation, outcome, reason, time taken, trigger), `connection.switch` (key, from, to, role), `connection.call_refused` (key, code; counted, not one line per call), `signin.accepted` (no identity beyond the internal user id), `signin.refused` (the precise reason code), `signin.row_created`, `person.access_changed`. A test scans every event of a full run for anything shaped like a token, an address or a path.

**Health.** `/health/live` unchanged. `/health/ready` as in section 4.5. In Azure the container's liveness and readiness probes are these two.

**Runbooks** (`ops/runbooks`, package `@pb/runbooks`; `pnpm runbook <name> [--dry-run]`; each has a README, typed input, a dry run that changes nothing, and tests with fakes plus one API-side test against the in-process database). The registry holds, for each: name, level, person only, whether it can be undone and by what, and its rate limit.

| Name | Does | Level | Person only | Undone by | Built in |
|---|---|---|---|---|---|
| `start-check` | Reads the settings of this installation and lists what would refuse a start. The installer's `preflight` calls it; there is one such list, not two | L1 | no | changes nothing | S18 |
| `connection-check` | Checks one connection or all with the reach check, recording `scheduled` rows; skips those off or absent | L1 | no | changes nothing | S18 |
| `connection-switch-off` | `switchOff` as the system actor, with a reason; refused after `switchOffLimit` runs in an hour | L2 | no | a platform admin switching it on (L3) | S23 |
| `sign-in-close` | `closeSignIn`, with a reason and the operator's name | L3 | yes | `sign-in-reopen` | S23 |
| `sign-in-reopen` | `reopenSignIn`, with a reason and the operator's name | L3 | yes | `sign-in-close` | S23 |
| `person-relink` | Moves one person's row to a new object id after IT has re-created the account; audited with both ids | L3 | yes | the same runbook with the ids exchanged | S25 |
| `database-migrate` | Applies migrations as the migration identity and grants the serving identity its one membership | L3 | yes | not undone; a migration is reversed by a new one | S34 |
| `secrets-ensure` | Makes each required key in memory and sets it in the vault only where none is set; reports "set" or "already set" by name, never a value | L3 | yes | not undone; it never overwrites | S37 |
| `canary` | The outside-in pass below | L1 | no | changes nothing | S36 |
| `install-verify` | Runs the canary once, then prints the first-run list only a person in the tenant can make | L1 | no | changes nothing | S36 |

- There is deliberately no runbook that switches an ordinary connection on.
- **Who ran it.** A person-only runbook takes the operator's name as typed and records it beside the platform's own identity for the run and the run's id, read from the job's environment. The README says plainly that the typed name is not verified and that the platform's record of who started the job is the proof. In production mode a person-only runbook refuses to run when the platform identity and run id are absent, with a rejection test.
- If `ops/runbooks/credit-fund-labels` exists when S18 starts, it is kept working and entered in the registry; if not, S18 creates the folder and that runbook joins when it lands.

**Canary.** From outside: live, ready, the web shell loads, the manifest parses, the sign-in config names the expected kind, and a call with no token answers 401. Locally and in CI it then signs in as a made-up platform admin and reads the connections list. Against a real installation there is no signed-in step (D22). Each run records one `canary` check row, for sign-in only, as the system actor. In Azure it is a scheduled job every `checkEveryMinutes`, as is `connection-check`.

**The job that checks is the app's twin.** A check made by a job proves nothing about the app unless the job sees what the app sees. A structural test proves the `connection-check` job has the same mounts, the same identity and the same connection settings as the app.

**Alerting.** The monitoring template declares one alert on failed check events and one on the canary, to an address given in the values file (the example file holds `ops@example.com`). Compiled and linted only.

### 4.13 Installation as code

```
infra/
  main.bicep                  subscription scope: resource group, then the modules, by stage
  modules/network.bicep       virtual network, subnets, private DNS, the hook for IT's outbound firewall
  modules/identity.bicep      identities: serving, migration, setup (keys), pipeline (federated)
  modules/monitoring.bicep    log workspace, application insights, the two alerts
  modules/keyvault.bicep      vault, role assignments, no access policy, private endpoint
  modules/postgres.bicep      flexible server, Entra-only sign-in, private access, backups
  modules/storage.bicep       storage account, one file share per folder connection, delivery identities
  modules/registry.bicep      container registry, pull by identity
  modules/environment.bicep   container apps environment (internal), its identity, the share mounts
  modules/jobs.bicep          the manual jobs: secrets, migrate, runbook
  modules/app.bicep           the app and the scheduled jobs: connection-check, canary
  modules/frontdoor.bicep     front door with web application firewall and private link
  identity/main.bicep         the two app registrations (Microsoft Graph Bicep extension)
  identity/app-roles.json     generated from APP_ROLES, stable ids, drift-tested
  identity/known-ids.json     every well-known identifier a template may hold, each with its meaning
  parameters/example.values.bicep         the one file a person edits; placeholders only
  parameters/example.main.bicepparam      binds those values to main.bicep
  parameters/example.identity.bicepparam  binds the same values to the identity template
  sql/grant-api-identity.sql
  pipeline/deploy.workflow.yml    a template; not under .github/workflows
  bicepconfig.json            secret and hard-coded-location rules as errors
  bicep.version.json          the pinned version and its SHA-256
  snapshots/main.snapshot.json
  src/*.test.ts               the structural tests (package @pb/infra)
```

- **Stages.** `main.bicep` takes `stage`: `foundation` (everything that needs no image), `jobs` (adds the manual jobs, and needs the image digest), `app` (adds the app, the scheduled jobs and the front door). Each stage contains the one before.
- **One file of values.** A person edits one file, `parameters/<installation>.values.bicep`: the installation's name, resource names, the region, the public host name, the alert address, which connections are real, the security group for each role, the ids of the clients that need a role, how the shares are mounted, the identity each other system delivers files as, and the production switches for redundancy and backups. It holds nothing secret. The two parameter files import it, so the two templates can never be given different values. Real files are ignored by git here. The tenant id is taken from the deployment's own context and is never a value. If the pinned Bicep version cannot import values into a parameters file (S2 proves it either way), the one file becomes JSON read by the installer, which writes the two parameter files; the choice is recorded in 0028.
- **The identity template** declares: the API registration (one delegated scope; the person roles; one `client.<id>` role per listed client, with an id derived from the client id; version 2 tokens; the optional claims that put the person's address in the access token; the web client pre-authorised, so no consent screen appears for the product's own scope), the web registration (a single-page public client, the redirect address, and the Teams address when Teams is on), assignment required, and, if the extension can declare it, the assignment of each role's group. It asks Microsoft Graph for no permission, declares no secret and no certificate, and refuses more client roles than `maxClientRoles`. Administrator consent is not declared: where a later connection needs it, the installer prints the address and a person opens it, so agreeing stays a deliberate act.
- **`pnpm check:infra`** (it matches the session's existing allow rule for `pnpm check:*`) runs, in order: the structural tests; then, with the pinned binary, build, lint, build-params on the two example parameter files, and snapshot validate. Without the binary it fails with one plain line naming `scripts/install-bicep.sh`; it never passes by skipping. `pnpm test` includes only the structural tests.
- **The structural tests** read the template text and fail on: a password property; `listKeys`; any identifier of the shape of a GUID under `infra/`, except those listed with their meaning in `identity/known-ids.json` and those in `app-roles.json`; any `tenantId` or `subscriptionId` property given a string literal; public network access left on; an app or a job with no identity or without both probes; a storage account allowing shared keys when the values do not choose the vault-held key; an app, a job or the Dockerfile that does not set production mode; a base image not pinned by digest; a checking job that differs from the app in mounts, identity or connection settings; a job timetable that differs from `checkEveryMinutes`; a host of a built real implementation missing from the outbound list; and a pipeline template that stores a secret, names no environment or runs anything but installer steps.
- **`scripts/install-bicep.sh`** downloads the pinned release, checks the SHA-256 and refuses on a mismatch, and puts it in `.tools/bin` (ignored by git). The CI job `infra` calls it, and so does `scripts/cloud-setup.sh`. A session has the binary only if the environment's own setup ran that script (section 3.3, item 12). The builder never fetches it by hand: where a session has no binary, the `infra` job on the pull request is the proof, and the session log says so.
- **Generated and pinned files.** `infra/snapshots` is added to `.prettierignore` (the lint script runs `prettier --check .`). The generator of `app-roles.json` writes through prettier, so its output passes the same check.
- **The image.** A root `Dockerfile`: a build stage from a base pinned by digest (frozen lockfile, build the API and the web bundle), and a slim run stage as a non-root user, in production mode, with `factories.mock.ts` and the mock entry point removed. The CI job `image` builds it and proves five things with a database service container, each run with a read-only file system, one writable temporary folder and no outbound network: (1) started with nothing set, it exits and names the stand-ins; (2) started with sign-in as `entra` (made-up ids), everything else `none`, a generated key, a migrated database and a clearance fixture, it becomes ready on the local check, serves the shell and the manifest, says `entra` on the sign-in config and answers 401 without a token; (3) the same with the five folder connections real against temporary folders passes every start check; (4) started in development mode with the stand-in flag on and no selection, it exits naming the missing stand-in module, and a listing of the image shows no mock entry file; (5) started as in (2) but with the committed clearance file, it exits naming gate G0.
- **The installer** (`tools/install`, `pnpm installer <step> [--dry-run]`). Ten steps:

| Step | Does | Run by |
|---|---|---|
| `preflight` | Lists every tool it needs with the version found (Node, pnpm, the Azure command line, the pinned Bicep binary, git); that the operator is signed in; the subscription, named back by the operator; rights; the region; names free; providers and quotas; that the values compile and hold nothing secret-shaped; and the `start-check` runbook's list for the app's own settings | administrator, and the pipeline |
| `plan` | What-if of the main template; says plainly that the identity template has no what-if | either |
| `identity` | Deploys the identity template | administrator |
| `foundation` | Stage `foundation`, as a deployment stack with deny settings; includes the pipeline's federated identity and its rights | administrator, once |
| `image` | Builds from the checked-out tag with the registry's own build service, and records the digest | pipeline |
| `secrets` | Stage `jobs`, then starts the job `secrets` (`secrets-ensure`) inside the network; refuses to go on unless that run succeeded | pipeline |
| `migrate` | Starts the job `migrate` (`database-migrate`) | pipeline |
| `app` | Stage `app`, by digest; refuses unless `secrets` and `migrate` succeeded for this digest | pipeline |
| `access` | Assigns each role's group if the template could not; reads back the five things that fail silently (the web registration is a single-page client, tokens are version 2, assignment is required, the web client is pre-authorised, the identities hold their roles); fails when no group holds the platform admin role | administrator |
| `verify` | The `install-verify` runbook | either |

  Every command goes through one file, `tools/install/src/runner.ts`, which holds the only process start in the package (an argument array, never a shell string) under one commented lint exception; all output goes through a writer passed in. Tests give the runner a fake with recorded answers. A real step refuses without `PB_INSTALL_ALLOWED=yes`.
- **Package wiring,** stated once because five slices need it (S2, S18, S19, S38, S42): `pnpm-workspace.yaml` gains `ops/*` and `infra`; `vitest.config.ts` gains those projects and their coverage paths (`apps/teams-app` is already matched by `apps/*`, `tools/install` and `tools/guides` by `tools/*`); the root `tsconfig.json` gains the references, which it lists by hand; `eslint.config.js` gains the `allowDefaultProject` patterns for their config files. Each slice that adds a package adds its own lines and shows `pnpm test` running its tests.

**Read first, per rule 3b.** The first two groups were read while this specification was revised, and are re-read in the slice named because pages move.
- *Read on 2026-12-02.* The access token claims reference and the optional claims reference (pages dated 2026-07-24 and 2026-07-22): a claim is present only when it has a value; `name` and `preferred_username` need the `profile` scope; `email` for a person inside the tenant must be asked for as an optional claim, on the API's registration, and must never be used for authorisation (S15, S33). Bicep snapshots (page dated 2026-11-06): generally available from version 0.41.2, needs a parameters file, takes a mode and a subscription id; the page does not say how a subscription-scope template or an extension resource behaves (S2; if it cannot take them, the golden file is the `bicep build` output instead). Storage mounts for container apps (page dated 2026-10-13): a share can be mounted by the environment's managed identity with no account key, as a preview feature; the alternative is the account key held in the vault (S32; the values file chooses, and the default is the identity).
- *Unconfirmed in the practice notes.* The current version of the Microsoft Graph Bicep extension and what it can declare, role assignments and pre-authorisation in particular (S33); the limits on roles per registration and per token (S33); deployment stacks at subscription scope and their deny settings (S39); the registry's build service with a private registry (S39); setting a vault secret over its own API with a managed identity (S37); the three PostgreSQL pages on Entra-only sign-in and managed identity tokens, in full (S34); whether the hosting platform can enforce a read-only file system (S36); identity-based and private access to a file share for another system (S22); who can grant one site to an app, and whether the delegated `Sites.Selected` permission asks for administrator consent (S22); the current Teams manifest schema version, its icons and sizes, and the host list (S42); nested app authentication (S42); the current `@azure/msal-browser` major, its default scopes and its storage default (S28); the custom connector limits (S29); the browser policy that installs a web app for everyone (S41).

### 4.14 The installed web app and Teams

- `apps/web/public/manifest.webmanifest` (name, short name, start address, standalone display, theme and background colours from `config/brand.json`), icons at 192 and 512, a maskable icon and an Apple touch icon, all drawn from the existing mark by `apps/web/scripts/make-icons.mjs` with the browser the end-to-end tests already install (no new dependency). `index.html` links the manifest and sets the theme colour. The preview build leaves all of it out (section 4.8).
- The API serves the bundle from `PB_WEB_ROOT`: hashed assets with a year of immutable caching, the shell and the manifest with `no-cache`, every API answer `no-store` as today. Unknown paths under `/api` stay 404 and never return the shell.
- The end-to-end suite runs the Vite development server today and never the bundle the API serves. `apps/web/playwright.config.ts` gains a second project that starts the built API in development mode with `PB_WEB_ROOT` set, and the `e2e` CI job runs it. It carries the policy journey of SEC-10.2 and the installability test of S41.
- `apps/teams-app` (package `@pb/teams-app`): `pnpm teams:package --host <host> --client-id <id>` writes the zip from a template, the registry entry and the two icons (colour and outline, at the sizes the current manifest page gives), using the zip writer `packages/xlsx` already has (exported if it is not; no new zip library). A test builds it with placeholders and validates the manifest against the pinned schema with `ajv`, a test-only dependency at an exact version. The pinned schema is committed by `apps/teams-app/scripts/pin-schema.mjs`, minified with its descriptions removed, with its source address and SHA-256 in `schema.version.json`; it is in `.prettierignore`, and the style and employer-data checks are run on it once when it is pinned.
- In the web app, `apps/web/src/app/teams.ts` is imported only when the address carries the Teams marker. It starts the Teams library, then nested app authentication; if either fails it shows "Open Portfolio Beach in your browser" with the link, never a blank frame.
- The `teams_app` connection's check: the settings the package is built from are present and well formed, and while the switch is on the configured Teams hosts are in the frame policy the API is sending; otherwise `misconfigured`.

---

## 5. What the product decides by itself at run time, and what it sends a person

| It decides | By which rule | On what | It sends a person |
|---|---|---|---|
| Which implementation each connection uses | The named one, else the registry default; any contradiction refuses the start (section 4.6) | The registry and the installation's settings | The refusal, in words, naming every offender, to whoever started it |
| Whether a real connection may start | Its gate is open for this installation, or the installation is synthetic only and G0 is open; never behind a stand-in sign-in (D24) | The registry's gate and the clearance file | The refusal, naming the connection and the gate in words |
| The state shown for each connection | `connectionState`: not built, then not connected, then off, then not checked (no check, or older than `staleAfterMinutes` at `asOf`), then failing, then stand-in or connected | Registry, selection, switch, latest check, the server's time | Nothing; the page shows it |
| Whether a call goes out | Off or absent: refused at once. Otherwise timeout, then retries for reads only, then the breaker opens after `breakerFailures` and half-opens after `breakerResetMs` | The switch row and the call's own outcomes | The plain notice on the page that needed it |
| Whether the service is ready | Database answers, schema is not behind the code, sign-in passes its local check. No other connection, and nothing outside the process, can make it unready | Those three checks | In Azure, the platform stops routing to it on the 503; the alert goes to the address IT gave |
| Which kind of check to make | Local for readiness and at start; reach for a test and on schedule | Who is asking | Nothing |
| Whether to check a connection on schedule | Skip if off or absent and record why | Switch and selection | Nothing |
| Whether a sign-in is let in | Every token check passes and at least one application role is present and the row is switched on | The token and `core.app_user` | A refusal sentence to the person signing in; for a valid token, a line under "Refused sign-ins" for the platform admin |
| Whether to create a person's row | Valid token, an application role, no row with that object id, a name and an address in the token, and no other row with that address | The token and `core.app_user` | When another row holds the address it cannot prove the two are one person: it refuses, audits it, and the platform admin sees it under Access and walls, with `person-relink` as the fix if IT confirms the account was re-created |
| Whether to update a person's name or address | The token's differs from the row's: update and audit. If another row holds the new address: keep the old one and audit that | The token and `core.app_user` | Nothing; the audit trail holds it |
| Which clients a person may see | The `client.<id>` roles in the token, and nothing stored here | The token | Nothing |
| What the browser may load and who may frame it | Sources follow the active connections (section 4.11) | Selection and the Teams switch | Nothing |
| Whether to migrate | Only outside production mode. In production it reports "behind" instead | The mode, and the migration table against the code | The Setup card line and the readiness reason, to whoever runs the installation |
| Whether a Test connection is allowed now | One per connection per cooldown; while off, only where the check sends no content | The latest manual check, the switch, the registry | "Try again in 20 seconds", or "Switch it on to test it" |
| Whether a key must be made | Only where the vault holds none under that name | The vault | "Set" or "already set", by name, in the job's log |
| Whether the switch-off runbook may run again | Fewer than `switchOffLimit` runs in the last hour | Its own audit events | A refusal naming the limit |

**What it never decides.** It never switches a connection on. In this build it never switches one off either. It never falls back from Microsoft sign-in to the stand-in list, from a real connection to a stand-in, or from a missing value to an older one. It never matches a person by address. It never opens a gate: the clearance file is changed by people, through review. It never agrees to a permission: consent is a person opening an address. It never overwrites a key.

---

## 6. Slices, in build order

Every slice is one pull request under about 800 changed lines, generated files aside (`openapi.json`, the two guides, the connector document, the snapshot, the pinned schemas, the icons, the lockfile). "Tests first" names the tests written before the code. Every slice ends with the gates of `docs/handoff/README.md` section 6 that it touches, shown in the pull request. A group is what one builder does in one sitting; later groups build on earlier ones.

The order follows one rule from `CLAUDE.md`: prove a small slice first. Groups A to C carry **one** connection, the Document store, from the registry to the page, as a stand-in and as nothing connected. Group D proves it "Connected" for real, behind Microsoft sign-in. Only then does group E repeat the pattern for every other connection.

### Group A: the ground

**S1. The decision record and the documents.** `docs/decisions/0028-install-and-connect.md` (D1 to D29, each with its reason, the alternative set aside and the vendor page versions read); 0019's status; `docs/18` sections 16 and 17; `docs/03`; `docs/05` (the four new ids); `docs/06` section 6 (the two exceptions); `docs/02` section 3 (the one exception); `docs/17` sections 3, 5 and 6; `docs/11` (H6 reworded, rows H9 and J14 as "N").
*Tests first:* none beyond the gates. *Accept:* `pnpm check:style` and `pnpm check:employer-data` pass; nothing at run time has changed.

**S2. The toolchain spike.** `scripts/install-bicep.sh`, `infra/bicep.version.json`, `infra/bicepconfig.json`, package `@pb/infra` with its wiring, one ten-line module with `example.values.bicep` and `example.main.bicepparam`, a one-resource identity template on the Graph extension, `identity/known-ids.json`, root script `check:infra`, the CI job `infra` (build, lint, build-params, snapshot, extension restore), the line in `scripts/cloud-setup.sh`, `.prettierignore`.
*Tests first:* the script refuses a wrong checksum (tested with a local file); the structural scan for identifiers with its allow list; `check:infra` without the binary fails with the one plain line.
*Accept:* the `infra` job is green on the pull request. The session log says which of three things worked (a snapshot of a subscription-scope template, values imported into a parameters file, the extension restoring in CI), and 0028 records each fallback taken. No later infrastructure slice starts until this one is merged.

**S3. The contract and the registry, with three entries.** `packages/contracts/src/connections.ts` and `clearance.ts`; `config/connections.json` with `documents`, `sign_in` and `power_bi` (one that is not built).
*Tests first:* the file parses strictly; every key and switch is unique; every entry with a slot has exactly one default and it is built; every slot but sign-in has `none`; every permission is delegated and has a plain sentence; every entry names a gate; every entry with something built has a switch and a check block; `connectionState` over a table of every combination of its facts, the time included (a property test that exactly one state comes out, and the edge at `staleAfterMinutes`); `connectionSettingName`.
*Accept:* nothing at run time has changed.

**S4. Stand-ins behind one door.** `apps/api/src/connections/factories.mock.ts` takes over everything composition does for stand-ins today (the made-up users, the stand-in folders, the truth sidecars, the prototype models); the `MOCK_USERS` provider; `AuthController` without its cast; `Runtime.raw`; `composition.ts` with no static import of the mock entry point.
*Tests first:* the source scan (D5); `GET /api/v1/auth/mock-users` answers exactly as before; the names and kinds of the default set, pinned.
*Accept:* the whole API suite passes untouched. This slice changes no behaviour.

### Group B: one connection, composed and switched

**S5. Composition through the registry, for documents and sign-in.** `types.ts` (the third kind, `not_connected`), `slots.ts` (the two lists), `absent.ts`, `connections.ts` (`buildAdapters`), `registry.ts` (`adaptersOf` derived), `apps/api/src/config.ts`, `factories.ts`, `composition.ts`. The two slots come from the registry; the other seven are still built inside `factories.mock.ts` until S20, and the slice says so in a comment that S20 removes.
*Tests first:* each S5 refusal of section 4.6, one test each, asserting the words name the offender; the order (in production the existing `ProductionGuardError` first, so `guards.test.ts` is unchanged); with nothing set, the built set is identical to today's; the absent document store fails every method with `not_connected` and is allowed by the guard; the type-level test for a forgotten method.
*Accept:* the whole API suite passes untouched.

**S6. The clearance gate at start.** The strict reader of `config/data_clearance.json`; `PB_INSTALLATION`; the four S6 refusals; the code-owner line; the paragraph in `docs/10` and the sentence in `docs/02` section 6.
*Tests first, with a real implementation that exists only in the test:* the committed file parses; an installation the file does not name gets the top-level record; each refusal, naming the connection and the gate in words; the synthetic-only allowance; G0 false refuses everything real even when synthetic only; a real data connection behind a stand-in sign-in; the prototype's field key.
*Accept:* a default run is unchanged; the four refusal texts are in the pull request. No real implementation is written before this slice is merged.

**S7. The check log, the switch rows and the switch machine.** Migration 0028 as written in section 4.2; `classification.ts`; `packages/db/src/schema/ops.ts`; the fixture and `rls/matrix.ts`; `connectionSwitchMachine`, registered; the refusal "a registry switch has no row"; `docs/03`.
*Tests first:* the matrix counts and named rows; append-only (update and delete fail for every role, `service` included); the three check constraints; an insert with no `checked_at` fails; the service actor cannot insert a manual row; `forbiddenPairs` lists exactly the four pairs, and every refusal of section 4.4 has its rejection test; every switch the registry names has a row.
*Accept:* `pnpm test:rls`, `pnpm test:workflows`, `pnpm check:classification` pass; the pull request states the flag count it found and the count it leaves.

**S8. The guard on the documents slot, and failures in words.** `guarded.ts`, applied by `buildAdapters` to the document store (sign-in is guarded in S10, in the same slice that stops the page from closing it); `ProblemError` headers and the `AdapterError` mapping; `connection-routes.ts` with the document routes; the new codes in `docs/17`.
*Tests first:* off refuses every method of the slot and never reaches the adapter; reads retry and writes do not; the breaker opens and recovers on a fake clock; an override given by a test is wrapped, and `Runtime.raw` is not; each route in the table answers 409 `kill-switch` with the registry's sentence when the switch is off and 409 `not-connected` when nothing is connected; 503 carries `Retry-After`; in the default run a document is still classified and a batch still extracted through the guarded set.
*Accept:* the full end-to-end suite passes in CI.

### Group C: that connection on the page

**S9. The API: the list, one connection, Test connection.** `routes-connections.ts` (three routes) and `GET /api/v1/auth/config` answering the stand-in kind; `apps/api/src/connections/` (`connections.service.ts`, `connections.controller.ts`, `checks.ts` with the injected clock); `healthCheck(mode)` on every adapter and `HealthStatus.reason`; the rows written at start.
*Tests first:* each route by role (allowed, and 403 for each other role); a test records exactly one row and one audit event; it works while the document store is off, and answers 409 `kill-switch` for a test entry whose check sends content; the cooldown answers 429 with `Retry-After`; the property test for SEC-10.8; an auditor's read shows no setting value; `asOf` is the injected clock's time; rows are written at start, and none when the schema is behind.
*Accept:* route parity and `pnpm openapi:generate` are clean; a transcript shows list, one connection, test.

**S10. The switch, through the machine.** `apps/api/src/connections/switch.ts`; `FlagsController` calling it for registry switches; the audit fields; sign-in guarded, with the middleware's 503.
*Tests first:* each refusal with its code (403 `forbidden`, 409 `workflow-transition`, 422 `workflow-precondition`, 409 `critical-connection`); the service actor cannot switch on; a key that is not a registry switch behaves as before; exactly one audit event, with the three added fields; with sign-in off, every signed-in route answers 503 `sign-in-closed` while both health endpoints, the sign-in config and (from S27) sign-out answer.
*Accept:* a transcript shows switch off, a refused call, switch on.

**S11. Readiness and the setup status.** `GET /health/ready` trimmed, answering 200 or 503; `healthOf` in parallel with timeouts, on the local check; `GET /api/v1/setup`.
*Tests first:* the ready answer holds no detail text and no optional connection; a slow check cannot hold readiness past its timeout; a database one migration behind (through a test override that skips the migration at start) answers 503 with the schema named, writes no row and does not exit; the existing readiness test still sees 200 in a default run; each setup item in each of its states.
*Accept:* the recordings are updated; the contract lists the 503.

**S12. The Connections list, and its recorded reads.** `apps/web/src/pages/admin/Connections.tsx`; `app/router.tsx` (the route and the redirect); `app/nav.ts` (the label and the filter by role); `app/queries.ts`; `config/role_focus.json`; removal of `CHECK_WORDS`; `scripts/preview-plan.mjs`; `e2e/a11y.spec.ts`.
*Tests first:* every state word and reason sentence rendered from fixtures; loading, error and filtered-empty; every elapsed time comes from `asOf`, proven with the browser clock a year ahead; the tab is absent for other roles and the address shows the shared unavailable state; the copy guards; the accessibility run at 390 and 1280 as the platform admin and as the auditor.
*Accept:* the preview is rebuilt and probed; screenshots of the list at both widths are in the pull request.

**S13. One connection's page, the dialogs and the simulated writes.** `Connection.tsx`; the reason dialog lifted from `AdminFlags.tsx`; the permission component and the new pattern in `copy-patterns.ts`; `preview/routes/connections.ts`; the simulated flags route applying the machine.
*Tests first:* every section for a built entry, a not-built entry and sign-in; an auditor sees no button; both dialogs, with a refusal kept open; the cooldown and the "switch it on to test it" sentences from fixtures; a dotted permission name anywhere but the one component fails the guard; the preview refuses what the API refuses.
*Accept:* screenshots of one connection, both dialogs and the phone layout.

**S14. What a person sees when a connection is off.** `ConnectionNotice` on the pages that read, upload or extract a document; the preview's switch check from `connection-routes.ts`; the Flags page with connection switches read-only.
*Tests first:* the notice for each of the three codes; the table walked against the preview (switch off, act, the same 409 and sentence as the API test of S8); the Flags page rows, links and the sign-in sentence; `Admin.test.tsx` and `rendered-copy.test.tsx` cases replaced.
*Accept:* a screenshot of the notice; the preview probe passes.

### Group D: connected, proven

**S15. Microsoft sign-in: the token checks.** `packages/adapters/src/identity/entra.ts` (`jose` pinned); the `entra` factory; the `sign_in` options; the Entra settings in `config.ts`; the `entra` answer of the sign-in config; the local and reach checks. If the file already exists from the paused review's build, this slice does what D23 says for PL-1.
*Tests first, with keys made in the test:* a good token is accepted; each bad token is refused, with its own code in the log and the plain 401 to the caller (wrong issuer, audience, tenant, algorithm `none`, HS256 signed with the public key, expired, not yet valid, no scope, unknown key id); the keys are fetched on the first token, once more on an unknown key id, and not again inside the cooldown; roles map one to one; `client.<id>` roles become client ids; a token carrying `service` is refused; a token with every person role and `maxClientRoles` client roles fits under `maxCredentialChars`, and one character more answers 401 `token-too-large`; the local check never touches the injected fetch; the reach check reads the keys through it and compares the issuer; no token text ever reaches a log line.
*Accept:* with sign-in chosen as `entra`, the flag false and a clearance fixture, the test harness starts and answers 401 without a token.

**S16. First sign-in: the person's row.** The catch and the mapping in `identity.middleware.ts`; row creation as the system actor; the name and address rules; later changes; the audit of refusals.
*Tests first:* first sign-in creates one row and one audit event, the second creates none; the address comes from `email`, else from an address-shaped `preferred_username`, else 403 `account-incomplete`; a clash of address is refused and audited, and never matched; a changed name updates and audits; a changed address that clashes keeps the old one; a switched-off row is refused; a refusal of a valid token is audited once a day per person and reason; a token that is not valid writes nothing.
*Accept:* a transcript of the four refusals.

**S17. A real folder for documents, and "Connected" proven.** `packages/adapters/src/folders/`; `documents.mounted_folder`; the shared contract tests in `packages/adapters/src/testing/contract.ts`, run against stand-in and real alike; the source system taken from the implementation (`apps/api/src/documents/rows.ts` holds a constant today).
*Tests first:* each refusal (no root, relative, missing, under `.synthetic`); it never creates a folder; path escapes are refused exactly as in the stand-in; the local and reach checks report `not_found` and `refused` correctly on a temporary folder; after any check the folder is byte for byte the same; the newest file's time; a document read from the share is recorded with the share as its source.
*Accept:* an end-to-end transcript at the API, in test mode: sign-in with Microsoft using keys made in the test, a clearance fixture, documents on a temporary folder. The list reads "Connected", the test passes, a document is uploaded and read, the switch goes off, the next read answers 409, the switch goes on.

**S18. The runbook package, and the two runbooks that only read.** `ops/runbooks` (the package and its wiring, the registry with its fields, the command line); `start-check`; `connection-check`; `apps/api/src/runbook-main.ts`; root script `runbook`; `docs/15`; the code-owner line.
*Tests first:* each dry run changes nothing; an unknown name lists the names; a registry test that no runbook can perform `switchOn`; `connection-check` records `scheduled` rows and skips what is off or absent with the reason; `start-check` gives exactly the list composition would refuse with (one function, called by both).
*Accept:* `pnpm runbook connection-check` against a local run, dry and real, in the pull request.

**S19. The connection guide.** `tools/guides` (a small generator), `docs/20_CONNECTION_GUIDE.md`, root script `guides:generate`, `scripts/bundle-guide.sh`. The guide: one section per connection (what it is for, what it needs, the data it carries and its gate, who agrees, how files arrive, the steps, how to test, how to switch off, what stops); a table of every permission across the product; and three recipes. "A new implementation for a connection that exists": one registry implementation, one class, one factory line, the shared contract tests. "A new connection": the registry entry, a migration for its switch row and, for a new kind of system, the slot interface with its method list and its absent and stand-in implementations, and its lines in `connection-routes.ts`. "A new client": D26.
*Tests first:* regenerating gives the committed file byte for byte; the file has no em dash and passes the employer-data check; the setting names in it are exactly the derived ones.
*Accept:* the guide reads correctly for sign-in, the Document store and the not-built entry.

### Group E: every connection

**S20. Every slot through the registry.** The seven remaining slot entries (`accounting`, `weekly_drop`, `ops_drop`, `look_through`, `mail_calendar`, `ai_model`, `benchmarks`, and `jobs` if PL-31 has landed), their slot lists, absent implementations and factories; the hand-built block and S5's comment removed; the refusal when `agentModels` and the AI connection disagree.
*Tests first:* parity (the registry's slots are exactly `AdapterSet`'s, less the clock); with nothing set, the built set is identical to today's; each absent adapter fails every method; the type-level test for each slot; the disagreement refusal.
*Accept:* the whole API suite passes; composition builds every adapter with one call.

**S21. Every switch stops its calls.** The guard on every slot; `adapter.ai` wired as the endpoint's switch with the three feature switches untouched; `connection-routes.ts` extended to the intakes, extraction and classification; `ConnectionNotice` on those pages; the preview's table extended.
*Tests first:* for each slot, off refuses every method and never reaches the adapter; classification still runs with `ai.extraction` off and stops with `adapter.ai` off (turning `ai.classifier` on first if EE-17 has landed); every seeded switch a default run depends on is on; with look-through off, starting a look-through intake answers 409, stages nothing and leaves stored rows alone; a source scan that nothing reads the mail or benchmark slot outside the guarded set; the table walked against the API and the preview.
*Accept:* the full end-to-end suite passes in CI; the sentence "Off stops the integration at once" is now true and its test says so.

**S22. The other four real folders, how files arrive, and the remaining entries.** `mounted_folder` for accounting, weekly values, operations workbooks and look-through, with the three new root settings; the `delivery` block on all five; the newest file on the pages; the seven entries without a slot (`teams_app` as not built until S42).
*Tests first:* the shared contract tests for each; the check of the accounting upload folder only lists; every folder entry has a delivery block; all sixteen entries parse; the guide regenerates.
*Accept:* a test in the sandbox, with no server started, builds the adapter set with the five folders real on temporary folders, sign-in as `entra`, the rest `none` and a clearance fixture, and every start check passes. The two vendor facts of section 4.5 are re-read and 0028 says what was found.

**S23. The runbooks that switch.** `connection-switch-off` with its limit; `sign-in-close` and `sign-in-reopen` with the operator and the platform's identity.
*Tests first:* switch-off goes through the machine and audits; the run after `switchOffLimit` in an hour is refused; after `sign-in-close` every signed-in route answers 503 while health answers, and `sign-in-reopen` restores it; in production mode a person-only runbook with no platform identity is refused; each dry run changes nothing.
*Accept:* a transcript of close and reopen.

**S24. The Setup card and the synthetic-only line.** The card on the Connections page; the line in the shell from the sign-in config.
*Tests first:* each line in each of its states; the words never claim a gate the file does not open; the go-live words; the shell line on the sign-in page and inside, and absent when the installation is not synthetic only.
*Accept:* screenshots; the preview shows "Synthetic data only."

### Group F: people, and the browser

**S25. People: the API.** `packages/contracts/src/routes-users.ts`; the service and controller; `personAccessMachine`, registered; the named matrix rows; the audit event; the `person-relink` runbook.
*Tests first:* each route by role; every rejection of section 4.4; a person switched off is refused at their next request; nobody can switch off themselves or the system actor; the refused sign-ins of the last `refusedShownDays` come from the audit trail; relink moves one row, audits both ids, and its dry run changes nothing.
*Accept:* route parity and the OpenAPI file are clean; a transcript shows a person switched off, refused, switched on.

**S26. People on the Access page.** The People section and its dialog; the refused list; the access role line on the Clients page; the recorded read and the simulated write in the preview.
*Tests first:* the rows and both empty states; an auditor sees no button; a refusal kept open in the dialog; each reason in words; the Clients line shows only under Microsoft sign-in; the copy guards with the recorded exception; accessibility at both widths as both readers.
*Accept:* screenshots at both widths.

**S27. Sign-out and the sign-in page.** `POST /api/v1/auth/sign-out`; `SignIn.tsx` following the sign-in config; the refusal sentences; `session.ts` calling the route.
*Tests first:* the route answers 204 with the header, 400 on any body field, 403 when the browser says another site; it answers with no token and while sign-in is closed; the page for each kind; each refusal sentence; the stand-in end-to-end suite is unchanged.
*Accept:* route parity; a screenshot of each kind of sign-in page.

**S28. The Microsoft library in the browser.** `apps/web/src/app/signin-microsoft.ts` (loaded lazily), `api/client.ts` (a fresh token before each call, one silent retry on `token-expired`).
*Tests first, with a fake of the library:* the token is in session storage only; one retry and no more; the scopes asked for are exactly the product's and the standard sign-in ones; the preview bundle and the default bundle's first chunk hold no Microsoft library.
*Accept:* the stand-in end-to-end suite is unchanged; 0028 names the library version read.

**S29. The connector document.** The `connector` mark on a route definition; `pnpm connector:generate`; `docs/connector/portfolio-beach.swagger.json`; `GET /api/v1/auth/me` marked; the pinned Swagger 2.0 schema; the two registry entries pointing to it; the guide's section on importing it.
*Tests first:* regenerating gives the committed file; it validates against the pinned schema; every operation is a GET with a summary, a description and an operation id; no union anywhere; under 1,000,000 bytes; sign-in is delegated; marking a route that writes, or one that carries a union, fails with the route named.
*Accept:* the file is in the pull request and the guide regenerates.

### Group G: install as code, the templates

**S30. The first modules.** `network`, `identity`, `monitoring` and `keyvault`, with their structural tests.
*Tests first:* the structural tests of section 4.13 that apply. *Accept:* `pnpm check:infra` green in CI.

**S31. The data modules.** `postgres`, `storage` (the shares, the delivery identities, the two ways to mount) and `registry`.
*Tests first:* password sign-in to the database is disabled; no public network access on the vault, the database or storage; the redundancy and backup values of SEC-14; shared keys off unless the values choose the vault-held key. *Accept:* `pnpm check:infra` green in CI.

**S32. Hosting, and the whole.** `environment`, `jobs`, `app`, `frontdoor`; `main.bicep` with its stages; the example values and the two parameter files; the snapshot.
*Tests first:* every app and job has an identity, both probes and production mode; the checking job is the app's twin; the timetable matches `checkEveryMinutes`; every host of a built real implementation is in the outbound list; the example values hold nothing secret-shaped (one scanner, in `@pb/infra`, that the installer also uses); the snapshot matches.
*Accept:* `pnpm check:infra` green in CI; 0028 records which way the shares are mounted and the page version read.

**S33. The identity template.** `infra/identity/main.bicep`, `app-roles.json` and its generator, the client roles, the optional claims, version 2 tokens, pre-authorisation, and the group assignments if the extension can declare them.
*Tests first:* the declared roles are `APP_ROLES` less `service` plus exactly the client ids in the values; ids are stable across runs and derived for clients; the template asks Microsoft Graph for nothing; no secret or certificate is declared; more than `maxClientRoles` clients is refused.
*Accept:* it compiles and lints in the `infra` job; 0028 names the extension version read and says whether assignments are declared or printed.

**S34. The production database path.** `packages/db/src/client.ts` (the token provider seam; `password` as a function; the in-process refusal), `apps/api/src/db/azure-token.ts` (`@azure/identity`, lazy), `apps/api/src/migrate-main.ts`, the rule that the API migrates itself only outside production mode, the `database-migrate` runbook, `infra/sql/grant-api-identity.sql`.
*Tests first:* the provider is asked per new connection and a fresh token is used after expiry (fake provider, fake clock); a real implementation on the in-process database is refused outside test mode; in production mode the API never migrates, and one migration behind it answers 503 and stays up; the grant script grants one membership; the runbook's dry run.
*Accept:* every existing database test passes unchanged.

### Group H: the image and the installer

**S35. The API serves the bundle, and the policy holds in a browser.** Serving `PB_WEB_ROOT`; the content security policy from the registry; the second browser project and its place in the `e2e` job.
*Tests first:* cache headers per kind of file; the four policy combinations; unknown paths under `/api` stay 404; the journey (stand-in sign-in, the positions grid, one dialog) fails on any policy violation.
*Accept:* the journey is green in CI; the row for SEC-10.2 and 0028 say which style rule the built bundle needed and why.

**S36. One image, the canary and install-verify.** The `Dockerfile`; `.dockerignore`; the CI job `image`; the `canary` and `install-verify` runbooks; the docker entry of dependabot.
*Tests first:* the canary's steps against a local run and against fakes for each failure; it records one row, for sign-in, as the system actor; the Dockerfile sets production mode and pins its base by digest.
*Accept:* the five proofs of the `image` job (section 4.13) are green; `pnpm runbook canary` against a local run prints every step as passed.

**S37. Keys made inside the network.** The `secrets-ensure` runbook; the list of required keys; the vault client over the injected fetch with an identity token.
*Tests first:* a property test that a generated key never appears in any argument, log line, file or return value; it sets a key only where none is set and never overwrites; it reports by name; its dry run sets nothing; the person-only rule.
*Accept:* a dry run in the pull request; 0028 names the vault page read.

**S38. The installer: the runner, preflight and plan.** `tools/install` and its wiring; `src/runner.ts`; `--dry-run`; the `PB_INSTALL_ALLOWED` guard; `preflight`; `plan`; root script `installer`.
*Tests first, with the fake runner:* preflight refuses the wrong subscription, a missing tool and a secret-shaped value, and includes the `start-check` list; a real step refuses without the guard; `--dry-run` runs nothing; a lint test that only `runner.ts` starts a process and that nothing writes to the console directly.
*Accept:* `pnpm installer preflight --dry-run` prints its plan in the pull request.

**S39. The installer: the steps that change things, and the pipeline template.** `identity`, `foundation`, `image`, `secrets`, `migrate`, `app`, `access`, `verify`; `infra/pipeline/deploy.workflow.yml`.
*Tests first, with the fake runner:* the steps run in order and stop at the first failure; `app` refuses unless `secrets` and `migrate` succeeded for the digest, and deploys by digest; `access` fails when no group holds the platform admin role and reads back the five silent items; the structural test of the pipeline template.
*Accept:* the dry run of every step is in the pull request.

**S40. The install guide and the documents.** `docs/19_INSTALL_GUIDE.md` (generated: what you need before you start, the values, the ten steps and who runs each, the first-run checks only a person in the tenant can make, what the repository has proven and what it has not, how to undo); the corrections of section 4.1 to `docs/01`, `02`, `09`, `10`, `12`, `13`, `16`, the three README files and the one website sentence.
*Tests first:* the drift test; every step of the installer and every value of the example file appears in the guide; the website's own copy guard passes.
*Accept:* a reader with no knowledge of the repository can follow it; the proven and not-proven lists match section 8 and the "left to IT" lines of section 4.11.

### Group I: on the desktop, in Teams, and the close

**S41. The installable app.** The manifest, the icons and their script, `index.html`, and their absence from the preview build.
*Tests first:* the manifest parses and names both icon sizes; a browser test signs in, visits six pages, and finds nothing from the API in cache storage or IndexedDB and no service worker registered; the browser's own installability check, asked through the developer tools protocol on the bundle the API serves, reports no error; `publish.json` of the preview names no manifest and no icon.
*Accept:* those tests are green in the second browser project.

**S42. The Teams app.** `apps/teams-app` and its wiring; the pinned schema and its script; `apps/web/src/app/teams.ts`; framing by switch; the `teams_app` check; the registry entry marked built.
*Tests first:* the package validates against the pinned schema; framing is refused with the switch off and allowed only for the configured hosts with it on; a failed start inside Teams shows the open-in-browser line; the check's `misconfigured` cases; the Teams library is in neither the preview bundle nor the first chunk.
*Accept:* the zip is built in CI and listed; 0028 names the schema version read.

**S43. Close-out.** Every gate of the handoff, the full end-to-end suite in both browser projects, the preview rebuilt and probed, `docs/11` rows set to what is true, `docs/04` M15 and M21, `docs/handoff/README.md`, `docs/SESSION_LOG.md`.
*Accept:* every acceptance line above is shown once more against the merged whole.

---

## 7. Numbers claimed

Listed again at `2f3b7ca` before writing this section.

| Thing | Last used | Claimed by the credit funds specification | Claimed here |
|---|---|---|---|
| Migration | 0024 | 0025, 0026, 0027 | **0028** `connection_check` (the only one) |
| Decision record | 0026 (0025 reserved) | 0027 | **0028** `install-and-connect` |
| `docs/08` section | 12 | 13 | none |
| Golden fixture | 31 | 32 to 34 | none |
| `docs/18` section | 14 | 15 | **16** (the connection switch), **17** (a person's access) |
| `docs/14` section | 12 | 13 | none |
| Capability rows | H8, J13 | C9, E16, I16 | **H9** (connections, people, the connector document, the installable app, Teams), **J14** (install, probes, canary, runbooks); H6, H7, J12 amended |
| `docs/05` ids | | | **SEC-4.9, SEC-10.8, SEC-15.4, SEC-16.6** |
| Guide documents | 18 | | **19**, **20** |
| Flag rows | eleven | | `adapter.identity`, `adapter.benchmarks`, `adapter.ai`, `adapter.teams` |
| API routes | 104 | | eight new (section 4.5) |
| Runbooks | none | one, if it lands first | ten (section 4.12) |

If the credit funds migrations have not merged when S7 starts, S7 takes the next free number, keeps the name, and says so in the session log. The same holds for the decision record and the two `docs/18` sections. A count that another build may move first (flags, routes) is stated by the slice that changes it, as the number it found and the number it leaves.

---

## 8. Risks, and how each is tested

| Risk | Test or guard |
|---|---|
| The templates compile and still fail in a real subscription (a name taken, a quota, a policy of the firm's). | Cannot be tested here and is not claimed. The install guide's "proven" and "not proven" lists say so; `preflight` checks names, rights and quotas before anything is created; `plan` shows the change first. |
| The toolchain cannot do what the plan assumes (a snapshot at subscription scope, values imported into two parameter files, the Graph extension restoring in CI). | S2 proves each on ten lines before five slices depend on it, and names the fallback for each. |
| Real data reaches an installation that was never cleared for it. | The four clearance refusals (D24) with a test each; the fifth proof of the `image` job; the clearance file's code owner. |
| A person puts real files into an installation marked synthetic only. | The product cannot see what a file is. The line on every page, the Setup card and the guide say what the installation is for; the gate for real data stays shut until the file is changed through review. Said plainly on the not-proven list. |
| Enforcing the switches stops something that works today, as `ai.extraction` would have stopped classification. | The S21 test that classification runs with `ai.extraction` off; the full end-to-end suite; a test that every seeded switch a default run depends on is on. |
| A platform admin locks everyone out, or a half-built guard does. | The machine refuses sign-in from the page; sign-in is not guarded until S10, the slice that adds that refusal and the 503; `sign-in-reopen` is tested end to end. |
| An absent adapter is used as a loophole for something made up. | The absent helper returns no data by construction; a test asserts every method throws; the guard test names kinds, so a mock relabelled `absent` fails the parity test on names. |
| A real installation starts with the stand-in sign-in. | Two locks (D4), the image without the stand-ins (D5), production mode set in the image and the template, and the first and fourth proofs of the `image` job. |
| A token check is subtly wrong (algorithm confusion, audience, a stale key). | The negative tests of S15, including `none` and HS256 with the public key; `jose` pinned; keys refetched once only on an unknown key id, and not again inside the cooldown. |
| First sign-in gives access to someone who should have none, or hands one person's row to another. | No application role, no row and no entry (S16). A person is matched by object id only; an address is never a match. Access is assigned only in the tenant, where assignment is required. |
| Nobody can be entitled to a client, or a well-entitled person's token is too long to read. | The client roles are declared by the template and drift-tested (S33); the largest allowed token is tested against the limit (S15). |
| A switched-off or refused person has nobody who can see why. | The People section and the refused list (S25, S26). |
| Test connection becomes a way to make the server call an address of the caller's choosing, or a check changes the other system. | SEC-10.8 property test; the route takes a key only; platform admin only; cooldown; audited; no check writes, proven by comparing the folder before and after. |
| The check log or the logs leak a path, an address or a token. | The closed reason list and check constraints; the telemetry scan test; `detail` never stored. |
| The public readiness answer describes the estate to a stranger, or goes red because a third party blinked. | The S11 test on its contents; readiness uses the local check only. |
| A state changes because the reader's clock moved. | `asOf` on every answer; the tests of S12 with the browser clock a year ahead. |
| The preview lets a person do what the API would refuse, or the reverse. | The shared machines, the shared `connectionState`, and `connection-routes.ts` walked against both (S14, S21). |
| The built bundle breaks under the content security policy, which the development server never shows. | The journey of S35 in the second browser project. |
| The Teams tab or the Microsoft redirect fails in the real tenant. | Not provable here. Both are lines of the first-run checks; the tab fails to a plain "open in your browser" line, tested. |
| A vendor page changed since it was read. | The "read first" list of section 4.13, with the slice that re-reads each; the version read goes in the decision record. |
| The pinned tool is not present in a session. | `check:infra` fails plainly; the CI job is the proof; the structural tests still run everywhere; the builder never fetches the tool by hand. |
| The installer runs for real from a session, or a hand-run deployment becomes the habit. | It needs `PB_INSTALL_ALLOWED=yes` and a signed-in Azure command line, which the session's settings deny; tested. Only four steps are an administrator's, and the structural test of the pipeline template fixes what the pipeline runs. |
| A key is seen, or made twice. | Made in memory inside the network; the property test of S37; set only where none is set. |
| Two builders claim the same numbers or the `ops/runbooks` folder, or build one decided answer twice. | Section 7's rule; S18's note on the credit funds runbook; D23, item by item. |
| The guides or the connector document drift from the code. | The three drift tests. |
| The new pages cite a setting name, a file or an identifier. | The two copy guards, extended in S13 to dotted permission names, with the two recorded exceptions. |
| New dependencies bring a licence or a known flaw. | `pnpm check:dependencies` in each slice that adds one (`jose`, `@azure/msal-browser`, `@azure/identity`, `@microsoft/teams-js`, and `ajv` for tests only), each at an exact version. |
| A slice grows past what a person can review. | Forty-three slices, each planned under about 800 changed lines. Where one grows past that, the builder cuts it at its tests-first line (the tests and the code they need first, the rest as a follow-up under the same number with a letter) and says so in the pull request. |

---

## 9. Findings not taken

Fifty findings were checked, twenty-two from the first reviewer and twenty-eight from the second. All fifty held in substance and changed the text above. This section records the one claim inside a finding that did not hold, the three places where the evidence held and the two reviewers' fixes pointed opposite ways, and the one fix taken in a different form.

**Did not hold.**
- The second reviewer's toolchain finding cites a 2025 write-up that lists `bicep snapshot` among experimental features. Microsoft's own page, dated 2026-11-06, says the command is generally available from version 0.41.2 and needs no experimental setting, so the pin is at or above that version and no experimental flag is set. The rest of that finding held and is S2.

**Held, and the other reviewer's fix was the one taken.**
- *The switched-off person and the refused sign-in.* The second reviewer asked for the Access sentence to be corrected and the view marked not built. The first asked for the People list. The list is built (D27): without it `is_active` is a control nobody can use except by hand in the database, which rule 8 forbids.
- *`Clear-Site-Data` with no route to send it.* The second reviewer asked for the header to be dropped. The first asked for a sign-out route. The route is built (D19): dropping the header would remove a control to save one small route.
- *The sign-in check.* One reviewer asked that it prove Microsoft can be reached; the other that readiness never depend on Microsoft. Both are met by having two kinds of check (D25).

**Held, and taken in a form the reviewer did not propose.**
- *The clearance gate.* The first reviewer asked for a strict gate on every real implementation. The gate is on the connection, G0 is added in front of every real implementation, and an installation marked synthetic only may run real implementations whose own gate is shut (D24), because `docs/02` makes the first Azure environment synthetic only and it must be able to exercise sign-in and the file shares.
