import { statisticRegister } from '@pb/contracts';
import type { ApprovedStatistic, StatisticRegister } from '@pb/contracts';
import { PERSON } from './fixtures-valuations.js';

/*
 * The approved statistics register as the Disclosures tab reads it (GET
 * /api/v1/approved-statistics): synthetic counts, the fixtures' people as proposers and
 * approvers, read on the API clock's day REGISTER_DAY.
 */

export const SID = {
  proposed: '00000000-0000-4000-8000-000000000951',
  approved: '00000000-0000-4000-8000-000000000952',
  expired: '00000000-0000-4000-8000-000000000953',
  withdrawn: '00000000-0000-4000-8000-000000000954',
} as const;

/** The API clock's day the register was read on. */
export const REGISTER_DAY = '2025-07-15';

/** A statistic as the register answers it: an Approved count unless told otherwise. */
export function statistic(
  s: Pick<ApprovedStatistic, 'id' | 'asOf' | 'value'> & Partial<ApprovedStatistic>,
): ApprovedStatistic {
  return {
    name: 'co_investments_completed',
    queryCode: 'co_investments_completed_v1',
    unit: 'count',
    expiresAt: '2030-06-30',
    state: 'Approved',
    proposedBy: PERSON.opsTwo,
    proposedAt: '2025-04-02T10:00:00.000Z',
    approvedBy: PERSON.approver,
    approvedAt: '2025-04-03T09:30:00.000Z',
    withdrawnBy: null,
    withdrawnAt: null,
    withdrawReason: null,
    rowVersion: 2,
    ...s,
  };
}

/** The one Avery Mbeki (the fixtures' principal) proposed and nobody has approved yet. */
export const PROPOSED = statistic({
  id: SID.proposed,
  asOf: '2025-06-30',
  value: '4',
  expiresAt: '2026-06-30',
  state: 'Proposed',
  proposedBy: PERSON.ops,
  proposedAt: '2025-07-14T15:00:00.000Z',
  approvedBy: null,
  approvedAt: null,
  rowVersion: 1,
});

/**
 * Four statistics, the newest as-of date first: the Proposed one, the Approved one reports cite,
 * an Approved one whose expiry passed before the register's day, and a Withdrawn one.
 */
export function registerFixture(
  statistics: readonly ApprovedStatistic[] = [
    PROPOSED,
    statistic({ id: SID.approved, asOf: '2025-03-31', value: '3' }),
    statistic({
      id: SID.expired,
      asOf: '2024-12-31',
      value: '3',
      expiresAt: '2025-06-30',
      proposedAt: '2025-01-06T10:00:00.000Z',
      approvedAt: '2025-01-07T09:00:00.000Z',
    }),
    statistic({
      id: SID.withdrawn,
      asOf: '2024-09-30',
      value: '2',
      state: 'Withdrawn',
      proposedAt: '2024-10-02T10:00:00.000Z',
      approvedAt: '2024-10-03T09:00:00.000Z',
      withdrawnBy: PERSON.approver,
      withdrawnAt: '2024-11-12T16:00:00.000Z',
      withdrawReason: 'Counted before a closing was recorded.',
      rowVersion: 3,
    }),
  ],
): StatisticRegister {
  return statisticRegister.parse({ asOf: REGISTER_DAY, statistics });
}
