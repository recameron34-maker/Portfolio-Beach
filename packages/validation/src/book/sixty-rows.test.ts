import { describe, expect, it } from 'vitest';
import type { BookRow, BookTotalGiven } from '@pb/contracts';
import { ControlTotals } from './control-totals.js';
import { drawnSheet, readSheets } from './fixtures.js';
import type { BookGrid } from './reading.js';

/*
 * A made-up book of sixty rows whose sums are known, damaged in one way after the other (decision
 * 0041, D23): each time either the totals or the reader has to say so, and where. The amounts grow
 * by one step a row, so every sum below was worked out on paper: n times the first amount and the
 * step times the sum of the row numbers.
 */

const NAMES = 'Cedar Birch Maple Willow Aspen Hazel Alder Rowan Linden Juniper Laurel Sorrel'.split(
  ' ',
);
const KINDS = ['Holdings', 'Foods', 'Software'];
const company = (i: number): string =>
  `Example ${NAMES[(i - 1) % 12] ?? ''} ${KINDS[Math.floor((i - 1) / 12)] ?? ''}`;
const vehicle = (i: number): string =>
  i <= 10
    ? 'Sample Beach Co-Invest I'
    : i <= 18
      ? 'Sample Beach Co-Invest II'
      : 'Example Shore Income Fund';

/** So many cents as a file writes them. */
const money = (cents: number): string => (cents / 100).toFixed(2);
/** 1,000,000 and 137,251.25 more a row; 1,400,000 and 98,402.10; 300,000 and 41,003.07. */
const paidIn = (i: number): number => 100_000_000 + 13_725_125 * i;
const worth = (i: number): number => 140_000_000 + 9_840_210 * i;
const flow = (j: number): number => 30_000_000 + 4_100_307 * j;

type Row = string[];
const numbers = (count: number): number[] => Array.from({ length: count }, (_, i) => i + 1);
/** 24 positions, the last two in euro. */
const HOLDINGS: readonly Row[] = numbers(24).map((i) => [
  company(i),
  vehicle(i),
  money(paidIn(i)),
  money(worth(i)),
  '2026-09-30',
  i > 22 ? 'EUR' : 'USD',
]);
/** 36 payments of twelve companies: 24 paid in and then 12 that came back. */
const FLOWS: readonly Row[] = numbers(36).map((j) => {
  const i = ((j - 1) % 12) + 1;
  const year = 2021 + Math.floor((j - 1) / 12);
  const day = `${year}-${String(i).padStart(2, '0')}-15`;
  const type = j <= 24 ? 'Contribution' : 'Distribution';
  return [company(i), vehicle(i), day, type, money(flow(j)), 'USD'];
});

const sheet = (name: string, head: string, rows: readonly Row[], ...under: string[]): BookGrid =>
  drawnSheet(name, ['', head, ...rows.map((row) => row.join(' | ')), ...under, ''].join('\n'));
const holdings = (rows: readonly Row[] = HOLDINGS, ...under: string[]): BookGrid =>
  sheet('Holdings', 'Company | Vehicle | Paid in | Value | As of | Currency', rows, ...under);
const flows = (rows: readonly Row[] = FLOWS, ...under: string[]): BookGrid =>
  sheet('Cash flows', 'Company | Vehicle | Date | Type | Amount | Currency', rows, ...under);

/** What the source says each sheet holds. */
const STATED: readonly BookTotalGiven[] = [
  { sheet: 'Holdings', measure: 'rows', given: '24' },
  { sheet: 'Holdings', measure: 'paidIn', currency: 'USD', given: '56,724,566.25' },
  { sheet: 'Holdings', measure: 'paidIn', currency: 'EUR', given: '8,450,808.75' },
  { sheet: 'Holdings', measure: 'value', currency: 'USD', given: '55,695,731.30' },
  { sheet: 'Holdings', measure: 'value', currency: 'EUR', given: '7,424,898.70' },
  { sheet: 'Cash flows', measure: 'rows', given: '36' },
  ...[
    ['contribution', '19,500,921.00'],
    ['distribution', '18,607,123.62'],
  ].map(([type = '', given = '']) => ({
    sheet: 'Cash flows',
    measure: 'amount',
    currency: 'USD',
    type: `flow_type.${type}`,
    given,
  })),
];

