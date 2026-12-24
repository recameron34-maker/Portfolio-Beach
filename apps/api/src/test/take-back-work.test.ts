import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { calendarPage, commentPage, keptViews, taskPage, workPage } from '@pb/contracts';
import type { RecordKey } from '@pb/contracts';
import { bookAs, rowsReader, smallBook, takeAndApprove } from './book-kit.js';
import type { BookAs } from './book-kit.js';
import { doublesAs, enterAsNew, idOf, settle } from './doubles-kit.js';
import type { Pair } from './doubles-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';
import { differences, takeBackAs, takeItBack, wholeBook } from './take-back-kit.js';

/*
 * What the team said and planned about a record (decision 0041 D32 and D50): it leaves the book with
 * the record, and goes to the other one when two are joined (D39). A comment cannot be deleted by
 * anybody, so a record that a comment kept in the book could never be taken back.
 */

let h: Harness;
let ops: BookAs;

beforeAll(async () => {
  h = await startHarness({ emptyBook: true, bookReader: rowsReader });
  ops = bookAs(h, 'ops.one');
  await takeAndApprove(ops, smallBook);
}, 180_000);
afterAll(async () => {
  await h.close();
});

const DAY = '2025-07-08';
const post = async (path: string, body: object, who = 'deal.one'): Promise<void> => {
  await h.http().post(`/api/v1${path}`).set('authorization', h.as(who)).send(body).expect(201);
};
const get = async (path: string, who = 'deal.one'): Promise<unknown> =>
  (await h.http().get(`/api/v1${path}`).set('authorization', h.as(who)).expect(200)).body;

/** A comment that names somebody, a meeting for one person, a task and a reminder. */
async function sayAbout(about: RecordKey, word: string): Promise<void> {
  const [person] = await h.runtime.db.query<{ id: string }>(
    `select id from core.app_user where external_id = 'head.one'`,
  );
  const id = person?.id ?? '';
  await post('/comments', { about, body: `${word} called`, names: [id] });
  await post('/schedule-entries', {
    kind: 'meeting',
    title: `${word} terms`,
    firstDay: DAY,
    lastDay: DAY,
    about,
    people: [id],
  });
  await post('/tasks', { title: `${word} papers`, dueDate: DAY, about });
}
const remind = (
  sponsorId: string,
  fundId: string,
  contactId: string | null = null,
): Promise<unknown> =>
  h.runtime.db.query(
    `insert into doc.expected_reminder (sending_id, sponsor_id, sponsor_fund_id, contact_id, period_end, doc_type, sent_on, created_by)
       select $1, $2, $3, $4, '2025-03-31', 'doc_type.quarterly_financials', '2025-06-20', id
         from core.app_user where external_id = 'ops.one'`,
    [randomUUID(), sponsorId, fundId, contactId],
  );
/** What the pages of the team say of a word, for somebody who reads everything. */
const said = async (word: string): Promise<number[]> => {
  const { items } = taskPage.parse(await get('/tasks?limit=200', 'head.one'));
  const { entries } = calendarPage.parse(await get('/calendar?month=2025-07', 'head.one'));
  return [items, entries].map((list) => JSON.stringify(list).split(word).length - 1);
};
const commentsOn = async ({ entity, id }: RecordKey): Promise<string[]> =>
  commentPage
    .parse(await get(`/comments?entity=${entity}&entityId=${id}`))
    .items.map(({ body }) => body);
/** Keeps the list of positions of one sponsor, and says how many filters it opens without. */
const keepViewOf = (sponsor: string, name: string): Promise<void> =>
  post('/views', { page: '/portfolio', name, filters: { sponsor } });
const leftOutOf = async (name: string): Promise<number | undefined> =>
  keptViews.parse(await get('/views')).items.find((view) => view.name === name)?.leftOut;

