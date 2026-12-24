import type { BookSheetChoice } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import {
  columnLines,
  drawnSheet,
  readSheets,
  rowLines,
  saidLines,
  sheetOf,
  skippedLines,
} from './fixtures.js';

/*
 * One page about one thing: a label on each row and its value beside it. Taken for a table, its
 * first row was the headings, and every label under "Vehicle" became a vehicle.
 */

const CEDAR = `
Trial Cedar Holdings |
 |
Vehicle | Sample Beach Co-Invest I
Sponsor | Example Growth Partners
Sector | Healthcare
Investment date | 2021-03-31
Invested capital | 25,000,000
Realized proceeds | 4,000,000
Fair value | 41,500,000
As of | 2026-09-30
`;

describe('a page about one company', () => {
  it('is one holding, with the company from its title', () => {
    const reading = readSheets(drawnSheet('Sheet1', CEDAR));
    expect(rowLines(reading)).toEqual([
      '3 holding: vehicle Sample Beach Co-Invest I B3, sponsor Example Growth Partners B4, sector sector.healthcare B5, entryDate 2021-03-31 B6, paidIn 25000000.00 B7, distributions 4000000.00 B8, value 41500000.00 B9, asOf 2026-09-30 B10, company Trial Cedar Holdings, currency USD',
    ]);
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'holding', headerRow: null });
    expect(sheetOf(reading).fixed).toContainEqual({
      field: 'company',
      value: 'Trial Cedar Holdings',
      from: 'the title in A1',
    });
  });

  it('shows each label with what it is read as', () => {
    const reading = readSheets(drawnSheet('Sheet1', CEDAR));
    expect(columnLines(sheetOf(reading))).toEqual([
      'A3 Vehicle: vehicle',
      'A4 Sponsor: sponsor',
      'A5 Sector: sector',
      'A6 Investment date: entryDate',
      'A7 Invested capital: paidIn',
      'A8 Realized proceeds: distributions',
      'A9 Fair value: value',
      'A10 As of: asOf',
    ]);
    expect(sheetOf(reading).columns[6]?.samples).toEqual(['41,500,000']);
  });

  it('is the same with its company on a row of its own', () => {
    const reading = readSheets(
      drawnSheet(
        'Sheet1',
        `
Investment summary |
Company | Trial Cedar Holdings
Vehicle | Sample Beach Co-Invest I
Invested capital | 25,000,000
Fair value | 41,500,000
As of | 2026-09-30
`,
      ),
    );
    expect(rowLines(reading)).toEqual([
      '2 holding: company Trial Cedar Holdings B2, vehicle Sample Beach Co-Invest I B3, paidIn 25000000.00 B4, value 41500000.00 B5, asOf 2026-09-30 B6, currency USD',
    ]);
  });

  it('is one page with two blocks of labels side by side', () => {
    const reading = readSheets(
      drawnSheet(
        'Sheet1',
        `
Trial Cedar Holdings | | | |
Vehicle: | Sample Beach Co-Invest I | | Invested capital: | 25.0
Sponsor: | Example Growth Partners | | Fair value: | 41.5
Investment date: | 2021-03-31 | | As of: | 2026-09-30
Amounts in USD millions | | | |
`,
      ),
    );
    expect(rowLines(reading)).toEqual([
      '2 holding: vehicle Sample Beach Co-Invest I B2, paidIn 25000000.00 E2, sponsor Example Growth Partners B3, value 41500000.00 E3, entryDate 2021-03-31 B4, asOf 2026-09-30 E4, company Trial Cedar Holdings, currency USD',
    ]);
  });

  it('has a heading over each block, and the day one of them gives is of the figures', () => {
    const page = (over: string): string => `
Trial Cedar Holdings | | | |
${over}
Vehicle | Sample Beach Co-Invest I | | Invested capital | $25.0m
Sponsor | Example Growth Partners | | Fair value | $41.5m
Investment date | 2021-03-31 | | MOIC | 1.66x
`;
    const own =
      'vehicle Sample Beach Co-Invest I B3, paidIn 25000000.00 E3, sponsor Example Growth Partners B4, value 41500000.00 E4, entryDate 2021-03-31 B5, statedMultiple 1.66 E5';
    for (const over of [
      'Investment | | | Valuation at 30-Sep-26 |',
      'Company | | | Value as of September 30, 2026 |',
      'The deal | | | 30 September 2026 |',
    ])
      expect(rowLines(readSheets(drawnSheet('Sheet1', page(over)))), over).toEqual([
        `3 holding: ${own}, asOf 2026-09-30, company Trial Cedar Holdings, currency USD`,
      ]);
  });

  it('has a label with its value over it, where the labels stand further to the right', () => {
    const page = `
Company | Northwind | |
 | Vehicle | Sample Beach Co-Invest I |
 | Invested capital | $25.0m |
 | Fair value | $41.5m |
 | As of | 2026-09-30 |
`;
    expect(rowLines(readSheets(drawnSheet('Sheet1', page)))).toEqual([
      '2 holding: vehicle Sample Beach Co-Invest I C2, paidIn 25000000.00 C3, value 41500000.00 C4, asOf 2026-09-30 C5, company Northwind, currency USD',
    ]);
  });

  it('has its names over it on lines of their own, where the labels stand further to the right', () => {
    const page = (over: string): string => `
${over}
 | Invested capital | $25.0m |
 | Fair value | $41.5m |
 | As of | 2026-09-30 |
 | MOIC | 1.66x |
`;
    const figures = (row: number): string =>
      `${row} holding: paidIn 25000000.00 C${row}, value 41500000.00 C${row + 1}, asOf 2026-09-30 C${row + 2}, statedMultiple 1.66 C${row + 3}`;
    const lines: [string, string][] = [
      [
        'Company | Northwind | |\nVehicle | Sample Beach Co-Invest I | |',
        `${figures(3)}, company Northwind, vehicle Sample Beach Co-Invest I, currency USD`,
      ],
      [
        'Vehicle | Sample Beach Co-Invest I | |\nCompany | Northwind | |\nSponsor | Example Growth Partners | |',
        `${figures(4)}, company Northwind, vehicle Sample Beach Co-Invest I, sponsor Example Growth Partners, currency USD`,
      ],
    ];
    for (const [over, record] of lines)
      expect(rowLines(readSheets(drawnSheet('Sheet1', page(over)))), over).toEqual([record]);
  });

  it('says what it has no place for, with its value', () => {
    const reading = readSheets(
      drawnSheet(
        'Sheet1',
        `
Trial Cedar Holdings |
Vehicle | Sample Beach Co-Invest I
Invested capital | 25,000,000
Fair value | 41,500,000
Hurdle | 8.0%
Board seat | Observer
As of | 2026-09-30
`,
      ),
    );
    expect(rowLines(reading)).toHaveLength(1);
    expect(saidLines(sheetOf(reading))).toEqual(
      expect.arrayContaining([
        'warning A5: "Hurdle" in A5 is not read: a holding has no place for it. It says "8%".',
        'warning A6: "Board seat" in A6 is not read: nothing this portal keeps of a holding goes by that name. Choose what it is if it belongs on record. It says "Observer".',
      ]),
    );
  });

  it('takes the figures its title gives a day and a unit for, and not a fund for the company', () => {
    const reading = readSheets(
      drawnSheet(
        'Sheet1',
        `
Trial Cedar Holdings |
As of September 30, 2026 (USD in millions) |
Invested capital | 25.0
Realized proceeds | 4.0
Fair value | 41.5
MOIC | 1.82x
Gross IRR | 14.2%
`,
      ),
    );
    expect(rowLines(reading)).toEqual([
      '3 holding: paidIn 25000000.00 B3, distributions 4000000.00 B4, value 41500000.00 B5, statedMultiple 1.82 B6, statedIrr 0.142 B7, asOf 2026-09-30, company Trial Cedar Holdings, currency USD',
    ]);
    expect(sheetOf(reading).needs.map(({ field }) => field)).toEqual(['vehicle']);
  });

  it('takes the company from the name of the sheet where no title gives it', () => {
    const reading = readSheets(
      drawnSheet(
        'Trial Cedar Holdings',
        `
Investment summary |
Vehicle | Sample Beach Co-Invest I
Investment date | 2021-03-31
Invested capital | 25,000,000
Fair value | 41,500,000
As of | 2026-09-30
`,
      ),
    );
    expect(rowLines(reading)).toEqual([
      '2 holding: vehicle Sample Beach Co-Invest I B2, entryDate 2021-03-31 B3, paidIn 25000000.00 B4, value 41500000.00 B5, asOf 2026-09-30 B6, company Trial Cedar Holdings, currency USD',
    ]);
  });
});

