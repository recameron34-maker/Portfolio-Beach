import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { capitalNoticeDetail, capitalNoticePage, problemDetails, workPage } from '@pb/contracts';
import type { BookRow, BookValues, CapitalNoticeDetail, CapitalNoticePage } from '@pb/contracts';
import {
  CLIENT,
  CO_INVEST,
  CO_INVEST_TWO,
  PROGRAM,
  bookAs,
  eventsOf,
  rowsReader,
  smallBook,
  takeAndApprove,
} from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * A notice held against our record before it is paid (docs/18 section 3, decision 0041 D41): what
 * may still be called, what our other accounts in the fund were asked for and whether each of them
 * was, the same money twice, its parts, and the days the agreement of the fund gives. A person
 * outside a wall or without the client is told of neither. What stands out is reviewed with a
 * reason, and nothing of it is kept but that review.
 */

let h: Harness;
let ops: BookAs;

const INSIDER = 'ops.inside';
const INSIDER_ID = '0aa7f0c2-51c5-4c5e-9a07-3f2f6c1b7e41';

const row = (kind: GivenRow['kind'], values: BookValues): GivenRow => ({ kind, values });

/** Our three accounts in a fund: a vehicle's, another vehicle's, and a client's own through the first. */
const accountsIn = (fund: string) => ({
  ours: { fund, vehicle: PROGRAM },
  other: { fund, vehicle: CO_INVEST_TWO },
  clients: { fund, vehicle: PROGRAM, client: CLIENT },
});
const THEIRS = `${PROGRAM} (${CLIENT})`;

/** A fund of ours with what each account committed and paid in: 8, 4 and 2 million are left to call. */
const fundRows = (fund: string): GivenRow[] => {
  const { ours, other, clients } = accountsIn(fund);
  return [
    { account: ours, committed: '20000000.00', paid: '12000000.00' },
    { account: other, committed: '10000000.00', paid: '6000000.00' },
    { account: clients, committed: '5000000.00', paid: '3000000.00' },
  ].flatMap(({ account, committed, paid }) => [
    row('commitment', {
      ...account,
      sponsor: 'Example Growth Partners',
      committed,
      commitmentDate: '2023-03-31',
    }),
    row('cash_flow', {
      ...account,
      date: '2024-03-29',
      flowType: 'flow_type.contribution',
      amount: paid,
    }),
  ]);
};

/** When every call is sent and due, unless a test says another day: eleven weekdays. */
const SENT = '2025-06-23';
const DUE = '2025-07-08';
const call = (account: BookValues, amount: string, more: BookValues = {}): GivenRow =>
  row('notice', {
    ...account,
    noticeType: 'notice_type.capital_call',
    issueDate: SENT,
    dueDate: DUE,
    amount,
    ...more,
  });

const send = (method: 'get' | 'post', path: string, who: string) =>
  h.http()[method](`/api/v1${path}`).set('authorization', h.as(who));
const listed = async (who = 'ops.one'): Promise<CapitalNoticePage> =>
  capitalNoticePage.parse((await send('get', '/capital-notices?limit=200', who).expect(200)).body);
const opened = async (id: string, who = 'ops.one'): Promise<CapitalNoticeDetail> =>
  capitalNoticeDetail.parse((await send('get', `/capital-notices/${id}`, who).expect(200)).body);

/** The notice of an account due on a day. */
async function idOf(
  { fund, vehicle, client }: { fund: string; vehicle: string; client?: string },
  dueDate = DUE,
): Promise<string> {
  const found = await h.runtime.db.query<{ id: string }>(
    `select n.id
       from mon.capital_notice n
       join core.commitment c on c.id = n.commitment_id
       join core.vehicle v on v.id = c.vehicle_id
       join core.sponsor_fund f on f.id = c.sponsor_fund_id
       left join core.client cl on cl.id = c.client_id
      where f.name = $1 and v.name = $2 and coalesce(cl.name, '') = $3 and n.due_date = $4`,
    [fund, vehicle, client ?? '', dueDate],
  );
  if (found.length !== 1) throw new Error(`${String(found.length)} notices due ${dueDate}`);
  return found[0]?.id ?? '';
}
/** What the checks of a notice answer, one line each: "same_share: stands_out". */
const answersOf = ({ checks }: CapitalNoticeDetail): string[] =>
  checks.map(({ rule, answer }) => `${rule}: ${answer}`);