describe('what was said and planned about a record', () => {
  it('is named beside it when it is taken back, and leaves with it', async () => {
    const before = await wholeBook(h);
    const file = await takeAndApprove(ops, [
      { kind: 'sponsor', values: { sponsor: 'Trial Avocet Partners' } },
      { kind: 'fund', values: { sponsor: 'Trial Avocet Partners', fund: 'Trial Avocet Fund I' } },
    ]);
    const sponsor = await idOf(h, 'sponsor', 'Trial Avocet Partners');
    await sayAbout({ entity: 'core.sponsor', id: sponsor }, 'Avocet');
    await remind(sponsor, await idOf(h, 'fund', 'Trial Avocet Fund I'));
    await keepViewOf(sponsor, 'Avocet alone');
    expect([await said('Avocet'), await leftOutOf('Avocet alone')]).toEqual([
      [expect.any(Number), expect.any(Number)],
      0,
    ]);
    expect(await said('Avocet')).not.toEqual([0, 0]);
    const { leaves, stays, stops } = await takeBackAs(h, 'ops.one').show(file.id);
    expect([stays, stops]).toEqual([[], null]);
    expect(leaves.map(({ called, count }) => `${count} ${called}`).sort()).toEqual([
      '1 comment',
      '1 entry of the schedule',
      '1 fund',
      '1 reminder',
      '1 sponsor',
      '1 task',
    ]);
    await takeItBack(h, file.id);
    // A view is somebody's own and no record of the book: it stays, and opens without that sponsor.
    expect(differences(before, await wholeBook(h))).toEqual([
      expect.stringMatching(/^ops\.kept_view\|\S+ is new: .*Avocet alone/),
    ]);
    expect([await said('Avocet'), await leftOutOf('Avocet alone')]).toEqual([[0, 0], 1]);
  });

  it('keeps the person who was asked for the papers of a fund that stays', async () => {
    await takeAndApprove(ops, [
      { kind: 'sponsor', values: { sponsor: 'Trial Dunlin Partners' } },
      { kind: 'fund', values: { sponsor: 'Trial Dunlin Partners', fund: 'Trial Dunlin Fund I' } },
    ]);
    const file = await takeAndApprove(ops, [
      {
        kind: 'contact',
        values: {
          sponsor: 'Trial Dunlin Partners',
          fullName: 'Robin Example',
          email: 'robin@dunlin.example',
        },
      },
    ]);
    const [sponsor, fund, person] = [
      await idOf(h, 'sponsor', 'Trial Dunlin Partners'),
      await idOf(h, 'fund', 'Trial Dunlin Fund I'),
      (await ops.records('contact', '?q=robin@dunlin.example')).items[0]?.id ?? '',
    ];
    await remind(sponsor, fund, person);
    const { leaves, stays } = await takeBackAs(h, 'ops.one').show(file.id);
    expect(leaves).toEqual([]);
    expect(stays.map(({ because, words }) => [because, words])).toEqual([
      ['work', 'They were asked for the papers of something that stays.'],
    ]);
  });

  it('goes to the one that stays when two are joined, and back when that is undone', async () => {
    const [ONE, TWO] = ['Trial Curlew Partners', 'Trial Curlew Partners LLC'];
    await enterAsNew(h, 'sponsor', { sponsor: ONE }, 'sponsor');
    await enterAsNew(h, 'sponsor', { sponsor: TWO }, 'sponsor');
    await enterAsNew(h, 'fund', { sponsor: TWO, fund: 'Trial Curlew Fund I' }, 'fund');
    const pair: Pair = ['sponsor', await idOf(h, 'sponsor', ONE), await idOf(h, 'sponsor', TWO)];
    const [stays, leaves] = [pair[1], pair[2]].map((id): RecordKey => ({
      entity: 'core.sponsor',
      id,
    }));
    if (stays === undefined || leaves === undefined) throw new Error('two sponsors');
    await sayAbout(leaves, 'Curlew');
    await remind(leaves.id, await idOf(h, 'fund', 'Trial Curlew Fund I'));
    await keepViewOf(leaves.id, 'Curlew alone');
    const before = await wholeBook(h);
    await settle(h, pair);
    expect([await commentsOn(stays), await leftOutOf('Curlew alone')]).toEqual([
      ['Curlew called'],
      1,
    ]);
    const moved = await h.runtime.db.query<{ n: number }>(
      `select (select count(*) from ops.schedule_entry where regarding_id = $1)::int
            + (select count(*) from ops.task where regarding_id = $1)::int
            + (select count(*) from doc.expected_reminder where sponsor_id = $1)::int as n`,
      [stays.id],
    );
    expect(moved).toEqual([{ n: 3 }]);
    // What is said since is said of the one that stayed, and does not hold the two together.
    await post('/comments', { about: stays, body: 'Said since', names: [] });
    await settle(h, pair);
    const after = differences(before, await wholeBook(h));
    expect(after).toEqual([expect.stringMatching(/^ops\.comment\|\S+ is new: .*Said since/)]);
    expect([await commentsOn(stays), await commentsOn(leaves)]).toEqual([
      ['Said since'],
      ['Curlew called'],
    ]);
    expect(await leftOutOf('Curlew alone')).toBe(0);
  });
});

