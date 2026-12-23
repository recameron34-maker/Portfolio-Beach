import { describe, expect, it } from 'vitest';
import { STATISTIC_REFUSALS, approvedStatistic, statisticRegister } from '@pb/contracts';
import type { ApprovedStatistic, StatisticRegister } from '@pb/contracts';
import { parseBook } from '../book.js';
import type { PreviewBook } from '../book.js';
import type { PreviewFixtures, PreviewUser } from '../fixtures.js';
import { createPreviewFetch } from '../shim.js';
import { createPreviewState } from '../state.js';
import type { PreviewState } from '../state.js';
import {
  AS_OF,
  FixtureBuilder,
  USERS,
  WALL_MEMBERS,
  problemOf,
  recordStatistics,
  send,
  statisticRegisterFixture,
  testBook,
} from '../test-fixtures.js';
import type { Answer } from '../test-fixtures.js';
import { STATISTICS_PATH } from './statistics.js';

/**
 * The approved statistics register in the static preview (docs/18 section 21, decision 0031 D26),
 * against what the API does (apps/api/src/test/statistics.test.ts): the recorded register seeds
 * the session, investor relations propose a statistic whose value the register's rule computes
 * over the book's positions on no wall, an approver who did not propose it approves it while its
 * expiry has not passed, and an approver withdraws it with a reason, each refusal in the API's
 * words. Investor relations, approvers, operations and the auditor read it; anyone else gets 404.
 */

const never: typeof fetch = () => Promise.reject(new Error('no network in the preview'));
const CO = 'co_investments_completed';
const MISSING = '5b000000-0000-4000-8000-0000000000ff';

/** Investor relations alone and the auditor, beside the users of the other preview tests. */
const RELATIONS: PreviewUser = {
  externalId: 'ir.one',
  userId: '40000000-0000-4000-8000-000000000009',
  displayName: 'Test Relations',
  roles: ['investor_relations'],
};
const AUDITOR: PreviewUser = {
  externalId: 'audit.one',
  userId: '40000000-0000-4000-8000-000000000010',
  displayName: 'Test Auditor',
  roles: ['auditor'],
};
const users: PreviewUser[] = [...Object.values(USERS), RELATIONS, AUDITOR];

/**
 * A book of four positions as the system reads it: two co-investments entered on either side of
 * the end of 2024, one behind the wall the recordings keep, and a fund commitment.
 */
const position = (n: number, dealType: string, entryDate: string) => ({
  id: `5c000000-0000-4000-8000-00000000000${String(n)}`,
  investmentNumber: `INV-S${String(n)}`,
  companyName: `Company ${String(n)}`,
  canonicalName: `company ${String(n)}`,
  aliases: [],
  dealType,
  currency: 'USD',
  entryDate,
  exitDate: null,
  isActive: true,
  sector: null,
  geography: null,
  sponsorId: '5c000000-0000-4000-8000-000000000100',
  sponsorName: 'Sponsor S',
  sponsorFundId: null,
  vehicleId: '5c000000-0000-4000-8000-000000000200',
  vehicleName: 'Vehicle S',
});
const WALLED = position(3, 'deal_type.co_invest_equity', '2022-01-10');
const book: PreviewBook = parseBook({
  ...testBook(),
  investments: [
    position(1, 'deal_type.co_invest_equity', '2023-05-01'),
    position(2, 'deal_type.co_invest_equity', '2025-02-01'),
    WALLED,
    position(4, 'deal_type.fund_commitment', '2021-03-15'),
  ],
});

/** Each user's sign-in, the register and the walled position as the build records them. */
function world(asOf = AS_OF): PreviewFixtures {
  const b = new FixtureBuilder(users, asOf);
  for (const user of users) {
    b.add(user.externalId, '/api/v1/auth/me', {
      userId: user.userId,
      externalId: user.externalId,
      displayName: user.displayName,
      roles: user.roles,
      clientIds: [],
      mockIdentity: true,
    });
    recordStatistics(b, user, statisticRegisterFixture());
    if (!WALL_MEMBERS.includes(user.externalId))
      b.notFound(user.externalId, `/api/v1/investments/${WALLED.id}`);
  }
  return b.build();
}

interface Session {
  f: typeof fetch;
  /** The same session read on a later day, as the API's clock moves on. */
  later: (asOf: string) => typeof fetch;
  state: PreviewState;
}
function session(): Session {
  let ids = 0;
  let ticks = 0;
  const state = createPreviewState();
  const env = {
    newId: () => `5d000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`,
    now: () => new Date(Date.UTC(2025, 6, 1, 9, 0, 0) + ++ticks * 1000).toISOString(),
  };
  const on = (fixtures: PreviewFixtures) =>
    createPreviewFetch(fixtures, never, { env, state, book });
  return { f: on(world()), later: (asOf) => on(world(asOf)), state };
}

const list = async (f: typeof fetch, who: string): Promise<StatisticRegister> => {
  const res = await send(f, who, 'GET', STATISTICS_PATH);
  expect(res.status, who).toBe(200);
  expect(res.headers.get('x-pb-simulated')).toBe('true');
  return statisticRegister.parse(res.json);
};
const propose = (f: typeof fetch, who: string, body: object): Promise<Answer> =>
  send(f, who, 'POST', STATISTICS_PATH, body);