const saysOf = ({ checks }: CapitalNoticeDetail, rule: string): string | undefined =>
  checks.find((check) => check.rule === rule)?.says;

const command = (id: string, body: object, who = 'ops.one') =>
  send('post', `/capital-notices/${id}/commands`, who)
    .set('idempotency-key', randomUUID())
    .send(body);

/** Puts a wall around the position of an account while something is looked at. */
async function behindAWall<T>(investmentId: string, look: () => Promise<T>): Promise<T> {
  const wall = randomUUID();
  const run = (sql: string, values: unknown[]): Promise<unknown[]> =>
    h.runtime.db.query(sql, values);
  await run(`insert into core.wall (id, name) values ($1, 'Test wall')`, [wall]);
  await run('insert into core.wall_member (wall_id, user_id) values ($1, $2)', [wall, INSIDER_ID]);
  await run(
    `insert into core.walled_record (wall_id, entity, entity_id) values ($1, 'investment', $2)`,
    [wall, investmentId],
  );
  try {
    return await look();
  } finally {
    await run('delete from core.walled_record where wall_id = $1', [wall]);
    await run('delete from core.wall_member where wall_id = $1', [wall]);
    await run('delete from core.wall where id = $1', [wall]);
  }
}
/** The position that carries the value of a vehicle's own account in a fund. */
const positionOf = async (fund: string, vehicle: string): Promise<string> =>
  (
    await h.runtime.db.query<{ id: string }>(
      `select c.position_id as id
         from core.commitment c
         join core.vehicle v on v.id = c.vehicle_id
         join core.sponsor_fund f on f.id = c.sponsor_fund_id
        where f.name = $1 and v.name = $2 and c.client_id is null`,
      [fund, vehicle],
    )
  )[0]?.id ?? '';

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
  await takeAndApprove(ops, smallBook);
}, 90_000);
afterAll(async () => {
  await h.close();
});

/** The questions about the notices of a file, one list a row. */
const askedOf = (rows: readonly BookRow[]): string[][] =>
  rows
    .filter(({ kind }) => kind === 'notice')
    .map(({ findings }) =>
      findings
        .filter(({ code }) => code === 'stands_out')
        .map(({ severity, field, message }) => `${severity} ${field ?? ''}: ${message}`),
    );

describe('a call that each of our accounts was asked for alike', () => {
  const { ours, other, clients } = accountsIn('Example Growth Partners V');
  const CALLS = [call(ours, '2000000.00'), call(other, '1000000.00'), call(clients, '500000.00')];
  beforeAll(() => takeAndApprove(ops, fundRows(ours.fund)));

  it('is asked nothing before it is taken in, and nothing stands out after', async () => {
    expect(askedOf((await ops.read(CALLS)).rows)).toEqual([[], [], []]);
    await takeAndApprove(ops, CALLS);
    expect((await listed()).toCheck).toEqual([]);
    const notice = await opened(await idOf(ours));
    expect(notice.checks).toEqual([
      {
        rule: 'time_to_pay',
        answer: 'not_known',
        says: "It gives 11 weekdays from the notice to the due date. What the fund's agreement asks for is not on record: add it to the fund to have this checked.",
      },
      {
        rule: 'may_be_called',
        answer: 'fits',
        says: 'It fits the commitment: 8,000,000 may still be called on its due date.',
      },
      {
        rule: 'same_share',
        answer: 'fits',
        says: `It is 10% of the commitment, the same as ${CO_INVEST_TWO} and ${THEIRS} were asked for.`,
      },
      {
        rule: 'others_have_theirs',
        answer: 'fits',
        says: `This call is on record for our other accounts in the fund too: ${CO_INVEST_TWO} and ${THEIRS}.`,
      },
      {
        rule: 'on_record_once',
        answer: 'fits',
        says: 'No other notice of this amount is on record near its due date.',
      },
    ]);
    expect(notice.review).toBeNull();
  });

  it('is reviewed without a word, and says who did it and when', async () => {
    const id = await idOf(clients);
    // A blank is no word.
    await command(id, { command: 'review', reason: '     ' }).expect(200);
    const { review, state } = await opened(id);
    expect(state).toBe('Reviewed');
    expect(review).toEqual({
      by: { id: expect.any(String) as string, name: expect.any(String) as string },
      at: '2025-06-30T12:00:00.000Z',
      reason: null,
    });
  });
});

