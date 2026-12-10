import { addDays, addMonths, containingQuarterEnd } from '@pb/calc';
import { STATISTIC_REGISTRY } from '@pb/contracts';
import type { SyntheticDataset } from '@pb/db';
import { Rng } from './prng.js';

/*
 * The seeded approved statistic (docs/14 section 14, docs/04 M19, decision 0031 "As built: Group
 * E, S29 and S30"). One statistic of the register, as of the quarter end before the dataset's
 * as-of date, its value the register's own rule over the dataset's positions at that date (a
 * position counts as walled when a wall of the dataset lists it). Investor relations proposed it
 * and an approver, another person, approved it, both on days taken from the dataset's dates and
 * never the wall clock. Its id comes from a stream of its own, so adding it moved no other value.
 */

export type ApprovedStatisticRow = NonNullable<SyntheticDataset['approvedStatistics']>[number];

export interface GeneratedStatistics {
  approvedStatistics: ApprovedStatisticRow[];
}

/**
 * How long the seeded statistic stays citable, from the dataset's as-of date. The test suites
 * and the static preview judge it on the dataset's day, but an API run locally with `pnpm dev`
 * reads the system clock, so the expiry is a fixed date at least five years ahead of the
 * dataset; the expiry refusals are tested on an injected clock instead.
 */
export const SEEDED_STATISTIC_LIFE_MONTHS = 60;

export interface StatisticsBase {
  asOf: string;
  users: SyntheticDataset['users'];
  investments: SyntheticDataset['investments'];
  walls: SyntheticDataset['walls'];
}

export function generateStatistics(base: StatisticsBase, seed: number): GeneratedStatistics {
  const rng = new Rng(seed ^ 0x510e527f);
  const userId = (externalId: string): string => {
    const user = base.users.find((u) => u.externalId === externalId);
    if (!user) throw new Error(`no user ${externalId}`);
    return user.id;
  };
  const walled = new Set(
    base.walls.flatMap((w) =>
      w.records.filter((r) => r.entity === 'investment').map((r) => r.entityId),
    ),
  );
  const statistic = STATISTIC_REGISTRY.co_investments_completed;
  const asOf = containingQuarterEnd(addMonths(base.asOf, -3));
  const value = statistic.valueAt(
    base.investments.map((i) => ({
      dealType: i.dealType,
      entryDate: i.entryDate,
      walled: walled.has(i.id),
    })),
    asOf,
  );
  return {
    approvedStatistics: [
      {
        id: rng.uuid(),
        name: statistic.name,
        queryCode: statistic.queryCode,
        value,
        unit: statistic.unit,
        asOf,
        expiresAt: addMonths(base.asOf, SEEDED_STATISTIC_LIFE_MONTHS),
        state: 'Approved',
        proposedBy: userId('ir.one'),
        proposedAt: `${addDays(asOf, 10)}T14:00:00Z`,
        approverId: userId('head.one'),
        approvedAt: `${addDays(asOf, 12)}T10:00:00Z`,
      },
    ],
  };
}
