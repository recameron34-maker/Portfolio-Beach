import { describe, expect, it } from 'vitest';
import type { BookFileReading } from './reading.js';
import { columnLines, drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';

/*
 * Amounts twice on a line: in the currency of the investment and in that of the report (decision
 * 0041, D7). The currency column then speaks for the first of them only. Read with it, the cost of
 * a euro investment in dollars would be recorded as euros.
 */

const sheet = (...lines: string[]): Parameters<typeof readSheets>[0] =>
  drawnSheet('Data', ['', ...lines, ''].join('\n'));
const FIGURES = [
  'cost',
  'value',
  'committed',
  'unfunded',
  'amount',
  'contribution',
  'distribution',
];
/** What each row comes to: its currency and its amounts. */
const amounts = ({ rows }: BookFileReading): string[] =>
  rows.map(({ values }) =>
    [values.currency ?? 'no currency', ...FIGURES.flatMap((key) => values[key] ?? [])].join(' '),
  );
const asked = (reading: BookFileReading): string[] =>
  sheetOf(reading).needs.map(({ field, reason }) => `${field}: ${reason}`);
const errors = (reading: BookFileReading): string[] =>
  reading.rows.flatMap((row) => saidLines(row).filter((line) => line.startsWith('error')));

const CEDAR = 'Trial Cedar Holdings | Sample Beach Co-Invest I | 2026-09-30';
const BIRCH = 'Trial Birch Holdings | Sample Beach Co-Invest I | 2026-09-30';
const ALDER = 'Trial Alder Holdings | Sample Beach Co-Invest I | 2026-09-30';
const WHO = 'Investment | Vehicle | As of';

describe('amounts in the currency of the report beside those in its own', () => {
  it('are read, in the currency the rows prove by holding the same in both columns', () => {
    for (const heads of [
      'Local Cost | Local Market Value | Base Cost | Base Market Value',
      'Cost (Local) | Market Value (Local) | Cost (Base) | Market Value (Base)',
      'Local Cost | Local Market Value | Book Cost | Market Value',
      'Cost in local currency | FMV in local currency | Cost | FMV',
      'Cost (Local Ccy) | FMV (Local Ccy) | Cost (Reporting Currency) | FMV (Reporting Currency)',
      'Cost | FMV | Cost (Base Currency) | FMV (Base Currency)',
    ]) {
      const reading = readSheets(
        sheet(
          `${WHO} | Currency | ${heads}`,
          `${CEDAR} | EUR | 10000000 | 14000000 | 11000000 | 15400000`,
          `${BIRCH} | USD | 8000000  | 9000000  | 8000000  | 9000000`,
        ),
      );
      expect(columnLines(sheetOf(reading)).slice(4), heads).toEqual([
        expect.stringMatching(/^E .*: none$/),
        expect.stringMatching(/^F .*: none$/),
        expect.stringMatching(/^G .*: cost$/),
        expect.stringMatching(/^H .*: value$/),
      ]);
      expect(amounts(reading), heads).toEqual([
        'USD 11000000.00 15400000.00',
        'USD 8000000.00 9000000.00',
      ]);
      expect(sheetOf(reading).fixed.find(({ field }) => field === 'currency')).toMatchObject({
        value: 'USD',
        from: 'the row in USD, where columns E and G hold the same amount',
      });
      expect(saidLines(sheetOf(reading))).toContain(
        'warning D1: Column D, "Currency", says EUR in 1 row. That is taken for the currency of the investment itself: the amounts read are in USD, as the row in USD shows, where columns E and G hold the same amount.',
      );
      expect(errors(reading), heads).toEqual([]);
    }
  });

  it('are in no currency until someone says which, when no row proves it', () => {
    const lines = sheet(
      `${WHO} | Currency | Local Cost | Local Market Value | Cost | Market Value`,
      `${CEDAR} | EUR | 10000000 | 14000000 | 11000000 | 15400000`,
      `${ALDER} | GBP | 5000000  | 6000000  | 6500000  | 7800000`,
    );
    const reading = readSheets(lines);
    expect(amounts(reading)).toEqual([
      'no currency 11000000.00 15400000.00',
      'no currency 6500000.00 7800000.00',
    ]);
    expect(asked(reading)).toEqual([
      'currency: The amounts in column G ("Cost") are in the currency of the report, not in that of the investment, and nothing says which that is.',
    ]);
    const settled = readSheets(lines, [{ sheet: 'Data', use: true, fixed: { currency: 'USD' } }]);
    expect(amounts(settled)).toEqual(['USD 11000000.00 15400000.00', 'USD 6500000.00 7800000.00']);
    expect(errors(settled)).toEqual([]);
  });

  it('do not count as proof where every currency has the same in both', () => {
    const reading = readSheets(
      sheet(
        `${WHO} | Currency | Local Cost | Local Market Value | Cost | Market Value`,
        `${CEDAR} | EUR | 10000000 | 14000000 | 10000000 | 14000000`,
        `${BIRCH} | USD | 8000000  | 9000000  | 8000000  | 9000000`,
      ),
    );
    expect(amounts(reading)).toEqual([
      'no currency 10000000.00 14000000.00',
      'USD 8000000.00 9000000.00',
    ]);
    expect(asked(reading)).toHaveLength(1);
  });

  it('are in the currency of the title, or of their own column', () => {
    const titled = readSheets(
      sheet(
        'Holdings, all amounts in USD',
        `${WHO} | Currency | Cost (Base) | FMV (Base)`,
        `${CEDAR} | EUR | 11000000 | 15400000`,
        `${ALDER} | GBP | 6500000  | 7800000`,
      ),
    );
    expect(amounts(titled)).toEqual(['USD 11000000.00 15400000.00', 'USD 6500000.00 7800000.00']);
    expect(saidLines(sheetOf(titled))).toContain(
      'warning D2: Column D, "Currency", says EUR and GBP in 2 rows. That is taken for the currency of the investment itself: the amounts read are in USD, as the title in A1 says.',
    );
    const columned = readSheets(
      sheet(
        `${WHO} | Local Currency | Local Cost | Local FMV | Base Currency | Base Cost | Base FMV`,
        `${CEDAR} | EUR | 10000000 | 14000000 | USD | 11000000 | 15400000`,
        `${ALDER} | GBP | 5000000  | 6000000  | USD | 6500000  | 7800000`,
      ),
    );
    expect(amounts(columned)).toEqual(['USD 11000000.00 15400000.00', 'USD 6500000.00 7800000.00']);
    expect(errors(columned)).toEqual([]);
  });

  it('are taken as the currency of the book where the investment is in it too', () => {
    const reading = readSheets(
      sheet(
        `${WHO} | Currency | Cost (Base Currency) | FMV (Base Currency)`,
        `${CEDAR} | EUR | 11000000 | 15400000`,
        `${BIRCH} | USD | 8000000  | 9000000`,
      ),
    );
    expect(amounts(reading)).toEqual([
      'no currency 11000000.00 15400000.00',
      'USD 8000000.00 9000000.00',
    ]);
    expect(asked(reading)).toEqual([
      'currency: The amounts in column E ("Cost (Base Currency)") are in the currency of the report, not in that of the investment, and nothing says which that is. The other row is in USD, and an answer here is for every row.',
    ]);
    const alone = readSheets(
      sheet(
        `${WHO} | Cost (Base Currency) | FMV (Base Currency)`,
        `${CEDAR} | 11000000 | 15400000`,
      ),
    );
    expect(amounts(alone)).toEqual(['USD 11000000.00 15400000.00']);
    expect(asked(alone)).toEqual([]);
  });

  it('are read of a ledger, a list of commitments and an account too', () => {
    const ledger = readSheets(
      sheet(
        'Date | Fund | Vehicle | Type | Currency | Local Amount | Base Amount',
        '2026-03-31 | Example Growth Partners III | Sample Beach Fund of Funds I | Capital Call | EUR | 1000000 | 1100000',
        '2026-08-02 | Trial Buyout Fund IV, L.P. | Sample Beach Fund of Funds I | Distribution | USD | 250000 | 250000',
      ),
    );
    expect(sheetOf(ledger).kind).toBe('cash_flow');
    expect(amounts(ledger)).toEqual(['USD 1100000.00', 'USD 250000.00']);
    const commitments = readSheets(
      sheet(
        'Fund | Vehicle | As of | Fund Currency | Commitment (Local) | Commitment | Unfunded | NAV',
        'Example Growth Partners III | Sample Beach Fund of Funds I | 2026-09-30 | EUR | 10000000 | 11000000 | 4400000 | 7000000',
        'Trial Buyout Fund IV, L.P. | Sample Beach Fund of Funds I | 2026-09-30 | USD | 5000000 | 5000000 | 1000000 | 6000000',
      ),
    );
    expect(sheetOf(commitments).kind).toBe('commitment');
    expect(amounts(commitments)).toEqual([
      'USD 7000000.00 11000000.00 4400000.00',
      'USD 6000000.00 5000000.00 1000000.00',
    ]);
  });
});

describe('amounts with their currency in the heading beside others without', () => {
  it('are read, and the currency column is that of the others', () => {
    const reading = readSheets(
      sheet(
        `${WHO} | Currency | Cost | Fair Value | Cost (USD) | Fair Value (USD)`,
        `${CEDAR} | EUR | 10000000 | 14000000 | 11000000 | 15400000`,
        `${ALDER} | GBP | 5000000  | 6000000  | 6500000  | 7800000`,
      ),
    );
    expect(amounts(reading)).toEqual(['USD 11000000.00 15400000.00', 'USD 6500000.00 7800000.00']);
    expect(asked(reading)).toEqual([]);
    expect(errors(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading))).toContain(
      'warning D1: Column D, "Currency", says EUR and GBP in 2 rows. That is taken for the currency of column E, "Cost", which is not read: the amounts read are in USD, as their headings say.',
    );
  });
});

