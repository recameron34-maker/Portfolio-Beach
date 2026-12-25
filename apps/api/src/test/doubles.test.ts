import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { problemDetails } from '@pb/contracts';
import type { BookKind, BookValues, DoublePair } from '@pb/contracts';
import {
  CLIENT,
  CO_INVEST,
  CO_INVEST_TWO,
  FUND_FOUR,
  PROGRAM,
  bookAs,
  eventsOf,
  rowsReader,
  smallBook,
  takeAndApprove,
} from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { doublesAs, enterAsNew as newRecord, idOf as recordNamed, settle } from './doubles-kit.js';
import type { DoublesAs, Pair } from './doubles-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';
import { differences, trailOf, wholeBook } from './take-back-kit.js';

/*
 * Two records that are one (decision 0041 D39, docs/18 section 28): what is shown of a pair and to
 * whom, who may join them, what stops it, and how it is undone.
 */

let h: Harness;
let ops: BookAs;
let team: DoublesAs;
let head: DoublesAs;

const GROWTH = 'Example Growth Partners';
const GROWTH_LLC = 'Example Growth Partners LLC';
const HARVEST = 'Sample Harvest Partners';

beforeAll(async () => {
  h = await startHarness({
    emptyBook: true,
    bookReader: rowsReader,
    extraUsers: () => [
      {
        id: randomUUID(),
        externalId: 'both.one',
        displayName: 'Test of both',
        email: 'both@portfolio-beach.example',
        roles: ['operations' as const, 'approver' as const],
        clientIds: [],
      },
    ],
  });
  ops = bookAs(h, 'ops.one');
  team = doublesAs(h, 'ops.one');
  head = doublesAs(h, 'head.one');
  await takeAndApprove(ops, smallBook);
}, 180_000);
afterAll(async () => {
  await h.close();
});

const query = <T extends object = Record<string, unknown>>(
  text: string,
  values: unknown[] = [],
): Promise<T[]> => h.runtime.db.query<T>(text, values);

const idOf = (kind: BookKind, name: string, who?: string): Promise<string> =>
  recordNamed(h, kind, name, who);
const enterAsNew = async (
  kind: BookKind,
  values: BookValues,
  party: 'sponsor' | 'fund' | 'company' | 'client' | null = null,
): Promise<void> => {
  await newRecord(h, kind, values, party);
};
const refusal = async (answer: Promise<{ body: unknown }>): Promise<string> =>
  problemDetails.parse((await answer).body).detail ?? '';
const groups = (side: DoublePair['stays']): string[] =>
  side.holds.map(({ called, count }) => `${count} ${called}`);
const inside = async (wall: string, entity: string, id: string): Promise<void> => {
  await query('insert into core.walled_record (wall_id, entity, entity_id) values ($1, $2, $3)', [
    wall,
    entity,
    id,
  ]);
};
const userId = async (who: string): Promise<string> =>
  (
    await query<{ id: string }>('select id::text from core.app_user where external_id = $1', [who])
  )[0]?.id ?? '';

