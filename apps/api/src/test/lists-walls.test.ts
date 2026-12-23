import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API_PREFIX, BOOK_KINDS, ROUTES, everything, searchAnswer } from '@pb/contracts';
import { withUserContext } from '@pb/db';
import { companiesPastWalls } from '../book/record.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * What a reader outside a wall is told by the search box, by every list and by the data workbook
 * (SEC-5.3), of a deal, a position and a sponsor behind one and of everything that hangs on them.
 * No word below stands anywhere else in the made-up book.
 */

let h: Harness;
/** The words of what stands behind the wall, by the record the wall is around. */
const WORDS = {
  deal: [
    'Zephyrine',
    'Zymurgy',
    'Zanthus',
    'Zirconite',
    'Zestful',
    'Zithern',
    'Zonality',
    'Zoology',
  ],
  position: [
    'Xylograph',
    'Xenolith',
    'XWALL',
    'Xebecque',
    'Xystus',
    'Xenonic',
    'Xeriscape',
    'Xanadu',
  ],
  sponsor: [
    'Quillon',
    'Quandary',
    'Quorvex',
    'Quoll',
    'Quenby',
    'Quasselt',
    'Quarn',
    'QWALL',
    'Quiver',
    'Quench',
    'Quilting',
  ],
};
/**
 * What a wall around a sponsor does not reach, as docs/05 says: a notice asks the wall of its
 * position. A wall meant to cover it is put around the position.
 */
const SAID_BY_A_NOTICE = ['Quorvex', 'Quasselt', 'QWALL'];
const ids: Record<string, string> = {};

const get = (who: string, path: string) =>
  h.http().get(`/api/v1${path}`).set('authorization', h.as(who));

