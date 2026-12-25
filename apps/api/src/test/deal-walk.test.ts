import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays } from '@pb/calc';
import {
  closingDetail,
  closingMonth,
  dealDossier,
  opportunityDetail,
  problemDetails,
} from '@pb/contracts';
import type { DealDossier, OpportunityDetail } from '@pb/contracts';
import { proposeSplit } from '@pb/workflows';
import type { Response } from 'supertest';
import { fmtDate } from '../common/dates.js';
import { dealKit, wordsOf } from './deal-kit.js';
import type { DealKit } from './deal-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * One made-up deal from Sourced to Closed with every condition of docs/18 sections 4 and 12 on it
 * (decision 0041 D33): a committee that votes, a tie, a deferral, a pass and a way back, a look for
 * a conflict in each round, a background check, conditions, 10,000,000.01 between three vehicles,
 * the papers, the closing and its month. Each test goes on where the one before it stopped. At
 * every stage each step that belongs to another one or to somebody else is tried first: it is
 * refused, and the deal and all that stands beside it read as before.
 */

const TEAM = ['deal.one', 'deal.two'];
const OPS = ['ops.one'];
const APPROVER = ['head.one'];
const MEMBERS = ['head.one', 'deal.two', 'ir.one'];
const EVERYBODY = [...TEAM, ...OPS, ...APPROVER, 'ir.one', 'viewer.one', 'admin.one', 'audit.one'];
const AMOUNT = '10000000.01';
/** What the policy gives three vehicles that asked for 4,000,000.00 each. */
const SHARES = ['3334000.00', '3333000.01', '3333000.00'];

/** Who may take each step now; a step that is not named here is nobody's. */
type May = Partial<Record<string, readonly string[]>>;
/** What may be done to a deal under way, at whatever stage it stands. */
const LIVE: May = {
  'say there is no conflict': APPROVER,
  'ask for a background check': [...TEAM, ...APPROVER],
  'send the paper': [...TEAM, ...APPROVER],
  'share it out': [...TEAM, ...OPS],
  'write the lines': [...TEAM, ...OPS],
};
/** An advance, plain, with a reason and with what a closing needs: the same step. */
const mayAdvance = (who: readonly string[]): May => ({
  advance: who,
  'advance over a reason': who,
  'open the closing': who,
});

