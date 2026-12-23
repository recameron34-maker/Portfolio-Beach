import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { addDays } from '@pb/calc';
import {
  calendarPage,
  closingMonth,
  committee,
  dealDossier,
  offerLog,
  opportunityDetail,
  problemDetails,
  workPage,
} from '@pb/contracts';
import type { DealDossier, OpportunityDetail } from '@pb/contracts';
import type { Response } from 'supertest';
import { fmtDate } from '../common/dates.js';
import type * as CapitalLeft from '../pipeline/capital-left.js';
import { dealKit, wordsOf } from './deal-kit.js';
import type { DealKit } from './deal-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/**
 * What stands between a deal and its decision (docs/18 section 4, decision 0041 D33): the look
 * for a conflict, the votes of a committee, the shares between our vehicles and that a background
 * check was made. Each is walked with and without it, by the person it is for and by the one it
 * is not for, and a book saved before any of this still moves its deals. My work and the schedule
 * say of each what waits, for whom and by when.
 */

/** What the vehicles have left to invest. No record says it yet, so the test that needs it does. */
const capital = vi.hoisted(() => ({
  left: null as ReadonlyMap<string, string> | null,
  askedIn: [] as string[],
}));
vi.mock('../pipeline/capital-left.js', async (importOriginal) => {
  const actual = await importOriginal<typeof CapitalLeft>();
  const loadCapitalLeft: typeof actual.loadCapitalLeft = (tx, vehicleIds, currency) => {
    if (capital.left === null) return actual.loadCapitalLeft(tx, vehicleIds, currency);
    capital.askedIn.push(currency);
    return Promise.resolve(capital.left);
  };
  return { loadCapitalLeft };
});

