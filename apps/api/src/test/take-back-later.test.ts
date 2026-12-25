import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { problemDetails, valuationRow } from '@pb/contracts';
import type { BookValues, TakeBack } from '@pb/contracts';
import {
  CO_INVEST,
  FUND_THREE,
  bookAs,
  effectsOf,
  eventsOf,
  rowsReader,
  smallBook,
  takeAndApprove,
} from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';
import {
  differences,
  outcomeInList,
  takeBackAs,
  takeItBack,
  trailOf,
  wholeBook,
} from './take-back-kit.js';
import type { TakeBackAs } from './take-back-kit.js';

/*
 * What later work does to taking a file back (decision 0041 D39, docs/18 section 28): what rests on
 * a record of the file is named and keeps it, and nothing goes back over a value that somebody gave
 * since. Then who may ask and decide, twice and at once.
 */

let h: Harness;
let ops: BookAs;
let approver: BookAs;
let back: TakeBackAs;
let head: TakeBackAs;

const INSIDER = 'ops.inside';
const INSIDER_ID = randomUUID();
const HEAD_INSIDE = 'head.inside';
const HEAD_INSIDE_ID = randomUUID();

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
        roles: ['operations' as const, 'deal_team' as const],
        clientIds: [],
      },
      {
        id: HEAD_INSIDE_ID,
        externalId: HEAD_INSIDE,
        displayName: 'Test head inside',
        email: 'head.inside@portfolio-beach.example',
        roles: ['approver' as const, 'deal_team' as const],
        clientIds: [],
      },
    ],
  });
  ops = bookAs(h, 'ops.one');
  approver = bookAs(h, 'head.one');
  back = takeBackAs(h, 'ops.one');
  head = takeBackAs(h, 'head.one');
  await takeAndApprove(ops, smallBook);
}, 120_000);
afterAll(async () => {
  await h.close();
});

const CEDAR = { investmentNumber: 'SB-001', vehicle: CO_INVEST };
const mark = (values: BookValues): GivenRow => ({ kind: 'mark', values });
const call = (values: BookValues): GivenRow => ({
  kind: 'notice',
  values: { noticeType: 'notice_type.capital_call', ...CEDAR, ...values },
});
const paid = (values: BookValues): GivenRow => ({
  kind: 'cash_flow',
  values: { flowType: 'flow_type.contribution', ...CEDAR, ...values },
});
const company = (values: BookValues): GivenRow => ({ kind: 'company', values });
const quarter = (values: BookValues): GivenRow => ({ kind: 'quarter', values });

const refusal = async (test: ReturnType<TakeBackAs['send']>, status: number): Promise<string> =>
  problemDetails.parse((await test.expect(status)).body).detail ?? '';
/** What stays, in short: why, for which file, and how many of what. */
const staysOf = ({ stays }: TakeBack): (string | null)[][] =>
  stays.map(({ because, fileId, rows }) => [
    because,
    fileId,
    rows.map(({ called, count }) => `${count} ${called}`).join(', '),
  ]);
const RESTED =
  'Something rests on everything this file added. Take that back first, then this file.';

