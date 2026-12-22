import { describe, expect, it } from 'vitest';
import {
  D,
  ZERO,
  addDays,
  commitmentAccount,
  pooledFigures,
  pooledOnDate,
  positionOnDate,
} from '@pb/calc';
import type { StatedTotals, TypedCashFlow } from '@pb/calc';
import { runReportQa } from './qa.js';
import type { QaLine } from './qa.js';
import { buildPackageSnapshot, snapshotRequestOf } from './snapshot.js';
import type { SnapshotSource } from './snapshot.js';

/*
 * Sales followed by hand (docs/08 section 2, "After a sale", and section 7): what a page says
 * of the position on every quarter end, from the one before the sale to the one a year after it,
 * and the line of the client package for the same quarter. Amounts are in millions. 10 was paid in
 * on 2021-09-30, the position was worth 14 on 2023-06-30 and was sold on 2023-09-28. The IRRs were
 * solved apart from this code, by halving an interval 160 times.
 */

const QUARTER_ENDS = [
  '2021-09-30',
  '2021-12-31',
  '2022-03-31',
  '2022-06-30',
  '2022-09-30',
  '2022-12-31',
  '2023-03-31',
  '2023-06-30',
  '2023-09-30',
  '2023-12-31',
  '2024-03-31',
  '2024-06-30',
  '2024-09-30',
];
/** Every sale is settled on record by then, but for the one that never is. */
const EVERYTHING_ON_RECORD = '2024-11-14';
/** How long after its quarter end a package is made. */
const DUE_DAYS = 45;
const SOLD_ON = '2023-09-28';

const paid = (date: string, amount: string): TypedCashFlow => ({
  date,
  kind: 'contribution',
  amount: `-${amount}`,
});
const received = (
  date: string,
  amount: string,
  kind: TypedCashFlow['kind'] = 'distribution',
): TypedCashFlow => ({ date, kind, amount });
const valued = (periodEnd: string, fairValue: string) => ({
  periodEnd,
  state: 'Locked',
  fairValue,
});
const states = (asOf: string, distributions: string): StatedTotals => ({
  asOf,
  source: 'capital_account',
  paidIn: '10',
  cost: null,
  distributions,
  recallable: null,
  unfunded: null,
});

const BOUGHT = paid('2021-09-30', '10');
const VALUES_HELD = [
  valued('2021-09-30', '10'),
  valued('2021-12-31', '10.5'),
  valued('2022-03-31', '11'),
  valued('2022-06-30', '11.5'),
  valued('2022-09-30', '12'),
  valued('2022-12-31', '12.5'),
  valued('2023-03-31', '13'),
  valued('2023-06-30', '14'),
];

/** The value, the multiple and the IRR of a page, or why there is no IRR. */
type OnPage = readonly [value: string, moic: string | null, irr: string | null];
/** Begin NAV + paid in - received + gain or loss = end NAV; null for no line. */
type InPackage =
  | readonly [
      beginNav: string,
      contributions: string,
      distributions: string | null,
      gainLoss: string | null,
      endNav: string,
    ]
  | null;

interface Sale {
  name: string;
  exitDate?: string;
  flows?: readonly TypedCashFlow[];
  /** The values given from the sale on. */
  values?: readonly ReturnType<typeof valued>[];
  statements?: readonly StatedTotals[];
  /** From 2023-06-30 to 2024-09-30. */
  quarters: readonly (readonly [OnPage, InPackage])[];
  /** Everything received less everything paid in; null while what the sale brought is missing. */
  wholeGain: string | null;
  /** The packages that cannot go out when they are due, and the rules that stop them. */
  stopped?: Readonly<Record<string, readonly string[]>>;
}
/** What a line of the quarter does not know: what the sale brought, and with it the gain. */
const NOT_KNOWN = ['QA-RF-01', 'QA-SIGN-01'];
/** Later on, neither what it starts from nor where the value went that a package showed last. */
const NOTHING_TO_START_FROM = ['QA-QTD-01', ...NOT_KNOWN, 'QA-TIE-01'];

/** 14 / 10; the IRR over 638 days. */
const AT_JUNE: OnPage = ['14', '1.4', '0.2122714995'];
const JUNE: Sale['quarters'][number] = [AT_JUNE, ['13', '0', '0', '1', '14']];
/** The last value stands: nothing moved and nothing was earned. */
const STANDS: Sale['quarters'][number] = [AT_JUNE, ['14', '0', '0', '0', '14']];
const again = (page: OnPage): Sale['quarters'][number] => [page, null];

