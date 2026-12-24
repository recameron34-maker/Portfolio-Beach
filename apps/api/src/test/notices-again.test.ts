import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BookChoices, BookFile, BookReading, BookRow } from '@pb/contracts';
import {
  FUND_FOUR,
  PROGRAM,
  bookAs,
  changesOf,
  effectsOf,
  eventsOf,
  smallBook,
  takeAndApprove,
} from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';
import { callOf, papersAndRows, papersAs } from './paper-kit.js';
import type { NoticeSays } from './paper-kit.js';
import { differences, takeItBack, wholeBook } from './take-back-kit.js';

/*
 * A capital call that is sent again with another amount or another day (decision 0041 D39). It is
 * the same call or another one, and only a person knows which: the file asks, a yes puts the one on
 * record right and marks the earlier paper as replaced, and a no adds a second one.
 */

const NOTICES = 'mon.capital_notice';
const CALL: NoticeSays = {
  fund: FUND_FOUR,
  investor: PROGRAM,
  noticeDate: 'March 10, 2025',
  dueDate: 'March 24, 2025',
  amount: 2_000_000,
};
const MORE = { ...CALL, amount: 2_150_000 };

let h: Harness;
beforeAll(async () => {
  h = await startHarness({ emptyBook: true, bookReader: papersAndRows });
  await takeAndApprove(bookAs(h, 'ops.one'), smallBook);
}, 120_000);
afterAll(() => h.close());

const ops = () => papersAs(h, 'ops.one');
const say = (sheet: string, sameNotice: 'yes' | 'no'): BookChoices => ({
  sheets: [{ sheet, use: true, fixed: { sameNotice } }],
});
const codesOf = (row: BookRow | undefined): string[] =>
  (row?.findings ?? []).map(({ code }) => code);
const asked = (reading: BookReading) =>
  reading.sheets.flatMap(({ needs }) => needs.filter(({ field }) => field === 'sameNotice'));
const onRecord = () =>
  h.runtime.db.query<{ id: string; amount: string; document: string | null; state: string }>(
    `select id, amount::text, source_document_id as document, state::text from ${NOTICES}
      where taken_out_by is null order by created_at, amount`,
  );

describe('a capital call that comes again with another amount', () => {
  const corrected = say('Call 4 corrected', 'yes');
  let first: BookFile;
  let again: BookFile;
  let before: Awaited<ReturnType<typeof wholeBook>>;

  beforeAll(async () => {
    first = await ops().add('Call 4.pdf', callOf(CALL));
    before = await wholeBook(h);
  }, 60_000);

  it('asks whether it is the one on record, and holds nothing back meanwhile', async () => {
    const reading = await ops().read('Call 4 corrected.pdf', callOf(MORE));
    expect(asked(reading)).toMatchObject([
      { label: 'Does it replace the notice on record?', rows: [reading.rows[0]?.row] },
    ]);
    expect(effectsOf(reading.rows)).toEqual(['new']);
    expect(codesOf(reading.rows[0])).toContain('same_money');
    // The very same call is one that is there, and nobody is asked.
    const same = await ops().read('Call 4 copy.pdf', callOf({ ...CALL, words: 'A copy.' }));
    expect(effectsOf(same.rows)).toEqual(['unchanged']);
    expect(asked(same)).toEqual([]);
  });

  it('puts the one on record right with a yes, from the paper that says it now', async () => {
    const reading = await ops().read('Call 4 corrected.pdf', callOf(MORE), corrected);
    expect(asked(reading)).toEqual([]);
    expect(effectsOf(reading.rows)).toEqual(['changed']);
    expect(changesOf(reading.rows[0])).toEqual(['Amount: 2000000.00 to 2150000.00']);
    expect(codesOf(reading.rows[0])).toContain('corrects_notice');
    expect(codesOf(reading.rows[0])).not.toContain('same_money');

    const waits = await ops().take('Call 4 corrected.pdf', callOf(MORE), corrected);
    expect((await ops().others(first.documentId))['Call 4 corrected']).toMatchObject({
      isLater: true,
      stands: 'waits',
      changes: [{ kind: 'notice', field: 'amount', earlier: '2000000.00', later: '2150000.00' }],
    });
    again = await bookAs(h, 'ops.one').command(waits.id, { command: 'approve' });
    expect(await onRecord()).toEqual([
      {
        id: expect.any(String),
        amount: '2150000.00',
        document: again.documentId,
        state: 'Extracted',
      },
    ]);
    expect(await ops().open(first.documentId)).toMatchObject({ replacedById: again.documentId });
    expect(await ops().open(again.documentId)).not.toHaveProperty('replacedById');
    const [notice] = await onRecord();
    expect((await eventsOf(h, notice?.id)).at(-1)).toMatchObject({
      action: 'capital_notice.update',
      details: { amount: { before: '2000000.00', after: '2150000.00' } },
    });
  });

  it('is one call again, with the amount and the paper it had, when the file is taken back', async () => {
    await takeItBack(h, again.id);
    expect(differences(before, await wholeBook(h))).toEqual([]);
    expect(await ops().open(first.documentId)).not.toHaveProperty('replacedById');
  });

  it('adds a second one with a no, and neither paper replaces the other', async () => {
    const another = say('Call 5', 'no');
    const reading = await ops().read('Call 5.pdf', callOf(MORE), another);
    expect(effectsOf(reading.rows)).toEqual(['new']);
    expect(codesOf(reading.rows[0])).toContain('another_notice');
    expect(codesOf(reading.rows[0])).not.toContain('same_money');
    const other = await ops().add('Call 5.pdf', callOf(MORE), another);
    expect((await onRecord()).map(({ amount }) => amount)).toEqual(['2000000.00', '2150000.00']);
    expect(await ops().others(other.documentId)).toEqual({});
    // On record now, it is known by itself: the same paper again asks nothing.
    const same = await ops().read('Call 5 copy.pdf', callOf({ ...MORE, words: 'A copy.' }));
    expect(effectsOf(same.rows)).toEqual(['unchanged']);
    expect(asked(same)).toEqual([]);
    await takeItBack(h, other.id);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });
});

