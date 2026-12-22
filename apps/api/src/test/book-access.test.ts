import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appRole, commitmentList, investmentPage } from '@pb/contracts';
import type { AppRole, BookKind, BookRecordList, BookValues } from '@pb/contracts';
import {
  CLIENT_FUND,
  CONTINUATION_FUND,
  CO_INVEST,
  CO_INVEST_TWO,
  FUND_FOUR,
  PROGRAM,
  bookAs,
  countOf,
  effectsOf,
  rowsReader,
  smallBook,
  takeAndApprove,
} from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * Who may do what with the book (docs/05 SEC-5.1), and what a person outside a deal wall is told
 * of what stands behind it: nothing, not in a row, not as a near name, not in a count of theirs
 * (SEC-5.3).
 */

let h: Harness;
/** Operations inside the wall and outside it. */
let inside: BookAs;
let outside: BookAs;

const ROLES = appRole.options.filter((role) => role !== 'service');
const only = (role: AppRole): string => `only.${role}`;
const INSIDER = 'ops.inside';
const INSIDER_ID = randomUUID();

const CEDAR = 'Trial Cedar Holdings';
const FERN = 'Trial Fern Logistics';

beforeAll(async () => {
  h = await startHarness({
    emptyBook: true,
    bookReader: rowsReader,
    extraUsers: () => [
      ...ROLES.map((role) => ({
        id: randomUUID(),
        externalId: only(role),
        displayName: `Test ${role}`,
        email: `${role}@portfolio-beach.example`,
        roles: [role],
        clientIds: [],
      })),
      {
        id: INSIDER_ID,
        externalId: INSIDER,
        displayName: 'Test inside',
        email: 'inside@portfolio-beach.example',
        roles: ['operations' as const],
        clientIds: [],
      },
    ],
  });
  inside = bookAs(h, INSIDER);
  outside = bookAs(h, 'ops.one');
  await takeAndApprove(outside, smallBook);
});
afterAll(async () => {
  await h.close();
});

const mark = (values: BookValues): GivenRow => ({ kind: 'mark', values });
const quarter = (values: BookValues): GivenRow => ({ kind: 'quarter', values });
const idOf = async (number: string): Promise<string> =>
  (
    await h.runtime.db.query<{ id: string }>(
      'select id from core.investment where investment_number = $1',
      [number],
    )
  )[0]?.id ?? '';

describe('each route by each role', () => {
  /** A value nobody has given yet, so every upload is a file of its own. */
  let next = 0;
  const upload = () => {
    next += 1;
    return [
      mark({ investmentNumber: 'SB-002', asOf: '2023-06-30', value: `${1000 + next}.00` }),
    ] as const;
  };
  const waiting = async (): Promise<string> => (await outside.take([...upload()])).id;

  const calls: Record<
    string,
    { roles: readonly AppRole[]; ok: number; call: (who: BookAs, role: AppRole) => Promise<number> }
  > = {
    'POST /book/readings': {
      roles: ['operations', 'deal_team'],
      ok: 200,
      call: async (who) => (await who.post('readings', who.upload([...upload()]))).status,
    },
    'POST /book/files': {
      roles: ['operations'],
      ok: 201,
      call: async (who) => (await who.post('files', who.upload([...upload()]))).status,
    },
    'GET /book/files/:id': {
      roles: ['operations', 'deal_team', 'approver', 'auditor'],
      ok: 200,
      call: async (_who, role) =>
        (
          await h
            .http()
            .get(`/api/v1/book/files/${await waiting()}`)
            .set('authorization', h.as(only(role)))
        ).status,
    },
    'POST /book/files/:id/commands, turning rows down': {
      roles: ['operations', 'deal_team', 'approver'],
      ok: 200,
      call: async (who) =>
        (
          await who.post(`files/${await waiting()}/commands`, {
            command: 'reject',
            reason: 'Not ours',
          })
        ).status,
    },
    'POST /book/entries': {
      roles: ['operations', 'deal_team', 'approver'],
      ok: 201,
      call: async (who, role) =>
        (
          await who.post('entries', {
            kind: 'sponsor',
            values: { sponsor: `Example Partners of ${role}` },
          })
        ).status,
    },
    'GET /book/records/:kind': {
      roles: ['operations', 'deal_team', 'approver', 'auditor'],
      ok: 200,
      call: async (_who, role) =>
        (
          await h
            .http()
            .get('/api/v1/book/records/holding')
            .set('authorization', h.as(only(role)))
        ).status,
    },
  };

  it.each(Object.entries(calls))('%s', async (_name, { roles, ok, call }) => {
    const answers: Record<string, number> = {};
    for (const role of ROLES) answers[role] = await call(bookAs(h, only(role)), role);
    expect(answers).toEqual(
      Object.fromEntries(ROLES.map((role) => [role, roles.includes(role) ? ok : 403])),
    );
  });

  it('nothing without a sign-in', async () => {
    await h.http().get('/api/v1/book/records/holding').expect(401);
    await h.http().post('/api/v1/book/entries').send({}).expect(401);
  });

  it('rows are approved by operations, the deal team and an approver', async () => {
    for (const role of ['operations', 'deal_team', 'approver'] as const) {
      const quarterEnd = { operations: '2022-03-31', deal_team: '2022-06-30' };
      const asOf = role === 'approver' ? '2022-09-30' : quarterEnd[role];
      const staged = await outside.take([
        mark({ investmentNumber: 'SB-002', asOf, value: '9.00' }),
      ]);
      const approved = await bookAs(h, only(role)).command(staged.id, { command: 'approve' });
      expect([role, approved.rows[0]?.status]).toEqual([role, 'promoted']);
    }
  });
});

