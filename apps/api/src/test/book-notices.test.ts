import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { capitalNoticeDetail, capitalNoticePage, problemDetails } from '@pb/contracts';
import type { BookRecord, BookRow, BookValues, CapitalNoticeRow } from '@pb/contracts';
import {
  CLIENT_FUND,
  CO_INVEST,
  FUND_FOUR,
  FUND_THREE,
  PROGRAM,
  bookAs,
  changesOf,
  countOf,
  effectsOf,
  eventsOf,
  problemsOf,
  rowsReader,
  smallBook,
  takeAndApprove,
} from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * Capital calls and distributions a sponsor gave notice of (decision 0041, D6): each goes in once,
 * at the start of its workflow, where operations review it as they do any other, and can be put
 * right from its form until they have.
 */

let h: Harness;
let ops: BookAs;

const CEDAR = 'Trial Cedar Holdings';
const NOTICES = 'mon.capital_notice';

beforeAll(async () => {
  h = await startHarness({ emptyBook: true, bookReader: rowsReader });
  ops = bookAs(h, 'ops.one');
  await takeAndApprove(ops, smallBook);
});
afterAll(async () => {
  await h.close();
});

const notice = (values: BookValues): GivenRow => ({ kind: 'notice', values });
const CALL = {
  noticeType: 'notice_type.capital_call',
  company: CEDAR,
  vehicle: CO_INVEST,
  issueDate: '2025-06-10',
  dueDate: '2025-06-24',
  amount: '1250000.00',
};
const FUND_CALL = {
  noticeType: 'notice_type.capital_call',
  fund: FUND_FOUR,
  vehicle: PROGRAM,
  issueDate: '2025-06-16',
  dueDate: '2025-07-03',
  amount: '2400000.00',
};

const codesOf = (row: BookRow | undefined): string[] => (row?.findings ?? []).map((f) => f.code);
const saysOf = (row: BookRow | undefined, code: string): string | undefined =>
  row?.findings.find((f) => f.code === code)?.message;
/** The notices the capital activity page shows, soonest due last. */
const onThePage = async (): Promise<CapitalNoticeRow[]> =>
  capitalNoticePage.parse(
    (
      await h
        .http()
        .get('/api/v1/capital-notices')
        .set('authorization', h.as('ops.one'))
        .expect(200)
    ).body,
  ).items;
const listed = async (q: string) =>
  (await ops.records('notice', `?q=${encodeURIComponent(q)}`)).items;
/** What the form of a notice is told when it cannot be kept. */
const refused = async (record: BookRecord | undefined, values: BookValues) => {
  const body = { kind: 'notice', recordId: record?.id ?? '', values };
  return problemDetails.parse((await ops.post('entries', body).expect(400)).body).detail;
};

