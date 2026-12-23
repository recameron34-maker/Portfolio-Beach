import { describe, expect, it } from 'vitest';
import { drawnSheet, gridOf, readSheets, rowLines, saidLines, sheetOf } from './fixtures.js';
import type { BookFileReading, BookGrid } from './reading.js';

/*
 * A unit or a currency written beside a name, through the whole reader (decision 0041, D7): it is
 * said of the amounts and is no part of the name, whether the name is the title of a sheet, stands
 * beside its label, or is over a group of rows. And sheets made of blocks, each under a title of
 * its own. Every name is invented.
 */

const sheet = (...lines: string[]): BookGrid => drawnSheet('Data', `\n${lines.join('\n')}\n`);
/** What each row says in some fields. */
const values = (reading: BookFileReading, ...keys: string[]): string[] =>
  reading.rows.map((row) => keys.map((key) => row.values[key] ?? 'none').join(' | '));
const needs = (reading: BookFileReading): Record<string, string> =>
  Object.fromEntries(sheetOf(reading).needs.map(({ field, reason }) => [field, reason]));
const fixedAs = (reading: BookFileReading): string[] =>
  sheetOf(reading).fixed.map(({ field, value, from }) => `${field} is ${value}, from ${from}`);
/** The rows that wait for a person, with why. */
const held = (reading: BookFileReading): string[] =>
  reading.rows.flatMap(({ row, findings }) =>
    findings.flatMap(({ severity, message }) => (severity === 'error' ? `${row}: ${message}` : [])),
  );

const QUARTERS = ['LTM | Q1 2026 | Q2 2026', 'Revenue | 90000 | 91000', 'EBITDA | 9000 | 9100'];
/** The same in whole amounts, which need no unit. */
const IN_WHOLE = QUARTERS.map((line) =>
  line.replace(/\b(9\d*) \|/g, '$1000 |').replace(/\b(9\d*)$/, '$1000'),
);
const HOLDINGS = [
  'Company | Cost | FMV',
  'Trial Cedar Holdings | 90000 | 120000',
  'Trial Oak Holdings | 80000 | 85000',
];

describe('a day beside a name', () => {
  // Each has a word that leads up to a day inside one of its own: "as", "at", "per", "to", "of".
  const names = [
    'Trial Eastern Co-Invest',
    'Sample Coast Co-Invest II',
    'Trial Platform Fund of Funds I',
    'Mock Water Co-Invest III, L.P.',
    'Example Harper Co-Invest I',
    'Trial Storage Co-Invest IV',
    'Sample Profile Co-Invest V',
  ];
  const days = [
    'as of September 30, 2026',
    'as at 30 September 2026',
    'at 30-Sep-26',
    'at 9/30/2026',
    'per 30.09.2026',
    'for the quarter ended September 30, 2026',
  ];

  it.each(names)('leaves the whole of it: %s', (name) => {
    const titles = days.flatMap((day) => [`${name} ${day}`, `${name}, ${day}`, `${name} (${day})`]);
    for (const title of [...titles, ...titles.map((one) => `Vehicle: ${one}`)]) {
      const reading = readSheets(
        sheet(title, 'Company | Cost | FMV', 'Trial Cedar Holdings | 90000000 | 120000000'),
      );
      expect([title, ...values(reading, 'vehicle', 'asOf')]).toEqual([
        title,
        `${name} | 2026-09-30`,
      ]);
    }
  });
});

describe('a day beside the name of a company', () => {
  it.each(['Trial Eastern Holdings', 'Trial Platform Services', 'Sample Coast Tools, Inc.'])(
    'leaves the whole of it: %s',
    (name) => {
      for (const day of ['as of September 30, 2026', 'as at 30 September 2026', 'at 30-Sep-26']) {
        const reading = readSheets(sheet(`${name} ${day}`, ...IN_WHOLE));
        expect(values(reading, 'company')).toEqual([name, name]);
      }
    },
  );
});

