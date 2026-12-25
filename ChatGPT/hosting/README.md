# Private Lab on cameroncastle.com

Open [the Lab](https://cameroncastle.com/secret) with the owner code. The interactive CFO book starts with six synthetic holdings worth $37.0M across five teams as of Sep 30, 2026. It supports a rehearsal in a single browser tab. Switch between Team analyst, Operations analyst, Finance sponsor, Reporting and CFO to rehearse a handoff. They provide no separation of duties or access control between individuals. The source and fixtures in this repository are public.

## The full portal behind Login

[Login](https://cameroncastle.com/secret/team/app/) beside **Try the demo** opens the full portal ([decision 0041](../../docs/decisions/0041-the-full-portal-on-own-files.md)). The app and its database run in the browser, and what the team records is saved by itself to the private store. It has the same accounts, codes and roles as the team book below. The earlier portal stays at `/secret/team/portal` and the team book at `/secret/team` until the full portal holds what they hold: its page **Add files** offers an owner or an editor the rows that are saved there, to check and add like any file, and says which ones it cannot read.

- Every save is a version of the whole book, of at most 40 MB. The last 50 are kept, the last of each hour for a week, and the last of each day for 90 days. When these take more than 300 MB, the newest five are kept first, then the last of each day, then the last of each hour, then the others, and never fewer than ten. Going back to a version makes a new one of it.
- A document is at most 25 MB and is kept once, under the SHA-256 of its content. There is room for 4 GB of them. Nothing removes one yet.
- The logos of sponsors and companies come from one file, which an owner or an editor adds on the page **Logos** ([decision 0044](../../docs/decisions/0044-logos-of-sponsors-and-companies.md)). The store keeps it like a document, notes which file is in use and what the team said of single names, and gives out the pictures a page asks for. A name can also be given a picture of the team's own, which the browser makes small and into a PNG before it is sent. The file is made outside this repository, which holds no real logo and no real name.
- The host's paid plan (Workers Paid) gives the store 10 GB, and the first 5 GB are in its price. The limits stay inside those 5 GB. A full store cannot sign anyone in either, so keep the paid plan: on the free one the store holds 1 GB, and with more than that in it nobody gets in.
- `pnpm --filter @pb/site check:private` checks the store in Cloudflare's own runtime and then walks the portal in a browser, on this machine only ([what it does](../../apps/site/README.md#checks)). The rules are tested by `node --test ChatGPT/hosting/private-app.test.mjs` and `pnpm exec vitest run apps/site/src/private`.

## Signing in

Every sign-in takes two things: what the person knows or was sent, and the six digits of an authenticator app on their phone. [Decision 0043](../../docs/decisions/0043-an-easy-first-sign-in.md) gives the rules and the reasons, and `first-time.test.mjs` holds them.

- **The owner, the first time.** Open <https://cameroncastle.com/secret/team/app/> and enter the password you made up for the Lab. While nothing is in the portal and nobody has an authenticator, that is enough to start: scan the code on the page with an authenticator app, give the name of your firm or team, and enter the six digits the app shows. The full PE owner key does the same.
- **The owner, from then on.** The same password and the six digits. The portal keeps the password for itself: it does not run out here when it does in the Lab, and a new one made up there changes nothing here. To change it, open **Manage access** in the [team book](https://cameroncastle.com/secret/team) and then **Owner password**, which takes the full key. While the secret `PE_OWNER_PASSWORD` is set (below), it is changed there instead.
- **A colleague.** The owner chooses **Invite** under **Versions and team** and sends the message it shows. The colleague opens the link in it, scans the code on the page and enters the six digits. They sign in with the same link each time.
- **The portal does not know the password, or you forgot it.** One made up in the Lab more than a week before the first sign-in here may be gone. In the Cloudflare dashboard open **Workers & Pages**, the Worker `portfolio-beach`, then **Settings**. Under **Variables and Secrets** choose **Add**, the type **Secret**, the name `PE_OWNER_PASSWORD` and the password as its value (2 to 64 letters, numbers or signs), then **Deploy**. While this secret is there it is the only password of the owner. Publishing the site again keeps it.
- **It asks for six digits, and you never paired an authenticator.** Then somebody was here before you. Take the portal back with the steps under [The owner's](#the-owners), and afterwards remove everybody you did not invite under **People with access**. A name they gave your firm is put right under **Your firm's name**, on the same page.
- **Fresh digits are refused again and again.** The digits follow the clock: set the date and time of the phone to automatic.

Five wrong passwords from one address pause that address for 15 minutes, ten for two hours, and every five after that for a day. After 100 wrong ones in a day from all addresses together no password is looked at until the day is over. The full key and the links of colleagues always work, and so does a sign-in that is open already.

## When an authenticator is lost

Each account has one authenticator, and nobody can read its key again, so a lost one is replaced. `recovery.test.mjs` follows these steps against the code.

### A colleague's

1. The owner opens **Versions and team** in the full portal, finds the person under **People with access**, chooses **Remove** and confirms with **Remove access**. The old link and the old authenticator open nothing from then on.
2. The owner chooses **Invite** with the same name and role, and sends the new message. The person pairs a new authenticator when they open its link.

What the person recorded stays under their name. The book takes the new access for another person of that name, so let somebody else approve what they had prepared before.

### The owner's

The owner needs the Cloudflare account that publishes the site, a computer and about ten minutes. The same steps replace an owner key that was lost or that somebody else may have seen.

1. Make a new owner key. Open <https://cameroncastle.com/> in a browser, press F12, choose Console, paste these lines and press Enter. (Chrome and Edge first ask for the words "allow pasting".) They run on that computer alone and send nothing.

   ```js
   const bytes = crypto.getRandomValues(new Uint8Array(32));
   const key = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
   const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
   const digest = [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
   console.log(`Key: ${key}\nDigest: ${digest}`);
   ```

2. Save the key (43 characters) in the password manager in place of the old one. It belongs nowhere else: not in Cloudflare, not in this repository, not in a message. The digest (64 characters) does not give the key away.
3. In the Cloudflare dashboard open **Workers & Pages**, the Worker `portfolio-beach`, then **Settings**. Under **Variables and Secrets** choose **Add**, the type **Secret**, the name `PE_ADMIN_DIGEST` and the digest as its value, then **Deploy**. If a secret of that name is there already, give that one the new value. From then on the old key, the password and the old authenticator open nothing, and the owner is signed out everywhere.
4. Open <https://cameroncastle.com/secret/team/app/> and sign in with the new key. The page **Set up your authenticator** shows a code: scan it with the authenticator app, and enter the six digits within 15 minutes. Delete the old Portfolio Beach PE entry from the app if it is still there.
5. The owner's account is new, so it is called "Owner" again: in **Versions and team**, under **Your name**, enter the name and choose **Save the name**.
6. Set your password again with the new key: in the [team book](https://cameroncastle.com/secret/team), **Manage access**, **Owner password**. If the secret `PE_OWNER_PASSWORD` is set, give that one a new value instead, beside the digest in step 3.
7. If somebody else may have been in the portal, look through **People with access** in **Versions and team** and remove everybody you did not invite.

The books with all their versions, the documents, the team and its access stay as they were. Never delete the secret `PE_ADMIN_DIGEST`: the site would go back to the key it was first set up with, and the new one would open nothing. Publishing the site again keeps it.

## The earlier portal and the team book

`/secret/team/portal` opens the portfolio saved in the team book. Use this path only for records authorized for this PE environment, including its Cloudflare storage and role-based exports. Keep the public demo, personal sandbox, CFO and other team rehearsals on example records. No approved PE data flows into those surfaces.

### First sign-in and access

1. The owner and the people they invite sign in as [above](#signing-in), with one account for both portals. The Lab's keys and its sessions, workbook passes, retired trial codes and cookies open nothing here.
2. **Manage access** makes the same invitations as **Versions and team**. Create one named account per verified PE colleague, and send its link through an approved secure channel. Check enrollment in **Manage access**. Revoke and reissue a lost link. Revocation ends future server access but cannot recall downloads.
3. The owner manages members and edits. Editors import, correct and submit. Reviewers inspect the complete draft, return it with a reason or approve it for PE readers. Readers can open and export only the latest approval. All roles can see the entire book for their version, including notes. There are no per-deal barriers or enterprise identity integration. Verify membership independently.
4. A sign-in that was begun waits five minutes for the six digits, and 15 minutes while an authenticator is being set up. It becomes a session of eight hours. Five incorrect second factors in a row pause the account for five minutes, and every further five for twice as long as the time before, up to a day. Those entered after the owner's password are counted apart from those after the full key. Each sign-in replaces the previous session of that account. Member access ends after 30 days. Sign out separately from the Lab.

### Load and publish

1. An owner or editor chooses **Import Excel** and **Download Excel template**. Use the 14 Holdings columns and optional independent control totals. Open **Input map** to find the sheets for each area. **Field guide** explains the 84 supporting sheets, Holdings and Control totals. Fill only the ones you need. Keep investment IDs stable across dates. Use the exact sheet titles and supply linked records together.
2. Choose a file and **Validate holdings**. Review control totals, mapping, date replacements and supporting record counts. A populated supporting sheet replaces that entire register. Blank and omitted registers keep the previous rows. A new holding schedule must preserve references in retained sheets. After the first save, leave Holdings empty or omit it to update only supporting sheets. Choose **Validate supporting sheets** and check the replacement counts.
3. Choose **Save to portal** and **Confirm save**. After editing a position or note, use **Save draft** and **Confirm save**. Wait for **Verified on server**, check the version, counts and time, then choose **Open PE portal**. The page verifies the stored copy by reading it back. **Open portfolio** applies a local preview and **Save workbook** downloads an unencrypted backup. Neither action saves to the team server.
4. Sign in again from any browser to see the working version for your role. PE readers receive the last approved copy. Open rows for exact amounts and history. IRR needs dated flows with approved status that reconcile to paid in and distributions in the selected currency. A commitment can link a flow to its position. **Data** shows which registers have been supplied.
5. Choose **Submit for review** to freeze the saved revision. A reviewer can request changes or **Approve for PE readers**. A return needs another save and submission. **Start next draft** leaves the previous approval available. Conflicting saves are rejected. **Activity** shows the latest 100 recorded actions.

The shared request must fit 8 MB of JSON, 10,000 dated holdings and 20,000 supporting rows. Keep a backup before replacing a schedule. Supporting records are read-only in the portal. Document and wire registers exclude file bodies and bank details. Importing decision history cannot grant access, approve the team book or execute a payment. Document storage, payments, live Microsoft integrations and upstream approvals remain in their source systems.

See [Excel coverage and exceptions](portal/COVERAGE.md) for the source comparison, the checks available in **Data** and the limits of Excel ingestion.

The registers and their columns are those of `portal/catalog.json`, and the list is closed ([decision 0041](../../docs/decisions/0041-the-full-portal-on-own-files.md), D25). A saved book is arrays in its order, so a column more, or in another place, would make every saved book unreadable, and a test stops any change of the file. A table or a column that the application gains belongs to the full portal.

After a change to `portal/`, `portfolio/` or what they use, run `pnpm build:area` and commit the text files it writes together with their source. After a merge that met in these files, run it again. With the packages built (`pnpm typecheck`), `pnpm check:area` runs the tests of this folder, compares the registers with the application's tables (`portal/audit.mjs` names what is new, and stops only when a table or a column that a register was made from is gone) and checks that the built pages are what their sources give. CI runs it on every pull request.

Two made-up stores in `fixtures/`, written by the code that was live on 2026-12-22, stand for what the team has saved: the earlier portal's rows and the full portal's versions and files. A change to what the store keeps has to open them and go on from them. A table that is there already is never made again: a column that is only written into its `CREATE TABLE` is missing in the live store.

## PE storage and operations

The Worker uses the PE_TEAM SQLite Durable Object named `pe-office-v1`. The earlier trial store is isolated. No trial record or account is copied. Missing production storage fails closed. The offline workbook sandbox is for local testing only. Keep the default branch free of private workbooks, logs, credentials, organization names and screenshots of actual positions.

The store retains the current work and the last approved snapshot. Save regular backups to a controlled location. Downloads are unencrypted. The recent activity list is operational history, not an immutable audit archive. Access keys and session tokens are hashed. The authenticator seed must remain available to the private server to check time codes. Restrict Cloudflare and repository deployment access accordingly.

The independent PE owner key is 32 random bytes encoded as unpadded base64url. The site holds only the lowercase SHA-256 hex digest of that text: the first one in `team/owner.json`, and any later one in the Worker secret `PE_ADMIN_DIGEST`, which counts in its place. [When an authenticator is lost](#when-an-authenticator-is-lost) says how to change it. Rotate or revoke other credentials separately when required.

Run `node ChatGPT/hosting/team-check.mjs <wrangler-dry-run-directory>` with the site dependencies installed. The isolated browser profiles and SQLite instance exercise enrollment, access separation, approval, return, resubmission, conflicts, revocation and sign-out. They use generated test keys and make no live requests.

## Open a private PE portfolio

[PE portfolio](https://cameroncastle.com/secret/pe-portal/portfolio) starts empty. The public homepage and recorded demo keep their own data. Use synthetic trial schedules only. No file, row, value or note goes to the Worker. This page uses a first-party session check and the repository’s browser XLSX reader. This is a single-user workspace. There is no server-side portfolio database, multi-user approval, automatic sync across devices or writeback.

1. Sign in to the Lab, choose **PE portfolio** under **Demo data** and select **Add investment** for direct entry or download the Excel template. Fill the Holdings sheet or choose a UTF-8 CSV with headers. Use full currency amounts and a stable investment ID, unique across vehicles for each date. Cost, fair value, currency, reporting date, ID, name and vehicle are required. Use YYYY-MM-DD dates, the standard Excel date system and up to four decimal places. Supply values or verify the last saved formula results.
2. Optionally put independent source counts, cost and fair value on **Control totals**, one row per reporting date and currency. An incomplete set, a duplicate or a difference blocks import. Without controls, check displayed totals manually against the source.
3. Choose a worksheet and confirm column matches. **Validate holdings** checks every row. **Open portfolio** applies the complete schedule. The combined book supports 10,000 positions across dates. A file and its expanded workbook parts must each fit within 24 MB. **Import** adds dates and shows the impact on every existing date, including dropped currencies and missing notes. For blank incoming notes you can keep prior notes matched by date, currency and investment ID. Confirm before replacing an existing date.
4. Switch reporting date and currency. **Investments** searches the underlying schedule. Choose an investment to compare marks by ID across periods, edit a dated position or write a review note. Notes update as you type. **Undo** reverses the most recent change in this tab, including a full-date replacement. Removing the final holding requires clearing the book. **Exposure** groups by vehicle, sponsor, sector or strategy. **Review** surfaces concentrations, markdowns, large movements and notes. Changes compare reported values with the preceding available schedule in that currency. They include cash flows and changes in holdings. They are not returns.
5. Supply cumulative paid in and distributions to calculate DPI, RVPI and TVPI. The portal divides distributions, fair value, and their sum respectively by paid in. A missing input leaves the affected multiple blank. **Reports** downloads a reconciliation and schedule for one date and currency.
6. **Save workbook** downloads all dates, currencies and applied notes with totals for checking the next import. The totals on this copy come from the saved rows. Keep this file private. Reopen it through **Choose file**. Refreshing, leaving, clearing, locking or session expiry removes the in-memory book. The CFO rehearsal never receives these rows.

### Keep a private copy on this device

- Storage is optional. Choose **Enable encrypted autosave** and set a separate passphrase of at least 12 characters. Save the passphrase in a password manager. Wait for **Saved on this device** before leaving or locking the Lab. The session warning appears five minutes before expiry.
- To resume, sign in with your owner code, choose **Open saved portfolio** and enter the separate passphrase. Locking the Lab closes the decrypted view. The encrypted copy remains available in the same browser profile. **Delete device copy** removes it after confirmation and leaves the open rows in this tab.
- There is one encrypted copy per browser profile on this origin. Web Crypto derives a non-exportable AES-GCM key from the passphrase with PBKDF2-SHA-256, 600,000 iterations and a random salt. Only the encrypted schedule, version, salt, IV and revision identifier go into IndexedDB. The key and passphrase stay in memory. A second tab cannot replace a newer revision silently.
- Download a workbook backup. The Excel file is unencrypted. Clearing site data, using private browsing, losing the passphrase or browser eviction can make the saved copy unavailable. If a conflict or storage error occurs, download your current workbook before closing. On a conflict, reopen the device copy and review differences before importing any replacement.

### Microsoft trial view

A successful Dataverse sandbox read offers **Open PE portfolio** for the same returned rows. It stays read-only and supports the seven mapped fields, one date and up to 100 rows. It cannot import, export, edit or stage data. Closing the view returns to the connection. Disconnect and expiry clear the results.

After changing the portfolio source, run `pnpm build:area` and commit the regenerated `portfolio.txt` with the source. Browser checks cover the CSV to XLSX round trip and the Dataverse view using intercepted synthetic responses.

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

## Run the Microsoft sandbox

Open [PE data connection](https://cameroncastle.com/secret/pe-portal) with the owner code. **Test sample connection** checks discovery without reading holdings. **Run sample read** exercises a dated read and reconciliation using three synthetic holdings. No Microsoft login or company account is needed. The September sample has cost 26,000,000 and fair value 28,800,000 in USD. Try changing the last amount by one cent, then test the two failure scenarios.

[Decision 0034](https://github.com/recameron34-maker/Portfolio-Beach/blob/main/docs/decisions/0034-real-data-paths.md) sets the company-record path apart from the Lab. Use synthetic test positions here. The separate Team holdings reader uses Microsoft Graph for a designated workbook or the Dataverse Web API for a designated table. Its hosting, clearance and identity requirements still apply. Lab sign-in, a sample tie-out or approval of a rehearsal cannot open those gates.

### Microsoft sandbox

1. In an approved synthetic sandbox, register a single-tenant Microsoft Entra SPA with redirect URI `https://cameroncastle.com/secret/pe-portal`. Grant delegated Dynamics CRM `mcp.tools` with tenant consent. Limit the reader to the test table with a read-only security role. Enable Dataverse MCP and allow the app client ID in the environment’s Advanced Settings. Check any metering with the administrator. [Microsoft registration instructions](https://learn.microsoft.com/en-us/power-apps/maker/data-platform/data-platform-mcp-other-clients)
2. Open [Connection setup](https://cameroncastle.com/secret/pe-portal#setup) and validate test identifiers and logical names. This checks syntax and distinct columns locally. It sends no fields to the server. For a configured trial the administrator places the JSON in the private Worker secret `PE_DATAVERSE_CONFIG`. Editing the form cannot change the allowed destination. Keep settings outside Git. Use a flattened table with text for vehicle and uppercase currency code, a unique holding ID, amounts with up to four decimal places and a date-only column.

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

3. Sign in and select **Test connection**. This uses delegated authorization code with PKCE. It initializes MCP, lists tools and validates the input schema of `read_query`. It does not invoke a tool. Verify the tenant permits browser CORS for the site origin, the protocol header, and the session ID header if required. If cross-origin access fails, stop and consult the administrator.
4. Choose a date and expand **Inspect the read** to see the fixed SELECT. **Read trial holdings** checks the configuration again, rediscovers the tool and reads directly from the configured environment’s `/api/mcp`. It requests one extra row to detect overflow. The review stops for known partial responses, ambiguous output, more than 100 holdings, invalid dates, duplicate IDs or malformed fields. A successful tool check alone proves neither table access nor completeness.
5. Review each currency and vehicle. Compare the count, cost and fair value across all vehicles for each currency with a separate report for the same date. No exchange rates are assumed. A match checks those three totals only. Consult the source for row-level sign-off.
6. Disconnect to clear. Trial holdings, totals and the bearer token are in memory only. A one-time PKCE transaction in tab session storage expires after ten minutes. A trial ends on exit, on locking the Lab, or at the earliest of token expiry, owner session expiry and 30 minutes. Disconnecting does not end Microsoft single sign-on. Trial rows never reach the Worker, CFO book, exports or Power Apps.

## Owner access and checks

The optional short code opens the demo Lab for seven days. It is also the password with which its owner sets up the PE portal the first time ([Signing in](#signing-in)), where it opens nothing without an authenticator. Keep the Lab and the Microsoft sandbox on example records.

Only a session authenticated with the full owner key can enable or replace the code using a same-origin form POST to `/secret/quick/setup` with field `code`, or remove it using POST `/secret/quick/forget`. Never put credentials in a URL, log, screenshot or repository. The server stores a salted verifier and session digests in a separate object. Replacing or removing the code invalidates all temporary sessions. Owner key rotation also invalidates them.

The code expires seven days after creation. Each temporary session lasts at most eight hours, ending at the code deadline at the latest. Locking the Lab ends the Lab session. Up to eight sessions can be active. Five failed attempts pause short-code login globally for 15 minutes. Further groups of five extend the pause to two hours, then a day. A successful short-code login clears the counter. The original owner code remains available throughout.

The owner code is an Ed25519 signing seed. Only its public key is deployed in `owner.json`. Unlock issues a signed eight-hour Secure, HttpOnly cookie. The owner receives the code privately outside Git. To rotate, use the following in a private terminal outside the repository. Keep the newly created owner file private and set `PE_OWNER_PUBLIC_KEY` in the Worker environment to the printed public key. Existing cookies then fail verification.

```sh
node -e "const p = require('node:crypto').generateKeyPairSync('ed25519'); require('node:fs').writeFileSync('lab-access.txt', p.privateKey.export({format:'jwk'}).d,{mode:0o600,flag:'wx'}); console.log(p.publicKey.export({format:'jwk'}).x)"
```

Run `node --test ChatGPT/hosting/*.test.mjs` and the Lab Python tests. The root Wrangler entry bundles this folder privately. The original site Worker receives other paths. Cloudflare Workers Builds publishes from main.

For the browser journey, run `apps/site/node_modules/.bin/wrangler deploy --dry-run --outdir /tmp/pb-worker` from the mounted branch, then `node ChatGPT/hosting/browser-check.mjs /tmp/pb-worker`. Set `PW_CHROMIUM_PATH` to an installed Chromium executable if needed. The check opens a direct portal link through sign-in, visits 55 team sections and 11 CFO views at five viewport widths and follows a submission through release. It uses a disposable key and intercepts simulated Microsoft responses locally.

## Refresh the sample and artwork

Run `node ChatGPT/hosting/export-lake.mjs` from the repo with site dependencies installed. It bundles the licensed Cormorant Garamond wordmark face when present, extracts the stamp from the web app and bundles the existing LakeScene component and geometry for inline SVG drawing at the reader’s local time. The browser module and stylesheet sources use the Worker’s built-in text loader. The Worker supplies the app palette and embedded IBM Plex Sans fonts.

The development branch includes the Python scenario generator. On that branch, run `python3 ChatGPT/lab/secret/export_close.py` and format `ChatGPT/hosting/close.json` with the repository's Prettier. The export verifies every synthetic team's totals against the controller schedule. Keep the generated schedule and the PE sample together when promoting the hosting folder.