interface Said {
  /** The totals that differ: by how much, and what explains it. */
  totals: string[];
  /** What the reader says by itself, by its code and the cell or the row it is about. */
  reader: string[];
}
function said(grids: readonly BookGrid[], stated: readonly BookTotalGiven[] = STATED): Said {
  const { sheets, rows } = readSheets(grids);
  const control = new ControlTotals({
    sheets,
    rows: rows.map(({ sheet: name, row, kind, values, findings }): BookRow => {
      const isHeld = findings.some(({ severity }) => severity === 'error');
      return {
        id: null,
        sheet: name,
        row,
        kind,
        values,
        findings,
        title: values.company ?? '',
        links: [],
        effect: isHeld ? 'problem' : 'new',
        changes: [],
        status: isHeld ? 'flagged' : 'validated',
      };
    }),
  });
  return {
    totals: stated.flatMap((given) => {
      const compared = control.compare(given);
      if (compared.agrees) return [];
      const why = control
        .whyApart(compared)
        .map(({ because, rows: own = [], numbers: at = [], with: added = [] }) =>
          [because, ...own.map(({ row }) => row), ...at, ...added].join(' '),
        );
      const { measure, currency = '', type = '' } = given;
      const of = [measure, currency, type.replace('flow_type.', '')].filter((word) => word !== '');
      return [`${of.join(' ')} ${compared.apart}: ${why.join(', ')}`];
    }),
    reader: [
      ...sheets.flatMap((one) => one.findings.map(({ code, cell }) => `${code} ${cell ?? ''}`)),
      ...rows.flatMap((row) => row.findings.map(({ code, cell }) => `${code} ${cell ?? ''}`)),
    ],
  };
}