describe('a list of notices', () => {
  const notice = (dueDate: string, amount: string) => ({
    kind: 'notice' as const,
    values: {
      vehicle: PROGRAM,
      fund: FUND_FOUR,
      noticeType: 'notice_type.capital_call',
      issueDate: '2024-06-03',
      dueDate,
      amount,
    },
  });
  const LIST = [
    notice('2024-06-17', '500000.00'),
    notice('2024-07-15', '700000.00'),
    notice('2024-08-12', '900000.00'),
  ];
  const CORRECTED = [
    notice('2024-06-17', '510000.00'),
    notice('2024-07-15', '720000.00'),
    notice('2024-08-12', '900000.00'),
  ];
  const book = () => bookAs(h, 'ops.one');

  it('is asked about once, and a yes is taken back for one of them', async () => {
    await takeAndApprove(book(), LIST);
    const reading = await book().read(CORRECTED);
    expect(asked(reading)).toMatchObject([
      { label: 'Do they replace the notices on record?', rows: [2, 3] },
    ]);
    const answered = await book().read(CORRECTED, {
      sheets: [
        { sheet: 'Sheet 1', use: true, fixed: { sameNotice: 'yes' }, except: { sameNotice: [3] } },
      ],
    });
    expect(effectsOf(answered.rows)).toEqual(['changed', 'new', 'unchanged']);
    expect(answered.rows.map(codesOf)).toEqual([['corrects_notice'], ['another_notice'], []]);
  });

  it('shows the row again when the notice was reviewed before the file is approved', async () => {
    const waits = await book().take(CORRECTED, say('Sheet 1', 'yes'), 'June calls corrected.xlsx');
    expect(effectsOf(waits.rows)).toEqual(['changed', 'changed', 'unchanged']);
    const notices = await onRecord();
    const reviewed = notices.find(({ amount }) => amount === '500000.00');
    await h
      .http()
      .post(`/api/v1/capital-notices/${reviewed?.id ?? ''}/commands`)
      .set('authorization', h.as('ops.two'))
      .set('idempotency-key', randomUUID())
      .send({ command: 'review' })
      .expect(200);
    await book().post(`files/${waits.id}/commands`, { command: 'approve' }).expect(422);
    const shown = await book().file(waits.id);
    expect(effectsOf(shown.rows)).toEqual(['new', 'changed', 'unchanged']);
    expect(shown.rows[0]?.findings.find(({ code }) => code === 'same_money')?.message).toBe(
      'On record is a capital call of 500,000 with the notice date Jun 3, 2024 and the due date Jun 17, 2024, and it was reviewed. If this is the same notice, leave this row out and go on with that one on the capital activity page.',
    );
    expect(await onRecord()).toHaveLength(notices.length);
  });
});
