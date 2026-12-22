import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { opportunityPage } from '@pb/contracts';
import type { BookKind, BookRecord, BookRow, BookValues } from '@pb/contracts';
import {
  FUND_FOUR,
  FUND_THREE,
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
 * What a file or a form says of a deal beyond what it is (decision 0041, D33): what comes next, what
 * is offered and where each term was read, who leads it, the fund before it, and how a deal ended
 * that was over before it was brought in.
 */

let h: Harness;
let ops: BookAs;
const GROWTH = 'Example Growth Partners';
const PLACEHOLDER = 'Placeholder Capital';

beforeAll(async () => {
  h = await startHarness({ emptyBook: true, bookReader: rowsReader });
  ops = bookAs(h, 'ops.one');
  await takeAndApprove(ops, smallBook);
});
afterAll(async () => {
  await h.close();
});

const deal = (values: BookValues): GivenRow => ({ kind: 'deal', values });
const only = async (kind: BookKind, q: string): Promise<BookRecord> => {
  const { items } = await ops.records(kind, `?q=${encodeURIComponent(q)}`);
  const [found] = items;
  if (found === undefined || items.length !== 1)
    throw new Error(`${items.length} records of ${kind} for "${q}"`);
  return found;
};
const says = (row: BookRow | undefined): string[] =>
  (row?.findings ?? []).map((f) => `${f.severity}: ${f.message}`);
const nameOf = (who: string): string =>
  h.dataset.users.find((user) => user.externalId === who)?.displayName ?? '';
const columnsOf = async (id: string): Promise<Record<string, unknown>> =>
  (
    await h.runtime.db.query<Record<string, unknown>>(
      'select * from deal.opportunity where id = $1',
      [id],
    )
  )[0] ?? {};

describe('what comes next, and what is offered', () => {
  const alder = { name: 'Project Example Alder', sponsor: GROWTH, receivedDate: '2025-03-03' };

  it('is taken in with the deal, each term with the cell and the words it came from', async () => {
    const rows = [
      deal({
        ...alder,
        dealType: 'deal_type.co_invest_equity',
        answerBy: '2025-04-15',
        expectedClose: '2025-06-30',
        nextStep: 'Call the sponsor about the debt terms',
        owner: nameOf('deal.one'),
        parkedUntil: '2025-04-01',
        strategy: 'strategy.growth',
        roundSize: '400000000.00',
        offeredAmount: '25000000.00',
        offeredFee: '0.01',
        offeredCarry: '0.1',
        offeredCostShare: '0.0625',
        termsFrom: 'Term sheet, page 3',
      }),
    ];
    expect((await ops.read(rows)).rows.flatMap((row) => says(row))).toEqual([]);
    await takeAndApprove(ops, rows);
    const record = await only('deal', 'alder');
    expect(record.values).toMatchObject({
      answerBy: '2025-04-15',
      expectedClose: '2025-06-30',
      nextStep: 'Call the sponsor about the debt terms',
      owner: nameOf('deal.one'),
      parkedUntil: '2025-04-01',
      strategy: 'strategy.growth',
      roundSize: '400000000.00',
      offeredAmount: '25000000.00',
      offeredFee: '0.01',
      offeredCarry: '0.1',
      offeredCostShare: '0.0625',
      termsFrom: 'Term sheet, page 3',
      previousFund: null,
      outcome: null,
    });
    const kept = await columnsOf(record.id);
    expect(kept.owner_id).toBe(h.dataset.users.find((u) => u.externalId === 'deal.one')?.id);
    const read = {
      from: 'Term sheet, page 3',
      fileName: 'holdings.xlsx',
      sheet: 'Sheet 1',
      row: 2,
      on: h.dataset.asOf,
    };
    expect(kept.term_sources).toEqual({
      strategy: read,
      roundSize: read,
      offeredAmount: read,
      offeredFee: read,
      offeredCarry: read,
      offeredCostShare: read,
    });
    expect(effectsOf((await ops.read(rows)).rows)).toEqual(['unchanged']);
  });

  it('keeps for each term where it was read last, and says what a form changed', async () => {
    const { id } = await only('deal', 'alder');
    const changed = await ops.enter({
      kind: 'deal',
      recordId: id,
      values: { offeredFee: '0.0075', termsFrom: 'Call with the sponsor', offeredCostShare: null },
    });
    expect(changesOf(changed.rows[0]).sort()).toEqual([
      'Fee offered: 0.01 to 0.0075',
      'Our share of costs: 0.0625 to none',
      'Terms from: Term sheet, page 3 to Call with the sponsor',
    ]);
    const { term_sources: sources } = await columnsOf(id);
    expect(sources).toMatchObject({
      offeredFee: { from: 'Call with the sponsor', fileName: null, sheet: null, row: null },
      offeredCarry: { from: 'Term sheet, page 3', fileName: 'holdings.xlsx', row: 2 },
    });
    expect(Object.keys(sources as object)).not.toContain('offeredCostShare');
    const [, update] = await eventsOf(h, id);
    expect(update).toMatchObject({
      action: 'opportunity.update',
      details: { offeredFee: { before: '0.01', after: '0.0075' } },
    });
  });

  it('gives the words alone to the terms that had none, when only the words are added later', async () => {
    const birch = { name: 'Project Example Birch', sponsor: GROWTH, receivedDate: '2025-03-04' };
    await takeAndApprove(ops, [
      deal({ ...birch, dealType: 'deal_type.co_invest_equity', offeredFee: '0.02' }),
    ]);
    const { id } = await only('deal', 'birch');
    expect((await columnsOf(id)).term_sources).toMatchObject({ offeredFee: { from: null } });
    await ops.enter({ kind: 'deal', recordId: id, values: { termsFrom: 'Teaser, page 1' } });
    expect((await columnsOf(id)).term_sources).toMatchObject({
      offeredFee: { from: 'Teaser, page 1', fileName: 'holdings.xlsx' },
    });
  });

  it('is led by whoever takes it in when the lead named is not a member, and says so', async () => {
    const given = [
      deal({
        name: 'Project Example Cedar',
        sponsor: GROWTH,
        receivedDate: '2025-03-05',
        dealType: 'deal_type.co_invest_equity',
        owner: 'Somebody Invented',
      }),
    ];
    const done = await takeAndApprove(ops, given);
    expect(says(done.rows[0])).toEqual([
      'warning: "Somebody Invented" is not a member of the portal, so the deal is led by whoever approves this row. Name another in the deal\'s form.',
    ]);
    expect((await only('deal', 'project example cedar')).values.owner).toBe(nameOf('ops.one'));
  });

  it('refuses a share of more than all of it', async () => {
    const reading = await ops.read([
      deal({
        name: 'Project Example Dune',
        sponsor: GROWTH,
        receivedDate: '2025-03-05',
        dealType: 'deal_type.co_invest_equity',
        offeredFee: '2',
      }),
    ]);
    expect(problemsOf(reading.rows)).toEqual([
      'Sheet 1 2: The fee offered must be between 0 and 1, where 1 is all of it.',
    ]);
  });

  it('shows what comes next on the list of the pipeline', async () => {
    const res = await h
      .http()
      .get('/api/v1/opportunities?limit=200')
      .set('authorization', h.as('deal.one'))
      .expect(200);
    const row = opportunityPage.parse(res.body).items.find((o) => o.name === alder.name);
    expect(row).toMatchObject({
      answerBy: '2025-04-15',
      expectedClose: '2025-06-30',
      nextStep: 'Call the sponsor about the debt terms',
      parkedUntil: '2025-04-01',
      outcome: null,
      decidedOn: null,
    });
  });
});

describe('the fund before the one a deal is for', () => {
  const fundDeal = {
    name: 'Example Growth Partners V',
    sponsor: GROWTH,
    fund: 'Example Growth Partners V',
    dealType: 'deal_type.primary_fund',
    receivedDate: '2025-03-10',
  };

  it('is tied to the deal by its name, and only a fund of the same sponsor is taken', async () => {
    const elsewhere = await ops.read([
      deal({ ...fundDeal, previousFund: 'Sample Harvest Fund II' }),
    ]);
    expect(problemsOf(elsewhere.rows)).toHaveLength(1);
    const itself = await ops.read([deal({ ...fundDeal, previousFund: fundDeal.fund })]);
    expect(problemsOf(itself.rows)).toEqual([
      'Sheet 1 2: The fund before it is the fund the deal is for. Give the one before that.',
    ]);
    await takeAndApprove(ops, [deal({ ...fundDeal, previousFund: FUND_FOUR })]);
    const record = await only('deal', fundDeal.name);
    expect(record.values.previousFund).toBe(FUND_FOUR);
    const [kept, previous] = [await columnsOf(record.id), await only('fund', FUND_FOUR)];
    expect(kept.previous_fund_id).toBe(previous.id);
    const emptied = await ops.enter({
      kind: 'deal',
      recordId: record.id,
      values: { previousFund: null },
    });
    expect(changesOf(emptied.rows[0])).toEqual([`Fund before it: ${FUND_FOUR} to none`]);
  });
});

describe('when a manager comes back', () => {
  it('is kept with the fund, and what nobody gives stays a gap', async () => {
    const given: GivenRow[] = [
      {
        kind: 'fund',
        values: {
          fund: FUND_THREE,
          sponsor: GROWTH,
          nextRaise: '2026-06-30',
          investedShare: '0.72',
          investedAsOf: '2025-03-31',
          decidedBy: 'Investment committee, June 2021',
          wantedToSee: 'Two exits before the next fund',
        },
      },
    ];
    const done = await takeAndApprove(ops, given);
    expect(changesOf(done.rows[0]).sort()).toEqual([
      'Expected to raise next: none to 2026-06-30',
      'Invested as of: none to 2025-03-31',
      'Share invested: none to 0.72',
      'What they wanted to see: none to Two exits before the next fund',
      'Who decided last time: none to Investment committee, June 2021',
    ]);
    expect((await only('fund', FUND_THREE)).values).toMatchObject({
      nextRaise: '2026-06-30',
      investedShare: '0.72',
      investedAsOf: '2025-03-31',
    });
    expect(effectsOf((await ops.read(given)).rows)).toEqual(['unchanged']);
    expect((await only('fund', FUND_FOUR)).values).toMatchObject({
      nextRaise: null,
      investedShare: null,
      wantedToSee: null,
    });
  });

  it('asks for the day a share invested was true', async () => {
    const reading = await ops.read([
      { kind: 'fund', values: { fund: FUND_FOUR, sponsor: GROWTH, investedShare: '0.4' } },
    ]);
    expect(says(reading.rows[0])).toEqual([
      'warning: No day is given for the share invested, so nobody can tell how old it is. Give it in "Invested as of".',
    ]);
  });
});

describe('a deal that was over before it was brought in', () => {
  const old = (name: string, values: BookValues): GivenRow =>
    deal({
      name,
      sponsor: PLACEHOLDER,
      dealType: 'deal_type.co_invest_equity',
      receivedDate: '2024-02-01',
      ...values,
    });

  it('comes in as taken or as passed, with its day, its reason and what was asked and received', async () => {
    const rows = [
      old('Project Example Quay', {
        outcome: 'deal_outcome.taken',
        decidedOn: '2024-02-15',
        askedAmount: '20000000.00',
        receivedAmount: '12000000.00',
      }),
      old('Project Example Reef', {
        outcome: 'deal_outcome.passed',
        decidedOn: '2024-02-08',
        passReason: 'pass_reason.valuation',
      }),
    ];
    const done = await takeAndApprove(ops, rows);
    expect(effectsOf(done.rows)).toEqual(['new', 'new']);
    expect(done.rows.flatMap((row) => says(row))).toEqual([]);
    const [quay, reef] = [await only('deal', 'quay'), await only('deal', 'reef')];
    expect(quay.values).toMatchObject({
      outcome: 'deal_outcome.taken',
      decidedOn: '2024-02-15',
      passReason: null,
      askedAmount: '20000000.00',
      receivedAmount: '12000000.00',
    });
    expect(await columnsOf(quay.id)).toMatchObject({ stage: 'Closed', investment_id: null });
    expect(await columnsOf(reef.id)).toMatchObject({
      stage: 'Passed',
      pass_reason_code: 'pass_reason.valuation',
    });
    const moves = await h.runtime.db.query(
      `select from_stage, to_stage, command from deal.opportunity_stage_history where opportunity_id = $1`,
      [reef.id],
    );
    expect(moves).toEqual([{ from_stage: null, to_stage: 'Passed', command: 'create' }]);
    expect(effectsOf((await ops.read(rows)).rows)).toEqual(['unchanged', 'unchanged']);
  });

  it('was passed on the day it was, not on the day it was brought in', async () => {
    const res = await h
      .http()
      .get('/api/v1/opportunities?stage=Passed&enteredFrom=2024-02-01&enteredTo=2024-02-28')
      .set('authorization', h.as('deal.one'))
      .expect(200);
    const { items } = opportunityPage.parse(res.body);
    expect(items.map((o) => [o.name, o.stageEnteredOn, o.outcome, o.decidedOn])).toEqual([
      ['Project Example Reef', '2024-02-08', 'deal_outcome.passed', '2024-02-08'],
    ]);
  });

  it('leaves a gap a gap, and says what it costs', async () => {
    const done = await takeAndApprove(ops, [
      old('Project Example Shoal', { outcome: 'deal_outcome.passed' }),
    ]);
    expect(says(done.rows[0])).toEqual([
      'warning: No decision date is given, so how long the answer took cannot be worked out.',
      'warning: No pass reason is given. The deal is listed without one until somebody gives it.',
    ]);
    expect(await columnsOf((await only('deal', 'shoal')).id)).toMatchObject({
      stage: 'Passed',
      pass_reason_code: null,
      decided_on: null,
    });
  });

  it('is passed when only a pass reason says so, and stays open when only a date does', async () => {
    const reading = await ops.read([
      old('Project Example Tide', {
        passReason: 'pass_reason.timing',
        decidedOn: '2024-03-01',
      }),
      old('Project Example Wade', { decidedOn: '2024-03-01', askedAmount: '5000000.00' }),
    ]);
    expect(reading.rows.map((row) => says(row))).toEqual([
      ['note: A pass reason is given, so the deal is brought in as passed.'],
      [
        'warning: No outcome is given, so the deal is taken in as still open, and its decision date and its amount asked for are not kept. Give Taken or Passed to bring it in as finished.',
      ],
    ]);
  });

  it('is told apart where two cells say different things', async () => {
    const reading = await ops.read([
      old('Project Example One', {
        outcome: 'deal_outcome.taken',
        decidedOn: '2024-02-15',
        passReason: 'pass_reason.timing',
      }),
      old('Project Example Two', {
        outcome: 'deal_outcome.passed',
        decidedOn: '2024-02-15',
        passReason: 'pass_reason.timing',
        receivedAmount: '1000000.00',
      }),
      old('Project Example Three', {
        outcome: 'deal_outcome.taken',
        decidedOn: '2024-01-15',
      }),
    ]);
    expect(problemsOf(reading.rows)).toEqual([
      'Sheet 1 2: The deal was taken, and a pass reason is given. Take one of the two out.',
      'Sheet 1 3: The deal was passed, and an amount received is given. Take one of the two out.',
      'Sheet 1 4: The decision date (Jan 15, 2024) is before the day the deal came in (Feb 1, 2024). Correct one of the two.',
    ]);
  });

  it('is put right by a later file, and what no longer fits goes with it', async () => {
    const done = await takeAndApprove(ops, [
      old('Project Example Reef', { outcome: 'deal_outcome.taken' }),
    ]);
    expect(changesOf(done.rows[0]).sort()).toEqual([
      'Outcome: deal_outcome.passed to deal_outcome.taken',
      'Pass reason: pass_reason.valuation to none',
    ]);
    const { id } = await only('deal', 'reef');
    expect(await columnsOf(id)).toMatchObject({ stage: 'Closed', pass_reason_code: null });
    const moves = await h.runtime.db.query(
      `select from_stage, to_stage, command, reason from deal.opportunity_stage_history
        where opportunity_id = $1 order by changed_at, id`,
      [id],
    );
    expect(moves.at(-1)).toMatchObject({
      from_stage: 'Passed',
      to_stage: 'Closed',
      command: 'correct',
    });
    const kept = await ops.enter({ kind: 'deal', recordId: id, values: { outcome: null } });
    expect(says(kept.rows[0])).toContain(
      'note: Outcome is never empty once a deal was brought in as finished, so the one on record is kept. Give another to change it.',
    );
  });

  it('never moves a deal the pipeline holds: the file is told where it is', async () => {
    await takeAndApprove(ops, [old('Project Example Live', {})]);
    const reading = await ops.read([
      old('Project Example Live', {
        outcome: 'deal_outcome.passed',
        decidedOn: '2024-04-01',
        passReason: 'pass_reason.timing',
        nextStep: 'Tell the sponsor',
      }),
    ]);
    expect(says(reading.rows[0])).toEqual([
      'warning: This deal is at Sourced here, and only the pipeline moves it. Pass it on its page: the day and the reason are kept with that step.',
    ]);
    expect(changesOf(reading.rows[0])).toEqual(['Next step: none to Tell the sponsor']);
    const dated = await ops.read([old('Project Example Live', { decidedOn: '2024-04-01' })]);
    expect(says(dated.rows[0])).toEqual([
      'warning: This deal is still open here, so its decision date is not kept. It is answered on its page.',
    ]);
  });

  it('says how a deal ended that was passed on its page, and keeps what was kept there', async () => {
    const { id } = await only('deal', 'live');
    await h
      .http()
      .post(`/api/v1/opportunities/${id}/commands`)
      .set('authorization', h.as('deal.one'))
      .set('idempotency-key', randomUUID())
      .send({ command: 'pass', passReasonCode: 'pass_reason.timing' })
      .expect(200);
    const steps = await h.runtime.db.query<{ day: string }>(
      `select to_char(changed_at at time zone 'UTC', 'YYYY-MM-DD') as day
         from deal.opportunity_stage_history where opportunity_id = $1 and to_stage = 'Passed'`,
      [id],
    );
    const { values } = await only('deal', 'live');
    expect(values).toMatchObject({
      outcome: 'deal_outcome.passed',
      decidedOn: steps[0]?.day,
      passReason: 'pass_reason.timing',
      receivedAmount: null,
    });
    // Its own record says nothing new, and its columns say nothing nobody said.
    const again = await ops.read([deal(values)]);
    expect([effectsOf(again.rows), says(again.rows[0])]).toEqual([['unchanged'], []]);
    expect(await columnsOf(id)).toMatchObject({ outcome: null, decided_on: null });
    const other = await ops.read([
      deal({ ...values, decidedOn: '2024-04-01', passReason: 'pass_reason.sector' }),
    ]);
    expect([effectsOf(other.rows), says(other.rows[0])]).toEqual([
      ['unchanged'],
      [
        'warning: This deal was answered on its page, and what was kept there stays: its decision date and its pass reason are not taken over.',
      ],
    ]);
  });
});
