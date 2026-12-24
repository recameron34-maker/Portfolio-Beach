import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { problemDetails } from '@pb/contracts';
import type { BookRecord, BookRow } from '@pb/contracts';
import {
  bookAs,
  changesOf,
  countOf,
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

/*
 * What one unit of a currency was worth in US dollars on a day, from a file or a form (docs/08
 * section 19, decision 0041 D26): one rate in force for a currency and a day, the one before it
 * kept, and none worked out from another.
 */

let h: Harness;
let ops: BookAs;

beforeAll(async () => {
  h = await startHarness({ emptyBook: true, bookReader: rowsReader });
  ops = bookAs(h, 'ops.one');
  await takeAndApprove(ops, smallBook);
});
afterAll(async () => {
  await h.close();
});

const rateOf = (
  currency: string,
  date: string,
  dollars: string,
  values: GivenRow['values'] = {},
): GivenRow => ({
  kind: 'exchange_rate',
  sheet: 'Exchange rates',
  values: { date, currency, dollars, ...values },
});
const said = (row: BookRow | undefined, severity: string): string[] =>
  (row?.findings ?? []).filter((f) => f.severity === severity).map((f) => f.message);
const inForce = (): Promise<{ id: string; what: string }[]> =>
  h.runtime.db.query(
    `select id, currency || ' ' || rate_date || ' ' || dollars || coalesce(' ' || note, '') as what
       from core.exchange_rate where status = 'record_status.approved' order by currency, rate_date`,
  );
const kept = async (currency: string, date: string): Promise<BookRecord | undefined> =>
  (await ops.records('exchange_rate')).items.find(
    ({ values }) => values.currency === currency && values.date === date,
  );

describe('exchange rates from a file', () => {
  it('are one for a currency and a day, with where each came from', async () => {
    const file = [
      rateOf('EUR', '2024-06-30', '1.0832', { note: 'Central bank, 16:00' }),
      rateOf('EUR', '2024-09-30', '1.1017'),
      rateOf('GBP', '2024-06-30', '1.2641'),
      rateOf('JPY', '2024-06-30', '0.00642501'),
    ];
    const staged = await ops.take(file, undefined, 'opening.xlsx');
    expect(problemsOf(staged.rows)).toEqual([]);
    expect(staged.rows.flatMap((row) => row.findings)).toEqual([]);
    expect(effectsOf(staged.rows)).toEqual(['new', 'new', 'new', 'new']);
    expect(staged.rows.map((row) => row.title)).toEqual([
      'EUR, Jun 30, 2024',
      'EUR, Sep 30, 2024',
      'GBP, Jun 30, 2024',
      'JPY, Jun 30, 2024',
    ]);
    // A rate is in its own currency alone: nothing is said of the one the book is kept in.
    expect(staged.findings).toEqual([]);
    await ops.command(staged.id, { command: 'approve' });
    const rates = await inForce();
    expect(rates.map(({ what }) => what)).toEqual([
      'EUR 2024-06-30 1.08320000 Central bank, 16:00',
      'EUR 2024-09-30 1.10170000',
      'GBP 2024-06-30 1.26410000',
      'JPY 2024-06-30 0.00642501',
    ]);
    expect((await ops.records('exchange_rate')).items).toMatchObject([
      {
        title: 'EUR, Jun 30, 2024',
        source: 'opening.xlsx, row 2 of Exchange rates',
        values: {
          date: '2024-06-30',
          currency: 'EUR',
          dollars: '1.0832',
          note: 'Central bank, 16:00',
        },
      },
      { title: 'EUR, Sep 30, 2024', values: { dollars: '1.1017', note: null } },
      { title: 'GBP, Jun 30, 2024', values: { dollars: '1.2641' } },
      { title: 'JPY, Jun 30, 2024', values: { dollars: '0.00642501' } },
    ]);
    expect(await eventsOf(h, rates[0]?.id)).toMatchObject([
      {
        action: 'exchange_rate.create',
        entity: 'core.exchange_rate',
        details: {
          currency: 'EUR',
          date: '2024-06-30',
          dollars: { before: null, after: '1.0832' },
          note: { before: null, after: 'Central bank, 16:00' },
          fileName: 'opening.xlsx',
          sheet: 'Exchange rates',
          row: 2,
        },
      },
    ]);
    expect(effectsOf((await ops.read(file)).rows)).toEqual([
      'unchanged',
      'unchanged',
      'unchanged',
      'unchanged',
    ]);
  });

  it('take the place of the rate on record, which stays as it was', async () => {
    const before = await inForce();
    const staged = await ops.take([rateOf('EUR', '2024-06-30', '1.0835')]);
    expect(effectsOf(staged.rows)).toEqual(['changed']);
    expect(changesOf(staged.rows[0])).toEqual([
      'US dollars for one unit on Jun 30, 2024: 1.0832 to 1.0835',
    ]);
    await ops.command(staged.id, { command: 'approve' });
    const now = await inForce();
    // What was said beside the rate and not said again stays with it.
    expect(now[0]?.what).toBe('EUR 2024-06-30 1.08350000 Central bank, 16:00');
    expect(await countOf(h, 'core.exchange_rate')).toBe(5);
    // The trail says which currency it is of, and never that a rate of the euro became one of the dollar.
    expect(await eventsOf(h, now[0]?.id)).toMatchObject([
      {
        details: {
          currency: 'EUR',
          date: '2024-06-30',
          dollars: { before: '1.0832', after: '1.0835' },
          supersedes: before[0]?.id,
        },
      },
    ]);
  });

  it('ask about two rates of one day, and count one given twice once', async () => {
    const read = await ops.read([
      rateOf('EUR', '2024-03-31', '1.0791'),
      rateOf('EUR', '2024-03-31', '1.0791'),
      rateOf('EUR', '2024-03-31', '1.0799'),
    ]);
    expect(effectsOf(read.rows)).toEqual(['new', 'new', 'problem']);
    expect(said(read.rows[1], 'note')).toEqual([
      'Row 2 is about the same rate: the two are kept as one.',
    ]);
    expect(problemsOf(read.rows)).toEqual([
      'Exchange rates 4: Row 2 gives another rate for EUR on Mar 31, 2024. Correct one of the two.',
    ]);
  });

  it('need none for the dollar itself, and take no other for it', async () => {
    const read = await ops.read([
      rateOf('USD', '2024-03-31', '1'),
      rateOf('USD', '2024-06-30', '1.0832'),
    ]);
    expect(effectsOf(read.rows)).toEqual(['unchanged', 'problem']);
    expect(said(read.rows[0], 'note')).toEqual([
      'US dollars need no rate, so nothing is added for them.',
    ]);
    expect(problemsOf(read.rows)).toEqual([
      'Exchange rates 3: One US dollar is worth one US dollar on every day. Give the other currency here, such as EUR.',
    ]);
  });

  it('are none of them taken from a sheet that has the dollar itself at another rate than one', async () => {
    // Rates against the euro, as a central bank lists them: 0.9439 for a franc looks like any other.
    const against = (currency: string, rate: string): GivenRow => ({
      ...rateOf(currency, '2024-09-30', rate),
      sheet: 'Against the euro',
    });
    const read = await ops.read([
      against('CHF', '0.9439'),
      against('USD', '1.1196'),
      against('GBP', '0.83543'),
      { ...rateOf('CHF', '2024-03-31', '1.1082'), sheet: 'In dollars' },
    ]);
    expect(effectsOf(read.rows)).toEqual(['problem', 'problem', 'problem', 'new']);
    const why =
      'Row 3 has the US dollar itself at 1.1196, so the rates of this sheet are not in US dollars and none of them is taken. Correct that row, or give what one unit of each was worth in US dollars.';
    expect(said(read.rows[0], 'error')).toEqual([why]);
    expect(said(read.rows[2], 'error')).toEqual([why]);
    expect(said(read.rows[3], 'error')).toEqual([]);
  });

  it('ask about one that is the wrong way round, and about one far from the others', async () => {
    const read = await ops.read([
      rateOf('EUR', '2024-08-31', '0.9102'),
      rateOf('JPY', '2024-08-31', '155.64'),
      // A slip in the point, between two that agree.
      rateOf('EUR', '2024-07-31', '10.891'),
      rateOf('EUR', '2024-12-31', '1.1204'),
      rateOf('SEK', '2024-06-30', '0.0948'),
      rateOf('SEK', '2024-09-30', '0.948'),
      // At one for one the two currencies would be added up as if they were one.
      rateOf('EUR', '2024-09-30', '1.0000'),
      rateOf('NOK', '2024-09-30', '1'),
    ]);
    const warnings = read.rows.map((row) => said(row, 'warning'));
    expect(warnings[0]).toEqual([
      'This says that one EUR was worth 0.9102 US dollars. It looks like how many EUR one US dollar bought: if it is, write 1 divided by it.',
    ]);
    expect(warnings[1]).toEqual([
      'This says that one JPY was worth 155.64 US dollars. It looks like how many JPY one US dollar bought: if it is, write 1 divided by it.',
    ]);
    expect(warnings[2]).toEqual([
      'This is far from the nearest rates of EUR: 1.0835 on Jun 30, 2024 and 0.9102 on Aug 31, 2024. Check the point and the currency.',
    ]);
    expect(warnings[4]).toEqual([
      'This is far from the nearest rate of SEK: 0.948 on Sep 30, 2024. Check the point and the currency.',
    ]);
    expect(warnings[5]).toEqual([
      'This is far from the nearest rate of SEK: 0.0948 on Jun 30, 2024. Check the point and the currency.',
    ]);
    expect(warnings[6]).toEqual([
      'This says that one EUR was worth exactly one US dollar, so amounts in EUR would count as US dollars. Check it.',
    ]);
    expect(warnings[7]).toEqual([
      'This says that one NOK was worth exactly one US dollar, so amounts in NOK would count as US dollars. Check it.',
    ]);
    // Asked about, and still the person's to say.
    expect(effectsOf(read.rows)).toEqual([
      ...['new', 'new', 'new', 'new', 'new', 'new'],
      ...['changed', 'new'],
    ]);
  });

  it('ask about one that is more than a unit of any currency was worth, the first one too', async () => {
    // The first rate of a currency has no other beside it, and a list in cents has only its like.
    const read = await ops.read([
      rateOf('GBP', '2024-06-30', '12.93'),
      rateOf('CHF', '2024-06-30', '112.83'),
      rateOf('CHF', '2024-09-30', '118.21'),
      rateOf('KWD', '2024-06-30', '3.2612'),
    ]);
    const tooMuch = (currency: string, dollars: string): string[] => [
      `This says that one ${currency} was worth ${dollars} US dollars, more than a unit of any currency has been. Check the point.`,
    ];
    expect(read.rows.map((row) => said(row, 'warning'))).toEqual([
      tooMuch('GBP', '12.93'),
      tooMuch('CHF', '112.83'),
      tooMuch('CHF', '118.21'),
      [],
    ]);
  });
});

describe('the form of an exchange rate', () => {
  it('changes its own rate, and leaves another day or currency to a new one', async () => {
    const record = await kept('GBP', '2024-06-30');
    const changed = await ops.enter({
      kind: 'exchange_rate',
      recordId: record?.id ?? '',
      values: { dollars: '1.2645', note: 'Read again' },
    });
    expect(changesOf(changed.rows[0])).toEqual([
      'US dollars for one unit on Jun 30, 2024: 1.2641 to 1.2645',
      'Note on Jun 30, 2024: none to Read again',
    ]);
    const now = await kept('GBP', '2024-06-30');
    expect(now).toMatchObject({
      source: 'Entered in the Exchange rate form',
      values: { dollars: '1.2645', note: 'Read again' },
    });
    const refusedBy = async (values: object): Promise<unknown> =>
      problemDetails.parse(
        (
          await ops
            .post('entries', { kind: 'exchange_rate', recordId: now?.id, values })
            .expect(400)
        ).body,
      ).errors;
    expect(await refusedBy({ date: '2024-07-31' })).toEqual([
      {
        path: 'values.date',
        message:
          'This form is about the rate of GBP on Jun 30, 2024. Add the one of another day as a new one.',
      },
    ]);
    expect(await refusedBy({ currency: 'CHF' })).toEqual([
      {
        path: 'values.currency',
        message:
          'This form is about the rate of GBP on Jun 30, 2024. Add the one of another currency as a new one.',
      },
    ]);
    expect(await refusedBy({ dollars: '0' })).toEqual([
      {
        path: 'values.dollars',
        message: 'US dollars for one unit: A rate is above zero. Leave it out until there is one.',
      },
    ]);
    // A form that empties the note takes it off.
    await ops.enter({ kind: 'exchange_rate', recordId: now?.id ?? '', values: { note: null } });
    expect((await kept('GBP', '2024-06-30'))?.values).toMatchObject({
      dollars: '1.2645',
      note: null,
    });
  });

  it('adds a rate that no file gave', async () => {
    const values = { date: '2024-11-30', currency: 'CAD', dollars: '0.7312' };
    const added = await ops.enter({ kind: 'exchange_rate', values });
    expect(added.rows[0]).toMatchObject({ effect: 'new', title: 'CAD, Nov 30, 2024' });
    expect((await inForce()).map(({ what }) => what)).toContain('CAD 2024-11-30 0.73120000');
    expect((await ops.counts()).find(({ kind }) => kind === 'exchange_rate')?.count).toBe(5);
  });

  it('is found in its list by its name as the list shows it, and by its day as a file has it', async () => {
    const found = async (q: string): Promise<string[]> =>
      (await ops.records('exchange_rate', `?q=${encodeURIComponent(q)}`)).items.map(
        ({ title }) => title,
      );
    expect(await found('CAD, Nov 30, 2024')).toEqual(['CAD, Nov 30, 2024']);
    expect(await found('nov 30')).toEqual(['CAD, Nov 30, 2024']);
    expect(await found('November 2024')).toEqual(['CAD, Nov 30, 2024']);
    expect(await found('2024-11-30')).toEqual(['CAD, Nov 30, 2024']);
    expect(await found('eur nov')).toEqual([]);
  });

  it('asks about one that looks like a slip before it counts, and saves it once it is said to be right', async () => {
    const kind = 'exchange_rate' as const;
    const standing = async (): Promise<unknown> => [
      await inForce(),
      await countOf(h, 'stg.intake_file'),
      await countOf(h, 'stg.intake_row'),
    ];
    const asked = async (values: object, recordId?: string): Promise<unknown> => {
      const before = await standing();
      const body = { kind, values, ...(recordId === undefined ? {} : { recordId }) };
      const answer = await ops.post('entries', body).expect(422);
      // Nothing of it was kept.
      expect(await standing()).toEqual(before);
      return problemDetails.parse(answer.body).errors;
    };
    const sure = { path: 'confirmed', message: 'If it is right as it is, save it as typed.' };
    const turned = { date: '2024-10-31', currency: 'EUR', dollars: '0.9187' };
    const why =
      'This says that one EUR was worth 0.9187 US dollars. It looks like how many EUR one US dollar bought: if it is, write 1 divided by it.';
    expect(await asked(turned)).toEqual([{ path: 'values.dollars', message: why }, sure]);
    // The point slipped, beside the one on record.
    expect(await asked({ date: '2024-10-31', currency: 'CAD', dollars: '0.0731' })).toEqual([
      {
        path: 'values.dollars',
        message:
          'This is far from the nearest rate of CAD: 0.7312 on Nov 30, 2024. Check the point and the currency.',
      },
      sure,
    ]);
    const cad = await kept('CAD', '2024-11-30');
    expect(await asked({ dollars: '1.3676' }, cad?.id)).toEqual([
      { path: 'values.dollars', message: expect.stringContaining('It looks like how many CAD') },
      sure,
    ]);

    const saved = await ops.enter({ kind, values: turned, confirmed: true });
    expect(saved.rows[0]).toMatchObject({ effect: 'new', status: 'promoted' });
    // What was asked stays with the row, for whoever looks at it later.
    expect(said(saved.rows[0], 'warning')).toEqual([why]);
    // The same once more changes nothing, and what is typed beside it says nothing of the rate.
    expect((await ops.enter({ kind, values: turned })).rows[0]).toMatchObject({
      effect: 'unchanged',
    });
    const eur = await kept('EUR', '2024-10-31');
    const noted = { kind, recordId: eur?.id ?? '', values: { note: 'As the bank wrote it' } };
    expect(changesOf((await ops.enter(noted)).rows[0])).toEqual([
      'Note on Oct 31, 2024: none to As the bank wrote it',
    ]);
  });
});
