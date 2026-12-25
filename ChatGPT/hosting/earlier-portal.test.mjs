// What is already saved opens unchanged. fixtures/earlier-portal.json is a made-up team book as the
// code that was live on 2026-12-22 wrote it, table by table, with what that code answered about it,
// and fixtures/full-portal.json what it kept there for the full portal. Nothing here writes them
// again: a store that was written once has to be read by every version after it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { digest, office, pageOf } from './fixtures/office.mjs';
import { keys, readSchedule, suggest, workbookRows } from './portfolio/book.mjs';
import { unseal } from './portfolio/device.mjs';
import { catalog, checkTables, countTables } from './portal/tables.mjs';
import { KEEP_LAST } from '../../apps/site/src/private/book-shelf.ts';

const text = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const held = JSON.parse(text('fixtures/earlier-portal.json'));
const full = JSON.parse(text('fixtures/full-portal.json'));
const { signIn, answers, tables, device } = held;
/** The day after it was written: its members still have their thirty days. */
const nextDay = Date.parse(held.savedAt) + 19 * 3600000;
function open(t, change = {}) {
  t.mock.timers.enable({ apis: ['Date'], now: nextDay });
  const at = office({ held: { ...held, tables: { ...tables, ...change } } });
  t.after(at.close);
  return at;
}
const inPortal = (at, code) => at.signIn(code, { door: '/portal', seed: signIn.seed });
const get = async (at, what, cookie) => {
  const answer = await at.ask('GET', '/secret/team/' + what, { cookie });
  assert.equal(answer.status, 200, what);
  return answer.json();
};
/** An answer without what the clock makes of it. */
const lasting = ({ remaining, ...rest }) => {
  assert.ok(remaining > 0);
  return rest;
};
/** A stored value as the file has it. */
const plain = (value) =>
  value instanceof Uint8Array ? { base64: Buffer.from(value).toString('base64') } : value;

test('the site opens the store it has: under another name, class or tag it would be an empty one', () => {
  const settings = text('../../wrangler.toml');
  assert.equal(
    settings.slice(settings.indexOf('[[durable_objects')),
    `[[durable_objects.bindings]]
name = "PE_TEAM"
class_name = "TeamBook"

[[migrations]]
tag = "pe-team-v1"
new_sqlite_classes = ["TeamBook"]
`,
  );
});

test('every table of the store keeps its name, its columns and its rows, and new ones only join them', (t) => {
  const at = open(t);
  const now = new Map(
    at.sqlite
      .prepare(
        "SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
      )
      .all()
      .map(({ name, sql }) => [name, sql]),
  );
  for (const [name, { sql, rows }] of Object.entries(tables)) {
    assert.equal(now.get(name), sql, name);
    const found = at.sqlite.prepare(`SELECT * FROM ${name} ORDER BY rowid`).all();
    assert.deepEqual(
      found.map((row) => Object.values(row).map(plain)),
      rows,
      name,
    );
  }
  assert.ok(now.size > Object.keys(tables).length);
});

test('every register is the one its rows were saved in, column by column', () => {
  assert.equal(
    digest(JSON.stringify(catalog)),
    held.catalog,
    'A saved row is a list without names: one column moved in portal/catalog.json moves what is saved under every column after it. Leave the file as it is.',
  );
});

test('the owner finds the book, its approved copy, the team and its history as they were left', async (t) => {
  const at = open(t);
  const { cookie } = await inPortal(at, signIn.ownerCode);
  const page = await at.ask('GET', '/secret/team/portal', { cookie });
  assert.equal(page.status, 200);
  assert.match(await page.text(), /portal\.js/);
  assert.deepEqual(lasting(await get(at, 'state', cookie)), lasting(answers.state));
  assert.deepEqual(lasting(await get(at, 'published', cookie)), lasting(answers.published));
  assert.deepEqual(await get(at, 'members', cookie), answers.members);
  const [signedIn, ...before] = (await get(at, 'activity', cookie)).events;
  assert.equal(signedIn.action, 'Signed in');
  assert.deepEqual(before, answers.activity.events);
});

test('each member of the team signs in with the code and the authenticator they had', async (t) => {
  const at = open(t);
  const seats = { 'Editor A': 'state', 'Reviewer A': 'state', 'Zoë Reader': 'published' };
  for (const [alias, sees] of Object.entries(seats)) {
    const { id, role } = answers.members.members.find((member) => member.alias === alias);
    const { cookie } = await inPortal(at, signIn.codes[alias]);
    assert.deepEqual(lasting(await get(at, 'state', cookie)), {
      ...lasting(answers[sees]),
      alias,
      role,
      id,
    });
  }
  // The owner's short code is good for a week.
  const short = await at.form('/secret/team/portal/unlock', { code: signIn.shortCode });
  assert.equal(short.status, 303);
});

