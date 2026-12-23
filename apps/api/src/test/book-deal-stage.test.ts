import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { opportunityDetail, opportunityPage, problemDetails } from '@pb/contracts';
import type { BookRecord, BookValues, OpportunityDetail } from '@pb/contracts';
import { DEAL_ENTRY_STAGES, dealStageCode } from '@pb/workflows';
import type { DealStage } from '@pb/workflows';
import {
  bookAs,
  changesOf,
  countOf,
  effectsOf,
  eventsOf,
  problemsOf,
  rowsReader,
  smallBook,
  takeAndApprove,
} from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * Where a deal enters the pipeline when it is brought in (docs/18 section 4, decision 0041 D22):
 * at the stage it stands at already, never past the committee, and from then on nothing but the
 * pipeline moves it. One that was over before comes in with its answer (D33, book-deals.test.ts).
 */

let h: Harness;
let ops: BookAs;
const GROWTH = 'Example Growth Partners';

beforeAll(async () => {
  h = await startHarness({ emptyBook: true, bookReader: rowsReader });
  ops = bookAs(h, 'ops.one');
  await takeAndApprove(ops, smallBook);
});
afterAll(async () => {
  await h.close();
});

const deal = (name: string, values: BookValues = {}): GivenRow => ({
  kind: 'deal',
  values: {
    name,
    sponsor: GROWTH,
    dealType: 'deal_type.co_invest_equity',
    receivedDate: '2025-03-03',
    ...values,
  },
});
const onRecord = async (name: string): Promise<BookRecord> => {
  const { items } = await ops.records('deal', `?q=${encodeURIComponent(name)}`);
  const [found] = items;
  if (found === undefined || items.length !== 1) throw new Error(`${items.length} deals "${name}"`);
  return found;
};
const page = async (name: string, who = 'deal.one'): Promise<OpportunityDetail> =>
  opportunityDetail.parse(
    (
      await h
        .http()
        .get(`/api/v1/opportunities/${(await onRecord(name)).id}`)
        .set('authorization', h.as(who))
        .expect(200)
    ).body,
  );
const send = (who: string, path: string, body: object) =>
  h
    .http()
    .post(`/api/v1/opportunities${path}`)
    .set('authorization', h.as(who))
    .set('idempotency-key', randomUUID())
    .send(body);

