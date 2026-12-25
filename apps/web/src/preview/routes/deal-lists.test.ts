import { beforeEach, describe, expect, it } from 'vitest';
import {
  closingMonth,
  comingBackList,
  committee,
  dealDossier,
  decisionList,
  offerLog,
  opportunityDetail,
  peopleList,
  problemDetails,
} from '@pb/contracts';
import type { ComingBackList } from '@pb/contracts';
import { clientListFixture } from '../../test/fixtures-pipeline.js';
import { sponsorDetailFixture } from '../../test/fixtures-vehicles-sponsors.js';
import type { PreviewFixtures, PreviewUser } from '../fixtures.js';
import { getKey } from '../keys.js';
import { createPreviewFetch } from '../shim.js';
import { createPreviewState } from '../state.js';
import { AS_OF, buildWorld, IDS, problemOf, send, testBook, USERS } from '../test-fixtures.js';
import type { Answer } from '../test-fixtures.js';

/**
 * What is learned from all the deals together, in the demo (docs/04 M5 and M8): the log of
 * offers, every decision, the funds that come back, the committee and the closings of a month.
 * Each holds only the deals its reader may see, as they stand in the session.
 */

const never: typeof fetch = () => Promise.reject(new Error('no network in the preview'));
const FUND = 'deal_type.primary_fund';

/** What the recorded book says of the one fund whose manager is known to come back. */
const SAID = {
  nextRaiseOn: '2026-03-01',
  investedShare: '0.72000000',
  investedAsOf: '2025-03-31',
  decidedBy: 'Sample Head',
  wantedToSee: 'Two exits from this fund',
};

let ids = 0;
const env = {
  newId: (): string => `77000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`,
  now: (): string => '2025-07-01T09:00:00.000Z',
};

/** Records one more answer for each of these people, as the build of the demo does. */
function record(world: PreviewFixtures, who: readonly PreviewUser[], at: string, body: unknown) {
  const key = `extra-${at}-${who.length}`;
  world.bodies[key] = JSON.stringify(body);
  for (const u of who)
    world.responses[getKey(u.externalId, at)] = {
      status: 200,
      contentType: 'application/json',
      body: key,
    };
}

function setup() {
  const world = buildWorld().fixtures;
  const everyone = Object.values(USERS);
  const sponsor = sponsorDetailFixture({ id: IDS.sponsor, name: 'Test Sponsor', asOf: AS_OF });
  record(world, everyone, `/api/v1/sponsors/${IDS.sponsor}`, sponsor);
  // Two clients stand behind the first vehicle; the desk is told the name of neither.
  const clients = clientListFixture();
  const behind = {
    ...clients,
    items: clients.items.map((c) => ({
      ...c,
      vehicles: c.vehicles.map((v) => ({ ...v, vehicleId: IDS.vehicle })),
    })),
  };
  record(world, everyone, '/api/v1/clients', { ...behind, items: [] });
  record(world, [USERS.head, USERS.all], '/api/v1/clients', behind);
  // The manager of the second fund comes back in the spring, and somebody wrote it down.
  record(world, everyone, '/api/v1/deals/coming-back', {
    asOf: AS_OF,
    soonMonths: 12,
    items: sponsor.funds.slice(1, 2).map(({ id, name, vintage, ourCommitment, currency }) => ({
      ...SAID,
      fund: { id, name },
      vintage,
      sponsor: { id: IDS.sponsor, name: 'Test Sponsor' },
      ourCommitments: ourCommitment === null ? [] : [{ currency, amount: ourCommitment }],
      when: 'soon',
      lastDecision: null,
      nextDeal: null,
    })),
  });
  const state = createPreviewState();
  // The book behind the demo holds the funds the sponsor's page was recorded with.
  const book = testBook();
  book.sponsorFunds = [
    ...book.sponsorFunds,
    ...sponsor.funds.map(({ id, name, strategy }) => ({
      id,
      sponsorId: IDS.sponsor,
      name,
      canonicalName: name.toLowerCase(),
      aliases: [],
      strategy,
    })),
  ];
  const f = createPreviewFetch(world, never, { env, state, book });
  const ask = (who: PreviewUser, at: string): Promise<Answer> => send(f, who.externalId, 'GET', at);
  const get = async (who: PreviewUser, at: string): Promise<unknown> => {
    const answer = await ask(who, at);
    expect(answer.status, answer.text).toBe(200);
    return answer.json;
  };
  const post = (who: PreviewUser, at: string, body: object, method = 'POST'): Promise<Answer> =>
    send(f, who.externalId, method, at, body);
  return { state, ask, get, post };
}