describe('a capital notice', () => {
  it('is added at the start of its workflow, and the capital activity page shows it', async () => {
    const reading = await ops.read([notice(CALL), notice(FUND_CALL)]);
    expect(problemsOf(reading.rows)).toEqual([]);
    expect(reading.rows.map((row) => [row.title, row.effect])).toEqual([
      [`${CEDAR} in ${CO_INVEST}, Capital call, Jun 24, 2025`, 'new'],
      [`${FUND_FOUR} for ${PROGRAM}, Capital call, Jul 3, 2025`, 'new'],
    ]);
    expect(reading.rows.map(codesOf)).toEqual([[], []]);
    await takeAndApprove(ops, [notice(CALL), notice(FUND_CALL)]);
    const [ofFund, ofCompany] = await onThePage();
    expect(ofCompany).toMatchObject({
      noticeType: 'notice_type.capital_call',
      state: 'Extracted',
      vehicleName: CO_INVEST,
      investmentNumber: 'SB-001',
      companyName: CEDAR,
      commitmentId: null,
      issueDate: '2025-06-10',
      dueDate: '2025-06-24',
      amount: '1250000.00',
      currency: 'USD',
      settledAmount: null,
      daysToDue: -6,
    });
    // A notice of a fund hangs on the commitment alone (decision 0027).
    expect(ofFund).toMatchObject({
      state: 'Extracted',
      vehicleName: PROGRAM,
      investmentId: null,
      sponsorFundName: FUND_FOUR,
      amount: '2400000.00',
      daysToDue: 3,
    });
    expect(ofFund?.commitmentId).not.toBeNull();
  });

  it('is listed with where it came from, and its audit trail', async () => {
    const [record] = await listed('cedar');
    expect(record).toMatchObject({
      title: `${CEDAR} in ${CO_INVEST}, Capital call, Jun 24, 2025`,
      source: 'holdings.xlsx, row 2 of Sheet 1',
      values: {
        ...CALL,
        investmentNumber: 'SB-001',
        fund: FUND_THREE,
        currency: 'USD',
        note: null,
      },
    });
    const [event, read, ...more] = await eventsOf(h, record?.id);
    // The approved row is what a document's extraction would be: the first step is the system's.
    expect(read).toMatchObject({
      action: 'capital_notice.extract',
      entity: NOTICES,
      reason: 'taken in from holdings.xlsx',
      details: { state: { before: 'Received', after: 'Extracted' }, row: 2 },
    });
    expect(more).toEqual([]);
    expect(event).toMatchObject({
      action: 'capital_notice.create',
      entity: NOTICES,
      reason: 'taken in from holdings.xlsx',
      details: {
        about: `${CEDAR} in ${CO_INVEST}`,
        state: 'Received',
        noticeType: { before: null, after: 'notice_type.capital_call' },
        issueDate: { before: null, after: '2025-06-10' },
        dueDate: { before: null, after: '2025-06-24' },
        amount: { before: null, after: '1250000.00' },
        fileName: 'holdings.xlsx',
        sheet: 'Sheet 1',
        row: 2,
      },
    });
  });

  it('is added once, and two that say the same are two', async () => {
    expect(effectsOf((await ops.read([notice(CALL), notice(FUND_CALL)])).rows)).toEqual([
      'unchanged',
      'unchanged',
    ]);
    const twice = [notice(CALL), notice(CALL)];
    const [first, second] = (await ops.read(twice)).rows;
    expect([first?.effect, second?.effect]).toEqual(['unchanged', 'new']);
    expect(saysOf(second, 'same_notice')).toBe(
      'Row 2 gives the same notice, and both are counted. Reject one of the two if it is the same money.',
    );
    await takeAndApprove(ops, twice);
    expect(await countOf(h, NOTICES)).toBe(3);
    expect(effectsOf((await ops.read(twice)).rows)).toEqual(['unchanged', 'unchanged']);
  });

  it('shows its note from the row that gave it, and keeps it in the audit trail', async () => {
    const paid = {
      noticeType: 'notice_type.distribution',
      company: 'Sample Harbor Foods',
      vehicle: CO_INVEST,
      issueDate: '2025-05-20',
      dueDate: '2025-05-30',
      amount: '90000.00',
      note: 'Refinancing.',
    };
    await takeAndApprove(ops, [notice(paid)]);
    const [record] = await listed('harbor');
    expect(record?.values).toMatchObject({ amount: '90000.00', note: 'Refinancing.' });
    expect((await eventsOf(h, record?.id))[0]?.details).toMatchObject({ note: 'Refinancing.' });
    const noted = await ops.enter({
      kind: 'notice',
      recordId: record?.id ?? '',
      values: { note: 'Refinancing, second part.' },
    });
    expect(changesOf(noted.rows[0])).toEqual(['Note: Refinancing. to Refinancing, second part.']);
    expect((await listed('harbor'))[0]?.values.note).toBe('Refinancing, second part.');
  });
});

describe('what stops a notice', () => {
  it('is an amount of zero or below it', async () => {
    const [zero, below] = (
      await ops.read([notice({ ...CALL, amount: '0.00' }), notice({ ...CALL, amount: '-5.00' })])
    ).rows;
    expect(saysOf(zero, 'no_amount')).toBe(
      'The amount is zero, so there is nothing to pay or to receive. Leave this row out, or give the amount.',
    );
    expect(below?.effect).toBe('problem');
  });

  it('is a due date before the notice, and another currency than the investment is kept in', async () => {
    const [order, currency] = (
      await ops.read([
        notice({ ...CALL, issueDate: '2025-06-26' }),
        notice({ ...CALL, currency: 'EUR' }),
      ])
    ).rows;
    expect(saysOf(order, 'due_before_notice')).toBe(
      'The due date, Jun 24, 2025, is before the date of the notice, Jun 26, 2025. Correct one of the two.',
    );
    expect(saysOf(currency, 'currency')).toBe(
      'This is in EUR, and Trial Cedar Holdings in Sample Beach Co-Invest I is kept in USD. Nothing is converted on the way in: give it in USD, or leave this row out. The currency of an investment is changed in its own form, while it has no amounts.',
    );
  });

  it('is an investment or a commitment nobody has added', async () => {
    const reading = await ops.read([
      notice({ ...CALL, vehicle: PROGRAM }),
      notice({ ...FUND_CALL, vehicle: CO_INVEST }),
    ]);
    expect(problemsOf(reading.rows)).toEqual([
      `Sheet 1 2: ${CEDAR} is not on record as an investment of ${PROGRAM}. Add it as a holding first, or put the holding in the same file.`,
      `Sheet 1 3: No commitment to ${FUND_FOUR} by ${CO_INVEST} is on record. Add it as a fund commitment first, or put it in the same file.`,
    ]);
    expect(await countOf(h, NOTICES)).toBe(4);
  });
});

