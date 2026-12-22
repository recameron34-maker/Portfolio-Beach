// What is already saved in the earlier portal opens unchanged. fixtures/earlier-portal.json is a
// made-up team book as the code that was live on 2026-12-22 wrote it, table by table, with what
// that code answered about it. Nothing here writes it again: a store that was written once has to
// be read by every version after it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { office, pageOf } from './fixtures/office.mjs';
import { keys, readSchedule, suggest, workbookRows } from './portfolio/book.mjs';
import { unseal } from './portfolio/device.mjs';
import { checkTables, countTables } from './portal/tables.mjs';

const held = JSON.parse(
  readFileSync(new URL('fixtures/earlier-portal.json', import.meta.url), 'utf8'),
);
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