describe('what the pages show of a book taken in', () => {
  it('a viewer reads the positions and no client of its own', async () => {
    const get = async (who: string, path: string): Promise<unknown> =>
      (await h.http().get(`/api/v1/${path}`).set('authorization', h.as(who)).expect(200)).body;
    const read = async (who: string) => ({
      companies: investmentPage
        .parse(await get(who, 'investments'))
        .items.map((row) => row.companyName)
        .sort(),
      funds: commitmentList
        .parse(await get(who, 'commitments'))
        .items.map((row) => row.sponsorFundName)
        .sort(),
    });
    const everyone = await read(only('operations'));
    expect(everyone.companies).toContain(CEDAR);
    expect(everyone.funds).toEqual([FUND_FOUR, CLIENT_FUND].sort());
    // A client's own commitment is read by those entitled to the client (SEC-5.2, SEC-5.4).
    for (const role of ['viewer', 'investor_relations'] as const)
      expect(await read(only(role))).toEqual({ companies: everyone.companies, funds: [FUND_FOUR] });
  });
});

/** Puts records behind a wall only the insider stands inside. */
async function wall(name: string, entity: 'investment' | 'sponsor', ids: string[]): Promise<void> {
  const id = randomUUID();
  const query = (sql: string, params: unknown[]) => h.runtime.db.query(sql, params);
  await query('insert into core.wall (id, name) values ($1, $2)', [id, name]);
  await query('insert into core.wall_member (wall_id, user_id) values ($1, $2)', [id, INSIDER_ID]);
  for (const record of ids)
    await query('insert into core.walled_record (wall_id, entity, entity_id) values ($1, $2, $3)', [
      id,
      entity,
      record,
    ]);
}

