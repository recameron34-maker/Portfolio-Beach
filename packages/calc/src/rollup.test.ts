import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  D,
  NOT_CALCULABLE_BAND,
  VALUE_CREATION_REASONS,
  ZERO,
  bandKeyOf,
  entryCohortBands,
  moic,
  pooledReturns,
  toDecimalString,
  turnBands,
  valueCreationRollup,
  xirr,
} from './index.js';
import type { CohortBand, Decimal, RollupPosition, ValueCreationReason } from './index.js';

/**
 * Property and unit tests for the roll-up of the value creation views (docs/08 section 8): the
 * portfolio sums, the cohorts with their pooled metrics and the invested-weighted EBITDA growth,
 * over position rows as they travel. Golden fixture 23 pins the worked example; these pin what
 * holds for any set of rows, which is what makes a filtered view exact.
 */

const BANDS = {
  byEntryMultiple: entryCohortBands(['8', '10', '12']),
  byEntryLeverage: entryCohortBands(['4', '6']),
};
const keysOf = (bands: readonly CohortBand[]): string[] => bands.map((b) => b.key);

const cents = (min: number, max: number): fc.Arbitrary<Decimal> =>
  fc.integer({ min: min * 100, max: max * 100 }).map((c) => D(String(c)).div(100));
/** A part of a gain as it travels: up to ten places. */
const part = fc
  .tuple(fc.integer({ min: -90_000_000, max: 90_000_000 }), fc.integer({ min: 0, max: 9999 }))
  .map(([whole, frac]) => D(String(whole)).plus(D(String(frac)).div('1e10')));
const day = (from: number, to: number): fc.Arbitrary<string> =>
  fc
    .integer({ min: from, max: to })
    .map((n) => new Date(Date.UTC(2015, 0, 1) + n * 86_400_000).toISOString().slice(0, 10));

const s = (d: Decimal): string => toDecimalString(d)!;

/** One position row as the response carries it, with flows that agree with its own totals. */
const position: fc.Arbitrary<RollupPosition> = fc
  .record({
    invested: cents(1, 60_000_000),
    distributed: fc.option(cents(1, 80_000_000), { nil: null }),
    fee: fc.option(cents(1, 50_000), { nil: null }),
    mark: fc.option(cents(0, 90_000_000), { nil: null, freq: 9 }),
    held: fc.boolean(),
    parts: fc.option(fc.tuple(part, part, part), { nil: null, freq: 4 }),
    withRevenue: fc.boolean(),
    revenue: part,
    reason: fc.constantFrom<ValueCreationReason>(
      ...VALUE_CREATION_REASONS.filter((r) => r !== 'no_gain'),
    ),
    growth: fc.option(
      fc.integer({ min: -9000, max: 30_000 }).map((bp) => D(String(bp)).div(10_000)),
      { nil: null, freq: 5 },
    ),
    contributed: day(0, 2000),
    received: day(2001, 3800),
    /** The date a held position's last mark is counted from: before or after what was received. */
    markedOn: day(2001, 3800),
    multipleBand: fc.constantFrom(...keysOf(BANDS.byEntryMultiple)),
    leverageBand: fc.constantFrom(...keysOf(BANDS.byEntryLeverage)),
  })
  .map((r): RollupPosition => {
    // A position sold and paid for holds nothing; any other has its mark less what came back since,
    // never below zero, or no mark yet. A mark the cash used up is no value for the IRR to end in.
    const distributions = r.distributed ?? ZERO;
    const since = r.received > r.markedOn ? distributions : ZERO;
    const left = r.mark === null ? null : r.mark.minus(since);
    const usedUp = left?.lt(0) ?? false;
    const nav = r.held && !usedUp ? left : ZERO;
    const reported =
      r.held && r.mark !== null
        ? {
            amount: s(r.mark),
            date: r.markedOn,
            countedFrom: r.markedOn,
            paidInSince: '0',
            receivedSince: s(since),
            usedUp,
          }
        : null;
    const gain = nav === null ? null : distributions.plus(nav).minus(r.invested);
    const split = gain === null ? null : r.parts;
    const flows = [{ date: r.contributed, amount: s(r.invested.neg()) }];
    if (r.fee !== null) flows.push({ date: r.contributed, amount: s(r.fee.neg()) });
    if (r.distributed !== null) flows.push({ date: r.received, amount: s(r.distributed) });
    return {
      payments: 'dated',
      invested: s(r.invested),
      nav: nav === null ? null : s(nav),
      reported,
      distributions: s(distributions),
      gain: gain === null ? null : s(gain),
      gainByDriver:
        split === null || gain === null
          ? null
          : {
              ebitdaGrowth: s(split[0]),
              multipleExpansion: s(split[1]),
              debtPaydown: s(split[2]),
              other: s(gain.minus(split[0]).minus(split[1]).minus(split[2])),
              revenueGrowth: r.withRevenue ? s(r.revenue) : null,
              marginChange: r.withRevenue ? s(split[0].minus(r.revenue)) : null,
            },
      gainNotCalculable: gain === null ? 'no_gain' : split === null ? r.reason : null,
      growth: { ebitdaGrowth: r.growth === null ? null : s(r.growth) },
      flows,
      entryMultipleBand: r.multipleBand,
      entryLeverageBand: r.leverageBand,
    };
  });

