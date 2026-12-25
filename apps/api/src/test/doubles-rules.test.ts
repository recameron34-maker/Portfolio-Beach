import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { problemDetails } from '@pb/contracts';
import type { BookKind, BookValues, DoubleField, DoublePair } from '@pb/contracts';
import {
  CLIENT,
  CO_INVEST,
  FUND_THREE,
  bookAs,
  rowsReader,
  smallBook,
  takeAndApprove,
} from './book-kit.js';
import type { BookAs } from './book-kit.js';
import { doublesAs, enterAsNew, idOf as recordNamed, settle } from './doubles-kit.js';
import type { DoublesAs, Pair } from './doubles-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';
import { differences, takeItBack, wholeBook } from './take-back-kit.js';

/*
 * Two records that are one (decision 0041 D39): what the table of docs/18 section 28 turns down,
 * what a person chooses, and what stands in the way of a join or of undoing one, in words.
 */

let h: Harness;
let ops: BookAs;
let team: DoublesAs;
let head: DoublesAs;

const GROWTH = 'Example Growth Partners';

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
const refusal = async (answer: Promise<{ body: unknown }>): Promise<string> =>
  problemDetails.parse((await answer).body).detail ?? '';
/** Enters both, each as a record of its own, and answers with the pair. */
async function twoOf(
  kind: 'sponsor' | 'fund' | 'company' | 'client',
  first: BookValues,
  second: BookValues,
): Promise<Pair> {
  const ids: string[] = [];
  for (const values of [first, second]) {
    await enterAsNew(h, kind, values, kind);
    ids.push(await recordNamed(h, kind, values[kind] ?? ''));
  }
  return [kind, ids[0] ?? '', ids[1] ?? ''];
}
const valuesOf = async (kind: BookKind, name: string): Promise<BookValues> =>
  (await ops.records(kind, `?q=${encodeURIComponent(name)}`)).items[0]?.values ?? {};
const fieldOf = ({ fields }: DoublePair, field: string): DoubleField | undefined =>
  fields.find((one) => one.field === field);
const wallAround = async (name: string, who: readonly string[]) => {
  const id = randomUUID();
  await query('insert into core.wall (id, name) values ($1, $2)', [id, name]);
  for (const one of who)
    await query(
      'insert into core.wall_member (wall_id, user_id) select $1, id from core.app_user where external_id = $2',
      [id, one],
    );
  return {
    add: (sponsor: string) =>
      query(
        `insert into core.walled_record (wall_id, entity, entity_id) values ($1, 'sponsor', $2)`,
        [id, sponsor],
      ),
    takeAway: (sponsor: string) =>
      query('delete from core.walled_record where wall_id = $1 and entity_id = $2', [id, sponsor]),
  };
};

describe('what is turned down (docs/18 section 28)', () => {
  let pair: Pair;

  it('is a second request for the same two, whichever is named first', async () => {
    pair = await twoOf(
      'company',
      { company: 'Trial Dune Works' },
      { company: 'Trial Dune Works, LLC' },
    );
    await team.ask(pair);
    const { digest } = await team.show(pair);
    for (const two of [pair, [pair[0], pair[2], pair[1]] as const])
      expect(
        await refusal(
          doublesAs(h, 'ops.two')
            .send(two, { command: 'ask', reason: 'One company', digest })
            .expect(409)
            .then(),
        ),
      ).toBe('This was asked for already, and waits for a decision.');
  });

  it('is withdrawing what somebody else asked for, and refusing without a reason', async () => {
    await doublesAs(h, 'ops.two').send(pair, { command: 'withdraw' }).expect(422);
    await head.send(pair, { command: 'refuse' }).expect(422);
    expect((await team.show(pair)).open).toMatchObject({ state: 'Asked' });
  });

  it('is deciding on nothing: once withdrawn there is nothing to approve, refuse or withdraw', async () => {
    const { digest } = await team.show(pair);
    await team.command(pair, { command: 'withdraw' });
    for (const command of ['approve', 'refuse', 'withdraw'] as const)
      expect(
        await refusal(head.send(pair, { command, digest, reason: 'Late' }).expect(409).then()),
      ).toBe('Nothing waits for a decision here any more.');
  });

  it('is calling two that were joined two, and undoing it alone', async () => {
    await settle(h, pair);
    expect(await refusal(team.send(pair, { command: 'apart' }).expect(422).then())).toBe(
      'These two were joined. Ask to undo that: then they are two again.',
    );
    const both = doublesAs(h, 'both.one');
    await both.ask(pair);
    const { digest } = await both.show(pair);
    expect(
      await refusal(both.send(pair, { command: 'approve', digest }).expect(422).then()),
    ).toContain('whoever asked for it cannot decide on it as well');
    await both.command(pair, { command: 'withdraw' });
    expect((await team.show(pair)).isJoined).toBe(true);
  });
});

