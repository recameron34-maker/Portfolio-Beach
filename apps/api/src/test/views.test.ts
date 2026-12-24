import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { keptViews } from '@pb/contracts';
import type { KeepViewCommand, KeptView } from '@pb/contracts';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * The views that are kept of a list (decision 0041, D31): a person's own are theirs alone, a
 * shared one is the team's to open and its owner's to change, and none of them tells anyone of a
 * record behind a wall (SEC-5.3).
 */

let h: Harness;

beforeAll(async () => {
  h = await startHarness();
}, 300_000);
afterAll(async () => {
  await h.close();
});

const PATH = '/api/v1/views';
const views = async (who: string): Promise<KeptView[]> => {
  const answer = await h.http().get(PATH).set('authorization', h.as(who)).expect(200);
  return keptViews.parse(answer.body).items;
};
const keep = (who: string, view: KeepViewCommand | Record<string, unknown>) =>
  h.http().post(PATH).set('authorization', h.as(who)).send(view);
/** Keeps a view and answers the one that was made. */
const kept = async (who: string, view: KeepViewCommand): Promise<KeptView> => {
  const answer = await keep(who, view).expect(201);
  const made = keptViews
    .parse(answer.body)
    .items.find((v) => v.keptBy === null && v.page === view.page && v.name === view.name.trim());
  if (made === undefined) throw new Error('the view that was kept is not in the answer');
  return made;
};
const nameOf = (who: string): string =>
  h.dataset.users.find((u) => u.externalId === who)?.displayName ?? '';
const events = (action: string) =>
  h.runtime.db.query<{ entity: string; entity_id: string; details: unknown }>(
    `select entity, entity_id::text, details from audit.event
      where action = '${action}' order by at desc, id desc`,
  );

describe('keeping a view', () => {
  it("is the person's own until it is shared, and holds what the address says", async () => {
    const vehicle = h.dataset.vehicles[0]?.id ?? '';
    const view = await kept('viewer.one', {
      page: '/portfolio',
      name: '  Sample Beach, by NAV ',
      filters: { vehicle, status: 'all', sort: '-nav' },
    });
    expect(view).toMatchObject({
      page: '/portfolio',
      name: 'Sample Beach, by NAV',
      filters: { vehicle, status: 'all', sort: '-nav' },
      leftOut: 0,
      shared: false,
      keptBy: null,
      first: false,
    });
    expect((await views('viewer.one')).map((v) => v.id)).toContain(view.id);
    expect((await views('deal.one')).map((v) => v.id)).not.toContain(view.id);
    // The trail says that a view was kept and of which page, and never what it is called.
    const [event] = await events('view.keep');
    expect(event).toEqual({
      entity: 'ops.kept_view',
      entity_id: view.id,
      details: { page: '/portfolio', shared: false },
    });
  });

  it('refuses what the page does not have in its address', async () => {
    const view = { page: '/portfolio', name: 'Another', filters: {} };
    for (const wrong of [
      { ...view, page: '/admin/flags' },
      { ...view, filters: { severity: 'high' } },
      { ...view, filters: { status: 'Active' } },
      { ...view, filters: { vehicle: 'Sample Beach Co-Invest I' } },
      // Half of a character that takes two: the column of the filters does not take it.
      { ...view, page: '/sponsors', filters: { q: 'Cedar \u{1f332}'.slice(0, -1) } },
      { ...view, name: '   ' },
      { ...view, owner: h.dataset.users[0]?.id },
    ])
      await keep('viewer.one', wrong).expect(400);
  });

  it('keeps one view under a name on one page, whatever its capitals', async () => {
    await kept('viewer.one', { page: '/sponsors', name: 'Core', filters: { q: 'growth' } });
    const again = await keep('viewer.one', { page: '/sponsors', name: 'CORE', filters: {} });
    expect(again.status).toBe(409);
    expect((again.body as { detail: string }).detail).toMatch(/under that name already/);
    await kept('viewer.one', { page: '/portfolio/vehicles', name: 'Core', filters: {} });
    await kept('deal.one', { page: '/sponsors', name: 'Core', filters: {} });
  });
});

