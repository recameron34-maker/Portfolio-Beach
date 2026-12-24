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
import { compareRegisters, made, outcome } from './portal/audit.mjs';
import { approvedFlow, positionFlows, inputIssues } from './portal/coverage.mjs';
import { inputs } from './portal/inputs.mjs';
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
  const status = { state: 'Current' };
  const special = {
    securityClassVersion: { ...status, underlying_class_id: '', conversion_price: '' },
    capitalEvent: status,
    capitalTable: status,
    holdingMovement: status,
    vehicleInterest: { ...status, share_of_vehicle: '0.5' },
    distributionPart: { character: 'income' },
    fundReport: { restates_id: '', restatement_reason: '' },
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
  assert.equal(template.length, 84);
  assert.equal(guideSheet().rows.length - 1, 1015);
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

test('the input map lists every register and the guide covers the schedule and controls too', () => {
  assert.deepEqual(
    new Set(inputs.flatMap((r) => (r[2] ? r[2].split(' ') : []))),
    new Set(Object.keys(catalog)),
  );
  assert.equal(new Set(inputs.map((r) => r[0])).size, 23);
  const rows = guideSheet().rows.slice(1);
  assert.equal(rows.filter((r) => r[1] === 'Holdings').length, 14);
  assert.equal(rows.filter((r) => r[1] === 'Control totals').length, 5);
  assert.equal(new Set(rows.map((r) => r[1] + '|' + r[2])).size, rows.length);
});

test('what the application gains stops nobody, and a column that is gone from it does', () => {
  const tables = Object.fromEntries(
    made.map((key) => [
      key,
      { source: catalog[key].source, columns: catalog[key].fields.map(([name]) => name) },
    ]),
  );
  const modules = [...new Set(inputs.map(([module]) => module))];
  assert.deepEqual(compareRegisters(tables, modules), { mapped: 601, added: [], missing: [] });

  const grown = { ...tables, exampleRate: { source: 'core.example_rate', columns: ['id'] } };
  grown.vehicle = { ...tables.vehicle, columns: [...tables.vehicle.columns, 'domicile'] };
  const { added, missing } = compareRegisters(grown, [...modules, 'M99']);
  assert.deepEqual(missing, []);
  assert.deepEqual(added.toSorted(), [
    'core.vehicle.domicile',
    'the module M99',
    'the table core.example_rate',
  ]);
  const said = outcome({ mapped: 601, added, missing });
  assert.match(said, /That needs nothing/);
  assert.match(said, /`fullPortal` in ChatGPT\/hosting\/portal\/audit\.mjs/);

  const { [made[0]]: first, ...others } = tables;
  others.vehicle = { ...tables.vehicle, columns: tables.vehicle.columns.slice(1) };
  const less = compareRegisters(others, modules);
  assert.deepEqual(less.missing.toSorted(), ['core.vehicle.id', 'the table ' + first.source]);
  assert.match(outcome(less), /Leave catalog\.json as it is/);
  // Named in `gone`, as it says to, both are in order.
  const gone = { tables: [made[0]], columns: { vehicle: 'id' } };
  assert.deepEqual(compareRegisters(others, modules, gone).missing, []);

  // The Field guide names the table a register was made from, so a new name is a loss as well.
  const { source } = tables.vehicle;
  const renamed = { ...tables, vehicle: { ...tables.vehicle, source: 'core.program' } };
  assert.deepEqual(compareRegisters(renamed, modules).missing, ['the table ' + source]);
});

test('cash flows use a commitment when the investment is absent and never count a row twice', () => {
  const a = { investment_id: '', commitment_id: 'C1', status: 'record_status.approved' };
  const b = { investment_id: 't1', commitment_id: 'C1', status: 'Draft' };
  const groups = positionFlows({ commitment: [{ id: 'c1', position_id: 'T1' }], cashFlow: [a, b] });
  assert.deepEqual(groups.get('t1'), [a, b]);
  assert.deepEqual(groups.get('t1').filter(approvedFlow), [a]);
  assert.equal(approvedFlow({ ...a, status: '' }), false);
});
function assign(table, changes) {
  return catalog[table].fields.map(([key]) => changes[key] || '');
}
test('input checks are per date and currency and compare full precision before rounding', () => {
  const p = {
    id: 'T1',
    currency: 'USD',
    asOf: '2026-09-30',
    paidIn: 12500n,
    distributions: 0n,
    unfunded: 0n,
    fairValue: 42000n,
  };
  const read = { investment_id: 'T1', currency: 'USD', period_end: p.asOf };
  const f = {
    commitment_id: 'C1',
    flow_type: 'contribution',
    flow_date: p.asOf,
    currency: p.currency,
    status: 'record_status.approved',
  };
  const tables = {
    investment: [assign('investment', { investment_number: p.id, deal_type: 'primary_fund' })],
    commitment: [assign('commitment', { id: 'C1', position_id: p.id, sponsor_fund_id: 'F1' })],
    fundReport: [assign('fundReport', { ...read, sponsor_fund_id: 'F1' })],
    valuation: [
      assign('valuation', { ...read, version: '1', state: 'Locked', fair_value: '4.200000' }),
    ],
    cashFlow: [assign('cashFlow', { ...f, amount: '-1.25' })],
  };
  assert.deepEqual(inputIssues([p], tables), []);
  const prior = { ...p, asOf: '2026-06-30' };
  const missing = inputIssues([p, prior], tables);
  assert.equal(missing.length, 1);
  assert.match(missing[0][3], /Fund reports.*Locked mark.*Approved cash flows/);
  tables.cashFlow = [assign('cashFlow', { ...f, amount: '-1.250000000001' })];
  assert.match(inputIssues([p], tables)[0][3], /Cash flows differ/);
  tables.cashFlow = [
    assign('cashFlow', { ...f, status: 'record_status.superseded', amount: '-1.25' }),
  ];
  assert.match(inputIssues([p], tables)[0][3], /without approved status excluded/);
});
test('cross-position links, calendar errors and invalid shares cannot pass the shared save', () => {
  for (const [key, field, value, rule] of [
    ['commitment', 'position_id', 'T2', /different investment/],
    ['securityClass', 'investment_id', 'T2', /different investment|Match the company/],
    ['delivery', 'recorded_at', '2026-02-31T01:10:05Z', /valid date/],
    ['vehicleInterest', 'share_of_vehicle', '1.1', /Share/],
    ['marketIndex', 'level', '0', /positive/],
  ]) {
    const tables = complete();
    tables[key][0][catalog[key].fields.findIndex(([name]) => name === field)] = value;
    assert.throws(() => checkTables(tables, [...positions, { id: 'T2', currency: 'USD' }]), rule);
  }
});
