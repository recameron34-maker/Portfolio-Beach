/* eslint-disable @typescript-eslint/explicit-module-boundary-types -- shared Worker and Node test module */
import { keys, readSchedule, suggest } from '../portfolio/book.mjs';
import { checkTables, countTables } from '../portal/tables.mjs';
import { quickStore } from '../quick.mjs';

const hour = 3600000;
const encoder = new TextEncoder();
const token = () =>
  btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
const hash = async (value) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('');
const valid = (value) => typeof value === 'string' && /^[\w-]{43}$/.test(value);
class TeamError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
function ensure(ok, status = 403, message = 'This action is unavailable for your role.') {
  if (!ok) throw new TeamError(status, message);
}
const clean = (text, max) =>
  typeof text === 'string' && text.length <= max && !/\p{Cc}/u.test(text) && !!text.trim();

export function validateRows(rows) {
  ensure(
    Array.isArray(rows) &&
      rows.length > 0 &&
      rows.length <= 10000 &&
      rows.every(
        (r) =>
          Array.isArray(r) && r.length === keys.length && r.every((v) => typeof v === 'string'),
      ),
    422,
    'Supply a complete schedule of 1 to 10,000 positions.',
  );
  const result = readSchedule([keys, ...rows], suggest(keys), { excel: false, strict: true });
  ensure(
    !result.problems.length && result.positions.length === rows.length,
    422,
    result.problems[0] || 'Empty record in the schedule.',
  );
  return result.positions;
}