describe('a later file', () => {
  it('that paid a notice keeps it, and the notice waits again once the payment is taken back', async () => {
    const before = await wholeBook(h);
    const notice = await takeAndApprove(ops, [
      call({ issueDate: '2025-02-04', dueDate: '2025-02-18', amount: '1250000.00' }),
    ]);
    const waiting = await wholeBook(h);
    const payment = await takeAndApprove(ops, [paid({ date: '2025-02-18', amount: '1250000.00' })]);

    const shown = await back.show(notice.id);
    expect(shown.leaves).toEqual([]);
    expect(staysOf(shown)).toEqual([['file', payment.id, '1 notice']]);
    expect(shown.stays[0]?.words).toContain('holdings.xlsx, taken in on');
    expect(shown.stops).toBe(RESTED);
    const ask = { command: 'ask', reason: 'Not ours', digest: shown.digest } as const;
    expect(await refusal(back.send(notice.id, ask), 422)).toBe(RESTED);
    expect(await refusal(back.send(notice.id, { ...ask, restOnly: true }), 422)).toBe(RESTED);

    // The payment settled the notice, and that goes back with it.
    await takeItBack(h, payment.id);
    expect(differences(waiting, await wholeBook(h))).toEqual([]);
    await takeItBack(h, notice.id);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });

  it('that gave the same value another figure keeps both, each version with the next', async () => {
    const before = await wholeBook(h);
    const day = { ...CEDAR, asOf: '2024-09-30' };
    const first = await takeAndApprove(ops, [mark({ ...day, value: '12000000.00' })]);
    const one = await wholeBook(h);
    const second = await takeAndApprove(
      approver,
      [mark({ ...day, value: '12500000.00' })],
      undefined,
      'The manager restated the quarter',
    ).catch(async () => {
      // An approver decides; the file itself is added by operations.
      const taken = await ops.take([mark({ ...day, value: '12500000.00' })]);
      return approver.command(taken.id, {
        command: 'approve',
        reason: 'The manager restated the quarter',
      });
    });
    const shown = await back.show(first.id);
    expect(shown.leaves).toEqual([]);
    expect(staysOf(shown)).toEqual([['file', second.id, '1 value']]);
    await takeItBack(h, second.id);
    expect(differences(one, await wholeBook(h))).toEqual([]);
    await takeItBack(h, first.id);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });

  it('that changed a record again leaves its own value, whichever of the two goes first', async () => {
    const before = await wholeBook(h);
    const cedar = { company: 'Trial Cedar Holdings' };
    const first = await takeAndApprove(ops, [company({ ...cedar, description: 'Makes doors' })]);
    const second = await takeAndApprove(ops, [
      company({ ...cedar, description: 'Makes windows', headOfficeCity: 'Oslo' }),
    ]);
    const both = await wholeBook(h);
    const shown = await back.show(first.id);
    expect(shown).toMatchObject({ leaves: [], goingBack: 0, stops: null });
    expect(staysOf(shown)).toEqual([['later', second.id, '1 company']]);
    expect(shown.stays[0]?.words).toMatch(/gave them another value since, and that stays\.$/);
    await takeItBack(h, first.id);
    expect(differences(both, await wholeBook(h))).toEqual([]);
    // The second one goes back over what the first had said, to what was there before either.
    expect((await back.show(second.id)).goesBack[0]?.changes).toEqual(
      expect.arrayContaining([{ label: 'Description', now: 'Makes windows', before: null }]),
    );
    await takeItBack(h, second.id);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });

  it('is named beside everything else that rests on the same record', async () => {
    const before = await wholeBook(h);
    const position = (investmentNumber: string, name: string): GivenRow => ({
      kind: 'holding',
      values: {
        investmentNumber,
        company: name,
        vehicle: CO_INVEST,
        sponsor: 'Trial Rowan Capital',
        asOf: '2025-03-31',
        cost: '1000000.00',
      },
    });
    const first = await takeAndApprove(ops, [position('SB-411', 'Trial Rowan Foundry')]);
    const second = await takeAndApprove(ops, [position('SB-412', 'Trial Rowan Quarry')]);
    const third = await takeAndApprove(ops, [
      position('SB-413', 'Trial Rowan Mill'),
      paid({ investmentNumber: 'SB-411', date: '2025-04-02', amount: '20000.00' }),
      paid({ investmentNumber: 'SB-411', date: '2025-04-03', amount: '30000.00' }),
    ]);
    const { stays } = await back.show(first.id);
    // Taken back alone, neither of the two would let go of the sponsor.
    expect(staysOf({ stays } as TakeBack).toSorted()).toEqual(
      [
        ['file', second.id, '1 sponsor'],
        ['file', third.id, '1 sponsor, 1 investment, 1 company'],
      ].toSorted(),
    );
    for (const { id } of [third, second, first]) await takeItBack(h, id);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });

  it('that gave an investment another sponsor finds the first one when it is taken back', async () => {
    const before = await wholeBook(h);
    const holding = (sponsor: string): GivenRow => ({
      kind: 'holding',
      values: {
        investmentNumber: 'SB-401',
        company: 'Trial Maple Foundry',
        vehicle: CO_INVEST,
        sponsor,
        asOf: '2025-03-31',
        cost: '1000000.00',
      },
    });
    const first = await takeAndApprove(ops, [holding('Trial Maple Capital')]);
    const second = await takeAndApprove(ops, [holding('Placeholder Capital')]);
    // The sponsor stays with the investment, though it names another one today, and so do the
    // figures of the day: the second file says them too.
    expect(staysOf(await back.show(first.id))).toEqual([
      ['file', second.id, '1 investment, 1 company, 1 statement, 1 sponsor'],
    ]);
    await takeItBack(h, second.id);
    const between = await ops.records('holding', '?q=SB-401');
    expect(between.items[0]?.values.sponsor).toBe('Trial Maple Capital');
    await takeItBack(h, first.id);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });

  it('that changed a deal or a person, and was taken back, is no later work any more', async () => {
    const before = await wholeBook(h);
    const deal = {
      name: 'Trial Maple Deal',
      sponsor: 'Placeholder Capital',
      fund: 'Trial Maple Fund I',
      receivedDate: '2025-02-03',
      stage: 'deal_stage.sourced',
    };
    const first = await takeAndApprove(ops, [
      { kind: 'fund', values: { fund: 'Trial Maple Fund I', sponsor: 'Placeholder Capital' } },
      { kind: 'fund', values: { fund: 'Trial Maple Fund II', sponsor: 'Placeholder Capital' } },
      { kind: 'deal', values: deal },
      {
        kind: 'contact',
        values: {
          fullName: 'Casey Sample',
          sponsor: 'Placeholder Capital',
          email: 'casey@placeholder.example',
          title: 'Partner',
        },
      },
    ]);
    const loaded = await wholeBook(h);
    const recordId = async (kind: 'deal' | 'contact', q: string): Promise<string> =>
      (await ops.records(kind, `?q=${encodeURIComponent(q)}`)).items[0]?.id ?? '';
    const onDeal = await ops.enter({
      kind: 'deal',
      recordId: await recordId('deal', deal.name),
      values: { fund: 'Trial Maple Fund II', sector: 'sector.industrials' },
    });
    const onPerson = await ops.enter({
      kind: 'contact',
      recordId: await recordId('contact', 'Casey Sample'),
      values: { title: 'Managing partner' },
    });
    // The fund the deal had stays with it: the form would go back to it.
    const held = staysOf(await back.show(first.id));
    expect(held).toHaveLength(2);
    expect(held).toContainEqual(['form', onDeal.id, '1 deal, 2 funds']);
    expect(held).toContainEqual(['form', onPerson.id, '1 person']);
    await takeItBack(h, onDeal.id);
    await takeItBack(h, onPerson.id);
    expect(differences(loaded, await wholeBook(h))).toEqual([]);
    expect((await back.show(first.id)).stays).toEqual([]);
    await takeItBack(h, first.id);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });

  it('that says something of a record this one added keeps it, and the rest goes when asked', async () => {
    const before = await wholeBook(h);
    const added = await takeAndApprove(ops, [
      company({ company: 'Sample Alder Tools' }),
      company({ company: 'Sample Birch Tools' }),
    ]);
    const later = await takeAndApprove(ops, [
      company({ company: 'Sample Alder Tools', headOfficeCity: 'Bergen' }),
    ]);
    const shown = await back.show(added.id);
    expect(shown.leaves).toEqual([{ called: 'company', count: 1, titles: ['Sample Birch Tools'] }]);
    expect(staysOf(shown)).toEqual([['file', later.id, '1 company']]);
    expect(
      await refusal(
        back.send(added.id, { command: 'ask', reason: 'A test file', digest: shown.digest }),
        422,
      ),
    ).toMatch(/^Something in the book rests on part of what this file added\./);
    const done = await takeItBack(h, added.id, { restOnly: true });
    expect(done.earlier[0]?.result).toEqual({
      left: [{ called: 'company', count: 1 }],
      wentBack: 0,
      stayed: [{ called: 'company', count: 1 }],
    });
    const page = await ops.file(added.id);
    expect(page.takenBack).toMatchObject({ isPart: true });
    expect(page.rows.map(({ title, takenBack }) => [title, takenBack ?? false])).toEqual([
      ['Sample Alder Tools', false],
      ['Sample Birch Tools', true],
    ]);
    const names = (await ops.records('company', '?q=Sample')).items.map(({ title }) => title);
    expect(names).toContain('Sample Alder Tools');
    expect(names).not.toContain('Sample Birch Tools');
    // Once nothing rests on it any more, what stayed of the first file goes the same way.
    expect((await back.show(added.id)).stops).toBe(RESTED);
    await takeItBack(h, later.id);
    const [rest, first] = (await takeItBack(h, added.id)).earlier;
    expect([rest?.result?.left, first?.restOnly]).toEqual([
      [{ called: 'company', count: 1 }],
      true,
    ]);
    expect(differences(before, await wholeBook(h))).toEqual([]);
    expect((await ops.file(added.id)).takenBack).toMatchObject({ isPart: false });
  });

  it('that keeps one of two payments of a row keeps the row, with what it said of them', async () => {
    const before = await wholeBook(h);
    const day = { ...CEDAR, date: '2024-08-15' };
    const note = 'With the fee of the quarter';
    const both = await takeAndApprove(ops, [
      { kind: 'cash_flow', values: { ...day, contribution: '1234000.00', fee: '12300.00', note } },
    ]);
    const later = await takeAndApprove(ops, [
      { kind: 'cash_flow', values: { ...day, flowType: 'flow_type.fee', amount: '12300.00' } },
    ]);
    expect(effectsOf(later.rows)).toEqual(['unchanged']);
    const done = await takeItBack(h, both.id, { restOnly: true });
    expect(done.earlier[0]?.result).toMatchObject({
      left: [{ called: 'cash flow', count: 1 }],
      stayed: [{ called: 'cash flow', count: 1 }],
    });
    expect((await ops.file(both.id)).rows[0]?.takenBack).toBeUndefined();
    const { items } = await ops.records('cash_flow', '?q=SB-001&limit=200');
    const [fee, ...others] = items.filter(({ values }) => values.date === day.date);
    expect(others).toEqual([]);
    expect(fee?.values).toMatchObject({ amount: '12300.00', note });
    await takeItBack(h, later.id);
    await takeItBack(h, both.id);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });

  it('that keeps only what a row brought along lets go of it like of any other', async () => {
    const before = await wholeBook(h);
    const file = await takeAndApprove(ops, [
      {
        kind: 'holding',
        values: {
          investmentNumber: 'SB-402',
          company: 'Sample Hornbeam Tools',
          vehicle: CO_INVEST,
          sponsor: 'Sample Hornbeam Capital',
          asOf: '2025-03-31',
          cost: '1000000.00',
        },
      },
    ]);
    const later = await takeAndApprove(ops, [
      company({ company: 'Sample Hornbeam Tools', headOfficeCity: 'Bergen' }),
    ]);
    await takeItBack(h, file.id, { restOnly: true });
    expect((await ops.records('company', '?q=Hornbeam')).items).toHaveLength(1);
    expect((await ops.file(file.id)).takenBack).toMatchObject({ isPart: true });
    expect(staysOf(await back.show(file.id))).toEqual([['file', later.id, '1 company']]);
    await takeItBack(h, later.id);
    await takeItBack(h, file.id);
    expect(differences(before, await wholeBook(h))).toEqual([]);
    expect((await back.show(file.id)).stops).toBe(
      'This file was taken back. Nothing of it is in the book.',
    );
  });
});

