# Private Lab on cameroncastle.com

Open [the Lab](https://cameroncastle.com/secret) with the owner code. The interactive CFO book starts with six synthetic holdings worth $37.0M across five teams as of Sep 30, 2026. It supports a rehearsal in a single browser tab. Switch between Team analyst, Operations analyst, Finance sponsor, Reporting and CFO to rehearse a handoff. They provide no separation of duties or access control between individuals. The source and fixtures in this repository are public.

## Plan across asset classes

Open [Firm AUM](https://cameroncastle.com/secret#aum) in the CFO book. The planning model starts at $101.8B. The position book starts at $37M. Planning decisions have their own history and never create holdings, change fair values, affect release checks or enter the released CSV.

The opening weights are approximate readings of a public asset manager’s firmwide allocation chart for September 30, 2026. Individual strategy totals exceed firm AUM. The model uses one allocation of the firm total, rounded to the nearest $100M by category. The chart includes unfunded commitments in private equity and real estate. Managed CLO collateral and holdings of CLO securities can both enter the AUM measure. This is a planning exercise and does not measure unique economic exposure.

| Public chart category         | Approximate weight | Illustrative allocation in the Lab               |
| ----------------------------- | -----------------: | ------------------------------------------------ |
| Public fixed income           |                69% | $70.2B                                           |
| Commercial real estate debt   |                10% | $10.2B                                           |
| Private and structured credit |                 9% | $8.2B plus an assumed $1B of asset-based lending |
| Private equity                |                 8% | $8.1B in the CFO model only                      |
| CLOs                          |                 4% | $4.1B                                            |

1. As CFO, open [Edit assumptions](https://cameroncastle.com/secret#assumptions). Enter a new total in billions and optionally fix one or more amounts. Blank categories share the remaining balance in proportion to their starting weights, with any rounding difference allocated in whole millions. If a credit input includes asset-based lending, choose the combined option to separate the two amounts once. Applying assumptions replaces the planning mix. Decide outstanding estimates first.
2. As Team analyst, open [Public credit’s AUM outlook](https://cameroncastle.com/secret#team-bonds/outlook). Submit a replacement amount and a reason. As CFO, review it in Firm AUM, return it or accept it. Five investment teams have this workflow. The PE portal retains its own schedule and has no planning controls.
3. In [Scenarios](https://cameroncastle.com/secret#scenarios), try a preset or enter changes from −100% to 100% per class. Each dollar impact equals current planning AUM multiplied by the assumed percentage change. The CSV contains the applied changes and results in whole dollars. These are hypothetical market moves with no flows.
4. In [Close status](https://cameroncastle.com/secret#close), compare the approved book with the result if all pending position schedules were approved. Each schedule replaces its own team's rows in the projection. Open a team to reconcile a gap and follow any outstanding surveillance checks.

The mock role, decisions and latest valid scenario persist in this tab. **Lock Lab** and **Clear and restart** remove them. Use only synthetic or public inputs.

## Explore the team portals

The [team directory](https://cameroncastle.com/secret#teams) links six investment teams and five operating teams. Each investment team can inspect holdings, review source records and reconcile a schedule before sending it to Finance. A staged or returned version stays visible in the team portal. The CFO book keeps the last approved contribution until the sponsor approves a replacement.

- Open [Private equity](https://cameroncastle.com/secret#team-pe) and compare the two sponsor updates. Submit a finding as Team analyst. To stage the holdings themselves, use **Read PE holdings**.
- Open [Investment operations](https://cameroncastle.com/secret#team-operations) and compare the trade book with custody. Select **LB-1042** and identify the break as Operations analyst. The Sources tab also shows the matched trade.
- Open the [review queue](https://cameroncastle.com/secret#findings) and filter by **Awaiting sponsor**. Switch to Finance sponsor to accept a finding or return it with a reason. Activity preserves the sequence of decisions.
- Follow the operating team links to investigate risk exceptions, trace report figures, check a draft for a release reference or assess the PE source mapping.

The eight sample evidence reviews are tracked separately from financial approvals. They do not add positions, change a report version or block release. The four surveillance calculations and the controller reconciliation still gate the financial report.

## Rehearse a quarter end

1. Open **Team portals**. Compare each team’s expected schedule with the values in the CFO book. Select a team or holding to see its source, mark and submission history.
2. Open **PE data connection** and choose **Run sample read**. The sample server exercises MCP discovery, a dated query and validation. Try a denied read or a missing fair value. A complete extract also lets you test a simulated Power Apps request.
3. Select **Stage PE holdings**, then switch to **Finance sponsor** in Submissions. Compare the schedule, proposed values and effect on the book. Return a submission with a reason or approve it. Approval adds three holdings worth $28.8M. The book now has nine positions worth $65.8M. An updated team schedule replaces its prior contribution.
4. As **Team analyst**, open **Surveillance**. Check the four findings against their evidence. Confirming a calculation retains the finding in the report. Under **Reporting**, switch to **Reporting** and submit. As **Finance sponsor**, review the positions and release the report. A financial change after submission requires returning and resubmitting the report. Release locks the financial book. Use the CSV download or print view to keep the result.
5. **Activity** shows the decisions and offers **Restart rehearsal**. The rehearsal uses this tab's session storage. Closing the tab or using **Lock Lab** in the workspace ends that rehearsal. Signing out invalidates the cookie in this browser. The previous finance and onboarding walkthroughs remain available in the rail.

The Worker serves the signed-in shell and synthetic schedules under `/secret`. Company results are read-only, held separately in memory and never eligible to stage, export or release. Live Power Apps writes are unavailable. Do not enter company information into the rehearsal.

## Connect an approved Dataverse environment

1. Obtain company approval for this website origin to display holdings on the reader's device. Register a single-tenant Microsoft Entra SPA with redirect URI `https://cameroncastle.com/secret/pe-portal`. Grant delegated Dynamics CRM `mcp.tools` and the appropriate read role. In Power Platform admin center, enable Dataverse MCP and allow the app's client ID. [Microsoft registration instructions](https://learn.microsoft.com/en-us/power-apps/maker/data-platform/data-platform-mcp-other-clients)
2. Set the Worker secret `PE_DATAVERSE_CONFIG` through the deployment administrator. Use the following shape, substituting the approved commercial-cloud environment, app identifiers and logical names. Use date-only and ISO currency-code text columns. Keep the actual settings outside Git.

```json
{
  "tenant": "<directory ID>",
  "client": "<application ID>",
  "origin": "https://example.crm.dynamics.com",
  "table": "lab_peholding",
  "columns": {
    "id": "lab_holdingid",
    "name": "lab_name",
    "vehicle": "lab_vehicle",
    "cost": "lab_costusd",
    "fairValue": "lab_fairvalueusd",
    "currency": "lab_currency",
    "asOf": "lab_asof"
  }
}
```

3. Open PE data connection, sign in and choose a reporting date. The browser uses authorization code with PKCE, discovers the GA `read_query` tool and sends a fixed SELECT to the configured environment's `/api/mcp`. Confirm tenant CORS permits this SPA origin and exposes the MCP session header if the server requires sessions. The portal supports JSON or SSE messages and JSON row results. Schema changes, access denials and extracts above 100 records stop the review. Test with approved sample data before enabling company use.
4. Review returned rows in the tab. Disconnect or leave the page to clear them. The app holds the delegated token in memory and sends it only to that Dataverse environment. The short-lived PKCE transaction uses session storage. The Worker serves the application and sample data. Company reads go directly from the browser to Microsoft. Power Apps assistance and CFO publishing remain separate rehearsal workflows.

## Owner access and checks

The owner code is an Ed25519 signing seed. Only its public key is deployed in `owner.json`. Unlock issues a signed eight-hour Secure, HttpOnly cookie. The owner receives the code privately outside Git. To rotate, use the following in a private terminal outside the repository. Keep the newly created owner file private and set `PE_OWNER_PUBLIC_KEY` in the Worker environment to the printed public key. Existing cookies then fail verification.

```sh
node -e "const p = require('node:crypto').generateKeyPairSync('ed25519'); require('node:fs').writeFileSync('lab-access.txt', p.privateKey.export({format:'jwk'}).d,{mode:0o600,flag:'wx'}); console.log(p.publicKey.export({format:'jwk'}).x)"
```

Run `node --test ChatGPT/hosting/*.test.mjs` and the Lab Python tests. The root Wrangler entry bundles this folder privately. The original site Worker receives other paths. Cloudflare Workers Builds publishes from main.

For the browser journey, run `apps/site/node_modules/.bin/wrangler deploy --dry-run --outdir /tmp/pb-worker` from the mounted branch, then `node ChatGPT/hosting/browser-check.mjs /tmp/pb-worker`. Set `PW_CHROMIUM_PATH` to an installed Chromium executable if needed. The check opens a direct portal link through sign-in, visits 55 team sections and 11 CFO views at five viewport widths and follows a submission through release. It uses a disposable key and intercepts simulated Microsoft responses locally.

## Refresh the sample and artwork

Run `node ChatGPT/hosting/export-lake.mjs` from the repo with site dependencies installed. It extracts the stamp from the web app and bundles the existing LakeScene component and geometry for inline SVG drawing at the reader’s local time. The browser module and stylesheet sources use the Worker’s built-in text loader. The Worker supplies the app palette and embedded IBM Plex Sans fonts.

The development branch includes the Python scenario generator. On that branch, run `python3 ChatGPT/lab/secret/export_close.py` and format `ChatGPT/hosting/close.json` with the repository's Prettier. The export verifies every synthetic team's totals against the controller schedule. Keep the generated schedule and the PE sample together when promoting the hosting folder.
