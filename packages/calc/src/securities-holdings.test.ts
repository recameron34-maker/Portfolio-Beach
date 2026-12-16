import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  CAPITAL_EVENT_KINDS,
  CAPITAL_EVENT_ORDER,
  CalcError,
  D,
  ZERO,
  costPerShare,
  holdingFindings,
  holdingsOnDate,
  ownershipOnDate,
  restatedForSplits,
  sharesOutstanding,
  splitFindings,
  tableTieOut,
} from './index.js';
import { heldAsItTravels } from './decimal.js';
import type {
  CapitalEvent,
  CapitalTable,
  Decimal,
  HoldingMovement,
  OwnershipInput,
  OwnershipTerms,
  SecurityClassRecord,
} from './index.js';

/*
 * Securities held in a company, rules 15.5, 15.6 and 15.10 (docs/08 section 15, decision 0035).
 * The worked examples are the golden files (fixtures 39, 40 and 44); here are the properties each
 * rule lists, and the refusals a typed caller can still reach.
 */

const K = 'capital_event_kind.';
const T = 'security_type.';
const AS_OF = '2026-09-30';
const TABLE_DATE = '2025-12-31';

const event = (
  key: string,
  eventDate: string,
  kind: string,
  classId: string | null,
  more: Partial<CapitalEvent> = {},
): CapitalEvent => ({ key, eventDate, eventKind: `${K}${kind}`, classId, ...more });

const table = (
  lines: Record<string, string>,
  pool: string | null,
  asOfDate = TABLE_DATE,
  isComplete = true,
): CapitalTable => ({
  asOfDate,
  isComplete,
  reservedUnissuedOptions: pool,
  lines: Object.entries(lines).map(([classId, outstanding]) => ({ classId, outstanding })),
});

const movement = (
  key: string,
  movementDate: string,
  kind: string,
  classId: string,
  shares: string,
  cost: string,
  heldVia = 'held_via.direct',
): HoldingMovement => ({
  key,
  classId,
  movementDate,
  movementKind: `movement_kind.${kind}`,
  heldVia,
  shares,
  cost,
});

/** A count as the record holds it: up to eight places. */
const count = (most: number): fc.Arbitrary<string> =>
  fc
    .bigInt({ min: 1n, max: BigInt(most) * 100_000_000n })
    .map((n) => D(n.toString()).div(1e8).toFixed());
const whole = (least: number, most: number): fc.Arbitrary<string> =>
  fc.integer({ min: least, max: most }).map(String);
const factor = fc.integer({ min: 1, max: 12 }).map(String);
const day = fc
  .integer({ min: 1, max: 270 })
  .map((n) => new Date(Date.UTC(2026, 0, n)).toISOString().slice(0, 10));

const counts = (answer: { classes: { classId: string; outstanding: Decimal }[] }) =>
  Object.fromEntries(
    answer.classes.map((row) => [row.classId, heldAsItTravels(row.outstanding).toFixed()]),
  );
const same = (a: Decimal | null, b: Decimal | null): boolean =>
  a !== null && b !== null && heldAsItTravels(a).eq(heldAsItTravels(b));

const refusal = (run: () => unknown): string | null => {
  try {
    run();
  } catch (error) {
    if (error instanceof CalcError) return error.code;
    throw error;
  }
  return null;
};

describe('the order of events (docs/08 rule 15.5)', () => {
  it('holds every kind of the taxonomy once, the kinds that change a count first', () => {
    expect([...CAPITAL_EVENT_ORDER].sort()).toEqual([...CAPITAL_EVENT_KINDS].sort());
    expect(new Set(CAPITAL_EVENT_ORDER).size).toBe(CAPITAL_EVENT_KINDS.length);
    expect(CAPITAL_EVENT_ORDER.indexOf(`${K}split`)).toBeLessThan(
      CAPITAL_EVENT_ORDER.indexOf(`${K}pool_change`),
    );
  });
});