describe('a notice that may be on record already', () => {
  it('is pointed out when a corrected file comes back with another date or amount', async () => {
    const [moved, less, later] = (
      await ops.read([
        notice({ ...FUND_CALL, dueDate: '2025-07-10' }),
        notice({ ...FUND_CALL, amount: '2300000.00' }),
        notice({ ...FUND_CALL, issueDate: '2025-06-27', dueDate: '2025-07-28' }),
      ])
    ).rows;
    const words =
      'On record is a capital call of 2,400,000 with the notice date Jun 16, 2025 and the due date Jul 3, 2025. If this is the same notice, correct that one in its form and leave this row out.';
    expect([moved, less].map((row) => saysOf(row, 'same_money'))).toEqual([words, words]);
    // The next call of the same fund, for the same amount, is another one.
    expect(codesOf(later)).toEqual([]);
  });

  it('is pointed out too when both its days are put right by a few', async () => {
    const [row] = (
      await ops.read([notice({ ...FUND_CALL, issueDate: '2025-06-18', dueDate: '2025-07-07' })])
    ).rows;
    expect(saysOf(row, 'same_money')).toContain(
      'On record is a capital call of 2,400,000 with the notice date Jun 16, 2025',
    );
  });

  it('is pointed out when a corrected file gives it for another investment', async () => {
    const other = { ...CALL, company: 'Sample Harbor Foods' };
    const [row] = (await ops.read([notice(other)])).rows;
    expect(saysOf(row, 'same_money')).toBe(
      `On record is a capital call of 1,250,000 with the notice date Jun 10, 2025 and the due date Jun 24, 2025, under ${CEDAR} in ${CO_INVEST}. If this is the same notice, correct that one in its form and leave this row out.`,
    );
    // While the file still gives what is on record there, twice by now, this is another notice.
    const all = (await ops.read([notice(CALL), notice(CALL), notice(other)])).rows;
    expect(all.map((r) => [r.effect, codesOf(r)])).toEqual([
      ['unchanged', []],
      ['unchanged', []],
      ['new', []],
    ]);
    const paidOut = notice({ ...other, noticeType: 'notice_type.distribution' });
    expect((await ops.read([paidOut])).rows.map(codesOf)).toEqual([[]]);
  });

  it('is not, when the file gives both', async () => {
    const reading = await ops.read([
      notice(FUND_CALL),
      notice({ ...FUND_CALL, dueDate: '2025-07-10' }),
    ]);
    expect(reading.rows.map((row) => [row.effect, codesOf(row)])).toEqual([
      ['unchanged', []],
      ['new', []],
    ]);
  });
});

