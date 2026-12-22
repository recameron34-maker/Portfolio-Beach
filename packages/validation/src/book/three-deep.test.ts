import { describe, expect, it } from 'vitest';
import type { BookFileReading, BookGrid } from './reading.js';
import { codesOf, columnLines, drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';

/*
 * Headings three rows deep (decision 0041, D7): "Actual" and "Budget" over the years over the
 * quarters, or "Cost" and "Fair value" over them. Read by its two lower rows alone, such a sheet
 * gives a budget as a result and a value as a cost, and nothing in the figures shows it.
 */

const sheet = (...lines: string[]): BookGrid => drawnSheet('Data', ['', ...lines, ''].join('\n'));

/** Some values of each row, in one line. */
const lines = ({ rows }: BookFileReading, ...fields: string[]): string[] =>
  rows.map(({ values }) => fields.map((field) => values[field] ?? 'none').join(' '));
const unread = (reading: BookFileReading): string[] =>
  columnLines(sheetOf(reading)).filter((line) => line.endsWith(': none'));
const errors = ({ rows }: BookFileReading): string[] =>
  rows.flatMap(({ findings }) =>
    findings.flatMap(({ severity, message }) => (severity === 'error' ? message : [])),
  );

describe('the figures of one company', () => {
  const FIGURES = [
    'LTM Revenue | 100 | 102 | 104 | 106 | 111 | 112 | 113 | 114',
    'LTM EBITDA | 20 | 21 | 22 | 23 | 31 | 32 | 33 | 34',
  ];
  const ACTUAL = [
    '2025-03-31 100000000.00 20000000.00',
    '2025-06-30 102000000.00 21000000.00',
    '2025-09-30 104000000.00 22000000.00',
    '2025-12-31 106000000.00 23000000.00',
  ];

  it('are read for the quarters that are over, and never for those of the budget', () => {
    for (const [sides, years] of [
      [' | Actual | | | | Budget | | | ', ' | 2025 | | | | 2026 | | | '],
      [' | Actuals | | | | Forecast | | | ', ' | FY2025 | | | | FY2026 | | | '],
      [' | 2025 | | | | 2026 | | | ', ' | Actual | | | | Budget | | | '],
      [' | | | | | Budget | | | ', ' | 2025 | | | | 2026 | | | '],
      ['Metric | Actual | | | | Budget | | | ', ' | 2025 | | | | 2026 | | | '],
    ] as const) {
      const metric = sides.startsWith('Metric') ? ' ' : 'Metric';
      const reading = readSheets(
        sheet(
          'Trial Cedar Holdings',
          'USD in millions',
          sides,
          years,
          `${metric} | Q1 | Q2 | Q3 | Q4 | Q1 | Q2 | Q3 | Q4`,
          ...FIGURES,
        ),
      );
      expect(lines(reading, 'periodEnd', 'revenueLtm', 'ebitdaLtm'), sides).toEqual(ACTUAL);
      expect(errors(reading), sides).toEqual([]);
      // The first column holds the names of the figures.
      expect(unread(reading).slice(1), sides).toHaveLength(4);
      expect(
        saidLines(sheetOf(reading)).filter((line) => line.includes('it is a forecast')),
        sides,
      ).toHaveLength(4);
    }
  });

  it('are read of both sides of one year', () => {
    const reading = readSheets(
      sheet(
        'Trial Cedar Holdings',
        'USD in millions',
        ' | 2026 | | | | | ',
        ' | Actual | | | Budget | | ',
        'Metric | Q1 | Q2 | Q3 | Q1 | Q2 | Q3',
        'LTM Revenue | 100 | 102 | 104 | 111 | 112 | 113',
        'LTM EBITDA | 20 | 21 | 22 | 31 | 32 | 33',
      ),
    );
    expect(lines(reading, 'periodEnd', 'revenueLtm', 'ebitdaLtm')).toEqual([
      '2026-03-31 100000000.00 20000000.00',
      '2026-06-30 102000000.00 21000000.00',
      '2026-09-30 104000000.00 22000000.00',
    ]);
    expect(errors(reading)).toEqual([]);
    expect(unread(reading).slice(1)).toEqual([
      'E 2026 Budget Q1: none',
      'F 2026 Budget Q2: none',
      'G 2026 Budget Q3: none',
    ]);
  });

  it('are read the same where the groups are merged', () => {
    const drawn = sheet(
      'Trial Cedar Holdings',
      'USD in millions',
      'Metric | Actual | | | | Budget | | | ',
      ' | 2025 | | | | 2026 | | | ',
      ' | Q1 | Q2 | Q3 | Q4 | Q1 | Q2 | Q3 | Q4',
      ...FIGURES,
    );
    const merged = ['A3:A5', 'B3:E3', 'F3:I3', 'B4:E4', 'F4:I4'];
    const reading = readSheets({ ...drawn, merged });
    expect(lines(reading, 'periodEnd', 'revenueLtm', 'ebitdaLtm')).toEqual(ACTUAL);
    expect(errors(reading)).toEqual([]);
  });
});

describe('a list of investments', () => {
  const WHO = 'Trial Cedar Holdings | Sample Beach Co-Invest I';
  const FOUR = [
    '2025-09-30 9000000.00 11000000.00',
    '2025-12-31 9100000.00 12000000.00',
    '2026-03-31 9200000.00 13000000.00',
    '2026-06-30 9300000.00 14000000.00',
  ];

  it('has a cost and a value for each quarter of the years between', () => {
    const drawn = sheet(
      ' | | Cost | | | | Fair value | | | ',
      ' | | 2025 | | 2026 | | 2025 | | 2026 | ',
      'Investment | Vehicle | Q3 | Q4 | Q1 | Q2 | Q3 | Q4 | Q1 | Q2',
      `${WHO} | 9000000 | 9100000 | 9200000 | 9300000 | 11000000 | 12000000 | 13000000 | 14000000`,
    );
    for (const merged of [[], ['C1:F1', 'G1:J1', 'C2:D2', 'E2:F2', 'G2:H2', 'I2:J2']]) {
      const reading = readSheets({ ...drawn, merged });
      expect(lines(reading, 'asOf', 'cost', 'value'), merged.join()).toEqual(FOUR);
      expect(errors(reading), merged.join()).toEqual([]);
      expect(unread(reading), merged.join()).toEqual([]);
    }
  });

  it('has the years over the quarters over the figures', () => {
    const drawn = sheet(
      'Sample Beach Co-Invest I',
      'Schedule of investments, USD in thousands',
      ' | 2025 | | | | 2026 | | | ',
      ' | Q3 | | Q4 | | Q1 | | Q2 | ',
      'Company | Cost | FMV | Cost | FMV | Cost | FMV | Cost | FMV',
      'Trial Cedar Holdings | 9000 | 11000 | 9100 | 12000 | 9200 | 13000 | 9300 | 14000',
    );
    for (const merged of [[], ['B3:E3', 'F3:I3', 'B4:C4', 'D4:E4', 'F4:G4', 'H4:I4']]) {
      const reading = readSheets({ ...drawn, merged });
      expect(lines(reading, 'asOf', 'cost', 'value'), merged.join()).toEqual(FOUR);
      expect(errors(reading), merged.join()).toEqual([]);
    }
  });

  it('has the figures over the full dates over how they were given', () => {
    const reading = readSheets(
      sheet(
        ' | | Fair value | | | Cost | ',
        ' | | Jun-26 | Sep-26 | | Jun-26 | Sep-26',
        'Investment | Vehicle | (unaudited) | (unaudited) | | (audited) | (audited)',
        `${WHO} | 13000000 | 14000000 | | 9200000 | 9300000`,
      ),
    );
    expect(lines(reading, 'asOf', 'cost', 'value')).toEqual([
      '2026-06-30 9200000.00 13000000.00',
      '2026-09-30 9300000.00 14000000.00',
    ]);
  });
});

describe('a title in the row of the years', () => {
  const said =
    'note A1: "Trial Cedar Holdings" is taken for a title of the sheet, and not for a part of the heading under it.';

  it('names the company, and the word under it does not', () => {
    const reading = readSheets(
      sheet(
        'Trial Cedar Holdings | 2025 | | | | 2026 | | ',
        'USD in millions | Q1 | Q2 | Q3 | Q4 | Q1 | Q2 | Q3',
        'LTM Revenue | 100 | 102 | 104 | 106 | 111 | 112 | 113',
        'LTM EBITDA | 20 | 21 | 22 | 23 | 31 | 32 | 33',
      ),
    );
    expect(lines(reading, 'periodEnd', 'company', 'revenueLtm').slice(0, 2)).toEqual([
      '2025-03-31 Trial Cedar Holdings 100000000.00',
      '2025-06-30 Trial Cedar Holdings 102000000.00',
    ]);
    expect(reading.rows).toHaveLength(7);
    expect(errors(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading))).toContain(said);
  });

  it('names the vehicle of the investments under it', () => {
    const reading = readSheets(
      sheet(
        'Sample Beach Co-Invest I | Jun 30, 2026 | | Sep 30, 2026 | ',
        'Company | Cost | FMV | Cost | FMV',
        'Trial Cedar Holdings | 9200000 | 13000000 | 9300000 | 14000000',
      ),
    );
    expect(lines(reading, 'asOf', 'vehicle', 'company', 'cost', 'value')).toEqual([
      '2026-06-30 Sample Beach Co-Invest I Trial Cedar Holdings 9200000.00 13000000.00',
      '2026-09-30 Sample Beach Co-Invest I Trial Cedar Holdings 9300000.00 14000000.00',
    ]);
    expect(saidLines(sheetOf(reading))).toContain(
      said.replace('Trial Cedar Holdings', 'Sample Beach Co-Invest I'),
    );
  });

  it('is part of the heading where the two are one name for it', () => {
    const reading = readSheets(
      sheet(
        'Portfolio | | Fair | Gross',
        'Company | Vehicle | Value | MOIC',
        'Trial Cedar Holdings | Sample Beach Co-Invest I | 13000000 | 1.3',
      ),
    );
    expect(columnLines(sheetOf(reading))).toEqual([
      'A Portfolio Company: company',
      'B Vehicle: vehicle',
      'C Fair Value: value',
      'D Gross MOIC: statedMultiple',
    ]);
    expect(codesOf(reading)).not.toContain('title_in_corner');
  });
});

describe('a row over headings two rows deep that groups nothing', () => {
  it('stays a title, whatever else stands beside it', () => {
    for (const title of [
      'Sample Beach Co-Invest I | | | USD in thousands',
      'Sample Beach Co-Invest I | | | | Draft',
      'Sample Beach Co-Invest I | | As of | Sep 30, 2026',
    ]) {
      const reading = readSheets(
        sheet(
          title,
          ' | Jun 30, 2026 | | Sep 30, 2026 | ',
          'Company | Cost | FMV | Cost | FMV',
          'Trial Cedar Holdings | 9200 | 13000 | 9300 | 14000',
        ),
      );
      expect(
        reading.rows.map(({ values }) => [values.asOf, values.company, values.vehicle]),
        title,
      ).toEqual([
        ['2026-06-30', 'Trial Cedar Holdings', 'Sample Beach Co-Invest I'],
        ['2026-09-30', 'Trial Cedar Holdings', 'Sample Beach Co-Invest I'],
      ]);
      expect(unread(reading), title).toEqual([]);
    }
  });
});