describe('a unit beside a name in a title', () => {
  it.each([
    'Trial Cedar Holdings, USD in thousands',
    'Trial Cedar Holdings, amounts in USD thousands',
    'Trial Cedar Holdings, in thousands of US dollars',
    'Trial Cedar Holdings, quarterly financials, USD in thousands',
    'Trial Cedar Holdings, unaudited, USD in thousands',
    'Trial Cedar Holdings (unaudited, USD in thousands)',
    'Trial Cedar Holdings - USD in thousands',
    'Trial Cedar Holdings: USD in thousands',
    'Quarterly financials: Trial Cedar Holdings: USD in thousands',
    'Trial Cedar Holdings USD in thousands',
    'Trial Cedar Holdings in $000s',
    'Trial Cedar Holdings $000',
    'Quarterly financials for Trial Cedar Holdings, $000',
    'Company: Trial Cedar Holdings (USD in thousands)',
    'Company: Trial Cedar Holdings, USD in thousands',
    'Company | Trial Cedar Holdings ($000)',
  ])('is applied, and is no part of the name: %s', (title) => {
    const reading = readSheets(sheet(title, ...QUARTERS));
    expect(values(reading, 'company', 'revenueLtm', 'currency')).toEqual([
      'Trial Cedar Holdings | 90000000.00 | USD',
      'Trial Cedar Holdings | 91000000.00 | USD',
    ]);
    expect(sheetOf(reading).needs).toEqual([]);
  });

  it('is of a vehicle as well, with the day', () => {
    for (const title of [
      'Sample Beach Co-Invest I, L.P., EUR in thousands, September 30, 2026',
      'Vehicle: Sample Beach Co-Invest I, L.P. (EUR in thousands) as of September 30, 2026',
      'Vehicle | Sample Beach Co-Invest I, L.P. (as of September 30, 2026, EUR 000)',
      'Sample Beach Co-Invest I, L.P.: September 30, 2026: EUR 000',
    ]) {
      const reading = readSheets(sheet(title, ...HOLDINGS));
      expect(values(reading, 'vehicle', 'asOf', 'cost', 'currency'), title).toEqual([
        'Sample Beach Co-Invest I, L.P. | 2026-09-30 | 90000000.00 | EUR',
        'Sample Beach Co-Invest I, L.P. | 2026-09-30 | 80000000.00 | EUR',
      ]);
    }
  });

  it('is told from the name by a colon too', () => {
    const LEDGER = ['Date | Type | Amount', '3/31/2026 | Capital call | 9'];
    for (const [said, amount] of [
      ['EUR m', '9000000.00'],
      ['EUR in thousands', '9000.00'],
    ]) {
      const reading = readSheets(sheet(`Example Growth Partners III: ${said ?? ''}`, ...LEDGER));
      expect(values(reading, 'fund', 'amount', 'currency'), said).toEqual([
        `Example Growth Partners III | ${amount ?? ''} | EUR`,
      ]);
    }
  });

  it('is none where a line gives the rate between two currencies', () => {
    for (const rate of ['FX rate: EUR/USD 1.10', 'EUR/USD: 1.0850', '1.10 USD per EUR']) {
      const reading = readSheets(sheet('Sample Beach Co-Invest I', rate, ...HOLDINGS));
      expect(values(reading, 'currency'), rate).toEqual(['USD', 'USD']);
      expect(fixedAs(reading), rate).toContain(
        'currency is USD, from the currency of the book, because the file names none',
      );
    }
  });

  it('is none where the letters are the name itself', () => {
    for (const name of [
      'Project M',
      'Project K',
      'Trial Cedar MM',
      'Trial Cedar, K.K.',
      'Trial Cedar, S.A.',
      'Trial Cedar, Inc.',
      'Trial Cedar (Luxembourg) S.a r.l.',
    ]) {
      const labelled = readSheets(sheet(`Company: ${name}`, ...QUARTERS));
      expect(values(labelled, 'company')[0], name).toBe(name);
      expect(sheetOf(labelled).scale, name).toBe('1');
    }
    const fund = readSheets(sheet('Vehicle: Sample Beach Fund II EUR', ...HOLDINGS));
    expect(values(fund, 'vehicle')[0]).toBe('Sample Beach Fund II EUR');
  });
});

