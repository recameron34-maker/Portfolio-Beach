import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf, skippedLines } from './fixtures.js';
import type { BookFileReading, BookGrid } from './reading.js';

/*
 * Names over blocks of figures that nothing in the file settles, through the whole reader
 * (decision 0041, D7). "Trial Oak" can be the next company, and "Core business" is a part of the
 * one in the title. Both look the same, so a person is asked once, and no figure goes in as the
 * company's that may be of another or of a part of it. Every name is invented.
 */

const sheet = (...lines: string[]): BookGrid => drawnSheet('Data', `\n${lines.join('\n')}\n`);
const figures = (revenue: number): string[] => [
  `Revenue | ${revenue}0000000 | ${revenue}1000000`,
  `EBITDA | ${revenue}000000 | ${revenue}100000`,
];
const HEAD = 'LTM | Q1 2026 | Q2 2026';
const read = (grid: BookGrid, sections?: string): BookFileReading =>
  readSheets(
    grid,
    sections === undefined ? [] : [{ sheet: 'Data', use: true, fixed: { sections } }],
  );
/** The company, the quarter and the revenue of each record. */
const lines = ({ rows }: BookFileReading): string[] =>
  rows.map(({ values: { company, periodEnd, revenueLtm } }) =>
    [company ?? 'none', periodEnd ?? 'none', revenueLtm ?? 'none'].join(' '),
  );
const errors = ({ rows }: BookFileReading): string[] =>
  rows.flatMap((row) => saidLines(row)).filter((line) => line.startsWith('error'));
const needs = (reading: BookFileReading): Record<string, string> =>
  Object.fromEntries(sheetOf(reading, 'Data').needs.map(({ field, reason }) => [field, reason]));

describe('plain names over figures that share one row of headings', () => {
  const grid = sheet(
    'Trial Cedar',
    HEAD,
    ...figures(1),
    'Trial Oak',
    ...figures(3),
    'Trial Pine',
    ...figures(5),
  );
  const ALL = [
    'Trial Cedar 2026-03-31 10000000.00',
    'Trial Cedar 2026-06-30 11000000.00',
    'Trial Oak 2026-03-31 30000000.00',
    'Trial Oak 2026-06-30 31000000.00',
    'Trial Pine 2026-03-31 50000000.00',
    'Trial Pine 2026-06-30 51000000.00',
  ];

  it('are asked about once, and their rows wait for the answer', () => {
    const reading = read(grid);
    expect(needs(reading)).toEqual({
      sections:
        'Rows 5 and 8 ("Trial Oak" and "Trial Pine") stand over a group of rows, and nothing says what a name there is of.',
    });
    expect(lines(reading)).toEqual(ALL);
    const waits = 'Nothing says what this name is of, so its figures wait for your answer.';
    expect(errors(reading)).toEqual([
      `error A5: ${waits}`,
      `error A5: ${waits}`,
      `error A8: ${waits}`,
      `error A8: ${waits}`,
    ]);
    expect(reading.rows.slice(0, 2).flatMap(({ findings }) => findings)).toEqual([]);
    expect(saidLines(sheetOf(reading)).filter((line) => line.includes('already'))).toEqual([]);
  });

  it('are companies once a person says so, the one over the headings too', () => {
    const reading = read(grid, 'company');
    expect(lines(reading)).toEqual(ALL);
    expect(errors(reading)).toEqual([]);
    expect(needs(reading)).toEqual({});
    expect(reading.rows[0]?.cells).toMatchObject({ company: 'A1' });
    expect(reading.rows[2]?.cells).toMatchObject({ company: 'A5' });
  });

  it('are left out with their figures once a person says they are nothing to record', () => {
    const reading = read(grid, 'none');
    expect(lines(reading)).toEqual(ALL.slice(0, 2));
    expect(errors(reading)).toEqual([]);
    expect(needs(reading)).toEqual({});
    expect(skippedLines(sheetOf(reading))).toEqual([
      '1: It stands over the table.',
      '5: It is a heading over the rows under it.',
      '6: It stands under "Trial Oak" in row 5, and your answer for such a name is "Nothing to record".',
      '7: It stands under "Trial Oak" in row 5, and your answer for such a name is "Nothing to record".',
      '8: It is a heading over the rows under it.',
      '9: It stands under "Trial Pine" in row 8, and your answer for such a name is "Nothing to record".',
      '10: It stands under "Trial Pine" in row 8, and your answer for such a name is "Nothing to record".',
    ]);
  });

  it('are no question where another sheet of the file lists them', () => {
    const list = drawnSheet(
      'Holdings',
      `
Company | Vehicle | As of | Cost
Trial Cedar | Sample Beach Co-Invest I | 2026-06-30 | 9000000
Trial Oak | Sample Beach Co-Invest I | 2026-06-30 | 9000000
Trial Pine | Sample Beach Co-Invest I | 2026-06-30 | 9000000
`,
    );
    const listed = readSheets([list, grid]);
    expect(lines(listed).slice(3)).toEqual(ALL);
    expect(needs(listed)).toEqual({});
  });

  it('are asked about under the full name of a company as well', () => {
    const reading = read(
      sheet('Trial Cedar Holdings', HEAD, ...figures(1), 'Trial Oak', ...figures(3)),
    );
    expect(needs(reading)).toEqual({
      sections:
        'Row 5 ("Trial Oak") stands over a group of rows, and nothing says what a name there is of.',
    });
    expect(lines(reading)[0]).toBe('Trial Cedar Holdings 2026-03-31 10000000.00');
    expect(errors(reading)).toHaveLength(2);
  });

  it('are parts of it by the answer, and what comes once after them is of all of it', () => {
    const blocks = sheet(
      'Trial Cedar',
      HEAD,
      ...figures(4),
      'Core business',
      ...figures(3),
      'Acquired business',
      ...figures(1),
      'Loans and cash',
      'Net debt | 4000000 | 3900000',
    );
    expect(read(blocks).rows.map(({ values: { company, netDebt } }) => [company, netDebt])).toEqual(
      [
        ['Trial Cedar', null],
        ['Trial Cedar', null],
        ['Core business', null],
        ['Core business', null],
        ['Acquired business', '4000000.00'],
        ['Acquired business', '3900000.00'],
      ],
    );
    const told = read(blocks, 'none');
    expect(told.rows.map(({ values: { company, netDebt } }) => [company, netDebt])).toEqual([
      ['Trial Cedar', '4000000.00'],
      ['Trial Cedar', '3900000.00'],
    ]);
    expect(errors(told)).toEqual([]);
  });

  it.each(['Trial Cedar', 'Trial Cedar Holdings'])(
    'are no question where each part has figures of its own, or gives one of them again: %s',
    (title) => {
      const reading = read(
        sheet(
          title,
          HEAD,
          'Revenue | 10000000 | 11000000',
          'EBITDA | 1000000 | 1100000',
          'Loans and cash',
          'Net debt | 4000000 | 3900000',
          'Covenant test',
          'EBITDA | 1200000 | 1300000',
          'Capex | 200000 | 210000',
        ),
      );
      expect(
        reading.rows.map(({ values: { company, revenueLtm, ebitdaLtm, netDebt } }) => [
          company,
          revenueLtm,
          ebitdaLtm,
          netDebt,
        ]),
      ).toEqual([
        [title, '10000000.00', '1000000.00', '4000000.00'],
        [title, '11000000.00', '1100000.00', '3900000.00'],
      ]);
      expect(needs(reading)).toEqual({});
      expect(
        saidLines(sheetOf(reading)).filter((line) => line.includes('not the same')),
      ).toHaveLength(1);
    },
  );
});

