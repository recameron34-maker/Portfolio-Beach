import { randomUUID } from 'node:crypto';
import type { Test } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  capitalNoticeDetail,
  capitalNoticePage,
  investmentDetail,
  problemDetails,
} from '@pb/contracts';
import type {
  BookRow,
  BookValues,
  CapitalNoticeCommandBody,
  CapitalNoticeDetail,
  CapitalNoticeRow,
} from '@pb/contracts';
import {
  CLIENT,
  CLIENT_FUND,
  CO_INVEST,
  FUND_FOUR,
  PROGRAM,
  bookAs,
  effectsOf,
  eventsOf,
  rowsReader,
  smallBook,
  takeAndApprove,
} from './book-kit.js';
import type { AuditRow, BookAs, GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * A notice is settled by the payment that answers it (docs/18 section 3, decision 0041 D14): the
 * team pays through its own bank or administrator, and the record says that it was paid. Which
 * payment answers a notice is tested as a rule in packages/workflows; here it is what an approval,
 * a form and a person's word do with it, and what stays as it was.
 */

let h: Harness;
let ops: BookAs;

const INSIDER = 'ops.inside';
const INSIDER_ID = randomUUID();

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
});
afterAll(async () => {
  await h.close();
});

/* ---- What a test hands in ---- */

const CALL = 'notice_type.capital_call';
const notice = (values: BookValues): GivenRow => ({
  kind: 'notice',
  values: { noticeType: CALL, ...values },
});
const flow = (values: BookValues): GivenRow => ({ kind: 'cash_flow', values });
const paid = (values: BookValues): GivenRow =>
  flow({ flowType: 'flow_type.contribution', ...values });

/** An investment, as a notice names it. */
interface Of {
  [field: string]: string;
  investmentNumber: string;
  vehicle: string;
}
const CEDAR: Of = { investmentNumber: 'SB-001', vehicle: CO_INVEST };
let positions = 0;
const holding = (): [Of, GivenRow] => {
  positions += 1;
  const of = {
    investmentNumber: `SN-${String(positions).padStart(3, '0')}`,
    vehicle: CO_INVEST,
  };
  const values = {
    ...of,
    company: `Sample Notice Company ${positions}`,
    sponsor: 'Placeholder Capital',
    dealType: 'deal_type.co_invest_equity',
    entryDate: '2022-01-31',
    asOf: '2024-12-31',
    cost: '9000000.00',
  };
  return [of, { kind: 'holding', values }];
};
/** An investment of its own for one test, so that no other test's payments stand beside its. */
async function position(): Promise<Of> {
  const [of, row] = holding();
  await takeAndApprove(ops, [row]);
  return of;
}
/** A call of 1,250,000 due on February 18, 2025, and the payment of it. */
const AMOUNT = '1250000.00';
const DUE = '2025-02-18';
const theCall = (of: BookValues, values: BookValues = {}): GivenRow =>
  notice({ issueDate: '2025-02-04', dueDate: DUE, amount: AMOUNT, ...of, ...values });
const thePayment = (of: BookValues, values: BookValues = {}): GivenRow =>
  paid({ date: DUE, amount: AMOUNT, ...of, ...values });

/* ---- What the pages read and send ---- */

const page = async (who = 'ops.one') =>
  capitalNoticePage.parse(
    (
      await h
        .http()
        .get('/api/v1/capital-notices?limit=200')
        .set('authorization', h.as(who))
        .expect(200)
    ).body,
  );
/** The notices of one position, in the order of their due dates. */
const noticesOf = async ({ investmentNumber }: Of): Promise<CapitalNoticeRow[]> =>
  (await page()).items.filter((n) => n.investmentNumber === investmentNumber).reverse();
const onlyNotice = async (of: Of): Promise<CapitalNoticeRow> => {
  const [first, ...others] = await noticesOf(of);
  expect(others).toEqual([]);
  if (first === undefined) throw new Error('no notice of this position');
  return first;
};
const onlyOpen = async (of: Of): Promise<CapitalNoticeRow[]> =>
  (await noticesOf(of)).filter((n) => n.state !== 'Reconciled');
const open = (id: string, who = 'ops.one'): Test =>
  h.http().get(`/api/v1/capital-notices/${id}`).set('authorization', h.as(who));
const detail = async (id: string): Promise<CapitalNoticeDetail> =>
  capitalNoticeDetail.parse((await open(id).expect(200)).body);
const send = (id: string, body: CapitalNoticeCommandBody, who = 'ops.one'): Test =>
  h
    .http()
    .post(`/api/v1/capital-notices/${id}/commands`)
    .set('authorization', h.as(who))
    .set('idempotency-key', randomUUID())
    .send(body);
const command = async (id: string, body: CapitalNoticeCommandBody): Promise<CapitalNoticeDetail> =>
  capitalNoticeDetail.parse((await send(id, body).expect(200)).body);
const refusal = async (test: Test, status: number): Promise<string> =>
  problemDetails.parse((await test.expect(status)).body).detail ?? '';

const flowsOf = async ({ investmentNumber }: Of) =>
  (await ops.records('cash_flow', `?q=${investmentNumber}`)).items;
/** Puts a flow or a notice on record right in its form. */
const edit = (kind: 'cash_flow' | 'notice', recordId: string, values: BookValues) =>
  ops.enter({ kind, recordId, values });
/** What was done to a notice, oldest first; that its page was opened is kept too, and is no step. */
const done = async (id: string): Promise<AuditRow[]> =>
  (await eventsOf(h, id)).filter((e) => e.action !== 'capital_notice.read');
const steps = async (id: string): Promise<string[]> =>
  (await done(id)).map((e) => e.action.replace('capital_notice.', ''));