describe('a currency beside the name over a group', () => {
  const groups = (first: string, second: string, ...title: string[]): BookGrid =>
    sheet(
      ...title,
      'Company | As of | Cost | FMV',
      `${first} | | |`,
      'Trial Cedar Holdings | 2026-09-30 | 9000000 | 12000000',
      `Total ${first} | | 9000000 | 12000000`,
      `${second} | | |`,
      'Trial Birch Holdings | 2026-09-30 | 8000000 | 8500000',
      `Total ${second} | | 8000000 | 8500000`,
    );
  const both = ['vehicle', 'cost', 'currency'];

  it('is the one of the amounts under it, and is said', () => {
    for (const [first, second] of [
      ['Sample Beach Co-Invest I (USD)', 'Sample Beach Co-Invest II (EUR)'],
      ['Sample Beach Co-Invest I, USD', 'Sample Beach Co-Invest II, EUR'],
      ['Sample Beach Co-Invest I - USD', 'Sample Beach Co-Invest II - EUR'],
      ['Sample Beach Co-Invest I', 'Sample Beach Co-Invest II (EUR)'],
    ] as const) {
      const reading = readSheets(groups(first, second));
      expect(values(reading, ...both), second).toEqual([
        'Sample Beach Co-Invest I | 9000000.00 | USD',
        'Sample Beach Co-Invest II | 8000000.00 | EUR',
      ]);
      expect(held(reading), second).toEqual([]);
      expect(saidLines(sheetOf(reading)), second).toContain(
        'warning: 1 row is read in EUR, as the heading over it in A5 says.',
      );
      expect(
        sheetOf(reading).totals.every(({ agrees }) => agrees),
        second,
      ).toBe(true);
    }
  });

  it('is the one of the sheet where every heading says the same', () => {
    const reading = readSheets(
      groups('Sample Beach Co-Invest I (EUR)', 'Sample Beach Co-Invest II (EUR)'),
    );
    expect(values(reading, 'currency')).toEqual(['EUR', 'EUR']);
    expect(fixedAs(reading)).toEqual([
      'currency is EUR, from the headings over the rows, as in A2',
    ]);
  });

  it('holds its rows where the title names another, until a person says which', () => {
    const drawn = groups(
      'Sample Beach Co-Invest I (USD)',
      'Sample Beach Co-Invest II (EUR)',
      'Schedule of investments, amounts in USD',
    );
    const reading = readSheets(drawn);
    expect(values(reading, 'currency')).toEqual(['USD', 'none']);
    expect(held(reading)).toEqual([
      '7: The heading over the row in A6 says EUR and the title in A1 says USD. Say which it is.',
    ]);
    const answered = readSheets(drawn, [{ sheet: 'Data', use: true, fixed: { currency: 'USD' } }]);
    expect(values(answered, 'currency')).toEqual(['USD', 'USD']);
    expect(held(answered)).toEqual([]);
  });

  it('gives way to a column of its own', () => {
    const reading = readSheets(
      sheet(
        'Company | As of | Currency | Cost',
        'Sample Beach Co-Invest II (EUR) | | |',
        'Trial Cedar Holdings | 2026-09-30 | GBP | 9000000',
      ),
    );
    expect(values(reading, 'vehicle', 'currency')).toEqual(['Sample Beach Co-Invest II | GBP']);
  });

  it('keeps the name as the file lists it, where it is listed so', () => {
    const vehicles = gridOf('Vehicles', [
      ['Vehicle', 'Currency'],
      ['Sample Beach Co-Invest I', 'USD'],
      ['Sample Beach Co-Invest II (EUR)', 'EUR'],
    ]);
    const reading = readSheets([
      groups('Sample Beach Co-Invest I', 'Sample Beach Co-Invest II (EUR)'),
      vehicles,
    ]);
    expect(rowLines(reading).find((line) => line.includes('Trial Birch'))).toContain(
      'Sample Beach Co-Invest II (EUR)',
    );
  });
});

