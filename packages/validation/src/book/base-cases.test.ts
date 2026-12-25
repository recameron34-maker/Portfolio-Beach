import { describe, expect, it } from 'vitest';
import {
  codesOf,
  drawnSheet,
  readSheets,
  rowLines,
  saidLines,
  sheetOf,
  skippedLines,
} from './fixtures.js';
import type { BookFileReading } from './reading.js';

/* Every name in here is made up. The base case of an investment, where it is no list of cases. */

const TODAY = '2026-12-23';
const read = (
  drawing: string,
  {
    tab = 'Returns',
    file = 'Granite.xlsx',
    kind,
  }: { tab?: string; file?: string; kind?: string } = {},
): BookFileReading =>
  readSheets(
    [drawnSheet(tab, `\n${drawing.trim()}\n`)],
    kind === undefined ? [] : [{ sheet: tab, use: true, kind: kind as 'base_case' }],
    file,
    TODAY,
  );
const kindsOf = (reading: BookFileReading): string[] => [
  ...new Set(reading.rows.map(({ kind }) => kind)),
];
const saidOf = (reading: BookFileReading): string => saidLines(sheetOf(reading)).join('\n');

const BY_CASE = `
Exit date                 | 2031-12-31 | 2030-12-31 | 2030-06-30
Exit multiple (EV/EBITDA) | 8.0x       | 10.0x      | 11.5x
Gross MOIC                | 1.0x       | 2.3x       | 3.3x
Gross IRR                 | 0.4%       | 22.1%      | 38.6%
Probability               | 25%        | 55%        | 20%`;

describe('a page of returns with a column for each case', () => {
  it('gives the base case, and names the others', () => {
    const reading = read(`
Project Crane: Example Granite Foods
Returns at exit, USD m
Case date: 21 October 2026
|
 | Downside | Base | Upside${BY_CASE}`);
    expect(rowLines(reading)).toEqual([
      '3 base_case: caseDate 2026-10-21 A3, plannedExit 2030-12-31 C6, exitMultiple 10 C7, moic 2.3 C8, irr 0.221 C9, company Example Granite Foods',
    ]);
    expect(saidOf(reading)).toContain(
      'note B5: The cases in columns B "Downside" and D "Upside" are not read: the portal keeps the base case of an investment, and no other.',
    );
  });

  it.each([
    ['Bear', 'Base case', 'Bull'],
    ['Downside case', 'Base case', 'Upside case'],
    ['Low', 'Base', 'High'],
    ['Stress', 'Base scenario', 'Best'],
  ])('knows %s, %s and %s', (...cases) => {
    const reading = read(`
Example Granite Foods: returns by case (case date 21 October 2026)
|
 | ${cases.join(' | ')}${BY_CASE}`);
    expect(reading.rows).toHaveLength(1);
    expect(rowLines(reading)[0]).toMatch(
      /^4 base_case: .*moic 2\.3 C6, .*company Example Granite Foods, caseDate 2026-10-21$/,
    );
  });

  it('asks for the day of the case where nothing gives it', () => {
    const reading = read(`
Example Granite Foods - returns
|
 | Base | Downside
Planned exit | 2030-12-31 | 2031-12-31
Exit multiple | 10.0x | 8.0x
Gross MOIC | 2.4x | 1.2x
Gross IRR | 24.5% | 3.7%`);
    expect(rowLines(reading)).toEqual([
      '4 base_case: plannedExit 2030-12-31 B4, exitMultiple 10 B5, moic 2.4 B6, irr 0.245 B7, company Example Granite Foods',
    ]);
    expect(sheetOf(reading).needs.map(({ field }) => field)).toEqual(['caseDate']);
  });

  it('is read with a row for each case as well, with a heading over them or none', () => {
    for (const heading of ['Case', 'Scenario', '']) {
      const reading = read(`
Example Granite Foods: returns by case (case date 21 October 2026)
|
${heading} | Exit date | Exit multiple | EBITDA at exit ($m) | Gross MOIC | Gross IRR
Downside | 2031-12-31 | 8.0x  | 61.0 | 1.2x | 3.7%
Base     | 2030-12-31 | 10.0x | 88.5 | 2.4x | 24.5%
Upside   | 2029-12-31 | 11.5x | 95.2 | 3.1x | 45.8%`);
      expect(rowLines(reading)).toEqual([
        '5 base_case: plannedExit 2030-12-31 B5, exitMultiple 10 C5, moic 2.4 E5, irr 0.245 F5, caseDate 2026-10-21, company Example Granite Foods',
      ]);
      expect(skippedLines(sheetOf(reading)).slice(2).join('\n')).toMatch(
        /^4: Column A.* says "Downside", and only the base case is kept\.\n6: Column A.* says "Upside"/,
      );
    }
  });

  it('keeps the base case alone when a person says that the rows are base cases', () => {
    const reading = read(
      `
Example Granite Foods - returns
|
 | Exit date | Gross MOIC
Downside | 2031-12-31 | 1.2x
Base     | 2030-12-31 | 2.4x`,
      { kind: 'base_case' },
    );
    expect(reading.rows.map(({ row }) => row)).toEqual([5]);
  });
});