describe('what a value goes back to', () => {
  const holding = (values: BookValues): GivenRow => ({
    kind: 'holding',
    values: { vehicle: CO_INVEST, ...values },
  });
  const LINDEN = { investmentNumber: 'SB-031', company: 'Trial Linden Works' };
  const IN_ONE = 'in Sample Beach Co-Invest I';
  const ASK = { command: 'ask', reason: 'Not ours' } as const;

  it('is a day that still goes with the others: an exit is never put before the investment', async () => {
    const before = await wholeBook(h);
    const first = await takeAndApprove(ops, [
      holding({ ...LINDEN, entryDate: '2019-05-31', exitDate: '2023-06-30' }),
    ]);
    const second = await takeAndApprove(ops, [holding({ ...LINDEN, exitDate: '2024-06-28' })]);
    const { digest } = await back.ask(second.id);
    const third = await takeAndApprove(ops, [holding({ ...LINDEN, entryDate: '2023-12-29' })]);

    // It was asked for before the third file came: nothing of it is done, and the reason is given.
    const crossed = `Trial Linden Works ${IN_ONE} would have an exit date, Jun 30, 2023, before its investment date, Dec 29, 2023. Correct one of the two first, then take this file back.`;
    expect(await refusal(head.send(second.id, { command: 'approve', digest }), 422)).toBe(crossed);
    await back.send(second.id, { command: 'withdraw', digest }).expect(200);
    const shown = await back.show(second.id);
    expect(shown.stops).toBe(crossed);
    expect(shown.goesBack.map(({ changes }) => changes)).toEqual([
      [{ label: 'Exit date', now: 'Jun 28, 2024', before: 'Jun 30, 2023' }],
    ]);
    expect(await refusal(back.send(second.id, { ...ASK, digest }), 422)).toBe(crossed);

    for (const { id } of [third, second, first]) await takeItBack(h, id);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });

  it('is a number that nothing else has taken since', async () => {
    const before = await wholeBook(h);
    const entryDate = '2019-05-31';
    const first = await takeAndApprove(ops, [holding({ ...LINDEN, entryDate })]);
    const recordId = (await ops.records('holding', '?q=Trial%20Linden')).items[0]?.id ?? '';
    const renumbered = await ops.enter({
      kind: 'holding',
      recordId,
      values: { investmentNumber: 'SB-032' },
    });
    const second = await takeAndApprove(ops, [
      holding({ investmentNumber: 'SB-031', company: 'Trial Maple Works', entryDate }),
    ]);

    const shown = await back.show(renumbered.id);
    const has = `Trial Linden Works ${IN_ONE} cannot go back to the investment number SB-031: Trial Maple Works ${IN_ONE} has it by now. Correct that first, then take this file back.`;
    expect(shown.stops).toBe(has);
    expect(await refusal(back.send(renumbered.id, { ...ASK, digest: shown.digest }), 422)).toBe(
      has,
    );

    for (const { id } of [second, renumbered, first]) await takeItBack(h, id);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });
});