describe('what stands out about a call', () => {
  it('is more than may still be called, by itself or together with one that is not paid yet', async () => {
    const { ours } = accountsIn('Example Growth Partners VI');
    await takeAndApprove(ops, fundRows(ours.fund));
    const asked =
      'is 1,000,000 more than may still be called. 8,000,000 of the commitment may still be called on its due date.';
    expect(askedOf((await ops.read([call(ours, '9000000.00')])).rows)).toEqual([
      [`warning amount: This call ${asked}`],
    ]);
    // Neither of two is too much by itself, and the file holds both.
    const both = [call(ours, '3000000.00'), call(ours, '6000000.00', { dueDate: '2025-07-31' })];
    const together = (day: string): string =>
      `Together with the call due ${day}, not paid yet, it is 1,000,000 more than may still be called. 8,000,000 of the commitment may still be called on its due date.`;
    expect(askedOf((await ops.read(both)).rows)).toEqual([
      [`warning amount: ${together('Jul 31, 2025')}`],
      [`warning amount: ${together('Jul 8, 2025')}`],
    ]);
    await takeAndApprove(ops, both);
    const notice = await opened(await idOf(ours));
    expect(notice.checks[0]).toEqual({
      rule: 'may_be_called',
      answer: 'stands_out',
      says: together('Jul 31, 2025'),
    });
    // Once one of the two is paid it is counted as money that was called, and the other by itself.
    await takeAndApprove(ops, [
      row('cash_flow', {
        ...ours,
        date: '2025-06-30',
        flowType: 'flow_type.contribution',
        amount: '3000000.00',
      }),
    ]);
    expect(saysOf(await opened(await idOf(ours, '2025-07-31')), 'may_be_called')).toBe(
      'It is 1,000,000 more than may still be called. 5,000,000 of the commitment may still be called on its due date.',
    );
  });

  it('is a share of the commitment that no other account of ours was asked for', async () => {
    const { ours, other, clients } = accountsIn('Example Growth Partners VII');
    const rows = [
      call(ours, '1000000.00'),
      call(other, '400000.00', { dueDate: '2025-07-10' }),
      call(clients, '250000.00'),
    ];
    const odd = `is 4% of the commitment. ${PROGRAM} was asked for 5% (due Jul 8, 2025) and ${THEIRS} for 5% (due Jul 8, 2025). At 5% it would be 500,000.`;
    // The other two were asked for the same: only the third is the one to look at. A fund that the
    // same file opens is held against it too.
    const file = [...fundRows(ours.fund), ...rows];
    expect(askedOf((await ops.read(file)).rows)).toEqual([
      [],
      [`warning amount: This call ${odd}`],
      [],
    ]);
    await takeAndApprove(ops, file);
    expect(saysOf(await opened(await idOf(other, '2025-07-10')), 'same_share')).toBe(`It ${odd}`);
    const notice = await opened(await idOf(ours));
    expect(answersOf(notice)).toContain('same_share: fits');
    expect(saysOf(notice, 'same_share')).toBe(
      `It is 5% of the commitment, the same as ${THEIRS} was asked for. ${CO_INVEST_TWO} was asked for 4% (due Jul 10, 2025).`,
    );
  });

  it('is an account of ours that got none, until its notice or its payment is on record', async () => {
    const { ours, other, clients } = accountsIn('Example Growth Partners VIII');
    await takeAndApprove(ops, fundRows(ours.fund));
    const rows = [call(ours, '200000.00'), call(other, '100000.00')];
    // The next file may hold it, so it is not asked before the notices are taken in.
    expect(askedOf((await ops.read(rows)).rows)).toEqual([[], []]);
    await takeAndApprove(ops, rows);
    const id = await idOf(ours);
    expect(saysOf(await opened(id), 'others_have_theirs')).toBe(
      `${THEIRS} has a commitment to the fund too, and this call is not on record for it: no notice of it and no payment.`,
    );
    expect((await listed()).toCheck).toContainEqual({ id, count: 1 });
    await takeAndApprove(ops, [call(clients, '50000.00')]);
    expect(answersOf(await opened(id))).toContain('others_have_theirs: fits');
    expect((await listed()).toCheck.map((one) => one.id)).not.toContain(id);
  });

  it('is the same money twice, and parts that do not add up', async () => {
    const { clients } = accountsIn('Example Growth Partners IX');
    await takeAndApprove(ops, fundRows(clients.fund));
    await takeAndApprove(ops, [
      call(clients, '75000.00'),
      call(clients, '75000.00', { dueDate: '2025-07-11' }),
    ]);
    const id = await idOf(clients, '2025-07-11');
    const twice = await opened(id);
    expect(saysOf(twice, 'on_record_once')).toBe(
      'Another notice of the same amount is on record, due Jul 8, 2025. Check that this is not the same one again.',
    );
    expect(answersOf(twice).some((answer) => answer.startsWith('parts_add_up'))).toBe(false);
    await h.runtime.db.query('update mon.capital_notice set split = $2 where id = $1', [
      id,
      JSON.stringify({ contribution: '60000.00', fee: '10000.00' }),
    ]);
    expect(saysOf(await opened(id), 'parts_add_up')).toBe(
      'The parts it is split into add up to 70,000, which is 5,000 less than its amount.',
    );
  });

  it('is fewer days than the agreement of the fund asks for, once that is on record', async () => {
    const { ours } = accountsIn('Example Growth Partners X');
    await takeAndApprove(ops, fundRows(ours.fund));
    await takeAndApprove(ops, [call(ours, '100000.00')]);
    const id = await idOf(ours);
    expect(answersOf(await opened(id))).toContain('time_to_pay: not_known');
    const agreed = (noticeDays: string): GivenRow =>
      row('fund', { fund: ours.fund, sponsor: 'Example Growth Partners', noticeDays });
    const asked =
      "gives 11 weekdays from the notice to the due date, but the fund's agreement asks for 12 business days.";
    // The file that says it is held against it already.
    const next = call(ours, '110000.00', { issueDate: '2025-06-30', dueDate: '2025-07-15' });
    expect(askedOf((await ops.read([agreed('12'), next])).rows)).toEqual([
      [`warning dueDate: This call ${asked}`],
    ]);
    await takeAndApprove(ops, [agreed('12')]);
    expect(saysOf(await opened(id), 'time_to_pay')).toBe(`It ${asked}`);
    expect(answersOf(await opened(id))).toContain('time_to_pay: stands_out');
    await takeAndApprove(ops, [agreed('10')]);
    expect(saysOf(await opened(id), 'time_to_pay')).toBe(
      "It gives 11 weekdays from the notice to the due date, and the fund's agreement asks for 10 business days.",
    );
  });
});

