/*
 * The shelf of the private store (decision 0041, D3): every saved version of the book, every
 * uploaded file, the firm's own logo (D46), and what people said of the logos beside names (decision
 * 0044). It lives in the Durable Object that already holds the seats (TeamBook in
 * ChatGPT/hosting/team/store.mjs), adds eight tables and changes none of those that are there.
 *
 * It keeps bytes and never reads them: what a book says is the engine's business. A body is kept
 * in parts of 1 MB (one value may hold at most 8 MB, Cloudflare's limits page of 2026-11-13).
 *
 * This file is read by the Worker, by Node's own test runner and by Vitest, so it imports nothing
 * and uses no TypeScript that needs compiling.
 */

export interface ShelfSql {
  exec(query: string, ...values: unknown[]): { toArray(): Record<string, unknown>[] };
}
export interface ShelfStorage {
  sql: ShelfSql;
  transactionSync<T>(work: () => T): T;
}

export type SeatRole = 'owner' | 'editor' | 'reviewer' | 'reader';
export interface ShelfSeat {
  id: string;
  name: string;
  role: SeatRole;
  organization: string | null;
  /** Milliseconds until the sign-in ends. */
  remaining: number;
}

/** One saved version of the book. */
export interface SavedBook {
  version: number;
  /** The version it was made from; 0 for the first. */
  base: number;
  /** When, in milliseconds since 1970. */
  at: number;
  by: string;
  note: string;
  bytes: number;
}

/**
 * What became of a save: the version it was kept as, or null when someone else saved in between
 * and nothing was kept. `newest` is the version everyone sees now, which can be a later one than
 * the one just kept when an answer was lost on the way and the save was sent again.
 */
export interface SaveAnswer {
  saved: SavedBook | null;
  newest: SavedBook | null;
}

/** The firm's own logo, by the hash of its picture: who gave it, and when. */
export interface FirmLogo {
  sha: string;
  /** When, in milliseconds since 1970. */
  at: number;
  by: string;
  bytes: number;
}

/**
 * What a person said of the logo beside a name: a piece of a kept file, or none. Everything else is
 * matched by name in the page and not kept.
 */
export interface LogoPick {
  /** What it is the name of, and the name as the page compares it. */
  record: string;
  picture: string | null;
  at: number;
  by: string;
}
/** The logos of sponsors and companies (decision 0044). */
export interface Logos {
  /** The file they are looked up in, or null while there is none. */
  library: FirmLogo | null;
  picks: LogoPick[];
  /** Goes up with every change, so that an open page hears of it. */
  changed: number;
}

/** A megabyte as a file manager counts it, so a file that reads "24 MB" there fits a limit of 25. */
const MB = 1024 * 1024;
const PART = MB;
/** A compressed book. A made-up one of 60 positions is 0.2 MB. */
export const BOOK_LIMIT = 40 * MB;
export const FILE_LIMIT = 25 * MB;
/** A logo is kept whole, in one value of the size that the parts of the other bodies have. */
export const LOGO_LIMIT = PART;
/** What one request for pieces of files gives at most, and how many it may name. */
const PIECES_LIMIT = 8 * MB;
const PIECES_AT_ONCE = 2000;
/**
 * The store holds 10 GB on the host's paid plan (1 GB on its free one), and once it is full nobody
 * can sign in either. The shelf stays far inside that, and inside the 5 GB that are in the price of
 * the plan, even when each of the versions it always keeps is of the largest size (the host's pages
 * "Limits" and "Pricing" of 2026-12-24; decision 0015).
 */
export const BOOKS_BUDGET = 300 * MB;
export const FILES_BUDGET = 4 * 1024 * MB;
/**
 * The versions kept: the last ones, the last of each hour and of each day, and never fewer than
 * ALWAYS. Every change is a version, so a busy quarter of an hour makes fifty of them.
 */
export const KEEP_LAST = 50;
export const KEEP_HOURLY_DAYS = 7;
export const KEEP_DAYS = 90;
export const KEEP_ALWAYS = 10;
/** Of the last this many versions the line stays, so that a save sent again is known: 0.2 KB each. */
export const KEEP_LINES = 20_000;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** A refusal the person reads, with the status it is answered with. */
export class ShelfError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const number = (value: unknown): number => Number(value);

