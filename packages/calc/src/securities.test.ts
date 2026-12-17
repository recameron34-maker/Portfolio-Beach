import { describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import {
  CalcError,
  D,
  ONE,
  ZERO,
  antiDilutionAdjustment,
  asConvertedShares,
  capitalizePik,
  conversionRatio,
  conversionRatioWords,
  figuresAsTheyTravel,
  pikShareDividend,
  securityAccrual,
  securityPreference,
} from './index.js';
import type {
  AccrualTerms,
  AntiDilutionInput,
  Compounding,
  ConversionTerms,
  DayCount,
  Decimal,
  PaymentFrequency,
  PikShareInput,
  PreferenceTerms,
  SecurityEvent,
} from './index.js';
import { addDays, addMonths, daysInMonth, formatIso, parseIso } from './dates.js';
import type * as Credit from './credit.js';

/*
 * Securities held in a company, rules 15.1 to 15.4 (docs/08 section 15, decision 0035). The worked
 * examples are the golden files (fixtures 36 to 38); here are the properties, the refusals and
 * the proof that a whole compounding period calls the PIK roll of section 10 and never a copy.
 */

vi.mock('./credit.js', async (importOriginal) => {
  const actual = await importOriginal<typeof Credit>();
  return { ...actual, capitalizePik: vi.fn(actual.capitalizePik) };
});

const K = 'capital_event_kind.';
const event = (
  key: string,
  eventDate: string,
  kind: string,
  more: Partial<SecurityEvent> = {},
): SecurityEvent => ({ key, eventDate, eventKind: `${K}${kind}`, ...more });

const NO_DIVIDEND = {
  dividendRate: null,
  dividendForm: null,
  dividendElectionDefault: null,
  dividendCumulative: null,
  compounding: null,
  dayCount: null,
  accrualStartDate: null,
  firstCompoundingDate: null,
} as const;

/** Example 1's class: 1,000.00 at 8.00% compounded quarterly from 2024-03-31. */
const quarterly = (over: Partial<AccrualTerms> = {}): AccrualTerms => ({
  ...NO_DIVIDEND,
  effectiveFrom: '2024-03-31',
  base: '1000.00',
  dividendRate: '0.08',
  dividendForm: 'dividend_form.pik_accrete',
  compounding: 'compounding.quarterly',
  dayCount: 'day_count.actual_365',
  accrualStartDate: '2024-03-31',
  firstCompoundingDate: '2024-06-30',
  ...over,
});

/** The same class as the record holds it: cumulative, 1.0x of issue price, accrued in the preference. */
const preferred = (over: Partial<PreferenceTerms> = {}): PreferenceTerms => {
  const { base: _base, ...dividend } = quarterly();
  return {
    ...dividend,
    originalIssuePrice: '1000.00',
    preferenceBase: 'preference_base.issue_price',
    preferenceStatedAmount: null,
    preferenceMultiple: '1.0',
    accruedInPreference: true,
    minimumMultiple: null,
    minimumReturnRate: null,
    dividendCumulative: true,
    ...over,
  };
};

const FREQUENCY: Record<Exclude<Compounding, 'compounding.none'>, [PaymentFrequency, number]> = {
  'compounding.monthly': ['monthly', 1],
  'compounding.quarterly': ['quarterly', 3],
  'compounding.semiannual': ['semiannual', 6],
  'compounding.annual': ['annual', 12],
};

const rate = fc.integer({ min: 0, max: 2500 }).map((n) => D(String(n)).div(10_000).toString());
const positiveRate = fc
  .integer({ min: 1, max: 2500 })
  .map((n) => D(String(n)).div(10_000).toString());
const price = fc.integer({ min: 1, max: 500_000 }).map((n) => D(String(n)).div(100).toFixed(2));
const compounding = fc.constantFrom<Exclude<Compounding, 'compounding.none'>>(
  'compounding.monthly',
  'compounding.quarterly',
  'compounding.semiannual',
  'compounding.annual',
);
const dayCount = fc.constantFrom<DayCount>(
  'day_count.actual_365',
  'day_count.actual_360',
  'day_count.thirty_360',
);
/** A day from 2020-01-01 to 2029-12-27: the 1st to the 27th, which every month holds and none ends on. */
const day = fc
  .tuple(
    fc.integer({ min: 2020, max: 2029 }),
    fc.integer({ min: 1, max: 12 }),
    fc.integer({ min: 1, max: 27 }),
  )
  .map(([y, m, d]) => `${String(y)}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`);

/** The last day of a date's month: the month-end rule moves every compounding date there. */
const monthEnd = (iso: string): string => {
  const d = parseIso(iso);
  return formatIso({ ...d, day: daysInMonth(d.year, d.month) });
};
/** A start in the body of a month, or on its last day; the latter steps from month end to month end. */
const startDay = fc.tuple(day, fc.boolean()).map(([iso, atEnd]) => (atEnd ? monthEnd(iso) : iso));
const stepFrom = (start: string, months: number): string =>
  start === monthEnd(start) ? monthEnd(addMonths(start, months)) : addMonths(start, months);

const figure = (value: Decimal | null): Decimal => {
  expect(value).not.toBeNull();
  return value!;
};

describe('accrual and the accreted amount (docs/08 rule 15.1)', () => {
  it('calls the PIK roll of section 10 once for every whole period, and equals it', () => {
    fc.assert(
      fc.property(
        price,
        positiveRate,
        compounding,
        dayCount,
        startDay,
        fc.integer({ min: 1, max: 24 }),
        (base, annual, code, basis, start, periods) => {
          const [frequency, months] = FREQUENCY[code];
          const spy = vi.mocked(capitalizePik);
          spy.mockClear();
          const answer = securityAccrual({
            asOf: stepFrom(start, months * periods),
            versions: [
              quarterly({
                effectiveFrom: start,
                base,
                dividendRate: annual,
                compounding: code,
                dayCount: basis,
                accrualStartDate: start,
                firstCompoundingDate: stepFrom(start, months),
              }),
            ],
            events: [],
          });
          expect(spy).toHaveBeenCalledTimes(periods);
          let rolled = D(base);
          for (let n = 0; n < periods; n += 1) rolled = capitalizePik(rolled, annual, frequency);
          expect(figure(answer.accreted).eq(rolled)).toBe(true);
          expect(figure(answer.accrued).eq(rolled.minus(D(base)))).toBe(true);
        },
      ),
    );
  });

  it('is at least the base and never falls as the date moves later', () => {
    fc.assert(
      fc.property(
        price,
        rate,
        fc.constantFrom<Compounding>(
          'compounding.none',
          'compounding.monthly',
          'compounding.quarterly',
          'compounding.annual',
        ),
        dayCount,
        startDay,
        fc.boolean(),
        day,
        day,
        (base, annual, code, basis, start, irregular, one, other) => {
          const [earlier, later] = one <= other ? [one, other] : [other, one];
          const months = code === 'compounding.none' ? 0 : FREQUENCY[code][1];
          const version = quarterly({
            effectiveFrom: '2019-01-01',
            base,
            dividendRate: annual,
            compounding: code,
            dayCount: basis,
            accrualStartDate: start,
            // A first period a month longer than one period is irregular.
            firstCompoundingDate:
              months === 0 ? null : addMonths(start, months + (irregular ? 1 : 0)),
          });
          const at = (asOf: string): Decimal =>
            figure(securityAccrual({ asOf, versions: [version], events: [] }).accreted);
          expect(at(earlier).gte(D(base))).toBe(true);
          expect(at(later).gte(at(earlier))).toBe(true);
        },
      ),
    );
  });

  it('a rate of zero gives the base, whatever else is recorded', () => {
    fc.assert(
      fc.property(price, day, day, (base, start, asOf) => {
        const answer = securityAccrual({
          asOf,
          versions: [
            quarterly({
              effectiveFrom: '2019-01-01',
              base,
              dividendRate: '0',
              accrualStartDate: start,
            }),
          ],
          events: [],
        });
        expect(figuresAsTheyTravel(answer)).toEqual({
          accreted: D(base).toString(),
          accrued: '0',
          unpaid: '0',
          unissued: '0',
          reason: null,
          missing: [],
        });
      }),
    );
  });

  it('simple accrual is linear in the year fraction', () => {
    fc.assert(
      fc.property(
        price,
        positiveRate,
        day,
        fc.integer({ min: 1, max: 2000 }),
        (base, annual, start, days) => {
          const version = quarterly({
            effectiveFrom: start,
            base,
            dividendRate: annual,
            compounding: 'compounding.none',
            accrualStartDate: start,
            firstCompoundingDate: null,
          });
          const accrued = (after: number): Decimal =>
            figure(
              securityAccrual({ asOf: addDays(start, after), versions: [version], events: [] })
                .accrued,
            );
          // The amount is base x rate x days / 365, and twice the days accrue twice the amount
          // (to the last of the digits a figure is held to).
          const near = (one: Decimal, other: Decimal): boolean =>
            one.minus(other).abs().lt(D('1e-28'));
          expect(near(accrued(days), D(base).times(D(annual)).times(days).div(365))).toBe(true);
          expect(near(accrued(2 * days), accrued(days).times(2))).toBe(true);
        },
      ),
    );
  });

  it('a version that changes no term moves no figure', () => {
    fc.assert(
      fc.property(
        price,
        positiveRate,
        compounding,
        dayCount,
        day,
        day,
        day,
        (base, annual, code, basis, start, cut, asOf) => {
          fc.pre(cut !== start);
          const months = FREQUENCY[code][1];
          const terms = {
            base,
            dividendRate: annual,
            compounding: code,
            dayCount: basis,
            accrualStartDate: start,
            firstCompoundingDate: addMonths(start, months),
          };
          const one = securityAccrual({
            asOf,
            versions: [quarterly({ ...terms, effectiveFrom: '2019-01-01' })],
            events: [],
          });
          const two = securityAccrual({
            asOf,
            versions: [
              quarterly({ ...terms, effectiveFrom: '2019-01-01' }),
              quarterly({ ...terms, effectiveFrom: cut }),
            ],
            events: [],
          });
          expect(figuresAsTheyTravel(two)).toEqual(figuresAsTheyTravel(one));
        },
      ),
    );
  });

  it('names every missing term in one order and gives no figure', () => {
    const answer = securityAccrual({
      asOf: '2026-09-30',
      versions: [{ ...NO_DIVIDEND, effectiveFrom: '2024-03-31', base: null, dividendRate: '0.08' }],
      events: [],
    });
    expect(answer).toEqual({
      accreted: null,
      accrued: null,
      unpaid: null,
      unissued: null,
      reason: 'term_missing',
      missing: ['base', 'dividendForm', 'compounding', 'dayCount', 'accrualStartDate'],
    });
  });

  it('refuses what no record can hold', () => {
    const refused = (run: () => unknown, code = 'invalid_securities_input'): void => {
      let caught: unknown = null;
      try {
        run();
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(CalcError);
      expect((caught as CalcError).code).toBe(code);
    };
    const accrual = (version: AccrualTerms, events: SecurityEvent[] = []): unknown =>
      securityAccrual({ asOf: '2026-09-30', versions: [version], events });
    refused(() => accrual(quarterly({ dividendRate: '-0.01' })));
    refused(() => accrual(quarterly({ base: '-1' })));
    refused(() => accrual(quarterly({ compounding: 'compounding.weekly' })));
    refused(() => accrual(quarterly({ dayCount: 'day_count.actual_actual' })));
    refused(() => accrual(quarterly(), [event('x', '2025-01-01', 'bonus_issue')]));
    refused(() =>
      accrual(quarterly(), [event('x', '2027-01-01', 'dividend_paid', { dividendPerShare: '-1' })]),
    );
    refused(() =>
      securityAccrual({ asOf: '2026-09-30', versions: [quarterly(), quarterly()], events: [] }),
    );
    // A JS number is never money or a rate.
    refused(() => accrual(quarterly({ dividendRate: 0.08 as unknown as string })), 'number_input');
    refused(() => accrual(quarterly({ accrualStartDate: '2024-02-30' })), 'invalid_date');
    refused(
      () => securityAccrual({ asOf: '2026-9-30', versions: [quarterly()], events: [] }),
      'invalid_date',
    );
  });
});

describe('the preference per share (docs/08 rule 15.1)', () => {
  const paid = (n: number, amount: string): SecurityEvent[] =>
    Array.from({ length: n }, (_, i) =>
      event(`paid-${String(i)}`, addMonths('2024-06-30', 3 * i), 'dividend_paid', {
        dividendPerShare: amount,
      }),
    );

  it('a floor never lowers the preference', () => {
    fc.assert(
      fc.property(
        positiveRate,
        fc.integer({ min: 0, max: 300 }).map((n) => D(String(n)).div(100).toString()),
        rate,
        day,
        (annual, multiple, floorRate, asOf) => {
          fc.pre(asOf >= '2024-03-31');
          const events = [event('issue-1', '2024-03-31', 'issuance')];
          const unfloored = securityPreference({
            asOf,
            versions: [
              preferred({ dividendRate: annual, dividendForm: 'dividend_form.pik_accrete' }),
            ],
            events,
          });
          const floored = securityPreference({
            asOf,
            versions: [
              preferred({
                dividendRate: annual,
                dividendForm: 'dividend_form.pik_accrete',
                minimumMultiple: multiple,
                minimumReturnRate: floorRate,
              }),
            ],
            events,
          });
          expect(figure(floored.unfloored).eq(figure(unfloored.value))).toBe(true);
          expect(figure(floored.value).gte(figure(unfloored.value))).toBe(true);
          expect(figure(floored.value).gte(figure(floored.minimumMultipleAmount))).toBe(true);
          expect(figure(floored.value).gte(figure(floored.minimumReturnAmount))).toBe(true);
        },
      ),
    );
  });

  it('declaring a dividend that is not yet paid leaves a cumulative cash class as it was', () => {
    fc.assert(
      fc.property(
        price,
        fc.integer({ min: 0, max: 10 }),
        fc.integer({ min: 0, max: 9 }),
        (declared, paidQuarters, quarter) => {
          const versions = [preferred({ dividendForm: 'dividend_form.cash' })];
          const events = paid(paidQuarters, '20.00');
          const before = securityPreference({ asOf: '2026-09-30', versions, events });
          const after = securityPreference({
            asOf: '2026-09-30',
            versions,
            events: [
              ...events,
              event('declared', addMonths('2024-06-30', 3 * quarter), 'dividend_declared', {
                dividendPerShare: declared,
              }),
            ],
          });
          expect(figuresAsTheyTravel(after)).toEqual(figuresAsTheyTravel(before));
        },
      ),
    );
  });

  it('paying a cumulative cash dividend never raises what the class is still owed', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 9 }), price, (quarters, amount) => {
        const versions = [preferred({ dividendForm: 'dividend_form.cash' })];
        const owed = (events: SecurityEvent[]): Decimal =>
          figure(securityPreference({ asOf: '2026-09-30', versions, events }).value);
        const some = paid(quarters, '20.00');
        const more = [
          ...some,
          event('extra', addMonths('2024-06-30', 3 * quarters), 'dividend_paid', {
            dividendPerShare: amount,
          }),
        ];
        expect(owed(more).lte(owed(some))).toBe(true);
        expect(owed(more).gte(D('1000'))).toBe(true);
      }),
    );
  });

  it('two events the record cannot tell apart are both read', () => {
    const versions = [preferred({ dividendForm: 'dividend_form.cash' })];
    const twice = [1, 2].map(() =>
      event('paid-1', '2024-06-30', 'dividend_paid', { dividendPerShare: '5.00' }),
    );
    const once = [event('paid-1', '2024-06-30', 'dividend_paid', { dividendPerShare: '10.00' })];
    const owed = (events: SecurityEvent[]): unknown =>
      figuresAsTheyTravel(securityPreference({ asOf: '2024-06-30', versions, events }));
    expect(owed(twice)).toEqual(owed(once));
  });

  it('the order the events arrive in changes nothing', () => {
    const versions = [
      preferred({
        dividendForm: 'dividend_form.election',
        dividendElectionDefault: 'dividend_form.pik_accrete',
      }),
    ];
    const events = [
      event('elect-1', '2024-06-15', 'dividend_election', { election: 'dividend_form.cash' }),
      event('paid-1', '2024-06-30', 'dividend_paid', { dividendPerShare: '12.50' }),
      event('elect-2', '2024-09-15', 'dividend_election', {
        election: 'dividend_form.pik_shares',
        sequence: 2,
      }),
      event('elect-3', '2024-09-15', 'dividend_election', {
        election: 'dividend_form.cash',
        sequence: 1,
      }),
      event('issue-1', '2024-09-30', 'pik_shares'),
      event('declared-1', '2025-03-31', 'dividend_declared', { dividendPerShare: '3.00' }),
    ];
    const first = figuresAsTheyTravel(securityPreference({ asOf: '2026-09-30', versions, events }));
    fc.assert(
      fc.property(fc.shuffledSubarray(events, { minLength: events.length }), (shuffled) => {
        expect(
          figuresAsTheyTravel(
            securityPreference({ asOf: '2026-09-30', versions, events: shuffled }),
          ),
        ).toEqual(first);
      }),
    );
  });
});

