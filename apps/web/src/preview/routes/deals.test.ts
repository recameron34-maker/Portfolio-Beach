import { beforeEach, describe, expect, it } from 'vitest';
import { dealDossier, opportunityDetail, opportunityPage, problemDetails } from '@pb/contracts';
import type { DealDossier, OpportunityDetail } from '@pb/contracts';
import { sponsorDetailFixture } from '../../test/fixtures-vehicles-sponsors.js';
import type { PreviewFixtures, PreviewUser } from '../fixtures.js';
import { getKey } from '../keys.js';
import { createPreviewFetch } from '../shim.js';
import { createPreviewState } from '../state.js';
import type { PreviewState } from '../state.js';
import {
  AS_OF,
  buildWorld,
  IDS,
  investmentFixture,
  problemOf,
  send,
  testBook,
  USERS,
} from '../test-fixtures.js';
import type { Answer } from '../test-fixtures.js';

/**
 * What stands beside a deal in the demo (docs/04 M5, docs/18 section 4): the same rules as the
 * API's, played through the shim, so a visitor walks the same gates and is refused in the same
 * words; and a walled deal is nowhere in what an outsider reads.
 */

const never: typeof fetch = () => Promise.reject(new Error('no network in the preview'));
const LIST = '/api/v1/opportunities?limit=200';
const path = (id: string, rest = ''): string => `/api/v1/opportunities/${id}${rest}`;
const CO_INVEST = 'deal_type.co_invest_equity';
const FUND = 'deal_type.primary_fund';
const CONTACT = '00000000-0000-4000-8000-00000000c001';

let ids = 0;
const env = {
  newId: (): string => `66000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`,
  now: (): string => '2025-07-01T09:00:00.000Z',
};

/** Records one more answer for each of these people, as the build of the demo does. */
function record(world: PreviewFixtures, who: readonly PreviewUser[], at: string, body: unknown) {
  const key = `extra-${at}`;
  world.bodies[key] = JSON.stringify(body);
  for (const u of who)
    world.responses[getKey(u.externalId, at)] = {
      status: 200,
      contentType: 'application/json',
      body: key,
    };
}

/** The world of the demo tests, with the sponsor's own page and its people recorded. */
function setup(now: () => string = env.now) {
  const world = buildWorld().fixtures;
  const { funds, ...sponsor } = sponsorDetailFixture({
    id: IDS.sponsor,
    name: 'Test Sponsor',
    asOf: AS_OF,
  });
  record(world, Object.values(USERS), `/api/v1/sponsors/${IDS.sponsor}`, { ...sponsor, funds });
  record(
    world,
    [USERS.deal, USERS.dealWall, USERS.head, USERS.ops, USERS.all],
    `/api/v1/sponsors/${IDS.sponsor}/contacts`,
    {
      items: [
        {
          id: CONTACT,
          fullName: 'Robin Example',
          title: null,
          email: 'robin@sponsor.example',
          interactions: 0,
          lastInteractionAt: null,
          lastInteractionOn: null,
        },
      ],
    },
  );
  const state = createPreviewState();
  const f = createPreviewFetch(world, never, { env: { ...env, now }, state, book: testBook() });
  const post = (who: PreviewUser, at: string, body: object, method = 'POST'): Promise<Answer> =>
    send(f, who.externalId, method, at, body);
  const dossier = async (who: PreviewUser, id: string): Promise<DealDossier> => {
    const answer = await send(f, who.externalId, 'GET', path(id, '/dossier'));
    expect(answer.status, answer.text).toBe(200);
    return dealDossier.parse(answer.json);
  };
  const detail = async (who: PreviewUser, id: string): Promise<OpportunityDetail> =>
    opportunityDetail.parse((await send(f, who.externalId, 'GET', path(id))).json);
  const create = async (who: PreviewUser, over: object = {}): Promise<OpportunityDetail> => {
    const answer = await post(who, '/api/v1/opportunities', {
      name: 'Project Heron',
      companyName: 'Heron Holdings Co',
      sponsorId: IDS.sponsor,
      dealType: CO_INVEST,
      receivedDate: AS_OF,
      ...over,
    });
    expect(answer.status, answer.text).toBe(201);
    return opportunityDetail.parse(answer.json);
  };
  const advance = async (who: PreviewUser, id: string, extra: object = {}): Promise<string> => {
    const answer = await post(who, path(id, '/commands'), { command: 'advance', ...extra });
    expect(answer.status, answer.text).toBe(200);
    return opportunityDetail.parse(answer.json).stage;
  };
  /** A new deal at Diligence with every required task done: only the look for a conflict is left. */
  const atDiligence = async (over: object = {}): Promise<string> => {
    const { id } = await create(USERS.deal, over);
    for (let i = 0; i < 3; i += 1) await advance(USERS.deal, id);
    for (const t of (await detail(USERS.deal, id)).diligenceTasks.filter((x) => x.requiredForIc))
      expect(
        (
          await post(USERS.deal, path(id, `/diligence-tasks/${t.id}/commands`), {
            command: 'complete',
          })
        ).status,
      ).toBe(200);
    return id;
  };
  const atIc = async (over: object = {}): Promise<string> => {
    const id = await atDiligence(over);
    expect((await post(USERS.head, path(id, '/conflict-checks'), { result: 'none' })).status).toBe(
      201,
    );
    expect(await advance(USERS.deal, id)).toBe('IC');
    return id;
  };
  return { f, world, state, post, dossier, detail, create, advance, atDiligence, atIc };
}