describe('what was asked and waits for a decision', () => {
  /** The corrections that wait, by what for: of what, whether it is theirs, and whether they asked. */
  type Line = [of: string, mine: string | null, barred: boolean];
  const waiting = async (who: string): Promise<Record<string, Line>> => {
    const { lines } = workPage.parse(await get('/work?who=everyone&kind=correction', who));
    return Object.fromEntries(
      lines.map(({ facts: { code, text, pair }, mine, barred }): [string, Line] => [
        code ?? '',
        [text ?? `${pair?.leaves.name ?? ''} and ${pair?.stays.name ?? ''}`, mine, barred],
      ]),
    );
  };

  it('stands in My work of an approver who did not ask, until it was decided', async () => {
    const file = await takeAndApprove(ops, [
      { kind: 'sponsor', values: { sponsor: 'Trial Egret Partners' } },
    ]);
    const [ONE, TWO] = ['Trial Fulmar Partners', 'Trial Fulmar Partners LLC'];
    await enterAsNew(h, 'sponsor', { sponsor: ONE }, 'sponsor');
    await enterAsNew(h, 'sponsor', { sponsor: TWO }, 'sponsor');
    const pair: Pair = ['sponsor', await idOf(h, 'sponsor', ONE), await idOf(h, 'sponsor', TWO)];
    expect(await waiting('head.one')).toEqual({});
    await takeBackAs(h, 'ops.one').ask(file.id);
    await doublesAs(h, 'head.one').ask(pair);
    const [name, names] = ['holdings.xlsx', `${TWO} and ${ONE}`];
    expect(await waiting('head.one')).toEqual({
      take_back: [name, 'role', false],
      join: [names, null, true],
    });
    expect(await waiting('ops.one')).toEqual({
      take_back: [name, null, false],
      join: [names, null, false],
    });

    // Behind a wall, neither is said to be there to somebody who is outside it.
    const wall = randomUUID();
    const { query } = h.runtime.db;
    await query("insert into core.wall (id, name) values ($1, 'Project Tern')", [wall]);
    await query(
      `insert into core.wall_member (wall_id, user_id)
         select $1, id from core.app_user where external_id = 'head.one'`,
      [wall],
    );
    await query(
      `insert into core.walled_record (wall_id, entity, entity_id)
         select $1, 'sponsor', id from core.sponsor where name = any($2::text[])`,
      [wall, ['Trial Egret Partners', TWO]],
    );
    expect(Object.keys(await waiting('head.one'))).toHaveLength(2);
    expect(await waiting('audit.one')).toEqual({});
    // Who asked is told of the request, also once they may not see all of the file any more.
    expect(await waiting('ops.one')).toEqual({ take_back: [name, null, false] });
    await query('delete from core.walled_record where wall_id = $1', [wall]);

    await takeBackAs(h, 'head.one').approve(file.id);
    await doublesAs(h, 'head.one').command(pair, { command: 'withdraw' });
    expect(await waiting('head.one')).toEqual({});
  });
});