describe('shares outstanding on a date (docs/08 rule 15.5)', () => {
  const stack = fc.record({ common: count(5_000_000), preferred: count(1_000_000) });

  it('no events gives the table', () => {
    fc.assert(
      fc.property(stack, count(500_000), (lines, pool) => {
        const answer = sharesOutstanding({ asOf: AS_OF, tables: [table(lines, pool)], events: [] });
        expect(counts(answer)).toEqual({
          common: D(lines.common).toFixed(),
          preferred: D(lines.preferred).toFixed(),
        });
        expect(answer.pool?.toFixed()).toBe(D(pool).toFixed());
        expect(answer.findings).toEqual([]);
      }),
    );
  });

  it('an issue and a cancellation of the same count give the table', () => {
    fc.assert(
      fc.property(stack, count(900_000), day, day, (lines, shares, first, second) => {
        const answer = sharesOutstanding({
          asOf: AS_OF,
          tables: [table(lines, '0')],
          events: [
            event('issue', first, 'issuance', 'common', { shares }),
            event('cancel', second, 'cancellation', 'common', { shares: `-${shares}` }),
          ],
        });
        expect(counts(answer).common).toBe(D(lines.common).toFixed());
      }),
    );
  });

  it('a split and its inverse give the table', () => {
    fc.assert(
      fc.property(stack, factor, factor, day, (lines, from, to, when) => {
        const answer = sharesOutstanding({
          asOf: AS_OF,
          tables: [table(lines, '0')],
          events: [
            event('split', when, 'split', 'common', { splitFrom: from, splitTo: to, sequence: 1 }),
            event('back', when, 'split', 'common', { splitFrom: to, splitTo: from, sequence: 2 }),
          ],
        });
        expect(counts(answer).common).toBe(D(lines.common).toFixed());
      }),
    );
  });

  it('the order the events arrive in changes nothing', () => {
    const events = [
      event('issue-c', '2026-02-15', 'issuance', 'series-c', { shares: '200000' }),
      event('grant', '2026-03-01', 'option_grant', 'options', { shares: '100000' }),
      event('exercise', '2026-05-01', 'option_exercise', 'options', {
        shares: '-10000',
        counterClassId: 'common',
        counterShares: '10000',
      }),
      event('split', '2026-05-01', 'split', 'common', { splitFrom: '1', splitTo: '2' }),
      event('pool', '2026-05-01', 'pool_change', null, { poolAfter: '75000' }),
    ];
    const tables = [table({ common: '990000', options: '160000' }, '150000')];
    const inOrder = sharesOutstanding({ asOf: AS_OF, tables, events });
    fc.assert(
      fc.property(fc.shuffledSubarray(events, { minLength: events.length }), (shuffled) => {
        const answer = sharesOutstanding({ asOf: AS_OF, tables, events: shuffled });
        expect(counts(answer)).toEqual(counts(inOrder));
        expect(answer.pool?.toFixed()).toBe('75000');
      }),
    );
    // The exercise comes before the split of its date: (990,000 + 10,000) x 2.
    expect(counts(inOrder).common).toBe('2000000');
  });

  it('a table rolled to a date ties to itself, and a count that differs is reported by its class', () => {
    fc.assert(
      fc.property(stack, count(100_000), count(50_000), (lines, issued, off) => {
        const events = [event('issue', '2026-03-31', 'issuance', 'preferred', { shares: issued })];
        const tables = [table(lines, '1000')];
        const rolledTo = sharesOutstanding({ asOf: AS_OF, tables, events });
        const stated = counts(rolledTo);
        const tie = (lines2: Record<string, string>) =>
          tableTieOut({
            staged: table(lines2, '1000', AS_OF),
            toleranceShares: '0',
            tables,
            events,
          });
        expect(tie(stated).ties).toBe(true);
        const differs = tie({ ...stated, common: D(lines.common).plus(off).toFixed() });
        expect(differs.ties).toBe(false);
        expect(differs.differences.map((row) => row.classId)).toEqual(['common']);
        expect(differs.differences[0]?.difference.toFixed()).toBe(D(off).toFixed());
      }),
    );
  });
});

