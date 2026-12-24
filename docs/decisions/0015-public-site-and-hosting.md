# 0015: A public website for the prototype, and how it is published

- **Status:** Accepted for the prototype; "static files only" in the Decision is superseded by the amendment of 2026-12-04 (a small Worker in front of the files, with no data, no secret and no backend)
- **Date:** 2026-11-11
- **Deciders:** repo owner (asked for the site and named the domain); built in Claude Code

## Context

The owner asked for "a landing page for a website version" with "an overview of the actual portfolio management tool as well as demo videos, brochures, etc. with a cool, simple, and sleek modern style and gentle 'Portfolio Beach' theming", to be served from a personal domain of the owner's that another of their repositories serves today, and said they will change the domain at a later date.

Two rules of the build guide bear on this. CLAUDE.md says the prototype has no cloud deployment and that a session never deploys: deployment happens only in GitHub Actions after human approval. docs/16 section 5 says a hosted demo of the application goes through IT on a sandbox subscription.

## Options considered

1. **A static site in this repo, published by a manually started workflow to the host the domain already uses.** No backend, no database, no identity: the pages, the generated media and the static preview (recorded answers on synthetic data). The owner starts every publish.
2. **Pages hosting from this repo with the domain's records repointed.** Works, but the domain is attached to a Worker on another host today, so it means record changes as well as a detach, for no gain.
3. **Putting the site in the other repository.** Mixes two unrelated projects and their secrets.

## Decision

Option 1.

- `apps/site` (`@pb/site`) is a static package (since 2026-12-04 served behind a small Worker that only redirects plain http and adds HSTS: see the last amendment): one landing page, a 404 page and the interactive preview copied to `demo/`. The copy says only what the repo shows is built, marks the rest as planned, carries no employer information and no sales language, and says on every page that this is a prototype on synthetic data. Screenshots, screen recordings and PDF brochures are generated from the preview by script (`apps/site/scripts/`), so they can be regenerated when the tool changes; the output is not committed.
- Publishing is `.github/workflows/site.yml`: `workflow_dispatch` only, with a `preview` target (a temporary address) and a `production` target that reads the domain from the repository variable `SITE_DOMAIN`. No domain, account, zone or secret is in the repo; the two host secrets are repository secrets the owner sets; the production job sits in its own environment so the owner can require an approval.
- The application itself is still not deployed anywhere. What is published is static files (behind that Worker since 2026-12-04, which keeps no data and reads no secret); the demo inside it is the same recorded preview the private artifact shows, with mock identities and synthetic data only. The docs/16 rule for a hosted demo of the running application (ask IT) is unchanged and still applies to anything with a backend or to any use on employer resources.

## Consequences (security, cost, operations, migration)

