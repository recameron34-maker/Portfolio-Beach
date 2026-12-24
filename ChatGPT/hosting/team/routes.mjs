/* eslint-disable @typescript-eslint/explicit-module-boundary-types -- private Worker routes */
import {
  issuePass,
  passRemaining,
  authorized,
  clearCookie,
  sessionRemaining,
} from '../session.mjs';

import { quickCompare } from '../quick.mjs';
import {
  portalPage,
  invitedPage,
  signedInAgainPage,
  verifyGate,
  portalGate,
  teamWorkbook,
  gate,
  teamPage,
  teamGate,
} from '../pages.mjs';
import { servePortal } from '../../../apps/site/src/private/portal-routes.ts';

export const team = '/secret/team';
const cookie = '__Secure-pb_pe_team';
const attributes = '; Path=/secret/team; Secure; HttpOnly; SameSite=Strict';
const actions = new Set([
  'invite',
  'revoke',
  'extend',
  'rename',
  'save',
  'submit',
  'return',
  'approve',
  'restart',
]);
const reads = new Set(['state', 'published', 'members', 'names', 'pulse', 'activity']);
// Where a sign-in leads: the team book, the earlier portal, the full portal (decision 0041), and
// the page that sends a person back to the tab whose sign-in had ended. The store keeps the place
// in this list, so an entry keeps its place.
const doors = ['', '/portal', '/app', '/again'];
// What the sign-in page says when it did not work.
const wrong =
  'This was not recognized. Check your password, or the link you were given: it may have expired or been removed. If the portal is yours, your full key always works, and a new password can be set in the settings of the site, as the README says.';
// The code was right: the time ran out, or the person began to sign in somewhere else meanwhile.
const late =
  'This sign-in can no longer be finished: it took too long, you began another one, or the button was pressed twice. Start again. If you then see no code to scan, your phone is set up already: use the entry it has.';
// The owner's password, where only the key pairs an authenticator.
const password = 'That is your password. This page needs the full key.';
function paused({ retry, short }) {
  const [size, unit] = retry > 90 * 60 ? [3600, 'hour'] : [60, 'minute'];
  const count = Math.ceil(retry / size);
  const wait = `Wait ${count} ${unit}${count === 1 ? '' : 's'}`;
  return short
    ? `Too many wrong tries. ${wait}, or use your full key.`
    : `Too many wrong codes. ${wait} before you try again.`;
}
const limit = 8 * 1024 * 1024;
/**
 * What was typed or pasted: a password or a code as it is, and of the link of an invitation the
 * code at its end, however a mail program wrote that link: also broken over two lines, or quoted.
 */