describe('what the two say differently', () => {
  it('is chosen field by field, and goes back with the join, but for what was said since', async () => {
    const [ONE, TWO] = ['Sample Heron Partners', 'Heron Example Capital'];
    const pair = await twoOf(
      'sponsor',
      { sponsor: ONE, tier: 'sponsor_tier.core', geography: 'geography.europe' },
      {
        sponsor: TWO,
        tier: 'sponsor_tier.watch',
        geography: 'geography.north_america',
        description: 'As the second one says',
      },
    );
    const shown = await team.show(pair);
    expect(fieldOf(shown, 'tier')).toMatchObject({ takes: false, choice: 'tier' });
    expect(fieldOf(shown, 'geography')).toMatchObject({ takes: false, choice: 'geography' });
    expect(fieldOf(shown, 'description')).toMatchObject({ takes: true, choice: null });
    const asked = await team.ask(pair, { takes: ['tier'] });
    // Whoever decides reads what was chosen.
    expect(asked.open?.takes).toEqual(['tier']);
    expect([fieldOf(asked, 'tier')?.takes, fieldOf(asked, 'geography')?.takes]).toEqual([
      true,
      false,
    ]);
    await head.approve(pair);
    expect(await valuesOf('sponsor', ONE)).toMatchObject({
      tier: 'sponsor_tier.watch',
      geography: 'geography.europe',
      description: 'As the second one says',
    });

    await ops.enter({
      kind: 'sponsor',
      recordId: pair[1],
      values: { description: 'Said since then' },
    });
    const joined = await team.show(pair);
    expect(fieldOf(joined, 'tier')).toMatchObject({ takes: true, before: 'sponsor_tier.core' });
    expect(fieldOf(joined, 'description')).toMatchObject({ takes: false });
    expect(joined.notes).toEqual(['Description was given another value since, and that stays.']);
    await settle(h, pair);
    expect(await valuesOf('sponsor', ONE)).toMatchObject({
      tier: 'sponsor_tier.core',
      description: 'Said since then',
    });
    expect(await valuesOf('sponsor', TWO)).toMatchObject({
      tier: 'sponsor_tier.watch',
      description: 'As the second one says',
    });
  });

  it('is each size by itself in one currency, and all of them with it in two', async () => {
    const [ONE, TWO] = ['Sample Heron Fund I', 'Heron Example Fund One'];
    const of = { sponsor: 'Sample Heron Partners', vintage: '2022', currency: 'USD' };
    const pair = await twoOf(
      'fund',
      { fund: ONE, ...of, sizeTarget: '500000000.00', sizeHardCap: '600000000.00' },
      { fund: TWO, ...of, sizeTarget: '450000000.00', sizeFinal: '470000000.00' },
    );
    const choices = async (): Promise<unknown[]> => {
      const shown = await team.show(pair);
      return ['currency', 'sizeTarget', 'sizeHardCap', 'sizeFinal'].map((field) => {
        const { choice, takes } = fieldOf(shown, field) ?? {};
        return [choice, takes];
      });
    };
    expect(await choices()).toEqual([
      [null, false],
      ['sizeTarget', false],
      [null, false],
      [null, true],
    ]);
    // A second currency is not entered yet; a book that has one keeps each size with its own.
    await query("update core.sponsor_fund set currency = 'EUR' where id = $1", [pair[2]]);
    expect(await choices()).toEqual(Array.from({ length: 4 }, () => ['sizeTarget', false]));
    await team.ask(pair, { takes: ['sizeTarget'] });
    await head.approve(pair);
    expect(await valuesOf('fund', ONE)).toMatchObject({
      currency: 'EUR',
      sizeTarget: '450000000.00',
      sizeHardCap: null,
      sizeFinal: '470000000.00',
    });
    await settle(h, pair);
    expect(await valuesOf('fund', ONE)).toMatchObject({
      currency: 'USD',
      sizeTarget: '500000000.00',
      sizeHardCap: '600000000.00',
      sizeFinal: null,
    });
  });

  it('is each day by itself while the two go together, and both days of one where they cross', async () => {
    const [ONE, TWO] = ['Sample Heron Fund II', 'Heron Example Fund Two'];
    const of = { sponsor: 'Sample Heron Partners', vintage: '2023' };
    const pair = await twoOf(
      'fund',
      { fund: ONE, ...of, investmentPeriodEnd: '2028-06-30' },
      { fund: TWO, ...of, termEnd: '2033-06-30' },
    );
    const choices = async (): Promise<unknown[]> => {
      const shown = await team.show(pair);
      return ['investmentPeriodEnd', 'termEnd'].map((field) => {
        const { choice, takes } = fieldOf(shown, field) ?? {};
        return [choice, takes];
      });
    };
    expect(await choices()).toEqual([
      [null, false],
      [null, true],
    ]);
    // A term that ends before the other one's investment period does is no term of that fund.
    await ops.enter({ kind: 'fund', recordId: pair[2], values: { termEnd: '2027-12-31' } });
    expect(await choices()).toEqual([
      ['termEnd', false],
      ['termEnd', false],
    ]);
    await team.ask(pair, { takes: ['termEnd'] });
    await head.approve(pair);
    expect(await valuesOf('fund', ONE)).toMatchObject({
      investmentPeriodEnd: null,
      termEnd: '2027-12-31',
    });
    await settle(h, pair);
    expect(await valuesOf('fund', ONE)).toMatchObject({
      investmentPeriodEnd: '2028-06-30',
      termEnd: null,
    });
  });

  it('goes back as it was while the days still go together, and says so where they would cross', async () => {
    const [ONE, TWO] = ['Sample Heron Fund III', 'Heron Example Fund Three'];
    const of = { sponsor: 'Sample Heron Partners', vintage: '2024' };
    const pair = await twoOf(
      'fund',
      { fund: ONE, ...of, termEnd: '2030-06-30' },
      { fund: TWO, ...of, investmentPeriodEnd: '2025-06-30', termEnd: '2040-06-30' },
    );
    await settle(h, pair, { takes: ['termEnd'] });
    await ops.enter({
      kind: 'fund',
      recordId: pair[1],
      values: { investmentPeriodEnd: '2035-06-30' },
    });
    const { digest, stops } = await team.show(pair);
    expect(stops).toEqual([
      `The term of ${ONE} would end before its investment period does. Correct one of the two days first, then undo it.`,
    ]);
    const ask = { command: 'ask', reason: 'They are two', digest } as const;
    expect(await refusal(team.send(pair, ask).expect(422))).toBe(stops[0]);

    await ops.enter({
      kind: 'fund',
      recordId: pair[1],
      values: { investmentPeriodEnd: '2028-06-30' },
    });
    expect((await team.show(pair)).notes).toEqual([
      'Investment period end was given another value since, and that stays.',
    ]);
    await settle(h, pair);
    expect(await valuesOf('fund', ONE)).toMatchObject({
      investmentPeriodEnd: '2028-06-30',
      termEnd: '2030-06-30',
    });
  });
});

