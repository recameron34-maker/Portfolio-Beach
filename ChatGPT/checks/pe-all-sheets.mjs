// Run from a compiled main checkout. Only synthetic data is created, in memory.
// Every input column must survive the XLSX writer, reader, import and server checks.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { catalog, headers, checkTables, importTables } from '../hosting/portal/tables.mjs';
import { checkControls, readSchedule, suggest, workbookRows } from '../hosting/portfolio/book.mjs';
import { validateRows } from '../hosting/team/store.mjs';

const { readWorkbook, writeStyledWorkbook } = await import(
  pathToFileURL(resolve('packages/xlsx/dist/index.js')).href
);
const options = {
  inflateRaw: async (data) => inflateRawSync(data),
  maxSheets: 96,
  maxCells: 160000,
  maxTotalCells: 240000,
  maxPartBytes: 24 * 1024 * 1024,
  maxTotalPartBytes: 24 * 1024 * 1024,
};
const template = readFileSync(
  new URL('../previews/Portfolio-Beach-PE-template.xlsx', import.meta.url),
);
const { sheets } = await readWorkbook(template, options);
const get = (list, name) => list.find((s) => s.name === name).rows;
assert.equal(sheets.length, 89);
const day = '2026-09-30';
const id = 'Trial-1';
const fields = {
  text: 'Example',
  date: day,
  timestamp: day + 'T08:00:00Z',
  currency: 'USD',
  boolean: 'true',
  decimal: '0.25',
  integer: '1',
  json: '["Example"]',
};
const values = {
  investment: { deal_type: 'co_invest_equity' },
  cashFlow: { flow_type: 'contribution', amount: '-10.25', status: 'record_status.approved' },
  valuation: { state: 'Locked', fair_value: '11.25' },
  exposure: { domain: 'geography', low: '0', high: '1' },
  distributionPart: { character: 'income' },
  fundReport: { restates_id: 'Earlier-report' },
  securityClassVersion: { state: 'Current', underlying_class_id: 'Common', conversion_price: '' },
  capitalTable: { state: 'Current' },
  capitalEvent: { state: 'Current' },
  holdingMovement: { state: 'Current' },
  vehicleInterest: { state: 'Current' },
};
const keyOf = (k) => (k === 'holdings' ? id : k + '-1');
const expected = {};
const holding = [
  id,
  'Example',
  'Example',
  '10.25',
  '11.25',
  'USD',
  day,
  'Buyout',
  'Sponsor',
  'Services',
  '10.25',
  '0',
  '1.25',
  'Trial note',
];
get(sheets, 'Holdings').push(holding);
get(sheets, 'Control totals').push([day, 'USD', '1', '10.25', '11.25']);
for (const [key, d] of Object.entries(catalog)) {
  const rows = get(sheets, d.title);
  assert.deepEqual(rows[0], headers(key));
  const fill = (overrides = {}) =>
    d.fields.map(
      ([name, type, , ref, choices]) =>
        overrides[name] ??
        values[key]?.[name] ??
        (ref
          ? keyOf(ref)
          : name === 'id' || (key === 'taxonomyTerm' && name === 'code')
            ? keyOf(key)
            : (choices?.[0] ?? fields[type])),
    );
  const input = [fill()];
  if (key === 'fundReport')
    input.unshift(
      fill({
        id: 'Earlier-report',
        restates_id: '',
        restatement_reason: '',
        status: 'record_status.superseded',
      }),
    );
  if (key === 'securityClass')
    input.push(fill({ id: 'Common', short_name: 'Common', security_type: 'common' }));
  if (key === 'securityClassVersion')
    input.push(
      fill({
        id: 'Separate-version',
        version: '2',
        effective_from: '2026-10-01',
        conversion_price: '0.75',
        conversion_ratio_stated: '',
      }),
    );
  assert.ok(
    d.fields.every((_, i) => input.some((r) => r[i])),
    d.title + ' contains an untested column',
  );
  expected[key] = input;
  rows.push(...input);
}
const file = writeStyledWorkbook({
  sheets: sheets.map((s) => ({
    name: s.name,
    rows: s.rows.map((r) => r.map((v) => ({ t: 'text', v }))),
  })),
});
const { sheets: back } = await readWorkbook(file, options);
const schedule = get(back, 'Holdings');
const { positions, problems } = readSchedule(schedule, suggest(schedule[0]), { excel: true });
assert.deepEqual(problems, []);
assert.deepEqual(positions, validateRows(workbookRows(positions).slice(1)));
assert.deepEqual(get(back, 'Holdings')[1], holding);
assert.equal(checkControls(positions, get(back, 'Control totals')).matched, true);
const { tables } = importTables(back, {}, positions);
assert.deepEqual(tables, expected);
const stored = JSON.parse(JSON.stringify({ rows: workbookRows(positions).slice(1), tables }));
checkTables(stored.tables, validateRows(stored.rows));
assert.deepEqual(stored.tables, expected);
process.stdout.write(
  'All 89 sheets read. All 84 supporting registers and 1,015 input columns populated and checked.\n',
);
