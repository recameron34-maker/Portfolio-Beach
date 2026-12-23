import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { USEFUL_NEEDS, appRole, commitmentList, investmentPage, missingData } from '@pb/contracts';
import type { AppRole, BookNeed, MissingData, MissingItem } from '@pb/contracts';
import {
  CLIENT,
  CLIENT_FUND,
  CO_INVEST,
  FUND_FOUR,
  FUND_THREE,
  PROGRAM,
  bookAs,
  rowsReader,
  takeAndApprove,
} from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * What is missing, where it is not one plain gap (docs/04 M1, decision 0041 D17): a position that
 * nothing was paid into yet, one that was sold, a value on its way through its approvals, a
 * statement that says one thing and leaves another out; and who is told what.
 */

const AS_OF = '2025-06-30';
const Q1 = '2025-03-31';
const ENTRY = '2022-05-31';
const ENTRY_QUARTER = '2022-06-30';
const FUND_SIX = 'Example Growth Partners VI';
const OTHER_CLIENT = 'Sample Foundation';
const OTHER_FUND = 'Sample Orchard Fund I';

const NEW = 'Trial Alder Holdings';
const SOLD = 'Trial Birch Clinics';
const OPEN_MARK = 'Trial Cedar Foods';
const SHORT = 'Trial Dune Logistics';
const LATE_CALL = 'Trial Elder Software';
const SILENT = 'Trial Fern Dental';

let h: Harness;
let ops: BookAs;
const ROLES = appRole.options.filter((role) => role !== 'service');
const only = (role: AppRole): string => `only.${role}`;
const CLIENT_ID = randomUUID();
/** Investor relations for the first client alone. */
const ENTITLED = 'ir.entitled';

const co = (number: string, company: string) => ({
  investmentNumber: number,
  company,
  vehicle: CO_INVEST,
  sponsor: 'Example Growth Partners',
});
const FIGURES = {
  revenueLtm: '60000000.00',
  ebitdaLtm: '12000000.00',
  ev: '120000000.00',
  netDebt: '40000000.00',
};
const holding = (number: string, company: string, values: GivenRow['values']): GivenRow => ({
  kind: 'holding',
  values: {
    ...co(number, company),
    dealType: 'deal_type.co_invest_equity',
    entryDate: ENTRY,
    asOf: Q1,
    ...values,
  },
});
const payment = (values: GivenRow['values']): GivenRow => ({
  kind: 'cash_flow',
  values: { flowType: 'flow_type.contribution', date: ENTRY, amount: '10000000.00', ...values },
});
const commitment = (values: GivenRow['values']): GivenRow => ({
  kind: 'commitment',
  values: {
    vehicle: PROGRAM,
    sponsor: 'Example Growth Partners',
    committed: '20000000.00',
    commitmentDate: '2023-01-15',
    ...values,
  },
});