const positions = fc.array(position, { minLength: 0, maxLength: 9 });
const num = (v: string | null): Decimal => (v === null ? ZERO : D(v));
const sum = (
  rows: readonly RollupPosition[],
  pick: (p: RollupPosition) => string | null,
): Decimal => rows.reduce((acc, p) => acc.plus(num(pick(p))), ZERO);

describe('valueCreationRollup: the portfolio (docs/08 section 8)', () => {
  it('sums the parts over the positions that are split, and the parts are the gain exactly', () => {
    fc.assert(
      fc.property(positions, (rows) => {
        const { portfolio } = valueCreationRollup(rows, BANDS);
        const included = rows.filter((p) => p.gainByDriver !== null);
        expect(portfolio.positions).toBe(included.length);
        if (included.length === 0) {
          expect(portfolio.gain).toBeNull();
          expect(portfolio.gainByDriver).toBeNull();
          expect(portfolio.invested).toBeNull();
          expect(portfolio.totalValue).toBeNull();
          return;
        }
        const g = portfolio.gainByDriver!;
        // No tolerance anywhere: the strings carry every place that was summed.
        expect(portfolio.gain).toBe(s(sum(included, (p) => p.gain)));
        expect(g.ebitdaGrowth).toBe(s(sum(included, (p) => p.gainByDriver!.ebitdaGrowth)));
        expect(g.other).toBe(s(sum(included, (p) => p.gainByDriver!.other)));
        expect(
          D(g.ebitdaGrowth)
            .plus(g.multipleExpansion)
            .plus(g.debtPaydown)
            .plus(g.other)
            .eq(portfolio.gain!),
        ).toBe(true);
        expect(D(portfolio.invested!).plus(portfolio.gain!).eq(portfolio.totalValue!)).toBe(true);
        expect(D(portfolio.nav!).plus(portfolio.distributions!).eq(portfolio.totalValue!)).toBe(
          true,
        );
        // Revenue and margin are a total only when every summed position carries them.
        const every = included.every((p) => p.gainByDriver!.revenueGrowth !== null);
        expect(g.revenueGrowth === null).toBe(!every);
        expect(g.marginChange === null).toBe(!every);
        if (every) expect(D(g.revenueGrowth!).plus(g.marginChange!).eq(g.ebitdaGrowth)).toBe(true);
      }),
      { numRuns: 50 },
    );
  });

  it('counts every position once: split, or not split with its reason, in the listed order', () => {
    fc.assert(
      fc.property(positions, (rows) => {
        const { portfolio } = valueCreationRollup(rows, BANDS);
        const counted = portfolio.notCalculable.reduce((n, r) => n + r.count, 0);
        expect(portfolio.positions + counted).toBe(rows.length);
        for (const { reason, count } of portfolio.notCalculable)
          expect(count).toBe(rows.filter((p) => p.gainNotCalculable === reason).length);
        const order = portfolio.notCalculable.map((r) => VALUE_CREATION_REASONS.indexOf(r.reason));
        expect(order).toEqual([...order].sort((a, b) => a - b));
        expect(portfolio.notCalculable.every((r) => r.count > 0)).toBe(true);
      }),
      { numRuns: 50 },
    );
  });

  it('sums what the exchange rate did over the rows that have it, a fifth part of the gain', () => {
    fc.assert(
      fc.property(positions, fc.array(part, { minLength: 9, maxLength: 9 }), (rows, moved) => {
        // Every other split row is of another currency: a part of its other is the exchange rate's.
        const mixed = rows.map((p, i): RollupPosition => {
          if (p.gainByDriver === null || i % 2 === 1) return p;
          const other = D(p.gainByDriver.other).minus(moved[i]!);
          return {
            ...p,
            gainByDriver: { ...p.gainByDriver, other: s(other), exchangeRate: s(moved[i]!) },
          };
        });
        const { gainByDriver, gain } = valueCreationRollup(mixed, BANDS).portfolio;
        const of = mixed.filter((p) => p.gainByDriver?.exchangeRate !== undefined);
        // Left out, not zero, where every position is in the currency of the rows.
        if (of.length === 0) {
          expect(gainByDriver ?? {}).not.toHaveProperty('exchangeRate');
          return;
        }
        const g = gainByDriver!;
        expect(g.exchangeRate).toBe(s(sum(of, (p) => p.gainByDriver!.exchangeRate!)));
        expect(
          D(g.ebitdaGrowth)
            .plus(g.multipleExpansion)
            .plus(g.debtPaydown)
            .plus(g.other)
            .plus(g.exchangeRate!)
            .eq(gain!),
        ).toBe(true);
      }),
      { numRuns: 100 },
    );
  });

  it('adds up over any split of the rows, which is what makes a filtered view exact', () => {
    fc.assert(
      fc.property(
        positions,
        fc.array(fc.boolean(), { minLength: 9, maxLength: 9 }),
        (rows, side) => {
          const whole = valueCreationRollup(rows, BANDS).portfolio;
          const a = valueCreationRollup(
            rows.filter((_p, i) => side[i]),
            BANDS,
          ).portfolio;
          const b = valueCreationRollup(
            rows.filter((_p, i) => !side[i]),
            BANDS,
          ).portfolio;
          expect(whole.positions).toBe(a.positions + b.positions);
          for (const key of ['invested', 'nav', 'distributions', 'totalValue', 'gain'] as const)
            expect(num(whole[key]).eq(num(a[key]).plus(num(b[key]))), key).toBe(true);
          for (const key of ['ebitdaGrowth', 'multipleExpansion', 'debtPaydown', 'other'] as const)
            expect(
              num(whole.gainByDriver?.[key] ?? null).eq(
                num(a.gainByDriver?.[key] ?? null).plus(num(b.gainByDriver?.[key] ?? null)),
              ),
              key,
            ).toBe(true);
        },
      ),
      { numRuns: 50 },
    );
  });
});