describe('a unit beside the name over a group', () => {
  it('is the one of the sheet where it stands over all its rows', () => {
    const reading = readSheets(
      sheet(
        'Company | As of | Cost',
        'Sample Beach Co-Invest I (USD in thousands) | |',
        'Trial Cedar Holdings | 2026-09-30 | 90000',
        'Sample Beach Co-Invest II (EUR in thousands) | |',
        'Trial Birch Holdings | 2026-09-30 | 80000',
      ),
    );
    expect(values(reading, 'vehicle', 'cost', 'currency')).toEqual([
      'Sample Beach Co-Invest I | 90000000.00 | USD',
      'Sample Beach Co-Invest II | 80000000.00 | EUR',
    ]);
    expect(saidLines(sheetOf(reading))).toContain(
      'note: Amounts are read in thousands, as the heading in A2 says.',
    );
  });

  it('is asked where not every group says the same', () => {
    const drawn = sheet(
      'Company | As of | Cost',
      'Sample Beach Co-Invest I | |',
      'Trial Cedar Holdings | 2026-09-30 | 90000000',
      'Sample Beach Co-Invest II (EUR in thousands) | |',
      'Trial Birch Holdings | 2026-09-30 | 80000',
    );
    const reading = readSheets(drawn);
    expect(needs(reading).scale).toBe(
      'The heading in A4 says "EUR in thousands", and not every group of rows says so. One answer is for every row: amounts in two units belong on two sheets. Are they whole, in thousands or in millions?',
    );
    expect(held(reading)).toHaveLength(2);
  });

  it('is asked where a title says another', () => {
    const reading = readSheets(
      sheet(
        'Schedule of investments, amounts in millions',
        'Company | As of | Cost',
        'Sample Beach Co-Invest I (USD in thousands) | |',
        'Trial Cedar Holdings | 2026-09-30 | 90000',
      ),
    );
    expect(needs(reading).scale).toBe(
      'The heading in A3 says "USD in thousands", and the title in A1 says millions. One answer is for every row: amounts in two units belong on two sheets. Are they whole, in thousands or in millions?',
    );
    expect(held(reading)).toHaveLength(1);
  });

  it('is asked where the name stands in a column, and applied where every name says so', () => {
    const HEAD = 'Company | Vehicle | As of | Cost';
    const cedar = 'Trial Cedar Holdings | Sample Beach Co-Invest I ($000) | 2026-09-30 | 90000';
    const birch = 'Trial Birch Holdings | Sample Beach Co-Invest II | 2026-09-30 | 80000';
    const some = readSheets(sheet(HEAD, cedar, birch));
    expect(needs(some).scale).toBe(
      'The name in cell B2 says "$000", and not every row says so. One answer is for every row: amounts in two units belong on two sheets. Are they whole, in thousands or in millions?',
    );
    const all = readSheets(sheet(HEAD, cedar));
    expect(values(all, 'cost')).toEqual(['90000000.00']);
    expect(saidLines(sheetOf(all))).toContain(
      'note: Amounts are read in thousands, as the name in cell B2 says.',
    );
  });
});

describe('a currency in the cell of a name', () => {
  const rows = (...lines: string[]): BookGrid =>
    sheet(
      ...lines,
      'Trial Cedar Holdings | Sample Beach Co-Invest I (USD) | 2026-09-30 | 9000000',
      'Trial Birch Holdings | Sample Beach Co-Invest II (EUR) | 2026-09-30 | 8000000',
    );
  const HEAD = 'Company | Vehicle | As of | Cost';

  it('holds the row where nothing says what its amounts are in', () => {
    const reading = readSheets(rows(HEAD));
    expect(values(reading, 'vehicle', 'currency')).toEqual([
      'Sample Beach Co-Invest I (USD) | USD',
      'Sample Beach Co-Invest II (EUR) | none',
    ]);
    expect(held(reading)).toEqual([
      '3: The name in cell B3 says EUR, and nothing here says what the amounts are in. Say which it is.',
    ]);
    expect(Object.keys(needs(reading))).toEqual(['currency']);
  });

  it('is of the vehicle where a title or a heading says what the amounts are in', () => {
    for (const lines of [['Amounts in USD', HEAD], ['Company | Vehicle | As of | Cost (USD)']]) {
      const reading = readSheets(rows(...lines));
      expect(values(reading, 'currency'), lines.join()).toEqual(['USD', 'USD']);
      expect(held(reading), lines.join()).toEqual([]);
    }
  });
});