describe('changing a view', () => {
  it('puts other filters in it, held to its page like the first ones', async () => {
    const view = await kept('deal.one', {
      page: '/sponsors',
      name: 'Growth',
      filters: { q: 'growth' },
    });
    const change = (body: Record<string, unknown>) =>
      h.http().patch(`${PATH}/${view.id}`).set('authorization', h.as('deal.one')).send(body);
    await change({ filters: { status: 'all' } }).expect(400);
    await change({}).expect(400);
    await change({ filters: { q: 'capital' } }).expect(200);
    expect((await views('deal.one')).find((v) => v.id === view.id)).toMatchObject({
      name: 'Growth',
      filters: { q: 'capital' },
    });
    const taken = await kept('deal.one', { page: '/sponsors', name: 'Credit', filters: {} });
    const answer = await h
      .http()
      .patch(`${PATH}/${taken.id}`)
      .set('authorization', h.as('deal.one'))
      .send({ name: 'growth' });
    expect(answer.status).toBe(409);
  });
});

describe('a view of a page that lost a filter since', () => {
  it('opens without it and is still renamed, shared and given other filters', async () => {
    const view = await kept('deal.one', { page: '/sponsors', name: 'Old', filters: {} });
    await h.runtime.db.query(
      `update ops.kept_view set filters = '{"tier": "core", "q": "growth"}' where id = $1`,
      [view.id],
    );
    const now = async (): Promise<KeptView | undefined> =>
      (await views('deal.one')).find((v) => v.id === view.id);
    expect(await now()).toMatchObject({ filters: { q: 'growth' }, leftOut: 1 });
    const change = (body: Record<string, unknown>) =>
      h.http().patch(`${PATH}/${view.id}`).set('authorization', h.as('deal.one')).send(body);
    await change({ name: 'Renamed' }).expect(200);
    await change({ shared: true }).expect(200);
    expect(await now()).toMatchObject({ name: 'Renamed', shared: true, leftOut: 1 });
    await change({ filters: { q: 'capital' } }).expect(200);
    expect(await now()).toMatchObject({ filters: { q: 'capital' }, leftOut: 0 });
  });
});

