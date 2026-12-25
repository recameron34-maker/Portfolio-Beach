import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';
import { inBrackets, isVehicleInBrackets } from './in-brackets.js';
import type { BookFileReading, BookGrid } from './reading.js';

/*
 * Whose the rows of a sheet are where only the tab, the file or another sheet says it (decision
 * 0041, D51): said with its place, asked where the file alone has it. Every name is invented.
 */

const sheet = (name: string, ...lines: string[]): BookGrid =>
  drawnSheet(name, `\n${lines.join('\n').trim()}\n`);
const HOLDINGS = `
Company               | Cost       | Fair value
Sample Alder Software | 12,500,000 | 21,250,000
Mock Larch Aerospace  | 15,000,000 | 16,500,000
`;
const PAYMENTS = `
Company               | Date       | Type         | Amount
Sample Alder Software | 2026-07-14 | Contribution | 1,000,000
Mock Larch Aerospace  | 2026-08-02 | Distribution | 2,500,000
`;
const FLOWS = `
Date       | Type         | Amount
2021-03-15 | Contribution | 18,000,000
2025-12-15 | Distribution | 2,500,000
`;
const MARKS = `
Company               | Fair value
Sample Alder Software | 37.3
Mock Larch Aerospace  | 61.4
`;
const VEHICLES = `
Vehicle                  | Currency
Sample Beach Co-Invest I | USD
SBCI II                  | USD
`;

const askedOf = (reading: BookFileReading, name?: string): Record<string, string> =>
  Object.fromEntries(sheetOf(reading, name).needs.map(({ field, reason }) => [field, reason]));
const valuesOf = (reading: BookFileReading, name: string, field: string): unknown[] =>
  reading.rows.flatMap((row) => (row.sheet === name ? [row.values[field] ?? null] : []));
/** What holds the rows back. */
const heldBy = (reading: BookFileReading): string[] =>
  reading.rows.flatMap(({ findings }) =>
    findings.flatMap(({ severity, message }) => (severity === 'error' ? [message] : [])),
  );
const NO_VEHICLE = 'Vehicle is missing. Give it once for the sheet.';
/** What is said of where a name is from. */
const whenceOf = (reading: BookFileReading, name?: string): string[] =>
  sheetOf(reading, name).findings.flatMap(({ code, message }) =>
    code === 'named_by' ? [message] : [],
  );

describe('a name that comes from another place than the sheet', () => {
  it('is said where the cover of the workbook has it', () => {
    const reading = readSheets([
      sheet('Overview', 'Sample Harbour Primaries III at 30 June 2026\nFunds | 3'),
      sheet('Positions', `Largest positions, 30-Jun-26, USD\n${HOLDINGS}`),
    ]);
    expect(valuesOf(reading, 'Positions', 'vehicle')).toEqual([
      'Sample Harbour Primaries III',
      'Sample Harbour Primaries III',
    ]);
    expect(whenceOf(reading, 'Positions')).toEqual([
      'No column and no title gives the vehicle. "Sample Harbour Primaries III" is taken, as the title in A1 of "Overview" says.',
    ]);
  });

  it('is said where the tab has it', () => {
    const reading = readSheets(sheet('Sample Beach Co-Invest I', `USD, 30-Jun-26\n${HOLDINGS}`));
    expect(valuesOf(reading, 'Sample Beach Co-Invest I', 'vehicle')[0]).toBe(
      'Sample Beach Co-Invest I',
    );
    expect(whenceOf(reading)).toEqual([
      'No column and no title gives the vehicle. "Sample Beach Co-Invest I" is taken, as the name of the sheet says.',
    ]);
    const company = readSheets([
      sheet('Companies', 'Company | Sector\nTrial Cedar | Software\nMock Larch | Aerospace'),
      sheet('Trial Cedar', FLOWS),
    ]);
    expect(whenceOf(company, 'Trial Cedar')).toEqual([
      'No column and no title gives the company. "Trial Cedar" is taken, as the name of the sheet says.',
    ]);
  });

  it('is said of nothing that the sheet names itself', () => {
    for (const lines of [
      `Sample Beach Co-Invest I, 30-Jun-26, USD\n${HOLDINGS}`,
      `Vehicle: Sample Beach Co-Invest I\n30-Jun-26, USD\n${HOLDINGS}`,
      `Vehicle | Company | Cost | Fair value\nSample Beach Co-Invest I | Trial Cedar | 1,000,000 | 2,000,000`,
    ])
      expect(whenceOf(readSheets(sheet('Holdings', lines))), lines).toEqual([]);
  });
});