describe('the company of a page', () => {
  /** What a page called "Fact pages" says of one investment, with a first row of its own. */
  const page = (first: string, tab: string): string[] =>
    rowLines(
      readSheets(
        drawnSheet(
          tab,
          `
${first}
Vehicle | Sample Beach Co-Invest I
Sponsor | Mock Lantern Capital
Cost ($m) | 13.2
Value ($m) | 15.8
Valued at | 2026-09-30
`,
        ),
        [],
        'Fact pages Q3 2026.xlsx',
      ),
    );
  const REST =
    'vehicle Sample Beach Co-Invest I B2, sponsor Mock Lantern Capital B3, cost 13200000.00 B4, value 15800000.00 B5, asOf 2026-09-30 B6';

  it('is what a label says, whatever word it has for it, and not the name of the file', () => {
    for (const label of ['Deal', 'Investment', 'Position', 'Asset', 'Name'])
      for (const tab of ['Ivy', 'Sheet1', 'Fact page'])
        expect(page(`${label} | Demo Ivy Packaging`, tab), `${label} on ${tab}`).toEqual([
          `1 holding: company Demo Ivy Packaging B1, ${REST}, currency USD`,
        ]);
  });

  it('is the name of the sheet where no label gives it, and never what pages are called', () => {
    expect(page('Stage | Held', 'Demo Ivy Packaging')).toEqual([
      `1 holding: ${REST}, company Demo Ivy Packaging, currency USD`,
    ]);
    for (const tab of ['Sheet1', 'Fact page', 'Tear sheet', 'Page 1', 'Company profile'])
      expect(page('Stage | Held', tab), tab).toEqual([]);
  });
});

