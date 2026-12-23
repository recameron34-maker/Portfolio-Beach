import { beforeEach, describe, expect, it } from 'vitest';
import { keptViews } from '@pb/contracts';
import type { KeepViewCommand, KeptView } from '@pb/contracts';
import { createPreviewFetch } from '../shim.js';
import { IDS, USERS, buildWorld, problemOf, send } from '../test-fixtures.js';
import type { Answer } from '../test-fixtures.js';

/** Kept views in the demo's session, by the rules of the API (apps/api/src/test/views.test.ts). */

const never: typeof fetch = () =>
  Promise.reject(new Error('real fetch must not be called for API routes'));
const { fixtures } = buildWorld();
let f: typeof fetch;

beforeEach(() => {
  f = createPreviewFetch(fixtures, never);
  window.__pbPreviewMisses = [];
});

const PATH = '/api/v1/views';
const views = async (who: string): Promise<KeptView[]> =>
  keptViews.parse((await send(f, who, 'GET', PATH)).json).items;
const keep = (who: string, view: KeepViewCommand): Promise<Answer> =>
  send(f, who, 'POST', PATH, view);

const mine: KeepViewCommand = {
  page: '/valuations',
  name: 'Waiting for approval',
  filters: { state: 'DealTeamApproved', vehicle: IDS.vehicle },
};

describe('the views of the demo', () => {
  it("are the person's own until they share them, and theirs alone to change", async () => {
    expect((await keep('ops.one', mine)).status).toBe(201);
    expect(await views('viewer.one')).toEqual([]);
    const [own] = await views('ops.one');
    if (own === undefined) throw new Error('the view was not kept');
    expect(own).toMatchObject({ ...mine, leftOut: 0, shared: false, keptBy: null, first: false });
    const at = `${PATH}/${own.id}`;
    expect((await send(f, 'viewer.one', 'PATCH', at, { shared: true })).status).toBe(404);
    expect((await send(f, 'ops.one', 'PATCH', at, { shared: true })).status).toBe(200);
    const [theirs] = await views('viewer.one');
    expect(theirs).toMatchObject({ shared: true, keptBy: USERS.ops.displayName });
    expect((await send(f, 'viewer.one', 'PATCH', at, { name: 'Mine' })).status).toBe(403);
    expect((await send(f, 'viewer.one', 'PATCH', at, { first: true })).status).toBe(200);
    expect((await views('viewer.one'))[0]?.first).toBe(true);
    expect((await views('ops.one'))[0]?.first).toBe(false);
    expect((await send(f, 'viewer.one', 'DELETE', at)).status).toBe(403);
    expect((await send(f, 'ops.one', 'DELETE', at)).status).toBe(200);
    expect(await views('viewer.one')).toEqual([]);
  });

  it('refuses a filter the page has not, a name taken twice and a page the role does not read', async () => {
    expect((await keep('ops.one', { ...mine, filters: { stage: 'IC' } })).status).toBe(400);
    expect((await keep('ops.one', mine)).status).toBe(201);
    expect(problemOf(await keep('ops.one', { ...mine, name: 'WAITING FOR APPROVAL' })).code).toBe(
      'conflict',
    );
    const wires = { page: '/capital-activity/wires', name: 'Wires', filters: {} };
    expect((await keep('viewer.one', wires)).status).toBe(403);
    expect((await keep('ops.one', { ...wires, shared: true })).status).toBe(201);
    expect(await views('viewer.one')).toEqual([]);
  });

  it('never tells someone of a record behind a wall', async () => {
    const position = { page: '/capital-activity/commitments', name: 'One', filters: {} };
    const wall = USERS.dealWall.externalId;
    const walled = { page: '/portfolio', name: 'INV-WALL', filters: { q: 'Company 0002' } };
    expect(problemOf(await keep(wall, { ...walled, shared: true })).code).toBe(
      'names-a-walled-record',
    );
    expect((await keep(wall, walled)).status).toBe(201);
    expect((await keep(wall, { ...position, shared: true })).status).toBe(201);
  });
});
