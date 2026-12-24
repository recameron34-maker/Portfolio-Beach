import { describe, expect, it } from 'vitest';
import {
  codesOf,
  columnLines,
  gridOf,
  readSheets,
  rowLines,
  saidLines,
  sheetOf,
} from './fixtures.js';

/* What the other sheets of a file, or the rows of a sheet itself, settle; and what they cannot. */

describe('a heading that could mean two things', () => {
  const holdings = (fund: string) =>
    gridOf('Positions', [
      ['Company', 'Fund', 'As of', 'Cost', 'Fair Value'],
      ['Trial Cedar', fund, '2026-09-30', '10000000', '15000000'],
      ['Trial Oak', fund, '2026-09-30', '20000000', '18000000'],
    ]);

  it('is certain once another sheet lists its names: "Fund" over our own vehicles', () => {
    const reading = readSheets([
      holdings('Harborline Partnership'),
      gridOf('Vehicles', [
        ['Vehicle', 'Vintage'],
        ['Harborline Partnership', '2022'],
      ]),
    ]);
    expect(columnLines(sheetOf(reading))[1]).toBe('B Fund: vehicle');
    expect(sheetOf(reading).confidence).toBe('sure');
    expect(codesOf(reading)).not.toContain('heading_loose');
  });

  it('is the other thing when that is what a sheet lists: a sponsor’s fund', () => {
    const reading = readSheets([
      holdings('Harborline Partnership'),
      gridOf('Sponsor funds', [
        ['Fund', 'Sponsor', 'Vintage'],
        ['Harborline Partnership', 'Harborline Capital', '2021'],
      ]),
    ]);
    expect(columnLines(sheetOf(reading))[1]).toBe('B Fund: fund');
    expect(sheetOf(reading).needs.map(({ field }) => field)).toEqual(['vehicle']);
  });

  it('stays a guess to check when no sheet lists them', () => {
    const reading = readSheets(holdings('Harborline Partnership'));
    expect(sheetOf(reading).confidence).toBe('likely');
    expect(codesOf(reading)).toContain('heading_loose');
  });
});

describe('a ledger without a type', () => {
  const ledger = (...amounts: string[]) =>
    gridOf('Cash flows', [
      ['Date', 'Company', 'Amount'],
      ...amounts.map((amount, i) => [`2026-0${i + 1}-15`, 'Trial Cedar Holdings', amount]),
    ]);

  it('is asked for it when no amount is negative, and not when the signs tell', () => {
    const oneWay = sheetOf(readSheets(ledger('5000000', '1250000', '300000')));
    expect(oneWay.needs).toEqual([
      {
        field: 'flowType',
        label: 'Type',
        reason:
          'No column gives it and no amount is negative, so nothing tells money paid in from money that came back. Give it here if it is one for them all.',
      },
    ]);
    const signed = readSheets(ledger('-5000000', '1250000', '300000'));
    expect(sheetOf(signed).needs).toEqual([]);
    expect(signed.rows.map(({ values }) => values.amount)).toEqual([
      '-5000000.00',
      '1250000.00',
      '300000.00',
    ]);
    expect(signed.rows.flatMap(({ findings }) => findings)).toEqual([]);
  });

  it('takes the answer for every row', () => {
    const { sheets, rows } = readSheets(ledger('5000000', '1250000'), [
      { sheet: 'Cash flows', use: true, fixed: { flowType: 'Contribution' } },
    ]);
    expect(sheets[0]?.needs).toEqual([]);
    expect(rows.map(({ values }) => values.flowType)).toEqual([
      'flow_type.contribution',
      'flow_type.contribution',
    ]);
  });
});

