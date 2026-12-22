import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FixedClock } from '@pb/adapters';
import {
  STATISTIC_REFUSALS,
  approvedStatistic,
  problemDetails,
  statisticRegister,
} from '@pb/contracts';
import type { ApprovedStatistic, StatisticRegister } from '@pb/contracts';
import type { SyntheticDataset } from '@pb/db';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

const BASE = '/api/v1/approved-statistics';
const PROBLEM = 'https://portfolio-beach.example/problems/';
const REPLAYED = 'idempotency-replayed';
const MISSING = 'f2000000-0000-4000-8000-0000000000ff';
const CO = 'co_investments_completed';
const REASON = 'Proposed for the wrong quarter.';

type User = SyntheticDataset['users'][number];

/** Investor relations who are also an approver, and a second approver. */
function extraUsers(): User[] {
  return (
    [
      [1, 'both.roles', ['investor_relations', 'approver']],
      [2, 'head.two', ['approver']],
    ] as const
  ).map(([n, externalId, roles]) => ({
    id: `5e000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    externalId,
    displayName: `Test ${externalId.replace(/\./g, ' ')}`,
    email: `${externalId}@portfolio-beach.example`,
    roles: [...roles],
    clientIds: [],
  }));
}

/**
 * The approved statistics register's routes (docs/18 section 21, decision 0031 D26). The clock
 * reads 30 June 2025 at noon, and the seed holds one Approved statistic as of 31 March 2025 that
 * no test moves. Each test works on its own as-of dates, so the order of the tests does not
 * matter.
 */
describe('the approved statistics register', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ extraUsers });
  });
  afterAll(async () => {
    await h.close();
  });

  const idOf = (externalId: string): string => {
    const user = h.dataset.users.find((u) => u.externalId === externalId);
    if (user === undefined) throw new Error(`no user ${externalId}`);
    return user.id;
  };
  const personOf = (externalId: string) => ({
    id: idOf(externalId),
    name: h.dataset.users.find((u) => u.externalId === externalId)?.displayName ?? '',
  });
  /** The co-investments entered on or before a day, counted from the dataset by hand, on no wall unless asked. */
  const handCount = (asOf: string, withWalled = false): string => {
    const walled = new Set(
      h.dataset.walls.flatMap((w) =>
        w.records.filter((r) => r.entity === 'investment').map((r) => r.entityId),
      ),
    );
    return String(
      h.dataset.investments.filter(
        (i) =>
          i.dealType === 'deal_type.co_invest_equity' &&
          i.entryDate <= asOf &&
          (withWalled || !walled.has(i.id)),
      ).length,
    );
  };
  const list = async (who: string): Promise<StatisticRegister> =>
    statisticRegister.parse(
      (await h.http().get(BASE).set('authorization', h.as(who)).expect(200)).body,
    );
  const propose = (who: string, body: object, key: string = randomUUID()) =>
    h.http().post(BASE).set('authorization', h.as(who)).set('idempotency-key', key).send(body);
  const proposed = async (
    who: string,
    asOf: string,
    expiresAt = '2026-12-31',
  ): Promise<ApprovedStatistic> =>
    approvedStatistic.parse((await propose(who, { name: CO, asOf, expiresAt }).expect(201)).body);
  const command = (
    who: string,
    id: string,
    body: object,
    key: string = randomUUID(),
    ifMatch?: string,
  ) => {
    const req = h
      .http()
      .post(`${BASE}/${id}/commands`)
      .set('authorization', h.as(who))
      .set('idempotency-key', key);
    return (ifMatch === undefined ? req : req.set('if-match', ifMatch)).send(body);
  };
  const problem = (body: unknown) => problemDetails.parse(body);
  const events = (action: string, entityId: string) =>
    h.runtime.db.query<{ actor_id: string; details: unknown }>(
      'select actor_id, details from audit.event where action = $1 and entity_id = $2 order by at',
      [action, entityId],
    );

  it('lists the register to investor relations, approvers, operations and the auditor, and answers 404 to anyone else', async () => {
    for (const who of ['ir.one', 'head.one', 'ops.one', 'audit.one']) {
      const { asOf, statistics } = await list(who);
      // Read on the clock's day, which a page judges an expiry against.
      expect(asOf, who).toBe(h.dataset.asOf);
      const asOfs = statistics.map((x) => x.asOf);
      expect(asOfs, who).toEqual([...asOfs].sort().reverse());
      expect(
        statistics.find((x) => x.asOf === '2025-03-31'),
        who,
      ).toMatchObject({
        name: CO,
        queryCode: 'co_investments_completed_v1',
        value: handCount('2025-03-31'),
        unit: 'count',
        expiresAt: '2030-06-30',
        state: 'Approved',
        proposedBy: personOf('ir.one'),
        approvedBy: personOf('head.one'),
        withdrawnBy: null,
        withdrawReason: null,
      });
    }
    for (const who of ['viewer.one', 'deal.one', 'admin.one'])
      expect(
        problem((await h.http().get(BASE).set('authorization', h.as(who)).expect(404)).body).type,
        who,
      ).toBe(`${PROBLEM}not-found`);
    await h.http().get(BASE).expect(401);
  });

  it("proposes in the proposer's own name, its value the register's rule at the as-of date over the positions on no wall", async () => {
    // A walled co-investment entered before the end of 2024 is not counted, and the date moves the count.
    expect(handCount('2024-12-31')).not.toBe(handCount('2024-12-31', true));
    expect(handCount('2022-12-31')).not.toBe(handCount('2024-12-31'));
    for (const asOf of ['2024-12-31', '2022-12-31']) {
      const res = await propose('ir.one', { name: CO, asOf, expiresAt: '2026-12-31' }).expect(201);
      expect(res.headers.etag).toBe('"1"');
      const statistic = approvedStatistic.parse(res.body);
      expect(statistic).toMatchObject({
        name: CO,
        queryCode: 'co_investments_completed_v1',
        value: handCount(asOf),
        unit: 'count',
        asOf,
        expiresAt: '2026-12-31',
        state: 'Proposed',
        proposedBy: personOf('ir.one'),
        proposedAt: `${h.dataset.asOf}T12:00:00.000Z`,
        approvedBy: null,
        approvedAt: null,
        withdrawnBy: null,
      });
      // The event names the statistic and its date, nothing more.
      expect(await events('statistic.propose', statistic.id)).toEqual([
        { actor_id: idOf('ir.one'), details: { name: CO, asOf } },
      ]);
    }
  });

  it('counts no position of a walled sponsor: the wall on a sponsor is the wall on its positions (issue 67 review)', async () => {
    const asOf = '2021-09-30';
    const sponsor = (
      await h.runtime.db.query<{ sponsor_id: string; n: number; wall_id: string }>(
        `select i.sponsor_id, count(*)::int as n, (select id from core.wall limit 1) as wall_id
           from core.investment i
          where i.deal_type = 'deal_type.co_invest_equity' and i.entry_date <= $1
            and not exists (select 1 from core.walled_record w where w.entity = 'investment' and w.entity_id = i.id)
          group by i.sponsor_id order by n desc limit 1`,
        [asOf],
      )
    )[0];
    if (sponsor === undefined) throw new Error('no sponsor with a co-investment on no wall');
    await h.runtime.db.query(
      "insert into core.walled_record (wall_id, entity, entity_id) values ($1, 'sponsor', $2)",
      [sponsor.wall_id, sponsor.sponsor_id],
    );
    try {
      const res = await propose('ir.one', { name: CO, asOf, expiresAt: '2026-12-31' }).expect(201);
      expect(approvedStatistic.parse(res.body).value).toBe(
        String(Number(handCount(asOf)) - sponsor.n),
      );
    } finally {
      await h.runtime.db.query(
        "delete from core.walled_record where entity = 'sponsor' and entity_id = $1 and wall_id = $2",
        [sponsor.sponsor_id, sponsor.wall_id],
      );
    }
  });

  it('replays a proposal for the same key: one statistic, one event', async () => {
    const key = randomUUID();
    const body = { name: CO, asOf: '2023-03-31', expiresAt: '2026-12-31' };
    const first = await propose('ir.one', body, key).expect(201);
    const again = await propose('ir.one', body, key).expect(201);
    expect(again.headers[REPLAYED]).toBe('true');
    expect(again.body).toEqual(first.body);
    expect((await list('ir.one')).statistics.filter((x) => x.asOf === body.asOf)).toHaveLength(1);
    expect(await events('statistic.propose', approvedStatistic.parse(first.body).id)).toHaveLength(
      1,
    );
  });

  it('refuses a proposal by any other role, outside the register, with a value, or with dates that do not hold', async () => {
    const before = (await list('ir.one')).statistics.length;
    const body = { name: CO, asOf: '2021-12-31', expiresAt: '2026-12-31' };
    for (const who of ['viewer.one', 'deal.one', 'ops.one', 'head.one', 'admin.one', 'audit.one'])
      expect(problem((await propose(who, body).expect(403)).body).type, who).toBe(
        `${PROBLEM}forbidden`,
      );
    for (const bad of [
      { ...body, name: 'deals_closed' },
      { ...body, value: '40' },
      { ...body, asOf: '2021-11-30' },
      { name: CO, asOf: body.asOf },
    ])
      expect(
        problem((await propose('ir.one', bad).expect(400)).body).type,
        JSON.stringify(bad),
      ).toBe(`${PROBLEM}validation`);
    for (const [dates, detail] of [
      [
        { asOf: '2025-09-30' },
        'a statistic is proposed as of a day that has ended, never today or a day still to come',
      ],
      // The clock's own day (30 June 2025, noon) has not ended (finding 6).
      [
        { asOf: '2025-06-30' },
        'a statistic is proposed as of a day that has ended, never today or a day still to come',
      ],
      [{ asOf: '2025-03-31', expiresAt: '2025-03-31' }, 'a statistic expires after its as-of date'],
      [{ expiresAt: '2025-06-29' }, 'a statistic is proposed with an expiry of today or later'],
    ] as const)
      expect(
        problem((await propose('ir.one', { ...body, ...dates }).expect(422)).body),
      ).toMatchObject({
        type: `${PROBLEM}workflow-precondition`,
        detail: `approved_statistic: ${detail}`,
      });
    // The seeded statistic is live as of 31 March 2025.
    expect(
      problem((await propose('ir.two', { ...body, asOf: '2025-03-31' }).expect(409)).body),
    ).toMatchObject({
      type: `${PROBLEM}conflict`,
      detail: STATISTIC_REFUSALS.live(CO, '2025-03-31'),
    });
    expect((await list('ir.one')).statistics).toHaveLength(before);
  });

  it('is approved by an approver who did not propose it, even one holding both roles, and only once', async () => {
    const statistic = await proposed('both.roles', '2024-09-30');
    expect(
      problem((await command('both.roles', statistic.id, { command: 'approve' }).expect(422)).body)
        .detail,
    ).toBe('approved_statistic: whoever proposed a statistic does not approve it (SEC-5.6)');
    const res = await command('head.two', statistic.id, { command: 'approve' }).expect(200);
    expect(res.headers.etag).toBe('"2"');
    expect(approvedStatistic.parse(res.body)).toMatchObject({
      state: 'Approved',
      value: statistic.value,
      approvedBy: personOf('head.two'),
      approvedAt: `${h.dataset.asOf}T12:00:00.000Z`,
    });
    expect(await events('statistic.approve', statistic.id)).toEqual([
      {
        actor_id: idOf('head.two'),
        details: { name: CO, asOf: '2024-09-30', state: { before: 'Proposed', after: 'Approved' } },
      },
    ]);
    expect(
      problem((await command('head.one', statistic.id, { command: 'approve' }).expect(409)).body)
        .detail,
    ).toBe('approved_statistic: approve is not allowed from Approved');
  });

  it('refuses to approve a statistic once its expiry has passed on the clock, which is withdrawn and proposed again', async () => {
    const clock = h.runtime.adapters.clock as FixedClock;
    const onTime = await proposed('ir.one', '2024-03-31', '2025-07-31');
    const late = await proposed('ir.one', '2024-06-30', '2025-07-31');
    try {
      clock.set('2025-07-31T18:00:00Z');
      await command('head.one', onTime.id, { command: 'approve' }).expect(200);
      clock.set('2025-08-01T09:00:00Z');
      expect(
        problem((await command('head.one', late.id, { command: 'approve' }).expect(422)).body)
          .detail,
      ).toBe(
        'approved_statistic: a statistic is not approved once its expiry date has passed: withdraw it and propose it again with a later expiry',
      );
      await command('head.one', late.id, { command: 'withdraw', reason: REASON }).expect(200);
      expect(await proposed('ir.one', '2024-06-30', '2027-06-30')).toMatchObject({
        state: 'Proposed',
        value: late.value,
      });
    } finally {
      clock.set(`${h.dataset.asOf}T12:00:00Z`);
    }
  });

  it('refuses to approve a statistic the rule no longer gives at its as-of date, which is withdrawn and proposed again (finding 6)', async () => {
    const statistic = await proposed('ir.one', '2022-06-30');
    // A close booked late: a co-investment entered after the as-of date is put back before it.
    const moved = (
      await h.runtime.db.query<{ id: string; entry_date: string }>(
        `select i.id, i.entry_date::text from core.investment i
          where i.deal_type = 'deal_type.co_invest_equity' and i.entry_date > '2022-06-30'
            and not exists (select 1 from core.walled_record w where w.entity = 'investment' and w.entity_id = i.id)
          order by i.entry_date limit 1`,
      )
    )[0];
    if (moved === undefined) throw new Error('no co-investment entered after the as-of date');
    try {
      await h.runtime.db.query(
        "update core.investment set entry_date = '2022-06-20' where id = $1",
        [moved.id],
      );
      expect(
        problem((await command('head.one', statistic.id, { command: 'approve' }).expect(422)).body)
          .detail,
      ).toBe(
        'approved_statistic: a statistic is approved only while the rule still gives its value at its as-of date: withdraw it and propose it again',
      );
      await command('head.one', statistic.id, { command: 'withdraw', reason: REASON }).expect(200);
      expect(await proposed('ir.one', '2022-06-30')).toMatchObject({
        state: 'Proposed',
        value: String(Number(statistic.value) + 1),
      });
    } finally {
      await h.runtime.db.query('update core.investment set entry_date = $2 where id = $1', [
        moved.id,
        moved.entry_date,
      ]);
    }
  });

  it('refuses to approve a statistic once a position nobody dated may change it, and to propose it again until it is dated', async () => {
    const asOf = '2022-03-31';
    const statistic = await proposed('ir.one', asOf);
    // Loaded since from one value of March 2025: a co-investment nobody says when it was bought.
    const undated = (
      await h.runtime.db.query<{ id: string }>(
        `insert into core.investment (investment_number, vehicle_id, portfolio_company_id, sponsor_id, deal_type, entry_date, entry_date_basis)
         select 'EV-010', i.vehicle_id, i.portfolio_company_id, i.sponsor_id, i.deal_type, '2025-03-31', 'first_on_record'
           from core.investment i
          where i.deal_type = 'deal_type.co_invest_equity'
            and not exists (select 1 from core.walled_record w where w.entity_id in (i.id, i.sponsor_id))
          limit 1
         returning id`,
      )
    )[0];
    if (undated === undefined) throw new Error('no co-investment on no wall');
    const dateIt = (day: string) =>
      h.runtime.db.query(
        "update core.investment set entry_date = $2, entry_date_basis = 'stated' where id = $1",
        [undated.id, day],
      );
    try {
      expect(
        problem((await command('head.one', statistic.id, { command: 'approve' }).expect(422)).body)
          .detail,
      ).toBe(
        'approved_statistic: a statistic is approved only while the rule still gives its value at its as-of date: withdraw it and propose it again',
      );
      await command('head.one', statistic.id, { command: 'withdraw', reason: REASON }).expect(200);
      const again = await propose('ir.one', { name: CO, asOf, expiresAt: '2026-12-31' }).expect(
        422,
      );
      expect(problem(again.body).detail).toBe(
        STATISTIC_REFUSALS.undated(CO, asOf, statistic.value, String(Number(statistic.value) + 1)),
      );
      await dateIt('2022-02-10');
      expect((await proposed('ir.one', asOf)).value).toBe(String(Number(statistic.value) + 1));
    } finally {
      // After every date the other tests count at.
      await dateIt('2025-06-30');
    }
  });

  it('withdraws a Proposed or Approved statistic with a reason it keeps out of the event, and nothing moves out of Withdrawn', async () => {
    const proposal = await proposed('ir.one', '2023-12-31');
    const approval = await proposed('ir.one', '2023-09-30');
    await command('head.one', approval.id, { command: 'approve' }).expect(200);
    // A value is never changed: no command takes one.
    for (const bad of [
      { command: 'withdraw' },
      { command: 'withdraw', reason: '  ' },
      { command: 'edit', value: '99' },
    ])
      expect(problem((await command('head.one', approval.id, bad).expect(400)).body).type).toBe(
        `${PROBLEM}validation`,
      );
    for (const who of ['ir.one', 'viewer.one', 'ops.one', 'audit.one'])
      expect(
        problem(
          (await command(who, approval.id, { command: 'withdraw', reason: REASON }).expect(403))
            .body,
        ).type,
        who,
      ).toBe(`${PROBLEM}forbidden`);
    for (const [target, before] of [
      [proposal, 'Proposed'],
      [approval, 'Approved'],
    ] as const) {
      const res = await command('head.one', target.id, {
        command: 'withdraw',
        reason: REASON,
      }).expect(200);
      expect(approvedStatistic.parse(res.body)).toMatchObject({
        state: 'Withdrawn',
        value: target.value,
        withdrawnBy: personOf('head.one'),
        withdrawReason: REASON,
      });
      expect(await events('statistic.withdraw', target.id)).toEqual([
        {
          actor_id: idOf('head.one'),
          details: { name: CO, asOf: target.asOf, state: { before, after: 'Withdrawn' } },
        },
      ]);
      for (const body of [{ command: 'approve' }, { command: 'withdraw', reason: REASON }])
        expect(
          problem((await command('head.one', target.id, body).expect(409)).body).detail,
        ).toMatch(/is not allowed from Withdrawn/);
    }
  });

  it('answers 404 for a statistic that is not there or not an id, and 412 for a stale If-Match', async () => {
    for (const id of [MISSING, 'not-an-id'])
      expect(
        problem((await command('head.one', id, { command: 'approve' }).expect(404)).body).type,
      ).toBe(`${PROBLEM}not-found`);
    const statistic = await proposed('ir.one', '2023-06-30');
    const stale = await command(
      'head.one',
      statistic.id,
      { command: 'approve' },
      randomUUID(),
      '"7"',
    ).expect(412);
    expect(problem(stale.body).type).toBe(`${PROBLEM}stale-row-version`);
  });

  it('replays a command for the same key: it moves once and is audited once', async () => {
    const statistic = await proposed('ir.one', '2022-09-30');
    const key = randomUUID();
    const body = { command: 'withdraw', reason: REASON };
    const first = await command('head.one', statistic.id, body, key).expect(200);
    const again = await command('head.one', statistic.id, body, key).expect(200);
    expect(again.headers[REPLAYED]).toBe('true');
    expect(again.body).toEqual(first.body);
    expect(await events('statistic.withdraw', statistic.id)).toHaveLength(1);
  });
});