describe('two companies that are one', () => {
  const CEDAR = 'Trial Cedar Holdings';
  const CEDAR_LLC = 'Trial Cedar Holdings, LLC';
  let pair: Pair;
  let before: Awaited<ReturnType<typeof wholeBook>>;

  it('are offered as a likely pair, the one that was there first as the one that stays', async () => {
    await enterAsNew(
      'company',
      {
        company: CEDAR_LLC,
        sector: 'sector.industrials',
        headOfficeCity: 'Oslo',
        headOfficeCountry: 'NO',
      },
      'company',
    );
    pair = ['company', await idOf('company', CEDAR), await idOf('company', CEDAR_LLC)];
    const { likely, likelyInAll, waiting, joined, joinedInAll } = await team.list();
    expect(likely).toEqual([
      {
        kind: 'company',
        stays: { id: pair[1], name: CEDAR, sponsor: null },
        leaves: { id: pair[2], name: CEDAR_LLC, sponsor: null },
      },
    ]);
    expect([likelyInAll, waiting, joined, joinedInAll]).toEqual([1, [], [], 0]);
  });

  it('are shown side by side, with what the one that stays would take', async () => {
    const shown = await team.show(pair);
    expect(shown).toMatchObject({
      kind: 'company',
      isJoined: false,
      names: [CEDAR_LLC],
      doubled: [],
      stops: [],
      open: null,
      earlier: [],
    });
    expect(groups(shown.stays)).toEqual(['1 investment']);
    expect(shown.stays.holds[0]?.titles).toEqual([`${CEDAR} in ${CO_INVEST}`]);
    expect(shown.leaves.holds).toEqual([]);
    expect(shown.fields).toEqual([
      {
        field: 'sector',
        stays: null,
        leaves: 'sector.industrials',
        takes: true,
        before: null,
        choice: null,
      },
      {
        field: 'headOfficeCity',
        stays: null,
        leaves: 'Oslo',
        takes: true,
        before: null,
        choice: null,
      },
      {
        field: 'headOfficeCountry',
        stays: null,
        leaves: 'NO',
        takes: true,
        before: null,
        choice: null,
      },
    ]);
  });

  it('are asked about with a reason and what was shown, and only by whom it is for', async () => {
    const { digest } = await team.show(pair);
    const ask = { command: 'ask' as const, reason: 'One company', digest };
    await team.send(pair, { command: 'ask', digest }).expect(400);
    await team.send(pair, { command: 'ask', reason: 'One company' }).expect(400);
    expect(
      await refusal(
        team
          .send(pair, { ...ask, digest: 'an older one' })
          .expect(409)
          .then(),
      ),
    ).toBe('The book has changed since this was shown. Read what it would do now, then try again.');
    await team.send(pair, { ...ask, takes: ['sector'] }).expect(400);
    await doublesAs(h, 'viewer.one').send(pair, ask).expect(403);
    await doublesAs(h, 'viewer.one').get(pair).expect(403);
    await doublesAs(h, 'audit.one').send(pair, ask).expect(403);
    await team.get(['company', pair[1], randomUUID()]).expect(404);
    await team.get(['company', pair[1], pair[1]]).expect(404);
    await team.get(['vehicle' as 'company', pair[1], pair[2]]).expect(404);
  });

  it('wait for a second person once asked, and pressing twice asks once', async () => {
    before = await wholeBook(h);
    const { digest } = await team.show(pair);
    const ask = { command: 'ask' as const, reason: 'One company', digest };
    const [one, other] = await Promise.all([team.send(pair, ask), team.send(pair, ask)]);
    expect([one.status, other.status].sort()).toEqual([200, 409]);
    const shown = await team.show(pair);
    expect(shown.open).toMatchObject({
      what: 'join',
      state: 'Asked',
      reason: 'One company',
      isOwn: true,
      changed: false,
    });
    // Named the other way round it is the same pair, shown as it was asked.
    expect(await team.show([pair[0], pair[2], pair[1]])).toEqual(shown);
    const list = await head.list();
    expect(list.likely).toEqual([]);
    expect(list.waiting).toMatchObject([{ what: 'join', reason: 'One company', isOwn: false }]);
    // Nothing has happened yet, and whoever asked does not decide.
    expect(differences(before, await wholeBook(h))).toEqual([]);
    await team.send(pair, { command: 'approve', digest }).expect(403);
  });

  it('are not joined by whoever asked, though they could approve another one', async () => {
    const both = doublesAs(h, 'both.one');
    await team.command(pair, { command: 'withdraw' });
    await both.ask(pair);
    const { digest } = await both.show(pair);
    expect(
      await refusal(both.send(pair, { command: 'approve', digest }).expect(422).then()),
    ).toContain('whoever asked for it cannot decide on it as well');
    await both.command(pair, { command: 'withdraw' });
    expect((await team.show(pair)).earlier.map(({ state }) => state)).toEqual([
      'Withdrawn',
      'Withdrawn',
    ]);
  });

  it('are one once approved, and two people who press at once join them once', async () => {
    await team.ask(pair);
    const { digest } = await head.show(pair);
    const approve = { command: 'approve' as const, digest };
    const pressed = await Promise.all([
      head.send(pair, approve),
      doublesAs(h, 'both.one').send(pair, approve),
    ]);
    expect(pressed.map(({ status }) => status).sort()).toEqual([200, 409]);

    const { items } = await ops.records('company', '?q=cedar');
    expect(
      items.map(({ id, values }) => [id, values.company, values.sector, values.headOfficeCity]),
    ).toEqual([[pair[1], CEDAR, 'sector.industrials', 'Oslo']]);
    expect(items[0]?.values.alsoKnownAs).toContain(CEDAR_LLC);
    // A list under the old name finds the one that stayed.
    const [row] = (
      await ops.read([
        {
          kind: 'holding',
          values: { company: CEDAR_LLC, vehicle: CO_INVEST, asOf: '2025-06-30', value: '1' },
        },
      ])
    ).rows;
    expect(row?.links.find(({ party }) => party === 'company')?.recordId).toBe(pair[1]);
    const shown = await team.show(pair);
    expect(shown.isJoined).toBe(true);
    expect((await team.list()).joined).toMatchObject([
      {
        kind: 'company',
        stays: { name: CEDAR },
        leaves: { name: CEDAR_LLC },
        by: expect.any(String) as string,
      },
    ]);
  });

  it('say on the audit trail who joined them, why, and what came of it', async () => {
    const [joined] = (await eventsOf(h, pair[1])).filter(({ action }) => action === 'record.join');
    expect(joined).toMatchObject({
      entity: 'core.portfolio_company',
      reason: 'One and the same, entered under two names',
    });
    // The entry leads to the pair, which is where it can be undone.
    expect((await trailOf(h, 'record.join', 'audit.one'))[0]?.pair).toEqual({
      kind: 'company',
      stays: pair[1],
      leaves: pair[2],
    });
    const closed = await trailOf(h, 'record.close', 'audit.one');
    expect(closed).toMatchObject([{ record: { name: CEDAR_LLC, takenOut: true } }]);
    expect((await trailOf(h, 'record.close', 'audit.one', 'cedar')).length).toBe(1);
  });

  it('are two again once that is undone by a second person, and nothing else changed', async () => {
    const undone = await settle(h, pair);
    expect(undone.isJoined).toBe(false);
    expect(undone.earlier.map(({ what, state }) => `${what} ${state}`)).toEqual([
      'part Done',
      'join Done',
      'join Withdrawn',
      'join Withdrawn',
    ]);
    expect(differences(before, await wholeBook(h))).toEqual([]);
    // A pair that was parted is not offered again.
    expect((await team.list()).likely).toEqual([]);
  });

  it('are not joined once something new rests on the pair that was shown', async () => {
    await team.ask(pair);
    await takeAndApprove(ops, [
      {
        kind: 'holding',
        values: {
          investmentNumber: 'SB-201',
          company: CEDAR_LLC,
          vehicle: CO_INVEST,
          sponsor: GROWTH,
          asOf: '2025-03-31',
          cost: '1000000.00',
        },
      },
    ]);
    const shown = await head.show(pair);
    expect(shown.open?.changed).toBe(true);
    expect(shown.notes).toEqual([
      `${CO_INVEST} has an investment in each of them. They stay two investments: if one was entered twice, take it back.`,
    ]);
    expect(
      await refusal(
        head.send(pair, { command: 'approve', digest: shown.digest }).expect(422).then(),
      ),
    ).toContain('has changed since it was asked for: refuse this one');
    await head.command(pair, { command: 'refuse', reason: 'Read it again first' });
    expect((await head.show(pair)).open).toBeNull();
  });

  it('are not parted while something new is on record that could be of either', async () => {
    await settle(h, pair);
    await ops.enter({
      kind: 'holding',
      values: {
        investmentNumber: 'SB-202',
        company: CEDAR,
        vehicle: CO_INVEST_TWO,
        sponsor: GROWTH,
        asOf: '2025-03-31',
        cost: '2000000.00',
      },
    });
    const shown = await team.show(pair);
    expect(shown.stops).toEqual([
      `Something new is on record for ${CEDAR} since they were joined (${CEDAR} in ${CO_INVEST_TWO}). Nobody can say for which of the two, so take that back first, or leave them joined.`,
    ]);
    expect(
      await refusal(
        team
          .send(pair, { command: 'ask', reason: 'They are two', digest: shown.digest })
          .expect(422)
          .then(),
      ),
    ).toBe(shown.stops[0]);
  });
});

