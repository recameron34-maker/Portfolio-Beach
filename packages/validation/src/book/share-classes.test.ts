import { describe, expect, it } from 'vitest';
import {
  columnLines,
  dateCell,
  gridOf,
  readSheets,
  rowLines,
  saidLines,
  sheetOf,
  skippedLines,
} from './fixtures.js';
import type { BookCell } from './reading.js';

/*
 * The classes of a company and their rights as teams really list them (decision 0041, D21): a
 * capitalization table with headings of its own, a company named once over its classes, prices in
 * dollars and a ratio written "2:1". A schedule that values its lines stays a schedule.
 */

const dollars = (text: string): BookCell => ({
  text,
  kind: 'number',
  percent: false,
  shown: { currency: '$' },
});
const plain = (text: string): BookCell => ({ text, kind: 'number', percent: false });
/** A row's values without the blanks and the cells they came from. */
const valuesOf = (reading: ReturnType<typeof readSheets>): Record<string, string>[] =>
  reading.rows.map(({ values }) =>
    Object.fromEntries(
      Object.entries(values).filter((entry): entry is [string, string] => entry[1] !== null),
    ),
  );

describe('a list of share classes', () => {
  it('is known by its terms, whatever it is called, with the words a team uses', () => {
    const reading = readSheets(
      gridOf('Sheet3', [
        ['Trial portfolio: capitalization of each company'],
        [],
        [
          'Issuer',
          'Security',
          'Security type',
          '# of shares',
          'Price paid per share',
          'Total cost',
          'OIP',
          'Liq. pref',
          'Liquidation preference on',
          'Participating?',
          'Dividend rate',
          'PIK or cash',
          'Conversion',
          'Anti-dilution protection',
          'Shares O/S',
          'Original issue date',
        ],
        [
          'Trial Cedar Holdings',
          'Series B Preferred',
          'Preferred stock',
          plain('1250000'),
          dollars('10'),
          dollars('12500000'),
          dollars('10'),
          '1.0x',
          'Original issue price plus accrued',
          'Non-participating',
          '8.0%',
          'Accretes to preference',
          '2:1',
          'Broad-based weighted average',
          plain('30000000'),
          dateCell('2021-05-14'),
        ],
        [
          '',
          'Common A',
          'Common stock',
          plain('500000'),
          dollars('1.25'),
          dollars('625000'),
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          'None',
          plain('80000000'),
          dateCell('2021-05-14'),
        ],
      ]),
    );
    const sheet = sheetOf(reading);
    expect(sheet).toMatchObject({ use: true, kind: 'security', headerRow: 3, needs: [] });
    expect(columnLines(sheet)).toEqual([
      'A Issuer: company',
      'B Security: securityClass',
      'C Security type: securityType',
      'D # of shares: sharesHeld',
      'E Price paid per share: costPerShare',
      'F Total cost: cost',
      'G OIP: issuePrice',
      'H Liq. pref: preferenceMultiple',
      'I Liquidation preference on: preferenceBase',
      'J Participating?: participation',
      'K Dividend rate: dividendRate',
      'L PIK or cash: dividendForm',
      'M Conversion: conversionRatio',
      'N Anti-dilution protection: antiDilution',
      'O Shares O/S: sharesOutstanding',
      'P Original issue date: termsFrom',
    ]);
    expect(valuesOf(reading)).toEqual([
      {
        company: 'Trial Cedar Holdings',
        securityClass: 'Series B Preferred',
        securityType: 'security_type.preferred',
        termsFrom: '2021-05-14',
        sharesHeld: '1250000',
        cost: '12500000.00',
        costPerShare: '10',
        sharesOutstanding: '30000000',
        issuePrice: '10',
        preferenceMultiple: '1',
        preferenceBase: 'preference_base.issue_price_and_accrued',
        participation: 'participation.none',
        dividendRate: '0.08',
        dividendForm: 'dividend_form.pik_accrete',
        conversionRatio: '2',
        antiDilution: 'anti_dilution.weighted_average',
        currency: 'USD',
      },
      {
        company: 'Trial Cedar Holdings',
        securityClass: 'Common A',
        securityType: 'security_type.common',
        termsFrom: '2021-05-14',
        sharesHeld: '500000',
        cost: '625000.00',
        costPerShare: '1.25',
        sharesOutstanding: '80000000',
        antiDilution: 'anti_dilution.none',
        currency: 'USD',
      },
    ]);
  });

  it('takes "Security" for the class where the title says of which company they are', () => {
    const reading = readSheets(
      gridOf('Classes', [
        ['Trial Cedar Labs, Inc. as of September 30, 2026 (USD)'],
        ['Security', 'Type', 'Shares held by us', 'Cost', 'Shares outstanding', 'Rank'],
        ['Common', 'Common', '-', '-', '12400000', '4'],
        ['Series A Preferred', 'Preferred', '-', '-', '3100000', '3'],
        ['Series B Preferred', 'Preferred', '1171875', '7500000', '4250000', '2'],
      ]),
    );
    expect(columnLines(sheetOf(reading))[0]).toBe('A Security: securityClass');
    expect(
      valuesOf(reading).map(({ company, securityClass, sharesHeld }) => ({
        company,
        securityClass,
        sharesHeld,
      })),
    ).toEqual([
      { company: 'Trial Cedar Labs, Inc.', securityClass: 'Common' },
      { company: 'Trial Cedar Labs, Inc.', securityClass: 'Series A Preferred' },
      {
        company: 'Trial Cedar Labs, Inc.',
        securityClass: 'Series B Preferred',
        sharesHeld: '1171875',
      },
    ]);
  });

  it('asks whose the shares are when a sheet counts them and does not say: a table of the company has them all', () => {
    const asks = (heads: readonly string[], cells: readonly string[]): string[] =>
      sheetOf(
        readSheets(
          gridOf('Cap table', [
            ['Company', 'Class', 'Type', 'Issue price', 'Liquidation preference', ...heads],
            ['Trial Cedar Holdings', 'Series A Preferred', 'Preferred', '10', '1x', ...cells],
            ['Trial Cedar Holdings', 'Series B Preferred', 'Preferred', '12', '1x', ...cells],
          ]),
        ),
      )
        .findings.filter(({ code }) => code === 'shares_of_whom')
        .map(({ severity, message }) => `${severity}: ${message}`);
    const words =
      'warning: Column F, "Shares", is read as the shares we hold. In a company\'s own table of its shares they would be all there are of each class: if so, choose "Shares outstanding" for this column.';
    expect(asks(['Shares', '% fully diluted'], ['1,000,000', '10%'])).toEqual([words]);
    expect(asks(['Shares'], ['1,000,000'])).toEqual([words]);
    // An amount beside it may be what every holder put in, where the whole company stands there too.
    const raised = ['1,000,000', '10,000,000', '10%', '1'];
    expect(asks(['Shares', 'Total cost', '% fully diluted', 'Rank'], raised)).toEqual([words]);
    // What we paid, whose they are, or how many there are says it.
    expect(asks(['Shares', 'Cost'], ['1,000,000', '10,000,000'])).toEqual([]);
    expect(asks(['Shares held'], ['1,000,000'])).toEqual([]);
    expect(asks(['Our shares', '% fully diluted'], ['1,000,000', '10%'])).toEqual([]);
    expect(asks(['Shares', 'Shares outstanding'], ['5,000', '1,000,000'])).toEqual([]);
  });

  it('takes a line that adds the shares up for a total, with its word or without one', () => {
    const heads = ['Company', 'Class', 'Shares held', 'Cost', 'Shares outstanding', 'Rank'];
    const rows = [
      ['Trial Cedar Holdings', 'Series B Preferred', '1,250,000', '12,500,000', '30,000,000', '1'],
      ['Trial Cedar Holdings', 'Series A Preferred', '250,000', '2,000,000', '10,000,000', '2'],
      ['Trial Cedar Holdings', 'Common', '500,000', '500,000', '80,000,000', '3'],
    ];
    for (const total of ['Total', '']) {
      const reading = readSheets(
        gridOf('Cap table', [heads, ...rows, ['', total, '2,000,000', '15,000,000', '', '']]),
      );
      expect(reading.rows.map(({ row }) => row)).toEqual([2, 3, 4]);
      expect(sheetOf(reading).totals).toEqual([
        expect.objectContaining({ row: 5, field: 'cost', stated: '15000000.00', agrees: true }),
      ]);
    }
  });

  it('keeps a class whose cap counts the total: a word of its own list is no sum of other rows', () => {
    const heads = [
      ...['Company', 'Class', 'Type', 'Participation'],
      ...['Participation cap', 'What the cap counts', 'Cost'],
    ];
    const row = (cls: string, counts: string): string[] => [
      'Trial Cedar Holdings',
      cls,
      'Preferred',
      'Capped participation',
      '3x',
      counts,
      '1,000,000',
    ];
    const reading = readSheets(
      gridOf('Securities', [
        heads,
        row('Series A Preferred', 'total'),
        row('Series B Preferred', 'Total'),
        row('Series C Preferred', 'In total'),
        row('Series D Preferred', 'Participation only'),
        ['Trial Cedar Holdings', 'Total', 'Preferred', '', '', '', '4,000,000'],
      ]),
    );
    // Words its list does not have are asked about on the row, which is still a class.
    const others = readSheets(
      gridOf('Securities', [
        heads,
        row('Series A Preferred', 'On the total'),
        row('Series B Preferred', 'Grand total'),
        row('Series C Preferred', 'Participation only'),
      ]),
    );
    expect(skippedLines(sheetOf(others))).toEqual([]);
    expect(
      valuesOf(others).map(({ securityClass, capCounts }) => [securityClass, capCounts ?? null]),
    ).toEqual([
      ['Series A Preferred', 'cap_basis.total'],
      ['Series B Preferred', null],
      ['Series C Preferred', 'cap_basis.participation_only'],
    ]);
    expect(others.rows.map((row) => saidLines(row))).toEqual([[], [expect.any(String)], []]);
    expect(
      valuesOf(reading).map(({ securityClass, capCounts }) => [securityClass, capCounts]),
    ).toEqual([
      ['Series A Preferred', 'cap_basis.total'],
      ['Series B Preferred', 'cap_basis.total'],
      ['Series C Preferred', 'cap_basis.total'],
      ['Series D Preferred', 'cap_basis.participation_only'],
    ]);
    // A line called a total where its class would be is one, whatever its type says.
    expect(skippedLines(sheetOf(reading))).toEqual(['6: It is a total of other rows.']);
    expect(sheetOf(reading).totals).toEqual([
      expect.objectContaining({ row: 6, field: 'cost', stated: '4000000.00', agrees: true }),
    ]);
  });

  it('takes a company named once for the one of the classes under it, in its cell or on a line', () => {
    const heads = ['Company', 'Class', 'Type', 'Rank', 'Shares held'];
    const classes = [
      ['Series B Preferred', 'Preferred', '1', '1,250,000'],
      ['Series A Preferred', 'Preferred', '2', '250,000'],
      ['Common', 'Common', '3', '500,000'],
    ];
    const under = readSheets(
      gridOf('Securities', [
        heads,
        ...['Trial Cedar Holdings', 'Trial Oak Systems'].flatMap((company) =>
          classes.map((row, i) => [i === 0 ? company : '', ...row]),
        ),
      ]),
    );
    const over = readSheets(
      gridOf('Securities', [
        heads.slice(1),
        ...['Trial Cedar Holdings', 'Trial Oak Systems'].flatMap((company) => [
          [company],
          ...classes,
        ]),
      ]),
    );
    const expected = ['Trial Cedar Holdings', 'Trial Oak Systems'].flatMap((company) =>
      classes.map(([name]) => [company, name]),
    );
    for (const reading of [under, over]) {
      expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'security', needs: [] });
      expect(reading.rows.map(({ values }) => [values.company, values.securityClass])).toEqual(
        expected,
      );
    }
  });

  it('reads thousands of shares from their own heading, and of amounts from the title', () => {
    const reading = readSheets(
      gridOf('Securities', [
        ['USD in thousands'],
        ['Company', 'Class', 'Type', 'Shares held (000s)', 'Cost', 'Cost per share', 'Votes'],
        ['Trial Oak Systems', 'Ordinary', 'Common', '1,250', '12,500', '10.00', '1'],
        ['Trial Pine Labs', 'Ordinary', 'Common', '500', '750', '1.50', '10'],
      ]),
    );
    expect(sheetOf(reading)).toMatchObject({ kind: 'security', scale: '1000' });
    expect(
      valuesOf(reading).map(({ sharesHeld, cost, costPerShare, votesPerShare }) => [
        sharesHeld,
        cost,
        costPerShare,
        votesPerShare,
      ]),
    ).toEqual([
      ['1250000', '12500000.00', '10', '1'],
      ['500000', '750000.00', '1.5', '10'],
    ]);
  });

  it('takes the currency of a class from what one share costs when nothing else names it', () => {
    const reading = readSheets(
      gridOf('Share classes', [
        ['Company', 'Class', 'Type', 'Issue price', 'Conversion price', 'Rank'],
        ['Trial Oak Systems', 'Series A', 'Preferred', '\u20ac4.00', '\u20ac2.00', '1'],
        ['Trial Pine Labs', 'Series A', 'Preferred', '$1.50', '$1.50', '1'],
      ]),
    );
    expect(valuesOf(reading).map(({ currency }) => currency)).toEqual(['EUR', 'USD']);
  });

  it('holds a row whose figure cannot be read, and never drops it', () => {
    const reading = readSheets(
      gridOf('Securities', [
        ['Company', 'Class', 'Type', 'Conversion ratio', 'Liquidation preference', 'Rank'],
        ['Trial Oak Systems', 'Series A', 'Preferred', 'see articles', '1.5x', '1'],
        ['Trial Pine Labs', 'Series B', 'Preferred', '2:1', '$10.00', '1'],
      ]),
    );
    expect(reading.rows.map((row) => saidLines(row))).toEqual([
      [expect.stringMatching(/^error D2: "see articles" is not a ratio/)],
      [expect.stringMatching(/^error E3: "\$10\.00" is not a multiple/)],
    ]);
  });

  it('says of a note whose face amount is written as money what it was taken for', () => {
    const heads = ['Company', 'Security', 'Type', 'Principal ($)', 'Cost', 'Coupon', 'Maturity'];
    const reading = readSheets(
      gridOf('Securities held', [
        heads,
        [
          'Trial Oak Systems',
          'Loan note 2030',
          'Loan note',
          '5,000,000',
          '4,900,000',
          '10%',
          dateCell('2030-06-30'),
        ],
      ]),
    );
    expect(valuesOf(reading)).toEqual([
      {
        company: 'Trial Oak Systems',
        securityClass: 'Loan note 2030',
        securityType: 'security_type.shareholder_loan_note',
        sharesHeld: '5000000',
        cost: '4900000.00',
        dividendRate: '0.1',
        maturityDate: '2030-06-30',
        currency: 'USD',
      },
    ]);
    expect(reading.rows.flatMap(saidLines)).toContain(
      'note D2: "5,000,000" is an amount of money, so it is read as the face amount of a note.',
    );
  });

  it('leaves a schedule that values its lines a schedule', () => {
    const reading = readSheets(
      gridOf('Securities', [
        ['Company', 'Vehicle', 'Class', 'Shares', 'Cost', 'Fair value', 'As of'],
        [
          'Trial Oak Systems',
          'Sample Beach Co-Invest I',
          'Series A Preferred',
          '1,000,000',
          '10,000,000',
          '14,000,000',
          dateCell('2026-09-30'),
        ],
        [
          'Trial Oak Systems',
          'Sample Beach Co-Invest I',
          'Common',
          '200,000',
          '1,000,000',
          '1,600,000',
          dateCell('2026-09-30'),
        ],
      ]),
    );
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'holding' });
  });
});

