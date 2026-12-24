import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { statementsAgainstRecord } from '@pb/contracts';
import type { BookValues, CheckedStatement, StatementsAgainstRecord } from '@pb/contracts';
import {
  CLIENT,
  CLIENT_FUND,
  CO_INVEST,
  FUND_FOUR,
  PROGRAM,
  bookAs,
  rowsReader,
  smallBook,
  takeAndApprove,
} from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * A statement against our record (docs/08 section 28, decision 0041 D41): of each account the
 * latest statement on a day, line by line beside payments, notices, values and commitment, with
 * the words for what sets the two apart. Nothing of it is there for a person who may not see the
 * account, and nothing is changed by looking.
 */

const AS_OF = '2025-06-30';
const YEAR_END = '2024-12-31';
const Q1 = '2025-03-31';

let h: Harness;
let ops: BookAs;
const INSIDER = 'ops.inside';
const INSIDER_ID = randomUUID();

const row = (kind: GivenRow['kind'], values: BookValues): GivenRow => ({ kind, values });
const PROGRAM_FOUR = { fund: FUND_FOUR, vehicle: PROGRAM };
const CLIENTS_OWN = { fund: CLIENT_FUND, vehicle: PROGRAM, client: CLIENT };
const CEDAR = { company: 'Trial Cedar Holdings', vehicle: CO_INVEST };

/**
 * The program's fund: 6,000,000 in two payments, and a third that a notice called for March 20 and
 * that nobody put on record. The statement of the first quarter counts it.
 */
const PROGRAM_ROWS: readonly GivenRow[] = [
  row('cash_flow', {
    ...PROGRAM_FOUR,
    date: '2023-03-01',
    flowType: 'flow_type.contribution',
    amount: '5000000.00',
  }),
  row('cash_flow', {
    ...PROGRAM_FOUR,
    date: '2025-02-14',
    flowType: 'flow_type.contribution',
    amount: '1000000.00',
  }),
  row('notice', {
    ...PROGRAM_FOUR,
    noticeType: 'notice_type.capital_call',
    issueDate: '2025-01-31',
    dueDate: '2025-02-14',
    amount: '1000000.00',
  }),
  row('notice', {
    ...PROGRAM_FOUR,
    noticeType: 'notice_type.capital_call',
    issueDate: '2025-03-06',
    dueDate: '2025-03-20',
    amount: '500000.00',
  }),
  row('statement', {
    ...PROGRAM_FOUR,
    asOf: YEAR_END,
    committed: '20000000.00',
    paidIn: '5000000.00',
    unfunded: '15000000.00',
    value: '5600000.00',
  }),
  row('statement', {
    ...PROGRAM_FOUR,
    asOf: Q1,
    periodStart: '2025-01-01',
    opening: '5600000.00',
    contributionsInPeriod: '1500000.00',
    value: '7350000.50',
    committed: '20000000.00',
    paidIn: '6500000.00',
    unfunded: '13500000.00',
  }),
];

/** The client's own account: it opens on another balance than the statement before it closed on. */
const CLIENT_ROWS: readonly GivenRow[] = [
  row('cash_flow', {
    ...CLIENTS_OWN,
    date: '2023-04-03',
    flowType: 'flow_type.contribution',
    amount: '2000000.00',
  }),
  row('statement', { ...CLIENTS_OWN, asOf: YEAR_END, paidIn: '2000000.00', value: '2300000.00' }),
  row('statement', {
    ...CLIENTS_OWN,
    asOf: Q1,
    periodStart: '2025-01-01',
    opening: '2250000.25',
    paidIn: '2000000.00',
    value: '2400000.00',
  }),
];

/** A holdings schedule of a deal: nothing came back, so its cost is what was paid in. */
const CEDAR_ROWS: readonly GivenRow[] = [
  row('holding', {
    ...CEDAR,
    investmentNumber: 'SB-001',
    asOf: Q1,
    cost: '10000000.00',
    distributions: '0.00',
  }),
  row('cash_flow', {
    ...CEDAR,
    date: '2022-05-31',
    flowType: 'flow_type.contribution',
    amount: '10000000.00',
  }),
];

/** A deal of which only the second payment is on record, and no statement before the schedule. */
const FERN = { company: 'Trial Fern Logistics', vehicle: CO_INVEST };
const FERN_ROWS: readonly GivenRow[] = [
  row('holding', { ...FERN, investmentNumber: 'SB-003', asOf: Q1, paidIn: '5000000.00' }),
  row('cash_flow', {
    ...FERN,
    date: '2024-05-31',
    flowType: 'flow_type.contribution',
    amount: '2000000.00',
  }),
];