describe('two that are said to be two', () => {
  const FERN = 'Trial Fern Logistics';
  const FERN_INC = 'Trial Fern Logistics Inc.';

  it('are not offered again, and may still be joined by hand', async () => {
    await enterAsNew('company', { company: FERN_INC }, 'company');
    const pair: Pair = ['company', await idOf('company', FERN), await idOf('company', FERN_INC)];
    expect((await team.list()).likely.map(({ leaves }) => leaves.name)).toEqual([FERN_INC]);
    const said = await team.command(pair, { command: 'apart' });
    expect(said.earlier).toMatchObject([
      { what: 'join', state: 'Withdrawn', apart: true, reason: 'They are two.', isOwn: true },
    ]);
    expect((await team.list()).likely).toEqual([]);
    expect(said.stops).toEqual([]);
    expect((await eventsOf(h, pair[1])).map(({ action }) => action)).toContain('record.apart');
  });

  it('settle what was asked about them: by whoever asked, or by whoever may decide', async () => {
    const pair: Pair = ['company', await idOf('company', FERN), await idOf('company', FERN_INC)];
    await team.ask(pair);
    // Somebody who neither asked nor approves lets the request stand.
    await doublesAs(h, 'deal.one').send(pair, { command: 'apart' }).expect(403);
    const own = await team.command(pair, {
      command: 'apart',
      reason: 'Two companies of one group',
    });
    expect(own.earlier[0]).toMatchObject({ state: 'Withdrawn', apart: true });
    await team.ask(pair);
    const decided = await head.command(pair, { command: 'apart', reason: 'Two companies' });
    expect(decided.earlier[0]).toMatchObject({ state: 'Refused', apart: true, isOwn: false });
    expect(decided.open).toBeNull();
  });
});