describe('a wall around investments', () => {
  /** What stands behind it: Cedar altogether, and the second of Fern's two vehicles. */
  beforeAll(async () => {
    await wall('Project Sandbar', 'investment', [await idOf('SB-001'), await idOf('SB-004')]);
  });

  /** Nothing in an answer names what is behind the wall. */
  const silent = (answer: unknown): void => {
    const text = JSON.stringify(answer);
    for (const word of [CEDAR, 'SB-001', 'SB-004', 'Sandbar']) expect(text).not.toContain(word);
  };

  it('keeps every row about what is behind it from whoever is outside', async () => {
    const rows: GivenRow[] = [
      mark({ investmentNumber: 'SB-001', asOf: '2025-03-31', value: '11.00' }),
      mark({ company: CEDAR, vehicle: CO_INVEST, asOf: '2024-12-31', value: '12.00' }),
      { kind: 'cash_flow', values: { company: CEDAR, date: '2025-01-31', contribution: '5.00' } },
      quarter({ company: CEDAR, periodEnd: '2025-03-31', ev: '6.00' }),
      {
        kind: 'notice',
        values: {
          noticeType: 'notice_type.capital_call',
          company: CEDAR,
          vehicle: CO_INVEST,
          issueDate: '2025-06-01',
          dueDate: '2025-06-15',
          amount: '7.00',
        },
      },
      { kind: 'company', values: { company: CEDAR, sector: null } },
      mark({ investmentNumber: 'SB-002', asOf: '2025-03-31', value: '4000000.00' }),
    ];
    const reading = await outside.read(rows);
    expect(reading.rows.map((row) => row.row)).toEqual([8]);
    expect(reading.findings.map((f) => f.code)).toContain('rows_not_shown');
    silent(reading);
    // Whoever is inside reads them all.
    expect((await inside.read(rows)).rows).toHaveLength(rows.length);
  });

  it('is not given away by a name that is close to one behind it', async () => {
    const near = 'Trial Cedar Holding';
    const holding = (company: string): GivenRow => ({
      kind: 'holding',
      values: { company, vehicle: CO_INVEST, asOf: '2025-03-31', cost: '1.00' },
    });
    const told = await outside.read([holding(near)]);
    expect(told.rows[0]?.effect).toBe('new');
    silent({ ...told, rows: told.rows.map(({ values: _own, title: _title, ...row }) => row) });
    const asked = await inside.read([holding(near)]);
    expect(asked.rows[0]?.findings.map((f) => f.code)).toContain('near_name');
  });

  it('leaves out the vehicle behind it when a company is held by two, and says nothing of it', async () => {
    const row = quarter({ company: FERN, periodEnd: '2025-03-31', revenueLtm: '80000000.00' });
    const reading = await outside.read([row]);
    expect(reading.rows[0]).toMatchObject({
      effect: 'new',
      title: `${FERN} in ${CO_INVEST}, Mar 31, 2025`,
    });
    silent(reading);
    expect(JSON.stringify(reading)).not.toContain(CO_INVEST_TWO);
    await takeAndApprove(outside, [row]);
    expect(await countOf(h, 'mon.quarterly_performance')).toBe(1);
    // For whoever sees both, the other one is still to be added.
    const [both] = (await inside.read([row])).rows;
    expect(both?.effect).toBe('new');
    expect(both?.findings.map((f) => f.code)).toEqual(['every_holder', 'new_for_some']);
  });

  it('keeps a staged row for whoever may read it: outside it is counted and not shown', async () => {
    const rows = [
      mark({ investmentNumber: 'SB-001', asOf: '2024-09-30', value: '21.00' }),
      mark({ investmentNumber: 'SB-002', asOf: '2024-09-30', value: '22.00' }),
    ];
    const staged = await outside.take(rows);
    expect(staged.rows).toHaveLength(1);
    silent(staged);
    await outside.command(staged.id, { command: 'approve' });
    const left = await inside.file(staged.id);
    expect(left.rows.map((row) => [row.title.split(' in ')[0], row.status])).toEqual([
      [CEDAR, 'validated'],
      ['Sample Harbor Foods', 'promoted'],
    ]);
    const done = await inside.command(staged.id, { command: 'approve' });
    expect(done.rows.map((row) => row.status)).toEqual(['promoted', 'promoted']);
    silent(await outside.file(staged.id));
  });

  it('leaves a form about what is behind it for whoever may read it', async () => {
    const before = await countOf(h, 'mon.valuation');
    const sent = await outside.enter({
      kind: 'mark',
      values: { investmentNumber: 'SB-001', asOf: '2024-06-30', value: '31.00' },
    });
    expect(sent.rows).toEqual([]);
    silent(sent);
    expect(await countOf(h, 'mon.valuation')).toBe(before);
    const [row] = (await inside.file(sent.id)).rows;
    expect(row).toMatchObject({ status: 'validated', effect: 'new' });
  });

  it('keeps every list to what the person may read', async () => {
    const kinds: BookKind[] = [
      'holding',
      'mark',
      'statement',
      'cash_flow',
      'quarter',
      'notice',
      'company',
    ];
    await takeAndApprove(inside, [
      {
        kind: 'cash_flow',
        values: { investmentNumber: 'SB-001', date: '2025-01-31', contribution: '5.00' },
      },
      quarter({ investmentNumber: 'SB-001', periodEnd: '2025-03-31', ev: '6.00' }),
      {
        kind: 'notice',
        values: {
          noticeType: 'notice_type.capital_call',
          investmentNumber: 'SB-001',
          vehicle: CO_INVEST,
          issueDate: '2025-06-01',
          dueDate: '2025-06-15',
          amount: '7.00',
        },
      },
      {
        kind: 'statement',
        values: { investmentNumber: 'SB-001', asOf: '2025-03-31', paidIn: '5.00' },
      },
    ]);
    for (const kind of kinds) {
      const all: BookRecordList = await inside.records(kind, '?q=cedar');
      expect([kind, all.items.length > 0]).toEqual([kind, true]);
      const seen = await outside.records(kind, '?q=cedar');
      expect([kind, seen.items]).toEqual([kind, []]);
      silent(await outside.records(kind));
    }
  });

  it('does not let a person outside it change what is behind it by its id', async () => {
    const [record] = (await inside.records('mark', '?q=cedar')).items;
    await outside
      .post('entries', { kind: 'mark', recordId: record?.id ?? '', values: { value: '1.00' } })
      .expect(404);
  });

  it('still lets the person outside it add what is their own', async () => {
    const own = [mark({ investmentNumber: 'SB-003', asOf: '2025-03-31', value: '5100000.00' })];
    expect(effectsOf((await outside.read(own)).rows)).toEqual(['new']);
  });
});