describe('a list of the rights of a class', () => {
  it('takes a class named once for the one of the rights under it, and never across companies', () => {
    const reading = readSheets(
      gridOf('Security rights', [
        ['Company', 'Class', 'Right', 'Summary'],
        ['Trial Cedar Holdings', 'Series B', 'Board seat', 'One director.'],
        ['', '', 'Information', 'Monthly accounts.'],
        ['', '', 'Drag along', 'With 60% of the shares.'],
        ['Trial Oak Systems', '', 'Co-sale', 'On the same terms.'],
        ['', 'Series A', 'Board seat', 'Two directors.'],
      ]),
    );
    expect(reading.rows.map(({ values }) => [values.company, values.securityClass])).toEqual([
      ['Trial Cedar Holdings', 'Series B'],
      ['Trial Cedar Holdings', 'Series B'],
      ['Trial Cedar Holdings', 'Series B'],
      ['Trial Oak Systems', null],
      ['Trial Oak Systems', 'Series A'],
    ]);
    expect(
      reading.rows[3]?.findings.map(({ severity, field }) => [severity, field]),
    ).toContainEqual(['error', 'securityClass']);
  });

  it('is known by the right and what it says', () => {
    const reading = readSheets(
      gridOf('Investor rights', [
        ['Company', 'Share class', 'Provision', 'Description', 'Affects waterfall?', 'Source'],
        [
          'Trial Cedar Holdings',
          'Series B Preferred',
          'Board representation',
          'Holders appoint one director while they hold 5%.',
          'No',
          "Shareholders' agreement, page 23",
        ],
        [
          '',
          '',
          'ROFR',
          'New shares are offered to the holders first, for 20 days.',
          'N',
          "Shareholders' agreement, page 31",
        ],
      ]),
    );
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'security_right', needs: [] });
    expect(skippedLines(sheetOf(reading))).toEqual([]);
    expect(rowLines(reading)).toHaveLength(2);
    expect(valuesOf(reading)).toEqual([
      {
        company: 'Trial Cedar Holdings',
        securityClass: 'Series B Preferred',
        rightType: 'right_type.board_seat',
        summary: 'Holders appoint one director while they hold 5%.',
        affectsWaterfall: 'false',
        note: "Shareholders' agreement, page 23",
      },
      {
        company: 'Trial Cedar Holdings',
        securityClass: 'Series B Preferred',
        rightType: 'right_type.first_refusal',
        summary: 'New shares are offered to the holders first, for 20 days.',
        affectsWaterfall: 'false',
        note: "Shareholders' agreement, page 31",
      },
    ]);
  });
});