describe('the gates of a deal', () => {
  let h: Harness;
  let kit: DealKit;
  let sponsorId: string;
  let vehicles: { id: string; name: string }[];
  let clientLine: { vehicleId: string; clientId: string };

  beforeAll(async () => {
    h = await startHarness({
      // One person with every part to play: what nobody may do to their own work is not a matter
      // of roles.
      extraUsers: () => [
        {
          id: '00000000-0000-4000-8000-0000000000aa',
          externalId: 'every.one',
          displayName: 'Every One',
          email: 'every.one@portfolio-beach.example',
          roles: ['deal_team', 'operations', 'approver'],
          clientIds: [],
        },
      ],
    });
    kit = dealKit(h);
    sponsorId = h.dataset.opportunities!.find((o) => o.stage === 'Sourced')!.sponsorId;
    vehicles = h.dataset.vehicles.slice(0, 2);
    const lp = h.dataset.lpCommitments.find((l) => l.vehicleId === vehicles[0]!.id)!;
    clientLine = { vehicleId: lp.vehicleId, clientId: lp.clientId };
  });
  afterAll(() => h.close());

  const at = (id: string, rest = ''): string => `/api/v1/opportunities/${id}${rest}`;
  const dossierOf = (res: Response, status: number): DealDossier => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return dealDossier.parse(res.body);
  };
  const dossier = async (who: string, id: string): Promise<DealDossier> =>
    dossierOf(await kit.send(who, 'get', at(id, '/dossier')), 200);
  const post = (who: string, id: string, rest: string, body: object): Promise<Response> =>
    kit.send(who, 'post', at(id, rest), body);
  const put = (who: string, path: string, body: object): Promise<Response> =>
    kit.send(who, 'put', path, body);
  const problem = (res: Response) => problemDetails.parse(res.body);
  const refused = (res: Response, status: number, detail: RegExp): void => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    expect(problem(res).detail).toMatch(detail);
  };
  const advance = (who: string, id: string, extra: object = {}): Promise<Response> =>
    post(who, id, '/commands', { command: 'advance', ...extra });

  let made = 0;
  const create = async (over: object = {}, who = 'deal.one'): Promise<OpportunityDetail> => {
    made += 1;
    const res = await kit.send(who, 'post', '/api/v1/opportunities', {
      name: `Project Gate ${made}`,
      companyName: `Gate Holdings ${made}`,
      sponsorId,
      dealType: 'deal_type.co_invest_equity',
      receivedDate: h.dataset.asOf,
      ...over,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return opportunityDetail.parse(res.body);
  };
  /** At Diligence with every required task done: only what this file is about is left. */
  const atDiligence = async (over: object = {}, who = 'deal.one'): Promise<string> => {
    const { id } = await create(over, who);
    for (let i = 0; i < 3; i += 1) expect((await advance(who, id)).status).toBe(200);
    for (const t of (await kit.detail(who, id)).diligenceTasks.filter((x) => x.requiredForIc))
      expect(
        (await post(who, id, `/diligence-tasks/${t.id}/commands`, { command: 'complete' })).status,
      ).toBe(200);
    return id;
  };
  const atIc = async (over: object = {}): Promise<string> => {
    const id = await atDiligence(over);
    dossierOf(await post('head.one', id, '/conflict-checks', { result: 'none' }), 201);
    expect((await advance('deal.one', id)).status).toBe(200);
    return id;
  };
  /** What the audit trail holds of one action on a deal, oldest first. */
  const audited = (
    id: string,
    action: string,
  ): Promise<{ details: Record<string, unknown>; reason: string | null }[]> =>
    h.runtime.db.query(
      "select details, reason from audit.event where action = $1 and details->>'opportunityId' = $2 order by id",
      [action, id],
    );

  const idOf = (externalId: string): string =>
    h.dataset.users.find((u) => u.externalId === externalId)!.id;

  describe('the look for a conflict', () => {
    it('holds the committee until somebody other than the lead says there is none, whatever reason an approver gives', async () => {
      const id = await atDiligence();
      expect((await kit.detail('deal.one', id)).gates.conflict).toEqual({
        required: true,
        ok: false,
        result: null,
      });
      refused(await advance('deal.one', id), 422, /somebody other than the deal lead/);
      refused(
        await advance('head.one', id, { reason: 'the committee meets today' }),
        422,
        /somebody other than the deal lead/,
      );
      expect((await post('deal.one', id, '/conflict-checks', { result: 'none' })).status).toBe(403);
      expect((await post('ops.one', id, '/conflict-checks', { result: 'none' })).status).toBe(403);

      const after = dossierOf(
        await post('head.one', id, '/conflict-checks', { result: 'none' }),
        201,
      );
      expect(after.conflicts.checks).toMatchObject([{ result: 'none', conditions: null }]);
      expect((await advance('deal.one', id)).status).toBe(200);
    });

    it('names the open tasks first where both hold it, so nobody waits for the second to hear of the first', async () => {
      const { id } = await create();
      for (let i = 0; i < 3; i += 1) await advance('deal.one', id);
      refused(await advance('deal.one', id), 422, /required diligence tasks are open/);
    });

    it('is never by the person who leads the deal, though they are an approver', async () => {
      const { id } = await create({}, 'every.one');
      refused(await post('every.one', id, '/conflict-checks', { result: 'none' }), 422, /lead/);
      dossierOf(await post('head.one', id, '/conflict-checks', { result: 'none' }), 201);
    });

    it('needs the words of its conditions, keeps every answer, and holds the deal again once one is not cleared', async () => {
      const id = await atDiligence();
      const say = (body: object): Promise<Response> =>
        post('head.one', id, '/conflict-checks', body);
      expect((await say({ result: 'cleared_with_conditions' })).status).toBe(400);
      expect((await say({ result: 'not_cleared' })).status).toBe(400);
      dossierOf(
        await say({
          result: 'cleared_with_conditions',
          conditions: 'Our board member takes no part',
        }),
        201,
      );
      expect((await kit.detail('viewer.one', id)).gates.conflict.ok).toBe(true);
      const no = dossierOf(
        await say({ result: 'not_cleared', note: 'The board member would have to vote' }),
        201,
      );
      expect(no.conflicts.checks.map((c) => c.result)).toEqual([
        'not_cleared',
        'cleared_with_conditions',
      ]);
      refused(await advance('deal.one', id), 422, /somebody other than the deal lead/);
      // The audit trail says what was answered, and neither which name was found nor how many were:
      // more people read it than may know of a restricted name.
      const events = await audited(id, 'conflict_check.record');
      expect(events.map(({ details }) => details)).toEqual([
        {
          opportunityId: id,
          result: { before: null, after: 'cleared_with_conditions' },
        },
        {
          opportunityId: id,
          result: { before: 'cleared_with_conditions', after: 'not_cleared' },
        },
      ]);
    });

    it('is asked for again after the deal was passed and came back', async () => {
      const id = await atDiligence();
      dossierOf(await post('head.one', id, '/conflict-checks', { result: 'none' }), 201);
      const move = (body: object): Promise<Response> => post('deal.one', id, '/commands', body);
      expect((await move({ command: 'pass', passReasonCode: 'pass_reason.timing' })).status).toBe(
        200,
      );
      expect((await move({ command: 'reopen', reason: 'the sponsor came back' })).status).toBe(200);
      const back = await kit.detail('deal.one', id);
      expect(back.gates.conflict).toEqual({ required: true, ok: false, result: null });
      while ((await kit.detail('deal.one', id)).stage !== 'Diligence')
        expect((await advance('deal.one', id)).status).toBe(200);
      refused(
        await advance('head.one', id, { reason: 'looked at last time' }),
        422,
        /somebody other than the deal lead/,
      );
    });

    /** The committee's yes, as one recorded decision. */
    const approve = async (id: string, amount: string): Promise<void> => {
      const res = await post('head.one', id, '/ic-decisions', {
        decisionDate: addDays(h.dataset.asOf, -1),
        decision: 'approved',
        amount,
        conditions: [],
      });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
    };

    it('is asked of a deal that was brought in at the committee, before it is approved', async () => {
      const { id, gates } = await create({ stage: 'IC' });
      expect(gates.conflict).toEqual({ required: true, ok: false, result: null });
      await approve(id, '5000000.00');
      refused(
        await advance('head.one', id, { reason: 'it was looked at before' }),
        422,
        /somebody other than the deal lead/,
      );
      dossierOf(await post('head.one', id, '/conflict-checks', { result: 'none' }), 201);
      expect((await advance('head.one', id)).status).toBe(200);
    });

    it('holds every step to the close once somebody says it is not cleared, until it is', async () => {
      const id = await atIc();
      const amount = '5000000.00';
      /** Not cleared, so the step is refused; then cleared, and it is taken. */
      const holds = async (who: string, extra: object = {}): Promise<OpportunityDetail> => {
        const no = { result: 'not_cleared', note: 'A client owns a rival' };
        dossierOf(await post('head.one', id, '/conflict-checks', no), 201);
        expect((await kit.detail('deal.one', id)).gates.conflict).toEqual({
          required: true,
          ok: false,
          result: 'not_cleared',
        });
        refused(await advance(who, id, extra), 422, /somebody other than the deal lead/);
        const yes = { result: 'cleared_with_conditions', conditions: 'The client was told' };
        dossierOf(await post('head.one', id, '/conflict-checks', yes), 201);
        const moved = await advance(who, id, extra);
        expect(moved.status, JSON.stringify(moved.body)).toBe(200);
        return opportunityDetail.parse(moved.body);
      };
      await approve(id, amount);
      await kit.allocate(id, [{ vehicleId: vehicles[1]!.id, received: amount }]);
      await holds('head.one');
      const { closing } = await holds('ops.one', {
        closeDate: h.dataset.asOf,
        commitmentAmount: amount,
      });
      await kit.confirm(closing!.id);
      expect((await holds('ops.one')).stage).toBe('Closed');
    });
  });

  describe('a book from before', () => {
    it('moves the deals it held at every stage: nothing asks a deal past the committee for a look, and one in diligence is cleared on its page', async () => {
      // The synthetic deals were written as a book of before: no look, no vote and no split.
      const at_ = (stage: string) =>
        h.dataset.opportunities!.find((o) => o.stage === stage && o.targetCommitment !== null)!;
      const ic = h.dataset.opportunities!.find((o) => o.stage === 'IC')!;
      const decided = await post('head.one', ic.id, '/ic-decisions', {
        decisionDate: addDays(h.dataset.asOf, -1),
        decision: 'approved',
        amount: '5000000.00',
        conditions: [],
      });
      expect(decided.status, JSON.stringify(decided.body)).toBe(201);
      expect((await advance('head.one', ic.id)).status).toBe(200);
      for (const stage of ['Sourced', 'Screening', 'Prescreen'])
        expect((await advance('deal.one', at_(stage).id)).status, stage).toBe(200);
      const diligence = h.dataset.opportunities!.find(
        (o) => o.stage === 'Diligence' && o.dealType === 'deal_type.cv_multi_asset',
      )!;
      dossierOf(await post('head.one', diligence.id, '/conflict-checks', { result: 'none' }), 201);
      expect(
        (await advance('head.one', diligence.id, { reason: 'the tasks are held on paper' })).status,
      ).toBe(200);
    });
  });

  describe('the votes of a committee', () => {
    const names = ['head.one', 'deal.one', 'ops.one'];
    const setCommittee = (members: string[], quorum?: number): Promise<Response> =>
      put('head.one', '/api/v1/committee', { memberIds: members.map(idOf), quorum });
    const vote = (who: string, id: string, choice: string, comment = 'As discussed') =>
      post(who, id, '/votes', { vote: choice, comment });
    const decide = (
      id: string,
      decision: string,
      decisionDate = addDays(h.dataset.asOf, -1),
      conditions: unknown[] = [],
      amount = '5000000.00',
    ): Promise<Response> =>
      post('head.one', id, '/ic-decisions', { decisionDate, decision, amount, conditions });
    afterAll(async () => {
      expect((await setCommittee([])).status).toBe(200);
    });

    it('is nobody until an approver says so: one recorded decision is enough, and a vote has no committee to go to', async () => {
      const id = await atIc();
      expect(
        committee.parse((await kit.send('viewer.one', 'get', '/api/v1/committee')).body),
      ).toMatchObject({ members: [], quorum: 0, setBy: null });
      expect((await dossier('viewer.one', id)).votes).toEqual({
        mayVote: false,
        votes: [],
        tally: null,
      });
      refused(await vote('head.one', id, 'for'), 422, /committee/);
      expect((await decide(id, 'approved')).status).toBe(201);
      expect((await advance('head.one', id)).status).toBe(200);
    });

    it('is recorded on no day still to come: that approval would stay the latest, whatever is decided after it', async () => {
      const id = await atIc();
      const early = await decide(id, 'approved', addDays(h.dataset.asOf, 365));
      expect(early.status, JSON.stringify(early.body)).toBe(400);
      expect(problem(early).errors).toEqual([
        {
          path: 'decisionDate',
          message: 'A decision is recorded once it is made: this day is still to come',
        },
      ]);
      expect((await decide(id, 'approved')).status).toBe(201);
      expect((await decide(id, 'deferred', h.dataset.asOf)).status).toBe(201);
      refused(await advance('head.one', id), 422, /IC decision/);
    });

    it('is made of people who work here, each once, by an approver alone', async () => {
      expect((await put('deal.one', '/api/v1/committee', { memberIds: [] })).status).toBe(403);
      const twice = await setCommittee(['head.one', 'head.one']);
      expect(twice.status).toBe(400);
      expect(problem(twice).errors).toEqual([
        { path: 'memberIds', message: 'A member may be named once' },
      ]);
      const nobody = await put('head.one', '/api/v1/committee', { memberIds: [sponsorId] });
      expect(problem(nobody).errors).toEqual([
        { path: 'memberIds.0', message: 'Not a person who works here now' },
      ]);
      expect((await setCommittee(names, 4)).status).toBe(400);
      expect(committee.parse((await setCommittee(names)).body)).toMatchObject({
        quorum: 2,
        setBy: { id: idOf('head.one') },
      });
    });

    it('decides nothing without its quorum or on a tie, counts the last vote of each, and is closed once decided', async () => {
      expect((await setCommittee(names)).status).toBe(200);
      const id = await atIc();
      refused(await decide(id, 'approved'), 422, /./);
      // Somebody who is not a member, and a vote with no word of why.
      refused(await vote('deal.two', id, 'for'), 422, /member/);
      expect((await vote('deal.one', id, 'for', '')).status).toBe(400);
      dossierOf(await vote('deal.one', id, 'for'), 201);
      refused(await decide(id, 'approved'), 422, /./);
      const tie = dossierOf(await vote('head.one', id, 'against'), 201);
      expect(tie.votes.tally).toMatchObject({ for: 1, against: 1, carries: null });
      expect(tie.votes.tally?.waiting.map((p) => p.id)).toEqual([idOf('ops.one')]);
      // A tie decides nothing, either way.
      refused(await decide(id, 'approved'), 422, /./);
      refused(await decide(id, 'declined'), 422, /./);

      const changed = dossierOf(await vote('head.one', id, 'for', 'The price came down'), 201);
      expect(changed.votes.votes.map((v) => [v.member.id, v.vote, v.counts])).toEqual([
        [idOf('head.one'), 'for', true],
        [idOf('head.one'), 'against', false],
        [idOf('deal.one'), 'for', true],
      ]);
      // What the votes do not carry nobody records.
      refused(await decide(id, 'declined'), 422, /./);
      expect((await decide(id, 'approved')).status).toBe(201);
      refused(await vote('ops.one', id, 'against'), 409, /./);
      expect((await dossier('ops.one', id)).votes.mayVote).toBe(false);
      expect((await advance('head.one', id)).status).toBe(200);
      // The audit trail holds how each voted and never the words they gave.
      const cast = await audited(id, 'ic_vote.cast');
      expect(cast).toHaveLength(3);
      expect(JSON.stringify(cast)).not.toContain('The price came down');
    });

    it('needs those who are there: one who stands aside is not counted, and a deferral starts the votes again', async () => {
      expect((await setCommittee(names, 2)).status).toBe(200);
      const id = await atIc();
      dossierOf(await vote('deal.one', id, 'for'), 201);
      dossierOf(await vote('head.one', id, 'aside', 'I sit on their board'), 201);
      refused(await decide(id, 'approved'), 422, /./);
      expect((await decide(id, 'deferred', addDays(h.dataset.asOf, -3))).status).toBe(201);
      const again = await dossier('deal.one', id);
      expect(again.votes.mayVote).toBe(true);
      expect(again.votes.tally).toMatchObject({ for: 0, aside: 0 });
      expect(again.votes.votes.map((v) => v.counts)).toEqual([false, false]);
      dossierOf(await vote('deal.one', id, 'for'), 201);
      dossierOf(await vote('ops.one', id, 'abstain'), 201);
      expect((await decide(id, 'approved')).status).toBe(201);
    });

    it('is what it said last, whatever day was typed: a deferral shuts the way again, and an approval put right is the one that counts', async () => {
      expect((await setCommittee(names)).status).toBe(200);
      const id = await atIc({ offeredAmount: '9000000.00' });
      const day = (n: number): string => addDays(h.dataset.asOf, n);
      const vote2 = async (): Promise<void> => {
        for (const who of ['deal.one', 'head.one']) dossierOf(await vote(who, id, 'for'), 201);
      };
      /** Whether the way to Approved is open, and what is to be shared out by what was decided. */
      const stands = async () => {
        const { gates, icDecisions } = await kit.detail('head.one', id);
        const { split, votes } = await dossier('deal.one', id);
        expect(votes.mayVote).toBe(!gates.icDecision.ok);
        return [gates.icDecision.ok, icDecisions[0]?.amount, split.amount];
      };
      const say = async (decision: string, on: string, amount?: string): Promise<void> =>
        expect((await decide(id, decision, on, [], amount)).status, `${decision} ${on}`).toBe(201);

      await vote2();
      await say('approved', day(0), '8000000.00');
      expect(await stands()).toEqual([true, '8000000.00', '8000000.00']);
      // Put right with an earlier day and another amount: the later record is the decision.
      await say('approved', day(-2), '3000000.00');
      expect(await stands()).toEqual([true, '3000000.00', '3000000.00']);
      // Deferred with a day before either: the members vote anew, so nothing is approved.
      await say('deferred', day(-3));
      expect(await stands()).toEqual([false, '5000000.00', '9000000.00']);
      refused(await advance('head.one', id), 422, /IC decision record is required/);
      // They vote, and the day they met is before the day the deferral names.
      await vote2();
      await say('approved', day(-4), '4000000.00');
      expect(await stands()).toEqual([true, '4000000.00', '4000000.00']);
      expect((await advance('head.one', id)).status).toBe(200);
      // Everything that says what the deal was answered reads the same decision.
      const log = offerLog.parse((await kit.send('head.one', 'get', '/api/v1/deals/offers')).body);
      expect(log.items.find((i) => i.opportunityId === id)).toMatchObject({
        answer: 'taken',
        answeredOn: day(-4),
      });
    });

    it('may defer and decide on one day, which a single recorded decision may not', async () => {
      expect((await setCommittee(names)).status).toBe(200);
      const id = await atIc();
      const on = h.dataset.asOf;
      expect((await decide(id, 'deferred', on)).status).toBe(201);
      for (const who of ['deal.one', 'head.one']) dossierOf(await vote(who, id, 'for'), 201);
      expect((await decide(id, 'approved', on)).status).toBe(201);
      expect((await kit.detail('head.one', id)).icDecisions.map((d) => d.decision)).toEqual([
        'approved',
        'deferred',
      ]);
      expect((await advance('head.one', id)).status).toBe(200);

      expect((await setCommittee([])).status).toBe(200);
      const single = await atIc();
      expect((await decide(single, 'deferred', on)).status).toBe(201);
      refused(await decide(single, 'approved', on), 409, /already recorded for that date/);
    });

    it('stands on no paper of the round before, once the deal begins again', async () => {
      expect((await setCommittee(names)).status).toBe(200);
      const id = await atIc();
      const send = async (): Promise<unknown> =>
        dossierOf(await post('deal.one', id, '/papers', { kind: 'committee' }), 201);
      await send();
      dossierOf(await vote('deal.one', id, 'for'), 201);
      for (const command of [
        { command: 'pass', passReasonCode: 'pass_reason.valuation' },
        { command: 'reopen', reason: 'The price came down' },
      ])
        expect((await post('deal.one', id, '/commands', command)).status).toBe(200);
      for (let i = 0; i < 2; i += 1) expect((await advance('deal.one', id)).status).toBe(200);
      dossierOf(await post('head.one', id, '/conflict-checks', { result: 'none' }), 201);
      expect((await advance('deal.one', id)).status).toBe(200);
      dossierOf(await vote('deal.one', id, 'for'), 201);
      await send();
      dossierOf(await vote('head.one', id, 'for'), 201);
      const { votes } = (await dossier('deal.one', id)).votes;
      expect(votes.map((v) => v.paperVersion)).toEqual([2, null, 1]);
    });

    it('says on which paper each was given, also to whoever may not open that paper', async () => {
      expect((await setCommittee(names)).status).toBe(200);
      const id = await atIc();
      dossierOf(await vote('deal.one', id, 'for'), 201);
      dossierOf(await post('deal.one', id, '/papers', { kind: 'committee' }), 201);
      dossierOf(await vote('head.one', id, 'for'), 201);
      const versions = async (who: string) =>
        (await dossier(who, id)).votes.votes.map((v) => v.paperVersion);
      expect(await versions('ops.one')).toEqual([1, null]);

      // The paper names the sponsor, and a wall goes up around the sponsor.
      const open = await kit.wall('sponsor', sponsorId, 'head.one');
      try {
        dossierOf(await vote('ops.one', id, 'for'), 201);
        for (const who of ['ops.one', 'head.one'])
          expect(await versions(who), who).toEqual([1, 1, null]);
        const { icDecisions } = opportunityDetail.parse((await decide(id, 'approved')).body);
        const minute = at(id, `/ic-decisions/${icDecisions[0]!.id}/minute`);
        const [paper] = (await dossier('ops.one', id)).papers.versions;
        expect(paper).toMatchObject({ version: 1, mayOpen: false });
        for (const who of ['ops.one', 'head.one']) {
          const words = await wordsOf(await kit.file(who, minute));
          expect(words, who).toMatch(/Paper decided on\nVersion 1, sent on/);
          expect(words, who).toContain(paper!.sha256);
        }
      } finally {
        await open();
      }
    });

    it('turns each condition into a task with its owner and its day, and keeps them in the minute and in the papers', async () => {
      expect((await setCommittee([])).status).toBe(200);
      const id = await atIc();
      const due = addDays(h.dataset.asOf, 21);
      const decided = await decide(id, 'approved', undefined, [
        { text: 'See the lender letter', ownerId: idOf('deal.two'), dueDate: due },
        'Read the side letter',
      ]);
      expect(decided.status, JSON.stringify(decided.body)).toBe(201);
      const { diligenceTasks, icDecisions } = opportunityDetail.parse(decided.body);
      expect(icDecisions[0]?.conditions).toEqual(['See the lender letter', 'Read the side letter']);
      const task = diligenceTasks.find((t) => t.title.includes('See the lender letter'));
      expect(task).toMatchObject({ owner: { id: idOf('deal.two') }, dueDate: due });
      const minute = await kit.file(
        'viewer.one',
        at(id, `/ic-decisions/${icDecisions[0]!.id}/minute`),
      );
      expect(minute.status).toBe(200);
      expect(minute.headers['content-disposition']).toMatch(/\.docx/);
      expect(await wordsOf(minute)).toContain('Read the side letter');

      // A paper says with which decision they came, which matters most once the deal begins again.
      const on = fmtDate(icDecisions[0]!.decisionDate);
      const paper = async (): Promise<string> =>
        wordsOf(await kit.file('viewer.one', at(id, '/papers/draft?kind=committee')));
      const set = `Set when the committee approved the deal on ${on}.`;
      expect(await paper()).toContain(set);
      for (const command of [
        { command: 'pass', passReasonCode: 'pass_reason.valuation' },
        { command: 'reopen', reason: 'The price came down' },
      ])
        expect((await post('deal.one', id, '/commands', command)).status).toBe(200);
      expect(await paper()).toContain(set);
    });

    it('says in a paper that the last decision set no condition, and nothing of one before the first', async () => {
      expect((await setCommittee([])).status).toBe(200);
      const id = await atIc();
      const paper = async (): Promise<string> =>
        wordsOf(await kit.file('viewer.one', at(id, '/papers/draft?kind=committee')));
      expect(await paper()).toContain('The committee has set no condition on this deal.');
      const day = addDays(h.dataset.asOf, -2);
      expect((await decide(id, 'approved', day, ['See the lender letter'])).status).toBe(201);
      expect((await decide(id, 'deferred')).status).toBe(201);
      const words = await paper();
      expect(words).toContain(
        `No condition was set when the committee deferred the deal on ${fmtDate(addDays(h.dataset.asOf, -1))}.`,
      );
      expect(words).not.toContain('See the lender letter');
    });
  });

  describe('the shares between our vehicles', () => {
    afterEach(() => {
      capital.left = null;
    });
    const lines = (a: string, b: string, asked: [string, string] = ['600000.00', '600000.00']) => [
      { vehicleId: vehicles[0]!.id, asked: asked[0], amount: a },
      { vehicleId: vehicles[1]!.id, asked: asked[1], amount: b },
    ];
    const received = async (id: string): Promise<(string | null)[][]> =>
      (await kit.detail('head.one', id)).allocations.map((a) => [
        a.vehicle.id,
        a.requested,
        a.received,
      ]);

    it('add up to the offer to the cent, and what follows the policy is in force at once', async () => {
      const { id } = await create({ offeredAmount: '1000000.01' });
      expect((await dossier('deal.one', id)).split).toMatchObject({
        amount: '1000000.01',
        amountFrom: 'offered',
        versions: [],
      });
      const send = (a: string, b: string): Promise<Response> =>
        post('deal.one', id, '/splits', { amount: '1000000.01', lines: lines(a, b) });
      refused(await send('500000.00', '500000.00'), 400, /./);
      refused(await send('500000.01', '500000.01'), 400, /./);
      expect(await received(id)).toEqual([]);
      const used = dossierOf(await send('500000.01', '500000.00'), 201);
      expect(used.split.versions).toMatchObject([
        { version: 1, state: 'Approved', followsPolicy: true, reason: null, decidedBy: null },
      ]);
      expect(await received(id)).toEqual([
        [vehicles[0]!.id, '600000.00', '500000.01'],
        [vehicles[1]!.id, '600000.00', '500000.00'],
      ]);
      // A line typed by hand cannot leave the split in force.
      refused(
        await put('deal.one', at(id, '/allocations'), {
          allocations: [
            { vehicleId: vehicles[0]!.id, requested: '600000.00', received: '500000.02' },
            { vehicleId: vehicles[1]!.id, requested: '600000.00', received: '500000.00' },
          ],
        }),
        422,
        /the split in force gives/,
      );
    });

    it('go by what each vehicle has left once every one of them says so, in the currency of the deal', async () => {
      const { id } = await create({ offeredAmount: '1000000.00' });
      await h.runtime.db.query(`update deal.opportunity set currency = 'EUR' where id = $1`, [id]);
      const [first, second] = [vehicles[0]!.id, vehicles[1]!.id];
      const send = (a: string, b: string): Promise<Response> =>
        post('deal.one', id, '/splits', { amount: '1000000.00', lines: lines(a, b) });
      // One of the two does not say, so the policy goes on to what was asked for.
      capital.left = new Map([[first, '3000000.00']]);
      const byAsked = dossierOf(await send('500000.00', '500000.00'), 201);
      expect(byAsked.split.versions[0]).toMatchObject({ basis: 'asked', state: 'Approved' });
      capital.left = new Map([
        [first, '3000000.00'],
        [second, '1000000.00'],
      ]);
      refused(await send('500000.00', '500000.00'), 422, /reason/);
      const { split } = dossierOf(await send('750000.00', '250000.00'), 201);
      expect(split.versions[0]).toMatchObject({ basis: 'capital_left', state: 'Approved' });
      expect(
        new Map(
          split.versions[0]!.lines.map((l) => [
            l.vehicle.id,
            [l.capitalLeft, l.proposed, l.amount],
          ]),
        ),
      ).toEqual(
        new Map([
          [first, ['3000000.00', '750000.00', '750000.00']],
          [second, ['1000000.00', '250000.00', '250000.00']],
        ]),
      );
      expect(new Map(split.vehicles.map((v) => [v.id, v.capitalLeft]))).toEqual(capital.left);
      expect(new Set(capital.askedIn)).toEqual(new Set(['EUR']));
    });

    it('go by what each vehicle asked for as its line on the deal says it, also where that was put right on the way', async () => {
      const { id } = await create({ offeredAmount: '10000000.00' });
      const [first, second] = [vehicles[0]!.id, vehicles[1]!.id];
      const ask = async (a: string, b: string): Promise<void> => {
        const allocations = [
          { vehicleId: first, requested: a },
          { vehicleId: second, requested: b },
        ];
        expect((await put('deal.one', at(id, '/allocations'), { allocations })).status).toBe(200);
      };
      const send = (body: object): Promise<Response> =>
        post('deal.one', id, '/splits', { amount: '10000000.00', ...body });
      await ask('8000000.00', '2000000.00');
      // Shares the policy would give if the two had asked for each other's amount.
      const turned = await send({
        lines: lines('2000000.00', '8000000.00', ['2000000.00', '8000000.00']),
      });
      expect(turned.status, JSON.stringify(turned.body)).toBe(400);
      expect(problem(turned).errors).toEqual([
        {
          path: 'lines.0.asked',
          message: 'Its line on the deal says 8000000.00: change that line first',
        },
      ]);
      expect(await received(id)).toEqual([
        [first, '8000000.00', null],
        [second, '2000000.00', null],
      ]);

      const sent = dossierOf(
        await send({
          lines: [
            { vehicleId: first, amount: '5000000.00' },
            { vehicleId: second, amount: '5000000.00' },
          ],
          reason: 'Half each, as they agreed',
        }),
        201,
      );
      await ask('8000000.00', '3000000.00');
      const command = `/splits/${sent.split.versions[0]!.id}/commands`;
      dossierOf(await post('head.one', id, command, { command: 'approve' }), 200);
      expect(await received(id)).toEqual([
        [first, '8000000.00', '5000000.00'],
        [second, '3000000.00', '5000000.00'],
      ]);
    });

    it('leave the lines of a client to a person: a client is never given a share by the app', async () => {
      const { id } = await create({ offeredAmount: '1000000.00' });
      await kit.allocate(id, [{ ...clientLine, received: '600000.00' }]);
      const other = await post('deal.one', id, '/splits', {
        amount: '1000000.00',
        lines: lines('500000.00', '500000.00'),
      });
      refused(other, 422, /change those lines first/);
      const fits = await post('deal.one', id, '/splits', {
        amount: '1000000.00',
        lines: lines('600000.00', '400000.00'),
        reason: 'The client line stands',
      });
      expect(dossierOf(fits, 201).split.versions[0]).toMatchObject({ state: 'Sent' });
    });

    it('need a reason and an approver who did not prepare them where they are not the policy, one at a time', async () => {
      const { id } = await create({ offeredAmount: '1000000.00' }, 'every.one');
      const body = { amount: '1000000.00', lines: lines('700000.00', '300000.00') };
      refused(await post('every.one', id, '/splits', body), 422, /reason/);
      const sent = dossierOf(
        await post('every.one', id, '/splits', { ...body, reason: 'More for the first' }),
        201,
      );
      const [version] = sent.split.versions;
      expect(version).toMatchObject({ state: 'Sent', followsPolicy: false });
      expect(await received(id)).toEqual([]);
      // Neither another one of their own, nor the policy's, which would be in force beside it.
      for (const next of [
        { ...body, reason: 'And again' },
        { ...body, lines: lines('500000.00', '500000.00') },
      ])
        refused(await post('deal.one', id, '/splits', next), 409, /waits for an approver/);
      const answer = (who: string, command: object): Promise<Response> =>
        post(who, id, `/splits/${version!.id}/commands`, command);
      refused(await answer('every.one', { command: 'approve' }), 422, /./);
      expect((await answer('head.one', { command: 'withdraw' })).status).toBe(403);
      expect((await answer('head.one', { command: 'return' })).status).toBe(400);
      dossierOf(await answer('head.one', { command: 'return', note: 'Half each' }), 200);
      expect(await received(id)).toEqual([]);
      expect((await answer('head.one', { command: 'approve' })).status).toBe(409);
      const again = dossierOf(
        await post('every.one', id, '/splits', { ...body, reason: 'Agreed with them since' }),
        201,
      );
      expect(again.split.versions.map((v) => [v.version, v.state])).toEqual([
        [2, 'Sent'],
        [1, 'Returned'],
      ]);
      const approved = await post(
        'head.one',
        id,
        `/splits/${again.split.versions[0]!.id}/commands`,
        { command: 'approve', note: 'Agreed' },
      );
      dossierOf(approved, 200);
      expect(await received(id)).toEqual([
        [vehicles[0]!.id, '600000.00', '700000.00'],
        [vehicles[1]!.id, '600000.00', '300000.00'],
      ]);
    });
  });

  describe('that a background check was made', () => {
    const record = (outcome: string, madeOn = addDays(h.dataset.asOf, -5)) => ({
      command: 'record',
      madeBy: 'Example Checks Ltd',
      madeOn,
      outcome,
    });
    const ask = async (who: string, id: string, body: object): Promise<Response> =>
      post(who, id, '/background-checks', body);

    it('holds the committee by a task no other command closes, and says of it only what everybody may read', async () => {
      const id = await atDiligence();
      dossierOf(await post('head.one', id, '/conflict-checks', { result: 'none' }), 201);
      expect((await ask('ops.one', id, { subject: 'sponsor' })).status).toBe(403);
      const contact = (await dossier('deal.one', id)).background!.subjects.find(
        (s) => s.kind === 'contact',
      )!;
      const asked = dossierOf(
        await ask('deal.one', id, { subject: 'contact', contactId: contact.contactId }),
        201,
      );
      const [check] = asked.background!.checks;
      expect(check).toMatchObject({ name: contact.name, state: 'Open', outcome: null });
      refused(
        await ask('deal.one', id, { subject: 'contact', contactId: contact.contactId }),
        409,
        /asked for already/,
      );
      const task = (await kit.detail('viewer.one', id)).diligenceTasks.find(
        (t) => t.isBackgroundCheck,
      )!;
      expect(task).toMatchObject({ title: 'Background check: sponsor contact', status: 'open' });
      refused(await advance('deal.one', id), 422, /required diligence tasks are open/);
      for (const command of [{ command: 'complete' }, { command: 'waive', reason: 'known' }])
        expect(
          (await post('deal.one', id, `/diligence-tasks/${task.id}/commands`, command)).status,
          command.command,
        ).toBe(422);

      const rest = `/background-checks/${check!.id}/commands`;
      // Who asked for it does not say how it went.
      refused(await post('deal.one', id, rest, record('clear')), 422, /./);
      const future = await post('head.one', id, rest, record('clear', addDays(h.dataset.asOf, 1)));
      expect(problem(future).errors).toEqual([
        {
          path: 'madeOn',
          message: 'A check is recorded once it is made: this day is still to come',
        },
      ]);
      const done = dossierOf(await post('head.one', id, rest, record('clear')), 200);
      expect(done.background!.checks[0]).toMatchObject({
        state: 'Recorded',
        madeBy: 'Example Checks Ltd',
        outcome: 'clear',
      });
      expect((await advance('deal.one', id)).status).toBe(200);
    });

    it('is asked on the company of a deal too, and a deal into a fund has none', async () => {
      const { id } = await create({ companyName: 'Trial Checked Works' });
      const kinds = async (deal: string): Promise<string[]> =>
        (await dossier('deal.one', deal)).background!.subjects.map((s) => s.kind);
      expect(await kinds(id)).toContain('company');
      const asked = dossierOf(await ask('deal.one', id, { subject: 'company' }), 201);
      expect(asked.background!.checks[0]).toMatchObject({
        subject: 'company',
        name: 'Trial Checked Works',
        state: 'Open',
      });
      expect(await kinds(id)).not.toContain('company');
      refused(await ask('deal.one', id, { subject: 'company' }), 409, /asked for already/);
      const task = (await kit.detail('viewer.one', id)).diligenceTasks.find(
        (t) => t.isBackgroundCheck,
      );
      expect(task).toMatchObject({ title: 'Background check: company', requiredForIc: true });
      const rest = `/background-checks/${asked.background!.checks[0]!.id}/commands`;
      const done = dossierOf(await post('head.one', id, rest, record('clear')), 200);
      expect(done.background!.checks[0]).toMatchObject({
        name: 'Trial Checked Works',
        outcome: 'clear',
      });

      const fund = await create({
        dealType: 'deal_type.primary_fund',
        companyName: 'Example Growth Partners IV',
      });
      expect(await kinds(fund.id)).not.toContain('company');
      refused(
        await ask('deal.one', fund.id, { subject: 'company' }),
        422,
        /a fund has no company to check/,
      );
    });

    it('is read by the desk, the approvers and the auditor alone', async () => {
      const { id } = await create();
      dossierOf(await ask('deal.one', id, { subject: 'sponsor' }), 201);
      for (const who of ['deal.two', 'head.one', 'audit.one'])
        expect((await dossier(who, id)).background?.checks, who).toHaveLength(1);
      for (const who of ['viewer.one', 'ops.one', 'ir.one'])
        expect((await dossier(who, id)).background, who).toBeNull();
    });

    it('that was not accepted lets nobody on but an approver who says why', async () => {
      const id = await atDiligence();
      dossierOf(await post('head.one', id, '/conflict-checks', { result: 'none' }), 201);
      const asked = dossierOf(await ask('deal.one', id, { subject: 'sponsor' }), 201);
      const rest = `/background-checks/${asked.background!.checks[0]!.id}/commands`;
      dossierOf(await post('head.one', id, rest, record('not_accepted')), 200);
      refused(
        await advance('deal.one', id, { reason: 'we know them well' }),
        422,
        /required diligence tasks are open/,
      );
      expect((await advance('head.one', id)).status).toBe(422);
      expect((await advance('head.one', id, { reason: 'we know them well' })).status).toBe(200);
    });

    it('that is not needed after all is cancelled, and its task with it', async () => {
      const { id } = await create();
      const asked = dossierOf(await ask('deal.one', id, { subject: 'sponsor' }), 201);
      const rest = `/background-checks/${asked.background!.checks[0]!.id}/commands`;
      const gone = dossierOf(await post('deal.one', id, rest, { command: 'cancel' }), 200);
      expect(gone.background!.checks[0]).toMatchObject({ state: 'Cancelled', outcome: null });
      const task = (await kit.detail('deal.one', id)).diligenceTasks.find(
        (t) => t.isBackgroundCheck,
      );
      expect(task?.status).toBe('waived');
      expect((await post('head.one', id, rest, record('clear'))).status).toBe(409);
    });
  });

  describe('what waits for whom', () => {
    const day = (n: number): string => addDays(h.dataset.asOf, n);
    /**
     * What My work says waits on a deal, as somebody reads it: the step, whose it is and by when.
     * The tasks its template gives every deal have no day and are left out.
     */
    const waits = async (who: string, id: string): Promise<unknown[]> =>
      workPage
        .parse((await kit.send(who, 'get', '/api/v1/work?who=everyone')).body)
        .lines.filter(
          ({ kind, about, due }) => about?.id === id && (kind === 'deal' || due !== null),
        )
        .map(({ step, mine, barred, due }) => [step, barred ? 'barred' : mine, due])
        .sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
    /** The days the schedule has of a deal, in the months this file uses. */
    const days = async (who: string, id: string): Promise<unknown[]> =>
      calendarPage
        .parse(
          (await kit.send(who, 'get', `/api/v1/calendar?month=${day(0).slice(0, 7)}&months=3`))
            .body,
        )
        .entries.filter(({ about }) => about?.id === id)
        .map(({ what, on, done }) => [what, on, done]);

    it('is the lead by the day the sponsor wants the answer, and nobody while the deal is set aside', async () => {
      const { id } = await create({ answerBy: day(9), expectedClose: day(60) });
      expect(await waits('deal.one', id)).toEqual([['answer_deal', 'owner', day(9)]]);
      expect(await waits('deal.two', id)).toEqual([['answer_deal', null, day(9)]]);
      expect(await days('viewer.one', id)).toEqual([
        ['answer_by', day(9), false],
        ['expected_close', day(60), false],
      ]);
      const aside = await create({ answerBy: day(9), parkedUntil: day(30), nextStep: 'Call them' });
      expect(await waits('deal.one', aside.id)).toEqual([['look_again', 'owner', day(30)]]);
      expect(await days('viewer.one', aside.id)).toEqual([
        ['answer_by', day(9), false],
        ['look_again', day(30), false],
      ]);
    });

    it('is each in turn on the way to the committee, through its votes and to the close', async () => {
      const members = ['head.one', 'deal.two'].map(idOf);
      expect((await put('head.one', '/api/v1/committee', { memberIds: members })).status).toBe(200);
      const id = await atDiligence({ answerBy: day(9), expectedClose: day(60) });
      const answer = ['answer_deal', null, day(9)];
      expect(await waits('head.one', id)).toEqual([answer, ['look_for_conflict', 'role', day(9)]]);
      dossierOf(await post('head.one', id, '/conflict-checks', { result: 'none' }), 201);

      // A check is asked of somebody else than who asked for it, and only its readers hear of it.
      const asked = dossierOf(
        await post('deal.one', id, '/background-checks', { subject: 'sponsor' }),
        201,
      );
      expect(await waits('deal.one', id)).toEqual([
        ['answer_deal', 'owner', day(9)],
        ['record_check', 'barred', day(9)],
      ]);
      expect(await waits('deal.two', id)).toEqual([answer, ['record_check', 'role', day(9)]]);
      expect(await waits('viewer.one', id)).toEqual([answer]);
      const rest = `/background-checks/${asked.background!.checks[0]!.id}/commands`;
      dossierOf(await post('deal.one', id, rest, { command: 'cancel' }), 200);

      expect((await advance('deal.one', id)).status).toBe(200);
      expect(await waits('deal.two', id)).toEqual([
        answer,
        ['cast_vote', 'owner', day(9)],
        ['cast_vote', null, day(9)],
      ]);
      const vote = (who: string) => post(who, id, '/votes', { vote: 'for', comment: 'Agreed' });
      dossierOf(await vote('deal.two'), 201);
      expect(await waits('head.one', id)).toEqual([answer, ['cast_vote', 'owner', day(9)]]);
      dossierOf(await vote('head.one'), 201);
      expect(await waits('head.one', id)).toEqual([answer, ['record_decision', 'role', day(9)]]);

      // The conditions of the approval are tasks of the deal like any other, with their day.
      const decided = await post('head.one', id, '/ic-decisions', {
        decisionDate: day(-1),
        decision: 'approved',
        amount: '1000000.00',
        conditions: [{ text: 'See the letter', ownerId: idOf('deal.two'), dueDate: day(20) }],
      });
      expect(decided.status, JSON.stringify(decided.body)).toBe(201);
      const condition = ['finish_task', 'owner', day(20)];
      expect(await waits('deal.two', id)).toEqual([answer, condition, ['move_deal', null, day(9)]]);
      expect(await waits('head.one', id)).toContainEqual(['move_deal', 'role', day(9)]);
      expect(await days('deal.two', id)).toEqual([
        ['answer_by', day(9), false],
        ['diligence_due', day(20), false],
        ['expected_close', day(60), false],
      ]);

      // The sponsor has our answer, so what is left is to open the closing, and then to close.
      expect((await advance('head.one', id)).status).toBe(200);
      expect(await waits('deal.two', id)).toEqual([condition, ['move_deal', 'role', day(60)]]);
      await kit.allocate(id, [{ vehicleId: vehicles[1]!.id, received: '1000000.00' }]);
      const opened = opportunityDetail.parse((await kit.open(id, '1000000.00')).body);
      expect(await waits('ops.one', id)).not.toContainEqual(expect.arrayContaining(['move_deal']));
      await kit.confirm(opened.closing!.id);
      expect(await waits('ops.one', id)).toEqual([
        ['finish_task', null, day(20)],
        ['move_deal', 'role', h.dataset.asOf],
      ]);
      expect((await kit.close(id)).status).toBe(200);
      expect(await waits('deal.two', id)).toEqual([condition]);
      expect((await put('head.one', '/api/v1/committee', { memberIds: [] })).status).toBe(200);
    });

    it('is an approver who does not lead it for the look for a conflict, at the committee too, and nobody for a step its gate would refuse', async () => {
      const { id } = await create({ stage: 'IC' });
      const look = ['look_for_conflict', 'role', null];
      expect(await waits('head.one', id)).toEqual([look, ['record_decision', 'role', null]]);
      const decided = await post('head.one', id, '/ic-decisions', {
        decisionDate: day(-1),
        decision: 'approved',
        amount: '1000000.00',
        conditions: [],
      });
      expect(decided.status, JSON.stringify(decided.body)).toBe(201);
      expect(await waits('head.one', id)).toEqual([look]);
      const no = { result: 'not_cleared', note: 'A client owns a rival' };
      dossierOf(await post('head.one', id, '/conflict-checks', no), 201);
      expect(await waits('head.one', id)).toEqual([]);
      dossierOf(await post('head.one', id, '/conflict-checks', { result: 'none' }), 201);
      expect(await waits('head.one', id)).toEqual([['move_deal', 'role', null]]);
    });

    it('is due on the day its closing says, and by nothing of a closing or an approval from the round before', async () => {
      const { id } = await create({ expectedClose: day(-3), targetCommitment: '3000000.00' });
      const toShare = async (): Promise<unknown> => {
        const { split } = await dossier('viewer.one', id);
        return [split.amount, split.amountFrom];
      };
      const month = h.dataset.asOf.slice(0, 7);
      const inMonth = async (): Promise<boolean> =>
        closingMonth
          .parse((await kit.send('viewer.one', 'get', `/api/v1/closings?month=${month}`)).body)
          .items.some((closing) => closing.opportunityId === id);
      const due = async (): Promise<unknown> => {
        const { due: first } = await kit.detail('viewer.one', id);
        return first === null ? null : [first.what, first.on, first.state];
      };
      expect(await due()).toEqual(['close', day(-3), 'overdue']);
      await kit.toApproved(id, '1000000.00');
      await kit.allocate(id, [{ vehicleId: vehicles[1]!.id, received: '1000000.00' }]);
      expect((await kit.open(id, '1000000.00')).status).toBe(200);
      expect(await due()).toEqual(['close', day(0), 'due_soon']);
      expect(await days('viewer.one', id)).toEqual([['close', day(0), false]]);
      expect(await toShare()).toEqual(['1000000.00', 'closing']);
      expect(await inMonth()).toBe(true);

      const command = async (body: object): Promise<void> => {
        const res = await post('deal.one', id, '/commands', body);
        expect(res.status, JSON.stringify(res.body)).toBe(200);
      };
      await command({ command: 'pass', passReasonCode: 'pass_reason.valuation' });
      expect(await days('viewer.one', id)).toEqual([]);
      await command({ command: 'reopen', reason: 'The price came down' });
      expect(await due()).toEqual(['close', day(-3), 'overdue']);
      expect(await days('viewer.one', id)).toEqual([['expected_close', day(-3), false]]);
      // Neither the closing nor what the committee approved then says what there is to share now.
      expect(await toShare()).toEqual(['3000000.00', 'target']);
      expect(await inMonth()).toBe(false);
    });

    it('is an approver who did not send them, for the shares that are not the policy', async () => {
      const { id } = await create({ offeredAmount: '1000000.00' }, 'every.one');
      const body = {
        amount: '1000000.00',
        reason: 'More for the first',
        lines: vehicles.map((vehicle, i) => ({
          vehicleId: vehicle.id,
          asked: '600000.00',
          amount: i === 0 ? '700000.00' : '300000.00',
        })),
      };
      dossierOf(await post('every.one', id, '/splits', body), 201);
      expect(await waits('every.one', id)).toEqual([['approve_split', 'barred', null]]);
      expect(await waits('head.one', id)).toEqual([['approve_split', 'role', null]]);
    });

    it('is nobody who cannot open the deal any more: its lead is named as such, and their vote is not waited for', async () => {
      const members = ['head.one', 'deal.one'].map(idOf);
      expect((await put('head.one', '/api/v1/committee', { memberIds: members })).status).toBe(200);
      const id = await atIc({ answerBy: day(9) });
      const open = await kit.wall('opportunity', id, 'head.one');
      try {
        const { lines } = workPage.parse(
          (await kit.send('head.one', 'get', '/api/v1/work?who=everyone')).body,
        );
        const shut = {
          id: idOf('deal.one'),
          name: h.dataset.users.find((u) => u.externalId === 'deal.one')!.displayName,
          gone: true,
        };
        expect(
          lines.find(({ about, step }) => about?.id === id && step === 'answer_deal')?.with.person,
        ).toEqual(shut);
        expect(await waits('head.one', id)).toEqual([
          ['answer_deal', null, day(9)],
          ['cast_vote', 'owner', day(9)],
        ]);
        const { votes } = dossierOf(
          await post('head.one', id, '/votes', { vote: 'for', comment: 'Agreed' }),
          201,
        );
        expect(votes.tally).toMatchObject({ waiting: [shut], carries: null });
        // Two are needed and one can vote: the approver defers it, or sets the committee anew.
        expect(await waits('head.one', id)).toEqual([
          ['answer_deal', null, day(9)],
          ['record_decision', 'role', day(9)],
        ]);
      } finally {
        await open();
        await put('head.one', '/api/v1/committee', { memberIds: [] });
      }
    });

    it('is nobody outside the wall of the deal, on neither page', async () => {
      const { id } = await create({ answerBy: day(5) });
      const open = await kit.wall('opportunity', id, 'deal.one');
      try {
        expect(await waits('deal.one', id)).toEqual([['answer_deal', 'owner', day(5)]]);
        for (const who of ['deal.two', 'viewer.one']) {
          expect(await waits(who, id), who).toEqual([]);
          expect(await days(who, id), who).toEqual([]);
        }
      } finally {
        await open();
      }
    });
  });
});