describe('two sponsors, one of them behind a wall', () => {
  const FUND_LLC = 'Example Growth Partners VI';
  const DEAL = 'Trial Lantern';
  const more: readonly GivenRow[] = [
    { kind: 'fund', values: { fund: FUND_LLC, sponsor: GROWTH_LLC, vintage: '2024' } },
    {
      kind: 'contact',
      values: { fullName: 'Ada Example', sponsor: GROWTH_LLC, email: 'ada@example.test' },
    },
    {
      kind: 'deal',
      values: {
        name: DEAL,
        sponsor: GROWTH_LLC,
        company: 'Trial Lantern Works',
        stage: 'deal_stage.screening',
        receivedDate: '2025-02-03',
        dealType: 'deal_type.co_invest_equity',
      },
    },
    {
      kind: 'holding',
      values: {
        investmentNumber: 'SB-301',
        company: 'Trial Quay Foods',
        vehicle: CO_INVEST,
        sponsor: GROWTH_LLC,
        fund: FUND_LLC,
        asOf: '2025-03-31',
        cost: '3000000.00',
      },
    },
  ];
  let wall: string;
  let pair: Pair;
  let insider: DoublesAs;

  it('are no pair to somebody outside: neither shown, nor offered, nor joined', async () => {
    await enterAsNew('sponsor', { sponsor: GROWTH_LLC, tier: 'sponsor_tier.core' }, 'sponsor');
    await takeAndApprove(ops, more);
    pair = ['sponsor', await idOf('sponsor', GROWTH), await idOf('sponsor', GROWTH_LLC)];
    expect((await team.list()).likely).toMatchObject([{ kind: 'sponsor' }]);
    wall =
      (
        await query<{ id: string }>(
          "insert into core.wall (name) values ('Project Sandbar') returning id::text",
        )
      )[0]?.id ?? '';
    for (const who of ['deal.one', 'head.one'])
      await query('insert into core.wall_member (wall_id, user_id) values ($1, $2)', [
        wall,
        await userId(who),
      ]);
    await inside(wall, 'sponsor', pair[2]);
    insider = doublesAs(h, 'deal.one');

    expect(await refusal(team.get(pair).expect(404).then())).toBe('Record not found');
    await team.get([pair[0], pair[2], pair[1]]).expect(404);
    await team.send(pair, { command: 'ask', reason: 'One', digest: 'x' }).expect(404);
    await team.send(pair, { command: 'apart' }).expect(404);
    expect((await team.list()).likely).toEqual([]);
  });

  it('are not joined while the wall is around one of them alone', async () => {
    const shown = await insider.show(pair);
    expect(shown.stops).toEqual([
      'They do not stand behind the same wall. Put both behind the same one, or neither, then join them.',
    ]);
    await insider.send(pair, { command: 'ask', reason: 'One', digest: shown.digest }).expect(422);
    // The people at a sponsor of its own wall are shown with everything they would bring.
    expect(groups(shown.leaves)).toEqual(
      expect.arrayContaining(['1 fund', '1 person', '1 deal', '1 investment']),
    );
  });

  it('are joined inside the wall, and stay behind it', async () => {
    await inside(wall, 'sponsor', pair[1]);
    const before = await wholeBook(h);
    await settle(h, pair, { asker: 'deal.one' });
    const mine = bookAs(h, 'deal.one');
    const funds = (await mine.records('fund', '?q=growth&limit=200')).items;
    expect(new Set(funds.map(({ values }) => values.sponsor))).toEqual(new Set([GROWTH]));
    expect((await mine.records('contact', '?q=ada')).items[0]?.values.sponsor).toBe(GROWTH);
    expect((await mine.records('deal', '?q=lantern')).items[0]?.values.sponsor).toBe(GROWTH);

    // Outside of it nothing is learned: not of the pair, not of what moved, not from the trail.
    await team.get(pair).expect(404);
    const list = await team.list();
    expect([...list.joined, ...list.waiting].filter(({ kind }) => kind === 'sponsor')).toEqual([]);
    expect((await ops.records('sponsor', '?q=growth')).items).toEqual([]);
    const outside = (
      await Promise.all(
        ['record.join', 'record.close', 'record.move', 'record.join_ask'].map((action) =>
          trailOf(h, action, 'audit.one'),
        ),
      )
    ).flat();
    expect(outside.filter((event) => JSON.stringify(event).includes('Growth'))).toEqual([]);
    // Inside they read what moved, from whom to whom, by name.
    const moved = await trailOf(h, 'record.move', 'head.one');
    expect(moved.find(({ entity }) => entity === 'rel.contact')).toMatchObject({
      record: { name: 'Ada Example' },
      changes: [{ field: 'sponsorId', before: GROWTH_LLC, after: GROWTH }],
    });
    expect(
      (await trailOf(h, 'record.join', 'head.one')).map(({ record }) => record?.name),
    ).toContain(GROWTH);

    await settle(h, pair, { asker: 'deal.one' });
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });
});