const AT_ONCE: OnPage = ['0', '1.44', '0.2006012106'];
const LATE: OnPage = ['0', '1.44', '0.1646920797'];
const PRICE_OWED: OnPage = ['14.4', '1.44', '0.2'];
const IN_PARTS: OnPage = ['0', '1.44', '0.1823817886'];
const SOON_AFTER: OnPage = ['0', '1.44', '0.1900386389'];
const HELD_BACK: OnPage = ['1.4', '1.44', '0.2005426279'];
const RELEASED: OnPage = ['0', '1.45', '0.1980311552'];
const AT_A_LOSS: OnPage = ['0', '0.6', '-0.2259466619'];
const WRITTEN_OFF: OnPage = ['0', '0', 'insufficient_flows'];
const OPEN: OnPage = ['0', null, 'payments_missing'];
const BY_TOTALS: OnPage = ['0', '1.44', 'undated_flows'];
const ON_THE_LAST_DAY: OnPage = ['0', '1.44', '0.1970470734'];
/** (1 + 15.4) / 12 */
const FUND_PAID: OnPage = ['0', '1.3666666667', '0.1948343184'];

const SALES: readonly Sale[] = [
  {
    name: 'paid at once',
    flows: [BOUGHT, received(SOLD_ON, '14.4')],
    quarters: [
      JUNE,
      [AT_ONCE, ['14', '0', '14.4', '0.4', '0']],
      again(AT_ONCE),
      again(AT_ONCE),
      again(AT_ONCE),
      again(AT_ONCE),
    ],
    wholeGain: '4.4',
  },
  {
    name: 'paid late, 145 days after it, and valued by nobody',
    flows: [BOUGHT, received('2024-02-20', '14.4')],
    quarters: [
      JUNE,
      STANDS,
      STANDS,
      [LATE, ['14', '0', '14.4', '0.4', '0']],
      again(LATE),
      again(LATE),
    ],
    wholeGain: '4.4',
    // The money is not on record in February.
    stopped: { '2023-12-31': NOT_KNOWN },
  },
  {
    name: 'paid in two parts, the first of them small, and valued by nobody',
    flows: [BOUGHT, received(SOLD_ON, '2'), received('2023-11-10', '12.4')],
    quarters: [
      JUNE,
      [
        ['12', '1.4', '0.2122714995'],
        ['14', '0', '2', '0', '12'],
      ],
      [SOON_AFTER, ['12', '0', '12.4', '0.4', '0']],
      again(SOON_AFTER),
      again(SOON_AFTER),
      again(SOON_AFTER),
    ],
    wholeGain: '4.4',
  },
  {
    name: 'paid in two parts, with what was owed valued in between',
    flows: [BOUGHT, received('2023-10-16', '7.2'), received('2024-01-22', '7.2')],
    values: [valued('2023-09-30', '14.4'), valued('2023-12-31', '7.2')],
    quarters: [
      JUNE,
      [PRICE_OWED, ['14', '0', '0', '0.4', '14.4']],
      [
        ['7.2', '1.44', '0.1851110307'],
        ['14.4', '0', '7.2', '0', '7.2'],
      ],
      [IN_PARTS, ['7.2', '0', '7.2', '0', '0']],
      again(IN_PARTS),
      again(IN_PARTS),
    ],
    wholeGain: '4.4',
  },
  {
    name: 'with a part held back, valued once and released for a little more',
    flows: [BOUGHT, received(SOLD_ON, '13'), received('2024-05-15', '1.5')],
    values: [valued('2023-09-30', '1.4')],
    quarters: [
      JUNE,
      [HELD_BACK, ['14', '0', '13', '0.4', '1.4']],
      [HELD_BACK, ['1.4', '0', '0', '0', '1.4']],
      [HELD_BACK, ['1.4', '0', '0', '0', '1.4']],
      [RELEASED, ['1.4', '0', '1.5', '0.1', '0']],
      again(RELEASED),
    ],
    wholeGain: '4.5',
  },
  {
    name: 'at a loss',
    flows: [BOUGHT, received(SOLD_ON, '6')],
    quarters: [
      JUNE,
      [AT_A_LOSS, ['14', '0', '6', '-8', '0']],
      again(AT_A_LOSS),
      again(AT_A_LOSS),
      again(AT_A_LOSS),
      again(AT_A_LOSS),
    ],
    wholeGain: '-4',
  },
  {
    name: 'a write-off: a value of zero, and nothing came',
    values: [valued('2023-09-30', '0')],
    quarters: [
      JUNE,
      [WRITTEN_OFF, ['14', '0', '0', '-14', '0']],
      again(WRITTEN_OFF),
      again(WRITTEN_OFF),
      again(WRITTEN_OFF),
      again(WRITTEN_OFF),
    ],
    wholeGain: '-10',
  },
  {
    name: 'never recorded',
    quarters: [
      JUNE,
      STANDS,
      [OPEN, ['14', '0', null, null, '0']],
      again(OPEN),
      again(OPEN),
      again(OPEN),
    ],
    wholeGain: null,
    stopped: {
      '2023-12-31': NOT_KNOWN,
      '2024-03-31': NOTHING_TO_START_FROM,
      '2024-06-30': NOTHING_TO_START_FROM,
      '2024-09-30': NOTHING_TO_START_FROM,
    },
  },
  {
    name: 'known only as totals',
    flows: [],
    statements: [...VALUES_HELD.map((v) => states(v.periodEnd, '0')), states('2023-09-30', '14.4')],
    quarters: [
      [['14', '1.4', 'undated_flows'], JUNE[1]],
      [BY_TOTALS, ['14', '0', '14.4', '0.4', '0']],
      again(BY_TOTALS),
      again(BY_TOTALS),
      again(BY_TOTALS),
      again(BY_TOTALS),
    ],
    wholeGain: '4.4',
  },
  {
    name: 'on the last day of a quarter',
    exitDate: '2023-09-30',
    flows: [BOUGHT, received('2023-10-10', '14.4')],
    values: [valued('2023-09-30', '14.4')],
    quarters: [
      JUNE,
      [PRICE_OWED, ['14', '0', '0', '0.4', '14.4']],
      [ON_THE_LAST_DAY, ['14.4', '0', '14.4', '0', '0']],
      again(ON_THE_LAST_DAY),
      again(ON_THE_LAST_DAY),
      again(ON_THE_LAST_DAY),
    ],
    wholeGain: '4.4',
  },
  {
    name: 'an interest in a fund, called and paid out in the quarter it was sold in',
    flows: [
      BOUGHT,
      paid('2023-07-20', '2'),
      received('2023-08-15', '1', 'recallable'),
      received('2023-10-10', '15.4'),
    ],
    values: [valued('2023-09-30', '15.4')],
    quarters: [
      JUNE,
      [
        ['15.4', '1.3666666667', '0.1979351795'],
        ['14', '2', '1', '0.4', '15.4'],
      ],
      [FUND_PAID, ['15.4', '0', '15.4', '0', '0']],
      again(FUND_PAID),
      again(FUND_PAID),
      again(FUND_PAID),
    ],
    wholeGain: '4.4',
  },
];

