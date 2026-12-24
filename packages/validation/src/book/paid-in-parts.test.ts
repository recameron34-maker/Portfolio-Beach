import { describe, expect, it } from 'vitest';
import type { BookFileReading, BookGrid } from './reading.js';
import { drawnSheet, readSheets, saidLines, sheetOf, skippedLines } from './fixtures.js';

/*
 * The same money once in full and once in its parts (decision 0041, D51): a call on the list of all
 * payments, and what each of our vehicles paid of it, or what of it was for fees, on another sheet.
 * Both were read, and the money counted twice. Every name is invented.
 */

const sheet = (name: string, lines: string): BookGrid => drawnSheet(name, `\n${lines.trim()}\n`);
const usedOf = (reading: BookFileReading): string[] =>
  reading.sheets.flatMap(({ name, use }) => (use ? [name] : []));
const rowsOf = (reading: BookFileReading): string[] =>
  reading.rows.map(({ sheet: name, row }) => `${name} ${row}`);
const warningsOf = (reading: BookFileReading, name: string): string[] =>
  saidLines(sheetOf(reading, name)).filter((line) => line.startsWith('warning'));

const CALLS = `
Date       | Fund                         | Type         | Amount (USD)
2026-07-15 | Sample Quay Secondaries IV   | Contribution | 950,000
2026-08-03 | Example Northgate Buyout VII | Contribution | 1,625,000
`;
const BY_VEHICLE = `
Date       | Fund                         | Vehicle                    | Type         | Amount (USD)
2026-07-15 | Sample Quay Secondaries IV   | Sample Lagoon Programme I  | Contribution | 380,000
2026-07-15 | Sample Quay Secondaries IV   | Sample Lagoon Programme II | Contribution | 570,000
2026-08-03 | Example Northgate Buyout VII | Sample Lagoon Programme I  | Contribution | 650,000
2026-08-03 | Example Northgate Buyout VII | Sample Lagoon Programme II | Contribution | 975,000
`;
const programme = (number: string, first: string, second: string): string => `
Sample Lagoon Programme ${number}
Date       | Fund                         | Type         | Amount (USD)
2026-07-15 | Sample Quay Secondaries IV   | Contribution | ${first}
2026-08-03 | Example Northgate Buyout VII | Contribution | ${second}
`;