describe('a name that stands in the name of the file alone', () => {
  it('goes on no row, and is asked about', () => {
    const reading = readSheets(
      sheet('Holdings', `Holdings, 30-Jun-26, USD\n${HOLDINGS}`),
      [],
      'Sample Beach Co-Invest I.xlsx',
    );
    expect(valuesOf(reading, 'Holdings', 'vehicle')).toEqual([null, null]);
    expect(askedOf(reading).vehicle).toBe(
      'No column and no title gives the vehicle. The name of the file says "Sample Beach Co-Invest I": is that it?',
    );
  });

  it('is offered where the vehicle is called after the company it holds', () => {
    const reading = readSheets(
      sheet(
        'Position',
        'As of 30-Jun-26, USD\nCompany | Cost | Fair value\n' +
          'Sample Water Testing | 12,500,000 | 21,250,000',
      ),
      [],
      'Sample Water Testing CV.xlsx',
    );
    expect(askedOf(reading).vehicle).toBe(
      'No column and no title gives the vehicle. The name of the file says "Sample Water Testing CV": is that it?',
    );
  });

  it('is on no quarter of a company, which goes on record without a vehicle', () => {
    const reading = readSheets(
      sheet(
        'Company figures',
        'Sample Water Testing, USD m, last twelve months\n' +
          ' | Q4 25 | Q1 26 | Q2 26\nRevenue | 88.7 | 92.1 | 96.5\nEBITDA | 28.4 | 30.0 | 31.6',
      ),
      [],
      'Sample Water Testing CV.xlsx',
    );
    expect(valuesOf(reading, 'Company figures', 'company')).toEqual(
      Array.from({ length: 3 }, () => 'Sample Water Testing'),
    );
    expect(valuesOf(reading, 'Company figures', 'vehicle')).toEqual([null, null, null]);
    expect(askedOf(reading)).not.toHaveProperty('vehicle');
  });

  it('is taken where a list of the file has it, and said', () => {
    const reading = readSheets(
      [sheet('Vehicles', VEHICLES), sheet('Holdings', `Holdings, 30-Jun-26, USD\n${HOLDINGS}`)],
      [],
      'SBCI II.xlsx',
    );
    expect(valuesOf(reading, 'Holdings', 'vehicle')).toEqual(['SBCI II', 'SBCI II']);
    expect(whenceOf(reading, 'Holdings')).toEqual([
      'No column and no title gives the vehicle. "SBCI II" is taken, as the name of the file says.',
    ]);
  });

  it('goes on no page of labels either', () => {
    const page =
      'Sponsor | Mock Ridge Capital\nEntry date | 2023-06-30\nCost | USD 17.5m\n' +
      'Fair value | USD 28.9m\nAs of | 2026-09-30';
    const ofCompany = readSheets(
      sheet('Fact sheet', `${page}\nVehicle | Sample Beach Co-Invest I`),
      [],
      'Trial Cedar Holdings one-pager.xlsx',
    );
    expect(sheetOf(ofCompany).kind).toBe('holding');
    expect(valuesOf(ofCompany, 'Fact sheet', 'company')).toEqual([null]);
    expect(askedOf(ofCompany).company).toBe(
      'No column and no title gives the company. The name of the file says "Trial Cedar Holdings": is that it?',
    );
    const ofVehicle = readSheets(
      sheet('Overview', `Sample Water Testing - single-asset CV\n${page}`),
      [],
      'Sample Water Testing CV.xlsx',
    );
    expect(valuesOf(ofVehicle, 'Overview', 'company')).toEqual(['Sample Water Testing']);
    expect(valuesOf(ofVehicle, 'Overview', 'vehicle')).toEqual([null]);
    expect(askedOf(ofVehicle).vehicle).toBe(
      'No column and no title gives the vehicle. The name of the file says "Sample Water Testing CV": is that it?',
    );
  });

  it('is not needed on a page that its title or its tab names', () => {
    const page =
      'Sponsor | Mock Ridge Capital\nCost | USD 17.5m\nFair value | USD 28.9m\nAs of | 2026-09-30\nVehicle | Sample Beach Co-Invest I';
    for (const [tab, title] of [
      ['Fact sheet', 'Trial Cedar Holdings\n'],
      ['Trial Cedar Holdings', ''],
    ] as const) {
      const reading = readSheets(
        sheet(tab, `${title}${page}`),
        [],
        'Trial Cedar Holdings one-pager.xlsx',
      );
      expect(valuesOf(reading, tab, 'company')).toEqual(['Trial Cedar Holdings']);
      expect(sheetOf(reading).needs).toEqual([]);
    }
  });

  it('is asked about for payments of funds as well', () => {
    const reading = readSheets(
      sheet(
        'Flows',
        'Fund | Date | Type | Amount\nExample Growth Partners IV | 2021-06-15 | Contribution | 3,750,000',
      ),
      [],
      'FoF III flows.xlsx',
    );
    expect(askedOf(reading).vehicle).toBe(
      'No column and no title gives the vehicle. The name of the file says "FoF III": is that it?',
    );
    expect(heldBy(reading)).toEqual([NO_VEHICLE]);
  });
});

