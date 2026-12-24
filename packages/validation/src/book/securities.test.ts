import { describe, expect, it } from 'vitest';
import { gridOfLines, SENT_EXPLAINS, SENT_SHEETS } from './entry-workbook.sent.js';
import {
  codesOf,
  dateCell,
  drawnSheet,
  gridOf,
  readSheets,
  rowLines,
  saidLines,
  sheetOf,
  skippedLines,
} from './fixtures.js';
import { bookField } from './kinds.js';
import { positionsOf } from './positions.js';
import type { Filled, PositionLine } from './positions.js';
import type { BookFileReading } from './reading.js';
import { isSecurity, withoutSecurity } from './securities.js';

/*
 * A schedule that goes by security, or by purchase: several lines for one position (decision
 * 0041, D7). The record keeps a position by company, so its lines are added up, and said to be.
 */

const TITLES = [
  ['Sample Beach Co-Invest I, L.P.'],
  ['Schedule of investments, September 30, 2026'],
];
const AROUND = 'asOf 2026-09-30, vehicle Sample Beach Co-Invest I, L.P., currency USD';
const rowSays = ({ rows }: BookFileReading): string[] =>
  rows.flatMap(({ row, findings }) => saidLines({ findings }).map((line) => `${row} ${line}`));

describe('the name of a security', () => {
  it('is told from the name of a company', () => {
    for (const name of [
      'Common',
      'Class A Common Stock',
      'Series B Preferred Stock',
      'Series B',
      'Common Units',
      'LLC interests',
      'Warrants, expiring 2030',
      '8.0% Convertible Note, due 6/30/2028',
      'First lien term loan',
      'Preferred equity',
      'Shareholder loan',
      'Follow-on',
    ])
      expect(isSecurity(name), name).toBe(true);
    for (const name of [
      'Trial Cedar Holdings',
      'Common Sense Software',
      'Preferred Care Group',
      'Trial Equity Partners III',
      'Example Growth, L.P.',
      'Class Act Foods',
      'Term',
      '12',
      '',
    ])
      expect(isSecurity(name), name).toBe(false);
  });

  it('is cut off a company behind a mark, and nothing else is', () => {
    const cut = (text: string): string | null => {
      const found = withoutSecurity(text);
      return found === null ? null : `${found.name} | ${found.security}`;
    };
    expect(cut('Trial Cedar Holdings, Inc. - Class A Common Stock')).toBe(
      'Trial Cedar Holdings, Inc. | Class A Common Stock',
    );
    expect(cut('Trial Cedar Holdings (Series B Preferred)')).toBe(
      'Trial Cedar Holdings | Series B Preferred',
    );
    expect(cut('Trial Oak, LLC, 8% Note, due 2028')).toBe('Trial Oak, LLC | 8% Note, due 2028');
    expect(cut('Trial Oak Group: follow-on')).toBe('Trial Oak Group | follow-on');
    expect(cut('Trial Oak, LLC')).toBeNull();
    expect(cut('Trial Oak (formerly Trial Elm)')).toBeNull();
    expect(cut('Common Stock')).toBeNull();
  });
});