const errorsOf = (answer: Answer): unknown => problemDetails.parse(answer.json).errors;
const audited = (state: PreviewState): string[] => state.audit.map((e) => e.action);

beforeEach(() => {
  window.__pbPreviewMisses = [];
});

describe('the wall around a deal', () => {
  it('keeps a walled deal out of everything an outsider reads of a deal like it', async () => {
    const w = setup();
    const walled = await w.detail(USERS.dealWall, IDS.opportunity.walled);
    // A deal into the very company of the walled one, by the same sponsor.
    const twin = await w.create(USERS.deal, { companyName: walled.companyName });
    const outside = await w.dossier(USERS.deal, twin.id);
    expect(outside.memory.deals.map((d) => d.id)).not.toContain(walled.id);
    expect(outside.conflicts.matches).toEqual([]);
    expect(JSON.stringify(outside)).not.toContain(walled.id);
    expect(JSON.stringify(outside)).not.toContain(walled.name);

    const inside = await w.dossier(USERS.dealWall, twin.id);
    expect(inside.memory.deals.find((d) => d.id === walled.id)?.sharedBy).toEqual([
      'sponsor',
      'company_name',
    ]);
    expect(inside.conflicts.matches.map((m) => m.entityId)).toEqual([walled.id]);
  });

  it('is not named by what an insider said of another deal', async () => {
    const w = setup();
    const { companyName } = await w.detail(USERS.head, IDS.opportunity.walled);
    const twin = await w.create(USERS.deal, { companyName });
    const said = await w.post(USERS.head, path(twin.id, '/conflict-checks'), { result: 'none' });
    expect(said.status, said.text).toBe(201);
    const seenBy = async (who: PreviewUser): Promise<unknown> =>
      (await w.dossier(who, twin.id)).conflicts.checks.map((c) => c.matches);
    expect(await seenBy(USERS.head)).toEqual([
      [{ entity: 'opportunity', entityId: IDS.opportunity.walled }],
    ]);
    expect(await seenBy(USERS.deal)).toEqual([[]]);
  });

  it('answers every address of a walled deal as one that does not exist', async () => {
    const w = setup();
    const id = IDS.opportunity.walled;
    const none = '00000000-0000-4000-8000-00000000dead';
    const asked: [string, string, object?][] = [
      ['GET', '/dossier'],
      ['POST', '/follow-ups', { knownOn: AS_OF, what: 'Sold', source: 'Press' }],
      ['POST', '/votes', { vote: 'for', comment: 'Yes' }],
      ['POST', '/splits', { amount: '1.00', lines: [{ vehicleId: IDS.vehicle, amount: '1.00' }] }],
      ['POST', '/background-checks', { subject: 'sponsor' }],
      ['PUT', '/paper-parts/recommendation', { words: 'x', basedOn: null }],
    ];
    for (const [method, rest, body] of asked) {
      const [walled, missing] = await Promise.all(
        [id, none].map((deal) => send(w.f, USERS.deal.externalId, method, path(deal, rest), body)),
      );
      expect(walled?.status, `${method} ${rest}`).toBe(404);
      expect(problemOf(walled!)).toEqual(problemOf(missing!));
    }
    // A look for a conflict is an approver's, and this approver is inside the wall.
    expect((await w.dossier(USERS.head, id)).opportunityId).toBe(id);
  });
});