describe('a file that waits', () => {
  it('is compared once more when what it is about was taken back, and says what it would do now', async () => {
    const added = await takeAndApprove(ops, [
      company({ company: 'Sample Linden Tools' }),
      {
        kind: 'holding',
        values: {
          investmentNumber: 'SB-690',
          company: 'Sample Linden Tools',
          vehicle: CO_INVEST,
          sponsor: 'Example Growth Partners',
          dealType: 'deal_type.co_invest_equity',
          asOf: '2025-03-31',
          cost: '3000000.00',
        },
      },
    ]);
    const waiting = await ops.take([
      company({ company: 'Sample Linden Tools', headOfficeCity: 'Bergen' }),
      {
        kind: 'cash_flow',
        values: {
          company: 'Sample Linden Tools',
          vehicle: CO_INVEST,
          date: '2025-02-28',
          flowType: 'flow_type.contribution',
          amount: '3000000.00',
        },
      },
    ]);
    expect(effectsOf(waiting.rows)).toEqual(['changed', 'new']);
    // What only waits is not in the book, and holds on to nothing.
    expect((await back.show(added.id)).stays).toEqual([]);
    await takeItBack(h, added.id);

    // Approving writes what was shown or nothing: a company of its own was not shown. The page has it
    // then, and the next approval says what the payment is without.
    const approve = async (): Promise<unknown> => {
      const answer = await ops.post(`files/${waiting.id}/commands`, { command: 'approve' });
      expect(answer.status).toBe(422);
      return (answer.body as { detail: string }).detail;
    };
    expect(await approve()).toMatch(/^Row 2 .* the record has changed since the file was read/);
    expect(effectsOf((await ops.file(waiting.id)).rows)[0]).toBe('new');
    expect(await approve()).toMatch(/^Row 3 .*investment/);
    expect((await ops.records('company', '?q=Linden')).items).toEqual([]);
    expect((await ops.records('cash_flow', '?q=Linden')).items).toEqual([]);
    await ops.command(waiting.id, { command: 'reject', reason: 'A test file' });
  });
});