describe('two funds that are one', () => {
  it('are not joined while their sponsors are two', async () => {
    await ops.enter({
      kind: 'fund',
      values: { fund: 'Sample Harvest Fund Two', sponsor: 'Placeholder Capital' },
    });
    const pair: Pair = [
      'fund',
      await idOf('fund', 'Sample Harvest Fund II'),
      await idOf('fund', 'Sample Harvest Fund Two'),
    ];
    const shown = await team.show(pair);
    expect(shown.stops).toEqual([
      `The two funds are with two sponsors (${HARVEST} and Placeholder Capital). If those are one, join the sponsors first.`,
    ]);
    // Of two sponsors they are not even likely one.
    expect((await team.list()).likely.filter(({ kind }) => kind === 'fund')).toEqual([]);
  });

  it('are not joined while a vehicle has a commitment to each, for the same client', async () => {
    const TWIN = 'Example Growth Partners IV LP';
    const insider = doublesAs(h, 'deal.one');
    await enterAsNewAs(
      'deal.one',
      'fund',
      { fund: TWIN, sponsor: GROWTH, vintage: '2023' },
      'fund',
    );
    await bookAs(h, 'deal.one').enter({
      kind: 'commitment',
      values: {
        vehicle: PROGRAM,
        fund: TWIN,
        committed: '5000000.00',
        commitmentDate: '2024-01-15',
      },
    });
    const pair: Pair = [
      'fund',
      await idOf('fund', FUND_FOUR, 'deal.one'),
      await idOf('fund', TWIN, 'deal.one'),
    ];
    expect((await insider.show(pair)).stops).toEqual([
      `Both have a commitment to the same fund in the same place (${TWIN} for ${PROGRAM}). Take back the one that was entered twice, then join them.`,
    ]);
  });
});

