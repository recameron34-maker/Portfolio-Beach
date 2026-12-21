import assert from 'node:assert/strict';
import test from 'node:test';
import {
  catalog,
  checkTables,
  countTables,
  guideSheet,
  importTables,
  sheetsFor,
  tableKeys,
} from './portal/tables.mjs';
import { TeamBook } from './team/store.mjs';

const positions = [{ id: 'T1', currency: 'USD' }];
function complete() {
  const cells = {
    text: 'T1',
    boolean: 'true',
    integer: '1',
    decimal: '1.25',
    date: '2026-09-30',
    currency: 'USD',
    timestamp: '2026-09-30T20:15:00Z',
    json: '{"trial":true}',
  };
  const special = {
    exposure: { domain: 'sector', low: '0.15', high: '0.25' },
    cashFlow: { amount: '-1.25', flow_type: 'contribution' },
  };
  return Object.fromEntries(
    Object.entries(catalog).map(([key, def]) => [
      key,
      [
        def.fields.map(
          ([name, type, , , choices]) => special[key]?.[name] ?? choices?.[0] ?? cells[type],
        ),
      ],
    ]),
  );
}

test('the full linked template round-trips every field with sheets and columns reordered', () => {
  const expected = complete();
  const template = sheetsFor(complete(), true);
  assert.equal(template.length, 54);
  assert.equal(guideSheet().rows.length - 1, 609);
  assert.deepEqual(tableKeys(template), Object.keys(expected));
  for (const sheet of template) {
    assert.ok(sheet.name.length <= 31);
    for (const row of sheet.rows) row.reverse();
  }
  const { tables, changes } = importTables(template.reverse(), {}, positions);
  assert.deepEqual(tables, expected);
  assert.equal(countTables(tables), changes.length);
  assert.deepEqual(importTables(sheetsFor({}, true), tables, positions), { tables, changes: [] });
});

test('a partial import preserves other sheets and rejects missing links and repeated IDs', () => {
  const tables = complete();
  const update = sheetsFor({ vehicle: complete().vehicle });
  update[0].rows[1][1] = 'New name';
  const result = importTables(update, tables, positions);
  assert.equal(result.tables.vehicle[0][1], 'New name');
  assert.deepEqual(result.tables.sponsor, tables.sponsor);
  assert.throws(() => importTables([...update, ...update], tables, positions), /Duplicate sheet/);
  assert.throws(
    () => checkTables({ ...tables, vehicle: [...tables.vehicle, ...tables.vehicle] }, positions),
    /duplicate ID/,
  );
  assert.throws(() => checkTables({ ...tables, unexpected: [] }, positions), /known sheets/);
  assert.throws(() => checkTables(tables, [{ id: 'T1', currency: 'EUR' }]), /Currency differs/);
  delete tables.vehicle;
  assert.throws(() => checkTables(tables, positions), /Missing link to Vehicles/);
});

test('invalid cells cannot be saved by bypassing browser validation', () => {
  for (const [key, field, value, pattern] of [
    ['cashFlow', 'amount', '1.25', /negative/],
    ['exposure', 'high', '1.2', /target range/],
    ['investment', 'entry_date', '2026-02-31', /date/i],
    ['sponsor', 'id', '', /Required/],
    ['investment', 'vehicle_id', 'missing', /Missing link/],
  ]) {
    const tables = complete();
    tables[key][0][catalog[key].fields.findIndex(([name]) => name === field)] = value;
    assert.throws(() => checkTables(tables, positions), pattern);
  }
});

test('legacy holdings and new linked snapshots survive split storage blocks', () => {
  const rows = [['T1', 'Test café']];
  const current = { rows, tables: complete(), savedAt: 123 };
  function reload(value) {
    const bytes = new TextEncoder().encode(JSON.stringify(value));
    const split = bytes.indexOf(195) + 1;
    return TeamBook.prototype.snapshot.call(
      { all: () => [bytes.slice(0, split), bytes.slice(split)].map((b) => ({ body: b.buffer })) },
      'work',
    );
  }
  assert.deepEqual(reload(rows), { rows, tables: {}, savedAt: null });
  assert.deepEqual(reload(current), current);
});