describe('names over every block under a title that names a company', () => {
  const grid = sheet(
    'Trial Birch Holdings',
    HEAD,
    'Core business',
    ...figures(1),
    'Acquired business',
    ...figures(3),
  );
  const PARTS = [
    'Core business 2026-03-31 10000000.00',
    'Core business 2026-06-30 11000000.00',
    'Acquired business 2026-03-31 30000000.00',
    'Acquired business 2026-06-30 31000000.00',
  ];

  it('can be parts of it, so every row of them waits for an answer', () => {
    const reading = read(grid);
    expect(needs(reading)).toEqual({
      sections:
        'Rows 3 and 6 ("Core business" and "Acquired business") stand over a group of rows, and nothing says what a name there is of.',
    });
    expect(lines(reading)).toEqual(PARTS);
    expect(errors(reading)).toHaveLength(4);
  });

  it('are left out where they are parts, and companies where they are', () => {
    const none = read(grid, 'none');
    expect(none.rows).toEqual([]);
    expect(saidLines(sheetOf(none))).toEqual([
      'note A3: All its figures stand under names such as "Core business", which name nothing to record by your answer, so nothing on it is read.',
    ]);
    const told = read(grid, 'company');
    expect(lines(told)).toEqual(PARTS);
    expect(errors(told)).toEqual([]);
  });

  it.each(['Consolidated', 'Total', 'Total company'])(
    'leave the figures of all of it to a heading such as %s once they are parts',
    (whole) => {
      const parts = sheet(
        'Trial Birch Holdings',
        HEAD,
        'Segment A',
        ...figures(3),
        'Segment B',
        ...figures(1),
        whole,
        ...figures(4),
      );
      expect(errors(read(parts))).toHaveLength(4);
      expect(lines(read(parts))).toHaveLength(4);
      expect(lines(read(parts, 'none'))).toEqual([
        'Trial Birch Holdings 2026-03-31 40000000.00',
        'Trial Birch Holdings 2026-06-30 41000000.00',
      ]);
      expect(lines(read(parts, 'company'))).toHaveLength(4);
    },
  );

  it('are parts of it where they give other figures', () => {
    const reading = read(
      sheet(
        'Trial Birch Holdings',
        HEAD,
        'Trade',
        ...figures(1),
        'Loans and cash',
        'Net debt | 4000000 | 3900000',
      ),
    );
    expect(lines(reading)).toEqual([
      'Trial Birch Holdings 2026-03-31 10000000.00',
      'Trial Birch Holdings 2026-06-30 11000000.00',
    ]);
    expect(needs(reading)).toEqual({});
  });

  it('are the companies under a title that names a vehicle, a fund or nobody', () => {
    for (const title of [
      'Sample Beach Co-Invest I',
      'Example Growth Partners III, L.P.',
      'Quarterly financials',
    ]) {
      const reading = read(
        sheet(title, HEAD, 'Trial Elm', ...figures(1), 'Trial Ash', ...figures(3)),
      );
      expect(lines(reading), title).toEqual([
        'Trial Elm 2026-03-31 10000000.00',
        'Trial Elm 2026-06-30 11000000.00',
        'Trial Ash 2026-03-31 30000000.00',
        'Trial Ash 2026-06-30 31000000.00',
      ]);
      expect(needs(reading), title).toEqual({});
    }
  });
});
