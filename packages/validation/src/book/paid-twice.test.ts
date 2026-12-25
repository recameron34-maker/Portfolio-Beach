import type { BookSheetChoice } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import type { BookFileReading, BookGrid } from './reading.js';
import { drawnSheet, readSheets, saidLines, sheetOf, skippedLines } from './fixtures.js';

/*
 * The same payments on two sheets of one file (decision 0041, D51): on the list of all of them and
 * on a page for each deal, in an export and in the statement built from it. Every name is invented.
 */

const sheet = (name: string, lines: string): BookGrid => drawnSheet(name, `\n${lines.trim()}\n`);

/** Every payment that is read: where it stands, the day, the amount, whose it is. */
const paid = (reading: BookFileReading): string[] =>
  reading.rows.map(({ sheet: name, row, values }) =>
    [
      `${name} ${row}`,
      values.date,
      values.amount ?? values.contribution ?? values.distribution,
      values.company ?? values.fund ?? 'nobody',
    ].join(' '),
  );
const usedOf = (reading: BookFileReading): string[] =>
  reading.sheets.flatMap(({ name, use }) => (use ? [name] : []));

const ALL = `
Sample Beach Co-Invest II, L.P. - all flows (USD)

Date       | Company                | Type         | Amount
2022-04-14 | Trial Cedar Holdings   | Contribution | 18,500,000
2022-11-03 | Trial Larkspur Software | Contribution | 12,000,000
2023-06-30 | Trial Cedar Holdings   | Distribution | 925,000
2024-02-09 | Trial Larkspur Software | Contribution | 2,500,000
2025-03-28 | Trial Cedar Holdings   | Distribution | 3,400,000
`;
const CEDAR = `
Trial Cedar Holdings (USD)

Date       | Type         | Amount
2022-04-14 | Contribution | 18,500,000
2023-06-30 | Distribution | 925,000
2025-03-28 | Distribution | 3,400,000
`;
const LARKSPUR = `
Trial Larkspur Software (USD)

Date       | Type         | Amount
2022-11-03 | Contribution | 12,000,000
2024-02-09 | Contribution | 2,500,000
`;

