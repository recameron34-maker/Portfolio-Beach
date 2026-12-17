import { describe, expect, it } from 'vitest';
import type { Principal } from '@pb/contracts';
import { PROPOSED, REGISTER_DAY, registerFixture, SID } from '../../test/fixtures-statistics.js';
import { rolePrincipal, USER_ID } from '../../test/fixtures-valuations.js';
import {
  parseExpiryDays,
  proposalFor,
  statisticQuarterChoices,
  proposalProblems,
  STATISTIC_EXPIRY_DAYS,
  statisticFacts,
  statisticRights,
  statisticTitle,
} from './statistics.js';

const of = (id: string) => {
  const found = registerFixture().statistics.find((s) => s.id === id);
  if (found === undefined) throw new Error(`no statistic ${id}`);
  return found;
};

const as = (roles: Principal['roles'], userId: string = USER_ID.ops): Principal => ({
  ...rolePrincipal(roles),
  userId,
});

describe('the approved statistics in words', () => {
  it('words a statistic: its dates, who proposed, approved or withdrew it and when', () => {
    expect(statisticTitle(PROPOSED)).toBe('Co-investments completed as of Jun 30, 2025');
    expect(statisticFacts(PROPOSED, REGISTER_DAY)).toEqual([
      'As of Jun 30, 2025',
      'Expires Jun 30, 2026',
      'Proposed by Avery Mbeki on Jul 14, 2025',
      'Waiting for an approver who did not propose it',
    ]);
    expect(statisticFacts(of(SID.approved), REGISTER_DAY)).toEqual([
      'As of Mar 31, 2025',
      'Expires Jun 30, 2030',
      'Proposed by Rowan Castellanos on Apr 2, 2025',
      'Approved by Morgan Lindqvist on Apr 3, 2025',
    ]);
    // The expiry is the last day a report may cite it: on the day itself it has not expired.
    expect(statisticFacts(of(SID.expired), '2025-06-30')[1]).toBe('Expires Jun 30, 2025');
    expect(statisticFacts(of(SID.expired), REGISTER_DAY)[1]).toBe('Its last day was Jun 30, 2025');
    expect(statisticFacts({ ...PROPOSED, expiresAt: '2025-07-01' }, '2025-07-02')[3]).toBe(
      'Expired before it was approved: an approver withdraws it',
    );
    expect(statisticFacts(of(SID.withdrawn), REGISTER_DAY)).toEqual([
      'As of Sep 30, 2024',
      'Expires Jun 30, 2030',
      'Proposed by Rowan Castellanos on Oct 2, 2024',
      'Approved by Morgan Lindqvist on Oct 3, 2024',
      'Withdrawn by Morgan Lindqvist on Nov 12, 2024: Counted before a closing was recorded.',
    ]);
  });

  it('offers each action only to who may take it', () => {
    const expired = { ...PROPOSED, expiresAt: '2025-07-01' };
    const approved = of(SID.approved);
    const withdrawn = of(SID.withdrawn);
    const offered = (me: Principal | undefined) => {
      const rights = statisticRights(me, REGISTER_DAY);
      return {
        read: rights.read,
        propose: rights.propose,
        approve: [PROPOSED, expired, approved].map(rights.approve),
        withdraw: [PROPOSED, approved, withdrawn].map(rights.withdraw),
      };
    };
    const none = [false, false, false];
    expect(offered(as(['viewer']))).toEqual({
      read: false,
      propose: false,
      approve: none,
      withdraw: none,
    });
    expect(offered(undefined).read).toBe(false);
    for (const role of ['operations', 'auditor'] as const)
      expect(offered(as([role]))).toEqual({
        read: true,
        propose: false,
        approve: none,
        withdraw: none,
      });
    expect(offered(as(['investor_relations']))).toEqual({
      read: true,
      propose: true,
      approve: none,
      withdraw: none,
    });
    // An approver who did not propose it approves a Proposed one while its expiry has not passed.
    expect(offered(as(['approver'], USER_ID.approver))).toEqual({
      read: true,
      propose: false,
      approve: [true, false, false],
      withdraw: [true, true, false],
    });
    // Whoever proposed it never approves it, though as an approver they may withdraw it.
    expect(offered(as(['investor_relations', 'approver']))).toEqual({
      read: true,
      propose: true,
      approve: none,
      withdraw: [true, true, false],
    });
  });

  it('starts a proposal at the latest quarter end with the configured expiry, and words what the API would refuse', () => {
    expect(STATISTIC_EXPIRY_DAYS).toBe(365);
    expect(proposalFor(REGISTER_DAY)).toEqual({
      name: 'co_investments_completed',
      asOf: '2025-06-30',
      expiresAt: '2026-07-15',
    });
    // The clock's own day has not ended, so a quarter end on it is not offered (finding 6).
    expect(proposalFor('2025-06-30').asOf).toBe('2025-03-31');
    expect(proposalFor('2025-07-01').asOf).toBe('2025-06-30');
    expect(statisticQuarterChoices('2025-06-30')[0]).toBe('2025-03-31');
    expect(statisticQuarterChoices('')).toEqual([]);
    expect(
      proposalProblems({ ...proposalFor('2025-06-30'), asOf: '2025-06-30' }, '2025-06-30'),
    ).toEqual({ asOf: 'Choose a quarter end that has ended.' });
    const form = proposalFor(REGISTER_DAY);
    expect(proposalProblems(form, REGISTER_DAY)).toEqual({});
    expect(proposalProblems({ name: '', asOf: '', expiresAt: '' }, REGISTER_DAY)).toEqual({
      name: 'Choose a statistic.',
      asOf: 'Choose the quarter end it is counted as of.',
      expiresAt: 'Give the last day a report may cite it.',
    });
    expect(proposalProblems({ ...form, expiresAt: '2025-06-30' }, REGISTER_DAY)).toEqual({
      expiresAt: 'The expiry is after the as-of date.',
    });
    expect(
      proposalProblems({ ...form, asOf: '2025-03-31', expiresAt: '2025-07-14' }, REGISTER_DAY),
    ).toEqual({ expiresAt: 'The expiry is today or later.' });
    expect(
      proposalProblems({ ...form, asOf: '2025-03-31', expiresAt: REGISTER_DAY }, REGISTER_DAY),
    ).toEqual({});
  });

  it('reads the default expiry from config, refusing a value that is not a whole number of days', () => {
    expect(parseExpiryDays(30)).toBe(30);
    for (const bad of [0, -1, 1.5, '365', null, undefined])
      expect(() => parseExpiryDays(bad), String(bad)).toThrow(/reporting\.statisticExpiryDays/);
  });
});