describe('a schedule by security', () => {
  it('has the company over its securities', () => {
    const reading = readSheets(
      gridOf('SOI', [
        ...TITLES,
        ['Investment', 'Shares / Par', 'Cost', 'Fair Value'],
        ['Trial Cedar Holdings'],
        ['Class A Common Stock', '1,250,000', '9,000,000', '14,000,000'],
        ['Series B Preferred Stock', '350,000', '3,500,000', '4,750,000'],
        ['Total Trial Cedar Holdings', '', '12,500,000', '18,750,000'],
        ['Trial Oak Group'],
        ['Common Units', '10,000', '10,000,000', '12,500,000'],
        ['8.0% Convertible Note, due 6/30/2028', '2,000,000', '2,000,000', '2,000,000'],
        ['Trial Birch Group', '100', '7,000,000', '6,250,000'],
        ['Total investments', '', '31,500,000', '39,500,000'],
      ]),
    );
    const sheet = sheetOf(reading);
    expect(sheet.needs).toEqual([]);
    expect(rowLines(reading)).toEqual([
      `5 holding: company Trial Cedar Holdings A4, cost 12500000.00 C5:C6, value 18750000.00 D5:D6, ${AROUND}`,
      `9 holding: company Trial Oak Group A8, cost 12000000.00 C9:C10, value 14500000.00 D9:D10, ${AROUND}`,
      `11 holding: company Trial Birch Group A11, cost 7000000.00 C11, value 6250000.00 D11, ${AROUND}`,
    ]);
    expect(rowSays(reading)).toEqual([
      '5 note: Rows 5 and 6 are added up as one position: "Class A Common Stock" and "Series B Preferred Stock".',
      '9 note: Rows 9 and 10 are added up as one position: "Common Units" and "8.0% Convertible Note, due 6/30/2028".',
    ]);
    expect(skippedLines(sheet)).toEqual([
      '1: It stands over the table.',
      '2: It stands over the table.',
      '4: It is the heading of the rows under it, and gives their company.',
      '6: It is another line of the position on row 5, and is added to it.',
      '7: It is a total of other rows.',
      '8: It is the heading of the rows under it, and gives their company.',
      '10: It is another line of the position on row 9, and is added to it.',
      '12: It is a total of other rows.',
    ]);
    expect(sheet.totals.every(({ agrees }) => agrees)).toBe(true);
    expect(sheet.rowCount).toBe(3);
    expect(saidLines(sheet)).toContain(
      'note A3: Column A, "Investment", names the securities under each company, and the rows of one company are added up.',
    );
  });

  it('has the company once, on the first of its lines', () => {
    const reading = readSheets(
      gridOf('SOI by security', [
        ...TITLES,
        ['Portfolio Company', 'Sponsor', 'Security', 'Cost', 'Fair Value'],
        ['Trial Cedar Holdings', 'Example Partners', 'Class A Common', '9,000,000', '14,000,000'],
        ['', '', 'Series B Preferred', '3,500,000', '4,750,000'],
        ['Trial Oak Group', 'Sample Capital', 'Common Units', '10,000,000', '12,500,000'],
        ['Trial Birch Group', 'Sample Capital', 'Common Units', '7,000,000', '6,250,000'],
        ['Total', '', '', '29,500,000', '37,500,000'],
      ]),
    );
    expect(rowLines(reading)).toEqual([
      `4 holding: company Trial Cedar Holdings A4, sponsor Example Partners B4, cost 12500000.00 D4:D5, value 18750000.00 E4:E5, ${AROUND}`,
      `6 holding: company Trial Oak Group A6, sponsor Sample Capital B6, cost 10000000.00 D6, value 12500000.00 E6, ${AROUND}`,
      `7 holding: company Trial Birch Group A7, sponsor Sample Capital B7, cost 7000000.00 D7, value 6250000.00 E7, ${AROUND}`,
    ]);
    const said = saidLines(sheetOf(reading));
    for (const line of [
      'note C3: Column C, "Security", is not read: it says which security each row is, and the rows of one company are added up.',
      'note: Column A gives a company once over its securities: a blank cell is read as the one above it.',
    ])
      expect(said).toContain(line);
  });

  it('has the company on every line, and other vehicles stay apart', () => {
    const day = dateCell('2026-09-30');
    const [first, later] = [dateCell('2021-03-15'), dateCell('2022-07-01')];
    const reading = readSheets(
      gridOf('Holdings', [
        [
          'Company',
          'Vehicle',
          'Security',
          'Investment date',
          'Cost',
          'Fair value',
          'MOIC',
          'As of',
        ],
        ['Trial Cedar', 'Sample Beach I', 'Preferred', later, '3500000', '4750000', '1.36', day],
        ['Trial Cedar', 'Sample Beach II', 'Common', later, '3500000', '4750000', '1.36', day],
        ['Trial Cedar', 'Sample Beach I', 'Common', first, '9000000', '14000000', '1.56', day],
      ]),
    );
    expect(rowLines(reading)).toEqual([
      '2 holding: company Trial Cedar A2, vehicle Sample Beach I B2, entryDate 2021-03-15 D4, cost 12500000.00 E2, E4, value 18750000.00 F2, F4, statedMultiple none, asOf 2026-09-30 H2, currency USD',
      '3 holding: company Trial Cedar A3, vehicle Sample Beach II B3, entryDate 2022-07-01 D3, cost 3500000.00 E3, value 4750000.00 F3, statedMultiple 1.36 G3, asOf 2026-09-30 H3, currency USD',
    ]);
    expect(rowSays(reading)).toEqual([
      '2 note: Rows 2 and 4 are added up as one position: "Preferred" and "Common".',
      '2 note: The stated multiple is given line by line, so none is read for the position.',
    ]);
  });

  it('has the company in the column that names companies, also where it is named less often', () => {
    // The company stands on the first of its lines and on its total, the security on every line.
    const reading = readSheets(
      gridOf('30 Sep 2026', [
        ['Cost and fair value by security, Sample Beach Co-Invest I, L.P.'],
        ['September 30, 2026, USD'],
        [],
        ['Investment', 'Security', 'Bought', 'Cost', 'Fair value'],
        [
          'Trial Cedar Holdings',
          'Class A units',
          dateCell('2022-04-14'),
          '14,500,000',
          '26,900,000',
        ],
        ['', 'Class B preferred', dateCell('2022-04-14'), '2,000,000', '2,900,000'],
        ['Trial Cedar Holdings total', '', '', '16,500,000', '29,800,000'],
        ['Demo Foundry Group', 'Common shares', dateCell('2023-09-18'), '12,000,000', '16,000,000'],
        ['', 'Common shares', dateCell('2024-02-09'), '2,500,000', '3,250,000'],
        ['Demo Foundry Group total', '', '', '14,500,000', '19,250,000'],
        ['Total', '', '', '31,000,000', '49,050,000'],
      ]),
    );
    const sheet = sheetOf(reading);
    expect(sheet.columns.map(({ letter, field }) => `${letter} ${field ?? '-'}`)).toEqual([
      'A company',
      'B -',
      'C entryDate',
      'D cost',
      'E value',
    ]);
    expect(rowLines(reading)).toEqual([
      `5 holding: company Trial Cedar Holdings A5, entryDate 2022-04-14 C5, cost 16500000.00 D5:D6, value 29800000.00 E5:E6, ${AROUND}`,
      `8 holding: company Demo Foundry Group A8, entryDate 2023-09-18 C8, cost 14500000.00 D8:D9, value 19250000.00 E8:E9, ${AROUND}`,
    ]);
    expect(rowSays(reading).filter((line) => line.includes('error'))).toEqual([]);
  });

  it('can have a line for the company with its securities under it', () => {
    const rows = (cost: string): string[][] => [
      ...TITLES,
      ['Investment', 'Cost', 'Fair Value'],
      ['Trial Cedar Holdings', cost, '18,750,000'],
      ['Class A Common Stock', '9,000,000', '14,000,000'],
      ['Series B Preferred Stock', '3,500,000', '4,750,000'],
      ['Trial Oak Group', '10,000,000', '12,500,000'],
      ['Common Units', '10,000,000', '12,500,000'],
    ];
    const reading = readSheets(gridOf('SOI', rows('12,500,000')));
    const oak = `7 holding: company Trial Oak Group A7, cost 10000000.00 B7, value 12500000.00 C7, ${AROUND}`;
    expect(rowLines(reading)).toEqual([
      `4 holding: company Trial Cedar Holdings A4, cost 12500000.00 B4, value 18750000.00 C4, ${AROUND}`,
      oak,
    ]);
    expect(rowSays(reading)).toEqual([]);
    expect(skippedLines(sheetOf(reading)).slice(2)).toEqual([
      '5: It is one security of the position on row 4, which has it added up already.',
      '6: It is one security of the position on row 4, which has it added up already.',
      '8: It is one security of the position on row 7, which has it added up already.',
    ]);

    // A line that does not add up holds the position until one of the two is left out.
    const wrong = gridOf('SOI', rows('12,000,000'));
    expect(rowSays(readSheets(wrong))).toEqual([
      '4 error B4: Row 4 gives a cost of 12,000,000.00, and its securities on rows 5 and 6 add up to 12,500,000.00. Leave out row 4 or the rows under it, whichever is wrong.',
    ]);
    const without = (...leaveOut: number[]): string | undefined =>
      rowLines(readSheets(wrong, [{ sheet: 'SOI', use: true, leaveOut }]))[0];
    expect(without(4)).toBe(
      `5 holding: company Trial Cedar Holdings A4, cost 12500000.00 B5:B6, value 18750000.00 C5:C6, ${AROUND}`,
    );
    expect(without(5, 6)).toBe(
      `4 holding: company Trial Cedar Holdings A4, cost 12000000.00 B4, value 18750000.00 C4, ${AROUND}`,
    );
  });

  it('has the company in the title alone, over nothing but its securities', () => {
    const list = drawnSheet(
      'Position',
      `
Trial Cedar Labs, our position at September 30, 2026 (USD) | | |
Vehicle: Sample Beach Co-Invest I | | |
Security | Shares held | Cost | Fair value
Common | 100,000 | 1,000,000 | 1,400,000
Series A Preferred | 250,000 | 2,500,000 | 3,100,000
Total | | 3,500,000 | 4,500,000
`,
    );
    const reading = readSheets(list);
    expect(rowLines(reading)).toEqual([
      '4 holding: cost 3500000.00 C4:C5, value 4500000.00 D4:D5, asOf 2026-09-30, vehicle Sample Beach Co-Invest I, company Trial Cedar Labs, currency USD',
    ]);
    expect(rowSays(reading)).toEqual([
      '4 note: Rows 4 and 5 are added up as one position: "Common" and "Series A Preferred".',
    ]);
    expect(saidLines(sheetOf(reading))).toContain(
      'note A3: Column A, "Security", is not read: it says which security each row is, and the rows of one company are added up.',
    );
    // The same on its side has the total of them in a column.
    const side = drawnSheet(
      'Position',
      `
Trial Cedar Labs, our position at September 30, 2026 (USD) | | |
Vehicle: Sample Beach Co-Invest I | | |
 | Common | Series A Preferred | Total
Cost | 1,000,000 | 2,500,000 | 3,500,000
Fair value | 1,400,000 | 3,100,000 | 4,500,000
`,
    );
    expect(rowLines(readSheets(side))).toEqual([
      '4 holding: cost 3500000.00 D4, value 4500000.00 D5, asOf 2026-09-30, vehicle Sample Beach Co-Invest I, company Trial Cedar Labs, currency USD',
    ]);
    const parts = {
      ...side,
      rows: side.rows.map((row) => row.filter((_, column) => column < 3)),
    };
    const alone = readSheets(parts);
    expect(rowLines(alone)).toEqual([
      '3 holding: cost 3500000.00 B4:C4, value 4500000.00 B5:C5, asOf 2026-09-30, vehicle Sample Beach Co-Invest I, company Trial Cedar Labs, currency USD',
    ]);
    expect(rowSays(alone)).toEqual([
      '3 note: The 2 entries on row 3 are added up as one position: "Common" and "Series A Preferred".',
    ]);
    // One that lacks a figure is said to, and no cell of another figure is pointed at for it.
    const lacking = readSheets(
      drawnSheet(
        'Position',
        `
Trial Cedar Labs, our position at September 30, 2026 (USD) | | |
Vehicle: Sample Beach Co-Invest I | | |
 | Common | Series A Preferred | Series B Preferred
Cost | | 2,500,000 | 1,000,000
Fair value | 1,400,000 | 3,100,000 | 1,000,000
`,
      ),
    );
    expect(rowSays(lacking)).toEqual([
      '3 note: The 3 entries on row 3 are added up as one position: "Common", "Series A Preferred" and "Series B Preferred".',
      '3 warning: One of the 3 entries on row 3 gives no cost, so the cost added up is without it.',
    ]);
  });

  it('is no position of ours where nothing says what we paid for the securities', () => {
    const reading = readSheets(
      drawnSheet(
        'Classes',
        `
Trial Cedar Labs | |
Vehicle: Sample Beach Co-Invest I | |
Security | Fully diluted % | Value
Common | 40% | 1,000,000
Series A Preferred | 60% | 2,000,000
`,
      ),
    );
    expect(rowSays(reading)).toContain(
      '4 error: Row 4 has values and does not say which company they are of.',
    );
  });

  describe('with a line for the company that leaves figures to its securities', () => {
    const HEADINGS = ['Investment', 'Sector', 'Close date', 'Cost', 'Fair Value'];
    const CEDAR =
      'company Trial Cedar Holdings A4, sector sector.software B4, entryDate 2021-03-15 C4';

    it('has them added up on that line', () => {
      const reading = readSheets(
        gridOf('SOI', [
          ...TITLES,
          HEADINGS,
          ['Trial Cedar Holdings', 'Software', '2021-03-15', '', ''],
          ['Class A Common Stock', '', '', '9,000,000', '14,000,000'],
          ['Series B Preferred Stock', '', '', '3,500,000', '4,750,000'],
          ['Trial Oak Group', 'Healthcare', '2022-06-30', '10,000,000', ''],
          ['Common Units', '', '', '10,000,000', '12,500,000'],
          ['Total', '', '', '22,500,000', '31,250,000'],
        ]),
      );
      const sheet = sheetOf(reading);
      expect(rowLines(reading)).toEqual([
        `4 holding: ${CEDAR}, cost 12500000.00 D5:D6, value 18750000.00 E5:E6, ${AROUND}`,
        `7 holding: company Trial Oak Group A7, sector sector.healthcare B7, entryDate 2022-06-30 C7, cost 10000000.00 D7, value 12500000.00 E8, ${AROUND}`,
      ]);
      expect(rowSays(reading)).toEqual([
        '4 note: Row 4 does not give the cost and the value itself: they are added up from its securities on rows 5 and 6.',
        '7 note: Row 7 does not give the value itself: it is read from its security on row 8.',
      ]);
      expect(skippedLines(sheet).slice(2)).toEqual([
        '5: It is one security of the position on row 4, and is added to it.',
        '6: It is one security of the position on row 4, and is added to it.',
        '8: It is one security of the position on row 7, and is added to it.',
        '9: It is a total of other rows.',
      ]);
      // No row is without figures, and the total has every amount once.
      expect(sheet.totals.map(({ added, agrees }) => [added, agrees])).toEqual([
        ['22500000.00', true],
        ['31250000.00', true],
      ]);
      expect(saidLines(sheet)).toEqual([
        'note A3: Column A, "Investment", names the securities under each company, and the rows of one company are added up.',
        'note: The file names no currency, so its amounts are read as USD, the currency of the book.',
      ]);
    });

    it('has the company in a column of its own, and its day among the securities', () => {
      const reading = readSheets(
        gridOf('Holdings', [
          ...TITLES,
          ['Company', 'Security', 'Close date', 'Cost', 'Fair Value'],
          ['Trial Cedar', '', '', '12,500,000', ''],
          ['Trial Cedar', 'Series B Preferred', '2022-07-01', '3,500,000', '4,750,000'],
          ['Trial Cedar', 'Class A Common', '2021-03-15', '9,000,000', '14,000,000'],
        ]),
      );
      expect(rowLines(reading)).toEqual([
        `4 holding: company Trial Cedar A4, entryDate 2021-03-15 C6, cost 12500000.00 D4, value 18750000.00 E5:E6, ${AROUND}`,
      ]);
    });

    it('says whose they are and as of when for its securities, which nobody is asked', () => {
      const reading = readSheets(
        gridOf('SOI', [
          ['Investment', 'Vehicle', 'As of', 'Cost', 'Fair Value'],
          ['Trial Cedar Holdings', 'Sample Beach Co-Invest I', '2026-09-30', '', ''],
          ['Class A Common Stock', '', '', '9,000,000', '14,000,000'],
          ['Series B Preferred Stock', '', '', '3,500,000', '4,750,000'],
          ['Trial Oak Group', 'Sample Beach Co-Invest I', '2026-09-30', '10,000,000', '12,500,000'],
        ]),
      );
      expect(sheetOf(reading).needs).toEqual([]);
      expect(rowLines(reading).map((line) => line.split(', currency')[0])).toEqual([
        '2 holding: company Trial Cedar Holdings A2, vehicle Sample Beach Co-Invest I B2, asOf 2026-09-30 C2, cost 12500000.00 D3:D4, value 18750000.00 E3:E4',
        '5 holding: company Trial Oak Group A5, vehicle Sample Beach Co-Invest I B5, asOf 2026-09-30 C5, cost 10000000.00 D5, value 12500000.00 E5',
      ]);
    });

    it('is not added up across currencies', () => {
      const reading = readSheets(
        gridOf('SOI', [
          ...TITLES,
          ['Investment', 'Close date', 'Currency', 'Cost', 'Fair Value'],
          ['Trial Cedar Holdings', '2021-03-15', '', '', ''],
          ['Class A Common Stock', '', 'USD', '9,000,000', '14,000,000'],
          ['Series B Preferred Stock', '', 'EUR', '3,500,000', '4,750,000'],
        ]),
      );
      const said =
        'error: Rows 4 to 6 are lines of one position in USD and EUR, so they cannot be added up. Give the position on one row, in one currency.';
      expect(rowSays(reading).filter((line) => line.includes('one position'))).toEqual([
        `4 ${said}`,
        `5 ${said}`,
        `6 ${said}`,
      ]);
      expect(sheetOf(reading).skipped.map(({ row }) => row)).toEqual([1, 2]);
    });
  });

  it('is counted once in a total, where the company has a line over its securities', () => {
    const sheet = sheetOf(
      readSheets(
        gridOf('SOI', [
          ...TITLES,
          ['Investment', 'Cost', 'Fair Value'],
          ['Trial Cedar Holdings', '12,500,000', '18,750,000'],
          ['Class A Common Stock', '9,000,000', '14,000,000'],
          ['Series B Preferred Stock', '3,500,000', '4,750,000'],
          ['Trial Oak Group', '10,000,000', '12,500,000'],
          ['Common Units', '10,000,000', '12,500,000'],
          ['Total', '22,500,000', '31,250,000'],
        ]),
      ),
    );
    expect(sheet.totals.map(({ added, agrees }) => [added, agrees])).toEqual([
      ['22500000.00', true],
      ['31250000.00', true],
    ]);
    expect(sheet.findings.map(({ code }) => code)).not.toContain('total_disagrees');
  });

  it('can have the security behind the name of the company', () => {
    const reading = readSheets(
      gridOf('Holdings', [
        ...TITLES,
        ['Company', 'Cost', 'Fair Value'],
        ['Trial Cedar Holdings, Inc. - Common Stock', '9,000,000', '14,000,000'],
        ['Trial Cedar Holdings, Inc. - Series B Preferred', '3,500,000', '4,750,000'],
        ['Trial Oak Group', '10,000,000', '12,500,000'],
      ]),
    );
    expect(rowLines(reading)).toEqual([
      `4 holding: company Trial Cedar Holdings, Inc. A4, cost 12500000.00 B4:B5, value 18750000.00 C4:C5, ${AROUND}`,
      `6 holding: company Trial Oak Group A6, cost 10000000.00 B6, value 12500000.00 C6, ${AROUND}`,
    ]);
    expect(saidLines(sheetOf(reading))).toContain(
      'note: Column A: The words "Common Stock" after "Trial Cedar Holdings, Inc." say which security it is, and are left off the name. 1 more cell is like it.',
    );
  });
});