const lastEvent = async (id: string): Promise<AuditRow | undefined> => (await done(id)).at(-1);
const codesOf = (row: BookRow | undefined): string[] => (row?.findings ?? []).map((f) => f.code);

describe('past notices and their payments in one workbook', () => {
  const FUND = { fund: FUND_FOUR, vehicle: PROGRAM };
  const rows = [
    theCall(CEDAR),
    thePayment(CEDAR),
    // A call paid with its fees: two flows of one day, in one row of the ledger.
    notice({ ...FUND, issueDate: '2024-10-01', dueDate: '2024-10-15', amount: '2400000.00' }),
    flow({ ...FUND, date: '2024-10-15', contribution: '2000000.00', fee: '400000.00' }),
    // The same amount again in the next quarter, paid a day late.
    notice({ ...FUND, issueDate: '2025-02-03', dueDate: '2025-02-17', amount: '2400000.00' }),
    paid({ ...FUND, date: '2025-02-18', amount: '2400000.00' }),
    // A distribution, part of which can be called again.
    notice({
      ...FUND,
      noticeType: 'notice_type.distribution',
      issueDate: '2025-03-10',
      dueDate: '2025-03-20',
      amount: '600000.00',
    }),
    flow({ ...FUND, date: '2025-03-20', distribution: '450000.00', recallable: '150000.00' }),
    // What one client pays on a commitment of its own.
    notice({
      fund: CLIENT_FUND,
      vehicle: PROGRAM,
      noticeType: 'notice_type.fee_notice',
      issueDate: '2025-03-31',
      dueDate: '2025-04-15',
      amount: '87500.00',
    }),
    flow({
      fund: CLIENT_FUND,
      vehicle: PROGRAM,
      client: CLIENT,
      flowType: 'flow_type.fee',
      date: '2025-04-14',
      amount: '87500.00',
    }),
  ];

  it('are settled as they come in, and none is overdue', async () => {
    await takeAndApprove(ops, rows);
    const { items, attention } = await page();
    expect(attention).toEqual([]);
    expect(items.map((n) => [n.dueDate, n.state, n.settledAmount])).toEqual([
      ['2025-04-15', 'Reconciled', '87500.00'],
      ['2025-03-20', 'Reconciled', '600000.00'],
      ['2025-02-18', 'Reconciled', '1250000.00'],
      ['2025-02-17', 'Reconciled', '2400000.00'],
      ['2024-10-15', 'Reconciled', '2400000.00'],
    ]);
    const split = await detail(items[4]?.id ?? '');
    expect(split.cashFlows.map((f) => [f.flowType, f.amount]).sort()).toEqual([
      ['flow_type.contribution', '-2000000.00'],
      ['flow_type.fee', '-400000.00'],
    ]);
    expect(split.payments).toEqual([]);
    expect((await detail(items[0]?.id ?? '')).clientName).toBe(CLIENT);
    expect(split.clientName).toBeNull();
    // The page its cash flows are listed on: the investment's, or that of the commitment's position.
    const cedar = await detail(items[2]?.id ?? '');
    expect(cedar.positionId).toBe(cedar.investmentId);
    expect([split.investmentId, split.commitmentId === null]).toEqual([null, false]);
    const position = await h
      .http()
      .get(`/api/v1/investments/${split.positionId ?? ''}`)
      .set('authorization', h.as('ops.one'))
      .expect(200);
    expect(investmentDetail.parse(position.body).commitmentId).toBe(split.commitmentId);
  });

  it('say in the audit trail what settled them, that the system did, and which row brought it', async () => {
    const { items } = await page();
    const [, , cedar, late] = items;
    const [own] = (await detail(cedar?.id ?? '')).cashFlows;
    expect(await steps(cedar?.id ?? '')).toEqual(['create', 'extract', 'settle']);
    const event = await lastEvent(cedar?.id ?? '');
    const person = (await ops.records('cash_flow', '?q=SB-001')).items[0];
    expect(person?.id).toBe(own?.id);
    expect(event).toMatchObject({
      action: 'capital_notice.settle',
      entity: 'mon.capital_notice',
      details: {
        by: 'system',
        state: { before: 'Extracted', after: 'Reconciled' },
        payment: {
          date: DUE,
          daysFromDue: 0,
          cashFlows: [{ id: own?.id, flowType: 'flow_type.contribution', amount: '-1250000.00' }],
        },
        ticket: { before: null, after: null },
        fileName: 'holdings.xlsx',
        sheet: 'Sheet 1',
        row: 3,
      },
    });
    // The person who approved the file is who it is stamped with (rule 6).
    expect(event?.actor_id).toBe((await eventsOf(h, own?.id))[0]?.actor_id);
    expect((await lastEvent(late?.id ?? ''))?.details).toMatchObject({
      payment: { date: '2025-02-18', daysFromDue: 1 },
      row: 7,
    });
  });

  it('say the same when the workbook comes back: nothing is new', async () => {
    const reading = await ops.read(rows);
    expect(new Set(effectsOf(reading.rows))).toEqual(new Set(['unchanged']));
  });
});