describe('a sheet of blocks with a title each', () => {
  const block = (title: string, ...rows: string[]): string[] => [title, ...rows, ' '];

  it('gives the first block its own title, as the others have theirs', () => {
    const reading = readSheets(
      sheet(
        ...block('Sample Beach Co-Invest I', ...HOLDINGS, 'Total | 170000 | 205000'),
        ...block('Sample Beach Co-Invest II', 'Company | Cost | FMV', 'Trial Elm | 70000 | 71000'),
      ),
    );
    expect(values(reading, 'company', 'vehicle')).toEqual([
      'Trial Cedar Holdings | Sample Beach Co-Invest I',
      'Trial Oak Holdings | Sample Beach Co-Invest I',
      'Trial Elm | Sample Beach Co-Invest II',
    ]);
    expect(reading.rows[0]?.cells.vehicle).toBe('A1');
    expect(sheetOf(reading).skipped[0]).toEqual({
      row: 1,
      reason: 'It is the heading of the rows under it, and gives their vehicle.',
      text: 'Sample Beach Co-Invest I',
    });
    expect(Object.keys(needs(reading))).not.toContain('vehicle');
  });

  it('is so for the figures of companies, with a title over them all and lines between', () => {
    const reading = readSheets(
      sheet(
        'Sample Beach Partners: quarterly figures of the companies',
        ' ',
        ...block('Trial Cedar Holdings ($000)', 'Unaudited', ...QUARTERS),
        ...block('Trial Oak Holdings (EUR 000)', 'Unaudited', ...QUARTERS),
      ),
    );
    expect(values(reading, 'company', 'periodEnd', 'revenueLtm', 'currency')).toEqual([
      'Trial Cedar Holdings | 2026-03-31 | 90000000.00 | USD',
      'Trial Cedar Holdings | 2026-06-30 | 91000000.00 | USD',
      'Trial Oak Holdings | 2026-03-31 | 90000000.00 | EUR',
      'Trial Oak Holdings | 2026-06-30 | 91000000.00 | EUR',
    ]);
    expect(held(reading)).toEqual([]);
  });

  it('is so for the flows of funds, and without its headings said again', () => {
    const LEDGER = ['Date | Type | Amount', '3/31/2026 | Capital call | 9000000'];
    const flows = readSheets(
      sheet(
        ...block('Example Growth Partners III', ...LEDGER),
        ...block('Example Growth Partners IV', ...LEDGER),
      ),
    );
    expect(values(flows, 'fund')).toEqual([
      'Example Growth Partners III',
      'Example Growth Partners IV',
    ]);
    const once = readSheets(
      sheet(
        'Sample Beach Co-Invest I',
        ...HOLDINGS,
        'Sample Beach Co-Invest II | | ',
        'Trial Elm | 70000 | 71000',
      ),
    );
    expect(values(once, 'vehicle')).toEqual([
      'Sample Beach Co-Invest I',
      'Sample Beach Co-Invest I',
      'Sample Beach Co-Invest II',
    ]);
  });

  it('asks for what the first rows lack, and the answer is for those alone', () => {
    const drawn = sheet(
      'Portfolio overview',
      ...HOLDINGS,
      'Sample Beach Co-Invest II | | ',
      'Trial Elm | 70000 | 71000',
    );
    const reading = readSheets(drawn);
    expect(needs(reading).vehicle).toBe(
      'The headings over the rows give the vehicle, and rows 3 and 4 stand under none. An answer here is for those alone.',
    );
    const answered = readSheets(drawn, [
      { sheet: 'Data', use: true, fixed: { vehicle: 'Sample Beach Co-Invest I' } },
    ]);
    expect(values(answered, 'vehicle')).toEqual([
      'Sample Beach Co-Invest I',
      'Sample Beach Co-Invest I',
      'Sample Beach Co-Invest II',
    ]);
    expect(needs(answered).vehicle).toBeUndefined();
  });
});

