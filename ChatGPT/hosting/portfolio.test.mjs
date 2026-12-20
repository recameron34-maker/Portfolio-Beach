import test from 'node:test';
import assert from 'node:assert/strict';
import {
  replacementReview,
  revise,
  checkControls,
  reconcileSheet,
  totalsHeader,
  parseCsv,
  suggest,
  readSchedule,
  merge,
  periods,
  summarize,
  money,
  changes,
  compare,
  reviewFlags,
  workbookRows,
} from './portfolio/book.mjs';

import { deviceKey, seal, unseal, autosaver } from './portfolio/device.mjs';

const header = [
  'Investment number',
  'Company name',
  'Vehicle',
  'Cost',
  'Fair value',
  'Currency',
  'Period end',
  'Paid in',
  'Distributions',
  'Sector',
];
const line = [
  'P1',
  'Alpha',
  'I',
  '100.10',
  '125.01',
  'USD',
  '2026-03-31',
  '120',
  '25',
  'Technology',
];
const other = ['P2', 'Beta', 'II', '0.20', '12.09', 'USD', '2026-03-31', '40', '5', 'Industrials'];
const rows = (...data) => readSchedule([header, ...data], suggest(header)).positions;
test('local schedule supports quoted CSV, exact amounts, Excel dates and independent periods', () => {
  const csv = parseCsv('\ufeffA,B,C\r\n"a, b","x""y","first\nsecond"\r\n');
  assert.deepEqual(csv, [
    ['A', 'B', 'C'],
    ['a, b', 'x"y', 'first\nsecond'],
  ]);
  assert.throws(() => parseCsv('a,b\n"open'));
  const source = rows(line, other, [...line.slice(0, 6), '46022']);
  assert.equal(source.length, 3);
  assert.deepEqual(periods(source), ['2026-03-31', '2025-12-31']);
  const s = summarize(source.slice(0, 2));
  assert.equal(money(s.cost), '100.30');
  assert.equal(money(s.fairValue), '137.10');
  assert.equal(s.tvpi, '1.04x');
  assert.equal(s.dpi, '0.19x');
  assert.equal(s.rvpi, '0.86x');
  assert.equal(summarize(source.slice(2)).tvpi, null);
  assert.deepEqual(
    readSchedule(workbookRows(source), suggest(workbookRows(source)[0])).positions,
    source,
  );
});
test('reject invalid or partial input, ambiguous headers, date and currency mixing', () => {
  for (const [index, value] of [
    [0, ''],
    [3, '1e2'],
    [4, ''],
    [4, '2.10009'],
    [5, '$'],
    [6, '2026-02-30'],
    [6, '60'],
  ]) {
    const bad = [...line];
    bad[index] = value;
    const response = readSchedule([header, line, bad], suggest(header));
    assert.equal(response.positions.length, 0);
    assert.ok(response.problems.length);
  }
  assert.equal(rows(line, [' p1 ', ...line.slice(1)]).length, 0);
  assert.equal(suggest([...header, 'NAV']).fairValue, undefined);
  assert.throws(() => summarize(rows(line, [...other.slice(0, 5), 'EUR', other[6]])));
  assert.throws(() => summarize(rows(line, [...line.slice(0, 6), '2025-12-31'])));
});
test('imports replace complete dates explicitly, preserve other periods, and track entries and exits', () => {
  const older = rows(
    [...line.slice(0, 4), '110', 'USD', '2025-12-31'],
    ['Z', ...other.slice(1, 6), '2025-12-31'],
  );
  const current = rows(line, other);
  const combined = merge(older, current);
  assert.throws(() => merge(combined, current));
  assert.equal(merge(combined, rows(line), true).length, 3);
  assert.equal(money(changes(current, older).net), '15.01');
  assert.equal(changes(current, older).added, 1);
  assert.equal(changes(current, older).removed, 1);
  assert.equal(money(compare(current[0], older).delta), '15.01');
  assert.ok(reviewFlags(current[0], older, 1371000n).length);
});

test('control totals reconcile every date and currency, with no tolerance or partial acceptance', () => {
  const schedule = rows(line, other, ['P3', ...line.slice(1, 5), 'EUR', line[6]]);
  const controls = [
    totalsHeader.slice(0, 5),
    ...reconcileSheet(schedule).map((row) => row.slice(0, 5)),
  ];
  assert.ok(checkControls(schedule, controls).matched);
  assert.ok(!checkControls(schedule, controls.slice(0, 2)).matched);
  assert.ok(!checkControls(schedule, [...controls, controls[1]]).matched);
  assert.ok(!checkControls(schedule, [controls[0]]).matched);
  controls[1][4] = '137.1001';
  assert.match(checkControls(schedule, controls).problems.join(' '), /-0.0001/);
  controls[1][2] = '3';
  assert.ok(!checkControls(schedule, controls).matched);
  const big = rows(
    ['A', 'One', 'I', '9999999999999999', '1', 'USD', line[6]],
    ['B', 'Two', 'I', '9999999999999999', '2', 'USD', line[6]],
  );
  assert.ok(checkControls(big, [controls[0], ...reconcileSheet(big)]).matched);
});