const book: readonly GivenRow[] = [
  { kind: 'vehicle', values: { vehicle: CO_INVEST, vehicleType: 'vehicle_type.co_invest' } },
  { kind: 'vehicle', values: { vehicle: PROGRAM, vehicleType: 'vehicle_type.primary_program' } },
  // Agreed and not funded: nothing was paid, nothing is stated, nothing is worth anything yet.
  holding('ED-001', NEW, { committed: '12000000.00' }),
  // Sold: worth nothing since, and measured to the last quarter it was held.
  holding('ED-002', SOLD, { committed: '12000000.00', exitDate: '2024-12-31' }),
  payment({ investmentNumber: 'ED-002' }),
  payment({
    investmentNumber: 'ED-002',
    flowType: 'flow_type.distribution',
    date: '2024-12-31',
    amount: '25000000.00',
  }),
  ...[
    { periodEnd: ENTRY_QUARTER, atEntry: 'true' },
    { periodEnd: '2024-09-30', atEntry: null },
  ].map((values): GivenRow => ({
    kind: 'quarter',
    values: { investmentNumber: 'ED-002', ...FIGURES, ...values },
  })),
  // Paid for, with a valuation that is opened below and not Locked.
  holding('ED-003', OPEN_MARK, { committed: '12000000.00' }),
  payment({ investmentNumber: 'ED-003' }),
  // What its schedule says was paid in is on record, and what it says came back is not.
  holding('ED-004', SHORT, {
    paidIn: '10000000.00',
    distributions: '2000000.00',
    value: '14000000.00',
  }),
  payment({ investmentNumber: 'ED-004' }),
  // Valued before its first payment on record: what was paid before is not there.
  holding('ED-005', LATE_CALL, { asOf: '2023-06-30', value: '9000000.00' }),
  payment({ investmentNumber: 'ED-005', date: '2024-02-15', amount: '1000000.00' }),
  // Its schedule counts a payment that is not on record, and does not say what came back.
  holding('ED-006', SILENT, { paidIn: '12000000.00', value: '15000000.00' }),
  payment({ investmentNumber: 'ED-006' }),
  // A manager's statement leaves out what came back.
  commitment({ fund: FUND_FOUR }),
  {
    kind: 'statement',
    values: {
      vehicle: PROGRAM,
      fund: FUND_FOUR,
      asOf: Q1,
      paidIn: '15000000.00',
      unfunded: '5000000.00',
      value: '18000000.00',
    },
  },
  // Nothing was called of either of these yet: one says so, the other says nothing.
  commitment({ fund: FUND_THREE }),
  {
    kind: 'statement',
    values: { vehicle: PROGRAM, fund: FUND_THREE, asOf: Q1, paidIn: '0.00', value: '0.00' },
  },
  commitment({ fund: FUND_SIX }),
  // A client's own accounts: a value alone, and what was paid in alone.
  commitment({ fund: CLIENT_FUND, client: CLIENT }),
  {
    kind: 'statement',
    values: {
      vehicle: PROGRAM,
      fund: CLIENT_FUND,
      client: CLIENT,
      asOf: Q1,
      value: '4300000.00',
    },
  },
  commitment({ fund: OTHER_FUND, client: OTHER_CLIENT }),
  {
    kind: 'statement',
    values: {
      vehicle: PROGRAM,
      fund: OTHER_FUND,
      client: OTHER_CLIENT,
      asOf: Q1,
      paidIn: '4000000.00',
      distributions: '0.00',
    },
  },
  ...[CLIENT, OTHER_CLIENT].map((client): GivenRow => ({
    kind: 'client_commitment',
    values: {
      client,
      vehicle: PROGRAM,
      committed: '25000000.00',
      commitmentDate: '2022-06-30',
    },
  })),
];

const read = async (path: string, who = 'ops.one', asOf = AS_OF): Promise<unknown> =>
  (
    await h
      .http()
      .get(`/api/v1${path}`)
      .query({ asOf, ...(path === '/investments' ? { limit: 200 } : {}) })
      .set('authorization', h.as(who))
      .expect(200)
  ).body;
const missing = async (who?: string, asOf?: string): Promise<MissingData> =>
  missingData.parse(await read('/data/missing', who, asOf));
const countsOf = ({ lines }: MissingData): Partial<Record<BookNeed, string>> =>
  Object.fromEntries(lines.map(({ need, has, of }) => [need, `${has} of ${of}`]));
const itemOf = ({ gaps }: MissingData, need: BookNeed, name: string): MissingItem | undefined =>
  gaps.find((gap) => gap.need === need)?.items.find((item) => item.name === name);
const needsOf = ({ gaps }: MissingData, name: string): BookNeed[] =>
  gaps.filter(({ items }) => items.some((item) => item.name === name)).map(({ need }) => need);