describe('a ledger that does not say what its lines are of', () => {
  const NONE =
    'No heading and no title says what the rows are of. Name the company here if it is one for them all, or say which column holds the names.';
  const ledger = (last: string, ...cells: string[]) =>
    gridOf('Cash flows - Beach I', [
      ['Sample Beach Co-Invest I, L.P.'],
      ['Date', 'Contributions', 'Distributions', last],
      ['2021-01-15', '5000000', '', cells[0] ?? ''],
      ['2023-06-30', '1000000', '250000', cells[1] ?? ''],
      ['2025-03-31', '', '4000000', cells[2] ?? ''],
    ]);

  it('is asked for the names, with the column that could hold them', () => {
    const reading = readSheets(ledger('Description', 'Trial Cedar', 'Trial Cedar', 'Trial Oak'));
    const sheet = sheetOf(reading);
    // The tab is a shorter way to write the vehicle of the title, and no company.
    expect(sheet.fixed).toEqual([
      { field: 'vehicle', value: 'Sample Beach Co-Invest I, L.P.', from: 'the title in A1' },
      {
        field: 'currency',
        value: 'USD',
        from: 'the currency of the book, because the file names none',
      },
    ]);
    expect(sheet.needs).toEqual([
      {
        field: 'company',
        label: 'Company',
        reason: `${NONE} Column D, "Description", says "Trial Cedar" and "Trial Oak": if those are the names, choose Company for that column.`,
      },
    ]);
    const answered = readSheets(ledger('Description', 'Trial Cedar', 'Trial Cedar', 'Trial Oak'), [
      { sheet: 'Cash flows - Beach I', use: true, columns: { D: 'company' } },
    ]);
    expect(sheetOf(answered).needs).toEqual([]);
    expect(answered.rows.map(({ row, values }) => [row, values.company, values.vehicle])).toEqual([
      [3, 'Trial Cedar', 'Sample Beach Co-Invest I, L.P.'],
      [4, 'Trial Cedar', 'Sample Beach Co-Invest I, L.P.'],
      [5, 'Trial Oak', 'Sample Beach Co-Invest I, L.P.'],
    ]);
  });

  it('is pointed at no column that says more than a name, or nothing', () => {
    const long = 'Drawn to complete the purchase of the shares from the founders of Trial Cedar.';
    for (const cells of [[long, 'Fee', 'Exit'], []]) {
      const { needs } = sheetOf(readSheets(ledger('Description', ...cells)));
      expect(needs.map(({ reason }) => reason)).toEqual([NONE]);
    }
  });
});

describe('a column filled on some rows only', () => {
  const rows = (first: string, second: string, third: string) =>
    gridOf('Holdings', [
      ['Company', 'Vehicle', 'Cost', 'Fair Value', 'As of'],
      ['Trial Cedar Holdings', 'Sample Beach I', '10000000', '15000000', first],
      ['Trial Oak Group', 'Sample Beach I', '20000000', '18000000', second],
      ['Trial Elm Foods', 'Sample Beach I', '5000000', '5500000', third],
    ]);

  it('asks once whether the one value it has is for them all', () => {
    const reading = readSheets(rows('2026-09-30', '', ''));
    expect(sheetOf(reading).needs).toEqual([
      {
        field: 'asOf',
        label: 'As of',
        reason:
          'Column E, "As of", says "2026-09-30" on row 2 and is blank on 2 rows. Is it the same for them?',
      },
    ]);
    expect(reading.rows.map(({ findings }) => findings.map(({ code }) => code))).toEqual([
      [],
      ['missing'],
      ['missing'],
    ]);
    const answered = readSheets(rows('2026-09-30', '', ''), [
      { sheet: 'Holdings', use: true, fixed: { asOf: '2026-09-30' } },
    ]);
    expect(answered.rows.map(({ values }) => values.asOf)).toEqual([
      '2026-09-30',
      '2026-09-30',
      '2026-09-30',
    ]);
    expect(sheetOf(answered).needs).toEqual([]);
  });

  it('leaves each gap to its own row when the column says more than one thing', () => {
    const reading = readSheets(rows('2026-09-30', '2026-06-30', ''));
    expect(sheetOf(reading).needs).toEqual([]);
    const [, , last] = reading.rows;
    expect(last === undefined ? [] : saidLines(last)).toEqual([
      'error E4: As-of date is missing. Cell E4 is empty.',
    ]);
  });
});