const entry = {
  id: 'T-101',
  name: 'Fictional fund',
  vehicle: 'Test I',
  cost: '4500.20',
  fairValue: '7000.0001',
  currency: 'USD',
  asOf: '2026-09-30',
  note: 'Review complete',
};
test('a manual edit is atomic, respects dated IDs, and preserves the previous values', () => {
  const initial = revise([], entry);
  const prior = revise(initial.book, { ...entry, asOf: '2026-06-30' });
  assert.throws(() => revise(prior.book, { ...entry, id: ' t-101 ' }), /already exists/);
  assert.throws(
    () => revise(prior.book, { ...entry, fairValue: '3.12345' }, initial.row),
    /four decimals/,
  );
  assert.throws(() => revise(prior.book, entry, prior.row), /already exists/);
  const changed = revise(prior.book, { ...entry, fairValue: '1.00' }, initial.row);
  assert.equal(changed.book.length, 2);
  assert.equal(money(changed.row.fairValue), '1.00');
  assert.equal(money(prior.book[0].fairValue), '7,000.0001');
  assert.equal(changed.book[1], prior.row);
  assert.throws(() => revise(changed.book, entry, initial.row), /changed/);
});
test('device copy round trips validated records using a separate non-exportable key', async () => {
  const pass = 'synthetic test ' + crypto.randomUUID();
  await assert.rejects(deviceKey('short'), /12 to 256/);
  await assert.rejects(deviceKey('a'.repeat(43)), /separate/);
  const credentials = await deviceKey(pass);
  assert.equal(credentials.key.extractable, false);
  const book = revise([], entry).book;
  const record = await seal(book, credentials);
  assert.deepEqual(Object.keys(record).sort(), ['iv', 'payload', 'revision', 'salt', 'version']);
  assert.notDeepEqual((await seal(book, credentials)).iv, record.iv);
  assert.deepEqual((await unseal(record, pass)).rows, book);
  await assert.rejects(unseal(record, 'another synthetic test'), /Could not unlock/);
  await assert.rejects(unseal(null, pass), /No saved portfolio/);
});
test('autosave serializes edits and retries failures without advancing the last good revision', async () => {
  const { book } = revise([], entry);
  const credentials = await deviceKey('synthetic ' + crypto.randomUUID());
  const writes = [];
  let rejectNext = true;
  let result = Promise.withResolvers();
  const writer = autosaver(
    credentials,
    null,
    (state) => {
      if (state !== 'pending') result.resolve(state);
    },
    async (change) => {
      if (rejectNext) {
        rejectNext = false;
        throw Error('Quota exceeded');
      }
      writes.push(change);
    },
  );
  writer.update(book);
  assert.equal(await result.promise, 'failed');
  result = Promise.withResolvers();
  writer.update(book);
  writer.update(revise(book, { ...entry, cost: '100' }, book[0]).book);
  writer.update(revise(book, { ...entry, cost: '200' }, book[0]).book);
  assert.equal(await result.promise, 'saved');
  assert.equal(writes.length, 2);
  assert.equal(writes[0].expected, null);
  assert.equal(writes[1].expected, writes[0].record.revision);
  await writer.remove();
  assert.deepEqual(writes[2], { expected: writes[1].record.revision, record: null });
  writer.stop();
  writer.update(book);
  assert.equal(writes.length, 3);
});

test('replacement review exposes dropped currencies and carries notes only on matching date, currency and ID when selected', () => {
  const first = revise([], entry);
  const second = revise(first.book, { ...entry, id: 'M02', currency: 'EUR' });
  const both = revise(second.book, { ...entry, asOf: '2026-06-30' }).book;
  const incoming = revise([], { ...entry, id: ' t-101 ', note: '', fairValue: '7800' }).book;
  const review = replacementReview(both, incoming);
  assert.equal(review.changes.length, 2);
  assert.equal(review.changes[1].currency, 'EUR');
  assert.equal(review.changes[1].removed, 1);
  assert.equal(review.changes[1].newValue, 0n);
  assert.equal(review.count, 1);
  assert.equal(review.withNotes()[0].note, entry.note);
  assert.equal(incoming[0].note, '');
  assert.equal(merge(both, review.withNotes(), true).length, 2);
});
test('incomplete controls and bare years do not silently become valid schedules', () => {
  const book = revise([], entry).book;
  assert.ok(checkControls(book, [reconcileSheet(book)[0]]).problems.length);
  assert.equal(rows([...line.slice(0, 6), '2026']).length, 0);
});