describe('a notice and its payment, whichever comes first', () => {
  it('the payment comes after the notice, in a file or in a form', async () => {
    const [byFile, byForm] = [await position(), await position()];
    await takeAndApprove(ops, [theCall(byFile), theCall(byForm)]);
    expect((await onlyNotice(byFile)).state).toBe('Extracted');
    await takeAndApprove(ops, [thePayment(byFile, { date: '2025-02-20' })]);
    expect(await onlyNotice(byFile)).toMatchObject({ state: 'Reconciled', settledAmount: AMOUNT });
    await ops.enter(thePayment(byForm));
    const settled = await onlyNotice(byForm);
    expect(settled).toMatchObject({ state: 'Reconciled', settledAmount: AMOUNT });
    expect((await lastEvent(settled.id))?.details).toMatchObject({
      by: 'system',
      fileName: 'Cash flow form',
      row: 1,
    });
  });

  it('the notice comes after its payment', async () => {
    const of = await position();
    await takeAndApprove(ops, [thePayment(of)]);
    await takeAndApprove(ops, [theCall(of)]);
    expect(await onlyNotice(of)).toMatchObject({ state: 'Reconciled', settledAmount: AMOUNT });
  });

  it('a notice that is put right in its form finds its payment', async () => {
    const of = await position();
    await takeAndApprove(ops, [thePayment(of), theCall(of, { amount: '125000.00' })]);
    const wrong = await onlyNotice(of);
    expect(wrong).toMatchObject({ state: 'Extracted', settledAmount: null });
    await edit('notice', wrong.id, { amount: AMOUNT });
    expect(await onlyNotice(of)).toMatchObject({ state: 'Reconciled', settledAmount: AMOUNT });
  });

  it('an investment that comes with its first notice and its payment is settled with them', async () => {
    const [of, row] = holding();
    await takeAndApprove(ops, [row, theCall(of), thePayment(of)]);
    expect((await onlyNotice(of)).state).toBe('Reconciled');
  });
});

describe('a payment that is dated ahead', () => {
  it('settles its notice, which says the day it is dated, and counts as money on that day', async () => {
    const of = await position();
    await takeAndApprove(ops, [
      theCall(of, { issueDate: '2025-06-20', dueDate: '2025-07-10' }),
      thePayment(of, { date: '2025-07-08' }),
    ]);
    const settled = await onlyNotice(of);
    // The test's day is June 30, 2025: nothing has been paid by it.
    expect(settled).toMatchObject({ state: 'Reconciled', settledAmount: null });
    const { cashFlows, notes, payments } = await detail(settled.id);
    expect(cashFlows.map((f) => [f.date, f.amount])).toEqual([['2025-07-08', '-1250000.00']]);
    expect(notes).toEqual([]);
    expect(payments).toEqual([]);
  });
});

describe('what does not settle a notice', () => {
  it('a payment that is a cent off, until its form puts it right', async () => {
    const of = await position();
    await takeAndApprove(ops, [theCall(of), thePayment(of, { amount: '1250000.01' })]);
    const waiting = await onlyNotice(of);
    expect(waiting).toMatchObject({ state: 'Extracted', settledAmount: null });
    const listed = await page();
    expect(listed.attention.map((n) => n.id)).toContain(waiting.id);
    // A payment of another amount is not even offered. It is told as what it is: a cent over.
    const [payment] = await flowsOf(of);
    expect(await detail(waiting.id)).toMatchObject({
      payments: [],
      otherAmounts: [
        {
          date: DUE,
          daysFromDue: 0,
          cashFlows: [{ id: payment?.id, amount: '-1250000.01' }],
          difference: '0.01',
        },
      ],
    });
    expect(listed.toConfirm).not.toContain(waiting.id);
    expect(listed.otherAmounts).toContain(waiting.id);
    await edit('cash_flow', payment?.id ?? '', { amount: AMOUNT });
    expect((await onlyNotice(of)).state).toBe('Reconciled');
    expect((await page()).attention.map((n) => n.id)).not.toContain(waiting.id);
  });

  it('a payment short by its bank fee, until the fee is on record beside it', async () => {
    const of = await position();
    await takeAndApprove(ops, [
      theCall(of),
      thePayment(of, { date: '2025-02-19', amount: '1249975.00' }),
    ]);
    const { id, state } = await onlyNotice(of);
    expect(state).toBe('Extracted');
    expect((await detail(id)).otherAmounts).toMatchObject([
      { date: '2025-02-19', daysFromDue: 1, difference: '-25.00' },
    ]);
    // As the page records what is missing: an expense of the same day.
    await ops.enter(
      flow({ ...of, flowType: 'flow_type.expense', date: '2025-02-19', amount: '25.00' }),
    );
    expect(await onlyNotice(of)).toMatchObject({ state: 'Reconciled', settledAmount: AMOUNT });
    const paid = await detail(id);
    expect(paid).toMatchObject({ payments: [], otherAmounts: [] });
    // The page tells them in this order, whatever their ids.
    expect(paid.cashFlows.map(({ amount }) => amount)).toEqual(['-1249975.00', '-25.00']);
    expect((await page()).otherAmounts).not.toContain(id);
  });

  it('money that went the other way, or that belongs to another investment', async () => {
    const [of, other] = [await position(), await position()];
    await takeAndApprove(ops, [
      theCall(of),
      thePayment(of, { flowType: 'flow_type.distribution' }),
      thePayment(other),
    ]);
    const waiting = await onlyNotice(of);
    expect(waiting.state).toBe('Extracted');
    expect((await detail(waiting.id)).payments).toEqual([]);
    const [elsewhere] = await flowsOf(other);
    expect(
      await refusal(
        send(waiting.id, { command: 'settle', cashFlowIds: [elsewhere?.id ?? ''] }),
        422,
      ),
    ).toContain('no payment on record answers this notice');
  });

  it('a payment out of time, which a person may still name', async () => {
    const of = await position();
    // 45 days after the due date is the last day.
    await takeAndApprove(ops, [theCall(of), thePayment(of, { date: '2025-04-05' })]);
    const waiting = await onlyNotice(of);
    expect(waiting.state).toBe('Extracted');
    const { payments } = await detail(waiting.id);
    expect(payments).toEqual([
      {
        date: '2025-04-05',
        daysFromDue: 46,
        cashFlows: [
          {
            id: (await flowsOf(of))[0]?.id,
            flowType: 'flow_type.contribution',
            amount: '-1250000.00',
          },
        ],
        cameBackOn: null,
      },
    ]);
    const cashFlowIds = payments[0]?.cashFlows.map((f) => f.id) ?? [];
    const settled = await command(waiting.id, {
      command: 'settle',
      cashFlowIds,
      reason: 'The administrator paid it late',
    });
    expect(settled).toMatchObject({ state: 'Reconciled', settledAmount: AMOUNT, payments: [] });
    expect(settled.cashFlows.map((f) => f.id)).toEqual(cashFlowIds);
    const event = await lastEvent(waiting.id);
    expect(event).toMatchObject({
      action: 'capital_notice.settle',
      reason: 'The administrator paid it late',
      details: {
        state: { before: 'Extracted', after: 'Reconciled' },
        payment: { daysFromDue: 46 },
      },
    });
    // A person said it, so the trail names the person and no step of the system.
    expect(event?.details).not.toHaveProperty('by');
  });
});

