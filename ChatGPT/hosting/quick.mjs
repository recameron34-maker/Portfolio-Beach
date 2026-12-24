/* eslint-disable @typescript-eslint/explicit-module-boundary-types -- shared Worker and Node module */
// The Lab's short code, kept in a Durable Object of its own. The portal has a password of its own
// (team/password.mjs); as long as it has none it asks here whether this is the owner's.
const hour = 3600000;
const lifetime = 8 * hour;
const encoder = new TextEncoder();
const bytes = (data) => btoa(String.fromCharCode(...new Uint8Array(data)));
export const random = () =>
  bytes(crypto.getRandomValues(new Uint8Array(32)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
export const digest = async (value) =>
  bytes(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
const valid = (code) => typeof code === 'string' && /^[A-Za-z0-9]{2,16}$/.test(code);

export async function proof(code, salt) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(code), 'PBKDF2', false, [
    'deriveBits',
  ]);
  return bytes(
    await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: encoder.encode(salt), hash: 'SHA-256', iterations: 100000 },
      key,
      256,
    ),
  );
}

async function call(env, verifier, operation, fields = {}) {
  if (!env?.PE_TEAM) return null;
  try {
    const response = await env.PE_TEAM.getByName('owner-quick-v1').fetch(
      'https://quick.internal/',
      {
        method: 'POST',
        body: JSON.stringify({ operation, verifier, ...fields }),
      },
    );
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

export function prepare(env, verifier, code) {
  return valid(code) ? call(env, verifier, 'prepare', { code }) : null;
}

export function forget(env, verifier) {
  return call(env, verifier, 'forget');
}

export async function quickLogin(env, verifier, code) {
  if (!valid(code)) return null;
  const token = random();
  const result = await call(env, verifier, 'login', { code, session: await digest(token) });
  if (result?.retry) return { retry: result.retry };
  if (!result?.until) return null;
  // Keep the countdown format used by the existing Lab. Storage enforces both deadlines.
  const remaining = Math.floor((result.until - Date.now()) / 1000);
  return remaining > 0 ? { session: result.until - lifetime + '.quick.' + token, remaining } : null;
}

/**
 * Whether this is the Lab's code, or null when the Lab does not answer. Asking opens nothing and
 * counts nothing: the portal counts.
 */
export async function quickCompare(env, verifier, code) {
  if (!valid(code)) return false;
  const answer = await call(env, verifier, 'compare', { code });
  return answer && answer.ok === true;
}

export async function quickSession(env, verifier, session, logout = false) {
  if (!/^\d{13}\.quick\.[\w-]{43}$/.test(session)) return false;
  const [issued, , token] = session.split('.');
  const result = await call(env, verifier, logout ? 'logout' : 'check', {
    session: await digest(token),
    until: Number(issued) + lifetime,
  });
  return result?.ok === true;
}

// Serialized by the object's input gate, including during password verification.
export async function quickStore(kv, input, now = Date.now()) {
  const { operation, verifier, session, code } = input;
  const key = 'owner';
  if (operation === 'forget') {
    kv.delete(key);
    return { ok: true };
  }
  if (operation === 'prepare' && valid(code)) {
    const expires = now + 7 * 24 * hour;
    const salt = random();
    kv.put(key, {
      verifier,
      expires,
      salt,
      proof: await proof(code, salt),
      failures: 0,
      blocked: 0,
      sessions: [],
    });
    return { expires };
  }
  const state = kv.get(key);
  if (state?.verifier !== verifier) return {};
  // Also after its week is over: it opens nothing here any more, and is still the owner's.
  if (operation === 'compare')
    return valid(code) && (await proof(code, state.salt)) === state.proof ? { ok: true } : {};
  if (state.expires <= now) return {};
  const active = state.sessions.filter((s) => s.until > now);
  if (operation === 'check' || operation === 'logout') {
    const found = active.find((s) => s.session === session && s.until === input.until);
    if (!found) return {};
    if (operation === 'logout')
      kv.put(key, { ...state, sessions: active.filter((s) => s !== found) });
    return { ok: true };
  }
  if (operation !== 'login' || !valid(code)) return {};
  if (state.blocked > now) return { retry: Math.ceil((state.blocked - now) / 1000) };
  if ((await proof(code, state.salt)) !== state.proof) {
    state.failures++;
    // One global counter, independent of the requesting IP. Recovery always works.
    if (state.failures % 5 === 0) {
      const hours = state.failures === 5 ? 0.25 : state.failures === 10 ? 2 : 24;
      state.blocked = now + hours * hour;
    }
    kv.put(key, state);
    return state.blocked > now ? { retry: Math.ceil((state.blocked - now) / 1000) } : {};
  }
  const until = Math.min(state.expires, now + lifetime);
  kv.put(key, {
    ...state,
    failures: 0,
    blocked: 0,
    sessions: [...active.slice(-7), { session, until }],
  });
  return { until };
}