describe('a label over a group', () => {
  const rows = ['Trial Cedar Holdings | 2026-09-30 | 9000000', 'Trial Elm | 2026-09-30 | 8000000'];
  const SCHEDULE = 'Company | As of | Cost';
  const [one = '', two = ''] = rows;

  it('says what the name beside it is of', () => {
    for (const label of ['Vehicle: ', 'Vehicle: | ', 'Vehicle | ']) {
      const reading = readSheets(
        sheet(
          SCHEDULE,
          `${label}Sample Beach Co-Invest I`,
          one,
          `${label}Sample Beach Co-Invest II (EUR)`,
          two,
        ),
      );
      expect(values(reading, 'company', 'vehicle', 'currency'), label).toEqual([
        'Trial Cedar Holdings | Sample Beach Co-Invest I | USD',
        'Trial Elm | Sample Beach Co-Invest II | EUR',
      ]);
      expect(needs(reading), label).toEqual({});
      expect(held(reading), label).toEqual([]);
    }
  });

  it('gives each block of a ledger its own fund, and no vehicle', () => {
    const LEDGER = ['Date | Type | Amount', '3/31/2026 | Capital call | 9000000'];
    for (const label of ['Fund: ', 'Fund: | ', 'Fund | ']) {
      const reading = readSheets(
        sheet(
          `${label}Example Growth Partners III`,
          ...LEDGER,
          ' ',
          `${label}Example Growth Partners IV`,
          ...LEDGER,
        ),
      );
      expect(values(reading, 'fund', 'vehicle'), label).toEqual([
        'Example Growth Partners III | none',
        'Example Growth Partners IV | none',
      ]);
      expect(held(reading), label).toEqual([]);
    }
  });

  it('is of the sponsor over commitments, and of the companies over their figures', () => {
    const commitments = readSheets(
      sheet(
        'Fund | Commitment | Paid in | NAV',
        'Sponsor: Example Partners',
        'Growth Fund III | 9000000 | 100000 | 1200000',
        'Sponsor: Trial Capital',
        'Buyout Fund II | 8000000 | 100000 | 1200000',
      ),
    );
    expect(values(commitments, 'fund', 'sponsor')).toEqual([
      'Growth Fund III | Example Partners',
      'Buyout Fund II | Trial Capital',
    ]);
    expect(needs(commitments).sections).toBeUndefined();
    for (const label of ['Company: ', 'Company: | ', 'Company | ']) {
      const figures = readSheets(
        sheet(
          `${label}Trial Cedar`,
          ...QUARTERS,
          ' ',
          `${label}Trial Oak (EUR in thousands)`,
          ...QUARTERS,
        ),
      );
      expect(values(figures, 'company', 'currency'), label).toEqual([
        'Trial Cedar | USD',
        'Trial Cedar | USD',
        'Trial Oak | EUR',
        'Trial Oak | EUR',
      ]);
    }
  });

  it('is set aside where a column gives the same, or a record has no place for it', () => {
    const reading = readSheets(
      sheet(
        'Company | Vehicle | As of | Cost',
        'Vehicle: Sample Beach Co-Invest I | | |',
        'Trial Cedar | Sample Beach Co-Invest I | 2026-09-30 | 9000000',
        'Client: Trial Endowment | | |',
        'Trial Elm | Sample Beach Co-Invest I | 2026-09-30 | 8000000',
      ),
    );
    expect(sheetOf(reading).skipped.map(({ row, reason }) => `${row}: ${reason}`)).toEqual([
      '2: It is a heading over the rows under it, and column B, "Vehicle", gives the vehicle of each.',
      '4: It is a heading over the rows under it. It gives their client, and a holding is recorded without one.',
    ]);
    expect(needs(reading)).toEqual({});
  });
});

