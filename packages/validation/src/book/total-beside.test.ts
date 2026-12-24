import { describe, expect, it } from 'vitest';
import { gridOf, readSheets } from './fixtures.js';

/*
 * A total beside what it adds up, in a list with a column for each vehicle or company, where some
 * of it is in another currency (decision 0041, D26). Every name and figure is invented.
 */

const ONE = 'Sample Shore Co-Invest I';
const TWO = 'Sample Elbow Co-Invest';
const CALLS = ['Capital calls of the quarter'];
const DAYS = [
  ['2024-05-15', 'Trial Birch Works'],
  ['2024-06-15', 'Trial Oak Works'],
];

type Rows = readonly (readonly string[])[];

/** The payments of two vehicles, with the figures of each day and a total beside them. */
const calls = (
  names: readonly string[],
  figures: Rows,
  choices: Parameters<typeof readSheets>[1] = [],
): ReturnType<typeof readSheets> =>
  readSheets(
    gridOf('Calls', [
      CALLS,
      ['Date', 'Company', ...names],
      ...figures.map((row, i) => [...(DAYS[i] ?? []), ...row]),
    ]),
    choices,
  );
const PLAIN: Rows = [
  ['1,000,000', '500,000', '1,500,000'],
  ['2,000,000', '300,000', '2,300,000'],
];
/** The same with euros in the second column, and what they come to at 1.25 in dollars. */
const CONVERTED: Rows = [
  ['1,000,000', '500,000', '1,625,000'],
  ['2,000,000', '300,000', '2,375,000'],
];

const LAYOUT = new Set(['by_name', 'column_left_out', 'heading_loose']);
const saidOf = ({ sheets }: ReturnType<typeof readSheets>): string[] =>
  sheets.flatMap(({ needs, findings }) => [
    ...needs.map(({ field, reason }) => `${field}: ${reason}`),
    ...findings.flatMap(({ code, severity, message }) =>
      LAYOUT.has(code) ? [] : `${severity}: ${message}`,
    ),
  ]);
const amountsOf = ({ rows }: ReturnType<typeof readSheets>): string[] =>
  rows.map(({ values: { amount, value, cost, currency, vehicle, company } }) =>
    [vehicle, company, cost, amount ?? value, currency].filter(Boolean).join(', '),
  );