beforeAll(async () => {
  h = await startHarness();
  const q = <T extends object = { id: string }>(
    text: string,
    params: readonly unknown[] = [],
  ): Promise<T[]> => h.runtime.db.query<T>(text, [...params]);
  const insert = async (
    name: string,
    table: string,
    row: Record<string, string | number | boolean | null>,
  ): Promise<string> => {
    const columns = Object.keys(row);
    const [made] = await q(
      `insert into ${table} (${columns.join(', ')}) values (${columns.map((_, n) => `$${String(n + 1)}`).join(', ')}) returning id`,
      Object.values(row),
    );
    const id = made?.id ?? '';
    ids[name] = id;
    return id;
  };
  const inside = h.dataset.users.find((u) => u.externalId === 'deal.three');
  const vehicle = h.dataset.vehicles[0];
  const sponsor = h.dataset.sponsors[1];
  const open = h.dataset.investments[0];
  if (inside === undefined || vehicle === undefined || sponsor === undefined || open === undefined)
    throw new Error('the made-up book lacks a record this test needs');
  const wall = await insert('wall', 'core.wall', { name: 'A wall of the test' });
  await q('insert into core.wall_member (wall_id, user_id) values ($1, $2)', [wall, inside.id]);
  const behind = (entity: string, id: string) =>
    q('insert into core.walled_record (wall_id, entity, entity_id) values ($1, $2, $3)', [
      wall,
      entity,
      id,
    ]);
  const company = async (name: string, called: string, also: string): Promise<string> => {
    const id = await insert(name, 'core.portfolio_company', {
      name: called,
      canonical_name: called.toLowerCase(),
      hq_city: 'Chicago',
      hq_country: 'US',
    });
    await q('insert into core.company_alias (portfolio_company_id, alias) values ($1, $2)', [
      id,
      also,
    ]);
    return id;
  };
  const note = (name: string, about: Record<string, string | null>, words: string) =>
    insert(name, 'rel.interaction', {
      type: 'call',
      occurred_at: '2025-06-02T15:00:00Z',
      captured_by: inside.id,
      note: words,
      ...about,
    });
  const task = (name: string, entity: string, id: string, title: string) =>
    insert(name, 'ops.task', {
      regarding_entity: entity,
      regarding_id: id,
      title,
      owner_id: inside.id,
      due_date: '2025-06-20',
    });
  const paper = (name: string, title: string, text: string, about: Record<string, string>) =>
    insert(name, 'doc.document', {
      source_system: 'local_folder',
      source_item_id: `inbox/${title}`,
      file_name: `${title}.pdf`,
      folder: 'inbox',
      title,
      content_hash: randomUUID().replaceAll('-', '').repeat(2),
      size_bytes: 1000,
      page_count: 1,
      received_at: '2025-06-03T10:00:00Z',
      text_excerpt: text,
      review_status: 'NeedsReview',
      ...about,
    });
  const position = (name: string, number: string, of: Record<string, string>) =>
    insert(name, 'core.investment', {
      investment_number: number,
      vehicle_id: vehicle.id,
      deal_type: open.dealType,
      entry_date: '2024-02-15',
      ...of,
    });
  const notice = (name: string, on: Record<string, string>) =>
    insert(name, 'mon.capital_notice', {
      notice_type: 'notice_type.capital_call',
      vehicle_id: vehicle.id,
      issue_date: '2025-06-10',
      due_date: '2025-07-10',
      amount: '123456.78',
      ...on,
    });

  // A sponsor behind a wall, with everything that hangs on it.
  const walledSponsor = await insert('sponsor', 'core.sponsor', {
    name: 'Quillon Test Partners',
    canonical_name: 'quillon test partners',
    tier: sponsor.tier,
  });
  await q('insert into core.record_alias (sponsor_id, alias) values ($1, $2)', [
    walledSponsor,
    'Quandary Capital',
  ]);
  const fund = await insert('sponsor fund', 'core.sponsor_fund', {
    sponsor_id: walledSponsor,
    name: 'Quorvex Fund II',
    canonical_name: 'quorvex fund ii',
    vintage: 2023,
  });
  await q('insert into core.fund_alias (sponsor_fund_id, alias) values ($1, $2)', [
    fund,
    'Quoll Two',
  ]);
  await insert('sponsor contact', 'rel.contact', {
    sponsor_id: walledSponsor,
    full_name: 'Quenby Sample',
    email: 'quenby@sample.example',
  });
  const held = await company('sponsor company', 'Quasselt Holdings', 'Quarn Works');
  const position1 = await position('sponsor position', 'QWALL-001', {
    portfolio_company_id: held,
    sponsor_id: walledSponsor,
    sponsor_fund_id: fund,
  });
  const commitment = await insert('sponsor commitment', 'core.commitment', {
    vehicle_id: vehicle.id,
    sponsor_fund_id: fund,
    amount: '7654321.00',
    commitment_date: '2023-05-01',
  });
  await notice('sponsor notice on the commitment', { commitment_id: commitment });
  await notice('sponsor notice on the position', { investment_id: position1 });
  const note1 = await note(
    'sponsor note',
    { sponsor_id: walledSponsor },
    'Quiver asks for a day more',
  );
  await task('sponsor step', 'rel.interaction', note1, 'Quench the question');
  await task('sponsor task', 'core.sponsor', walledSponsor, 'Quilting the papers');
  await behind('sponsor', walledSponsor);

  // A deal behind a wall, with a sponsor everybody reads and a company on record.
  const target = await company('deal company', 'Zymurgy Foods', 'Zanthus Kitchens');
  const deal = await insert('deal', 'deal.opportunity', {
    name: 'Zephyrine',
    company_name: 'Zymurgy Foods',
    portfolio_company_id: target,
    sponsor_id: sponsor.id,
    deal_type: open.dealType,
    received_date: '2025-05-06',
  });
  await behind('opportunity', deal);
  await paper('deal document', 'Zirconite deck', 'Zestful growth', { opportunity_id: deal });
  const note2 = await note(
    'deal note',
    { sponsor_id: sponsor.id, opportunity_id: deal },
    'Zithern asks for a day more',
  );
  await task('deal step', 'rel.interaction', note2, 'Zithern to answer');
  await task('deal task', 'deal.opportunity', deal, 'Zonality of the plan');
  await insert('deal diligence', 'deal.diligence_task', {
    opportunity_id: deal,
    workstream: 'diligence_workstream.commercial',
    title: 'Zoology review',
  });

  // A position behind a wall.
  const works = await company('position company', 'Xylograph Works', 'Xenolith Works');
  const position2 = await position('position', 'XWALL-001', {
    portfolio_company_id: works,
    sponsor_id: sponsor.id,
  });
  await behind('investment', position2);
  await notice('position notice', { investment_id: position2 });
  await paper('position document', 'Xebecque report', 'Xystus margin', {
    investment_id: position2,
  });
  const note3 = await note(
    'position note',
    { sponsor_id: sponsor.id, investment_id: position2 },
    'Xenonic asks for a day more',
  );
  await task('position step', 'rel.interaction', note3, 'Xenonic to answer');
  await task('position task', 'core.investment', position2, 'Xeriscape the garden');
  await task('position company task', 'core.portfolio_company', works, 'Xanadu to visit');
}, 250_000);
afterAll(async () => {
  await h.close();
});