describe('what stands in the way of a join', () => {
  it('is a client package: it is never changed, so the client it was made for stays', async () => {
    const TWIN = 'Example Pension Plan Trust';
    await enterAsNew(h, 'client', { client: TWIN }, 'client');
    const [first, twin] = [
      await recordNamed(h, 'client', CLIENT),
      await recordNamed(h, 'client', TWIN),
    ];
    const packageFor = (client: string) =>
      query(
        `insert into rpt.package (client_id, period_end, as_of, basis, label, prepared_by)
           select $1, '2025-03-31', '2025-04-15', (enum_range(null::rpt.package_basis))[1],
             (enum_range(null::rpt.package_label))[1], id from core.app_user where external_id = 'ir.one'`,
        [client],
      );
    await packageFor(twin);
    expect((await team.show(['client', first, twin])).stops).toEqual([
      `A client package was made for ${TWIN}, and that is never changed. Keep ${TWIN} instead.`,
    ]);
    expect((await team.show(['client', twin, first])).stops).toEqual([]);
    await packageFor(first);
    for (const pair of [
      ['client', first, twin],
      ['client', twin, first],
    ] as const)
      expect((await team.show(pair)).stops).toEqual([
        'Client packages were made for both, and none of them is ever changed: the two cannot be joined.',
      ]);
  });

  it('is a row of a table that a join does not know, also of one whose rows go by no id', async () => {
    const [one, other] = ['Trial Heron Partners', 'Trial Heron Partners LLC'];
    const pair = await twoOf('sponsor', { sponsor: one }, { sponsor: other });
    const mention = (id: string) =>
      query('insert into ops.trial_mention (sponsor_id) values ($1)', [id]);
    await h.runtime.db.exec(
      'create table ops.trial_mention (sponsor_id uuid primary key); grant select on ops.trial_mention to pb_app;',
    );
    await mention(pair[2]);
    const { stops } = await team.show(pair);
    await mention(pair[1]);
    const both = await team.show(pair);
    await h.runtime.db.exec('drop table ops.trial_mention');
    expect(stops).toEqual([
      `Something on record for ${other} cannot be given to ${one} (one you do not have access to). Take that back first, or keep ${other} instead.`,
    ]);
    expect(both.stops).toEqual(stops);
    expect([both.stays.holdsUnseen, both.leaves.holdsUnseen]).toEqual([true, false]);
  });

  it('is a figure the two state differently for one day, and not one they state alike', async () => {
    const [ONE, TWO] = [FUND_THREE, 'Example Growth Partners III, L.P.'];
    await enterAsNew(h, 'fund', { fund: TWO, sponsor: GROWTH }, 'fund');
    const held = (fund: string, company: string, value: string) => ({
      kind: 'fund_holding' as const,
      values: { fund, company, asOf: '2025-03-31', value, currency: 'USD' },
    });
    await takeAndApprove(ops, [
      held(ONE, 'Trial Gull Foods', '1000000.00'),
      held(TWO, 'Trial Gull Foods', '1000000.00'),
      held(ONE, 'Trial Tern Foods', '2000000.00'),
      held(TWO, 'Trial Tern Foods', '2500000.00'),
    ]);
    const pair: Pair = [
      'fund',
      await recordNamed(h, 'fund', ONE),
      await recordNamed(h, 'fund', TWO),
    ];
    const shown = await team.show(pair);
    expect(shown.stops).toEqual([
      expect.stringMatching(
        /^They say two different things for one day \(.*Trial Tern Foods.*\)\. Correct the one that is wrong, then join them\.$/,
      ),
    ]);
    expect(shown.stops[0]).not.toContain('Gull');
    await ops.enter({
      kind: 'fund_holding',
      recordId: await recordOf(TWO, 'Trial Tern Foods'),
      values: { value: '2000000.00' },
    });
    const again = await team.show(pair);
    expect(again.stops).toEqual([]);
    expect(again.doubled.length).toBeGreaterThan(0);
    const before = await wholeBook(h);
    await settle(h, pair);
    const rows = await query<{ n: number }>(
      `select count(*)::int as n from mon.fund_holding_value v join core.portfolio_company c on c.id = v.portfolio_company_id
        where c.name in ('Trial Gull Foods', 'Trial Tern Foods') and v.taken_out_by is null and v.status = 'record_status.approved'`,
    );
    expect(rows).toEqual([{ n: 2 }]);
    await settle(h, pair);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });
  const recordOf = async (fund: string, company: string): Promise<string> =>
    (await ops.records('fund_holding', `?q=${encodeURIComponent(company)}`)).items.find(
      ({ values }) => values.fund === fund,
    )?.id ?? '';

  it('is a third one that goes by the name already', async () => {
    const pair = await twoOf(
      'company',
      { company: 'Trial Plover Freight' },
      { company: 'Plover Example Lines' },
    );
    await query(
      `insert into core.company_alias (portfolio_company_id, alias)
         select id, 'Plover-Example Lines' from core.portfolio_company where name = 'Trial Fern Logistics'`,
    );
    expect((await team.show(pair)).stops).toEqual([
      'The name Plover Example Lines is another name of Trial Fern Logistics already. If that is the same company, join those two first.',
    ]);
  });
});

