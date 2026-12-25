import { describe, expect, it } from 'vitest';
import type { BookFileReading } from './reading.js';
import { columnLines, drawnSheet, gridOf, readSheets, saidLines, sheetOf } from './fixtures.js';

/*
 * A heading over a group of columns that is not merged over them (decision 0041, D7). A person
 * types the date over the first column of the group, or over the middle one, and leaves the rest
 * blank: every figure under it is of that date all the same. Taking a figure of June for one of
 * September is worse than not reading it.
 */

const sheet = (...lines: string[]): ReturnType<typeof drawnSheet> =>
  drawnSheet('Data', ['', ...lines, ''].join('\n'));

/** Some values of each row, in one line. */
const lines = ({ rows }: BookFileReading, ...fields: string[]): string[] =>
  rows.map(({ values }) => fields.map((field) => values[field] ?? 'none').join(' '));
const unread = (reading: BookFileReading): string[] =>
  columnLines(sheetOf(reading)).filter((line) => line.endsWith(': none'));

const WHO = 'Trial Cedar Holdings | Sample Beach Co-Invest I';

describe('a date over a group of columns', () => {
  it('is the date of every figure under it, where the names stand in the row of the dates', () => {
    for (const [dates, title] of [
      ['Q2 2026 | | Q3 2026 | ', 'Quarterly report'],
      ['30 Jun 2026 | | 30 Sep 2026 | ', 'Quarterly report'],
      ['Q2 | | Q3 | ', 'Quarterly report 2026'],
      ['June 30 | | September 30 | ', 'Quarterly report 2026'],
    ] as const) {
      const reading = readSheets(
        sheet(
          title,
          `Company | ${dates}`,
          ' | LTM Revenue | LTM EBITDA | LTM Revenue | LTM EBITDA',
          'Trial Cedar Holdings | 115000000 | 22000000 | 120000000 | 24000000',
          'Trial Birch Holdings | 65000000 | 12000000 | 66000000 | 12500000',
        ),
      );
      expect(lines(reading, 'periodEnd', 'revenueLtm', 'ebitdaLtm'), dates).toEqual([
        '2026-06-30 115000000.00 22000000.00',
        '2026-09-30 120000000.00 24000000.00',
        '2026-06-30 65000000.00 12000000.00',
        '2026-09-30 66000000.00 12500000.00',
      ]);
      expect(unread(reading), dates).toEqual([]);
    }
  });

  it('keeps what a fund paid and is worth at one date together', () => {
    const reading = readSheets(
      sheet(
        'Fund | Vehicle | Commitment | 30 Jun 2026 | | | 30 Sep 2026 | | ',
        ' | | | Contributions | Distributions | NAV | Contributions | Distributions | NAV',
        'Example Growth Partners III | Sample Beach Fund of Funds I | 10000000 | 4000000 | 500000 | 4200000 | 5000000 | 750000 | 5100000',
        'Trial Buyout Fund IV, L.P. | Sample Beach Fund of Funds I | 20000000 | 9000000 | 1500000 | 9900000 | 11000000 | 2000000 | 12100000',
      ),
    );
    expect(lines(reading, 'asOf', 'paidIn', 'distributions', 'value')).toEqual([
      '2026-06-30 4000000.00 500000.00 4200000.00',
      '2026-09-30 5000000.00 750000.00 5100000.00',
      '2026-06-30 9000000.00 1500000.00 9900000.00',
      '2026-09-30 11000000.00 2000000.00 12100000.00',
    ]);
  });

  it('is over its group where the last one has fewer columns', () => {
    const reading = readSheets(
      sheet(
        ' | | | 30 Jun 2026 | | 30 Sep 2026',
        'Investment | Vehicle | Cost | FMV | MOIC | FMV',
        `${WHO} | 10000000 | 12000000 | 1.2 | 14000000`,
      ),
    );
    // The multiple is June's, and is not said to be September's.
    expect(lines(reading, 'asOf', 'value', 'statedMultiple')).not.toContain(
      '2026-09-30 14000000.00 1.2',
    );
  });

  it('is of no vehicle, no sector and no status that stand after the figures', () => {
    for (const heads of [
      [
        'Investment | Vehicle | 30 Jun 2026 | | 30 Sep 2026 | | ',
        ' | | FMV | MOIC | FMV | MOIC | Sector',
      ],
      [
        ' | | 30 Jun 2026 | | 30 Sep 2026 | | ',
        'Investment | Vehicle | FMV | MOIC | FMV | MOIC | Sector',
      ],
    ]) {
      const reading = readSheets(
        sheet(...heads, `${WHO} | 12000000 | 1.2 | 14000000 | 1.4 | Software`),
      );
      expect(lines(reading, 'asOf', 'value', 'statedMultiple', 'sector'), heads[0]).toEqual([
        '2026-06-30 12000000.00 1.2 sector.software',
        '2026-09-30 14000000.00 1.4 sector.software',
      ]);
    }
  });

  it('can stand over the middle of its group, or the end of it', () => {
    for (const dates of [
      'Investment | Vehicle | | 30 Jun 2026 | | | 30 Sep 2026 | ',
      ' | | | 30 Jun 2026 | | | 30 Sep 2026 | ',
      ' | | | | 30 Jun 2026 | | | 30 Sep 2026',
    ]) {
      const names = dates.startsWith('Inv') ? ' | ' : 'Investment | Vehicle';
      const reading = readSheets(
        sheet(
          dates,
          `${names} | Cost | FMV | MOIC | Cost | FMV | MOIC`,
          `${WHO} | 10000000 | 12000000 | 1.2 | 11000000 | 14000000 | 1.27`,
        ),
      );
      expect(lines(reading, 'asOf', 'cost', 'value', 'statedMultiple'), dates).toEqual([
        '2026-06-30 10000000.00 12000000.00 1.2',
        '2026-09-30 11000000.00 14000000.00 1.27',
      ]);
    }
  });
});

