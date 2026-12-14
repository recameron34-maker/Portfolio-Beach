/* eslint-disable @typescript-eslint/explicit-module-boundary-types -- plain JavaScript shared by Workers and Node tests, with JSDoc contracts */
const pe = '/secret/pe-portal';
const docs =
  'https://learn.microsoft.com/en-us/power-apps/maker/data-platform/data-platform-mcp-other-clients';
function page(title, body, signedIn = true) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} | Portfolio Beach</title>
<!--portfolio-theme--><style>
*{box-sizing:border-box}body{margin:0;background:var(--sand);color:var(--text);font:14px/1.5 var(--ui-font);font-variant-numeric:tabular-nums}
header{background:var(--bg);border-bottom:1px solid var(--border)}.bar,main{width:min(1060px,100%);margin:auto;padding:0 clamp(18px,4vw,44px)}
.bar{display:flex;align-items:center;justify-content:space-between;min-height:58px;gap:20px}.brand{font-weight:600;color:var(--primary)}.bar span{margin-left:10px;color:var(--muted);font-size:13px}
main{padding-block:32px 64px}h1,h2,p{margin:0}h1{font-size:clamp(22px,3vw,28px);color:var(--primary);letter-spacing:-.04em}h2{font-size:16px;color:var(--primary)}p{max-width:70ch;margin:8px 0 16px}a,summary{color:var(--primary)}
section,details,.gate{padding:22px;background:var(--bg);border:1px solid var(--border);margin-top:18px;border-radius:4px}
.gate{max-width:460px;margin:8vh auto}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:18px}
button{font:inherit;font-weight:600;background:var(--primary);color:var(--bg);padding:8px 14px;border:1px solid var(--primary);border-radius:4px;cursor:pointer}
button:disabled{background:var(--sand);color:var(--muted);border-color:var(--border);cursor:default}.quiet{background:var(--bg);color:var(--primary)}
select,input{font:inherit;padding:8px;border:1px solid var(--muted);border-radius:3px;max-width:100%}label{display:block;margin:12px 0 4px;font-weight:600}.gate input{width:100%;margin-bottom:12px}
nav{margin-bottom:18px}small{color:var(--muted)}summary{cursor:pointer;font-weight:600}li+li{margin-top:8px}code{overflow-wrap:anywhere}.scroll{overflow:auto}table{border-collapse:collapse;width:100%}td,th{padding:9px 12px;border-bottom:1px solid var(--border);text-align:left;white-space:nowrap}th{color:var(--muted);font-size:13px}#review-status{font-weight:500}.actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:12px}:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.grid section{display:flex;flex-direction:column;align-items:flex-start}.grid button{margin-top:auto}.grid select{margin-bottom:16px}#sample-actions{border-top:1px solid var(--border);margin-top:16px;padding-top:16px}th:nth-child(4),th:nth-child(5),td:nth-child(4),td:nth-child(5){text-align:right}pre{overflow:auto;background:var(--sand);padding:12px}
</style></head><body><header><div class="bar"><div class="brand">Portfolio Beach <span>Private Lab</span></div>
${signedIn ? '<form action="/secret/logout" method="post"><button class="quiet">Lock Lab</button></form>' : ''}</div></header><main>${body}</main></body></html>`;
}
/** @param {string} next Allowlisted return path. @param {boolean} denied */
export function gate(next, denied) {
  return page(
    'Private Lab',
    `<div class="gate"><h1>Open the Lab</h1><p>Enter your owner access code to view the team portals and CFO book.</p>
  ${denied ? '<p role="alert">The access code was not recognized.</p>' : ''}
  <form method="post" action="/secret/unlock"><input type="hidden" name="next" value="${next}">
  <label for="code">Access code</label><input id="code" name="code" type="password" required maxlength="64" autocomplete="current-password">
  <button>Open Lab</button></form></div>`,
    false,
  );
}
/** @param {boolean | null} ready True for configured, false for invalid, null for unconfigured. */
export function connector(ready) {
  return page(
    'PE data connection',
    `<nav><a href="/secret#after-team-pe">Private equity portal</a> / Data connection</nav>
  <h1>PE data connection</h1><p>Read holdings from Dataverse and check cost, fair value and currency by vehicle.</p>
  <div class="grid"><section><h2>Dataverse rehearsal</h2><p>Test the MCP connection with three sample holdings as of September 30, 2026.</p><label for="scenario">Test scenario</label><select id="scenario"><option value="ok">Complete extract</option><option value="denied">Read access denied</option><option value="missing">Missing fair value</option></select><button id="demo">Run sample read</button></section>
  <section><h2>Company Dataverse</h2><p id="connection">${ready === true ? 'Configured. Sign in with your approved company account to read holdings.' : ready === false ? 'The administrator configuration needs correction.' : 'Awaiting company approval and administrator configuration.'}</p><button id="signin" ${ready === true ? '' : 'disabled'}>Sign in with Microsoft</button></section></div>
  <section><h2>Holdings review</h2><div id="live-actions" hidden><label for="asof">Reporting date</label><input type="date" id="asof"><div class="actions"><button id="read">Read company holdings</button><button class="quiet" id="disconnect">Disconnect and clear</button></div></div>
  <p id="review-status" role="status" aria-live="polite">Choose a data source to begin.</p><div class="scroll" id="results"></div><small>Company results stay in this tab. The CFO book uses the approved sample snapshot.</small>
  <div id="sample-actions" hidden><h2>Power Apps rehearsal</h2><p id="handoff-status" role="status">Check whether the assistance tool is available for these sample holdings.</p>
  <button class="quiet" id="discover">Test Power Apps</button><button id="handoff" hidden>Simulate review request</button></div></section>
  <details id="setup"><summary>Set up an approved Microsoft connection</summary><ol>
  <li>Register a single-tenant Entra app. Choose the Single-page application platform and set the redirect URI to <code>https://cameroncastle.com${pe}</code>.</li>
  <li>Grant delegated Dynamics CRM <code>mcp.tools</code> permission, obtain company consent and assign the reader access to the approved Dataverse records.</li>
  <li>In Power Platform admin center, enable Dataverse Model Context Protocol for the environment and add the app’s client ID under Advanced Settings.</li>
  <li>Have the site administrator set the private Worker binding <code>PE_DATAVERSE_CONFIG</code> with the approved environment and holdings column map. The connector reads up to 100 positions per date.<details><summary>View settings template</summary><pre id="template"></pre><p>Replace the example identifiers and logical names in the private Worker settings. Use a date-only reporting column and a three-letter currency code.</p></details></li>
  <li>Sign in above, choose a date and review the returned holdings. Use the <a href="/secret#guide">Power Apps rehearsal</a> to explore the separate assistance workflow.</li>
  </ol><a href="${docs}" rel="noreferrer">Microsoft’s remote MCP client setup</a></details>
  <script type="module" src="/secret/pe-portal/client.js"></script>`,
  );
}