describe('what is with nobody else', () => {
  const cover = sheet('Overview', 'Sample Beach Co-Invest II\nQuarter ended 30 June 2026');
  it.each(['Other positions', 'Others', 'Remaining holdings', 'Legacy investments'])(
    'is asked about, and not taken for the vehicle on the cover: %s',
    (tab) => {
      const reading = readSheets([cover, sheet(tab, HOLDINGS)]);
      expect(valuesOf(reading, tab, 'vehicle')).toEqual([null, null]);
      expect(askedOf(reading, tab).vehicle).toBe(
        'No column and no title gives the vehicle. The title in A1 of "Overview" says "Sample Beach Co-Invest II": is that it?',
      );
    },
  );
  it.each(['Positions', 'Holdings', 'Restaurants', 'All positions'])(
    'is not every other sheet: %s',
    (tab) => {
      const reading = readSheets([cover, sheet(tab, HOLDINGS)]);
      expect(valuesOf(reading, tab, 'vehicle')[0]).toBe('Sample Beach Co-Invest II');
    },
  );
});

describe('a vehicle in brackets', () => {
  it('is whose the rows are, where the title names the company before it', () => {
    const reading = readSheets(
      sheet('Ivy', `Demo Ivy Packaging (Sample Beach Co-Invest I), USD\n${FLOWS}`),
    );
    expect(valuesOf(reading, 'Ivy', 'company')).toEqual([
      'Demo Ivy Packaging',
      'Demo Ivy Packaging',
    ]);
    expect(valuesOf(reading, 'Ivy', 'vehicle')).toEqual([
      'Sample Beach Co-Invest I',
      'Sample Beach Co-Invest I',
    ]);
    expect(sheetOf(reading).needs).toEqual([]);
    expect(whenceOf(reading)).toEqual([]);
  });

  it.each([
    ['Demo Ivy Packaging (held by Sample Beach Co-Invest I)', ['Sample Beach Co-Invest I']],
    ['Demo Ivy Packaging (via Sample Beach SPV II, L.P.)', ['Sample Beach SPV II, L.P.']],
    ['Demo Ivy Packaging (Trial Ferry SMA)', ['Trial Ferry SMA']],
    ['Sample Beach Co-Invest I (formerly Sample Beach Co-Invest A)', []],
    ['Demo Ivy Packaging (excl. Sample Beach Co-Invest II)', []],
    ['Demo Ivy Packaging (with Sample Beach Co-Invest II)', []],
    ['Demo Ivy Packaging (SPV)', []],
    ['Demo Ivy Packaging (co-invest)', []],
    ['Demo Ivy Packaging (USD)', []],
    ['Demo Ivy Packaging (100% basis)', []],
    ['Demo Ivy Packaging (Trial Growth Fund II)', []],
    ['Demo Ivy Packaging (sold)', []],
  ])('is told from what else stands there: %s', (title, vehicles) => {
    expect(inBrackets(title).filter(isVehicleInBrackets)).toEqual(vehicles);
  });

  it('is none where two are named', () => {
    const reading = readSheets(
      sheet(
        'Ivy',
        `Demo Ivy Packaging (Sample Beach Co-Invest I) (Sample Beach Co-Invest II), USD\n${FLOWS}`,
      ),
    );
    expect(valuesOf(reading, 'Ivy', 'vehicle')).toEqual([null, null]);
  });
});

