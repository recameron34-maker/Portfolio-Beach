/* eslint-disable @typescript-eslint/explicit-module-boundary-types -- shared Worker and Node test module */
import { keys, readSchedule, suggest } from '../portfolio/book.mjs';
import { checkTables, countTables } from '../portal/tables.mjs';
import { quickStore } from '../quick.mjs';
// The full portal's saved books and files (decision 0041), kept in this same store.
import { BookShelf, SHELF_ORIGIN, serveShelf } from '../../../apps/site/src/private/book-shelf.ts';

import { authenticate, firmNamed, firmRule } from './auth.mjs';
import { acceptable, keepPassword } from './password.mjs';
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
/** A person's name as people have them: accents of every script, and the apostrophe phones type. */
const named = (text) => clean(text, 40) && /^[\p{L}\p{M}\p{N} ._'’-]+$/u.test(text);
const nameRule = 'Use up to 40 letters, spaces, points, apostrophes and hyphens for the name.';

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

// SQLite-backed Durable Object. Only digests of access keys and session tokens persist.
// Authenticator seeds stay inside the PE store after enrollment.
export class TeamBook {
  constructor(ctx) {
    this.ctx = ctx;
    this.storage = ctx.storage;
    this.sql = ctx.storage.sql;
    this.sql
      .exec(`CREATE TABLE IF NOT EXISTS seats(id TEXT PRIMARY KEY, alias TEXT UNIQUE COLLATE NOCASE, role TEXT, digest TEXT UNIQUE, expires INTEGER);
    CREATE TABLE IF NOT EXISTS sessions(digest TEXT PRIMARY KEY, seat TEXT, expires INTEGER);
    CREATE TABLE IF NOT EXISTS challenges(digest TEXT PRIMARY KEY, seat TEXT UNIQUE, candidate TEXT, expires INTEGER, portal INTEGER);
    CREATE TABLE IF NOT EXISTS factors(seat TEXT PRIMARY KEY, seed TEXT, lastStep INTEGER, attempts INTEGER, blocked INTEGER);
    -- Sign-ins the owner's password has begun (decision 0043): they wait beside each other, so
    -- that whoever found out the password ends none of the owner's.
    CREATE TABLE IF NOT EXISTS begun(digest TEXT PRIMARY KEY, candidate TEXT, expires INTEGER, portal INTEGER, who TEXT);
    -- Wrong passwords by address (as a digest) and in all, and wrong six digits after a password.
    CREATE TABLE IF NOT EXISTS tries(who TEXT PRIMARY KEY, wrong INTEGER, until INTEGER, at INTEGER);
    CREATE TABLE IF NOT EXISTS organization(id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE IF NOT EXISTS meta(id INTEGER PRIMARY KEY, version INTEGER, phase TEXT, feedback TEXT, submitted TEXT, approved INTEGER, approvedAt INTEGER);
    INSERT OR IGNORE INTO meta VALUES(1,0,'draft','','',0,0);
    CREATE TABLE IF NOT EXISTS records(slot TEXT, part INTEGER, body BLOB, PRIMARY KEY(slot,part));
    CREATE TABLE IF NOT EXISTS history(id INTEGER PRIMARY KEY, at INTEGER, actor TEXT, action TEXT, version INTEGER, detail TEXT);`);
    this.shelf = new BookShelf(ctx.storage);
  }
  all(query, ...args) {
    return this.sql.exec(query, ...args).toArray();
  }
  one(query, ...args) {
    return this.all(query, ...args)[0];
  }
  organization() {
    return this.one('SELECT name FROM organization WHERE id=1')?.name;
  }
  /** The person a session belongs to, or undefined when it ended, was revoked or never was. */
  signedIn(digest, adminDigest, now) {
    return (
      digest &&
      this.one(
        `SELECT s.id,s.alias,s.role,t.expires FROM seats s JOIN sessions t ON t.seat=s.id
      WHERE t.digest=? AND s.expires>? AND t.expires>? AND (s.role!='owner' OR s.digest=?)`,
        digest,
        now,
        now,
        adminDigest,
      )
    );
  }
  /** The saved book and the uploaded files: the body is bytes, so the sign-in is in the headers. */
  async bookRequest(request) {
    const adminDigest = request.headers.get('x-pb-admin') ?? '';
    const session = request.headers.get('x-pb-session-token');
    ensure(/^[0-9a-f]{64}$/.test(adminDigest), 503, 'The PE access service is not configured.');
    const digest = valid(session) ? await hash(session) : null;
    // Asked once more when a body has arrived: an upload takes a while, and a sign-in can end.
    return serveShelf(request, this.shelf, () => {
      const now = Date.now();
      const actor = this.signedIn(digest, adminDigest, now);
      ensure(actor, 401, 'Your session ended. Sign in again.');
      const seat = {
        id: actor.id,
        name: actor.alias,
        role: actor.role,
        organization: this.organization() ?? null,
        remaining: actor.expires - now,
      };
      return { seat, now };
    });
  }
  /** True until somebody has come in: every sign-in leaves a line, and nothing is kept without. */
  untouched() {
    return (
      !this.one("SELECT 1 FROM seats WHERE id!='owner' LIMIT 1") &&
      !this.one('SELECT 1 FROM factors WHERE seed IS NOT NULL LIMIT 1') &&
      ['history', 'organization', 'records', 'books', 'files'].every(
        (table) => !this.one(`SELECT 1 FROM ${table} LIMIT 1`),
      )
    );
  }
  removeSeat(id) {
    if (id === 'owner') this.sql.exec("DELETE FROM begun; DELETE FROM tries WHERE who='digits'");
    this.sql.exec('DELETE FROM sessions WHERE seat=?', id);
    this.sql.exec('DELETE FROM challenges WHERE seat=?', id);
    this.sql.exec('DELETE FROM factors WHERE seat=?', id);
    this.sql.exec('DELETE FROM seats WHERE id=?', id);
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
      if (request.url.startsWith(SHELF_ORIGIN + '/')) return await this.bookRequest(request);
      const command = await request.json();
      if (request.url === 'https://quick.internal/')
        return Response.json(
          await this.ctx.blockConcurrencyWhile(() => quickStore(this.storage.kv, command)),
        );
      const { operation } = command;
      const login = operation === 'login';
      const provided = login || operation === 'shortcut' ? command.code : command.session;
      const digest = valid(provided) ? await hash(provided) : null;
      ensure(
        /^[0-9a-f]{64}$/.test(command.adminDigest),
        503,
        'The PE access service is not configured.',
      );
      if (operation === 'shortcut') {
        ensure(digest && digest === command.adminDigest, 401, 'Use the full PE owner key.');
        // Said rather than done: the one in the settings would go on counting, unseen.
        ensure(
          !command.site,
          409,
          'The settings of the site hold your password (PE_OWNER_PASSWORD). Change it there, or take it away there first.',
        );
        const chosen = command.input.shortcut || undefined;
        ensure(
          chosen === undefined || acceptable(chosen),
          422,
          'Use 2 to 64 letters, numbers or signs, and not the full key itself.',
        );
        await this.ctx.blockConcurrencyWhile(() =>
          keepPassword(this.storage.kv, command.adminDigest, chosen),
        );
        // Whoever has the full key is the owner, whatever was tried before.
        this.sql.exec('DELETE FROM tries; DELETE FROM begun');
        return Response.json({ ok: true });
      }
      const generated = login || operation === 'verify' || operation === 'invite' ? token() : null;
      const newDigest = generated ? await hash(generated) : null;
      if (['login', 'challenge', 'verify'].includes(operation)) {
        const { status = 200, ...result } = await this.ctx.blockConcurrencyWhile(() =>
          authenticate(this, command, digest, generated, newDigest),
        );
        return Response.json(result, { status });
      }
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
  execute({ operation, adminDigest, input }, digest, generated, newDigest) {
    const now = Date.now();
    const { sql } = this;
    if (operation === 'logout') {
      if (digest) {
        sql.exec('DELETE FROM sessions WHERE digest=?', digest);
        sql.exec('DELETE FROM challenges WHERE digest=?', digest);
      }
      return {};
    }
    const actor = this.signedIn(digest, adminDigest, now);
    ensure(actor, 401, 'Your session ended. Sign in again.');
    const admin = actor.role === 'owner',
      editor = admin || actor.role === 'editor',
      reviewer = actor.role === 'reviewer',
      viewer = actor.role === 'reader';
    const meta = this.one('SELECT * FROM meta WHERE id=1');
    const who = {
      alias: actor.alias,
      organization: this.organization(),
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
      return {
        members: this.all(
          "SELECT id,alias,role,expires,seed IS NOT NULL AS enrolled FROM seats LEFT JOIN factors ON seat=id WHERE role!='owner' ORDER BY alias",
        ),
      };
    }
    // Everyone can name everyone else, whether that person has signed in yet or not (decision 0041,
    // D50). Their role and their access stay the owner's to see.
    if (operation === 'names')
      return { names: this.all('SELECT id,alias AS name FROM seats ORDER BY alias') };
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
      ensure(named(input.alias), 422, nameRule);
      const alias = input.alias.trim();
      ensure(
        alias.toLowerCase() !== 'owner',
        422,
        'Choose another name: that one stands for the owner.',
      );
      ensure(['editor', 'reviewer', 'reader'].includes(input.role), 422, 'Choose a team role.');
      ensure(
        !this.one('SELECT id FROM seats WHERE alias=?', alias),
        409,
        'Someone on the team already has this name. Choose another, or remove their access first.',
      );
      ensure(
        this.one('SELECT count(*) AS n FROM seats').n < 50,
        422,
        'The team has 50 people, as many as it can have. Remove someone who no longer needs access first.',
      );
      const expires = now + 30 * 24 * hour;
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
    if (operation === 'rename') {
      ensure(admin);
      if (input.organization !== undefined) {
        ensure(firmNamed(input.organization), 422, firmRule);
        const organization = input.organization.trim();
        sql.exec('INSERT OR REPLACE INTO organization VALUES(1,?)', organization);
        log('Firm named', organization);
        return { organization };
      }
      // The owner's seat is made with the name "Owner"; the record should name the person.
      ensure(named(input.alias), 422, nameRule);
      const alias = input.alias.trim();
      ensure(
        !this.one('SELECT id FROM seats WHERE alias=? AND id!=?', alias, actor.id),
        409,
        'Someone on the team already has this name.',
      );
      sql.exec('UPDATE seats SET alias=? WHERE id=?', alias, actor.id);
      log('Owner named', alias);
      return { alias };
    }
    if (operation === 'extend') {
      // The same seat for another thirty days, so what the person did stays under one name.
      ensure(admin);
      ensure(typeof input.id === 'string' && input.id !== 'owner');
      const seat = this.one('SELECT alias FROM seats WHERE id=?', input.id);
      ensure(seat, 404, 'This access was removed. Invite the person again.');
      const expires = now + 30 * 24 * hour;
      sql.exec('UPDATE seats SET expires=? WHERE id=?', expires, input.id);
      log('Access extended', seat.alias);
      return { expires };
    }
    if (operation === 'revoke') {
      ensure(admin);
      const seat = this.one('SELECT alias FROM seats WHERE id=?', String(input.id));
      ensure(seat, 404, 'Seat already removed.');
      ensure(input.id !== 'owner' && typeof input.id === 'string');
      this.removeSeat(input.id);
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
        input.peAuthorized === true,
        422,
        'Confirm that these records are authorized for the private equity team.',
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
        log('Approved for PE readers', '', next);
      }
    } else if (operation === 'restart') {
      if (phase !== 'approved') transition();
      phase = 'draft';
      submitted = '';
      log('Next draft opened', '', next);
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