describe('a deal brought in from a file', () => {
  it('starts at the stage it stands at, with one step in its history and its note beside it', async () => {
    const done = await takeAndApprove(
      ops,
      DEAL_ENTRY_STAGES.map((stage) =>
        deal(`Project Trial ${stage}`, { stage: dealStageCode(stage), note: `Kept at ${stage}` }),
      ),
    );
    expect(effectsOf(done.rows)).toEqual(DEAL_ENTRY_STAGES.map(() => 'new'));
    for (const stage of DEAL_ENTRY_STAGES) {
      const name = `Project Trial ${stage}`;
      const found = await page(name);
      expect(found.stage).toBe(stage);
      expect(found.stageHistory).toEqual([
        expect.objectContaining({
          fromStage: null,
          toStage: stage,
          command: 'create',
          reason: `Kept at ${stage}`,
        }),
      ]);
      // It was at its stage before today, and nobody said since when; at Sourced it is new.
      expect([stage, found.broughtIn]).toEqual([stage, stage !== 'Sourced']);
      expect([stage, found.diligenceTasks.length > 0]).toEqual([stage, stage === 'Diligence']);
      expect([found.passReasonCode, found.passNote]).toEqual(
        stage === 'Passed' ? ['pass_reason.other', 'Kept at Passed'] : [null, null],
      );
      const events = await eventsOf(h, found.id);
      expect(events[0]).toMatchObject({
        action: 'opportunity.create',
        details: { stage, fileName: 'holdings.xlsx' },
      });
      expect((await onRecord(name)).values).toMatchObject({
        stage: dealStageCode(stage),
        note: `Kept at ${stage}`,
      });
    }
  });

  it('is at Sourced when no stage is given, and leaves open why it was passed when nobody said', async () => {
    await takeAndApprove(ops, [
      deal('Project Trial Quiet'),
      deal('Project Trial Dropped', { stage: 'deal_stage.passed' }),
    ]);
    expect(await page('Project Trial Quiet')).toMatchObject({ stage: 'Sourced', broughtIn: false });
    const dropped = await page('Project Trial Dropped');
    expect(dropped).toMatchObject({ stage: 'Passed', passReasonCode: null, passNote: null });
    expect(dropped.stageHistory[0]?.reason).toBeNull();
  });

  /** What the pipeline's own page answers to a new deal at this stage, in its own words. */
  const fromThePage = async (stage: DealStage): Promise<string | undefined> => {
    const refused = await send('deal.one', '', {
      name: `Project Refused ${stage}`,
      companyName: 'Trial Refused Works',
      sponsorId: (await ops.records('sponsor', '?q=growth')).items[0]?.id ?? '',
      dealType: 'deal_type.co_invest_equity',
      receivedDate: '2025-03-03',
      stage,
    }).expect(422);
    return problemDetails.parse(refused.body).detail;
  };
  const cannotStart = (stage: DealStage): string =>
    `A new deal cannot start at ${stage}, because its approval is recorded here. Bring it in at IC and approve it here, or, if it has been bought, record the holding itself.`;

  it.each(['Approved', 'Closing'] as const)(
    'is refused at %s, with what to do instead, from a file, from its form and from the pipeline',
    async (stage) => {
      const said = cannotStart(stage);
      const before = await countOf(h, 'deal.opportunity');
      const row = deal(`Project Refused ${stage}`, { stage: dealStageCode(stage) });
      const staged = await ops.take([row]);
      expect(effectsOf(staged.rows)).toEqual(['problem']);
      expect(problemsOf(staged.rows)).toEqual([`Sheet 1 2: ${said}`]);
      const { errors } = problemDetails.parse(
        (await ops.post('entries', { kind: 'deal', values: row.values }).expect(400)).body,
      );
      expect(errors).toEqual([{ path: 'values.stage', message: said }]);
      expect(await fromThePage(stage)).toBe(said);
      expect(await countOf(h, 'deal.opportunity')).toBe(before);
    },
  );

  it('is one we took when a file or the form of the book says Closed, and refused by the pipeline', async () => {
    const closed = (name: string) => deal(name, { stage: 'deal_stage.closed' });
    const read = (rows: readonly { findings: { code: string; severity: string }[] }[]) =>
      rows.map(({ findings }) => findings.map(({ code, severity }) => [code, severity]));
    const said = [
      ['closed_is_taken', 'warning'],
      ['no_decision_date', 'note'],
    ];
    const done = await takeAndApprove(ops, [closed('Project Ended File')]);
    expect([effectsOf(done.rows), read(done.rows)]).toEqual([['new'], [said]]);
    const form = await ops.enter(closed('Project Ended Form'));
    expect(read(form.rows)).toEqual([said]);
    for (const name of ['Project Ended File', 'Project Ended Form'])
      expect(await page(name)).toMatchObject({
        stage: 'Closed',
        outcome: 'deal_outcome.taken',
        decidedOn: null,
        broughtIn: true,
        positions: [],
      });
    expect(await fromThePage('Closed')).toBe(cannotStart('Closed'));
  });

  it('is not moved by a later file, which is told where it is', async () => {
    const first = deal('Project Trial Kestrel', {
      stage: 'deal_stage.screening',
      note: 'First call held',
    });
    await takeAndApprove(ops, [first]);
    const again = await ops.read([first]);
    expect(effectsOf(again.rows)).toEqual(['unchanged']);
    expect(again.rows[0]?.findings).toEqual([]);

    const later = await ops.read([
      deal('Project Trial Kestrel', {
        stage: 'deal_stage.ic',
        note: 'Committee in June',
        company: 'Trial Kestrel Works',
      }),
    ]);
    expect(effectsOf(later.rows)).toEqual(['changed']);
    expect(changesOf(later.rows[0])).toEqual([
      'Company: Project Trial Kestrel to Trial Kestrel Works',
    ]);
    expect(later.rows[0]?.findings).toEqual([
      expect.objectContaining({
        code: 'stage_not_moved',
        severity: 'warning',
        field: 'stage',
        message:
          'This deal is at Screening here, and only the pipeline moves it. If it has reached IC, take it there on its page.',
      }),
    ]);
    // Another note on the stage it is at already is said not to be taken either.
    const noted = await ops.read([
      deal('Project Trial Kestrel', { stage: 'deal_stage.screening', note: 'Second call' }),
    ]);
    expect(effectsOf(noted.rows)).toEqual(['unchanged']);
    expect(noted.rows[0]?.findings.map(({ code, severity }) => [code, severity])).toEqual([
      ['note_not_taken', 'note'],
    ]);
    expect(await page('Project Trial Kestrel')).toMatchObject({ stage: 'Screening' });
  });

  it('is approved here when it came in at IC', async () => {
    await takeAndApprove(ops, [deal('Project Trial Osprey', { stage: 'deal_stage.ic' })]);
    const { id } = await onRecord('Project Trial Osprey');
    await send('head.one', `/${id}/commands`, { command: 'advance' }).expect(422);
    await send('head.one', `/${id}/ic-decisions`, {
      decisionDate: '2025-04-20',
      decision: 'approved',
      amount: '15000000.00',
      conditions: [],
    }).expect(201);
    // Nobody was asked on its way here whether there is a conflict (docs/18 section 4.1).
    await send('head.one', `/${id}/commands`, { command: 'advance' }).expect(422);
    await send('head.one', `/${id}/conflict-checks`, { result: 'none' }).expect(201);
    await send('head.one', `/${id}/commands`, { command: 'advance' }).expect(200);
    expect(await page('Project Trial Osprey')).toMatchObject({
      stage: 'Approved',
      broughtIn: false,
    });
  });
});