const send = (path: string, who: string) =>
  h.http().get(`/api/v1/data/statements${path}`).set('authorization', h.as(who));
const check = async (
  query: Record<string, string> = {},
  who = 'ops.one',
): Promise<StatementsAgainstRecord> =>
  statementsAgainstRecord.parse(
    (await send(`?${new URLSearchParams({ asOf: AS_OF, ...query }).toString()}`, who).expect(200))
      .body,
  );
const itemOf = ({ items }: StatementsAgainstRecord, name: string): CheckedStatement => {
  const found = items.find((item) => item.name === name);
  if (found === undefined) throw new Error(`no statement of ${name}`);
  return found;
};
/** Every line as "contributions: 1500000 and 1000000, differs (as_noticed)". */
const linesOf = ({ lines }: CheckedStatement): string[] =>
  lines.map(
    ({ line, stated, ours, answer, because }) =>
      `${line}: ${stated} and ${ours ?? 'none'}, ${answer}${because === null ? '' : ` (${because})`}`,
  );
const saysOf = ({ lines }: CheckedStatement, line: string): string | null | undefined =>
  lines.find((one) => one.line === line)?.says;

beforeAll(async () => {
  h = await startHarness({
    emptyBook: true,
    bookReader: rowsReader,
    extraUsers: () => [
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
  ops = bookAs(h, 'ops.one');
}, 60_000);
afterAll(async () => {
  await h.close();
});

describe('a book without a statement', () => {
  it('counts the accounts there are and has none to show', async () => {
    expect(await check()).toEqual({ asOf: AS_OF, accounts: 0, items: [] });
    await takeAndApprove(ops, smallBook);
    // A list of holdings with a cost and no more says nothing of what was paid in (rule 18.1).
    expect(await check()).toEqual({ asOf: AS_OF, accounts: 7, items: [] });
  });
});

describe('the latest statement of each account', () => {
  let data: StatementsAgainstRecord;
  beforeAll(async () => {
    await takeAndApprove(ops, [...PROGRAM_ROWS, ...CLIENT_ROWS, ...CEDAR_ROWS, ...FERN_ROWS]);
    data = await check();
  }, 90_000);

  it('names the line that differs once, and what the notices say of it', () => {
    const four = itemOf(data, FUND_FOUR);
    expect(four).toMatchObject({
      vehicleName: PROGRAM,
      clientName: null,
      asOf: Q1,
      periodStart: '2025-01-01',
      source: 'capital_account',
      currency: 'USD',
      differs: 1,
      others: 1,
      paper: null,
    });
    expect(linesOf(four)).toEqual([
      'committed: 20000000 and 20000000, agrees',
      'opening: 5600000 and 5600000, agrees',
      'contributions: 1500000 and 1000000, differs (as_noticed)',
      'paid_in: 6500000 and 6000000, differs (same_difference)',
      'unfunded: 13500000 and 14000000, differs (same_difference)',
      'closing: 7350000.5 and 7350000.5, agrees',
    ]);
    expect(saysOf(four, 'contributions')).toBe(
      'Ours are the payments on record from Jan 1, 2025 to Mar 31, 2025. The notices due in that time come to what the statement gives: the payment of one of them is not on record, or not with that amount and day.',
    );
    expect(saysOf(four, 'paid_in')).toBe('This is the same difference as in the lines above.');
    expect(saysOf(four, 'opening')).toBeNull();
  });

  it("sets a client's own account against the statement before it, and asks for no value of ours", () => {
    const own = itemOf(data, CLIENT_FUND);
    expect(own).toMatchObject({ clientName: CLIENT, investmentId: null, number: null, differs: 1 });
    expect(own.commitmentId).not.toBeNull();
    expect(linesOf(own)).toEqual([
      'opening: 2250000.25 and 2300000, differs',
      'paid_in: 2000000 and 2000000, agrees',
    ]);
    expect(saysOf(own, 'opening')).toBe(
      'Ours is the closing balance of the statement for Dec 31, 2024.',
    );
  });

  it('puts what differs first, then what the record cannot say, then what agrees', () => {
    expect(data.accounts).toBe(7);
    expect(data.items.map(({ name, differs }) => `${name}: ${String(differs)}`)).toEqual([
      `${FUND_FOUR}: 1`,
      `${CLIENT_FUND}: 1`,
      'Trial Fern Logistics: 0',
      'Trial Cedar Holdings: 0',
    ]);
    const fern = itemOf(data, 'Trial Fern Logistics');
    expect(linesOf(fern)).toEqual(['paid_in: 5000000 and 2000000, not_compared (older_payments)']);
    expect(saysOf(fern, 'paid_in')).toBe(
      'The first payments may not be on record: those that are come to less.',
    );
    const cedar = itemOf(data, 'Trial Cedar Holdings');
    expect(cedar.source).toBe('schedule');
    expect(linesOf(cedar)).toEqual([
      'paid_in: 10000000 and 10000000, agrees',
      'received: 0 and 0, agrees',
    ]);
  });

  it('reads the statement of an earlier day against the same record', async () => {
    const before = await check({ asOf: '2025-01-31' });
    const four = itemOf(before, FUND_FOUR);
    expect(four).toMatchObject({ asOf: YEAR_END, differs: 0, others: 0 });
    expect(linesOf(four)).toEqual([
      'committed: 20000000 and 20000000, agrees',
      'paid_in: 5000000 and 5000000, agrees',
      'unfunded: 15000000 and 15000000, agrees',
      'closing: 5600000 and 5600000, agrees',
    ]);
  });

  it('shows every statement of one account, the newest first, by the id of its position or commitment', async () => {
    const { investmentId } = itemOf(data, FUND_FOUR);
    const four = await check({ account: investmentId ?? '' });
    expect(four.accounts).toBe(1);
    expect(four.items.map(({ asOf, differs }) => [asOf, differs])).toEqual([
      [Q1, 1],
      [YEAR_END, 0],
    ]);
    const { commitmentId } = itemOf(data, CLIENT_FUND);
    const own = await check({ account: commitmentId ?? '' });
    expect(own.items.map(({ asOf }) => asOf)).toEqual([Q1, YEAR_END]);
    await send(`?account=${randomUUID()}`, 'ops.one').expect(404);
    await send('?account=not-an-id', 'ops.one').expect(400);
  });

  it('changes nothing, and writes down who looked', async () => {
    const statements = (): Promise<unknown[]> =>
      h.runtime.db.query('select * from mon.position_statement order by id');
    const before = await statements();
    const requestId = 'req-statement-check';
    await send('', 'ops.one').set('x-request-id', requestId).expect(200);
    expect(await statements()).toEqual(before);
    const events = await h.runtime.db.query<{ what: string }>(
      `select action || ' ' || entity as what from audit.event where request_id = $1 order by 1`,
      [requestId],
    );
    expect(events.map(({ what }) => what)).toEqual([
      'commitment.read core.commitment',
      'statement_check.read mon.position_statement',
    ]);
  });
});

describe('a statement that is not taken in yet', () => {
  const Q2 = '2025-06-30';
  const statement = (values: BookValues): GivenRow =>
    row('statement', { ...PROGRAM_FOUR, asOf: Q2, periodStart: '2025-04-01', ...values });
  /** What each row is asked about the record, as "field: sentence". */
  const askedOf = async (rows: readonly GivenRow[]): Promise<string[]> =>
    (await ops.read(rows)).rows.flatMap(({ findings }) =>
      findings
        .filter(({ code }) => code === 'record_differs')
        .map(({ field, severity, message }) => `${severity} ${field ?? ''}: ${message}`),
    );
  const SECOND_QUARTER = {
    opening: '7350000.50',
    contributionsInPeriod: '750000.00',
    paidIn: '7250000.00',
    unfunded: '12750000.00',
    value: '8200000.00',
  };

  it('says which line is not what the record gives, once for one payment', async () => {
    expect(await askedOf([statement(SECOND_QUARTER)])).toEqual([
      'warning contributionsInPeriod: The statement gives contributions in the period of 750,000, and our record gives none. Ours are the payments on record from Apr 1, 2025 to Jun 30, 2025.',
    ]);
  });

  it('counts what the other rows of the file bring', async () => {
    const payment = row('cash_flow', {
      ...PROGRAM_FOUR,
      date: '2025-05-15',
      flowType: 'flow_type.contribution',
      amount: '750000.00',
    });
    expect(await askedOf([statement(SECOND_QUARTER), payment])).toEqual([]);
    const elsewhere = { ...payment, values: { ...payment.values, ...CEDAR, fund: null } };
    expect(await askedOf([statement(SECOND_QUARTER), elsewhere])).toHaveLength(1);
  });

  it('opens where the statement before it closed, on record or in the same file', async () => {
    const opens = { opening: '7000000.00', value: '7100000.00' };
    expect(await askedOf([statement(opens)])).toEqual([
      'warning opening: The statement gives an opening balance of 7,000,000, and our record gives 7,350,000.50. Ours is the closing balance of the statement for Mar 31, 2025.',
    ]);
    const next = { asOf: '2025-09-30', periodStart: '2025-07-01', value: '7200000.00' };
    const [first, second] = [statement({ value: '7100000.00' }), statement(next)];
    const opensOn = (opening: string): GivenRow => ({
      ...second,
      values: { ...second.values, opening },
    });
    expect(await askedOf([first, opensOn('7100000.00')])).toEqual([]);
    expect(await askedOf([first, opensOn('7100500.00')])).toEqual([
      'warning opening: The statement gives an opening balance of 7,100,500, and our record gives 7,100,000. Ours is the closing balance of the statement for Jun 30, 2025.',
    ]);
  });

  it('asks nothing of a statement the record has as it is, nor of what no record can say', async () => {
    const [last] = PROGRAM_ROWS.slice(-1);
    expect(await askedOf(last === undefined ? [] : [last])).toEqual([]);
    const first = {
      ...FERN,
      asOf: Q2,
      periodStart: '2025-04-01',
      opening: '4800000.00',
      paidIn: '5000000.00',
      value: '4900000.00',
    };
    expect(await askedOf([row('statement', first)])).toEqual([]);
  });
});

describe('a deal whose first payment is on record, on the day we invested', () => {
  // Nothing is older than its payments, so what they are short of is a difference and no gap.
  const said = row('statement', {
    ...CEDAR,
    asOf: AS_OF,
    paidIn: '10500000.00',
    value: '12000000.00',
  });

  it('is short of a payment before it is taken in and after', async () => {
    const [read] = (await ops.read([said])).rows;
    expect(
      read?.findings.filter(({ code }) => code === 'record_differs').map(({ message }) => message),
    ).toEqual([
      'The statement gives contributions to date of 10,500,000, and our record gives 10,000,000. Ours are the payments on record to Jun 30, 2025.',
    ]);
    await takeAndApprove(ops, [said]);
    const cedar = itemOf(await check(), 'Trial Cedar Holdings');
    expect(cedar).toMatchObject({ asOf: AS_OF, source: 'capital_account', differs: 1, others: 1 });
    expect(linesOf(cedar)).toEqual([
      'paid_in: 10500000 and 10000000, differs',
      'closing: 12000000 and 12000000, agrees',
    ]);
  });
});

describe('who sees which account', () => {
  it("leaves a client's own account out for a person without that client", async () => {
    const data = await check({}, 'viewer.one');
    expect(data.items.some(({ name }) => name === CLIENT_FUND)).toBe(false);
    expect(JSON.stringify(data)).not.toContain(CLIENT);
    const { commitmentId } = itemOf(await check(), CLIENT_FUND);
    await send(`?account=${commitmentId ?? ''}`, 'viewer.one').expect(404);
  });

  it('names and counts no position behind a wall the person is outside of', async () => {
    const wall = randomUUID();
    const { investmentId } = itemOf(await check(), FUND_FOUR);
    const { accounts } = await check();
    const run = (sql: string, values: unknown[]): Promise<unknown[]> =>
      h.runtime.db.query(sql, values);
    await run(`insert into core.wall (id, name) values ($1, 'Test wall')`, [wall]);
    await run('insert into core.wall_member (wall_id, user_id) values ($1, $2)', [
      wall,
      INSIDER_ID,
    ]);
    await run(
      `insert into core.walled_record (wall_id, entity, entity_id) values ($1, 'investment', $2)`,
      [wall, investmentId],
    );
    try {
      const outside = await check();
      expect(outside.accounts).toBe(accounts - 1);
      expect(outside.items.some(({ name }) => name === FUND_FOUR)).toBe(false);
      await send(`?account=${investmentId ?? ''}`, 'ops.one').expect(404);
      expect(itemOf(await check({}, INSIDER), FUND_FOUR).differs).toBe(1);
    } finally {
      await run('delete from core.walled_record where wall_id = $1', [wall]);
      await run('delete from core.wall_member where wall_id = $1', [wall]);
      await run('delete from core.wall where id = $1', [wall]);
    }
  });
});