describe('our holding on a date (docs/08 rule 15.5)', () => {
  it('no holding is ever negative without a finding saying so, and look-through is a part of the vehicle', () => {
    const signedCount = fc.tuple(fc.boolean(), count(10_000));
    fc.assert(
      fc.property(
        fc.array(fc.tuple(signedCount, fc.boolean(), day), { minLength: 1, maxLength: 8 }),
        fc.integer({ min: 1, max: 100_000_000 }),
        (moves, part) => {
          const movements = moves.map(([[buys, shares], viaVehicle, when], n) =>
            movement(
              `m-${String(n)}`,
              when,
              buys ? 'purchase' : 'sale',
              'common',
              buys ? shares : `-${shares}`,
              '0',
              viaVehicle ? 'held_via.vehicle' : 'held_via.direct',
            ),
          );
          const holdings = holdingsOnDate({
            asOf: AS_OF,
            movements,
            vehicleInterests: [
              { asOfDate: '2025-12-31', shareOfVehicle: D(String(part)).div(1e8).toFixed() },
            ],
          });
          const [row] = holdings.classes;
          if (row === undefined) throw new Error('a movement gives a holding');
          const found = holdingFindings(holdings, null).map((finding) => finding.shares?.toFixed());
          const below = [row.direct, row.viaVehicle].filter((held) => held.lt(ZERO));
          expect(found).toEqual(below.map((held) => held.toFixed()));
          // Our part of what the vehicle holds is never more of it than the vehicle's own.
          expect(row.lookThrough?.abs().lte(row.viaVehicle.abs())).toBe(true);
          expect(row.held?.eq(row.direct.plus(row.lookThrough ?? ZERO))).toBe(true);
        },
      ),
    );
  });
});

const converting = (effectiveFrom: string, price: string, issue: string): OwnershipTerms => ({
  effectiveFrom,
  originalIssuePrice: issue,
  preferenceBase: 'preference_base.issue_price',
  preferenceStatedAmount: null,
  dividendRate: '0',
  dividendForm: null,
  dividendElectionDefault: null,
  dividendCumulative: null,
  compounding: null,
  dayCount: null,
  accrualStartDate: null,
  firstCompoundingDate: null,
  conversionPrice: price,
  conversionRatioStated: null,
  conversionNumerator: 'conversion_numerator.issue_price',
  accruedOnConversion: null,
  convertible: true,
  underlyingClassId: 'common',
  saleConversionPrice: null,
});
const plain = (effectiveFrom: string, underlyingClassId: string | null = null): OwnershipTerms => ({
  ...converting(effectiveFrom, '1', '1'),
  originalIssuePrice: null,
  preferenceBase: null,
  dividendRate: null,
  conversionPrice: null,
  conversionNumerator: null,
  convertible: null,
  underlyingClassId,
});