describe('one answer only', () => {
  it('two equal calls of one quarter are each settled by their own payment', async () => {
    const of = await position();
    await takeAndApprove(ops, [
      theCall(of, { issueDate: '2025-01-02', dueDate: '2025-01-16' }),
      theCall(of, { issueDate: '2025-03-03', dueDate: '2025-03-17' }),
      thePayment(of, { date: '2025-01-16' }),
      thePayment(of, { date: '2025-03-19' }),
    ]);
    const [first, second] = await noticesOf(of);
    expect([first?.state, second?.state]).toEqual(['Reconciled', 'Reconciled']);
    expect((await detail(first?.id ?? '')).cashFlows.map((f) => f.date)).toEqual(['2025-01-16']);
    expect((await detail(second?.id ?? '')).cashFlows.map((f) => f.date)).toEqual(['2025-03-19']);
  });

  it('two that are days apart are left to a person, and naming one settles the other', async () => {
    const of = await position();
    await takeAndApprove(ops, [
      theCall(of),
      theCall(of, { dueDate: '2025-02-21' }),
      thePayment(of),
      thePayment(of, { date: '2025-02-21' }),
    ]);
    const [first, second] = await noticesOf(of);
    expect([first?.state, second?.state]).toEqual(['Extracted', 'Extracted']);
    const { payments } = await detail(first?.id ?? '');
    expect(payments.map((p) => [p.date, p.daysFromDue])).toEqual([
      ['2025-02-18', 0],
      ['2025-02-21', 3],
    ]);
    // The list says that a payment is on record for both, and that somebody has to say which.
    expect((await page()).toConfirm).toEqual(expect.arrayContaining([first?.id, second?.id]));
    await command(first?.id ?? '', {
      command: 'settle',
      cashFlowIds: payments[0]?.cashFlows.map((f) => f.id) ?? [],
    });
    const after = await noticesOf(of);
    expect(after.map((n) => n.state)).toEqual(['Reconciled', 'Reconciled']);
    const left = (await page()).toConfirm;
    for (const { id } of after) expect(left).not.toContain(id);
    // The second was not named by anybody: the system took it, as a step after the first.
    expect((await lastEvent(second?.id ?? ''))?.details).toMatchObject({
      by: 'system',
      after: { command: 'capital_notice.settle', id: first?.id },
      payment: { date: '2025-02-21', daysFromDue: 0 },
    });
  });

  it('a payment that answers one notice answers no other', async () => {
    const of = await position();
    await takeAndApprove(ops, [theCall(of), thePayment(of)]);
    await takeAndApprove(ops, [theCall(of, { issueDate: '2025-02-10', dueDate: '2025-03-10' })]);
    const [first, second] = await noticesOf(of);
    expect([first?.state, second?.state]).toEqual(['Reconciled', 'Extracted']);
    expect((await detail(second?.id ?? '')).payments).toEqual([]);
    const [own] = (await detail(first?.id ?? '')).cashFlows;
    expect(
      await refusal(
        send(second?.id ?? '', { command: 'settle', cashFlowIds: [own?.id ?? ''] }),
        422,
      ),
    ).toContain('no payment on record answers this notice');
  });

  it('a payment that comes late for one call does not settle the next of the same amount', async () => {
    const of = await position();
    await takeAndApprove(ops, [
      theCall(of, { issueDate: '2025-03-03', dueDate: '2025-03-17' }),
      theCall(of, { issueDate: '2025-04-03', dueDate: '2025-04-17' }),
    ]);
    // Twenty days late for March, and eleven days early for April.
    await takeAndApprove(ops, [thePayment(of, { date: '2025-04-06' })]);
    expect((await noticesOf(of)).map((n) => n.state)).toEqual(['Extracted', 'Extracted']);
    // The payment of April shows which is which.
    await takeAndApprove(ops, [thePayment(of, { date: '2025-04-17' })]);
    const [march, april] = await noticesOf(of);
    expect([march?.state, april?.state]).toEqual(['Reconciled', 'Reconciled']);
    expect((await detail(march?.id ?? '')).cashFlows.map((f) => f.date)).toEqual(['2025-04-06']);
    expect((await detail(april?.id ?? '')).cashFlows.map((f) => f.date)).toEqual(['2025-04-17']);
  });

  it('a call that was given the next one’s payment gives it back once that one is known', async () => {
    const of = await position();
    // April's payment is all there is at first: a month late for March, and the only one.
    await takeAndApprove(ops, [
      theCall(of, { issueDate: '2025-03-03', dueDate: '2025-03-17' }),
      thePayment(of, { date: '2025-04-17' }),
    ]);
    const { id, state } = await onlyNotice(of);
    expect(state).toBe('Reconciled');
    await takeAndApprove(ops, [theCall(of, { issueDate: '2025-04-03', dueDate: '2025-04-17' })]);
    expect((await noticesOf(of)).map((n) => n.state)).toEqual(['Extracted', 'Extracted']);
    await takeAndApprove(ops, [thePayment(of, { date: '2025-03-18' })]);
    const [march, april] = await noticesOf(of);
    expect([march?.id, march?.state, april?.state]).toEqual([id, 'Reconciled', 'Reconciled']);
    expect((await detail(id)).cashFlows.map((f) => f.date)).toEqual(['2025-03-18']);
    expect((await detail(april?.id ?? '')).cashFlows.map((f) => f.date)).toEqual(['2025-04-17']);
    expect(await steps(id)).toEqual(['create', 'extract', 'settle', 'reopen', 'settle']);
  });

  it('a second notice the payment could be for just as well leaves both to a person', async () => {
    const of = await position();
    await takeAndApprove(ops, [theCall(of), thePayment(of)]);
    const { id } = await onlyNotice(of);
    await takeAndApprove(ops, [theCall(of, { issueDate: '2025-02-05', dueDate: '2025-02-19' })]);
    const [first, second] = await noticesOf(of);
    expect([first?.state, second?.state]).toEqual(['Extracted', 'Extracted']);
    expect((await page()).toConfirm).toEqual(expect.arrayContaining([first?.id, second?.id]));
    const [payment] = await flowsOf(of);
    expect(await lastEvent(id)).toMatchObject({
      action: 'capital_notice.reopen',
      reason: 'With what is on record now, it is not clear that this was its payment',
      details: {
        by: 'system',
        state: { before: 'Reconciled', after: 'Extracted' },
        payment: { cashFlows: [{ id: payment?.id, amount: '-1250000.00' }] },
        fileName: 'holdings.xlsx',
        row: 2,
      },
    });
    // The person says whose it is, and that stands beside a call that is just as near.
    await command(id, { command: 'settle', cashFlowIds: [payment?.id ?? ''] });
    await takeAndApprove(ops, [theCall(of, { issueDate: '2025-02-06', dueDate: '2025-02-20' })]);
    expect((await noticesOf(of)).map((n) => n.state)).toEqual([
      'Reconciled',
      'Extracted',
      'Extracted',
    ]);
  });
});