describe('a payment that stands once in full and once in its parts', () => {
  it('is read from the sheet that says which of our vehicles paid it', () => {
    for (const grids of [
      [sheet('Calls', CALLS), sheet('By vehicle', BY_VEHICLE)],
      [sheet('By vehicle', BY_VEHICLE), sheet('Calls', CALLS)],
    ]) {
      const reading = readSheets(grids);
      expect(rowsOf(reading)).toEqual([2, 3, 4, 5].map((row) => `By vehicle ${row}`));
      expect(saidLines(sheetOf(reading, 'Calls'))).toEqual([
        'note: Its 2 payments stand in parts on "By vehicle", which add up to them, so they are read once, from there. If they are payments of their own, say that this sheet holds cash flows.',
      ]);
      expect(sheetOf(reading, 'Calls')).toMatchObject({ use: false, needs: [], fixed: [] });
    }
  });

  it('is read from the pages where each vehicle has one of its own', () => {
    const reading = readSheets([
      sheet('All calls', CALLS),
      sheet('Programme I', programme('I', '380,000', '650,000')),
      sheet('Programme II', programme('II', '570,000', '975,000')),
    ]);
    expect(usedOf(reading)).toEqual(['Programme I', 'Programme II']);
    expect(saidLines(sheetOf(reading, 'All calls'))[0]).toContain(
      'Its 2 payments stand in parts on "Programme I" and "Programme II", which add up to them, so they are read once, from there.',
    );
  });

  it('is read from the sheet with a column for each vehicle', () => {
    const reading = readSheets([
      sheet('Calls', CALLS),
      sheet(
        'By vehicle',
        `
        Capital calls by vehicle, USD
        Date       | Fund                         | Sample Lagoon Programme I | Sample Lagoon Programme II
        2026-07-15 | Sample Quay Secondaries IV   | 380,000                   | 570,000
        2026-08-03 | Example Northgate Buyout VII | 650,000                   | 975,000
        `,
      ),
    ]);
    expect(usedOf(reading)).toEqual(['By vehicle']);
    expect(reading.rows).toHaveLength(4);
  });

  it('is read from the sheet that says what of it was for fees', () => {
    const reading = readSheets([
      sheet(
        'Cash',
        `
        Sample Lagoon Programme I, cash paid and received (USD)
        Date       | Fund                       | Type         | Amount
        2026-07-15 | Sample Quay Secondaries IV | Contribution | 380,000
        2026-09-28 | Sample Quay Secondaries IV | Distribution | 2,240,000
        `,
      ),
      sheet(
        'Detail',
        `
        Sample Lagoon Programme I, what each payment was for (USD)
        Date       | Fund                       | Type              | Amount
        2026-07-15 | Sample Quay Secondaries IV | Contribution      | 350,000
        2026-07-15 | Sample Quay Secondaries IV | Management fee    | 30,000
        2026-09-28 | Sample Quay Secondaries IV | Return of capital | 1,500,000
        2026-09-28 | Sample Quay Secondaries IV | Gain              | 740,000
        `,
      ),
    ]);
    expect(rowsOf(reading)).toEqual([3, 4, 5, 6].map((row) => `Detail ${row}`));
  });

  it('is what is left of a call and a distribution of one day', () => {
    const notices = sheet(
      'Notices',
      `
      Sample Lagoon Programme I, notices (USD)
      Date       | Fund                       | Type         | Amount
      2026-07-15 | Sample Quay Secondaries IV | Contribution | 380,000
      2026-07-15 | Sample Quay Secondaries IV | Distribution | 80,000
      2026-11-02 | Sample Quay Secondaries IV | Distribution | 450,000
      `,
    );
    // With a type, and by its sign alone.
    for (const wires of [
      `
      Date       | Fund                       | Type         | Amount (USD)
      2026-07-15 | Sample Quay Secondaries IV | Contribution | 300,000
      2026-11-02 | Sample Quay Secondaries IV | Distribution | 450,000
      `,
      `
      Date       | Fund                       | Amount (USD)
      2026-07-15 | Sample Quay Secondaries IV | (300,000)
      2026-11-02 | Sample Quay Secondaries IV | 450,000
      `,
    ]) {
      const reading = readSheets([sheet('Wires', wires), notices]);
      expect(usedOf(reading)).toEqual(['Notices']);
      expect(reading.rows).toHaveLength(3);
    }
  });

  it('is left out by its row where the sheet has payments of its own', () => {
    const more = `${CALLS.trim()}\n2026-10-01 | Trial Cove Growth III | Contribution | 200,000`;
    const reading = readSheets([sheet('Calls', more), sheet('By vehicle', BY_VEHICLE)]);
    expect(rowsOf(reading)).toEqual(['Calls 4', ...[2, 3, 4, 5].map((row) => `By vehicle ${row}`)]);
    const calls = sheetOf(reading, 'Calls');
    expect(skippedLines(calls)).toEqual([
      '2: It is what rows 2 and 3 of "By vehicle" add up to, and is read once, from there.',
      '3: It is what rows 4 and 5 of "By vehicle" add up to, and is read once, from there.',
    ]);
    expect(saidLines(calls)).toContain(
      'note: 2 of its 3 payments stand in parts on "By vehicle", which add up to them, and are read once, from there.',
    );
    expect(calls.rowCount).toBe(1);
  });

  it('is read once where three sheets give it, each in more detail', () => {
    const detail = `
    Date       | Fund                         | Vehicle                    | Type           | Amount (USD)
    2026-07-15 | Sample Quay Secondaries IV   | Sample Lagoon Programme I  | Contribution   | 350,000
    2026-07-15 | Sample Quay Secondaries IV   | Sample Lagoon Programme I  | Management fee | 30,000
    2026-07-15 | Sample Quay Secondaries IV   | Sample Lagoon Programme II | Contribution   | 540,000
    2026-07-15 | Sample Quay Secondaries IV   | Sample Lagoon Programme II | Management fee | 30,000
    2026-08-03 | Example Northgate Buyout VII | Sample Lagoon Programme I  | Contribution   | 650,000
    2026-08-03 | Example Northgate Buyout VII | Sample Lagoon Programme II | Contribution   | 975,000
    `;
    const grids = [sheet('Calls', CALLS), sheet('By vehicle', BY_VEHICLE), sheet('Detail', detail)];
    for (const all of [grids, [...grids].reverse()]) {
      const reading = readSheets(all);
      expect(usedOf(reading)).toEqual(['Detail']);
      expect(reading.rows).toHaveLength(6);
      expect(saidLines(sheetOf(reading, 'By vehicle'))[0]).toContain(
        '2 of its 4 payments stand on "Detail" as well, with the same days and amounts, and 2 of its 4 payments stand in parts on "Detail", which add up to them, so they are read once, from there.',
      );
    }
  });

  it('is the same where the list is rounded, and a person hears of it where the parts are', () => {
    const millions = CALLS.replace('(USD)', '(USD m)')
      .replace('950,000', '1.0')
      .replace('1,625,000', '1.6');
    const rounded = readSheets([sheet('Calls', millions), sheet('By vehicle', BY_VEHICLE)]);
    expect(usedOf(rounded)).toEqual(['By vehicle']);
    expect(warningsOf(rounded, 'Calls')).toEqual([]);

    const thousands = BY_VEHICLE.replace('(USD)', '(USD 000)').replaceAll(/,000$/gm, '');
    const exact = CALLS.replace('950,000', '950,312.40');
    const lost = readSheets([sheet('Calls', exact), sheet('By vehicle', thousands)]);
    expect(usedOf(lost)).toEqual(['By vehicle']);
    expect(warningsOf(lost, 'Calls')[0]).toContain(
      'so they are read once, from there. The amounts are in full here, and rounded there.',
    );
  });
});