describe('what a notice is not asked before it is taken in', () => {
  const { ours } = accountsIn('Example Growth Partners XI');
  const tooMuch = (more: BookValues = {}): GivenRow => call(ours, '9000000.00', more);
  beforeAll(() => takeAndApprove(ops, fundRows(ours.fund)));

  it('is history: a payment had its time', async () => {
    const due = async (dueDate: string): Promise<string[][]> =>
      askedOf((await ops.read([tooMuch({ issueDate: '2025-05-01', dueDate })])).rows);
    expect(await due('2025-05-15')).toEqual([[]]);
    // A day later, and the payment may still be on its way.
    expect((await due('2025-05-16'))[0]).toHaveLength(1);
  });

  it('is paid, by a payment on record or in the same file', async () => {
    const payment = row('cash_flow', {
      ...ours,
      date: '2025-06-27',
      flowType: 'flow_type.contribution',
      amount: '9000000.00',
    });
    expect(askedOf((await ops.read([tooMuch(), payment])).rows)).toEqual([[]]);
    expect(askedOf((await ops.read([tooMuch()])).rows)[0]).toHaveLength(1);
  });

  it('is of an investment that is in no fund', async () => {
    const cedar = { company: 'Trial Cedar Holdings', vehicle: CO_INVEST };
    expect(askedOf((await ops.read([call(cedar, '99000000.00')])).rows)).toEqual([[]]);
  });

  it('is on record as it is; what its form changes is asked about again', async () => {
    await takeAndApprove(ops, [tooMuch()]);
    const again = (await ops.read([tooMuch()])).rows;
    expect(again.map(({ effect }) => effect)).toEqual(['unchanged']);
    expect(askedOf(again)).toEqual([[]]);
    const saved = await ops.enter({
      kind: 'notice',
      recordId: await idOf(ours),
      values: { amount: '9100000.00' },
    });
    // The notice as it was is not counted beside what it is now.
    expect(askedOf(saved.rows)).toEqual([
      [
        'warning amount: This call is 1,100,000 more than may still be called. 8,000,000 of the commitment may still be called on its due date.',
      ],
    ]);
  });
});