describe('a join that breaks off in the middle', () => {
  it('has done nothing: the book is as it was, the request waits, and it can be approved again', async () => {
    const [ONE, TWO] = ['Sample Curlew Partners', 'Curlew Example Capital'];
    const pair = await twoOf(
      'sponsor',
      { sponsor: ONE },
      { sponsor: TWO, geography: 'geography.europe' },
    );
    await enterAsNew(h, 'fund', { fund: 'Sample Curlew Fund I', sponsor: TWO }, 'fund');
    const start = await wholeBook(h);
    await team.ask(pair);
    const { digest } = await head.show(pair);
    // Closing the second record is the last thing a join writes; here it fails.
    await query(`create function core.breaks_off() returns trigger language plpgsql as $$
      begin raise exception 'broken off'; end $$`);
    await query(`create trigger breaks_off before update of taken_out_by on core.sponsor
      for each row execute function core.breaks_off()`);
    await head.send(pair, { command: 'approve', digest }).expect(500);
    expect(differences(start, await wholeBook(h))).toEqual([]);
    expect((await head.show(pair)).open).toMatchObject({ state: 'Asked', changed: false });
    await query('drop trigger breaks_off on core.sponsor');
    await query('drop function core.breaks_off()');
    expect((await head.approve(pair)).isJoined).toBe(true);
    await settle(h, pair);
    expect(differences(start, await wholeBook(h))).toEqual([]);
  });
});

