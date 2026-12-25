/* eslint-disable @typescript-eslint/explicit-module-boundary-types -- Worker and Node share these HTML renderers. */
import { qrDrawing } from './team/qr.mjs';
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
<div class="navgroup">Private equity</div>
<a href="/secret/team/app/">${icon('pe')}PE team login</a>
<a href="/secret/team">${icon('teams')}PE team book</a>
<div class="navgroup">Demo data</div>
<a href="${pe}/portfolio">${icon('positions')}PE portfolio</a>
${nav('pe', 'PE data connection', pe)}
<div class="navgroup">Walkthroughs</div>
${nav('onboarding', 'Onboarding', '/secret/onboarding')}${nav('walkthrough', 'Finance guide', '/secret/walkthrough')}
</nav></aside><button type="button" class="shade" hidden aria-label="Close navigation"></button>
<div class="app"><header class="bar"><button id="menu" class="phone link" aria-label="Open navigation" aria-expanded="false" aria-controls="rail">${icon('menu')}</button>
<img class="phone" width="24" height="24" src="<!--portfolio-stamp-->" alt="">
<span class="status watch">Prototype</span><span class="rule" title="${rule}">${rule}</span>
<span class="phone username"></span><div class="user wide"><div class="who"><span class="avatar"></span><span class="username"></span></div>${roles}</div>
<form method="post" action="/secret/logout"><button class="link">Lock Lab</button></form></header>`;
function page(title, body, signedIn = true, notice = rule) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} | Portfolio Beach</title><link rel="icon" href="<!--portfolio-stamp-->"><!--portfolio-theme--></head>
<body><a class="skip" href="#main">Skip to content</a>
${signedIn ? shell.replaceAll(rule, notice) : `<header class="bar signin">${brand}<span class="muted">Private Lab with mock roles and synthetic portfolio data.</span></header>`}
<main id="main" tabindex="-1">${body}</main>
${signedIn ? '</div><script type="module" src="/secret/workspace.js"></script>' : ''}</body></html>`;
}
export function gate(next, denied, nonce, limited = false) {
  return page(
    'Sign in',
    `<div class="gate">
 <figure><div id="postcard"></div><!--portfolio-lake--><figcaption>Greetings from Portfolio Beach.</figcaption></figure>
 <h1>Sign in</h1><p class="intro">Enter your owner access code to open the private Lab.</p>
 ${limited ? '<p role="alert">Short code sign-in is paused after repeated attempts. Try later or use the full owner code.</p>' : denied ? '<p role="alert">The access code was not recognized.</p>' : ''}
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
export function privatePortfolio() {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>PE portfolio | Portfolio Beach</title><link rel="icon" href="<!--portfolio-stamp-->"><!--portfolio-theme--></head>
<body><a class="skip" href="#private-portfolio">Skip to content</a>
<header class="bar book-bar">${brand}<div class="actions"><a href="/secret">Private Lab</a><a href="/secret/team">PE team book</a><a href="${pe}">PE data connection</a><form method="post" action="/secret/logout"><button class="link">Lock Lab</button></form></div></header>
<main id="private-portfolio" tabindex="-1"><p role="status">Opening private equity…</p><noscript>Enable JavaScript to use the portfolio.</noscript></main>
<script type="module" src="${pe}/portfolio.js"></script></body></html>`;
}
export function connector(ready) {
  return page(
    'PE data connection',
    `<div class="trail"><a href="/secret#team-pe">Private equity</a> / Data</div>
 <div class="row"><h1>PE data connection</h1><a id="setup-link" href="#setup">Connection setup</a></div>
 <p class="intro">Use synthetic positions for the trial. Compare one reporting date with the source schedule. <a href="${pe}/portfolio">Open PE portfolio from Excel or CSV</a>.</p>
 <div class="split" id="trial">
 <section><div class="row"><h2>Company Dataverse</h2><span class="status" id="trial-state">${ready === true ? 'Configured' : 'Setup needed'}</span></div>
 <p id="connection">${ready === true ? 'Configured. Sign in with your company account to test access.' : ready === false ? 'The administrator configuration needs correction.' : 'Prepare a test mapping for an approved Dataverse sandbox. The administrator controls sign-in.'}</p>
 <div class="actions" id="signin-actions"><button id="signin" disabled>Sign in with Microsoft</button>${ready === true ? '' : '<a href="#setup">Prepare mapping</a>'}</div>
 <div id="live-actions" hidden>
 <div class="actions"><button id="check">Test connection</button><button class="quiet" id="disconnect">Disconnect and clear</button></div>
 <p class="hint" id="test-status" role="status"></p>
 </div></section>
 <section id="live-read" hidden><h2>Read holdings</h2>
 <p>One date, up to 100 holdings. Reads go directly to Microsoft.</p>
 <div class="field"><label for="asof">Reporting date</label><div class="actions"><input type="date" id="asof" autocomplete="off" disabled><button id="read" disabled>Read trial holdings</button></div></div>
 <details><summary>Inspect the read</summary><pre id="query"></pre></details></section>
 <section id="rehearsal"><div class="row"><h2>Dataverse rehearsal</h2><span class="status">Synthetic</span></div><p>Test the same read against three sample positions for Sep 30, 2026.</p>
 <div class="field"><label for="scenario">Test scenario</label><div class="actions"><select id="scenario"><option value="ok">Complete extract</option><option value="denied">Read access denied</option><option value="missing">Missing fair value</option></select><button class="quiet" id="demo-check" disabled>Test sample connection</button><button id="demo" disabled>Run sample read</button></div></div></section></div>
 <section id="review"><div class="row"><h2>Holdings review</h2><div id="filters" class="actions" hidden></div></div>
 <p id="review-status" role="status">Sign in for the read-only trial or run a sample read.</p>
 <div id="totals"></div><div id="results"></div>
 <div id="controls"></div>
 <p class="hint">Trial results clear on disconnect, sign-in expiry or leaving this page. Only synthetic holdings can enter Finance review or the Power Apps rehearsal.</p></section>
 <div id="sample-actions" class="split" hidden><section><h2>Finance review</h2><p id="stage-status"></p><div class="actions"><button id="stage-pe">Stage PE holdings</button><a href="/secret#reviews">View submissions</a></div></section>
 <section><h2>Power Apps rehearsal</h2><p id="handoff-status" role="status">Check whether the assistance tool is available for these sample holdings.</p>
 <div class="actions"><button class="quiet" id="discover">Test Power Apps</button><button id="handoff" hidden>Simulate review request</button></div></section></div>
 <details id="setup"><summary>Set up the Microsoft trial</summary>
 <ol>
 <li>Register a single-tenant Microsoft Entra app. Select Single-page application and add the redirect URI <code>https://cameroncastle.com${pe}</code>.</li>
 <li>Grant delegated Dynamics CRM <code>mcp.tools</code> permission with tenant consent. Give the reader read-only access to the trial table.</li>
 <li>In Power Platform admin center, open the environment’s Settings, then Product and Features. Enable Dataverse Model Context Protocol and allow the client ID in Advanced Settings.</li>
 </ol>
 <a href="${docs}" rel="noreferrer">Microsoft’s registration guide</a>
 <section><h2>${ready ? 'Active field mapping' : 'Prepare the field mapping'}</h2>
 <p>${ready ? 'The site administrator controls the approved destination and column names.' : 'Enter sandbox identifiers and logical names only. Keep passwords, keys and records out of this form. Drafts stay in this tab and cannot change the live connection.'}</p>
 <div id="mapping"></div>
 <p class="hint">Map a unique holding ID, plain text vehicle and three-letter currency code, two amounts in that currency and a date-only reporting column. Use logical names, including the publisher prefix.</p>
 <div id="draft" hidden><div class="actions"><button id="prepare">Validate mapping</button><button id="reset-map" class="quiet">Clear draft</button></div>
 <p id="map-status" role="status"></p><div id="prepared" hidden>
 <pre id="template"></pre><button class="quiet" id="copy-map">Copy settings</button></div></div></section>
 <section><h2>Run the trial</h2><p>For a synthetic trial, the administrator can save the test mapping in the private Worker secret <code>PE_DATAVERSE_CONFIG</code> and reload this page. Keep company records and production settings out of the Lab.</p>
 <p>Sign in, test the connection, then read one approved reporting date. Compare the returned totals with an independent source report.</p>
 <a href="#trial">Back to connection</a></section></details>`,
    true,
    'Read-only PE trial. Rehearsal roles apply only to sample data.',
  );
}

export function teamGate(denied, shared = true) {
  return page(
    'Team sign-in',
    `<div class="gate"><h1>Private equity team</h1>
 <p class="intro">${shared ? 'Enter the individual team code issued by your Lab owner.' : 'Enter your eight-hour workbook pass. Each participant works on a separate file in their browser.'} Use synthetic trial data only.</p>
 ${denied ? '<p role="alert">The team code is invalid, expired or revoked.</p>' : ''}
 <form method="post" action="/secret/team/unlock"><label for="team-code">${shared ? 'Team code' : 'Workbook pass'}</label><div class="actions">
 <input id="team-code" name="code" type="password" autocomplete="${shared ? 'current-password' : 'off'}" maxlength="160"  required><button>Open team book</button></div></form>
 <p><a href="/secret/team/owner">Sign in as Lab owner</a></p></div>`,
    false,
  ).replace(
    'Private Lab with mock roles and synthetic portfolio data.',
    'Private equity · Team trial',
  );
}
export function teamPage(owner) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <title>PE team book | Portfolio Beach</title><link rel="icon" href="<!--portfolio-stamp-->"><!--portfolio-theme--></head>
 <body><a class="skip" href="#team-home">Skip to content</a><header class="bar book-bar">${brand}<div class="actions">
 ${owner ? '<a href="/secret">Private Lab</a><a href="/secret/pe-portal/portfolio">Personal portfolio</a>' : ''}
 <span id="team-user"></span><form method="post" action="/secret/team/logout"><button class="link">Sign out</button></form></div></header>
 <main id="team-home" tabindex="-1"><p role="status">Opening the team book…</p><noscript>Enable JavaScript to open the team book.</noscript></main>
 <script type="module" src="/secret/team/app.js"></script></body></html>`;
}

export function teamWorkbook(owner) {
  return teamPage(owner)
    .replace('<main id="team-home"', '<main class="pe-book" id="team-home"')
    .replace(
      '<p role="status">Opening the team book…</p>',
      `
 <div class="row"><h1>PE team trial</h1><span id="team-expires" class="status"></span></div>
 <p class="intro">Workbook mode · Use synthetic schedules only. Your changes stay in this tab until you download a workbook. Shared storage and approvals are off.</p>
 ${
   owner
     ? `<details id="issue-pass"><summary>Give a teammate access</summary>
 <p class="intro">Create one pass per participant. Each pass opens this workbook page for eight hours from issue. Anyone with the pass can reuse it until expiry. Individual early revocation is unavailable in workbook mode.</p>
 <p class="intro">Send the team link and pass privately. Keep the owner code to yourself. Teammates cannot open the rest of your Lab.</p>
 <label class="book-field">Team link<input readonly value="https://cameroncastle.com/secret/team"></label>
 <div class="actions"><label class="book-field">Confirm owner code<input id="owner-confirm" type="password" autocomplete="off" maxlength="64"></label><button id="issue">Create workbook pass</button></div>
 <p id="issue-status" role="status"></p>
 <div class="actions" id="pass-result" hidden><label class="book-field">New workbook pass<input id="issued" readonly autocomplete="off"></label><button class="quiet" id="copy-pass">Copy pass</button><button class="link" id="hide-pass">Hide pass</button></div></details>`
     : ''
 }
 <details><summary>How to run a team review</summary>
 <p class="intro">One editor prepares a schedule and chooses Save workbook. Share that file through your approved channel. A reviewer opens the file here, checks the totals and adds dated review notes. Save a new copy to return it. Decide who holds the latest version before editing. Reports downloads a valuation report for one date and currency.</p></details>
 <div id="team-workbook"></div>`,
    );
}

/** A page around the sign-in. Without the postcard where what there is to do takes the screen. */
function peSignIn(title, form, postcard = true) {
  return page(
    title,
    `<div class="gate sheet">
 ${postcard ? '<figure><div id="postcard"></div><!--portfolio-lake--><figcaption>Greetings from Portfolio Beach.</figcaption></figure>' : ''}
 <h1>${title}</h1>${form}</div>`,
    false,
  ).replace(
    'Private Lab with mock roles and synthetic portfolio data.',
    'Private equity · Team access',
  );
}
/**
 * The sign-in page. `alert` says why the last attempt did not work. `door` is the address under
 * /secret/team it leads to, the full portal's by default. `enroll` asks for the full key, which is
 * what pairs an authenticator with a portal that has been in use.
 */
export function portalGate(alert = '', door = '/app', enroll = false) {
  return peSignIn(
    enroll ? 'Pair your authenticator' : 'Private equity',
    `<p class="intro">${enroll ? 'This portal has been in use, and no authenticator is paired with it now. To pair one, enter the full key from your private PE owner file. From then on your password and the six digits are enough again.' : 'Sign in to your team&#39;s portal. The six digits from your authenticator app come next.'}</p>
 ${alert ? '<p role="alert">' + alert + '</p>' : ''}
 <form method="post" action="/secret/team${door}/unlock">${enroll ? '<input type="hidden" name="pairing" value="1">' : ''}
 <label for="code">${enroll ? 'Full PE owner key' : 'Password or access code'}</label><div class="actions"><input id="code" name="code" type="password" required maxlength="2000" autocomplete="current-password">
 <button>Continue</button></div></form><p class="hint">${enroll ? 'Keep your full key private: it is the way back when a phone or a password is lost.' : 'Were you invited? Open the link you were given, or paste it here. For the owner: your own password, and the full key always works too.'}</p>`,
  );
}
/** The address an authenticator app takes an account from, as a code to scan or a link to tap. */
function pairing(setupKey, name) {
  // As much of the name as the code to scan has room for: a letter can take up to twelve signs.
  const letters = [...name];
  while (encodeURIComponent(letters.join('')).length > 70) letters.pop();
  const issuer = encodeURIComponent('Portfolio Beach PE');
  return `otpauth://totp/${issuer}:${encodeURIComponent(letters.join('').trim())}?secret=${setupKey}&issuer=${issuer}`;
}
const signs = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
/**
 * Asks for the six digits, and the first time shows what to pair with. `refused` is the field that
 * `error` is about: the keyboard starts there, so nobody has to look for why it did not work.
 */