describe('a payment that came back', () => {
  it('settles nothing, and its notice says so; the one that is made again after it does', async () => {
    const of = await position();
    await takeAndApprove(ops, [
      theCall(of),
      thePayment(of),
      flow({ ...of, flowType: 'flow_type.recallable', date: '2025-02-21', amount: AMOUNT }),
    ]);
    const { id, state } = await onlyNotice(of);
    expect(state).toBe('Extracted');
    expect((await detail(id)).payments).toMatchObject([
      { date: DUE, daysFromDue: 0, cameBackOn: '2025-02-21' },
    ]);
    await takeAndApprove(ops, [thePayment(of, { date: '2025-02-26' })]);
    expect((await onlyNotice(of)).state).toBe('Reconciled');
    expect((await detail(id)).cashFlows.map((f) => f.date)).toEqual(['2025-02-26']);
  });

  it('opens its notice again when the money comes back later', async () => {
    const of = await position();
    await takeAndApprove(ops, [theCall(of), thePayment(of)]);
    expect((await onlyNotice(of)).state).toBe('Reconciled');
    await takeAndApprove(ops, [
      flow({ ...of, flowType: 'flow_type.distribution', date: '2025-02-24', amount: AMOUNT }),
    ]);
    const { id, state } = await onlyNotice(of);
    expect(state).toBe('Extracted');
    expect((await lastEvent(id))?.reason).toBe(
      'With what is on record now, it is not clear that this was its payment',
    );
  });
});

describe('a notice and its payment that were on record before the rule', () => {
  it('are settled with the next change of their position', async () => {
    const of = await position();
    await takeAndApprove(ops, [theCall(of), thePayment(of)]);
    const { id } = await onlyNotice(of);
    // As a book was written before a payment could settle a notice.
    await h.runtime.db.query(
      'update mon.cash_flow set source_notice_id = null where source_notice_id = $1',
      [id],
    );
    await h.runtime.db.query("update mon.capital_notice set state = 'Extracted' where id = $1", [
      id,
    ]);
    await takeAndApprove(ops, [paid({ ...of, date: '2025-05-15', amount: '10.00' })]);
    expect(await onlyNotice(of)).toMatchObject({ state: 'Reconciled', settledAmount: AMOUNT });
  });
});