describe('one deal, from the day it comes in to the day it closes', () => {
  let h: Harness;
  let kit: DealKit;
  let id: string;
  let vehicles: { id: string; name: string }[];

  const day = (n: number): string => addDays(h.dataset.asOf, n);
  const user = (who: string) => h.dataset.users.find((u) => u.externalId === who)!;
  const at = (rest = ''): string => `/api/v1/opportunities/${id}${rest}`;
  const post = (who: string, rest: string, body: object): Promise<Response> =>
    kit.send(who, 'post', at(rest), body);
  const ok = (res: Response): Response => {
    expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    return res;
  };
  const refused = (res: Response, status: number, words: RegExp): void => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    const { detail, errors } = problemDetails.parse(res.body);
    expect(errors?.map((e) => e.message).join('\n') ?? detail).toMatch(words);
  };
  const detail = (): Promise<OpportunityDetail> => kit.detail('head.one', id);
  const dossierOf = (res: Response): DealDossier => dealDossier.parse(ok(res).body);
  const dossier = async (who = 'head.one'): Promise<DealDossier> =>
    dossierOf(await kit.send(who, 'get', at('/dossier')));

  const command = (who: string, name: string, extra: object = {}): Promise<Response> =>
    post(who, '/commands', { command: name, ...extra });
  const moves = async (who: string, to: string, extra: object = {}): Promise<OpportunityDetail> => {
    const after = opportunityDetail.parse(ok(await command(who, 'advance', extra)).body);
    expect(after.stage).toBe(to);
    return after;
  };
  const vote = (who: string, choice: string, comment = 'As said in the meeting') =>
    post(who, '/votes', { vote: choice, comment });
  const decide = (who: string, decision: string, over: object = {}): Promise<Response> =>
    post(who, '/ic-decisions', { decisionDate: day(0), decision, conditions: [], ...over });
  const share = (who: string, amounts: readonly string[], reason?: string): Promise<Response> =>
    post(who, '/splits', {
      amount: AMOUNT,
      lines: vehicles.map((v, i) => ({ vehicleId: v.id, asked: '4000000.00', amount: amounts[i] })),
      ...(reason === undefined ? {} : { reason }),
    });
  const lines = (who: string, received: readonly (string | undefined)[]): Promise<Response> =>
    kit.send(who, 'put', at('/allocations'), {
      allocations: vehicles.map((v, i) => ({
        vehicleId: v.id,
        requested: '4000000.00',
        ...(received[i] === undefined ? {} : { received: received[i] }),
      })),
    });
  const closingStep = (who: string, deal: OpportunityDetail, rest: string, body: object) =>
    deal.closing === null
      ? null
      : kit.send(who, 'post', `/api/v1/closings/${deal.closing.id}${rest}`, body);

  /** Every step there is, asked for as somebody would who may take it. */
  const STEPS: Record<string, (who: string, deal: OpportunityDetail) => Promise<Response> | null> =
    {
      advance: (who) => command(who, 'advance'),
      'advance over a reason': (who) => command(who, 'advance', { reason: 'They cannot wait' }),
      'open the closing': (who) =>
        command(who, 'advance', { closeDate: day(0), commitmentAmount: AMOUNT }),
      reopen: (who) => command(who, 'reopen', { reason: 'They came back' }),
      vote: (who) => vote(who, 'for'),
      approve: (who) => decide(who, 'approved', { amount: AMOUNT }),
      decline: (who) => decide(who, 'declined'),
      defer: (who) => decide(who, 'deferred'),
      'say there is no conflict': (who) => post(who, '/conflict-checks', { result: 'none' }),
      'ask for a background check': (who) =>
        post(who, '/background-checks', { subject: 'company' }),
      'send the paper': (who) => post(who, '/papers', { kind: 'committee' }),
      'say what became of it': (who) =>
        post(who, '/follow-ups', { knownOn: day(0), what: 'Sold', source: 'The press' }),
      'share it out': (who) => share(who, SHARES),
      'write the lines': (who) => lines(who, ['1.00']),
      'confirm the closing': (who, deal) =>
        closingStep(who, deal, '/commands', { command: 'confirm' }),
      'confirm it for its month': (who, deal) =>
        closingStep(who, deal, '/confirmations', { closeDate: day(0), commitmentAmount: AMOUNT }),
    };
  const nothingElse = async (may: May): Promise<void> => {
    const deal = await detail();
    const read = async () => [await detail(), await dossier(), await dossier('viewer.one')];
    const before = await read();
    for (const [name, step] of Object.entries(STEPS))
      for (const who of EVERYBODY.filter((one) => !(may[name] ?? []).includes(one))) {
        const res = await step(who, deal);
        if (res === null) continue;
        const said = `${deal.stage}, ${name}, ${who}: ${res.status} ${JSON.stringify(res.body)}`;
        expect([400, 403, 404, 409, 422].includes(res.status), said).toBe(true);
      }
    expect(await read()).toEqual(before);
  };

  beforeAll(async () => {
    h = await startHarness();
    kit = dealKit(h);
    vehicles = h.dataset.vehicles
      .slice(0, 3)
      .map((v) => ({ id: v.id, name: v.name }))
      .sort((a, b) => (a.name < b.name ? -1 : 1));
    ok(
      await kit.send('head.one', 'put', '/api/v1/committee', {
        memberIds: MEMBERS.map((who) => user(who).id),
      }),
    );
  });
  afterAll(() => h.close());

  it('comes in with its terms, and only the deal team moves it on, a stage at a time', async () => {
    const res = await kit.send('deal.one', 'post', '/api/v1/opportunities', {
      name: 'Project Example Walk',
      companyName: 'Example Walk Holdings',
      sponsorId: h.dataset.investments.find((i) => i.isActive)!.sponsorId,
      dealType: 'deal_type.co_invest_equity',
      receivedDate: day(-20),
      targetCommitment: '12000000.00',
      strategy: 'strategy.buyout',
      roundSize: '45000000.00',
      offeredAmount: '11500000.50',
      offeredFee: '0.0125',
      offeredCarry: '0.15',
      termsFrom: 'Example term sheet, page 3',
      nextStep: 'Read the term sheet',
      answerBy: day(10),
      expectedClose: day(40),
    });
    ({ id } = opportunityDetail.parse(ok(res).body));
    for (const next of ['Screening', 'Prescreen', 'Diligence']) {
      await nothingElse({ ...LIVE, ...mayAdvance(TEAM) });
      await moves('deal.one', next);
    }
  });

  it('waits in diligence for its work, for a background check and for a look for a conflict', async () => {
    await nothingElse(LIVE);
    const asked = dossierOf(await post('deal.one', '/background-checks', { subject: 'company' }));
    const { diligenceTasks } = await detail();
    for (const task of diligenceTasks.filter((t) => t.requiredForIc && !t.isBackgroundCheck))
      ok(await post('deal.one', `/diligence-tasks/${task.id}/commands`, { command: 'complete' }));
    refused(await command('deal.one', 'advance'), 422, /required diligence tasks are open/);
    const record = (who: string): Promise<Response> =>
      post(who, `/background-checks/${asked.background!.checks[0]!.id}/commands`, {
        command: 'record',
        madeBy: 'Example Checks LLP',
        madeOn: day(-1),
        outcome: 'clear',
      });
    refused(await record('deal.one'), 422, /asked/);
    ok(await record('deal.two'));
    // The work is done. Nobody has looked for a conflict, and no reason passes that.
    await nothingElse(LIVE);
    ok(
      await post('head.one', '/conflict-checks', {
        result: 'cleared_with_conditions',
        conditions: 'The two teams share no file',
      }),
    );
    await nothingElse({ ...LIVE, ...mayAdvance([...TEAM, ...APPROVER]) });
    ok(await lines('ops.one', []));
    ok(await post('deal.one', '/papers', { kind: 'committee' }));
    await moves('deal.one', 'IC');
  });

  it('is not decided on a tie, whoever abstains or stands aside, and is put off', async () => {
    const may = { ...LIVE, vote: MEMBERS, defer: APPROVER };
    await nothingElse(may);
    ok(await vote('head.one', 'for'));
    refused(await decide('head.one', 'approved'), 422, /1 of 3 members voted and 2 are needed/);
    ok(await vote('deal.two', 'against'));
    for (const choice of ['abstain', 'aside']) {
      ok(await vote('ir.one', choice));
      expect((await dossier()).votes.tally).toMatchObject({ for: 1, against: 1, carries: null });
      await nothingElse(may);
    }
    ok(await decide('head.one', 'deferred'));
    expect((await dossier()).votes.tally).toMatchObject({ for: 0, against: 0, aside: 0 });
    await nothingElse(may);
  });

  it('is passed and comes back, and nothing that was said before opens a gate again', async () => {
    ok(await command('deal.one', 'pass', { passReasonCode: 'pass_reason.valuation' }));
    await nothingElse({
      reopen: TEAM,
      'say what became of it': [...TEAM, ...APPROVER],
      'write the lines': [...TEAM, ...OPS],
    });
    ok(await command('deal.one', 'reopen', { reason: 'The price came down' }));
    await moves('deal.one', 'Prescreen');
    await moves('deal.one', 'Diligence');
    refused(await command('deal.one', 'advance'), 422, /no conflict/);
    ok(await post('head.one', '/conflict-checks', { result: 'none' }));
    await moves('deal.one', 'IC');
    expect((await dossier()).votes.tally).toMatchObject({ for: 0, against: 0, carries: null });
    await nothingElse({ ...LIVE, vote: MEMBERS, defer: APPROVER });
  });

  it('is approved on the last vote of each member, and no vote is taken after it', async () => {
    ok(await vote('head.one', 'for', 'The price is right now'));
    ok(await vote('deal.two', 'against', 'Not sure yet'));
    ok(await vote('deal.two', 'for', 'Read it again, and yes'));
    const conditions = [
      { text: 'A seat on the board', ownerId: user('deal.two').id, dueDate: day(15) },
      { text: 'The debt is refinanced first', ownerId: user('ops.one').id, dueDate: day(30) },
    ];
    ok(await decide('head.one', 'approved', { amount: AMOUNT, conditions }));
    refused(await vote('ir.one', 'against', 'Too late'), 409, /does not count/);
    refused(await vote('deal.two', 'against', 'I changed my mind'), 409, /does not count/);
    const { votes } = (await dossier()).votes;
    expect(votes.map((v) => [v.member.id, v.vote, v.counts])).toEqual([
      [user('deal.two').id, 'for', true],
      [user('deal.two').id, 'against', false],
      [user('head.one').id, 'for', true],
      [user('ir.one').id, 'aside', false],
      [user('ir.one').id, 'abstain', false],
      [user('deal.two').id, 'against', false],
      [user('head.one').id, 'for', false],
    ]);
    const tasks = (await detail()).diligenceTasks.filter((t) => t.title.startsWith('IC condition'));
    expect(tasks.map((t) => [t.owner?.id, t.dueDate, t.status])).toEqual(
      conditions.map((c) => [c.ownerId, c.dueDate, 'open']),
    );
    await nothingElse({ ...LIVE, defer: APPROVER, approve: APPROVER, ...mayAdvance(APPROVER) });
    await moves('head.one', 'Approved');
    await nothingElse({ ...LIVE, 'open the closing': [...TEAM, ...OPS] });
  });

  it('is shared between three vehicles to the cent, by the policy or by an approver', async () => {
    const received = async () => (await detail()).allocations.map((line) => line.received);
    const { split } = await dossier();
    expect(split).toMatchObject({ amount: AMOUNT, amountFrom: 'approved' });
    expect(proposeSplit(AMOUNT, split.vehicles, split.policy)).toEqual({
      ok: true,
      basis: 'asked',
      lines: vehicles.map((v, i) => ({ vehicleId: v.id, amount: SHARES[i] })),
    });
    const short = await share('deal.one', ['3334000.00', '3333000.00', '3333000.00']);
    refused(short, 400, /0\.01 less/);
    refused(await share('deal.one', ['3334000.00', '3333000.02', '3333000.00']), 400, /0\.01 more/);
    const even = ['3333333.33', '3333333.34', '3333333.34'];
    refused(await share('deal.one', even), 422, /reason/);

    const sent = dossierOf(await share('deal.one', even, 'Even to the cent')).split.versions[0]!;
    const answer = (who: string, body: object) => post(who, `/splits/${sent.id}/commands`, body);
    expect((await answer('deal.two', { command: 'approve' })).status).toBe(403);
    refused(await share('deal.two', SHARES), 409, /waits for an approver/);
    ok(await answer('head.one', { command: 'return', note: 'Keep to the policy' }));
    expect(await received()).toEqual([null, null, null]);

    ok(await share('deal.one', SHARES));
    expect(await received()).toEqual(SHARES);
    refused(await lines('deal.one', even), 422, /send a new split/);
  });

  it('prints in its papers what the record holds, figure by figure', async () => {
    for (const kind of ['committee', 'first_look']) ok(await post('deal.one', '/papers', { kind }));
    const deal = await detail();
    const { memory, papers } = await dossier();
    const money = (value: string | null): string => {
      if (value === null) return 'Not on record';
      const cents = Number.isInteger(Number(value)) ? 0 : 2;
      return `USD ${Number(value).toLocaleString('en-US', { minimumFractionDigits: cents })}`;
    };
    /** The words of a paper as anybody reads it, with a table's row as the lines of its cells. */
    const read = async (rest: string): Promise<string> =>
      `\n${await wordsOf(await kit.file('viewer.one', rest.startsWith('/api') ? rest : at(rest)))}\n`;
    const says = (paper: string, rows: readonly (readonly string[])[]): void => {
      for (const row of rows) expect(paper).toContain(`\n${row.join('\n')}\n`);
    };
    const source = 'Example term sheet, page 3';
    const ofBoth = [
      ['Received', fmtDate(day(-20))],
      ['Target commitment', 'USD 12,000,000'],
      ['Size of the round', 'USD 45,000,000', source],
      ['Offered to us', 'USD 11,500,000.50', source],
      ['Fee offered', '1.25%', source],
      ['Carry offered', '15%', source],
      ...memory.positions.map((p) => [
        p.companyName,
        p.vehicleName,
        fmtDate(p.entryDate),
        money(p.invested),
        money(p.nav),
        `${Number(p.grossMoic).toFixed(2)}x`,
      ]),
    ];
    expect(memory.positions.length).toBeGreaterThan(1);
    const [firstLook, committee, inFirstRound] = papers.versions;
    const sentOn = fmtDate(h.runtime.adapters.clock.dayOf(inFirstRound!.sentAt));
    says(await read(`/papers/${firstLook!.id}/file`), ofBoth);
    says(await read(`/papers/${committee!.id}/file`), [
      ...ofBoth,
      ...vehicles.map((v, i) => [v.name, 'USD 4,000,000', money(SHARES[i]!), money(SHARES[i]!)]),
      ['Together', 'USD 10,000,000.01'],
      ['No conflict.'],
      ['A seat on the board', user('deal.two').displayName, fmtDate(day(15)), 'Open'],
    ]);
    says(await read(`/ic-decisions/${deal.icDecisions[0]!.id}/minute`), [
      ['Decision', 'Approved'],
      ['Amount', 'USD 10,000,000.01'],
      [user('deal.two').displayName, 'For', 'Read it again, and yes', 'None sent'],
    ]);
    // A decision that was put off approved no amount, so its minute lacks none.
    const putOff = await read(`/ic-decisions/${deal.icDecisions[1]!.id}/minute`);
    says(putOff, [['Decision', 'Deferred', 'Paper decided on', `Version 1, sent on ${sentOn}`]]);
  });

  it('closes once operations confirmed it, a conflict is still cleared, and as it was shared', async () => {
    const { closing } = await moves('ops.one', 'Closing', {
      closeDate: day(0),
      commitmentAmount: AMOUNT,
    });
    await nothingElse(LIVE);
    const path = `/api/v1/closings/${closing!.id}`;
    await kit.confirm(closing!.id);
    const monthly = { 'confirm it for its month': [...OPS, ...APPROVER] };
    // The lines are the ones operations confirmed: neither a hand nor a new split changes them.
    refused(await lines('deal.one', ['1.00']), 422, /the closing is confirmed/);
    refused(await share('deal.one', SHARES), 422, /the closing is confirmed/);
    await nothingElse({ ...LIVE, ...mayAdvance(OPS), ...monthly });
    ok(
      await post('head.one', '/conflict-checks', {
        result: 'not_cleared',
        note: 'Another file came in',
      }),
    );
    await nothingElse({ ...LIVE, ...monthly });
    ok(await post('head.one', '/conflict-checks', { result: 'none' }));

    const closed = await moves('ops.one', 'Closed');
    expect(closed.positions.map((p) => [p.vehicle.name, p.amount])).toEqual(
      vehicles.map((v, i) => [v.name, SHARES[i]]),
    );
    refused(await lines('deal.one', ['1.00']), 422, /fixed once the deal is closed/);
    await nothingElse(monthly);
    ok(
      await kit.send('head.one', 'post', `${path}/confirmations`, {
        closeDate: day(0),
        commitmentAmount: AMOUNT,
      }),
    );
    const month = await kit.send(
      'viewer.one',
      'get',
      `/api/v1/closings?month=${day(0).slice(0, 7)}`,
    );
    const row = closingMonth.parse(ok(month).body).items.find((c) => c.closingId === closing!.id);
    expect(row).toMatchObject({
      commitmentAmount: AMOUNT,
      vehicles: vehicles.map((v) => v.name),
      confirmed: { by: { id: user('head.one').id }, isCurrent: true },
    });
    const { state, items } = closingDetail.parse(ok(await kit.send('ops.one', 'get', path)).body);
    expect(state).toBe('OpsConfirmed');
    const memo = `\n${await wordsOf(await kit.file('viewer.one', `${path}/memo`))}\n`;
    for (const said of [
      ['Closed on', fmtDate(day(0))],
      ['Commitment', 'USD 10,000,000.01'],
      [vehicles[1]!.name, 'USD 3,333,000.01'],
      ['Papers sent through the portal', 'Paper', 'Sent', 'SHA-256'],
    ])
      expect(memo).toContain(`\n${said.join('\n')}\n`);
    // Nobody signs a paper that was waived: only one that still stands lacks a name.
    const unsigned = items.filter((item) => item.status !== 'waived').length;
    expect(unsigned).toBeLessThan(items.length);
    expect(memo.split('\n').filter((words) => words === 'Not on record')).toHaveLength(unsigned);
  });
});