const errorsOf = (answer: Answer): unknown => problemDetails.parse(answer.json).errors;

beforeEach(() => {
  window.__pbPreviewMisses = [];
});

describe('the log of what was offered', () => {
  const LOG = '/api/v1/deals/offers';

  it('holds every deal its reader may see with its answer, and never names a walled one', async () => {
    const w = setup();
    const outside = offerLog.parse(await w.get(USERS.deal, LOG));
    const inside = offerLog.parse(await w.get(USERS.dealWall, LOG));
    expect(outside.items.map((i) => i.opportunityId)).not.toContain(IDS.opportunity.walled);
    expect(JSON.stringify(outside)).not.toContain(IDS.opportunity.walled);
    expect(inside.items.map((i) => i.opportunityId)).toContain(IDS.opportunity.walled);
    // Not even the counts tell that one is missing: they are the counts of what is shown.
    expect(outside.total.offers).toBe(outside.items.length);
    expect(inside.total.offers).toBe(outside.total.offers + 1);
    expect(outside.sponsors.map((s) => [s.sponsor.name, s.summary.offers])).toEqual([
      ['Test Sponsor', outside.total.offers],
    ]);
    const passed = outside.items.find((i) => i.opportunityId === IDS.opportunity.passed);
    expect(passed).toMatchObject({
      answer: 'passed',
      answeredOn: '2025-05-01',
      days: 89,
      passReasonCode: 'pass_reason.sector',
    });
    expect(outside.total.passed).toBe(1);
  });

  it('names a client only to a reader who may read it, and says to the rest that others took part', async () => {
    const w = setup();
    const taken = async (who: PreviewUser) =>
      offerLog
        .parse(await w.get(who, LOG))
        .items.find((i) => i.opportunityId === IDS.opportunity.closed);
    const known = await taken(USERS.head);
    expect(known?.clients.map((c) => c.name)).toEqual(['Alpha Pension Trust', 'Beta Endowment']);
    expect(known?.hasOtherClients).toBe(false);
    const desk = await taken(USERS.viewer);
    expect(desk).toMatchObject({ answer: 'taken', clients: [], hasOtherClients: true });
  });

  it('reads the offers of some days alone', async () => {
    const w = setup();
    const some = offerLog.parse(await w.get(USERS.viewer, `${LOG}?from=2025-02-01&to=2025-02-28`));
    expect(some.items.map((i) => i.opportunityId)).toEqual([IDS.opportunity.passed]);
    const none = offerLog.parse(await w.get(USERS.viewer, `${LOG}?sponsorId=${IDS.client}`));
    expect(none).toMatchObject({ items: [], total: { offers: 0, medianDays: null } });
  });
});