describe('a payment that is put right later', () => {
  const settledCall = async () => {
    const of = await position();
    await takeAndApprove(ops, [theCall(of), thePayment(of)]);
    const { id, state } = await onlyNotice(of);
    expect(state).toBe('Reconciled');
    return { of, id, payment: (await flowsOf(of))[0]?.id ?? '' };
  };

  it('leaves the notice as it is while it still answers it', async () => {
    const { of, id, payment } = await settledCall();
    const saved = await edit('cash_flow', payment, { date: '2025-02-20' });
    expect(codesOf(saved.rows[0])).toEqual(['from_notice']);
    expect(saved.rows[0]?.findings[0]?.message).toBe(
      'This cash flow is the payment of a capital notice. If the two no longer agree after this change, the notice is open again until its payment is on record.',
    );
    expect((await onlyNotice(of)).state).toBe('Reconciled');
    expect(await steps(id)).toEqual(['create', 'extract', 'settle']);
  });

  it('opens the notice again when the amount is not the notice’s any more, and settles it when it is', async () => {
    const { of, id, payment } = await settledCall();
    await edit('cash_flow', payment, { amount: '1200000.00' });
    expect(await onlyNotice(of)).toMatchObject({ state: 'Extracted', settledAmount: null });
    expect((await detail(id)).cashFlows).toEqual([]);
    expect(await lastEvent(id)).toMatchObject({
      action: 'capital_notice.reopen',
      reason: 'Its payment was corrected and does not answer it any more',
      details: {
        by: 'system',
        state: { before: 'Reconciled', after: 'Extracted' },
        payment: { cashFlows: [{ id: payment, amount: '-1200000.00' }] },
        fileName: 'Cash flow form',
      },
    });
    await edit('cash_flow', payment, { amount: AMOUNT });
    expect(await onlyNotice(of)).toMatchObject({ state: 'Reconciled', settledAmount: AMOUNT });
  });

  it('opens it again when the payment is taken out, or was another investment’s', async () => {
    const out = await settledCall();
    await edit('cash_flow', out.payment, { amount: '0' });
    expect(await onlyNotice(out.of)).toMatchObject({ state: 'Extracted', settledAmount: null });
    expect((await detail(out.id)).cashFlows).toEqual([]);

    const moved = await settledCall();
    const to = await position();
    await takeAndApprove(ops, [theCall(to, { issueDate: '2025-02-05' })]);
    await edit('cash_flow', moved.payment, to);
    expect((await onlyNotice(moved.of)).state).toBe('Extracted');
    // It answers the notice of the investment it belongs to.
    expect(await onlyNotice(to)).toMatchObject({ state: 'Reconciled', settledAmount: AMOUNT });
  });

  it('opens it again when one of two flows of the payment is changed', async () => {
    const of = await position();
    await takeAndApprove(ops, [
      theCall(of),
      flow({ ...of, date: DUE, contribution: '1200000.00', fee: '50000.00' }),
    ]);
    const { id } = await onlyNotice(of);
    expect((await detail(id)).cashFlows).toHaveLength(2);
    const fee = (await flowsOf(of)).find((f) => f.values.flowType === 'flow_type.fee');
    await edit('cash_flow', fee?.id ?? '', { date: '2025-02-19' });
    expect((await onlyNotice(of)).state).toBe('Extracted');
    expect((await detail(id)).cashFlows).toEqual([]);
    await edit('cash_flow', fee?.id ?? '', { date: DUE });
    expect((await detail(id)).cashFlows).toHaveLength(2);
  });
});

describe('a person says it is not its payment', () => {
  it('and it stays open until somebody says otherwise or the record changes', async () => {
    const of = await position();
    await takeAndApprove(ops, [theCall(of), thePayment(of)]);
    const { id } = await onlyNotice(of);
    expect(await refusal(send(id, { command: 'reopen' } as never), 400)).toBeDefined();
    const opened = await command(id, {
      command: 'reopen',
      reason: 'This was the payment of another call',
    });
    expect(opened).toMatchObject({ state: 'Extracted', settledAmount: null, cashFlows: [] });
    expect(opened.payments).toHaveLength(1);
    const event = await lastEvent(id);
    expect(event).toMatchObject({
      action: 'capital_notice.reopen',
      reason: 'This was the payment of another call',
      details: { state: { before: 'Reconciled', after: 'Extracted' } },
    });
    expect(event?.details).not.toHaveProperty('by');

    // Another approval for the same investment does not take the same answer again.
    await takeAndApprove(ops, [paid({ ...of, date: '2025-05-15', amount: '10.00' })]);
    expect((await onlyNotice(of)).state).toBe('Extracted');
    // The call it was the payment of arrives, nearer to it, and takes it.
    await takeAndApprove(ops, [theCall(of, { issueDate: '2025-01-20', dueDate: '2025-02-10' })]);
    const [other, still] = await noticesOf(of);
    expect([other?.state, still?.state]).toEqual(['Extracted', 'Extracted']);
    // Eight days against none is not the nearer one: the person names it.
    const cashFlowIds = opened.payments[0]?.cashFlows.map((f) => f.id) ?? [];
    expect((await command(other?.id ?? '', { command: 'settle', cashFlowIds })).state).toBe(
      'Reconciled',
    );
    expect((await detail(id)).payments).toEqual([]);
  });

  it('and a second call with a payment of its own does not take that word back', async () => {
    const of = await position();
    await takeAndApprove(ops, [theCall(of), thePayment(of)]);
    const { id } = await onlyNotice(of);
    await command(id, { command: 'reopen', reason: 'The bank paid another call with it' });
    // While this one stands beside it nothing is clear; once it is paid, all is as it was before.
    await takeAndApprove(ops, [theCall(of, { issueDate: '2025-02-05', dueDate: '2025-02-20' })]);
    await takeAndApprove(ops, [thePayment(of, { date: '2025-03-04' })]);
    const [first, second] = await noticesOf(of);
    expect([first?.state, second?.state]).toEqual(['Extracted', 'Extracted']);
    const theirs = (await detail(second?.id ?? '')).payments.find((p) => p.date === '2025-03-04');
    await command(second?.id ?? '', {
      command: 'settle',
      cashFlowIds: theirs?.cashFlows.map((f) => f.id) ?? [],
    });
    expect((await onlyOpen(of)).map((n) => n.id)).toEqual([id]);
    await takeAndApprove(ops, [paid({ ...of, date: '2025-05-15', amount: '10.00' })]);
    expect((await onlyOpen(of)).map((n) => n.id)).toEqual([id]);
    // A payment that comes for it now is not the one that was refused.
    await takeAndApprove(ops, [thePayment(of, { date: '2025-02-19' })]);
    expect((await detail(id)).payments).toHaveLength(2);
  });

  it('and names the same payment again after all', async () => {
    const of = await position();
    await takeAndApprove(ops, [theCall(of), thePayment(of)]);
    const { id } = await onlyNotice(of);
    const { payments } = await command(id, { command: 'reopen', reason: 'Checking the payment' });
    const cashFlowIds = payments[0]?.cashFlows.map((f) => f.id) ?? [];
    expect((await command(id, { command: 'settle', cashFlowIds })).state).toBe('Reconciled');
  });
});

