import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BookChoices, BookKind, BookReading, BookValues } from '@pb/contracts';
import { everyAnswer, saysOtherwise } from './answers-kit.js';
import { CO_INVEST, bookAs, confirmCases, rowsReader, takeAndApprove } from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';
import { differences, takeItBack, wholeBook } from './take-back-kit.js';
import { everythingOf, startEmpty } from './whole-kit.js';

/*
 * After a file is taken back, the pages say what they said before it came (decision 0041 D39): not
 * the tables alone, but every answer, with what is said beside a record and where it came from.
 */

let h: Harness;
let book: BookAs;
let given: GivenRow[] = [];
const by = { asker: 'owner.one' };
const READERS = ['head.one', 'owner.one'] as const;

const NOTE = 'As a test file says it';
const DAY = '2025-06-30';
/** What a later file says of a record of each kind otherwise than the first one. */
const OTHERWISE: Readonly<Partial<Record<BookKind, BookValues>>> = {
  vehicle: { termEnd: '2041-12-31', vintage: '2016' },
  sponsor: { description: NOTE },
  fund: { managementFee: '0.0111', sizeFinal: '987654321.00' },
  company: { description: NOTE, headOfficeCity: 'Oslo' },
  client_commitment: { committed: '7654321.00' },
  contact: { title: NOTE },
  deal: { source: NOTE, targetCommitment: '7654321.00' },
  holding: { asOf: DAY, ownership: '0.0123', value: null, paidIn: '7654321.00' },
  commitment: { commitmentDate: '2016-05-31' },
  quarter: { revenueLtm: '7654321.00', ebitdaLtm: '765432.00', commentary: NOTE },
  statement: { value: '7654321.00' },
  cash_flow: { note: NOTE },
  notice: { note: NOTE },
  fund_holding: { asOf: DAY, value: '7654321.00', ownership: '0.0123' },
  base_case: { exitMultiple: '7.7', note: NOTE },
  base_case_year: { revenueLtm: '76543210.00' },
  commitment_plan: { planned: '7654321.00' },
  security: { votesPerShare: '2', sharesOutstanding: '7625000' },
  security_right: { summary: NOTE },
};

const everything = async (): Promise<Record<string, unknown>> =>
  Object.fromEntries(
    await Promise.all(READERS.map(async (who) => [who, await everyAnswer(h, who)] as const)),
  );

beforeAll(async () => {
  const full = await startHarness({ bookReader: rowsReader });
  given = await everythingOf(bookAs(full, 'ops.one'));
  await full.close();
  h = await startEmpty();
  book = bookAs(h, 'owner.one');
});
afterAll(async () => {
  await h.close();
});

describe('what every page is told', () => {
  it('is what an empty book says, once the first file of all is taken back', async () => {
    const [before, told] = [await wholeBook(h), await everything()];
    const { id } = await book.take(given);
    await book.command(id, { command: 'approve' });
    await confirmCases(h, 'head.one');
    expect(saysOtherwise(told, await everything()).length).toBeGreaterThan(1000);
    await takeItBack(h, id, by);
    expect(differences(before, await wholeBook(h))).toEqual([]);
    expect(saysOtherwise(told, await everything())).toEqual([]);
  }, 400_000);

  it('is what it was, once a file that said otherwise of a whole portfolio is taken back', async () => {
    const first = await book.take(given);
    await book.command(first.id, { command: 'approve' });
    await confirmCases(h, 'head.one');
    const [before, told] = [await wholeBook(h), await everything()];
    const rows = given.flatMap((row) => {
      const more = OTHERWISE[row.kind];
      return more === undefined ? [] : [{ ...row, values: { ...row.values, ...more } }];
    });
    const { id } = await book.take(rows, undefined, 'said-otherwise.xlsx');
    await book.command(id, { command: 'approve', reason: NOTE });
    await bookAs(h, 'head.one').command(id, { command: 'approve', reason: NOTE });
    await confirmCases(h, 'head.one');
    expect(saysOtherwise(told, await everything()).length).toBeGreaterThan(1000);
    await takeItBack(h, id, by);
    expect(differences(before, await wholeBook(h))).toEqual([]);
    expect(saysOtherwise(told, await everything())).toEqual([]);
  }, 400_000);
});

describe('an answer that was given for a file', () => {
  const SHEET = 'Holdings';
  const holding = (values: BookValues): GivenRow => ({
    kind: 'holding',
    sheet: SHEET,
    values: {
      company: 'Trial Maple Energy',
      vehicle: CO_INVEST,
      sponsor: 'Example Growth Partners',
      dealType: 'deal_type.co_invest_equity',
      entryDate: '2022-05-31',
      ...values,
    },
  });
  const askedOf = (reading: BookReading): string[] =>
    reading.sheets.flatMap(({ needs }) => needs.map(({ field }) => field));

  it('is forgotten with it: the right file is asked the same', async () => {
    await takeAndApprove(book, [
      { kind: 'vehicle', values: { vehicle: CO_INVEST, vehicleType: 'vehicle_type.co_invest' } },
      holding({ asOf: '2025-03-31', value: '14000000.00' }),
    ]);
    const next = [
      holding({ asOf: DAY, paidIn: '10000000.00', distributions: '0.00', value: '14500000.00' }),
    ];
    expect(askedOf(await book.read(next))).toEqual(['paidOnce']);
    const no: BookChoices = { sheets: [{ sheet: SHEET, use: true, fixed: { paidOnce: 'no' } }] };
    const wrong = await takeAndApprove(book, next, no);
    expect(askedOf(await book.read(next))).toEqual([]);
    await takeItBack(h, wrong.id, by);
    expect(askedOf(await book.read(next))).toEqual(['paidOnce']);
  });
});