describe('a book of sixty rows', () => {
  it('agrees with every known sum, and nothing is said of it', () => {
    expect(said([holdings(), flows()])).toEqual({ totals: [], reader: [] });
  });

  it('is cut at its first page', () => {
    // 21 to 24: four times 300,000 and 90 steps. The payments that came back are gone altogether.
    const totals = [
      'rows 16: ',
      'amount USD contribution 4890276.30: ',
      'amount USD distribution 18607123.62: nothing',
    ];
    const page = FLOWS.slice(0, 20);
    expect(said([holdings(), flows(page)])).toEqual({ totals, reader: [] });
    // The line the source printed under it says so without any total.
    expect(said([holdings(), flows(page, 'Showing 1 to 20 of 36')])).toEqual({
      totals,
      reader: ['list_cut A22'],
    });
  });

  it('is without one sale, or without one position', () => {
    const noSale = flows(FLOWS.filter((_, at) => at !== 29));
    expect(said([holdings(), noSale]).totals).toEqual([
      'rows 1: ',
      'amount USD distribution 1530092.10: ',
    ]);
    const noPosition = holdings(HOLDINGS.filter((_, at) => at !== 8));
    expect(said([noPosition, flows()]).totals).toEqual([
      'rows 1: ',
      'paidIn USD 2235261.25: ',
      'value USD 2285618.90: ',
    ]);
  });

  it('is held against a total with two currencies in it', () => {
    const both: BookTotalGiven = {
      sheet: 'Holdings',
      measure: 'paidIn',
      currency: 'USD',
      given: '65,175,375.00',
    };
    expect(said([holdings()], [both]).totals).toEqual(['paidIn USD 8450808.75: added with EUR']);
    // A total row of the sheet itself is one of no currency, and is not said to agree.
    const summed = holdings(HOLDINGS, 'Total | | 65175375.00 | 63120630.00 | |');
    const [read] = readSheets(summed).sheets;
    expect(read?.totals.map(({ agrees }) => agrees)).toEqual([false, false]);
    expect(read?.findings.map(({ code }) => code)).toEqual(['total_mixed', 'total_mixed']);
  });

  it('has the sign of one amount turned about', () => {
    const turned = FLOWS.map((row, at) => (at === 9 ? row.with(4, `-${row[4] ?? ''}`) : row));
    // Twice 710,030.70.
    expect(said([holdings(), flows(turned)]).totals).toEqual([
      'amount USD contribution 1420061.40: sign 11',
    ]);
    const negative = HOLDINGS.map((row, at) => (at === 6 ? row.with(2, `-${row[2] ?? ''}`) : row));
    expect(said([holdings(negative), flows()])).toEqual({
      totals: [
        'rows 1: problem 8',
        'paidIn USD 1960758.75: not read 8',
        'value USD 2088814.70: problem 8',
      ],
      reader: ['negative C8'],
    });
  });

  it('is in thousands, or has one amount that is', () => {
    const inThousands: BookTotalGiven[] = [
      { sheet: 'Holdings', measure: 'paidIn', currency: 'USD', given: '56,724.57' },
      { sheet: 'Holdings', measure: 'value', currency: 'USD', given: '55.7' },
    ];
    expect(said([holdings()], inThousands).totals).toEqual([
      'paidIn USD -56667841.68: given in',
      'value USD -55695675.60: given in',
    ]);
    // 1,686,256.25 written as 1,686.26 in a column that is in full.
    const one = HOLDINGS.map((row, at) => (at === 4 ? row.with(2, '1686.26') : row));
    expect(said([holdings(one), flows()]).totals).toEqual(['paidIn USD 1684569.99: too small 6']);
  });

  it('is rounded, and the rest of the difference is no rounding', () => {
    const rounded = (given: string): BookTotalGiven[] => [
      { sheet: 'Holdings', measure: 'paidIn', currency: 'USD', given },
    ];
    expect(said([holdings()], rounded('56.7m')).totals).toEqual([]);
    expect(said([holdings()], rounded('56.8m')).totals).toEqual(['paidIn USD 75433.75: ']);
    // 22 amounts to the cent leave 4 cents at most.
    expect(said([holdings()], rounded('56,724,566.29')).totals).toEqual([]);
    expect(said([holdings()], rounded('56,724,566.30')).totals).toEqual(['paidIn USD 0.05: ']);
  });

  it('has its total among the rows', () => {
    // Under a word that says so, or a name that no company has, it is left out.
    const dollars = HOLDINGS.slice(0, 22);
    const known = STATED.filter(
      ({ sheet: of, currency }) => of === 'Holdings' && currency === 'USD',
    );
    const total = '| 56724566.25 | 55695731.30 | 2026-09-30 | USD';
    for (const name of ['Total |', 'Whole portfolio | Sample Beach Co-Invest I'])
      expect(said([holdings(dollars, `${name} ${total}`)], known), name).toEqual({
        totals: [],
        reader: [],
      });
    // Under a name that a company could have it is one, so both the totals and the reader say so.
    expect(
      said([holdings(dollars, `Example Coast Group | Sample Beach Co-Invest I ${total}`)], known),
    ).toEqual({
      totals: ['paidIn USD -56724566.25: too many 24', 'value USD -55695731.30: too many 24'],
      reader: ['maybe_total A24'],
    });
  });

  it('has every row twice', () => {
    const twice = [holdings([...HOLDINGS, ...HOLDINGS]), flows([...FLOWS, ...FLOWS])];
    expect(said(twice).totals).toEqual([
      'rows -24: twice here',
      'paidIn USD -56724566.25: twice here',
      'paidIn EUR -8450808.75: twice here',
      'value USD -55695731.30: twice here',
      'value EUR -7424898.70: twice here',
      'rows -36: twice here',
      'amount USD contribution -19500921.00: twice here',
      'amount USD distribution -18607123.62: twice here',
    ]);
  });

  it('is in two files, and each is short by what the other has', () => {
    const paid = STATED.slice(5);
    const first = said([flows(FLOWS.slice(0, 24))], paid).totals;
    const second = said([flows(FLOWS.slice(24))], paid).totals;
    expect(first).toEqual(['rows 12: ', 'amount USD distribution 18607123.62: nothing']);
    expect(second).toEqual(['rows 24: ', 'amount USD contribution 19500921.00: nothing']);
  });

  it('has two digits of an amount changed about', () => {
    // 1,549,005.00 written as 1,594,005.00: 45,000 more. 2,372,512.50 for 2,327,512.50 would be as well.
    const changed = HOLDINGS.map((row, at) => (at === 3 ? row.with(2, '1594005.00') : row));
    expect(said([holdings(changed), flows()]).totals).toEqual([
      'paidIn USD -45000.00: digits 5, digits 11',
    ]);
  });
});
