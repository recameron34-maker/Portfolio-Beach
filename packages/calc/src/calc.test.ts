import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  CalcError,
  D,
  DISTRIBUTION_CHARACTERS,
  accountChecks,
  addDays,
  addMonths,
  capitalizePik,
  commitmentAccount,
  compareIso,
  daysBetween,
  distributionParts,
  dpi,
  entrySnapshot,
  flowKindOf,
  fromDayNumber,
  holdingPeriodYears,
  incomeYield,
  indexLevelAt,
  ISO_DATE,
  isCalendarDate,
  isQuarterEnd,
  latestQuarterEndOnOrBefore,
  moic,
  multipleDelta,
  growthSinceEntry,
  netValueChange,
  npv,
  paidIn,
  parseIso,
  priorReportTieOut,
  qtdGainLoss,
  quarterOf,
  reportedBesideOurs,
  reportedChange,
  rvpi,
  statementTieTolerance,
  summarizeFlows,
  takahashiAlexander,
  toDayNumber,
  toDecimalString,
  toDollars,
  trimFractionZeros,
  toSignedFlows,
  tvpi,
  unfunded,
  unitSanityFlag,
  valueChange,
  xirr,
  yearOf,
  yieldToMaturity,
  yoyGrowth,
} from './index.js';
import { travels, wide } from './decimal.js';
import type {
  CashFlow,
  DistributionCharacter,
  DistributionPart,
  FlowKind,
  FundFlow,
  FundMark,
  TypedCashFlow,
} from './index.js';

/** Unit and property tests for behavior the golden fixtures do not pin down. */

describe('decimal input discipline', () => {
  it('rejects JS numbers for money', () => {
    expect(() => D(1 as unknown as string)).toThrow(CalcError);
  });
  it('rejects non-finite values', () => {
    expect(() => D('Infinity')).toThrow(CalcError);
    expect(() => D('abc')).toThrow();
    expect(() => D(D('1').div('0'))).toThrow(CalcError);
  });
  it('hands back a decimal of its own as it is, and takes over one of another precision', () => {
    const own = D('1').div('3');
    expect(D(own)).toBe(own);
    const finer = wide('1').div('3');
    expect(finer.sd()).toBeGreaterThan(own.sd());
    // Every digit of it is kept, and what is worked out with it has the library's own again.
    expect(D(finer).eq(finer)).toBe(true);
    expect(D(finer).times('1').eq(own)).toBe(true);
  });
});

describe('dates', () => {
  it('round-trips day numbers across leap years', () => {
    fc.assert(
      fc.property(fc.integer({ min: -20000, max: 40000 }), (n) => {
        expect(toDayNumber(fromDayNumber(n))).toBe(n);
      }),
    );
  });
  it('rejects invalid dates', () => {
    expect(() => parseIso('2023-02-29')).toThrow(CalcError);
    expect(() => parseIso('2023-13-01')).toThrow(CalcError);
    expect(() => parseIso('23-01-01')).toThrow(CalcError);
  });
  it('judges calendar dates without throwing, leap days included and year 0 refused', () => {
    for (const day of ['2025-06-30', '2024-02-29', '2000-02-29', '1999-12-31', '0001-01-01'])
      expect(isCalendarDate(day), day).toBe(true);
    for (const day of [
      '2025-02-30',
      '2025-02-29',
      '1900-02-29',
      '0000-01-01',
      '2025-04-31',
      '2025-06-31',
      '2025-13-01',
      '2025-00-10',
      '2025-01-00',
      '2025-12-32',
      '2025-2-3',
      '20250630',
      '2025-06-30T00:00:00Z',
      '',
      'today',
    ])
      expect(isCalendarDate(day), day).toBe(false);
    expect(ISO_DATE.test('2025-06-30')).toBe(true);
    expect(ISO_DATE.test('2025-6-30')).toBe(false);
  });
  it('knows the four quarter ends and refuses any other day or non-day', () => {
    for (const day of ['2024-03-31', '2024-06-30', '2024-09-30', '2024-12-31', '2000-12-31'])
      expect(isQuarterEnd(day), day).toBe(true);
    for (const day of [
      '2024-06-29',
      '2024-02-29',
      '2024-07-01',
      '2024-12-30',
      '2024-06-31',
      '0000-12-31',
      'June 2024',
      'not a date',
    ])
      expect(isQuarterEnd(day), day).toBe(false);
    // Every day the arithmetic can produce is a calendar date, and a quarter end is its own floor.
    fc.assert(
      fc.property(fc.integer({ min: -20000, max: 40000 }), (n) => {
        const day = fromDayNumber(n);
        expect(isCalendarDate(day)).toBe(true);
        expect(isQuarterEnd(day)).toBe(latestQuarterEndOnOrBefore(day) === day);
      }),
    );
  });
  it('clamps month arithmetic to the end of the month', () => {
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29');
    expect(addMonths('2023-01-31', 1)).toBe('2023-02-28');
    expect(addMonths('2024-03-31', -1)).toBe('2024-02-29');
    expect(addMonths('2024-12-15', 1)).toBe('2025-01-15');
  });
  it('computes day differences, quarters and years', () => {
    expect(daysBetween('2020-01-01', '2021-01-01')).toBe(366);
    expect(addDays('2024-02-28', 2)).toBe('2024-03-01');
    expect(quarterOf('2024-05-15')).toBe(2);
    expect(yearOf('2024-05-15')).toBe(2024);
    expect(compareIso('2024-01-01', '2024-01-02')).toBeLessThan(0);
  });
});

