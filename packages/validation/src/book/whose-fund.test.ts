import type { BookChoices } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import { columnLines, drawnSheet, readSheets, rowLines, saidLines, sheetOf } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * Whose investments the companies of a list are (decision 0041, D51). What a sponsor's fund holds
 * has the headings of what we hold, and its figures are many times ours. Where the file says that
 * they are the fund's they are kept as that, and where nothing can tell it is asked.
 */

const read = (
  name: string,
  lines: string,
  file = 'Book.xlsx',
  choices: BookChoices['sheets'] = [],
): BookFileReading => readSheets([drawnSheet(name, lines)], choices, file);
const asked = (reading: BookFileReading): string[] =>
  sheetOf(reading).needs.map(({ field }) => field);
const KINDS =
  'If they are ours, say that the sheet holds "Holdings". If they are sponsors\' funds, say "Fund holdings", which keeps the figures as those of the whole fund.';
const KIND =
  'If it is ours, say that the sheet holds "Holdings". If it is a sponsor\'s fund, say "Fund holdings", which keeps the figures as those of the whole fund.';

describe('what the file says that a fund holds', () => {
  it.each([
    ['in its title', 'Companies', 'Underlying portfolio companies of our funds, 30-Jun-26 (US$m)'],
    ['by the whole of each fund', 'Holdings', 'Companies, 30-Jun-26 (US$m, 100% of the fund)'],
    ['by the funds we are in', 'Data', 'What the funds we are in hold, 30-Jun-26 (US$m)'],
    ['as a look-through', 'Data', 'Look-through at 30-Jun-26 (US$m)'],
  ])('is kept as the holdings of that fund: %s', (_, tab, title) => {
    const reading = read(
      tab,
      `
      ${title}

      Fund                      | Company                | Sector      | Cost | Fair value
      Example Ridge Fund VI     | Sample Cedar Dental    | Healthcare  | 84.5 | 161.2
      Trial Northgate Buyout IV | Example Pike Packaging | Industrials | 55.2 | 71.9
      `,
    );
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'fund_holding' });
    expect(asked(reading)).toEqual([]);
    expect(rowLines(reading)).toEqual([
      '4 fund_holding: fund Example Ridge Fund VI A4, company Sample Cedar Dental B4, sector sector.healthcare C4, cost 84500000.00 D4, value 161200000.00 E4, asOf 2026-06-30, currency USD',
      '5 fund_holding: fund Trial Northgate Buyout IV A5, company Example Pike Packaging B5, sector sector.industrials C5, cost 55200000.00 D5, value 71900000.00 E5, asOf 2026-06-30, currency USD',
    ]);
  });

  it('has the fund over each group of its rows', () => {
    const reading = read(
      'Holdings',
      `
      Underlying portfolio companies at 30 June 2026, USD 000s
      Company                   | Sector      | Cost   | Fair value
      Example Ridge Fund VI     |             |        |
      Sample Cedar Dental       | Healthcare  | 84,500 | 161,200
      Trial Falcon Logistics    | Industrials | 47,000 | 38,400
      Trial Northgate Buyout IV |             |        |
      Example Pike Packaging    | Industrials | 47,000 | 61,200
      `,
    );
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'fund_holding' });
    expect(asked(reading)).toEqual([]);
    expect(reading.rows.map(({ values }) => [values.fund, values.company])).toEqual([
      ['Example Ridge Fund VI', 'Sample Cedar Dental'],
      ['Example Ridge Fund VI', 'Trial Falcon Logistics'],
      ['Trial Northgate Buyout IV', 'Example Pike Packaging'],
    ]);
  });

  it('is left out where the funds have sold it: they hold it no more', () => {
    const reading = read(
      'Exits',
      `
      Exits by the funds we are in, 2026 (US$ millions, whole fund)
      Fund                      | Company             | Sold       | Cost | Proceeds | Gross MOIC
      Example Ridge Fund VI     | Sample Willow Labs  | 2026-02-27 | 60.0 | 171.0    | 2.9x
      Trial Northgate Buyout IV | Demo Osier Freight  | 2026-05-12 | 48.0 | 112.8    | 2.4x
      `,
    );
    expect(reading.rows).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([
      "note: It lists what sponsors' funds have sold. The portal keeps what such a fund holds and what we sold ourselves, so there is nothing to record from it.",
    ]);
  });
});

