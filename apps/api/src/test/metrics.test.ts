import { describe, expect, it } from 'vitest';
import { D } from '@pb/calc';
import type { StatedTotals } from '@pb/calc';
import { lockedNavSeries, pooledPositionMetrics, positionMetrics } from '../portfolio/metrics.js';
import type { DatedPosition, FlowRow, ValuationRow } from '../portfolio/metrics.js';
import { NOTHING_POOLED } from './pools.js';

const mark = (periodEnd: string, fairValue: string, state = 'Locked'): ValuationRow => ({
  periodEnd,
  version: 1,
  state,
  fairValue,
  method: 'valuation_method.sponsor_mark',
});

const flow = (flowDate: string, flowType: string, amount: string): FlowRow => ({
  flowDate,
  flowType: `flow_type.${flowType}`,
  amount,
});

/** A position held with no statement of anybody's: what a case says nothing of. */
const position = (
  flows: FlowRow[],
  valuations: ValuationRow[],
  rest: Partial<DatedPosition> = {},
): DatedPosition => ({
  flows,
  statements: [],
  valuations,
  isActive: true,
  entryDate: '2020-01-15',
  entryDateBasis: 'stated',
  exitDate: null,
  ...rest,
});

const RULE = { quarters: 8, toleranceDays: 7 };

describe('pooledPositionMetrics: one answer for every pooled view', () => {
  it('gives a set with no position null figures and the insufficient_flows flag, never 0', () => {
    expect(pooledPositionMetrics([], '2025-06-30')).toEqual(NOTHING_POOLED);
  });

  it('keeps the real zero NAV of a realized set and the null NAV of an unmarked active one', () => {
    const flows = [
      flow('2020-01-15', 'contribution', '-100'),
      flow('2023-06-30', 'distribution', '150'),
    ];
    const realized = pooledPositionMetrics(
      [position(flows, [], { isActive: false })],
      '2025-06-30',
    );
    expect(realized.count).toBe(1);
    expect(realized.nav).toBe('0');
    expect(realized.invested).toBe('100');
    expect(realized.grossMoic).toBe('1.5');
    const unmarked = pooledPositionMetrics([position(flows.slice(0, 1), [])], '2025-06-30');
    expect(unmarked.count).toBe(1);
    expect(unmarked.nav).toBeNull();
    expect(unmarked.rvpi).toBeNull();
    expect(unmarked.tvpi).toBeNull();
    // Without the NAV, MOIC and IRR would be invented (CLAUDE.md rule 10): none, and the flag says why.
    expect(unmarked.grossMoic).toBeNull();
    expect(unmarked.grossIrr).toBeNull();
    expect(unmarked.irrFlag).toBe('no_valuation');
  });

  it('leaves the whole pool not calculable while one held position has no Locked mark', () => {
    const marked = position(
      [flow('2020-01-15', 'contribution', '-100')],
      [mark('2025-06-30', '180')],
    );
    const unmarked = position(
      [flow('2024-01-15', 'contribution', '-10'), flow('2024-07-30', 'distribution', '2')],
      [mark('2025-06-30', '9', 'Draft')],
    );
    const alone = pooledPositionMetrics([marked], '2025-06-30');
    expect(alone.nav).toBe('180');
    expect(alone.grossMoic).toBe('1.8');
    expect(alone.grossIrr).not.toBeNull();
    expect(alone.coverage).toBeNull();
    const pool = pooledPositionMetrics([marked, unmarked], '2025-06-30');
    // Counting the unmarked position as 0 would understate NAV by its value and invent MOIC.
    expect(pool.nav).toBeNull();
    expect(pool.tvpi).toBeNull();
    expect(pool.grossMoic).toBeNull();
    expect(pool.grossIrr).toBeNull();
    expect(pool.irrFlag).toBe('no_valuation');
    // What needs no NAV still shows.
    expect(pool.invested).toBe('110');
    expect(pool.dpi).toBe(D('2').div('110').toFixed(10).replace(/0+$/, ''));
    // And so does what the other position comes to, named as one of the two.
    expect(pool.coverage).toEqual({
      withoutValue: 1,
      withoutPayments: 0,
      withoutDistributions: 0,
      withoutDates: 0,
      multiplesOver: {
        count: 1,
        invested: '100',
        distributions: '0',
        nav: '180',
        dpi: '0',
        rvpi: '1.8',
        tvpi: '1.8',
        grossMoic: '1.8',
      },
      irrOver: { count: 1, grossIrr: alone.grossIrr, irrFlag: null },
    });
  });
});