describe('what comes next and what is offered', () => {
  it('keeps the dates, the next step and the terms a deal is logged with, and puts it in its place', async () => {
    const w = setup();
    const { id } = await w.create(USERS.deal, {
      answerBy: '2025-07-04',
      nextStep: 'Call the lender',
      strategy: 'strategy.buyout',
      offeredAmount: '12500000.00',
      offeredFee: '0.0125',
      termsFrom: 'Term sheet of 2 June',
    });
    const board = opportunityPage.parse(
      (await send(w.f, USERS.viewer.externalId, 'GET', LIST)).json,
    );
    expect(board.items.find((o) => o.id === id)).toMatchObject({
      answerBy: '2025-07-04',
      nextStep: 'Call the lender',
      due: { what: 'answer', on: '2025-07-04', state: 'due_soon', isParked: false },
    });
    const { offer, split } = await w.dossier(USERS.viewer, id);
    expect(offer).toMatchObject({ offeredFee: '0.0125', termsFrom: 'Term sheet of 2 June' });
    expect(offer.sources.map((s) => s.term).sort()).toEqual([
      'offeredAmount',
      'offeredFee',
      'strategy',
    ]);
    expect(split).toMatchObject({ amount: '12500000.00', amountFrom: 'offered' });
  });

  it('counts the days of a recorded deal from the day of the book, and of a new one from today', async () => {
    const w = setup(() => '2026-12-01T09:00:00.000Z');
    const id = IDS.opportunity.sourced;
    await w.detail(USERS.deal, id);
    const recorded = w.state.opportunities?.get(id);
    recorded!.row = { ...recorded!.row, answerBy: '2025-07-03' };
    expect(await w.advance(USERS.deal, id)).toBe('Screening');
    expect((await w.detail(USERS.viewer, id)).due).toMatchObject({
      on: '2025-07-03',
      state: 'due_soon',
    });
    const made = await w.create(USERS.deal, { answerBy: '2026-11-30' });
    expect(made.due).toMatchObject({ on: '2026-11-30', state: 'overdue' });
  });
});

describe('what became of a deal we passed on', () => {
  it('takes a line only on a passed deal, and only for a day that has come', async () => {
    const w = setup();
    const line = { knownOn: '2025-06-01', what: 'Sold at a loss', source: 'Trade press' };
    const live = await w.post(USERS.deal, path(IDS.opportunity.sourced, '/follow-ups'), line);
    expect(live.status).toBe(422);
    const at = path(IDS.opportunity.passed, '/follow-ups');
    expect(errorsOf(await w.post(USERS.deal, at, { ...line, knownOn: '2025-07-02' }))).toEqual([
      { path: 'knownOn', message: 'This day is still to come' },
    ]);
    expect((await w.post(USERS.viewer, at, line)).status).toBe(403);
    const after = dealDossier.parse((await w.post(USERS.deal, at, line)).json);
    expect(after.followUps).toEqual([
      {
        id: expect.any(String),
        ...line,
        recordedBy: { id: USERS.deal.userId, name: USERS.deal.displayName },
      },
    ]);
    // It is said wherever the deal is remembered.
    const other = await w.dossier(USERS.deal, IDS.opportunity.sourced);
    expect(other.memory.deals.find((d) => d.id === IDS.opportunity.passed)?.followUp?.what).toBe(
      'Sold at a loss',
    );
    expect(audited(w.state)).toEqual(['pass_follow_up.record']);
  });
});