async function enterAsNewAs(
  who: string,
  kind: BookKind,
  values: BookValues,
  party: 'sponsor' | 'fund' | 'company' | 'client',
): Promise<void> {
  await bookAs(h, who).enter({
    kind,
    values,
    names: [{ party, name: values[party] ?? '', recordId: null }],
  });
}

describe('a call that somebody took back again', () => {
  it('goes with its sponsor when two sponsors are joined, and with who was on it', async () => {
    const [one, twin] = ['Example Removed Partners', 'Example Removed Partners Twin'];
    for (const sponsor of [one, twin]) await enterAsNew('sponsor', { sponsor }, 'sponsor');
    await takeAndApprove(ops, [
      {
        kind: 'contact',
        values: { fullName: 'Ada Sample', sponsor: twin, email: 'ada@r.example' },
      },
    ]);
    const pair: Pair = ['sponsor', await idOf('sponsor', one), await idOf('sponsor', twin)];
    const [person] = (await ops.records('contact', '?q=ada')).items;
    const [call] = await query<{ id: string }>(
      `insert into rel.interaction (sponsor_id, type, occurred_at, note, captured_by)
       values ($1, 'call', '2025-05-06T10:00:00Z', 'A test call', $2) returning id::text`,
      [pair[2], await userId('ops.one')],
    );
    await query(
      'insert into rel.interaction_attendee (interaction_id, sponsor_id, contact_id) values ($1, $2, $3)',
      [call?.id, pair[2], person?.id],
    );
    await query('update rel.interaction set removed_at = now(), note = null where id = $1', [
      call?.id,
    ]);
    const before = await wholeBook(h);
    await settle(h, pair);
    expect(
      await query('select sponsor_id::text as id from rel.interaction where id = $1', [call?.id]),
    ).toEqual([{ id: pair[1] }]);
    await settle(h, pair);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });
});