describe('positionMetrics: a held position without a Locked mark', () => {
  it('shows no NAV, MOIC or IRR, never a figure as if NAV were 0', () => {
    const m = positionMetrics(
      position(
        [
          flow('2023-01-15', 'contribution', '-10000000'),
          flow('2024-07-30', 'distribution', '2000000'),
        ],
        [mark('2025-06-30', '9000000', 'Draft')],
      ),
      '2025-06-30',
    );
    // Held at the as-of date: the holding period runs from the first contribution to that date.
    expect(m.holdingPeriodYears).toBe(D('897').div('365').toFixed(10).replace(/0+$/, ''));
    expect(m.invested).toBe('10000000');
    expect(m.distributions).toBe('2000000');
    expect(m.nav).toBeNull();
    expect(m.grossMoic).toBeNull();
    expect(m.grossIrr).toBeNull();
    expect(m.irrFlag).toBe('no_valuation');
  });
});

describe('value and cash on one date (docs/08 section 2, decision 0042)', () => {
  const AS_OF = '2023-12-22';
  const paid = flow('2021-09-30', 'contribution', '-10000000');
  const marked = [mark('2023-09-30', '14400000')];
  /** The facts behind a value nothing moved since. */
  const still = (date: string, amount: string) => ({
    amount,
    date,
    countedFrom: date,
    paidInSince: '0',
    receivedSince: '0',
    usedUp: false,
  });

  it('takes money received since the last mark out of the value, so it is counted once', () => {
    const m = positionMetrics(
      position([paid, flow('2023-11-15', 'distribution', '2400000')], marked),
      AS_OF,
    );
    // 14.4m less 2.4m received: 12.0m, and (2.4 + 12.0) / 10 = 1.44, never (2.4 + 14.4) / 10.
    expect(m).toMatchObject({
      invested: '10000000',
      distributions: '2400000',
      nav: '12000000',
      navDate: '2023-09-30',
      grossMoic: '1.44',
      // Over the 730 days to the mark, on which nothing had come back yet: (1 + r)^2 = 1.44.
      grossIrr: '0.2',
      irrFlag: null,
      reported: { ...still('2023-09-30', '14400000'), receivedSince: '2400000' },
    });
  });

  it('holds money paid in since the last mark at what was paid, so a call is no loss', () => {
    const m = positionMetrics(
      position([paid, flow('2023-10-20', 'contribution', '-5000000')], marked),
      AS_OF,
    );
    expect(m).toMatchObject({
      invested: '15000000',
      nav: '19400000',
      grossMoic: '1.2933333333',
      grossIrr: '0.2',
      reported: { ...still('2023-09-30', '14400000'), paidInSince: '5000000' },
    });
  });

  it('shows nothing left, and says so, once more came back than the last mark', () => {
    const m = positionMetrics(
      position(
        [paid, flow('2023-09-30', 'distribution', '14400000')],
        [mark('2023-06-30', '14000000')],
      ),
      AS_OF,
    );
    expect(m).toMatchObject({
      nav: '0',
      navDate: '2023-06-30',
      grossMoic: '1.44',
      grossIrr: '0.2',
      reported: { ...still('2023-06-30', '14000000'), receivedSince: '14400000', usedUp: true },
    });
  });

  it('counts a mark given for the first payment from that payment', () => {
    const m = positionMetrics(
      position([flow('2023-10-05', 'contribution', '-10000000')], [mark('2023-09-30', '10000000')]),
      AS_OF,
    );
    expect(m).toMatchObject({
      nav: '10000000',
      navDate: '2023-09-30',
      grossMoic: '1',
      reported: { ...still('2023-09-30', '10000000'), countedFrom: '2023-10-05' },
    });
  });

  it('has no mark behind the zero of a realized position, nor behind a value there is not', () => {
    const exited = positionMetrics(
      position([paid, flow('2023-10-31', 'distribution', '15000000')], marked, {
        isActive: false,
        exitDate: '2023-10-31',
      }),
      AS_OF,
    );
    expect(exited).toMatchObject({ nav: '0', navDate: null, reported: null, grossMoic: '1.5' });
    expect(positionMetrics(position([paid], []), AS_OF)).toMatchObject({
      nav: null,
      navDate: null,
      reported: null,
    });
  });

  it('gives a position and a pool that holds it alone one answer, whatever its state', () => {
    const said = (paidIn: string) => ({
      asOf: '2023-09-30',
      source: 'capital_account' as const,
      paidIn,
      cost: null,
      distributions: '0',
      recallable: null,
      unfunded: null,
    });
    const cases: [string, FlowRow[], ValuationRow[], boolean, StatedTotals[]?][] = [
      ['marked', [paid], marked, true],
      ['received since', [paid, flow('2023-11-15', 'interest', '2400000')], marked, true],
      ['called since', [paid, flow('2023-10-20', 'contribution', '-5000000')], marked, true],
      ['a fee since', [paid, flow('2023-10-20', 'fee', '-100000')], marked, true],
      ['used up', [paid, flow('2023-11-15', 'distribution', '15000000')], marked, true],
      ['written off', [paid], [mark('2023-09-30', '0')], true],
      ['unmarked', [paid], [], true],
      ['realized', [paid, flow('2022-09-30', 'distribution', '12000000')], marked, false],
      ['nothing yet', [], [], true],
      ['closed today', [flow(AS_OF, 'contribution', '-1000')], [mark(AS_OF, '1000')], true],
      ['known as totals', [], marked, true, [said('12000000')]],
      ['no payment known', [], marked, true],
    ];
    for (const [name, flows, valuations, isActive, statements = []] of cases) {
      const held = position(flows, valuations, { isActive, statements });
      const alone = positionMetrics(held, AS_OF);
      const pool = pooledPositionMetrics([held], AS_OF);
      expect(
        [pool.invested, pool.distributions, pool.nav, pool.grossMoic, pool.grossIrr, pool.irrFlag],
        name,
      ).toEqual([
        alone.invested,
        alone.distributions,
        alone.nav,
        alone.grossMoic,
        alone.grossIrr,
        alone.irrFlag,
      ]);
    }
    // A write-off has paid in and nothing else: no rate, and the flag says why on both.
    expect(positionMetrics(position([paid], [mark('2023-09-30', '0')]), AS_OF).irrFlag).toBe(
      'same_sign',
    );
  });

  it('pools each value on its own date', () => {
    // 100 to 144 over two years to September, and 100 to 120 over one year to June: 20% each,
    // so 20% together, whatever day the page is opened on.
    const pool = [
      position(
        [
          flow('2021-09-30', 'contribution', '-100'),
          // After the September mark: out of the value, and not in the rate.
          flow('2023-11-15', 'distribution', '24'),
        ],
        [mark('2023-09-30', '144')],
      ),
      position([flow('2022-06-30', 'contribution', '-100')], [mark('2023-06-30', '120')]),
    ];
    for (const asOf of ['2023-11-15', AS_OF])
      expect(pooledPositionMetrics(pool, asOf), asOf).toMatchObject({
        invested: '200',
        distributions: '24',
        // 120 left of the first and 120 of the second.
        nav: '240',
        grossMoic: '1.32',
        grossIrr: '0.2',
      });
  });
});

