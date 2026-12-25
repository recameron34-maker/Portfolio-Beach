import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays } from '@pb/calc';
import {
  ROUTES,
  closingDetail,
  closingMonth,
  comingBackList,
  dealDossier,
  decisionList,
  documentPage,
  offerLog,
  opportunityDetail,
  problemDetails,
} from '@pb/contracts';
import type { BookValues, ComingBackList, DealDossier, OpportunityDetail } from '@pb/contracts';
import type { Response } from 'supertest';
import { bookAs, problemsOf, rowsReader } from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { dealKit, wordsOf } from './deal-kit.js';
import type { DealKit } from './deal-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/**
 * What is known from before when a deal comes in and what is learned from all of them together
 * (docs/04 M5 and M8, decision 0041 D33): the log of offers, every decision, the memory of a deal,
 * the names compared, its papers and the closings of a month. A person outside a wall learns
 * nothing of what stands behind it, and only an approver or the auditor that a name is restricted.
 */

let h: Harness;
let kit: DealKit;
/** The walled deal of the made-up book, at Diligence: deal.three and head.one stand inside. */
let walled: NonNullable<Harness['dataset']['opportunities']>[number];

beforeAll(async () => {
  h = await startHarness({ bookReader: rowsReader });
  kit = dealKit(h);
  const id = h.dataset.scenarios.walled_opportunity![0]!;
  walled = h.dataset.opportunities!.find((o) => o.id === id)!;
});
afterAll(() => h.close());

const at = (id: string, rest = ''): string => `/api/v1/opportunities/${id}${rest}`;
const get = async (who: string, path: string): Promise<unknown> => {
  const res = await kit.send(who, 'get', path);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body;
};
const dossier = async (who: string, id: string): Promise<DealDossier> =>
  dealDossier.parse(await get(who, at(id, '/dossier')));
const post = (who: string, id: string, rest: string, body: object): Promise<Response> =>
  kit.send(who, 'post', at(id, rest), body);
const problem = (res: Response) => problemDetails.parse(res.body);