describe('the look for a conflict', () => {
  it('is by an approver who does not lead the deal, needs its conditions, and holds the committee until it is cleared', async () => {
    const w = setup();
    const id = await w.atDiligence();
    const at = path(id, '/conflict-checks');
    expect((await w.post(USERS.deal, at, { result: 'none' })).status).toBe(403);
    expect((await w.post(USERS.head, at, { result: 'cleared_with_conditions' })).status).toBe(400);
    expect((await w.post(USERS.head, at, { result: 'not_cleared' })).status).toBe(400);

    const no = await w.post(USERS.head, at, {
      result: 'not_cleared',
      note: 'We sit on the board of a rival',
    });
    expect(no.status).toBe(201);
    const held = await w.post(USERS.head, path(id, '/commands'), {
      command: 'advance',
      reason: 'the committee meets today',
    });
    expect(held.status).toBe(422);
    expect(problemOf(held).detail).toMatch(/somebody other than the deal lead/);

    const yes = dealDossier.parse(
      (
        await w.post(USERS.head, at, {
          result: 'cleared_with_conditions',
          conditions: 'Our board member takes no part',
        })
      ).json,
    );
    // Both stay on record, the last one first.
    expect(yes.conflicts.checks.map((c) => c.result)).toEqual([
      'cleared_with_conditions',
      'not_cleared',
    ]);
    expect((await w.detail(USERS.viewer, id)).gates.conflict).toEqual({
      required: true,
      ok: true,
      result: 'cleared_with_conditions',
    });
    expect(await w.advance(USERS.deal, id)).toBe('IC');
  });

  it('is asked of a deal brought in at the committee too, and holds each step once it is not cleared', async () => {
    const w = setup();
    const { id, gates } = await w.create(USERS.deal, { stage: 'IC' });
    expect(gates.conflict).toEqual({ required: true, ok: false, result: null });
    const decision = { decisionDate: AS_OF, decision: 'approved', conditions: [] };
    expect((await w.post(USERS.head, path(id, '/ic-decisions'), decision)).status).toBe(201);
    const held = async (who: PreviewUser, body: object = {}): Promise<void> => {
      const res = await w.post(who, path(id, '/commands'), { command: 'advance', ...body });
      expect(res.status).toBe(422);
      expect(problemOf(res).detail).toMatch(/somebody other than the deal lead/);
    };
    const say = async (result: string): Promise<void> => {
      const body = { result, note: 'A client owns a rival' };
      expect((await w.post(USERS.head, path(id, '/conflict-checks'), body)).status).toBe(201);
    };
    await held(USERS.head);
    await say('none');
    expect(await w.advance(USERS.head, id)).toBe('Approved');
    await say('not_cleared');
    await held(USERS.ops, { closeDate: AS_OF, commitmentAmount: '1000000.00' });
  });

  it('is not by the person who leads the deal, whatever else that person may do', async () => {
    const w = setup();
    const { id } = await w.create(USERS.all);
    const own = await w.post(USERS.all, path(id, '/conflict-checks'), { result: 'none' });
    expect(own.status).toBe(422);
    expect((await w.detail(USERS.all, id)).gates.conflict.ok).toBe(false);
  });

  it('finds what we hold in the fund a deal is into, whatever the deal calls its company', async () => {
    const w = setup();
    const { id, sponsorFund } = await w.create(USERS.deal, {
      dealType: FUND,
      sponsorFundId: IDS.fund,
    });
    const held = { dealType: FUND, sponsorFundName: sponsorFund!.name };
    record(w.world, [USERS.deal], '/api/v1/investments?limit=200', {
      items: [investmentFixture(IDS.open, held), investmentFixture(IDS.realized)],
      nextCursor: null,
      asOf: AS_OF,
    });
    const { matches } = (await w.dossier(USERS.deal, id)).conflicts;
    expect(matches.map((m) => [m.entity, m.entityId, m.by])).toEqual([
      ['investment', IDS.open, 'record'],
    ]);
  });

  it('takes no answer given on a page that did not show a name on record by now', async () => {
    const w = setup();
    const companyName = 'Trial Late Holdings';
    const { id } = await w.create(USERS.deal, { companyName });
    const answer = (seen: object[]): Promise<Answer> =>
      w.post(USERS.head, path(id, '/conflict-checks'), { result: 'none', seen });
    const later = await w.create(USERS.deal, { companyName, name: 'Project Late' });
    const stale = await answer([]);
    expect(stale.status).toBe(409);
    expect(problemOf(stale).detail).toMatch(/since you opened the page/);
    expect((await w.dossier(USERS.head, id)).conflicts.checks).toEqual([]);
    expect((await answer([{ entity: 'opportunity', entityId: later.id }])).status).toBe(201);
  });

  it('tells only who reads the restricted names that they are compared by them', async () => {
    const w = setup();
    const id = IDS.opportunity.sourced;
    expect((await w.dossier(USERS.head, id)).conflicts.readsRestrictedNames).toBe(true);
    expect((await w.dossier(USERS.deal, id)).conflicts.readsRestrictedNames).toBe(false);
  });
});