describe('a figure given once beside figures for each date', () => {
  it('is of the latest date, and that is said', () => {
    const reading = readSheets(
      sheet(
        'Investment | Vehicle | Cost | 30 Jun 2026 | | 30 Sep 2026 | ',
        ' | | | FMV | MOIC | FMV | MOIC',
        `${WHO} | 10000000 | 12000000 | 1.2 | 14000000 | 1.4`,
        'Trial Birch Holdings | Sample Beach Co-Invest I | 5000000 | 6000000 | 1.2 | | ',
      ),
    );
    expect(lines(reading, 'asOf', 'cost', 'value', 'statedMultiple')).toEqual([
      '2026-06-30 none 12000000.00 1.2',
      '2026-09-30 10000000.00 14000000.00 1.4',
      '2026-06-30 none 6000000.00 1.2',
      '2026-09-30 5000000.00 none none',
    ]);
    expect(saidLines(sheetOf(reading))).toContain(
      'note C1: Column C, "Cost", names no date, and is read as of the latest one, Sep 30, 2026.',
    );
    expect(unread(reading)).toEqual([]);
  });

  it('is of every date where it is what was committed', () => {
    const reading = readSheets(
      sheet(
        'Fund | Vehicle | Commitment | 30 Jun 2026 | | 30 Sep 2026 | ',
        ' | | | Contributions | NAV | Contributions | NAV',
        'Example Growth Partners III | Sample Beach Fund of Funds I | 10000000 | 4000000 | 4200000 | 5000000 | 5100000',
      ),
    );
    expect(sheetOf(reading).kind).toBe('commitment');
    expect(lines(reading, 'asOf', 'committed', 'paidIn', 'value')).toEqual([
      '2026-06-30 10000000.00 4000000.00 4200000.00',
      '2026-09-30 10000000.00 5000000.00 5100000.00',
    ]);
  });

  it('is of the latest date where it is a multiple or a return', () => {
    const reading = readSheets(
      sheet(
        'Investment | Vehicle | Jun-26 NAV | Sep-26 NAV | IRR | MOIC',
        `${WHO} | 12000000 | 14000000 | 15.0% | 1.4x`,
      ),
    );
    expect(lines(reading, 'asOf', 'value', 'statedIrr', 'statedMultiple')).toEqual([
      '2026-06-30 12000000.00 none none',
      '2026-09-30 14000000.00 0.15 1.4',
    ]);
    expect(saidLines(sheetOf(reading))).toContain(
      'note F1: Column F, "MOIC", names no date, and is read as of the latest one, Sep 30, 2026.',
    );
  });

  it('stands beside a history of three dates or more, and each value of it is read', () => {
    const history = (heads: string): BookFileReading =>
      readSheets(
        sheet(
          `Investment | Vehicle | Cost | ${heads}`,
          `${WHO} | 10000000 | 12000000 | 13000000 | 14000000`,
        ),
      );
    for (const heads of [
      'Q1 2026 NAV | Q2 2026 NAV | Q3 2026 NAV',
      'NAV Mar-26 | NAV Jun-26 | NAV Sep-26',
    ])
      expect(lines(history(heads), 'asOf', 'cost', 'value'), heads).toEqual([
        '2026-03-31 none 12000000.00',
        '2026-06-30 none 13000000.00',
        '2026-09-30 10000000.00 14000000.00',
      ]);
  });

  it('beside the value of the quarter before leaves that one out, unless a person takes it', () => {
    const two = [
      'Investment | Vehicle | Cost | Q2 2026 NAV | Q3 2026 NAV',
      `${WHO} | 10000000 | 13000000 | 14000000`,
    ];
    const reading = readSheets(sheet(...two));
    expect(lines(reading, 'asOf', 'cost', 'value')).toEqual(['2026-09-30 10000000.00 14000000.00']);
    expect(saidLines(sheetOf(reading))).toContain(
      'note D1: Column D, "Q2 2026 NAV", is not read: it is of an earlier date than column E.',
    );
    const taken = readSheets(sheet(...two), [
      { sheet: 'Data', use: true, columns: { D: 'value' } },
    ]);
    expect(lines(taken, 'asOf', 'cost', 'value')).toEqual([
      '2026-06-30 none 13000000.00',
      '2026-09-30 10000000.00 14000000.00',
    ]);
  });

  it('says that the figures by date are another one, whatever the tab is called', () => {
    const reading = readSheets(
      gridOf('Cost and value', [
        ['Investment', 'Vehicle', 'Cost', 'Q2 2026', 'Q3 2026'],
        ['Trial Cedar Holdings', 'Sample Beach Co-Invest I', '10000000', '13000000', '14000000'],
      ]),
    );
    expect(sheetOf(reading).needs.map(({ field }) => field)).toEqual(['figure']);
    expect(lines(reading, 'asOf', 'cost', 'value')).toEqual([
      '2026-06-30 none 13000000.00',
      '2026-09-30 10000000.00 14000000.00',
    ]);
  });

  it('is not read where the same figure is given for each date', () => {
    const reading = readSheets(
      sheet(
        'Investment | Vehicle | NAV | 30 Jun 2026 | | 30 Sep 2026 | ',
        ' | | | Cost | NAV | Cost | NAV',
        `${WHO} | 14100000 | 10000000 | 12000000 | 10000000 | 14000000`,
      ),
    );
    expect(lines(reading, 'asOf', 'value')).toEqual([
      '2026-06-30 12000000.00',
      '2026-09-30 14000000.00',
    ]);
    expect(unread(reading)).toEqual(['C NAV: none']);
  });
});

