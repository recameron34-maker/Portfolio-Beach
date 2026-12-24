import type { BookChoices } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import { codesOf, drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * What the lines over a table say of all its rows, through the whole reader (decision 0041, D7):
 * a unit and a currency are taken where they are said, and asked where they are said and cannot
 * be read, because an amount in the wrong one is a wrong amount. Every name is invented.
 */

const under = (
  titles: string,
  answers: Record<string, string> = {},
  head = 'Company | Cost | Fair value',
): BookFileReading =>
  readSheets(
    drawnSheet(
      'Holdings',
      `
${titles}
Vehicle: Sample Beach Co-Invest I
${head}
Trial Cedar Holdings | 12500 | 14000
Trial Birch Holdings | 8000 | 9000
`,
    ),
    [{ sheet: 'Holdings', use: true, fixed: answers }],
  );
const needs = (reading: BookFileReading): Record<string, string> =>
  Object.fromEntries(sheetOf(reading).needs.map(({ field, reason }) => [field, reason]));
const first = (reading: BookFileReading, key: string): string | null | undefined =>
  reading.rows[0]?.values[key];

describe('a unit in the title', () => {
  it('is taken with what it does not hold for beside it', () => {
    const reading = under('As of 30 September 2026 (USD in thousands, except multiples)');
    expect([first(reading, 'cost'), first(reading, 'currency')]).toEqual(['12500000.00', 'USD']);
    expect(needs(reading)).toEqual({});
    expect(saidLines(sheetOf(reading))).toEqual([
      'note: Amounts are read in thousands, as the title in A1 says.',
    ]);
  });

  it('of lakhs or crores is applied, and each column says so', () => {
    const reading = under('As of 30 September 2026, amounts in INR lakhs');
    expect([first(reading, 'cost'), first(reading, 'currency')]).toEqual(['1250000000.00', 'INR']);
    expect(saidLines(sheetOf(reading))).toContain(
      'note: Column B, "Cost", is in lakhs, so 12500 is read as 1,250,000,000.00.',
    );
  });

  it('is asked when it is none the reader knows, and no amount goes in until it is settled', () => {
    const reading = under('As of 30 September 2026\nUnits: tens of thousands of dollars');
    expect(needs(reading)).toEqual({
      scale:
        'The title in A2 says "tens of thousands of dollars", and that is no unit this portal reads. Are the amounts whole, in thousands or in millions?',
    });
    expect(codesOf(reading)).toEqual(['5 unit_unsure', '6 unit_unsure']);
    const settled = under('As of 30 September 2026\nUnits: see the notes', { scale: 'Thousands' });
    expect([first(settled, 'cost'), needs(settled)]).toEqual(['12500000.00', {}]);
  });

  it('is not asked where every heading states its own', () => {
    const head = 'Company | Cost ($000) | Fair value ($000)';
    const reading = under('As of 30 September 2026\nUnits: see the notes', {}, head);
    expect([first(reading, 'cost'), needs(reading)]).toEqual(['12500000.00', {}]);
  });
});

describe('a currency in the title', () => {
  const HEAD = 'Company | Cost ($k) | Fair value ($k)';

  it('that names none is asked, and never taken for the one of the book', () => {
    const local = under('As of 30 September 2026, amounts in local currency in thousands');
    expect(needs(local)).toEqual({
      currency:
        'The title in A1 says "amounts in local currency in thousands", and that names no one currency.',
    });
    expect(codesOf(local)).toEqual(['unit_taken', '4 currency_unsure', '5 currency_unsure']);
    expect(first(local, 'currency')).toBeNull();
    const unknown = under('As of 30 September 2026 (in thousands)\nCurrency: Doubloons');
    expect(needs(unknown)).toEqual({
      currency: 'The title in A2 says "Doubloons", and that names no one currency.',
    });
    const answered = under('As of 30 September 2026 (in thousands)\nCurrency: Doubloons', {
      currency: 'EUR',
    });
    expect([first(answered, 'currency'), needs(answered)]).toEqual(['EUR', {}]);
  });

  it('is no question where the amounts or a column say it', () => {
    const signs = under('As of 30 September 2026\nCurrency: various', {}, HEAD);
    expect([first(signs, 'currency'), needs(signs)]).toEqual(['USD', {}]);
    const column = readSheets(
      drawnSheet(
        'Holdings',
        `
Amounts in local currency, as of 30 September 2026
Company | Vehicle | Currency | Cost
Trial Cedar Holdings | Sample Beach Co-Invest I | EUR | 12500000
Trial Birch Holdings | Sample Beach Co-Invest I | GBP | 8000000
`,
      ),
    );
    expect(column.rows.map(({ values }) => values.currency)).toEqual(['EUR', 'GBP']);
    expect(needs(column)).toEqual({});
  });
});

describe('two titles that do not say the same', () => {
  it('of the unit are asked about, and nothing is multiplied by either', () => {
    const reading = under('As of 30 September 2026, USD in millions\nAmounts in thousands');
    expect(needs(reading)).toEqual({
      scale:
        'The title in A2 says "Amounts in thousands", and the title in A1 says millions. One answer is for every row: amounts in two units belong on two sheets. Are they whole, in thousands or in millions?',
    });
    expect(codesOf(reading)).toEqual(['5 unit_unsure', '6 unit_unsure']);
    const settled = under('As of 30 September 2026, USD in millions\nAmounts in thousands', {
      scale: 'Thousands',
    });
    expect([first(settled, 'cost'), needs(settled)]).toEqual(['12500000.00', {}]);
  });

  it('of the currency are asked about once', () => {
    const reading = under('As of 30 September 2026, USD in thousands\nAmounts in EUR');
    expect(needs(reading)).toEqual({
      currency: 'The title in A1 says USD and the title in A2 says EUR.',
    });
    expect(codesOf(reading)).toEqual(['unit_taken', '5 currency_unsure', '6 currency_unsure']);
    const settled = under('As of 30 September 2026, USD in thousands\nAmounts in EUR', {
      currency: 'EUR',
    });
    expect([first(settled, 'currency'), needs(settled)]).toEqual(['EUR', {}]);
  });

  it('are both overruled by a column, and that is said of each', () => {
    const reading = readSheets(
      drawnSheet(
        'Holdings',
        `
USD in thousands
Amounts in EUR
Company | Vehicle | As of | Currency | Cost
Trial Cedar | Sample Beach Co-Invest I | 2026-09-30 | GBP | 12500
`,
      ),
    );
    expect(first(reading, 'currency')).toBe('GBP');
    expect(saidLines(sheetOf(reading)).filter((line) => line.includes('GBP'))).toEqual([
      'warning: The title in A1 says USD, and the currency column says GBP in 1 row. The column is taken.',
      'warning: The title in A2 says EUR, and the currency column says GBP in 1 row. The column is taken.',
    ]);
  });

  it('are no question where they say the same in other words, or where one is a note below', () => {
    const same = under('As of 30 September 2026, USD in thousands\nAmounts in $000s');
    expect([first(same, 'cost'), first(same, 'currency'), needs(same)]).toEqual([
      '12500000.00',
      'USD',
      {},
    ]);
    const noted = readSheets(
      drawnSheet(
        'Holdings',
        `
USD in thousands
Company | Vehicle | As of | Cost
Trial Cedar | Sample Beach Co-Invest I | 2026-09-30 | 12500
Trial Birch | Sample Beach Co-Invest I | 2026-09-30 | 8000

Amounts in EUR millions were converted at the rate of the last day
`,
      ),
    );
    expect([first(noted, 'cost'), first(noted, 'currency'), needs(noted)]).toEqual([
      '12500000.00',
      'USD',
      {},
    ]);
  });

  it('are no question where one is over another table of the sheet', () => {
    const reading = readSheets(
      drawnSheet(
        'Holdings',
        `
USD in millions
Company | Vehicle | As of | Cost | Fair value
Trial Cedar | Sample Beach Co-Invest I | 2026-09-30 | 12.5 | 14
Trial Birch | Sample Beach Co-Invest I | 2026-09-30 | 8 | 9

EUR in thousands
Company | Quarter end | Revenue | EBITDA
Trial Cedar | 2026-09-30 | 20000 | 4500
Trial Birch | 2026-09-30 | 30000 | 7500
`,
      ),
    );
    expect(reading.sheets.map(({ needs: asked }) => asked)).toEqual([[], []]);
    expect(reading.rows.map(({ values }) => values.currency)).toEqual(['USD', 'USD', 'EUR', 'EUR']);
  });
});

describe('a currency in a heading', () => {
  const table = (head: string): BookFileReading =>
    readSheets(
      drawnSheet(
        'Holdings',
        `
${head}
Trial Cedar Holdings | Sample Beach Co-Invest I | 2026-09-30 | 12500000
Trial Birch Holdings | Sample Beach Co-Invest I | 2026-09-30 | 8000000
`,
      ),
    );

  it('that names none, or two, is asked', () => {
    const local = table('Company | Vehicle | As of | Cost (local currency)');
    expect(needs(local)).toEqual({
      currency: 'The heading in D1 says "Cost (local currency)", and that names no one currency.',
    });
    const two = table('Company | Vehicle | As of | Cost (USD / EUR)');
    expect(needs(two)).toEqual({
      currency: 'The heading in D1 says "Cost (USD / EUR)", and that names no one currency.',
    });
    expect(codesOf(two)).toEqual(['2 currency_unsure', '3 currency_unsure']);
  });
});

describe('a cell of the currency column that names none', () => {
  it('holds its row, and nothing is taken for it', () => {
    const reading = readSheets(
      drawnSheet(
        'Holdings',
        `
Company | Vehicle | As of | Cost | Currency
Trial Cedar Holdings | Sample Beach Co-Invest I | 2026-09-30 | 12500000 | Doubloons
Trial Birch Holdings | Sample Beach Co-Invest I | 2026-09-30 | 8000000 | USD
`,
      ),
    );
    expect(reading.rows.map(({ values }) => values.currency)).toEqual([null, 'USD']);
    expect(reading.rows.flatMap(saidLines)).toEqual([
      'error E2: "Doubloons" is not a currency this can read. Use its three-letter code, such as USD or EUR.',
    ]);
    expect(saidLines(sheetOf(reading))).toEqual([]);
  });
});

describe('a day over the table', () => {
  it('of a label that says only "Date" is the day of the figures at the end of a month', () => {
    const reading = under('Date: 30-Sep-26\nAmounts in USD thousands');
    expect([first(reading, 'asOf'), first(reading, 'entryDate')]).toEqual([
      '2026-09-30',
      undefined,
    ]);
    // Any other day is offered, and asked about.
    const other = under('Date: 14-Oct-26\nAmounts in USD thousands');
    expect(needs(other)).toEqual({
      asOf: 'Nothing in the file says which day the figures are of. The title in A1 says Oct 14, 2026, and not that the figures are of that day.',
    });
    expect(first(other, 'entryDate')).toBeUndefined();
  });

  it('of such a label over a list is the day of the list, and of nothing in it', () => {
    const reading = readSheets(
      drawnSheet(
        'Pipeline',
        `
Date: 14-Oct-26
Deal | Sponsor | Stage
Trial Cedar buyout | Example Partners | Screening
Trial Birch buyout | Example Partners | Screening
`,
      ),
    );
    expect(first(reading, 'receivedDate')).toBeUndefined();
    expect(Object.keys(needs(reading))).toContain('receivedDate');
  });

  it('that cannot be read is named in the question', () => {
    const reading = under('As of: end of the summer\nAmounts in USD thousands');
    expect(needs(reading)).toEqual({
      asOf: 'Nothing in the file says which day the figures are of. The title in A1 says "end of the summer" and gives no full date.',
    });
  });
});

describe('a value of a list over the table', () => {
  it('that is not on the list is asked once, and the answer is used', () => {
    const titles = 'As of 30 September 2026, USD thousands\nSector: Materials';
    const reading = under(titles);
    expect(sheetOf(reading).needs).toEqual([
      {
        field: 'sector:materials',
        label: 'Sector "Materials"',
        reason:
          'The title in A2 says "Materials" for the sector, and the list has no such value. Which is it: Software, Healthcare, Industrials, Consumer, Business services, Financial services or Energy transition? Say "none" to leave it empty.',
      },
    ]);
    expect(saidLines(sheetOf(reading)).filter((line) => line.includes('Materials'))).toEqual([]);
    const answered = under(titles, { 'sector:materials': 'Industrials' });
    expect([first(answered, 'sector'), needs(answered)]).toEqual(['sector.industrials', {}]);
  });
});

describe('a year in a title', () => {
  const list = (title: string): BookFileReading =>
    readSheets(
      drawnSheet(
        'Schedule',
        `
${title}
Investment | Cost | Fair value
Trial Cedar Holdings | 12500000 | 14000000
`,
      ),
    );

  it('is no day of a schedule, and no part of the name beside it', () => {
    for (const title of [
      'Sample Beach Co-Invest I - 2026',
      'Sample Beach Co-Invest I, 2026',
      'Sample Beach Co-Invest I 2026',
      'Sample Beach Co-Invest I (2026)',
      '2026 Sample Beach Co-Invest I',
      '2026 holdings of Sample Beach Co-Invest I',
    ]) {
      const reading = list(title);
      expect(first(reading, 'vehicle'), title).toBe('Sample Beach Co-Invest I');
      expect(needs(reading), title).toEqual({
        asOf: 'Nothing in the file says which day the figures are of. The title in A1 says "2026" and gives no full date.',
      });
    }
  });

  it('gives a quarter in the name of the tab its year, and what is so put together is to be checked', () => {
    const tab = drawnSheet(
      'Holdings Q3',
      `
Investment | Vehicle | Cost | Fair value
Trial Cedar Holdings | Sample Beach Co-Invest I | 12500000 | 14000000
`,
    );
    const sheet = sheetOf(readSheets(tab, [], 'Portfolio 2026.xlsx'));
    expect(sheet.fixed).toContainEqual({
      field: 'asOf',
      value: '2026-09-30',
      from: 'the name of the sheet (its year is from the name of the file)',
    });
    expect(sheet.confidence).toBe('likely');
  });

  it('is part of a name that has no number of its own, or that goes on behind it', () => {
    expect(first(list('Sample Beach Co-Invest 2021'), 'vehicle')).toBe(
      'Sample Beach Co-Invest 2021',
    );
    const company = readSheets(
      drawnSheet(
        'Figures',
        `
Trial 2020 Health Holdings
Quarter | LTM Revenue | LTM EBITDA
Q1 2026 | 104000000 | 21000000
`,
      ),
    );
    expect(first(company, 'company')).toBe('Trial 2020 Health Holdings');
  });

  it('that is a fiscal one is the end of it for a company, and is asked over a schedule', () => {
    for (const [title, said] of [
      ['FY26 holdings of Sample Beach Co-Invest I', 'FY26'],
      ['Sample Beach Co-Invest I, fiscal year 2026', 'fiscal year 2026'],
    ] as const)
      expect(needs(list(title)), title).toEqual({
        asOf: `Nothing in the file says which day the figures are of. The title in A1 says "${said}" and gives no full date.`,
      });
    const ended = list('Sample Beach Co-Invest I, year ended 2025');
    expect([first(ended, 'asOf'), needs(ended)]).toEqual(['2025-12-31', {}]);
    const companies = readSheets(
      drawnSheet(
        'Figures',
        `
FY25 figures
Company | LTM Revenue | LTM EBITDA
Trial Cedar Holdings | 104000000 | 21000000
`,
      ),
    );
    expect([first(companies, 'periodEnd'), needs(companies)]).toEqual(['2025-12-31', {}]);
  });
});

describe('words in a title that say what its figures are', () => {
  /** What a title over a schedule, or over the figures of one company, gives as whose they are. */
  const vehicleIn = (title: string, choices: BookChoices['sheets'] = []): string | undefined =>
    sheetOf(
      readSheets(
        drawnSheet(
          'Sheet1',
          `\n${title}\nCompany | Cost | FMV\nTrial Oak Holdings | 9000 | 11000\n`,
        ),
        choices,
      ),
    ).fixed.find(({ field }) => field === 'vehicle')?.value;
  const companyIn = (title: string): string | undefined =>
    sheetOf(
      readSheets(
        drawnSheet(
          'Sheet1',
          `
${title}
 | Q1 2026 | Q2 2026 | Q3 2026
LTM Revenue | 9000 | 9100 | 9200
LTM EBITDA | 900 | 910 | 920
`,
        ),
      ),
    ).fixed.find(({ field }) => field === 'company')?.value;

  it.each([
    'Sample Beach Co-Invest I, fair value by quarter',
    'Sample Beach Co-Invest I, NAV by quarter',
    'Sample Beach Co-Invest I, schedule of investments by company',
    'Sample Beach Co-Invest I Fair Value by Quarter',
    'Sample Beach Co-Invest I - Value over time',
    'Fair value by quarter, Sample Beach Co-Invest I',
    'Fair value by quarter for Sample Beach Co-Invest I',
    'Sample Beach Co-Invest I Portfolio Company Valuations',
    'Sample Beach Co-Invest I Portfolio Company Metrics',
    'Sample Beach Co-Invest I Unrealized Investments',
    'Sample Beach Co-Invest I Top 10 Holdings',
    'Sample Beach Co-Invest I Cost and Fair Value',
    'Sample Beach Co-Invest I Returns Summary',
    'Sample Beach Co-Invest I Fund Summary',
    'Sample Beach Co-Invest I Performance by Sector and Region',
  ])('are no part of the vehicle: %s', (title) => {
    expect(vehicleIn(title)).toBe('Sample Beach Co-Invest I');
  });

  it.each([
    'Trial Cedar Holdings, revenue and EBITDA by quarter',
    'Trial Cedar Holdings, summary P&L',
    'Trial Cedar Holdings KPIs',
    'Trial Cedar Holdings Key Metrics',
    'Trial Cedar Holdings Income Statement',
    'Trial Cedar Holdings Historical Financials',
    'Trial Cedar Holdings Quarterly Results',
    'Trial Cedar Holdings LTM EBITDA',
    'Trial Cedar Holdings - Operating Metrics',
    'Key Metrics - Trial Cedar Holdings',
    'Revenue and EBITDA, Trial Cedar Holdings',
  ])('are no part of the company: %s', (title) => {
    expect(companyIn(title)).toBe('Trial Cedar Holdings');
  });

  it.each([
    ['Trial Deep Value', 'Trial Deep Value'],
    ['Trial Metrics', 'Trial Metrics'],
    ['Trial Total Return', 'Trial Total Return'],
    ['Trial Cedar Capital KPIs', 'Trial Cedar Capital'],
    ['Cost Plus Holdings KPIs', 'Cost Plus Holdings'],
    ['Revenue Cycle Partners', 'Revenue Cycle Partners'],
    ['Returns, Inc.', 'Returns, Inc.'],
  ])('leave a name that is made of such words whole: %s', (title, name) => {
    expect(companyIn(title)).toBe(name);
  });

  it.each([
    ['Trial Cedar Value Fund II', 'Trial Cedar Value Fund II'],
    ['Trial Total Return Fund II Performance', 'Trial Total Return Fund II'],
    ['Sample Beach Co-Invest Fund Summary', 'Sample Beach Co-Invest Fund'],
  ])('leave a vehicle that is made of such words whole: %s', (title, name) => {
    // The name of a fund can be a sponsor's too, so it counts once a person says that these are ours.
    expect(vehicleIn(title, [{ sheet: 'Sheet1', use: true, kind: 'holding' }])).toBe(name);
  });
});
