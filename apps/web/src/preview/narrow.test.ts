import { beforeEach, describe, expect, it } from 'vitest';
import {
  auditPage,
  capitalNoticePage,
  investmentPage,
  sponsorPage,
  valuationPage,
  vehicleList,
} from '@pb/contracts';
import { createPreviewFetch } from './shim.js';
import { AS_OF, FixtureBuilder, IDS, USERS, buildWorld, problemOf, send } from './test-fixtures.js';
import type { Answer } from './test-fixtures.js';

/** A list recorded whole answers for every way its page narrows it (decision 0041, D31). */

const never: typeof fetch = () =>
  Promise.reject(new Error('real fetch must not be called for API routes'));
const world = buildWorld();
let f: typeof fetch;
const get = (who: string, path: string): Promise<Answer> => send(f, who, 'GET', path);

beforeEach(() => {
  f = createPreviewFetch(world.fixtures, never);
  window.__pbPreviewMisses = [];
});

const { viewer, dealWall, ops } = USERS;

describe('a list narrowed by its address', () => {
  it('finds a row by how the words of its names begin, and none past a wall', async () => {
    const found = async (who: string, q: string): Promise<string[]> =>
      investmentPage
        .parse((await get(who, `/api/v1/investments?limit=200&q=${encodeURIComponent(q)}`)).json)
        .items.map((p) => p.investmentNumber);
    expect(await found(viewer.externalId, 'inv done')).toEqual(['INV-DONE']);
    expect(await found(viewer.externalId, 'one')).toEqual([]);
    expect(await found(viewer.externalId, 'wall')).toEqual([]);
    expect(await found(dealWall.externalId, 'wall')).toEqual(['INV-WALL']);
    const names = async (path: string): Promise<string[]> => {
      const { json } = await get(viewer.externalId, path);
      return (path.includes('vehicles') ? vehicleList : sponsorPage)
        .parse(json)
        .items.map(({ name }) => name);
    };
    expect(await names('/api/v1/vehicles?q=vehicle%20ii')).toEqual(['Test Vehicle II']);
    expect(await names('/api/v1/sponsors?limit=200&q=test')).toEqual(['Test Sponsor']);
  });

  it('holds every filter at once, and leaves what stands beside the rows', async () => {
    const path = '/api/v1/capital-notices?limit=200';
    const whole = capitalNoticePage.parse((await get(ops.externalId, path)).json);
    const some = capitalNoticePage.parse(
      (await get(ops.externalId, `${path}&state=Extracted&vehicleId=${IDS.vehicle}&q=states`)).json,
    );
    expect(some.items.map(({ id }) => id)).toEqual([IDS.notice.Extracted]);
    expect(some.attention).toEqual(whole.attention);
    const none = await get(ops.externalId, `${path}&vehicleId=${IDS.vehicle2}`);
    expect(capitalNoticePage.parse(none.json).items).toEqual([]);
  });

  it('knows a vehicle by its id and a quarter by its end, with the changes of the session', async () => {
    const path = `/api/v1/valuations?limit=200&vehicleId=${IDS.vehicle}`;
    const ids = async (more: string): Promise<string[]> =>
      valuationPage
        .parse((await get(ops.externalId, `${path}&${more}`)).json)
        .items.map(({ id }) => id);
    expect(await ids('state=Draft')).toEqual([IDS.valuation.Draft]);
    expect(await ids('periodEnd=2024-06-30')).toEqual([IDS.valuation.OpsPrepared]);
    const row = world.valuations.find(({ id }) => id === IDS.valuation.Draft);
    const moved = await send(
      f,
      ops.externalId,
      'POST',
      `/api/v1/valuations/${IDS.valuation.Draft}/commands`,
      { command: 'prepare' },
      { 'if-match': `"${row?.rowVersion ?? 0}"` },
    );
    expect(moved.status).toBe(200);
    expect(await ids('state=Draft')).toEqual([]);
    expect(await ids('state=OpsPrepared')).toContain(IDS.valuation.Draft);
  });

  it('reads the trail by person, day and record', async () => {
    const at = (day: string): string => `${day}T09:00:00.000Z`;
    const event = (id: string, day: string, action: string, actorName: string, name: string) => ({
      id,
      at: at(day),
      actorName,
      actorType: 'user',
      action,
      entity: 'core.investment',
      entityId: IDS.open,
      reason: null,
      requestId: null,
      record: { name, date: null },
      changes: [],
      taken: null,
    });
    const items = [
      event('3', '2025-03-03', 'investment.read', ops.displayName, 'Example Forge in Trial I'),
      event('2', '2025-03-02', 'investment.update', ops.displayName, 'Example Forge in Trial I'),
      event('1', '2025-03-01', 'vehicle.update', viewer.displayName, 'Trial I'),
    ];
    const people = [ops, viewer].map(({ userId: id, displayName: name }) => ({ id, name }));
    const recorded = new FixtureBuilder(Object.values(USERS))
      .add(ops.externalId, '/api/v1/audit/events?limit=100', {
        items,
        nextCursor: null,
        previousCursor: null,
      })
      .add(ops.externalId, '/api/v1/audit/choices', { people, actions: [] })
      .build();
    f = createPreviewFetch(recorded, never);
    const ids = async (more: string): Promise<string[]> =>
      auditPage
        .parse((await get(ops.externalId, `/api/v1/audit/events?limit=100&${more}`)).json)
        .items.map(({ id }) => id);
    expect(await ids(`actorId=${ops.userId}`)).toEqual(['3', '2']);
    expect(await ids('show=changes&q=forge')).toEqual(['2']);
    expect(await ids('from=2025-03-02&to=2025-03-02')).toEqual(['2']);
    expect(await ids('action=vehicle.update')).toEqual(['1']);
  });

  it('passes on a refusal, and never answers a filter it has no rule for', async () => {
    const path = '/api/v1/vehicles';
    f = createPreviewFetch(
      new FixtureBuilder(Object.values(USERS), AS_OF)
        .forbidden(viewer.externalId, path)
        .add(ops.externalId, path, { items: [] })
        .build(),
      never,
    );
    expect((await get(viewer.externalId, `${path}?q=trial`)).status).toBe(403);
    expect(problemOf(await get(ops.externalId, `${path}?vintage=2021`)).detail).toBe(
      'This request is outside the recorded preview',
    );
  });
});
