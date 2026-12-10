import { describe, expect, it } from 'vitest';
import { D, exposureAgainstRanges, pacingByVintage } from '@pb/calc';
import { EXPOSURE_DIMENSIONS, pacingConfig, pacingPlanFor } from '@pb/contracts';
import pacingJson from '../../../config/pacing.json' with { type: 'json' };
import { generateDataset } from './generate.js';
import { activePositions, latestLockedMark } from './marks.js';

/*
 * config/pacing.json against the book the prototype is seeded with (docs/04 M17, decision 0033):
 * its synthetic plan and ranges must suit that book, so the pacing view has every state to show.
 * The states are checked, not the amounts: the amounts are the rule's (docs/08 section 14).
 */

const config = pacingConfig.parse(pacingJson);
const dataset = generateDataset({ profile: 'small', seed: 42 });
/** The currency the seeded record holds every amount in (the column's default). */
const BOOK_CURRENCY = 'USD';

describe('config/pacing.json suits the seeded book', () => {
  it('plans for vehicles the book holds, by name, and each state of a plan year is there', () => {
    const vintageOf = new Map(dataset.sponsorFunds.map((fund) => [fund.id, fund.vintage]));
    expect(config.plans.length).toBeGreaterThan(0);
    for (const entry of config.plans) {
      const vehicle = dataset.vehicles.find((v) => v.name === entry.vehicle);
      expect(vehicle, entry.vehicle).toBeDefined();
      expect(entry.currency).toBe(BOOK_CURRENCY);
      const commitments = dataset.commitments
        .filter((c) => c.vehicleId === vehicle!.id)
        .map((c) => ({
          vintage: vintageOf.get(c.sponsorFundId) ?? null,
          amount: c.amount,
          currency: BOOK_CURRENCY,
        }));
      expect(commitments.length, entry.vehicle).toBeGreaterThan(0);
      const answer = pacingByVintage({
        currency: BOOK_CURRENCY,
        commitments,
        plan: pacingPlanFor(config, entry.vehicle),
      });
      const shares = answer.years.flatMap((y) =>
        y.shareOfPlan === null ? [] : [D(y.shareOfPlan)],
      );
      expect(
        shares.some((s) => s.gt(1)),
        'a year over its plan',
      ).toBe(true);
      expect(
        shares.some((s) => s.gt(0) && s.lt(1)),
        'a year under its plan',
      ).toBe(true);
      expect(
        shares.some((s) => s.isZero()),
        'a plan year with nothing committed',
      ).toBe(true);
      const reasons = answer.years.map((y) => y.reason);
      expect(reasons, 'a year with commitments and no plan').toContain('no_plan');
      expect(reasons, 'a year planned at zero').toContain('zero_plan');
      expect(answer.total.shareOfPlan).not.toBeNull();
    }
    // A vehicle that commits to funds and has no plan shows its years with the plan missing.
    const planned = new Set(config.plans.map((plan) => plan.vehicle));
    const unplanned = dataset.vehicles.filter(
      (v) => !planned.has(v.name) && dataset.commitments.some((c) => c.vehicleId === v.id),
    );
    expect(unplanned.length).toBeGreaterThan(0);
  });

  it('sets ranges the held NAV of the book sits inside, outside and beside', () => {
    const company = new Map(dataset.portfolioCompanies.map((c) => [c.id, c]));
    for (const dimension of EXPOSURE_DIMENSIONS) {
      const held = new Map<string, ReturnType<typeof D>>();
      for (const position of activePositions(dataset)) {
        const mark = latestLockedMark(dataset.valuations, position.id, dataset.asOf);
        const code = company.get(position.portfolioCompanyId)?.[dimension] ?? null;
        if (mark === null || code === null) continue;
        held.set(code, (held.get(code) ?? D('0')).plus(mark.fairValue));
      }
      const answer = exposureAgainstRanges(
        [...held].map(([key, amount]) => ({ key, amount: amount.toFixed(2) })),
        config.exposure.ranges[dimension],
      );
      const statuses = answer.lines.map((l) => l.status);
      expect(statuses, dimension).toContain('within');
      expect(answer.outOfRange, `${dimension} has a share out of range`).toBeGreaterThan(0);
      for (const line of answer.lines) expect(line.key.startsWith(`${dimension}.`)).toBe(true);
    }
    // A sector the book holds and config gives no range shows its share alone.
    const sectors = new Set(
      dataset.portfolioCompanies.flatMap((c) => (c.sector === null ? [] : [c.sector])),
    );
    const bySector = exposureAgainstRanges(
      [...sectors].map((key) => ({ key, amount: '1.00' })),
      config.exposure.ranges.sector,
    );
    expect(bySector.lines.map((l) => l.reason)).toContain('no_range');
  });
});
