import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CO_INVEST,
  FUND_THREE,
  bookAs,
  effectsOf,
  eventsOf,
  problemsOf,
  rowsReader,
  smallBook,
  takeAndApprove,
} from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';
import { differences, takeBackAs, takeItBack, trailOf, wholeBook } from './take-back-kit.js';
import type { Book, TakeBackAs } from './take-back-kit.js';

/*
 * A wrong file taken back (decision 0041 D39, docs/18 section 28): the book is as if it had never
 * come, the file says what happened, and the right one goes in as new.
 */

let h: Harness;
let ops: BookAs;
let back: TakeBackAs;
let head: TakeBackAs;
let empty: Book;

beforeAll(async () => {
  h = await startHarness({ emptyBook: true, bookReader: rowsReader });
  ops = bookAs(h, 'ops.one');
  back = takeBackAs(h, 'ops.one');
  head = takeBackAs(h, 'head.one');
  empty = await wholeBook(h);
}, 120_000);
afterAll(async () => {
  await h.close();
});

describe('the first file of an empty book', () => {
  let fileId = '';

  it('is shown with everything that would leave, before anything is asked', async () => {
    const file = await takeAndApprove(ops, smallBook);
    fileId = file.id;
    expect(file.figures?.all.after.count).toBe(6);
    const shown = await back.show(fileId);
    expect(shown).toMatchObject({
      fileId,
      fileName: 'holdings.xlsx',
      source: 'book',
      goesBack: [],
      stays: [],
      stops: null,
      open: null,
      earlier: [],
    });
    expect(shown.leaves.map(({ called, count }) => `${count} ${called}`)).toEqual(
      expect.arrayContaining(['4 vehicles', '1 client', '6 investments', '2 fund commitments']),
    );
    expect(shown.leaves.find(({ called }) => called === 'investments')?.titles).toContain(
      `Trial Cedar Holdings in ${CO_INVEST}`,
    );
  });

  it('leaves the book as it was once a second person approves it', async () => {
    const asked = await back.ask(fileId);
    expect(asked.open).toMatchObject({ state: 'Asked', isOwn: true, changed: false });
    // Nothing has happened yet, and whoever asked does not decide.
    expect((await ops.records('holding')).items.length).toBeGreaterThan(0);
    const done = await head.approve(fileId);
    expect(done.open).toBeNull();
    expect(done.earlier[0]).toMatchObject({ state: 'Done', reason: 'The wrong file was loaded' });
    expect(done.stops).toBe('This file was taken back. Nothing of it is in the book.');
    expect(differences(empty, await wholeBook(h))).toEqual([]);
    expect((await ops.counts()).filter(({ count }) => count > 0)).toEqual([]);
  });

  it('stays on its page, which says what happened, by whom and why', async () => {
    const file = await ops.file(fileId);
    expect(file.takenBack).toMatchObject({ reason: 'The wrong file was loaded', isPart: false });
    expect(new Set(file.rows.map(({ takenBack }) => takenBack))).toEqual(new Set([true]));
    // What it did to the figures is no longer so.
    expect(file.figures).toBeUndefined();
    const said = (await eventsOf(h, fileId)).filter(({ action }) => action !== 'intake_file.read');
    expect(said.map(({ action }) => action)).toEqual([
      'intake.import',
      'intake.approve',
      'intake.take_back_ask',
      'intake.take_back',
    ]);
    expect(said[3]).toMatchObject({
      reason: 'The wrong file was loaded',
      details: { fileName: 'holdings.xlsx', left: 30, wentBack: 0, stayed: 0 },
    });
  });

  it('is named on the audit trail record by record, with the figures that left', async () => {
    const left = await trailOf(h, 'record.take_out', 'audit.one');
    expect(left.length).toBeGreaterThan(30);
    // Whatever left is called what it was called in the book, and has no page any more.
    expect(left.filter(({ record }) => record?.takenOut !== true)).toEqual([]);
    expect(new Set(left.map(({ reason }) => reason))).toEqual(
      new Set(['The wrong file was loaded']),
    );
    const said = (entity: string): string[] =>
      left.flatMap((event) => (event.entity === entity ? [event.record?.name ?? ''] : []));
    expect(said('core.vehicle')).toContain(CO_INVEST);
    expect(said('core.investment')).toContain('SB-001 Trial Cedar Holdings');
    const value = left.find(({ entity }) => entity === 'mon.valuation');
    expect(value?.record).toEqual({
      name: `Sample Harbor Foods in ${CO_INVEST}`,
      date: '2025-03-31',
      takenOut: true,
    });
    expect(value?.changes).toEqual([{ field: 'fairValue', before: '4000000.00', after: null }]);
    // The trail is searched by the name it had in the book.
    const found = await trailOf(h, 'record.take_out', 'audit.one', 'Harbor Foods');
    expect(found.map(({ id }) => id).sort()).toEqual(
      left
        .filter(({ record }) => record?.name.includes('Harbor Foods') === true)
        .map(({ id }) => id)
        .sort(),
    );
    expect(found.length).toBeGreaterThan(1);
  });

  it('is taken in again as new, and so is the right one', async () => {
    const again = await ops.take(smallBook);
    expect(again.duplicate).toBe(false);
    expect(again.id).not.toBe(fileId);
    expect(problemsOf(again.rows)).toEqual([]);
    expect(new Set(effectsOf(again.rows))).toEqual(new Set(['new']));
    await ops.command(again.id, { command: 'approve' });
    await takeItBack(h, again.id);
    expect(differences(empty, await wholeBook(h))).toEqual([]);
  });
});

describe('a file that changed what was on record', () => {
  const changes: readonly GivenRow[] = [
    { kind: 'vehicle', values: { vehicle: CO_INVEST, vehicleType: 'vehicle_type.co_invest' } },
    {
      kind: 'holding',
      values: {
        investmentNumber: 'SB-001',
        company: 'Trial Cedar Holdings',
        vehicle: CO_INVEST,
        sponsor: 'Example Growth Partners',
        fund: FUND_THREE,
        asOf: '2025-06-30',
        entryDate: '2022-06-15',
        cost: '11000000.00',
        value: '14000000.00',
      },
    },
  ];

  it('gives back the values that were there before', async () => {
    await takeAndApprove(ops, smallBook);
    const before = await wholeBook(h);
    const { id } = await takeAndApprove(ops, changes);
    expect(differences(before, await wholeBook(h))).not.toEqual([]);
    const shown = await back.show(id);
    expect(shown.goesBack.map(({ title }) => title)).toContain(
      `Investment: Trial Cedar Holdings in ${CO_INVEST}`,
    );
    expect(shown.goesBack.flatMap(({ changes: of }) => of)).toContainEqual({
      label: 'Investment date',
      now: 'Jun 15, 2022',
      before: 'May 31, 2022',
    });
    await takeItBack(h, id);
    expect(differences(before, await wholeBook(h))).toEqual([]);
    // The trail says what each value was and is again, of a record that is still in the book.
    const [again] = (await trailOf(h, 'record.put_back', 'audit.one')).filter(
      ({ entity }) => entity === 'core.investment',
    );
    expect(again?.record).toEqual({ name: 'SB-001 Trial Cedar Holdings', date: null });
    expect(again?.changes).toContainEqual({
      field: 'entryDate',
      before: '2022-06-15',
      after: '2022-05-31',
    });
  });
});