describe('dividends paid in shares (docs/08 rule 15.2)', () => {
  const input: fc.Arbitrary<PikShareInput> = fc.record({
    held: fc.integer({ min: 0, max: 5_000_000 }).map(String),
    base: price,
    dividendRate: positiveRate,
    fraction: fc.constantFrom(
      { numerator: '1', denominator: '4' },
      { numerator: '1', denominator: '12' },
      { numerator: '46', denominator: '365' },
      { numerator: '91', denominator: '360' },
    ),
    pikIssuePrice: price,
    fractionalShareRule: fc.constant('fractional_rule.round_down_cash' as const),
    fractionalPlaces: fc.integer({ min: 0, max: 8 }),
  });

  it('rounded down: issued is at most exact, and the cash is what the fraction is worth', () => {
    fc.assert(
      fc.property(input, (terms) => {
        const answer = pikShareDividend(terms);
        const [exact, issued, cash] = [
          figure(answer.exact),
          figure(answer.issued),
          figure(answer.cashInLieu),
        ];
        const unit = ONE.div(D('10').pow(terms.fractionalPlaces ?? 0));
        expect(issued.lte(exact)).toBe(true);
        expect(exact.minus(issued).lt(unit)).toBe(true);
        // issued + cash / price = exact, to the cent the cash is rounded to.
        const unrounded = exact.minus(issued).times(D(terms.pikIssuePrice ?? '1'));
        expect(cash.minus(unrounded).abs().lte(D('0.005'))).toBe(true);
        expect(unrounded.lt(unit.times(D(terms.pikIssuePrice ?? '1')))).toBe(true);
        expect(
          figure(answer.amount)
            .div(D(terms.pikIssuePrice ?? '1'))
            .minus(exact)
            .abs()
            .lt(D('1e-25')),
        ).toBe(true);
      }),
    );
  });

  it('rounded half up is within half a unit, kept fractions are exact, and neither pays cash', () => {
    fc.assert(
      fc.property(input, (terms) => {
        const half = pikShareDividend({
          ...terms,
          fractionalShareRule: 'fractional_rule.round_half_up',
        });
        const kept = pikShareDividend({
          ...terms,
          fractionalShareRule: 'fractional_rule.keep_fractions',
          fractionalPlaces: null,
        });
        const unit = ONE.div(D('10').pow(terms.fractionalPlaces ?? 0));
        expect(figure(half.issued).minus(figure(half.exact)).abs().lte(unit.div(2))).toBe(true);
        expect(figure(kept.issued).eq(figure(kept.exact))).toBe(true);
        expect(figure(half.cashInLieu).isZero() && figure(kept.cashInLieu).isZero()).toBe(true);
      }),
    );
  });

  it('a rate of zero issues nothing', () => {
    fc.assert(
      fc.property(input, (terms) => {
        expect(figuresAsTheyTravel(pikShareDividend({ ...terms, dividendRate: '0' }))).toEqual({
          amount: '0',
          exact: '0',
          issued: '0',
          cashInLieu: '0',
          reason: null,
          missing: [],
        });
      }),
    );
  });

  it('refuses a number, and places that are not a whole number', () => {
    const terms: PikShareInput = {
      held: '3121',
      base: '1000.00',
      dividendRate: '0.08',
      fraction: { numerator: '1', denominator: '4' },
      pikIssuePrice: '1000.00',
      fractionalShareRule: 'fractional_rule.round_down_cash',
      fractionalPlaces: 0,
    };
    expect(() => pikShareDividend({ ...terms, held: 3121 as unknown as string })).toThrowError(
      CalcError,
    );
    expect(() => pikShareDividend({ ...terms, fractionalPlaces: 1.5 })).toThrowError(
      /whole number/,
    );
  });
});