describe('lockedNavSeries: the NAV date rule at every quarter end', () => {
  /** A position held from entry until exit, with its valuation versions. */
  const held = (
    valuations: ValuationRow[],
    entryDate = '2020-01-15',
    exitDate: string | null = null,
    flows: FlowRow[] = [],
  ) => position(flows, valuations, { entryDate, exitDate });

  it('folds marks a few days off the quarter end into that quarter end', () => {
    const shifted = held([mark('2025-03-28', '10'), mark('2025-06-27', '11')]);
    const calendar = held([mark('2025-03-31', '20.5'), mark('2025-06-30', '21')]);
    expect(lockedNavSeries([shifted, calendar], '2025-06-30', RULE)).toEqual([
      { periodEnd: '2025-03-31', value: '30.5' },
      { periodEnd: '2025-06-30', value: '32' },
    ]);
  });

  it('carries a held position at its latest Locked mark, as the NAV tile does, never dropping it', () => {
    // A sponsor that missed Q2 (stale) and one that reported Q1 a few days late (2025-04-03).
    const stale = held([mark('2025-03-31', '46')]);
    const late = held([mark('2025-04-03', '5')]);
    const current = held([mark('2025-03-31', '10'), mark('2025-06-30', '12')]);
    expect(lockedNavSeries([stale, late, current], '2025-06-30', RULE)).toEqual([
      { periodEnd: '2025-03-31', value: '61' },
      { periodEnd: '2025-06-30', value: '63' },
    ]);
  });

  it('brings an earlier mark to the quarter end by the cash since, and leaves later cash out', () => {
    // Marked at 46 for March and not since. June: 6 received and 10 called, so 50. September:
    // 60 received, more than is left, so nothing. The July flow is not June's.
    const stale = held([mark('2025-03-31', '46')], '2020-01-15', null, [
      flow('2020-01-15', 'contribution', '-40'),
      flow('2025-04-30', 'distribution', '6'),
      flow('2025-06-30', 'contribution', '-10'),
      flow('2025-07-15', 'distribution', '60'),
    ]);
    expect(lockedNavSeries([stale], '2025-09-30', RULE)).toEqual([
      { periodEnd: '2025-03-31', value: '46' },
      { periodEnd: '2025-06-30', value: '50' },
      { periodEnd: '2025-09-30', value: '0' },
    ]);
  });

  it('counts the cash between a mark and its quarter end once, whichever side of it the mark is dated', () => {
    // A few days early: the call of the 29th is after the sponsor's close, and before the quarter
    // end. A few days late: the mark already holds the call of the 2nd.
    const early = held([mark('2025-06-27', '10')], '2020-01-15', null, [
      flow('2020-01-15', 'contribution', '-9'),
      flow('2025-06-29', 'contribution', '-1'),
    ]);
    const late = held([mark('2025-07-03', '20')], '2020-01-15', null, [
      flow('2020-01-15', 'contribution', '-15'),
      flow('2025-07-02', 'contribution', '-4'),
    ]);
    expect(lockedNavSeries([early], '2025-07-05', RULE)).toEqual([
      { periodEnd: '2025-06-30', value: '11' },
    ]);
    expect(lockedNavSeries([late], '2025-07-05', RULE)).toEqual([
      { periodEnd: '2025-06-30', value: '20' },
    ]);
  });

  it('leaves a quarter not calculable while a position held then has no Locked mark at all', () => {
    const marked = held([mark('2025-03-31', '10'), mark('2025-06-30', '12')]);
    // Entered in February, first marked at June 30: at March 31 it was held with no mark.
    const newDeal = held([mark('2025-06-30', '7')], '2025-02-10');
    expect(lockedNavSeries([marked, newDeal], '2025-06-30', RULE)).toEqual([
      { periodEnd: '2025-03-31', value: null },
      { periodEnd: '2025-06-30', value: '19' },
    ]);
  });

  it('leaves a quarter open for a position that nobody says when it was bought', () => {
    const marks = [mark('2025-03-31', '30')];
    const steady = held([mark('2024-12-31', '10'), mark('2025-03-31', '11')]);
    const firstKnown = { entryDate: '2025-03-31', entryDateBasis: 'first_on_record' };
    const stated: StatedTotals[] = [
      {
        asOf: '2025-03-31',
        source: 'schedule',
        paidIn: '25',
        cost: null,
        distributions: '0',
        recallable: null,
        unfunded: null,
      },
    ];
    // Known from a schedule of March alone: it may have been held in December, at a value nobody
    // gave, so 10 is not what the book was worth then, and it did not grow to 41 in a quarter.
    const open = [
      { periodEnd: '2024-12-31', value: null },
      { periodEnd: '2025-03-31', value: '41' },
    ];
    for (const statements of [stated, []])
      expect(
        lockedNavSeries(
          [steady, position([], marks, { ...firstKnown, statements })],
          '2025-06-29',
          RULE,
        ),
      ).toEqual(open);
    // While every payment is on record the first of them is the day it was bought.
    const paid = position([flow('2025-02-10', 'contribution', '-25')], marks, {
      ...firstKnown,
      entryDate: '2025-02-10',
    });
    expect(lockedNavSeries([steady, paid], '2025-06-29', RULE)).toEqual([
      { periodEnd: '2024-12-31', value: '10' },
      { periodEnd: '2025-03-31', value: '41' },
    ]);
  });

  it('counts a position only at the quarter ends it was held at', () => {
    const exited = held(
      [mark('2024-12-31', '50'), mark('2025-03-31', '55')],
      '2020-01-15',
      '2025-05-10',
    );
    const entered = held([mark('2025-06-30', '8')], '2025-04-20');
    const steady = held([
      mark('2024-12-31', '1'),
      mark('2025-03-31', '2'),
      mark('2025-06-30', '3'),
    ]);
    expect(lockedNavSeries([exited, entered, steady], '2025-06-30', RULE)).toEqual([
      { periodEnd: '2024-12-31', value: '51' },
      { periodEnd: '2025-03-31', value: '57' },
      { periodEnd: '2025-06-30', value: '11' },
    ]);
  });

  it('counts Locked marks on or before the as-of date only, and ends at its last quarter end', () => {
    const set = held([
      mark('2025-03-31', '1', 'Draft'),
      mark('2025-03-31', '2', 'Reopened'),
      mark('2025-03-31', '3'),
      // Reports for 2025-06-30, but is dated after the as-of date.
      mark('2025-07-02', '4'),
    ]);
    expect(lockedNavSeries([set], '2025-07-01', RULE)).toEqual([
      { periodEnd: '2025-03-31', value: '3' },
      { periodEnd: '2025-06-30', value: '3' },
    ]);
    // Before the first quarter end a mark reports for, there is no point at all.
    expect(lockedNavSeries([held([mark('2025-06-27', '8')])], '2025-06-28', RULE)).toEqual([]);
  });

  it('takes the later of two marks that report for the same quarter, and a mark off any quarter end from the next one', () => {
    expect(
      lockedNavSeries(
        [held([mark('2025-06-27', '10'), mark('2025-06-30', '12')])],
        '2025-06-30',
        RULE,
      ),
    ).toEqual([{ periodEnd: '2025-06-30', value: '12' }]);
    expect(lockedNavSeries([held([mark('2025-05-15', '7')])], '2025-09-30', RULE)).toEqual([
      { periodEnd: '2025-06-30', value: '7' },
      { periodEnd: '2025-09-30', value: '7' },
    ]);
  });

  it('keeps the latest configured number of points, oldest first', () => {
    const set = held(
      ['2024-09-30', '2024-12-31', '2025-03-31', '2025-06-30'].map((d, i) =>
        mark(d, String(i + 1)),
      ),
    );
    expect(lockedNavSeries([set], '2025-06-30', { quarters: 2, toleranceDays: 7 })).toEqual([
      { periodEnd: '2025-03-31', value: '3' },
      { periodEnd: '2025-06-30', value: '4' },
    ]);
    expect(lockedNavSeries([set], '2025-06-30', { quarters: 0, toleranceDays: 7 })).toEqual([]);
  });
});