let data: MissingData;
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
        id: randomUUID(),
        externalId: ENTITLED,
        displayName: 'Test entitled',
        email: 'entitled@portfolio-beach.example',
        roles: ['investor_relations' as const],
        clientIds: [CLIENT_ID],
      },
    ],
  });
  await h.runtime.db.query('insert into core.client (id, name) values ($1, $2)', [
    CLIENT_ID,
    CLIENT,
  ]);
  ops = bookAs(h, 'ops.one');
  await takeAndApprove(ops, book);
  const [opened] = await h.runtime.db.query<{ id: string }>(
    `select id from core.investment where investment_number = 'ED-003'`,
  );
  await h
    .http()
    .post('/api/v1/valuations')
    .set('authorization', h.as('ops.one'))
    .set('idempotency-key', randomUUID())
    .send({
      investmentId: opened?.id,
      periodEnd: Q1,
      method: 'valuation_method.market_multiple',
      fairValue: '15000000.00',
    })
    .expect(201);
  data = await missing();
}, 90_000);
afterAll(async () => {
  await h.close();
});

describe('what a position needs that is new, sold or half known', () => {
  it('asks a position nothing was paid into for its payment and its value, and for nothing it cannot have', () => {
    expect(itemOf(data, 'payments', NEW)).toMatchObject({
      why: 'No payment is on record.',
      holdsBack: ['paid_in', 'received', 'multiple', 'irr', 'holding_period'],
      record: { kind: 'cash_flow', values: { flowType: 'flow_type.contribution' } },
    });
    expect(itemOf(data, 'value', NEW)).toMatchObject({ why: null, record: { kind: 'mark' } });
    // What came back is asked only of what something was paid into.
    expect(itemOf(data, 'received', NEW)).toBeUndefined();
  });

  it('has nothing to ask of one that was sold but its base case and its company', () => {
    expect(needsOf(data, SOLD).sort()).toEqual(['base_case', 'company']);
  });

  it('names a valuation that is not Locked, which its own approvals finish and no form does', () => {
    expect(itemOf(data, 'value', OPEN_MARK)).toMatchObject({
      why: 'The valuation for Mar 31, 2025 is not Locked yet.',
      holdsBack: ['value', 'multiple', 'irr'],
      record: null,
    });
  });

  it('asks for a payment of the one total that some is missing of', async () => {
    const asked = (flowType: string) => ({ missing: ['date', 'amount'], values: { flowType } });
    expect(itemOf(data, 'payments', SHORT)).toMatchObject({
      why: 'What was received is known as a total only, from the schedule of Mar 31, 2025.',
      holdsBack: ['irr'],
      record: asked('flow_type.distribution'),
    });
    expect(itemOf(data, 'payments', SILENT)).toMatchObject({
      why: 'What was paid in is known as a total only, from the schedule of Mar 31, 2025.',
      holdsBack: ['irr'],
      record: asked('flow_type.contribution'),
    });
    // Before the day of the schedule its word shows the same, and leaves the figures open.
    const before = await missing('ops.one', '2025-01-31');
    expect(itemOf(before, 'payments', SHORT)).toMatchObject({
      why: 'The statement of Mar 31, 2025 says that more was received than is on record.',
      record: asked('flow_type.distribution'),
    });
    // Something was paid in before the first value, whatever is on record since.
    expect(itemOf(data, 'payments', LATE_CALL)).toMatchObject({
      why: 'No payment is on record on or before the Locked valuation for Jun 30, 2023.',
      holdsBack: ['paid_in', 'received', 'multiple', 'irr'],
      record: asked('flow_type.contribution'),
    });
  });

  it('asks a company for no quarter that ended before it was bought', async () => {
    const quarterOf = async (asOf: string) => {
      const then = await missing('ops.one', asOf);
      return { asked: itemOf(then, 'quarter', NEW) !== undefined, has: countsOf(then).quarter };
    };
    // Bought on May 31, 2022: no quarter ended since, so the line is of nobody, and one has on Jun 30.
    expect(await quarterOf('2022-06-29')).toEqual({ asked: false, has: undefined });
    expect(await quarterOf('2022-06-30')).toEqual({ asked: true, has: '0 of 6' });
    // The one it is measured from is asked for all the same.
    expect(itemOf(await missing('ops.one', '2022-06-29'), 'entry_quarter', NEW)).toBeDefined();
  });

  it('says that a quarter at entry is later than the day asked about', async () => {
    const early = await missing('ops.one', '2022-06-15');
    expect(itemOf(early, 'entry_quarter', SOLD)).toMatchObject({
      why: 'Its quarter at entry is to Jun 30, 2022, after Jun 15, 2022.',
      record: null,
    });
  });
});