describe('payments that stand on a list and again on a page for each deal', () => {
  it('are read once, from the sheet that says more of them', () => {
    const reading = readSheets([
      sheet('All flows', ALL),
      sheet('Cedar', CEDAR),
      sheet('Larkspur', LARKSPUR),
    ]);
    expect(usedOf(reading)).toEqual(['All flows']);
    expect(reading.rows).toHaveLength(5);
    expect(saidLines(sheetOf(reading, 'Cedar'))).toEqual([
      'note: Its 3 payments stand on "All flows" as well, with the same days and amounts, so they are read once, from there. If they are payments of their own, say that this sheet holds cash flows.',
    ]);
    expect(sheetOf(reading, 'Cedar')).toMatchObject({ needs: [], fixed: [], totals: [] });
    // The order of the sheets makes no difference.
    const turned = readSheets([
      sheet('Cedar', CEDAR),
      sheet('Larkspur', LARKSPUR),
      sheet('All flows', ALL),
    ]);
    expect(usedOf(turned)).toEqual(['All flows']);
  });

  it('are read from the pages where those say what the list does not', () => {
    const reading = readSheets([
      sheet(
        'All flows',
        `
        Date       | Company                 | Amount
        2022-04-14 | Trial Cedar Holdings    | 18,500,000
        2022-11-03 | Trial Larkspur Software | 12,000,000
        2023-06-30 | Trial Cedar Holdings    | 925,000
        2025-03-28 | Trial Cedar Holdings    | 3,400,000
        2025-06-30 | Trial Alder Foods       | 700,000
        `,
      ),
      sheet('Cedar', CEDAR),
    ]);
    expect(paid(reading)).toEqual([
      'All flows 3 2022-11-03 12000000.00 Trial Larkspur Software',
      'All flows 6 2025-06-30 700000.00 Trial Alder Foods',
      'Cedar 4 2022-04-14 18500000.00 Trial Cedar Holdings',
      'Cedar 5 2023-06-30 925000.00 Trial Cedar Holdings',
      'Cedar 6 2025-03-28 3400000.00 Trial Cedar Holdings',
    ]);
    expect(skippedLines(sheetOf(reading, 'All flows'))).toEqual([
      '2: It stands on "Cedar" as well, in row 4, and is read once, from there.',
      '4: It stands on "Cedar" as well, in row 5, and is read once, from there.',
      '5: It stands on "Cedar" as well, in row 6, and is read once, from there.',
    ]);
    expect(saidLines(sheetOf(reading, 'All flows'))).toContain(
      'note: 3 of its 5 payments stand on "Cedar" as well, with the same days and amounts, and are read once, from there.',
    );
    expect(sheetOf(reading, 'All flows').rowCount).toBe(2);
  });

  it('leave the ones that only the page has', () => {
    const more = `${CEDAR.trim()}\n2025-09-30 | Distribution | 500,000`;
    const reading = readSheets([sheet('All flows', ALL), sheet('Cedar', more)]);
    expect(paid(reading).filter((one) => one.startsWith('Cedar'))).toEqual([
      'Cedar 7 2025-09-30 500000.00 Trial Cedar Holdings',
    ]);
    expect(reading.rows).toHaveLength(6);
  });

  it('are the same where the page says whose they are in its tab alone', () => {
    const one = `
    Date       | Type         | Amount
    2022-11-03 | Contribution | 12,000,000
    `;
    const all = ALL.replace(
      '2024-02-09 | Trial Larkspur Software | Contribution | 2,500,000\n',
      '',
    );
    const reading = readSheets([sheet('All flows', all), sheet('Larkspur', one)]);
    expect(usedOf(reading)).toEqual(['All flows']);
    expect(saidLines(sheetOf(reading, 'Larkspur'))).toEqual([
      'note: Its payment stands on "All flows" as well, with the same day and amount, so it is read once, from there. If it is a payment of its own, say that this sheet holds cash flows.',
    ]);
    // Another company of that day is another payment.
    expect(readSheets([sheet('All flows', all), sheet('Alder', one)]).rows).toHaveLength(5);
  });

  it('are the same where one of the sheets is in thousands or in millions', () => {
    const full = `
    All payments, USD

    Date       | Company                | Amount
    2022-04-14 | Trial Cedar Holdings   | -18,512,345.67
    2022-11-03 | Trial Larkspur Software | -12,000,000.00
    2023-06-30 | Trial Cedar Holdings   | 925,410.02
    `;
    const inMillions = `
    Payments by deal, USD m

    Date       | Company                | Type         | Amount
    2022-04-14 | Trial Cedar Holdings   | Contribution | 18.5
    2022-11-03 | Trial Larkspur Software | Contribution | 12.0
    2023-06-30 | Trial Cedar Holdings   | Distribution | 0.9
    `;
    const reading = readSheets([sheet('By deal', inMillions), sheet('Ledger', full)]);
    expect(paid(reading)).toEqual([
      'Ledger 4 2022-04-14 -18512345.67 Trial Cedar Holdings',
      'Ledger 5 2022-11-03 -12000000.00 Trial Larkspur Software',
      'Ledger 6 2023-06-30 925410.02 Trial Cedar Holdings',
    ]);
    expect(saidLines(sheetOf(reading, 'By deal'))).toEqual([
      'note: Its 3 payments stand on "Ledger" as well, with the same days and amounts but for rounding, so they are read once, from there. If they are payments of their own, say that this sheet holds cash flows.',
    ]);
    // What no rounding explains is another payment.
    const other = inMillions.replace('18.5', '18.6');
    expect(readSheets([sheet('By deal', other), sheet('Ledger', full)]).rows).toHaveLength(4);
    // An export in full that names nobody gives way to the statement, and says what is lost.
    const bare = full.replace(/ \| (?:Company|Trial \w+ \w+) +/g, '');
    const both = readSheets([sheet('By deal', inMillions), sheet('Bank', bare)]);
    expect(usedOf(both)).toEqual(['By deal']);
    expect(saidLines(sheetOf(both, 'Bank'))).toEqual([
      'warning: Its 3 payments stand on "By deal" as well, with the same days and amounts but for rounding, so they are read once, from there. The amounts are in full here, and rounded there. If they are payments of their own, say that this sheet holds cash flows.',
    ]);
  });

  it('leave a slip to be seen', () => {
    const slip = ALL.replace('925,000', '952,000');
    const reading = readSheets([sheet('All flows', ALL), sheet('All flows (2)', slip)]);
    expect(reading.rows).toHaveLength(6);
    expect(saidLines(sheetOf(reading, 'All flows (2)'))).toContain(
      'warning: Row 6 has 952,000.00 where row 6 of "All flows" has 925,000.00, for the same investment on the same day. Both are read: if one of the two is a slip, leave that row out.',
    );
  });

  it('leave the value at the end of a page to be read', () => {
    const worked = `
    Trial Cedar Holdings (USD)

    Date       | Cash flow
    2022-04-14 | -18,500,000
    2023-06-30 | 925,000
    2025-03-28 | 3,400,000
    2026-09-30 | 24,000,000
    IRR        | 9.1%
    `;
    const reading = readSheets([sheet('All flows', ALL), sheet('Cedar IRR', worked)]);
    expect(usedOf(reading)).toEqual(['All flows', 'Cedar IRR, our value']);
    expect(saidLines(sheetOf(reading, 'Cedar IRR'))[1]).toContain(
      'note: Row 7 is none of them. It is the last amount of a list with a return worked out under it',
    );
    expect(saidLines(sheetOf(reading, 'Cedar IRR'))[1]).toMatch(
      /"Cedar IRR, our value" reads it\.$/,
    );
  });

  it('are the same however a name, a sign or a column of its own is written', () => {
    const own = readSheets([
      sheet('Ledger', ALL),
      sheet(
        'Cedar',
        `
        Trial Cedar Holdings, L.P. (USD)

        Date       | Paid in     | Distributed
        2022-04-14 | 18,500,000  |
        2023-06-30 |             | 925,000
        2025-03-28 |             | 3,400,000
        `,
      ),
    ]);
    expect(usedOf(own)).toEqual(['Ledger']);
    const signed = readSheets([
      sheet('Ledger', ALL),
      sheet(
        'Cedar',
        `
        Trial Cedar Holdings (USD)

        Date       | Cash flow
        2022-04-14 | (18,500,000)
        2023-06-30 | 925,000
        2025-03-28 | 3,400,000
        `,
      ),
    ]);
    expect(usedOf(signed)).toEqual(['Ledger']);
  });

  it('are read once where several lists cut them their own way', () => {
    const cut = (title: string, ...rows: string[]): string =>
      `${title}\nCompany | Vehicle | Date | Amount\n${rows.join('\n')}`;
    const larch = 'Mock Larch Aerospace | Sample Beach Co-Invest II | 2024-06-14 | 9450000';
    const elm = 'Trial Elm Insurance Services | Sample Beach Co-Invest I | 2025-02-20 | 14600000';
    const ivy = 'Demo Ivy Packaging | Sample Beach Co-Invest I | 2025-05-12 | 1100000';
    const fir = 'Trial Fir Components | Sample Beach Co-Invest II | 2026-04-17 | -350000';
    const reading = readSheets([
      sheet('By investment', cut('Cash flows by investment, USD', larch, elm, fir)),
      sheet('Activity', cut('Investment activity since 2024, USD', larch, ivy, fir)),
      sheet('Calls and distributions', cut('Calls and distributions, USD', larch, elm, fir)),
    ]);
    expect(paid(reading)).toEqual([
      'By investment 3 2024-06-14 9450000.00 Mock Larch Aerospace',
      'By investment 4 2025-02-20 14600000.00 Trial Elm Insurance Services',
      'By investment 5 2026-04-17 -350000.00 Trial Fir Components',
      'Activity 4 2025-05-12 1100000.00 Demo Ivy Packaging',
    ]);
  });

  it('are read once where one sheet goes on from the last day of another', () => {
    const quarter = (...rows: string[]): string =>
      `Date | Company | Type | Amount\n${rows.join('\n')}`;
    const last = '2026-06-30 | Trial Cedar Holdings | Distribution | 925,000';
    const reading = readSheets([
      sheet('Flows Q2', quarter('2026-04-14 | Trial Alder Foods | Contribution | 5,000,000', last)),
      sheet('Flows Q3', quarter(last, '2026-08-20 | Trial Alder Foods | Contribution | 250,000')),
    ]);
    expect(paid(reading)).toEqual([
      'Flows Q2 2 2026-04-14 5000000.00 Trial Alder Foods',
      'Flows Q2 3 2026-06-30 925000.00 Trial Cedar Holdings',
      'Flows Q3 3 2026-08-20 250000.00 Trial Alder Foods',
    ]);
  });
});