const flowArb = (n: { min: number; max: number }): fc.Arbitrary<CashFlow[]> =>
  fc
    .array(
      fc.record({
        day: fc.integer({ min: 0, max: 3650 }),
        amount: fc.integer({ min: 1, max: 5_000_000 }),
      }),
      { minLength: n.min, maxLength: n.max },
    )
    .map((items) => {
      // First flow is always a contribution on day 0; later ones are distributions.
      const flows: CashFlow[] = [{ date: '2015-01-01', amount: '-1000000' }];
      for (const it of items)
        flows.push({ date: addDays('2015-01-01', it.day + 1), amount: String(it.amount) });
      return flows;
    });

describe('xirr properties', () => {
  it('is invariant to scaling all flows by a positive constant', () => {
    fc.assert(
      fc.property(flowArb({ min: 1, max: 4 }), fc.integer({ min: 2, max: 1000 }), (flows, k) => {
        const a = xirr(flows);
        const b = xirr(flows.map((f) => ({ date: f.date, amount: D(f.amount).times(k) })));
        if (a.value === null || b.value === null) {
          expect(a.reason).toBe(b.reason);
          return;
        }
        expect(a.value.minus(b.value).abs().lt('1e-9')).toBe(true);
      }),
      { numRuns: 60 },
    );
  });
  it('has NPV within tolerance at the solved rate', () => {
    fc.assert(
      fc.property(flowArb({ min: 1, max: 4 }), (flows) => {
        const r = xirr(flows);
        if (r.value === null) return;
        expect(npv(flows, r.value).abs().lte('1e-8')).toBe(true);
      }),
      { numRuns: 60 },
    );
  });
  it('returns insufficient_flows for fewer than two flows', () => {
    expect(xirr([]).reason).toBe('insufficient_flows');
    expect(xirr([{ date: '2020-01-01', amount: '-1' }]).reason).toBe('insufficient_flows');
  });
  it('returns no_root when flows change sign but no rate in the bracket clears NPV', () => {
    // A huge inflow before the outflow: NPV stays positive for every rate above -99.99%.
    const r = xirr([
      { date: '2020-01-01', amount: '1000000' },
      { date: '2020-01-02', amount: '-1' },
    ]);
    expect(r.value).toBeNull();
    expect(r.reason).toBe('no_root');
  });
  it('returns no_root when the only root lies above the 100x bracket', () => {
    // 1 to 1000 in 31 days annualizes to a rate far above 10,000%, outside [-0.9999, 100].
    const r = xirr([
      { date: '2020-01-01', amount: '-1' },
      { date: '2020-02-01', amount: '1000' },
    ]);
    expect(r.value).toBeNull();
    expect(r.reason).toBe('no_root');
    expect(r.shortPeriod).toBe(true);
  });
  it('finds the same rate from a guess far away from it', () => {
    // 50x in a year from a guess of 9,900%, where a Newton's step on NPV itself jumps below -99.99%.
    const flows = [
      { date: '2020-01-01', amount: '-100' },
      { date: '2021-01-01', amount: '5000' },
    ];
    const r = xirr(flows, { initialGuess: '99' });
    expect(r.value).not.toBeNull();
    expect(npv(flows, r.value!).abs().lte('1e-8')).toBe(true);
    const direct = xirr(flows);
    expect(r.value!.minus(direct.value!).abs().lt('1e-9')).toBe(true);
  });
  it('supports the 365.25 day count and a custom guess', () => {
    const flows = [
      { date: '2020-01-01', amount: '-100' },
      { date: '2024-01-01', amount: '200' },
    ];
    // 1461 days is exactly 4 years on 365.25 but 4.0027 years on 365, so the 365.25 rate is higher.
    const a = xirr(flows, { dayCountBasis: 365.25, initialGuess: '0.2' });
    const b = xirr(flows);
    expect(a.value!.gt(b.value!)).toBe(true);
    expect(a.value!.minus(D('2').pow('0.25').minus(1)).abs().lt('1e-12')).toBe(true);
  });
  it('npv of no flows is zero', () => {
    expect(npv([], D('0.1')).isZero()).toBe(true);
  });
  it('treats a zero-amount flow as neither sign', () => {
    const r = xirr([
      { date: '2020-01-01', amount: '-100' },
      { date: '2020-06-01', amount: '0' },
      { date: '2022-01-01', amount: '150' },
    ]);
    expect(r.value).not.toBeNull();
  });
});