function savedBook(row: Record<string, unknown>): SavedBook {
  return {
    version: number(row.version),
    base: number(row.base),
    at: number(row.at),
    by: text(row.actor),
    note: text(row.note),
    bytes: number(row.bytes),
  };
}

/** The parts of a body as the store takes them: views of it, so that it is not held twice. */
function* partsOf(body: Uint8Array): Generator<[number, Uint8Array]> {
  for (let part = 0; part * PART < body.length; part += 1)
    yield [part, body.subarray(part * PART, (part + 1) * PART)];
}

/**
 * The versions to keep, of a list with the newest first (decision 0041, D3). When there is no room
 * for all of them, the newest few come first, then the last of each day, then the last of each hour
 * of the past week, then the others of the last fifty: those can all be from one afternoon, and a
 * mistake is often noticed days later.
 */
export function versionsToKeep(newestFirst: readonly SavedBook[], now: number): Set<number> {
  const newest: SavedBook[] = [];
  const daily: SavedBook[] = [];
  const hourly: SavedBook[] = [];
  const recent: SavedBook[] = [];
  const days = new Set<number>();
  const hours = new Set<number>();
  for (const [index, book] of newestFirst.entries()) {
    const day = Math.floor(book.at / DAY);
    const hour = Math.floor(book.at / HOUR);
    const age = now - book.at;
    const lastOfDay = !days.has(day) && age <= KEEP_DAYS * DAY;
    const lastOfHour = !hours.has(hour) && age <= KEEP_HOURLY_DAYS * DAY;
    days.add(day);
    hours.add(hour);
    if (index < KEEP_ALWAYS / 2) newest.push(book);
    else if (lastOfDay) daily.push(book);
    else if (lastOfHour) hourly.push(book);
    else if (index < KEEP_LAST) recent.push(book);
  }
  const kept = new Set<number>();
  let bytes = 0;
  for (const book of [...newest, ...daily, ...hourly, ...recent]) {
    bytes += book.bytes;
    if (kept.size >= KEEP_ALWAYS && bytes > BOOKS_BUDGET) break;
    kept.add(book.version);
  }
  return kept;
}

/**
 * A save or an upload never goes through all the lines that earlier ones left. The host counts the
 * rows read, and past a daily number (five million on its free plan, its pricing page of
 * 2026-12-22) the store answers nobody until midnight.
 */
export class BookShelf {
  private readonly storage: ShelfStorage;
  /** What the files take together: added up once, then kept with each file. */
  private filesTotal: number | null = null;
  constructor(storage: ShelfStorage) {
    this.storage = storage;
    storage.sql.exec(
      'CREATE TABLE IF NOT EXISTS books(version INTEGER PRIMARY KEY, base INTEGER, at INTEGER, seat TEXT, actor TEXT, note TEXT, bytes INTEGER, sha TEXT); ' +
        'CREATE TABLE IF NOT EXISTS book_parts(version INTEGER, part INTEGER, body BLOB, PRIMARY KEY(version,part)); ' +
        // What is left of a version that is no longer kept: its line in books, without a body.
        'CREATE TABLE IF NOT EXISTS thinned_books(version INTEGER PRIMARY KEY, base INTEGER, at INTEGER, seat TEXT, actor TEXT, note TEXT, bytes INTEGER, sha TEXT); ' +
        'CREATE TABLE IF NOT EXISTS files(sha TEXT PRIMARY KEY, bytes INTEGER, at INTEGER, seat TEXT, actor TEXT); ' +
        'CREATE TABLE IF NOT EXISTS file_parts(sha TEXT, part INTEGER, body BLOB, PRIMARY KEY(sha,part)); ' +
        'CREATE TABLE IF NOT EXISTS firm_logo(id INTEGER PRIMARY KEY, sha TEXT, type TEXT, bytes INTEGER, at INTEGER, seat TEXT, actor TEXT, body BLOB); ' +
        // One line: the file that the logos of sponsors and companies come from, and the number of changes.
        'CREATE TABLE IF NOT EXISTS logo_library(id INTEGER PRIMARY KEY, sha TEXT, at INTEGER, seat TEXT, actor TEXT, changed INTEGER); ' +
        'CREATE TABLE IF NOT EXISTS logo_picks(record TEXT PRIMARY KEY, picture TEXT, at INTEGER, seat TEXT, actor TEXT);',
    );
  }
  private all(query: string, ...values: unknown[]): Record<string, unknown>[] {
    return this.storage.sql.exec(query, ...values).toArray();
  }