describe('a page about something else', () => {
  it('is one vehicle', () => {
    const reading = readSheets(
      drawnSheet(
        'Sheet1',
        `
Vehicle | Sample Beach Co-Invest I
Type | Co-invest fund
Vintage | 2020
Committed capital | 250,000,000
Final close | 2020-12-15
Management fee | 0.50%
`,
      ),
    );
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'vehicle' });
    expect(reading.rows).toHaveLength(1);
    expect(rowLines(reading)[0]).toContain(
      '1 vehicle: vehicle Sample Beach Co-Invest I B1, vehicleType vehicle_type.co_invest B2, vintage 2020 B3',
    );
  });

  it('is one commitment, with the fund from its title', () => {
    const reading = readSheets(
      drawnSheet(
        'Sheet1',
        `
Example Growth Partners IV, L.P. |
Vehicle | Sample Beach Fund II, L.P.
Our commitment | 25,000,000
Commitment date | 2021-03-31
Vintage | 2021
Strategy | Buyout
`,
      ),
    );
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'commitment' });
    expect(reading.rows).toHaveLength(1);
    expect(reading.rows[0]?.values).toMatchObject({
      fund: 'Example Growth Partners IV, L.P.',
      vehicle: 'Sample Beach Fund II, L.P.',
      committed: '25000000.00',
      commitmentDate: '2021-03-31',
    });
  });

  it('is one deal', () => {
    const reading = readSheets(
      drawnSheet(
        'Sheet1',
        `
Deal | Trial Heron Logistics
Sponsor | Example Growth Partners
Stage | Screening
Received | 2026-10-05
Our commitment | 15,000,000
Sector | Industrials
`,
      ),
    );
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'deal' });
    expect(reading.rows).toHaveLength(1);
    expect(reading.rows[0]?.values).toMatchObject({
      name: 'Trial Heron Logistics',
      sponsor: 'Example Growth Partners',
      receivedDate: '2026-10-05',
      targetCommitment: '15000000.00',
    });
  });

  it('is one notice', () => {
    const reading = readSheets(
      drawnSheet(
        'Sheet1',
        `
Capital call notice |
Fund | Example Growth Partners IV, L.P.
Vehicle | Sample Beach Fund II, L.P.
Notice date | 2026-10-01
Due date | 2026-10-15
Amount due | 1,250,000
`,
      ),
    );
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'notice' });
    expect(rowLines(reading)).toEqual([
      '2 notice: fund Example Growth Partners IV, L.P. B2, vehicle Sample Beach Fund II, L.P. B3, issueDate 2026-10-01 B4, dueDate 2026-10-15 B5, amount 1250000.00 B6, noticeType notice_type.capital_call, currency USD',
    ]);
  });
});