describe('valueCreationRollup: the cohorts (docs/08 section 8)', () => {
  it('puts every position in exactly one cohort of each entry metric, and lists every band', () => {
    fc.assert(
      fc.property(positions, (rows) => {
        const { cohorts } = valueCreationRollup(rows, BANDS);
        for (const [list, bands, keyOf] of [
          [
            cohorts.byEntryMultiple,
            BANDS.byEntryMultiple,
            (p: RollupPosition) => p.entryMultipleBand,
          ],
          [
            cohorts.byEntryLeverage,
            BANDS.byEntryLeverage,
            (p: RollupPosition) => p.entryLeverageBand,
          ],
        ] as const) {
          expect(list.map((c) => [c.key, c.label, c.lower, c.upper])).toEqual(
            bands.map((b) => [b.key, b.label, b.lower, b.upper]),
          );
          expect(list.reduce((n, c) => n + c.count, 0)).toBe(rows.length);
          for (const cohort of list) {
            const members = rows.filter((p) => keyOf(p) === cohort.key);
            expect(cohort.count).toBe(members.length);
            if (members.length === 0) {
              expect(cohort.invested).toBeNull();
              expect(cohort.grossMoic).toBeNull();
              expect(cohort.irrFlag).toBe('insufficient_flows');
              continue;
            }
            expect(cohort.invested).toBe(s(sum(members, (p) => p.invested)));
            expect(cohort.distributions).toBe(s(sum(members, (p) => p.distributions)));
            // One position without a value leaves the cohort's NAV, MOIC and IRR unknown.
            const unmarked = members.some((p) => p.nav === null);
            expect(cohort.nav === null).toBe(unmarked);
            expect(cohort.grossMoic === null).toBe(unmarked);
            if (unmarked) {
              expect(cohort.grossIrr).toBeNull();
              expect(cohort.irrFlag).toBe('no_valuation');
            } else {
              expect(cohort.nav).toBe(s(sum(members, (p) => p.nav)));
              expect(cohort.grossMoic).toBe(
                toDecimalString(moic(cohort.distributions!, cohort.nav!, cohort.invested!)),
              );
            }
            const weighted = members.filter((p) => p.growth.ebitdaGrowth !== null);
            expect(cohort.ebitdaGrowthPositions).toBe(weighted.length);
            expect(cohort.ebitdaGrowth === null).toBe(weighted.length === 0);
          }
        }
      }),
      { numRuns: 50 },
    );
  });

  it('pools the IRR over the flows of each row up to its last mark, ending in that mark on its own date', () => {
    fc.assert(
      fc.property(fc.array(position, { minLength: 1, maxLength: 4 }), (rows) => {
        fc.pre(rows.every((p) => p.nav !== null));
        const same = rows.map((p) => ({ ...p, entryMultipleBand: 'band_1' }));
        const cohort = valueCreationRollup(same, BANDS).cohorts.byEntryMultiple[1]!;
        const flows = same.flatMap((p) =>
          p.reported === null || p.reported.usedUp
            ? [...p.flows]
            : [
                ...p.flows.filter((f) => f.date <= p.reported!.countedFrom),
                { date: p.reported.countedFrom, amount: p.reported.amount },
              ],
        );
        const irr = xirr(flows);
        expect(cohort.grossIrr).toBe(toDecimalString(irr.value));
        if (irr.value === null) expect(cohort.irrFlag).toBe(irr.reason);
        else expect(cohort.irrFlag).toBe(irr.shortPeriod ? 'short_period' : null);
      }),
      { numRuns: 60 },
    );
  });

  it('weights EBITDA growth by invested capital over the positions that have both', () => {
    const row = (invested: string, growth: string | null, band: string): RollupPosition => ({
      payments: 'dated',
      invested,
      nav: '0',
      reported: null,
      distributions: '0',
      gain: null,
      gainByDriver: null,
      gainNotCalculable: 'no_current_quarter',
      growth: { ebitdaGrowth: growth },
      flows: [{ date: '2020-01-31', amount: `-${invested}` }],
      entryMultipleBand: band,
      entryLeverageBand: NOT_CALCULABLE_BAND,
    });
    const { cohorts } = valueCreationRollup(
      [row('10', '0.25', 'band_0'), row('30', '-0.05', 'band_0'), row('60', null, 'band_0')],
      BANDS,
    );
    // (10 x 0.25 + 30 x -0.05) / 40 = 0.025; the position with no growth is not weighed in.
    expect(cohorts.byEntryMultiple[0]!.ebitdaGrowth).toBe('0.025');
    expect(cohorts.byEntryMultiple[0]!.ebitdaGrowthPositions).toBe(2);
    expect(cohorts.byEntryMultiple[0]!.count).toBe(3);
    expect(cohorts.byEntryLeverage[cohorts.byEntryLeverage.length - 1]!.count).toBe(3);
  });
});