describe('work done in the portal since', () => {
  const post = (who: string, path: string, body: object) =>
    h
      .http()
      .post(`/api/v1/${path}`)
      .set('authorization', h.as(who))
      .set('idempotency-key', randomUUID())
      .send(body);
  const rowOf = async (table: string, id: string): Promise<Record<string, unknown> | undefined> =>
    (
      await h.runtime.db.query<Record<string, unknown>>(`select * from ${table} where id = $1`, [
        id,
      ])
    )[0];

  const day = '2024-06-30';
  const figures = {
    revenueLtm: '60000000.00',
    ebitdaLtm: '12000000.00',
    ev: '120000000.00',
    netDebt: '40000000.00',
    totalEquity: '80000000.00',
  };

  it('keeps the figures a value was prepared from', async () => {
    const file = await takeAndApprove(ops, [quarter({ ...CEDAR, periodEnd: day, ...figures })]);
    const [held] = (await ops.records('holding', '?q=SB-001')).items;
    const made = await post('ops.one', 'valuations', {
      investmentId: held?.id,
      periodEnd: day,
      method: 'valuation_method.sponsor_mark',
      inputs: {},
      fairValue: '11000000.00',
    }).expect(201);
    const value = valuationRow.parse(made.body);
    const shown = await back.show(file.id);
    expect(shown.leaves).toEqual([]);
    expect(staysOf(shown)).toEqual([['work', null, '1 company quarter']]);
    expect(shown.stays[0]?.words).toBe('A value was prepared from them in the portal since.');
    expect(shown.stops).toBe(RESTED);

    // Locked by a second and a third person, it stays as it is when the rest of a file leaves.
    const steps = [
      ['ops.one', 'prepare'],
      ['deal.one', 'dealTeamApprove'],
      ['head.one', 'lock'],
    ] as const;
    for (const [who, command] of steps)
      await post(who, `valuations/${value.id}/commands`, { command }).expect(200);
    const locked = await rowOf('mon.valuation', value.id);
    expect(locked).toMatchObject({ state: 'Locked', taken_out_by: null });
    const more = await takeAndApprove(ops, [
      quarter({ ...CEDAR, periodEnd: day, revenueLtm: '61000000.00' }),
      paid({ date: '2024-07-15', amount: '1000.00' }),
    ]);
    expect(staysOf(await back.show(more.id))).toEqual([]);
    await takeItBack(h, more.id);
    expect(await rowOf('mon.valuation', value.id)).toEqual(locked);
  });

  it('lets go of a position once it was withdrawn again on its own page', async () => {
    const before = await wholeBook(h);
    const its = { company: 'Trial Dunnock Foods', vehicle: CO_INVEST };
    // A base case is entered by the deal team.
    const file = await takeAndApprove(bookAs(h, INSIDER), [
      {
        kind: 'holding',
        values: {
          ...its,
          investmentNumber: 'SB-911',
          sponsor: 'Placeholder Capital',
          dealType: 'deal_type.co_invest_equity',
          entryDate: '2023-03-31',
          asOf: '2025-03-31',
          cost: '2000000.00',
        },
      },
      {
        kind: 'base_case',
        values: {
          ...its,
          caseDate: '2023-03-31',
          plannedExit: '2028-03-31',
          exitMultiple: '10',
          moic: '2.0',
          irr: '0.15',
          note: 'Kept with the papers of the deal',
        },
      },
    ]);
    const idOf = async (table: string, column: string, value: string): Promise<string> =>
      (
        await h.runtime.db.query<{ id: string }>(`select id from ${table} where ${column} = $1`, [
          value,
        ])
      )[0]?.id ?? '';
    const id = await idOf('core.investment', 'investment_number', 'SB-911');
    const note = await post('deal.one', `investments/${id}/interactions`, {
      type: 'call',
      occurredOn: '2025-06-02',
      contactIds: [],
      note: 'They want to sell next year',
    }).expect(201);
    const change = await post('deal.one', 'change-requests', {
      investmentId: id,
      changeType: 'change_type.add_on_acquisition',
      effectiveDate: '2025-06-30',
      summary: 'A second plant',
    }).expect(201);
    const baseCase = await idOf('mon.underwriting_case', 'investment_id', id);
    // All that holds on to it, each with what to do about it.
    const heldBy = async (): Promise<string[]> =>
      (await back.show(file.id)).stays.map(({ words }) => words);
    const NOTED =
      'A call, a meeting or a note is about them. Whoever wrote it can remove it, then these can be taken back.';
    expect((await heldBy()).toSorted()).toEqual([
      NOTED,
      'A change to them was asked for on the page Change requests, and was not turned down.',
    ]);
    const request = `change-requests/${change.body.id}/commands`;
    const owner = await idOf('core.app_user', 'external_id', 'ops.one');
    await post('deal.one', request, { command: 'route', ownerId: owner }).expect(200);
    await post('ops.one', request, { command: 'reject', reason: 'It was not bought' }).expect(200);
    expect(await heldBy()).toEqual([NOTED]);
    await h
      .http()
      .delete(`/api/v1/interactions/${note.body.id}`)
      .set('authorization', h.as('deal.one'))
      .expect(200);
    await post('deal.one', `underwriting-cases/${baseCase}/commands`, {
      command: 'withdraw',
      reason: 'Another model counts',
    }).expect(200);
    expect(await heldBy()).toEqual([]);
    await takeItBack(h, file.id);
    // Both stay on record as they were withdrawn, and are read with the position, so by nobody now.
    expect(differences(before, await wholeBook(h)).sort()).toEqual([
      expect.stringMatching(/^mon\.deal_change_request\|\S+ is new/),
      expect.stringMatching(/^rel\.interaction\|\S+ is new/),
    ]);
    for (const path of [`change-requests/${change.body.id}`, `interactions/${note.body.id}`])
      await h.http().get(`/api/v1/${path}`).set('authorization', h.as('deal.one')).expect(404);
  });

  describe('on the page of a notice', () => {
    const amount = '1312500.00';
    const asked = call({ issueDate: '2025-03-04', dueDate: '2025-03-18', amount });
    // Too late for the portal to say by itself that this was the payment.
    const late = paid({ date: '2025-05-03', amount });
    const idIn = async (table: string): Promise<string> => {
      const rows = await h.runtime.db.query<{ id: string }>(
        `select id from ${table} where abs(amount) = $1 and taken_out_by is null`,
        [amount],
      );
      expect(rows).toHaveLength(1);
      return rows[0]?.id ?? '';
    };
    const say = async (body: object): Promise<void> => {
      const id = await idIn('mon.capital_notice');
      await post('ops.one', `capital-notices/${id}/commands`, body).expect(200);
    };
    const nameThePayment = async (): Promise<void> =>
      say({
        command: 'settle',
        cashFlowIds: [await idIn('mon.cash_flow')],
        reason: 'The administrator paid it late',
      });
    const openAgain = (): Promise<void> =>
      say({ command: 'reopen', reason: 'That was another payment' });

    let before: Awaited<ReturnType<typeof wholeBook>>;
    beforeEach(async () => {
      before = await wholeBook(h);
    });
    afterEach(async () => {
      expect(differences(before, await wholeBook(h))).toEqual([]);
    });

    it('is about the notice alone: that it was reviewed and which payment is its own leave with it', async () => {
      const file = await takeAndApprove(ops, [asked, late]);
      await say({ command: 'review' });
      await nameThePayment();
      expect((await back.show(file.id)).stays).toEqual([]);
      await takeItBack(h, file.id);
    });

    it('is no less so once a payment the portal had found was said to be another one', async () => {
      const file = await takeAndApprove(ops, [asked, paid({ date: '2025-03-18', amount })]);
      await openAgain();
      expect((await back.show(file.id)).stays).toEqual([]);
      await takeItBack(h, file.id);
    });

    it('holds on to what another file brought, until it is said there that it was another payment', async () => {
      const [notice, payment] = [
        await takeAndApprove(ops, [asked]),
        await takeAndApprove(ops, [late]),
      ];
      await nameThePayment();
      const shown = [await back.show(notice.id), await back.show(payment.id)];
      expect(shown.map(({ leaves, stops }) => [leaves, stops])).toEqual([
        [[], RESTED],
        [[], RESTED],
      ]);
      expect(shown.flatMap(staysOf)).toEqual([
        ['work', null, '1 notice'],
        ['work', null, '1 cash flow'],
      ]);
      expect(shown.flatMap(({ stays }) => stays.map(({ words }) => words))).toEqual([
        'A payment was named as theirs in the portal since. Say on the page of the notice that it was not to take these back too.',
        'They were named as the payment of a notice in the portal since. Say on its page that they were not to take these back too.',
      ]);
      await openAgain();
      await takeItBack(h, payment.id);
      await takeItBack(h, notice.id);
    });
  });
});