describe('beside a trade ticket', () => {
  const reviewed = async () => {
    const of = await position();
    await takeAndApprove(ops, [theCall(of)]);
    const { id } = await onlyNotice(of);
    await command(id, { command: 'review' });
    return { of, id };
  };

  it('a reviewed notice is settled, and a drafted ticket is withdrawn with the reason', async () => {
    const plain = await reviewed();
    await takeAndApprove(ops, [thePayment(plain.of)]);
    expect((await onlyNotice(plain.of)).state).toBe('Reconciled');

    const { of, id } = await reviewed();
    const drafted = await command(id, { command: 'draftTicket' });
    expect(drafted.ticket?.state).toBe('Drafted');
    await takeAndApprove(ops, [thePayment(of)]);
    const settled = await detail(id);
    expect(settled).toMatchObject({ state: 'Reconciled', ticket: { state: 'Withdrawn' } });
    const [ticket] = await h.runtime.db.query<{ withdrawn_reason: string }>(
      'select withdrawn_reason from mon.trade_ticket where capital_notice_id = $1',
      [id],
    );
    expect(ticket?.withdrawn_reason).toBe('The payment is on record as a cash flow');
    expect((await lastEvent(id))?.details).toMatchObject({
      state: { before: 'TicketDrafted', after: 'Reconciled' },
      ticket: {
        before: { state: 'Drafted', amount: AMOUNT },
        after: { state: 'Withdrawn', amount: AMOUNT },
      },
    });

    // Opened again it takes its steps once more, and its one ticket is drafted anew.
    const again = await command(id, { command: 'reopen', reason: 'It paid the call before' });
    expect(again).toMatchObject({ state: 'Extracted', ticket: { state: 'Withdrawn' } });
    await command(id, { command: 'review' });
    expect(await command(id, { command: 'draftTicket' })).toMatchObject({
      state: 'TicketDrafted',
      ticket: { id: drafted.ticket?.id, state: 'Drafted' },
    });
  });

  it('an approved ticket goes on as it does today: no payment settles its notice', async () => {
    const { of, id } = await reviewed();
    await command(id, { command: 'draftTicket' });
    // Its approval needs a verified wire, which is tested where wires are.
    await h.runtime.db.query(
      "update mon.capital_notice set state = 'TicketApproved' where id = $1",
      [id],
    );
    await takeAndApprove(ops, [thePayment(of)]);
    const going = await detail(id);
    expect(going).toMatchObject({ state: 'TicketApproved', payments: [], cashFlows: [] });
    const [payment] = await flowsOf(of);
    expect(
      await refusal(send(id, { command: 'settle', cashFlowIds: [payment?.id ?? ''] }), 409),
    ).toBe('capital_notice: settle is not allowed from TicketApproved');
  });
});

describe('a notice the portal funded itself', () => {
  it('stays finished, whatever is said of its cash flow later', async () => {
    const of = await position();
    await takeAndApprove(ops, [theCall(of), thePayment(of)]);
    const { id } = await onlyNotice(of);
    // Funding needs a verified wire and an approved ticket, which are tested where they are.
    await h.runtime.db.query('update mon.capital_notice set funded_at = now() where id = $1', [id]);
    const [payment] = await flowsOf(of);
    const saved = await edit('cash_flow', payment?.id ?? '', { amount: '1200000.00' });
    expect(saved.rows[0]?.findings[0]?.message).toBe(
      'A capital notice booked this flow and keeps its own date and amount. Correct the notice too if it was wrong.',
    );
    expect((await onlyNotice(of)).state).toBe('Reconciled');
    expect(await steps(id)).toEqual(['create', 'extract', 'settle']);
    expect(
      await refusal(send(id, { command: 'reopen', reason: 'Not the payment of it' }), 422),
    ).toBe(
      'capital_notice: this notice was funded through its trade ticket, so it stays reconciled',
    );
    const form = { kind: 'notice', recordId: id, values: { amount: '1.00' } };
    expect(await refusal(ops.post('entries', form), 400)).toBe(
      'This notice is paid, so its form does not change it any more.',
    );
  });
});