  /** Every version kept, newest first. */
  versions(): SavedBook[] {
    return this.all('SELECT version,base,at,actor,note,bytes FROM books ORDER BY version DESC').map(
      savedBook,
    );
  }
  newest(): SavedBook | null {
    const [row] = this.all(
      'SELECT version,base,at,actor,note,bytes FROM books ORDER BY version DESC LIMIT 1',
    );
    return row === undefined ? null : savedBook(row);
  }
  /**
   * A kept body, read one part at a time as it is sent: the host gives the store 128 MB for
   * everyone at once. A part that is gone (the version was thinned out meanwhile) breaks the
   * answer off, so that half a book is never taken for a whole one.
   */
  private bodyOf(query: string, key: number | string, bytes: number): ReadableStream<Uint8Array> {
    let part = 0;
    let left = bytes;
    return new ReadableStream({
      pull: (controller) => {
        const [row] = this.all(query, key, part);
        const body = row === undefined ? null : new Uint8Array(row.body as ArrayBuffer);
        if (body === null || body.length > left) {
          controller.error(new Error('The store did not give the whole file.'));
          return;
        }
        controller.enqueue(body);
        part += 1;
        left -= body.length;
        if (left === 0) controller.close();
      },
    });
  }

  /** One version with its body; the newest when no version is named. */
  book(version?: number): { book: SavedBook; body: ReadableStream<Uint8Array> } | null {
    const book =
      version === undefined
        ? this.newest()
        : (this.all(
            'SELECT version,base,at,actor,note,bytes FROM books WHERE version=?',
            version,
          ).map(savedBook)[0] ?? null);
    if (book === null) return null;
    const parts = 'SELECT body FROM book_parts WHERE version=? AND part=?';
    return { book, body: this.bodyOf(parts, book.version, book.bytes) };
  }

  /** The line of a version, also of one that is no longer kept. */
  private line(version: number): Record<string, unknown> | undefined {
    return this.all(
      'SELECT * FROM (SELECT * FROM books UNION ALL SELECT * FROM thinned_books) WHERE version=?',
      version,
    )[0];
  }
  /**
   * What someone sent before, when it was kept and only the answer was lost: the version after the
   * one it was made from, theirs and with the same content.
   */
  private sentBefore(base: number, sha: unknown, seat: ShelfSeat): SavedBook | null {
    const next = this.line(base + 1);
    return next?.sha === sha && next?.seat === seat.id ? savedBook(next) : null;
  }

  /**
   * Keeps a new version made from `base`. When someone else saved since, nothing is kept and the
   * newest version is named instead. A save sent twice is kept once, however much was saved in
   * between: told that it was not kept, the page would make its changes again.
   */
  save(input: {
    base: number;
    body: Uint8Array;
    sha: string;
    note: string;
    seat: ShelfSeat;
    now: number;
  }): SaveAnswer {
    const { body } = input;
    if (body.length === 0) throw new ShelfError(422, 'The book arrived empty and was not saved.');
    if (body[0] !== 0x1f || body[1] !== 0x8b)
      throw new ShelfError(422, 'This is not a saved book, so nothing was changed.');
    return this.storage.transactionSync(() => {
      const newest = this.newest();
      const current = newest?.version ?? 0;
      if (input.base !== current)
        return { saved: this.sentBefore(input.base, input.sha, input.seat), newest };
      const version = current + 1;
      this.keep(version, input, body.length, input.sha);
      for (const [part, bytes] of partsOf(body))
        this.storage.sql.exec('INSERT INTO book_parts VALUES(?,?,?)', version, part, bytes);
      this.prune(input.now);
      const kept = this.newest();
      return { saved: kept, newest: kept };
    });
  }

