import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commitmentList, investmentDetail, problemDetails } from '@pb/contracts';
import type { BookEntryBody, BookFile, BookRow, BookValues } from '@pb/contracts';
import {
  CLIENT,
  CLIENT_FUND,
  CONTINUATION_FUND,
  CO_INVEST,
  FUND_FOUR,
  PROGRAM,
  bookAs,
  changesOf,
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
 * Values and capital account statements (decision 0041, D8 and D9): what a sponsor says a position
 * is worth is locked as it says it, a statement is kept as stated beside it, and a value that is
 * locked already changes only on an approver's word and for a reason.
 */

let h: Harness;
let ops: BookAs;
let head: BookAs;

beforeAll(async () => {
  h = await startHarness({ emptyBook: true, bookReader: rowsReader });
  ops = bookAs(h, 'ops.one');
  head = bookAs(h, 'head.one');
  await takeAndApprove(ops, smallBook);
});
afterAll(async () => {
  await h.close();
});

const mark = (values: BookValues): GivenRow => ({ kind: 'mark', values });
const statement = (values: BookValues): GivenRow => ({ kind: 'statement', values });
const CEDAR = { company: 'Trial Cedar Holdings', vehicle: CO_INVEST };
const ACCOUNT = { fund: FUND_FOUR, vehicle: PROGRAM };

const codesOf = (row: BookRow | undefined): string[] => (row?.findings ?? []).map((f) => f.code);
const saysOf = (row: BookRow | undefined, code: string): string | undefined =>
  row?.findings.find((f) => f.code === code)?.message;
const refusal = async (staged: BookFile, book: BookAs, status: number, reason?: string) =>
  problemDetails.parse(
    (
      await book
        .post(`files/${staged.id}/commands`, {
          command: 'approve',
          rowIds: staged.rows.map((row) => row.id),
          ...(reason === undefined ? {} : { reason }),
        })
        .expect(status)
    ).body,
  );

interface Version {
  version: number;
  state: string;
  value: string;
  method: string;
  prepared: string | null;
  inputs: Record<string, unknown>;
}
/** Every version of the values of an investment, by its number. */
const versionsOf = (number: string, asOf: string): Promise<Version[]> =>
  h.runtime.db.query<Version>(
    `select v.version, v.state, v.fair_value::text as value, v.method, v.prepared_by as prepared, v.inputs
       from mon.valuation v join core.investment i on i.id = v.investment_id
      where i.investment_number = $1 and v.period_end = $2 order by v.version`,
    [number, asOf],
  );
const account = async (fund = FUND_FOUR) =>
  commitmentList
    .parse(
      (await h.http().get('/api/v1/commitments').set('authorization', h.as('ops.one')).expect(200))
        .body,
    )
    .items.find((row) => row.sponsorFundName === fund);
const listed = async (kind: 'mark' | 'statement', q: string) =>
  (await ops.records(kind, `?q=${encodeURIComponent(q)}`)).items;

describe('a value', () => {
  it('is locked for its date as it is stated, and the investment page shows it', async () => {
    const given = [
      mark({ ...CEDAR, asOf: '2025-03-31', value: '14250000.00', note: 'From the Q1 report' }),
      mark({ investmentNumber: 'SB-001', asOf: '2024-12-31', value: '13900000.00' }),
    ];
    const reading = await ops.read(given);
    expect(problemsOf(reading.rows)).toEqual([]);
    expect(reading.rows[0]).toMatchObject({
      title: `Trial Cedar Holdings in ${CO_INVEST}, Mar 31, 2025`,
      effect: 'new',
      changes: [],
    });
    await takeAndApprove(ops, given);
    expect(await versionsOf('SB-001', '2025-03-31')).toEqual([
      {
        version: 1,
        state: 'Locked',
        value: '14250000.00',
        method: 'valuation_method.sponsor_mark',
        prepared: null,
        inputs: { source: 'holdings.xlsx, row 2 of Sheet 1', note: 'From the Q1 report' },
      },
    ]);
    const [found] = (await ops.records('holding', '?q=SB-001')).items;
    const detail = investmentDetail.parse(
      (
        await h
          .http()
          .get(`/api/v1/investments/${found?.id ?? ''}`)
          .set('authorization', h.as('ops.one'))
          .expect(200)
      ).body,
    );
    expect(detail).toMatchObject({ nav: '14250000', navDate: '2025-03-31' });
    expect(detail.valuations).toHaveLength(2);
    // The same file again says nothing new.
    expect(effectsOf((await ops.read(given)).rows)).toEqual(['unchanged', 'unchanged']);
  });

  it('is listed with its method, its note and where it came from', async () => {
    const [q4, q1] = await listed('mark', 'cedar');
    expect(q4).toMatchObject({ values: { asOf: '2024-12-31', note: null } });
    expect(q1).toMatchObject({
      title: `Trial Cedar Holdings in ${CO_INVEST}, Mar 31, 2025`,
      source: 'holdings.xlsx, row 2 of Sheet 1',
      values: {
        investmentNumber: 'SB-001',
        company: 'Trial Cedar Holdings',
        vehicle: CO_INVEST,
        asOf: '2025-03-31',
        value: '14250000.00',
        currency: 'USD',
        method: 'valuation_method.sponsor_mark',
        note: 'From the Q1 report',
      },
    });
    const events = await eventsOf(h, q1?.id);
    expect(events.map((e) => e.action)).toEqual(['valuation.lock']);
    expect(events[0]?.details).toMatchObject({
      fairValue: { before: null, after: '14250000.00' },
      fileName: 'holdings.xlsx',
      row: 2,
    });
  });

  it('that is locked changes on an approver and a reason, and the first version is kept', async () => {
    const staged = await ops.take([
      mark({
        ...CEDAR,
        asOf: '2025-03-31',
        value: '14100000.00',
        method: 'valuation_method.market_multiple',
      }),
    ]);
    expect(staged.rows[0]?.effect).toBe('changed');
    expect(changesOf(staged.rows[0])).toEqual([
      'Value at Mar 31, 2025: 14250000.00 to 14100000.00',
      'Method at Mar 31, 2025: valuation_method.sponsor_mark to valuation_method.market_multiple',
    ]);
    expect(codesOf(staged.rows[0])).toEqual(['value_locked']);
    await refusal(staged, ops, 403, 'The sponsor restated it');
    const unsaid = await refusal(staged, head, 422);
    expect(unsaid.errors?.[0]?.path).toBe('reason');
    await head.command(staged.id, { command: 'approve', reason: 'The sponsor restated it' });
    expect(
      (await versionsOf('SB-001', '2025-03-31')).map((v) => `${v.version} ${v.state} ${v.value}`),
    ).toEqual(['1 Reopened 14250000.00', '2 Locked 14100000.00']);
  });

  it('belongs to the position of a fund commitment, and never to the account of one client', async () => {
    const reading = await ops.read([
      mark({ fund: CLIENT_FUND, asOf: '2025-03-31', value: '9000000.00' }),
      mark({ fund: CONTINUATION_FUND, asOf: '2025-03-31', value: '41000000.00' }),
    ]);
    expect(codesOf(reading.rows[0])).toContain('client_account');
    expect(codesOf(reading.rows[1])).toContain('read_as_investment');
    await takeAndApprove(ops, [mark({ ...ACCOUNT, asOf: '2024-12-31', value: '7500000.00' })]);
    expect(await account()).toMatchObject({ nav: '7500000', navDate: '2024-12-31' });
    const [shown] = await listed('mark', FUND_FOUR);
    expect(shown?.title).toBe(`${FUND_FOUR} for ${PROGRAM}, Dec 31, 2024`);
    expect(shown?.values).toMatchObject({ company: null, fund: FUND_FOUR, vehicle: PROGRAM });
  });

  it('is looked at twice when it is negative, ahead of today or from before the investment', async () => {
    const reading = await ops.read([
      mark({ ...CEDAR, asOf: '2024-06-30', value: '-5.00' }),
      mark({ ...CEDAR, asOf: '2099-12-31', value: '5.00' }),
      mark({ ...CEDAR, asOf: '2021-12-31', value: '5.00' }),
      mark({ ...CEDAR, asOf: '2024-09-30', value: '5.00', currency: 'EUR' }),
    ]);
    expect(reading.rows.map(codesOf)).toEqual([
      ['value_negative'],
      ['date_ahead'],
      ['before_it_began'],
      ['currency'],
    ]);
  });

  it('is changed in its own form, at its own date', async () => {
    const [q4] = await listed('mark', 'cedar');
    const edit = (values: BookValues, reason?: string): BookEntryBody => ({
      kind: 'mark',
      recordId: q4?.id ?? '',
      values,
      ...(reason === undefined ? {} : { reason }),
    });
    const saved = await head.enter(edit({ value: '13800000.00' }, 'A typing slip'));
    expect(changesOf(saved.rows[0])).toEqual(['Value at Dec 31, 2024: 13900000.00 to 13800000.00']);
    await ops.post('entries', edit({ value: '1.00' }, 'Not mine')).expect(404);
    const [now] = await listed('mark', 'cedar');
    const again = { ...edit({}), recordId: now?.id ?? '' };
    // The method alone is a new version too. A note alone changes nothing that is locked, and is kept.
    const method = await head.enter({
      ...again,
      values: { method: 'valuation_method.cost' },
      reason: 'Held at cost',
    });
    expect(changesOf(method.rows[0])).toEqual([
      'Method at Dec 31, 2024: valuation_method.sponsor_mark to valuation_method.cost',
    ]);
    const [last] = await listed('mark', 'cedar');
    const noted = await head.enter({ ...again, recordId: last?.id ?? '', values: { note: 'Why' } });
    expect(changesOf(noted.rows[0])).toEqual(['Note: none to Why']);
    expect(codesOf(noted.rows[0])).toEqual([]);
    const [withNote] = await listed('mark', 'cedar');
    expect([withNote?.id, withNote?.values.note]).toEqual([last?.id, 'Why']);
    expect((await eventsOf(h, last?.id)).at(-1)).toMatchObject({
      action: 'valuation.update',
      details: { note: { before: null, after: 'Why' } },
    });
    const moved = problemDetails.parse(
      (
        await head
          .post('entries', { ...again, recordId: last?.id ?? '', values: { asOf: '2024-09-30' } })
          .expect(400)
      ).body,
    );
    expect(moved.errors).toEqual([
      {
        path: 'values.asOf',
        message:
          'This form is about the value at Dec 31, 2024. Add the one at Sep 30, 2024 as a new value.',
      },
    ]);
    const elsewhere = problemDetails.parse(
      (
        await head
          .post('entries', {
            ...again,
            recordId: last?.id ?? '',
            values: { company: 'Sample Harbor Foods' },
          })
          .expect(400)
      ).body,
    );
    expect(elsewhere.detail).toContain('This form is about Trial Cedar Holdings');
  });
});

const q1: BookValues = {
  ...ACCOUNT,
  asOf: '2025-03-31',
  periodStart: '2025-01-01',
  opening: '7500000.00',
  contributionsInPeriod: '1000000.00',
  distributionsInPeriod: '-200000.00',
  feesInPeriod: '-50000.00',
  gainInPeriod: '350000.00',
  value: '8600000.00',
  paidIn: '8000000.00',
  distributions: '700000.00',
  recallable: '500000.00',
  unfunded: '12500000.00',
  statedMultiple: '1.1625',
  statedIrr: '0.0875',
};

describe('a capital account statement', () => {
  it('may leave less than nothing to call, which is asked about unless more was called', async () => {
    const left = (asOf: string, more: BookValues): GivenRow =>
      statement({ ...ACCOUNT, asOf, value: '8000000.00', ...more });
    const reading = await ops.read([
      left('2025-06-30', {
        paidIn: '21500000.00',
        recallable: '500000.00',
        unfunded: '-1000000.00',
      }),
      left('2025-09-30', {
        paidIn: '8000000.00',
        recallable: '500000.00',
        unfunded: '-12500000.00',
      }),
      left('2025-12-31', { unfunded: '-12500000.00' }),
      left('2025-12-31', { paidIn: '20000000.00', unfunded: '0.00' }),
    ]);
    expect(reading.rows.map((row) => saysOf(row, 'unfunded_below_zero'))).toEqual([
      undefined,
      'What is left to call is below zero, as it is once more was called than was committed. Here 8,000,000 of 20,000,000 was paid in. Check its sign.',
      'What is left to call is below zero, as it is once more was called than was committed. Check its sign.',
      undefined,
    ]);
    expect(reading.rows[0]?.values.unfunded).toBe('-1000000.00');
  });

  it('is kept as it is stated, and its closing balance is the value of the date', async () => {
    const reading = await ops.read([statement(q1)]);
    expect(problemsOf(reading.rows)).toEqual([]);
    expect(reading.rows[0]).toMatchObject({
      title: `${FUND_FOUR} for ${PROGRAM}, Mar 31, 2025`,
      effect: 'new',
      changes: [],
    });
    // The balances tie once the fees are taken off apart from the gain.
    expect(codesOf(reading.rows[0])).toEqual([]);
    await takeAndApprove(ops, [statement(q1)]);
    const [shown] = await listed('statement', FUND_FOUR);
    expect(shown).toMatchObject({
      title: `${FUND_FOUR} for ${PROGRAM}, Mar 31, 2025`,
      source: 'holdings.xlsx, row 2 of Sheet 1',
      values: {
        fund: FUND_FOUR,
        vehicle: PROGRAM,
        client: null,
        asOf: '2025-03-31',
        periodStart: '2025-01-01',
        opening: '7500000.00',
        contributionsInPeriod: '1000000.00',
        // Kept positive, whichever way the statement writes them.
        distributionsInPeriod: '200000.00',
        feesInPeriod: '50000.00',
        gainInPeriod: '350000.00',
        value: '8600000.00',
        committed: null,
        paidIn: '8000000.00',
        statedMultiple: '1.1625',
        statedIrr: '0.0875',
      },
    });
    expect(await account()).toMatchObject({ nav: '8600000', navDate: '2025-03-31' });
    expect((await eventsOf(h, shown?.id))[0]).toMatchObject({
      action: 'position_statement.create',
      details: {
        about: `${FUND_FOUR} for ${PROGRAM}`,
        sourceKind: 'capital_account',
        paidIn: { before: null, after: '8000000.00' },
        fileName: 'holdings.xlsx',
      },
    });
    expect(effectsOf((await ops.read([statement(q1)])).rows)).toEqual(['unchanged']);
  });

  it('keeps the figures of a schedule of the same date apart from its own', async () => {
    await takeAndApprove(ops, [
      {
        kind: 'commitment',
        values: {
          ...ACCOUNT,
          committed: '20000000.00',
          asOf: '2025-03-31',
          paidIn: '7990000.00',
          value: '8600000.00',
        },
      },
    ]);
    expect((await listed('statement', FUND_FOUR))[0]?.values.paidIn).toBe('8000000.00');
    expect((await ops.records('commitment', '?q=IV')).items[0]?.values.paidIn).toBe('7990000.00');
  });

  it('is restated figure by figure, and what it said first can still be read', async () => {
    const staged = await ops.take([statement({ ...q1, paidIn: '8050000.00' })]);
    expect(changesOf(staged.rows[0])).toEqual([
      'Contributions to date at Mar 31, 2025: 8000000.00 to 8050000.00',
    ]);
    await ops.command(staged.id, { command: 'approve' });
    const rows = await h.runtime.db.query<{ status: string; paid: string }>(
      `select status, paid_in::text as paid from mon.position_statement
        where source_kind = 'capital_account' order by created_at`,
      [],
    );
    expect(rows.map((r) => `${r.status} ${r.paid}`)).toEqual([
      'record_status.superseded 8000000.00',
      'record_status.approved 8050000.00',
    ]);
  });

  it('that closes on another value than the one locked needs an approver', async () => {
    const staged = await ops.take([
      statement({ ...ACCOUNT, asOf: '2024-12-31', value: '7600000.00', unfunded: '13500000.00' }),
    ]);
    expect(staged.rows[0]?.effect).toBe('changed');
    expect(changesOf(staged.rows[0])).toEqual([
      'Closing balance at Dec 31, 2024: 7500000.00 to 7600000.00',
      'Unfunded at Dec 31, 2024: none to 13500000.00',
    ]);
    await refusal(staged, ops, 403, 'Restated');
    await head.command(staged.id, { command: 'approve', reason: 'The statement is final' });
    expect((await listed('mark', FUND_FOUR))[0]?.values.value).toBe('7600000.00');
  });

  it('says what does not add up, by how much, and lets rounding pass', async () => {
    const at = (values: BookValues): GivenRow =>
      statement({ ...ACCOUNT, asOf: '2024-09-30', ...values });
    const says = async (values: BookValues) =>
      saysOf((await ops.read([at(values)])).rows[0], 'does_not_add_up');
    expect(
      await says({
        opening: '7000000.00',
        contributionsInPeriod: '500000.00',
        gainInPeriod: '-100000.00',
        value: '7450000.00',
      }),
    ).toBe(
      'The balances do not add up: the opening balance of 7,000,000, plus contributions of 500,000 and less a loss of 100,000 comes to 7,400,000, and the closing balance is 7,450,000. Check the row against the statement.',
    );
    // Written in thousands, each line is rounded on its own.
    const rounded = {
      opening: '7000000.00',
      contributionsInPeriod: '501000.00',
      gainInPeriod: '-100000.00',
      value: '7400000.00',
    };
    expect(await says(rounded)).toBeUndefined();
    expect(await says({ ...rounded, opening: '7000000.01' })).toBeDefined();
    // Without a gain or an opening balance there is nothing to add up.
    expect(await says({ opening: '1.00', value: '7400000.00' })).toBeUndefined();
  });

  it('holds back what cannot be so, and points at what differs from the record', async () => {
    const at = (values: BookValues): GivenRow =>
      statement({ ...ACCOUNT, asOf: '2024-09-30', value: '7000000.00', ...values });
    const [order] = (await ops.read([at({ periodStart: '2024-12-01' })])).rows;
    expect(saysOf(order, 'period_order')).toBe(
      'The period starts on Dec 1, 2024 and ends on Sep 30, 2024. Correct one of the two dates.',
    );
    const [other] = (await ops.read([at({ committed: '25000000.00' })])).rows;
    expect(saysOf(other, 'commitment_differs')).toBe(
      'The statement says 25,000,000 was committed, and the record says 20,000,000. The statement is kept as it is and the record is not changed: correct the commitment in its own form if the statement is right.',
    );
    const [client] = (
      await ops.read([
        statement({ ...CEDAR, client: CLIENT, asOf: '2024-09-30', value: '7000000.00' }),
      ])
    ).rows;
    expect(codesOf(client)).toContain('client_not_kept');
    expect(client?.effect).toBe('problem');
  });

  it('asks about an IRR that was meant as a percentage, whoever states it', async () => {
    const at = { asOf: '2024-09-30', value: '7000000.00' };
    const { rows } = await ops.read([
      statement({ ...ACCOUNT, ...at, statedIrr: '12.5' }),
      statement({ ...ACCOUNT, ...at, asOf: '2024-06-30', statedIrr: '-0.4' }),
      { kind: 'holding', values: { ...CEDAR, ...at, statedIrr: '17' } },
    ]);
    expect(saysOf(rows[0], 'irr_scale')).toBe(
      'The stated IRR reads as 1250.0% a year. If 12.5% is meant, correct the figure.',
    );
    expect(codesOf(rows[1])).toEqual([]);
    expect(saysOf(rows[2], 'irr_scale')).toContain('If 17% is meant');
    // 0.22 in a column of 18 and 9.5 is read as less than a quarter of a percent.
    const small = await ops.read([
      statement({ ...ACCOUNT, ...at, statedIrr: '0.0022' }),
      statement({ ...ACCOUNT, ...at, asOf: '2024-06-30', statedIrr: '-0.005' }),
      statement({ ...ACCOUNT, ...at, asOf: '2024-03-31', statedIrr: '0' }),
      statement({ ...ACCOUNT, ...at, asOf: '2023-12-31', statedIrr: '0.01' }),
    ]);
    expect(small.rows.map((row) => saysOf(row, 'irr_scale'))).toEqual([
      'The stated IRR reads as 0.22% a year. If 22% is meant, correct the figure.',
      'The stated IRR reads as -0.5% a year. If -50% is meant, correct the figure.',
      undefined,
      undefined,
    ]);
  });

  it('asks about a 0 for what was paid in beside a value or money received, whoever states it', async () => {
    const at = { ...ACCOUNT, asOf: '2024-09-30' };
    const ask = 'If what was paid in is not known, leave it empty: a 0 says that nothing was.';
    const { rows } = await ops.read([
      statement({ ...at, paidIn: '0.00', distributions: '0.00', value: '9000000.00' }),
      { kind: 'holding', values: { ...CEDAR, asOf: at.asOf, paidIn: '0', value: '9000000.00' } },
      statement({ ...at, asOf: '2024-06-30', paidIn: '0.00', distributions: '500000.00' }),
      // Nothing was called and nothing is there yet: no question.
      statement({ ...at, asOf: '2024-03-31', paidIn: '0.00', distributions: '0.00', value: '0' }),
      statement({ ...at, asOf: '2023-12-31', value: '9000000.00' }),
    ]);
    const worth = `It says that nothing was paid in by Sep 30, 2024 and gives a value of 9,000,000. ${ask}`;
    expect(rows.map((row) => saysOf(row, 'nothing_paid_in'))).toEqual([
      worth,
      worth,
      `It says that nothing was paid in by Jun 30, 2024 and that 500,000 was received. ${ask}`,
      undefined,
      undefined,
    ]);
    expect(rows[0]!.findings.find(({ code }) => code === 'nothing_paid_in')).toMatchObject({
      severity: 'warning',
      field: 'paidIn',
    });
  });

  it('may write what we paid as money out: its balances, or its whole sheet, show which way', async () => {
    const at = (asOf: string, values: BookValues): GivenRow =>
      statement({ ...ACCOUNT, asOf, value: '7000000.00', ...values });
    const balances = { opening: '6000000.00', gainInPeriod: '200000.00' };
    const paid =
      'The contributions of the period are written with a minus: read as 800,000 paid in.';
    // Every contribution of the sheet has the minus: it is how the sheet is written.
    const [first, second] = (
      await ops.read([
        at('2024-09-30', { contributionsInPeriod: '-800000.00', feesInPeriod: '-1.00' }),
        at('2024-06-30', { ...balances, contributionsInPeriod: '-800000.00' }),
      ])
    ).rows;
    expect(first?.values).toMatchObject({
      contributionsInPeriod: '800000.00',
      feesInPeriod: '1.00',
    });
    expect([saysOf(first, 'sign_turned'), saysOf(second, 'sign_turned')]).toEqual([paid, paid]);
    // Beside contributions without one, only the balances of the row itself can say so.
    const mixed = (
      await ops.read([
        at('2024-09-30', { contributionsInPeriod: '500000.00' }),
        at('2024-06-30', { ...balances, contributionsInPeriod: '-800000.00' }),
        at('2024-03-31', { contributionsInPeriod: '-800000.00' }),
      ])
    ).rows;
    expect(mixed.map((row) => row.effect)).toEqual(['new', 'new', 'problem']);
    expect(saysOf(mixed[2], 'sign_differs')).toBe(
      'The contributions of the period are negative. Give them without the sign, or as distributions if the money came back.',
    );
    // Balances that only add up with the minus say the money came back, whatever the sheet does.
    const back = { opening: '8000000.00', gainInPeriod: '-200000.00' };
    const returned = (
      await ops.read([
        at('2024-09-30', { contributionsInPeriod: '-800000.00' }),
        at('2024-06-30', { ...back, contributionsInPeriod: '-800000.00' }),
      ])
    ).rows;
    expect(returned.map(codesOf)).toEqual([['sign_differs'], ['sign_differs']]);
  });

  it('has the same sign for its distributions in every row of a sheet, or the odd one is said', async () => {
    const at = (asOf: string, distributionsInPeriod: string): GivenRow =>
      statement({ ...ACCOUNT, asOf, distributionsInPeriod, value: '7000000.00' });
    const rows = (
      await ops.read([
        at('2024-09-30', '-300000.00'),
        at('2024-06-30', '-200000.00'),
        at('2024-03-31', '100000.00'),
      ])
    ).rows;
    expect(rows.map((row) => row.values.distributionsInPeriod)).toEqual([
      '300000.00',
      '200000.00',
      '100000.00',
    ]);
    expect(rows.map((row) => saysOf(row, 'sign_differs'))).toEqual([
      undefined,
      undefined,
      'The distributions of the period have another sign here than in the other rows of the sheet. They are read as 100,000 paid out: check the row.',
    ]);
  });

  it("is all there is of a client's own account: nothing of it is locked", async () => {
    const staged = await takeAndApprove(ops, [
      statement({
        fund: CLIENT_FUND,
        client: CLIENT,
        asOf: '2025-03-31',
        value: '4400000.00',
        paidIn: '3000000.00',
      }),
    ]);
    expect(codesOf(staged.rows[0])).toContain('value_in_statement_only');
    expect((await listed('statement', CLIENT))[0]?.values).toMatchObject({
      fund: CLIENT_FUND,
      client: CLIENT,
      investmentNumber: null,
      value: '4400000.00',
    });
    expect((await account(CLIENT_FUND))?.nav).toBe('4400000');
  });

  it('is changed in its own form: what the form leaves out stays', async () => {
    const all = await listed('statement', FUND_FOUR);
    const last = all.at(-1);
    const saved = await ops.enter({
      kind: 'statement',
      recordId: last?.id ?? '',
      values: { recallable: null, note: 'Final, audited' },
    });
    expect(changesOf(saved.rows[0])).toEqual([
      'Recallable distributions to date at Mar 31, 2025: 500000.00 to none',
      'Note at Mar 31, 2025: none to Final, audited',
    ]);
    const now = (await listed('statement', FUND_FOUR)).at(-1);
    expect(now).toMatchObject({
      source: 'Entered in the Capital account statement form',
      values: { paidIn: '8050000.00', recallable: null, note: 'Final, audited' },
    });
    // A value that another record changed since is not put back by a form that did not touch it.
    const [value] = (await listed('mark', FUND_FOUR)).slice(-1);
    await head.enter({
      kind: 'mark',
      recordId: value?.id ?? '',
      values: { value: '8700000.00' },
      reason: 'Restated by the sponsor',
    });
    const again = await ops.enter({
      kind: 'statement',
      recordId: now?.id ?? '',
      values: { unfunded: '12400000.00' },
    });
    expect(changesOf(again.rows[0])).toEqual([
      'Unfunded at Mar 31, 2025: 12500000.00 to 12400000.00',
    ]);
    expect((await account())?.nav).toBe('8700000');
    const moved = await ops
      .post('entries', {
        kind: 'statement',
        recordId: (await listed('statement', FUND_FOUR)).at(-1)?.id ?? '',
        values: { asOf: '2025-06-30' },
      })
      .expect(400);
    expect(problemDetails.parse(moved.body).detail).toBe(
      'This form is about the statement at Mar 31, 2025. Add the one at Jun 30, 2025 as a new statement.',
    );
  });
});

describe('a note with no figure to stand beside', () => {
  it('is shown with the commitment its row is about, until a statement has one of its own', async () => {
    const from = (values: BookValues): GivenRow => ({
      kind: 'commitment',
      values: { fund: FUND_FOUR, vehicle: PROGRAM, committed: '20000000.00', ...values },
    });
    const note = async (): Promise<string | null | undefined> =>
      (await ops.records('commitment', '?q=IV')).items.find(
        ({ values }) => values.vehicle === PROGRAM && values.client === null,
      )?.values.note;
    const file = await takeAndApprove(ops, [from({ note: 'Fund tracker.xlsx, row 14' })]);
    expect(file.rows.flatMap(codesOf)).toEqual([]);
    expect(await note()).toBe('Fund tracker.xlsx, row 14');
    // A note about an earlier day is not one about the figures of the latest.
    await takeAndApprove(ops, [from({ asOf: '2025-06-30', paidIn: '9000000.00' })]);
    expect(await note()).toBe('Fund tracker.xlsx, row 14');
    await takeAndApprove(ops, [from({ asOf: '2024-12-31', note: 'Q4 tracker, row 9' })]);
    expect(await note()).toBe('Fund tracker.xlsx, row 14');
    await takeAndApprove(ops, [
      from({ asOf: '2025-06-30', paidIn: '9000000.00', note: 'Q2 tracker, row 11' }),
    ]);
    expect(await note()).toBe('Q2 tracker, row 11');
  });
});

describe('one value, whoever states it', () => {
  it('is locked once for a holding, a value and a statement that agree', async () => {
    const at = { ...CEDAR, asOf: '2023-12-31' };
    const given: GivenRow[] = [
      { kind: 'holding', values: { ...at, cost: '10000000.00', value: '12000000.00' } },
      mark({ ...at, value: '12000000.00', method: 'valuation_method.dcf' }),
      statement({ ...at, value: '12000000.00', paidIn: '10000000.00' }),
      mark({ investmentNumber: 'SB-001', asOf: '2023-12-31', value: '12000000.00' }),
    ];
    const reading = await ops.read(given);
    expect(problemsOf(reading.rows)).toEqual([]);
    expect(saysOf(reading.rows[3], 'same_record')).toBe(
      'Row 3 is about the same value: the two are kept as one.',
    );
    await takeAndApprove(ops, given);
    expect(await versionsOf('SB-001', '2023-12-31')).toMatchObject([
      { version: 1, state: 'Locked', value: '12000000.00', method: 'valuation_method.dcf' },
    ]);
    expect(effectsOf((await ops.read(given)).rows)).toEqual([
      'unchanged',
      'unchanged',
      'unchanged',
      'unchanged',
    ]);
  });

  it('is never locked while the rows of a file disagree on it', async () => {
    const reading = await ops.read([
      mark({ ...CEDAR, asOf: '2023-09-30', value: '11000000.00' }),
      statement({ ...CEDAR, asOf: '2023-09-30', value: '11500000.00' }),
      mark({ ...CEDAR, asOf: '2023-09-29', value: '11000000.00' }),
    ]);
    expect(problemsOf(reading.rows)).toEqual([
      `Sheet 1 3: Row 2 gives another closing balance for Trial Cedar Holdings in ${CO_INVEST} at Sep 30, 2023. Correct one of the two.`,
      'Sheet 1 4: Row 2 gives the value of the same quarter at Sep 30, 2023, and a quarter has one. Leave one of the two out.',
    ]);
  });

  it('opens the position of a commitment that has none yet', async () => {
    await h.runtime.db.query(
      `insert into core.sponsor_fund (sponsor_id, name, canonical_name)
       select sponsor_id, 'Mock Meadow Fund I', 'mock meadow fund i' from core.sponsor_fund limit 1`,
      [],
    );
    await h.runtime.db.query(
      `insert into core.commitment (vehicle_id, sponsor_fund_id, commitment_date, amount, currency)
       select v.id, f.id, '2022-03-31', 5000000, 'USD'
         from core.vehicle v, core.sponsor_fund f where v.name = $1 and f.name = 'Mock Meadow Fund I'`,
      [PROGRAM],
    );
    const given = [mark({ fund: 'Mock Meadow Fund I', asOf: '2025-03-31', value: '6100000.00' })];
    const staged = await takeAndApprove(ops, given);
    expect(codesOf(staged.rows[0])).toEqual(['vehicle_found', 'position_opened']);
    expect(await account('Mock Meadow Fund I')).toMatchObject({
      nav: '6100000',
      navDate: '2025-03-31',
    });
    expect(effectsOf((await ops.read(given)).rows)).toEqual(['unchanged']);
  });
});