describe('a payment whose parts do not say all that it does', () => {
  const FEES = `
  Date       | Fund                       | Type           | Amount (USD)
  2026-07-15 | Sample Quay Secondaries IV | Management fee | 95,000
  `;
  const saidOf = (one: string, parts: string): string[] => {
    const reading = readSheets([sheet('Payments', one), sheet('Parts', parts)]);
    expect(usedOf(reading)).toEqual(['Payments', 'Parts']);
    return warningsOf(reading, 'Payments').filter((line) => line.includes('in parts'));
  };
  const SAID =
    'warning: Its payment stands in parts on "Parts", which add up to it, and all of it is read. If it is the same money, leave it out on one of the sheets.';

  it('is read, and a person hears that both are', () => {
    // It was a fee, and the parts say only that it was paid.
    expect(
      saidOf(
        FEES,
        `
        Date       | Fund                       | Vehicle                    | Type         | Amount (USD)
        2026-07-15 | Sample Quay Secondaries IV | Sample Lagoon Programme I  | Contribution | 38,000
        2026-07-15 | Sample Quay Secondaries IV | Sample Lagoon Programme II | Contribution | 57,000
        `,
      ),
    ).toEqual([SAID]);
    // It names the vehicle, and the parts do not.
    expect(
      saidOf(
        `
        Date       | Fund                       | Vehicle                   | Type         | Amount (USD)
        2026-07-15 | Sample Quay Secondaries IV | Sample Lagoon Programme I | Contribution | 380,000
        `,
        `
        Date       | Fund                       | Type           | Amount (USD)
        2026-07-15 | Sample Quay Secondaries IV | Contribution   | 350,000
        2026-07-15 | Sample Quay Secondaries IV | Management fee | 30,000
        `,
      ),
    ).toEqual([SAID]);
    // It gives a currency, and nothing beside the parts does.
    expect(
      saidOf(
        `
        Date       | Fund                       | Type         | Amount (EUR)
        2026-07-15 | Sample Quay Secondaries IV | Contribution | 950,000
        `,
        `
        Date       | Fund                       | Vehicle                    | Type         | Amount
        2026-07-15 | Sample Quay Secondaries IV | Sample Lagoon Programme I  | Contribution | 380,000
        2026-07-15 | Sample Quay Secondaries IV | Sample Lagoon Programme II | Contribution | 570,000
        `,
      ),
    ).toEqual([SAID]);
  });

  it('is said where one sheet splits the day by type and the other by vehicle', () => {
    const reading = readSheets([
      sheet(
        'By type',
        `
        Date       | Fund                       | Type           | Amount (USD)
        2026-07-15 | Sample Quay Secondaries IV | Contribution   | 900,000
        2026-07-15 | Sample Quay Secondaries IV | Management fee | 50,000
        `,
      ),
      sheet(
        'By vehicle',
        `
        Date       | Fund                       | Vehicle                    | Type         | Amount (USD)
        2026-07-15 | Sample Quay Secondaries IV | Sample Lagoon Programme I  | Contribution | 380,000
        2026-07-15 | Sample Quay Secondaries IV | Sample Lagoon Programme II | Contribution | 570,000
        `,
      ),
    ]);
    expect(reading.rows).toHaveLength(4);
    expect(reading.sheets.flatMap(({ name }) => warningsOf(reading, name))).toEqual([
      'warning: Its 2 payments stand in parts on "By vehicle", which add up to them, and all of it is read. If they are the same money, leave them out on one of the sheets.',
    ]);
  });

  it('is read where a person says that the sheet holds payments', () => {
    const grids = [sheet('Calls', CALLS), sheet('By vehicle', BY_VEHICLE)];
    const reading = readSheets(grids, [{ sheet: 'Calls', use: true, kind: 'cash_flow' }]);
    expect(reading.rows).toHaveLength(6);
    expect(warningsOf(reading, 'Calls')).toEqual([
      'warning: Its 2 payments stand in parts on "By vehicle", which add up to them, and all of it is read. If they are the same money, leave them out on one of the sheets.',
    ]);
    // What the parts are said to be takes nothing from that.
    const parts = readSheets(grids, [{ sheet: 'By vehicle', use: true, kind: 'cash_flow' }]);
    expect(usedOf(parts)).toEqual(['By vehicle']);
  });

  it('is of the vehicle that both sheets are called by, and else only said to be', () => {
    const [one, detail] = [
      `
      Date       | Fund                       | Type         | Amount (USD)
      2026-07-15 | Sample Quay Secondaries IV | Contribution | 380,000
      `,
      `
      Date       | Fund                       | Type           | Amount (USD)
      2026-07-15 | Sample Quay Secondaries IV | Contribution   | 350,000
      2026-07-15 | Sample Quay Secondaries IV | Management fee | 30,000
      `,
    ];
    const read = (tab: string, other: string): BookFileReading =>
      readSheets([sheet(tab, one), sheet(other, detail)]);
    expect(usedOf(read('Programme I', 'Programme I detail'))).toEqual(['Programme I detail']);
    expect(usedOf(read('Programme I', 'Detail'))).toEqual(['Programme I', 'Detail']);
    expect(warningsOf(read('Programme I', 'Detail'), 'Programme I')).toEqual([
      'warning: Its payment stands in parts on "Detail", which add up to it, and all of it is read. If it is the same money, leave it out on one of the sheets.',
    ]);
    // "Lagoon Programmes" are all of them together.
    const family = readSheets([sheet('Lagoon Programmes', CALLS), sheet('By vehicle', BY_VEHICLE)]);
    expect(usedOf(family)).toEqual(['By vehicle']);
  });
});