describe('payments of an export and of the statement that was built from it', () => {
  const EXPORT = `
  Date       | Details     | Amount
  2022-04-14 | Wire 201    | -18,500,000
  2022-11-03 | Wire 202    | -12,000,000
  2023-06-30 | Receipt 117 | 925,000
  2024-02-09 | Wire 230    | -2,500,000
  2025-03-28 | Receipt 131 | 3,400,000
  `;

  it('are read from the statement, which says whose they are', () => {
    const reading = readSheets([sheet('Bank export', EXPORT), sheet('Statement', ALL)]);
    expect(usedOf(reading)).toEqual(['Statement']);
    expect(reading.rows).toHaveLength(5);
    expect(saidLines(sheetOf(reading, 'Bank export'))).toEqual([
      'warning: Its 5 payments stand on "Statement" as well, with the same days and amounts, so they are read once, from there. If they are payments of their own, say that this sheet holds cash flows.',
    ]);
  });

  it('leave what only the export has, which is asked about as before', () => {
    const more = `${EXPORT.trim()}\n2025-04-01 | Wire 260 | -12,500`;
    const reading = readSheets([sheet('Bank export', more), sheet('Statement', ALL)]);
    expect(paid(reading).filter((one) => one.startsWith('Bank'))).toEqual([
      'Bank export 7 2025-04-01 -12500.00 nobody',
    ]);
    expect(sheetOf(reading, 'Bank export').needs.map(({ field }) => field)).toEqual(['company']);
  });
});