describe('payments and values under a tab that is called like a vehicle', () => {
  it('wait for the answer whose they are', () => {
    for (const [title, lines, file] of [
      ['Payments in the quarter, USD', PAYMENTS, 'Flows Q3-26.xlsx'],
      ['Marks at 30 September 2026, $m', MARKS, 'Marks Q3-26.xlsx'],
    ] as const) {
      const reading = readSheets(sheet('Co-Invest II', `${title}\n${lines}`), [], file);
      expect(askedOf(reading).vehicle, title).toBe(
        'No column and no title gives the vehicle. The name of the sheet says "Co-Invest II": is that it?',
      );
      expect(heldBy(reading), title).toEqual([NO_VEHICLE, NO_VEHICLE]);
      const choice = { sheet: 'Co-Invest II', use: true, fixed: { vehicle: 'Trial Cove II' } };
      const answered = readSheets(sheet('Co-Invest II', `${title}\n${lines}`), [choice], file);
      expect(valuesOf(answered, 'Co-Invest II', 'vehicle')[0], title).toBe('Trial Cove II');
      expect(heldBy(answered), title).toEqual([]);
    }
  });

  it.each([
    ['Flows', 'Flows Q3-26.xlsx'],
    ['Q3', 'Payments.xlsx'],
    ['Sheet1', 'Book1.xlsx'],
    ['2026', 'Wires 2026.xlsx'],
    ['Quarter III', 'Payments.xlsx'],
    ['Co-investments', 'Co-invest payments.xlsx'],
    ['Co-Invest I and II', 'Payments.xlsx'],
    ['All vehicles', 'Payments.xlsx'],
    ['Software', 'Payments.xlsx'],
  ])('ask nothing where nothing is called so: %s in %s', (tab, file) => {
    const reading = readSheets(sheet(tab, `Payments, USD\n${PAYMENTS}`), [], file);
    expect(sheetOf(reading).needs, tab).toEqual([]);
    expect(heldBy(reading), tab).toEqual([]);
  });

  it('know letters with a number for a vehicle over companies, and for a fund over funds', () => {
    const own = readSheets(sheet('SBCI II', `Payments, USD\n${PAYMENTS}`));
    expect(askedOf(own).vehicle).toContain('The name of the sheet says "SBCI II": is that it?');
    const fund = readSheets(sheet('EGP IV', `Calls and distributions, USD\n${FLOWS}`));
    expect(askedOf(fund)).not.toHaveProperty('vehicle');
  });
});