describe('a list that does not say whose fund it is of', () => {
  it.each([
    ['a portfolio', 'Portfolio', 'Example Growth Partners V - portfolio at 30 June 2026 ($m)'],
    [
      'a schedule of investments',
      'SOI',
      'Example Growth Partners V\n      Schedule of investments as of 30-Jun-26 (US$m)',
    ],
    [
      'a track record',
      'Track record',
      'Example Growth Partners V - gross track record\n      As of 2026-06-30, $ in millions',
    ],
  ])('is asked about by the name over it: %s', (_, tab, title) => {
    const lines = `
      ${title}

      Company              | Sector     | Cost | Fair value | MOIC
      Trial Route Planning | Software   | 62.0 | 118.0      | 1.9x
      Sample Lab Supplies  | Healthcare | 88.0 | 141.0      | 1.6x
      `;
    const reading = read(tab, lines);
    expect(sheetOf(reading)).toMatchObject({ use: false, confidence: 'unsure' });
    expect(reading.rows).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([
      `warning A1: The title in A1 says "Example Growth Partners V", and nothing says whether that is a vehicle of ours or a sponsor's fund, so nothing on this sheet is read. ${KIND}`,
    ]);
    // Either answer reads it, with the name from the same title and nothing more to ask.
    const theirs = read(tab, lines, 'Book.xlsx', [{ sheet: tab, use: true, kind: 'fund_holding' }]);
    expect(asked(theirs)).toEqual([]);
    expect(theirs.rows.map(({ values }) => [values.fund, values.company, values.value])).toEqual([
      ['Example Growth Partners V', 'Trial Route Planning', '118000000.00'],
      ['Example Growth Partners V', 'Sample Lab Supplies', '141000000.00'],
    ]);
  });

  it('is asked about by the names in its column of funds', () => {
    const lines = `
      Fund                        | Company            | Cost       | Fair value | As of
      Example Growth Partners III | Trial Cedar Labs   | 25,000,000 | 41,500,000 | 2026-06-30
      Mock Harbor Fund IV         | Trial Birch Dental | 10,000,000 | 9,000,000  | 2026-06-30
      `;
    const reading = read('Data', lines);
    expect(reading.rows).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([
      `warning A1: Column A, "Fund", names "Example Growth Partners III" and "Mock Harbor Fund IV", and nothing says whether those are vehicles of ours or sponsors' funds, so nothing on this sheet is read. ${KINDS}`,
    ]);
    const theirs = read('Data', lines, 'Book.xlsx', [
      { sheet: 'Data', use: true, kind: 'fund_holding' },
    ]);
    expect(theirs.rows.map(({ values }) => [values.fund, values.cost])).toEqual([
      ['Example Growth Partners III', '25000000.00'],
      ['Mock Harbor Fund IV', '10000000.00'],
    ]);
  });

  it('is asked about where the sponsor of each fund stands beside it', () => {
    const reading = read(
      'Data',
      `
      Fund                        | Sponsor                 | Company            | Cost       | Fair value | As of
      Example Growth Partners III | Example Growth Partners | Trial Cedar Labs   | 25,000,000 | 41,500,000 | 2026-06-30
      Example Growth Partners III | Example Growth Partners | Trial Birch Dental | 10,000,000 | 9,000,000  | 2026-06-30
      `,
    );
    expect(reading.rows).toEqual([]);
    expect(saidLines(sheetOf(reading))[0]).toContain(
      'Column A, "Fund", names "Example Growth Partners III", and nothing says whether that is a vehicle of ours or a sponsor\'s fund',
    );
  });

  it('is asked about where its rows are loans', () => {
    const reading = read(
      'Loan tape',
      `
      Sample Direct Lending II - loan tape at 2026-06-30 ($m)

      Borrower         | Sector      | Facility   | Commitment | Funded | Spread | Maturity
      Demo Packaging   | Industrials | First lien | 45.0       | 45.0   | S+550  | 2029-05-31
      Trial Veterinary | Healthcare  | Unitranche | 60.0       | 52.5   | S+600  | 2030-03-31
      `,
    );
    expect(reading.rows).toEqual([]);
    expect(saidLines(sheetOf(reading))[0]).toContain(
      'The title in A1 says "Sample Direct Lending II", and nothing says whether that is a vehicle of ours or a sponsor\'s fund',
    );
  });
});