describe('what a commitment needs', () => {
  it('has what a statement says, a call of nothing among it', () => {
    // Nothing that a figure waits for: what is left is only useful.
    expect(needsOf(data, FUND_THREE)).toEqual(['fund_terms']);
    expect(itemOf(data, 'payments', FUND_SIX)).toMatchObject({
      why: 'No payment is on record.',
      holdsBack: ['paid_in', 'received', 'multiple', 'irr', 'holding_period', 'unfunded'],
    });
    // The manager's statement gives its value with what was paid in, be it nothing at all.
    expect(itemOf(data, 'value', FUND_SIX)?.record).toMatchObject({
      kind: 'statement',
      missing: ['asOf', 'value', 'paidIn', 'distributions'],
    });
    expect(needsOf(data, FUND_SIX)).toEqual(['payments', 'value', 'fund_terms']);
  });

  it('completes the statement that leaves out what was received', async () => {
    const item = itemOf(data, 'received', FUND_FOUR)!;
    expect(item).toMatchObject({
      why: 'The statement of Mar 31, 2025 does not say what was received.',
      record: {
        kind: 'statement',
        id: expect.any(String),
        values: { fund: FUND_FOUR, asOf: Q1, paidIn: '15000000.00', distributions: null },
        missing: ['distributions'],
      },
    });
    const { kind, id, values } = item.record!;
    await ops.enter({ kind, recordId: id!, shown: values, values: { distributions: '0.00' } });
    expect(itemOf(await missing(), 'received', FUND_FOUR)).toBeUndefined();
  });

  it("asks of a client's own what its statement leaves out, and says which one", () => {
    expect(itemOf(data, 'payments', CLIENT_FUND)).toMatchObject({
      clientName: CLIENT,
      why: 'The statement of Mar 31, 2025 gives a value and not what was paid in.',
      record: { kind: 'cash_flow', values: { client: CLIENT, fund: CLIENT_FUND } },
    });
    expect(itemOf(data, 'value', CLIENT_FUND)).toBeUndefined();
    expect(itemOf(data, 'value', OTHER_FUND)).toMatchObject({
      record: { kind: 'statement', id: null, missing: ['asOf', 'value'] },
    });
  });
});

describe('who is told what', () => {
  it('answers every role, with a client only for those who may see that one', async () => {
    const named: Record<string, string[]> = {};
    for (const who of [...ROLES.map(only), ENTITLED]) {
      const words = JSON.stringify(await missing(who));
      expect(words).toContain(SHORT);
      named[who] = [CLIENT, OTHER_CLIENT].filter((client) => words.includes(client));
    }
    const everyone = [CLIENT, OTHER_CLIENT];
    expect(named).toEqual({
      'only.viewer': [],
      'only.deal_team': everyone,
      'only.operations': everyone,
      'only.approver': everyone,
      'only.investor_relations': [],
      'only.platform_admin': [],
      'only.auditor': everyone,
      [ENTITLED]: [CLIENT],
    });
  });

  it('counts the companies without a class for those who read classes alone', async () => {
    const counted: Record<string, string | undefined> = {};
    for (const role of ROLES) counted[role] = countsOf(await missing(only(role))).securities;
    // The one that was sold is not among them.
    expect(counted).toEqual({
      viewer: undefined,
      deal_team: '0 of 5',
      operations: '0 of 5',
      approver: '0 of 5',
      investor_relations: undefined,
      platform_admin: undefined,
      auditor: '0 of 5',
    });
  });

  it("counts a client's own accounts for those people alone", async () => {
    expect(countsOf(data)).toMatchObject({ value: '7 of 11', client_share: '0 of 2' });
    expect(countsOf(await missing(ENTITLED))).toMatchObject({
      value: '7 of 10',
      client_share: '0 of 1',
    });
    const counts = countsOf(await missing(only('viewer')));
    expect(counts).toMatchObject({ value: '6 of 9', commitment_amount: '3 of 3' });
    expect(counts.client_share).toBeUndefined();
  });

  it('answers nobody without a sign-in, and no question it does not know', async () => {
    await h.http().get('/api/v1/data/missing').expect(401);
    for (const query of ['asOf=2025-02-30', 'investmentId=1'])
      await h
        .http()
        .get(`/api/v1/data/missing?${query}`)
        .set('authorization', h.as('ops.one'))
        .expect(400);
  });
});