describe('the votes of a committee', () => {
  const three = [USERS.head, USERS.deal, USERS.ops];
  const decision = (decided: string, decisionDate = AS_OF) => ({
    decisionDate,
    decision: decided,
    amount: '10000000.00',
    conditions: [],
  });

  it('leaves one recorded decision enough while nobody set a committee', async () => {
    const w = setup();
    const id = await w.atIc();
    const vote = await w.post(USERS.head, path(id, '/votes'), { vote: 'for', comment: 'Yes' });
    expect(vote.status).toBe(422);
    expect((await w.post(USERS.head, path(id, '/ic-decisions'), decision('approved'))).status).toBe(
      201,
    );
    expect(await w.advance(USERS.head, id)).toBe('Approved');
  });

  it('decides nothing on a tie, counts the last vote of each member, and takes none after the decision', async () => {
    const w = setup();
    const id = await w.atIc();
    const members = { memberIds: three.map((u) => u.userId) };
    expect((await w.post(USERS.head, '/api/v1/committee', members, 'PUT')).status).toBe(200);
    const vote = (who: PreviewUser, choice: string, comment = 'As discussed'): Promise<Answer> =>
      w.post(who, path(id, '/votes'), { vote: choice, comment });
    const decide = (decided: string, on?: string): Promise<Answer> =>
      w.post(USERS.head, path(id, '/ic-decisions'), decision(decided, on));

    expect((await decide('approved')).status).toBe(422);
    expect((await vote(USERS.dealWall, 'for')).status).toBe(422);
    expect((await vote(USERS.deal, 'for', '')).status).toBe(400);
    expect((await vote(USERS.deal, 'for')).status).toBe(201);
    expect((await vote(USERS.head, 'against')).status).toBe(201);
    // One for and one against: a tie decides nothing, either way.
    const tie = await w.dossier(USERS.viewer, id);
    expect(tie.votes.tally).toMatchObject({
      quorum: 2,
      members: 3,
      for: 1,
      against: 1,
      carries: null,
    });
    expect(tie.votes.tally?.waiting.map((p) => p.id)).toEqual([USERS.ops.userId]);
    for (const decided of ['approved', 'declined'])
      expect((await decide(decided)).status, decided).toBe(422);

    // A second vote is a second row, and the first no longer counts.
    const changed = dealDossier.parse((await vote(USERS.head, 'for', 'The price came down')).json);
    expect(changed.votes.votes.map((v) => [v.member.id, v.vote, v.counts])).toEqual([
      [USERS.head.userId, 'for', true],
      [USERS.head.userId, 'against', false],
      [USERS.deal.userId, 'for', true],
    ]);
    // What the votes do not carry is not recorded, by anybody.
    expect((await decide('declined')).status).toBe(422);
    expect((await decide('approved')).status).toBe(201);
    const late = await vote(USERS.ops, 'against');
    expect(late.status).toBe(409);
    expect((await w.dossier(USERS.ops, id)).votes).toMatchObject({ mayVote: false, tally: null });
    expect(await w.advance(USERS.head, id)).toBe('Approved');
  });

  it('starts the votes again after a deferral, and does not count who stands aside as there', async () => {
    const w = setup();
    const id = await w.atIc();
    await w.post(
      USERS.head,
      '/api/v1/committee',
      { memberIds: three.map((u) => u.userId), quorum: 2 },
      'PUT',
    );
    const vote = (who: PreviewUser, choice: string): Promise<Answer> =>
      w.post(who, path(id, '/votes'), { vote: choice, comment: 'As discussed' });
    await vote(USERS.deal, 'for');
    await vote(USERS.head, 'aside');
    // Two votes and one of them aside: only one member is there.
    expect((await w.post(USERS.head, path(id, '/ic-decisions'), decision('approved'))).status).toBe(
      422,
    );
    expect(
      (await w.post(USERS.head, path(id, '/ic-decisions'), decision('deferred', '2025-06-29')))
        .status,
    ).toBe(201);
    const again = await w.dossier(USERS.deal, id);
    expect(again.votes.mayVote).toBe(true);
    expect(again.votes.tally).toMatchObject({ for: 0, aside: 0 });
    expect(again.votes.votes.every((v) => !v.counts)).toBe(true);
  });

  it('is what it said last, whatever day was typed, and may be deferred and decided on one day', async () => {
    const w = setup();
    const id = await w.atIc({ offeredAmount: '20000000.00' });
    const members = { memberIds: three.map((u) => u.userId) };
    expect((await w.post(USERS.head, '/api/v1/committee', members, 'PUT')).status).toBe(200);
    const say = async (decided: string, on: string, amount: string): Promise<void> => {
      const answer = await w.post(USERS.head, path(id, '/ic-decisions'), {
        ...decision(decided, on),
        amount,
      });
      expect(answer.status, answer.text).toBe(201);
    };
    const vote2 = async (): Promise<void> => {
      for (const who of [USERS.head, USERS.deal])
        expect(
          (await w.post(who, path(id, '/votes'), { vote: 'for', comment: 'As discussed' })).status,
        ).toBe(201);
    };
    const stands = async (): Promise<unknown[]> => {
      const { gates, icDecisions } = await w.detail(USERS.head, id);
      return [
        gates.icDecision.ok,
        icDecisions[0]?.amount,
        (await w.dossier(USERS.deal, id)).split.amount,
      ];
    };
    await vote2();
    await say('approved', '2025-06-30', '8000000.00');
    await say('approved', '2025-06-28', '3000000.00');
    expect(await stands()).toEqual([true, '3000000.00', '3000000.00']);
    await say('deferred', '2025-06-27', '1.00');
    expect(await stands()).toEqual([false, '1.00', '20000000.00']);
    await vote2();
    await say('approved', '2025-06-27', '4000000.00');
    expect(await stands()).toEqual([true, '4000000.00', '4000000.00']);
    expect(await w.advance(USERS.head, id)).toBe('Approved');
  });
});