- The compiled web app and every mock user's recorded answers become public when the owner publishes. They hold synthetic data only; `check-employer-data` runs over the built folder in the build and in the workflow. The pages carry `noindex` unless the owner switches it off in the site's configuration.
- The static preview shows the access rules from per-user recordings; it does not enforce them (decision 0008). The site says so beside the demo.
- A production publish takes the domain over from whichever Worker holds it, without a prompt, when run outside a terminal (see Verification). The other repository will take the domain back on its next deploy while its configuration still names it: removing that line is a change in that repository for its owner to approve.
- A manually started workflow appears in the Actions tab only once the workflow file is on the default branch, so publishing needs this branch merged first.
- `wrangler` is a devDependency of `@pb/site` (pinned 4.146.0 when this was written; 4.161.0 since decision 0016, for the advisories in its runtime's dependencies, with the dry run repeated), so every install downloads its runtime packages. No new paid service: the host is the one the owner already uses.
- Nothing here touches Azure, the employer or any employer system.

## SEC IDs affected

SEC-6.6 (no real data outside approved environments: the site and its demo hold synthetic data only), SEC-17.5 (GitHub controls: actions pinned by tag with the note to pin by SHA, secrets only through the environment of one step). SEC-17.5 also asks for private repository visibility on a personal repo; this repository is public today, which is the owner's setting to confirm (nothing in it is real data).

## Verification (what was checked, docs/versions consulted)

- The host's documentation site is outside this session's allowed network, so the configuration was verified from the deploy tool itself, **wrangler 4.146.0** (the version the owner's other repository pins): `deploy --help` (a directory of static assets, `--name`, `--domains`, `--dry-run`), `config-schema.json` (`assets.directory`, `html_handling`, `not_found_handling` and their allowed values) and its source (an asset may be 25 MiB; outside a terminal a custom domain held by another Worker is overridden: `override_existing_origin` and `override_existing_dns_record` are set without a prompt).
- `wrangler deploy --dry-run` reads the built folder with this configuration. No real deploy was run and nothing was authenticated.
- The site's own check serves the built folder from a sub-path and verifies every link and asset, that no request leaves the origin, the demo opening and signing in, the videos and brochures, accessibility in light and dark, and a phone width.
- The workflow file parses but has never run: its first run is the owner's.

## Amendment, 2026-11-12: the owner connected Cloudflare's own build

While the site was being built, the owner connected this repository to the host's own build (it installs the workspace, runs the repository's build and then `npx wrangler deploy` from the repository root on every push to `main`). Its first run failed, as expected: `main` had no site yet and the repository root had no wrangler configuration. The owner asked for the simplest path, so that connection is now the one way to publish, and the manual workflow with repository secrets is gone:

- `wrangler.toml` moved to the repository root. It names the folder (`apps/site/dist`), runs the site's build itself before reading it (`[build] command`, verified with a dry run on wrangler 4.146.0: an assets-only configuration runs its build command first), and carries the domain in one `routes` line. Inside the host's build wrangler uses the connected Worker's name whatever the file says (read in its source: the name is overridden, with a warning).
- The host's build cannot run a browser, so the generated screenshots, recordings and brochures are committed under `apps/site/media` (tens of megabytes) and regenerated in a development session when the tool changes. The interactive preview needs no browser and is built there.
- `.github/workflows/site.yml` now only builds and checks the site by hand; it holds no secret and publishes nothing.
- This departs from the letter of CLAUDE.md ("deployment happens only in GitHub Actions after human approval") by the owner's own choice for this static site: the human approval is the merge to `main`. The application is still deployed nowhere.
- The first build after the merge to `main` is the real test: nothing here could run the host's build. The owner pastes its log if it fails.

## Amendment, 2026-11-12: the first publish

- After the repository went private the host's build could no longer see it ("The project is linked to a repository that no longer exists"). The owner reconnected it the same day.
- The owner ran the production build from `main`. It published, and cameroncastle.com serves the Portfolio Beach site (read from the session once the owner allowed the host: the page's title and opening lines are the site's).
- **The host's builds of other branches fail, and the cause is not known yet.** On every push to the open pull request's branch the host reports two failed checks: one within seconds ("Preview creation failed: This Worker does not exist on your account") and one after the build has run for about two minutes, with no message on GitHub. This happened before the first publish and still happens after it, so "the Worker did not exist yet" does not explain it. The site's own build passes when run by hand at the same commit, production publishes, and the log of the failed build is only in the host's dashboard, which the session cannot read.
- Until the log is read, the choice is the owner's: paste the log of a failed branch build so the cause can be found, or switch off builds for branches other than `main` in the host's settings. Branch previews are not needed for anything: the site publishes from `main` only.
- These checks are the host's and are not part of the repository's gate (guard, security, ci, e2e).

## Amendment, 2026-12-04: plain http is redirected to https by a Worker

**What was seen.** On 2026-12-04 the domain answered `http://` with the page itself: status 200 and no redirect. Turning on the zone's "Always Use HTTPS" setting did not change that (ten requests over five minutes, all still the page over plain http). Why the setting had no effect on a Worker's custom domain was not established. The site was a Worker with static files only, so nothing in it could answer differently.

**What was built.** A small Worker in front of the static files, in code and tested:

- `apps/site/src/worker/handler.ts` holds the logic. A request over plain http gets a redirect to the same host name, path and query on https: 301 for GET and HEAD, 308 for any other method so the method and body are kept, with an empty body. The target is built from the request's own URL only, so it can never name another host; a non-standard port is dropped, so the redirect goes to the standard https port. A request over https goes to the static files (`env.ASSETS.fetch`) unchanged, and their answer comes back with its status and every header as they were, plus `Strict-Transport-Security: max-age=15552000` (180 days). There is no `includeSubDomains` and no `preload`: the owner will change the domain later, and other hosts may live under it. The 404 page stays a 404.
- `apps/site/src/worker/index.ts` is the entry module and exports the handler object and nothing else (see "Checked" below for why).
- No dependency was added: a two-line local interface types `env.ASSETS`, and the site's TypeScript settings already know `Request` and `Response`.
- `wrangler.toml` gains `main` (the entry module), `binding = "ASSETS"` and `run_worker_first = true` under `[assets]`, so the Worker sees every request: a route pattern cannot tell http from https. The build command, the asset folder, `html_handling`, `not_found_handling` and the `routes` line are unchanged.
- The Worker keeps no data, reads no secret and has no binding but ASSETS; it is not a backend in the sense of the Decision above, so the docs/16 rule for a hosted demo is unchanged.

**Checked** (not written from memory):

- Against **wrangler 4.161.0**, the version `@pb/site` pins: `config-schema.json` (`main` is a path; the `Assets` object takes `binding`, and `run_worker_first` as a boolean or a list of patterns) and the source (`main` is resolved from the configuration file's folder; `run_worker_first` without `main` is an error; `run_worker_first = true` without a binding is a warning; the name `ASSETS` is reserved only in a Pages configuration). The `Assets` part of the schema of wrangler 4.171.0, the newest release on 2026-12-04, is the same, in case the host's build runs a newer wrangler than the one pinned.
- Tests first: `apps/site/src/worker/index.test.ts` (17 tests). Against a stand-in that passed every request straight to the files, as the site did before, 15 of the 16 tests written first failed; with the code, all pass. The seventeenth was added after the local run below.
- `pnpm --filter @pb/site deploy:dry-run`: wrangler still runs the build and reads the 188 files of `apps/site/dist`, and now also bundles the Worker (1.18 KiB) with the one binding `env.ASSETS`. No warning beyond the proxy notice.
- A local run with `wrangler dev` (workerd 1.20261110.1, a scratch copy of the configuration with no build and no route, nothing authenticated): over http, GET and HEAD got 301 to the https address, POST got 308, and `//evil.example/x` stayed a path on the request's own host; over https, the landing page came back 200 with the header, `/demo` got the asset handling's 307 to `/demo/` and an unknown address got the 404 page with status 404 and the header. So `html_handling` and `not_found_handling` still apply to what the Worker fetches. Read a local run with a Host that carries the dev port (or rely on `index.test.ts`): wrangler dev's proxy rewrites a Location on the request's own host back to http, so a portless Host shows a false http redirect (`ProxyWorker.rewriteUrlRelatedHeaders` in wrangler 4.161.0; production has no such proxy). The first local run failed to start: the runtime reads every export of the entry module as a handler, and an exported constant stopped it ("Incorrect type for map entry"). The dry run does not catch this, so the logic moved to `handler.ts` and a test checks that the entry module exports only its default.

**Cost.** Every request now runs the Worker, so every request counts against Cloudflare's daily allowance of Worker requests, where a request served from the static files alone does not. What happens past the allowance depends on the owner's plan and was not checked here.

**Set aside.** A Redirect Rule (or another zone setting) in the Cloudflare dashboard: it is outside the repository, so it cannot be reviewed, tested or kept as code, and the zone setting already failed to do the job. The owner may still add one: it does no harm beside the Worker, which redirects plain http itself and adds the header on https either way.

**SEC IDs.** SEC-6.1 (encryption in transit, HSTS): the site now sends HSTS and sends no page over plain http.

**When it takes effect.** Only when the owner merges pull request 26 into `main`; the host's build then publishes it. Nothing was deployed from this session.

## Amendment, 2026-12-23: the month's build minutes, and branches that are not built

**What was seen.** From 11:47 UTC on the host skipped every build. On GitHub its check fails in the second it starts, and its comment on the pull request says "Skipped" where it said "Build failed" before. At 12:57 UTC the merge of the team schedule (pull request 114) was the first of `main` that was not published. What was live before stayed live, and works.

**Why, as far as it can be told from here.** The host's free plan has 3,000 build minutes a month for the whole account (its page "Limits & pricing", read that day). GitHub counts 1,019 builds of this repository since December 1; 72 of them were of `main`. The times GitHub knows, from December 15 on, add up to 1,912 minutes, of which 241 were for `main`: seven minutes in eight went to branches, whose builds have failed every time since the first one and publish nothing. That the allowance is used up, and the day it is filled again, stands only in the host's dashboard.

**What was built.** `scripts/branch-build.mjs` ends the host's build of any branch but `main` before anything is installed. pnpm asks it first (`pnpm:devPreinstall` in the root `package.json`), and `pnpm build` asks it again. It goes by the two variables the host sets in a build, `WORKERS_CI` and `WORKERS_CI_BRANCH` (its page "Configuration", read that day). Where no branch is named the build goes on: a build too many costs minutes, `main` not built costs a release. Such a build ended after 0.9 seconds here, where the host took about two and a half minutes for one. Its check on GitHub stays red on a branch, as it always was, and is no gate. The tests are in `tools/dependency-check/src/branch-build.test.mjs`.

**What only the owner can do**, in the host's dashboard:

- Have builds again before the allowance is filled: the host's paid plan (from 5 US dollars a month for the account, with 6,000 build minutes a month). Then the newest build of `main` is started again there ("Retry build"), or the next merge starts one.
- Spend nothing at all on branches: Settings, Build, Branch control, "Enable Preview Builds" off. The builds of `main` alone take about five minutes each and fit the free plan many times over.

**Set aside.** Publishing from GitHub Actions: it needs a key of the host among this repository's secrets, and it would be a second way to publish beside the one there is. It stays open to the owner.

## Amendment, 2026-12-24: the paid plan of the host

The owner took the host's paid plan ("Just upgraded", 2026-12-24, 01:43 UTC): from 5 US dollars a month for the account, 6,000 build minutes a month and six builds at once, then half a US cent for each further minute (its pages "Limits & pricing" and "Pricing", read that day). It was their decision, as every paid connector or licence is (CLAUDE.md, section 4).

What stays as it is: the builds of branches still end before anything is installed, since they publish nothing and a minute past the allowance costs money now; publishing from GitHub Actions stays set aside.

What it changes for the private store (decision 0041, D3): one store holds 10 GB on this plan and held 1 GB on the free one, and the first 5 GB are in its price, then 0.20 US dollars for each further GB a month (the host's pages "Limits" and "Pricing" for Durable Objects, read 2026-12-24). So the papers a team keeps have room for 4 GB and no longer for 450 MB, which fifty funds and companies fill in four and a half months (four reports of 5 MB and eight notices of 0.5 MB a year each). Together with every version of the book that is always kept this stays inside the 5 GB, so it costs nothing more. Set aside: more than that, which would cost money without anyone having decided so. What follows from it: the account stays on the paid plan. On the free one a store with more than 1 GB takes no write any more, and a sign-in is one.