describe('a total beside amounts that are not all in its currency', () => {
  it('is not held against what dollars and euros would come to', () => {
    const reading = calls([`${ONE} (USD)`, `${TWO} (EUR)`, 'Total (USD)'], CONVERTED);
    expect(saidOf(reading)).toEqual([
      'warning: 2 rows are read in EUR, as the heading over them in D2 says.',
      `note: Column E, "Total (USD)", is not held against the columns of the vehicles in rows 3 and 4: they are in EUR and USD, and amounts in different currencies have no sum.`,
    ]);
    expect(amountsOf(reading)).toEqual([
      `${ONE}, Trial Birch Works, 1000000.00, USD`,
      `${ONE}, Trial Oak Works, 2000000.00, USD`,
      `${TWO}, Trial Birch Works, 500000.00, EUR`,
      `${TWO}, Trial Oak Works, 300000.00, EUR`,
    ]);
  });

  it.each(['USD equivalent', 'USD', 'In USD', 'Converted to USD', 'All vehicles (USD)'])(
    'is known by its words alone: "%s"',
    (name) => {
      const reading = calls([`${ONE} (USD)`, `${TWO} (EUR)`, name], CONVERTED);
      expect(saidOf(reading).slice(1)).toEqual([
        `note: Column E, "${name}", is not held against the columns of the vehicles in rows 3 and 4: they are in EUR and USD, and amounts in different currencies have no sum.`,
      ]);
      expect(new Set(reading.rows.map(({ values }) => values.vehicle))).toEqual(
        new Set([ONE, TWO]),
      );
    },
  );

  it('is not held against amounts that are all in another one', () => {
    const reading = calls([`${ONE} (EUR)`, `${TWO} (EUR)`, 'Total (USD)'], CONVERTED);
    expect(saidOf(reading)).toEqual([
      `note: Column E, "Total (USD)", is not held against the columns of the vehicles in rows 3 and 4: they are in EUR, and it is in USD.`,
    ]);
  });

  it('is held against the rows that are in its own, where a column of the row says so', () => {
    const reading = readSheets(
      gridOf('Calls', [
        CALLS,
        ['Date', 'Company', 'Currency', ONE, TWO, 'Total (USD)'],
        ['2024-05-15', 'Trial Birch Works', 'EUR', '1,000,000', '500,000', '1,875,000'],
        ['2024-06-15', 'Trial Oak Works', 'USD', '2,000,000', '300,000', '2,900,000'],
      ]),
    );
    expect(saidOf(reading)).toEqual([
      `warning: Column F, "Total (USD)", is not the sum of the columns of the vehicles in row 4: it states 2900000 there, and they add up to 2300000. Check that no vehicle is missing.`,
      `note: Column F, "Total (USD)", is not held against the columns of the vehicles in row 3: they are in EUR, and it is in USD.`,
    ]);
  });

  it('still says that a vehicle can be missing among amounts in its own', () => {
    const names = [`${ONE} (EUR)`, `${TWO} (EUR)`, 'Total (EUR)'];
    expect(saidOf(calls(names, CONVERTED))).toEqual([
      `warning: Column E, "Total (EUR)", is not the sum of the columns of the vehicles in rows 3 and 4: it states 1625000 in row 3, and they add up to 1500000. Check that no vehicle is missing.`,
    ]);
    expect(saidOf(calls([ONE, TWO, 'Total'], CONVERTED))).toEqual([
      'note: The file names no currency, so its amounts are read as USD, the currency of the book.',
      `warning: Column E, "Total", is not the sum of the columns of the vehicles in rows 3 and 4: it states 1625000 in row 3, and they add up to 1500000. Check that no vehicle is missing.`,
    ]);
  });

  it('is so for each figure under the name of a vehicle', () => {
    const reading = readSheets(
      gridOf('Values', [
        ['Values by vehicle as of 31 December 2024'],
        ['', `${ONE} (USD)`, '', `${TWO} (EUR)`, '', 'Total (USD)', ''],
        ['Company', 'Cost', 'Fair value', 'Cost', 'Fair value', 'Cost', 'Fair value'],
        ['Trial Birch Works', '100', '150', '50', '60', '162.5', '225'],
        ['Trial Oak Works', '200', '210', '30', '33', '237.5', '251.25'],
      ]),
    );
    const { sheets } = reading;
    expect(sheets.map(({ kind }) => kind)).toEqual(['holding']);
    expect(saidOf(reading).filter((said) => said.includes('Total'))).toEqual([
      `note: Column F, "Total (USD) Cost", is not held against the columns of the vehicles in rows 4 and 5: they are in EUR and USD, and amounts in different currencies have no sum.`,
      `note: Column G, "Total (USD) Fair value", is not held against the columns of the vehicles in rows 4 and 5: they are in EUR and USD, and amounts in different currencies have no sum.`,
    ]);
  });

  it('is so for companies across, and for the closings of a vehicle', () => {
    const companies = readSheets(
      gridOf('Values', [
        [`${ONE}: fair values`],
        ['As of', 'Trial Birch Works (USD)', 'Trial Oak Works (EUR)', 'Total (USD)'],
        ['2024-09-30', '100', '50', '162.5'],
        ['2024-12-31', '200', '30', '237.5'],
      ]),
    );
    expect(saidOf(companies).filter((said) => said.includes('Total'))).toEqual([
      `note: Column D, "Total (USD)", is not held against the columns of the companies in rows 3 and 4: they are in EUR and USD, and amounts in different currencies have no sum.`,
    ]);
    const closings = readSheets(
      gridOf('Clients', [
        [`Client commitments to ${TWO} (EUR)`],
        ['Client', 'First closing 2026-03-31', 'Second closing 2026-07-15', 'Total (USD)'],
        ['Sample Teachers Pension Plan', '50', '25', '93.75'],
        ['Demo Insurance Group', '30', '60', '112.5'],
      ]),
    );
    expect(saidOf(closings).filter((said) => said.includes('Total'))).toEqual([
      `note: Column D, "Total (USD)", is not held against the closings in rows 3 and 4: they are in EUR, and it is in USD.`,
    ]);
  });
});