const everyWord = Object.values(WORDS).flat();
/** Outside the wall: one who reads no lists of records, and one of each role that reads more. */
const OUTSIDERS = ['viewer.one', 'deal.two', 'ops.two', 'audit.one'];
/** How many records of each kind the search box finds. */
const counts = async (who: string, word: string): Promise<[kind: string, total: number][]> =>
  searchAnswer
    .parse((await get(who, `/search?q=${word}`).expect(200)).body)
    .groups.flatMap(({ kind, total }) => (total > 0 ? [[kind, total]] : []));

describe('a reader inside the wall', () => {
  it('finds each word of it in the search box', async () => {
    for (const word of everyWord) expect(await counts('deal.three', word), word).not.toEqual([]);
  }, 250_000);
});

describe('a reader outside it', () => {
  it('finds none of them there', async () => {
    for (const who of OUTSIDERS)
      for (const word of everyWord)
        expect(await counts(who, word), `${who} ${word}`).toEqual(
          SAID_BY_A_NOTICE.includes(word) ? [['notice', 1]] : [],
        );
  }, 250_000);

  it('reads none of the deal and none of the position in any list', async () => {
    const lists = ROUTES.filter(({ method, path }) => method === 'GET' && !path.includes('{'))
      .map(({ path }) => path.replace(API_PREFIX, ''))
      .filter((path) => path !== '/walls' && !path.startsWith('/health'));
    const asked = [...lists, ...BOOK_KINDS.map((kind) => `/book/records/${kind}?limit=2000`)];
    const words = [...WORDS.deal, ...WORDS.position];
    const traces: string[] = [];
    for (const who of OUTSIDERS)
      for (const path of asked) {
        const { text } = await get(who, path);
        for (const word of words) if (text.includes(word)) traces.push(`${who} ${path}: ${word}`);
        for (const [name, id] of Object.entries(ids))
          if (!name.startsWith('sponsor') && name !== 'wall' && text.includes(id))
            traces.push(`${who} ${path}: the ${name}`);
      }
    expect(traces).toEqual([]);
  }, 250_000);

  it('reads none of it in the data workbook', async () => {
    const traces: string[] = [];
    for (const who of OUTSIDERS) {
      const { sheets } = everything.parse(
        (
          await h
            .http()
            .post('/api/v1/exports/everything')
            .set('authorization', h.as(who))
            .send({ reason: 'The model of the quarter' })
            .expect(201)
        ).body,
      );
      for (const { name, lines } of sheets) {
        const text = JSON.stringify(lines);
        for (const said of [...everyWord, ...Object.values(ids)])
          if (text.includes(said)) traces.push(`${who} ${name}: ${said}`);
      }
    }
    expect(traces).toEqual([]);
  }, 250_000);

  it('is told of the same companies as the database would tell of', async () => {
    let hidden = 0;
    for (const { id, externalId, roles, clientIds } of h.dataset.users)
      await withUserContext(h.runtime.db.db, { userId: id, roles, clientIds }, async (tx) => {
        const { rows } = await tx.execute<{ id: string }>(
          sql`select id from core.portfolio_company where not pb.company_open(id, ${id})`,
        );
        const past = await companiesPastWalls(tx);
        expect([...past].sort(), externalId).toEqual(rows.map((row) => row.id).sort());
        hidden += past.size;
      });
    expect(hidden).toBeGreaterThan(0);
  });
});
