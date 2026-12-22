/* eslint-disable @typescript-eslint/explicit-module-boundary-types -- web standard JavaScript shared by the Worker and Node tests */
import { quickSession } from './quick.mjs';
const maxAgeSeconds = 8 * 60 * 60;
const cookieName = '__Secure-pb_lab_owner';
const attributes = '; Path=/secret; Secure; HttpOnly; SameSite=Lax';
const encoder = new TextEncoder();
const bytes = (value) =>
  Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
const base64url = (value) =>
  btoa(String.fromCharCode(...new Uint8Array(value)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
const message = (payload, scope) =>
  encoder.encode('cameroncastle.com/secret/' + scope + '/v1/' + payload);

/** Verify a signed, time-limited session with only the public key stored on the site. */
async function verified(session, publicKey, scope = 'session') {
  if (!/^\d{13}\.\w{8}-[\w-]{27}\.[\w-]{86}$/.test(session) || !/^[\w-]{43}$/.test(publicKey))
    return false;
  const [issued, nonce, signature] = session.split('.');
  const age = Date.now() - Number(issued);
  if (age < -30000 || age >= maxAgeSeconds * 1000) return false;
  try {
    const key = await crypto.subtle.importKey('raw', bytes(publicKey), 'Ed25519', false, [
      'verify',
    ]);
    return await crypto.subtle.verify(
      'Ed25519',
      key,
      bytes(signature),
      message(issued + '.' + nonce, scope),
    );
  } catch {
    return false;
  }
}

/** @param {string|null} cookieHeader */
function cookieSession(cookieHeader) {
  return cookieHeader
    ?.split(';')
    .map((item) => item.trim())
    .find((item) => item.startsWith(cookieName + '='))
    ?.slice(cookieName.length + 1);
}
export function signedOwner(cookieHeader, publicKey) {
  return verified(cookieSession(cookieHeader), publicKey);
}
export function authorized(cookieHeader, publicKey, env) {
  const session = cookieSession(cookieHeader);
  return session?.includes('.quick.')
    ? quickSession(env, publicKey, session)
    : signedOwner(cookieHeader, publicKey);
}
export function endQuickSession(cookieHeader, publicKey, env) {
  return quickSession(env, publicKey, cookieSession(cookieHeader), true);
}
// Only called after authentication on this same request.
export function sessionRemaining(cookieHeader) {
  const issued = Number(cookieSession(cookieHeader).split('.')[0]);
  return Math.max(0, issued + maxAgeSeconds * 1000 - Date.now());
}

/** @param {string|null} code The 32-byte signing seed, used only for an owner action. @param {string} publicKey */
async function signed(code, publicKey, scope) {
  if (typeof code !== 'string' || !/^[\w-]{43}$/.test(code)) return null;
  const seed = bytes(code);
  if (base64url(seed) !== code) return null;
  // RFC 8410 PKCS#8 PrivateKeyInfo prefix for an Ed25519 seed.
  const pkcs8 = Uint8Array.of(48, 46, 2, 1, 0, 48, 5, 6, 3, 43, 101, 112, 4, 34, 4, 32, ...seed);
  const key = await crypto.subtle.importKey('pkcs8', pkcs8, 'Ed25519', false, ['sign']);
  const payload = Date.now() + '.' + crypto.randomUUID();
  const signature = await crypto.subtle.sign('Ed25519', key, message(payload, scope));
  const session = payload + '.' + base64url(signature);
  return (await verified(session, publicKey, scope)) ? session : null;
}
export async function issuePass(code, publicKey) {
  return signed(code, publicKey, 'team-workbook');
}
export async function passRemaining(pass, publicKey) {
  if (!(await verified(pass, publicKey, 'team-workbook'))) return 0;
  return Math.max(0, Number(pass.split('.')[0]) + maxAgeSeconds * 1000 - Date.now());
}
export async function unlock(code, publicKey) {
  const session = await signed(code, publicKey, 'session');
  if (!session) return null;
  return sessionCookie(session, maxAgeSeconds);
}
export const sessionCookie = (session, seconds) =>
  cookieName + '=' + session + attributes + '; Max-Age=' + seconds;
export const clearCookie = cookieName + '=' + attributes + '; Max-Age=0';