describe('a position that was sold', () => {
  const UNPAID = 'Trial Juniper Tools';

  it('lacks what the sale brought once 90 days have passed, and nothing that is on record', async () => {
    await takeAndApprove(ops, [
      holding('ED-009', UNPAID, {
        entryDate: null,
        exitDate: '2025-03-14',
        asOf: '2024-12-31',
        value: '14000000.00',
      }),
      payment({ investmentNumber: 'ED-009' }),
    ]);
    // Its last value stands while the money may be on its way.
    const before = await missing('ops.one', Q1);
    for (const need of ['value', 'payments', 'received', 'entry_date'] as const)
      expect(itemOf(before, need, UNPAID), need).toBeUndefined();

    const now = await missing();
    for (const need of ['value', 'received', 'entry_date'] as const)
      expect(itemOf(now, need, UNPAID), need).toBeUndefined();
    expect(itemOf(now, 'payments', UNPAID)).toMatchObject({
      since: ENTRY,
      why: 'What was received for the sale on Mar 14, 2025 is not on record.',
      holdsBack: ['received', 'multiple', 'irr'],
      record: {
        kind: 'cash_flow',
        values: { investmentNumber: 'ED-009', flowType: 'flow_type.distribution', amount: null },
        missing: ['date', 'amount'],
      },
    });
  });

  it('lacks nothing once a value of zero says that nothing came', async () => {
    await takeAndApprove(ops, [
      { kind: 'mark', values: { investmentNumber: 'ED-009', asOf: Q1, value: '0.00' } },
    ]);
    const now = await missing();
    for (const need of ['value', 'payments', 'received'] as const)
      expect(itemOf(now, need, UNPAID), need).toBeUndefined();
  });

  it('lacks what was paid for it where nothing is on record by its day, and is no part of a multiple', async () => {
    // A list of old investments gives the two dates of each, and no figure.
    const OLD = 'Trial Rowan Works';
    await takeAndApprove(ops, [
      holding('ED-011', OLD, { entryDate: '2019-05-06', exitDate: '2024-05-31', asOf: null }),
    ]);
    const page = investmentPage.parse(await read('/investments')).items;
    expect(page.find(({ companyName }) => companyName === OLD)).toMatchObject({
      invested: null,
      distributions: null,
      nav: '0',
      grossMoic: null,
      irrFlag: 'payments_missing',
      payments: 'missing',
    });
    expect(itemOf(await missing(), 'payments', OLD)).toMatchObject({
      why: 'No payment is on record on or before the sale on May 31, 2024.',
      holdsBack: ['paid_in', 'received', 'multiple', 'irr'],
      record: {
        kind: 'cash_flow',
        values: { investmentNumber: 'ED-011', flowType: 'flow_type.contribution', amount: null },
        missing: ['date', 'amount'],
      },
    });
  });
});