const recordOf = (sale: Sale) => ({
  exitDate: sale.exitDate ?? SOLD_ON,
  flows: sale.flows ?? [BOUGHT],
  marks: [...VALUES_HELD, ...(sale.values ?? [])],
  statements: sale.statements ?? [],
});
const onDay = (sale: Sale, asOf: string) => positionOnDate({ ...recordOf(sale), asOf });

const packageOf = (
  sales: readonly Sale[],
  periodEnd: string,
  asOf: string,
  released: SnapshotSource['released'] = [],
) => {
  const read = (label: 'preliminary' | 'final') =>
    buildPackageSnapshot(
      snapshotRequestOf({
        clientRef: 'CLIENT-1',
        clientName: 'Client One',
        periodEnd,
        asOf,
        label,
        basis: 'gross',
        commitments: [{ vehicleRef: 'VEH-1', ownershipPct: null }],
        positions: sales.map((sale) => {
          const { flows, marks, ...rest } = recordOf(sale);
          return {
            ...rest,
            ref: sale.name,
            vehicleRef: 'VEH-1',
            companyName: 'Tidewater Glass',
            vehicleName: 'Harbor Fund I',
            sponsorName: 'Longshore Partners',
            entryDate: BOUGHT.date,
            entryDateKnown: true,
            valuations: marks,
            flows: flows.map((f) => ({
              date: f.date,
              flowType: `flow_type.${f.kind}`,
              amount: String(f.amount),
            })),
          };
        }),
        released,
        explanations: {},
        moversCount: 3,
        toleranceDays: 7,
      }),
    );
  // A value carried from an earlier quarter is never final (QA-LBL-01).
  const snapshot = read('final');
  return snapshot.footnotes.length === 0 ? snapshot : read('preliminary');
};
const byHand = (l: QaLine): (string | null)[] => [
  l.beginNav,
  l.contributions,
  l.distributions,
  l.gainLoss,
  l.endNav,
];
const failedRules = (snapshot: ReturnType<typeof packageOf>): string[] =>
  runReportQa(snapshot, { toleranceUsd: '0', moversCount: 3 })
    .filter((f) => !f.passed)
    .map((f) => f.rule);

