import type { BookChoices } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, rowLines, saidLines, sheetOf } from './fixtures.js';
import type { BookFileReading } from './reading.js';
import { areOfAll } from './together.js';

/*
 * The results of all companies and the figures of the whole book (decision 0041, D51). The revenue
 * of nine companies together was asked for its company, with the word on the tab for an answer.
 * Every name and every figure here is made up.
 */

const read = (
  tab: string,
  lines: string,
  file = 'Portfolio KPIs Q3 2026.xlsx',
  choices: BookChoices['sheets'] = [],
): BookFileReading => readSheets([drawnSheet(tab, lines)], choices, file);
const NAMED = 'If they are of one company or one fund, say what the rows are to have them read.';
const together = (what: string, says: string): string =>
  `It gives the figures of several ${what} together, as ${says} says, and the record has them for each, so nothing on it is read. ${NAMED}`;

const ACROSS = `
  Revenue, LTM ($m)     | 4,812 | 4,875
  EBITDA, LTM ($m)      | 846   | 861
  Net debt ($m)         | 3,712 | 3,690
  Revenue growth        | 6.9%  | 6.4%
`;

describe('the results of all companies together', () => {
  it.each([
    [
      'by the title, with a row for each figure',
      'Aggregate',
      `\nAll portfolio companies taken together | |\n | Q2-26 | Q3-26${ACROSS}`,
      'the title in A1',
    ],
    [
      'by the title, with a row for each quarter',
      'KPIs',
      `
      Portfolio companies, combined, $m
      Quarter | LTM revenue | LTM EBITDA | Net debt
      2026-06-30 | 1,243.9 | 209.5 | 871.3
      2026-09-30 | 1,255.1 | 211.0 | 860.2
      `,
      'the title in A1',
    ],
    [
      'by a row that counts them',
      'KPIs',
      `\n | Q2-26 | Q3-26${ACROSS}  Companies in the sample | 9 | 9\n`,
      '"Companies in the sample" in A6',
    ],
    [
      'by the name of the sheet alone',
      'Aggregate',
      `\n | Q2-26 | Q3-26${ACROSS}`,
      'the name of the sheet',
    ],
    [
      'in capitals and as an average',
      'KPIS',
      `\nWEIGHTED AVERAGE OF PORTFOLIO COMPANIES | |\n | Q2-26 | Q3-26${ACROSS}`,
      'the title in A1',
    ],
  ])('are of none of them: %s', (_, tab, lines, says) => {
    const reading = read(tab, lines);
    expect(reading.rows).toEqual([]);
    const sheet = sheetOf(reading, tab);
    expect(sheet.needs).toEqual([]);
    expect(saidLines(sheet).join('\n')).toContain(together('companies', says));
  });

  it.each([
    ['Trial Cedar Holdings', 'KPIs of all segments'],
    ['Cedar', 'Trial Cedar Holdings: KPIs'],
  ])('and the ones of one company are read: "%s"', (tab, title) => {
    const reading = read(tab, `\n${title} | |\n | Q2-26 | Q3-26${ACROSS}`, 'Cedar.xlsx');
    expect(sheetOf(reading, tab)).toMatchObject({ use: true, kind: 'quarter' });
  });

  it('is asked as before where nothing says whose they are', () => {
    const sheet = sheetOf(
      read('Results', `\n | Q2-26 | Q3-26${ACROSS}`, 'Numbers.xlsx'),
      'Results',
    );
    expect(sheet.needs.map(({ field }) => field)).toEqual(['company']);
  });

  it('are read once a person says what the rows are', () => {
    const reading = read(
      'Aggregate',
      `\nAll portfolio companies taken together | |\n | Q2-26 | Q3-26${ACROSS}`,
      'Portfolio KPIs Q3 2026.xlsx',
      [{ sheet: 'Aggregate', use: true, kind: 'quarter' }],
    );
    expect(sheetOf(reading, 'Aggregate')).toMatchObject({ use: true, kind: 'quarter' });
  });

  it.each([
    'All portfolio companies taken together',
    'Our companies, combined',
    'Combined portfolio companies',
    'Portfolio companies: weighted average',
    'The whole portfolio',
    'AGGREGATE RESULTS',
  ])('is said by "%s"', (text) => {
    expect(areOfAll(text)).toBe(true);
  });
  it.each([
    'Portfolio KPIs Q3 2026',
    'Portfolio company KPIs',
    'Trial Cedar Holdings, consolidated results',
    'Demo Aggregates and Cement',
    'Total revenue of Trial Cedar Holdings',
    'KPIs by company',
  ])('and not by "%s"', (text) => {
    expect(areOfAll(text)).toBe(false);
  });
});

describe('an export with a line for each part of the book', () => {
  const EXPORT = `
    as_of | level | metric | value | unit
    2026-09-30 | Total | commitments | 505.0 | USD m
    2026-09-30 | Total | paid_in | 382.6 | USD m
    2026-09-30 | Total | nav | 421.9 | USD m
    2026-09-30 | Total | tvpi | 1.35 | x
    2026-09-30 | Co-invest | nav | 229.5 | USD m
    2026-09-30 | Co-invest | positions | 9 | count
    2026-09-30 | Primaries | nav | 192.4 | USD m
    2026-09-30 | Primaries | funds | 3 | count
  `;

  it('holds no record, and says which column tells it', () => {
    const reading = read('kpi_export', EXPORT, 'kpi_export.csv');
    expect(reading.rows).toEqual([]);
    const sheet = sheetOf(reading, 'kpi_export');
    expect(sheet.needs).toEqual([]);
    expect(saidLines(sheet).join('\n')).toContain(
      together('investments', '"Total" in column B ("level")'),
    );
  });

  it('is read where the column names funds, and leaves out the total', () => {
    const reading = read(
      'kpi_export',
      EXPORT.replaceAll('Co-invest', 'Example Growth Partners III')
        .replaceAll('Primaries', 'Demo Buyout Fund V')
        .replace('positions | 9 | count', 'commitments | 250.0 | USD m')
        .replace('funds | 3 | count', 'commitments | 255.0 | USD m'),
      'kpi_export.csv',
    );
    expect(rowLines(reading).filter((line) => line.includes('Total'))).toEqual([]);
  });
});