describe('a page that holds no record', () => {
  it.each([
    [
      'the day and the currency of a book',
      [
        'Sample Beach portfolio book',
        'As of | 2026-09-30',
        'Currency | USD',
        'Vehicle | Sample Beach Co-Invest I',
      ],
    ],
    [
      'who made it',
      [
        'Quarterly review',
        'Prepared by | Avery Sample',
        'Date | 2026-10-05',
        'Status | Draft',
        'Version | 3',
      ],
    ],
    [
      'words that say what each column means',
      [
        'Column | Meaning',
        'Vehicle | The vehicle of ours that made the investment',
        'Sponsor | The manager that leads the deal',
        'Cost | What we have paid, before anything came back',
        'Fair value | What it is worth at the end of the quarter',
      ],
    ],
    [
      'sums over all investments',
      [
        'Sample Beach Capital Management LLC',
        'Number of investments | 12',
        'Invested capital | 250,000,000',
        'Fair value | 310,000,000',
        'Gross MOIC | 1.6x',
      ],
    ],
  ])('leaves out %s', (_, lines) => {
    const reading = readSheets(drawnSheet('Sheet1', `\n${lines.join('\n')}\n`));
    expect(rowLines(reading)).toEqual([]);
    expect(sheetOf(reading).use).toBe(false);
  });
});

describe('a page of something that is not made, or never was', () => {
  const holding = (said: string): string => `
Company | Trial Cedar Holdings
Vehicle | Sample Beach Co-Invest I
${said}
Invested capital | 25,000,000
Fair value | 41,500,000
As of | 2026-09-30
`;
  const commitment = (said: string): string => `
Fund | Example Growth Partners IV
Vehicle | Sample Beach Fund of Funds I
${said}
Commitment | 25,000,000
As of | 2026-09-30
`;

  it.each([
    [holding('Status | Declined'), 'Its status in B3 is "Declined".'],
    [holding('IC decision | Declined'), 'Its IC decision in B3 is "Declined".'],
    [holding('Status | Withdrawn'), 'Its status in B3 is "Withdrawn".'],
    [commitment('Status | Declined'), 'Its status in B3 is "Declined".'],
    [commitment('Status | Subject to IC'), 'Its status in B3 is "Subject to IC".'],
    [commitment('Deal stage | Term sheet'), 'Its deal stage in B3 is "Term sheet".'],
    [commitment('IC decision | Pending'), 'Its IC decision in B3 is "Pending".'],
  ])('leaves it out with what it says: %s', (lines, reason) => {
    const reading = readSheets(drawnSheet('Sheet1', lines));
    expect(rowLines(reading)).toEqual([]);
    expect(skippedLines(sheetOf(reading))).toEqual([`1: ${reason}`]);
    // It is said once, with the row it is about.
    expect(saidLines(sheetOf(reading)).join('\n')).not.toContain('is not read');
  });

  it.each([
    [holding('Status | Planned'), 'Cell A3, "Status", says "Planned"'],
    [commitment('Status | Proposed'), 'Cell A3, "Status", says "Proposed"'],
  ])('leaves it out where it is planned: %s', (lines, says) => {
    const reading = readSheets(drawnSheet('Sheet1', lines));
    expect(rowLines(reading)).toEqual([]);
    expect(skippedLines(sheetOf(reading))).toEqual([
      `1: ${says}, and what is planned or expected is not on record.`,
    ]);
  });

  it.each(['Proposed investment', 'Planned investment', '2027 budget'])(
    'leaves it out where its title says so: %s',
    (title) => {
      const reading = readSheets(
        drawnSheet('Sheet1', `\n${title}\n${holding('Sector | Healthcare').trim()}\n`),
      );
      expect(rowLines(reading)).toEqual([]);
      expect(saidLines(sheetOf(reading)).join('\n')).toContain(`The title in A1 says "${title}".`);
    },
  );

  it.each(['Active', 'Closed', 'Realized', 'In diligence', 'Exploring exit', 'Open'])(
    'is one we hold where its status is "%s"',
    (word) => {
      const reading = readSheets(drawnSheet('Sheet1', holding(`Status | ${word}`)));
      expect(rowLines(reading)).toHaveLength(1);
      expect(saidLines(sheetOf(reading)).join('\n')).toContain(`"${word}"`);
    },
  );

  it('is read once a person says that the label has no say', () => {
    const choice = { sheet: 'Sheet1', use: true, columns: { A3: null } };
    const drawn = drawnSheet('Sheet1', holding('Status | Declined'));
    expect(rowLines(readSheets(drawn, [choice]))).toHaveLength(1);
  });
});