describe('multiples', () => {
  it('TVPI equals DPI plus RVPI', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1_000_000 }),
        fc.integer({ min: 0, max: 1_000_000 }),
        fc.integer({ min: 0, max: 1_000_000 }),
        (pi, dist, nav) => {
          const t = tvpi(String(dist), String(nav), String(pi))!;
          const sum = dpi(String(dist), String(pi))!.plus(rvpi(String(nav), String(pi))!);
          expect(t.minus(sum).abs().lt('1e-25')).toBe(true);
        },
      ),
    );
  });
  it('value change rebuilds the current value from the prior one', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 900_000_000 }),
        fc.integer({ min: 0, max: 900_000_000 }),
        fc.integer({ min: 0, max: 99 }),
        (prior, current, cents) => {
          const now = `${current}.${String(cents).padStart(2, '0')}`;
          const was = String(prior);
          const change = valueChange(now, was)!;
          const rebuilt = D(was).times(change.plus(1));
          // Exact up to rounding at 34 significant digits, relative to the values involved.
          const bound = D(now).plus(was).times('1e-30');
          expect(rebuilt.minus(now).abs().lte(bound)).toBe(true);
          // Up when the value rose, down when it fell, zero when it held.
          expect(change.comparedTo('0')).toBe(D(now).comparedTo(was));
        },
      ),
    );
  });
  it('value change is the same at any scale', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1_000_000 }),
        fc.integer({ min: 0, max: 1_000_000 }),
        fc.integer({ min: 2, max: 10_000 }),
        (prior, current, k) => {
          const base = valueChange(String(current), String(prior))!;
          const scaled = valueChange(String(current * k), String(prior * k))!;
          expect(scaled.minus(base).abs().lt('1e-30')).toBe(true);
        },
      ),
    );
  });
  it('renders results as the contract decimal string, ten places half up, no exponent', () => {
    expect(toDecimalString(null)).toBeNull();
    // The zeros that end a fraction go, then a point left bare; a whole number keeps its zeros.
    for (const [text, plain] of [
      ['0.2000000000', '0.2'],
      ['5.0000000000', '5'],
      ['10.0000000000', '10'],
      ['0.0000000000', '0'],
      ['-0.0500', '-0.05'],
      ['27400000.00', '27400000'],
      ['27400000', '27400000'],
      ['100', '100'],
      ['1.5', '1.5'],
      ['', ''],
    ] as const)
      expect(trimFractionZeros(text), text).toBe(plain);
    expect(toDecimalString(D('0'))).toBe('0');
    expect(toDecimalString(D('100'))).toBe('100');
    expect(toDecimalString(D('10.5000'))).toBe('10.5');
    expect(toDecimalString(D('-0.08'))).toBe('-0.08');
    expect(toDecimalString(valueChange('1', '3'))).toBe('-0.6666666667');
    expect(toDecimalString(D('1').div(3))).toBe('0.3333333333');
    expect(toDecimalString(D('12345678901234567890123.45'))).toBe('12345678901234567890123.45');
    expect(toDecimalString(D('0.00000000004'))).toBe('0');
  });
  it('value change is null without both values or against a zero base', () => {
    expect(valueChange('100', '0')).toBeNull();
    expect(valueChange('0', '0')).toBeNull();
    expect(valueChange(null, '100')).toBeNull();
    expect(valueChange('100', null)).toBeNull();
    expect(valueChange('100', '100')!.isZero()).toBe(true);
    expect(valueChange('0', '100')!.eq('-1')).toBe(true);
    expect(() => valueChange('100', 'abc')).toThrow();
  });
  it('returns null when paid-in is zero', () => {
    expect(paidIn('0')).toBeNull();
    expect(dpi('10', '0')).toBeNull();
    expect(rvpi('10', '0')).toBeNull();
    expect(tvpi('10', '5', '0')).toBeNull();
    expect(moic('10', '5', '0')).toBeNull();
    expect(moic('10', '5', '-5')!.eq('3')).toBe(true);
  });
  it('unfunded is null without a commitment and holding period null without a contribution', () => {
    expect(unfunded(null, '10')).toBeNull();
    expect(unfunded('100', '-60')!.eq('40')).toBe(true);
    expect(holdingPeriodYears(null, '2024-01-01')).toBeNull();
    expect(holdingPeriodYears('2020-01-01', '2021-01-01')!.eq(D('366').div(365))).toBe(true);
  });
  it('summarizes typed flows and converts them to signed flows', () => {
    const flows: TypedCashFlow[] = [
      { date: '2020-03-01', kind: 'contribution', amount: '-100' },
      { date: '2020-01-01', kind: 'contribution', amount: '50' },
      { date: '2021-01-01', kind: 'distribution', amount: '30' },
      { date: '2021-06-01', kind: 'recallable', amount: '10' },
      { date: '2021-06-01', kind: 'interest', amount: '5' },
      { date: '2021-07-01', kind: 'principal', amount: '20' },
      { date: '2021-08-01', kind: 'fee', amount: '-2' },
      { date: '2021-09-01', kind: 'expense', amount: '1' },
    ];
    const s = summarizeFlows(flows);
    expect(s.contributions.eq('150')).toBe(true);
    expect(s.distributions.eq('65')).toBe(true);
    expect(s.recallable.eq('10')).toBe(true);
    expect(s.feesAndExpenses.eq('3')).toBe(true);
    expect(s.firstContributionDate).toBe('2020-01-01');
    const signed = toSignedFlows(flows);
    expect(signed.map((f) => D(f.amount).toString())).toEqual([
      '-100',
      '-50',
      '30',
      '10',
      '5',
      '20',
      '-2',
      '-1',
    ]);
    const empty = summarizeFlows([]);
    expect(empty.firstContributionDate).toBeNull();
  });
  it('reads the flow kind of a stored flow type: the taxonomy code without its domain', () => {
    const kinds: FlowKind[] = [
      'contribution',
      'distribution',
      'fee',
      'expense',
      'interest',
      'principal',
      'recallable',
    ];
    for (const kind of kinds) expect(flowKindOf(`flow_type.${kind}`)).toBe(kind);
    // A kind that already has no domain is itself.
    expect(flowKindOf('distribution')).toBe('distribution');
    // The kind decides the side a flow is summed on, whatever its sign.
    const stored = [
      { flowDate: '2024-01-15', flowType: 'flow_type.contribution', amount: '-100' },
      { flowDate: '2024-06-30', flowType: 'flow_type.principal', amount: '40' },
      { flowDate: '2024-06-30', flowType: 'flow_type.fee', amount: '-1' },
    ];
    const s = summarizeFlows(
      stored.map((f) => ({ date: f.flowDate, kind: flowKindOf(f.flowType), amount: f.amount })),
    );
    expect(s.contributions.eq('100')).toBe(true);
    expect(s.distributions.eq('40')).toBe(true);
    expect(s.feesAndExpenses.eq('1')).toBe(true);
  });
});