describe('a total beside that is the sum of its row', () => {
  it('says what amounts are in that name no currency themselves', () => {
    const reading = calls([ONE, TWO, 'Total (EUR)'], PLAIN);
    expect(saidOf(reading)).toEqual([]);
    expect(reading.sheets[0]?.fixed).toContainEqual(
      expect.objectContaining({ field: 'currency', value: 'EUR', from: 'the total in cell E3' }),
    );
    expect(new Set(reading.rows.map(({ values }) => values.currency))).toEqual(new Set(['EUR']));
  });

  it('is believed before another one that is converted', () => {
    const rows = PLAIN.map((row, i) => [...row, ['1,875,000', '2,875,000'][i] ?? '']);
    const reading = calls([ONE, TWO, 'Total (EUR)', 'Total (USD)'], rows);
    expect(saidOf(reading)).toEqual([
      `note: Column F, "Total (USD)", is not held against the columns of the vehicles in rows 3 and 4: they are in EUR, and it is in USD.`,
    ]);
    expect(new Set(reading.rows.map(({ values }) => values.currency))).toEqual(new Set(['EUR']));
  });

  it('is asked about where it is not the sum, and nothing else says the currency', () => {
    const reading = calls([ONE, TWO, 'Total (EUR)'], CONVERTED);
    expect(saidOf(reading)).toEqual([
      'currency: The total in cell E3 says EUR, and it is not the sum of the amounts beside it.',
    ]);
    expect(reading.rows.flatMap(({ values }) => values.currency ?? [])).toEqual([]);
  });

  it.each(['Total', 'Total (USD)', 'Total (EUR)'])(
    'shows with "%s" that two currencies are added as one, so it is asked which',
    (total) => {
      const names = [`${ONE} (USD)`, `${TWO} (EUR)`, total];
      const [need, ...others] = saidOf(calls(names, PLAIN)).filter(
        (said) => !said.includes('as the heading over them in D2 says'),
      );
      expect(need).toContain(
        'amountsIn: The total in cell E3 adds up columns in EUR and USD, and amounts in different currencies have no sum. Are the amounts all in one currency already, or each in its own?',
      );
      expect(others).toEqual([]);
      const answered = (amountsIn: string): string[] =>
        amountsOf(calls(names, PLAIN, [{ sheet: 'Calls', use: true, fixed: { amountsIn } }])).map(
          (row) => row.split(', ').at(-1) ?? '',
        );
      expect(answered('each')).toEqual(['USD', 'USD', 'EUR', 'EUR']);
      const one = total === 'Total (EUR)' ? 'EUR' : 'USD';
      expect(answered('one')).toEqual([one, one, one, one]);
    },
  );

  it('shows it at the foot too, where no row has an amount in more than one', () => {
    const rows = (all: string): ReturnType<typeof readSheets> =>
      readSheets(
        gridOf('Calls', [
          CALLS,
          ['Date', 'Company', `${ONE} (USD)`, `${TWO} (EUR)`, 'Total'],
          ['2024-05-15', 'Trial Birch Works', '1,000,000', '', '1,000,000'],
          ['2024-06-15', 'Trial Oak Works', '', '300,000', '300,000'],
          ['Total', '', '1,000,000', '300,000', all],
        ]),
      );
    expect(saidOf(rows('1,300,000'))).toEqual([
      expect.stringContaining('amountsIn: The total in cell E5 adds up columns in EUR and USD'),
    ]);
    // At 1.25 it is of dollars, and each is in its own.
    expect(saidOf(rows('1,375,000'))).toEqual([
      'warning: 1 row is read in EUR, as the heading over it in D2 says.',
    ]);
  });

  it('is taken at its word where a title names the same currency', () => {
    const reading = readSheets(
      gridOf('Calls', [
        ['Capital calls of the quarter (USD)'],
        ['Date', 'Company', `${ONE} (USD)`, `${TWO} (EUR)`, 'Total (USD)'],
        ...PLAIN.map((row, i) => [...(DAYS[i] ?? []), ...row]),
      ]),
    );
    expect(new Set(reading.rows.map(({ values }) => values.currency))).toEqual(new Set(['USD']));
    expect(reading.sheets[0]?.needs).toEqual([]);
  });

  it('leaves the rows it adds up in one currency with each other, however they are added', () => {
    const totals = (rows: Rows, under: Rows = []): (string | undefined)[] =>
      readSheets(
        gridOf('Calls', [
          CALLS,
          ['Date', 'Company', ONE, TWO, 'Total'],
          ...rows.map((row, i) => [...(DAYS[i] ?? []), ...row]),
          ...under,
        ]),
      ).rows.map(({ unsaid }) => unsaid?.total);
    // By vehicle, and under each the first payment before the second.
    expect(totals(PLAIN)).toEqual(['E3', 'E4', 'E3', 'E4']);
    const [one] = new Set(totals(PLAIN, [['Total', '', '3,000,000', '800,000', '3,800,000']]));
    expect(one).toMatch(/^[CDE]\d$/);
    expect(new Set(totals(PLAIN, [['Total', '', '3,000,000', '800,000', '3,800,000']])).size).toBe(
      1,
    );
    expect(totals(CONVERTED)).toEqual([undefined, undefined, undefined, undefined]);
  });

  it('changes nothing in a list that is all in dollars', () => {
    for (const total of ['Total', 'Total (USD)']) {
      const reading = calls([`${ONE} (USD)`, `${TWO} (USD)`, total], PLAIN);
      expect(saidOf(reading)).toEqual([]);
      expect(new Set(reading.rows.map(({ values }) => values.currency))).toEqual(new Set(['USD']));
    }
  });
});