export function verifyGate(
  { setupKey, name = 'Owner', organization, firm = '', refused = 'otp', error },
  nonce,
) {
  const alert = error ? '<p role="alert" id="refused">' + error + '</p>' : '';
  const led = (field) =>
    error && refused === field ? ' autofocus aria-invalid="true" aria-describedby="refused"' : '';
  // Sent once: a second press would end the sign-in that the first one completes.
  const form = `<form method="post" action="/secret/team/verify">
  ${organization ? '<label for="organization">Name of your firm or team</label><input id="organization" name="organization" value="' + firm.replace(/[&<>"]/g, (sign) => signs[sign]) + '" maxlength="48" required autocomplete="organization"' + led('organization') + '>' : ''}
  <label for="otp">Six-digit code</label><div class="actions"><input id="otp" name="otp" inputmode="numeric" pattern="[0-9]{3} ?[0-9]{3}" maxlength="7" required autocomplete="one-time-code"${led('otp')}><button>${setupKey ? 'Finish' : 'Verify'}</button></div>
  </form>
  <script nonce="${nonce}">
   let sent = false;
   const again = () => (sent = false);
   document.querySelector('form').addEventListener('submit', (event) => {
     if (sent) return event.preventDefault();
     sent = true;
     setTimeout(again, 15000);
   });
   addEventListener('pageshow', again);
  </script>`;
  const again = '<a href="/secret/team/app/">Start again</a>';
  if (!setupKey)
    return peSignIn(
      'Verify your sign-in',
      `<p>Open the Portfolio Beach PE entry in your authenticator app.</p>${alert}${form}<p class="hint">You have five minutes. ${again}</p>
 <p class="hint">Did you never finish setting up here? Then somebody used your password or your link before you, also when your app shows digits. If you were invited, tell the owner, who can remove that access and invite you again. If you are the owner, take the portal back with the steps in the README.</p>`,
    );
  const address = pairing(setupKey, name);
  return peSignIn(
    'Set up your authenticator',
    `<p class="intro">You do this once. From then on you sign in with what you just used and the six digits the app shows.</p>
  <ol class="pairing"><li>On your phone, open an authenticator app and add an account. In Microsoft Authenticator choose Other account.</li>
  <li>Scan this code with it. Is this page open on that phone? <a href="${address.replaceAll('&', '&amp;')}">Tap here instead</a>.
  ${qrDrawing(address, 'Code to scan with your authenticator app')}
  <details><summary>The camera does not read it</summary><p>Enter this key by hand, with Portfolio Beach PE as the name of the account and a key based on time.</p>
  <code id="setup-key">${setupKey}</code></details></li>
  <li>Enter the six digits the app shows.${alert}${form}</li></ol>
  <p class="hint">You have 15 minutes. ${again}</p>
  <p class="hint">Show this page to nobody. If you had to start again, the code is a new one: remove the entry you made before from the app.</p>`,
    false,
  );
}
/**
 * Where the link of an invitation leads (decision 0043). The code stands behind the # of the link:
 * a browser sends that nowhere, so no log and no other site has it. The page puts it in the field
 * and takes it out of the address bar, and the person goes on.
 */