describe('what the rest of the file tells of the name over a list', () => {
  const SOI = drawnSheet(
    'SOI',
    `
    Sample Harbor Fund II, L.P.
    Schedule of investments as of 30-Jun-26 (US$m)
    Company          | Cost | Fair value
    Trial Cedar Labs | 25.0 | 41.5
    Trial Birch Labs | 10.0 | 9.0
    `,
  );
  const whose = (tab: string, lines: string): unknown => {
    const reading = readSheets([SOI, drawnSheet(tab, lines)]);
    const { kind, use } = sheetOf(reading, 'SOI');
    return [use, kind];
  };

  it('is ours where a sheet lists it as a vehicle', () => {
    expect(
      whose(
        'Vehicles',
        `
        Vehicle                     | Vintage | Type
        Sample Harbor Fund II, L.P. | 2019    | Co-invest fund
        `,
      ),
    ).toEqual([true, 'holding']);
  });

  it('is ours where the file has a vehicle of the same house', () => {
    expect(
      whose(
        'Cash flows',
        `
        Vehicle                      | Company          | Date       | Type         | Amount
        Sample Harbor Co-Invest III  | Trial Elm Foods  | 2026-03-31 | Capital call | -1,000,000
        `,
      ),
    ).toEqual([true, 'holding']);
  });

  it("is a sponsor's where a sheet lists it as a fund we are committed to", () => {
    expect(
      whose(
        'Commitments',
        `
        Vehicle                 | Fund                        | Sponsor               | Commitment | As of
        Sample Beach Programme  | Sample Harbor Fund II, L.P. | Sample Harbor Capital | 5,000,000  | 2026-06-30
        `,
      ),
    ).toEqual([true, 'fund_holding']);
  });
});