describe('a deal of the pipeline page', () => {
  it('starts at the stage the deal team gives it, with why it was passed', async () => {
    const sponsorId = (await ops.records('sponsor', '?q=growth')).items[0]?.id ?? '';
    const body = {
      companyName: 'Trial Page Works',
      sponsorId,
      dealType: 'deal_type.co_invest_equity',
      receivedDate: '2025-03-03',
    };
    const made = opportunityDetail.parse(
      (
        await send('deal.one', '', {
          ...body,
          name: 'Project Page Passed',
          stage: 'Passed',
          note: 'The price went past ours',
        }).expect(201)
      ).body,
    );
    expect(made).toMatchObject({
      stage: 'Passed',
      broughtIn: true,
      passReasonCode: 'pass_reason.other',
      passNote: 'The price went past ours',
    });
    const working = opportunityDetail.parse(
      (
        await send('deal.one', '', {
          ...body,
          name: 'Project Page Diligence',
          stage: 'Diligence',
        }).expect(201)
      ).body,
    );
    expect(working.diligenceTasks.length).toBeGreaterThan(0);
    expect((await eventsOf(h, working.id))[0]?.details).toMatchObject({ stage: 'Diligence' });
  });
});

describe('a wall around a deal', () => {
  it('holds its stage and its note back from whoever is outside it', async () => {
    await takeAndApprove(ops, [
      deal('Project Trial Lantern', {
        stage: 'deal_stage.diligence',
        note: 'Lamp works visited',
      }),
    ]);
    const { id } = await onRecord('Project Trial Lantern');
    const inside = h.dataset.users.find(({ externalId }) => externalId === 'deal.one')?.id ?? '';
    const wall = randomUUID();
    const query = (sql: string, params: unknown[]) => h.runtime.db.query(sql, params);
    await query('insert into core.wall (id, name) values ($1, $2)', [wall, 'Project Lamp']);
    await query('insert into core.wall_member (wall_id, user_id) values ($1, $2)', [wall, inside]);
    await query('insert into core.walled_record (wall_id, entity, entity_id) values ($1, $2, $3)', [
      wall,
      'opportunity',
      id,
    ]);
    const seen = await ops.records('deal', '?q=lantern');
    expect(seen.items).toEqual([]);
    const list = opportunityPage.parse(
      (
        await h
          .http()
          .get('/api/v1/opportunities?limit=200')
          .set('authorization', h.as('ops.one'))
          .expect(200)
      ).body,
    );
    expect(list.items.map((one) => one.id)).not.toContain(id);
    const told = await ops.read([
      deal('Project Trial Lantern', { stage: 'deal_stage.ic', note: 'Is this ours?' }),
    ]);
    expect(JSON.stringify(told)).not.toMatch(/Diligence|Lamp works/);
  });
});