describe('a line over a group that names nobody', () => {
  const HEAD = 'Company | Vehicle | As of | Cost';
  const rowOf = (company: string): string =>
    `${company} | Sample Beach Co-Invest I | 2026-09-30 | 9000000`;

  it('can be the currency of what is under it', () => {
    for (const [first, second] of [
      ['USD', 'EUR'],
      ['USD investments', 'EUR investments'],
      ['Investments in USD', 'Investments in EUR'],
      ['Currency: USD', 'Currency: EUR'],
      ['Currency: | USD', 'Currency: | EUR'],
      ['Amounts in USD', 'Amounts in EUR'],
      ['Realized (USD)', 'Unrealized (EUR)'],
      ['Realized', 'Unrealized (EUR)'],
    ] as const) {
      const reading = readSheets(
        sheet(HEAD, rowOf('Trial Ash'), first, rowOf('Trial Cedar'), second, rowOf('Trial Elm')),
      );
      expect(values(reading, 'company', 'currency'), second).toEqual([
        'Trial Ash | USD',
        'Trial Cedar | USD',
        'Trial Elm | EUR',
      ]);
      expect(needs(reading), second).toEqual({});
      expect(held(reading), second).toEqual([]);
      expect(saidLines(sheetOf(reading)), second).toContain(
        'warning: 1 row is read in EUR, as the heading over it in A5 says.'.replace(
          'A5',
          second.includes('|') ? 'B5' : 'A5',
        ),
      );
    }
  });

  it('says what the sheet is, and is not asked about', () => {
    const block = (name: string, day: string, ...rows: string[]): string[] => [
      name,
      'Schedule of investments',
      day,
      'Company | Cost | FMV',
      ...rows,
      ' ',
    ];
    const reading = readSheets(
      sheet(
        ...block('Sample Beach Co-Invest I', 'As of September 30, 2026', 'Trial Cedar | 9 | 12'),
        ...block('Sample Beach Co-Invest II', 'As of June 30, 2026', 'Trial Elm | 8 | 11'),
      ),
      [{ sheet: 'Data', use: true, scale: '1000000' }],
    );
    expect(values(reading, 'company', 'vehicle', 'asOf')).toEqual([
      'Trial Cedar | Sample Beach Co-Invest I | 2026-09-30',
      'Trial Elm | Sample Beach Co-Invest II | 2026-06-30',
    ]);
    expect(needs(reading)).toEqual({});
    expect(held(reading)).toEqual([]);
  });
});

describe('a day beside the name over a group', () => {
  it('is the one of the rows under it', () => {
    const reading = readSheets(
      sheet(
        'Portfolio as of September 30, 2026',
        'Company | Cost',
        'Sample Beach Co-Invest I | ',
        'Trial Cedar Holdings | 9000000',
        'Sample Beach Co-Invest II (as of June 30, 2026) | ',
        'Trial Elm | 8000000',
      ),
    );
    expect(values(reading, 'vehicle', 'asOf')).toEqual([
      'Sample Beach Co-Invest I | 2026-09-30',
      'Sample Beach Co-Invest II | 2026-06-30',
    ]);
  });
});

describe('plain names over blocks of figures', () => {
  it('are the companies when the same figures stand under each', () => {
    const reading = readSheets(
      sheet(
        'Trial Cedar',
        ...IN_WHOLE,
        ' ',
        'Trial Oak',
        ...IN_WHOLE,
        ' ',
        'Trial Elm',
        ...IN_WHOLE,
      ),
    );
    expect(values(reading, 'company', 'periodEnd')).toEqual([
      'Trial Cedar | 2026-03-31',
      'Trial Cedar | 2026-06-30',
      'Trial Oak | 2026-03-31',
      'Trial Oak | 2026-06-30',
      'Trial Elm | 2026-03-31',
      'Trial Elm | 2026-06-30',
    ]);
    expect(held(reading)).toEqual([]);
  });
});