describe('the form of a notice', () => {
  it('adds one', async () => {
    const added = await ops.enter({
      kind: 'notice',
      values: { ...FUND_CALL, issueDate: '2025-04-01', dueDate: '2025-04-15', amount: '500000' },
    });
    expect(added.rows[0]).toMatchObject({ effect: 'new', status: 'promoted' });
    const [record] = await listed(FUND_FOUR);
    expect(record).toMatchObject({
      source: 'Entered in the Capital notice form',
      values: { amount: '500000.00', dueDate: '2025-04-15', fund: FUND_FOUR, company: null },
    });
  });

  it('puts one right while nobody has reviewed it', async () => {
    const [record] = await listed(FUND_FOUR);
    const saved = await ops.enter({
      kind: 'notice',
      recordId: record?.id ?? '',
      values: { dueDate: '2025-04-22', amount: '525000.00' },
    });
    expect(changesOf(saved.rows[0])).toEqual([
      'Due date: 2025-04-15 to 2025-04-22',
      'Amount: 500000.00 to 525000.00',
    ]);
    const [after] = await listed(FUND_FOUR);
    expect(after).toMatchObject({
      id: record?.id,
      values: { dueDate: '2025-04-22', amount: '525000.00', issueDate: '2025-04-01' },
    });
    const events = await eventsOf(h, record?.id);
    expect(events.at(-1)).toMatchObject({
      action: 'capital_notice.update',
      details: {
        dueDate: { before: '2025-04-15', after: '2025-04-22' },
        amount: { before: '500000.00', after: '525000.00' },
      },
    });
    // The same form again changes nothing.
    const same = await ops.enter({
      kind: 'notice',
      recordId: record?.id ?? '',
      values: { ...(after?.values ?? {}) },
    });
    expect(same.rows[0]).toMatchObject({ effect: 'unchanged', changes: [] });
  });

  it('moves one that was put under the wrong investment', async () => {
    const [record] = await listed('harbor');
    const saved = await ops.enter({
      kind: 'notice',
      recordId: record?.id ?? '',
      values: { fund: CLIENT_FUND, vehicle: PROGRAM, company: null, investmentNumber: null },
    });
    expect(saved.rows[0]?.effect).toBe('changed');
    const moved = (await onThePage()).find((row) => row.id === record?.id);
    expect(moved).toMatchObject({
      investmentId: null,
      vehicleName: PROGRAM,
      sponsorFundName: CLIENT_FUND,
      amount: '90000.00',
    });
  });

  it('is closed once operations have reviewed the notice on the capital activity page', async () => {
    const [record] = await listed('cedar');
    const reviewed = await h
      .http()
      .post(`/api/v1/capital-notices/${record?.id ?? ''}/commands`)
      .set('authorization', h.as('ops.one'))
      .set('idempotency-key', randomUUID())
      .send({ command: 'review' })
      .expect(200);
    expect(capitalNoticeDetail.parse(reviewed.body).state).toBe('Reviewed');
    expect(await refused(record, { amount: '1300000.00' })).toBe(
      'This notice has been reviewed, so its form does not change it any more. Go on with it on the capital activity page.',
    );
    expect((await listed('cedar'))[0]?.values.amount).toBe('1250000.00');
    // A file that gives it again still finds it.
    expect(effectsOf((await ops.read([notice(CALL)])).rows)).toEqual(['unchanged']);
  });

  it('leaves the amount of a distribution alone while its parts add up to it', async () => {
    const paid = {
      ...FUND_CALL,
      noticeType: 'notice_type.distribution',
      issueDate: '2025-05-05',
      dueDate: '2025-05-19',
      amount: '300000.00',
    };
    await takeAndApprove(ops, [notice(paid)]);
    const record = (await listed(FUND_FOUR)).find((n) => n.values.dueDate === '2025-05-19');
    await h.runtime.db.query(
      `update mon.capital_notice set split = '{"income":"100000.00","return_of_capital":"200000.00"}'
        where id = $1`,
      [record?.id],
    );
    for (const values of [
      { amount: '310000.00' },
      { noticeType: 'notice_type.capital_call' },
      { fund: null, company: CEDAR, vehicle: CO_INVEST },
    ])
      expect(await refused(record, values)).toBe(
        'This notice is split into parts that add up to its amount, so its form changes its dates and nothing else.',
      );
    await ops.enter({
      kind: 'notice',
      recordId: record?.id ?? '',
      values: { dueDate: '2025-05-20' },
    });
    expect((await listed(FUND_FOUR)).map((n) => n.values.dueDate)).toContain('2025-05-20');
  });
});

describe('the rows of one file', () => {
  it('may open a commitment and give its first call', async () => {
    const fund = 'Trial Meadow Partners I';
    await takeAndApprove(ops, [
      notice({ ...FUND_CALL, fund, amount: '750000.00' }),
      {
        kind: 'commitment',
        values: {
          vehicle: PROGRAM,
          fund,
          sponsor: 'Trial Meadow Partners',
          committed: '15000000.00',
          commitmentDate: '2025-05-30',
        },
      },
    ]);
    expect((await listed('meadow'))[0]?.values).toMatchObject({ fund, amount: '750000.00' });
  });
});