describe('a view the team shares', () => {
  it('is opened by everyone and changed by its owner alone', async () => {
    const view = await kept('ops.one', {
      page: '/valuations',
      name: 'Waiting for approval',
      filters: { state: 'DealTeamApproved' },
      shared: true,
    });
    const theirs = (await views('viewer.one')).find((v) => v.id === view.id);
    expect(theirs).toMatchObject({ shared: true, keptBy: nameOf('ops.one'), first: false });
    const ask = h.http();
    const as = h.as('viewer.one');
    for (const answer of [
      await ask.patch(`${PATH}/${view.id}`).set('authorization', as).send({ name: 'Mine' }),
      await ask.patch(`${PATH}/${view.id}`).set('authorization', as).send({ filters: {} }),
      await ask.patch(`${PATH}/${view.id}`).set('authorization', as).send({ shared: false }),
      await ask.delete(`${PATH}/${view.id}`).set('authorization', as),
    ]) {
      expect(answer.status).toBe(403);
      expect((answer.body as { detail: string }).detail).toBe(
        'Only the person who keeps a view can change it.',
      );
    }
    // Not shared any more, it is gone for the others, and unknown to them like any other id.
    await ask
      .patch(`${PATH}/${view.id}`)
      .set('authorization', h.as('ops.one'))
      .send({ shared: false, name: 'To approve' })
      .expect(200);
    expect((await views('viewer.one')).map((v) => v.id)).not.toContain(view.id);
    for (const id of [view.id, '00000000-0000-4000-8000-00000000dead', 'no-id'])
      await ask.patch(`${PATH}/${id}`).set('authorization', as).send({ name: 'Mine' }).expect(404);
    const [event] = await events('view.change');
    expect(event?.details).toEqual({
      page: '/valuations',
      renamed: true,
      refiltered: false,
      shared: { before: true, after: false },
    });
    const after = await ask
      .delete(`${PATH}/${view.id}`)
      .set('authorization', h.as('ops.one'))
      .expect(200);
    expect(keptViews.parse(after.body).items.map((v) => v.id)).not.toContain(view.id);
    expect((await events('view.remove'))[0]?.entity_id).toBe(view.id);
  });

  it('is not given to someone whose role does not read the list of its page', async () => {
    const wires = {
      page: '/capital-activity/wires',
      name: 'Waiting for a call back',
      filters: { counterparty: 'example' },
      shared: true,
    };
    const { id } = await kept('ops.one', wires);
    expect((await views('head.one')).map((view) => view.id)).toContain(id);
    expect((await views('viewer.one')).map((view) => view.id)).not.toContain(id);
    await keep('viewer.one', { ...wires, shared: false }).expect(403);
  });

  it('can be the first thing a page shows one person, and no other', async () => {
    const view = await kept('ops.one', {
      page: '/capital-activity',
      name: 'Not settled',
      filters: { settled: 'no' },
      shared: true,
      first: true,
    });
    expect(view.first).toBe(true);
    const first = (who: string, id: string, is: boolean) =>
      h.http().patch(`${PATH}/${id}`).set('authorization', h.as(who)).send({ first: is });
    const firstOf = async (who: string): Promise<string[]> =>
      (await views(who)).filter((v) => v.first).map((v) => v.id);
    expect(await firstOf('viewer.one')).toEqual([]);
    await first('viewer.one', view.id, true).expect(200);
    expect(await firstOf('viewer.one')).toEqual([view.id]);
    expect(await firstOf('deal.one')).toEqual([]);
    // One view of a page is its first: another takes its place, and none gives the page back.
    const own = await kept('viewer.one', {
      page: '/capital-activity',
      name: 'All of them',
      filters: {},
      first: true,
    });
    expect(await firstOf('viewer.one')).toEqual([own.id]);
    await first('viewer.one', own.id, false).expect(200);
    expect(await firstOf('viewer.one')).toEqual([]);
    expect(await firstOf('ops.one')).toEqual([view.id]);
    // One that is somebody else's own is no view to anyone but them.
    await first('deal.one', own.id, true).expect(404);
    // The choice goes with the view.
    await first('viewer.one', view.id, true).expect(200);
    await h.http().delete(`${PATH}/${view.id}`).set('authorization', h.as('ops.one')).expect(200);
    expect(await firstOf('viewer.one')).toEqual([]);
  });
});