describe('what the rows of a group are, beside the name over it', () => {
  const over = (...lines: string[]): BookFileReading =>
    readSheets(sheet('Schedule of investments, September 30, 2026', ...lines));

  it('is no part of the name: what is realized and what is not is of one vehicle', () => {
    const reading = over(
      'Company | Cost | FMV',
      'Sample Beach Co-Invest I - Unrealized Investments',
      'Trial Cedar Holdings | 9000000 | 12000000',
      'Sample Beach Co-Invest I - Realized Investments',
      'Trial Oak Holdings | 8000000 | 0',
    );
    expect(values(reading, 'company', 'vehicle')).toEqual([
      'Trial Cedar Holdings | Sample Beach Co-Invest I',
      'Trial Oak Holdings | Sample Beach Co-Invest I',
    ]);
    expect(sheetOf(reading).needs).toEqual([]);
  });

  it.each([
    'Sample Beach Co-Invest I Unrealized Investments',
    'Sample Beach Co-Invest I: Realized',
    'Sample Beach Co-Invest I (Exited)',
    'Sample Beach Co-Invest I Active Investments',
    'Active Investments - Sample Beach Co-Invest I',
    'Unrealized investments of Sample Beach Co-Invest I',
    'Sample Beach Co-Invest I, fair value by quarter',
    'Sample Beach Co-Invest I - Portfolio Companies',
  ])('is no part of the vehicle: %s', (line) => {
    const reading = over(
      'Company | Cost | FMV',
      line,
      'Trial Cedar Holdings | 9000000 | 12000000',
      'Sample Beach Co-Invest II',
      'Trial Oak Holdings | 8000000 | 8500000',
    );
    expect(values(reading, 'vehicle')).toEqual([
      'Sample Beach Co-Invest I',
      'Sample Beach Co-Invest II',
    ]);
  });

  it.each(['%s KPIs', '%s - Key Metrics', 'Key Metrics: %s', '%s, revenue and EBITDA'])(
    'is no part of the company: %s',
    (line) => {
      const [, ...figures] = IN_WHOLE;
      const reading = readSheets(
        sheet(
          IN_WHOLE[0] ?? '',
          line.replace('%s', 'Trial Cedar Holdings'),
          ...figures,
          line.replace('%s', 'Trial Oak Holdings'),
          ...figures,
        ),
      );
      expect(values(reading, 'company')).toEqual([
        'Trial Cedar Holdings',
        'Trial Cedar Holdings',
        'Trial Oak Holdings',
        'Trial Oak Holdings',
      ]);
    },
  );

  it('is no part of the fund over its flows', () => {
    const reading = readSheets(
      sheet(
        'Date | Type | Amount',
        'Example Growth Partners III Capital Activity',
        '2026-03-31 | Contribution | 9000000',
        'Example Growth Partners IV Capital Activity',
        '2026-03-31 | Contribution | 8000000',
      ),
    );
    expect(values(reading, 'fund')).toEqual([
      'Example Growth Partners III',
      'Example Growth Partners IV',
    ]);
  });

  it('is left in a name that the file lists so', () => {
    const reading = readSheets([
      gridOf('Vehicles', [['Vehicle'], ['Sample Beach Co-Invest I - Realized'], ['Sample SPV II']]),
      sheet(
        'Schedule of investments, September 30, 2026',
        'Company | Cost | FMV',
        'Sample Beach Co-Invest I - Realized',
        'Trial Cedar Holdings | 9000000 | 12000000',
      ),
    ]);
    const held = reading.rows.filter((row) => row.sheet === 'Data');
    expect(held.map(({ values: { vehicle } }) => vehicle)).toEqual([
      'Sample Beach Co-Invest I - Realized',
    ]);
  });
});