describe('amounts beside an exchange rate', () => {
  it('are asked about once: the rate can be one to use, or one that was used', () => {
    const drawn = sheet(
      `${WHO} | Currency | FX Rate | Cost | Fair Value`,
      `${CEDAR} | EUR | 1.10 | 10000000 | 14000000`,
      `${BIRCH} | USD | 1.00 | 8000000  | 9000000`,
    );
    const reading = readSheets(drawn);
    expect(amounts(reading)).toEqual([
      'no currency 10000000.00 14000000.00',
      'USD 8000000.00 9000000.00',
    ]);
    expect(errors(reading)).toEqual([
      'error D2: Cell D2 says EUR and column E, "FX Rate", gives exchange rates. Say which it is.',
    ]);
    expect(asked(reading)).toEqual([
      'amountsIn: Column E, "FX Rate", gives exchange rates, and column D, "Currency", says EUR in 1 row. Are the amounts all in one currency already, or each in its own? One would be USD, because the file names none.',
    ]);
    const answered = (amountsIn: string): string[] =>
      amounts(readSheets(drawn, [{ sheet: 'Data', use: true, fixed: { amountsIn } }]));
    expect(answered('one')).toEqual(['USD 10000000.00 14000000.00', 'USD 8000000.00 9000000.00']);
    expect(answered('each')).toEqual(['EUR 10000000.00 14000000.00', 'USD 8000000.00 9000000.00']);
  });

  it('need no word where every row is in the currency of the book, or the amounts name theirs', () => {
    for (const [heads, code] of [
      ['Cost | Fair Value', 'USD'],
      ['Cost (USD) | Fair Value (USD)', 'USD'],
      ['Cost (EUR) | Fair Value (EUR)', 'EUR'],
    ] as const) {
      const reading = readSheets(
        sheet(
          `${WHO} | Currency | FX Rate | ${heads}`,
          `${CEDAR} | ${code} | 1.10 | 10000000 | 14000000`,
        ),
      );
      expect(amounts(reading), heads).toEqual([`${code} 10000000.00 14000000.00`]);
      expect(asked(reading), heads).toEqual([]);
    }
  });
});

