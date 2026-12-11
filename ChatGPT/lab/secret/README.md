# Portfolio Beach Lab

A local, invitation-only prototype of the workspace proposed for the site's `/secret` path. It runs independently of the public site, using Python 3.11+ with SQLite 3.35+ and no third-party dependencies.

## Try the company portal

From the repository root run `python3 ChatGPT/lab/secret/lab.py demo`. Open the printed loopback address and paste the invitation for the seat you want to exercise. Use separate browser profiles or sign out between roles. The demo uses a fresh temporary database each time. For a persistent database, use the serve and invite commands below.

**Team portals** is the entry point for six illustrative investment teams. The first five contribute baseline positions from the synthetic close pack. PE contributes after its first approved connector intake. A team invitation opens just that team's workspace. The sponsor can review all six. The CFO sees their approved contributions and can navigate from a holding to its team.

| Team seat for `invite` | Workspace and input |
| --- | --- |
| `team-bonds` | Public credit research, two bond pricing lines |
| `team-private-credit` | Private credit surveillance, a term loan and its amended covenant |
| `team-abl` | Collateral operations, a facility and its receivables tape |
| `team-clo` | CLO portfolio management, a tranche and its collateral report |
| `team-cre` | Real estate surveillance, a mortgage and two rent rolls |
| `team-pe` | Private equity, the Dataverse intake and optional Power Apps handoff |

The shared feed contract is one full team roster for one reporting date and currency. The five CSV workspaces accept the seeded holding IDs and whole USD cost and fair value. Replace the editable position rows, enter the source totals and stage. The sponsor sees changes against the last approved roster and can return the batch with a note or approve it. Approval replaces that team's contribution atomically. Other teams' feeds retain their versions. **CFO positions** reads the latest accepted team version. **Quarter-end report** reads a frozen release. The PE portal uses the same approval pattern with its own source adapter.

This version models one direct owner per holding and one synthetic reporting period. Future team portals can specialize the upstream workflow while keeping the published holding ID, period, currency, class and approval provenance. The six classes and team names are design assumptions for the prototype.

## Surveillance and quarter-end release

1. Under **Holding surveillance**, credit or the assigned team checks borrower leverage, CLO concentration and rent-roll occupancy. Operations or the collateral team checks borrowing-base availability. Each case provides its source lines and governing terms. Calculate the requested value, record a note and confirm, or open a query and resolve it later. The signed check retains its evidence.
2. The `reporting` invitation opens **Quarter-end report**. The six-class synthetic close schedule, approved PE intake and four signed checks must reconcile. Any staged positions feed blocks submission. When ready, the preparer reviews the generated commentary and records a preparation note.
3. A separately named sponsor can return the package for revision or release it. Resubmission creates a new version. Changed source records require another review.
4. The CFO can open the released package, inspect each finding and team source, and download its nine positions as CSV. A later team feed updates the working CFO book while the released report and its export retain their original figures.

## Run locally

From the repository root:

```sh
python3 ChatGPT/lab/secret/lab.py serve
```

In another terminal, issue an invitation for a fictional reviewer:

```sh
python3 ChatGPT/lab/secret/lab.py invite credit "Research reviewer A"
python3 ChatGPT/lab/secret/lab.py invite operations "Operations reviewer B"
python3 ChatGPT/lab/secret/lab.py invite sponsor "Pilot sponsor C"
```

Open `http://127.0.0.1:4175/secret` on the same machine and enter the corresponding code. Each invitation is single-use and valid for one hour. A session lasts eight hours. The three pilot roles can inspect synthetic evidence and history. Credit reviewers decide on claims and operations reviewers decide on trade breaks. Signing out ends the session. To invalidate a reviewer's outstanding invitations and sessions, run `python3 ChatGPT/lab/secret/lab.py revoke "Research reviewer A"`.

The default SQLite database is under `~/.local/state/portfolio-beach-lab/`. Use the same `--db PATH` before each subcommand to select another local database. It stores token digests and reviewer decisions. An item accepts one final pilot decision, with a required note, reviewer and UTC timestamp. To repeat a pilot with a clean review queue, select a new database.

In the prepared cloud workspace the server uses port 4175 and `/workspace/scratch/portfolio-beach-lab/reviews.sqlite`. To generate a code for that running instance:

```sh
python3 ChatGPT/lab/secret/lab.py --db /workspace/scratch/portfolio-beach-lab/reviews.sqlite invite credit "Research reviewer A"
```

## Onboarding dashboard