describe('facts over a table', () => {
  it('are of its rows, and no record of their own', () => {
    const reading = readSheets(
      drawnSheet(
        'Sheet1',
        `
Vehicle | Sample Beach Co-Invest I | |
As of | 2026-09-30 | |
Currency | USD | |
 | | |
Company | Sponsor | Cost | Fair value
Trial Cedar Holdings | Example Growth Partners | 25,000,000 | 41,500,000
Trial Harbor, Inc. | Trial Maple Capital | 10,000,000 | 9,000,000
`,
      ),
    );
    expect(reading.sheets.map(({ name }) => name)).toEqual(['Sheet1']);
    expect(rowLines(reading)).toEqual([
      '6 holding: company Trial Cedar Holdings A6, sponsor Example Growth Partners B6, cost 25000000.00 C6, value 41500000.00 D6, asOf 2026-09-30, vehicle Sample Beach Co-Invest I, currency USD',
      '7 holding: company Trial Harbor, Inc. A7, sponsor Trial Maple Capital B7, cost 10000000.00 C7, value 9000000.00 D7, asOf 2026-09-30, vehicle Sample Beach Co-Invest I, currency USD',
    ]);
  });

  it('are read as a record beside it where they are of one company and give its figures', () => {
    const reading = readSheets(
      drawnSheet(
        'Cedar',
        `
Trial Cedar Holdings | | |
Vehicle | Sample Beach Co-Invest I | |
Investment date | 2021-03-31 | |
Invested capital | 25,000,000 | |
Fair value | 41,500,000 | |
As of | 2026-09-30 | |
 | | |
USD | 2026-03-31 | 2026-06-30 | 2026-09-30
LTM revenue | 180,000,000 | 188,000,000 | 201,000,000
LTM EBITDA | 31,000,000 | 33,000,000 | 36,500,000
`,
      ),
    );
    expect(rowLines(reading).filter((line) => line.includes(' holding: '))).toEqual([
      '2 holding: vehicle Sample Beach Co-Invest I B2, entryDate 2021-03-31 B3, paidIn 25000000.00 B4, value 41500000.00 B5, asOf 2026-09-30 B6, company Trial Cedar Holdings, currency USD',
    ]);
    expect(rowLines(reading).filter((line) => line.includes(' quarter: '))).toHaveLength(3);
    expect(reading.sheets.map(({ name, kind }) => [name, kind])).toEqual([
      ['Cedar, rows 2 to 6', 'holding'],
      ['Cedar', 'quarter'],
    ]);
  });
});

describe('a sheet that says itself that it holds no records', () => {
  const FRONT = `
Portfolio report |
As of | 2026-09-30
Currency | USD
Prepared by | Avery Sample
Version | 3
`;
  it.each(['Cover', 'Read me', 'Settings', 'About this file'])(
    'is no question when it is called "%s", and a page once a person says so',
    (name) => {
      const front = sheetOf(readSheets(drawnSheet(name, FRONT)), name);
      expect(front.findings).toMatchObject([{ code: 'no_records', severity: 'note' }]);
      const told = readSheets(drawnSheet(name, CEDAR), [
        { sheet: name, use: true, kind: 'holding' },
      ]);
      expect(told.rows).toHaveLength(1);
    },
  );
});

describe('what a person says of a page', () => {
  const read = (
    choice: Omit<BookSheetChoice, 'sheet' | 'use'>,
    lines = CEDAR,
  ): ReturnType<typeof readSheets> =>
    readSheets(drawnSheet('Sheet1', lines), [{ sheet: 'Sheet1', use: true, ...choice }]);

  it('changes what a label is read as, by the cell of the label', () => {
    const reading = read({ columns: { A7: 'committed', A8: null } });
    expect(rowLines(reading)).toEqual([
      '3 holding: vehicle Sample Beach Co-Invest I B3, sponsor Example Growth Partners B4, sector sector.healthcare B5, entryDate 2021-03-31 B6, committed 25000000.00 B7, value 41500000.00 B9, asOf 2026-09-30 B10, company Trial Cedar Holdings, currency USD',
    ]);
  });

  it('says what the page is of', () => {
    const lines = `
Trial Cedar |
Deal lead | Avery Sample
Website | trialcedar.example
Description | Makes valves for pumps
Country | Germany
`;
    const before = sheetOf(readSheets(drawnSheet('Sheet1', lines)));
    expect(before).toMatchObject({ use: false, kind: null, confidence: 'unsure' });
    expect(saidLines(before)).toEqual([
      'warning: It is a page with a label on each row, and the labels do not say what it is of, so nothing on it is read. Say what it is to have it read.',
    ]);
    const reading = read({ kind: 'company' }, lines);
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'company' });
    expect(reading.rows).toHaveLength(1);
    expect(reading.rows[0]?.values).toMatchObject({
      company: 'Trial Cedar',
      headOfficeCountry: 'DE',
    });
  });

  it('leaves the record out by its row', () => {
    const reading = read({ leaveOut: [3] });
    expect(rowLines(reading)).toEqual([]);
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'holding', rowCount: 0 });
    expect(skippedLines(sheetOf(reading))).toEqual(['3: You left it out.']);
  });
});