const proposed = async (
  f: typeof fetch,
  who: string,
  asOf: string,
  expiresAt = '2026-12-31',
): Promise<ApprovedStatistic> => {
  const res = await propose(f, who, { name: CO, asOf, expiresAt });
  expect(res.status, res.text).toBe(201);
  return approvedStatistic.parse(res.json);
};
const command = (
  f: typeof fetch,
  who: string,
  id: string,
  body: object,
  extra: Record<string, string> = {},
): Promise<Answer> => send(f, who, 'POST', `${STATISTICS_PATH}/${id}/commands`, body, extra);
const person = (u: PreviewUser) => ({ id: u.userId, name: u.displayName });

describe('the approved statistics register in the preview', () => {
  it('lists the register read on the clock day to investor relations, approvers, operations and the auditor, and answers 404 to anyone else', async () => {
    const { f } = session();
    const seeded = statisticRegisterFixture().statistics;
    for (const who of [RELATIONS, USERS.head, USERS.ops, AUDITOR, USERS.all])
      expect(await list(f, who.externalId), who.externalId).toEqual({
        asOf: AS_OF,
        statistics: seeded,
      });
    for (const who of [USERS.viewer, USERS.deal, USERS.admin]) {
      const res = await send(f, who.externalId, 'GET', STATISTICS_PATH);
      expect(res.status, who.externalId).toBe(404);
      expect(problemOf(res)).toEqual({ code: 'not-found', detail: STATISTIC_REFUSALS.notFound });
    }
  });

  it("proposes in the proposer's own name, its value the register's rule over the positions of the book on no wall", async () => {
    const { f, state } = session();
    // One co-investment entered by the end of 2024 on no wall; the walled one is not counted.
    for (const [asOf, value] of [
      ['2024-12-31', '1'],
      ['2022-12-31', '0'],
    ] as const) {
      const res = await propose(f, RELATIONS.externalId, {
        name: CO,
        asOf,
        expiresAt: '2026-12-31',
      });
      expect(res.status).toBe(201);
      expect(res.headers.get('etag')).toBe('"1"');
      const statistic = approvedStatistic.parse(res.json);
      expect(statistic).toMatchObject({
        name: CO,
        queryCode: 'co_investments_completed_v1',
        value,
        unit: 'count',
        asOf,
        expiresAt: '2026-12-31',
        state: 'Proposed',
        proposedBy: person(RELATIONS),
        approvedBy: null,
        approvedAt: null,
        withdrawnBy: null,
        withdrawReason: null,
        rowVersion: 1,
      });
      // Stamped on the clock day the register is judged on, never the browser's date.
      expect(statistic.proposedAt).toMatch(new RegExp(`^${AS_OF}T`));
      // The event names the statistic and its date, nothing more.
      expect(state.audit.filter((e) => e.entityId === statistic.id)).toMatchObject([
        { action: 'statistic.propose', to: 'Proposed', details: { name: CO, asOf } },
      ]);
    }
    // Every reader lists it from then on, the newest as-of date first.
    const asOfs = (await list(f, USERS.ops.externalId)).statistics.map((s) => s.asOf);
    expect(asOfs).toEqual(['2025-03-31', '2024-12-31', '2022-12-31']);
  });

  it('refuses a proposal by any other role, outside the register, with dates that do not hold, or of a live name and date, in the words of the API', async () => {
    const { f } = session();
    const body = { name: CO, asOf: '2021-12-31', expiresAt: '2026-12-31' };
    for (const who of [USERS.viewer, USERS.deal, USERS.ops, USERS.head, USERS.admin, AUDITOR])
      expect((await propose(f, who.externalId, body)).status, who.externalId).toBe(403);
    for (const bad of [
      { ...body, name: 'deals_closed' },
      { ...body, value: '40' },
    ])
      expect((await propose(f, RELATIONS.externalId, bad)).status, JSON.stringify(bad)).toBe(400);
    for (const [dates, detail] of [
      [
        { asOf: '2025-09-30' },
        'a statistic is proposed as of a day that has ended, never today or a day still to come',
      ],
      // The clock's own day has not ended (finding 6).
      [
        { asOf: '2025-06-30' },
        'a statistic is proposed as of a day that has ended, never today or a day still to come',
      ],
      [{ asOf: '2025-03-31', expiresAt: '2025-03-31' }, 'a statistic expires after its as-of date'],
      [{ expiresAt: '2025-06-29' }, 'a statistic is proposed with an expiry of today or later'],
    ] as const)
      expect(problemOf(await propose(f, RELATIONS.externalId, { ...body, ...dates }))).toEqual({
        code: 'workflow-precondition',
        detail: `approved_statistic: ${detail}`,
      });
    // The seeded statistic is live as of 31 March 2025.
    const live = await propose(f, RELATIONS.externalId, { ...body, asOf: '2025-03-31' });
    expect(live.status).toBe(409);
    expect(problemOf(live)).toEqual({
      code: 'conflict',
      detail: STATISTIC_REFUSALS.live(CO, '2025-03-31'),
    });
    expect((await list(f, RELATIONS.externalId)).statistics).toHaveLength(1);
  });

  it('is approved by an approver who did not propose it, even one holding both roles, and only once', async () => {
    const { f, state } = session();
    const statistic = await proposed(f, USERS.all.externalId, '2024-09-30');
    expect(
      problemOf(await command(f, USERS.all.externalId, statistic.id, { command: 'approve' })),
    ).toEqual({
      code: 'workflow-precondition',
      detail: 'approved_statistic: whoever proposed a statistic does not approve it (SEC-5.6)',
    });
    for (const who of [RELATIONS, USERS.ops, AUDITOR])
      expect(
        (await command(f, who.externalId, statistic.id, { command: 'approve' })).status,
        who.externalId,
      ).toBe(403);
    const res = await command(f, USERS.head.externalId, statistic.id, { command: 'approve' });
    expect(res.status).toBe(200);
    expect(res.headers.get('etag')).toBe('"2"');
    expect(approvedStatistic.parse(res.json)).toMatchObject({
      state: 'Approved',
      value: statistic.value,
      approvedBy: person(USERS.head),
      approvedAt: expect.stringMatching(new RegExp(`^${AS_OF}T`)),
      rowVersion: 2,
    });
    const again = await command(f, USERS.head.externalId, statistic.id, { command: 'approve' });
    expect(again.status).toBe(409);
    expect(problemOf(again).code).toBe('workflow-transition');
    expect(state.audit.filter((e) => e.entityId === statistic.id).map((e) => e.action)).toEqual([
      'statistic.propose',
      'statistic.approve',
    ]);
  });

  it('is withdrawn with a reason by an approver, from Proposed or Approved, and nothing leaves Withdrawn', async () => {
    const { f, state } = session();
    const seeded = statisticRegisterFixture().statistics[0]!;
    const noReason = await command(f, USERS.head.externalId, seeded.id, { command: 'withdraw' });
    expect(noReason.status).toBe(400);
    const reason = 'Counted before a late closing was booked.';
    const res = await command(f, USERS.head.externalId, seeded.id, { command: 'withdraw', reason });
    expect(res.status).toBe(200);
    expect(approvedStatistic.parse(res.json)).toMatchObject({
      state: 'Withdrawn',
      value: seeded.value,
      approvedBy: seeded.approvedBy,
      withdrawnBy: person(USERS.head),
      withdrawnAt: expect.stringMatching(new RegExp(`^${AS_OF}T`)),
      withdrawReason: reason,
      rowVersion: 2,
    });
    // The reason stays on the statistic, never in the event.
    expect(state.audit.find((e) => e.entityId === seeded.id)).toMatchObject({
      action: 'statistic.withdraw',
      from: 'Approved',
      to: 'Withdrawn',
      reason: null,
      details: { name: CO, asOf: seeded.asOf },
    });
    for (const body of [{ command: 'approve' }, { command: 'withdraw', reason }])
      expect((await command(f, USERS.head.externalId, seeded.id, body)).status).toBe(409);
    // Once withdrawn, the name and date may be proposed again.
    expect((await proposed(f, RELATIONS.externalId, seeded.asOf)).state).toBe('Proposed');
    const draft = await proposed(f, RELATIONS.externalId, '2024-06-30');
    const gone = await command(f, USERS.head.externalId, draft.id, { command: 'withdraw', reason });
    expect(approvedStatistic.parse(gone.json).state).toBe('Withdrawn');
  });

  it('is not approved once its expiry has passed on the clock day', async () => {
    const s = session();
    const statistic = await proposed(s.f, RELATIONS.externalId, '2024-12-31', '2025-07-31');
    const refused = await command(s.later('2025-08-01'), USERS.head.externalId, statistic.id, {
      command: 'approve',
    });
    expect(problemOf(refused)).toEqual({
      code: 'workflow-precondition',
      detail:
        'approved_statistic: a statistic is not approved once its expiry date has passed: withdraw it and propose it again with a later expiry',
    });
    // On its expiry day it may still be approved.
    const res = await command(s.later('2025-07-31'), USERS.head.externalId, statistic.id, {
      command: 'approve',
    });
    expect(approvedStatistic.parse(res.json).state).toBe('Approved');
  });

  it('answers 404 for a statistic the session does not hold, and 412 for a stale If-Match', async () => {
    const { f } = session();
    const missing = await command(f, USERS.head.externalId, MISSING, { command: 'approve' });
    expect(missing.status).toBe(404);
    expect(problemOf(missing)).toEqual({ code: 'not-found', detail: STATISTIC_REFUSALS.notFound });
    const statistic = await proposed(f, RELATIONS.externalId, '2024-03-31');
    const stale = await command(
      f,
      USERS.head.externalId,
      statistic.id,
      { command: 'approve' },
      { 'if-match': '"7"' },
    );
    expect(stale.status).toBe(412);
    expect(problemOf(stale).detail).toBe(
      'statistic: the record changed since it was read (it is now at row version 1); open it again',
    );
  });
});