describe('what a question offers', () => {
  it('is what the title says in short, which then is not said to give nothing', () => {
    const reading = readSheets(
      sheet(
        'Loan',
        'Bridge loan of SBCI II to Demo Foundry Group (USD)\nDate | Drawn | Repaid\n' +
          '2024-01-15 | 1,500,000 | \n2024-07-15 |  | 1,500,000',
      ),
    );
    expect(valuesOf(reading, 'Loan', 'company')).toEqual([
      'Demo Foundry Group',
      'Demo Foundry Group',
    ]);
    expect(askedOf(reading).vehicle).toBe(
      'No column gives the vehicle. The title in A1 says "SBCI II": is that it?',
    );
  });

  const REGISTER = `
  Client                | Closing | Date       | Commitment
  Sample Teachers Plan  | 1       | 2022-03-31 | 75,000,000
  Mock County Pension   | 2       | 2022-09-30 | 30,000,000
  `;
  const ALLOCATION = `
  Client                | Commitment | Share  | Called before
  Sample Teachers Plan  | 75,000,000 | 71.43% | 26,325,000
  Mock County Pension   | 30,000,000 | 28.57% | 10,530,000
  `;
  it('is the vehicle that the titles of the other sheets name, before the letters of the file', () => {
    const reading = readSheets(
      [
        sheet('Notice', 'Sample Beach Co-Invest II, L.P.\nCapital call notice no. 7'),
        sheet('Allocation', `Capital call 7, amount due from each client\n${ALLOCATION}`),
        sheet('Register', `Clients of Sample Beach Co-Invest II, L.P.\n${REGISTER}`),
      ],
      [],
      'SBCI II call 7 pack.xlsx',
    );
    expect(askedOf(reading, 'Allocation').vehicle).toBe(
      'No column and no title gives the vehicle. The title in A1 of "Notice" says "Sample Beach Co-Invest II, L.P.": is that it?',
    );
  });

  it('is the name of the file where the other sheets name two', () => {
    const reading = readSheets(
      [
        sheet('First', `Clients of Sample Beach Co-Invest I, L.P.\n${REGISTER}`),
        sheet('Allocation', `Capital call 7, amount due from each client\n${ALLOCATION}`),
        sheet('Second', `Clients of Sample Beach Co-Invest II, L.P.\n${REGISTER}`),
      ],
      [],
      'SBCI II call 7 pack.xlsx',
    );
    expect(askedOf(reading, 'Allocation').vehicle).toBe(
      'No column and no title gives the vehicle. The name of the file says "SBCI II": is that it?',
    );
  });

  it('is the one name that the cover begins with, for a company', () => {
    const page = sheet(
      'Accounts',
      ' | 30-Jun-26 | 31-Mar-26\nRevenue | 92.1 | 88.7\nEBITDA | 30.0 | 28.4',
    );
    const asked = (cover: string): string | undefined =>
      askedOf(readSheets([sheet('Cover', cover), page]), 'Accounts').company;
    expect(asked('Example Indigo Software\nBoard meeting, 22 October 2026')).toContain(
      'The title in A1 of "Cover" says "Example Indigo Software": is that it?',
    );
    for (const cover of [
      'Sample Beach Capital\nBoard meeting, 22 October 2026',
      'Demo Quay Partners\nBoard meeting, 22 October 2026',
      'Portfolio monitoring book\nQuarter ended 30 June 2026',
      'Board pack\nExample Indigo Software',
      'Sample Beach Co-Invest I\nQuarterly report',
    ])
      expect(asked(cover) ?? '', cover).not.toContain('of "Cover"');
  });

  it('is no word for the file itself', () => {
    const reading = readSheets(
      sheet('Sheet4', `Holdings, 30-Jun-26, USD\n${HOLDINGS}`),
      [],
      'pivot.xlsx',
    );
    expect(askedOf(reading).vehicle).toBe('No column and no title gives the vehicle.');
  });
});

describe('the day of payments that stand in the name of the file alone', () => {
  const WIRES = `
  Vehicle                      | Fund                       | Bank        | Amount    | Released by
  Sample Harbor Fund of Funds V | Example Ridgeline Fund VII | Sample Bank | 1,015,000 | TW
  Sample Harbor Fund of Funds V | Trial Northgate Buyout V   | Sample Bank | 750,000   | TW
  `;
  it('is offered in words, and not taken', () => {
    const reading = readSheets(sheet('Wires', WIRES), [], 'Wires 15 October 2026.xlsx');
    expect(sheetOf(reading).use).toBe(false);
    expect(saidLines(sheetOf(reading)).join('\n')).toContain(
      'Add the day on each line, or say that the rows are cash flows and give the day once for them all. The name of the file says Oct 15, 2026: if all of it was paid on that day, give that one.',
    );
  });
  it('is offered again when the rows are said to be payments', () => {
    const choice = { sheet: 'Wires', use: true, kind: 'cash_flow' as const };
    const reading = readSheets(sheet('Wires', WIRES), [choice], 'Wires 15 October 2026.xlsx');
    expect(askedOf(reading).date).toBe(
      'No column and no title gives the date. The name of the file says Oct 15, 2026: if all of it was paid on that day, give that one.',
    );
    expect(valuesOf(reading, 'Wires', 'date')).toEqual([null, null]);
  });
  it('is no quarter end, no year and no day of two', () => {
    for (const file of [
      'Wires Q3 2026.xlsx',
      'Wires 2026.xlsx',
      'Wires.xlsx',
      'Wires 05-06-2026.xlsx',
    ]) {
      const reading = readSheets(sheet('Wires', WIRES), [], file);
      expect(saidLines(sheetOf(reading)).join('\n'), file).not.toContain(
        'The name of the file says',
      );
    }
  });
});

describe('a day beside "Reference date"', () => {
  it('is the day of the figures', () => {
    const reading = readSheets(
      sheet('Overview', `Sample Beach Co-Invest I, USD\nReference date | 2026-06-30\n${HOLDINGS}`),
    );
    expect(askedOf(reading)).not.toHaveProperty('asOf');
    expect(valuesOf(reading, 'Overview', 'asOf')).toEqual(['2026-06-30', '2026-06-30']);
  });
});
