import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { problemDetails, underwritingBatchResult, underwritingWaiting } from '@pb/contracts';
import type { UnderwritingWaitingCase } from '@pb/contracts';
import {
  CONTINUATION,
  CO_INVEST,
  bookAs,
  eventsOf,
  rowsReader,
  smallBook,
  takeAndApprove,
} from './book-kit.js';
import type { GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * The base cases that wait for a second person, as Monitoring lists them (docs/04 M9, docs/18
 * section 13, decision 0041, D22): each with what keeps the reader from confirming it, and all of
 * them confirmed in one act, each with its own audit event (SEC-5.6, SEC-11.1).
 */

const CEDAR = 'Trial Cedar Holdings';
const HARBOR = 'Sample Harbor Foods';
const FERN = 'Trial Fern Logistics';
const BIRCH = 'Trial Birch Clinics';
const MADE = '2022-05-14';
const TEAM_ID = randomUUID();

let h: Harness;

beforeAll(async () => {
  h = await startHarness({
    emptyBook: true,
    bookReader: rowsReader,
    extraUsers: () => [
      {
        id: TEAM_ID,
        externalId: 'team.one',
        displayName: 'Test team',
        email: 'team@portfolio-beach.example',
        roles: ['operations' as const, 'deal_team' as const],
        clientIds: [],
      },
    ],
  });
  await takeAndApprove(bookAs(h, 'ops.one'), smallBook);
});
afterAll(async () => {
  await h.close();
});

const rowsOf = (company: string, vehicle: string, caseDate = MADE, moic = '2.2'): GivenRow[] => {
  const about = { company, vehicle, caseDate };
  return [
    {
      kind: 'base_case',
      sheet: 'Base cases',
      values: {
        ...about,
        plannedExit: '2027-05-31',
        exitMultiple: '11',
        moic,
        irr: '0.18',
        note: `Model of ${company} of ${caseDate}, held with the deal papers`,
      },
    },
    {
      kind: 'base_case_year',
      sheet: 'Base case years',
      values: {
        ...about,
        periodEnd: '2026-12-31',
        revenueLtm: '150000000.00',
        ebitdaLtm: '30000000.00',
        netDebt: '90000000.00',
      },
    },
  ];
};
const load = (rows: readonly GivenRow[]) => takeAndApprove(bookAs(h, 'team.one'), rows);

const waitingFor = async (who: string): Promise<UnderwritingWaitingCase[]> =>
  underwritingWaiting.parse(
    (
      await h
        .http()
        .get('/api/v1/underwriting-cases/waiting')
        .set('authorization', h.as(who))
        .expect(200)
    ).body,
  ).items;
const heldBy = async (who: string): Promise<(string | null)[][]> =>
  (await waitingFor(who)).map(({ investmentNumber, held }) => [investmentNumber, held]);

const shown = ({ case: { id, rowVersion } }: UnderwritingWaitingCase) => ({ id, rowVersion });
const confirm = (who: string, cases: readonly object[]) =>
  h
    .http()
    .post('/api/v1/underwriting-cases/batch-commands')
    .set('authorization', h.as(who))
    .set('idempotency-key', randomUUID())
    .send({ command: 'confirm', cases });
const refusedWith = async (who: string, cases: readonly object[], status: number) =>
  problemDetails.parse((await confirm(who, cases).expect(status)).body).detail;

describe('the base cases that wait', () => {
  it('are none in a book without any', async () => {
    expect(await waitingFor('head.one')).toEqual([]);
  });

  it('are listed by company with their figures, their plan and their source', async () => {
    await load([
      ...rowsOf(CEDAR, CO_INVEST),
      ...rowsOf(HARBOR, CO_INVEST),
      ...rowsOf(FERN, CO_INVEST),
    ]);
    const items = await waitingFor('head.one');
    expect(items.map((one) => [one.companyName, one.vehicleName, one.investmentNumber])).toEqual([
      [HARBOR, CO_INVEST, 'SB-002'],
      [CEDAR, CO_INVEST, 'SB-001'],
      [FERN, CO_INVEST, 'SB-003'],
    ]);
    expect(items[1]?.case).toMatchObject({
      version: 1,
      state: 'Draft',
      kind: 'entry',
      caseDate: MADE,
      plannedExitDate: '2027-05-31',
      exitMultiple: '11.000000',
      grossMoic: '2.200000',
      grossIrr: '0.18000000',
      enteredBy: { id: TEAM_ID },
      points: [{ periodEnd: '2026-12-31', ebitdaLtm: '30000000.00' }],
    });
    expect(items[1]?.case.source.note).toContain('Base cases');
    const [event] = await h.runtime.db.query<{ details: object }>(
      "select details from audit.event where action = 'underwriting_case.read' order by id desc limit 1",
    );
    expect(event?.details).toEqual({ waiting: 3 });
  });

  it('say what keeps a reader from confirming each', async () => {
    const all = (held: string | null) => [
      ['SB-002', held],
      ['SB-001', held],
      ['SB-003', held],
    ];
    expect(await heldBy('head.one')).toEqual(all(null));
    expect(await heldBy('deal.one')).toEqual(all(null));
    // Whoever takes the rows in is who entered them (SEC-5.6).
    expect(await heldBy('team.one')).toEqual(all('own_figures'));
    expect(await heldBy('ops.one')).toEqual(all('role'));
    expect(await heldBy('viewer.one')).toEqual(all('role'));
  });

  it('name one without a source, and one whose plan runs past its exit', async () => {
    // From a form without a note: nothing says where the figures are from (SEC-9.4).
    const { note: _note, ...values } = rowsOf(BIRCH, CONTINUATION)[0]?.values ?? {};
    await bookAs(h, 'team.one').enter({ kind: 'base_case', values });
    const late = (await waitingFor('head.one')).find((one) => one.companyName === FERN);
    await h.runtime.db.query(
      "update mon.underwriting_case set planned_exit_date = '2025-12-31' where id = $1",
      [late?.case.id],
    );
    expect(await heldBy('head.one')).toEqual([
      ['SB-002', null],
      ['SB-005', 'no_source'],
      ['SB-001', null],
      ['SB-003', 'plan_past_exit'],
    ]);
  });
});

describe('several confirmed in one act', () => {
  const states = async (): Promise<string[]> =>
    (
      await h.runtime.db.query<{ said: string }>(
        `select i.investment_number || ' ' || c.version || ' ' || c.state as said
           from mon.underwriting_case c join core.investment i on i.id = c.investment_id
          order by i.investment_number, c.version`,
      )
    ).map(({ said }) => said);
  const NONE_YET = ['SB-001 1 Draft', 'SB-002 1 Draft', 'SB-003 1 Draft', 'SB-005 1 Draft'];

  it('confirms none when one of them was changed since it was shown', async () => {
    const items = await waitingFor('head.one');
    const mine = items.filter(({ held }) => held === null).map(shown);
    const [first, second] = mine;
    await h.runtime.db.query('update mon.underwriting_case set note = $2 where id = $1', [
      second?.id,
      'Said again',
    ]);
    expect(await refusedWith('head.one', [first ?? {}, second ?? {}], 412)).toContain(
      'the record changed since it was read',
    );
    expect(await states()).toEqual(NONE_YET);
    expect((await eventsOf(h, first?.id)).map((event) => event.action)).not.toContain(
      'underwriting_case.confirm',
    );
  });

  it('confirms none when one may not be, and says whose case it was', async () => {
    const items = await waitingFor('head.one');
    const of = (number: string): object =>
      shown(items.find((one) => one.investmentNumber === number)!);
    expect(await refusedWith('head.one', [of('SB-001'), of('SB-005')], 422)).toMatch(
      /names its source before it is confirmed.* None was confirmed, because of the base case of SB-005$/,
    );
    expect(await refusedWith('head.one', [of('SB-001'), of('SB-003')], 422)).toMatch(
      /later than the planned exit.* None was confirmed, because of the base case of SB-003$/,
    );
    expect(await refusedWith('team.one', [of('SB-001')], 422)).toMatch(
      /the person who last changed the figures cannot confirm them/,
    );
    const nobodys = { id: randomUUID(), rowVersion: 1 };
    expect(await refusedWith('head.one', [of('SB-001'), nobodys], 404)).toBe('Base case not found');
    await confirm('ops.one', [of('SB-001')]).expect(403);
    await confirm('viewer.one', [of('SB-001')]).expect(403);
    await confirm('head.one', []).expect(400);
    expect(await states()).toEqual(NONE_YET);
  });

  it('shows and confirms nothing past the wall of a position', async () => {
    const harbor = (await waitingFor('head.one')).find((one) => one.companyName === HARBOR)!;
    const [wall] = await h.runtime.db.query<{ id: string }>(
      "insert into core.wall (name) values ('Project Lamp') returning id",
    );
    await h.runtime.db.query('insert into core.wall_member (wall_id, user_id) values ($1, $2)', [
      wall?.id,
      TEAM_ID,
    ]);
    await h.runtime.db.query(
      `insert into core.walled_record (wall_id, entity, entity_id) values ($1, 'investment', $2)`,
      [wall?.id, harbor.case.investmentId],
    );
    expect((await waitingFor('head.one')).map((one) => one.companyName)).not.toContain(HARBOR);
    expect((await waitingFor('team.one')).map((one) => one.companyName)).toContain(HARBOR);
    expect(await refusedWith('head.one', [shown(harbor)], 404)).toBe('Base case not found');
    await h.runtime.db.query('delete from core.walled_record where entity_id = $1', [
      harbor.case.investmentId,
    ]);
  });

  it('confirms every one it names, each with its own audit event, and the rest still wait', async () => {
    const items = await waitingFor('head.one');
    const mine = items.filter(({ held }) => held === null);
    expect(mine.map(({ companyName }) => companyName)).toEqual([HARBOR, CEDAR]);
    const { confirmed } = underwritingBatchResult.parse(
      (await confirm('head.one', mine.map(shown)).expect(200)).body,
    );
    expect(confirmed).toEqual(
      mine.map(({ case: { id, rowVersion } }) => ({ id, rowVersion: rowVersion + 1 })),
    );
    expect(await states()).toEqual([
      'SB-001 1 Confirmed',
      'SB-002 1 Confirmed',
      'SB-003 1 Draft',
      'SB-005 1 Draft',
    ]);
    const [head] = await h.runtime.db.query<{ id: string }>(
      "select id from core.app_user where external_id = 'head.one'",
    );
    for (const { case: one } of mine)
      expect((await eventsOf(h, one.id)).at(-1)).toMatchObject({
        action: 'underwriting_case.confirm',
        actor_id: head?.id,
        details: {
          investmentId: one.investmentId,
          version: 1,
          state: { before: 'Draft', after: 'Confirmed' },
          enteredBy: TEAM_ID,
          superseded: [],
        },
      });
    expect(await heldBy('head.one')).toEqual([
      ['SB-005', 'no_source'],
      ['SB-003', 'plan_past_exit'],
    ]);
  });

  it('puts the case a correction replaces aside, with the correction', async () => {
    await load(
      rowsOf(CEDAR, CO_INVEST, MADE, '2.4').map((row) => ({
        ...row,
        values:
          row.kind === 'base_case'
            ? { ...row.values, note: 'The multiple was misread' }
            : row.values,
      })),
    );
    const [correction] = (await waitingFor('head.one')).filter((one) => one.companyName === CEDAR);
    expect(correction).toMatchObject({
      held: null,
      case: { version: 2, kind: 'correction', revisionReason: 'The multiple was misread' },
    });
    await confirm('head.one', [shown(correction!)]).expect(200);
    expect((await states()).slice(0, 2)).toEqual(['SB-001 1 Superseded', 'SB-001 2 Confirmed']);
    expect((await eventsOf(h, correction?.case.id)).at(-1)?.details).toMatchObject({
      superseded: [1],
    });
  });
});
