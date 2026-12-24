/* eslint-disable @typescript-eslint/explicit-module-boundary-types -- Worker and Node share the authenticator implementation. */
import { checkPassword } from './password.mjs';
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const windowMs = 5 * 60000;
/** Setting up an authenticator takes longer: some have to install the app first. */
const setupMs = 15 * 60000;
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
/** What the firm or team may be called. */
export const firmNamed = (name) =>
  typeof name === 'string' && /^[\p{L}\p{M}\p{N} .,&'’()/-]{1,48}$/u.test(name.trim());
export const firmRule =
  'Enter the name of your firm or team with up to 48 letters, numbers, spaces, commas, points, brackets, & and hyphens.';
/**
 * How long a person's sign-in is paused after this many wrong codes in a row: after every fifth,
 * for five minutes at first and then for twice as long as the time before, up to a day. With five
 * minutes every time, trying all day for a month would have got in one time in eight.
 */
const pauseAfter = (wrong) =>
  wrong % 5 === 0 ? Math.min(windowMs * 2 ** (wrong / 5 - 1), 24 * 3600000) : 0;
const paused = (until, now, short = false) => ({
  status: 429,
  retry: Math.ceil((until - now) / 1000),
  short,
});
/** Wrong six digits after a password, apart from those after the full key (password.mjs). */
const afterPassword = 'digits';
export async function authenticate(db, command, digest, token, nextDigest) {
  const { sql } = db;
  const { operation, adminDigest, input } = command;
  const now = Date.now();
  sql.exec('DELETE FROM challenges WHERE expires<=?', now);
  sql.exec('DELETE FROM begun WHERE expires<=?', now);
  if (operation === 'login') {
    // A sign-in begins with a key or a code of 43 characters, which nobody guesses, or with the
    // owner's own password. Never exchange a Lab session or challenge for a PE session.
    const short = !digest;
    let who = null;
    if (short) {
      const { right, pause, askLab, address } = await checkPassword(db, command, now);
      who = address;
      if (askLab) return { askLab };
      if (pause) return paused(now + pause, now, true);
      if (!right) return expired;
    }
    // The password by itself sets up a portal nobody has come into yet, and pairs nothing where
    // somebody has: there an authenticator is paired with the full key, or not at all.
    const untouched = db.untouched();
    if (short ? untouched : digest === adminDigest) {
      const owner = db.one("SELECT digest FROM seats WHERE id='owner'");
      if (owner?.digest !== adminDigest) {
        db.storage.transactionSync(() => {
          db.removeSeat('owner');
          sql.exec(
            "INSERT INTO seats VALUES('owner','Owner','owner',?,?)",
            adminDigest,
            Number.MAX_SAFE_INTEGER,
          );
        });
      }
    }
    const seat = db.one(
      "SELECT id FROM seats WHERE digest=? AND expires>? AND (role!='owner' OR digest=?)",
      short ? adminDigest : digest,
      now,
      adminDigest,
    );
    if (short && seat?.id !== 'owner') return { enrollmentRequired: true };
    if (!seat) return expired;
    sql.exec('INSERT OR IGNORE INTO factors VALUES(?,NULL,-1,0,0)', seat.id);
    const factor = db.one('SELECT * FROM factors WHERE seat=?', seat.id);
    if (short && !factor.seed && !untouched) return { enrollmentRequired: true };
    const blocked = short
      ? (db.one('SELECT until FROM tries WHERE who=?', afterPassword)?.until ?? 0)
      : factor.blocked;
    if (blocked > now) return paused(blocked, now, short);
    // A candidate seed belongs to just one challenge. Never display the enrolled secret.
    const candidate = factor.seed ? null : encodeSeed(crypto.getRandomValues(new Uint8Array(20)));
    const until = now + (candidate ? setupMs : windowMs);
    // The door the person came through, by its place in the routes' list of doors.
    const door = Number(input.door) || 0;
    if (short) {
      sql.exec('INSERT INTO begun VALUES(?,?,?,?,?)', nextDigest, candidate, until, door, who);
      sql.exec(
        'DELETE FROM begun WHERE digest NOT IN (SELECT digest FROM begun ORDER BY rowid DESC LIMIT 100)',
      );
    } else {
      sql.exec('DELETE FROM challenges WHERE seat=?', seat.id);
      sql.exec(
        'INSERT INTO challenges VALUES(?,?,?,?,?)',
        nextDigest,
        seat.id,
        candidate,
        until,
        door,
      );
    }
    return { session: token, remaining: until - now };
  }
  if (!digest) return expired;
  const begun = db.one(
    `SELECT seat,candidate,portal,0 AS short FROM challenges WHERE digest=?
    UNION ALL SELECT 'owner',candidate,portal,1 FROM begun WHERE digest=?`,
    digest,
    digest,
  );
  if (!begun) return expired;
  const step = db.one(
    `SELECT s.id,s.alias,s.expires,s.role,f.seed,f.lastStep,f.attempts,f.blocked
    FROM seats s JOIN factors f ON f.seat=s.id
    WHERE s.id=? AND s.expires>? AND (s.role!='owner' OR s.digest=?)`,
    begun.seat,
    now,
    adminDigest,
  );
  // Asked again: somebody may have come in since the password was entered.
  if (!step || (begun.short && !step.seed && !db.untouched())) return expired;
  const { attempts, blocked } = begun.short
    ? (db.one(
        'SELECT wrong AS attempts,until AS blocked FROM tries WHERE who=?',
        afterPassword,
      ) ?? {
        attempts: 0,
        blocked: 0,
      })
    : step;
  if (blocked > now) return paused(blocked, now, begun.short === 1);
  const seed = step.seed || begun.candidate;
  const setup = {
    setupKey: step.seed ? null : begun.candidate,
    name: step.alias,
    organization: step.role === 'owner' && !db.organization(),
  };
  if (operation === 'challenge') return setup;
  const name = input.organization?.trim();
  if (setup.organization && !firmNamed(name))
    return { ...setup, firm: name, refused: 'organization', status: 422, error: firmRule };
  const tick = Math.floor(now / 30000);
  const match = (
    await Promise.all([tick, tick - 1, tick + 1].map(async (n) => [n, await timeCode(seed, n)]))
  ).find(([n, code]) => n > step.lastStep && code === input.otp);
  const mistyped = {
    ...setup,
    firm: name,
    status: 422,
    error:
      'Check your authenticator. Enter a fresh six-digit code. If fresh digits are refused again, set the date and time of your phone to automatic.',
  };
  // While an authenticator is being set up its key is on the page: there is nothing to guess.
  if (!match && !step.seed) return mistyped;
  if (!match) {
    // Counted on until the right code comes, which sets it back to nothing.
    const wrong = attempts + 1;
    const pause = pauseAfter(wrong);
    const until = pause ? now + pause : 0;
    if (begun.short)
      sql.exec('INSERT OR REPLACE INTO tries VALUES(?,?,?,?)', afterPassword, wrong, until, now);
    else sql.exec('UPDATE factors SET attempts=?,blocked=? WHERE seat=?', wrong, until, step.id);
    if (!pause) return mistyped;
    sql.exec('DELETE FROM challenges WHERE digest=?', digest);
    sql.exec('DELETE FROM begun WHERE digest=?', digest);
    return paused(until, now, begun.short === 1);
  }
  const expires = Math.min(step.expires, now + sessionMs);
  db.storage.transactionSync(() => {
    if (setup.organization) sql.exec('INSERT INTO organization VALUES(1,?)', name);
    sql.exec('UPDATE factors SET seed=?,lastStep=? WHERE seat=?', seed, match[0], step.id);
    if (begun.short) sql.exec('DELETE FROM tries WHERE who=?', afterPassword);
    else sql.exec('UPDATE factors SET attempts=0,blocked=0 WHERE seat=?', step.id);
    sql.exec('DELETE FROM challenges WHERE seat=?', step.id);
    if (step.id === 'owner') sql.exec('DELETE FROM begun');
    sql.exec('DELETE FROM sessions WHERE seat=? OR expires<=?', step.id, now);
    sql.exec('INSERT INTO sessions VALUES(?,?,?)', nextDigest, step.id, expires);
    sql.exec(
      "INSERT INTO history(at,actor,action,version,detail) SELECT ?,alias,'Signed in',version,role FROM seats,meta WHERE seats.id=? AND meta.id=1",
      now,
      step.id,
    );
    sql.exec('DELETE FROM history WHERE id <= (SELECT max(id) FROM history)-500');
  });
  return { session: token, remaining: expires - now, door: begun.portal };
}