describe('amounts in billions', () => {
  it('are read whole, and said to be in billions', () => {
    const reading = readSheets(
      gridOf('Funds', [
        ['Fund', 'Sponsor', 'Final Size ($bn)'],
        ['Example Growth Partners III', 'Example Growth Partners', '4.8'],
      ]),
    );
    expect(reading.rows[0]?.values.sizeFinal).toBe('4800000000.00');
    expect(sheetOf(reading).columns[2]?.scale).toBe('1');
    expect(saidLines(sheetOf(reading))).toContain(
      'note: Column C, "Final Size ($bn)", is in billions, so 4.8 is read as 4,800,000,000.00.',
    );
  });
});

describe('a capital account over several dates', () => {
  const days = ['2025-12-31', '2026-03-31', '2026-06-30', '2026-09-30'];
  const account = (...amounts: string[]) =>
    gridOf('Capital accounts', [
      ['Fund', 'As of', 'Contributions', 'NAV'],
      ...amounts.map((amount, i) => [
        // The name is written once, over the dates of its account.
        i === 0 ? 'Example Growth Partners III' : '',
        days[i] ?? '',
        amount,
        '9000000',
      ]),
    ]);

  it('gives what moved in the period when an amount falls', () => {
    const reading = readSheets(account('5000000', '2000000', '0', '1000000'));
    expect(columnLines(sheetOf(reading))[2]).toBe('C Contributions: contributionsInPeriod');
    expect(saidLines(sheetOf(reading))).toContain(
      'note C1: "Contributions" is read as what moved in each period: some amounts fall from one date to the next, and a total to date does not.',
    );
  });

  it('gives the total to date when none falls, and says how to change that', () => {
    const reading = readSheets(account('5000000', '7000000', '7000000', '8000000'));
    expect(columnLines(sheetOf(reading))[2]).toBe('C Contributions: paidIn');
    expect(saidLines(sheetOf(reading))).toContain(
      'warning C1: "Contributions" is read as the total to date, because no amount falls from one date to the next. If it is what moved in each period, choose that for the column.',
    );
    const chosen = readSheets(account('5000000', '7000000', '7000000', '8000000'), [
      { sheet: 'Capital accounts', use: true, columns: { C: 'contributionsInPeriod' } },
    ]);
    expect(columnLines(sheetOf(chosen))[2]).toBe('C Contributions: contributionsInPeriod');
    expect(codesOf(chosen)).not.toContain('to_date');
  });

  it('takes amounts that are never beside each other for what moved', () => {
    const reading = readSheets(
      gridOf('Capital accounts', [
        ['Fund', 'As of', 'Contributions', 'Distributions', 'NAV'],
        ['Example Growth Partners III', '2026-03-31', '5000000', '', '9000000'],
        ['Example Growth Partners III', '2026-06-30', '', '2000000', '7500000'],
        ['Example Growth Partners III', '2026-09-30', '6000000', '', '13500000'],
      ]),
    );
    expect(columnLines(sheetOf(reading)).slice(2, 4)).toEqual([
      'C Contributions: contributionsInPeriod',
      'D Distributions: distributionsInPeriod',
    ]);
    expect(saidLines(sheetOf(reading))).toContain(
      'note C1: "Contributions" and "Distributions" are read as what moved in each period: no row gives more than one of them, and a row of totals to date gives them all.',
    );
  });

  it('says nothing of it for one date', () => {
    const reading = readSheets(account('5000000'));
    expect(columnLines(sheetOf(reading))[2]).toBe('C Contributions: paidIn');
    expect(codesOf(reading)).toEqual(['currency_assumed']);
  });

  it('reads the two sides alike, account by account', () => {
    const rows = (paid: string[][]) =>
      readSheets(
        gridOf('Capital accounts', [
          ['Fund', 'Quarter', 'Contributions', 'Distributions', 'NAV'],
          ...paid.map(([fund = '', quarter = '', ...rest]) => [fund, quarter, ...rest, '9000000']),
        ]),
      );
    const falling = rows([
      ['Example Growth Partners III', 'Q2 2026', '1000000', '-'],
      ['Example Growth Partners III', 'Q1 2026', '4000000', '2000000'],
      ['Trial Harbor Buyout Fund II', 'Q1 2026', '3000000', '1000000'],
      ['Trial Harbor Buyout Fund II', 'Q2 2026', '3500000', '1000000'],
    ]);
    expect(columnLines(sheetOf(falling)).slice(2, 4)).toEqual([
      'C Contributions: contributionsInPeriod',
      'D Distributions: distributionsInPeriod',
    ]);
    const rising = rows([
      ['Example Growth Partners III', 'Q2 2026', '4,500,000', '2000000'],
      ['Example Growth Partners III', 'Q1 2026', '4,000,000', '2000000'],
      // Another account can be smaller without anything having fallen.
      ['Trial Harbor Buyout Fund II', 'Q1 2026', '3,000,000', '1000000'],
      ['Trial Harbor Buyout Fund II', 'Q2 2026', '3,500,000', '1000000'],
    ]);
    expect(columnLines(sheetOf(rising)).slice(2, 4)).toEqual([
      'C Contributions: paidIn',
      'D Distributions: distributions',
    ]);
    expect(saidLines(sheetOf(rising))).toContain(
      'warning C1: "Contributions" and "Distributions" are read as totals to date, because no amount falls from one date to the next. If they are what moved in each period, choose that for the columns.',
    );
  });
});