  /** Makes an earlier version the newest one again, as a version of its own, so it can be undone. */
  restore(input: { version: number; base: number; seat: ShelfSeat; now: number }): SaveAnswer {
    return this.storage.transactionSync(() => {
      const newest = this.newest();
      if (input.base !== (newest?.version ?? 0)) {
        const sha = this.line(input.version)?.sha;
        return { saved: this.sentBefore(input.base, sha, input.seat), newest };
      }
      const [row] = this.all('SELECT bytes,sha FROM books WHERE version=?', input.version);
      if (row === undefined) throw new ShelfError(404, 'That version is no longer kept.');
      const version = input.base + 1;
      this.keep(
        version,
        { ...input, note: `Went back to version ${input.version}` },
        number(row.bytes),
        text(row.sha),
      );
      this.storage.sql.exec(
        'INSERT INTO book_parts SELECT ?,part,body FROM book_parts WHERE version=?',
        version,
        input.version,
      );
      this.prune(input.now);
      const kept = this.newest();
      return { saved: kept, newest: kept };
    });
  }

  private keep(
    version: number,
    input: { base: number; note: string; seat: ShelfSeat; now: number },
    bytes: number,
    sha: string,
  ): void {
    this.storage.sql.exec(
      'INSERT INTO books VALUES(?,?,?,?,?,?,?,?)',
      version,
      input.base,
      input.now,
      input.seat.id,
      input.seat.name,
      input.note,
      bytes,
      sha,
    );
  }
  private prune(now: number): void {
    const versions = this.versions();
    const newest = versions[0]?.version ?? 0;
    const kept = versionsToKeep(versions, now);
    for (const { version } of versions) {
      if (kept.has(version)) continue;
      this.storage.sql.exec(
        'INSERT INTO thinned_books SELECT * FROM books WHERE version=?',
        version,
      );
      this.storage.sql.exec('DELETE FROM book_parts WHERE version=?', version);
      this.storage.sql.exec('DELETE FROM books WHERE version=?', version);
    }
    this.storage.sql.exec('DELETE FROM thinned_books WHERE version<=?', newest - KEEP_LINES);
  }

  /** Keeps an uploaded file once, under the SHA-256 of its bytes. */
  putFile(input: { sha: string; body: Uint8Array; seat: ShelfSeat; now: number }): void {
    if (input.body.length === 0) throw new ShelfError(422, 'The file is empty.');
    let total = this.filesTotal;
    this.storage.transactionSync(() => {
      if (this.all('SELECT 1 AS found FROM files WHERE sha=?', input.sha).length > 0) return;
      total = (total ?? this.used().files) + input.body.length;
      if (total > FILES_BUDGET)
        throw new ShelfError(
          507,
          'The private store has no room for this file, so it was not added. Its figures can still be entered by hand or from a workbook, which takes no room here. The owner can see what is used under Saved versions.',
        );
      this.storage.sql.exec(
        'INSERT INTO files VALUES(?,?,?,?,?)',
        input.sha,
        input.body.length,
        input.now,
        input.seat.id,
        input.seat.name,
      );
      for (const [part, bytes] of partsOf(input.body))
        this.storage.sql.exec('INSERT INTO file_parts VALUES(?,?,?)', input.sha, part, bytes);
    });
    // Only now: a file that could not be kept has not been added.
    this.filesTotal = total;
  }
  file(sha: string): ReadableStream<Uint8Array> | null {
    const [row] = this.all('SELECT bytes FROM files WHERE sha=?', sha);
    if (row === undefined) return null;
    const parts = 'SELECT body FROM file_parts WHERE sha=? AND part=?';
    return this.bodyOf(parts, sha, number(row.bytes));
  }

