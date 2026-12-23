import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appRole, commitmentList, investmentPage, problemDetails } from '@pb/contracts';
import type { AppRole, BookKind, BookRecord, BookRecordList, BookValues } from '@pb/contracts';
import { writePdf } from '@pb/pdf';
import { BOOK_KIND_ORDER } from '@pb/validation';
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
  problemsOf,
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

/** A made-up paper of one line, to be drawn. */
const PAPER = {
  fileName: 'Trial notice.pdf',
  contentBase64: Buffer.from(
    writePdf({
      pages: [
        {
          items: [
            { kind: 'text', text: 'Trial notice', x: 72, y: 720, size: 10, font: 'Helvetica' },
          ],
        },
      ],
    }),
  ).toString('base64'),
  from: 1,
};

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
    'POST /book/pages': {
      roles: ['operations', 'deal_team'],
      ok: 200,
      call: async (who) => (await who.post('pages', PAPER)).status,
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
    'POST /book/files/:id/totals': {
      roles: ['operations', 'deal_team', 'approver'],
      ok: 200,
      call: async (who) =>
        (
          await who.post(`files/${await waiting()}/totals`, {
            totals: [{ sheet: 'Sheet 1', measure: 'rows', given: '1' }],
          })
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
    'GET /book/records': {
      roles: ['operations', 'deal_team', 'approver', 'auditor'],
      ok: 200,
      call: async (_who, role) =>
        (
          await h
            .http()
            .get('/api/v1/book/records')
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
async function wall(
  name: string,
  entity: 'investment' | 'sponsor' | 'opportunity',
  ids: string[],
): Promise<void> {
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
      mark({
        investmentNumber: 'SB-950',
        company: CEDAR,
        vehicle: CO_INVEST,
        asOf: '2024-06-30',
        value: '13.00',
      }),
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
    expect(reading.rows.map((row) => row.row)).toEqual([9]);
    expect(reading.findings.map((f) => f.code)).toContain('rows_not_shown');
    silent(reading);
    // Whoever is inside reads them all.
    expect((await inside.read(rows)).rows).toHaveLength(rows.length);
  });

  it('is not given away by the number a commitment behind it goes by', async () => {
    const fund = 'Trial Shelter Fund I';
    await takeAndApprove(inside, [
      {
        kind: 'holding',
        values: {
          company: fund,
          vehicle: PROGRAM,
          sponsor: 'Example Growth Partners',
          dealType: 'deal_type.primary_fund',
          investmentNumber: 'SB-960',
          asOf: '2024-12-31',
          committed: '100.00',
        },
      },
    ]);
    const flow: GivenRow = {
      kind: 'cash_flow',
      values: {
        investmentNumber: 'SB-961',
        fund,
        vehicle: PROGRAM,
        date: '2025-03-31',
        contribution: '1.00',
      },
    };
    const said = [
      `Sheet 1 2: Investment number SB-961 is not on record. ${fund} for ${PROGRAM} is SB-960: use that number, or leave it out.`,
    ];
    expect(problemsOf((await outside.read([flow])).rows)).toEqual(said);
    await wall('Project Breakwater', 'investment', [await idOf('SB-960')]);
    expect(problemsOf((await inside.read([flow])).rows)).toEqual(said);
    expect((await outside.read([flow])).rows).toEqual([]);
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
    // Nor by one that is the same but for its legal form, which is settled by rule for the others.
    const form = await outside.read([holding(`${CEDAR}, Inc.`)]);
    expect(form.rows[0]?.effect).toBe('new');
    expect(form.rows[0]?.findings.map((f) => f.code)).not.toContain('legal_form');
    const known = await inside.read([holding(`${CEDAR}, Inc.`)]);
    expect(known.rows[0]?.findings.map((f) => f.code)).toContain('legal_form');
  });

  it('is not given away by a name that is taken: it says no more than that it cannot be used', async () => {
    const form = {
      kind: 'company' as const,
      values: { company: 'Sample Harbor Foods', alsoKnownAs: CEDAR },
    };
    const told = problemDetails.parse((await outside.post('entries', form).expect(400)).body);
    expect(told.errors?.map((e) => e.message)).toEqual([
      `The name "${CEDAR}" cannot be used here. Leave it out.`,
    ]);
    const asked = problemDetails.parse((await inside.post('entries', form).expect(400)).body);
    expect(asked.errors?.[0]?.message).toContain(`is the name of ${CEDAR}`);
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

  it('keeps a question that names what is behind it for whoever is inside', async () => {
    const holding = (values: BookValues): GivenRow => ({
      kind: 'holding',
      values: { asOf: '2025-03-31', cost: '1.00', ...values },
    });
    const questions: [code: string, row: GivenRow][] = [
      ['near_name', holding({ company: 'Trial Cedar Holding', vehicle: CO_INVEST })],
      ['which_vehicle', mark({ company: FERN, asOf: '2024-12-31', value: '2.00' })],
      [
        'number_of_another',
        mark({
          investmentNumber: 'SB-001',
          company: 'Sample Harbor Foods',
          asOf: '2024-12-31',
          value: '3.00',
        }),
      ],
      [
        'near_number',
        holding({ investmentNumber: 'SB-044', company: FERN, vehicle: CO_INVEST_TWO }),
      ],
      [
        'no_investment',
        mark({
          investmentNumber: 'SB-045',
          company: FERN,
          vehicle: CO_INVEST_TWO,
          asOf: '2024-12-31',
          value: '4.00',
        }),
      ],
      ['name_taken', { kind: 'company', values: { company: FERN, alsoKnownAs: CEDAR } }],
    ];
    const asked = await inside.take(questions.map(([, row]) => row));
    expect(asked.rows.map((row) => row.findings.map((f) => f.code))).toEqual(
      questions.map(([code]) => expect.arrayContaining([code]) as string[]),
    );
    const seen = await outside.file(asked.id);
    expect(seen.rows).toEqual([]);
    silent(seen);
    // The same file added by someone outside answers none of them.
    const again = await outside.take(questions.map(([, row]) => row));
    expect(again).toMatchObject({ id: asked.id, duplicate: true, rows: [] });
    expect((await inside.file(asked.id)).rows).toEqual(asked.rows);
  });

  it('is not given away by a question whose every answer is behind it: the row waits for whoever is inside', async () => {
    const values = { company: FERN, vehicle: CO_INVEST_TWO, asOf: '2024-12-31' };
    const second: GivenRow = {
      kind: 'holding',
      values: { ...values, investmentNumber: 'SB-014', cost: '1.00' },
    };
    const notShown = async (row: GivenRow): Promise<void> => {
      const told = await outside.read([row]);
      expect(told.rows).toEqual([]);
      expect(told.findings.map((f) => f.code)).toContain('rows_not_shown');
    };
    await notShown(second);
    await takeAndApprove(inside, [second], {
      names: [{ party: 'investment', name: 'SB-014', recordId: null }],
    });
    await wall('Project Jetty', 'investment', [await idOf('SB-014')]);
    const which = mark({ ...values, value: '2.00' });
    expect((await inside.read([which])).rows[0]?.findings[0]?.message).toContain(
      'SB-004 and SB-014',
    );
    await notShown(which);
  });

  it('is not given away by the investment that proves how a ledger writes its signs', async () => {
    const of = (investmentNumber: string, date: string, amount: string): GivenRow => ({
      kind: 'cash_flow',
      values: { investmentNumber, date, amount },
    });
    // SB-004 was made on Sep 29, 2023: what is written for that day is what was paid.
    const ledger = [
      of('SB-004', '2023-09-29', '5000000.00'),
      of('SB-002', '2025-01-31', '-75000.00'),
    ];
    const reading = await outside.read(ledger);
    expect(reading.rows.map((row) => row.values.flowType)).toEqual(['flow_type.distribution']);
    const seen = await outside.file((await inside.take(ledger)).id);
    expect(seen.rows).toHaveLength(1);
    for (const answer of [reading, seen]) {
      silent(answer);
      expect(JSON.stringify(answer)).not.toContain(CO_INVEST_TWO);
    }
  });

  it('is not given away by the same money on record under it', async () => {
    const paid = { date: '2024-08-30', contribution: '310000.00' };
    const call = {
      noticeType: 'notice_type.capital_call',
      vehicle: CO_INVEST,
      issueDate: '2025-05-12',
      dueDate: '2025-05-27',
      amount: '320000.00',
    };
    await takeAndApprove(inside, [
      { kind: 'cash_flow', values: { investmentNumber: 'SB-001', ...paid } },
      { kind: 'notice', values: { company: CEDAR, ...call } },
    ]);
    // The two again, for an investment in the same vehicle that anyone may read.
    const told = await outside.read([
      { kind: 'cash_flow', values: { investmentNumber: 'SB-002', ...paid } },
      { kind: 'notice', values: { company: 'Sample Harbor Foods', ...call } },
    ]);
    expect(told.rows.map((row) => [row.effect, row.findings.map((f) => f.code)])).toEqual([
      ['new', []],
      ['new', []],
    ]);
    silent(told);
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
      'fund_holding',
    ];
    await takeAndApprove(inside, [
      { kind: 'fund_holding', values: { fund: FUND_FOUR, company: CEDAR } },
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

  it('counts for each person what their own lists hold', async () => {
    const counted: Record<string, Record<string, number>> = {};
    for (const [name, who] of Object.entries({ inside, outside })) {
      const listed: Record<string, number> = {};
      for (const kind of BOOK_KIND_ORDER) {
        const list = await who.records(kind, '?limit=200');
        expect([kind, list.nextCursor]).toEqual([kind, null]);
        listed[kind] = list.items.length;
      }
      counted[name] = Object.fromEntries(
        (await who.counts()).map(({ kind, count }) => [kind, count]),
      );
      expect(counted[name]).toEqual(listed);
    }
    expect(counted.outside?.holding).toBeLessThan(counted.inside?.holding ?? 0);
    expect(counted.outside?.mark).toBeLessThan(counted.inside?.mark ?? 0);
  });

  it('does not let a person outside it change what is behind it by its id', async () => {
    const [record] = (await inside.records('mark', '?q=cedar')).items;
    await outside
      .post('entries', { kind: 'mark', recordId: record?.id ?? '', values: { value: '1.00' } })
      .expect(404);
  });

  it('leaves a fund with its sponsor until someone who reads its deals moves it', async () => {
    const sponsor = 'Example Growth Partners';
    await takeAndApprove(inside, [
      {
        kind: 'deal',
        values: {
          name: 'Project Example Lantern',
          fund: 'Trial Beacon Fund I',
          sponsor,
          receivedDate: '2025-05-30',
        },
      },
    ]);
    const [deal] = (await inside.records('deal', '?q=lantern')).items;
    await wall('Project Lamp', 'opportunity', [deal?.id ?? '']);
    const fund = async (): Promise<BookRecord | undefined> =>
      (await outside.records('fund', '?q=beacon')).items[0];
    const sent = await outside.enter({
      kind: 'fund',
      recordId: (await fund())?.id ?? '',
      values: { sponsor: 'Placeholder Capital' },
    });
    expect(sent.rows).toEqual([]);
    expect(JSON.stringify(sent)).not.toContain('Lantern');
    expect((await fund())?.values.sponsor).toBe(sponsor);
    await inside.command(sent.id, { command: 'approve' });
    expect((await fund())?.values.sponsor).toBe('Placeholder Capital');
    const [followed] = (await inside.records('deal', '?q=lantern')).items;
    expect(followed?.values.sponsor).toBe('Placeholder Capital');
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

  it('keeps a question that names one of its funds for whoever is inside', async () => {
    await takeAndApprove(inside, [
      {
        kind: 'contact',
        values: {
          sponsor: 'Placeholder Capital',
          fullName: 'Ada Sample',
          email: 'ada@example.test',
        },
      },
    ]);
    const other = 'Example Growth Partners';
    const questions: [code: string, row: GivenRow][] = [
      [
        'near_name',
        {
          kind: 'commitment',
          values: {
            vehicle: PROGRAM,
            fund: 'Placeholder Continuation Funds',
            committed: '1.00',
            commitmentDate: '2024-01-31',
          },
        },
      ],
      [
        'contact_of_another',
        {
          kind: 'contact',
          values: { sponsor: other, fullName: 'Ada Sample', email: 'ada@example.test' },
        },
      ],
      ['fund_of_another', { kind: 'fund', values: { fund: CONTINUATION_FUND, sponsor: other } }],
    ];
    const asked = await inside.take(questions.map(([, row]) => row));
    expect(asked.rows.map((row) => row.findings.map((f) => f.code))).toEqual(
      questions.map(([code]) => expect.arrayContaining([code]) as string[]),
    );
    const seen = await outside.file(asked.id);
    expect(seen.rows).toEqual([]);
    silent(seen);
  });

  it('stands around every row of an investment the file opens, also when its own row has a problem', async () => {
    const REEF = { company: 'Sample Reef Dental', vehicle: CO_INVEST };
    const rows = (cost: string): GivenRow[] => [
      { kind: 'holding', values: { ...REEF, sponsor: 'Placeholder Capital', cost } },
      { kind: 'cash_flow', values: { ...REEF, date: '2024-01-31', contribution: '4000000.00' } },
      mark({ ...REEF, asOf: '2025-03-31', value: '5000000.00' }),
      quarter({ company: REEF.company, periodEnd: '2025-03-31', revenueLtm: '1000000.00' }),
      // Another investment the same vehicle is given has nothing to do with it.
      {
        kind: 'holding',
        values: { company: 'Sample Shell Foods', vehicle: CO_INVEST, cost: '1.00' },
      },
    ];
    for (const cost of ['4000000.00', '-4000000.00']) {
      const { id } = await inside.take(rows(cost));
      expect((await inside.file(id)).rows).toHaveLength(5);
      const seen = await outside.file(id);
      expect(seen.rows.map((row) => row.title)).toEqual([`Sample Shell Foods in ${CO_INVEST}`]);
      expect(JSON.stringify(seen)).not.toContain(REEF.company);
    }
  });

  it('is not given away by the address of a person at a sponsor behind it', async () => {
    const other = 'Example Growth Partners';
    await takeAndApprove(outside, [
      {
        kind: 'contact',
        values: { sponsor: other, fullName: 'Bo Trial', email: 'bo@example.test' },
      },
    ]);
    const [bo] = (await outside.records('contact', '?q=trial')).items;
    const form = {
      kind: 'contact' as const,
      recordId: bo?.id ?? '',
      values: { email: 'ada@example.test' },
    };
    const said = async (who: BookAs): Promise<string | undefined> =>
      problemDetails.parse((await who.post('entries', form).expect(400)).body).errors?.[0]?.message;
    expect(await said(outside)).toBe('This email address cannot be used here.');
    expect(await said(inside)).toBe('Another contact on record has this email address.');
  });
});

describe('a wall put up around what a file has opened', () => {
  const DUNE = 'Sample Dune Partners';
  const rows: GivenRow[] = [
    ...['Trial Willow Freight', 'Trial Aspen Dental'].map((company, i): GivenRow => ({
      kind: 'holding',
      values: {
        investmentNumber: `SB-03${i}`,
        company,
        vehicle: CO_INVEST,
        sponsor: DUNE,
        dealType: 'deal_type.co_invest_equity',
        entryDate: '2024-01-31',
        asOf: '2025-03-31',
        cost: '3.00',
      },
    })),
    mark({ investmentNumber: 'SB-030', asOf: '2025-03-31', value: '4.00' }),
    {
      kind: 'commitment',
      values: {
        vehicle: PROGRAM,
        fund: 'Sample Dune Fund I',
        sponsor: DUNE,
        committed: '5.00',
        commitmentDate: '2024-02-29',
      },
    },
    {
      kind: 'deal',
      values: {
        name: 'Project Example Kelp',
        sponsor: DUNE,
        dealType: 'deal_type.co_invest_equity',
        receivedDate: '2025-05-30',
      },
    },
    { kind: 'sponsor', values: { sponsor: 'Sample Reef Partners' } },
  ];
  let fileId = '';
  const kindsSeen = async (): Promise<string[]> =>
    (await outside.file(fileId)).rows.map((row) => row.kind);
  const ids = async (sql: string): Promise<string[]> =>
    (await h.runtime.db.query<{ id: string }>(sql)).map(({ id }) => id);

  beforeAll(async () => {
    fileId = (await takeAndApprove(outside, rows)).id;
  });

  it('stands around the rows of the file too, whatever it is about', async () => {
    expect(await kindsSeen()).toEqual(rows.map((row) => row.kind));
    await wall('Project Cove', 'investment', [await idOf('SB-030')]);
    expect(await kindsSeen()).toEqual(['holding', 'commitment', 'deal', 'sponsor']);
    expect(JSON.stringify(await outside.file(fileId))).not.toContain('Willow');
    await wall(
      'Project Inlet',
      'investment',
      await ids(
        "select c.position_id as id from core.commitment c join core.sponsor_fund f on f.id = c.sponsor_fund_id where f.name = 'Sample Dune Fund I'",
      ),
    );
    expect(await kindsSeen()).toEqual(['holding', 'deal', 'sponsor']);
    await wall(
      'Project Sound',
      'opportunity',
      await ids("select id from deal.opportunity where name = 'Project Example Kelp'"),
    );
    expect(await kindsSeen()).toEqual(['holding', 'sponsor']);
    await wall(
      'Project Strait',
      'sponsor',
      await ids(`select id from core.sponsor where name = '${DUNE}'`),
    );
    expect(await kindsSeen()).toEqual(['sponsor']);
    expect((await inside.file(fileId)).rows).toHaveLength(rows.length);
  });

  it('leaves out a sheet none of whose rows may be read, and what stood for a whole sheet', async () => {
    const [heath, moor] = ['Trial Heath Dental', 'Trial Moor Freight'].map(
      (company, i): GivenRow => ({
        kind: 'holding',
        // Many books keep a sheet for each company, by its name.
        sheet: company,
        values: {
          investmentNumber: `SB-09${i}`,
          company,
          vehicle: CO_INVEST,
          sponsor: 'Sample Heath Partners',
          dealType: 'deal_type.co_invest_equity',
          entryDate: '2024-01-31',
          asOf: '2025-03-31',
          cost: '3.00',
        },
      }),
    ) as [GivenRow, GivenRow];
    const fixed = [{ field: 'company', value: 'Trial Heath Dental', from: 'cell A1' }];
    const { id } = await outside.take({ rows: [heath, moor], fixed });
    await outside.command(id, { command: 'approve' });
    const sheetsFor = async (who: BookAs) =>
      (await who.file(id)).sheets.map((sheet) => [sheet.name, sheet.fixed]);
    const whole = [
      [heath.sheet, fixed],
      [moor.sheet, fixed],
    ];
    expect(await sheetsFor(outside)).toEqual(whole);
    await wall('Project Lagoon', 'investment', [await idOf('SB-090')]);
    expect(await sheetsFor(outside)).toEqual([[moor.sheet, []]]);
    expect(JSON.stringify(await outside.file(id))).not.toContain('Heath Dental');
    expect(await sheetsFor(inside)).toEqual(whole);
  });

  it('leaves no cell of the file in what its sheets were read as', async () => {
    const [seen] = (await outside.file(fileId)).sheets;
    expect(seen?.columns.map((column) => column.samples)).toEqual([[]]);
    expect(seen?.skipped.map((row) => row.text)).toEqual(['']);
    const [whole] = (await inside.file(fileId)).sheets;
    expect(whole?.columns.map((column) => column.samples)).toEqual([['a sample']]);
  });
});
