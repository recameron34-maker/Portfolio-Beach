/* eslint-disable @typescript-eslint/explicit-module-boundary-types -- private Worker routes */
import {
  issuePass,
  unlock,
  sessionCookie,
  passRemaining,
  authorized,
  endQuickSession,
  clearCookie,
  sessionRemaining,
} from '../session.mjs';
import { quickLogin } from '../quick.mjs';
import { portalPage, portalGate, teamWorkbook, gate, teamPage, teamGate } from '../pages.mjs';

export const team = '/secret/team';
const cookie = '__Secure-pb_pe_team';
const attributes = '; Path=/secret/team; Secure; HttpOnly; SameSite=Strict';
const actions = new Set([
  'invite',
  'revoke',
  'save',
  'submit',
  'return',
  'approve',
  'restart',
  'reset',
]);
const reads = new Set(['state', 'published', 'members', 'pulse', 'activity']);
const limit = 2 * 1024 * 1024;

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
  const owner = await authorized(header, verifier, env);
  const session = header
    .split(';')
    .map((item) => item.trim())
    .find((item) => item.startsWith(cookie + '='))
    ?.slice(cookie.length + 1);
  const portal = route === '/portal' || route === '/portal/';
  const entering = route === '/portal/unlock';
  const redirect = (setting) =>
    reply(null, 303, 'text/plain', {
      location: entering ? team + '/portal' : team,
      'set-cookie': setting,
    });
  if (route === '/owner' && !post)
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
  const stub = env.PE_TEAM.getByName('pe-team-v1');
  async function call(operation, input = {}, code) {
    const response = await stub.fetch('https://team.internal/', {
      method: 'POST',
      body: JSON.stringify({ operation, owner, session, input, code }),
    });
    const result = await response.json();
    if (owner && result.remaining)
      result.remaining = Math.min(result.remaining, sessionRemaining(header));
    return { result, status: response.status };
  }
  try {
    if (post && route === '/logout') {
      await call('logout');
      if (owner) await endQuickSession(header, verifier, env);
      const response = redirect(cookie + '=' + attributes + '; Max-Age=0');
      if (owner) response.headers.append('Set-Cookie', clearCookie);
      return response;
    }
    if (post && (route === '/unlock' || entering)) {
      if (req.headers.get('content-type')?.split(';')[0] !== 'application/x-www-form-urlencoded')
        return text('Form required.', 415);
      if (owner) return redirect(cookie + '=' + attributes + '; Max-Age=0');
      let code;
      try {
        code = new URLSearchParams(await smallBody(req, 512)).get('code')?.trim();
      } catch {
        return text('Invalid form.', 400);
      }
      if (entering) {
        const direct = await unlock(code, verifier);
        const quick = !direct && (await quickLogin(env, verifier, code));
        if (quick?.retry)
          return reply(portalGate(true, true), 429, 'text/html; charset=utf-8', {
            'Retry-After': String(quick.retry),
          });
        if (direct || quick) {
          const response = redirect(direct || sessionCookie(quick.session, quick.remaining));
          response.headers.append('Set-Cookie', cookie + '=' + attributes + '; Max-Age=0');
          return response;
        }
      }
      const { result, status } = await call('login', {}, code);
      if (status !== 200)
        return status === 401
          ? reply(entering ? portalGate(true) : teamGate(true), 401)
          : json(result, status);
      return redirect(
        cookie +
          '=' +
          result.session +
          attributes +
          '; Max-Age=' +
          Math.floor(result.remaining / 1000),
      );
    }
    const page = portal || route === '' || route === '/';
    const lockedPage = () => reply(portal ? portalGate(false) : teamGate(false), 401);
    if (!owner && !session)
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
      if (portal) return reply(portalPage());
      if (route === '/portal.js') return reply(files.peApp, 200, 'text/javascript; charset=utf-8');
      if (route === '/portal.css') return reply(files.peStyles, 200, 'text/css; charset=utf-8');
      if (page) return reply(teamPage(owner));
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
            error: action === 'save' ? 'Use a valid schedule under 2 MB.' : 'Invalid team request.',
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