describe('who is told of which account', () => {
  const { ours, other, clients } = accountsIn('Example Growth Partners XII');
  let id = '';
  beforeAll(async () => {
    await takeAndApprove(ops, fundRows(ours.fund));
    await takeAndApprove(ops, [
      call(ours, '1000000.00'),
      call(other, '400000.00'),
      call(clients, '250000.00'),
    ]);
    id = await idOf(ours);
  });

  it('names and counts no account behind a wall to a person outside of it', async () => {
    expect(saysOf(await opened(id), 'same_share')).toContain(CO_INVEST_TWO);
    await behindAWall(await positionOf(ours.fund, CO_INVEST_TWO), async () => {
      const outside = await opened(id);
      expect(JSON.stringify(outside.checks)).not.toContain(CO_INVEST_TWO);
      expect(saysOf(outside, 'same_share')).toBe(
        `It is 5% of the commitment, the same as ${THEIRS} was asked for.`,
      );
      expect(saysOf(await opened(id, INSIDER), 'same_share')).toContain(CO_INVEST_TWO);
      // Before it is taken in it is brought up beside another to nobody: the file is for everyone.
      const later = { dueDate: '2025-08-29' };
      const rows = [
        call(ours, '1000000.00', later),
        call(other, '400000.00', later),
        call(clients, '300000.00', later),
      ];
      const [first] = askedOf((await bookAs(h, INSIDER).read(rows)).rows);
      expect(first).toEqual([
        `warning amount: This call is 5% of the commitment. ${THEIRS} was asked for 6%. At 6% it would be 1,200,000.`,
      ]);
    });
  });

  it("names and counts no client's own account to a person without that client", async () => {
    expect(saysOf(await opened(id), 'same_share')).toContain(CLIENT);
    const viewed = await opened(id, 'viewer.one');
    expect(JSON.stringify(viewed)).not.toContain(CLIENT);
    // Each of the two that are left was asked for another share: nobody can say which is right.
    expect(answersOf(viewed)).toContain('same_share: stands_out');
    expect(answersOf(viewed)).toContain('others_have_theirs: fits');
  });
});