describe('fully diluted shares and ownership (docs/08 rule 15.6)', () => {
  const classes = (price: string, issue: string): SecurityClassRecord<OwnershipTerms>[] => [
    { id: 'common', securityType: `${T}common`, versions: [plain('2020-01-31')] },
    {
      id: 'preferred',
      securityType: `${T}preferred`,
      versions: [converting('2024-01-31', price, issue)],
    },
    { id: 'options', securityType: `${T}option`, versions: [plain('2024-01-31', 'common')] },
  ];
  /** A stack with whole counts, a preferred class at any ratio, and a holding inside each class. */
  const stack = fc
    .record({
      common: fc.integer({ min: 1, max: 5_000_000 }),
      preferred: fc.integer({ min: 0, max: 1_000_000 }),
      options: fc.integer({ min: 0, max: 500_000 }),
      pool: fc.integer({ min: 0, max: 500_000 }),
      price: fc.integer({ min: 1, max: 5_000 }),
      issue: fc.integer({ min: 1, max: 5_000 }),
      ours: fc.tuple(fc.nat(1000), fc.nat(1000), fc.nat(1000)),
    })
    .map(({ common, preferred, options, pool, price, issue, ours }): OwnershipInput => {
      const part = (of: number, thousandths: number): number =>
        Math.floor((of * thousandths) / 1000);
      const held: [string, number][] = [
        ['common', part(common, ours[0])],
        ['preferred', part(preferred, ours[1])],
        ['options', part(options, ours[2])],
      ];
      return {
        asOf: AS_OF,
        classes: classes(D(String(price)).div(100).toFixed(), D(String(issue)).div(100).toFixed()),
        tables: [
          table(
            { common: String(common), preferred: String(preferred), options: String(options) },
            String(pool),
          ),
        ],
        events: [],
        movements: held
          .filter(([, shares]) => shares > 0)
          .map(([classId, shares]) =>
            movement(`buy-${classId}`, '2026-01-31', 'purchase', classId, String(shares), '0'),
          ),
        vehicleInterests: [],
      };
    });

  it('each fraction is between 0 and 1, and fully diluted is at least the as-converted total', () => {
    fc.assert(
      fc.property(stack, (input) => {
        const { asConverted, fullyDiluted, findings } = ownershipOnDate(input);
        expect(findings).toEqual([]);
        for (const measure of [asConverted, fullyDiluted]) {
          expect(measure.reason).toBeNull();
          expect(measure.ownership?.gte(ZERO) && measure.ownership.lte(1)).toBe(true);
        }
        expect(fullyDiluted.total?.gte(asConverted.total ?? ZERO)).toBe(true);
      }),
    );
  });

  it('adding to the pool never raises ownership, and leaves the as-converted fraction', () => {
    fc.assert(
      fc.property(stack, whole(1, 500_000), (input, more) => {
        const before = ownershipOnDate(input);
        const poolAfter = D(before.pool ?? ZERO)
          .plus(more)
          .toFixed();
        const after = ownershipOnDate({
          ...input,
          events: [event('pool', '2026-06-30', 'pool_change', null, { poolAfter })],
        });
        expect(after.fullyDiluted.ownership?.lte(before.fullyDiluted.ownership ?? ZERO)).toBe(true);
        expect(same(after.asConverted.ownership, before.asConverted.ownership)).toBe(true);
      }),
    );
  });

  it('a grant from the pool leaves fully diluted unchanged', () => {
    fc.assert(
      fc.property(stack, fc.nat(1000), (input, thousandths) => {
        const before = ownershipOnDate(input);
        const pool = before.pool ?? ZERO;
        const shares = pool.times(thousandths).div(1000).toDecimalPlaces(0, 1).toFixed();
        const after = ownershipOnDate({
          ...input,
          events: [event('grant', '2026-06-30', 'option_grant', 'options', { shares })],
        });
        expect(same(after.fullyDiluted.total, before.fullyDiluted.total)).toBe(true);
        expect(same(after.asConverted.total, before.asConverted.total)).toBe(true);
        expect(after.pool?.toFixed()).toBe(pool.minus(shares).toFixed());
      }),
    );
  });

  it('a split of common, of the options over it and of the pool leaves both fractions', () => {
    fc.assert(
      fc.property(stack, factor, factor, (input, from, to) => {
        const before = ownershipOnDate(input);
        const by = { splitFrom: from, splitTo: to };
        const ours = (classId: string): Decimal =>
          before.classes.find((row) => row.classId === classId)?.ours ?? ZERO;
        const splitOf = (classId: string): HoldingMovement[] => {
          const more = ours(classId).times(to).div(from).minus(ours(classId));
          return more.isZero()
            ? []
            : [movement(`split-${classId}`, '2026-06-30', 'split', classId, more.toFixed(), '0')];
        };
        const events = [
          event('split-common', '2026-06-30', 'split', 'common', by),
          event('split-options', '2026-06-30', 'split', 'options', by),
          event('pool', '2026-06-30', 'pool_change', null, {
            poolAfter: D(before.pool ?? ZERO)
              .times(to)
              .div(from)
              .toFixed(),
          }),
        ];
        expect(splitFindings({ classes: input.classes, events })).toEqual([]);
        const after = ownershipOnDate({
          ...input,
          events,
          movements: [...input.movements, ...splitOf('common'), ...splitOf('options')],
        });
        // To eight places: our split movement and the pool's notice are stated at the places a
        // record holds, the roll at full precision.
        const close = (a: Decimal | null, b: Decimal | null): boolean =>
          a !== null && b !== null && a.minus(b).abs().lt('0.00000001');
        expect(close(after.asConverted.ownership, before.asConverted.ownership)).toBe(true);
        expect(close(after.fullyDiluted.ownership, before.fullyDiluted.ownership)).toBe(true);
      }),
    );
  });

  it('refuses a record that names a class it does not hold', () => {
    const input: OwnershipInput = {
      asOf: AS_OF,
      classes: classes('1', '1'),
      tables: [table({ common: '1', warrants: '1' }, '0')],
      events: [],
      movements: [],
      vehicleInterests: [],
    };
    expect(refusal(() => ownershipOnDate(input))).toBe('invalid_securities_input');
  });
});