describe('what we hold ourselves', () => {
  it.each([
    [
      'vehicles of ours under "Fund"',
      `
      Fund                     | Company            | Cost       | Fair value | As of
      Sample Beach Co-Invest I | Trial Cedar Labs   | 25,000,000 | 41,500,000 | 2026-06-30
      Sample Beach CV II       | Trial Birch Dental | 10,000,000 | 9,000,000  | 2026-06-30
      `,
    ],
    [
      'funds of one house under "Fund"',
      `
      Fund                 | Company            | Cost       | Fair value | As of
      Sample Beach Fund I  | Trial Cedar Labs   | 25,000,000 | 41,500,000 | 2026-06-30
      Sample Beach Fund II | Trial Birch Dental | 10,000,000 | 9,000,000  | 2026-06-30
      `,
    ],
    [
      'names of no form under "Fund"',
      `
      Fund      | Company            | Cost       | Fair value | As of
      Beach I   | Trial Cedar Labs   | 25,000,000 | 41,500,000 | 2026-06-30
      Harbor II | Trial Birch Dental | 10,000,000 | 9,000,000  | 2026-06-30
      `,
    ],
    [
      'a column headed "Vehicle"',
      `
      Underlying companies, 30 September 2026
      Vehicle                      | Company            | Cost       | Fair value
      Sample Beach Opportunities I | Trial Cedar Labs   | 25,000,000 | 41,500,000
      Trial Harbor Partners II     | Trial Birch Dental | 10,000,000 | 9,000,000
      `,
    ],
    [
      'one of our vehicles in the title',
      `
      Sample Beach Co-Invest I, L.P.
      Schedule of investments as of 30 September 2026
      Company            | Cost       | Fair value
      Trial Cedar Labs   | 25,000,000 | 41,500,000
      Trial Birch Dental | 10,000,000 | 9,000,000
      `,
    ],
    [
      'sponsors of their own beside the companies',
      `
      Sample Beach Fund II, L.P.
      Holdings as of 30 September 2026
      Company            | Sponsor                 | Cost       | Fair value
      Trial Cedar Labs   | Example Growth Partners | 25,000,000 | 41,500,000
      Trial Birch Dental | Mock Harbor Capital     | 10,000,000 | 9,000,000
      `,
    ],
    [
      'what we committed to each company',
      `
      Sample Beach Fund II, L.P.
      Holdings as of 30 September 2026
      Company            | Commitment | Paid in    | Fair value
      Trial Cedar Labs   | 25,000,000 | 20,000,000 | 41,500,000
      Trial Birch Dental | 10,000,000 | 9,000,000  | 9,000,000
      `,
    ],
    [
      'a title that calls them ours',
      `
      Sample Beach Fund II, L.P.: our investments as of 30 September 2026
      Company            | Cost       | Fair value
      Trial Cedar Labs   | 25,000,000 | 41,500,000
      Trial Birch Dental | 10,000,000 | 9,000,000
      `,
    ],
    [
      'the vehicle with its label',
      `
      Vehicle | Sample Beach Fund II, L.P.
      As of   | 2026-09-30

      Company            | Cost       | Fair value
      Trial Cedar Labs   | 25,000,000 | 41,500,000
      Trial Birch Dental | 10,000,000 | 9,000,000
      `,
    ],
  ])('stays what it is, without a question: %s', (_, lines) => {
    const reading = read('Holdings', lines);
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'holding' });
    expect(asked(reading)).toEqual([]);
    expect(reading.rows).toHaveLength(2);
  });
});

describe('a list of funds with their sponsors', () => {
  it("is of sponsors' funds, whatever else it says of them", () => {
    const reading = read(
      'Audits',
      `
      Audited accounts 2025
      Fund                      | Sponsor               | Auditor         | Opinion
      Mock Harbor Partners VI   | Mock Harbor Partners  | Trial Audit LLP | Unqualified
      Sample Ridge Europe IV    | Sample Ridge Capital  | Trial Audit LLP | Unqualified
      `,
    );
    expect(rowLines(reading)).toEqual([
      '3 fund: fund Mock Harbor Partners VI A3, sponsor Mock Harbor Partners B3',
      '4 fund: fund Sample Ridge Europe IV A4, sponsor Sample Ridge Capital B4',
    ]);
  });

  it('is of our vehicles where no sponsor has their name', () => {
    const reading = read(
      'Accounts',
      `
      Audited accounts 2025
      Fund                     | Auditor
      Sample Beach Co-Invest I | Trial Audit LLP
      Sample Beach Fund II     | Trial Audit LLP
      `,
    );
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'vehicle' });
  });
});