test('the rows pass the checks of the page and go on from the version they had', async (t) => {
  const { rows, tables: registers, version } = answers.state;
  const read = readSchedule([keys, ...rows], suggest(keys), { excel: false, strict: true });
  assert.deepEqual(read.problems, []);
  assert.deepEqual(workbookRows(read.positions).slice(1), rows);
  assert.doesNotThrow(() => checkTables(registers, read.positions));
  assert.equal(countTables(registers), 54);

  const at = open(t);
  const { cookie } = await inPortal(at, signIn.codes['Editor A']);
  const saved = await at.post(
    'save',
    { version, peAuthorized: true, rows, tables: registers },
    cookie,
  );
  assert.deepEqual(await saved.json(), { version: version + 1 });
  const after = await get(at, 'state', cookie);
  assert.deepEqual([after.rows, after.tables], [rows, registers]);
});

test('a book of the first format, positions alone, opens as well', async (t) => {
  const { rows } = answers.state;
  const body = { base64: Buffer.from(JSON.stringify(rows)).toString('base64') };
  const at = open(t, { records: { ...tables.records, rows: [['work', 0, body]] } });
  const browser = await inPortal(at, signIn.ownerCode);
  const book = await get(at, 'state', browser.cookie);
  assert.deepEqual([book.rows, book.tables, book.savedAt], [rows, {}, null]);
  const { savedAt, tables: none } = await pageOf(at, browser).earlier();
  assert.deepEqual([savedAt, none], [null, {}]);
});

test('the full portal reads the rows here as they are saved, and writes nothing', async (t) => {
  const at = open(t);
  const browser = await inPortal(at, signIn.codes['Editor A']);
  const written = () =>
    ['meta', 'records', 'history'].map((name) =>
      at.sqlite.prepare(`SELECT * FROM ${name} ORDER BY rowid`).all(),
    );
  const before = written();
  const { version, phase, approved, savedAt, rows, tables: registers } = answers.state;
  assert.deepEqual(await pageOf(at, browser).earlier(), {
    version,
    phase,
    approved,
    savedAt,
    rows,
    tables: registers,
  });
  assert.deepEqual(written(), before);
});

test('a portal nobody used yet holds nothing for the full one', async (t) => {
  const at = office();
  t.after(at.close);
  const { rows, tables: none, version } = await pageOf(at, await at.signIn(at.owner)).earlier();
  assert.deepEqual([rows, none, version], [[], {}, 0]);
});

test('a copy kept in a browser opens with its passphrase', async () => {
  const bytes = ({ base64 }) => new Uint8Array(Buffer.from(base64, 'base64'));
  const { iv, salt, payload, ...rest } = device.record;
  const record = { ...rest, iv: bytes(iv), salt: bytes(salt), payload: bytes(payload).buffer };
  const { rows } = await unseal(record, device.passphrase);
  assert.deepEqual(workbookRows(rows).slice(1), device.rows);
});

test('the versions and the papers of the full portal open as they were saved', async (t) => {
  const at = open(t, full.tables);
  const browser = await inPortal(at, signIn.ownerCode);
  const page = pageOf(at, browser);
  // The store was saved before it could keep a logo, of the firm or of anybody else.
  assert.deepEqual(lasting(await page.state()), { ...full.answers.state, logo: null, logos: 0 });
  assert.deepEqual(await page.logos(), { library: null, picks: [], changed: 0 });
  const { versions, used } = await page.versions();
  assert.deepEqual({ versions, used }, full.answers.versions);
  for (const [version, , body] of full.tables.book_parts.rows)
    assert.deepEqual(plain((await page.open(version)).bytes), body);
  for (const [sha, , body] of full.tables.file_parts.rows) {
    const paper = await at.ask('GET', '/secret/team/files/' + sha, browser);
    assert.deepEqual(plain(new Uint8Array(await paper.arrayBuffer())), body);
  }
});

test('the next versions, papers and a logo join them, and the oldest version gives way', async (t) => {
  // A table that is there is not made again, so what only a new store has would stop a save here.
  const at = open(t, full.tables);
  const browser = await inPortal(at, signIn.ownerCode);
  const page = pageOf(at, browser);
  const [first, second] = [await page.open(1), await page.open(2)];
  const last = 3 + KEEP_LAST;
  for (let version = 4; version <= last; version += 1)
    assert.equal((await page.save(version - 1, second.bytes, '')).saved?.version, version);
  await assert.rejects(page.open(1), /no longer kept/);
  // Sent once more, because its answer was lost, it is known by the line that is left of it.
  assert.equal((await page.save(0, first.bytes, first.book.note)).saved?.version, 1);
  assert.equal((await page.restore(3, last)).saved?.version, last + 1);
  const paper = Buffer.from('Another made-up paper.');
  const kept = await at.ask('PUT', '/secret/team/files/' + digest(paper), {
    ...browser,
    body: paper,
  });
  assert.equal(kept.status, 200);
  const logo = await page.changeLogo(new Blob([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1')]));
  assert.deepEqual((await page.state()).logo, logo);
  // The logos of sponsors and companies come from a kept file, and people say of single ones.
  const library = await page.giveLogos(Buffer.from('A made-up file of logos.'));
  assert.equal(library.library?.sha, digest(Buffer.from('A made-up file of logos.')));
  const said = await page.pickLogos([{ record: 'sponsor:harborlightpartners', picture: null }]);
  assert.deepEqual([said.picks.length, (await page.state()).logos], [1, 2]);
});