describe('entryCohortBands and bandKeyOf (docs/08 section 8)', () => {
  it('lists the bands of the edges, lowest first, then the cohort with no entry figure', () => {
    expect(entryCohortBands(['8', '10.5'])).toEqual([
      { key: 'band_0', label: 'Under 8.0x', lower: null, upper: '8' },
      { key: 'band_1', label: '8.0x to 10.5x', lower: '8', upper: '10.5' },
      { key: 'band_2', label: '10.5x and over', lower: '10.5', upper: null },
      { key: NOT_CALCULABLE_BAND, label: 'Not calculable', lower: null, upper: null },
    ]);
    expect(entryCohortBands(['8', '10.5']).length).toBe(turnBands(['8', '10.5']).length + 1);
  });

  it('keys a figure by its band, and a missing figure by the cohort that says so', () => {
    expect(bandKeyOf('7.99', ['8', '10'])).toBe('band_0');
    expect(bandKeyOf('8', ['8', '10'])).toBe('band_1');
    expect(bandKeyOf(D('25'), ['8', '10'])).toBe('band_2');
    expect(bandKeyOf(null, ['8', '10'])).toBe(NOT_CALCULABLE_BAND);
  });
});

describe('pooledReturns (docs/08 sections 2 and 3)', () => {
  const flows = [
    { date: '2021-06-30', amount: '-2000000' },
    { date: '2023-06-30', amount: '200000' },
  ];
  const pool = {
    count: 2,
    contributions: '2000000',
    distributions: '200000',
    flows,
    payments: 'dated' as const,
  };

  it('pools the multiples over the sums and the IRR over the flows it is handed, their value among them', () => {
    const ended = [...flows, { date: '2023-06-30', amount: '2220000' }];
    const r = pooledReturns({ ...pool, nav: '2220000', flows: ended });
    expect(r.grossMoic?.toString()).toBe('1.21');
    expect(r.dpi?.toString()).toBe('0.1');
    expect(r.rvpi?.toString()).toBe('1.11');
    expect(r.tvpi?.toString()).toBe('1.21');
    // (1 + r)^2 = 2,420,000 / 2,000,000 over 730 days.
    expect(toDecimalString(r.grossIrr)).toBe('0.1');
    expect(r.irrFlag).toBeNull();
  });

  it('has no NAV, MOIC or IRR while the NAV is not calculable, and no figure for an empty pool', () => {
    const unmarked = pooledReturns({ ...pool, nav: null });
    expect(unmarked.invested?.toString()).toBe('2000000');
    expect(unmarked.dpi?.toString()).toBe('0.1');
    expect([unmarked.nav, unmarked.rvpi, unmarked.tvpi, unmarked.grossMoic]).toEqual([
      null,
      null,
      null,
      null,
    ]);
    expect(unmarked.grossIrr).toBeNull();
    expect(unmarked.irrFlag).toBe('no_valuation');
    expect(
      pooledReturns({
        count: 0,
        contributions: '0',
        distributions: '0',
        nav: '0',
        flows: [],
        payments: 'dated',
      }),
    ).toEqual({
      count: 0,
      invested: null,
      distributions: null,
      nav: null,
      dpi: null,
      rvpi: null,
      tvpi: null,
      grossMoic: null,
      grossIrr: null,
      irrFlag: 'insufficient_flows',
    });
  });

  it('adds no flow of its own, flags a short period and names why an IRR is missing', () => {
    const realized = pooledReturns({
      count: 1,
      contributions: '500000',
      distributions: '720000',
      nav: '0',
      flows: [
        { date: '2020-06-30', amount: '-500000' },
        { date: '2022-06-30', amount: '720000' },
      ],
      payments: 'dated',
    });
    expect(toDecimalString(realized.grossIrr)).toBe('0.2');
    const short = pooledReturns({
      count: 1,
      contributions: '100',
      distributions: '0',
      nav: '110',
      flows: [
        { date: '2025-01-01', amount: '-100' },
        { date: '2025-06-30', amount: '110' },
      ],
      payments: 'dated',
    });
    expect(short.grossIrr).not.toBeNull();
    expect(short.irrFlag).toBe('short_period');
    const nothingPaid = pooledReturns({
      count: 1,
      contributions: '0',
      distributions: '0',
      nav: '50',
      flows: [{ date: '2025-06-30', amount: '50' }],
      payments: 'dated',
    });
    expect(nothingPaid.invested).toBeNull();
    expect(nothingPaid.distributions).toBeNull();
    expect(nothingPaid.grossMoic).toBeNull();
    expect(nothingPaid.irrFlag).toBe('insufficient_flows');
  });

  it('keeps the sums that are known, and no IRR, while a payment is missing or has no date', () => {
    const ended = [...flows, { date: '2023-06-30', amount: '2220000' }];
    const whole = { ...pool, nav: '2220000', flows: ended };
    const undated = pooledReturns({ ...whole, payments: 'stated' });
    expect(undated.grossMoic?.toString()).toBe('1.21');
    expect([undated.grossIrr, undated.irrFlag]).toEqual([null, 'undated_flows']);
    const unknown = pooledReturns({ ...whole, distributions: null, payments: 'stated' });
    expect(unknown.invested?.toString()).toBe('2000000');
    expect(unknown.rvpi?.toString()).toBe('1.11');
    expect([unknown.distributions, unknown.dpi, unknown.tvpi, unknown.grossMoic]).toEqual([
      null,
      null,
      null,
      null,
    ]);
    const missing = pooledReturns({
      ...whole,
      contributions: null,
      distributions: null,
      payments: 'missing',
    });
    expect(missing.nav?.toString()).toBe('2220000');
    expect([missing.invested, missing.rvpi, missing.grossMoic]).toEqual([null, null, null]);
    expect([missing.grossIrr, missing.irrFlag]).toEqual([null, 'payments_missing']);
    // A missing value comes first: it is what a person has to give before anything else.
    expect(pooledReturns({ ...whole, nav: null, payments: 'missing' }).irrFlag).toBe(
      'no_valuation',
    );
  });
});

