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
  const db = new TeamBook({
    blockConcurrencyWhile: (fn) => fn(),
    storage: {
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
  const pending = await login();
  const { setupKey } = await call('challenge', 200, pending);
  await call('state', 401, pending);
  const otp = await timeCode(setupKey, Math.floor(Date.now() / 30000));
  const { session } = await call('verify', 200, pending, { otp, organization: 'Example' });
  assert.notEqual(pending, session);
  await call('verify', 401, pending, { otp });
  const state = await call('state', 200, session);
  assert.equal(state.organization, 'Example');
  assert.equal(state.role, 'owner');
  await call('save', 422, session, { version: 0, synthetic: true, rows: [] });
  const next = await login();
  assert.equal((await call('challenge', 200, next)).setupKey, null);
  await call('verify', 422, next, { otp });
  for (let i = 0; i < 4; i++) await call('verify', i === 3 ? 429 : 422, next, { otp: 'invalid' });
  await call('login', 429, null, {}, owner);
  const old = owner;
  owner = randomBytes(32).toString('base64url');
  await call('state', 401, session);
  await call('login', 401, null, {}, old);
  const recovery = await call('challenge', 200, await login());
  assert.notEqual(recovery.setupKey, setupKey);
  assert.equal(recovery.organization, false);
});