// SQLite-backed Durable Object. Credentials and sessions are stored only as digests.
// The public Worker constructs the internal request after checking the owner cookie.
export class TeamBook {
  constructor(ctx) {
    this.ctx = ctx;
    this.storage = ctx.storage;
    this.sql = ctx.storage.sql;
    this.sql
      .exec(`CREATE TABLE IF NOT EXISTS seats(id TEXT PRIMARY KEY, alias TEXT UNIQUE COLLATE NOCASE, role TEXT, digest TEXT UNIQUE, expires INTEGER);
    CREATE TABLE IF NOT EXISTS sessions(digest TEXT PRIMARY KEY, seat TEXT, expires INTEGER);
    CREATE TABLE IF NOT EXISTS meta(id INTEGER PRIMARY KEY, version INTEGER, phase TEXT, feedback TEXT, submitted TEXT, approved INTEGER, approvedAt INTEGER);
    INSERT OR IGNORE INTO meta VALUES(1,0,'draft','','',0,0);
    CREATE TABLE IF NOT EXISTS records(slot TEXT, part INTEGER, body BLOB, PRIMARY KEY(slot,part));
    CREATE TABLE IF NOT EXISTS history(id INTEGER PRIMARY KEY, at INTEGER, actor TEXT, action TEXT, version INTEGER, detail TEXT);`);
  }
  all(query, ...args) {
    return this.sql.exec(query, ...args).toArray();
  }
  one(query, ...args) {
    return this.all(query, ...args)[0];
  }
  snapshot(slot) {
    const decoder = new TextDecoder();
    const chunks = this.all('SELECT body FROM records WHERE slot=? ORDER BY part', slot);
    if (!chunks.length) return { rows: [], tables: {}, savedAt: null };
    const data = JSON.parse(
      chunks.map((p) => decoder.decode(p.body, { stream: true })).join('') + decoder.decode(),
    );
    // The first deployed format stored only the holdings array.
    return Array.isArray(data) ? { rows: data, tables: {}, savedAt: null } : data;
  }
  store(rows) {
    const bytes = encoder.encode(JSON.stringify(rows));
    this.sql.exec("DELETE FROM records WHERE slot='work'");
    // Split on bytes and stream the decoder on read, including for non-ASCII names.
    for (let i = 0; i < bytes.length; i += 131072)
      this.sql.exec("INSERT INTO records VALUES('work',?,?)", i, bytes.slice(i, i + 131072).buffer);
  }
  async fetch(request) {
    try {
      const command = await request.json();
      if (request.url === 'https://quick.internal/')
        return Response.json(
          await this.ctx.blockConcurrencyWhile(() => quickStore(this.storage.kv, command)),
        );
      const { operation } = command;
      const login = operation === 'login';
      const provided = login ? command.code : command.session;
      const digest = valid(provided) ? await hash(provided) : null;
      const generated = login || operation === 'invite' ? token() : null;
      const newDigest = generated ? await hash(generated) : null;
      const result = this.storage.transactionSync(() =>
        this.execute(command, digest, generated, newDigest),
      );
      return Response.json(result);
    } catch (error) {
      if (error instanceof TeamError)
        return Response.json({ error: error.message }, { status: error.status });
      return Response.json(
        {
          error:
            'Team storage is temporarily unavailable. Refresh to check the last saved version.',
        },
        { status: 503 },
      );
    }
  }
  execute({ operation, owner, input }, digest, generated, newDigest) {
    const now = Date.now();
    const { sql } = this;
    if (operation === 'login') {
      const seat =
        digest &&
        this.one('SELECT id,expires FROM seats WHERE digest=? AND expires>?', digest, now);
      ensure(seat, 401, 'That code is invalid, expired or revoked.');
      const expires = Math.min(seat.expires, now + 8 * hour);
      sql.exec('DELETE FROM sessions WHERE seat=? OR expires<=?', seat.id, now);
      sql.exec('INSERT INTO sessions VALUES(?,?,?)', newDigest, seat.id, expires);
      return { session: generated, remaining: expires - now };
    }
    if (operation === 'logout') {
      if (digest) sql.exec('DELETE FROM sessions WHERE digest=?', digest);
      return {};
    }
    const actor = owner
      ? { id: 'owner', alias: 'Owner', role: 'owner', expires: now + 8 * hour }
      : digest &&
        this.one(
          `SELECT s.id,s.alias,s.role,t.expires FROM seats s JOIN sessions t ON t.seat=s.id
      WHERE t.digest=? AND s.expires>? AND t.expires>?`,
          digest,
          now,
          now,
        );
    ensure(actor, 401, 'Your session ended. Sign in again.');
    const admin = actor.role === 'owner',
      editor = admin || actor.role === 'editor',
      reviewer = actor.role === 'reviewer',
      viewer = actor.role === 'finance';
    const meta = this.one('SELECT * FROM meta WHERE id=1');
    const who = {
      alias: actor.alias,
      role: actor.role,
      id: actor.id,
      remaining: actor.expires - now,
    };
    if (operation === 'pulse')
      return { ...who, approved: meta.approved, version: viewer ? meta.approved : meta.version };
    if (operation === 'state' || operation === 'published') {
      const published = viewer || operation === 'published';
      const summary = { ...who, approved: meta.approved, approvedAt: meta.approvedAt };
      if (published)
        return {
          ...summary,
          phase: 'approved',
          version: meta.approved,
          ...this.snapshot('published'),
        };
      return {
        ...summary,
        phase: meta.phase,
        version: meta.version,
        feedback: meta.feedback,
        ...this.snapshot('work'),
      };
    }
    if (operation === 'members') {
      ensure(admin);
      return { members: this.all('SELECT id,alias,role,expires FROM seats ORDER BY alias') };
    }
    if (operation === 'activity') {
      ensure(!viewer);
      return {
        events: this.all(
          'SELECT at,actor,action,version,detail FROM history ORDER BY id DESC LIMIT 100',
        ),
      };
    }
    const log = (event, detail = '', version = meta.version) => {
      sql.exec(
        'INSERT INTO history(at,actor,action,version,detail) VALUES(?,?,?,?,?)',
        now,
        actor.alias,
        event,
        version,
        detail,
      );
      sql.exec('DELETE FROM history WHERE id <= (SELECT max(id) FROM history)-500');
    };
    if (operation === 'invite') {
      ensure(admin);
      ensure(
        clean(input.alias, 40) &&
          /^[\p{L}\p{N} ._-]+$/u.test(input.alias) &&
          input.alias.trim().toLowerCase() !== 'owner',
        422,
        'Use a short, unique trial alias without an email address.',
      );
      const alias = input.alias.trim();
      ensure(['editor', 'reviewer', 'finance'].includes(input.role), 422, 'Choose a team role.');
      ensure(
        !this.one('SELECT id FROM seats WHERE alias=?', alias),
        409,
        'Choose a unique alias or revoke the existing seat first.',
      );
      ensure(
        this.one('SELECT count(*) AS n FROM seats').n < 50,
        422,
        'Remove unused seats before adding more.',
      );
      const expires = now + 7 * 24 * hour;
      sql.exec(
        'INSERT INTO seats VALUES(?,?,?,?,?)',
        crypto.randomUUID(),
        alias,
        input.role,
        newDigest,
        expires,
      );
      log('Access granted', alias + ' · ' + input.role);
      return { code: generated, expires };
    }
    if (operation === 'revoke') {
      ensure(admin);
      const seat = this.one('SELECT alias FROM seats WHERE id=?', String(input.id));
      ensure(seat, 404, 'Seat already removed.');
      sql.exec('DELETE FROM sessions WHERE seat=?', input.id);
      sql.exec('DELETE FROM seats WHERE id=?', input.id);
      log('Access revoked', seat.alias);
      return {};
    }
    ensure(operation === 'return' || operation === 'approve' ? reviewer : editor);
    ensure(
      input.version === meta.version,
      409,
      'Another teammate changed the book. Download a backup of your edits and reload the current version.',
    );
    const next = meta.version + 1;
    let phase = meta.phase,
      feedback = meta.feedback,
      submitted = meta.submitted;
    const transition = () =>
      ensure(false, 409, 'The book is no longer in that state. Refresh before continuing.');
    if (operation === 'save') {
      if (!['draft', 'returned'].includes(phase)) transition();
      ensure(
        input.synthetic === true,
        422,
        'Confirm the schedule contains only synthetic trial records.',
      );
      const positions = validateRows(input.rows);
      const prior = this.snapshot('work').tables;
      const tables = input.tables === undefined ? prior : input.tables;
      try {
        checkTables(tables, positions);
      } catch (error) {
        throw new TeamError(422, error.message);
      }
      ensure(
        Object.keys(prior).every((key) => Object.hasOwn(tables, key)),
        422,
        'Missing an existing worksheet. Refresh before saving.',
      );
      this.store({ rows: input.rows, tables, savedAt: now });
      phase = 'draft';
      log(
        'Draft saved',
        input.rows.length + ' dated positions · ' + countTables(tables) + ' supporting records',
        next,
      );
    } else if (operation === 'submit') {
      if (phase !== 'draft' || !this.one("SELECT 1 FROM records WHERE slot='work'")) transition();
      phase = 'submitted';
      submitted = actor.id;
      feedback = '';
      log('Submitted for review', '', next);
    } else if (operation === 'approve' || operation === 'return') {
      ensure(actor.id !== submitted);
      if (phase !== 'submitted') transition();
      if (operation === 'return') {
        ensure(clean(input.reason, 300), 422, 'Give the editor a short reason for return.');
        phase = 'returned';
        feedback = input.reason.trim();
        log('Returned for changes', feedback, next);
      } else {
        sql.exec("DELETE FROM records WHERE slot='published'");
        sql.exec("INSERT INTO records SELECT 'published',part,body FROM records WHERE slot='work'");
        sql.exec('UPDATE meta SET approved=?,approvedAt=? WHERE id=1', next, now);
        phase = 'approved';
        feedback = '';
        log('Approved for Finance', '', next);
      }
    } else if (operation === 'restart') {
      if (phase !== 'approved') transition();
      phase = 'draft';
      submitted = '';
      log('Next draft opened', '', next);
    } else if (operation === 'reset') {
      ensure(admin && input.confirm === 'END TRIAL');
      sql.exec(
        'DELETE FROM sessions; DELETE FROM seats; DELETE FROM history; DELETE FROM records; UPDATE meta SET approved=0,approvedAt=0 WHERE id=1;',
      );
      feedback = '';
      phase = 'draft';
      submitted = '';
      log('Trial cleared', '', next);
    } else ensure(false, 400, 'Unknown operation.');
    sql.exec(
      'UPDATE meta SET version=?, phase=?,feedback=?,submitted=? WHERE id=1',
      next,
      phase,
      feedback,
      submitted,
    );
    return { version: next };
  }
}