export function invitedPage(nonce) {
  return peSignIn(
    'You are invited',
    `<p class="intro">This is your way into the team&#39;s private equity portal. Have your phone at hand: you need an authenticator app, for example Microsoft Authenticator.</p>
 <form method="post" action="/secret/team/app/unlock">
 <label for="code">Your access code</label><div class="actions"><input id="code" name="code" type="password" required maxlength="2000" autocomplete="current-password">
 <button>Continue</button></div></form>
 <p class="hint" id="invited">Paste the link you were given, if the field is empty.</p>
 <p class="hint">Keep the link: you sign in with it each time, together with the six digits from your phone.</p>
 <script nonce="${nonce}">
   function take() {
     if (location.hash.length < 2) return;
     const code = /^#([\\w-]{43})(?![\\w-])/.exec(location.hash)?.[1] ?? '';
     document.getElementById('code').value = code;
     document.getElementById('invited').textContent = code
       ? 'Your code is filled in. Choose Continue.'
       : 'This link is not whole. Copy all of it from the message, and paste it here.';
     history.replaceState(null, '', location.pathname);
   }
   take();
   addEventListener('hashchange', take);
 </script>`,
  );
}
/** Shown in the second tab a person signed in from, while the portal waits in the first. */
export function signedInAgainPage() {
  return peSignIn(
    'You are signed in again',
    '<p class="intro">Go back to the tab with the portal: it carries on where it was, with your changes. You can close this one.</p>',
  );
}
export function portalPage() {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <title>Portfolio | Portfolio Beach</title><link rel="stylesheet" href="/secret/team/portal.css"></head>
 <body><div id="root"><p role="status">Opening the saved portfolio…</p></div><script type="module" src="/secret/team/portal.js"></script></body></html>`;
}