describe('valueCreationRollup over totals stated without their dates (docs/08 section 18)', () => {
  const row = (rest: Partial<RollupPosition>): RollupPosition => ({
    payments: 'dated',
    invested: '100',
    nav: '120',
    reported: {
      amount: '120',
      date: '2023-06-30',
      countedFrom: '2023-06-30',
      paidInSince: '0',
      receivedSince: '0',
      usedUp: false,
    },
    distributions: '10',
    gain: '30',
    gainByDriver: null,
    gainNotCalculable: 'no_current_quarter',
    growth: { ebitdaGrowth: null },
    flows: [
      { date: '2021-06-30', amount: '-100' },
      { date: '2023-06-30', amount: '10' },
    ],
    entryMultipleBand: 'band_0',
    entryLeverageBand: NOT_CALCULABLE_BAND,
    ...rest,
  });
  const cohortOf = (...rows: RollupPosition[]) =>
    valueCreationRollup(rows, BANDS).cohorts.byEntryMultiple[0]!;

  it('takes what a row states, not what little of it is on record', () => {
    const stated = row({
      payments: 'stated',
      invested: '200',
      distributions: '50',
      flows: [{ date: '2023-08-15', amount: '5' }],
    });
    expect(cohortOf(row({}), stated)).toMatchObject({
      count: 2,
      invested: '300',
      distributions: '60',
      nav: '240',
      grossMoic: '1',
      grossIrr: null,
      irrFlag: 'undated_flows',
    });
  });

  it('has no total over a row whose payments are missing or whose distributions nobody states', () => {
    const missing = row({ payments: 'missing', invested: null, distributions: null, flows: [] });
    expect(cohortOf(row({}), missing)).toMatchObject({
      invested: null,
      distributions: null,
      nav: '240',
      grossMoic: null,
      irrFlag: 'payments_missing',
    });
    expect(cohortOf(row({}), row({ payments: 'stated', distributions: null }))).toMatchObject({
      invested: '200',
      distributions: null,
      rvpi: '1.2',
      grossMoic: null,
      irrFlag: 'undated_flows',
    });
  });

  it('knows what a sold row paid in while the money of its sale is missing, and counts what is still owed', () => {
    const unpaid = row({ payments: 'missing', nav: '0', reported: null, distributions: null });
    expect(cohortOf(row({}), unpaid)).toMatchObject({
      invested: '200',
      distributions: null,
      nav: '120',
      rvpi: '0.6',
      grossMoic: null,
      irrFlag: 'payments_missing',
    });
    // Sold with 40 left in escrow: a value like any other, whoever holds the company now.
    expect(cohortOf(row({}), row({ nav: '40', distributions: '90' }))).toMatchObject({
      nav: '160',
      distributions: '20',
      grossMoic: '0.9',
    });
    // No value yet for one that was sold: the cohort has none either.
    expect(cohortOf(row({}), row({ nav: null, reported: null }))).toMatchObject({
      nav: null,
      irrFlag: 'no_valuation',
    });
  });
});