describe('"Fund" beside the companies', () => {
  const flows = (...headings: string[]) =>
    gridOf('Cash flows', [
      ['Date', 'Fund', ...headings, 'Type', 'Amount'],
      ['2026-01-15', 'Harborline Partnership', 'Trial Cedar Holdings', 'Contribution', '2500000'],
      ['2026-02-15', 'Harborline Partnership', 'Trial Oak Group', 'Distribution', '1500000'],
    ]);

  it('is the vehicle that holds them, and is said to be read so', () => {
    for (const heading of ['Company', 'Investment', 'Portfolio Company']) {
      const reading = readSheets(flows(heading));
      expect(columnLines(sheetOf(reading)).slice(1, 3)).toEqual([
        'B Fund: vehicle',
        `C ${heading}: company`,
      ]);
      expect(saidLines(sheetOf(reading))).toContain(
        'note B1: Column B, "Fund", is read as the vehicle. Check that this is right.',
      );
    }
  });

  it('is the vehicle beside a column of deals too, when it names our own', () => {
    for (const heading of ['Deal', 'Deal name', 'Investment']) {
      const reading = readSheets(
        gridOf('Data', [
          [heading, 'Fund', 'Call date', 'Amount'],
          ['Trial Cedar Holdings', 'Sample Beach Co-Invest I', '2026-01-15', '2500000'],
          ['Trial Oak Group', 'Sample Beach Co-Invest II', '2026-02-15', '1500000'],
        ]),
      );
      expect(columnLines(sheetOf(reading)).slice(0, 2)).toEqual([
        `A ${heading}: company`,
        'B Fund: vehicle',
      ]);
    }
    // One that is no vehicle of ours by its name stays the fund it says.
    const theirs = readSheets(
      gridOf('Data', [
        ['Deal', 'Fund', 'Call date', 'Amount'],
        ['Trial Cedar Holdings', 'Example Growth III', '2026-01-15', '2500000'],
        ['Trial Oak Group', 'Mock Alder Fund IV', '2026-02-15', '1500000'],
      ]),
    );
    expect(columnLines(sheetOf(theirs))[1]).toBe('B Fund: fund');
  });

  it('makes what our own vehicles committed a holding, and no deal still to come', () => {
    const list = (last: string, ...cells: string[]) =>
      readSheets(
        gridOf('Data', [
          ['Deal', 'Fund', 'Commitment', last],
          ['Trial Cedar Holdings', 'Sample Beach Co-Invest I', '2500000', cells[0] ?? ''],
          ['Trial Oak Group', 'Sample Beach Co-Invest II', '1500000', cells[1] ?? ''],
        ]),
      ).rows.map(
        ({ kind, values }) => `${kind}: ${values.company ?? values.name} ${values.vehicle}`,
      );
    expect(list('Date', '2025-01-15', '2024-06-30')).toEqual([
      'holding: Trial Cedar Holdings Sample Beach Co-Invest I',
      'holding: Trial Oak Group Sample Beach Co-Invest II',
    ]);
    // With a stage they are in the pipeline, whoever they are meant for.
    expect(list('Stage', 'Diligence', 'IC').every((line) => line.startsWith('deal: '))).toBe(true);
  });

  it('is the vehicle beside the underlying fund of a commitment too', () => {
    const reading = readSheets(
      gridOf('Commitments', [
        ['Fund', 'Underlying Fund', 'Commitment'],
        ['Sample Beach FoF I', 'Example Growth Partners III', '25000000'],
      ]),
    );
    expect(columnLines(sheetOf(reading))).toEqual([
      'A Fund: vehicle',
      'B Underlying Fund: fund',
      'C Commitment: committed',
    ]);
  });

  it('is the vehicle of two of that name where it holds our own, whichever comes first', () => {
    const OURS = ['Sample Beach Fund of Funds II', 'Sample Beach Fund of Funds III'];
    const THEIRS = ['Example Ridgeline Fund VI', 'Mock Alder Growth III'];
    const list = (heads: [string, string], names: [string, string][]) =>
      readSheets(
        gridOf('Data', [
          [...heads, 'Commitment', 'Called', 'NAV'],
          ...names.map((pair, i) => [...pair, `${i + 9}000000`, '4000000', '5000000']),
        ]),
      ).rows.map(({ kind, values }) => `${kind}: ${values.vehicle} in ${values.fund}`);
    const pairs = OURS.flatMap((our) => THEIRS.map((their): [string, string] => [our, their]));
    const expected = pairs.map(([our, their]) => `commitment: ${our} in ${their}`);
    expect(list(['Fund', 'Fund'], pairs)).toEqual(expected);
    const turned = pairs.map(([our, their]): [string, string] => [their, our]);
    expect(list(['Fund', 'Fund'], turned)).toEqual(expected);
    expect(list(['Fund', 'Fund name'], turned)).toEqual(expected);
  });

  it('is the sponsor’s own when it goes by the sponsor’s name', () => {
    const reading = readSheets(
      gridOf('Valuations', [
        ['Sponsor', 'Fund', 'Company', 'Valuation Date', 'Fair Value', 'Method'],
        [
          'Example Growth Partners',
          'Example Growth III',
          'Trial Cedar',
          '2026-09-30',
          '2500000',
          'Cost',
        ],
      ]),
    );
    expect(columnLines(sheetOf(reading))[1]).toBe('B Fund: fund');
  });
});