describe('operating and period helpers', () => {
  it('handles null inputs', () => {
    expect(yoyGrowth(null, '1')).toBeNull();
    expect(yoyGrowth('1', null)).toBeNull();
    expect(yoyGrowth('120', '100')!.eq('0.2')).toBe(true);
    expect(growthSinceEntry(null, '1')).toBeNull();
    expect(growthSinceEntry('1', '0')).toBeNull();
    expect(growthSinceEntry('150', '100')!.eq('0.5')).toBe(true);
    expect(multipleDelta(null, D('1'))).toBeNull();
    expect(multipleDelta(D('12'), D('10'))!.eq('2')).toBe(true);
  });
  it('throws when more than one entry snapshot is flagged', () => {
    expect(() =>
      entrySnapshot([
        { periodEnd: '2020-12-31', status: 'approved', isEntrySnapshot: true },
        { periodEnd: '2021-12-31', status: 'approved', isEntrySnapshot: true },
      ]),
    ).toThrow(CalcError);
    expect(entrySnapshot([])).toBeNull();
  });
  it('unit sanity flags values outside bounds', () => {
    const bounds = { min: '1000000', max: '50000000000' };
    expect(unitSanityFlag('12500', bounds)).toBe(true);
    expect(unitSanityFlag('12500000', bounds)).toBe(false);
  });
});

describe('report QA math', () => {
  it('QTD gain/loss and prior-report tie-out', () => {
    expect(
      qtdGainLoss({
        endNav: '120',
        beginNavOfQuarter: '100',
        contributionsQtd: '30',
        distributionsQtd: '15',
      }).eq('5'),
    ).toBe(true);
    expect(priorReportTieOut('100', '100', null).passed).toBe(true);
    const broken = priorReportTieOut('105', '100', null);
    expect(broken.passed).toBe(false);
    expect(broken.explained).toBe(false);
    const explained = priorReportTieOut('105', '100', 'Restated by the sponsor in Q2');
    expect(explained.passed).toBe(true);
    expect(explained.explained).toBe(true);
    expect(priorReportTieOut('105', '100', '   ').passed).toBe(false);
  });
});

describe('pme helpers', () => {
  it('carries the last index level forward and throws before the series starts', () => {
    const series = [
      { date: '2020-01-01', level: '100' },
      { date: '2020-07-01', level: '110' },
    ];
    expect(indexLevelAt(series, '2020-03-01').eq('100')).toBe(true);
    expect(indexLevelAt(series, '2021-01-01').eq('110')).toBe(true);
    expect(() => indexLevelAt(series, '2019-12-31')).toThrow(CalcError);
  });
});

describe('liquidity model', () => {
  it('accepts a per-year contribution schedule and caps distributions at NAV', () => {
    const rows = takahashiAlexander({
      commitment: '100',
      rateOfContribution: ['0.5', '0.5'],
      life: 2,
      bow: '1',
      growth: '0',
      yield: '0',
      years: 4,
    });
    expect(rows.length).toBe(4);
    // Year 2: curve = (2/2)^1 = 1, so the whole grown NAV distributes.
    expect(rows[1]!.distribution.eq(rows[0]!.nav)).toBe(true);
    // Years beyond the schedule reuse the last rate; beyond the fund life the whole grown NAV
    // distributes, so year-end NAV is just that year's contribution.
    expect(rows[3]!.distribution.eq(rows[2]!.nav)).toBe(true);
    expect(rows[3]!.nav.eq(rows[3]!.contribution)).toBe(true);
    expect(() =>
      takahashiAlexander({
        commitment: '1',
        rateOfContribution: '0.1',
        life: 0,
        bow: '1',
        growth: '0',
        yield: '0',
        years: 1,
      }),
    ).toThrow(CalcError);
  });
});

describe('credit', () => {
  it('par never falls when PIK is capitalized', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 100_000_000 }),
        fc.integer({ min: 0, max: 2000 }),
        (par, bps) => {
          const after = capitalizePik(String(par), D(String(bps)).div(10000), 'quarterly');
          expect(after.gte(String(par))).toBe(true);
        },
      ),
    );
  });
  it('yield to maturity is null when maturity has passed or fair value is not positive', () => {
    const base = {
      asOf: '2025-01-15',
      fairValue: '98',
      par: '100',
      cashCoupon: '0.09',
      maturity: '2024-01-15',
      frequency: 'quarterly' as const,
    };
    expect(yieldToMaturity(base).value).toBeNull();
    expect(yieldToMaturity({ ...base, maturity: '2028-01-15', fairValue: '0' }).value).toBeNull();
  });
  it('applies scheduled principal, caps it at par, and defaults PIK to zero', () => {
    const r = yieldToMaturity({
      asOf: '2025-01-15',
      fairValue: '100',
      par: '100',
      cashCoupon: '0.10',
      maturity: '2027-01-15',
      frequency: 'annual',
      scheduledPrincipal: [
        { date: '2026-01-15', amount: '40' },
        { date: '2027-01-15', amount: '90' },
      ],
    });
    // 2026: 10 interest + 40 principal; 2027: 6 interest + 60 remaining par (90 capped at 60).
    expect(r.flows.map((f) => D(f.amount).toString())).toEqual(['-100', '50', '66']);
    expect(r.parAtMaturity!.isZero()).toBe(true);
    expect(r.value).not.toBeNull();
    const monthly = yieldToMaturity({
      asOf: '2025-01-15',
      fairValue: '100',
      par: '100',
      cashCoupon: '0.12',
      maturity: '2025-04-15',
      frequency: 'monthly',
    });
    expect(monthly.flows.length).toBe(4);
    const semi = yieldToMaturity({
      asOf: '2025-01-15',
      fairValue: '100',
      par: '100',
      cashCoupon: '0.12',
      maturity: '2026-01-15',
      frequency: 'semiannual',
    });
    expect(semi.flows.length).toBe(3);
  });
});