describe('the lines of one position', () => {
  const HEADINGS = [
    'Company',
    'Vehicle',
    'Security',
    'Investment date',
    'Cost',
    'Fair value',
    'As of',
  ];
  const day = dateCell('2026-09-30');
  const line = (
    security: string,
    date: string,
    cost: string,
    value: string,
    vehicle = 'Sample Beach I',
  ) => ['Trial Cedar', vehicle, security, date === '' ? '' : dateCell(date), cost, value, day];

  it('can be purchases at different dates, and that is worth a look', () => {
    const reading = readSheets(
      gridOf('Holdings', [
        HEADINGS,
        line('', '2021-03-15', '9000000', '14000000'),
        line('', '2022-07-01', '3500000', '4750000'),
      ]),
    );
    expect(rowLines(reading)).toEqual([
      '2 holding: company Trial Cedar A2, vehicle Sample Beach I B2, entryDate 2021-03-15 D2, cost 12500000.00 E2:E3, value 18750000.00 F2:F3, asOf 2026-09-30 G2, currency USD',
    ]);
    expect(rowSays(reading)).toEqual([
      '2 warning: Rows 2 and 3 are added up as one position, because they give two investment dates: 2021-03-15 and 2022-07-01. Leave one out if it is not a purchase of its own.',
    ]);
  });

  it('are left as they are when nothing tells them apart', () => {
    const reading = readSheets(
      gridOf('Holdings', [
        HEADINGS,
        line('Common', '2021-03-15', '9000000', '14000000'),
        line('Common', '2021-03-15', '3500000', '4750000'),
      ]),
    );
    expect(reading.rows.map(({ row }) => row)).toEqual([2, 3]);
    expect(rowSays(reading)).toEqual([]);
  });

  it('say what one of them lacks, and are not added up across currencies', () => {
    const lacking = readSheets(
      gridOf('Holdings', [
        HEADINGS,
        line('Common', '2021-03-15', '9000000', '14000000'),
        line('Warrants', '', '', '250000'),
      ]),
    );
    expect(rowLines(lacking)).toEqual([
      '2 holding: company Trial Cedar A2, vehicle Sample Beach I B2, entryDate 2021-03-15 D2, cost 9000000.00 E2, value 14250000.00 F2:F3, asOf 2026-09-30 G2, currency USD',
    ]);
    expect(rowSays(lacking)).toEqual([
      '2 note: Rows 2 and 3 are added up as one position: "Common" and "Warrants".',
      '2 warning E3: Row 3 gives no cost, so the cost added up is without it.',
    ]);

    const apart = readSheets(
      gridOf('Holdings', [
        HEADINGS,
        line('Common', '2021-03-15', '$9,000,000', '$14,000,000'),
        line('Warrants', '', '€100,000', '€250,000'),
      ]),
    );
    expect(apart.rows.map(({ row, values }) => [row, values.currency])).toEqual([
      [2, 'USD'],
      [3, 'EUR'],
    ]);
    const said =
      'Rows 2 and 3 are lines of one position in USD and EUR, so they cannot be added up. Give the position on one row, in one currency.';
    expect(rowSays(apart)).toEqual([`2 error: ${said}`, `3 error: ${said}`]);
  });

  it('go with the first position they agree with, whatever its day', () => {
    const lines = [
      ['Sample Beach I', '2026-06-30', 'Common'],
      ['Sample Beach II', '2026-09-30', 'Common'],
      ['Sample Beach II', '2026-06-30', 'Common'],
      ['Sample Beach II', null, 'Warrants'],
      ['Sample Beach II', '2026-06-30', 'Warrants'],
    ].map(([vehicle = null, asOf = null, part = null], i): PositionLine => {
      const says = Object.entries({ company: 'Trial Cedar', vehicle, asOf, value: '100.00' });
      const values = says.flatMap(([key, value]): [string, Filled][] => {
        const field = bookField('holding', key);
        return field === undefined ? [] : [[key, { field, value, cell: null }]];
      });
      return { row: i + 1, values: new Map(values), findings: [], part };
    });
    const { lines: kept, added } = positionsOf('holding', lines);
    expect(kept.map(({ row, values }) => [row, values.get('value')?.value])).toEqual([
      [1, '100.00'],
      [2, '200.00'],
      [3, '200.00'],
    ]);
    expect(added.map(({ line, reason }) => [line.row, reason])).toEqual([
      [4, 'It is another line of the position on row 2, and is added to it.'],
      [5, 'It is another line of the position on row 3, and is added to it.'],
    ]);
  });

  it('are records of their own in the entry workbook', () => {
    const { over = '', headings = [] } = SENT_SHEETS.find(({ name }) => name === 'Holdings') ?? {};
    const row = (date: string, cost: string): string[] => {
      const values: Record<string, string> = {
        Company: 'Trial Cedar - Common Stock',
        Vehicle: 'Sample Beach I',
        'As of': '2026-09-30',
        'Investment date': date,
        Cost: cost,
        Currency: 'USD',
      };
      return headings.map((heading) => values[heading] ?? '');
    };
    const reading = readSheets([
      ...SENT_EXPLAINS,
      gridOfLines('Holdings', [
        [over],
        headings,
        row('2021-03-15', '9000000'),
        row('2022-07-01', '3500000'),
      ]),
    ]);
    expect(reading.rows.map(({ row: at, values }) => [at, values.company, values.cost])).toEqual([
      [3, 'Trial Cedar - Common Stock', '9000000.00'],
      [4, 'Trial Cedar - Common Stock', '3500000.00'],
    ]);
    expect(codesOf(reading).filter((code) => code.includes('lines'))).toEqual([]);
  });
});