describe('a wall around a sponsor', () => {
  const FOODS = 'Sample Harbor Foods';

  beforeAll(async () => {
    const [sponsor] = (await inside.records('sponsor', '?q=placeholder')).items;
    await wall('Project Shoal', 'sponsor', [sponsor?.id ?? '']);
  });

  const silent = (answer: unknown): void => {
    const text = JSON.stringify(answer);
    for (const word of ['Placeholder', FOODS, 'Trial Birch Clinics', 'SB-002', 'SB-005'])
      expect(text).not.toContain(word);
  };

  it('keeps its funds and what is held with it off every list, as the portfolio page does', async () => {
    const held = investmentPage.parse(
      (await h.http().get('/api/v1/investments').set('authorization', h.as('ops.one')).expect(200))
        .body,
    );
    silent(held);
    for (const kind of ['sponsor', 'fund', 'company', 'holding', 'mark', 'quarter'] as const) {
      const seen = await outside.records(kind);
      silent(seen);
      const all = await inside.records(kind);
      expect([kind, all.items.length > seen.items.length]).toEqual([kind, true]);
    }
  });

  it('is not given away by a name close to one of its funds or companies', async () => {
    const told = await outside.read([
      {
        kind: 'commitment',
        values: {
          vehicle: PROGRAM,
          fund: 'Placeholder Continuation Funds',
          sponsor: 'Example Growth Partners',
          committed: '1.00',
          commitmentDate: '2024-01-31',
        },
      },
      {
        kind: 'holding',
        values: {
          company: 'Sample Harbour Foods',
          vehicle: CO_INVEST,
          sponsor: 'Example Growth Partners',
          asOf: '2025-03-31',
          cost: '1.00',
        },
      },
    ]);
    expect(told.rows.map((row) => row.findings.map((f) => f.code).sort())).toEqual([
      [],
      ['date_first_known', 'deal_type_assumed'],
    ]);
    expect(told.rows.flatMap((row) => row.links.flatMap((link) => link.candidates))).toEqual([]);
  });

  it('keeps a row that names one of its funds from whoever is outside', async () => {
    const rows: GivenRow[] = [
      {
        kind: 'commitment',
        values: {
          vehicle: PROGRAM,
          fund: CONTINUATION_FUND,
          committed: '1.00',
          commitmentDate: '2024-01-31',
        },
      },
      { kind: 'fund', values: { fund: CONTINUATION_FUND, vintage: '2023' } },
      mark({ company: FOODS, vehicle: CO_INVEST, asOf: '2025-03-31', value: '1.00' }),
    ];
    const reading = await outside.read(rows);
    expect(reading.rows).toEqual([]);
    silent(reading);
    expect((await inside.read(rows)).rows).toHaveLength(3);
  });
});
