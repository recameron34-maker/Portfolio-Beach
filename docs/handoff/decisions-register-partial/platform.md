# Platform: Microsoft 365, the site, CI, the repository and standing records

Part of the register of decided questions (decision 0025 (not written yet)). Decided 2026-11-25. 35 questions.

## PL-1. Is the Microsoft Entra sign-in adapter built now from decision 0019, or does all of 0019 keep waiting for the owner?

**Decided.** Build the server half now; leave the browser half until there is an authority to run it against. (1) PB_MOCK_IDENTITY=false selects a new EntraIdentityProvider (kind real); true, the default, keeps the mock; there is no third state. (2) A bearer token is accepted only when all of these hold: signed RS256 by a key of the configured tenant's key set (RS256 is the only algorithm allowed); iss, aud and tid equal the configured issuer, API audience and tenant; exp and nbf hold within a skew kept in config; scp contains the configured delegated scope (a token issued to an application alone is refused); oid is the external_id of an active core.app_user row. Anything else is an anonymous request. (3) Roles: values of the roles claim equal to an application role name map one to one; unknown values are ignored; a token carrying service, or no application role, is refused. (4) Client entitlements: roles values of the form client.<client id> give Principal.clientIds and nothing else does. (5) The signature is checked by the jose library at an exact pinned version, not by hand-written code. (6) The web app is unchanged: no MSAL package, the mock picker stays the sign-in page. The adapter stays off by default and gets its second human review at merge (SEC-17.3).

**Why.** SEC-4.5 is a must and has no implementation. Token validation is a public standard (RFC 7519, RFC 7517, RFC 8725, OpenID Connect Discovery), so it is proven in full with keys made in the test; it needs no tenant, no answer and no paid plan, and the owner asked for Microsoft 365 sign-in on 2026-11-12. The browser half can only be proven by a real redirect to a real authority, so written now it would be unproven sign-in code inside the published demo bundle. Carrying roles and client entitlements both as Entra app roles keeps granting with IT and the team head (SEC-4.3) and under Entra access reviews (SEC-4.7), and adds no way to grant access inside the app. Building it already shows two gaps: composition.ts hard-wires the mock, and the middleware's 4,096 character limit was never tried against a real-sized token.

**Set aside.** All of 0019 now with MSAL: not provable here, and a fast-moving library in the public bundle. Nothing until IT is involved: leaves a must unbuilt that needs nobody. Node's own crypto in place of a library: hand-written token checks are where algorithm and claim mistakes come from (RFC 8725). An entitlement table inside the app: a second place where access is granted and reviewed, and a new grant path the build may not add.

