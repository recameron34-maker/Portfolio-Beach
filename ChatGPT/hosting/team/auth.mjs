/* eslint-disable @typescript-eslint/explicit-module-boundary-types -- Worker and Node share the authenticator implementation. */
import { quickStore } from '../quick.mjs';
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const windowMs = 5 * 60000;
export const sessionMs = 8 * 3600000;
export function encodeSeed(bytes) {
  let buffer = 0,
    bits = 0,
    result = '';
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      result += alphabet[(buffer >>> bits) & 31];
    }
  }
  return result;
}
export async function timeCode(seed, step) {
  // RFC 6238, compatible with the "Other account" option in authenticator apps.
  const bytes = [];
  let bits = 0,
    buffer = 0;
  for (const char of seed) {
    buffer = (buffer << 5) | alphabet.indexOf(char);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >>> bits) & 255);
    }
  }
  const key = await crypto.subtle.importKey(
    'raw',
    new Uint8Array(bytes),
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign'],
  );
  const counter = new DataView(new ArrayBuffer(8));
  counter.setBigUint64(0, BigInt(step));
  const mac = new DataView(await crypto.subtle.sign('HMAC', key, counter.buffer));
  return String((mac.getUint32(mac.getUint8(19) & 15) & 0x7fffffff) % 1000000).padStart(6, '0');
}
const expired = { status: 401, error: 'Sign in again with your individual PE code.' };
/**
 * How long a person's sign-in is paused after this many wrong codes in a row: after every fifth,
 * for five minutes at first and then for twice as long as the time before, up to a day. With five
 * minutes every time, trying all day for a month would have got in one time in eight.
 */
const pauseAfter = (wrong) =>
  wrong % 5 === 0 ? Math.min(windowMs * 2 ** (wrong / 5 - 1), 24 * 3600000) : 0;
const paused = (until, now) => ({ status: 429, retry: Math.ceil((until - now) / 1000) });
export async function authenticate(db, command, digest, token, nextDigest) {
  const { sql } = db;
  const { operation, adminDigest, input } = command;
  const now = Date.now();
  sql.exec('DELETE FROM challenges WHERE expires<=?', now);
  if (operation === 'login') {
    // Only a full PE key can provision a seat or expose a pairing secret.
    // Never exchange a Lab session, code or challenge for a PE session.
    let shortUntil = null;
    if (!digest) {
      const match = await quickStore(
        db.storage.kv,
        {
          operation: 'match',
          verifier: adminDigest,
          code: command.code,
        },
        now,
      );
      if (match.retry) return { status: 429, retry: match.retry, short: true };
      if (!match.expires) return expired;
      shortUntil = match.expires;
    } else if (digest === adminDigest) {
      const owner = db.one("SELECT digest FROM seats WHERE id='owner'");
      if (owner?.digest !== adminDigest) {
        db.storage.transactionSync(() => {
          db.removeSeat('owner');
          sql.exec(
            "INSERT INTO seats VALUES('owner','Owner','owner',?,?)",
            digest,
            Number.MAX_SAFE_INTEGER,
          );
        });
      }
    }
    const seat = db.one(
      "SELECT id FROM seats WHERE digest=? AND expires>? AND (role!='owner' OR digest=?)",
      shortUntil ? adminDigest : digest,
      now,
      adminDigest,
    );
    if (
      shortUntil &&
      (!seat ||
        seat.id !== 'owner' ||
        !db.one("SELECT 1 FROM factors WHERE seat='owner' AND seed IS NOT NULL"))
    ) {
      return { enrollmentRequired: true };
    }
    if (!seat) return expired;
    sql.exec('INSERT OR IGNORE INTO factors VALUES(?,NULL,-1,0,0)', seat.id);
    const factor = db.one('SELECT * FROM factors WHERE seat=?', seat.id);
    if (factor.blocked > now) return paused(factor.blocked, now);
    // A candidate seed belongs to just one challenge. Never display the enrolled secret.
    const candidate = factor.seed ? null : encodeSeed(crypto.getRandomValues(new Uint8Array(20)));
    sql.exec('DELETE FROM challenges WHERE seat=?', seat.id);
    sql.exec(
      'INSERT INTO challenges VALUES(?,?,?,?,?)',
      nextDigest,
      seat.id,
      candidate,
      Math.min(now + windowMs, shortUntil ?? Infinity),
      // The door the person came through, by its place in the routes' list of doors.
      Number(input.door) || 0,
    );
    return { session: token, remaining: windowMs };
  }
  if (!digest) return expired;
  const step = db.one(
    `SELECT s.id,s.expires,s.role,c.candidate,c.portal,f.seed,f.lastStep,f.attempts,f.blocked
    FROM challenges c JOIN seats s ON s.id=c.seat JOIN factors f ON f.seat=s.id
    WHERE c.digest=? AND s.expires>? AND (s.role!='owner' OR s.digest=?)`,
    digest,
    now,
    adminDigest,
  );
  if (!step) return expired;
  if (step.blocked > now) return paused(step.blocked, now);
  const setup = {
    setupKey: step.seed ? null : step.candidate,
    organization: step.role === 'owner' && !db.organization(),
  };
  if (operation === 'challenge') return setup;
  const name = input.organization?.trim();
  if (setup.organization && !/^[\p{L}\p{M}\p{N} .,&'’()/-]{1,48}$/u.test(name || ''))
    return {
      ...setup,
      status: 422,
      error:
        'Enter the name of your organization with up to 48 letters, numbers, spaces, commas, points, brackets, & and hyphens.',
    };
  const tick = Math.floor(now / 30000);
  const match = (
    await Promise.all(
      [tick, tick - 1, tick + 1].map(async (n) => [
        n,
        await timeCode(step.seed || step.candidate, n),
      ]),
    )
  ).find(([n, code]) => n > step.lastStep && code === input.otp);
  if (!match) {
    // Counted on until the right code comes, which sets it back to nothing.
    const wrong = step.attempts + 1;
    const pause = pauseAfter(wrong);
    sql.exec(
      'UPDATE factors SET attempts=?,blocked=? WHERE seat=?',
      wrong,
      pause ? now + pause : 0,
      step.id,
    );
    if (!pause)
      return {
        ...setup,
        status: 422,
        error: 'Check your authenticator. Enter a fresh six-digit code.',
      };
    sql.exec('DELETE FROM challenges WHERE seat=?', step.id);
    return paused(now + pause, now);
  }
  const expires = Math.min(step.expires, now + sessionMs);
  db.storage.transactionSync(() => {
    if (setup.organization) sql.exec('INSERT INTO organization VALUES(1,?)', name);
    sql.exec(
      'UPDATE factors SET seed=?,lastStep=?,attempts=0,blocked=0 WHERE seat=?',
      step.seed || step.candidate,
      match[0],
      step.id,
    );
    sql.exec('DELETE FROM challenges WHERE seat=?', step.id);
    sql.exec('DELETE FROM sessions WHERE seat=? OR expires<=?', step.id, now);
    sql.exec('INSERT INTO sessions VALUES(?,?,?)', nextDigest, step.id, expires);
    sql.exec(
      "INSERT INTO history(at,actor,action,version,detail) SELECT ?,alias,'Signed in',version,role FROM seats,meta WHERE seats.id=? AND meta.id=1",
      now,
      step.id,
    );
    sql.exec('DELETE FROM history WHERE id <= (SELECT max(id) FROM history)-500');
  });
  return { session: token, remaining: expires - now, door: step.portal };
}
