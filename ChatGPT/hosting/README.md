# Private Lab on cameroncastle.com

Open [the Lab](https://cameroncastle.com/secret) with the private owner code. The finance book and onboarding walkthrough contain synthetic snapshots. The private equity portal links to [PE data connection](https://cameroncastle.com/secret/pe-portal), where **Run sample read** exercises MCP discovery, tool selection, a dated SELECT and row validation. Select a denied read or missing fair value to check the failure path. After a complete sample read, **Test Power Apps** discovers the assistance tool. **Simulate review request** rehearses a separate sample handoff. **Lock Lab** removes the browser session cookie.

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

Run `node --test ChatGPT/hosting/hosting.test.mjs` and the Lab Python tests. The root Wrangler entry bundles this folder privately. The original site Worker receives other paths. Cloudflare Workers Builds publishes from main.

For the browser journey, run `apps/site/node_modules/.bin/wrangler deploy --dry-run --outdir /tmp/pb-worker` from the mounted branch, then `node ChatGPT/hosting/browser-check.mjs /tmp/pb-worker`. Set `PW_CHROMIUM_PATH` to an installed Chromium executable if needed. The check uses a disposable key and intercepts simulated Microsoft responses locally.