After sign-in, `/secret` and `/secret/onboarding` show the two teams and their progress. Select a team to inspect its owner, sources, deliverable, next action and dated intake history. The owner describes a use case and success measure and acknowledges the synthetic-data orientation. A separately named sponsor can approve the scope or return it with feedback. Resubmission preserves each prior version. After approval, the dashboard follows the actual review decisions and signed result. Scope approval records a team decision. Local invitations continue to control access.

## Pilot exercises

- Compare the example issuer's Q2 and Q3 reports. Trace each claim to both disclosures, recompute the margin and verify or flag the claim. Drafts use deterministic calculations.
- Compare two synthetic extracts by reference. Inspect both records for each quantity, price or missing-record exception. Confirm a break or dismiss a false flag. Review decisions leave the two input ledgers intact.
- Start a timed review before the first decision to measure elapsed wall time through closeout. Earlier decisions remain available as an untimed exercise. Reviewers can enter measured manual or Copilot durations for the same case.
- At closeout, credit reviewers check for a material development omitted from the numeric draft. Operations reviewers compare the final queue against an independently specified answer key. Signing saves the outcome and comparison figures with the reviewer and time.
- The local operator can inspect a chronological record of invitations, logins, anonymous denials, pilot review role denials, sign-outs and revocations with `python3 ChatGPT/lab/secret/lab.py access-log` (pass the matching `--db` before the subcommand).
- With the repository's web test dependencies installed, run `PW_CHROMIUM_PATH=/usr/bin/chromium node ChatGPT/lab/secret/browser-check.mjs` for the desktop and mobile workflows in a disposable database. Set `LAB_CAPTURE_DIR` to an existing directory to capture each dashboard stage.
- Check the known answers and HTTP review paths with `python3 -m unittest discover -s ChatGPT/lab/secret -v`.

## Hosting

The local server binds to loopback and accepts local hostnames. The live route requires a separate protected deployment. Configure the identity allowlist and enforce it for both the exact path and its descendants, including sources, review actions and alternative origins. Use HTTPS, secure production sessions and durable Lab-only storage. Verify denied access and revocation before routing traffic. The public site build does not import this directory.

## PE portal and CFO positions

Open **Onboarding → PE portal holdings** as an operations reviewer. Turn on the local Dataverse fixture, choose a scenario and test it. The Lab starts a local stdio MCP process, negotiates the protocol, discovers its tool and reads a synthetic position extract. Try denied access, a renamed field or a missing valuation, then run the successful case. Stage the three positions and inspect the field mapping and close controls. A Dataverse retest or switch-off withdraws a pending batch. Approved data remains available for reporting.

Power Apps is optional. Turn on its local fixture and test tool discovery. **Send simulated review task** exercises the local human handoff and records its Needs Attention status in the Lab. A separate sponsor can approve the batch with or without this handoff. Both fixtures use rehearsal payloads. The **After approval** guide on the same page gives Microsoft's documented setup for an approved test environment, a first read, a model-driven app agent-feed exercise and disconnection. It links to Microsoft Learn. Credentials, remote endpoints, tenant configuration, publication and real agent-feed tasks are outside the local rehearsal.

**CFO positions** is available to the sponsor and the read-only CFO role. Issue a CFO invitation against the same database using `python3 ChatGPT/lab/secret/lab.py invite cfo "Finance reviewer"`. The synthetic September close pack covers five classes. The sixth, private equity, contributes to the total only after sponsor approval. Select a class, then a holding, to inspect its valuation source and, for PE, the approved Dataverse record. All nine holdings are direct positions in USD as of 30 September 2026. The six categories are illustrative. Confirm the official reporting hierarchy and eligible ownership scope before a production deployment.

The Lab reads the existing brand tokens and bundled Plex fonts directly from the checkout. Keep the repo layout when running the Lab. UI changes and connector data stay under `ChatGPT/lab/secret/`.

## Regenerate the offline previews

Run the browser journey against a disposable database, then export the walkthroughs from its screenshots and a fresh synthetic positions book. The exporter writes to `ChatGPT/previews/` by default.

```sh
captures=$(mktemp -d)
LAB_CAPTURE_DIR="$captures" PW_CHROMIUM_PATH=/usr/bin/chromium node ChatGPT/lab/secret/browser-check.mjs
python3 ChatGPT/lab/secret/export_previews.py "$captures"
PW_CHROMIUM_PATH=/usr/bin/chromium node ChatGPT/lab/secret/preview-check.mjs
```
