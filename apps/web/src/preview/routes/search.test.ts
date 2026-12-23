import { beforeEach, describe, expect, it } from 'vitest';
import { searchAnswer, taskRow } from '@pb/contracts';
import type { SearchAnswer, SearchGroup, SearchKind } from '@pb/contracts';
import { CO, companyListFixture } from '../../pages/portfolio/company-fixtures.js';
import { getKey } from '../keys.js';
import { createPreviewFetch } from '../shim.js';
import { createPreviewState } from '../state.js';
import type { PreviewState } from '../state.js';
import { IDS, USERS, buildWorld, hubDocument, send } from '../test-fixtures.js';

/** The search box in the demo: every kind as its own page has it, for the person who asks. */

const never: typeof fetch = () =>
  Promise.reject(new Error('real fetch must not be called for API routes'));
const world = buildWorld();
let state: PreviewState;
let f: typeof fetch;

beforeEach(() => {
  state = createPreviewState();
  f = createPreviewFetch(world.fixtures, never, { state });
  window.__pbPreviewMisses = [];
});

const search = async (who: string, q: string): Promise<SearchAnswer> =>
  searchAnswer.parse((await send(f, who, 'GET', `/api/v1/search?q=${encodeURIComponent(q)}`)).json);
const of = <K extends SearchKind>(
  answer: SearchAnswer,
  kind: K,
): Extract<SearchGroup, { kind: K }> | undefined =>
  answer.groups.find((g): g is Extract<SearchGroup, { kind: K }> => g.kind === kind);

describe('the search of the demo', () => {
  it('shows at most five of a kind beside how many there are, itself first', async () => {
    const positions = of(await search('ops.one', 'inv'), 'investment');
    expect(positions?.total).toBe(5);
    expect(positions?.items.map((p) => p.investmentNumber)).toEqual([
      'INV-0001',
      'INV-DONE',
      'INV-LOCK',
      'INV-STATES',
      'INV-TWO',
    ]);
    const notices = of(await search('ops.one', 'states'), 'notice');
    expect(notices?.total).toBe(7);
    expect(notices?.items).toHaveLength(5);
  });

  it('finds a company with how many positions our vehicles have in it, or have had', async () => {
    const path = '/api/v1/companies';
    const { fixtures } = buildWorld();
    fixtures.bodies[path] = JSON.stringify(companyListFixture());
    fixtures.responses[getKey('ops.one', path)] = {
      status: 200,
      contentType: 'application/json',
      body: path,
    };
    f = createPreviewFetch(fixtures, never, { state });
    // Two are held and one was sold: all three are on record.
    expect(of(await search('ops.one', 'fern'), 'company')?.items).toEqual([
      { id: CO.fern, name: 'Trial Fern Logistics', positions: 3 },
    ]);
    const [oak] = of(await search('ops.one', 'oak'), 'company')?.items ?? [];
    expect(oak?.positions).toBe(0);
  });

  it('neither names nor counts what stands behind a wall', async () => {
    const walled = world.opportunities.find((d) => d.id === IDS.opportunity.walled);
    if (walled === undefined) throw new Error('the world has a walled deal');
    const inside = await search(USERS.dealWall.externalId, walled.name);
    expect(of(inside, 'deal')?.items.map(({ id }) => id)).toContain(walled.id);
    const outside = await search(USERS.deal.externalId, walled.name);
    expect(JSON.stringify(outside)).not.toContain(walled.id);
    expect(of(await search('deal.one', 'inv wall'), 'investment')).toBeUndefined();
  });

  it('names no kind that a role does not read, and asks nothing for signs alone', async () => {
    expect(of(await search(USERS.admin.externalId, 'test'), 'deal')).toBeUndefined();
    // Not every list is recorded in the world of these tests, so a search that asks says so here.
    expect(window.__pbPreviewMisses).not.toEqual([]);
    window.__pbPreviewMisses = [];
    expect((await search('ops.one', '&')).groups).toEqual([]);
    expect(window.__pbPreviewMisses).toEqual([]);
  });

  it('finds a task by what is to be done, open before done, for whoever reads what it is about', async () => {
    const give = async (who: string, body: Record<string, unknown>): Promise<string> =>
      taskRow.parse((await send(f, who, 'POST', '/api/v1/tasks', body)).json).id;
    const member = USERS.dealWall.externalId;
    const done = await give('ops.one', { title: 'Quillrush: the first draft' });
    await send(f, 'ops.one', 'POST', `/api/v1/tasks/${done}/commands`, { command: 'done' });
    const open = await give('ops.one', { title: 'Send the quillrush papers' });
    const walled = await give(member, {
      title: 'Ask for the quillrush budget',
      about: { entity: 'deal.opportunity', id: IDS.opportunity.walled },
      dueDate: '2026-03-31',
    });
    const seenBy = async (who: string) => {
      const tasks = of(await search(who, 'quillr'), 'task');
      return [tasks?.total, tasks?.items.map(({ id, about }) => [id, about?.name ?? null])];
    };
    const name = world.opportunities.find((d) => d.id === IDS.opportunity.walled)?.name;
    expect(await seenBy(member)).toEqual([
      3,
      [
        [walled, name],
        [open, null],
        [done, null],
      ],
    ]);
    const others = [
      [open, null],
      [done, null],
    ];
    for (const who of ['ops.one', USERS.deal.externalId])
      expect(await seenBy(who), who).toEqual([2, others]);
  });

  it('says where in a document the words stand, and never what it says there', async () => {
    const filed = hubDocument({
      title: 'Trial quarterly report',
      fileName: 'trial_q2.pdf',
      textExcerpt: '\fContents of the report\fA covenant was waived in May',
    });
    state.documents.set(filed.id, filed);
    const [hit] = of(await search('ops.one', 'covenant trial'), 'document')?.items ?? [];
    expect(hit).toEqual({
      id: filed.id,
      title: 'Trial quarterly report',
      fileName: 'trial_q2.pdf',
      foundIn: 'text',
      page: 2,
    });
    expect(of(await search('ops.one', 'q2'), 'document')?.items[0]).toMatchObject({
      foundIn: 'name',
      page: null,
    });
  });
});