describe('two clients that are one', () => {
  const TWIN = 'Example Pension Plan Trust';

  it('hold two commitments to one vehicle as two until a person says which is right', async () => {
    await enterAsNew('client', { client: TWIN }, 'client');
    await takeAndApprove(ops, [
      {
        kind: 'client_commitment',
        values: {
          client: CLIENT,
          vehicle: PROGRAM,
          committed: '20000000.00',
          commitmentDate: '2023-01-15',
        },
      },
      {
        kind: 'client_commitment',
        values: {
          client: TWIN,
          vehicle: PROGRAM,
          committed: '10000000.00',
          commitmentDate: '2023-01-15',
        },
      },
      {
        kind: 'client_commitment',
        values: {
          client: TWIN,
          vehicle: CO_INVEST,
          committed: '1000000.00',
          commitmentDate: '2023-01-15',
        },
      },
    ]);
    const pair: Pair = ['client', await idOf('client', CLIENT), await idOf('client', TWIN)];
    const shown = await team.show(pair);
    expect(shown.stops).toEqual([
      `Both have a commitment to the same vehicle (${TWIN} in ${PROGRAM}). Take back the one that was entered twice, then join them.`,
    ]);
    expect(shown.notes).toEqual([
      `Who may read which client is set with each person's sign-in. Whoever may read only ${TWIN} reads nothing of it here until that is changed.`,
    ]);
  });
});

describe('one person entered twice', () => {
  it('keeps both addresses, and a call that lists both keeps one line', async () => {
    await takeAndApprove(ops, [
      {
        kind: 'contact',
        values: {
          fullName: 'Ben Sample',
          sponsor: HARVEST,
          email: 'ben@harvest.example',
          title: 'Partner',
        },
      },
      {
        kind: 'contact',
        values: {
          fullName: 'Ben Sample',
          sponsor: HARVEST,
          email: 'b.sample@harvest.example',
          title: 'Managing Partner',
        },
      },
    ]);
    const { items } = await ops.records('contact', '?q=ben');
    const [one, other] = ['ben@harvest.example', 'b.sample@harvest.example'].map(
      (email) => items.find(({ values }) => values.email === email)?.id ?? '',
    );
    const pair: Pair = ['contact', one ?? '', other ?? ''];
    const likely = (await team.list()).likely.filter(({ kind }) => kind === 'contact');
    expect(likely).toMatchObject([{ stays: { sponsor: HARVEST }, leaves: { sponsor: HARVEST } }]);
    const sponsor = await idOf('sponsor', HARVEST);
    const call = await query<{ id: string }>(
      `insert into rel.interaction (sponsor_id, type, occurred_at, note, captured_by)
       values ($1, 'call', '2025-05-05T10:00:00Z', 'A test call', $2) returning id::text`,
      [sponsor, await userId('ops.one')],
    );
    for (const who of [one, other])
      await query(
        'insert into rel.interaction_attendee (interaction_id, sponsor_id, contact_id) values ($1, $2, $3)',
        [call[0]?.id, sponsor, who],
      );

    const shown = await team.show(pair);
    expect(shown.fields).toEqual([
      {
        field: 'email',
        stays: 'ben@harvest.example',
        leaves: 'b.sample@harvest.example',
        takes: false,
        before: null,
        choice: null,
      },
      {
        field: 'title',
        stays: 'Partner',
        leaves: 'Managing Partner',
        takes: false,
        before: null,
        choice: null,
      },
    ]);
    expect(shown.notes).toEqual([
      'b.sample@harvest.example is kept as another address of Ben Sample: a list or a mail with it finds the one that stays.',
      'Some calls list both of them. Each of those keeps the one that stays.',
    ]);
    const before = await wholeBook(h);
    await settle(h, pair);
    expect((await team.show(pair)).stays.otherNames).toEqual(['b.sample@harvest.example']);
    // Nothing a person is known by goes on the trail (SEC-9.3).
    const said = await query<{ details: unknown; reason: string }>(
      'select details, reason from audit.event where entity_id = any($1::uuid[])',
      [[one, other]],
    );
    expect(JSON.stringify(said)).not.toMatch(/sample|partner/i);
    await settle(h, pair);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });
});