  /** The firm's own logo, or null while there is none. */
  logo(): FirmLogo | null {
    const [row] = this.all('SELECT sha,bytes,at,actor FROM firm_logo');
    if (row === undefined) return null;
    const { sha, bytes, at, actor } = row;
    return { sha: text(sha), at: number(at), by: text(actor), bytes: number(bytes) };
  }
  /** Its picture, with the kind that its first bytes said it is. */
  logoPicture(): { type: string; body: ArrayBuffer } | null {
    const [row] = this.all('SELECT type,body FROM firm_logo');
    return row === undefined ? null : { type: text(row.type), body: row.body as ArrayBuffer };
  }
  /** Keeps a logo in the place of the one before it. */
  putLogo(input: {
    sha: string;
    type: string;
    body: Uint8Array;
    seat: ShelfSeat;
    now: number;
  }): void {
    this.storage.sql.exec(
      'INSERT OR REPLACE INTO firm_logo VALUES(1,?,?,?,?,?,?,?)',
      input.sha,
      input.type,
      input.body.length,
      input.now,
      input.seat.id,
      input.seat.name,
      input.body,
    );
  }
  removeLogo(): void {
    this.storage.sql.exec('DELETE FROM firm_logo');
  }

  /** The file that logos are looked up in, and what people said of single ones. */
  logos(): Logos {
    const [row] = this.all(
      'SELECT l.sha,l.at,l.actor,l.changed,f.bytes FROM logo_library l LEFT JOIN files f ON f.sha=l.sha',
    );
    const picks = this.all('SELECT record,picture,at,actor FROM logo_picks ORDER BY record DESC');
    return {
      library:
        typeof row?.sha === 'string'
          ? { sha: row.sha, bytes: number(row.bytes), at: number(row.at), by: text(row.actor) }
          : null,
      picks: picks.map((pick) => ({
        record: text(pick.record),
        picture: typeof pick.picture === 'string' ? pick.picture : null,
        at: number(pick.at),
        by: text(pick.actor),
      })),
      changed: number(row?.changed ?? 0),
    };
  }
  logosChanged(): number {
    return number(this.all('SELECT changed FROM logo_library')[0]?.changed ?? 0);
  }
  private countLogoChange(): void {
    this.storage.sql.exec(
      'INSERT INTO logo_library(id,changed) VALUES(1,1) ON CONFLICT(id) DO UPDATE SET changed=changed+1',
    );
  }
  /** Names the kept file that logos are looked up in, in the place of the one before it. */
  putLibrary({ sha, seat, now }: { sha: string; seat: ShelfSeat; now: number }): void {
    this.storage.transactionSync(() => {
      this.mustHold(sha);
      this.countLogoChange();
      this.storage.sql.exec(
        'UPDATE logo_library SET sha=?,at=?,seat=?,actor=? WHERE id=1',
        sha,
        now,
        seat.id,
        seat.name,
      );
    });
  }
  /** Keeps what a person says of names: a picture, none, or nothing any more. */
  putPicks(input: { picks: readonly PickSaid[]; seat: ShelfSeat; now: number }): void {
    const { picks, seat, now } = input;
    this.storage.transactionSync(() => {
      for (const sha of new Set(
        picks.flatMap(({ picture }) => (picture ? [picture.slice(0, 64)] : [])),
      ))
        this.mustHold(sha);
      for (const { record, picture } of picks)
        if (picture === undefined)
          this.storage.sql.exec('DELETE FROM logo_picks WHERE record=?', record);
        else
          this.storage.sql.exec(
            'INSERT INTO logo_picks VALUES(?,?,?,?,?) ON CONFLICT(record) DO UPDATE SET picture=excluded.picture,at=excluded.at,seat=excluded.seat,actor=excluded.actor',
            record,
            picture,
            now,
            seat.id,
            seat.name,
          );
      this.countLogoChange();
    });
  }
  private mustHold(sha: string): void {
    if (this.all('SELECT 1 AS found FROM files WHERE sha=?', sha).length === 0)
      throw new ShelfError(422, 'That file is not in the private store.');
  }
  /**
   * Pieces of kept files, one after another in the order asked for. Each part of a file is read
   * once, however many pieces lie in it: the store reads a part whole for any of them.
   */
  pieces(asked: readonly Piece[]): Uint8Array {
    const total = asked.reduce((sum, { length }) => sum + length, 0);
    if (total > PIECES_LIMIT)
      throw new ShelfError(413, 'That is more than one answer holds (8 MB).');
    const body = new Uint8Array(total);
    const parts = new Map<
      string,
      { sha: string; part: number; from: number; to: number; at: number }[]
    >();
    let at = 0;
    for (const { sha, from, length } of asked) {
      for (let next = from; next < from + length;) {
        const part = Math.floor(next / PART);
        const to = Math.min(from + length, (part + 1) * PART);
        const key = `${sha}.${String(part)}`;
        const wanted = {
          sha,
          part,
          from: next - part * PART,
          to: to - part * PART,
          at: at + next - from,
        };
        parts.set(key, [...(parts.get(key) ?? []), wanted]);
        next = to;
      }
      at += length;
    }
    for (const wanted of parts.values()) {
      const [first] = wanted;
      if (first === undefined) continue;
      const [row] = this.all(
        'SELECT body FROM file_parts WHERE sha=? AND part=?',
        first.sha,
        first.part,
      );
      const held = row === undefined ? null : new Uint8Array(row.body as ArrayBuffer);
      for (const one of wanted) {
        if (held === null || one.to > held.length)
          throw new ShelfError(404, 'That piece is not in the private store.');
        body.set(held.subarray(one.from, one.to), one.at);
      }
    }
    return body;
  }

