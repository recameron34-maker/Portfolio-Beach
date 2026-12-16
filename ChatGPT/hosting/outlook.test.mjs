import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

async function browserModule(name) {
  const code = await readFile(new URL(name, import.meta.url), 'utf8');
  // eslint-disable-next-line no-unsanitized/method
  return import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
}
const { allocate, createOutlook, project, bridge, planningCsv, base, keys } =
  await browserModule('outlook.txt');
const { createClose, csv } = await browserModule('workflow.txt');
const fixture = JSON.parse(await readFile(new URL('close.json', import.meta.url), 'utf8'));
const sum = (amounts) => Object.values(amounts).reduce((n, v) => n + v, 0);
const submit = {
  type: 'submit',
  role: 'team',
  key: 'bonds',
  amount: 57000,
  reason: 'New mandates',
};
const accept = { type: 'accept', role: 'cfo', key: 'bonds' };
test('a firm target and optional fixed buckets allocate exactly once in whole millions', () => {
  assert.deepEqual(keys.toSorted(), fixture.teams.map((t) => t.key).sort());
  assert.deepEqual(allocate(sum(base)), base);
  for (const target of [1, 7, 1000, 83456, 100001, 1000000]) {
    const mix = allocate(target, { clo: 0, pe: 1 });
    assert.equal(sum(mix), target);
    assert.equal(mix.clo, 0);
    assert.equal(mix.pe, 1);
    assert.ok(Object.values(mix).every(Number.isSafeInteger));
  }
  assert.throws(() => allocate(20, { bonds: 21 }));
  assert.throws(() => allocate(10, { clo: 2.5 }));
  assert.throws(() => allocate(10, { cash: 1 }));
  assert.throws(() => allocate(0));
  assert.throws(() => allocate(sum(base) + 1, base));
});
test('only CFO decisions change planning balances and every accepted estimate replaces one bucket', () => {
  const model = createOutlook();
  const opening = sum(model.amounts);
  for (const bad of [
    { ...submit, key: 'pe' },
    { ...submit, role: 'cfo' },
    { ...submit, amount: -1 },
    { ...submit, amount: NaN },
    { ...submit, reason: 'unlisted' },
    accept,
  ])
    assert.throws(() => model.record(bad));
  model.record(submit);
  assert.throws(() => model.record(submit));
  assert.throws(() => model.record({ ...accept, role: 'team' }));
  assert.throws(() => model.record({ type: 'set', role: 'cfo', target: 90000, fixed: {} }));
  assert.equal(sum(model.amounts), opening);
  assert.equal(sum(model.proposed()), opening - base.bonds + submit.amount);
  model.record({ ...accept, type: 'return', reason: 'Review the scope' });
  assert.equal(sum(model.proposed()), opening);
  model.record({ ...submit, amount: 56000 });
  model.record(accept);
  assert.throws(() => model.record(accept));
  const copy = createOutlook(model.events);
  assert.equal(copy.amounts.bonds, 56000);
  assert.equal(copy.events.length, 4);
  assert.equal(sum(copy.amounts), opening - base.bonds + 56000);
  copy.record({ type: 'set', role: 'cfo', target: 77000, fixed: { pe: 2500 } });
  assert.equal(sum(copy.amounts), 77000);
  assert.equal(copy.amounts.pe, 2500);
  assert.equal(copy.last('bonds'), undefined);
  assert.throws(() => copy.record({ ...submit, key: 'bonds', amount: copy.amounts.bonds }));
});
test('price changes use basis points, preserve principal and export a separate planning CSV', () => {
  const plan = createOutlook();
  const rates = Object.fromEntries(keys.map((k) => [k, k === 'clo' ? -250 : 0]));
  const result = project(plan.amounts, rates);
  assert.equal(result.delta, -base.clo * 25000);
  assert.equal(result.end, sum(base) * 1e6 + result.delta);
  assert.equal(result.rows.find((r) => r.key === 'clo').start, base.clo * 1e6);
  const text = planningCsv(result);
  assert.match(text, /Illustrative/);
  assert.equal(text.trim().split('\r\n').length, 8);
  assert.ok(text.includes(String(result.end)));
  for (const v of [-10001, 10001, undefined, NaN, 1.1])
    assert.throws(() => project(plan.amounts, { ...rates, clo: v }));
});
test('pending feeds replace their teams together in the close projection without changing the book', () => {
  const book = createClose(fixture);
  assert.equal(bridge(book).projected, 37000000);
  book.record({ action: 'stage', key: 'pe', role: 'team' });
  book.record({ action: 'stage', key: 'bonds', role: 'team', values: [9850000, 3100000] });
  const changes = bridge(book);
  assert.equal(changes.current, 37000000);
  assert.equal(changes.target, 65800000);
  assert.equal(changes.projected, 65810000);
  assert.equal(changes.pending, 2);
  assert.equal(book.totals()[2], 37000000);
  book.record({ action: 'return', role: 'sponsor', key: 'bonds', reason: 'Check the source' });
  assert.equal(bridge(book).projected, 65800000);
  book.record({ action: 'approve', key: 'pe', role: 'sponsor' });
  assert.equal(bridge(book).current, 65800000);
  for (const check of fixture.checks)
    book.record({ action: 'confirm', role: 'team', key: check.id, answer: Number(check.value) });
  book.record({ action: 'submit', role: 'reporting' });
  book.record({ action: 'release', role: 'sponsor' });
  const before = csv(book);
  const plan = createOutlook([submit, accept]);
  assert.equal(plan.amounts.bonds, 57000);
  assert.equal(csv(book), before);
});
test('the rounded chart mix assigns the ABL slice once and keeps the credit subtotal', () => {
  assert.equal(sum(base), 101800);
  assert.equal(base.abl + base['private-credit'], 9200);
  assert.equal(base.abl, 1000);
  assert.deepEqual(allocate(101800, { 'private-credit': 9200 }, true), base);
  const fixed = { 'private-credit': 18000, abl: 2500 };
  const decision = { type: 'set', role: 'cfo', target: 102000, combined: true, fixed };
  const plan = createOutlook([decision]);
  assert.equal(plan.amounts['private-credit'], 15500);
  assert.equal(plan.amounts.abl, 2500);
  assert.equal(sum(plan.amounts), 102000);
  assert.deepEqual(plan.fixed, fixed);
  assert.throws(() => allocate(10000, { 'private-credit': 1000, abl: 1100 }, true));
  assert.throws(() => allocate(10000, {}, true));
});
test('a pending increase cannot leave a zero plan if it is returned', () => {
  const model = createOutlook([{ type: 'set', role: 'cfo', target: 5000, fixed: { bonds: 5000 } }]);
  model.record({ ...submit, key: 'clo', amount: 1000 });
  assert.throws(() => model.record({ ...submit, amount: 0 }));
});