describe('the shares between our vehicles', () => {
  const lines = (a: string, b: string, asked?: [string, string]) => [
    { vehicleId: IDS.vehicle, amount: a, ...(asked === undefined ? {} : { asked: asked[0] }) },
    { vehicleId: IDS.vehicle2, amount: b, ...(asked === undefined ? {} : { asked: asked[1] }) },
  ];
  const received = (d: OpportunityDetail): (string | null)[][] =>
    d.allocations.map((a) => [a.vehicle.name, a.requested, a.received]);

  it('puts what the policy gives in force at once, to the cent, and keeps later lines to it', async () => {
    const w = setup();
    const { id } = await w.create(USERS.deal, { offeredAmount: '1000000.01' });
    const at = path(id, '/splits');
    const missing = await w.post(USERS.deal, at, {
      amount: '1000000.01',
      lines: lines('500000.00', '500000.01'),
    });
    expect(errorsOf(missing)).toEqual([
      {
        path: 'lines.0.asked',
        message: 'Say what was asked for: it has no line on the deal yet',
      },
    ]);
    const short = await w.post(USERS.deal, at, {
      amount: '1000000.01',
      lines: lines('500000.00', '500000.00', ['600000.00', '600000.00']),
    });
    expect(short.status).toBe(400);

    // Both asked for as much: half each, rounded down, and the rest to the first.
    const used = await w.post(USERS.deal, at, {
      amount: '1000000.01',
      lines: lines('500000.01', '500000.00', ['600000.00', '600000.00']),
    });
    expect(used.status, used.text).toBe(201);
    const { split } = dealDossier.parse(used.json);
    expect(split.versions[0]).toMatchObject({
      state: 'Approved',
      followsPolicy: true,
      reason: null,
    });
    expect(received(await w.detail(USERS.deal, id))).toEqual([
      ['Test Vehicle I', '600000.00', '500000.01'],
      ['Test Vehicle II', '600000.00', '500000.00'],
    ]);

    // The lines typed by hand cannot leave the split in force.
    const off = await w.post(
      USERS.deal,
      path(id, '/allocations'),
      {
        allocations: [
          { vehicleId: IDS.vehicle, requested: '600000.00', received: '500000.02' },
          { vehicleId: IDS.vehicle2, requested: '600000.00', received: '500000.00' },
        ],
      },
      'PUT',
    );
    expect(off.status).toBe(422);
    expect(problemOf(off).detail).toMatch(/the split in force gives Test Vehicle I/);
  });

  it('needs a reason and a second person for any other split, and writes nothing until it is approved', async () => {
    const w = setup();
    const { id } = await w.create(USERS.deal, { offeredAmount: '1000000.00' });
    const at = path(id, '/splits');
    const body = {
      amount: '1000000.00',
      lines: lines('700000.00', '300000.00', ['600000.00', '600000.00']),
    };
    expect((await w.post(USERS.deal, at, body)).status).toBe(422);
    const reason = 'The second vehicle is nearly invested';
    const sent = dealDossier.parse((await w.post(USERS.deal, at, { ...body, reason })).json);
    const [version] = sent.split.versions;
    expect(version).toMatchObject({ state: 'Sent', followsPolicy: false, reason });
    expect((await w.detail(USERS.deal, id)).allocations).toEqual([]);
    // One waits at a time, and no other is put in force beside it.
    const half = { ...body, lines: lines('500000.00', '500000.00', ['600000.00', '600000.00']) };
    for (const next of [{ ...body, reason }, half])
      expect((await w.post(USERS.deal, at, next)).status).toBe(409);

    const answer = (who: PreviewUser, command: object): Promise<Answer> =>
      w.post(who, `${at}/${version!.id}/commands`, command);
    expect((await answer(USERS.deal, { command: 'approve' })).status).toBe(403);
    expect((await answer(USERS.head, { command: 'withdraw' })).status).toBe(403);
    expect((await answer(USERS.head, { command: 'return' })).status).toBe(400);
    const approved = await answer(USERS.head, { command: 'approve', note: 'Agreed' });
    expect(approved.status, approved.text).toBe(200);
    expect(received(await w.detail(USERS.deal, id))).toEqual([
      ['Test Vehicle I', '600000.00', '700000.00'],
      ['Test Vehicle II', '600000.00', '300000.00'],
    ]);
    // An answered split is answered: no second answer.
    expect((await answer(USERS.head, { command: 'return', note: 'No' })).status).toBe(409);
    expect(audited(w.state)).toEqual(['opportunity.create', 'split.send', 'split.approve']);
  });

  it('goes by what each vehicle asked for as its line on the deal says it', async () => {
    const w = setup();
    const { id } = await w.create(USERS.deal, { offeredAmount: '10000000.00' });
    const ask = async (a: string, b: string): Promise<void> => {
      const allocations = [
        { vehicleId: IDS.vehicle, requested: a },
        { vehicleId: IDS.vehicle2, requested: b },
      ];
      expect(
        (await w.post(USERS.deal, path(id, '/allocations'), { allocations }, 'PUT')).status,
      ).toBe(200);
    };
    await ask('8000000.00', '2000000.00');
    const at = path(id, '/splits');
    const turned = await w.post(USERS.deal, at, {
      amount: '10000000.00',
      lines: lines('2000000.00', '8000000.00', ['2000000.00', '8000000.00']),
    });
    expect(errorsOf(turned)).toEqual([
      {
        path: 'lines.0.asked',
        message: 'Its line on the deal says 8000000.00: change that line first',
      },
    ]);
    const sent = dealDossier.parse(
      (
        await w.post(USERS.deal, at, {
          amount: '10000000.00',
          lines: lines('5000000.00', '5000000.00'),
          reason: 'Half each, as they agreed',
        })
      ).json,
    );
    await ask('8000000.00', '3000000.00');
    const answered = await w.post(USERS.head, `${at}/${sent.split.versions[0]!.id}/commands`, {
      command: 'approve',
    });
    expect(answered.status, answered.text).toBe(200);
    expect(received(await w.detail(USERS.deal, id))).toEqual([
      ['Test Vehicle I', '8000000.00', '5000000.00'],
      ['Test Vehicle II', '3000000.00', '5000000.00'],
    ]);
  });

  it('lets no approver approve a split of their own', async () => {
    const w = setup();
    const { id } = await w.create(USERS.all, { offeredAmount: '1000000.00' });
    const sent = dealDossier.parse(
      (
        await w.post(USERS.all, path(id, '/splits'), {
          amount: '1000000.00',
          lines: lines('700000.00', '300000.00', ['600000.00', '600000.00']),
          reason: 'More for the first',
        })
      ).json,
    );
    const at = path(id, `/splits/${sent.split.versions[0]!.id}/commands`);
    expect((await w.post(USERS.all, at, { command: 'approve' })).status).toBe(422);
    expect((await w.post(USERS.all, at, { command: 'withdraw' })).status).toBe(200);
    expect((await w.detail(USERS.all, id)).allocations).toEqual([]);
  });
});

