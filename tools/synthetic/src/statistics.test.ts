import { describe, expect, it } from 'vitest';
import { STATISTIC_REGISTRY } from '@pb/contracts';
import { generateDataset } from './generate.js';
import { SEEDED_STATISTIC_LIFE_MONTHS } from './statistics.js';

const dataset = generateDataset({ profile: 'small', seed: 42 });
const statistics = dataset.approvedStatistics;
const userOf = (externalId: string) => dataset.users.find((u) => u.externalId === externalId)!;

describe('the seeded approved statistic (docs/14 section 14, decision 0031 S29)', () => {
  it('is one Approved statistic of the register, the same on every build', () => {
    expect(statistics).toHaveLength(1);
    expect(generateDataset({ profile: 'small', seed: 42 }).approvedStatistics).toEqual(statistics);
    const statistic = statistics[0]!;
    expect(statistic).toMatchObject({
      name: 'co_investments_completed',
      queryCode: STATISTIC_REGISTRY.co_investments_completed.queryCode,
      unit: 'count',
      state: 'Approved',
    });
  });

  it('is as of the quarter end before the dataset is, and dated from the dataset alone', () => {
    const statistic = statistics[0]!;
    expect(dataset.asOf).toBe('2025-06-30');
    expect(statistic.asOf).toBe('2025-03-31');
    // Proposed, then approved, between that quarter end and the dataset's own as-of date.
    expect(statistic.proposedAt.slice(0, 10) > statistic.asOf).toBe(true);
    expect(statistic.approvedAt! > statistic.proposedAt).toBe(true);
    expect(statistic.approvedAt!.slice(0, 10) <= dataset.asOf).toBe(true);
    // Another as-of date moves every date with it.
    const later = generateDataset({ profile: 'small', seed: 42, asOf: '2025-09-30' });
    expect(later.approvedStatistics[0]!.asOf).toBe('2025-06-30');
    expect(later.approvedStatistics[0]!.expiresAt).toBe('2030-09-30');
  });

  it('expires at a fixed date five years after the dataset, so a local run on the system clock finds it in date', () => {
    expect(SEEDED_STATISTIC_LIFE_MONTHS).toBeGreaterThanOrEqual(60);
    expect(statistics[0]!.expiresAt).toBe('2030-06-30');
  });

  it('was proposed by investor relations and approved by another person, an approver', () => {
    const statistic = statistics[0]!;
    expect(statistic.proposedBy).toBe(userOf('ir.one').id);
    expect(statistic.approverId).toBe(userOf('head.one').id);
    expect(statistic.approverId).not.toBe(statistic.proposedBy);
  });

  it("holds the rule's count at its as-of date, made here by hand from the dataset's positions", () => {
    const statistic = statistics[0]!;
    const walled = new Set(
      dataset.walls.flatMap((w) =>
        w.records.filter((r) => r.entity === 'investment').map((r) => r.entityId),
      ),
    );
    let count = 0;
    for (const investment of dataset.investments) {
      if (investment.dealType !== 'deal_type.co_invest_equity') continue;
      if (walled.has(investment.id)) continue;
      if (investment.entryDate > statistic.asOf) continue;
      count += 1;
    }
    expect(count).toBeGreaterThan(0);
    expect(statistic.value).toBe(String(count));
    // A co-investment behind a wall exists, and it did not count.
    expect(
      dataset.investments.some(
        (i) => i.dealType === 'deal_type.co_invest_equity' && walled.has(i.id),
      ),
    ).toBe(true);
  });
});