**To build** (medium; API, configuration, documents). Adapters: packages/adapters/src/identity/entra.ts (EntraIdentityProvider, info name identity.entra, kill switch adapter.identity; key set read from the tenant's discovery document through an injected fetch, cached, refreshed on an unknown kid with a cooldown; healthCheck says whether keys are loaded), exported from packages/adapters/src/index.ts; jose added to packages/adapters at an exact version (pnpm add is on the ask list of .claude/settings.json, so the permission prompt is expected). API: apps/api/src/config.ts gains PB_ENTRA_TENANT_ID, PB_ENTRA_AUDIENCE and PB_ENTRA_SCOPE, required only when PB_MOCK_IDENTITY is false (start refused otherwise, naming the variable, never a value); apps/api/src/composition.ts builds the adapter from them with a lookup of core.app_user by external_id and is_active; apps/api/src/auth/identity.middleware.ts: the 4,096 character limit is set above the largest token the role rule allows. Config: config/definitions.json gains identity.clockSkewSeconds. Tests first: packages/adapters/src/identity/entra.test.ts with tokens signed by a key made in the test and a made-up issuer: valid; expired; not yet valid; wrong iss, aud, tid; alg none; HS256 signed with the public key; unknown kid; no scp; application-only token; unknown oid; inactive user; service role; no role; unknown role; malformed client role; largest token against the length limit. API auth tests: 401 on each refusal with no reason in the body, /api/v1/auth/mock-users answers 404 under this adapter. packages/adapters/src/adapters.test.ts: production with this adapter and the flag false passes the guard. Docs: decision record with the jose version and the Microsoft pages read and their dates (CLAUDE.md 3b; Microsoft Learn was outside this session's network); docs/13 section 3; docs/17 section 6; docs/10 section 4 (the two app registrations, the browser half and the second review are IT's at merge).

**The rule the product applies.** The API settles by itself whether a caller is who a token says, by the checks of the decision, from the tenant's key set, the configured issuer, audience, tenant and scope, and the user's row. What it cannot establish is an anonymous request (401, no reason given), never a guess. Nothing goes to a person.

**The record to correct.** docs/decisions/0019-microsoft-365-integration.md line 3 (status), Proposal 1 (line 31) and line 51: the server half is decided and built, MSAL waits for an authority. docs/09_ROADMAP_AND_BACKLOG.md line 83 ('Not started: it waits on those answers'). docs/handoff/README.md lines 132 and 157. docs/13_BUILD_APPROACH.md section 3, Identity row.

## PL-2. Is a second, smaller API description for Power Apps, Power Automate and Copilot Studio generated now, and which endpoints does it carry?

**Decided.** Not now. The OpenAPI 3.1 document stays the only one until Phase 6 builds the read API of module M21. With it, a second generator in packages/contracts writes a Swagger 2.0 JSON file from the routes marked connector in the route table and from no other: M21's read routes (held positions with their last Locked mark, approved quarterly performance, the pipeline, the analytics summary), GET only, no client-level line, no write. Tests fix: version 2.0, valid against the 2.0 schema, under 1,000,000 bytes, a summary, description and operation id on every operation, no method but GET, no unmarked route. The web app's page routes never enter it.

**Why.** The surface it would describe does not exist yet. Today's 64 GET routes are shaped for pages, carry Draft figures and admin pages, and use 942 anyOf unions that Swagger 2.0 cannot state, so a document cut from them would freeze page routes as an outside contract and could not be imported anywhere to prove it. docs/04 M21 already owns a permission-scoped read API of approved values, and docs/09 forbids starting Phase 6 before the earlier phases exit. The caller is always a signed-in user, so row-level security and walls hold as in the web app (SEC-5.2, SEC-5.3).

**Set aside.** Generating it now from the existing GET routes, as 0019 wrote it: quick, but the wrong surface. Relying on translation of the 3.1 document at upload: the 1 MB limit still fails at 1,820,472 bytes, and that tool is preview documentation.

**Stands as built.**

**The record to correct.** docs/decisions/0019-microsoft-365-integration.md Proposal 2 (line 33) and line 52: decided, built with M21 in Phase 6, endpoint list as above. docs/09_ROADMAP_AND_BACKLOG.md line 63 gains the connector document. docs/04_MODULES.md line 256 (M21) names it.

## PL-3. Is an AgentRuntime adapter with a mock agent added now, and does the Ask Portfolio Beach page move onto it?

**Decided.** Not now. Ask stays as built (eight template answers from the reader's own queries, switch ai.assistant off by default) until Phase 6 builds the assistant of module M15. Then it is built on a separate AgentRuntime adapter, not on AiModelClient, mock first, with ai.assistant as its kill switch and a probe through healthOf. The real Copilot Studio adapter is written only against a real environment and only with the delegated permission. The page rule is fixed now: a figure appears only in a card the API built from the caller's own queries, with its record link; the agent's words are shown as the agent's and never as a record; an answer that cites no record says so.

**Why.** No agent exists to connect to and none can be reached, so a mock-only seam gives the owner nothing he asked for, and a seam drawn before its first real counterpart is usually drawn wrong (0019 itself says both Microsoft pages are to be read again first). Today's Ask is the one form that cannot leak a walled record (SEC-8.5) or state an unsourced figure (rule 10, SEC-8.4). docs/09 puts the assistant in Phase 6, after Phases 4 and 5.

**Set aside.** 0019's proposal now (adapter, mock and the Ask panel moved): a medium build of API routes, preview simulation and journeys with nothing real behind it. Extending AiModelClient: a conversation has no schema to validate against.

**Stands as built.**

**The record to correct.** docs/decisions/0019-microsoft-365-integration.md Proposal 3 (line 35) and line 53: decided, built with M15 in Phase 6, with the page rule. docs/09_ROADMAP_AND_BACKLOG.md line 64 names the AgentRuntime adapter.

## PL-4. Where does the AI run (shape A, B or C of decision 0019), and does a model served from the firm's own Azure tenant count as inside its Microsoft 365 ecosystem?

**Decided.** The code stays neutral to the three shapes and the build does not ask. Typed work (tagging, extraction, commentary) stays in packages/ai behind AiModelClient with schema validation, redaction, evals and staging, whichever backend serves it. Conversation goes behind AgentRuntime when Phase 6 builds it (PL-3). Shape A is the working assumption. Choosing A, B or C at merge is one adapter and the agentModels setting, named by the firm's IT under SEC-8.1 at gate G0. If the firm picks B, its Copilot Studio prompts are called through an AiModelClient adapter and must pass the same eval sets before use (SEC-8.8).

**Why.** What the firm means by its own ecosystem is its fact, but no line of the prototype depends on it: the mock is the default, agentModels is config, and both seams hold in every shape. Rules 4 and 5 and SEC-8.4, 8.6 and 8.7 bind all three shapes alike, so a figure reaches a record only through staging and a person whichever is chosen.

**Set aside.** Picking a shape now: B would move prompts out of versioned, evaluated code on a guess. Leaving it as the owner's question: nothing waits on the answer.

**Stands as built.**

**The record to correct.** docs/decisions/0019-microsoft-365-integration.md line 37 ('for the firm to choose') and questions 1 and 2 (lines 68 and 69): decided as shape neutral with A the working assumption. docs/10_DATA_CLEARANCE.md section 4 gains one line: IT names the approved model endpoint and where conversational agents run (SEC-8.1). docs/handoff/README.md line 132 no longer lists the four questions as blocking.

## PL-5. What should Power Apps do with Portfolio Beach, and are the plans that allow custom connectors and Copilot Studio available?

**Decided.** Power Apps, Power Automate and Copilot Studio get read access only, through the connector document of PL-2, acting as the signed-in user. No write in the first version; any later write goes to staging endpoints only. Nothing in Portfolio Beach may depend on a Power Platform or Copilot Studio plan being present, so the build adds no licence. Whether the firm holds the plans is one line of the merge checklist, not a blocker for any build.

**Why.** Read only as the user is the narrowest use and gives no path wider than the web app (SEC-5.2, SEC-5.3, rule 5). A paid licence is on the ask-before list, so the build takes the design that needs none; the product is right whether the plans exist or not.

**Set aside.** Read plus staged writes now: wider, and nothing asks for it. Treating the licence question as blocking: no build depends on it.

**Stands as built.**

**The record to correct.** docs/decisions/0019-microsoft-365-integration.md question 3 (line 70) and line 62: decided as read only. docs/10_DATA_CLEARANCE.md section 4 gains one line: confirm the Power Apps or Power Automate plan for custom connectors and the Copilot Studio licence before any team app or agent is built on the connector.

## PL-6. Will there be a development tenant, and what stands in for one until then?

**Decided.** No tenant is assumed, waited for, or ever connected from this repository. Stand-ins: tokens signed in the test with a made-up issuer (PL-1), the generated connector document (PL-2, Phase 6) and a mock agent (PL-3, Phase 6). The three checks only a real tenant can give are written as lines of the merge checklist for the firm's IT, each with what passing looks like: one real sign-in (a token the API accepts and one it refuses), one import of the connector document with a read that returns only what the caller may see, one agent conversation as a signed-in user. The two preview pages 0019 relies on are read again before each adapter is written.

**Why.** Whether a tenant will exist is the firm's fact, but nothing buildable waits on it, and CLAUDE.md section 3d and SEC-17.1 forbid any connection from here. A written checklist makes the three unprovable things explicit instead of implied.

**Set aside.** Waiting for a tenant before building anything of 0019: stops the server half of sign-in, which needs none. A sandbox tenant set up by the owner: the session still could not connect to it.

**Stands as built.**

**The record to correct.** docs/decisions/0019-microsoft-365-integration.md line 55 and question 4 (line 71): decided. docs/10_DATA_CLEARANCE.md section 4 gains the three lines above. docs/handoff/README.md line 132.

## PL-7. How are agents and apps made in Copilot Studio and Power Apps kept as reviewable files, given rule 8?

**Decided.** Nothing is laid out now: no folder and no pipeline step. The rule is fixed for the day an asset exists: any Copilot Studio agent or Power App that Portfolio Beach depends on lives in this repository as files (the Power Platform CLI's agent workspace, packed into an unmanaged solution and imported by a pipeline), changes only by pull request, and a portal edit counts only once it has been pulled into one. Portal only is refused. The connector document is always generated, never edited. Before anything depends on the round trip it is tried in a development environment, and what does not survive it is listed in the record. Apps the team builds for itself over the connector are the team's and stay outside the repository.

**Why.** Rule 8 and SEC-16.2 already settle the principle. A folder and a pipeline step that cannot be run here are unproven scaffolding, and no asset exists to keep.

**Set aside.** Laying out the folder and step now: nothing could run it. Exported solution files committed after each portal edit: the portal stays the source and the repository trails it. Portal only: breaks rule 8.

**Stands as built.**

**The record to correct.** docs/decisions/0019-microsoft-365-integration.md Proposal 5 (line 47): 'would be kept' becomes the rule above, with 'nothing is laid out until an asset exists'.

## PL-8. What is done about Cloudflare's own build failing on every push to a branch other than main?

**Decided.** Branch builds are not wanted, and the build runs no experiment to make them pass. The check 'Workers Builds: portfolio-beach' is not part of the gate and is never to be made a required check. Until branch builds are switched off, a red mark from it on a pull request says nothing about the change. wrangler.toml is left as it is: no preview_urls and no workers_dev line is added.

**Why.** The site publishes from main only. A branch build that passed would upload unmerged content to the Worker as a version or at a public preview address, which is more exposure, not less. The only switch is in Cloudflare's dashboard (Cloudflare Workers Builds documentation, Build branches: Settings, Build, Branch control), and no file in the repository controls it. It still failed on pull request 24 on 2026-11-19.

**Set aside.** Setting preview_urls or workers_dev and reading pass or fail on GitHub: either publishes more, and the cause would still be a guess. Reading the failed build's log: only worth it if previews were wanted.

**With the owner.** In the Cloudflare dashboard, on the Worker: Settings, Build, Branch control, switch off builds for branches other than main. Only the account holder can, and no file in the repository can do it. Until then every pull request carries a red check that is not a gate, which teaches readers to ignore red checks.

**The record to correct.** docs/decisions/0015-public-site-and-hosting.md lines 61 and 62 ('the choice is the owner's'): decided, branch builds off, one setting. apps/site/README.md, Publishing ('Other branches do not publish. Cloudflare builds them as previews at their own addresses'): they are not wanted and fail today. docs/16_GITHUB_AND_CLAUDE_CODE_CLOUD.md section 2 gains one sentence: the host's check is not a gate and is never required. docs/handoff/README.md lines 99 and 130.

## PL-9. Which domain does the site publish to, and should the repository name a domain at all?

**Decided.** The domain stays where it is: the one routes line of wrangler.toml, and the site stays on the domain the owner named. The repository names it because it is configuration, kept as code in one place. When the owner names another domain, that line is the whole change, followed by the dry run of the deploy.

**Why.** Rules 8 and 9 are both met by the one line. A domain is public by its nature, since it is the site's address, so naming it in a public repository tells nobody anything the site does not. It is a personal detail of the owner, not employer information. The site is right whichever domain he names later.

**Set aside.** routes = []: takes the live site off the domain the owner chose. A domain held only in the Cloudflare dashboard: a manual portal setting against rule 8, and what a deploy without a routes line does to it is unverified.

**Stands as built.**

**The record to correct.** docs/decisions/0015-public-site-and-hosting.md line 24 ('No domain, account, zone or secret is in the repo') marked as replaced by the amendment at line 51. docs/SESSION_LOG.md lines 296 and 310: the item is closed as decided.

## PL-10. Does the public site stay hidden from search engines, or is it made findable?

**Decided.** It stays hidden. SITE.findable remains false, and the build never sets it true. Only the owner turns that switch. docs/16 section 5 says why in one sentence, in the same edit as PL-11.

**Why.** Least exposure for a prototype held outside the employer's environment (docs/16 section 1); a test and the site check already assert the tag on the landing page, the 404 page and the demo's entry page.

**Set aside.** Making it findable: wider exposure that nothing asks for.

**Stands as built.**

**The record to correct.** docs/16_GITHUB_AND_CLAUDE_CODE_CLOUD.md section 5 gains: the site asks search engines not to list it, and the switch is the owner's. docs/SESSION_LOG.md line 98: closed as decided.

## PL-11. The guide says the prototype has no cloud deployment, yet Cloudflare publishes the static site on every push to main: is the guide's text brought in line, and where?

**Decided.** Amend docs/16 section 5, title and text, to name the one exception: the static website (the pages, generated media and recorded demo of apps/site, synthetic data only) is published by Cloudflare's own build on each merge to main, the merge being the human approval, by the owner's choice recorded in decision 0015. A session still never deploys, and the application (API, database, identity) is deployed nowhere. CLAUDE.md is not edited by the build.

**Why.** docs/16 is the build's to keep true, and today it tells a reader something false. CLAUDE.md is the owner's file; read for sessions and for the application its two sentences still hold, since a session cannot merge and so cannot publish. SEC-17.2 and the Azure parts of SEC-17.5 are not touched by a static host.

**Set aside.** Leaving the texts: the record stays wrong. Editing CLAUDE.md: not the build's to change. Going back to publishing from GitHub Actions: the owner replaced it, and it needs the host's secrets in GitHub.

**Stands as built.**

**The record to correct.** docs/16_GITHUB_AND_CLAUDE_CODE_CLOUD.md lines 38 and 39: the title becomes 'Deployments: none of the application; the static website from main', and the paragraph names the exception with a pointer to decision 0015. docs/decisions/0015-public-site-and-hosting.md line 54 gains 'docs/16 section 5 says so since 2026-11-25'. CLAUDE.md sections 3d and 5 are left as they are.

## PL-12. When is the site's generated media made again, where, and how is it stored?

**Decided.** Storage stays as built: the media is committed under apps/site/media, in a commit that holds nothing else. No Git LFS, no second branch, no publish from Actions. It is made again (a) once now, as the last step of the UI pass's close, after the brochure sources and the recordings' title cards take the new look; (b) after that at the close of each roadmap phase, in the same pass as the recorded demo of the exit journey docs/09 already asks for; (c) between those only when a picture shows something the tool no longer does. Never only because a feature was added. It is made in a development session from a clean tree at the commit to be merged, with the full site build and then its check. site.yml stays the by-hand proof that the full build works on a clean runner, not the source of what is committed. Each media manifest records the commit it was made from.

**Why.** Cloudflare's build cannot run a browser, so the pictures must be in the tree it clones. Each pass adds about 26 MB to history, so passes are tied to few, named events. After the UI pass every picture shows a look the tool no longer has, so one pass is due. A recorded source commit turns 'is it stale' into a fact.

**Set aside.** After every feature: tens of megabytes each time for pictures the page does not need. Git LFS or a media branch: unverified against the host's build, and LFS can bill for bandwidth. Committing from Actions: needs a workflow token that can write to main. Leaving it stale with a note: the page would keep showing a product that no longer looks like that.

**To build** (small; website, documents). Site: apps/site/scripts/capture-screens.mjs, record-demos.mjs and make-brochures.mjs write sourceCommit, and whether the tree was clean, into their manifest.json; apps/site/scripts/check-site.mjs prints that commit and reports, without failing, how many later commits touch apps/web/src when git history is at hand; a test in apps/site/src/site.test.ts reads the field. The one pass now: restyle apps/site/brochures/brochure.css and apps/site/scripts/lib/demo-overlay.mjs first (they still paint the old scene), run 'pnpm --filter @pb/site build' then 'check' from a clean tree, commit apps/site/media alone. Docs: apps/site/README.md ('The media is generated by script, and committed') and docs/16 section 5 state the three events.

**The rule the product applies.** The site check says by itself how old the media is: it reads sourceCommit from the three manifests and counts later commits under apps/web/src. It needs git history; without it, it says so. It reports and never fails the build; whether to run a pass early is the session's call under event (c).

**The record to correct.** apps/site/scripts/make-brochures.mjs line 4 ('generated, never committed') corrected. docs/decisions/0015-public-site-and-hosting.md line 52 ('regenerated in a development session when the tool changes') gains the three events. docs/handoff/README.md section 7 and docs/handoff/ui-pass-plan.md section 8 item 3 point to the rule. docs/SESSION_LOG.md: the 'media pass for a later session' items are closed against it.

## PL-13. Is the separately published private preview of the demo kept up, and when is it republished?

**Decided.** Both outlets stay, each with one job. The site's demo is main. The private artifact is the head of the open pull request, so the owner can look before he merges. The session republishes the artifact, without being asked, each time a pull request that changes what the preview is built from is marked ready for review, and again when its head changes before the merge, after the preview build and its probe pass. The pull request names the artifact version and the commit it was built from, or says 'not republished' with the reason. 'Changes what the preview is built from' is the same path rule as the browser suite of PL-16. The site's own private preview follows the same rule when apps/site changed.

**Why.** The session cannot merge and branch previews on the host are not wanted (PL-8), so the artifact is the only way to show unmerged work. Tying it to the pull request head ends the drift between two outlets and the wait for the owner to ask.

**Set aside.** Retiring the artifact: the owner would merge blind. After every feature commit: noise, and most commits are not review points. On request only, as today: a person asks for what the system can do itself.

**To build** (record; documents). Docs: docs/handoff/README.md section 3 and docs/16_GITHUB_AND_CLAUDE_CODE_CLOUD.md section 4 state the rule; .github/pull_request_template.md gains one line under 'Tests and evidence': 'Preview: artifact version and the commit it was built from, or not republished and why'.

**The record to correct.** docs/SESSION_LOG.md line 351 ('republished once this work is merged or the owner asks for it sooner'): replaced by the rule. docs/handoff/README.md line 16 (the artifact's version and source commit) kept current by the same rule.

## PL-14. Are the web app's routes split into chunks now, or is one large entry script acceptable for the prototype?

**Decided.** One entry script is acceptable for the prototype; no route is split now. Splitting is taken up in Phase 6 with the performance budgets of docs/17 section 8, and done then if a page misses its budget when measured. The three analytics tabs that already load on demand stay as they are.

**Why.** No rule asks for it and nothing has been measured: pnpm test:perf is a Phase 6 stub. The entry script is 2,420,151 bytes, 651,823 compressed, which an internal tool on a firm network carries. Splitting sixteen routes changes loading states on every page and the timing of every browser journey, a real cost against an unmeasured gain. The lazy analytics chunks show the mechanism already works from a sub-path, so doing it later costs no more.

**Set aside.** Splitting every route now, or only the heavy areas: plausible, but unmeasured, and it would unsettle the timed browser suite for the public demo's first load alone.

**Stands as built.**

**The record to correct.** docs/09_ROADMAP_AND_BACKLOG.md Phase 6 gains one line: the budgets of docs/17 section 8 are measured, and the web entry script (2.4 MB, about 650 kB compressed on 2026-11-25) is split by route if a page misses its budget. docs/SESSION_LOG.md line 96: closed with a pointer to it.

## PL-15. The repository is public while every record says private and never public: what does the record say now, and what follows for the checks and for what is exposed?

**Decided.** The rule does not move: SEC-17.5 and docs/16 line 7 ask for a private repository, and no record is edited to say public is acceptable. The record states the fact: public since 2026-11-18 15:33 UTC by the owner's setting, still public when read on 2026-11-25, an open deviation that only the owner can end. Until then the build behaves as it must anyway: every commit, pull request text and comment is written as readable by anyone (rules 1 and 2), and CI stays right in both states, which ci.yml already is (CodeQL and dependency review when public, the free checks always). Nothing else changes.

**Why.** Principle a: no decision relaxes a SEC id, so the build can neither call the state compliant nor change it. A record that says private while the repository is public is false, and a false record is worse than a stated deviation. The workflow was read and handles both states; pull request 24 ran CodeQL and every job green on 2026-11-19.

**Set aside.** Recording public as accepted because the data is synthetic: relaxes SEC-17.5. Paid code security on a private repository: a paid licence. Saying nothing until it is private again: leaves the record wrong for as long as that takes.

**With the owner.** Set the repository back to private, or move it into the employer's organization (docs/16 section 1). It is a GitHub setting only the owner can change, and SEC-17.5 is unmet until he does. Because the history has been readable by anyone since 2026-11-18, he also runs scripts/check-employer-data.sh with his local deny-list over it; that list exists on his machine only. Going private brings back the Actions allowance, and PL-16's change is what keeps the gate inside it.

**The record to correct.** docs/decisions/0016-security-checks-on-a-private-repository.md: an amendment dated 2026-11-25 with the facts above, and a dated note at line 81 ('private visibility kept'). docs/16_GITHUB_AND_CLAUDE_CODE_CLOUD.md line 7: the rule stays, with 'State read 2026-11-25: public since 2026-11-18, a deviation recorded in decision 0016'. docs/handoff/README.md line 96: the date of the last reading. SECURITY.md, README.md line 6, LICENSE and docs/05 keep their wording: they state the rule.

## PL-16. How much of CI runs on every push, and what counts as the gate when GitHub will not start the jobs?

**Decided.** (1) The gate is GitHub's CI on the head commit of a pull request that is not a draft: guard, ci, security, and e2e where it applies. Nothing run in a session replaces it. (2) A draft pull request is a backup: on it only guard runs. Marking it ready for review starts ci and security, and they run on every push after that and on main. (3) e2e runs only on a pull request that is not a draft and has at least one changed file outside a skip list: docs/**, any *.md, prompts/**, apps/site/**, .github/ISSUE_TEMPLATE/**, .github/pull_request_template.md, LICENSE. If the list of changed files cannot be read, e2e runs. The skips are conditions on jobs, so a skipped job reports success to a required check. (4) pnpm check:all becomes the same commands as the guard and ci jobs, with a test that fails when the two drift. (5) When GitHub starts no job, the pull request waits. The session writes its own run of the gate commands into the pull request, headed 'run in the session, not by CI', with the commit. Merging on that is an exception only the owner takes, noted in the session log; the build never calls it a pass.

**Why.** SEC-16.2 and SEC-17.3 make CI the gate for code an agent wrote, and the author's own run cannot stand in for it without one party doing two parties' work. The repository must go private again (SEC-17.5), where a personal account has about 2,000 included minutes a month: one full run is about 42 minutes, 32 of them the browser suite, and the last pull request took 78 pushes in three working days. Pull request 24 changed documents only and still ran the browser suite for 32 minutes. Drafts running guard alone keep 'commit and push often' at about a minute a push. GitHub's documentation (Troubleshooting required status checks) says a job skipped by a condition reports success, while a workflow skipped by a path filter stays pending.

**Set aside.** Leaving every job on every push: free only while public, which is the state to leave. A workflow-level path filter: required checks would hang as pending. Moving the accessibility tests to a schedule: docs/12 makes them a merge gate. Splitting the suite across parallel jobs: untested for order between spec files. A local run as the stated gate: the author would be verifying the author.

**To build** (small; CI, documents). CI: .github/workflows/ci.yml: pull_request types opened, synchronize, reopened, ready_for_review; guard gains a step that runs 'node tools/ci-scope/src/cli.mjs' over the pull request's changed files (the merge commit against its first parent; commit ids passed through env, never a branch name in a script) and exposes output e2e; jobs ci and security get 'if: github.event_name != \'pull_request\' || github.event.pull_request.draft == false'; job e2e gets 'needs: [guard, ci]' and runs only for a pull request that is not a draft with the guard's e2e output true. New tools/ci-scope (a vitest project like tools/dependency-check): the skip list as one constant; tests first: documents only false; documents plus one source file true; site only false; a workflow file true; an empty list true. A test that reads ci.yml and package.json and fails when a command of the guard or ci job is missing from check:all. package.json: check:all gains 'pnpm --filter @pb/worker-py lint', 'pnpm test:rls', 'pnpm test:workflows', 'pnpm test:calc' and 'pnpm test:evals' in CI's order. Docs: docs/12 section 5, docs/16 section 4 (open as a draft, mark ready when the slices are done and the local run passed), docs/handoff/README.md sections 5 and 6.

**The rule the product applies.** CI decides by itself whether the browser suite applies to a pull request: not a draft, and at least one changed file outside the skip list. It needs the list of changed files; when that cannot be read, the suite runs. Nothing goes to a person.

**The record to correct.** docs/12_TESTING_AND_QUALITY.md line 41 ('required on PRs that touch the web app or report engine'): the exact rule. docs/16_GITHUB_AND_CLAUDE_CODE_CLOUD.md lines 22 and 33. docs/handoff/README.md lines 96 and 97 and the gate list of section 6. docs/SESSION_LOG.md line 328: closed. The stoppage of 13 to 18 November is written into decision 0016's amendment (PL-15), since no file under docs records it.

## PL-17. Who pins the workflow actions to full commit SHAs, and is the pin then checked in CI?

**Decided.** The build pins them now, and CI checks the pin. Every 'uses:' in .github/workflows/ci.yml and site.yml becomes owner/repo@<full 40 character commit> with the tag as a trailing comment, the commit being the one the tag used today points to (the peeled commit of an annotated tag), resolved with git ls-remote. The versions do not change in this step; version bumps stay Dependabot's pull requests. 'bash scripts/pin-actions.sh --check' runs in the guard job and fails on any 'uses:' that is neither a local path nor a full 40 character commit.

**Why.** SEC-17.5 and SEC-10.5 are musts and the only reason given for waiting was that the sandbox could not resolve tags; it can: git ls-remote answered from here on 2026-11-25 for actions/checkout, astral-sh/setup-uv and github/codeql-action, peeled lines included. A full commit SHA is the one immutable way to name an action (GitHub's security hardening guidance for Actions; OpenSSF Scorecard, Pinned-Dependencies). Without the check in CI the pin decays with the next edit; today's --check also misses '@main', since it only matches '@vN'.

**Set aside.** The owner running the script on a signed-in machine: a person asked for what the build can do. Pinning without the CI check: nothing keeps it. Waiting for the move to an organization: leaves a must open for no reason.

**To build** (small; CI, documents). CI: every 'uses:' line of .github/workflows/ci.yml and .github/workflows/site.yml rewritten as above; the header comments of both files drop 'run on a signed-in machine'; the guard job gains 'bash scripts/pin-actions.sh --check' after checkout. scripts/pin-actions.sh: resolve with 'git ls-remote --tags' in place of 'gh api'; --check fails on a tag, a branch or a short SHA and passes a full commit and a local path; a '--paths <dir>' option so it can be tried on fixtures. Tests first: a vitest that runs --check over fixture workflow files (tag, branch and short SHA each fail; a full commit and ./local pass), in the way tools/synthetic's test runs check-employer-data.sh. Docs: docs/09 P0-3, docs/16 section 2.

**The record to correct.** docs/09_ROADMAP_AND_BACKLOG.md line 9 (P0-3: 'SHA pinning needs bash scripts/pin-actions.sh on a signed-in machine') and line 18 (status: pinning is no longer an open owner action). docs/16_GITHUB_AND_CLAUDE_CODE_CLOUD.md line 15 gains: the setting that allows only pinned actions is switched on after one green run with it, since an action that calls another by tag can be refused by that setting. scripts/pin-actions.sh lines 3 and 4. docs/SESSION_LOG.md lines 37, 65 and 97: closed.

## PL-18. Which repository settings are still to be applied on GitHub, and exactly which checks should the main branch require?

**Decided.** Main requires four checks, named as GitHub reports them: `employer-data and style guard`, `ci`, `security`, `e2e`. Never `CodeQL` and never `Workers Builds: portfolio-beach`. The build commits the ruleset as a file the owner imports in one step, `.github/rulesets/main.json`: target the default branch, block deletion and force pushes, require a pull request with 0 approvals and resolved conversations, require the four checks from GitHub Actions, branches need not be up to date, merge commits only, empty bypass list. Not switched on while there is one human: required approvals, required code owner review, a required code scanning result. docs/16 section 2 becomes the owner's one pass, in order: import the ruleset; Dependabot alerts and security updates on; secret scanning with push protection and private vulnerability reporting on where GitHub offers them (on a personal account, only while public); workflow token read only and 'Actions may approve pull requests' off; 'require actions pinned to a full SHA' only after the pins have merged (PL-17). If e2e is ever narrowed (PL-16) it is narrowed with a job-level `if`, never a workflow `paths` filter. Applying the settings is the owner's act; nothing in the build waits on it.

**Why.** SEC-17.5 and SEC-16.2 ask for branch protection and a CI gate, and today nothing enforces either: main read as unprotected on 2026-11-25, and pull request 24 was merged 24 minutes before its e2e run finished. Anthropic's documentation says the session's GitHub proxy does not limit which branches a push can update and points to rulesets for that, so the ruleset is the real control behind 'Claude never pushes to main'. GitHub Docs: a job skipped by `if` reports Success for a required check, a workflow skipped by a path filter stays Pending and blocks the merge, so all four can be required. CodeQL is absent on a private repository and the Cloudflare check fails for reasons outside the code. An approval count of 1 would block every merge, because session pull requests are opened under the owner's own account and nobody can approve their own.

**Set aside.** (a) `ci` and `security` only: leaves the browser suite out of the gate, which is how pull request 24 merged before e2e ended. (d) Unprotected while solo: relaxes SEC-17.5 and leaves main open to a direct push. Requiring CodeQL or the Cloudflare check: a check that can be absent hangs every merge.

**To build** (small; CI, documents). ci: add `.github/rulesets/main.json` in GitHub's ruleset import format with the rules above. docs: docs/16 section 2 rewritten as the ordered one-pass list with the four exact check names and the three things not to switch on; SECURITY.md line 5 says private vulnerability reporting exists only while the repository is public, otherwise report to the owner directly. No workflow change.

**The record to correct.** docs/16 line 13 (`ci`, `security` becomes the four names) and line 14; docs/09 line 7 (P0-1 stays unchecked: 'ruleset file committed, the import is the owner's') and line 18; docs/10 line 16 ('Secret scanning with push protection is on' becomes 'on while public; not offered on a private personal repository, where the guard's secret patterns are the scan'); docs/handoff/README.md section 8 gains 'import the ruleset and make the settings pass, docs/16 section 2'.

## PL-19. Is a data-flow static analysis added beside the lint rules, now that CodeQL runs only while the repository is public?

**Decided.** No new analysis tool. The class the lint rules miss is closed with rules and tests the repository owns. (1) In `eslint.config.js`, product code may not call `replace` with a string pattern or a pattern without the `g` flag (the first-occurrence replace behind incomplete escaping) and may not match HTML tags with a pattern, except on a line that carries a one-line reason. (2) Every function that escapes or sanitises text (the currency formatter, the site's preview fragment, the HTML, CSV, XLSX and PDF text writers) gets a property test that no input leaves an unescaped character through. (3) The new rules are run over the pre-fix versions of the five old findings and must raise all five, as decision 0016 showed for the other three. CodeQL stays in the workflow and runs wherever GitHub offers it; it remains the data-flow analysis, and decision 0016 keeps saying plainly that lint rules are not.

**Why.** SEC-10.4 is a must and private visibility (SEC-17.5) switches CodeQL off, so the check has to hold in both states and inside a session with no rule download. Semgrep's rules cannot be vendored: the Semgrep Rules License v1.0 does not allow distributing them and this repository is public; fetching them at run time needs a host the session cannot reach, which is the owner's setting. A property test on the escaping function proves the escaping itself, which no pattern scan does.

**Set aside.** (a) Leave it: the next finding of that kind is unflagged the day the repository is private again. (b) Vendored Semgrep rules: the licence forbids distributing them. (c) Semgrep with a wider network: the owner's setting and a new tool. Home-made taint rules in Semgrep: they find only what was thought of, the same weakness as lint, plus an LGPL tool to maintain.

**To build** (medium; CI, pages, API, website, documents). ci: two `no-restricted-syntax` selectors in `eslint.config.js` for product code (tests, scripts and fixtures exempt as in 0016); about 30 call sites rewritten to `replaceAll` or a global pattern, or given a reason (16 string patterns and 14 non-global patterns counted today). web, api, site and packages: fast-check property tests beside `formatMoneyMIn` (apps/web/src/lib/format.ts), apps/site/src/render/artifact.ts, the CSV exports of the API, packages/xlsx and packages/pdf. docs: decision 0016 records the demonstration (5 of 5 old findings raised).

**The record to correct.** docs/decisions/0016 line 22 (option 4 'left out for now' becomes 'set aside: the rules' licence does not allow vendoring them into a public repository') and line 51 ('the next one of that kind would not be flagged' becomes what the new rules and property tests cover and what only CodeQL covers).

## PL-20. Should the licence check also read the Python worker's packages?

**Decided.** Yes. `pnpm check:licenses` reads the Python worker too. tools/dependency-check gains a reader of the worker's installed environment (each `*.dist-info/METADATA` under apps/worker-py/.venv: `License-Expression`, else `License`, else the licence classifiers mapped to SPDX ids) and passes each package through the same `classify` with the same deny list. A licence it cannot read is reported as unknown, never passed. A missing environment is an error, not a pass. The security job runs `uv sync --project apps/worker-py --frozen` before the check.

**Why.** SEC-10.4 and docs/17 section 10 make no exception for Python, and docs/13 puts PDF parsing and Office generation in Python workers. PDF libraries are where an AGPL licence most often arrives (PyMuPDF, for example), so the gate must exist before that dependency is chosen, not after. Reusing `classify` keeps one licence rule in one place.

**Set aside.** (a) Leave it: true for today's 15 tooling packages, wrong on the day the first document library is added. (c) A licence lister through uvx: a second tool with its own matching rules and a network fetch on every run.

**To build** (small; CI, documents). ci: `tools/dependency-check/src/python.mjs` (the reader) and a `--python apps/worker-py/.venv` flag in `tools/dependency-check/src/cli.mjs`, used by the `check:licenses` script in the root package.json; tests in `licenses.test.mjs` with fixture METADATA files for the three forms, an unreadable one and a denied one; `.github/workflows/ci.yml` security job gains the `uv sync` step before `pnpm check:licenses`. docs: decision 0016.

**The record to correct.** docs/decisions/0016 line 53 ('Python licences are not read' becomes how they are read) and line 62 (the verification line counts both sides).

## PL-21. When do the dependency audits run, and what makes sure a listed audit exception is removed once a fixed version exists?

**Decided.** The two audits run in three places: on every pull request (as now), on every push to main, and once a week on a schedule. A new check, `pnpm check:audit:exceptions`, runs wherever the audits run and fails when a listed exception is stale: (1) the advisory is no longer reported for the installed tree, or (2) a fixed version is published and every installed package that depends on the affected one accepts it. It names the line to remove. `auditConfig.ignoreGhsas` in pnpm-workspace.yaml stays the one list, each entry with its reason.

**Why.** An advisory lands on code nobody changed, so a check tied only to pull requests misses it in a quiet week (SEC-10.4; OpenSSF Scorecard, Vulnerabilities). Decision 0016 promises an exception is 'removed when a fix can be installed' and nothing keeps that promise today: the data on hand (the audit's answer and the installed packages' own ranges) settles it, so the system should notice, not a person. Cost on a private repository is about two runner minutes a week (the security job took two minutes on 2026-11-19).

**Set aside.** (a) Manual: the list goes stale silently. A review-by date on each exception: turns CI red by the calendar on an unrelated change, where the data can settle the question exactly.

**To build** (small; CI, documents). ci: `tools/dependency-check/src/exceptions.mjs` with tests over recorded audit output (still needed; no longer reported; fix accepted by every dependent); root package.json gains `check:audit:exceptions` and adds it to `check:dependencies`; `.github/workflows/ci.yml` lines 100 to 103 lose their pull-request condition so the audits also run on pushes to main; new `.github/workflows/audit.yml` on a weekly `schedule` and `workflow_dispatch` that installs and runs `pnpm check:dependencies` with a read-only token. docs: decision 0016 and docs/12 section 5.

**The record to correct.** docs/decisions/0016 lines 36, 40 ('the two audits on pull requests' becomes pull requests, main and weekly) and 47; docs/handoff/README.md section 5 third bullet ('Remove each when a fixed version can be installed' becomes 'the exceptions check fails when one can be removed').

## PL-22. Should CODEOWNERS name a real reviewer now, instead of placeholder teams and paths that do not exist?

**Decided.** Yes. CODEOWNERS names the repository owner's GitHub handle (the account name in the repository's address) on every line now, lists only paths that exist, and marks the security-sensitive ones of SEC-17.3: default `*`; then `/packages/db/src/rls/`, `/packages/db/migrations/`, `/apps/api/src/auth/`, `/apps/api/src/audit/`, `/apps/api/src/capital/` (wires and tickets), `/packages/workflows/`, `/packages/contracts/`, `/packages/ai/`, `/packages/adapters/src/identity/`, `/.github/`, `/.claude/`, `/scripts/check-employer-data.sh`, `/CLAUDE.md`, `/docs/05_SECURITY.md`. The team lines and the four paths not built yet (`/apps/api/src/payments/`, `/apps/ops-agents/`, `/ops/runbooks/`, `/infra/`) stay as comments for the organization. A guard step fails when a CODEOWNERS path matches no tracked file. Code owner review is not made a required rule while there is one human (PL-18).

**Why.** SEC-17.5 asks for CODEOWNERS; today every line resolves to nobody and docs/16 line 16 says the file lists the owner, which is false. A real handle makes GitHub ask for the owner's review on pull requests he did not open (Dependabot's). SEC-17.3's second human reviewer cannot be supplied by one person: the record says so plainly, the organization move (PL-27) closes it, and reviews by agents are not counted as a human reviewer.

**Set aside.** (a) Placeholders until the move: the file has no effect and the record stays false. (b) The handle without the path fixes: keeps four lines that match nothing and the wire code unlisted.

**To build** (small; CI, documents). ci: `.github/CODEOWNERS` rewritten as above; `scripts/check-codeowners.sh` (each non-comment path must match at least one file of `git ls-files`) and a step for it in the guard job of `.github/workflows/ci.yml`; `.github/pull_request_template.md` line 26 reworded ('the owner reviews and merges; security-sensitive paths get a second human reviewer once the repository is in an organization'). docs: docs/16 line 16.

**The record to correct.** docs/16 line 16; `.github/CODEOWNERS` closing comment; `.github/pull_request_template.md` line 26 (no pb-security reviewer exists).

## PL-23. What happens to dependency updates the tooling cannot take yet, and to the Dependabot entry for an ecosystem the repository does not have?

**Decided.** No major-version pull request stays open undecided. Rule: when a major's `ci` fails, the next session either takes it in a slice of its own or adds an `ignore` for that package's major updates to `.github/dependabot.yml` with the reason and what lifts it; Dependabot then closes its pull request. Toolchain majors are tried together at each phase exit, first at the Phase 4 exit: one that passes every gate is taken and its ignore line removed. Applied now, to the code as it stands: (1) `typescript`: majors ignored (decision 0005 pins 5.9; pull request 10 fails `ci`). (2) `jsdom`: majors ignored (pull request 21 fails `ci`; the reason is copied from its job log). (3) `@types/node` goes back to the major in `.nvmrc` (22), its majors are ignored, and a test fails when `@types/node`, `.nvmrc` and `engines.node` name different majors. (4) The five GitHub Actions majors (pull requests 2 to 6, untested since 7 October) are taken by the build in one workflow-only change, pinned as PL-17 decides and proven by that pull request's own run; actions are grouped into one weekly pull request from then on. (5) The `docker` entry is removed until a Dockerfile exists. (6) The worker's entry changes from `pip` to `uv`, the ecosystem that reads `uv.lock`. Merging pull request 23 (minor and patch, every check green) is the owner's act.

**Why.** SEC-10.5 asks for pinned, reviewed versions: an open pull request that nobody can take is neither. Since 2026-11-19 `@types/node` 26 sits on a Node 22 runtime, so code can compile against calls Node 22 does not have; the types follow the runtime, and a test keeps them together. A watch on an ecosystem with no manifest only produces errors, and a `pip` watch does not update a uv lock. Each stale pull request also costs a run of about 40 minutes when it is rebased.

**Set aside.** (a) Leave them open. (c) Take TypeScript 6 now: its `ci` fails, and a compiler major is a planned slice with every gate, not a side effect. Asking the owner to comment a rebase on five pull requests: the build can make the same change itself and prove it.

**To build** (small; CI, configuration, documents). ci: `.github/dependabot.yml`: `ignore` entries for `typescript`, `jsdom` and `@types/node` majors, each with a comment naming the reason and what lifts it; `docker` entry removed; `pip` becomes `uv` for `/apps/worker-py`; a group for `github-actions`. `.github/workflows/ci.yml` and `site.yml`: the five action majors. config: root package.json `@types/node` back to the 22 line with the lockfile; a test in tools/dependency-check that the three Node majors agree. docs: decision 0005 and docs/16.

**The record to correct.** docs/decisions/0005 line 19 ('Dependabot proposes updates' gains the rule for majors and the phase-exit toolchain slice) and line 12 (jsdom and Playwright versions as they stand: 30.1.3 and 1.65.0); docs/SESSION_LOG.md last entry's Dependabot item closed by reference; docs/handoff/README.md section 8 gains 'merge pull request 23'.

## PL-24. How does the work land so that a person can review it, given the 800-line target, one branch per session, and pull requests that carried tens of thousands of lines?

**Decided.** Work lands one slice at a time. (1) A slice is cut in its specification to about 800 changed lines or fewer, not counting generated files (the lockfile, apps/site/media, the OpenAPI file, preview recordings); a slice that cannot be cut that small says why before it is built. (2) When a slice's gates pass, the session opens or updates the one pull request from its branch and asks for the merge in the session log. (3) If the merge has not happened when the next slice is ready, the session carries on in the same pull request, and its description is the review guide: a first line saying how many slices it carries and that it is over the target, then one row per slice (commit range, changed lines without generated files, layers, SEC ids, gate output), so each slice is reviewed by its commit range. (4) Merge commits, never squash. (5) The session works on the branch its harness assigns; the decision record number and slice are the reference in every commit, and one GitHub issue per feature is opened by the session from the build ticket template and named in the pull request. (6) CHANGELOG.md is generated from the commits at the first versioned release (Phase 8); until then docs/SESSION_LOG.md is the change record. Pull request 18 is merged; this governs what follows.

**Why.** CLAUDE.md 3b (every pull request reviewable by a human) stays as written. What the build controls is the size of a slice, when it asks for a merge, and what the reviewer is handed, so those are fixed here; the merge itself is the owner's. One branch can hold one open pull request, so docs/16's 'one open migration pull request at a time' holds by construction. Squash merging a branch that lives on would force a reset of that branch, which the session's settings forbid; merge commits also keep the slice commits in main, and they are the review guide (SEC-16.2, SEC-17.3).

**Set aside.** (c) A branch per slice: the session keeps to the branch it is given. (b) alone, waiting for each merge: all work stops on one person's click. (d) Describe the practice and keep it: leaves pull requests of tens of thousands of lines as the norm, which is the thing rule 3b forbids.

**To build** (small; documents, CI). docs: docs/16 section 4 steps 1 to 5 rewritten as above; docs/17 section 1 ('squash merge' becomes merge commits for a session branch; CHANGELOG at the first versioned release). ci: `.github/pull_request_template.md` gains the slice table and the first-line size statement.

**The record to correct.** docs/16 lines 30 to 34; docs/17 section 1 (the lines on squash merge and CHANGELOG.md); docs/handoff/README.md sections 1 and 5 (pull request 18 is merged, not open); docs/SESSION_LOG.md size items at lines 94 and 620 closed by reference to this decision.

## PL-25. After the owner's instruction of 2026-11-18, what do the working documents say about plans, 'go', questions for the owner and the status of a decision the build took?

**Decided.** One new decision record, 0025 'Who decides what', states the owner's instruction word for word, the build's reading of it, the order of principles a to f, and the list of what only the owner can do. The working documents follow it. (1) docs/decisions/README.md: statuses stay Proposed, Accepted, Superseded; 'a draft for the owner to change' is retired as a status; the index lists every record (0001 to 0005, 0020, 0021 and 0025 are added). (2) docs/decisions/0000-template.md: Deciders says 'the owner' or 'the build under 0025'; two headings are added, 'Decided in the build, and what was set aside' (the heading 0024 already uses) and 'Only the owner' (what he must do or tell, or 'nothing'). No record keeps a section called 'Open for the owner', 'Questions for the owner' or 'Still open'. (3) prompts/01_PHASE_TEMPLATE.md: the plan is written in the specification or the decision record and the build proceeds; the session stops for 'go' only before a destructive command, a deployment, or anything on the ask-before list of CLAUDE.md section 4. (4) prompts/04_SESSION_CLOSE.md step 4 and every session log entry: two lists, 'Decided this session' (with the record) and 'Only the owner'. (5) docs/16 section 4 step 3 says the same. CLAUDE.md is not edited.

**Why.** CLAUDE.md section 4 already carries the instruction and already limits 'go' to destructive commands and deployments, while the prompts and docs/16 still tell a session to wait before coding and to hand its doubts to the owner. Two instructions that disagree produce the deferring the owner asked to end. One record to point to keeps the rule in one place; who decided belongs in Deciders, not in a fourth status.

**Set aside.** (a) Change nothing in the process files: the next session reads 'wait for go' and 'list what needs the owner's decision' and defers again. A new status 'Decided by the build': adds a word without adding a state.

**To build** (record; documents). docs: new docs/decisions/0025-who-decides-what.md; docs/decisions/README.md (status rule and full index); docs/decisions/0000-template.md (the two headings and the Deciders values); prompts/01_PHASE_TEMPLATE.md line 8; prompts/04_SESSION_CLOSE.md line 4; docs/16 line 32. prompts/00_FIRST_SESSION.md stays as it is: a first session reads everything before it changes anything.

**The record to correct.** docs/decisions/README.md line 4 and the index lines; docs/decisions/0000-template.md; the status line of 0021 (under PL-34), and of 0022, 0023 and 0019 with their 'Open for the owner' and 'Questions for the owner' sections, each rewritten by its own theme's decisions; docs/handoff/README.md section 4 (the review is no longer paused) and section 8.

## PL-26. The rule that denies reading ./data/** also blocks apps/api/src/data: is the rule narrowed, or is the code moved out of its way?

**Decided.** The code moves; the permission rule is not touched. `apps/api/src/data/` is renamed `apps/api/src/data-health/` with `git mv` (the controller keeps its file name and its two routes), the import at `apps/api/src/app.module.ts` line 35 and the comment at `apps/web/src/preview/overlay.ts` line 285 follow, and a guard step fails if any tracked source folder is named `data`. The defect itself (asOf and the stale threshold) is fixed under EE-29 in the same slice, with the ordinary tools. Until the move, no session reads or edits the file through the shell to get round the rule.

**Why.** The deny rule protects a folder of dropped data and is permission configuration, which no agent's message may change. Its collision with a source folder is an accident of naming, and a rename removes it without changing anyone's access; the rename is visible in the pull request the owner merges. The defect is still there as the log describes it (a malformed asOf silently becomes today; the threshold falls back to 75 in code), against rules 9 and 10.

**Set aside.** (a) The owner narrows the rule and (b) the owner edits the code by hand: both ask a person for what a rename settles. Reading or editing the file with shell tools while the Read rule denies it: that goes round a permission rule and is not used, whatever the file holds.

**To build** (small; API, pages, CI, documents). api: `git mv apps/api/src/data apps/api/src/data-health`; `apps/api/src/app.module.ts` line 35. web: the path in the comment at `apps/web/src/preview/overlay.ts` line 285. ci: a line in the guard (scripts/check-style.sh or the guard job) that fails when `git ls-files` lists a path with a folder named `data`. docs: the session log entry.

**The record to correct.** docs/SESSION_LOG.md line 95 closed by reference ('the folder was renamed; the rule stands'); docs/handoff/open-questions-collected.md PL-26 and the note in EE-29's context that the file can be read with shell tools.

## PL-27. Have the firm's IT and the owner's manager been told about the repository, can it live in the employer's GitHub organization now, and will the stack and the use of Claude Code be approved (gate G0)?

**Decided.** This is the owner's. Nothing in the build waits on it and nothing in the build changes with the answer: every outside system sits behind an adapter with a mock, and no employer information is in the repository. The record keeps P0-0 unchecked until the owner says it is done, and then records the date only.

**Why.** These are conversations and approvals with people at the firm (SEC-17.4, docs/10 section 4), and facts about the employer that must not enter this repository (rule 1). docs/16 and docs/10 both say to do it now, not at merge, and the repository being public on a personal account makes that more pressing, not less.

**Set aside.** (c) Wait until Phase 8: the docs say now, and SEC-17.1 rests on IT knowing. Having the build draft the message to IT: it would need facts about the firm that the repository may not hold.

**With the owner.** The owner must: (1) tell IT and his manager that the repository exists and what it is for; (2) ask whether it can be created in or transferred to the employer's GitHub organization now; (3) take the stack (docs/13), Claude Code cloud use and the model to IT, InfoSec and Legal for gate G0. Three facts only IT has, which the build's records name as 'confirmed at merge': the database estate (PL-30: PostgreSQL is built; Azure SQL would be a port), where scheduled jobs are hosted (PL-31), and the house infrastructure tool (PL-32). No build makes this moot because it is an approval by people, not a behaviour of the system.

**The record to correct.** docs/handoff/README.md section 8 gains this item (it is not listed there today) with the three facts below; docs/09 line 6 stays unchecked; when done, docs/09 line 6 and docs/10 line 32 are ticked with the date and no other detail.

## PL-28. Is the record of the Claude Code cloud environment (decision 0003) brought up to date?

**Decided.** Yes, now, from what is read and not from memory, and again at each phase exit, before gate G0, and whenever a session meets a blocked host or finds the environment differs from the record. Decision 0003 gains a dated section with: (1) what the session's own environment tool reports (network level, package managers, whether a setup script and secrets exist); (2) what Anthropic's public Claude Code pages say on network access, secrets, session lifetime and data retention, with the page names; (3) what is observed (tool versions, whether a Docker daemon answers). Of the allowed hosts it names only the ones this repository's work uses (Microsoft Learn and the published site's host) and says that the environment is shared with other repositories of the owner and holds hosts they need, without naming them, because the repository is public. It states the gap plainly: that list is wider than SEC-17.1 and docs/16 section 3 ask for, and narrowing it (an environment for this repository alone) is the owner's setting.

**Why.** 0003 was written on 2026-10-07 and three of its statements no longer hold or were never checked again: 'every session starts with scripts/cloud-setup.sh' (the environment has no setup script, so nothing runs it), the assumption that a session cannot push to main (the documentation says the proxy does not limit branches), and 'no Docker' (the documentation now says Docker is available, while no daemon answered here on 2026-11-25). CLAUDE.md 3b forbids relying on memory for a fast-moving service, and the documentation is reachable from a session.

**Set aside.** (a) Leave it until G0: the record is already wrong in ways that bear on PL-18 and PL-29. Listing every allowed host in the record: it would publish details of the owner's other work in a public repository. Having the build propose a narrower environment itself: an environment change is the owner's to start.

**To build** (record; documents). docs: docs/decisions/0003-claude-code-cloud.md gains 'Re-verified 2026-11-25' with the three parts above and the two corrections (no setup script runs cloud-setup.sh; the main ruleset, not the proxy, stops a push to main); prompts/04_SESSION_CLOSE.md gains one line ('if the environment or a blocked host differed from decision 0003, update it'); docs/16 line 23 names the re-check points.

**The record to correct.** docs/decisions/0003 lines 2 (status: re-verified date), 9 to 11 (network, Docker, secrets as read), 14 ('Every session starts with scripts/cloud-setup.sh' becomes how the check is installed under PL-29) and 16; docs/16 line 22 ('Docker may not be available') and line 23; docs/handoff/README.md section 8 gains 'optional: a network environment for this repository alone'.

## PL-29. Does the employer-data check run with the real deny-list anywhere, and is the pre-push hook part of a cloud session?

**Decided.** The hook becomes part of every clone that installs dependencies, and the deny-list pass is tied to the review. (1) A tracked hook, `.githooks/pre-push`, runs `scripts/check-employer-data.sh` and blocks the push on a finding. `scripts/install-hooks.sh` sets `core.hooksPath` to `.githooks`, and the root package.json runs it from `prepare`, so `pnpm install` installs the hook in a cloud session, on a laptop and in CI alike, with no environment setting. (2) The check says which pass it made: 'deny-list: N terms checked' when `config/local/denylist.txt` exists, 'deny-list: not present here, generic patterns only' when it does not, so a cloud or CI pass is never mistaken for the full one. It never prints a term. (3) The pull request template gains a reviewer line: the employer-data check was run with the local deny-list on this head. Creating the deny-list and running that pass stay the owner's: the list holds the very terms that may not be in the repository or a session.

**Why.** SEC-17.7 asks for the check before every push and in CI. In a cloud session today it runs in CI only: no hook is installed, and the environment has no setup script, so `scripts/cloud-setup.sh` does not run by itself. With the repository public, a push is published the moment it lands, so the check must come before it. The one pass the system cannot make is attached to the one act only a person performs, the review and merge.

**Set aside.** (a) Leave it as designed: the before-push half of SEC-17.7 is unmet in sessions. Installing the hook through an environment setup script or a session-start hook in `.claude/settings.json`: both are the owner's settings, and `prepare` needs neither. Bringing the deny-list to CI as a secret: it would put the real terms in a system the firm does not manage (rule 1).

**To build** (small; CI, documents). ci: new `.githooks/pre-push` (executable); `scripts/install-hooks.sh` sets `core.hooksPath` and writes nothing into `.git/hooks`; root package.json `"prepare": "bash scripts/install-hooks.sh || true"`; `scripts/check-employer-data.sh` prints the deny-list line (lines 33 to 42 and 65); `.github/pull_request_template.md` gains the reviewer line. docs: docs/10 section 2 and docs/16 section 3b.

**The record to correct.** docs/10 line 14 (the hook is installed by `pnpm install`) and line 15; docs/16 lines 25 to 27; docs/decisions/0003 line 14; docs/handoff/README.md section 8 gains 'create config/local/denylist.txt on your machine and run the check before each merge'; docs/SESSION_LOG.md lines 38, 65 and 97 closed by reference.

## PL-30. Is the database engine decided as PostgreSQL, or does decision 0002 stay Proposed until the firm's IT says whether Azure SQL fits better?

**Decided.** PostgreSQL is the engine: decision 0002 becomes 'Accepted for the prototype; re-confirmed with IT at merge', as 0001 reads. No engine-neutral layer is built. The record says truthfully what a move to Azure SQL would be: a port of the access policies, triggers, history tables and security-definer functions in packages/db and of the Postgres SQL in the API's read models, with the access matrix re-proven, not a setting.

**Why.** The code is PostgreSQL only and its controls are proven on it: 23 SQL migrations with row-level security, and 22 API source files that write Postgres SQL directly, so 0002's sentence that Postgres-only features stay inside packages/db is not how the code stands. docs/02 already names PostgreSQL the system of record, and Azure runs it as a first-party service inside the firm's tenant, so the choice does not leave the Microsoft boundary. Which estate IT prefers is asked at G0 (PL-27) with the cost of a port stated.

**Set aside.** (b) Keep it Proposed: the record would say undecided about the layer every control rests on. (c) An engine-neutral layer now: it would mean giving up row-level security as written or keeping two sets of policies, for an answer nobody has asked for.

**Stands as built.**

**The record to correct.** docs/decisions/0002: status line, the Decision sentence ('engine-neutral ORM usage; avoid Postgres-only features outside packages/db' becomes what is true: policies, triggers and history in packages/db, Postgres SQL in the API's read models) and Revisit; docs/decisions/0005 line 21 (the same claim); docs/13 line 21 and section 4 ('Keep the ORM and migrations engine-neutral and decide at merge' becomes 'PostgreSQL; Azure SQL would be a port, confirmed with IT at merge').

## PL-31. Which workflow and job engine does the platform use, and is one needed in the prototype at all?

**Decided.** No workflow engine product, in the prototype or as a design assumption. A workflow's state lives in its table and moves only through its transition table inside one database transaction, as built. Background and scheduled work goes through one seam, built once: a `JobRunner` adapter in packages/adapters with an in-process implementation that picks due rows of `ops.job` by the injected clock and runs their handlers as the system actor, with retry and backoff, `dead_letter` after the configured attempts, a kill switch, a health check and an Integration Health probe. `ops.job.state` gets its own transition table in packages/workflows and docs/18. Schedules and attempts are in config. A handler may open tasks, exceptions, expected-document rows, staged rows and outbox rows; it never writes or approves a mark, a cash flow or a client figure. The seam is built with its first job, the quarter's expected documents (today a route operations must call). In Azure the same handlers run from scheduled Container Apps jobs with Service Bus for the outbox, both already in docs/13, confirmed with IT at merge.

**Why.** The flows here are approvals by people with the database as the source of truth, which the transition tables already give. What is missing is only timed and background work (docs/18 section 10: reminders at T-3, T-1 and the due date; expected documents; the outbox relay), and a database-backed job queue on the `ops.job` table that already exists does that with no new service. Temporal is a separately hosted or paid service, which is on the ask-before list; Durable Functions would bring a second programming model and runtime for work the tables already hold. At quarter end the person should not have to remember to press 'generate'.

**Set aside.** (b) Pick Temporal or Durable Functions now: commits the firm to a service for something the database does, and neither can run in a session. (a) alone, stay with routes a person calls: leaves reminders and expected documents to memory. A purge job as the first job: it deletes data, which is on the ask-before list.

**To build** (medium; workflows, database, configuration, API, documents). workflows: `jobMachine` for `ops.job.state` (queued, running, succeeded, failed, dead_letter) with allowed and forbidden transition tests; docs/18 new section. db: next migration adds `run_at`, `attempts` and `payload` to `ops.job`, with docs/03 and the classification. config: `config/definitions.json` > `jobs` (job types, cadence, attempts, backoff); flag `adapter.jobs`. api: `JobRunner` interface and in-process implementation in packages/adapters, registered in apps/api/src/composition.ts, ticked on an interval in dev and by tests through `tick(now)`; handler `expected_documents.generate` calling the service behind POST /api/v1/expected-documents/generate; dead-lettered jobs open a data exception. preview: unchanged (no clock-driven work in the static preview). docs: docs/13, docs/02, decision record.

**The rule the product applies.** Due jobs run by themselves as the system actor, by the injected clock, each handler idempotent. Needs: the job's row in ops.job, its schedule in config, the kill switch on. A handler opens work for people (tasks, exceptions, expected-document rows, staged rows); it never writes or approves a mark, a cash flow or a client figure. A job that still fails after the configured attempts goes to dead_letter and appears on the exceptions page for operations.

**The record to correct.** docs/13 line 27 ('Temporal or Azure Durable Functions' becomes 'state machines in PostgreSQL; jobs through the JobRunner adapter: in-process in the prototype, Container Apps jobs and Service Bus in Azure'); docs/02 lines 26 to 29 of the diagram and line 61 (apps/worker-ts is not built; the runner lives in the API process in the prototype); docs/18 line 78; docs/SESSION_LOG.md lines 528 and 618 point to this decision.

## PL-32. Which infrastructure-as-code tool is used, and should validate-only infrastructure code and a local compose file exist in the prototype?

**Decided.** No infrastructure code, Dockerfile or compose file is written in the prototype, and no tool is chosen now. The tool is IT's house tool, asked at gate G0 (PL-27); if the firm has none, Bicep. References to things that do not exist are corrected where the build owns them: CODEOWNERS under PL-22, Dependabot's docker entry under PL-23, and docs/02 section 4 marks which folders exist today. The command lines in CLAUDE.md section 5 are the owner's and stay.

**Why.** docs/16 section 5 and decision 0001 put the deployment design after merge. Code that can be neither planned nor applied (no credentials exist, `terraform plan` and every `az` command are denied, and neither terraform nor bicep is installed in the sandbox) cannot be verified, and the working agreement is verify, do not trust. Nothing needs Docker: every test runs on PGlite, CLAUDE.md 3d requires tests to pass without Docker, and PL-31 adds no service to start. Bicep as the fallback: every resource in docs/02 is an Azure resource and Bicep keeps no state file that would itself need protecting.

**Set aside.** (b) Validate-only code now: unverifiable here and likely in the wrong tool. (c) A compose file: it would start services nothing uses and nothing tests. (d) Editing the CLAUDE.md lines: the owner's file.

**Stands as built.**

**The record to correct.** docs/13 line 37 ('Bicep or Terraform' gains 'chosen with IT at G0, Bicep if the firm has no house tool; none is written in the prototype'); docs/02 lines 44 and 53 to 83 (the layout marks apps/worker-ts, outlook-addin, teams-app, ops-agents, ops/runbooks, infra, powerbi and tests as planned, not present; 'a local machine (Docker Compose)' becomes 'a local machine, same in-process setup'); docs/16 line 39 unchanged; docs/09 Phase 8 names the tool choice.

## PL-33. Do the narration's voice, pace and pronunciations stand, given that nobody has listened to it and the owner was asked to?

**Decided.** They stand as built: voice bf_emma, speed 1, a 350 ms gap after each caption, the two spoken forms. It is not an open item and nothing waits on it. If the owner hears something he wants changed, it is one line in `apps/site/narration.config.json` and the next recording run applies it.

**Why.** The narration was checked by measurement (each line starts within 0.07 seconds of its caption, none overlaps the next) and by a speech recogniser that heard every caption word. The captions carry the same words on screen and as a text list, so a viewer who cannot hear loses nothing. A paid voice is on the ask-before list, and a recorded person is not synthetic material and cannot be remade by script.

**Set aside.** (b) Another voice of the model: no evidence the built one is wrong. (c) A paid voice service: on the ask-before list and it sends the scripts off the machine. (d) A person's recording: not reproducible, and a real voice in a repository of synthetic material.

**Stands as built.**

**The record to correct.** docs/decisions/0020 Consequences, third bullet ('The owner should listen and say if the voice, the pace or a pronunciation should change' becomes 'Decided: stands as built; a change is one line of configuration'); docs/handoff/README.md section 8, fourth bullet removed (listening is welcome, not required); docs/SESSION_LOG.md line 496 closed by reference.

## PL-34. Does the role-focus arrangement, and the precedence used for a person with several roles, stand as decided?

**Decided.** The arrangement stands as decided: the seven roles' areas, tab orders, home sections and work lines in `config/role_focus.json` are the standing default, each line stays configuration, and decision 0021 reads 'Accepted for the prototype'. One thing changes: a person who holds several roles gets all of them, merged, not the first one only. The 'Your work' card shows one group per held role in the configured precedence order, each under its area name with its sentence and its own lines (a path that two roles work in appears in both groups with each role's wording). The navigation's own group is the held roles' areas in the same order without repeats, headed by the role's area name for one role and 'Your areas' for several. Tab order and landing come from the first held role that configures them. Home sections follow the first role's order, then any section another held role lists. Nothing is granted or hidden by any of it. Same question as EE-44.

**Why.** The file was written from the transition tables and the contract's role lists, a test proves every path exists and nothing drops out of the navigation, and how a real team divides its work is absorbed by editing the file, so the system behaves correctly whatever that turns out to be. But the roles a person holds are data on hand, and showing only the first role's work makes a person who prepares and approves in a small team hunt for half of it. The same path already carries different work for two roles (Valuations for operations and for the approver), so the groups cannot be merged by path.

**Set aside.** (b) Keep the draft status until each function has looked: it leaves a decided default marked undecided. Letting the person choose a focus and remembering it: asks the person for what the roles settle, and needs somewhere to store it.

**To build** (small; pages, documents). web: `apps/web/src/lib/role-focus.ts` (`focusOf` returns the held roles' groups in precedence order; `navFor`, `tabsFor` and the home order merge as above); `apps/web/src/pages/Home.tsx` WorkCard renders a group per role; `apps/web/src/components/AppShell.tsx` uses the merged navigation; tests in `role-focus.test.ts` for two and three roles (order, no link lost, both wordings of a shared path) and a Home test. preview: none (every synthetic user holds one role). docs: docs/06 and decision 0021.

**The rule the product applies.** A person who holds several roles sees every held role's work, grouped by role in the configured order. Needs only the roles on the sign-in. Nothing goes to a person, and nothing is granted or hidden: access stays with the API and row-level security.

**The record to correct.** docs/decisions/0021 line 3 (status), line 26 (several roles are merged in precedence order) and line 31 ('a first draft ... the owner's to change' becomes 'decided; each line is configuration'); docs/06 line 57 gains the several-roles sentence; docs/09 line 85.

## PL-35. Should the home page's work list show counts, and from where?

**Decided.** Yes, for the lines where the transition tables make the role the next actor, and from one route. (1) `@pb/workflows` gets one list, `WORK_QUEUES`: each queue names a machine and the commands that are a person's next step (for valuations: prepare, dealTeamApprove, lock; not reopen or sendBack). The waiting states follow from the transition table for those commands and the caller's roles. (2) A record waits for the caller when it is in a waiting state, the caller can read it, and no segregation check of that transition bars the caller (preparer, source reviewer, proposer). Readiness checks do not remove it: a Draft with incomplete inputs still waits for operations. (3) `GET /api/v1/work/counts` answers, for the signed-in user, every queue one of their roles acts in: `{ key, waiting, reason }`, counted in one transaction under the caller's row-level security over the whole set, never a page. (4) A work line in `config/role_focus.json` may name its queue with an optional `queue` key; a line without one shows no count. (5) Home shows 'N waiting' beside the link; an established zero reads 'none waiting'; a count that cannot be established is null with its reason and shows the missing-value placeholder, never 0. (6) The static preview answers the same route from its simulated state with the same function. Auditor, platform admin and viewer lines carry no count: those roles are never the next actor. Same question as EE-43; one build.

**Why.** A count is a number a person acts on, so it must equal what that person could act on: the caller's own access decides what is counted (SEC-5.1 to SEC-5.3), segregation of duties removes what they prepared (SEC-5.6), and the transition tables are the one source of who acts next (rule 14). Counting every state a role can touch would count every Locked valuation as waiting, because reopen starts there, so the next-step commands are named once. One route keeps the rule in one place and one request; rule 10 forbids a zero that was not established.

**Set aside.** (a) Links only: the person opens nine lists to learn which hold work. (b) One read per list from the list routes: nine requests and the rule for 'waiting' rewritten in each page. Counting records for which the whole command would pass now: it would hide the Drafts that most need attention.

**To build** (medium; workflows, API, pages, static preview, configuration, documents). workflows: `packages/workflows/src/work-queues.ts` (`WORK_QUEUES`, `waitingStates(queue, roles)`, `waitsFor(queue, record, actor)`); segregation checks (`notSameAs`, `notAmong`) marked so they can be told from readiness checks; tests per queue against the transition tables, including that a prepared-by-me record is not counted and a Locked one never is. api: contract `workCounts` and route `GET /api/v1/work/counts` in packages/contracts (roles empty, signed in), `apps/api/src/work/` controller and service reading state and the segregation keys of the candidate rows under the caller's access; OpenAPI regenerated; API tests per role, with a walled record and with a record the caller prepared. web: `apps/web/src/lib/role-focus.ts` (optional `queue` on a work link, validated against `WORK_QUEUES` and the role's commands), `apps/web/src/pages/Home.tsx` WorkList shows the count, the zero and the placeholder; `config/role_focus.json` gains the `queue` keys. preview: `apps/web/src/preview/routes` answers the route from the simulated book; probe checks that a simulated command changes the count. docs: docs/04, docs/06, docs/11, decision 0021.

**The rule the product applies.** A work line shows how many records wait for the signed-in person: records they can read, in a state from which a next-step command of the queue is open to a role they hold, less those a segregation check bars them from. Needs: the transition tables, the caller's roles and id, each candidate record's state and the people its segregation checks name. When a count cannot be established the line shows the missing-value placeholder with the reason, never 0; the link still opens the list, and nothing else goes to a person.

**The record to correct.** docs/decisions/0021 line 32 ('That needs one count per list from the API and is the next step' becomes the rule above); docs/09 line 85; docs/handoff/README.md section 7 third bullet and section 10 item 5 ('the counts on the role work list' is decided); docs/SESSION_LOG.md line 494 closed by reference.