describe('that a background check was made', () => {
  it('holds the committee through one task that closes by the check alone, recorded by a second person', async () => {
    const w = setup();
    const id = await w.atDiligence();
    await w.post(USERS.head, path(id, '/conflict-checks'), { result: 'none' });
    const at = path(id, '/background-checks');
    expect((await w.post(USERS.ops, at, { subject: 'sponsor' })).status).toBe(403);
    expect(
      errorsOf(await w.post(USERS.deal, at, { subject: 'contact', contactId: IDS.client })),
    ).toEqual([{ path: 'contactId', message: 'Not a contact of the sponsor of this deal' }]);
    const asked = dealDossier.parse(
      (await w.post(USERS.deal, at, { subject: 'contact', contactId: CONTACT })).json,
    );
    const check = asked.background!.checks[0]!;
    expect(check).toMatchObject({ name: 'Robin Example', state: 'Open', outcome: null });
    expect((await w.post(USERS.deal, at, { subject: 'contact', contactId: CONTACT })).status).toBe(
      409,
    );

    const held = await w.post(USERS.deal, path(id, '/commands'), { command: 'advance' });
    expect(problemOf(held).detail).toMatch(/required diligence tasks are open/);
    const task = (await w.detail(USERS.deal, id)).diligenceTasks.find((t) => t.isBackgroundCheck)!;
    // The title names no person: whoever reads the deal reads its tasks.
    expect(task.title).toBe('Background check: sponsor contact');
    const byHand = await w.post(USERS.deal, path(id, `/diligence-tasks/${task.id}/commands`), {
      command: 'complete',
    });
    expect(byHand.status).toBe(422);

    const commands = `${at}/${check.id}/commands`;
    const outcome = (word: string, madeOn = '2025-06-12') => ({
      command: 'record',
      madeBy: 'Example Checks Ltd',
      madeOn,
      outcome: word,
    });
    expect((await w.post(USERS.deal, commands, outcome('clear'))).status).toBe(422);
    expect((await w.post(USERS.head, commands, outcome('clear', '2025-07-02'))).status).toBe(400);
    expect((await w.post(USERS.head, commands, outcome('clear'))).status).toBe(200);
    expect(await w.advance(USERS.deal, id)).toBe('IC');
  });

  it('leaves the task open for "not accepted", so only an approver with a reason goes on', async () => {
    const w = setup();
    const id = await w.atDiligence();
    await w.post(USERS.head, path(id, '/conflict-checks'), { result: 'none' });
    const { background } = dealDossier.parse(
      (await w.post(USERS.deal, path(id, '/background-checks'), { subject: 'sponsor' })).json,
    );
    await w.post(USERS.head, path(id, `/background-checks/${background!.checks[0]!.id}/commands`), {
      command: 'record',
      madeBy: 'Example Checks Ltd',
      madeOn: '2025-06-12',
      outcome: 'not_accepted',
    });
    const advance = (who: PreviewUser, extra: object = {}): Promise<Answer> =>
      w.post(who, path(id, '/commands'), { command: 'advance', ...extra });
    expect((await advance(USERS.deal, { reason: 'we know them well' })).status).toBe(422);
    expect((await advance(USERS.head)).status).toBe(422);
    expect((await advance(USERS.head, { reason: 'we know them well' })).status).toBe(200);
  });

  it('is asked on the company of a deal too, and a deal into a fund has none', async () => {
    const w = setup();
    const { id } = await w.create(USERS.deal, { companyName: 'Trial Checked Works' });
    const kinds = async (deal: string): Promise<string[]> =>
      (await w.dossier(USERS.deal, deal)).background!.subjects.map((s) => s.kind);
    expect(await kinds(id)).toContain('company');
    const ask = (deal: string): Promise<Answer> =>
      w.post(USERS.deal, path(deal, '/background-checks'), { subject: 'company' });
    const asked = dealDossier.parse((await ask(id)).json);
    expect(asked.background!.checks[0]).toMatchObject({
      subject: 'company',
      name: 'Trial Checked Works',
      state: 'Open',
    });
    expect(await kinds(id)).not.toContain('company');
    expect((await ask(id)).status).toBe(409);

    const fund = await w.create(USERS.deal, {
      dealType: FUND,
      companyName: 'Example Growth Partners IV',
    });
    expect(await kinds(fund.id)).not.toContain('company');
    expect(problemOf(await ask(fund.id)).detail).toMatch(/a fund has no company to check/);
  });

  it('is not shown to a reader it is not for, though its task is', async () => {
    const w = setup();
    const id = IDS.opportunity.sourced;
    await w.post(USERS.deal, path(id, '/background-checks'), { subject: 'sponsor' });
    for (const who of [USERS.viewer, USERS.ops])
      expect((await w.dossier(who, id)).background, who.externalId).toBeNull();
    expect((await w.dossier(USERS.head, id)).background?.checks).toHaveLength(1);
  });
});