describe('fund commitments (docs/08 section 13)', () => {
  const CHARACTERS: readonly DistributionCharacter[] = [
    'income',
    'return_of_capital',
    'realized_gain',
    'other',
  ];
  /** Dollars and cents between two whole-dollar bounds. */
  const money = (min: number, max: number): fc.Arbitrary<string> =>
    fc.integer({ min: min * 100, max: max * 100 }).map((c) => D(String(c)).div(100).toFixed(2));
  /** An approved flow of a commitment: a call or a fee paid, or a receipt booked whole or as a part. */
  const fundFlow: fc.Arbitrary<FundFlow> = fc
    .record({
      day: fc.integer({ min: 0, max: 2500 }),
      kind: fc.constantFrom<FlowKind>(
        'contribution',
        'contribution',
        'distribution',
        'distribution',
        'recallable',
        'fee',
      ),
      size: money(1, 40_000_000),
      character: fc.constantFrom<DistributionCharacter | null>(null, ...CHARACTERS),
    })
    .map(({ day, kind, size, character }) => {
      const received = kind === 'distribution' || kind === 'recallable';
      return {
        date: addDays('2018-01-01', day),
        kind,
        amount: received ? size : `-${size}`,
        character: received ? character : null,
      };
    });
  const total = (values: readonly (string | null)[]) =>
    values.reduce((sum, value) => sum.plus(D(value ?? 'NaN')), D('0'));

  it('the five character sums add up to what was distributed, whatever the flows', () => {
    fc.assert(
      fc.property(fc.array(fundFlow, { minLength: 1, maxLength: 14 }), (flows) => {
        const account = commitmentAccount({
          commitment: '50000000',
          flows,
          asOf: '2026-12-31',
          marks: null,
          exitDate: null,
        });
        const parts = [
          account.incomeToDate,
          account.returnOfCapitalToDate,
          account.realisedGainToDate,
          account.otherToDate,
          account.notSplitToDate,
        ];
        // Money received with no call on record before it: some payments into it are missing, and
        // with them every figure they give, never the part that is known (docs/08 section 18).
        const firstOf = (kinds: readonly string[]): string | undefined =>
          flows
            .filter((f) => kinds.includes(f.kind))
            .map((f) => f.date)
            .sort()[0];
        const received = firstOf(['distribution', 'recallable']);
        const called = firstOf(['contribution']);
        const missing = received !== undefined && (called === undefined || called > received);
        expect(account.payments).toBe(missing ? 'missing' : 'dated');
        if (account.payments === 'missing')
          expect([...parts, account.distributed, account.paidIn]).toEqual(Array(7).fill(null));
        else expect(total(parts).eq(D(account.distributed ?? 'NaN'))).toBe(true);
        expect(account.markReason).toBe('no_position');
        expect(account.irrFlag).toBe('no_valuation');
      }),
      { numRuns: 300 },
    );
  });

  it('the characters are the four codes the record holds, and a flow with any other is refused, never left out of every sum', () => {
    // The codes of the taxonomy and of a notice's parts (docs/03): one spelling, here and there.
    expect(DISTRIBUTION_CHARACTERS).toEqual([
      'income',
      'return_of_capital',
      'realized_gain',
      'other',
    ]);
    const call: FundFlow = {
      date: '2024-03-28',
      kind: 'contribution',
      amount: '-6000000.00',
      character: null,
    };
    const marks: FundMark[] = [
      { periodEnd: '2024-06-30', state: 'Locked', fairValue: '5900000.00' },
      { periodEnd: '2025-06-30', state: 'Locked', fairValue: '6100000.00' },
    ];
    // The other spelling of the gain, a made-up code, an empty one and a label are all refused.
    for (const unknown of ['realised_gain', 'capital_gain', '', 'Income']) {
      const character = unknown as DistributionCharacter;
      const flows: FundFlow[] = [
        call,
        { date: '2025-06-27', kind: 'distribution', amount: '120000.00', character },
      ];
      expect(() =>
        commitmentAccount({
          commitment: '40000000',
          flows,
          asOf: '2025-06-30',
          marks,
          exitDate: null,
        }),
      ).toThrow(CalcError);
      expect(() =>
        incomeYield({
          quarterEnd: '2025-06-30',
          flows,
          marks,
          windowQuarters: 4,
          toleranceDays: 7,
        }),
      ).toThrow(CalcError);
      expect(() =>
        distributionParts('120000', '120000', [{ character, amount: '120000', recallable: '0' }]),
      ).toThrow(CalcError);
    }
  });

  it('whatever the flows, one character the record does not hold refuses the account and the yield', () => {
    fc.assert(
      fc.property(
        fc.array(fundFlow, { minLength: 0, maxLength: 8 }),
        fc.integer({ min: 0, max: 8 }),
        fc.string().filter((text) => !(CHARACTERS as readonly string[]).includes(text)),
        fc.constantFrom<FlowKind>('distribution', 'recallable'),
        (flows, at, unknown, kind) => {
          const odd: FundFlow = {
            date: '2019-06-28',
            kind,
            amount: '1000.00',
            character: unknown as DistributionCharacter,
          };
          const withOdd = [...flows.slice(0, at), odd, ...flows.slice(at)];
          expect(() =>
            commitmentAccount({
              commitment: '50000000',
              flows: withOdd,
              asOf: '2026-12-31',
              marks: null,
              exitDate: null,
            }),
          ).toThrow(CalcError);
          expect(() =>
            incomeYield({
              quarterEnd: '2026-12-31',
              flows: withOdd,
              marks: [],
              windowQuarters: 4,
              toleranceDays: 7,
            }),
          ).toThrow(CalcError);
        },
      ),
      { numRuns: 200 },
    );
  });

  it('a position realized by the date holds nothing: the value is 0, never its last mark, and the IRR ends with the cash', () => {
    const flows: FundFlow[] = [
      { date: '2021-01-01', kind: 'contribution', amount: '-1000000.00', character: null },
      {
        date: '2023-01-01',
        kind: 'distribution',
        amount: '1000000.00',
        character: 'return_of_capital',
      },
      { date: '2023-01-01', kind: 'distribution', amount: '210000.00', character: 'realized_gain' },
    ];
    const marks: FundMark[] = [
      { periodEnd: '2022-12-31', state: 'Locked', fairValue: '1150000.00' },
    ];
    const at = (asOf: string, exitDate: string | null, held: FundMark[] | null = marks) =>
      commitmentAccount({ commitment: '1000000', flows, asOf, marks: held, exitDate });
    // Realized on the as-of date and before it: 730 days at 1.21 times is 10% a year exactly.
    for (const asOf of ['2023-01-01', '2023-03-31']) {
      expect(at(asOf, '2023-01-01')).toMatchObject({
        nav: '0',
        navDate: null,
        markReason: null,
        dpi: '1.21',
        rvpi: '0',
        tvpi: '1.21',
        irr: '0.1',
        irrFlag: null,
        realisedGainToDate: '210000',
      });
    }
    // The day before the exit the position is held and its last Locked mark stands.
    expect(at('2022-12-31', '2023-01-01')).toMatchObject({
      nav: '1150000',
      navDate: '2022-12-31',
      markReason: null,
      rvpi: '1.15',
      tvpi: '1.15',
    });
    // Held (no exit on record): more came back than the mark held, so nothing is left of it and
    // the account says so; never the mark beside the cash that has already come back.
    expect(at('2023-03-31', null)).toMatchObject({
      nav: '0',
      navDate: '2022-12-31',
      markReason: null,
      reported: { amount: '1150000', receivedSince: '1210000', usedUp: true },
      tvpi: '1.21',
      irr: '0.1',
    });
    // A realized position with no mark at all still holds nothing, with no reason to give.
    expect(at('2023-03-31', '2023-01-01', [])).toMatchObject({ nav: '0', markReason: null });
    // A commitment with no position has no value whatever the date says.
    expect(at('2023-03-31', '2023-01-01', null)).toMatchObject({
      nav: null,
      markReason: 'no_position',
      irrFlag: 'no_valuation',
    });
  });

  it('a notice booked by its parts adds up to the notice, and moving what may be called again between characters moves no figure of the account', () => {
    fc.assert(
      fc.property(
        fc.tuple(money(0, 9_000_000), money(0, 9_000_000), money(0, 9_000_000), money(0, 900_000)),
        fc.integer({ min: 0, max: 3 }),
        fc.integer({ min: 0, max: 3 }),
        fc.integer({ min: 0, max: 100 }),
        money(1_000_000, 60_000_000),
        (amounts, from, to, pct, called) => {
          const smaller = D(amounts[from] ?? '0').lt(D(amounts[to] ?? '0'))
            ? D(amounts[from] ?? '0')
            : D(amounts[to] ?? '0');
          const again = smaller.times(pct).div(100).toFixed(2, 1);
          const notice = total(amounts).toFixed(2);
          const partsWith = (holder: number): DistributionPart[] =>
            CHARACTERS.map((character, n) => ({
              character,
              amount: amounts[n] ?? '0',
              recallable: n === holder ? again : '0',
            }));
          const accountOf = (holder: number) => {
            const booked = distributionParts(notice, notice, partsWith(holder));
            expect(booked.reason).toBeNull();
            expect(total(booked.flows.map((f) => f.amount)).eq(D(notice))).toBe(true);
            expect(booked.flows.every((f) => D(f.amount).gt(0) && f.character !== null)).toBe(true);
            const flows: FundFlow[] = [
              { date: '2023-02-01', kind: 'contribution', amount: `-${called}`, character: null },
              ...booked.flows.map((f) => ({ date: '2024-05-15', ...f })),
            ];
            return commitmentAccount({
              commitment: '75000000',
              flows,
              asOf: '2024-12-31',
              marks: [],
              exitDate: null,
            });
          };
          const one = accountOf(from);
          const other = accountOf(to);
          for (const key of ['paidIn', 'distributed', 'recallable', 'unfunded', 'dpi'] as const)
            expect(other[key]).toBe(one[key]);
          expect(one.recallable).toBe(toDecimalString(D(again)));
          expect(one.unfunded).toBe(toDecimalString(D('75000000').minus(called).plus(again)));
          expect(one.distributed).toBe(toDecimalString(D(notice)));
        },
      ),
      { numRuns: 200 },
    );
  });

  it('scaling every flow and mark leaves the multiples, the IRR and the income yield where they were', () => {
    fc.assert(
      fc.property(
        money(5_000_000, 40_000_000),
        fc.array(
          fc.record({
            day: fc.integer({ min: 30, max: 1700 }),
            size: money(10_000, 3_000_000),
            character: fc.constantFrom<DistributionCharacter>(...CHARACTERS),
            again: fc.boolean(),
          }),
          { maxLength: 5 },
        ),
        money(1_000_000, 50_000_000),
        money(1_000_000, 50_000_000),
        fc.integer({ min: 2, max: 900 }),
        (called, received, opening, closing, k) => {
          const build = (factor: number) => {
            const by = (value: string) => D(value).times(factor).toFixed(2);
            const flows: FundFlow[] = [
              {
                date: '2020-03-02',
                kind: 'contribution',
                amount: `-${by(called)}`,
                character: null,
              },
              ...received.map(({ day, size, character, again }): FundFlow => ({
                date: addDays('2020-03-02', day),
                kind: again ? 'recallable' : 'distribution',
                amount: by(size),
                character,
              })),
            ];
            const marks: FundMark[] = [
              { periodEnd: '2023-12-31', state: 'Locked', fairValue: by(opening) },
              { periodEnd: '2024-12-31', state: 'Locked', fairValue: by(closing) },
            ];
            return {
              account: commitmentAccount({
                commitment: by('60000000'),
                flows,
                asOf: '2024-12-31',
                marks,
                exitDate: null,
              }),
              income: incomeYield({
                quarterEnd: '2024-12-31',
                flows,
                marks,
                windowQuarters: 4,
                toleranceDays: 7,
              }),
            };
          };
          const plain = build(1);
          const scaled = build(k);
          for (const key of ['dpi', 'rvpi', 'tvpi', 'irrFlag', 'navDate', 'markReason'] as const)
            expect(scaled.account[key]).toBe(plain.account[key]);
          expect(scaled.income.value).toBe(plain.income.value);
          expect(scaled.income.reason).toBeNull();
          expect(plain.account.irr === null).toBe(scaled.account.irr === null);
          if (plain.account.irr !== null && scaled.account.irr !== null)
            expect(D(plain.account.irr).minus(scaled.account.irr).abs().lte('1e-9')).toBe(true);
          expect(scaled.account.unfunded).toBe(
            toDecimalString(D(plain.account.unfunded ?? 'NaN').times(k)),
          );
        },
      ),
      { numRuns: 40 },
    );
  });

  it('a statement that states our record agrees on every check, in every unit and at every share', () => {
    const settings = {
      rollForwardToleranceUsd: '1',
      tieToleranceByUnit: { USD_K: '2500', USD_M: '25000', USD_B: '25000000' },
    };
    /** The places a statement prints in each unit: cents, whole thousands, two places, four places. */
    const places = { USD: 2, USD_K: 0, USD_M: 2, USD_B: 4 } as const;
    fc.assert(
      fc.property(
        fc.constantFrom('USD', 'USD_K', 'USD_M', 'USD_B' as const),
        money(10_000_000, 900_000_000),
        fc.integer({ min: 0, max: 100 }),
        fc.integer({ min: 0, max: 100 }),
        fc.integer({ min: 0, max: 100 }),
        money(0, 900_000_000),
        fc.option(fc.integer({ min: 1, max: 10_000 }), { nil: null }),
        (unit, commitment, calledPct, backPct, againPct, priorClose, shareBp) => {
          const paidIn = D(commitment).times(calledPct).div(100).toFixed(2);
          const distributed = D(paidIn).times(backPct).div(100).toFixed(2);
          const recallable = D(distributed).times(againPct).div(100).toFixed(2);
          const ourUnfunded = D(commitment).minus(paidIn).plus(recallable);
          const share = shareBp === null ? null : D(String(shareBp)).div(10_000).toString();
          /** Our figure as the statement prints it: for the whole vehicle when it gives our share, in its unit. */
          const stated = (ours: string): string => {
            const whole = share === null ? D(ours) : D(ours).div(share);
            const inUnit = whole.div(toDollars('1', unit)).toFixed(places[unit]);
            return toDollars(inUnit, unit).toFixed();
          };
          const tieToleranceUsd = statementTieTolerance([unit], settings);
          const checks = accountChecks(
            {
              beginningBalance: stated(priorClose),
              contributionsToDate: stated(paidIn),
              distributionsToDate: stated(distributed),
              unfunded: stated(ourUnfunded.toFixed(2)),
              share,
            },
            { commitment, paidIn, distributed, recallable, priorClose },
            { tieToleranceUsd, contributionsTolerancePct: '0.02' },
          );
          expect(checks.notChecked).toBeNull();
          expect(checks.opensAtPriorClose?.agrees).toBe(true);
          expect(checks.distributionsToDate?.agrees).toBe(true);
          expect(checks.unfunded?.agrees).toBe(true);
          expect(checks.unfunded?.record).toBe(toDecimalString(ourUnfunded));
          expect(checks.returnedCapital).toBeNull();
        },
      ),
      { numRuns: 400 },
    );
  });

  it('the percentage a statement is apart by carries the sign of the difference, also against a record below zero', () => {
    fc.assert(
      fc.property(
        money(1_000_000, 90_000_000),
        fc.integer({ min: 0, max: 130 }),
        fc.integer({ min: -40_000_000, max: 40_000_000 }),
        (commitment, calledPct, apartCents) => {
          // Called up to 130% of the commitment: our unfunded runs from above zero to below it.
          const paidIn = D(commitment).times(calledPct).div(100).toFixed(2);
          const ours = D(commitment).minus(paidIn);
          const stated = ours.plus(D(String(apartCents)).div(100)).toFixed(2);
          const check = accountChecks(
            {
              beginningBalance: null,
              contributionsToDate: null,
              distributionsToDate: null,
              unfunded: stated,
              share: null,
            },
            { commitment, paidIn, distributed: '0', recallable: '0', priorClose: null },
            { tieToleranceUsd: '1', contributionsTolerancePct: '0.02' },
          ).unfunded;
          expect(check).not.toBeNull();
          const difference = D(check?.difference ?? 'NaN');
          expect(difference.eq(D(stated).minus(ours))).toBe(true);
          if (ours.isZero()) expect(check?.differencePct).toBeNull();
          else {
            const pct = D(check?.differencePct ?? 'NaN');
            // Ten places can round a small share to nothing; it never points the other way.
            expect(pct.isZero() || pct.isNegative() === difference.isNegative()).toBe(true);
            expect(pct.abs().eq(D(travels(difference.div(ours).abs()) ?? 'NaN'))).toBe(true);
          }
        },
      ),
      { numRuns: 300 },
    );
    // The over-called commitment of worked example 2: a statement that prints no unfunded
    // commitment (0) is 427,000.00 above our record of -427,000.00, which is +100%, not -100%.
    const over = accountChecks(
      {
        beginningBalance: null,
        contributionsToDate: null,
        distributionsToDate: null,
        unfunded: '0',
        share: null,
      },
      {
        commitment: '31000000',
        paidIn: '32427000',
        distributed: '1000000',
        recallable: '1000000',
        priorClose: null,
      },
      { tieToleranceUsd: '1', contributionsTolerancePct: '0.02' },
    ).unfunded;
    expect(over).toMatchObject({ record: '-427000', difference: '427000', differencePct: '1' });
  });

  it('a pair is flagged exactly when it may be compared and is at or beyond the tolerance apart', () => {
    const ratio = fc
      .integer({ min: 0, max: 30_000 })
      .map((n) => D(String(n)).div(10_000).toString());
    fc.assert(
      fc.property(
        ratio,
        ratio,
        fc.constantFrom('our_account', 'whole_fund', null),
        fc.constantFrom('gross_of_recallables', 'net_of_recallables', null),
        fc.constantFrom('0', '125000.00', null),
        (mine, theirs, performanceScope, recallablesBasis, recallable) => {
          const beside = reportedBesideOurs(
            { tvpi: mine, dpi: null, irr: mine, recallable },
            { netTvpi: theirs, netDpi: theirs, netIrr: theirs, performanceScope, recallablesBasis },
            { multiple: '0.02', irr: '0.01' },
          );
          const apart = D(mine).minus(theirs);
          expect(beside.tvpi.difference).toBe(toDecimalString(apart));
          expect(beside.irr.comparable).toBe(performanceScope === 'our_account');
          expect(beside.tvpi.comparable).toBe(
            performanceScope === 'our_account' &&
              (recallablesBasis === 'gross_of_recallables' || recallable === '0'),
          );
          expect(beside.tvpi.differs).toBe(beside.tvpi.comparable ? apart.abs().gte('0.02') : null);
          expect(beside.irr.differs).toBe(beside.irr.comparable ? apart.abs().gte('0.01') : null);
          expect(beside.tvpi.reason === null).toBe(beside.tvpi.comparable);
          // A figure we cannot work out is never flagged and never differenced.
          expect(beside.dpi.difference).toBeNull();
          expect(beside.dpi.differs).toBeNull();
        },
      ),
      { numRuns: 300 },
    );
  });

  it('a reported figure changes by current less prior, only against the quarter before on one basis', () => {
    const quarterEnds = ['2023-12-31', '2024-03-31', '2024-06-30', '2024-09-30', '2024-12-31'];
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 4 }),
        fc.integer({ min: 0, max: 4 }),
        fc.integer({ min: -90_000, max: 90_000 }),
        fc.integer({ min: -90_000, max: 90_000 }),
        fc.constantFrom('at_cost', 'at_fair_value', null),
        fc.constantFrom('at_cost', 'at_fair_value', null),
        (was, now, before, after, priorBasis, basis) => {
          const figure = (n: number, value: number, stated: string | null) => ({
            periodEnd: quarterEnds[n] ?? '2024-12-31',
            value: D(String(value)).div(10_000).toString(),
            basis: stated,
            definition: null,
          });
          const answer = reportedChange(figure(now, after, basis), figure(was, before, priorBasis));
          if (basis !== priorBasis)
            expect(answer).toEqual({ change: null, reason: 'series_break' });
          else if (now - was !== 1)
            expect(answer).toEqual({ change: null, reason: 'no_prior_quarter' });
          else {
            expect(answer.reason).toBeNull();
            const rebuilt = D(answer.change ?? 'NaN').plus(D(String(before)).div(10_000));
            expect(rebuilt.eq(D(String(after)).div(10_000))).toBe(true);
          }
        },
      ),
      { numRuns: 300 },
    );
  });

  it('net of cash, a quarter with no cash is the plain change, and cash alone is no gain or loss', () => {
    fc.assert(
      fc.property(
        money(1, 900_000_000),
        money(0, 900_000_000),
        money(0, 90_000_000),
        money(0, 90_000_000),
        (begin, end, paidIn, paidOut) => {
          const still = netValueChange({ end, begin, contributions: '0', distributions: '0' });
          // The plain change as it travels (docs/08 section 1), as the Python twin of this
          // property compares it: a fall too small for ten places is a plain zero.
          expect(still.change).toBe(travels(valueChange(end, begin)));
          // The mark moved by exactly the cash: called in and paid out, nothing gained or lost.
          const moved = D(begin).plus(paidIn).minus(paidOut).toFixed(2);
          const flat = netValueChange({
            end: moved,
            begin,
            contributions: paidIn,
            distributions: paidOut,
          });
          expect(flat).toEqual({ gainLoss: '0', change: '0' });
        },
      ),
      { numRuns: 300 },
    );
  });

  it('net of cash, a move too small for ten places is a plain zero, whichever way the mark moved', () => {
    // Two cents on 900,000,000.00 is 0.0000000000222: nothing at ten places. The gain or loss
    // keeps its sign and its cents; the change is "0" and never "-0", which the plain change
    // rendered without being held first would be for the fall.
    const fall = { end: '899999999.98', begin: '900000000.00' };
    expect(netValueChange({ ...fall, contributions: '0', distributions: '0' })).toEqual({
      gainLoss: '-0.02',
      change: '0',
    });
    expect(toDecimalString(valueChange(fall.end, fall.begin))).toBe('-0');
    expect(travels(valueChange(fall.end, fall.begin))).toBe('0');
    expect(
      netValueChange({
        end: '900000000.00',
        begin: '899999999.98',
        contributions: '0',
        distributions: '0',
      }),
    ).toEqual({ gainLoss: '0.02', change: '0' });
    // Five cents is the first fall that shows: 0.0000000000556 is 0.0000000001 at ten places.
    expect(
      netValueChange({
        end: '899999999.95',
        begin: '900000000.00',
        contributions: '0',
        distributions: '0',
      }),
    ).toEqual({ gainLoss: '-0.05', change: '-0.0000000001' });
  });
});
