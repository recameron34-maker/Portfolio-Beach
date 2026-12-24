import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  BASE_HEADER,
  BOOKS_BUDGET,
  BOOK_HEADER,
  BOOK_LIMIT,
  BookShelf,
  FILES_BUDGET,
  KEEP_ALWAYS,
  KEEP_LAST,
  KEEP_LINES,
  LOGO_LIMIT,
  NOTE_HEADER,
  SHELF_ORIGIN,
  serveShelf,
  versionsToKeep,
} from './book-shelf.js';
import type { SaveAnswer, SavedBook, SeatRole, ShelfSeat, ShelfStorage } from './book-shelf.js';

const NOW = Date.UTC(2026, 11, 22, 12);
const DAY = 86_400_000;

/**
 * The store's own SQL over Node's SQLite; a refused transaction leaves nothing behind. The store
 * takes and gives a blob as an ArrayBuffer, Node takes a view of one.
 */
function storage(): ShelfStorage {
  const db = new DatabaseSync(':memory:');
  return {
    sql: {
      exec(query, ...values) {
        if (values.length === 0 && query.includes(';')) {
          db.exec(query);
          return { toArray: () => [] };
        }
        const bound = values.map((value) =>
          value instanceof ArrayBuffer ? new Uint8Array(value) : (value as string | number),
        );
        const rows = db.prepare(query).all(...bound);
        return { toArray: () => rows.map((row) => ({ ...row })) };
      },
    },
    transactionSync(work) {
      db.exec('BEGIN');
      try {
        const result = work();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
}
const seat = (role: SeatRole = 'editor', name = 'Alex Example', id = name): ShelfSeat => ({
  id,
  name,
  role,
  organization: 'Example Capital',
  remaining: 1000,
});
const book = (words: string): Uint8Array => new Uint8Array(gzipSync(words));
const shaOf = (body: Uint8Array): string => createHash('sha256').update(body).digest('hex');
/** The bytes of a version as the shelf gives them out; the newest when none is named. */
const bytesOf = async (shelf: BookShelf, version?: number): Promise<Uint8Array> =>
  new Uint8Array(
    await new Response(
      shelf.book(version)?.body as ReadableStream<Uint8Array<ArrayBuffer>>,
    ).arrayBuffer(),
  );

function asker(
  shelf: BookShelf,
): (
  who: ShelfSeat,
  method: string,
  path: string,
  init?: { body?: Uint8Array; headers?: Record<string, string>; now?: number },
) => Promise<Response> {
  return (who, method, path, init = {}) =>
    serveShelf(
      new Request(SHELF_ORIGIN + path, {
        method,
        headers: init.headers ?? {},
        ...(init.body === undefined ? {} : { body: init.body as Uint8Array<ArrayBuffer> }),
      }),
      shelf,
      () => ({ seat: who, now: init.now ?? NOW }),
    );
}
const save = (
  ask: ReturnType<typeof asker>,
  who: ShelfSeat,
  base: number,
  words: string,
): Promise<Response> =>
  ask(who, 'POST', '/book', {
    body: book(words),
    headers: { [BASE_HEADER]: String(base), [NOTE_HEADER]: encodeURIComponent('Société, 3 rows') },
  });

describe('the shelf of the private store', () => {
  it('starts empty, and gives back each version byte for byte', async () => {
    const shelf = new BookShelf(storage());
    const ask = asker(shelf);
    expect((await ask(seat(), 'GET', '/book')).status).toBe(204);
    expect(await (await ask(seat(), 'GET', '/state')).json()).toMatchObject({
      seat: { name: 'Alex Example', role: 'editor' },
      organization: 'Example Capital',
      book: null,
    });
    // Larger than two parts, and nothing compression would make small.
    const large = new Uint8Array(gzipSync(randomBytes(2_400_000)));
    const first = await ask(seat(), 'POST', '/book', {
      body: large,
      headers: { [BASE_HEADER]: '0' },
    });
    expect(await first.json()).toMatchObject({
      saved: { version: 1, base: 0, bytes: large.length },
    });
    expect((await save(ask, seat(), 1, 'second')).status).toBe(200);
    const newest = await ask(seat('reader'), 'GET', '/book');
    expect(JSON.parse(decodeURIComponent(newest.headers.get(BOOK_HEADER) ?? ''))).toMatchObject({
      version: 2,
      by: 'Alex Example',
      note: 'Société, 3 rows',
    });
    expect(new Uint8Array(await newest.arrayBuffer())).toEqual(book('second'));
    const earlier = await ask(seat(), 'GET', '/book?version=1');
    expect(shaOf(new Uint8Array(await earlier.arrayBuffer()))).toBe(shaOf(large));
    const { versions } = (await (await ask(seat(), 'GET', '/versions')).json()) as {
      versions: SavedBook[];
    };
    expect(versions.map((v) => [v.version, v.by, v.note])).toEqual([
      [2, 'Alex Example', 'Société, 3 rows'],
      [1, 'Alex Example', ''],
    ]);
  });

  it('reads a large book from the store part by part, and breaks off when a part is gone', async () => {
    const port = storage();
    let read = 0;
    const shelf = new BookShelf({
      ...port,
      sql: {
        exec(query, ...values) {
          const rows = port.sql.exec(query, ...values).toArray();
          for (const { body } of rows) read += body instanceof Uint8Array ? body.length : 0;
          return { toArray: () => rows };
        },
      },
    });
    const ask = asker(shelf);
    const MB = 1024 * 1024;
    const large = new Uint8Array(gzipSync(randomBytes(6 * MB)));
    await ask(seat(), 'POST', '/book', { body: large, headers: { [BASE_HEADER]: '0' } });
    const reader = (await ask(seat('reader'), 'GET', '/book')).body!.getReader();
    await reader.read();
    // The object that holds the store has 128 MB for everyone at once, so what is not sent yet
    // stays in the database.
    expect(read).toBeLessThanOrEqual(3 * MB);
    // Never a short book that looks whole.
    port.sql.exec('DELETE FROM book_parts WHERE part=?', 5);
    await expect(
      (async () => {
        while (!(await reader.read()).done);
      })(),
    ).rejects.toThrow('did not give the whole');
  });

  it('takes a body that comes without its length, and no more of it than the limit', async () => {
    const shelf = new BookShelf(storage());
    const pieces = (count: number): ReadableStream<Uint8Array> => {
      let sent = 0;
      return new ReadableStream({
        pull(controller) {
          sent += 1;
          controller.enqueue(sent === 1 ? book('first piece') : new Uint8Array(700_000).fill(sent));
          if (sent === count) controller.close();
        },
      });
    };
    const send = (count: number, base: string): Promise<Response> =>
      serveShelf(
        new Request(`${SHELF_ORIGIN}/book`, {
          method: 'POST',
          headers: { [BASE_HEADER]: base },
          body: pieces(count),
          duplex: 'half',
        } as RequestInit),
        shelf,
        () => ({ seat: seat(), now: NOW }),
      );
    expect((await send(8, '0')).status).toBe(200);
    const whole = new Uint8Array(await new Response(pieces(8)).arrayBuffer());
    const kept = await asker(shelf)(seat(), 'GET', '/book');
    expect(shaOf(new Uint8Array(await kept.arrayBuffer()))).toBe(shaOf(whole));
    expect((await send(80, '1')).status).toBe(413);
    expect(shelf.newest()).toMatchObject({ version: 1 });
  });

  it('refuses a save made from an older version and names the newest, keeping nothing', async () => {
    const shelf = new BookShelf(storage());
    const ask = asker(shelf);
    await save(ask, seat('editor', 'Alex Example'), 0, 'one');
    await save(ask, seat('reviewer', 'Robin Sample'), 1, 'two');
    const late = await save(ask, seat('editor', 'Alex Example'), 1, 'also from one');
    expect(late.status).toBe(409);
    expect(await late.json()).toMatchObject({
      saved: null,
      newest: { version: 2, by: 'Robin Sample' },
    });
    expect(shelf.versions()).toHaveLength(2);
  });

  it('keeps a save once when its answer was lost and it is sent again', async () => {
    const shelf = new BookShelf(storage());
    const ask = asker(shelf);
    await save(ask, seat(), 0, 'one');
    const again = await save(ask, seat(), 0, 'one');
    expect(again.status).toBe(200);
    expect(await again.json()).toMatchObject({ saved: { version: 1 } });
    expect(shelf.versions()).toHaveLength(1);
    // The same bytes from someone else are someone else's save.
    expect((await save(ask, seat('editor', 'Robin Sample'), 0, 'one')).status).toBe(409);
    // Someone saved on top of it before it was sent again: it is still kept, and theirs is newest.
    await save(ask, seat('editor', 'Robin Sample'), 1, 'two');
    const later = await save(ask, seat(), 0, 'one');
    expect(later.status).toBe(200);
    expect(await later.json()).toMatchObject({ saved: { version: 1 }, newest: { version: 2 } });
    expect(shelf.versions()).toHaveLength(2);
  });

  it('knows a save sent again even when its version is no longer kept', async () => {
    // The computer went to sleep before the answer came, and the team worked on all afternoon.
    // Told that nothing was kept, the page would put the same changes on top a second time.
    const shelf = new BookShelf(storage());
    const ask = asker(shelf);
    await save(ask, seat(), 0, 'one');
    await save(ask, seat(), 1, 'the answer to this one was lost');
    for (let base = 2; base < KEEP_LAST + 5; base += 1)
      await save(ask, seat('editor', 'Robin Sample'), base, `later ${String(base)}`);
    expect(shelf.book(2)).toBeNull();
    const again = await save(ask, seat(), 1, 'the answer to this one was lost');
    expect(again.status).toBe(200);
    expect(await again.json()).toMatchObject({
      saved: { version: 2, base: 1, by: 'Alex Example' },
      newest: { version: KEEP_LAST + 5 },
    });
    // Only that save: another one from the same version was never kept.
    expect((await save(ask, seat(), 1, 'something else')).status).toBe(409);
    expect(
      (await save(ask, seat('editor', 'Kim Sample'), 1, 'the answer to this one was lost')).status,
    ).toBe(409);
    expect(shelf.versions()).toHaveLength(KEEP_LAST);
  });

  it('keeps nothing of a save or a file when writing it fails half way', async () => {
    const kept = storage();
    /** How many more parts there is room for. */
    let room = 1;
    const full = new BookShelf({
      ...kept,
      sql: {
        exec(query, ...values) {
          if (/^INSERT INTO (?:book|file)_parts/.test(query) && (room -= 1) < 0)
            throw new Error('database or disk is full: SQLITE_FULL');
          return kept.sql.exec(query, ...values);
        },
      },
    });
    const ask = asker(full);
    const large = new Uint8Array(gzipSync(randomBytes(2_100_000)));
    const send = (path: string, method: string): Promise<Response> =>
      ask(seat(), method, path, { body: large, headers: { [BASE_HEADER]: '1' } });
    await save(ask, seat(), 0, 'one');
    room = 2;
    await expect(send('/book', 'POST')).rejects.toThrow('SQLITE_FULL');
    room = 2;
    await expect(send(`/files/${shaOf(large)}`, 'PUT')).rejects.toThrow('SQLITE_FULL');
    for (const table of ['books', 'book_parts', 'files', 'file_parts'])
      expect(kept.sql.exec(`SELECT * FROM ${table}`).toArray()).toHaveLength(
        table.startsWith('book') ? 1 : 0,
      );
    // With room again the same save and the same file go in.
    room = 100;
    expect((await send('/book', 'POST')).status).toBe(200);
    expect((await send(`/files/${shaOf(large)}`, 'PUT')).status).toBe(200);
    expect(full.used()).toEqual({ books: book('one').length + large.length, files: large.length });
  });

  it('refuses what is not a book, an empty one and one over the limit, and keeps what was there', async () => {
    const shelf = new BookShelf(storage());
    const ask = asker(shelf);
    await save(ask, seat(), 0, 'one');
    const send = (body: Uint8Array, headers: Record<string, string> = {}): Promise<Response> =>
      ask(seat(), 'POST', '/book', { body, headers: { [BASE_HEADER]: '1', ...headers } });
    expect((await send(new TextEncoder().encode('{"rows":[]}'))).status).toBe(422);
    expect((await send(new Uint8Array())).status).toBe(422);
    expect((await send(new Uint8Array(BOOK_LIMIT + 1))).status).toBe(413);
    expect((await ask(seat(), 'POST', '/book', { body: book('no base') })).status).toBe(400);
    expect(shelf.newest()).toMatchObject({ version: 1 });
  });

  it('goes back to an earlier version as a new one, for the owner only', async () => {
    const shelf = new BookShelf(storage());
    const ask = asker(shelf);
    const owner = seat('owner', 'Sam Owner');
    await save(ask, owner, 0, 'one');
    await save(ask, owner, 1, 'two');
    const back = (who: ShelfSeat, version: string, base: string): Promise<Response> =>
      ask(who, 'POST', `/restore?version=${version}`, { headers: { [BASE_HEADER]: base } });
    expect((await back(seat('editor'), '1', '2')).status).toBe(403);
    expect((await back(owner, '1', '1')).status).toBe(409);
    expect((await back(owner, '9', '2')).status).toBe(404);
    expect(await (await back(owner, '1', '2')).json()).toMatchObject({
      saved: { version: 3, note: 'Went back to version 1' },
    });
    expect(await bytesOf(shelf)).toEqual(book('one'));
    expect(await bytesOf(shelf, 2)).toEqual(book('two'));
  });

  it('knows a going back that is sent again, also when the version itself is no longer kept', async () => {
    const shelf = new BookShelf(storage());
    const ask = asker(shelf);
    const owner = seat('owner', 'Sam Owner');
    for (let base = 0; base < KEEP_LAST; base += 1)
      await save(ask, owner, base, `save ${String(base + 1)}`);
    const back = (version: number): Promise<Response> =>
      ask(owner, 'POST', `/restore?version=${String(version)}`, {
        headers: { [BASE_HEADER]: String(KEEP_LAST) },
      });
    // Going back to the oldest of fifty makes a fifty-first, and that one goes.
    expect((await back(1)).status).toBe(200);
    expect(shelf.book(1)).toBeNull();
    const again = await back(1);
    expect(again.status).toBe(200);
    expect(await again.json()).toMatchObject({
      saved: { version: KEEP_LAST + 1, note: 'Went back to version 1' },
    });
    expect((await back(2)).status).toBe(409);
    expect(shelf.newest()?.version).toBe(KEEP_LAST + 1);
  });

  it('lets a reader read the newest book and nothing else', async () => {
    const shelf = new BookShelf(storage());
    const ask = asker(shelf);
    await save(ask, seat(), 0, 'one');
    const reader = seat('reader', 'Kim Reader');
    expect((await ask(reader, 'GET', '/book')).status).toBe(200);
    expect((await save(ask, reader, 1, 'two')).status).toBe(403);
    expect((await ask(reader, 'GET', '/versions')).status).toBe(403);
    expect((await ask(reader, 'GET', '/book?version=1')).status).toBe(403);
    const pdf = new TextEncoder().encode('%PDF-1.7 made up');
    expect((await ask(reader, 'PUT', `/files/${shaOf(pdf)}`, { body: pdf })).status).toBe(403);
  });

  it('keeps a file once under its own hash and refuses one that did not arrive whole', async () => {
    const shelf = new BookShelf(storage());
    const ask = asker(shelf);
    const pdf = new Uint8Array(randomBytes(1_500_000));
    const address = `/files/${shaOf(pdf)}`;
    expect((await ask(seat(), 'GET', address)).status).toBe(404);
    expect((await ask(seat(), 'PUT', address, { body: pdf })).status).toBe(200);
    expect((await ask(seat(), 'PUT', address, { body: pdf })).status).toBe(200);
    expect(shelf.used()).toEqual({ books: 0, files: pdf.length });
    const read = await ask(seat('reader'), 'GET', address);
    expect(shaOf(new Uint8Array(await read.arrayBuffer()))).toBe(shaOf(pdf));
    expect((await ask(seat(), 'PUT', address, { body: pdf.slice(1) })).status).toBe(422);
    expect((await ask(seat(), 'PUT', '/files/..%2fbook', { body: pdf })).status).toBe(404);
    expect((await ask(seat(), 'DELETE', address)).status).toBe(404);
  });

  it('takes no more files than there is room for, and says what can be done without one', async () => {
    const kept = storage();
    const shelf = new BookShelf(kept);
    const ask = asker(shelf);
    kept.sql.exec(
      "INSERT INTO files VALUES('of many papers',?,?,'Alex Example','Alex Example')",
      FILES_BUDGET - 10,
      NOW,
    );
    const put = (words: string): Promise<Response> => {
      const body = new TextEncoder().encode(words);
      return ask(seat(), 'PUT', `/files/${shaOf(body)}`, { body });
    };
    const refused = await put('eleven byte');
    expect(refused.status).toBe(507);
    // A paper that is not kept is not read into the book either: its figures have another way in.
    expect(((await refused.json()) as { error: string }).error).toMatch(
      /no room for this file.*by hand or from a workbook/,
    );
    expect(shelf.used().files).toBe(FILES_BUDGET - 10);
    expect((await put('ten bytes.')).status).toBe(200);
    // One that is there takes no room a second time; the book is kept beside the files as before.
    expect((await put('ten bytes.')).status).toBe(200);
    expect((await put('x')).status).toBe(507);
    expect((await save(ask, seat(), 0, 'one')).status).toBe(200);
  });
});

/** A made-up picture of one point, and the first bytes of the two other kinds a logo can be. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 1, 2, 3]);
const WEBP = Buffer.from('RIFF\x04\x00\x00\x00WEBPVP8L', 'latin1');

describe("the firm's own logo", () => {
  const logoOf = async (ask: ReturnType<typeof asker>): Promise<unknown> =>
    ((await (await ask(seat('reader'), 'GET', '/state')).json()) as { logo: unknown }).logo;

  it('is there for everyone signed in once the owner gave it, and the next one takes its place', async () => {
    const ask = asker(new BookShelf(storage()));
    expect(await logoOf(ask)).toBeNull();
    expect((await ask(seat('owner'), 'GET', '/logo')).status).toBe(404);
    const given = { sha: shaOf(PNG), at: NOW, by: 'Alex Example', bytes: PNG.length };
    const first = await ask(seat('owner'), 'POST', '/logo', { body: PNG });
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ logo: given });
    expect(await logoOf(ask)).toEqual(given);
    const seen = await ask(seat('reader', 'Kim Reader'), 'GET', '/logo');
    expect(seen.headers.get('content-type')).toBe('image/png');
    expect(new Uint8Array(await seen.arrayBuffer())).toEqual(new Uint8Array(PNG));

    // What it is said to be counts for nothing: its first bytes say what it is.
    const claimed = { 'content-type': 'image/png' };
    for (const [body, type] of [
      [JPEG, 'image/jpeg'],
      [WEBP, 'image/webp'],
    ] as const) {
      expect((await ask(seat('owner'), 'POST', '/logo', { body, headers: claimed })).status).toBe(
        200,
      );
      const next = await ask(seat('reader'), 'GET', '/logo');
      expect(next.headers.get('content-type')).toBe(type);
      expect(new Uint8Array(await next.arrayBuffer())).toEqual(new Uint8Array(body));
    }
  });

  it('is changed and taken away by the owner alone', async () => {
    const ask = asker(new BookShelf(storage()));
    await ask(seat('owner'), 'POST', '/logo', { body: PNG });
    for (const role of ['reader', 'reviewer', 'editor'] as const)
      for (const path of ['/logo', '/logo/remove']) {
        const refused = await ask(seat(role), 'POST', path, { body: JPEG });
        expect(refused.status, `${role} ${path}`).toBe(403);
        expect(await refused.json()).toEqual({ error: 'Only the owner can change the logo.' });
      }
    expect(await logoOf(ask)).toMatchObject({ sha: shaOf(PNG) });
    const gone = await ask(seat('owner'), 'POST', '/logo/remove');
    expect(await gone.json()).toEqual({ logo: null });
    expect(await logoOf(ask)).toBeNull();
    expect((await ask(seat('owner'), 'GET', '/logo')).status).toBe(404);
  });

  it('is a picture and nothing that can carry a program, and no larger than a logo has to be', async () => {
    const ask = asker(new BookShelf(storage()));
    await ask(seat('owner'), 'POST', '/logo', { body: PNG });
    for (const words of [
      '<svg xmlns="http://www.w3.org/2000/svg"><script>x()</script></svg>',
      '<!doctype html><p>words</p>',
      '%PDF-1.7',
      'GIF89a',
      'RIFF....WAVE',
      '',
    ]) {
      const refused = await ask(seat('owner'), 'POST', '/logo', { body: Buffer.from(words) });
      expect(refused.status, words).toBe(422);
      expect(await refused.json()).toEqual({
        error: 'This is not a picture the portal can show. Use a PNG, JPEG or WebP file.',
      });
    }
    const large = new Uint8Array(LOGO_LIMIT + 1);
    large.set(PNG);
    const refused = await ask(seat('owner'), 'POST', '/logo', { body: large });
    expect(refused.status).toBe(413);
    expect(((await refused.json()) as { error: string }).error).toMatch(/for a logo \(1 MB\)/);
    expect(await logoOf(ask)).toMatchObject({ sha: shaOf(PNG) });
    const fits = await ask(seat('owner'), 'POST', '/logo', { body: large.subarray(0, LOGO_LIMIT) });
    expect(fits.status).toBe(200);
  });

  it('is not kept for someone whose sign-in ended while it was on its way', async () => {
    const shelf = new BookShelf(storage());
    let asked = 0;
    const answer = await serveShelf(
      new Request(`${SHELF_ORIGIN}/logo`, { method: 'POST', body: PNG }),
      shelf,
      () => {
        asked += 1;
        if (asked > 1) throw new Error('Your session ended.');
        return { seat: seat('owner'), now: NOW };
      },
    ).catch((error: unknown) => error);
    expect(answer).toEqual(new Error('Your session ended.'));
    expect(shelf.logo()).toBeNull();
  });
});

describe('the versions kept', () => {
  const versions = (count: number, at: (index: number) => number, bytes = 1000): SavedBook[] =>
    Array.from({ length: count }, (_, index) => ({
      version: count - index,
      base: count - index - 1,
      at: at(index),
      by: 'Alex Example',
      note: '',
      bytes,
    }));

  it('keeps the last fifty, then the last of each day for ninety days', () => {
    // Four saves a day, six hours apart, for 120 days.
    const all = versions(480, (index) => NOW - index * (DAY / 4));
    const kept = versionsToKeep(all, NOW);
    for (const saved of all.slice(0, KEEP_LAST)) expect(kept.has(saved.version)).toBe(true);
    const later = all.slice(KEEP_LAST).filter((saved) => kept.has(saved.version));
    expect(new Set(later.map((s) => Math.floor(s.at / DAY))).size).toBe(later.length);
    expect(Math.max(...later.map((s) => NOW - s.at))).toBeLessThanOrEqual(90 * DAY);
    expect(kept.size).toBeGreaterThan(120);
    expect(kept.size).toBeLessThan(132);
  });

  it('keeps the last of each hour for a week, so that one busy afternoon hides no earlier day', () => {
    // A save every twenty seconds for two hours a day, over ten days: 50 of them are 17 minutes.
    const all = versions(3600, (i) => NOW - Math.floor(i / 360) * DAY - (i % 360) * 20_000);
    const kept = versionsToKeep(all, NOW);
    const hour = (saved: SavedBook): number => Math.floor(saved.at / 3_600_000);
    const lastOfHours = all.filter((s, i) => i === 0 || hour(all[i - 1]!) !== hour(s));
    const thisWeek = lastOfHours.filter((saved) => NOW - saved.at <= 7 * DAY);
    expect(thisWeek.length).toBeGreaterThan(20);
    for (const saved of thisWeek) expect(kept.has(saved.version)).toBe(true);
    const older = all.filter((saved) => kept.has(saved.version) && NOW - saved.at > 7 * DAY);
    // Of the two days before that, one version each.
    expect(older).toHaveLength(2);
    expect(kept.size).toBeLessThan(KEEP_LAST + thisWeek.length + older.length);
  });

  it('keeps fewer when they are large, and never fewer than the last ten', () => {
    const large = versions(60, (index) => NOW - index * 60_000, BOOKS_BUDGET / 20);
    expect(versionsToKeep(large, NOW).size).toBe(20);
    const huge = versions(60, (index) => NOW - index * 60_000, BOOKS_BUDGET);
    expect([...versionsToKeep(huge, NOW)]).toEqual(
      huge.slice(0, KEEP_ALWAYS).map((saved) => saved.version),
    );
  });

  it('keeps the last of each day before the earlier saves of today when the books are large', () => {
    // Twenty saves a day for forty days, each a sixtieth of the room there is.
    const all = versions(800, (index) => NOW - index * (DAY / 20), BOOKS_BUDGET / 60);
    const kept = all.filter((saved) => versionsToKeep(all, NOW).has(saved.version));
    expect(kept.slice(0, KEEP_ALWAYS)).toEqual(all.slice(0, KEEP_ALWAYS));
    expect(new Set(kept.map((saved) => Math.floor(saved.at / DAY))).size).toBe(41);
    expect(kept).toHaveLength(60);
  });

  it('gives earlier days half of the ten when hardly any fit', () => {
    const all = versions(100, (index) => NOW - index * (DAY / 20), BOOKS_BUDGET);
    const kept = all.filter((saved) => versionsToKeep(all, NOW).has(saved.version));
    expect(kept).toHaveLength(KEEP_ALWAYS);
    expect(kept.slice(0, 5)).toEqual(all.slice(0, 5));
    expect(new Set(kept.slice(5).map((saved) => Math.floor(saved.at / DAY))).size).toBe(5);
  });

  it('leaves room in the store whatever the team saves, and costs nothing more', () => {
    // One store holds 10 GB on the host's paid plan, and past that every write fails, a sign-in
    // included. The first 5 GB are in the price of the plan. One version more than are kept is
    // there while it is saved; the team book beside it has two copies of 8 MB.
    const most = Math.max(BOOKS_BUDGET, KEEP_ALWAYS * BOOK_LIMIT) + BOOK_LIMIT + FILES_BUDGET;
    expect(most + 2 * 8 * 1024 * 1024).toBeLessThan(4.85e9);
  });

  it('has room for the papers of a team over some years', () => {
    // Fifty funds and companies, each with four reports of 5 MB and eight notices of 0.5 MB a year.
    const year = 50 * (4 * 5 + 8 * 0.5) * 1024 * 1024;
    expect(FILES_BUDGET / year).toBeGreaterThan(3);
  });

  it('remembers the versions that went by number, and no more than it says', () => {
    const kept = storage();
    const shelf = new BookShelf(kept);
    const newest = KEEP_LINES + 100;
    kept.sql.exec(
      "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<?) INSERT INTO thinned_books SELECT i,i-1,?,'Alex Example','Alex Example','',9,'sha of '||i FROM n",
      newest - 1,
      NOW,
    );
    kept.sql.exec(
      "INSERT INTO books VALUES(?,?,?,'Alex Example','Alex Example','',9,'')",
      newest,
      newest - 1,
      NOW,
    );
    const again = (version: number): SaveAnswer =>
      shelf.save({
        base: version - 1,
        body: book('the same'),
        sha: `sha of ${String(version)}`,
        note: '',
        seat: seat(),
        now: NOW,
      });
    expect(again(1).saved?.version).toBe(1);
    expect(again(newest + 1).saved?.version).toBe(newest + 1);
    expect(again(102).saved?.version).toBe(102);
    expect(again(101).saved).toBeNull();
  });

  it('reads no more for a save or a file when there have been thousands before it', async () => {
    // The host counts every row that is read. On its free plan the store answers nobody any more
    // that day after five million: some hundred saves a day that each go through all earlier ones.
    const kept = storage();
    const throughAll: string[] = [];
    const shelf = new BookShelf({
      ...kept,
      sql: {
        exec(query, ...values) {
          if (/^(?:SELECT|INSERT|DELETE)/.test(query))
            for (const { detail } of kept.sql
              .exec(`EXPLAIN QUERY PLAN ${query}`, ...values)
              .toArray())
              if (/^SCAN (?!books\b)/.test(String(detail))) throughAll.push(query);
          return kept.sql.exec(query, ...values);
        },
      },
    });
    const ask = asker(shelf);
    const owner = seat('owner', 'Sam Owner');
    for (let base = 0; base < KEEP_LAST + 5; base += 1)
      await save(ask, owner, base, `save ${String(base)}`);
    await save(ask, owner, 1, 'save 1');
    await ask(owner, 'POST', `/restore?version=${String(KEEP_LAST)}`, {
      headers: { [BASE_HEADER]: String(KEEP_LAST + 5) },
    });
    for (let file = 0; file < 20; file += 1) {
      const body = new Uint8Array(randomBytes(100));
      const put = await ask(owner, 'PUT', `/files/${shaOf(body)}`, { body });
      expect(put.status).toBe(200);
    }
    // The files are added up once, not again for each file that comes.
    expect(throughAll).toEqual(['SELECT coalesce(sum(bytes),0) AS total FROM files']);
  });

  it('removes the others from the store, body and all', async () => {
    const port = storage();
    const shelf = new BookShelf(port);
    for (let n = 0; n < KEEP_LAST + 5; n += 1)
      shelf.save({
        base: n,
        body: book(`version ${String(n + 1)}`),
        sha: String(n),
        note: '',
        seat: seat(),
        now: NOW + n,
      });
    expect(shelf.versions()).toHaveLength(KEEP_LAST);
    expect(shelf.book(5)).toBeNull();
    expect(port.sql.exec('SELECT count(DISTINCT version) AS n FROM book_parts').toArray()).toEqual([
      { n: KEEP_LAST },
    ]);
    expect(await bytesOf(shelf)).toEqual(book(`version ${String(KEEP_LAST + 5)}`));
  });
});

describe('the logos of sponsors and companies', () => {
  /** A name as the page compares it, with what it is the name of. */
  const SPONSOR = 'sponsor:harborlightpartners';
  const COMPANY = 'company:société2';
  /** A library of two pictures: the second lies across the end of the first part of 1 MB. */
  const library = new Uint8Array(1024 * 1024 + 500);
  library.set(PNG, 100);
  library.set(PNG, 1024 * 1024 - 10);
  const sha = shaOf(library);
  const first = `${sha}.100.${String(PNG.length)}.l`;
  const second = `${sha}.${String(1024 * 1024 - 10)}.${String(PNG.length)}.d`;
  type Ask = ReturnType<typeof asker>;
  const tell = (ask: Ask, who: ShelfSeat, path: string, said: unknown): Promise<Response> =>
    ask(who, 'POST', path, { body: Buffer.from(JSON.stringify(said)) });
  const told = async (ask: Ask): Promise<unknown> =>
    (await ask(seat('reader'), 'GET', '/logos')).json();
  /** A store with the library in it. */
  async function withLibrary(): Promise<Ask> {
    const ask = asker(new BookShelf(storage()));
    expect((await ask(seat(), 'PUT', `/files/${sha}`, { body: library })).status).toBe(200);
    expect((await tell(ask, seat(), '/logos/library', { sha })).status).toBe(200);
    return ask;
  }

  it('come from one kept file, which everyone who may change the book can name', async () => {
    const ask = asker(new BookShelf(storage()));
    expect(await told(ask)).toEqual({ library: null, picks: [], changed: 0 });
    const missing = await tell(ask, seat(), '/logos/library', { sha });
    expect(missing.status).toBe(422);
    expect(await missing.json()).toEqual({ error: 'That file is not in the private store.' });
    await ask(seat(), 'PUT', `/files/${sha}`, { body: library });
    expect((await tell(ask, seat('reader'), '/logos/library', { sha })).status).toBe(403);
    const given = await tell(ask, seat(), '/logos/library', { sha });
    const now = {
      library: { sha, bytes: library.length, at: NOW, by: 'Alex Example' },
      picks: [],
      changed: 1,
    };
    expect(await given.json()).toEqual(now);
    expect(await told(ask)).toEqual(now);
  });

  it('are read as pieces of kept files, many at once, in the order they are asked for', async () => {
    const ask = await withLibrary();
    const read = await tell(ask, seat('reader'), '/logos/pieces', { pieces: [second, first] });
    expect(read.status).toBe(200);
    const bytes = Buffer.from(await read.arrayBuffer());
    expect(bytes.equals(Buffer.concat([PNG, PNG]))).toBe(true);
    for (const pieces of [
      [`${sha}.${String(library.length - 1)}.2.l`],
      [`${'a'.repeat(64)}.0.1.l`],
    ]) {
      const refused = await tell(ask, seat(), '/logos/pieces', { pieces });
      expect(refused.status, String(pieces)).toBe(404);
    }
    for (const pieces of [[`${sha}.0.0.l`], ['../book'], [first, 5], 'all', []])
      expect((await tell(ask, seat(), '/logos/pieces', { pieces })).status).toBe(422);
    const all = `${sha}.0.${String(library.length)}.l`;
    const tooMuch = Array.from({ length: 8 }, () => all);
    expect((await tell(ask, seat(), '/logos/pieces', { pieces: tooMuch })).status).toBe(413);
  });

  it('keep what a person says of a name: this picture, none, or nothing any more', async () => {
    const ask = await withLibrary();
    const said = [
      { record: SPONSOR, picture: first },
      { record: COMPANY, picture: null },
    ];
    expect((await tell(ask, seat(), '/logos/picks', { picks: said })).status).toBe(200);
    const by = { at: NOW, by: 'Alex Example' };
    expect(await told(ask)).toMatchObject({
      picks: said.map((pick) => ({ ...pick, ...by })),
      changed: 2,
    });
    // The next one's word takes its place, and a name nothing is said of is matched again.
    const answer = await tell(ask, seat('reviewer', 'Kim Reviewer'), '/logos/picks', {
      picks: [{ record: SPONSOR }, { record: COMPANY, picture: second }],
    });
    expect(await answer.json()).toMatchObject({
      picks: [{ record: COMPANY, picture: second, at: NOW, by: 'Kim Reviewer' }],
      changed: 3,
    });
  });

  it('are taken only from who may change the book, and only as pieces of files that are kept', async () => {
    const ask = await withLibrary();
    const pick = (record: unknown, picture: unknown, who = seat()): Promise<Response> =>
      tell(ask, who, '/logos/picks', { picks: [{ record, picture }] });
    expect((await pick(SPONSOR, first, seat('reader'))).status).toBe(403);
    for (const [record, picture] of [
      ['harborlight', first],
      ['sponsor:Harborlight Partners', first],
      [`company:${'a'.repeat(301)}`, first],
      [5, first],
      [SPONSOR, `${'a'.repeat(64)}.0.10.l`],
      [SPONSOR, `${sha}.0.10`],
      [SPONSOR, `${sha}.0.${String(LOGO_LIMIT + 1)}.l`],
      [SPONSOR, 5],
    ])
      expect((await pick(record, picture)).status, String([record, picture])).toBe(422);
    const many = Array.from({ length: 2001 }, () => ({ record: SPONSOR, picture: first }));
    expect((await tell(ask, seat(), '/logos/picks', { picks: many })).status).toBe(422);
    expect((await ask(seat(), 'POST', '/logos/picks', { body: Buffer.from('{') })).status).toBe(
      422,
    );
    expect(await told(ask)).toMatchObject({ picks: [], changed: 1 });
  });

  it('are heard of by every open page with the state of the book', async () => {
    const ask = await withLibrary();
    const state = await (await ask(seat('reader'), 'GET', '/state')).json();
    expect(state).toMatchObject({ logos: 1 });
  });
});