describe('a view and a wall (SEC-5.3)', () => {
  /** Someone of the deal team inside the first wall; deal.one is outside it. */
  const insider = (): string => {
    const wall = h.dataset.walls[0];
    const user = h.dataset.users.find(
      (u) => wall?.memberUserIds.includes(u.id) && u.roles.includes('deal_team'),
    );
    if (user === undefined) throw new Error('nobody of the deal team is inside the wall');
    return user.externalId;
  };
  /** Puts a sponsor behind the first wall, with its other name, a fund, a person and a position. */
  const walledSponsor = async (): Promise<{ id: string; name: string }> => {
    const sponsor = { id: '00000000-0000-4000-8000-0000000abc01', name: 'Quillon Test Partners' };
    const { query } = h.runtime.db;
    if ((await query('select 1 from core.sponsor where id = $1', [sponsor.id])).length > 0)
      return sponsor;
    await query(
      `insert into core.sponsor (id, name, canonical_name, tier)
       values ($1, $2, lower($2), 'sponsor_tier.watch')`,
      [sponsor.id, sponsor.name],
    );
    await query(
      `insert into core.walled_record (wall_id, entity, entity_id) values ($1, 'sponsor', $2)`,
      [h.dataset.walls[0]?.id, sponsor.id],
    );
    await query(
      `insert into core.record_alias (sponsor_id, alias) values ($1, 'Quandary Capital'), ($1, 'Quémont Avoirs')`,
      [sponsor.id],
    );
    await query(
      `insert into core.sponsor_fund (sponsor_id, name, canonical_name) values ($1, 'Quorvex Fund II', 'quorvex fund ii')`,
      [sponsor.id],
    );
    await query(
      `insert into rel.contact (sponsor_id, full_name, email) values ($1, 'Quenby Sample', 'quenby@sample.example')`,
      [sponsor.id],
    );
    const [company] = await query<{ id: string }>(
      `insert into core.portfolio_company (name, canonical_name) values ('Quasselt Holdings', 'quasselt holdings') returning id`,
    );
    await query(
      `insert into core.investment (investment_number, vehicle_id, portfolio_company_id, sponsor_id, deal_type, entry_date)
       values ('QWALL-001', $1, $2, $3, $4, '2024-02-15')`,
      [h.dataset.vehicles[0]?.id, company?.id, sponsor.id, h.dataset.investments[0]?.dealType],
    );
    return sponsor;
  };

  it('opens without the filter that names a record the reader may not see, and says only that', async () => {
    const sponsor = await walledSponsor();
    const view = await kept(insider(), {
      page: '/portfolio',
      name: 'With one sponsor',
      filters: { sponsor: sponsor.id, status: 'all' },
      shared: true,
    });
    expect(view).toMatchObject({ filters: { sponsor: sponsor.id, status: 'all' }, leftOut: 0 });
    const answer = await h.http().get(PATH).set('authorization', h.as('deal.one')).expect(200);
    const theirs = keptViews.parse(answer.body).items.find((v) => v.id === view.id);
    expect(theirs).toMatchObject({ filters: { status: 'all' }, leftOut: 1 });
    expect(answer.text).not.toContain(sponsor.id);
    expect(answer.text).not.toContain('Quillon');
    // Not which filter it was, nor what kind of record it named.
    expect(JSON.stringify({ ...theirs, name: '' })).not.toContain('ponsor');
  });

  it('is not shared while its name or its search names a record behind a wall', async () => {
    await walledSponsor();
    const view = { page: '/sponsors', name: 'One to watch', filters: {}, shared: true };
    for (const [telling, named] of [
      [{ ...view, name: 'Quillon Test Partners' }, 'Quillon Test Partners'],
      [{ ...view, name: 'What Quillon Test Partners IV holds' }, 'Quillon Test Partners'],
      [{ ...view, filters: { q: 'quillo' } }, 'Quillon Test Partners'],
      // As people write it: one word of the name, its other name, and what hangs on it.
      [{ ...view, name: 'Quillon, what is late' }, 'Quillon Test Partners'],
      [{ ...view, name: 'Quandary to call back' }, 'Quandary Capital'],
      [{ ...view, name: 'Quemont to call back' }, 'Quémont Avoirs'],
      [{ ...view, name: 'Quorvex commitments' }, 'Quorvex Fund II'],
      [{ ...view, filters: { q: 'quenby' } }, 'Quenby Sample'],
      [{ ...view, name: "Quasselt's quarter" }, 'Quasselt Holdings'],
      [{ ...view, page: '/portfolio', filters: { q: 'qwall-001' } }, 'QWALL-001'],
    ] as const) {
      const answer = await keep(insider(), telling);
      expect(answer.status, JSON.stringify(telling)).toBe(422);
      expect((answer.body as { detail: string }).detail).toContain(
        `This view names ${named}, which is behind a wall`,
      );
      // For oneself it is as good as any other, until it is to be shared.
      const own = await kept(insider(), { ...telling, shared: false });
      const shared = await h
        .http()
        .patch(`${PATH}/${own.id}`)
        .set('authorization', h.as(insider()))
        .send({ shared: true });
      expect(shared.status).toBe(422);
      await h.http().delete(`${PATH}/${own.id}`).set('authorization', h.as(insider())).expect(200);
    }
    // Words that others are called by as well give nobody away.
    for (const name of ['Partners', 'Funds II and III', 'All of them'])
      await kept(insider(), { ...view, name });
    // To someone outside the wall nothing is said: the same words are only words.
    await kept('deal.one', { ...view, filters: { q: 'quillon' } });
  });
});