describe('payments that are not the same', () => {
  const count = (...grids: BookGrid[]): number => readSheets(grids).rows.length;
  const list = (...rows: string[]): string => `Date | Company | Type | Amount\n${rows.join('\n')}`;

  it('are two on one list, and on the page that has both of them', () => {
    const twice = `${ALL.trim()}\n2025-03-28 | Trial Cedar Holdings | Distribution | 3,400,000`;
    expect(count(sheet('All flows', twice))).toBe(6);
    const page = `${CEDAR.trim()}\n2025-03-28 | Distribution | 3,400,000`;
    expect(count(sheet('All flows', twice), sheet('Cedar', page))).toBe(6);
    // The page knows of two where the list has one.
    expect(count(sheet('All flows', ALL), sheet('Cedar', page))).toBe(6);
  });

  it('are what a client pays in and what its vehicle pays on', () => {
    const client = (rows: string): string => `Date | Client | Fund | Type | Amount\n${rows}`;
    const vehicle =
      'Date | Fund | Type | Amount\n2024-06-28 | Trial Northgate Buyout IV | Capital call | 6,000,000';
    expect(
      count(
        sheet('By vehicle', vehicle),
        sheet(
          'By client',
          client(
            '2024-06-28 | Demo Teachers Pension | Trial Northgate Buyout IV | Capital call | 6,000,000',
          ),
        ),
      ),
    ).toBe(2);
  });

  it('are those of two funds that called on the same days', () => {
    const fund = (name: string): string =>
      `${name}\n\nDate | Type | Amount\n2018-05-15 | Capital call | 4,000,000\n2019-06-28 | Capital call | 5,500,000\n2021-12-15 | Distribution | 6,200,000`;
    expect(
      count(
        sheet('Ridgeline VI', fund('Example Ridgeline Fund VI')),
        sheet('Northgate IV', fund('Trial Northgate Buyout IV')),
      ),
    ).toBe(6);
    // Two sister funds are called together, and the tab alone says which of them it is.
    expect(
      count(
        sheet('Ridgeline VI-A', fund('Example Ridgeline Fund VI-A')),
        sheet(
          'Ridgeline VI-B',
          'Date | Type | Amount\n2018-05-15 | Capital call | 4,000,000\n2019-06-28 | Capital call | 5,500,000\n2021-12-15 | Distribution | 6,200,000',
        ),
      ),
    ).toBe(6);
  });

  it('are those of two vehicles that share each deal in halves', () => {
    const half = list(
      '2022-04-14 | Trial Cedar Holdings | Contribution | 9,250,000',
      '2023-06-30 | Trial Cedar Holdings | Distribution | 462,500',
      '2022-11-03 | Trial Larkspur Software | Contribution | 6,000,000',
    );
    for (const [one, other] of [
      ['Sample Beach Co-Invest I', 'Sample Beach Co-Invest II'],
      ['Co-Invest I', 'Co-Invest II'],
      ['CI I', 'CI II'],
    ] as const) {
      const reading = readSheets([sheet(one, half), sheet(other, half)]);
      expect(reading.rows, other).toHaveLength(6);
      // Their tabs say what they are, so there is nothing to ask.
      expect(saidLines(sheetOf(reading, other)).join(' '), other).not.toContain('as well');
    }
    // One tab alone names a vehicle: that is worth a look.
    const unsure = readSheets([sheet('Cash flows', half), sheet('Cash flows CI II', half)]);
    expect(unsure.rows).toHaveLength(6);
    expect(saidLines(sheetOf(unsure, 'Cash flows CI II'))).toContain(
      'warning: Its 3 payments stand on "Cash flows" as well, with the same days and amounts, and both are read. If they are the same, leave them out on one of the two.',
    );
    const titled = (name: string): string => `${name}, all payments\n\n${half}`;
    expect(
      count(
        sheet('Flows 1', titled('Sample Beach Co-Invest I, L.P.')),
        sheet('Flows 2', titled('Sample Beach Co-Invest II, L.P.')),
      ),
    ).toBe(6);
  });

  it('differ in what they are, in their currency, their day or a cent', () => {
    const one = '2025-03-28 | Trial Cedar Holdings | Distribution | 3,400,000';
    for (const other of [
      '2025-03-28 | Trial Cedar Holdings | Contribution | 3,400,000',
      '2025-03-28 | Trial Cedar Holdings | Distribution | EUR 3,400,000',
      '2025-03-27 | Trial Cedar Holdings | Distribution | 3,400,000',
      '2025-03-28 | Trial Cedar Holdings | Distribution | 3,400,000.01',
      '2025-03-28 | Trial Alder Foods | Distribution | 3,400,000',
    ])
      expect(count(sheet('One', list(one)), sheet('Other', list(other))), other).toBe(2);
  });

  it('may be the same where only one of the two says whose they are, and too few tell', () => {
    const wire =
      'Date | Details | Amount\n2025-03-28 | Receipt | 3,400,000\n2025-07-01 | Wire | -90,000\n2025-07-02 | Wire | -80,000';
    const reading = readSheets([sheet('All flows', ALL), sheet('Bank', wire)]);
    expect(reading.rows).toHaveLength(8);
  });

  it('are what a person says they are', () => {
    const grids = [sheet('All flows', ALL), sheet('Cedar', CEDAR)];
    const said: BookSheetChoice[] = [{ sheet: 'Cedar', use: true, kind: 'cash_flow' }];
    const reading = readSheets(grids, said);
    expect(reading.rows).toHaveLength(8);
    expect(saidLines(sheetOf(reading, 'Cedar'))).toContain(
      'warning: Its 3 payments stand on "All flows" as well, with the same days and amounts, and both are read. If they are the same, leave them out on one of the two.',
    );
    // What is said of the list that is read takes nothing from that.
    const ofList: BookSheetChoice[] = [{ sheet: 'All flows', use: true, kind: 'cash_flow' }];
    expect(usedOf(readSheets(grids, ofList))).toEqual(['All flows']);
    // Where the list is left out, the page is what there is.
    const alone = readSheets(grids, [{ sheet: 'All flows', use: false }]);
    expect(paid(alone).map((one) => one.slice(0, 7))).toEqual(['Cedar 4', 'Cedar 5', 'Cedar 6']);
  });
});