describe('who asks and who decides', () => {
  let fileId = '';
  const say = (command: 'ask' | 'approve' | 'refuse' | 'withdraw', digest: string) => ({
    command,
    reason: 'Loaded by mistake',
    digest,
  });

  beforeAll(async () => {
    fileId = (await takeAndApprove(ops, [company({ company: 'Sample Rowan Tools' })])).id;
  });

  it('asks with a reason and for what was shown', async () => {
    const { digest } = await back.show(fileId);
    await back.send(fileId, { command: 'ask', digest }).expect(400);
    await back.send(fileId, { command: 'ask', reason: 'Loaded by mistake' }).expect(400);
    expect(await refusal(back.send(fileId, say('ask', 'another')), 409)).toBe(
      'The book has changed since this was shown. Read what it would do now, then try again.',
    );
    expect((await back.show(fileId)).open).toBeNull();
  });

  it('is asked once, also by two people at once', async () => {
    const { digest } = await back.show(fileId);
    const inside = takeBackAs(h, INSIDER);
    const both = await Promise.all([
      back.send(fileId, say('ask', digest)),
      inside.send(fileId, say('ask', digest)),
    ]);
    expect(both.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(await refusal(back.send(fileId, say('ask', digest)), 409)).toBe(
      'Taking this file back was asked for already, and waits for a decision.',
    );
  });

  it('is found from the lists of files while it waits', async () => {
    const waiting = await head.waiting();
    expect(waiting).toEqual([
      expect.objectContaining({
        fileId,
        source: 'book',
        fileName: 'holdings.xlsx',
        reason: 'Loaded by mistake',
        isOwn: false,
      }),
    ]);
    // Whoever asked is told that it is their own.
    const [ops_, inside] = [await back.waiting(), await takeBackAs(h, INSIDER).waiting()];
    expect([ops_[0]?.isOwn, inside[0]?.isOwn].filter(Boolean)).toHaveLength(1);
    expect((await ops.file(fileId)).takeBackAsked).toBe(true);
    expect(await outcomeInList(h, fileId)).toBe('take_back_asked');
  });

  it('is not decided by whoever asked, nor by somebody who approves nothing', async () => {
    const { digest, open } = await back.show(fileId);
    const [own, other] =
      open?.isOwn === true ? [back, INSIDER] : [takeBackAs(h, INSIDER), 'ops.one'];
    await own.send(fileId, say('approve', digest)).expect(403);
    await takeBackAs(h, other).send(fileId, say('approve', digest)).expect(403);
    await takeBackAs(h, 'audit.one').send(fileId, say('approve', digest)).expect(403);
  });

  it('can be refused with a reason, and asked for again', async () => {
    const { digest } = await head.show(fileId);
    await head.send(fileId, { command: 'refuse', digest }).expect(422);
    const refused = await head.command(fileId, {
      command: 'refuse',
      reason: 'It is the right one',
      digest,
    });
    expect(refused.open).toBeNull();
    expect(refused.earlier[0]).toMatchObject({
      state: 'Refused',
      decisionReason: 'It is the right one',
      result: null,
    });
    expect(await head.waiting()).toEqual([]);
    expect((await ops.file(fileId)).takeBackAsked).toBeUndefined();
    expect(await outcomeInList(h, fileId)).toBeUndefined();
    await back.ask(fileId);
    expect(await refusal(head.send(fileId, say('withdraw', digest)), 422)).toContain(
      'only whoever asked for it withdraws it',
    );
    const withdrawn = await back.command(fileId, { command: 'withdraw' });
    expect(withdrawn.earlier.map(({ state }) => state)).toEqual(['Withdrawn', 'Refused']);
  });

  it('is not approved once the book says something else than what was asked for', async () => {
    const asked = await back.ask(fileId);
    const later = await takeAndApprove(ops, [
      company({ company: 'Sample Rowan Tools', headOfficeCity: 'Tromso' }),
    ]);
    const shown = await head.show(fileId);
    expect(shown.open).toMatchObject({ id: asked.open?.id, changed: true });
    expect(await refusal(head.send(fileId, say('approve', shown.digest)), 422)).toContain(
      'what it would do has changed since it was asked for',
    );
    await back.command(fileId, { command: 'withdraw' });
    await takeItBack(h, later.id);
  });

  it('is approved once, also when it is pressed twice or by two people at once', async () => {
    const { digest } = await back.ask(fileId);
    const twice = await Promise.all([
      head.send(fileId, say('approve', digest)),
      head.send(fileId, say('approve', digest)),
    ]);
    expect(twice.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(await refusal(head.send(fileId, say('approve', digest)), 409)).toBe(
      'Nothing waits for a decision here any more.',
    );
    const done = (await eventsOf(h, fileId)).filter(({ action }) => action === 'intake.take_back');
    expect(done).toHaveLength(1);
    expect(await outcomeInList(h, fileId)).toBe('taken_back');
    expect(await refusal(back.send(fileId, say('ask', digest)), 422)).toBe(
      'This file was taken back. Nothing of it is in the book.',
    );
  });
});

describe('a wall', () => {
  const wall = async (name: string, entity: string, ids: readonly string[]): Promise<void> => {
    const id = randomUUID();
    const { query } = h.runtime.db;
    await query('insert into core.wall (id, name) values ($1, $2)', [id, name]);
    for (const one of [INSIDER_ID, HEAD_INSIDE_ID])
      await query('insert into core.wall_member (wall_id, user_id) values ($1, $2)', [id, one]);
    for (const one of ids)
      await query(
        'insert into core.walled_record (wall_id, entity, entity_id) values ($1, $2, $3)',
        [id, entity, one],
      );
  };
  const inside = () => takeBackAs(h, INSIDER);
  const holding = (investmentNumber: string, name: string, values: BookValues = {}): GivenRow => ({
    kind: 'holding',
    values: {
      investmentNumber,
      company: name,
      vehicle: CO_INVEST,
      sponsor: 'Example Growth Partners',
      fund: FUND_THREE,
      dealType: 'deal_type.co_invest_equity',
      asOf: '2025-03-31',
      cost: '3000000.00',
      ...values,
    },
  });
  const idOf = async (number: string): Promise<string> =>
    (
      await h.runtime.db.query<{ id: string }>(
        'select id from core.investment where investment_number = $1',
        [number],
      )
    )[0]?.id ?? '';

  it('keeps a file with rows a person may not see for somebody who may', async () => {
    const file = await takeAndApprove(ops, [
      holding('SB-701', 'Sample Shore Clinics'),
      holding('SB-702', 'Sample Shore Foods'),
    ]);
    await wall('Project Lantern', 'investment', [await idOf('SB-701')]);
    const outside = await back.show(file.id);
    expect(outside).toMatchObject({ leaves: [], stays: [], goesBack: [], digest: '' });
    expect(outside.stops).toBe(
      'Some rows of this file are not shown to you. Someone who may see all of them can take it back.',
    );
    expect(JSON.stringify(outside)).not.toContain('Shore Clinics');
    expect((await inside().show(file.id)).leaves).toEqual(
      expect.arrayContaining([
        { called: 'investments', count: 2, titles: expect.any(Array) as string[] },
      ]),
    );
  });

  it('is not given away by what rests on a record behind it', async () => {
    const file = await takeAndApprove(ops, [company({ company: 'Sample Quay Optics' })]);
    const hidden = await takeAndApprove(bookAs(h, INSIDER), [
      holding('SB-703', 'Sample Quay Optics'),
    ]);
    await wall('Project Mooring', 'investment', [await idOf('SB-703')]);
    const outside = await back.show(file.id);
    expect(staysOf(outside)).toEqual([['unseen', null, '1 company']]);
    expect(outside.stays[0]?.words).toBe('Something you do not have access to rests on them.');
    expect(outside.stops).toBe(RESTED);
    expect(JSON.stringify(outside)).not.toContain(hidden.id);
    expect(staysOf(await inside().show(file.id))).toEqual([['file', hidden.id, '1 company']]);
  });

  it('stands around what was taken back too: nobody outside is told what left, or why', async () => {
    const file = await takeAndApprove(ops, [
      holding('SB-704', 'Sample Marina Dental'),
      holding('SB-705', 'Sample Marina Foods'),
    ]);
    await wall('Project Beacon', 'investment', [await idOf('SB-704')]);
    const reason = 'Marina Dental was never ours';
    await inside().ask(file.id, { reason });
    // Who may not see all of it is not told what was written about it, and does not decide.
    expect((await back.waiting()).map(({ fileId }) => fileId)).not.toContain(file.id);
    expect(await head.show(file.id)).toMatchObject({ open: null, earlier: [], leaves: [] });
    for (const command of ['approve', 'refuse'] as const)
      expect(
        await refusal(head.send(file.id, { command, reason: 'No', digest: 'any' }), 422),
      ).toMatch(/not shown to you/);
    await takeBackAs(h, HEAD_INSIDE).approve(file.id);

    const outside = await ops.file(file.id);
    expect(outside.takenBack).toMatchObject({ reason: null, isPart: false });
    expect(JSON.stringify([outside, await back.show(file.id)])).not.toContain('Marina Dental');
    expect((await bookAs(h, INSIDER).file(file.id)).takenBack?.reason).toBe(reason);

    const left = (events: Awaited<ReturnType<typeof trailOf>>) =>
      events.filter(({ entity }) => entity === 'core.investment').slice(0, 2);
    const named = left(await trailOf(h, 'record.take_out', INSIDER));
    expect(named.map(({ record }) => record?.name).sort()).toEqual([
      'SB-704 Sample Marina Dental',
      'SB-705 Sample Marina Foods',
    ]);
    expect(named.map((event) => event.reason)).toEqual([reason, reason]);
    const seen = left(await trailOf(h, 'record.take_out', 'audit.one'));
    expect(seen.map(({ record, reason: why }) => [record?.name ?? null, why])).toEqual(
      expect.arrayContaining([
        ['SB-705 Sample Marina Foods', reason],
        [null, null],
      ]),
    );
  });
});