describe('the review of a notice that something stands out about', () => {
  const { ours, other } = accountsIn('Example Growth Partners XIII');
  let id = '';
  beforeAll(async () => {
    await takeAndApprove(ops, fundRows(ours.fund));
    // Asked for twice the share of the other vehicle; the client's own account was asked for none.
    await takeAndApprove(ops, [call(ours, '400000.00'), call(other, '100000.00')]);
    id = await idOf(ours);
  });
  const lineOf = async () =>
    workPage
      .parse((await send('get', '/work?who=everyone', 'ops.one').expect(200)).body)
      .lines.find((line) => line.id === id);
  const written = async () =>
    (await eventsOf(h, id)).filter(({ action }) => !action.endsWith('.read'));

  it('says on the list and in My work how many things stand out', async () => {
    expect((await listed()).toCheck).toContainEqual({ id, count: 2 });
    expect((await lineOf())?.facts.count).toBe(2);
  });

  it('is refused without a reason, and nothing is written', async () => {
    const before = await written();
    const answer = problemDetails.parse(
      (await command(id, { command: 'review' }).expect(422)).body,
    );
    expect(answer.detail).toContain('a reason is required that says why it is right');
    await command(id, { command: 'review', reason: '   ' }).expect(422);
    expect(await opened(id)).toMatchObject({ state: 'Extracted', review: null });
    expect(await written()).toEqual(before);
  });

  it('keeps who reviewed it, when, and why it is right', async () => {
    const reason = 'The vehicle joined at the second closing and pays the first call too.';
    await command(id, { command: 'review', reason }).expect(200);
    const after = await opened(id);
    expect(after).toMatchObject({ state: 'Reviewed', review: { reason } });
    // It is checked until it is paid, and waits for no review any more.
    expect(answersOf(after)[0]).toBe('same_share: stands_out');
    expect((await listed()).toCheck.map((one) => one.id)).not.toContain(id);
    expect((await lineOf())?.facts.count).toBeNull();
    const event = (await written()).find(({ action }) => action === 'capital_notice.review');
    expect(event).toMatchObject({
      reason,
      details: { standsOut: ['same_share', 'others_have_theirs'] },
    });
    // The log is read by people outside of walls and clients: it names no other account.
    expect(JSON.stringify(event)).not.toContain(CO_INVEST_TWO);
    expect(JSON.stringify(event)).not.toContain(CLIENT);
  });

  it('goes with it when the notice is opened again, by a person or with its payment', async () => {
    const reviewed = async () =>
      (
        await h.runtime.db.query<{ is: boolean; reason: string | null }>(
          `select num_nonnulls(reviewed_by, reviewed_at) > 0 as is, review_reason as reason
             from mon.capital_notice where id = $1`,
          [id],
        )
      )[0];
    const payment = {
      ...ours,
      date: '2025-06-27',
      flowType: 'flow_type.contribution',
      amount: '400000.00',
    };
    await takeAndApprove(ops, [row('cash_flow', payment)]);
    const paid = await opened(id);
    expect(paid).toMatchObject({ state: 'Reconciled', checks: [] });
    expect(paid.review?.reason).toContain('second closing');
    await command(id, { command: 'reopen', reason: 'Another call was paid.' }).expect(200);
    expect((await opened(id)).review).toBeNull();
    expect(await reviewed()).toEqual({ is: false, reason: null });
    // Said again, paid again, and the payment corrected: the system opens it.
    await command(id, { command: 'review', reason: 'As before.' }).expect(200);
    const [offer] = (await opened(id)).payments;
    await command(id, {
      command: 'settle',
      cashFlowIds: offer?.cashFlows.map((flow) => flow.id),
    }).expect(200);
    expect(await reviewed()).toEqual({ is: true, reason: 'As before.' });
    const [flow] = (await opened(id)).cashFlows;
    await ops.enter({
      kind: 'cash_flow',
      recordId: flow?.id ?? '',
      values: { amount: '390000.00' },
    });
    expect((await opened(id)).state).not.toBe('Reconciled');
    expect(await reviewed()).toEqual({ is: false, reason: null });
  });
});
