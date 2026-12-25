import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLogger } from '@pb/api/dist/common/logging.js';
import {
  committee,
  dealDossier,
  decisionList,
  keptViews,
  offerLog,
  opportunityDetail,
  peopleList,
  principal,
} from '@pb/contracts';
import type { OpportunityDetail } from '@pb/contracts';
import { createDb, loadMigrations, migrate } from '@pb/db';
import { writeBook } from './book-file.js';
import { Engine } from './engine.js';
import type { EngineParts } from './engine.js';
import type { Seat } from './protocol.js';
import { takeSeat } from './seats.js';
import { configFolder } from './test/configured.js';
import { ask } from './test/walk.js';
import type { Who } from './test/walk.js';

/*
 * A team's book from before a deal had a next step, a look for a conflict or votes (migration
 * 0108, decision 0041 D33). It opens with every deal as it was, and each of them still moves.
 */

const SEAT: Seat = { id: 'trial-owner', name: 'Alex Example', role: 'owner' };
const ID = {
  sponsor: '00000000-0000-4000-8000-00000000a001',
  screening: '00000000-0000-4000-8000-00000000d001',
  diligence: '00000000-0000-4000-8000-00000000d002',
  committee: '00000000-0000-4000-8000-00000000d003',
  passed: '00000000-0000-4000-8000-00000000d004',
  broughtIn: '00000000-0000-4000-8000-00000000d005',
  tooDear: '00000000-0000-4000-8000-00000000e001',
  both: '00000000-0000-4000-8000-00000000e002',
  board: '00000000-0000-4000-8000-00000000e003',
} as const;
const at = (id: string, rest = ''): string => `/api/v1/opportunities/${id}${rest}`;

