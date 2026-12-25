/* eslint-disable @typescript-eslint/explicit-module-boundary-types -- plain JavaScript shared by Workers and Node tests, with JSDoc contracts */
import { team, serveTeam } from './team/routes.mjs';
import { namesPrivateFolder } from '../../apps/site/src/private/portal-routes.ts';
import { scaledSheet } from '../../apps/web/src/lib/units.ts';
import { configuration, patterns, sample } from './config.mjs';
import {
  authorized,
  signedOwner,
  sessionRemaining,
  unlock,
  clearCookie,
  sessionCookie,
  endQuickSession,
} from './session.mjs';
import { prepare, quickLogin, forget } from './quick.mjs';
import { gate, connector, workspace, privatePortfolio } from './pages.mjs';
const start = '/secret',
  pe = start + '/pe-portal',
  portfolio = pe + '/portfolio',
  guide = start + '/walkthrough',
  onboard = start + '/onboarding';
const origin = 'https://cameroncastle.com';
const allowedReturn = (path) =>
  [team, pe, portfolio, onboard, guide].includes(path) ? path : start;
async function smallBody(req, limit) {
  let length = 0,
    body = '';
  if (!req.body || Number(req.headers.get('content-length')) > limit) throw Error('Invalid body');
  const reader = req.body.getReader(),
    decoder = new TextDecoder();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return body + decoder.decode();
      length += value.byteLength;
      if (length > limit) throw Error('Request too large');
      body += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}
function fixtureReply(input, fixture, mode) {
  const { method, id, params } = input;
  const rpc = (result) => ({ jsonrpc: '2.0', id, result });
  if (input.jsonrpc !== '2.0')
    return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } };
  if (method === 'notifications/initialized' && id === undefined) return null;
  if (!Number.isSafeInteger(id))
    return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } };
  if (method === 'initialize')
    return rpc({
      protocolVersion: '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: 'pe-rehearsal', version: '1.0' },
    });
  if (mode === 'powerapps') {
    if (method === 'tools/list')
      return rpc({
        tools: [
          {
            name: 'request_assistance',
            inputSchema: { type: 'object', properties: {}, additionalProperties: false },
            annotations: { readOnlyHint: false },
          },
        ],
      });
    if (
      method === 'tools/call' &&
      params?.name === 'request_assistance' &&
      params.arguments &&
      Object.keys(params.arguments).length === 0
    )
      return rpc({
        content: [{ type: 'text', text: 'Sample assistance requested.' }],
        structuredContent: { feed: 'Needs Attention' },
      });
    return { jsonrpc: '2.0', id, error: { code: -32602, message: 'Unsupported sample action' } };
  }
  if (method === 'tools/list')
    return rpc({
      tools: [
        {
          name: 'read_query',
          description: 'Read September sample PE holdings',
          inputSchema: {
            type: 'object',
            properties: { query: { type: 'string' } },
            required: ['query'],
          },
          annotations: { readOnlyHint: true },
        },
      ],
    });
  const keys = Object.values(sample.columns);
  const expected =
    'SELECT TOP 101 ' +
    keys.join(', ') +
    ' FROM ' +
    sample.table +
    ' WHERE ' +
    sample.columns.asOf +
    " = '" +
    fixture.as_of +
    "' ORDER BY " +
    sample.columns.id;
  if (
    method === 'tools/call' &&
    params?.name === 'read_query' &&
    params.arguments?.query === expected
  ) {
    return rpc({
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            rows: fixture.records.map((row) => ({
              ...row,
              ...(mode === 'missing' &&
                row === fixture.records[1] && { [sample.columns.fairValue]: null }),
              [sample.columns.currency]: fixture.currency,
              [sample.columns.asOf]: fixture.as_of,
            })),
          }),
        },
      ],
    });
  }
  return { jsonrpc: '2.0', id, error: { code: -32602, message: 'Unsupported fixture request' } };
}
/**
 * @param {(request: Request, env: object, ctx?: object) => Promise<Response>} publicFetch
 * @param {{ground?: object, book: string, onboarding: string, client: string, portfolio: string, protocol: string, verifier: string, fixture: object, close: object, workflow: string, workspaceScript: string, styles: string, palette: object, displayFace: string, lake: string, stamp: string, series: string, portals: string, comparison: string}} files
 */
