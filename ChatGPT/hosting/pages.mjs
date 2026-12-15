/* eslint-disable @typescript-eslint/explicit-module-boundary-types -- Worker and Node share these HTML renderers. */
const pe = '/secret/pe-portal';
const docs =
  'https://learn.microsoft.com/en-us/power-apps/maker/data-platform/data-platform-mcp-other-clients';
const brand =
  '<div class="word"><img alt="" src="<!--portfolio-stamp-->"><span>Portfolio Beach</span></div>';
const rule = 'Mock roles and synthetic positions. Work in this tab lasts until you lock the Lab.';
const icons = {
  home: 'M3 10l9-8 9 8v11h-6v-7H9v7H3Z',
  positions: 'M3 7h18v14H3z M8 7V3h8v4 M3 12h18M10 11v3h4v-3',
  teams: 'M2 4h8v6H2z M14 4h8v6h-8z M2 14h8v6H2z M14 14h8v6h-8z',
  findings: 'M2 5h20v14H2z M2 5l10 8L22 5',
  reviews: 'M4 5h16v16H4z M9 3h6v4H9z M8 14l3 3 5-6',
  checks: 'M12 3L2 21h20Z M12 10v4 M12 17v.5',
  reporting: 'M5 2h10l4 4v16H5z M14 2v6h5 M8 18v-4h2v4 M14 18v-7h2v7',
  history: 'M3 4v6h6 M3 10a9 9 0 1 1 2 8 M12 7v6l4 2',
  pe: 'M9 7l8 8 M15 4l5 5-5 6-6-6z M16 5l3-3 M19 8l3-3 M9 11l-5 5 4 4 5-5 M6 18l-4 4',
  onboarding: 'M4 3h16v18H4z M8 7h8M8 12h8M8 17h5',
  walkthrough: 'M2 4h7l3 2 3-2h7v16h-7l-3 2-3-2H2Z M12 6v16',
  menu: 'M3 5h18M3 12h18M3 19h18',
};
const icon = (key) =>
  `<svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" fill="none"><path d="${icons[key]}"/></svg>`;
const nav = (key, title, href = '/secret#' + key) =>
  `<a data-route="${key}" href="${href}">${icon(key)}${title}</a>`;