describe('a side over a group of columns', () => {
  it('is the side of every figure under it', () => {
    const reading = readSheets(
      sheet(
        'As of September 30, 2026',
        'Investment | Vehicle | Cost | FMV | At entry | | Current | ',
        ' | | | | EV | EBITDA | EV | EBITDA',
        `${WHO} | 10000000 | 14000000 | 90000000 | 9000000 | 120000000 | 11000000`,
        'Trial Birch Holdings | Sample Beach Co-Invest I | 5000000 | 6000000 | 50000000 | 5000000 | 60000000 | 5500000',
      ),
    );
    const all = columnLines(sheetOf(reading));
    // What it was worth when it was bought is never taken for what it is worth now.
    expect(all).toContain('E At entry EV: none');
    expect(all).toContain('F At entry EBITDA: none');
    expect(all.find((line) => line.startsWith('H'))).toMatch(/^H Current EBITDA/);
    expect(saidLines(sheetOf(reading)).join('\n')).not.toContain('gives the EBITDA');
  });
});

describe('words under a row of dates', () => {
  const I = 'Sample Beach Co-Invest I';
  const II = 'Sample Beach Co-Invest II';
  const ROWS = [
    'Trial Cedar Holdings | 10500000 | 4200000 | 11000000 | 4500000',
    'Trial Birch Holdings | 8000000 | 3000000 | 8500000 | 3300000',
  ];

  it('are a column for each vehicle at each date, and each figure is of its vehicle and day', () => {
    for (const dates of [
      '30 Jun 2026 | | 30 Sep 2026 | ',
      '30 Jun 2026 | 30 Jun 2026 | 30 Sep 2026 | 30 Sep 2026',
    ]) {
      const reading = readSheets(
        sheet(
          'Fair value by vehicle',
          ` | ${dates}`,
          `Company | ${I} | ${II} | ${I} | ${II}`,
          ...ROWS,
        ),
      );
      expect(new Set(reading.rows.map(({ kind }) => kind)), dates).toEqual(new Set(['mark']));
      expect(lines(reading, 'vehicle', 'company', 'asOf', 'value'), dates).toEqual([
        `${I} Trial Cedar Holdings 2026-06-30 10500000.00`,
        `${I} Trial Cedar Holdings 2026-09-30 11000000.00`,
        `${I} Trial Birch Holdings 2026-06-30 8000000.00`,
        `${I} Trial Birch Holdings 2026-09-30 8500000.00`,
        `${II} Trial Cedar Holdings 2026-06-30 4200000.00`,
        `${II} Trial Cedar Holdings 2026-09-30 4500000.00`,
        `${II} Trial Birch Holdings 2026-06-30 3000000.00`,
        `${II} Trial Birch Holdings 2026-09-30 3300000.00`,
      ]);
    }
  });

  it('are no figure of the company where each vehicle has a day of its own', () => {
    const once = readSheets(
      sheet(
        'FMV | 30 Jun 2026 | 30 Sep 2026',
        `Company | ${I} | ${II}`,
        'Trial Cedar Holdings | 10500000 | 4200000',
      ),
    );
    expect(once.rows).toEqual([]);
    expect(sheetOf(once).findings.map(({ code }) => code)).toContain('by_party');
  });

  it('are the side of the figures under them', () => {
    for (const [over, names] of [
      ['LTM Revenue', 'Company'],
      ['', 'Company'],
      ['Company', ''],
    ] as const) {
      const reading = readSheets(
        sheet(
          'Last twelve months revenue',
          `${over} | Q2 2026 | Q2 2026 | Q3 2026 | Q3 2026`,
          `${names} | Actual | Budget | Actual | Budget`,
          ...ROWS,
        ),
      );
      expect(lines(reading, 'company', 'periodEnd', 'revenueLtm'), `${over}, ${names}`).toEqual([
        'Trial Cedar Holdings 2026-06-30 10500000.00',
        'Trial Cedar Holdings 2026-09-30 11000000.00',
        'Trial Birch Holdings 2026-06-30 8000000.00',
        'Trial Birch Holdings 2026-09-30 8500000.00',
      ]);
      expect(unread(reading), `${over}, ${names}`).toEqual([
        'C Q2 2026 Budget: none',
        'E Q3 2026 Budget: none',
      ]);
    }
  });

  it('leave the figure over the heading of the names what it is', () => {
    const reading = readSheets(
      sheet(
        'LTM Revenue | Q2 2026 | Q3 2026 | Q4 2026',
        'Company | Actual | Actual | Budget',
        'Trial Cedar Holdings | 10500000 | 11000000 | 11500000',
      ),
    );
    expect(lines(reading, 'company', 'periodEnd', 'revenueLtm')).toEqual([
      'Trial Cedar Holdings 2026-06-30 10500000.00',
      'Trial Cedar Holdings 2026-09-30 11000000.00',
    ]);
    expect(columnLines(sheetOf(reading))[0]).toBe('A Company: company');
  });

  it('are so over the figures of one company as well', () => {
    for (const names of ['Metric', '', 'LTM', '(USD)']) {
      const reading = readSheets(
        sheet(
          'Trial Cedar Holdings, last twelve months',
          ' | Q1 2026 | Q2 2026 | Q3 2026 | Q4 2026',
          `${names} | Actual | Audited | Final | Budget`,
          'Revenue | 10000000 | 11000000 | 12000000 | 13000000',
          'EBITDA | 2000000 | 2100000 | 2200000 | 2300000',
        ),
      );
      expect(lines(reading, 'periodEnd', 'revenueLtm', 'ebitdaLtm'), names).toEqual([
        '2026-03-31 10000000.00 2000000.00',
        '2026-06-30 11000000.00 2100000.00',
        '2026-09-30 12000000.00 2200000.00',
      ]);
      expect(unread(reading), names).toContain('E Q4 2026 Budget: none');
      expect(
        sheetOf(reading).skipped.map(({ row }) => row),
        names,
      ).toEqual([1]);
    }
  });

  it('are a row of the table where a name stands before them, or a word is missing', () => {
    const rated = readSheets(
      sheet(
        'Company | Q2 2026 | Q3 2026',
        'Trial Cedar Holdings | Strong | Stable',
        'Trial Birch Holdings | Weak | Stable',
      ),
    );
    expect(sheetOf(rated).headerRow).toBe(1);
    const gap = readSheets(
      sheet(
        'LTM Revenue | Q2 2026 | Q3 2026',
        'Company | | n/a',
        'Trial Cedar Holdings | 10500000 | 11000000',
        'Trial Birch Holdings | 8000000 | 8500000',
      ),
    );
    expect(lines(gap, 'company', 'revenueLtm').slice(-4)).toEqual([
      'Trial Cedar Holdings 10500000.00',
      'Trial Cedar Holdings 11000000.00',
      'Trial Birch Holdings 8000000.00',
      'Trial Birch Holdings 8500000.00',
    ]);
  });
});