describe('who may, and who is told', () => {
  it('the deal team’s approval settles a notice, and only operations name a payment', async () => {
    const of = await position();
    await takeAndApprove(ops, [theCall(of), theCall(of, { dueDate: '2025-02-20' })]);
    const staged = await ops.take([thePayment(of), thePayment(of, { date: '2025-02-20' })]);
    await bookAs(h, 'deal_team').command(staged.id, { command: 'approve' });
    const [first] = await noticesOf(of);
    expect(first?.state).toBe('Extracted');
    const [payment] = (await detail(first?.id ?? '')).payments;
    const body = {
      command: 'settle' as const,
      cashFlowIds: payment?.cashFlows.map((f) => f.id) ?? [],
    };
    await send(first?.id ?? '', body, 'deal_team').expect(403);
    await send(first?.id ?? '', body, 'approver').expect(403);
    await send(first?.id ?? '', body).expect(200);
    await send(first?.id ?? '', { command: 'reopen', reason: 'Not this one' }, 'approver').expect(
      403,
    );

    const alone = await position();
    await takeAndApprove(ops, [theCall(alone)]);
    const file = await ops.take([thePayment(alone)]);
    await bookAs(h, 'deal_team').command(file.id, { command: 'approve' });
    expect((await onlyNotice(alone)).state).toBe('Reconciled');
  });

  it('someone outside a wall is told nothing of a notice or of a payment behind it', async () => {
    const [of, behind] = [await position(), await position()];
    await takeAndApprove(ops, [
      theCall(of),
      theCall(behind),
      theCall(behind, { dueDate: '2025-02-20' }),
      thePayment(behind),
    ]);
    const [seen] = await noticesOf(of);
    const [walled] = await noticesOf(behind);
    const [payment] = await flowsOf(behind);
    const wallId = randomUUID();
    const query = (sql: string, params: unknown[]) => h.runtime.db.query(sql, params);
    await query('insert into core.wall (id, name) values ($1, $2)', [wallId, 'Project Breakwater']);
    await query('insert into core.wall_member (wall_id, user_id) values ($1, $2)', [
      wallId,
      INSIDER_ID,
    ]);
    await query(
      `insert into core.walled_record (wall_id, entity, entity_id)
       select $1, 'investment', id from core.investment where investment_number = $2`,
      [wallId, behind.investmentNumber],
    );
    const settle = { command: 'settle' as const, cashFlowIds: [payment?.id ?? ''] };
    await open(walled?.id ?? '').expect(404);
    await send(walled?.id ?? '', settle).expect(404);
    await send(walled?.id ?? '', { command: 'reopen', reason: 'Not this one' }).expect(404);
    // A payment behind the wall and one that is not there are answered in the same words.
    expect(await refusal(send(seen?.id ?? '', settle), 422)).toBe(
      await refusal(send(seen?.id ?? '', { command: 'settle', cashFlowIds: [randomUUID()] }), 422),
    );
    const outside = await page();
    expect(outside.attention.map((n) => n.id)).not.toContain(walled?.id);
    expect(outside.toConfirm).not.toContain(walled?.id);
    expect(outside.otherAmounts).not.toContain(walled?.id);
    expect((await page(INSIDER)).toConfirm).toContain(walled?.id);
    // The one inside settles it.
    const done = await send(walled?.id ?? '', settle, INSIDER).expect(200);
    expect(capitalNoticeDetail.parse(done.body).state).toBe('Reconciled');
  });
});

describe('the figures beside it', () => {
  it('do not move by a cent when notices are settled, opened again and settled by hand', async () => {
    const of = await position();
    const FUND = { fund: FUND_FOUR, vehicle: PROGRAM };
    const dates = { issueDate: '2023-11-01', dueDate: '2023-11-15' };
    await takeAndApprove(ops, [
      thePayment(of),
      flow({ ...FUND, date: '2023-11-15', contribution: '700000.00', fee: '30000.00' }),
      flow({ ...FUND, date: '2023-12-20', recallable: '90000.00' }),
    ]);
    const held = (await ops.records('holding', `?q=${of.investmentNumber}`)).items[0]?.id ?? '';
    const vehicles = (await h.http().get('/api/v1/vehicles').set('authorization', h.as('ops.one')))
      .body as { items: { id: string }[] };
    const read = async (): Promise<unknown[]> =>
      Promise.all(
        [
          '/commitments',
          '/investments?limit=200',
          `/investments/${held}`,
          `/investments/${held}/performance`,
          ...vehicles.items.map(({ id }) => `/vehicles/${id}`),
          '/analytics/summary',
          '/analytics/pacing',
          '/monitoring/board',
        ].map(async (path) => {
          const answer = await h
            .http()
            .get(`/api/v1${path}`)
            .set('authorization', h.as('ops.one'))
            .expect(200);
          return [path, answer.body as unknown];
        }),
      );
    const before = await read();
    await takeAndApprove(ops, [
      theCall(of),
      notice({ ...FUND, ...dates, amount: '730000.00' }),
      notice({
        ...FUND,
        noticeType: 'notice_type.distribution',
        issueDate: '2023-12-10',
        dueDate: '2023-12-20',
        amount: '90000.00',
      }),
    ]);
    const settled = (await page()).items.filter(
      (n) => n.dueDate.startsWith('2023') || n.investmentNumber === of.investmentNumber,
    );
    expect(settled.map((n) => n.state)).toEqual(['Reconciled', 'Reconciled', 'Reconciled']);
    expect(await read()).toEqual(before);
    const { id } = await onlyNotice(of);
    const { payments } = await command(id, { command: 'reopen', reason: 'Looking at it again' });
    expect(await read()).toEqual(before);
    await command(id, {
      command: 'settle',
      cashFlowIds: payments[0]?.cashFlows.map((f) => f.id) ?? [],
    });
    expect(await read()).toEqual(before);
  });
});

describe('the forms and the lists', () => {
  it('a paid notice says how its form can change it, and a payment keeps the file it came from', async () => {
    const of = await position();
    await takeAndApprove(ops, [theCall(of), thePayment(of)]);
    const { id } = await onlyNotice(of);
    const form = { kind: 'notice', recordId: id, values: { amount: '1.00' } };
    expect(await refusal(ops.post('entries', form), 400)).toBe(
      'This notice is paid, so its form does not change it any more. If the payment on record is not its own, say so on the page of the notice: it is open again then, and so is its form.',
    );
    const [payment] = await flowsOf(of);
    expect(payment?.source).toBe('holdings.xlsx, row 3 of Sheet 1');
  });

  it('a corrected file is told what to do about a notice that is paid', async () => {
    const of = await position();
    await takeAndApprove(ops, [theCall(of), thePayment(of)]);
    const [row] = (await ops.read([theCall(of, { amount: '1300000.00' })])).rows;
    expect(row?.findings.map((f) => f.message)).toEqual([
      'On record is a capital call of 1,250,000 with the notice date Feb 4, 2025 and the due date Feb 18, 2025, and it is paid. If this is the same notice, leave this row out.',
    ]);
  });
});