describe("a sponsor's record of its own funds", () => {
  it.each([
    ['by its title', 'Example Ridge Partners: track record as of 30-Jun-26 (US$m)', ''],
    ['by its deals and its gross figures', 'Funds as of 30-Jun-26 (US$m)', ''],
  ])('gives the funds, and none of our accounts with them: %s', (_, title) => {
    const reading = read(
      'Funds',
      `
      ${title}

      Fund                   | Vintage | Fund size | Deals | Invested | Realized | Unrealized | Gross MOIC | Net IRR
      Example Ridge Fund III | 2006    | 650       | 14    | 602      | 1,190    | 0          | 1.98x      | 10.4%
      Example Ridge Fund IV  | 2010    | 900       | 13    | 855      | 2,240    | 61         | 2.69x      | 20.8%
      `,
    );
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'fund' });
    expect(reading.rows.map(({ values }) => [values.fund, values.vintage])).toEqual([
      ['Example Ridge Fund III', '2006'],
      ['Example Ridge Fund IV', '2010'],
    ]);
  });

  it('is no such thing with what we committed beside it', () => {
    const reading = read(
      'Funds',
      `
      Fund                   | Vintage | Fund size   | Commitment | Called     | Distributed | NAV        | Net IRR | As of
      Example Ridge Fund III | 2006    | 650,000,000 | 20,000,000 | 18,000,000 | 9,000,000   | 12,000,000 | 10.4%   | 2026-06-30
      Example Ridge Fund IV  | 2010    | 900,000,000 | 25,000,000 | 5,000,000  | 0           | 5,100,000  | 20.8%   | 2026-06-30
      `,
    );
    expect(sheetOf(reading).kind).toBe('commitment');
  });
});

describe('a count of funds', () => {
  it('is the name of none of them', () => {
    const reading = read(
      'Largest inside',
      `
      Largest companies inside our funds
      Company               | Held by | Our share of value ($m) | % of programme NAV
      Sample Alder Software | 1 fund  | 3.9                     | 4.9%
      Sample Maple Clinics  | 2 funds | 3.2                     | 4.0%
      `,
    );
    expect(reading.rows.filter(({ values }) => values.fund !== undefined)).toEqual([]);
    expect(sheetOf(reading).use).toBe(false);
  });
});

describe('a list that says itself whose it is', () => {
  it('is ours under a short name without a house, as a firm calls its own', () => {
    const reading = read(
      'Fund II',
      `
      Company              | Cost       | Fair value | As of
      Trial Cedar Holdings | 25,000,000 | 41,500,000 | 2026-09-30
      Trial Birch Dental   | 10,000,000 | 9,000,000  | 2026-09-30
      `,
    );
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'holding' });
  });

  it.each([
    'Vehicle: Sample Beach Fund II',
    'Vehicle | Sample Beach Fund II',
    'Our vehicle: Sample Beach Growth II, L.P. (USD) as of 30 September 2026',
    'Fund: Sample Beach Co-Invest II, L.P. (USD in whole amounts)',
  ])('is ours under a label or a name that says so: %s', (title) => {
    const reading = read(
      'Holdings',
      `
      ${title}
      Company              | Cost       | Fair value | As of
      Trial Cedar Holdings | 25,000,000 | 41,500,000 | 2026-09-30
      Trial Birch Dental   | 10,000,000 | 9,000,000  | 2026-09-30
      `,
    );
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'holding' });
    expect(asked(reading)).toEqual([]);
  });

  it.each(['Example Ridge Partners', 'Sample Beach Capital'])(
    'is ours under the name of a firm and of no fund: %s',
    (firm) => {
      const reading = read(
        'Portfolio',
        `
        ${firm}
        Portfolio at 30 September 2026
        Company              | Cost       | Fair value
        Trial Cedar Holdings | 25,000,000 | 41,500,000
        Trial Birch Dental   | 10,000,000 | 9,000,000
        `,
      );
      expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'holding' });
    },
  );

  it('is ours where a vehicle stands on each row, though it calls the companies underlying', () => {
    const reading = read(
      'Underlying',
      `
      Underlying companies, 30 September 2026
      Vehicle                  | Underlying company   | Cost       | Fair value
      Sample Beach Co-Invest I | Trial Cedar Holdings | 25,000,000 | 41,500,000
      Sample Beach CV II       | Trial Birch Dental   | 10,000,000 | 9,000,000
      `,
    );
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'holding' });
    expect(asked(reading)).toEqual([]);
    expect(rowLines(reading)[0]).toContain(
      'holding: vehicle Sample Beach Co-Invest I A3, company Trial Cedar Holdings B3',
    );
  });

  it('is not ours under a vehicle that is in the funds of others', () => {
    const reading = read(
      'Look-through',
      `
      Look-through, 30 September 2026
      Vehicle                       | Company              | Cost       | Fair value
      Sample Beach Fund of Funds IV | Trial Cedar Holdings | 25,000,000 | 41,500,000
      Sample Beach Fund of Funds IV | Trial Birch Dental   | 10,000,000 | 9,000,000
      `,
    );
    expect(sheetOf(reading)).toMatchObject({ kind: 'fund_holding' });
    expect(asked(reading)).toContain('fund');
  });

  it('is of our own marks with the day and the method of each', () => {
    const reading = read(
      'Marks',
      `
      Fund                        | Sponsor                 | Company              | Valuation date | Fair value | Method
      Example Growth Partners III | Example Growth Partners | Trial Cedar Holdings | 2026-09-30     | 41,500,000 | Market multiple
      Example Ridge Fund IV       | Example Ridge Capital   | Trial Birch Dental   | 2026-09-30     | 9,000,000  | Cost
      `,
    );
    expect(sheetOf(reading)).toMatchObject({ use: true });
    expect(columnLines(sheetOf(reading))[0]).toBe('A Fund: fund');
  });

  it('asks which column the fund is where the figures are called ours', () => {
    const reading = read(
      'Co-investments',
      `
      Co-investments alongside our funds, 30 June 2026 ($m)
      Fund                      | Company              | Our cost | Our value
      Example Ridge Fund VI     | Trial Route Planning | 11.0     | 14.0
      Trial Northgate Buyout IV | Sample Lab Supplies  | 12.0     | 13.3
      `,
    );
    expect(sheetOf(reading)).toMatchObject({ use: false, confidence: 'unsure' });
    expect(saidLines(sheetOf(reading))).toEqual([
      'warning A2: Column A, "Fund", names "Example Ridge Fund VI" and "Trial Northgate Buyout IV", and nothing says whether those are vehicles of ours or sponsors\' funds, so nothing on this sheet is read. Say that the sheet holds "Holdings", and if they are sponsors\' funds, choose "Sponsor fund" for column A.',
    ]);
  });
});