export function createHandler(publicFetch, files) {
  const theme = files.book.match(/<style>([\s\S]*?:root\{[^}]+\})/)?.[1] ?? '';
  const fontLicense =
    files.book.match(/<script type="text\/plain" id="font-license">[\s\S]*?<\/script>/)?.[0] ?? '';
  // The offline walkthrough contains an older snapshot. Hosted views follow the repo theme.
  const colors = files.palette;
  const look = (styles, ui = colors.ui) =>
    '<style>' +
    theme +
    ':root{' +
    Object.entries({ ...colors.brand, ...ui, ...colors.status })
      .map(([key, value]) => '--' + key + ':' + value)
      .join(';') +
    ';--display-face:' +
    (files.displayFace || 'Georgia,serif') +
    ';--series:' +
    files.series +
    ';--comparison:' +
    files.comparison +
    '}' +
    styles +
    '</style>' +
    fontLicense;
  const brand = look(files.styles);
  // The team's pages, the one to sign in first of all, are as easy to read as its portal (decision
  // 0045): as large, and as strong in their notes, links and lines. They have the ground and the
  // card of the look it comes in (decision 0046). The Lab's own stay as drawn.
  const darker = (colour, kept) => `color-mix(in srgb, ${colour} ${kept}%, black)`;
  const teamBrand = look(
    scaledSheet(files.styles) +
      `:root{--link-ink:${darker('var(--accent)', 62)};--watch-ink:${darker('var(--watch)', 58)}}`,
    {
      ...colors.ui,
      ...files.ground,
      muted: darker(colors.ui.muted, 84),
      border: darker(colors.ui.border, 87),
    },
  );
  return async function handle(req, env, ctx) {
    const u = new URL(req.url),
      p = u.pathname;
    // Plain http is sent on to the same address on https, this one like every other.
    if (u.protocol !== 'https:') return publicFetch(req, env, ctx);
    if (p !== start && !p.startsWith(start + '/'))
      // The full portal's files are in the site's folder. Asked for from outside, they are not
      // there: the answer is the site's own for an address that names no page.
      return publicFetch(
        namesPrivateFolder(p) ? new Request(new URL('/no-such-page', u), req) : req,
        env,
        ctx,
      );
    const nonce = crypto.randomUUID().replaceAll('-', '');
    let company = null,
      misconfigured = false;
    function reply(body, status = 200, type = 'text/html; charset=utf-8', extra = {}) {
      const headers = new Headers({
        'Content-Type': type,
        'Cache-Control': 'private, no-store',
        'X-Robots-Tag': 'noindex, nofollow, noarchive',
        'Referrer-Policy': 'same-origin',
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Strict-Transport-Security': 'max-age=15552000',
        'Cross-Origin-Resource-Policy': 'same-origin',
        'Content-Security-Policy': `default-src 'none'; script-src 'self' 'nonce-${nonce}'; style-src 'self' 'unsafe-inline'; font-src data:; img-src data: 'self'; connect-src 'self'${p === pe ? ' https://login.microsoftonline.com ' + (company?.origin ?? '') : ''}; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`,
      });
      // Set, so that one takes the place of the header above it. Listed beside it in other letters
      // it would be added to it, and a browser obeys both of two policies.
      for (const [name, value] of Object.entries(extra)) headers.set(name, value);
      if (
        typeof body === 'string' &&
        type.startsWith('text/html') &&
        body.includes('<!--portfolio-theme-->')
      )
        body = body
          .replace('<!--portfolio-theme-->', () => (p.startsWith(team) ? teamBrand : brand))
          .replaceAll('<!--portfolio-stamp-->', () => files.stamp.trim())
          .replace(
            '<!--portfolio-lake-->',
            () => '<script nonce="' + nonce + '">' + files.lake + '</script>',
          );
      return new Response(req.method === 'HEAD' ? null : body, { status, headers });
    }
    const json = (value, status = 200) => reply(JSON.stringify(value), status, 'application/json');
    const text = (message, status) => reply(message, status, 'text/plain; charset=utf-8');
    if (u.origin !== origin) return text('Unavailable on this host.', 404);
    // PUT is an uploaded file of the full portal; every other address refuses it below.
    const upload = req.method === 'PUT' && p.startsWith(team + '/files/');
    if (!['GET', 'HEAD', 'POST'].includes(req.method) && !upload)
      return text('Method unavailable.', 405);
    if ((req.method === 'POST' || upload) && req.headers.get('origin') !== origin)
      return text('Origin rejected.', 403);
    const verifier = env.PE_OWNER_PUBLIC_KEY ?? files.verifier;
    const header = req.headers.get('cookie');
    if (p === team || p.startsWith(team + '/'))
      return serveTeam(req, env, verifier, files, { reply, text, json, nonce, smallBody });
    if (req.method === 'POST' && p === start + '/quick/forget') {
      if (!(await signedOwner(header, verifier))) return text('Full owner sign-in required.', 403);
      const result = await forget(env, verifier);
      return result?.ok ? json(result) : text('Unable to remove temporary access.', 503);
    }
    if (req.method === 'POST' && (p === start + '/unlock' || p === start + '/quick/setup')) {
      if (req.headers.get('content-type')?.split(';')[0] !== 'application/x-www-form-urlencoded')
        return text('Form required.', 415);
      let values;
      try {
        values = new URLSearchParams(await smallBody(req, 512));
      } catch {
        return text('Invalid form.', 400);
      }
      const key = values.get('code'),
        next = allowedReturn(values.get('next'));
      if (p === start + '/quick/setup') {
        if (!(await signedOwner(header, verifier)))
          return text('Full owner sign-in required.', 403);
        const result = await prepare(env, verifier, key);
        return result ? json(result) : text('Unable to create quick access.', 400);
      }
      const direct = await unlock(key, verifier);
      const quick = !direct && (await quickLogin(env, verifier, key));
      if (quick?.retry)
        return reply(gate(next, true, nonce, true), 429, 'text/html; charset=utf-8', {
          'Retry-After': String(quick.retry),
        });
      if (!direct && !quick) return reply(gate(next, true, nonce), 401);
      return reply(null, 303, 'text/plain', {
        location: next,
        'set-cookie': direct || sessionCookie(quick.session, quick.remaining),
      });
    }
    if (req.method === 'POST' && p === start + '/logout') {
      await endQuickSession(header, verifier, env);
      return reply(null, 303, 'text/plain', {
        location: start,
        'set-cookie': clearCookie,
      });
    }
    if (!(await authorized(header, verifier, env))) {
      return [start, start + '/', pe, portfolio, onboard, guide].includes(p) &&
        req.method !== 'POST'
        ? reply(gate(allowedReturn(p), false, nonce), 401)
        : text('Unlock the Lab first.', 401);
    }
    if (p === pe || p === pe + '/config') {
      try {
        company = configuration(env.PE_DATAVERSE_CONFIG);
      } catch {
        misconfigured = true;
      }
    }
    if (req.method === 'POST') {
      const powerApps = p === pe + '/powerapps-rehearsal';
      if (!powerApps && p !== pe + '/rehearsal') return text('Method unavailable.', 405);
      const scenario = u.searchParams.get('scenario') ?? 'ok';
      if (!['ok', 'missing', 'denied'].includes(scenario)) return text('Unknown scenario.', 400);
      if (req.headers.get('content-type')?.split(';')[0] !== 'application/json')
        return text('JSON required.', 415);
      try {
        const input = JSON.parse(await smallBody(req, 8192));
        if (!powerApps && scenario === 'denied' && input?.method === 'tools/call')
          return text('Access denied.', 403);
        const result = fixtureReply(input, files.fixture, powerApps ? 'powerapps' : scenario);
        return result ? json(result) : reply(null, 202, 'text/plain');
      } catch {
        return text('Invalid request.', 400);
      }
    }
    if (p === pe + '/client.js' || p === pe + '/protocol.js')
      return reply(
        p.endsWith('/client.js') ? files.client : files.protocol,
        200,
        'text/javascript; charset=utf-8',
      );
    if (p === start + '/close.json') return json(files.close);
    if (p === start + '/finance.js' || p === start + '/outlook.js')
      return reply(
        p.endsWith('/finance.js') ? files.finance : files.outlook,
        200,
        'text/javascript; charset=utf-8',
      );
    if (p === start + '/portals.js')
      return reply(files.portals, 200, 'text/javascript; charset=utf-8');
    if (p === start + '/workflow.js' || p === start + '/workspace.js')
      return reply(
        p.endsWith('/workflow.js') ? files.workflow : files.workspaceScript,
        200,
        'text/javascript; charset=utf-8',
      );
    if (p === portfolio) return reply(privatePortfolio());
    if (p === pe + '/portfolio.js')
      return reply(files.portfolio, 200, 'text/javascript; charset=utf-8');
    if (p === pe + '/session')
      return json({ remaining: sessionRemaining(req.headers.get('cookie')) });
    if (p === pe + '/config')
      return json({
        sample,
        company,
        patterns,
        remaining: sessionRemaining(req.headers.get('cookie')),
      });
    if (p === pe) return reply(connector(company ? true : misconfigured ? false : null));
    if (p === onboard)
      return reply(
        files.onboarding
          .replace('<header>', '<header><a href="/secret">Private Lab</a>')
          .replace('<script>', `<script nonce="${nonce}">`),
      );
    if (p === start || p === start + '/')
      return reply(
        workspace().replace('</head>', () => '<style>' + files.financeStyles + '</style></head>'),
      );
    if (p !== guide) return text('Lab page not found.', 404);
    const link = '<a href="/secret/pe-portal">PE data connection</a>';
    const book = files.book
      .replace(
        '<span>Synthetic walkthrough</span>',
        '<div class="account"><span>Synthetic walkthrough</span><form method="post" action="/secret/logout"><button>Lock Lab</button></form></div>',
      )
      .replace(
        '</style>',
        `
        @media (max-width:759px) {
          .mast {gap:8px;padding-block:8px}
          .mast .account {gap:8px}
          .scroll table {min-width:620px}
          .scroll td {overflow-wrap:normal}
          .scroll tr > :first-child {max-width:36vw;min-width:110px}
          .scroll tr > :first-child a {overflow-wrap:break-word}
          .cards {grid-template-columns:repeat(2,minmax(0,1fr))}
          .cards .card:nth-child(even) {border-right:0}
          nav {row-gap:0}
        }
        @media (max-width:440px) {
          .mast {position:relative;display:block}
          .mast form {position:absolute;right:16px;top:11px}
          .mast span {font-size:12px}
        }
        </style>`,
      )
      .replace(
        '</nav>',
        link + '<a href="/secret">CFO book</a><a href="/secret/onboarding">Onboarding</a></nav>',
      )
      .replace('<h1>PE portal rehearsal</h1>', '<h1>PE portal rehearsal</h1><p>' + link + '</p>')
      .replaceAll('<h1>Private equity</h1>', '<h1>Private equity</h1><p>' + link + '</p>')
      .replace('<script>', `<script nonce="${nonce}">`);
    return reply(book);
  };
}