let made = 0;
const create = async (over: object = {}, who = 'deal.one'): Promise<OpportunityDetail> => {
  made += 1;
  const res = await kit.send(who, 'post', '/api/v1/opportunities', {
    name: `Project Memory ${made}`,
    companyName: `Memory Holdings ${made}`,
    sponsorId: walled.sponsorId,
    dealType: 'deal_type.co_invest_equity',
    receivedDate: h.dataset.asOf,
    ...over,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return opportunityDetail.parse(res.body);
};

describe('a deal behind a wall', () => {
  /** A deal into the same company from the same sponsor, open to everybody. */
  let twin: OpportunityDetail;
  /** One of each role, less whoever the made-up book put inside the wall. */
  let outside: string[];
  const INSIDE = ['deal.three', 'head.one'];
  const silent = (who: string, answer: unknown): void => {
    const text = JSON.stringify(answer);
    for (const word of [walled.id, walled.name]) expect(text, who).not.toContain(word);
  };
  beforeAll(async () => {
    const inside = new Set(h.dataset.walls.flatMap((wall) => wall.memberUserIds));
    outside = ['viewer.one', 'deal.one', 'ops.one', 'ir.one', 'ir.two', 'audit.one'].filter(
      (who) => !inside.has(h.dataset.users.find((user) => user.externalId === who)!.id),
    );
    expect(outside.length).toBeGreaterThanOrEqual(5);
    twin = await create({ companyName: walled.companyName });
  });

  it('is remembered and compared only for those inside', async () => {
    for (const who of outside) {
      const read = await dossier(who, twin.id);
      expect(read.conflicts.matches, who).toEqual([]);
      silent(who, read);
    }
    for (const who of INSIDE) {
      const read = await dossier(who, twin.id);
      expect(read.memory.deals.find((d) => d.id === walled.id)?.sharedBy, who).toEqual([
        'sponsor',
        'company_name',
      ]);
      expect(read.conflicts.matches, who).toMatchObject([
        { entity: 'opportunity', entityId: walled.id, matched: 'company', by: 'name' },
      ]);
    }
  });

  it('is in no list and in no count of an outsider', async () => {
    for (const who of outside) {
      const log = offerLog.parse(await get(who, '/api/v1/deals/offers'));
      expect(log.total.offers, who).toBe(log.items.length);
      expect(
        log.sponsors.reduce((n, s) => n + s.summary.offers, 0),
        who,
      ).toBe(log.items.length);
      silent(who, log);
      silent(who, await get(who, '/api/v1/deals/decisions?limit=200'));
      silent(who, await get(who, '/api/v1/deals/coming-back'));
      silent(who, await get(who, '/api/v1/closings'));
    }
    const log = offerLog.parse(await get('head.one', '/api/v1/deals/offers'));
    expect(log.items.map((i) => i.opportunityId)).toContain(walled.id);
  });

  it('answers an outsider at every address as a deal that does not exist', async () => {
    const calls: [string, 'get' | 'post' | 'put', string, object?][] = [
      ['deal.one', 'get', '/dossier'],
      ['deal.one', 'post', '/follow-ups', { knownOn: h.dataset.asOf, what: 'x', source: 'x' }],
      ['deal.one', 'post', '/votes', { vote: 'for', comment: 'x' }],
      ['deal.one', 'post', '/background-checks', { subject: 'sponsor' }],
      ['deal.one', 'put', '/paper-parts/recommendation', { words: 'x', basedOn: null }],
      ['deal.one', 'post', '/papers', { kind: 'committee' }],
      ['deal.one', 'get', '/papers/draft?kind=committee'],
      ['deal.one', 'get', `/papers/${randomUUID()}/file`],
      ['deal.one', 'get', `/ic-decisions/${randomUUID()}/minute`],
      [
        'deal.one',
        'post',
        '/splits',
        { amount: '1.00', lines: [{ vehicleId: h.dataset.vehicles[0]!.id, amount: '1.00' }] },
      ],
    ];
    for (const [who, method, rest, body] of calls) {
      const res = await kit.send(who, method, at(walled.id, rest), body);
      const none = await kit.send(who, method, at(randomUUID(), rest), body);
      expect(res.status, `${method} ${rest}`).toBe(404);
      expect(problem(res).detail, `${method} ${rest}`).toBe(problem(none).detail);
    }
  });

  it('leaves no trace in what an insider says of another deal: neither the check nor the paper names it', async () => {
    const said = await post('head.one', twin.id, '/conflict-checks', {
      result: 'cleared_with_conditions',
      conditions: 'Kept apart by the desk',
    });
    expect(said.status, JSON.stringify(said.body)).toBe(201);
    // The approver had the walled deal before them; the rest read what was said and not of what.
    expect((await dossier('head.one', twin.id)).conflicts.checks[0]?.matches).toEqual([
      { entity: 'opportunity', entityId: walled.id },
    ]);
    expect((await dossier('deal.one', twin.id)).conflicts.checks[0]).toMatchObject({
      result: 'cleared_with_conditions',
      matches: [],
    });
    const sent = await post('head.one', twin.id, '/papers', { kind: 'committee' });
    expect(sent.status, JSON.stringify(sent.body)).toBe(201);
    const [version] = dealDossier.parse(sent.body).papers.versions;
    const words = await wordsOf(
      await kit.file('viewer.one', at(twin.id, `/papers/${version!.id}/file`)),
    );
    expect(words).toContain(twin.name);
    silent('the paper', words);
  });
});

describe('a restricted name', () => {
  const NAME = 'Trial Restricted Mills';
  const REASON = 'We advise a buyer of it';
  const row = (values: BookValues): GivenRow => ({ kind: 'restricted_name', values });
  let ops: BookAs;
  let head: BookAs;
  beforeAll(() => {
    ops = bookAs(h, 'ops.one');
    head = bookAs(h, 'head.one');
  });

  it('may be brought by whoever keeps the book, who is told nothing of it again, and is added by an approver', async () => {
    const given = [
      row({ name: NAME, reason: REASON }),
      row({ name: 'Trial Over Mills', reason: 'Ended', endsOn: addDays(h.dataset.asOf, -1) }),
    ];
    const reading = await ops.read(given);
    expect(problemsOf(reading.rows)).toEqual([]);
    const staged = await ops.take(given);
    // Who brings it wrote it a moment ago; from here on it is the approver's.
    const later = await ops.file(staged.id);
    expect(JSON.stringify(later)).not.toContain(REASON);
    await ops.command(staged.id, { command: 'approve' });
    const seen = await head.file(staged.id);
    expect(seen.rows.map((r) => r.status)).toEqual(['validated', 'validated']);
    const done = await head.command(staged.id, { command: 'approve' });
    expect(done.rows.map((r) => r.status)).toEqual(['promoted', 'promoted']);
    const held = await head.records('restricted_name');
    expect(held.items.map((r) => r.values.name).sort()).toEqual([NAME, 'Trial Over Mills'].sort());
  });

  it('is listed and counted for an approver and the auditor alone', async () => {
    const audit = bookAs(h, 'audit.one');
    expect((await audit.records('restricted_name')).items).toHaveLength(2);
    expect((await audit.counts()).find((k) => k.kind === 'restricted_name')?.count).toBe(2);
    for (const who of ['ops.one', 'deal.one']) {
      const res = await kit.send(who, 'get', '/api/v1/book/records/restricted_name');
      expect(res.status, who).toBe(403);
      const counts = await bookAs(h, who).counts();
      expect(
        counts.map((k) => k.kind),
        who,
      ).not.toContain('restricted_name');
    }
  });

  it('that came on record while an approver had the page open is looked at before the answer counts', async () => {
    const LATE = 'Trial Late Mills';
    const { id } = await create({ companyName: LATE });
    const answer = async (seen: object[]): Promise<Response> =>
      post('head.one', id, '/conflict-checks', { result: 'none', seen });
    await h.runtime.db.query('insert into core.restricted_name (name, reason) values ($1, $2)', [
      LATE,
      REASON,
    ]);
    const stale = await answer([]);
    expect(stale.status).toBe(409);
    expect(problem(stale).detail).toMatch(/since you opened the page/);
    const { matches, checks } = (await dossier('head.one', id)).conflicts;
    expect(matches).toMatchObject([{ entity: 'restricted_name', name: LATE }]);
    expect(checks).toEqual([]);
    const shown = matches.map(({ entity, entityId }) => ({ entity, entityId }));
    expect((await answer(shown)).status).toBe(201);
    // One that is gone again by then stands in no one's way.
    expect(
      (await answer([...shown, { entity: 'investment', entityId: randomUUID() }])).status,
    ).toBe(201);
  });

  it('is compared with a deal for them alone, and the desk is not even told that one matched', async () => {
    const plain = await create({ companyName: 'Trial Open Mills' });
    const held = await create({ companyName: NAME.toUpperCase() });
    const over = await create({ companyName: 'Trial Over Mills' });
    const seen = await dossier('head.one', held.id);
    expect(seen.conflicts).toMatchObject({
      readsRestrictedNames: true,
      matches: [
        { entity: 'restricted_name', name: NAME, where: REASON, matched: 'company', by: 'name' },
      ],
    });
    // One that has ended matches nothing any more.
    expect((await dossier('head.one', over.id)).conflicts.matches).toEqual([]);
    for (const who of ['deal.one', 'ops.one', 'viewer.one', 'ir.one']) {
      const [a, b] = await Promise.all([dossier(who, held.id), dossier(who, plain.id)]);
      expect(a.conflicts, who).toEqual(b.conflicts);
      expect(JSON.stringify(a), who).not.toContain(REASON);
    }
    // The gate reads the same for both, and so does what the check left behind.
    const gate = async (id: string) => (await kit.detail('deal.one', id)).gates.conflict;
    expect(await gate(held.id)).toEqual(await gate(plain.id));
    const said = await post('head.one', held.id, '/conflict-checks', { result: 'none' });
    expect(said.status).toBe(201);
    expect((await dossier('head.one', held.id)).conflicts.checks[0]?.matches).toHaveLength(1);
    expect((await dossier('deal.one', held.id)).conflicts.checks[0]?.matches).toEqual([]);
    // The audit trail is read by administrators too: it never says the name.
    const trail = await h.runtime.db.query<{ details: unknown; reason: string | null }>(
      `select details, reason from audit.event where entity = 'core.restricted_name' or action like 'conflict_check.%'`,
    );
    expect(trail.length).toBeGreaterThan(0);
    expect(JSON.stringify(trail)).not.toContain('Mills');
  });

  it('is told to nobody else at any address: no list, search, paper, file or trail has it', async () => {
    const UNSPOKEN = 'Trial Unspoken Mills';
    const [added] = await h.runtime.db.query<{ id: string }>(
      'insert into core.restricted_name (name, reason) values ($1, $2) returning id',
      [UNSPOKEN, REASON],
    );
    // A deal by a name of the register, already answered: whoever opens it reads its own name alone.
    const { id } = await create({ companyName: NAME, dealType: 'deal_type.primary_fund' });
    expect((await post('head.one', id, '/conflict-checks', { result: 'none' })).status).toBe(201);
    const reads = ROUTES.filter(({ method }) => method === 'GET').map(({ path }) => path);
    const addresses = [
      ...reads.filter((path) => !path.includes('{')),
      ...reads
        .filter((path) => path.startsWith('/api/v1/opportunities/{id}'))
        .map((path) => path.replace('{id}', id))
        .filter((path) => !path.includes('{')),
      ...['Unspoken', 'Restricted'].map((words) => `/api/v1/search?q=${words}`),
      `/api/v1/opportunities/${id}/papers/draft?kind=committee`,
      '/api/v1/book/records/restricted_name',
    ];
    const tells = async (who: string): Promise<string[]> => {
      const told: string[] = [];
      expect((await kit.send(who, 'get', '/api/v1/auth/me')).status, who).toBe(200);
      for (const path of addresses) {
        const { text = '' } = await kit.send(who, 'get', path);
        if ([UNSPOKEN, REASON, added!.id].some((secret) => text.includes(secret))) told.push(path);
      }
      return told;
    };
    for (const who of ['deal.one', 'ops.one', 'viewer.one', 'ir.one', 'admin.one'])
      expect(await tells(who), who).toEqual([]);
    // Nor does it take anything away from the ones who do read it.
    for (const who of ['head.one', 'audit.one'])
      expect(await tells(who), who).toContain('/api/v1/book/records/restricted_name');
  }, 300_000);
});

describe('a deal that is called by another name of a company or a fund on record', () => {
  const COMPANY = 'Trial Alder Holdings';
  const FUND = 'Trial Alder Partners I';
  beforeAll(async () => {
    const one = async (sql: string, given: string[]): Promise<string> =>
      (await h.runtime.db.query<{ id: string }>(`${sql} returning id`, given))[0]!.id;
    const company = await one(
      'insert into core.portfolio_company (name, canonical_name) values ($1, $2)',
      [COMPANY, 'trialalderholdings'],
    );
    const fund = await one(
      `insert into core.sponsor_fund (sponsor_id, name, canonical_name, currency)
       values ($1, $2, $3, 'USD')`,
      [walled.sponsorId, FUND, 'trialalderpartnersi'],
    );
    await one('insert into core.company_alias (portfolio_company_id, alias) values ($1, $2)', [
      company,
      'Alder Trial',
    ]);
    await one('insert into core.fund_alias (sponsor_fund_id, alias) values ($1, $2)', [
      fund,
      'Alder Trial',
    ]);
    for (const name of [COMPANY, FUND])
      await one('insert into core.restricted_name (name, reason) values ($1, $2)', [name, 'Trial']);
  });

  it('is compared by every name that goes by, and found by them where it is remembered', async () => {
    // No deal names the record of its company before it closes, only what it was called.
    const kinds = [
      { restricted: COMPANY, over: { dealType: 'deal_type.co_invest_equity' } },
      { restricted: FUND, over: { dealType: 'deal_type.primary_fund' } },
    ];
    for (const { restricted, over } of kinds) {
      const before = await create({ ...over, companyName: restricted });
      const { id } = await create({ ...over, companyName: 'ALDER-TRIAL' });
      const { conflicts, memory } = await dossier('head.one', id);
      expect(
        conflicts.matches.map(({ entity, name, by }) => [entity, name, by]),
        restricted,
      ).toEqual([
        ['opportunity', before.name, 'other_name'],
        ['restricted_name', restricted, 'other_name'],
      ]);
      expect(memory.deals.find((d) => d.id === before.id)?.sharedBy).toEqual([
        'sponsor',
        'company_other_name',
      ]);
    }
  });
});

describe('a deal that is called otherwise after somebody looked into it', () => {
  const LISTED = 'Trial Listed Works';
  beforeAll(() =>
    h.runtime.db.query('insert into core.restricted_name (name, reason) values ($1, $2)', [
      LISTED,
      'We advise a buyer of it',
    ]),
  );
  /** Changes facts of a deal by the form of the book, as operations and then an approver. */
  const change = async (recordId: string, values: BookValues): Promise<void> => {
    const taken = await kit.send('ops.one', 'post', '/api/v1/book/entries', {
      kind: 'deal',
      recordId,
      values,
    });
    expect(taken.status, JSON.stringify(taken.body)).toBe(201);
    const { id } = taken.body as { id: string };
    const done = await bookAs(h, 'head.one').command(id, { command: 'approve' });
    expect(done.rows.map((r) => r.status)).toEqual(['promoted']);
  };
  const gate = async (id: string) => (await kit.detail('deal.one', id)).gates.conflict;
  const advance = (who: string, id: string): Promise<Response> =>
    post(who, id, '/commands', { command: 'advance' });
  const looked = { required: true, ok: true, result: 'none' };
  const asked = { required: true, ok: false, result: null };
  /** At Diligence with its tasks done, and looked at by an approver. */
  const cleared = async (over: object): Promise<string> => {
    const { id } = await create(over);
    for (let i = 0; i < 3; i += 1) expect((await advance('deal.one', id)).status).toBe(200);
    for (const task of (await kit.detail('deal.one', id)).diligenceTasks.filter(
      (t) => t.requiredForIc,
    ))
      await post('deal.one', id, `/diligence-tasks/${task.id}/commands`, { command: 'complete' });
    expect((await post('head.one', id, '/conflict-checks', { result: 'none' })).status).toBe(201);
    expect(await gate(id)).toEqual(looked);
    return id;
  };

  it('is asked for another look before its next step, wherever it stands', async () => {
    const id = await cleared({ companyName: 'Trial Harmless Works' });
    // Written otherwise it is the same name, and other facts have nothing to do with it.
    await change(id, { company: 'TRIAL HARMLESS-WORKS', offeredAmount: '4000000.00' });
    expect(await gate(id)).toEqual(looked);
    await change(id, { company: LISTED });
    expect(await gate(id)).toEqual(asked);
    const refused = await advance('deal.one', id);
    expect(refused.status).toBe(422);
    expect(problem(refused).detail).toMatch(/somebody other than the deal lead/);
    // What was said stays on record, as it was said.
    expect((await dossier('head.one', id)).conflicts).toMatchObject({
      checks: [{ result: 'none', matches: [] }],
      matches: [{ entity: 'restricted_name', name: LISTED }],
    });
    expect((await post('head.one', id, '/conflict-checks', { result: 'none' })).status).toBe(201);
    expect((await advance('deal.one', id)).status).toBe(200);

    // At the committee it is no different, and the first name is another one by now.
    await change(id, { company: 'Trial Harmless Works' });
    expect(await gate(id)).toEqual(asked);
  });

  it('goes by the fund it is into, for which the company it names only stands', async () => {
    const [first, second] = h.dataset.sponsorFunds.filter(
      (fund, _, all) => all.filter((f) => f.sponsorId === fund.sponsorId).length > 1,
    );
    const id = await cleared({
      sponsorId: first!.sponsorId,
      dealType: 'deal_type.primary_fund',
      sponsorFundId: first!.id,
      companyName: 'Trial Stand-in',
    });
    await change(id, { company: 'Trial Other Stand-in' });
    expect(await gate(id)).toEqual(looked);
    await change(id, { fund: second!.name });
    expect(await gate(id)).toEqual(asked);
  });

  it('keeps the name a background check was made on, and offers the new one to be checked', async () => {
    const { id } = await create({ companyName: 'Trial Checked Works' });
    const background = async () => (await dossier('deal.one', id)).background!;
    const asked = await post('deal.one', id, '/background-checks', { subject: 'company' });
    expect(asked.status, JSON.stringify(asked.body)).toBe(201);
    const recorded = await post(
      'head.one',
      id,
      `/background-checks/${(await background()).checks[0]!.id}/commands`,
      { command: 'record', madeBy: 'Example Checks Ltd', madeOn: '2025-06-12', outcome: 'clear' },
    );
    expect(recorded.status, JSON.stringify(recorded.body)).toBe(200);
    await change(id, { company: 'Trial Unchecked Works' });
    expect((await background()).checks).toMatchObject([
      { subject: 'company', name: 'Trial Checked Works', outcome: 'clear' },
    ]);
    // Each name is a check of its own, while the one before it is still out too.
    const company = async () => (await background()).subjects.find((s) => s.kind === 'company');
    expect(await company()).toMatchObject({ name: 'Trial Unchecked Works' });
    expect((await post('deal.one', id, '/background-checks', { subject: 'company' })).status).toBe(
      201,
    );
    expect(await company()).toBeUndefined();
    await change(id, { company: 'Trial Third Works' });
    expect(await company()).toMatchObject({ name: 'Trial Third Works' });
    expect((await post('deal.one', id, '/background-checks', { subject: 'company' })).status).toBe(
      201,
    );
    expect((await background()).checks.map((c) => [c.name, c.state])).toEqual([
      ['Trial Third Works', 'Open'],
      ['Trial Unchecked Works', 'Open'],
      ['Trial Checked Works', 'Recorded'],
    ]);
  });
});

describe('what we know from before', () => {
  it('holds the earlier deals of the sponsor and of the company with what was decided and why, and what became of them', async () => {
    const first = await create({
      companyName: 'Trial Willow Holdings',
      receivedDate: '2025-03-01',
    });
    const passed = await post('deal.one', first.id, '/commands', {
      command: 'pass',
      passReasonCode: 'pass_reason.valuation',
      note: 'Too dear at nine times',
    });
    expect(passed.status, JSON.stringify(passed.body)).toBe(200);
    const line = { knownOn: addDays(h.dataset.asOf, -1), what: 'Sold to a rival', source: 'Press' };
    expect(
      (
        await post('deal.one', first.id, '/follow-ups', {
          ...line,
          knownOn: addDays(h.dataset.asOf, 1),
        })
      ).status,
    ).toBe(400);
    expect((await post('viewer.one', first.id, '/follow-ups', line)).status).toBe(403);
    expect((await post('deal.one', first.id, '/follow-ups', line)).status).toBe(201);

    const { memory } = await dossier(
      'viewer.one',
      (await create({ companyName: 'trial willow holdings, inc', receivedDate: h.dataset.asOf }))
        .id,
    );
    const earlier = memory.deals.find((d) => d.id === first.id);
    expect(earlier).toMatchObject({
      answer: 'passed',
      passReasonCode: 'pass_reason.valuation',
      passNote: 'Too dear at nine times',
      followUp: line,
    });
    // The company is the same by its name only where the names are: a form of company is part of one.
    expect(earlier?.sharedBy).toEqual(['sponsor']);
    const { memory: exact } = await dossier(
      'viewer.one',
      (await create({ companyName: 'TRIAL WILLOW-HOLDINGS' })).id,
    );
    expect(exact.deals.find((d) => d.id === first.id)?.sharedBy).toEqual([
      'sponsor',
      'company_name',
    ]);
    // Only a deal that was passed has something to become.
    const open = await create();
    expect((await post('deal.one', open.id, '/follow-ups', line)).status).toBe(422);
  });

  it('holds what we hold with the sponsor, with what it returned', async () => {
    const { sponsorId } = h.dataset.investments.find((i) => i.isActive)!;
    const { memory } = await dossier('head.one', (await create({ sponsorId })).id);
    expect(memory.positions.length).toBeGreaterThan(0);
    expect(memory.positions.every((p) => p.sponsorId === sponsorId)).toBe(true);
    expect(memory.metrics).toHaveProperty('grossMoic');
  });

  it('stands on a page of its own: every decision and every pass, found by words, by what was decided and by the reason', async () => {
    const all = decisionList.parse(await get('viewer.one', '/api/v1/deals/decisions?limit=200'));
    expect(all.items).toHaveLength(all.total);
    expect(all.nextCursor).toBeNull();
    const kinds = new Set(all.items.map((d) => d.decision));
    expect(kinds).toEqual(new Set(['approved', 'passed']));
    const dates = all.items.flatMap((d) => d.decidedOn ?? []);
    expect(dates).toEqual([...dates].sort().reverse());
    const found = decisionList.parse(
      await get(
        'viewer.one',
        '/api/v1/deals/decisions?decision=passed&passReasonCode=pass_reason.valuation&q=nine%20times',
      ),
    );
    expect(found.items.map((d) => d.note)).toEqual(['Too dear at nine times']);
    expect(found.total).toBe(all.total);
    const few = decisionList.parse(await get('viewer.one', '/api/v1/deals/decisions?limit=1'));
    expect(few.items).toHaveLength(1);
    expect(few.found).toBe(all.total);
  });

  it('is read a part at a time, each decision once and in its order, and a cursor of another search is refused', async () => {
    const PASSED = '/api/v1/deals/decisions?decision=passed';
    const whole = decisionList.parse(await get('viewer.one', `${PASSED}&limit=200`));
    expect(whole.items.length).toBeGreaterThan(2);
    const read: string[] = [];
    let cursor: string | null = null;
    do {
      const part = decisionList.parse(
        await get(
          'viewer.one',
          `${PASSED}&limit=2${cursor === null ? '' : `&cursor=${encodeURIComponent(cursor)}`}`,
        ),
      );
      expect(part.found).toBe(whole.found);
      expect(part.items.length).toBeLessThanOrEqual(2);
      read.push(...part.items.map(({ id }) => id));
      cursor = part.nextCursor;
    } while (cursor !== null);
    expect(read).toEqual(whole.items.map(({ id }) => id));

    // An approval is none of these: after it there is nothing to go on with, and the rest is not left out unsaid.
    const approved = decisionList.parse(
      await get('viewer.one', '/api/v1/deals/decisions?decision=approved&limit=1'),
    );
    expect(approved.nextCursor).not.toBeNull();
    const refused = [
      `${PASSED}&cursor=${encodeURIComponent(approved.nextCursor ?? '')}`,
      `${PASSED}&cursor=no-cursor-at-all`,
      '/api/v1/deals/decisions?limit=201',
    ];
    for (const path of refused)
      expect((await kit.send('viewer.one', 'get', path)).status, path).toBe(400);
  });

  it('is counted by sponsor: how many, how fast, what was taken and which clients took part', async () => {
    const log = offerLog.parse(await get('head.one', '/api/v1/deals/offers'));
    const { total } = log;
    expect(total.taken + total.passed + total.open).toBe(total.offers);
    expect(total.daysKnown).toBeLessThanOrEqual(total.taken + total.passed);
    // The desk is told that a client took part and never which.
    const desk = offerLog.parse(await get('viewer.one', '/api/v1/deals/offers'));
    expect(desk.items.every((i) => i.clients.length === 0)).toBe(true);
    const named = log.items.filter((i) => i.clients.length > 0).map((i) => i.opportunityId);
    expect(named.length).toBeGreaterThan(0);
    for (const id of named)
      expect(desk.items.find((i) => i.opportunityId === id)?.hasOtherClients ?? true).toBe(true);
    const { sponsor } = log.sponsors[0]!;
    const one = offerLog.parse(
      await get('head.one', `/api/v1/deals/offers?sponsorId=${sponsor.id}`),
    );
    expect(new Set(one.items.map((i) => i.sponsor.id))).toEqual(new Set([sponsor.id]));
    expect(one.total).toEqual(log.sponsors[0]!.summary);
  });
});

describe('a deal in another currency', () => {
  it('is opened in it, and every amount of it stays in it', async () => {
    const usual = await create({ targetCommitment: '3000000.00' });
    expect(usual.currency).toBe('USD');
    const { id, ...deal } = await create({
      currency: 'EUR',
      targetCommitment: '2000000.00',
      offeredAmount: '5000000.00',
    });
    expect(deal).toMatchObject({ currency: 'EUR', targetCommitment: '2000000.00' });
    const log = offerLog.parse(await get('head.one', '/api/v1/deals/offers'));
    const inLog = (one: string) => log.items.find((i) => i.opportunityId === one)?.currency;
    expect([inLog(id), inLog(usual.id)]).toEqual(['EUR', 'USD']);
    await kit.toApproved(id, '2000000.00');
    const amount = '2000000.00';
    const vehicleId = h.dataset.vehicles[0]!.id;
    await kit.allocate(id, [{ vehicleId, received: amount }]);
    const split = await post('deal.one', id, '/splits', { amount, lines: [{ vehicleId, amount }] });
    expect(split.status, JSON.stringify(split.body)).toBe(201);
    const kept = await h.runtime.db.query<{ currency: string }>(
      ['ic_decision', 'allocation', 'split']
        .map((table) => `select currency from deal.${table} where opportunity_id = $1`)
        .join(' union all '),
      [id],
    );
    expect(kept.map(({ currency }) => currency)).toEqual(['EUR', 'EUR', 'EUR']);
  });
  it('names a currency by its code', async () => {
    const res = await kit.send('deal.one', 'post', '/api/v1/opportunities', {
      name: 'Project Memory in euros',
      companyName: 'Memory Holdings in euros',
      sponsorId: walled.sponsorId,
      dealType: 'deal_type.co_invest_equity',
      receivedDate: h.dataset.asOf,
      currency: 'euros',
    });
    expect(res.status).toBe(400);
    expect(problem(res).errors).toEqual([
      expect.objectContaining({ path: 'currency', message: 'A three-letter currency code' }),
    ]);
  });
});

describe('a manager who comes back', () => {
  it('is on the list by the day the next fund is raised, and its new fund is tied to the one before', async () => {
    const head = bookAs(h, 'head.one');
    const soon = addDays(h.dataset.asOf, 60);
    const given: GivenRow[] = [
      {
        kind: 'fund',
        values: {
          fund: 'Trial Return Fund I',
          sponsor: 'Trial Return Partners',
          vintage: '2019',
        },
      },
      {
        kind: 'fund',
        values: {
          fund: 'Trial Return Fund II',
          sponsor: 'Trial Return Partners',
          vintage: '2022',
          nextRaise: soon,
          investedShare: '0.82',
          investedAsOf: '2025-03-31',
          decidedBy: 'Head of the desk',
          wantedToSee: 'Two exits from the first fund',
        },
      },
      {
        kind: 'commitment',
        values: {
          vehicle:
            h.dataset.vehicles.find((v) => v.vehicleType === 'vehicle_type.primary_program')
              ?.name ?? h.dataset.vehicles[0]!.name,
          fund: 'Trial Return Fund II',
          sponsor: 'Trial Return Partners',
          committed: '20000000.00',
          commitmentDate: '2022-06-30',
        },
      },
    ];
    const ops = bookAs(h, 'ops.one');
    const staged = await ops.take(given);
    expect(problemsOf(staged.rows)).toEqual([]);
    await head.command(staged.id, { command: 'approve' });

    const list = comingBackList.parse(await get('viewer.one', '/api/v1/deals/coming-back'));
    const back = list.items.find((i) => i.fund.name === 'Trial Return Fund II');
    expect(back).toMatchObject({
      when: 'soon',
      nextRaiseOn: soon,
      investedShare: '0.82000000',
      wantedToSee: 'Two exits from the first fund',
      nextDeal: null,
    });
    const next = await create({
      name: 'Trial Return Fund III',
      companyName: 'Trial Return Fund III',
      sponsorId: back!.sponsor.id,
      dealType: 'deal_type.primary_fund',
      previousFundId: back!.fund.id,
    });
    const after = comingBackList.parse(await get('viewer.one', '/api/v1/deals/coming-back'));
    expect(after.items.find((i) => i.fund.id === back!.fund.id)?.nextDeal).toEqual({
      id: next.id,
      name: next.name,
    });
    const { earlierFunds } = await dossier('viewer.one', next.id);
    expect(earlierFunds?.previousBy).toBe('stated');
    expect(earlierFunds?.funds.map((f) => [f.name, f.isPrevious])).toEqual([
      ['Trial Return Fund II', true],
      ['Trial Return Fund I', false],
    ]);
    expect(earlierFunds?.funds[0]?.commitments).toHaveLength(1);
  });

  it('names who gave the last answer: who passed the fund, not who wrote down what the committee had said', async () => {
    const list = async (): Promise<ComingBackList['items']> =>
      comingBackList.parse(await get('viewer.one', '/api/v1/deals/coming-back')).items;
    const { fund, sponsor } = (await list()).find((i) => i.ourCommitments.length > 0)!;
    const { id } = await create({
      sponsorId: sponsor.id,
      sponsorFundId: fund.id,
      dealType: 'deal_type.primary_fund',
      stage: 'IC',
    });
    const last = async () => (await list()).find((i) => i.fund.id === fund.id)?.lastDecision;
    const said = { decisionDate: h.dataset.asOf, decision: 'declined', conditions: [] };
    expect((await post('head.one', id, '/ic-decisions', said)).status).toBe(201);
    expect((await last())?.opportunityId).not.toBe(id);
    const pass = { command: 'pass', passReasonCode: 'pass_reason.valuation' };
    expect((await post('deal.two', id, '/commands', pass)).status).toBe(200);
    const passer = h.dataset.users.find((u) => u.externalId === 'deal.two')!;
    expect(await last()).toMatchObject({
      opportunityId: id,
      answer: 'passed',
      recordedBy: { id: passer.id, name: passer.displayName },
    });
  });
});

describe('the papers of a deal', () => {
  const PART = '/paper-parts/recommendation';
  const write = (who: string, id: string, words: string, basedOn: number | null) =>
    kit.send(who, 'put', at(id, PART), { words, basedOn });
  const companyOf = (id: string) => h.dataset.portfolioCompanies.find((c) => c.id === id)!;

  it('are filled from the record and by people, and what was sent never changes', async () => {
    const { id, name } = await create({ offeredFee: '0.0125', termsFrom: 'Term sheet of 2 June' });
    expect((await write('viewer.one', id, 'x', null)).status).toBe(403);
    expect((await write('deal.one', id, 'We should invest', null)).status).toBe(200);
    // Two people had the part open: the second is asked to look again, and nothing is lost.
    const late = await write('deal.two', id, 'We should not', null);
    expect(late.status).toBe(409);
    expect((await post('deal.one', id, '/papers', { kind: 'committee' })).status).toBe(201);
    const [first] = (await dossier('viewer.one', id)).papers.versions;
    expect(first).toMatchObject({
      kind: 'committee',
      version: 1,
      fileName: expect.stringMatching(/-v1\.docx$/),
    });
    const file = (version: string) => at(id, `/papers/${version}/file`);
    const before = await kit.file('viewer.one', file(first!.id));
    const words = await wordsOf(before);
    for (const said of [
      name,
      'We should invest',
      '1.25%',
      'Term sheet of 2 June',
      'Nobody has written this part yet.',
    ])
      expect(words).toContain(said);

    expect((await write('deal.one', id, 'We should wait', 1)).status).toBe(200);
    const draft = await wordsOf(await kit.file('deal.one', at(id, '/papers/draft?kind=committee')));
    expect(draft).toContain('We should wait');
    const after = await kit.file('viewer.one', file(first!.id));
    expect(Buffer.compare(after.body as Buffer, before.body as Buffer)).toBe(0);
    expect(
      createHash('sha256')
        .update(after.body as Buffer)
        .digest('hex'),
    ).toBe(first!.sha256);
    expect((await post('deal.one', id, '/papers', { kind: 'committee' })).status).toBe(201);
    expect((await dossier('viewer.one', id)).papers.versions.map((v) => v.version)).toEqual([2, 1]);

    const slides = await kit.file('viewer.one', at(id, '/papers/draft?kind=first_look'));
    expect(slides.status).toBe(200);
    expect(slides.headers['content-disposition']).toMatch(/first-look-draft\.pptx/);
  });

  it('name no client and say nothing of a background check, whoever sends them', async () => {
    const lp = h.dataset.lpCommitments[0]!;
    const client = h.dataset.clients.find((c) => c.id === lp.clientId)!;
    const { id } = await create();
    await kit.allocate(id, [
      { vehicleId: lp.vehicleId, clientId: lp.clientId, received: '5000000.00' },
    ]);
    const asked = await post('deal.one', id, '/background-checks', { subject: 'sponsor' });
    expect(asked.status, JSON.stringify(asked.body)).toBe(201);
    for (const who of ['deal.one', 'head.one']) {
      const words = await wordsOf(await kit.file(who, at(id, '/papers/draft?kind=committee')));
      expect(words, who).not.toContain(client.name);
      expect(words.toLowerCase(), who).not.toContain('background check');
    }
  });

  it('read the same whoever makes them: what only an insider sees changes no figure of theirs', async () => {
    const held = h.dataset.investments.filter((i) => i.isActive);
    const behind = held[0]!;
    const other = held.find((i) => i.sponsorId !== behind.sponsorId)!;
    const company = companyOf(behind.portfolioCompanyId);
    const { id } = await create({
      sponsorId: other.sponsorId,
      sector: company.sector,
      geography: company.geography,
    });
    const open = await kit.wall('sponsor', behind.sponsorId, 'head.one');
    try {
      const said = async (who: string): Promise<string> =>
        (await wordsOf(await kit.file(who, at(id, '/papers/draft?kind=committee'))))
          .split('\n')
          .filter((line) => !line.startsWith('Draft made by'))
          .join('\n');
      expect(await said('head.one')).toBe(await said('viewer.one'));
    } finally {
      await open();
    }
  });

  it('are closed, once a wall goes up around something they name, to whoever is outside it', async () => {
    // A company held once, so its name stands in the paper for this position alone.
    const once = new Map<string, number>();
    for (const { portfolioCompanyId: of } of h.dataset.investments)
      once.set(of, (once.get(of) ?? 0) + 1);
    const held = h.dataset.investments.find(
      (i) => i.isActive && once.get(i.portfolioCompanyId) === 1,
    )!;
    const company = companyOf(held.portfolioCompanyId);
    const { id } = await create({ sponsorId: held.sponsorId });
    const send = (): Promise<Response> => post('deal.one', id, '/papers', { kind: 'committee' });
    expect((await send()).status).toBe(201);
    const [sent] = (await dossier('viewer.one', id)).papers.versions;
    const file = at(id, `/papers/${sent!.id}/file`);
    expect(await wordsOf(await kit.file('viewer.one', file))).toContain(company.name);

    const open = await kit.wall('investment', held.id, 'head.one');
    try {
      // That it was sent is still told, and nothing of what it says.
      expect((await dossier('viewer.one', id)).papers.versions).toEqual([
        { ...sent, mayOpen: false },
      ]);
      expect((await dossier('head.one', id)).papers.versions).toEqual([sent]);
      const none = await kit.file('viewer.one', at(id, `/papers/${randomUUID()}/file`));
      const closed = await kit.file('viewer.one', file);
      expect([closed.status, none.status]).toEqual([404, 404]);
      expect(await wordsOf(await kit.file('head.one', file))).toContain(company.name);
      // Whoever is outside sends the next one all the same, and it says nothing of what is behind.
      expect((await send()).status).toBe(201);
      const [next] = (await dossier('viewer.one', id)).papers.versions;
      expect(next).toMatchObject({ version: 2, mayOpen: true });
      const words = await wordsOf(await kit.file('viewer.one', at(id, `/papers/${next!.id}/file`)));
      expect(words).not.toContain(company.name);
    } finally {
      await open();
    }
    expect((await dossier('viewer.one', id)).papers.versions.map((v) => v.mayOpen)).toEqual([
      true,
      true,
    ]);
  });
});

describe('the closings of a month', () => {
  it('are signed for paper by paper, confirmed one by one, and put in a memo with the index of their documents', async () => {
    // The document hub is filled as operations fill it, so a paper of the closing can be named.
    expect((await kit.send('ops.one', 'post', '/api/v1/documents/index', {})).status).toBe(200);
    const document = documentPage.parse(await get('ops.one', '/api/v1/documents?limit=200'))
      .items[0]!;
    const [vehicle, other] = [h.dataset.vehicles[0]!, h.dataset.vehicles[1]!];
    const deal = await create({ name: 'Trial Month Deal', companyName: 'Trial Month Holdings' });
    await kit.toApproved(deal.id, '2000000.00');
    /** What the second vehicle got; nothing while nobody has said it. */
    const share = async (got: { received?: string }): Promise<void> => {
      const line = { vehicleId: vehicle.id, requested: '2000000.00', received: '2000000.00' };
      const put = await kit.send('deal.one', 'put', at(deal.id, '/allocations'), {
        allocations: [line, { vehicleId: other.id, requested: '500000.00', ...got }],
      });
      expect(put.status, JSON.stringify(put.body)).toBe(200);
    };
    await share({});
    const opened = await kit.open(deal.id, '2000000.00');
    expect(opened.status, JSON.stringify(opened.body)).toBe(200);
    const closingId = opportunityDetail.parse(opened.body).closing!.id;
    const path = `/api/v1/closings/${closingId}`;
    const seen = { closeDate: h.dataset.asOf, commitmentAmount: '2000000.00' };
    const month = h.dataset.asOf.slice(0, 7);
    const vehicles = async (): Promise<string[] | undefined> =>
      closingMonth
        .parse(await get('viewer.one', `/api/v1/closings?month=${month}`))
        .items.find((c) => c.closingId === closingId)?.vehicles;
    // A vehicle whose share is still open is named, and one that received nothing takes no part.
    expect(await vehicles()).toEqual([vehicle.name, other.name].sort());
    await share({ received: '0.00' });
    expect(await vehicles()).toEqual([vehicle.name]);
    const confirm = (who: string, body: object = seen): Promise<Response> =>
      kit.send(who, 'post', `${path}/confirmations`, body);
    // Operations confirm the closing itself first, and until then its memo says it is to come.
    expect((await confirm('ops.one')).status).toBe(422);
    const memo = async (): Promise<string> => wordsOf(await kit.file('viewer.one', `${path}/memo`));
    const early = await memo();
    for (const said of ['Closes on', 'Not confirmed yet']) expect(early).toContain(said);
    expect(early).not.toContain('Closed on');

    const item = (code: string, command: object): Promise<Response> =>
      kit.send('ops.one', 'post', `${path}/items/${code}/commands`, command);
    const signed = { command: 'sign', signedBy: 'Example Signatory', signedOn: h.dataset.asOf };
    // Nobody has signed a paper that is not in.
    expect((await item('signed_documents', signed)).status).toBe(409);
    const received = await item('signed_documents', {
      command: 'receive',
      documentId: document.id,
      signedBy: 'Example Signatory',
      signedOn: h.dataset.asOf,
    });
    expect(received.status, JSON.stringify(received.body)).toBe(200);
    await kit.confirm(closingId);
    // The signed copy may come after the money: who signed it is put right without a reopening.
    const again = await item('signed_documents', { ...signed, signedBy: 'Second Signatory' });
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(
      closingDetail.parse(again.body).items.find((i) => i.itemCode === 'signed_documents'),
    ).toMatchObject({ status: 'received', signedBy: 'Second Signatory' });
    expect((await item('cap_table', { command: 'reopen' })).status).toBe(422);

    expect((await confirm('deal.one')).status).toBe(403);
    expect((await confirm('ops.one', { ...seen, commitmentAmount: '2000000.01' })).status).toBe(
      409,
    );
    const done = await confirm('ops.one');
    expect(done.status, JSON.stringify(done.body)).toBe(201);
    const row = closingMonth.parse(done.body).items.find((c) => c.closingId === closingId);
    expect(row).toMatchObject({
      dealName: 'Trial Month Deal',
      vehicles: [vehicle.name],
      confirmed: { isCurrent: true, closedOn: h.dataset.asOf },
    });
    const list = closingMonth.parse(await get('viewer.one', `/api/v1/closings?month=${month}`));
    expect(list.month).toBe(month);
    expect(list.items.map((c) => c.closingId)).toContain(closingId);

    const said = ['Trial Month Deal', 'Closed on', vehicle.name, 'Second Signatory'];
    const made = await memo();
    for (const word of [...said, document.fileName]) expect(made).toContain(word);
    expect(made).not.toContain(other.name);
  });
});