describe('the conversion ratio (docs/08 rule 15.3)', () => {
  const convertible = (over: Partial<ConversionTerms> = {}): ConversionTerms => ({
    ...NO_DIVIDEND,
    effectiveFrom: '2024-12-31',
    originalIssuePrice: '15.00',
    preferenceBase: 'preference_base.issue_price',
    preferenceStatedAmount: null,
    dividendRate: '0',
    conversionPrice: '15.00',
    conversionRatioStated: null,
    conversionNumerator: 'conversion_numerator.issue_price',
    accruedOnConversion: null,
    ...over,
  });
  const ratioOf = (version: ConversionTerms, events: SecurityEvent[] = []): Decimal =>
    figure(
      conversionRatio({
        asOf: '2026-09-30',
        versions: [version],
        events,
        targetSecurityType: 'security_type.common',
      }).ratio,
    );

  it('ratio x price is the numerator, and a price equal to the numerator gives 1', () => {
    fc.assert(
      fc.property(price, price, (issuePrice, conversionPrice) => {
        const ratio = ratioOf(convertible({ originalIssuePrice: issuePrice, conversionPrice }));
        expect(ratio.times(D(conversionPrice)).minus(D(issuePrice)).abs().lt(D('1e-25'))).toBe(
          true,
        );
        expect(
          ratioOf(convertible({ originalIssuePrice: issuePrice, conversionPrice: issuePrice })).eq(
            ONE,
          ),
        ).toBe(true);
      }),
    );
  });

  it('accrued that converts adds to the numerator, and only then', () => {
    fc.assert(
      fc.property(price, price, positiveRate, (issuePrice, conversionPrice, annual) => {
        const accruing = (treatment: ConversionTerms['accruedOnConversion']): ConversionTerms =>
          convertible({
            effectiveFrom: '2025-09-30',
            originalIssuePrice: issuePrice,
            conversionPrice,
            dividendRate: annual,
            dividendForm: 'dividend_form.pik_accrete',
            compounding: 'compounding.none',
            dayCount: 'day_count.actual_365',
            accrualStartDate: '2025-09-30',
            accruedOnConversion: treatment,
          });
        const plain = ratioOf(convertible({ originalIssuePrice: issuePrice, conversionPrice }));
        // A year of simple accrual on actual/365 is the rate itself.
        const accrued = D(issuePrice).times(D(annual));
        const converts = ratioOf(accruing('accrued_on_conversion.converts'));
        expect(
          converts
            .times(D(conversionPrice))
            .minus(D(issuePrice).plus(accrued))
            .abs()
            .lt(D('1e-25')),
        ).toBe(true);
        expect(ratioOf(accruing('accrued_on_conversion.forfeited')).eq(plain)).toBe(true);
        expect(ratioOf(accruing('accrued_on_conversion.paid')).eq(plain)).toBe(true);
      }),
    );
  });

  it('as-converted shares are the shares times the ratio, and the words are a whole ratio or four decimals', () => {
    expect(asConvertedShares('400000', D('2')).toString()).toBe('800000');
    expect(conversionRatioWords(D('2'))).toBe('2:1');
    expect(conversionRatioWords(D('1.1000011'))).toBe('1.1000:1');
    expect(conversionRatioWords(D('0.99995'))).toBe('1.0000:1');
    // Whole at the ten places a ratio travels with is whole.
    expect(conversionRatioWords(D('1.99999999999'))).toBe('2:1');
    expect(() => asConvertedShares('-1', ONE)).toThrowError(CalcError);
  });
});