describe('what the companies of a fund earn', () => {
  it('is not taken for results of our own investments', () => {
    const reading = read(
      'KPIs',
      `
      Underlying portfolio companies, LTM to 30 June 2026 ($m)
      Fund                      | Company              | Revenue | EBITDA | Net debt
      Example Ridge Fund VI     | Trial Route Planning | 110.0   | 14.0   | 18.0
      Trial Northgate Buyout IV | Sample Lab Supplies  | 120.0   | 33.0   | 41.0
      `,
    );
    expect(sheetOf(reading).use).toBe(false);
    expect(saidLines(sheetOf(reading))).toEqual([
      'warning: It gives the results of companies that sponsors\' funds hold, and the portal keeps those of our own investments, so nothing on it is read. If we hold them ourselves, say that the sheet holds "Company quarters".',
    ]);
  });

  it('stays with the company where the sheet says nothing of a fund', () => {
    const reading = read(
      'KPIs',
      `
      Portfolio companies, LTM to 30 June 2026 ($m)
      Company              | Revenue | EBITDA | Net debt
      Trial Route Planning | 110.0   | 14.0   | 18.0
      Sample Lab Supplies  | 120.0   | 33.0   | 41.0
      `,
    );
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'quarter' });
  });
});

describe('values under dates across the top', () => {
  it('are the fund’s where the title says so', () => {
    const reading = read(
      'Values',
      `
      Underlying companies of our funds: fair value ($m, 100% of the fund)
      Fund                      | Company              | Dec-25 | Mar-26
      Example Ridge Fund VI     | Trial Route Planning | 110.0  | 114.0
      Trial Northgate Buyout IV | Sample Lab Supplies  | 120.0  | 133.0
      `,
    );
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'fund_holding' });
    expect(rowLines(reading)[0]).toBe(
      '3 fund_holding: fund Example Ridge Fund VI A3, company Trial Route Planning B3, value 110000000.00 C3, asOf 2025-12-31 C2, currency USD',
    );
  });

  it('are asked about where only the name of a fund stands over them', () => {
    const reading = read(
      'NAV by company',
      `
      Example Growth Partners V: fair value by company ($m)
      Company              | Dec-25 | Mar-26
      Trial Route Planning | 110.0  | 114.0
      Sample Lab Supplies  | 120.0  | 133.0
      `,
    );
    expect(sheetOf(reading)).toMatchObject({ use: false, confidence: 'unsure' });
    expect(saidLines(sheetOf(reading))).toEqual([
      'warning A1: The title in A1 says "Example Growth Partners V", and nothing says whether that is a vehicle of ours or a sponsor\'s fund, so nothing on this sheet is read. If it is ours, say that the sheet holds "Values". If it is a sponsor\'s fund, say "Fund holdings", which keeps the figures as those of the whole fund.',
    ]);
  });
});

