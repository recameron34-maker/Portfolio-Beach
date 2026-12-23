import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API_PREFIX, commentRow, ROUTES, scheduleEntryRow, taskRow } from '@pb/contracts';
import type { RecordKey } from '@pb/contracts';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/** A word that stands nowhere in the made-up book. */
const WORD = 'Zanzibar';

/** These answer to anybody, before a role or a wall is asked about, and hold nothing of the book. */
const OPEN = ['/health/live', '/health/ready'];
/** Whoever runs the walls is told what stands behind each. */
const WALLS = '/walls';

describe('what the team writes about a record behind a wall', () => {
  let h: Harness;
  /** Each walled position and deal, who is inside, and what somebody there wrote about it. */
  const walled: { about: RecordKey; inside: string[]; writer: string; written: string[] }[] = [];

  const get = (who: string, path: string) =>
    h.http().get(`/api/v1${path}`).set('authorization', h.as(who));
  const post = async (who: string, path: string, body: object): Promise<unknown> =>
    (await h.http().post(`/api/v1${path}`).set('authorization', h.as(who)).send(body).expect(201))
      .body as unknown;

  beforeAll(async () => {
    h = await startHarness();
    const rows = await h.runtime.db.query<{ entity: string; id: string; member: string }>(
      `select r.entity, r.entity_id as id, u.external_id as member
         from core.walled_record r
         join core.wall_member m on m.wall_id = r.wall_id
         join core.app_user u on u.id = m.user_id
        where r.entity in ('investment', 'opportunity') order by 1, 2, 3`,
    );
    const day = '2025-07-08';
    for (const id of new Set(rows.map((row) => row.id))) {
      const of = rows.filter((row) => row.id === id);
      const inside = of.map(({ member }) => member);
      const writer = h.dataset.users.find(
        ({ roles, externalId }) => roles.includes('deal_team') && inside.includes(externalId),
      );
      if (writer === undefined) continue;
      const about: RecordKey = {
        entity: of[0]?.entity === 'investment' ? 'core.investment' : 'deal.opportunity',
        id,
      };
      const write = (path: string, body: object) => post(writer.externalId, path, body);
      const entry = scheduleEntryRow.parse(
        await write('/schedule-entries', {
          kind: 'meeting',
          title: `${WORD} terms`,
          place: `${WORD} hall`,
          note: `${WORD} asks for a day more`,
          firstDay: day,
          lastDay: day,
          about,
          people: [writer.id],
        }),
      );
      const task = taskRow.parse(
        await write('/tasks', { title: `${WORD} papers`, dueDate: day, about }),
      );
      const comment = commentRow.parse(
        await write('/comments', { about, body: `${WORD} called`, names: [writer.id] }),
      );
      walled.push({
        about,
        inside,
        writer: writer.externalId,
        written: [entry.id, task.id, comment.id],
      });
    }
  }, 250_000);
  afterAll(async () => {
    await h.close();
  });

  it('is there for whoever wrote it, about a position and about a deal', async () => {
    expect(new Set(walled.map(({ about }) => about.entity))).toEqual(
      new Set(['core.investment', 'deal.opportunity']),
    );
    for (const { writer } of walled)
      for (const path of ['/calendar?month=2025-07', '/tasks', '/work?who=everyone'])
        expect((await get(writer, path).expect(200)).text, `${writer} ${path}`).toContain(WORD);
  });

  it('leaves no trace for anybody outside, in any list of the portal, whatever is looked for', async () => {
    const lists = ROUTES.filter(({ method, path }) => method === 'GET' && !path.includes('{'))
      .map(({ path }) => path.replace(API_PREFIX, ''))
      .filter((path) => !OPEN.includes(path) && path !== WALLS);
    // The ways the pages ask for more than a list says by itself.
    const wider = [
      '/calendar?month=2025-07&months=12',
      '/work?who=everyone',
      '/work?who=nobody',
      '/tasks?state=done&limit=200',
      '/audit/events?show=all&limit=200',
    ];
    const asked = [...lists, ...wider, ...lists.map((path) => `${path}?q=${WORD}`)];
    /** One person of each set of roles that has somebody outside. */
    const outsiders = new Map(
      h.dataset.users
        .filter(({ externalId }) => walled.some(({ inside }) => !inside.includes(externalId)))
        .map(({ externalId, roles }) => [[...roles].sort().join(), externalId]),
    );
    expect(
      ['deal_team', 'investor_relations', 'operations', 'platform_admin', 'viewer'].filter(
        (role) => !outsiders.has(role),
      ),
    ).toEqual([]);
    const traces: string[] = [];
    for (const who of outsiders.values()) {
      const hidden = walled.filter(({ inside }) => !inside.includes(who));
      for (const path of asked) {
        const { text } = await get(who, path);
        // A refusal and the search say back what was asked: that is no trace.
        const said = text.replaceAll(`q=${WORD}`, '').replaceAll(`"q":"${WORD}"`, '');
        if (hidden.length === walled.length && said.includes(WORD)) traces.push(`${who} ${path}`);
        for (const { about, written } of hidden) {
          if (said.includes(about.id)) traces.push(`${who} ${path}: the ${about.entity}`);
          // The trail says that something was done, by whom and when, and never to what.
          if (!path.startsWith('/audit') && written.some((id) => said.includes(id)))
            traces.push(`${who} ${path}: what was written about the ${about.entity}`);
        }
      }
    }
    expect(traces).toEqual([]);
  }, 250_000);
});
