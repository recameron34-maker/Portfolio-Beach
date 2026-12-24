import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeSeed, timeCode } from './team/auth.mjs';
test('Authenticator enrollment and six-digit RFC 6238 vectors', async () => {
  const seed = encodeSeed(new TextEncoder().encode('12345678901234567890'));
  assert.equal(seed, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  for (const [seconds, code] of [
    [59, '287082'],
    [1111111109, '081804'],
    [1234567890, '005924'],
    [20000000000, '353130'],
  ])
    assert.equal(await timeCode(seed, Math.floor(seconds / 30)), code);
});

// Exercise the actual SQL and HTTP permission checks, with an ephemeral owner key.
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, createHash } from 'node:crypto';
import { TeamBook } from './team/store.mjs';
test('PE requires a fresh second factor, rotates sessions, throttles retries and isolates owner recovery', async (t) => {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  const values = new Map();
  const db = new TeamBook({
    blockConcurrencyWhile: (fn) => fn(),
    storage: {
      kv: {
        get: (key) => values.get(key),
        put: (key, value) => values.set(key, value),
        delete: (key) => values.delete(key),
      },
      transactionSync: (fn) => fn(),
      sql: {
        exec(query, ...args) {
          if (!args.length && query.includes(';')) return sqlite.exec(query);
          const rows = sqlite
            .prepare(query)
            .all(...args)
            .map((row) => ({ ...row }));
          return { toArray: () => rows };
        },
      },
    },
  });
  let owner = randomBytes(32).toString('base64url');
  async function call(operation, expected, session, input = {}, code) {
    const r = await db.fetch(
      new Request('https://team.internal/', {
        method: 'POST',
        body: JSON.stringify({
          operation,
          session,
          input,
          code,
          adminDigest: createHash('sha256').update(owner).digest('hex'),
        }),
      }),
    );
    assert.equal(r.status, expected, operation);
    return r.json();
  }
  const login = async () => (await call('login', 200, null, { portal: true }, owner)).session;
  const pin = 'A7';
  const shortcut = (secret, value, expected = 200) =>
    call('shortcut', expected, null, { shortcut: value }, secret);
  const startShort = (expected = 200, code = pin) =>
    call('login', expected, null, { portal: true }, code);
  await shortcut(pin, pin, 401);
  await shortcut(owner, '!', 422);
  await startShort(401);
  assert.deepEqual(await shortcut(owner, pin), { ok: true });
  // Nobody has come in yet: the password is enough to begin, and opens nothing by itself.
  const begun = (await startShort()).session;
  assert.match((await call('challenge', 200, begun)).setupKey, /^[A-Z2-7]{32}$/);
  await call('state', 401, begun);
  await startShort(401, 'a7');
  const pending = await login();
  const { setupKey } = await call('challenge', 200, pending);
  // Each one has a setup key of its own, and the first to finish is the owner.
  assert.notEqual((await call('challenge', 200, begun)).setupKey, setupKey);
  assert.equal((await call('challenge', 200, pending)).setupKey, setupKey);
  await call('state', 401, pending);
  const otp = await timeCode(setupKey, Math.floor(Date.now() / 30000));
  const { session } = await call('verify', 200, pending, { otp, organization: 'Example' });
  assert.notEqual(pending, session);
  await call('verify', 401, pending, { otp });
  await call('challenge', 401, begun);
  const state = await call('state', 200, session);
  assert.equal(state.organization, 'Example');
  assert.equal(state.role, 'owner');
  await call('save', 422, session, { version: 0, synthetic: true, rows: [] });
  const short = (await startShort()).session;
  assert.equal((await call('challenge', 200, short)).setupKey, null);
  await call('state', 401, short);
  await call('verify', 422, short, { otp });
  const fresh = await timeCode(setupKey, Math.floor(Date.now() / 30000) + 1);
  const renewed = await call('verify', 200, short, { otp: fresh });
  assert.equal((await call('state', 200, renewed.session)).role, 'owner');
  await call('state', 401, session);
  await call('shortcut', 401, renewed.session, { shortcut: 'K9' }, pin);
  await shortcut(owner, '');
  await startShort(401);
  await shortcut(owner, pin);
  for (let i = 0; i < 5; i++) await startShort(i === 4 ? 429 : 401, 'D8');
  await startShort(429);
  const next = await login();
  assert.equal((await call('challenge', 200, next)).setupKey, null);
  await call('verify', 422, next, { otp });
  for (let i = 0; i < 4; i++) await call('verify', i === 3 ? 429 : 422, next, { otp: 'invalid' });
  await call('login', 429, null, {}, owner);
  const old = owner;
  owner = randomBytes(32).toString('base64url');
  await call('state', 401, renewed.session);
  // The password belonged to the old key. One set with the new key pairs nothing either: the
  // portal has been in use, so that takes the key itself.
  await startShort(401);
  await shortcut(owner, 'B9');
  assert.deepEqual(await startShort(200, 'B9'), { enrollmentRequired: true });
  await call('login', 401, null, {}, old);
  const recovery = await call('challenge', 200, await login());
  assert.notEqual(recovery.setupKey, setupKey);
  assert.equal(recovery.organization, false);
});