describe('a year over the quarters of it, not merged', () => {
  const days = (reading: BookFileReading): string[] => lines(reading, 'periodEnd', 'revenueLtm');
  const REVENUE = [100, 102, 104, 106, 110, 115, 120].map((one) => `${one}000000`);
  const ENDS = [
    '2025-03-31',
    '2025-06-30',
    '2025-09-30',
    '2025-12-31',
    '2026-03-31',
    '2026-06-30',
    '2026-09-30',
  ];

  it('goes on into the next year where that is not written', () => {
    for (const [years, quarters, first] of [
      [' | 2025 | | | | | | ', 'Q1 | Q2 | Q3 | Q4 | Q1 | Q2 | Q3', 0],
      ['Metric | 2025 | | | | | | ', 'Q1 | Q2 | Q3 | Q4 | Q1 | Q2 | Q3', 0],
      [' | 2025 | | | | ', 'Q3 | Q4 | Q1 | Q2 | Q3', 2],
      // Typed over the middle of the year, or over another quarter of it.
      [' | | 2025 | | | | 2026 | ', 'Q1 | Q2 | Q3 | Q4 | Q1 | Q2 | Q3', 0],
      [' | | 2025 | | 2026 | ', 'Q3 | Q4 | Q1 | Q2 | Q3', 2],
    ] as const) {
      const reading = readSheets(
        sheet(
          'Trial Cedar Holdings',
          years,
          ` | ${quarters}`,
          `LTM Revenue | ${REVENUE.slice(first).join(' | ')}`,
          `LTM EBITDA | ${REVENUE.slice(first).join(' | ')}`,
        ),
      );
      expect(days(reading), `${years} over ${quarters}`).toEqual(
        ENDS.slice(first).map((end, i) => `${end} ${REVENUE.slice(first)[i] ?? ''}.00`),
      );
    }
  });

  it('is of each figure under it that names a quarter', () => {
    const reading = readSheets(
      sheet(
        ' | | 2026 | | | | | ',
        'Investment | Vehicle | Q1 NAV | Q2 NAV | Q3 NAV | Q1 Cost | Q2 Cost | Q3 Cost',
        `${WHO} | 12000000 | 13000000 | 14000000 | 9000000 | 9500000 | 10000000`,
      ),
    );
    expect(lines(reading, 'asOf', 'value', 'cost')).toEqual([
      '2026-03-31 12000000.00 9000000.00',
      '2026-06-30 13000000.00 9500000.00',
      '2026-09-30 14000000.00 10000000.00',
    ]);
  });
});