describe('something nobody dated', () => {
  it('is said to be held since the day its page gives, and since no day where its page has none', async () => {
    const FEE_FIRST = 'Trial Linden Labs';
    const OWN_FUND = 'Sample Meadow Fund I';
    const own = { vehicle: PROGRAM, fund: OWN_FUND, client: CLIENT };
    await takeAndApprove(ops, [
      holding('ED-010', FEE_FIRST, { entryDate: null, committed: '12000000.00' }),
      payment({
        investmentNumber: 'ED-010',
        flowType: 'flow_type.fee',
        date: '2024-05-14',
        amount: '100000.00',
      }),
      payment({ investmentNumber: 'ED-010', date: '2024-08-30' }),
      commitment({ ...own, sponsor: 'Sample Meadow Partners', commitmentDate: null }),
      payment({ ...own, date: '2024-02-15', amount: '4000000.00' }),
    ]);
    const now = await missing();
    const page = investmentPage.parse(await read('/investments')).items;
    expect(page.find(({ companyName }) => companyName === FEE_FIRST)).toMatchObject({
      entryDate: '2024-05-14',
      entryDateKnown: true,
    });
    expect(itemOf(now, 'value', FEE_FIRST)).toMatchObject({ since: '2024-05-14' });
    // A first call is not the day the commitment was made, which nobody gave.
    const list = commitmentList.parse(await read('/commitments')).items;
    expect(list.find(({ sponsorFundName }) => sponsorFundName === OWN_FUND)).toMatchObject({
      commitmentDateKnown: false,
    });
    expect(itemOf(now, 'value', OWN_FUND)).toMatchObject({ clientName: CLIENT, since: null });
  });
});

describe('the classes of a company', () => {
  it('are asked for while it is held, and no longer once one of them is on record', async () => {
    // Held on that day, and sold at the end of the year.
    const then = await missing('ops.one', '2024-06-30');
    expect(itemOf(then, 'securities', SOLD)).toBeDefined();
    expect(itemOf(data, 'securities', SOLD)).toBeUndefined();

    const { kind, values } = itemOf(data, 'securities', SHORT)!.record!;
    const known = Object.entries(values).filter(([, value]) => value !== null);
    await ops.enter({
      kind,
      values: {
        ...Object.fromEntries(known),
        securityClass: 'Series A Preferred',
        securityType: 'security_type.preferred',
        sharesHeld: '500000',
        cost: '10000000.00',
      },
    });
    const after = await missing();
    // Six of the nine are held still: the other three were sold.
    expect(countsOf(after).securities).toBe('1 of 6');
    expect(itemOf(after, 'securities', SHORT)).toBeUndefined();
    // What is only useful comes after everything that is needed.
    expect(new Set(after.gaps.slice(-3).map(({ need }) => need))).toEqual(USEFUL_NEEDS);
  });
});

describe('an investment on record without any figure', () => {
  it('takes its date alone from its form, and its day and value with it from one row of the workbook', async () => {
    // As a closing leaves one: the names are there, and nobody has given a figure or a date yet.
    const left = [
      ['ED-007', 'Trial Grove Packaging'],
      ['ED-008', 'Trial Hazel Bakeries'],
    ] as const;
    for (const [number, company] of left) {
      const id = randomUUID();
      await h.runtime.db.query(
        'insert into core.portfolio_company (id, name, canonical_name) values ($1, $2, $3)',
        [id, company, company.toLowerCase()],
      );
      await h.runtime.db.query(
        `insert into core.investment (investment_number, vehicle_id, portfolio_company_id, sponsor_id, deal_type, entry_date, entry_date_basis)
         select $1, vehicle_id, $2, sponsor_id, deal_type, '2025-03-14', 'first_on_record'
           from core.investment where investment_number = 'ED-001'`,
        [number, id],
      );
    }
    const before = await missing();
    const records = left.map(([, company]) => itemOf(before, 'entry_date', company)?.record);
    for (const record of records)
      expect(record).toMatchObject({
        kind: 'holding',
        values: { vehicle: CO_INVEST, asOf: null, value: null, entryDate: null },
        missing: ['entryDate'],
      });
    const [form, row] = records;
    await ops.enter({
      kind: 'holding',
      recordId: form!.id!,
      shown: form!.values,
      values: { entryDate: '2025-02-28' },
    });
    await takeAndApprove(ops, [
      {
        kind: 'holding',
        values: { ...row!.values, entryDate: '2025-02-28', asOf: Q1, value: '9000000.00' },
      },
    ]);
    const after = await missing();
    const needs = left.map(([, company]) => needsOf(after, company));
    expect(needs[0]).toContain('value');
    expect(needs[1]).not.toContain('value');
    expect(needs.flat()).not.toContain('entry_date');
  });
});