describe('every decision on one page', () => {
  const PAGE = '/api/v1/deals/decisions';

  it('holds the committee decisions and the passes with their reasons, the newest first', async () => {
    const w = setup();
    const page = decisionList.parse(await w.get(USERS.viewer, PAGE));
    expect(page.total).toBe(page.items.length);
    const dates = page.items.map((d) => d.decidedOn ?? '');
    expect(dates).toEqual([...dates].sort().reverse());
    const pass = page.items.filter((d) => d.opportunityId === IDS.opportunity.passed);
    expect(pass).toEqual([
      expect.objectContaining({
        decision: 'passed',
        passReasonCode: 'pass_reason.sector',
        note: 'Outside the sector focus',
      }),
    ]);
    // One that was passed and came back keeps both: the pass, and what the committee said before.
    expect(
      page.items
        .filter((d) => d.opportunityId === IDS.opportunity.reopened)
        .map((d) => d.decision)
        .sort(),
    ).toEqual(['approved', 'passed']);
    // Each has an address of its own.
    expect(new Set(page.items.map((d) => d.id)).size).toBe(page.items.length);
  });

  it('finds by words and by what was decided, and adds what is decided in the session', async () => {
    const w = setup();
    const at = `/api/v1/opportunities/${IDS.opportunity.sourced}/commands`;
    const passed = await w.post(USERS.deal, at, {
      command: 'pass',
      passReasonCode: 'pass_reason.valuation',
      note: 'Too dear at nine times',
    });
    expect(passed.status, passed.text).toBe(200);
    const found = decisionList.parse(await w.get(USERS.viewer, `${PAGE}?decision=passed&q=dear`));
    expect(found.items.map((d) => [d.opportunityId, d.decidedOn, d.by?.name])).toEqual([
      [IDS.opportunity.sourced, '2025-07-01', USERS.deal.displayName],
    ]);
    expect(found.found).toBe(1);
    expect(found.total).toBeGreaterThan(1);
  });

  it('is read a part at a time as the API reads it, and refuses a cursor of another search', async () => {
    const w = setup();
    const whole = decisionList.parse(await w.get(USERS.viewer, `${PAGE}?limit=200`));
    expect(whole.nextCursor).toBeNull();
    const read: string[] = [];
    let cursor: string | null = null;
    do {
      const next: string = cursor === null ? '' : `&cursor=${encodeURIComponent(cursor)}`;
      const part = decisionList.parse(await w.get(USERS.viewer, `${PAGE}?limit=3${next}`));
      read.push(...part.items.map(({ id }) => id));
      cursor = part.nextCursor;
    } while (cursor !== null);
    expect(read).toEqual(whole.items.map(({ id }) => id));

    const approved = decisionList.parse(
      await w.get(USERS.viewer, `${PAGE}?decision=approved&limit=1`),
    );
    for (const bad of [approved.nextCursor ?? '', 'no-cursor-at-all']) {
      const asked = `${PAGE}?decision=passed&cursor=${encodeURIComponent(bad)}`;
      expect((await w.ask(USERS.viewer, asked)).status, bad).toBe(400);
    }
  });

  it('counts the votes behind a decision of the committee', async () => {
    const w = setup();
    const id = IDS.opportunity.ic;
    const members = [USERS.head, USERS.deal];
    await w.post(
      USERS.head,
      '/api/v1/committee',
      { memberIds: members.map((m) => m.userId) },
      'PUT',
    );
    for (const who of members)
      expect(
        (await w.post(who, `/api/v1/opportunities/${id}/votes`, { vote: 'for', comment: 'Yes' }))
          .status,
      ).toBe(201);
    const decided = await w.post(USERS.head, `/api/v1/opportunities/${id}/ic-decisions`, {
      decisionDate: AS_OF,
      decision: 'approved',
      amount: '1000000.00',
      conditions: [],
    });
    expect(decided.status, decided.text).toBe(201);
    const [last] = opportunityDetail.parse(decided.json).icDecisions;
    const page = decisionList.parse(await w.get(USERS.viewer, PAGE));
    expect(page.items.find((d) => d.id === last?.id)?.votes).toEqual({
      for: 2,
      against: 0,
      abstain: 0,
      aside: 0,
    });
  });
});

describe('the funds that come back', () => {
  it('are the funds we are in, each with what is said of it and the deal into its next one', async () => {
    const w = setup();
    const list = comingBackList.parse(await w.get(USERS.viewer, '/api/v1/deals/coming-back'));
    expect(list.items.map((i) => [i.fund.name, i.when, i.nextDeal])).toEqual([
      ['Kelpwood Fund III', 'soon', null],
      ['Kelpwood Fund I', 'unknown', null],
    ]);
    expect(list.items[0]).toMatchObject(SAID);
    expect(list.items[1]?.investedShare).toBeNull();
    const next = await w.post(USERS.deal, '/api/v1/opportunities', {
      name: 'Kelpwood Fund IV',
      companyName: 'Kelpwood Fund IV',
      sponsorId: IDS.sponsor,
      dealType: FUND,
      receivedDate: AS_OF,
      previousFundId: list.items[0]?.fund.id,
    });
    expect(next.status, next.text).toBe(201);
    const { id } = opportunityDetail.parse(next.json);
    const after = comingBackList.parse(await w.get(USERS.viewer, '/api/v1/deals/coming-back'));
    expect(after.items.find((i) => i.fund.name === 'Kelpwood Fund III')?.nextDeal).toEqual({
      id,
      name: 'Kelpwood Fund IV',
    });
    const { earlierFunds } = dealDossier.parse(
      await w.get(USERS.viewer, `/api/v1/opportunities/${id}/dossier`),
    );
    expect(earlierFunds?.previousBy).toBe('stated');
    expect(earlierFunds?.funds.find((fund) => fund.isPrevious)).toMatchObject(SAID);
  });

  it('name who gave the last answer: who passed the fund, not who wrote down what the committee had said', async () => {
    const w = setup();
    const rows = async (): Promise<ComingBackList['items']> =>
      comingBackList.parse(await w.get(USERS.viewer, '/api/v1/deals/coming-back')).items;
    const { fund, sponsor } = (await rows())[0]!;
    const made = await w.post(USERS.deal, '/api/v1/opportunities', {
      name: 'Kelpwood Fund III, second closing',
      companyName: fund.name,
      sponsorId: sponsor.id,
      sponsorFundId: fund.id,
      dealType: FUND,
      receivedDate: AS_OF,
      stage: 'IC',
    });
    expect(made.status, made.text).toBe(201);
    const at = `/api/v1/opportunities/${opportunityDetail.parse(made.json).id}`;
    const said = { decisionDate: AS_OF, decision: 'declined', conditions: [] };
    expect((await w.post(USERS.head, `${at}/ic-decisions`, said)).status).toBe(201);
    const pass = { command: 'pass', passReasonCode: 'pass_reason.valuation' };
    expect((await w.post(USERS.deal, `${at}/commands`, pass)).status).toBe(200);
    expect((await rows()).find((i) => i.fund.id === fund.id)?.lastDecision).toMatchObject({
      answer: 'passed',
      recordedBy: { id: USERS.deal.userId },
    });
  });
});