describe('a currency column beside amounts in two currencies', () => {
  const HEAD = ['Fund', 'Vintage', 'Ccy', 'Commitment (local)', 'Commitment (USD)', 'NAV (USD)'];
  const rows = [
    ['Example Buyout Fund VII', '2021', 'USD', '40000000', '40000000', '26400000'],
    ['Example Mid-Market Fund II', '2022', 'EUR', '20000000', '21600000', '11900000'],
  ];

  it('is the currency of the local amounts, and that is said', () => {
    const reading = readSheets(gridOf('Commitments at 2026-06-30', [HEAD, ...rows]));
    const sheet = sheetOf(reading);
    expect(sheet.needs.map(({ field }) => field)).toEqual(['vehicle']);
    expect(reading.rows.map(({ values }) => [values.committed, values.currency])).toEqual([
      ['40000000.00', 'USD'],
      ['21600000.00', 'USD'],
    ]);
    expect(saidLines(sheet)).toContain(
      'warning C1: Column C, "Ccy", says EUR in 1 row. That is taken for the currency of column D, "Commitment (local)", which is not read: the amounts read are in USD, as their headings say.',
    );
  });

  it('is asked about when no column is of the local amounts', () => {
    const without = (row: readonly string[]): string[] => row.filter((_, i) => i !== 3);
    const reading = readSheets(
      gridOf('Commitments at 2026-06-30', [without(HEAD), ...rows.map(without)]),
    );
    expect(sheetOf(reading).needs.map(({ field }) => field)).toEqual(['vehicle', 'currency']);
  });
});