describe('the same figures again under another name', () => {
  const FIGURES = 'Trial Cedar Holdings | 9000000 | 11000000 | 2000000 | 2500000';
  const twice = (names: string, more: string[] = [FIGURES]): string[] => [
    names,
    'Company | Cost | FMV | Cost | FMV',
    ...more,
  ];

  it('are of another vehicle, and no figure of it is read as one of the first', () => {
    const drawn = sheet(
      'Holdings at September 30, 2026',
      ...twice(' | Sample Beach Co-Invest I | | Sample Beach Co-Invest II | '),
    );
    for (const merged of [[], ['B2:C2', 'D2:E2']]) {
      const reading = readSheets({ ...drawn, merged });
      expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'holding' });
      expect(lines(reading, 'vehicle', 'company', 'asOf', 'cost', 'value')).toEqual([
        'Sample Beach Co-Invest I Trial Cedar Holdings 2026-09-30 9000000.00 11000000.00',
        'Sample Beach Co-Invest II Trial Cedar Holdings 2026-09-30 2000000.00 2500000.00',
      ]);
    }
  });

  it('are of another vehicle at each date too, and where only another sheet lists its name', () => {
    const vehicles = gridOf('Vehicles', [
      ['Vehicle', 'Type'],
      ['SB One', 'SMA'],
      ['SB Two', 'SMA'],
    ]);
    const reading = readSheets([
      sheet(
        ' | SB One | | | | SB Two | | | ',
        ' | Jun 30, 2026 | | Sep 30, 2026 | | Jun 30, 2026 | | Sep 30, 2026 | ',
        'Company | Cost | FMV | Cost | FMV | Cost | FMV | Cost | FMV',
        'Trial Cedar Holdings | 9000 | 11000 | 9100 | 12000 | 2000 | 2500 | 2100 | 2600',
      ),
      vehicles,
    ]);
    const rows = reading.rows.filter(({ kind }) => kind !== 'vehicle');
    expect(new Set(rows.map(({ kind }) => kind))).toEqual(new Set(['holding']));
    expect(lines({ ...reading, rows }, 'vehicle', 'asOf', 'cost', 'value')).toEqual([
      'SB One 2026-06-30 9000.00 11000.00',
      'SB One 2026-09-30 9100.00 12000.00',
      'SB Two 2026-06-30 2000.00 2500.00',
      'SB Two 2026-09-30 2100.00 2600.00',
    ]);
  });

  it('are not read where nothing says what the name is of', () => {
    const reading = readSheets(sheet(...twice(' | Equity | | Shareholder loan | ')));
    expect(reading.rows).toEqual([]);
    expect(sheetOf(reading)).toMatchObject({ use: false, kind: null, confidence: 'sure' });
    expect(saidLines(sheetOf(reading))).toEqual([
      'warning: The same figures stand under "Equity" (from column B) and again under "Shareholder loan" (from column D). A row of this portal keeps one of each, so the sheet is not read yet. Give each its own rows, with a column that says which it is.',
    ]);
  });

  it('are read where a person says which columns to take, and what is left is no mere note', () => {
    const drawn = sheet(...twice(' | Equity | | All securities | '));
    const own = { sheet: 'Data', use: true } as const;
    const columns = { D: 'cost', E: 'value' };
    const chosen = readSheets(drawn, [{ ...own, kind: 'holding', columns }]);
    expect(lines(chosen, 'cost', 'value')).toEqual(['2000000.00 2500000.00']);
    const first = readSheets(drawn, [{ ...own, kind: 'holding' }]);
    expect(lines(first, 'cost', 'value')).toEqual(['9000000.00 11000000.00']);
    expect(saidLines(sheetOf(first))).toContain(
      'warning D2: Column D, "All securities Cost", is not read: column B ("Equity Cost") gives the cost already. The two are not the same: row 3 is the first where they differ.',
    );
  });

  it('are none where the words over them say which figure it is', () => {
    for (const [groups, own, row] of [
      [
        ' | | Investment | | Exit | ',
        'Company | Vehicle | Date | Cost | Date | Proceeds',
        '6/30/2024 | 9000000 | 9/30/2026 | 12000000',
      ],
      [
        ' | | Current | | Prior quarter | ',
        'Company | Vehicle | Cost | FMV | Cost | FMV',
        '9000000 | 11000000 | 9000000 | 10000000',
      ],
      [
        ' | | Local currency | | USD | ',
        'Company | Vehicle | Cost | FMV | Cost | FMV',
        '9000000 | 11000000 | 9900000 | 12100000',
      ],
      [
        ' | | Cost | | Fair value | ',
        'Company | Vehicle | EUR | USD | EUR | USD',
        '9000000 | 9900000 | 11000000 | 12100000',
      ],
      [
        ' | | Actual | | Budget | ',
        'Company | Vehicle | Cost | FMV | Cost | FMV',
        '9000000 | 11000000 | 9000000 | 15000000',
      ],
    ] as const) {
      const reading = readSheets(sheet(groups, own, `${WHO} | ${row}`));
      expect(sheetOf(reading), groups).toMatchObject({ use: true, kind: 'holding' });
      expect(reading.rows, groups).toHaveLength(1);
    }
  });
});
