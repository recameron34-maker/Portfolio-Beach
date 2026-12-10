import { describe, expect, it } from 'vitest';
import { ROUTES } from './routes.js';
import {
  STATISTIC_NAMES,
  STATISTIC_READERS,
  STATISTIC_REFUSALS,
  STATISTIC_REGISTRY,
  coInvestmentsCompleted,
  registeredStatistic,
  statisticCommandBody,
  statisticLabel,
  statisticName,
  statisticProposalBody,
} from './statistics.js';
import type { StatisticPosition } from './statistics.js';

/**
 * Six positions written out by hand: three co-investments on no wall entered on different days,
 * one co-investment behind a wall, and two positions of other kinds. The counts below are made
 * by reading the list, not by running the rule.
 */
const POSITIONS: readonly StatisticPosition[] = [
  { dealType: 'deal_type.co_invest_equity', entryDate: '2021-05-14', walled: false },
  { dealType: 'deal_type.co_invest_equity', entryDate: '2023-06-30', walled: false },
  { dealType: 'deal_type.co_invest_equity', entryDate: '2023-07-01', walled: false },
  { dealType: 'deal_type.co_invest_equity', entryDate: '2022-02-01', walled: true },
  { dealType: 'deal_type.cv_single_asset', entryDate: '2020-01-15', walled: false },
  { dealType: 'deal_type.primary_fund', entryDate: '2020-03-31', walled: false },
];

describe('the approved statistics register (docs/04 M19, decision 0031 S29)', () => {
  it('is closed, and holds one statistic: the co-investments completed', () => {
    expect(STATISTIC_NAMES).toEqual(['co_investments_completed']);
    expect(STATISTIC_REGISTRY.co_investments_completed).toMatchObject({
      name: 'co_investments_completed',
      queryCode: 'co_investments_completed_v1',
      label: 'Co-investments completed',
      unit: 'count',
    });
  });

  it('refuses a name outside the register', () => {
    for (const name of [
      'deals_closed',
      'Co_investments_completed',
      '',
      'co_investments_completed ',
    ])
      expect(registeredStatistic(name), name).toBeNull();
    expect(statisticName.safeParse('deals_closed').success).toBe(false);
    expect(statisticName.safeParse('co_investments_completed').success).toBe(true);
    expect(registeredStatistic('co_investments_completed')).toBe(
      STATISTIC_REGISTRY.co_investments_completed,
    );
  });

  it('names a statistic in words: the label of the register, or the name itself outside it', () => {
    expect(statisticLabel('co_investments_completed')).toBe('Co-investments completed');
    // Stored content keeps a statistic the register may later drop; it still reads by its name.
    expect(statisticLabel('deals_closed')).toBe('deals_closed');
  });

  describe('co-investments completed', () => {
    it('counts the co-investments entered on or before the as-of date, on no wall, as a decimal string', () => {
      // By hand: none before 14 May 2021; the first from that day; the second on 30 June 2023
      // itself; the third from 1 July 2023. The walled one and the other kinds never count.
      expect(coInvestmentsCompleted(POSITIONS, '2021-03-31')).toBe('0');
      expect(coInvestmentsCompleted(POSITIONS, '2021-06-30')).toBe('1');
      expect(coInvestmentsCompleted(POSITIONS, '2023-03-31')).toBe('1');
      expect(coInvestmentsCompleted(POSITIONS, '2023-06-30')).toBe('2');
      expect(coInvestmentsCompleted(POSITIONS, '2023-09-30')).toBe('3');
    });

    it('is the value the register computes for the statistic, and reads nothing but the rows it is given', () => {
      const statistic = STATISTIC_REGISTRY.co_investments_completed;
      expect(statistic.valueAt(POSITIONS, '2023-06-30')).toBe('2');
      expect(statistic.valueAt([], '2023-06-30')).toBe('0');
      // The same rows in another order give the same value: the rule depends on nothing else.
      expect(statistic.valueAt([...POSITIONS].reverse(), '2023-09-30')).toBe('3');
    });

    it('counts a position the same whether it is still held or has been sold since: a completed co-investment stays completed', () => {
      const sold = {
        dealType: 'deal_type.co_invest_equity',
        entryDate: '2019-11-08',
        walled: false,
        exitDate: '2022-08-31',
      };
      expect(coInvestmentsCompleted([sold], '2024-12-31')).toBe('1');
    });
  });
});

describe('proposing and moving a statistic (docs/18 section 21)', () => {
  const proposal = {
    name: 'co_investments_completed',
    asOf: '2025-03-31',
    expiresAt: '2026-03-31',
  };

  it('takes a name of the register, a quarter end and an expiry date, and never a value', () => {
    expect(statisticProposalBody.parse(proposal)).toEqual(proposal);
    for (const bad of [
      { ...proposal, value: '12' },
      { ...proposal, name: 'deals_closed' },
      { ...proposal, asOf: '2025-03-30' },
      { ...proposal, expiresAt: '2026-02-30' },
      { name: proposal.name, asOf: proposal.asOf },
    ])
      expect(statisticProposalBody.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
  });

  it('approves with nothing, withdraws with a reason, and has no command that edits', () => {
    expect(statisticCommandBody.parse({ command: 'approve' })).toEqual({ command: 'approve' });
    expect(
      statisticCommandBody.parse({ command: 'withdraw', reason: '  Counted a quarter early.  ' }),
    ).toEqual({ command: 'withdraw', reason: 'Counted a quarter early.' });
    for (const bad of [
      { command: 'withdraw' },
      { command: 'withdraw', reason: '   ' },
      { command: 'approve', value: '13' },
      { command: 'edit', value: '13' },
    ])
      expect(statisticCommandBody.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
  });

  it('is read by investor relations, approvers, operations and the auditor, on three routes', () => {
    expect(STATISTIC_READERS).toEqual(['investor_relations', 'approver', 'operations', 'auditor']);
    expect(
      ROUTES.filter((r) => r.path.includes('/approved-statistics')).map(
        (r) => `${r.method} ${r.path}: ${r.roles.join(', ')}${r.idempotent ? ', idempotent' : ''}`,
      ),
    ).toEqual([
      'GET /api/v1/approved-statistics: ',
      'POST /api/v1/approved-statistics: investor_relations, idempotent',
      'POST /api/v1/approved-statistics/{id}/commands: approver, idempotent',
    ]);
    expect(STATISTIC_REFUSALS.live('co_investments_completed', '2025-03-31')).toBe(
      'Co-investments completed as of Mar 31, 2025 is already proposed or approved: an approver withdraws it before it is proposed again.',
    );
  });
});