describe('a page of one case', () => {
  const ONE = `
|
Exit date     | 2030-12-31
Exit multiple | 10.0x
Gross MOIC    | 2.3x
Gross IRR     | 22.1%`;

  it.each([
    'Example Granite Foods: base case of 21 October 2026',
    'Example Granite Foods, IC case approved on 21 October 2026',
    'Example Granite Foods: investment case, dated 21 October 2026',
    'Example Granite Foods (underwriting case, 21 October 2026)',
  ])('is read as one where its title says so: %s', (title) => {
    expect(rowLines(read(`${title}${ONE}`))).toEqual([
      '3 base_case: plannedExit 2030-12-31 B3, exitMultiple 10 B4, moic 2.3 B5, irr 0.221 B6, company Example Granite Foods, caseDate 2026-10-21',
    ]);
  });

  it.each([
    ['a sale', 'Example Granite Foods: exit', 'Exit'],
    ['another case', 'Example Granite Foods: upside case', 'Upside'],
    ['a case beside what came true', 'Example Granite Foods: base case against actual', 'Returns'],
    ['returns to date', 'Example Granite Foods: returns', 'Returns'],
  ])('is not taken for one where it is %s', (_, title, tab) => {
    expect(kindsOf(read(`${title}${ONE}`, { tab }))).not.toContain('base_case');
  });

  it('is asked for its day where the title gives the exit and no day of the case', () => {
    const reading = read(`Example Granite Foods: base case, exit 31 December 2030${ONE}`);
    expect(reading.rows).toHaveLength(1);
    expect(sheetOf(reading).needs.map(({ field }) => field)).toEqual(['caseDate']);
  });
});