describe('the figures of the fund beside our part of them', () => {
  it.each([
    ['Fund cost', 'Fund FV', 'Our cost', 'Our FV'],
    ['Fund cost', 'Fund MV', 'Our share of cost', 'Our share of MV'],
    ['Cost', 'FV', 'Our cost basis', 'Our FV'],
    ['FUND COST', 'FUND FV', 'PRO RATA COST', 'PRO RATA FV'],
  ])('keeps %s and %s, and says of %s and %s that they are ours', (cost, value, ourCost, ours) => {
    const reading = read(
      'Look-through',
      `
      Look-through at 30 June 2026 ($m)
      Fund                      | Company             | ${cost} | ${value} | Our % | ${ourCost} | ${ours}
      Example Ridge Fund VI     | Sample Cedar Dental | 84.5    | 161.2    | 1.0%  | 0.8        | 1.5
      Trial Northgate Buyout IV | Example Pike Labs   | 55.2    | 71.9     | 2.0%  | 1.1        | 1.4
      `,
    );
    const lines = columnLines(sheetOf(reading));
    expect(lines.slice(0, 4)).toEqual([
      'A Fund: fund',
      'B Company: company',
      `C ${cost}: cost`,
      `D ${value}: value`,
    ]);
    for (const heading of [ourCost, ours])
      expect(saidLines(sheetOf(reading)).find((line) => line.includes(`"${heading}"`))).toContain(
        'it is our part of what the fund holds, and the record keeps the whole of it.',
      );
    expect(rowLines(reading)[0]).toContain('cost 84500000.00 C3, value 161200000.00 D3');
  });
});