  /** The bytes the shelf holds. */
  used(): { books: number; files: number } {
    const total = (table: 'books' | 'files'): number =>
      number(this.all(`SELECT coalesce(sum(bytes),0) AS total FROM ${table}`)[0]?.total ?? 0);
    return { books: total('books'), files: total('files') };
  }
}

/* ---- What the Worker asks of the store, over its internal address ---- */

export const SHELF_ORIGIN = 'https://book.internal';
/** The headers a save travels with. */
export const BASE_HEADER = 'x-pb-base';
export const NOTE_HEADER = 'x-pb-note';
/** The seat of the person whose page it is. */
export const SEAT_HEADER = 'x-pb-seat';
/** Which version an opened book is: its SavedBook as JSON, encoded for a header. */
export const BOOK_HEADER = 'x-pb-book';

const SHA = /^[0-9a-f]{64}$/;

async function sha256(body: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', body as Uint8Array<ArrayBuffer>);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * The whole body, or a refusal as soon as it is longer than allowed. It is gathered in one buffer
 * of the length the request names; without a name, in one that grows.
 */
async function bodyWithin(request: Request, limit: number, tooLong: string): Promise<Uint8Array> {
  const named = Number(request.headers.get('content-length') ?? '0');
  if (named > limit) throw new ShelfError(413, tooLong);
  let body = new Uint8Array(named > 0 ? named : 0);
  let length = 0;
  if (request.body !== null) {
    const reader = request.body.getReader();
    for (;;) {
      const { done, value } = (await reader.read()) as { done: boolean; value?: Uint8Array };
      if (done || value === undefined) break;
      const next = length + value.length;
      if (next > limit) {
        await reader.cancel();
        throw new ShelfError(413, tooLong);
      }
      if (next > body.length) {
        const larger = new Uint8Array(Math.min(limit, 2 * next));
        larger.set(body.subarray(0, length));
        body = larger;
      }
      body.set(value, length);
      length = next;
    }
  }
  return body.subarray(0, length);
}

function whole(value: string | null, what: string): number {
  if (value === null || !/^\d{1,9}$/.test(value)) throw new ShelfError(400, `Name the ${what}.`);
  return Number(value);
}

const bytesAnswer = (
  body: ReadableStream<Uint8Array>,
  headers: Record<string, string> = {},
): Response =>
  new Response(body as ReadableStream<Uint8Array<ArrayBuffer>>, {
    headers: { 'content-type': 'application/octet-stream', ...headers },
  });
const saveAnswer = (answer: SaveAnswer): Response =>
  Response.json(answer, { status: answer.saved === null ? 409 : 200 });

/**
 * The kinds of picture a logo can be, by their first bytes. None of them can carry a program, as a
 * drawing in SVG can, and what a file calls itself counts for nothing.
 */
function pictureType(body: Uint8Array): string | null {
  const reads = (words: string, at = 0): boolean =>
    [...words].every((letter, index) => body[at + index] === letter.charCodeAt(0));
  if (reads('\x89PNG\r\n\x1a\n')) return 'image/png';
  if (reads('\xff\xd8\xff')) return 'image/jpeg';
  return reads('RIFF') && reads('WEBP', 8) ? 'image/webp' : null;
}

/** A piece of a kept file, as its name says it: the file, where it begins, how long it is, its ground. */
interface Piece {
  sha: string;
  from: number;
  length: number;
}
/** What is said of the logo beside a name: a picture, none (null), or nothing any more. */
interface PickSaid {
  record: string;
  picture: string | null | undefined;
}
const PIECE = /^([0-9a-f]{64})\.(\d{1,8})\.([1-9]\d{0,7})\.[dl]$/;
const RECORD = /^(?:sponsor|company):[\p{Ll}\p{Lo}\p{Lm}\p{M}\p{Nd}]{1,300}$/u;

function pieceOf(name: unknown): Piece {
  const [, sha, from, length] = (typeof name === 'string' ? PIECE.exec(name) : null) ?? [];
  if (sha === undefined) throw new ShelfError(422, 'That names no piece of a kept file.');
  return { sha, from: Number(from), length: Number(length) };
}
function pickOf(said: unknown): PickSaid {
  const { record, picture } = (said ?? {}) as Record<string, unknown>;
  if (typeof record !== 'string' || !RECORD.test(record))
    throw new ShelfError(422, 'Name the sponsor or the company that the logo stands beside.');
  if (picture !== null && picture !== undefined && pieceOf(picture).length > LOGO_LIMIT)
    throw new ShelfError(
      422,
      'The picture is larger than the private store takes for a logo (1 MB).',
    );
  return { record, picture: picture as string | null | undefined };
}
/** What a request says in JSON: an object, or a refusal. */
async function saidIn(request: Request): Promise<Record<string, unknown>> {
  const body = await bodyWithin(request, MB, 'That is more than the private store takes at once.');
  try {
    const said: unknown = JSON.parse(new TextDecoder().decode(body));
    if (typeof said === 'object' && said !== null) return said as Record<string, unknown>;
  } catch {
    // Said below, like everything that is no object.
  }
  throw new ShelfError(422, 'The request could not be read.');
}
/** A list of a request with something in it, and no longer than one request may be. */
function listIn(said: unknown): unknown[] {
  if (!Array.isArray(said) || said.length === 0 || said.length > PIECES_AT_ONCE)
    throw new ShelfError(422, 'The request could not be read.');
  return said;
}

/** Answers what is asked of the logos of sponsors and companies (decision 0044). */
async function serveLogos(
  asked: string,
  request: Request,
  shelf: BookShelf,
  person: () => { seat: ShelfSeat; now: number },
): Promise<Response | null> {
  if (asked === 'GET /logos') return Response.json(shelf.logos());
  if (asked === 'POST /logos/pieces') {
    const pieces = listIn((await saidIn(request)).pieces).map(pieceOf);
    const body = shelf.pieces(pieces) as Uint8Array<ArrayBuffer>;
    return new Response(body, { headers: { 'content-type': 'application/octet-stream' } });
  }
  if (asked !== 'POST /logos/library' && asked !== 'POST /logos/picks') return null;
  mayChange(person().seat);
  const said = await saidIn(request);
  if (asked === 'POST /logos/picks')
    shelf.putPicks({ picks: listIn(said.picks).map(pickOf), ...person() });
  else if (typeof said.sha === 'string' && SHA.test(said.sha))
    shelf.putLibrary({ sha: said.sha, ...person() });
  else throw new ShelfError(422, 'Name the file that the logos come from.');
  return Response.json(shelf.logos());
}

const mayChange = (seat: ShelfSeat): void => {
  if (seat.role === 'reader') throw new ShelfError(403, 'Your access is to read only.');
};

/**
 * Answers one request about the book, a file or the logos. `who` checks the sign-in and names the
 * person, or throws. It is asked again when a body has arrived: what took its time is kept only for
 * someone who is still signed in by then.
 */
export async function serveShelf(
  request: Request,
  shelf: BookShelf,
  who: () => { seat: ShelfSeat; now: number },
): Promise<Response> {
  const url = new URL(request.url);
  const asked = `${request.method} ${url.pathname}`;
  /** A browser holds one sign-in for all its tabs: it can be another person's than the page's. */
  const person = (): ReturnType<typeof who> => {
    const page = request.headers.get(SEAT_HEADER);
    const found = who();
    if (page !== null && page !== found.seat.id)
      throw new ShelfError(401, 'Someone else is signed in from this browser now.');
    return found;
  };
  try {
    const { seat } = person();
    if (asked === 'GET /state')
      return Response.json({
        seat: { id: seat.id, name: seat.name, role: seat.role },
        organization: seat.organization,
        remaining: seat.remaining,
        book: shelf.newest(),
        logo: shelf.logo(),
        logos: shelf.logosChanged(),
      });
    const logos = await serveLogos(asked, request, shelf, person);
    if (logos !== null) return logos;
    if (asked === 'GET /logo') {
      const picture = shelf.logoPicture();
      return picture === null
        ? Response.json({ error: 'There is no logo.' }, { status: 404 })
        : new Response(picture.body, { headers: { 'content-type': picture.type } });
    }
    if (asked === 'POST /logo' || asked === 'POST /logo/remove') {
      if (seat.role !== 'owner') throw new ShelfError(403, 'Only the owner can change the logo.');
      if (asked === 'POST /logo/remove') shelf.removeLogo();
      else {
        const body = await bodyWithin(
          request,
          LOGO_LIMIT,
          'The picture is larger than the private store takes for a logo (1 MB).',
        );
        const type = pictureType(body);
        if (type === null)
          throw new ShelfError(
            422,
            'This is not a picture the portal can show. Use a PNG, JPEG or WebP file.',
          );
        shelf.putLogo({ sha: await sha256(body), type, body, ...person() });
      }
      return Response.json({ logo: shelf.logo() });
    }
    if (asked === 'GET /book') {
      const named = url.searchParams.get('version');
      if (named !== null) mayChange(seat);
      const found = shelf.book(named === null ? undefined : whole(named, 'version'));
      if (found === null)
        return named === null
          ? new Response(null, { status: 204 })
          : Response.json({ error: 'That version is no longer kept.' }, { status: 404 });
      return bytesAnswer(found.body, {
        [BOOK_HEADER]: encodeURIComponent(JSON.stringify(found.book)),
      });
    }
    if (asked === 'POST /book') {
      mayChange(seat);
      const base = whole(request.headers.get(BASE_HEADER), 'version it was made from');
      const note = decodeURIComponent(request.headers.get(NOTE_HEADER) ?? '').slice(0, 200);
      const body = await bodyWithin(
        request,
        BOOK_LIMIT,
        'The book is larger than the private store takes (40 MB). Nothing was saved.',
      );
      const sha = await sha256(body);
      return saveAnswer(shelf.save({ base, body, sha, note, ...person() }));
    }
    if (asked === 'GET /versions') {
      mayChange(seat);
      return Response.json({
        versions: shelf.versions(),
        used: shelf.used(),
        room: { books: BOOKS_BUDGET, files: FILES_BUDGET },
      });
    }
    if (asked === 'POST /restore') {
      if (seat.role !== 'owner')
        throw new ShelfError(403, 'Only the owner can go back to an earlier version.');
      return saveAnswer(
        shelf.restore({
          version: whole(url.searchParams.get('version'), 'version to go back to'),
          base: whole(request.headers.get(BASE_HEADER), 'version it was made from'),
          ...person(),
        }),
      );
    }
    const sha = url.pathname.startsWith('/files/') ? url.pathname.slice('/files/'.length) : null;
    if (sha !== null && SHA.test(sha)) {
      if (request.method === 'GET') {
        const body = shelf.file(sha);
        return body === null
          ? Response.json({ error: 'The file is not in the private store.' }, { status: 404 })
          : bytesAnswer(body);
      }
      if (request.method === 'PUT') {
        mayChange(seat);
        const body = await bodyWithin(
          request,
          FILE_LIMIT,
          'The file is larger than the private store takes (25 MB).',
        );
        if ((await sha256(body)) !== sha)
          throw new ShelfError(422, 'The file did not arrive whole. Try again.');
        shelf.putFile({ sha, body, ...person() });
        return Response.json({ sha, bytes: body.length });
      }
    }
    return Response.json({ error: 'There is nothing at this address.' }, { status: 404 });
  } catch (error) {
    if (error instanceof ShelfError)
      return Response.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