describe('a base case by year', () => {
  const YEARS = `
Revenue  | 92 | 110 | 132
EBITDA   | 14 | 19  | 26
Net debt | 48 | 44  | 36`;
  const JUNIPER = [
    ['B', '2025', '92', '14', '48'],
    ['C', '2026', '110', '19', '44'],
    ['D', '2027', '132', '26', '36'],
  ].map(
    ([at = '', year = '', revenue = '', ebitda = '', debt = '']) =>
      `4 base_case_year: periodEnd ${year}-12-31 ${at}3, revenueLtm ${revenue}000000.00 ${at}4, ebitdaLtm ${ebitda}000000.00 ${at}5, netDebt ${debt}000000.00 ${at}6, caseDate 2024-05-02, company Mock Juniper Software, currency USD`,
  );

  it.each([
    ['the years as such', '2025 | 2026 | 2027'],
    ['every year as an estimate', '2025E | 2026E | 2027E'],
    ['fiscal years', 'FY25 | FY26 | FY27'],
    ['plan years', '2025P | 2026P | 2027P'],
  ])('is read as one, with %s', (_, years) => {
    const reading = read(
      `Mock Juniper Software: base case of 2 May 2024 (USD m, years to December)\n|\n | ${years}${YEARS}`,
      { tab: 'Base case' },
    );
    expect(rowLines(reading)).toEqual(JUNIPER);
    expect(sheetOf(reading).needs).toEqual([]);
  });

  it('takes the day it was approved for the day of the case', () => {
    const reading = read(
      `Underwriting base cases, as approved
USD millions, years to 31 December
|
Company | Approved | Line | 2024 | 2025
Mock Juniper Software | 2024-05-02 | Revenue | 92.0 | 110.0
 | | EBITDA | 14.0 | 19.0
Demo Cobalt Dental | 2022-08-24 | Revenue | 148.0 | 163.0
 | | EBITDA | 24.0 | 28.0`,
      { tab: 'Projections', file: 'Base case projections.xlsx' },
    );
    expect(rowLines(reading)).toEqual([
      '5 base_case_year: company Mock Juniper Software A5, caseDate 2024-05-02 B5, periodEnd 2024-12-31 D4, revenueLtm 92000000.00 D5, ebitdaLtm 14000000.00 D6, currency USD',
      '5 base_case_year: company Mock Juniper Software A5, caseDate 2024-05-02 B5, periodEnd 2025-12-31 E4, revenueLtm 110000000.00 E5, ebitdaLtm 19000000.00 E6, currency USD',
      '7 base_case_year: company Demo Cobalt Dental A7, caseDate 2022-08-24 B7, periodEnd 2024-12-31 D4, revenueLtm 148000000.00 D7, ebitdaLtm 24000000.00 D8, currency USD',
      '7 base_case_year: company Demo Cobalt Dental A7, caseDate 2022-08-24 B7, periodEnd 2025-12-31 E4, revenueLtm 163000000.00 E7, ebitdaLtm 28000000.00 E8, currency USD',
    ]);
  });

  it.each(['IC case', 'base case', 'underwriting case', 'investment case'])(
    'is read with a row for each company, the years to come among them: %s',
    (name) => {
      const reading = read(
        `EBITDA in the ${name} by year end ($m)
|
Company | IC date | FY25 | FY26 | FY27
Sample Orchard Dental | 2022-04-26 | 27.5 | 31.0 |
Demo Quartz Coatings | 2024-09-10 | 17.0 | 20.5 | 24.0`,
        { tab: 'EBITDA' },
      );
      expect(rowLines(reading)).toEqual([
        '4 base_case_year: company Sample Orchard Dental A4, caseDate 2022-04-26 B4, ebitdaLtm 27500000.00 C4, periodEnd 2025-12-31 C3, currency USD',
        '4 base_case_year: company Sample Orchard Dental A4, caseDate 2022-04-26 B4, ebitdaLtm 31000000.00 D4, periodEnd 2026-12-31 D3, currency USD',
        '5 base_case_year: company Demo Quartz Coatings A5, caseDate 2024-09-10 B5, ebitdaLtm 17000000.00 C5, periodEnd 2025-12-31 C3, currency USD',
        '5 base_case_year: company Demo Quartz Coatings A5, caseDate 2024-09-10 B5, ebitdaLtm 20500000.00 D5, periodEnd 2026-12-31 D3, currency USD',
        '5 base_case_year: company Demo Quartz Coatings A5, caseDate 2024-09-10 B5, ebitdaLtm 24000000.00 E5, periodEnd 2027-12-31 E3, currency USD',
      ]);
    },
  );

  it('is read from plain projections once a person says that the rows are years of one', () => {
    const drawing = `Mock Juniper Software: projections ($m)\n|\n | 2025E | 2026E | 2027E${YEARS}`;
    const left = read(drawing, { tab: 'Projections' });
    expect(left.rows).toEqual([]);
    expect(saidOf(left)).toBe(
      'warning: Its columns are of times that are planned (B "2025E", C "2026E" and D "2027E"). What is planned or expected is not on record, so nothing on it is read. If they are the years of a base case, say what its rows are and they are read.',
    );
    const said = read(drawing, { tab: 'Projections', kind: 'base_case_year' });
    expect(said.rows).toHaveLength(3);
    expect(kindsOf(said)).toEqual(['base_case_year']);
  });

  it.each([
    [
      'results with an ordinary title',
      `Mock Juniper Software: results by year ($m)\n|\n | 2023 | 2024 | 2025${YEARS}`,
      ['quarter'],
    ],
    [
      'actual years before planned ones',
      `Mock Juniper Software: base case ($m)\n|\n | 2024A | 2025A | 2026E${YEARS}`,
      ['quarter'],
    ],
    [
      'what came true beside the base case',
      `Mock Juniper Software: actual against base case ($m)\n|\nYear | Revenue actual | Revenue base case\n2024 | 94.1 | 92.0\n2025 | 108.7 | 110.0`,
      ['quarter'],
    ],
    [
      'the value of our investments by year',
      `Base case: value of our investments ($m)\n|\n | 2025E | 2026E\nExample Granite Foods | 20 | 24\nMock Juniper Software | 15 | 18`,
      [],
    ],
    [
      'another case',
      `Mock Juniper Software: downside case ($m)\n|\n | 2025E | 2026E | 2027E${YEARS}`,
      [],
    ],
    [
      'a sensitivity of the return',
      `Mock Juniper Software: base case sensitivity (gross IRR)\n|\nExit multiple | 2029 | 2030\n8.0x | 15% | 14%\n10.0x | 24% | 22%`,
      [],
    ],
  ])('leaves alone %s', (_, drawing, kinds) => {
    expect(kindsOf(read(drawing, { tab: 'Sheet1' }))).toEqual(kinds);
  });
});

describe('what stands beside a base case', () => {
  it('leaves the size of a deal and the figures of its account out of it', () => {
    const reading = read(`
Example Granite Foods: base case of 21 October 2026
|
Exit date | 2030-12-31
Exit multiple | 10.0x
EBITDA at exit | 52.0
Gross MOIC | 2.3x`);
    expect(rowLines(reading)[0]).not.toContain('52');
    expect(saidOf(reading)).toContain('"EBITDA at exit" in A5 is not read');
  });

  it('says nothing of cases on a list of base cases, and takes the day of its title', () => {
    const reading = read(
      `Base cases approved on 2 May 2024
|
Company | Planned exit | Exit multiple | Gross MOIC | Gross IRR
Example Granite Foods | 2030-12-31 | 10.0x | 2.3x | 22.1%
Mock Juniper Software | 2029-12-31 | 12.0x | 2.8x | 25.0%`,
      { tab: 'Base cases' },
    );
    expect(rowLines(reading)).toEqual([
      '4 base_case: company Example Granite Foods A4, plannedExit 2030-12-31 B4, exitMultiple 10 C4, moic 2.3 D4, irr 0.221 E4, caseDate 2024-05-02',
      '5 base_case: company Mock Juniper Software A5, plannedExit 2029-12-31 B5, exitMultiple 12 C5, moic 2.8 D5, irr 0.25 E5, caseDate 2024-05-02',
    ]);
    expect(codesOf(reading)).not.toContain('other_cases');
  });
});