describe('the page of a fund with our part of it beside', () => {
  const page = (dated: string): string => `
    Trial Northgate Buyout V
    Fund tear sheet${dated}

    Manager               | Trial Northgate Capital | | Our vehicle | Sample Beach Fund of Funds V
    Vintage               | 2021                    | | Commitment  | 15,000,000
    Management fee        | 2.00%                   | | NAV         | 12,200,000
    Carried interest      | 20%                     | | Net TVPI    | 1.12x
    Investment period end | 2027-03-31              | | Net IRR     | 7.9%

    Holdings                     | Sector     | Cost €m | Value €m
    Sample Birch Pharma Services | Healthcare | 140.0   | 171.5
    Trial Elm Components         | Industrials | 95.5   | 95.5
    `;

  it('gives what the fund holds, and not what our vehicle does', () => {
    const reading = read('Tear sheet', page(', 30 September 2026'), 'Fund page.xlsx');
    const sheet = sheetOf(reading, 'Tear sheet');
    expect(sheet).toMatchObject({ kind: 'fund_holding', use: true });
    expect(rowLines(reading, 'Tear sheet')).toEqual([
      expect.stringContaining('company Sample Birch Pharma Services A11'),
      expect.stringContaining('company Trial Elm Components A12'),
    ]);
    const [first = ''] = rowLines(reading, 'Tear sheet');
    expect(first).toContain('fund Trial Northgate Buyout V');
    expect(first).toContain('asOf 2026-09-30');
    expect(first).not.toContain('vehicle');
  });

  it('takes the end of its investment period for no day of its figures', () => {
    const reading = read('Tear sheet', page(''), 'Fund page.xlsx');
    expect(sheetOf(reading, 'Tear sheet').needs.map(({ field }) => field)).toEqual(['asOf']);
    expect(rowLines(reading).join('\n')).not.toContain('2027-03-31,');
  });

  it('leaves a list of ours with the terms of our own vehicle over it as it is', () => {
    const reading = read(
      'Holdings',
      `
      Sample Beach Co-Invest I
      Management fee        | 1.0%
      Carried interest      | 10%
      Investment period end | 2027-03-31
      Company              | Cost       | Fair value | As of
      Trial Cedar Holdings | 5,000,000  | 8,000,000  | 2026-09-30
      Trial Birch Dental   | 20,000,000 | 33,300,000 | 2026-09-30
      `,
    );
    expect(sheetOf(reading)).toMatchObject({ kind: 'holding', use: true, needs: [] });
    expect(rowLines(reading)).toEqual([
      expect.stringContaining('asOf 2026-09-30 D6, vehicle Sample Beach Co-Invest I'),
      expect.stringContaining('asOf 2026-09-30 D7, vehicle Sample Beach Co-Invest I'),
    ]);
  });
});

describe("the values of one company in a sponsor's fund", () => {
  const values = (title: string, multiple: string): string => `
      ${title}
      Quarter end | Carrying value | Gross MOIC | ${multiple}
      2026-03-31  | 197.0          | 2.4x       | 11.5x
      2026-06-30  | 204.0          | 2.5x       | 11.5x
      `;
  const TITLE = 'Carrying value in Trial Harbor Partners V, GBP m';

  it('are those of the whole of its stake, and no value of ours in that fund', () => {
    const reading = read('NAV history', values(TITLE, 'EV / EBITDA used'), 'Water CV.xlsx');
    expect(sheetOf(reading)).toMatchObject({ use: false, needs: [] });
    expect(rowLines(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([
      'warning D2: Column D, "EV / EBITDA used", is a figure of a company, and the title in A1 names Trial Harbor Partners V, so these are the values of the whole stake which that fund has in one, and nothing on it is read. If they are ours, say that the sheet holds "Values" and name the company.',
    ]);
  });

  it('are read once a person says whose they are', () => {
    const lines = values(TITLE, 'EV / EBITDA used');
    const reading = read('NAV history', lines, 'Book.xlsx', [
      {
        sheet: 'NAV history',
        use: true,
        kind: 'mark',
        fixed: { company: 'Sample Water Testing', vehicle: 'Sample Water Testing CV' },
      },
    ]);
    expect(rowLines(reading)).toEqual([
      '3 mark: asOf 2026-03-31 A3, value 197000000.00 B3, company Sample Water Testing, vehicle Sample Water Testing CV, currency GBP',
      '4 mark: asOf 2026-06-30 A4, value 204000000.00 B4, company Sample Water Testing, vehicle Sample Water Testing CV, currency GBP',
    ]);
  });

  it('are our account with the fund where nothing is said of a company', () => {
    const reading = read('NAV history', values(TITLE, 'DPI'), 'Water CV.xlsx');
    expect(sheetOf(reading).use).toBe(true);
    expect(rowLines(reading)[0]).toContain('fund Trial Harbor Partners V');
  });

  it('are ours under the name of the company', () => {
    const title = 'Carrying value of Sample Water Testing Ltd, GBP m';
    const reading = read('NAV history', values(title, 'EV / EBITDA used'), 'Book.xlsx');
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'mark' });
    expect(rowLines(reading)[0]).toContain('company Sample Water Testing Ltd');
  });
});