describe('who votes', () => {
  it('is nobody until an approver says so, once each and never more than are needed', async () => {
    const w = setup();
    expect(committee.parse(await w.get(USERS.viewer, '/api/v1/committee')).members).toEqual([]);
    const people = peopleList.parse(await w.get(USERS.viewer, '/api/v1/people'));
    expect(people.items.map((p) => p.id)).toContain(USERS.head.userId);

    const put = (who: PreviewUser, body: object): Promise<Answer> =>
      w.post(who, '/api/v1/committee', body, 'PUT');
    const { userId } = USERS.head;
    expect((await put(USERS.deal, { memberIds: [userId] })).status).toBe(403);
    expect(errorsOf(await put(USERS.head, { memberIds: [userId, userId] }))).toEqual([
      { path: 'memberIds', message: 'A member may be named once' },
    ]);
    expect(errorsOf(await put(USERS.head, { memberIds: [userId, IDS.client] }))).toEqual([
      { path: 'memberIds.1', message: 'Not a person who works here now' },
    ]);
    expect(errorsOf(await put(USERS.head, { memberIds: [userId], quorum: 2 }))).toEqual([
      { path: 'quorum', message: 'The quorum is more than the members' },
    ]);
    const three = [USERS.head, USERS.deal, USERS.ops].map((u) => u.userId);
    expect(committee.parse((await put(USERS.head, { memberIds: three })).json)).toMatchObject({
      quorum: 2,
      setBy: { id: userId },
    });
    // Nobody again: one recorded decision is enough once more.
    expect(committee.parse((await put(USERS.head, { memberIds: [] })).json)).toMatchObject({
      members: [],
      quorum: 0,
    });
    expect(w.state.audit.map((e) => e.action)).toEqual(['committee.set', 'committee.set']);
  });
});

describe('the closings of a month', () => {
  const MONTH = '/api/v1/closings?month=2023-01';

  it('are confirmed one by one, each as it stood when the list was read', async () => {
    const w = setup();
    const page = closingMonth.parse(await w.get(USERS.viewer, MONTH));
    const row = page.items.find((c) => c.closingId === IDS.closing.confirmed);
    expect(row).toMatchObject({
      state: 'OpsConfirmed',
      vehicles: ['Test Vehicle I'],
      confirmed: null,
    });
    const at = `/api/v1/closings/${IDS.closing.confirmed}/confirmations`;
    const seen = { closeDate: row!.closeDate, commitmentAmount: row!.commitmentAmount };
    expect((await w.post(USERS.deal, at, seen)).status).toBe(403);
    const other = await w.post(USERS.ops, at, { ...seen, commitmentAmount: '1000.01' });
    expect(other.status).toBe(409);
    expect(problemOf(other).detail).toMatch(/changed since you opened the list/);
    const done = await w.post(USERS.ops, at, seen);
    expect(done.status, done.text).toBe(201);
    expect(
      closingMonth.parse(done.json).items.find((c) => c.closingId === IDS.closing.confirmed)
        ?.confirmed,
    ).toMatchObject({ by: { id: USERS.ops.userId }, isCurrent: true });
  });

  it('take no confirmation before operations confirmed the closing itself', async () => {
    const w = setup();
    const page = closingMonth.parse(await w.get(USERS.ops, '/api/v1/closings?month=2025-07'));
    const row = page.items.find((c) => c.closingId === IDS.closing.open)!;
    const early = await w.post(USERS.ops, `/api/v1/closings/${row.closingId}/confirmations`, {
      closeDate: row.closeDate,
      commitmentAmount: row.commitmentAmount,
    });
    expect(early.status).toBe(422);
    expect(problemOf(early).detail).toMatch(/operations confirm the closing itself first/);
    expect(window.__pbPreviewMisses).toEqual([]);
  });
});