describe('the anti-dilution adjustment (docs/08 rule 15.4)', () => {
  const count = fc.integer({ min: 0, max: 50_000_000 }).map(String);
  const terms: fc.Arbitrary<AntiDilutionInput> = fc.record({
    conversionPrice: price,
    numerator: price,
    issue: fc.record({ shares: fc.integer({ min: 1, max: 50_000_000 }).map(String), price }),
    antiDilution: fc.constant('anti_dilution.weighted_average' as const),
    antiDilutionCountsPreferred: fc.boolean(),
    antiDilutionCountsOptions: fc.boolean(),
    antiDilutionCountsPool: fc.boolean(),
    antiDilutionCountsWarrants: fc.boolean(),
    commonOutstanding: count,
    preferredAsConverted: count,
    optionsOutstanding: count,
    unissuedPool: count,
    warrantsOutstanding: count,
    conversionPricePlaces: fc.option(fc.integer({ min: 0, max: 10 }), { nil: null }),
  });

  it('an issue at or above the price leaves the price, whatever the protection', () => {
    fc.assert(
      fc.property(
        terms,
        fc.constantFrom(
          'anti_dilution.weighted_average' as const,
          'anti_dilution.full_ratchet' as const,
        ),
        (c, kind) => {
          fc.pre(D(c.issue.price).gte(D(c.conversionPrice ?? '0')));
          const answer = antiDilutionAdjustment({ ...c, antiDilution: kind });
          expect(figure(answer.priceAfter).eq(D(c.conversionPrice ?? '0'))).toBe(true);
          expect(answer.adjusted).toBe(false);
        },
      ),
    );
  });

  it('a weighted average lies between the issue price and the price before, to half a unit of its place', () => {
    fc.assert(
      fc.property(terms, (c) => {
        const before = D(c.conversionPrice ?? '0');
        fc.pre(D(c.issue.price).lt(before));
        const exact = figure(
          antiDilutionAdjustment({ ...c, conversionPricePlaces: 10 }).priceAfter,
        );
        expect(exact.gte(D(c.issue.price).minus(D('5e-11')))).toBe(true);
        expect(exact.lte(before.plus(D('5e-11')))).toBe(true);
        const places = c.conversionPricePlaces ?? 10;
        const answer = antiDilutionAdjustment(c);
        if (answer.reason !== null) {
          // A price that rounds to nothing at the class's place is not a price.
          expect(answer.reason).toBe('instrument_not_modeled');
          return;
        }
        const half = D('0.5').div(D('10').pow(places));
        expect(
          figure(answer.priceAfter)
            .minus(exact)
            .abs()
            .lte(half.plus(D('5e-11'))),
        ).toBe(true);
        // A full ratchet never proposes more than a weighted average does.
        const ratchet = antiDilutionAdjustment({
          ...c,
          antiDilution: 'anti_dilution.full_ratchet',
          conversionPricePlaces: 10,
        });
        expect(figure(ratchet.priceAfter).lte(exact)).toBe(true);
      }),
    );
  });

  it('a weighted average never falls as the count before the issue grows', () => {
    fc.assert(
      fc.property(terms, count, (c, more) => {
        fc.pre(D(c.issue.price).lt(D(c.conversionPrice ?? '0')) && D(c.issue.price).gt(ZERO));
        const narrow = antiDilutionAdjustment({ ...c, conversionPricePlaces: null });
        const broad = antiDilutionAdjustment({
          ...c,
          conversionPricePlaces: null,
          commonOutstanding: D(c.commonOutstanding ?? '0')
            .plus(D(more))
            .toString(),
        });
        expect(figure(broad.priceAfter).gte(figure(narrow.priceAfter))).toBe(true);
        expect(figure(broad.countedBefore).eq(figure(narrow.countedBefore).plus(D(more)))).toBe(
          true,
        );
      }),
    );
  });

  it('the new ratio is the numerator over the proposed price', () => {
    fc.assert(
      fc.property(terms, (c) => {
        const answer = antiDilutionAdjustment(c);
        fc.pre(answer.reason === null);
        const ratio = figure(answer.ratio);
        expect(
          ratio
            .times(figure(answer.priceAfter))
            .minus(D(c.numerator ?? '0'))
            .abs()
            .lt(D('1e-20')),
        ).toBe(true);
      }),
    );
  });
});