describe('a book saved before deals knew their next step', () => {
  const migrations = loadMigrations();
  let parts: EngineParts;
  let removeConfig: () => void;
  let book: Uint8Array;
  let engine: Engine;

  beforeAll(async () => {
    const config = configFolder();
    removeConfig = config.remove;
    parts = { configDir: config.path, migrations, logger: createLogger('silent') };
    const db = await createDb({ kind: 'pglite' });
    await migrate(
      db,
      migrations.filter(({ id }) => id < '0108'),
    );
    await takeSeat(db, SEAT);
    const lead = `(select id from core.app_user where display_name = 'Alex Example')`;
    await db.exec(`
      insert into core.sponsor (id, name, canonical_name, tier) values
        ('${ID.sponsor}', 'Example Growth Partners', 'example growth partners', 'sponsor_tier.core');
      insert into deal.opportunity
        (id, name, company_name, sponsor_id, deal_type, stage, owner_id, received_date, pass_reason_code, pass_note) values
        ('${ID.screening}', 'Project Alder', 'Trial Alder Works', '${ID.sponsor}', 'deal_type.co_invest_equity', 'Screening', ${lead}, '2026-10-01', null, null),
        ('${ID.diligence}', 'Project Birch', 'Trial Birch Works', '${ID.sponsor}', 'deal_type.co_invest_equity', 'Diligence', ${lead}, '2026-09-01', null, null),
        ('${ID.committee}', 'Project Cedar', 'Trial Cedar Works', '${ID.sponsor}', 'deal_type.co_invest_equity', 'IC', ${lead}, '2026-08-01', null, null),
        ('${ID.passed}', 'Project Dune', 'Trial Dune Works', '${ID.sponsor}', 'deal_type.co_invest_equity', 'Passed', ${lead}, '2026-07-01', 'pass_reason.valuation', 'Too dear'),
        ('${ID.broughtIn}', 'Project Elm', 'Trial Elm Works', '${ID.sponsor}', 'deal_type.co_invest_equity', 'IC', ${lead}, '2026-08-20', null, null);
      insert into deal.opportunity_stage_history (opportunity_id, from_stage, to_stage, command, changed_by, changed_at) values
        ('${ID.committee}', 'Diligence', 'IC', 'advance', ${lead}, '2026-10-20T09:00:00Z'),
        ('${ID.passed}', 'Screening', 'Passed', 'pass', ${lead}, '2026-07-12T09:00:00Z'),
        ('${ID.broughtIn}', null, 'IC', 'create', ${lead}, '2026-10-21T09:00:00Z');
      insert into deal.diligence_task (opportunity_id, workstream, title, owner_id, status, required_for_ic) values
        ('${ID.diligence}', 'diligence_workstream.commercial', 'Commercial view', ${lead}, 'done', true);
      insert into ops.kept_view (id, owner_id, page, name, filters) values
        ('${ID.tooDear}', ${lead}, '/pipeline', 'Too dear', '{"passed": "dune", "reason": "pass_reason.valuation", "from": "2026-01-01"}'),
        ('${ID.both}', ${lead}, '/pipeline', 'Equity', '{"dealType": "deal_type.co_invest_equity", "sponsor": "${ID.sponsor}"}'),
        ('${ID.board}', ${lead}, '/pipeline', 'With works', '{"q": "works"}');
      insert into ops.first_view (user_id, page, view_id) values (${lead}, '/pipeline', '${ID.tooDear}');`);
    book = await writeBook(db);
    await db.close();
    engine = await Engine.start(
      { seat: SEAT, organization: 'Example Capital', book, filesUrl: '/files' },
      parts,
    );
  });
  afterAll(async () => {
    await engine.close();
    removeConfig();
  });

  const read = async (path: string): Promise<unknown> =>
    (await ask(engine.request.bind(engine), 'seat', 'GET', path, 200)).json();
  const detail = async (id: string): Promise<OpportunityDetail> =>
    opportunityDetail.parse(await read(at(id)));
  const say = async (
    who: Who,
    id: string,
    rest: string,
    status: number,
    body: unknown,
  ): Promise<string> => {
    const answer = await ask(engine.request.bind(engine), who, 'POST', at(id, rest), status, body);
    return JSON.stringify(answer.json());
  };

  it('opens with every deal as it was, with nothing said that nobody said', async () => {
    for (const id of [ID.screening, ID.diligence, ID.committee, ID.passed, ID.broughtIn]) {
      expect(await detail(id)).toMatchObject({ answerBy: null, nextStep: null, due: null });
      const dossier = dealDossier.parse(await read(at(id, '/dossier')));
      expect(dossier).toMatchObject({
        offer: { offeredAmount: null, offeredFee: null, sources: [] },
        conflicts: { checks: [] },
        committee: { members: [] },
        votes: { votes: [], tally: null },
        split: { versions: [] },
        papers: { versions: [] },
      });
    }
  });

  it('counts its deals and its passes among what was offered and what was decided', async () => {
    const log = offerLog.parse(await read('/api/v1/deals/offers'));
    expect(log.total).toMatchObject({ offers: 5, open: 4, taken: 0, passed: 1, medianDays: 11 });
    const { items } = decisionList.parse(await read('/api/v1/deals/decisions'));
    expect(items).toMatchObject([
      { dealName: 'Project Dune', decision: 'passed', decidedOn: '2026-07-12', note: 'Too dear' },
    ]);
  });

  it('has the views that were kept of the pass log on the page Decisions, where it is now', async () => {
    const { items } = keptViews.parse(await read('/api/v1/views'));
    const of = (page: string): unknown[] =>
      items
        .filter((view) => view.page === page)
        .map(({ id, name, filters, first, leftOut }) => ({ id, name, filters, first, leftOut }));
    // One that narrowed the board as well is two now, each with its own part under the same name.
    expect(of('/pipeline')).toEqual([
      {
        id: ID.both,
        name: 'Equity',
        filters: { dealType: 'deal_type.co_invest_equity' },
        first: false,
        leftOut: 0,
      },
      { id: ID.board, name: 'With works', filters: { q: 'works' }, first: false, leftOut: 0 },
    ]);
    expect(of('/pipeline/decisions')).toEqual([
      {
        id: expect.any(String),
        name: 'Equity',
        filters: { decision: 'passed', sponsor: ID.sponsor },
        first: false,
        leftOut: 0,
      },
      {
        id: ID.tooDear,
        name: 'Too dear',
        filters: {
          decision: 'passed',
          q: 'dune',
          reason: 'pass_reason.valuation',
          from: '2026-01-01',
        },
        first: true,
        leftOut: 0,
      },
    ]);
  });

  const decision = {
    decisionDate: '2026-11-02',
    decision: 'approved',
    amount: '10000000.00',
    conditions: [],
  };

  it('moves the deal at the committee on one recorded decision, as before', async () => {
    await say('seat', ID.committee, '/ic-decisions', 201, decision);
    await say('seat', ID.committee, '/commands', 200, { command: 'advance' });
    expect((await detail(ID.committee)).stage).toBe('Approved');
  });

  it('asks of a deal on its way there the one thing that is new, which the second look answers', async () => {
    const advance = { command: 'advance' };
    await say('seat', ID.screening, '/commands', 200, advance);
    const refused = await say('seat', ID.diligence, '/commands', 422, advance);
    expect(refused).toContain('somebody other than the deal lead records first');
    // The person who leads the deal is no other person, whatever their roles.
    await say('seat', ID.diligence, '/conflict-checks', 422, { result: 'none' });
    await say('second-look', ID.diligence, '/conflict-checks', 201, { result: 'none' });
    await say('seat', ID.diligence, '/commands', 200, advance);
    expect((await detail(ID.diligence)).stage).toBe('IC');
  });

  it('gives the owner one vote: their second look is nobody beside them', async () => {
    const send = engine.request.bind(engine);
    const idOf = async (who: Who): Promise<string> =>
      principal.parse((await ask(send, who, 'GET', '/api/v1/auth/me', 200)).json()).userId;
    const [own, second] = [await idOf('seat'), await idOf('second-look')];
    expect(second).not.toBe(own);
    const { items } = peopleList.parse(await read('/api/v1/people'));
    expect(items.map((person) => person.id)).toEqual([own]);
    await ask(send, 'seat', 'PUT', '/api/v1/committee', 400, { memberIds: [own, second] });
    const set = await ask(send, 'seat', 'PUT', '/api/v1/committee', 200, { memberIds: [own] });
    expect(committee.parse(set.json())).toMatchObject({ members: [{ id: own }], quorum: 1 });
    await ask(send, 'seat', 'PUT', '/api/v1/committee', 200, { memberIds: [] });
  });

  it('asks it of a deal that was brought in at the committee too, before it is approved', async () => {
    await say('seat', ID.broughtIn, '/ic-decisions', 201, decision);
    const refused = await say('seat', ID.broughtIn, '/commands', 422, { command: 'advance' });
    expect(refused).toContain('somebody other than the deal lead records first');
    await say('second-look', ID.broughtIn, '/conflict-checks', 201, { result: 'none' });
    await say('seat', ID.broughtIn, '/commands', 200, { command: 'advance' });
    expect((await detail(ID.broughtIn)).stage).toBe('Approved');
  });
});
