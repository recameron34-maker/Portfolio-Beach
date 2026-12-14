import { readFile } from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
const source = await readFile(new URL('workflow.txt', import.meta.url), 'utf8');
const fixture = JSON.parse(await readFile(new URL('close.json', import.meta.url), 'utf8'));
// Load the exact browser module bundled by Wrangler from this directory.
// eslint-disable-next-line no-unsanitized/method
const { createClose, csv, money, validateExtract } = await import(
  'data:text/javascript;base64,' + Buffer.from(source).toString('base64')
);
const stage = (ledger, key = 'pe', values) =>
  ledger.record({ action: 'stage', key, role: 'team', values });
const approve = (ledger, key = 'pe') => ledger.record({ action: 'approve', key, role: 'sponsor' });
test('September positions stay separate until sponsor approval and replace each roster once', () => {
  const ledger = createClose(fixture);
  assert.deepEqual(ledger.totals(), [6, 37500000, 37000000]);
  stage(ledger);
  assert.deepEqual(ledger.totals(), [6, 37500000, 37000000]);
  assert.throws(() => ledger.record({ action: 'approve', key: 'pe', role: 'team' }));
  assert.throws(() => stage(ledger));
  ledger.record({ action: 'return', key: 'pe', role: 'sponsor', reason: 'Check the source' });
  assert.throws(() => approve(ledger));
  stage(ledger);
  approve(ledger);
  assert.deepEqual(ledger.totals(), [9, 63500000, 65800000]);
  assert.throws(() => stage(ledger));
  stage(ledger, 'bonds', [9800000, 3090000]);
  approve(ledger, 'bonds');
  assert.deepEqual(ledger.totals(), [9, 63500000, 65750000]);
  assert.ok(ledger.blockers().some((b) => b.key === 'bonds'));
  assert.deepEqual(createClose(fixture, ledger.events).totals(), ledger.totals());
  assert.equal(money(9850000), '$9.9M');
});
test('missing, malformed and out-of-scope submissions fail closed', () => {
  const ledger = createClose(fixture);
  for (const invalid of [[100], [3, 4, 5], [-1, 1], [false, 1], [Infinity, 2]])
    assert.throws(() => stage(ledger, 'bonds', invalid));
  assert.throws(() => stage(ledger, 'pe', [1, 2, 3]));
  assert.throws(() => stage(ledger, 'other'));
  assert.throws(() => validateExtract(fixture, []));
  assert.throws(() =>
    ledger.record({ action: 'confirm', key: 'PC-08', role: 'team', answer: 4.5 }),
  );
  assert.equal(ledger.events.length, 0);
});
test('release requires evidence, independent approval, and a current book; version and CSV are preserved', () => {
  const ledger = createClose(fixture);
  const submit = () => ledger.record({ action: 'submit', role: 'reporting' });
  const release = () => ledger.record({ action: 'release', role: 'sponsor' });
  assert.throws(submit);
  stage(ledger);
  approve(ledger);
  assert.throws(submit);
  for (const check of fixture.checks)
    ledger.record({ action: 'confirm', key: check.id, role: 'team', answer: Number(check.value) });
  submit();
  stage(ledger, 'cre');
  approve(ledger, 'cre');
  assert.throws(release);
  ledger.record({ action: 'revise', role: 'sponsor', reason: 'Check the source' });
  submit();
  release();
  assert.equal(ledger.report.version, 2);
  assert.throws(() => stage(ledger, 'clo'));
  assert.equal(csv(ledger).trim().split('\n').length, 10);
  assert.match(csv(ledger), /PE-101/);
  assert.equal(createClose(fixture, ledger.events).report.state, 'Released');
});

test('the projected book includes just the selected replacement, without mutating the current totals', () => {
  const ledger = createClose(fixture);
  const team = (key) => ledger.teams.find((t) => t.key === key);
  stage(ledger, 'pe');
  stage(ledger, 'bonds', [9900000, 3090000]);
  assert.deepEqual(ledger.preview(team('pe')), [9, 63500000, 65800000]);
  assert.deepEqual(ledger.preview(team('bonds')), [6, 37500000, 37050000]);
  assert.deepEqual(ledger.totals(), [6, 37500000, 37000000]);
  approve(ledger, 'bonds');
  assert.deepEqual(ledger.preview(team('pe')), [9, 63500000, 65850000]);
  assert.throws(() => ledger.preview(team('bonds')));
});
test('the PE bridge requires the exact close schedule and period', () => {
  const rows = fixture.positions
    .filter((p) => p.asset_class === 'pe')
    .map((p) => ({ ...p, fairValue: p.fair_value, asOf: fixture.period, currency: 'USD' }));
  validateExtract(fixture, rows.toReversed());
  for (const field of ['name', 'id', 'vehicle', 'fairValue', 'cost', 'asOf', 'currency']) {
    assert.throws(() =>
      validateExtract(fixture, [{ ...rows[0], [field]: 'other' }, ...rows.slice(1)]),
    );
  }
});