describe('cost per share and value to cost (docs/08 rule 15.10)', () => {
  const cents = (most: number): fc.Arbitrary<string> =>
    fc.integer({ min: 1, max: most * 100 }).map((n) => D(String(n)).div(100).toFixed(2));
  const purchases = fc.array(fc.tuple(whole(1, 100_000), cents(5_000_000), day), {
    minLength: 1,
    maxLength: 5,
  });
  const bought = (rows: [string, string, string][]): HoldingMovement[] =>
    rows.map(([shares, cost, when], n) =>
      movement(`buy-${String(n)}`, when, 'purchase', 'series', shares, cost),
    );
  const cost = (movements: HoldingMovement[], events: CapitalEvent[] = []) =>
    costPerShare({
      asOf: AS_OF,
      classId: 'series',
      movements,
      events,
      vehicleInterests: [],
      valuePerShare: { value: '10', reason: null },
    });

  it('the average times the shares held is the cost', () => {
    fc.assert(
      fc.property(purchases, (rows) => {
        const answer = cost(bought(rows));
        if (answer.averageCost === null || answer.held === null)
          throw new Error('a purchase is held');
        expect(same(answer.averageCost.times(answer.held), answer.cost)).toBe(true);
        expect(same(answer.valueToCost?.times(answer.averageCost) ?? null, D('10'))).toBe(true);
      }),
    );
  });

  it('shares paid as a dividend never raise the average', () => {
    fc.assert(
      fc.property(purchases, whole(1, 50_000), (rows, paid) => {
        const before = cost(bought(rows));
        const after = cost([
          ...bought(rows),
          movement('pik', '2026-09-30', 'pik_shares', 'series', paid, '0'),
        ]);
        expect(after.averageCost?.lte(before.averageCost ?? ZERO)).toBe(true);
        expect(after.cost?.eq(before.cost ?? ZERO)).toBe(true);
      }),
    );
  });

  it('a split leaves the cost and divides the price', () => {
    fc.assert(
      fc.property(purchases, factor, factor, (rows, from, to) => {
        const before = cost(bought(rows));
        const held = before.held ?? ZERO;
        const more = held.times(to).div(from).minus(held);
        const split = event('split', '2026-09-30', 'split', 'series', {
          splitFrom: from,
          splitTo: to,
        });
        const after = cost(
          more.isZero()
            ? bought(rows)
            : [
                ...bought(rows),
                movement('split', '2026-09-30', 'split', 'series', more.toFixed(), '0'),
              ],
          [split],
        );
        expect(after.cost?.eq(before.cost ?? ZERO)).toBe(true);
        after.purchases.forEach((purchase, n) => {
          const was = before.purchases[n];
          if (was === undefined) throw new Error('the same purchases');
          expect(purchase.pricePaid.eq(was.pricePaid)).toBe(true);
          expect(same(purchase.restatedPrice, was.pricePaid.times(from).div(to))).toBe(true);
          expect(same(purchase.restatedShares, was.shares.times(to).div(from))).toBe(true);
        });
      }),
    );
  });
});

describe('terms restated for splits (docs/08 rule 15.5)', () => {
  it('a split and its inverse give the terms back, and a later version is left as it states', () => {
    fc.assert(
      fc.property(factor, factor, (from, to) => {
        const answer = restatedForSplits({
          asOf: AS_OF,
          versions: [
            { effectiveFrom: '2024-01-31', originalIssuePrice: '25.00', conversionPrice: '12.50' },
            { effectiveFrom: '2026-08-31', originalIssuePrice: '7.00', conversionPrice: '3.00' },
          ],
          events: [
            event('split', '2026-03-31', 'split', 'series', { splitFrom: from, splitTo: to }),
            event('back', '2026-06-30', 'split', 'series', { splitFrom: to, splitTo: from }),
          ],
          underlyingEvents: [
            event('under', '2026-03-31', 'split', 'common', { splitFrom: from, splitTo: to }),
            event('under-back', '2026-06-30', 'split', 'common', { splitFrom: to, splitTo: from }),
          ],
        });
        expect(answer.versions?.map((version) => D(version.originalIssuePrice).toFixed())).toEqual([
          '25',
          '7',
        ]);
        expect(answer.versions?.map((version) => D(version.conversionPrice).toFixed())).toEqual([
          '12.5',
          '3',
        ]);
      }),
    );
  });
});