describe('payments that only look like the parts of another', () => {
  const [HEADS = '', QUAY = ''] = CALLS.trim().split('\n');
  const parts = (change: (lines: string) => string = (lines) => lines): string =>
    change(BY_VEHICLE.trim().split('\n').slice(0, 3).join('\n'));
  const calls = `${HEADS}\n${QUAY}`;

  it.each<[string, [string, string], [string, string]]>([
    [
      'of another day',
      ['Calls', calls],
      ['By vehicle', parts((lines) => lines.replaceAll('2026-07-15', '2026-07-31'))],
    ],
    [
      'for another investment',
      ['Calls', calls],
      [
        'By vehicle',
        parts((lines) => lines.replaceAll('Quay Secondaries IV', 'Quay Secondaries V')),
      ],
    ],
    [
      'that are off by a cent',
      ['Calls', calls],
      ['By vehicle', parts((lines) => lines.replace('570,000', '570,000.01'))],
    ],
    [
      'that moved the other way',
      ['Calls', calls],
      ['By vehicle', parts((lines) => lines.replaceAll('Contribution', 'Distribution'))],
    ],
    [
      'in another currency',
      ['Calls', calls],
      ['By vehicle', parts((lines) => lines.replace('(USD)', '(EUR)'))],
    ],
    [
      'of other vehicles than the one it names',
      [
        'Programme III',
        `
        Date       | Fund                       | Vehicle                     | Type         | Amount (USD)
        2026-07-15 | Sample Quay Secondaries IV | Sample Lagoon Programme III | Contribution | 950,000
        `,
      ],
      ['Programmes I and II', parts()],
    ],
    [
      'of other vehicles than the one its sheet is called by',
      ['Programme III', calls],
      ['Programmes I and II', parts()],
    ],
    [
      'of another vehicle, which shares each deal in halves',
      ['Programme I', `${calls}\n${QUAY.replace('950,000', '200,000')}`],
      ['Programme II', `${calls}\n${QUAY.replace('950,000', '200,000')}`],
    ],
    [
      'of clients, who pay in what the vehicle pays on',
      ['Calls', calls],
      [
        'By client',
        `
        Date       | Fund                       | Client                | Type         | Amount (USD)
        2026-07-15 | Sample Quay Secondaries IV | Demo Teachers Pension | Contribution | 380,000
        2026-07-15 | Sample Quay Secondaries IV | Mock Family Office    | Contribution | 570,000
        `,
      ],
    ],
    [
      'of which one alone is on the other sheet',
      ['Calls', calls],
      ['By vehicle', parts((lines) => lines.split('\n').slice(0, 2).join('\n'))],
    ],
    [
      'on the last day of a quarter, for nobody who is named',
      [
        'Bank',
        `
        Date       | Text     | Amount (USD)
        2026-07-15 | Wire out | (950,000)
        2026-07-20 | Wire in  | 120,000
        `,
      ],
      ['By vehicle', parts()],
    ],
  ])('%s', (_, [name, one], [other, more]) => {
    const reading = readSheets([sheet(name, one), sheet(other, more)]);
    expect(usedOf(reading)).toEqual([name, other]);
    const said = reading.sheets.flatMap((each) => saidLines(each));
    expect(said.filter((line) => /in parts|as well|a few days/.test(line))).toEqual([]);
    expect(
      reading.sheets.flatMap(skippedLines).filter((line) => line.includes('read once')),
    ).toEqual([]);
  });

  it('on the same list', () => {
    const one = `${BY_VEHICLE.trim()}\n2026-07-15 | Sample Quay Secondaries IV | Sample Lagoon Programme III | Contribution | 950,000`;
    expect(readSheets([sheet('Calls', one)]).rows).toHaveLength(5);
  });
});