describe('the papers of a deal', () => {
  it('keeps the words of a part, and refuses the ones begun on an older version', async () => {
    const w = setup();
    const id = IDS.opportunity.ic;
    const at = path(id, '/paper-parts/recommendation');
    const write = (who: PreviewUser, words: string, basedOn: number | null): Promise<Answer> =>
      w.post(who, at, { words, basedOn }, 'PUT');
    expect((await write(USERS.viewer, 'x', null)).status).toBe(403);
    expect((await write(USERS.deal, 'Invest', null)).status).toBe(200);
    const stale = await write(USERS.head, 'Do not invest', null);
    expect(stale.status).toBe(409);
    expect((await write(USERS.head, 'Invest less', 1)).status).toBe(200);
    const part = (await w.dossier(USERS.viewer, id)).papers.parts.find(
      (p) => p.part === 'recommendation',
    );
    expect(part).toMatchObject({
      words: 'Invest less',
      rowVersion: 2,
      writtenBy: { id: USERS.head.userId },
    });
    // The same words again change nothing, and nothing is said of it.
    const before = audited(w.state).length;
    expect((await write(USERS.deal, 'Invest less', 2)).status).toBe(200);
    expect(audited(w.state)).toHaveLength(before);
    expect(
      (
        await w.post(
          USERS.deal,
          path(id, '/paper-parts/nowhere'),
          { words: 'x', basedOn: null },
          'PUT',
        )
      ).status,
    ).toBe(404);
  });

  it('says plainly that the files themselves are made by the API', async () => {
    const w = setup();
    const id = IDS.opportunity.ic;
    for (const [method, rest, body] of [
      ['GET', '/papers/draft?kind=committee', undefined],
      ['POST', '/papers', { kind: 'committee' }],
    ] as const) {
      const answer = await send(w.f, USERS.deal.externalId, method, path(id, rest), body);
      expect(answer.status, rest).toBe(501);
      expect(problemOf(answer).detail).toMatch(/this preview has none to give/);
    }
    expect(window.__pbPreviewMisses).toEqual([]);
  });
});

describe('the funds before a fund', () => {
  it('stand beside a deal into a fund and beside no other, the one before it named', async () => {
    const w = setup();
    const deal = await w.create(USERS.deal, { companyName: 'Kelpwood Fund IV', dealType: FUND });
    const { earlierFunds } = await w.dossier(USERS.viewer, deal.id);
    expect(earlierFunds?.previousBy).toBe('vintage');
    expect(earlierFunds?.funds.map((f) => [f.name, f.isPrevious])).toEqual([
      ['Kelpwood Fund III', true],
      ['Kelpwood Fund I', false],
    ]);
    expect((await w.dossier(USERS.viewer, IDS.opportunity.sourced)).earlierFunds).toBeNull();
  });
});