const roles = '<select aria-label="Rehearsal role" class="role" hidden></select>';
const shell = `<aside class="rail" id="rail">${brand}
<div class="phone"><p class="hint">${rule}</p><div class="username"></div>${roles}</div>
<nav aria-label="Private Lab">
<div class="navgroup">Company</div>
${nav('home', 'CFO book')}${nav('positions', 'Positions')}${nav('teams', 'Team portals')}${nav('findings', 'Review queue')}
<div id="portal-navigation"></div><div class="navgroup">Quarter end</div>
${nav('reviews', 'Submissions')}${nav('checks', 'Surveillance')}${nav('reporting', 'Reporting')}${nav('history', 'Activity')}
<div class="navgroup">Data</div>
${nav('pe', 'PE data connection', pe)}
<div class="navgroup">Walkthroughs</div>
${nav('onboarding', 'Onboarding', '/secret/onboarding')}${nav('walkthrough', 'Finance guide', '/secret/walkthrough')}
</nav></aside><button type="button" class="shade" hidden aria-label="Close navigation"></button>
<div class="app"><header class="bar"><button id="menu" class="phone link" aria-label="Open navigation" aria-expanded="false" aria-controls="rail">${icon('menu')}</button>
<img class="phone" width="24" height="24" src="<!--portfolio-stamp-->" alt="">
<span class="status watch">Prototype</span><span class="rule" title="${rule}">${rule}</span>
<span class="phone username"></span><div class="user wide"><div class="who"><span class="avatar"></span><span class="username"></span></div>${roles}</div>
<form method="post" action="/secret/logout"><button class="link">Lock Lab</button></form></header>`;
function page(title, body, signedIn = true) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} | Portfolio Beach</title><link rel="icon" href="<!--portfolio-stamp-->"><!--portfolio-theme--></head>
<body><a class="skip" href="#main">Skip to content</a>
${signedIn ? shell : `<header class="bar signin">${brand}<span class="muted">Private Lab with mock roles and synthetic portfolio data.</span></header>`}
<main id="main" tabindex="-1">${body}</main>
${signedIn ? '</div><script type="module" src="/secret/workspace.js"></script>' : ''}</body></html>`;
}
export function gate(next, denied, nonce) {
  return page(
    'Sign in',
    `<div class="gate">
 <figure><div id="postcard"></div><!--portfolio-lake--><figcaption>Greetings from Portfolio Beach.</figcaption></figure>
 <h1>Sign in</h1><p class="intro">Enter your owner access code to open the private Lab.</p>
 ${denied ? '<p role="alert">The access code was not recognized.</p>' : ''}
 <form method="post" action="/secret/unlock"><input type="hidden" name="next" value="${next}">
 <label for="code">Access code</label><div class="actions"><input id="code" name="code" type="password" required maxlength="64" autocomplete="current-password">
 <button>Open Lab</button></div></form>
 <script nonce="${nonce}">
   // Preserve same-page links through the sign-in redirect without sending fragments to the server.
   const form = document.querySelector('.gate form');
   form.addEventListener('submit', () => {
     const target = new URL(form.action);
     target.hash = location.hash;
     form.action = target.href;
   });
 </script></div>`,
    false,
  );
}
export function workspace() {
  return page(
    'CFO book',
    '<p role="status">Opening the September book…</p><noscript>Enable JavaScript to use the Lab.</noscript>',
  );
}
export function connector(ready) {
  return page(
    'PE data connection',
    `<div class="trail"><a href="/secret#team-pe">Private equity</a> / Data</div>
 <h1>PE data connection</h1><p class="intro">Review holdings by vehicle before sending the sample schedule to Finance.</p>
 <div class="split"><section><h2>Dataverse rehearsal</h2><p>Test the MCP read against three synthetic positions for Sep 30, 2026.</p>
 <div class="field"><label for="scenario">Test scenario</label><div class="row" style="justify-content:flex-start"><select id="scenario"><option value="ok">Complete extract</option><option value="denied">Read access denied</option><option value="missing">Missing fair value</option></select><button id="demo" disabled>Run sample read</button></div></div></section>
 <section><h2>Company Dataverse</h2><p id="connection">${ready === true ? 'Configured. Sign in with your approved company account to read holdings.' : ready === false ? 'The administrator configuration needs correction.' : 'Awaiting company approval and administrator configuration.'}</p>
 <div class="actions"><button id="signin" disabled>Sign in with Microsoft</button><a href="#setup">Connection setup</a></div>
 <div id="live-actions" hidden><div class="field"><label for="asof">Reporting date</label><input type="date" id="asof"></div>
 <div class="actions"><button id="read">Read company holdings</button><button class="quiet" id="disconnect">Disconnect and clear</button></div></div></section></div>
 <section><h2>Holdings review</h2>
 <p id="review-status" role="status">Choose a data source to begin.</p><div id="results" class="scroll"></div>
 <small>Company results are read-only. They clear when you disconnect or leave and never enter the sample book.</small></section>
 <div id="sample-actions" class="split" hidden><section><h2>Finance review</h2><p id="stage-status"></p><div class="actions"><button id="stage-pe">Stage PE holdings</button><a href="/secret#reviews">View submissions</a></div></section>
 <section><h2>Power Apps rehearsal</h2><p id="handoff-status" role="status">Check whether the assistance tool is available for these sample holdings.</p>
 <div class="actions"><button class="quiet" id="discover">Test Power Apps</button><button id="handoff" hidden>Simulate review request</button></div></section></div>
  <details id="setup"><summary>Set up an approved Microsoft connection</summary><ol>
  <li>Register a single-tenant Entra app. Choose the Single-page application platform and set the redirect URI to <code>https://cameroncastle.com${pe}</code>.</li>
  <li>Grant delegated Dynamics CRM <code>mcp.tools</code> permission, obtain company consent and assign the reader access to the approved Dataverse records.</li>
  <li>In Power Platform admin center, enable Dataverse Model Context Protocol for the environment and add the app’s client ID under Advanced Settings.</li>
  <li>Have the site administrator set the private Worker settings with the approved environment and holdings column map. The connector reads up to 100 positions per date.<details><summary>View settings template</summary><pre id="template"></pre><p>Replace the example identifiers and logical names in the private Worker settings. Use a date-only reporting column and a three-letter currency code.</p></details></li>
  <li>Sign in above, choose a date and review the returned holdings. Use the <a href="/secret/walkthrough#guide">Power Apps rehearsal</a> to explore the separate assistance workflow.</li>
  </ol><a href="${docs}" rel="noreferrer">Microsoft’s remote MCP client setup</a></details>
  `,
  );
}