const typed = (text = '') =>
  (/(?:#|%23)([\w-]{43})(?![\w-])/i.exec(text) ??
    /(?:#|%23)([\w-]{43})/i.exec(text.replace(/[\s>]+/g, '')))?.[1] ?? text.trim();
/**
 * Where a request comes from, as wrong passwords are counted: the address, and of a long one (IPv6)
 * the network, since a single person has as many addresses in it as they like.
 */
function origin(req) {
  const address = req.headers.get('cf-connecting-ip') ?? '';
  if (!address.includes(':')) return address;
  const [first, rest] = address.split('::').map((part) => (part === '' ? [] : part.split(':')));
  const zeros = rest === undefined ? 0 : Math.max(0, 8 - first.length - rest.length);
  return [...first, ...Array(zeros).fill('0'), ...(rest ?? [])].slice(0, 3).join(':');
}

export async function serveTeam(
  req,
  env,
  verifier,
  files,
  { reply, text, json, nonce, smallBody },
) {
  const path = new URL(req.url).pathname,
    route = path.slice(team.length),
    post = req.method === 'POST';
  const header = req.headers.get('cookie') || '';
  if (!env.PE_TEAM && files.adminDigest && env.PE_FILE_SANDBOX !== 'enabled')
    return text('PE team storage is unavailable. No records have been saved.', 503);
  const owner = !env.PE_TEAM && (await authorized(header, verifier, env));
  const name = env.PE_TEAM ? '__Secure-pb_pe_office' : cookie;
  const session = header
    .split(';')
    .map((item) => item.trim())
    .find((item) => item.startsWith(name + '='))
    ?.slice(name.length + 1);
  const portal = route === '/portal' || route === '/portal/';
  const entering = route === '/portal/unlock';
  const door = route.endsWith('/unlock') ? doors.indexOf(route.slice(0, -'/unlock'.length)) : -1;
  const redirect = (setting) =>
    reply(null, 303, 'text/plain', {
      location: entering ? team + '/portal' : team,
      'set-cookie': setting,
    });
  if (!env.PE_TEAM && route === '/owner' && !post)
    return owner
      ? redirect(cookie + '=' + attributes + '; Max-Age=0')
      : reply(gate(team, false, nonce), 401);
  if (!env.PE_TEAM) {
    const remaining = owner ? sessionRemaining(header) : await passRemaining(session, verifier);
    if (post && (route === '/unlock' || route === '/pass')) {
      if (route === '/pass' && !owner) return text('Owner sign-in required.', 403);
      if (req.headers.get('content-type')?.split(';')[0] !== 'application/x-www-form-urlencoded')
        return text('Form required.', 415);
      let code;
      try {
        code = new URLSearchParams(await smallBody(req, 512)).get('code')?.trim();
      } catch {
        return text('Invalid form.', 400);
      }
      if (route === '/pass') {
        const created = await issuePass(code, verifier);
        return created
          ? json({ pass: created, expires: Number(created.split('.')[0]) + 28800000 })
          : json({ error: 'The owner code was not recognized.' }, 401);
      }
      const time = await passRemaining(code, verifier);
      if (!time) return reply(teamGate(true, false), 401);
      return redirect(cookie + '=' + code + attributes + '; Max-Age=' + Math.floor(time / 1000));
    }
    if (post && route === '/logout') {
      const response = redirect(cookie + '=' + attributes + '; Max-Age=0');
      if (owner) response.headers.append('Set-Cookie', clearCookie);
      return response;
    }
    if (!post && (route === '' || route === '/'))
      return remaining ? reply(teamWorkbook(owner)) : reply(teamGate(false, false), 401);
    if (!remaining) return json({ error: 'Sign in first.' }, 401);
    if (!post && route === '/pulse') return json({ owner, remaining });
    if (!post && (route === '/portfolio.js' || route === '/app.js'))
      return reply(
        route === '/portfolio.js' ? files.portfolio : files.workbookScript,
        200,
        'text/javascript; charset=utf-8',
      );
    return text('Workbook mode has no shared records.', 404);
  }
  // Production has its own database and authentication. Lab and retired trial cookies carry no authority.
  const stub = env.PE_TEAM.getByName('pe-office-v1');
  async function call(operation, input = {}, begin = {}) {
    const response = await stub.fetch('https://team.internal/', {
      method: 'POST',
      body: JSON.stringify({
        operation,
        adminDigest: env.PE_ADMIN_DIGEST ?? files.adminDigest,
        session,
        input,
        ...begin,
      }),
    });
    return { result: await response.json(), status: response.status };
  }
  const go = (path, result = {}) =>
    reply(null, 303, 'text/plain', {
      location: team + path,
      'set-cookie':
        name +
        '=' +
        (result.session || '') +
        attributes +
        '; Max-Age=' +
        Math.floor((result.remaining || 0) / 1000),
    });
  try {
    const full = await servePortal({
      request: req,
      route,
      session,
      adminDigest: env.PE_ADMIN_DIGEST ?? files.adminDigest,
      store: stub,
      files: env.ASSETS,
      reply,
      signIn: () => reply(portalGate(), 401),
    });
    if (full) return full;
    if (post && route === '/logout') {
      // The browser forgets the sign-in even when the store does not answer: on a shared computer
      // that is what counts. The store forgets it by itself within hours.
      await call('logout').catch(() => undefined);
      return go('/app/');
    }
    if (post && (door >= 0 || route === '/verify' || route === '/shortcut')) {
      if (req.headers.get('content-type')?.split(';')[0] !== 'application/x-www-form-urlencoded')
        return text('Form required.', 415);
      let values;
      try {
        values = new URLSearchParams(await smallBody(req, 4096));
      } catch {
        return text('Invalid form.', 400);
      }
      if (route === '/shortcut') {
        const { status, result } = await call(
          'shortcut',
          { shortcut: values.get('shortcut')?.trim() },
          { code: values.get('code')?.trim(), site: Boolean(env.PE_OWNER_PASSWORD?.trim()) },
        );
        return json(result, status);
      }
      const verifying = route === '/verify';
      const code = typed(values.get('code') ?? undefined);
      const enter = (lab = 'ask') =>
        call(
          'login',
          { door },
          {
            code,
            // For the owner's own password only: a key and a code are never asked about elsewhere.
            ...(!/^[\w-]{43}$/.test(code) && {
              site: env.PE_OWNER_PASSWORD?.trim(),
              lab,
              address: origin(req),
            }),
          },
        );
      let { result, status } = verifying
        ? await call('verify', {
            // Some apps show the six digits in two halves, and people type them as they see them.
            otp: values.get('otp')?.replace(/\s/g, ''),
            organization: values.get('organization'),
          })
        : await enter();
      if (result.askLab) {
        const lab = await quickCompare(env, verifier, code);
        if (lab === null)
          return reply(
            portalGate(
              'Your password cannot be checked at the moment. Try again in a minute, or use your full key.',
              doors[door],
            ),
            503,
          );
        ({ result, status } = await enter(lab));
      }
      const at = doors[verifying ? 2 : door];
      if (result.enrollmentRequired)
        return reply(portalGate(values.has('pairing') ? password : '', at, true));
      if (result.retry)
        return reply(portalGate(paused(result), at), 429, 'text/html; charset=utf-8', {
          'Retry-After': String(result.retry),
        });
      if (status === 422 && verifying) return reply(verifyGate(result, nonce), 422);
      if (status !== 200)
        return status === 401
          ? reply(portalGate(verifying ? late : wrong, at), status)
          : json(result, status);
      const next = verifying ? doors[result.door] : '/verify';
      return go(next === '/app' ? '/app/' : next, result);
    }
    if (!post && route === '/verify') {
      const { status, result } = await call('challenge');
      return status === 200
        ? reply(verifyGate(result, nonce))
        : reply(portalGate(result.retry ? paused(result) : late), status);
    }
    // The page of an invitation's link. The code stands behind the # of the link, which a browser
    // keeps to itself: it reaches the site only when the person goes on.
    if (!post && route === '/join') return reply(invitedPage(nonce));
    const again = route === '/again';
    const page = portal || again || route === '' || route === '/';
    const lockedPage = () => reply(portalGate('', again ? route : portal ? '/portal' : ''), 401);
    if (!session)
      return page && !post ? lockedPage() : json({ error: 'Sign in to the team book.' }, 401);
    if (
      !post &&
      (page ||
        route === '/portal.js' ||
        route === '/portal.css' ||
        route === '/app.js' ||
        route === '/portfolio.js')
    ) {
      const { status, result } = await call('pulse');
      if (status !== 200) return status === 401 && page ? lockedPage() : json(result, status);
      if (again) return reply(signedInAgainPage());
      if (portal) return reply(portalPage());
      if (route === '/portal.js') return reply(files.peApp, 200, 'text/javascript; charset=utf-8');
      if (route === '/portal.css') return reply(files.peStyles, 200, 'text/css; charset=utf-8');
      if (page) return reply(teamPage(false));
      return reply(
        route === '/app.js' ? files.teamScript : files.portfolio,
        200,
        'text/javascript; charset=utf-8',
      );
    }
    const action = route.slice(1);
    if (!(post ? actions : reads).has(action)) return text('Route unavailable.', 404);
    let body = {};
    if (post) {
      if (req.headers.get('content-type')?.split(';')[0] !== 'application/json')
        return text('JSON required.', 415);
      try {
        body = JSON.parse(await smallBody(req, action === 'save' ? limit : 2048));
      } catch {
        return json(
          {
            error: action === 'save' ? 'Use a valid schedule under 8 MB.' : 'Invalid team request.',
          },
          400,
        );
      }
      if (!body || Array.isArray(body) || typeof body !== 'object')
        return json({ error: 'Object required.' }, 400);
    }
    const { result, status } = await call(action, body);
    return json(result, status);
  } catch {
    return json(
      { error: 'The team service is unavailable. Check the last saved version before retrying.' },
      503,
    );
  }
}