describe('an amount a list can do without', () => {
  it('does not hold the row when it cannot be read', () => {
    const reading = readSheets(
      gridOf('Pipeline', [
        ['Deal', 'Sponsor', 'Date received', 'Target commitment ($m)'],
        ['Project Cedar', 'Example Partners', '2026-11-03', '10-15'],
      ]),
    );
    const [row] = reading.rows;
    expect(row?.values.targetCommitment).toBeNull();
    expect(row?.findings.map(({ severity, code }) => [severity, code])).toEqual([
      ['warning', 'not_amount'],
    ]);
  });
});

describe('a column with nothing in it', () => {
  const holdings = (title: string, day: string) =>
    gridOf('Holdings', [
      [title],
      ['Company', 'Vehicle', 'As of', 'Cost', 'Fair Value'],
      ['Trial Cedar Holdings', 'Sample Beach I', day, '10000000', '15000000'],
      ['Trial Oak Group', 'Sample Beach I', day, '20000000', '18000000'],
    ]);

  it('leaves it to the title, or to the person', () => {
    for (const day of ['', 'TBD']) {
      const titled = readSheets(holdings('Holdings as of September 30, 2026', day));
      expect(titled.rows.map(({ values }) => values.asOf)).toEqual(['2026-09-30', '2026-09-30']);
      expect(sheetOf(titled).needs).toEqual([]);
      const untitled = readSheets(holdings('Sample holdings', day));
      expect(sheetOf(untitled).needs).toEqual([
        {
          field: 'asOf',
          label: 'As of',
          reason: 'Nothing in the file says which day the figures are of.',
        },
      ]);
    }
  });
});

describe('a pivot table', () => {
  const PIVOT = gridOf('Sheet4', [
    ['Row Labels', 'Sum of Cost', 'Sum of Fair Value'],
    ['Sample Beach I', '30000000', '33000000'],
    ['Sample Beach II', '5000000', '5500000'],
    ['Grand Total', '35000000', '38500000'],
  ]);
  it('is left out for sure, because it adds up what another sheet has', () => {
    const tracker = gridOf('Tracker', [
      ['Vehicle', 'Company', 'Cost', 'Fair Value'],
      ['Sample Beach I', 'Trial Cedar Holdings', '30000000', '33000000'],
      ['Sample Beach II', 'Trial Oak Foods', '5000000', '5500000'],
    ]);
    const reading = readSheets([tracker, PIVOT]);
    expect(sheetOf(reading, 'Sheet4')).toMatchObject({
      use: false,
      confidence: 'sure',
      rowCount: 3,
    });
    expect(saidLines(sheetOf(reading, 'Sheet4'))).toEqual([
      'note: It is a pivot table: it adds up rows that stand on another sheet.',
    ]);
    expect(reading.rows.filter(({ sheet }) => sheet === 'Sheet4')).toEqual([]);
  });
  it('speaks of no other sheet where its file has none', () => {
    const reading = readSheets(PIVOT);
    expect(sheetOf(reading)).toMatchObject({ use: false, confidence: 'sure', rowCount: 3 });
    expect(saidLines(sheetOf(reading))).toEqual([
      'note: It is a pivot table: it adds up rows that are not in this file, so nothing on it is read. If it has a line for each investment, say what they are to have them read.',
    ]);
    expect(rowLines(reading)).toEqual([]);
  });
});
