/* eslint-disable @typescript-eslint/explicit-module-boundary-types -- Worker and Node share the sign-in. */
// The owner's own password for the portal (decision 0043). It takes the place of the key of 43
// characters as the first step, and never of the second one, the six digits. Passwords are
// guessed at, so wrong ones are counted here: for each address they come from, so that a stranger's
// do not keep the owner out, and for everybody together.
import { digest, proof, random } from '../quick.mjs';

const hour = 3600000;
const day = 24 * hour;
/** Its place and its shape are those of the short code the store had before, which still counts. */
const place = 'owner';
const withoutEnd = Number.MAX_SAFE_INTEGER;
/** The pauses of one address after five wrong ones, after ten, and after every five from then on. */
const pauses = [hour / 4, 2 * hour];
/** So many wrong ones in a day from everybody, and nobody's is looked at until the day is over. */
const together = 100;
const everybody = '*';

/** What the owner may choose: anything that can be typed, except what reads as a key or a code. */
export const acceptable = (text) =>
  typeof text === 'string' &&
  text.length >= 2 &&
  text.length <= 64 &&
  !/\p{Cc}/u.test(text) &&
  !/^[\w-]{43}$/.test(text);

/** Keeps the password for the portal. Without one, only the full key counts from now on. */
export async function keepPassword(kv, verifier, code) {
  const salt = random();
  kv.put(place, {
    verifier,
    expires: withoutEnd,
    salt,
    proof: code === undefined ? null : await proof(code, salt),
    failures: 0,
    blocked: 0,
    sessions: [],
  });
}

/**
 * Whether this is the owner's password. The one in the settings of the site is the only one while
 * it is there; otherwise the portal has its own; and as long as it has none, the owner's is the one
 * of the Lab, which the Worker asked about.
 */
async function isRight(kv, { adminDigest, code, site, lab }, now) {
  if (site) {
    const salt = random();
    return (await proof(code, salt)) === (await proof(site, salt));
  }
  const own = kv.get(place);
  // One the portal kept is over with the key it was kept under, and the Lab's does not follow it.
  if (own && (own.expires === withoutEnd || (own.verifier === adminDigest && own.expires > now)))
    return own.verifier === adminDigest && (await proof(code, own.salt)) === own.proof;
  return lab === 'ask' ? undefined : lab === true;
}

/** How long nobody at this address is asked, in milliseconds. */
function pauseOf(db, address, now) {
  const { until } = db.one(
    'SELECT max(until) AS until FROM tries WHERE who IN (?,?)',
    address,
    everybody,
  );
  return Math.max(0, (until ?? 0) - now);
}

function countWrong(db, address, now) {
  const { sql } = db;
  // Who has been quiet for a week starts anew, and nothing is kept of them.
  sql.exec('DELETE FROM tries WHERE at<?', now - 7 * day);
  const wrong = (db.one('SELECT wrong FROM tries WHERE who=?', address)?.wrong ?? 0) + 1;
  const pause = wrong % 5 === 0 ? (pauses[wrong / 5 - 1] ?? day) : 0;
  sql.exec('INSERT OR REPLACE INTO tries VALUES(?,?,?,?)', address, wrong, now + pause, now);
  const all = db.one('SELECT wrong,at FROM tries WHERE who=? AND at>?', everybody, now - day);
  const count = (all?.wrong ?? 0) + 1;
  const since = all?.at ?? now;
  sql.exec(
    'INSERT OR REPLACE INTO tries VALUES(?,?,?,?)',
    everybody,
    count,
    count >= together ? since + day : 0,
    since,
  );
}

/** Looks at a password: `right`, or wrong with the pause that follows from it, if there is one. */
export async function checkPassword(db, command, now) {
  const { adminDigest, code } = command;
  // No address is kept, only which one it was.
  const address = await digest(adminDigest + ' ' + String(command.address ?? ''));
  const pause = pauseOf(db, address, now);
  // Said before it is looked at, or the pause would tell that a guess was right.
  if (pause) return { pause };
  if (!acceptable(code)) return {};
  // Nobody begins twenty times and enters no digits: whoever does knows the password and is not the owner.
  const waiting = db.one(
    'SELECT count(*) AS n,min(expires) AS until FROM begun WHERE who=?',
    address,
  );
  if (waiting.n >= 20) return { pause: waiting.until - now };
  const right = await isRight(db.storage.kv, command, now);
  if (right === undefined) return { askLab: true };
  if (!right) {
    countWrong(db, address, now);
    return { pause: pauseOf(db, address, now) };
  }
  db.sql.exec('DELETE FROM tries WHERE who=?', address);
  const own = db.storage.kv.get(place);
  if (command.site || own?.verifier !== adminDigest || own.expires !== withoutEnd)
    await keepPassword(db.storage.kv, adminDigest, code);
  return { right: true, address };
}