const sum = (amounts: readonly (string | null)[]): string | null =>
  amounts.includes(null) ? null : amounts.reduce((s, a) => s.plus(a ?? ZERO), ZERO).toString();

describe.each(SALES.map((sale) => [sale.name, sale] as const))('a sale %s', (_, sale) => {
  const shown = QUARTER_ENDS.slice(-sale.quarters.length);

  it('is worth on every quarter end what is owed for it, and earned what it brought', () => {
    sale.quarters.forEach(([[value, moic, irr]], i) => {
      const day = shown[i]!;
      const page = pooledFigures(pooledOnDate([onDay(sale, day)]));
      expect(page.nav, day).toBe(value);
      expect(
        page.grossMoic === null ? null : D(page.grossMoic).toDecimalPlaces(10).toString(),
      ).toBe(moic);
      const rate = page.grossIrr === null ? null : D(page.grossIrr).toDecimalPlaces(10).toString();
      expect(rate ?? page.irrFlag, day).toBe(irr);
    });
  });

  it('has a line for as long as something is owed or moves, and the lines give the whole gain', () => {
    const packages = QUARTER_ENDS.map((day) => packageOf([sale], day, EVERYTHING_ON_RECORD));
    sale.quarters.forEach(([, line], i) => {
      const { lines } = packages[QUARTER_ENDS.indexOf(shown[i]!)]!;
      expect(lines.map(byHand), shown[i]).toEqual(line === null ? [] : [line]);
    });
    const lines = packages.flatMap((p) => p.lines);
    const totals = onDay(sale, EVERYTHING_ON_RECORD).totals;
    expect(sum(lines.map((l) => l.contributions))).toBe(totals.contributions?.toString());
    expect(sum(lines.map((l) => l.distributions))).toBe(totals.distributions?.toString() ?? null);
    expect(sum(lines.map((l) => l.gainLoss))).toBe(sale.wholeGain);
  });

  it('gives the same lines when each package is made in its time, or none goes out', () => {
    let released: SnapshotSource['released'] = [];
    for (const day of QUARTER_ENDS) {
      const due = packageOf([sale], day, addDays(day, DUE_DAYS), released);
      const stopped = sale.stopped?.[day] ?? [];
      expect(failedRules(due), day).toEqual(stopped);
      if (stopped.length > 0) continue;
      const later = packageOf([sale], day, EVERYTHING_ON_RECORD);
      expect(due.lines.map(byHand), day).toEqual(later.lines.map(byHand));
      released = [{ periodEnd: day, version: 1, lines: due.lines }];
    }
  });
});

describe('all of these sales together', () => {
  it('make a vehicle that is worth the sum of them, on its page and in the package', () => {
    for (const day of QUARTER_ENDS) {
      const each = SALES.map((sale) => onDay(sale, day));
      const { nav } = pooledFigures(pooledOnDate(each));
      expect(nav, day).toBe(sum(each.map((p) => p.nav?.toString() ?? null)));
      const { lines } = packageOf(SALES, day, EVERYTHING_ON_RECORD);
      expect(sum(lines.map((l) => l.endNav)), day).toBe(nav);
    }
  });

  it('leave what a fund may still call as its calls and its recallable payments make it', () => {
    const { exitDate, flows, marks, statements } = recordOf(SALES.at(-1)!);
    const account = (asOf: string) => {
      const { paidIn, distributed, unfunded, nav } = commitmentAccount({
        commitment: '25',
        asOf,
        exitDate,
        marks,
        flows: flows.map((f) => ({ ...f, character: null })),
        statements,
      });
      return [paidIn, distributed, unfunded, nav];
    };
    expect(account('2023-06-30')).toEqual(['10', '0', '15', '14']);
    // 25 - 12 + 1
    expect(account('2023-09-30')).toEqual(['12', '1', '14', '15.4']);
    expect(account('2023-12-31')).toEqual(['12', '16.4', '14', '0']);
  });
});