describe('what stands in the way of undoing one', () => {
  it('is a later join of the one that stayed: that is undone first', async () => {
    const [ONE, TWO, THREE] = ['Trial Ridge Metals', 'Ridge Example Metals', 'Example Ridge Group'];
    const first = await twoOf('company', { company: ONE }, { company: TWO });
    await takeAndApprove(ops, [
      {
        kind: 'holding',
        values: {
          investmentNumber: 'SB-401',
          company: TWO,
          vehicle: CO_INVEST,
          sponsor: GROWTH,
          asOf: '2025-03-31',
          cost: '1000000.00',
        },
      },
    ]);
    await enterAsNew(h, 'company', { company: THREE }, 'company');
    const second: Pair = ['company', await recordNamed(h, 'company', THREE), first[1]];
    const before = await wholeBook(h);
    await settle(h, first);
    const between = await wholeBook(h);
    await settle(h, second);
    // All three names lead to the one that is left, with what the others held.
    for (const name of [ONE, TWO, THREE])
      expect((await ops.records('company', `?q=${encodeURIComponent(name)}`)).items).toMatchObject([
        { id: second[1] },
      ]);
    const held = await ops.records('holding', '?q=SB-401');
    expect(held.items[0]?.values.company).toBe(THREE);

    const shown = await team.show(first);
    expect(shown.isJoined).toBe(true);
    expect(shown.stops).toEqual([
      'One of the two was joined with another record since. Undo that first.',
    ]);
    await team
      .send(first, { command: 'ask', reason: 'They are two', digest: shown.digest })
      .expect(422);
    await settle(h, second);
    expect(differences(between, await wholeBook(h))).toEqual([]);
    await settle(h, first);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });

  it('is a wall around one of them alone', async () => {
    const pair = await twoOf(
      'sponsor',
      { sponsor: 'Sample Egret Partners' },
      { sponsor: 'Egret Example Capital' },
    );
    const wall = await wallAround('Wall of the undoing', ['deal.one', 'head.one']);
    const before = await wholeBook(h);
    await settle(h, pair);
    await wall.add(pair[1]);
    const inside = doublesAs(h, 'deal.one');
    expect((await inside.show(pair)).stops).toEqual([
      'They do not stand behind the same wall any more. Put both behind the same one, or neither, then undo it.',
    ]);
    await team.get(pair).expect(404);
    await wall.takeAway(pair[1]);
    await settle(h, pair);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });

  it('is the name of the other, given to the one that stayed', async () => {
    const [ONE, TWO] = ['Sample Stilt Partners', 'Stilt Example Capital'];
    const pair = await twoOf('sponsor', { sponsor: ONE }, { sponsor: TWO });
    const before = await wholeBook(h);
    await settle(h, pair);
    const renamed = await ops.enter({
      kind: 'sponsor',
      recordId: pair[1],
      values: { sponsor: TWO },
    });
    expect(renamed.status).toBe('promoted');
    const { stops, digest } = await team.show(pair);
    expect(stops).toContain(
      `${TWO} is the name of both now. Give the one that stays its own name back first, then undo it.`,
    );
    await team.send(pair, { command: 'ask', reason: 'They are two', digest }).expect(422);
    await takeBackAndUndo(renamed.id, pair);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });

  it('is the address of the other, made the main one of the person who stayed', async () => {
    const [FIRST, SECOND] = ['cy@stilt.example', 'cy.sample@stilt.example'];
    const ids: string[] = [];
    for (const email of [FIRST, SECOND]) {
      await enterAsNew(h, 'contact', {
        fullName: 'Cy Sample',
        sponsor: 'Sample Stilt Partners',
        email,
      });
      const { items } = await ops.records('contact', '?q=cy%20sample');
      ids.push(items.find(({ values }) => values.email === email)?.id ?? '');
    }
    const pair: Pair = ['contact', ids[0] ?? '', ids[1] ?? ''];
    const before = await wholeBook(h);
    await settle(h, pair);
    const changed = await ops.enter({
      kind: 'contact',
      recordId: pair[1],
      values: { email: SECOND },
    });
    const { stops, digest } = await team.show(pair);
    expect(stops).toEqual([
      'The main address of the one that stays is one that came with the other. Make another of the addresses the main one first, then undo it.',
    ]);
    await team.send(pair, { command: 'ask', reason: 'They are two', digest }).expect(422);
    await takeBackAndUndo(changed.id, pair);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });
});

/** Takes the form back that stood in the way, then parts the two. */
async function takeBackAndUndo(form: string, pair: Pair): Promise<void> {
  await takeItBack(h, form);
  await settle(h, pair);
}