describe('amounts in the currency of the investment', () => {
  it('are read with the currency column when they alone give the figures', () => {
    const reading = readSheets(
      sheet(
        `${WHO} | Currency | Local Cost | Local Market Value | Cost (Base)`,
        `${CEDAR} | EUR | 10000000 | 14000000 | 11000000`,
        `${BIRCH} | USD | 8000000  | 9000000  | 8000000`,
      ),
    );
    expect(amounts(reading)).toEqual(['EUR 10000000.00 14000000.00', 'USD 8000000.00 9000000.00']);
    expect(saidLines(sheetOf(reading))).toContain(
      'note G1: Column G, "Cost (Base)", is not read: column E ("Local Cost") gives the cost already.',
    );
  });

  it('are not put on one row with those of the report', () => {
    const lines = sheet(
      `${WHO} | Currency | Local Cost | Local Market Value | Unfunded (Base)`,
      `${CEDAR} | EUR | 10000000 | 14000000 | 2200000`,
      `${BIRCH} | USD | 8000000  | 9000000  | 1000000`,
    );
    const reading = readSheets(lines);
    expect(amounts(reading)).toEqual(['EUR 10000000.00 14000000.00', 'USD 8000000.00 9000000.00']);
    expect(saidLines(sheetOf(reading))).toContain(
      'warning G1: Column G, "Unfunded (Base)", is not read: it is in the currency of the report, and the other amounts of its row are in that of the investment. It holds 2 cells.',
    );
    // Someone can still choose it. Then no one currency is right for the row, and none is asked.
    const chosen = readSheets(lines, [{ sheet: 'Data', use: true, columns: { G: 'unfunded' } }]);
    expect(amounts(chosen)).toEqual([
      'no currency 10000000.00 14000000.00 2200000.00',
      'USD 8000000.00 9000000.00 1000000.00',
    ]);
    expect(asked(chosen)).toEqual([]);
    expect(errors(chosen)).toEqual([
      'error D2: The amounts in column G ("Unfunded (Base)") are in the currency of the report, and others on the row are in EUR, as cell D2 says. Leave one of the two out.',
    ]);
  });

  it('show no cell for a currency that another place gives', () => {
    const reading = readSheets(
      sheet(
        `${WHO} | Currency | Cost (USD) | FMV (USD) | Local Cost`,
        `${CEDAR} | EUR | 11000000 | 15400000 | 10000000`,
        `${BIRCH} | USD | 8000000  | 9000000  | 8000000`,
      ),
    );
    expect(amounts(reading)).toEqual(['USD 11000000.00 15400000.00', 'USD 8000000.00 9000000.00']);
    expect(reading.rows.map(({ cells }) => cells.currency ?? 'none')).toEqual(['none', 'D3']);
  });
});
