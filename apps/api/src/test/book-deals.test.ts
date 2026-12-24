import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decisionList, offerLog, opportunityPage } from '@pb/contracts';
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
/** The deal of exactly this name: a search finds every name with these words in it. */
const onlyNamed = async (name: string): Promise<BookRecord> => {
  const { items } = await ops.records('deal', `?q=${encodeURIComponent(name)}`);
  const found = items.find(({ values }) => values.name === name);
  if (found === undefined) throw new Error(`no deal called "${name}"`);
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
      details: {
        offeredFee: { before: '0.01', after: '0.0075' },
        // A deal keeps no history of its own, so the trail says what went with the facts as well.
        termSources: { before: { offeredFee: { from: 'Term sheet, page 3' } }, after: sources },
      },
    });
    await ops.enter({ kind: 'deal', recordId: id, values: { source: 'Sponsor call' } });
    expect((await eventsOf(h, id)).at(-1)?.details).not.toHaveProperty('termSources');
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

  it('asks about a fee or a carry that is far from what managers charge, and takes it as it is given', async () => {
    const dear = deal({
      name: 'Project Example Elm',
      sponsor: GROWTH,
      receivedDate: '2025-03-05',
      dealType: 'deal_type.co_invest_equity',
      offeredFee: '0.2',
      offeredCarry: '0.002',
    });
    const { rows } = await ops.read([dear]);
    expect(says(rows[0])).toEqual([
      'warning: A fee offered of 20% is far above the usual. Check it against the terms.',
      'warning: A carry offered of 0.2% is far below the usual. If 20% is meant, correct the figure.',
    ]);
    expect([effectsOf(rows), problemsOf(rows)]).toEqual([['new'], []]);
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

  it('refuses a share invested of more than twice the fund, or of less than nothing', async () => {
    for (const investedShare of ['45', '2.01', '-0.1']) {
      const reading = await ops.read([
        {
          kind: 'fund',
          values: { fund: FUND_FOUR, sponsor: GROWTH, investedShare, investedAsOf: '2025-03-31' },
        },
      ]);
      expect(says(reading.rows[0]), investedShare).toEqual([
        'error: The share invested must be between 0 and 2, where 1 is all of it.',
      ]);
    }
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
      'note: No decision date is given, so how long the answer took cannot be worked out.',
      'note: No pass reason is given. The deal is listed without one until somebody gives it.',
    ]);
    expect(await columnsOf((await only('deal', 'shoal')).id)).toMatchObject({
      stage: 'Passed',
      pass_reason_code: null,
      decided_on: null,
    });
  });

  it('is listed with the decisions by the day it was brought in, and counted without a day of its own', async () => {
    const read = async (path: string): Promise<unknown> =>
      (
        await h
          .http()
          .get(`/api/v1/deals/${path}`)
          .set('authorization', h.as('deal.one'))
          .expect(200)
      ).body;
    const { items } = decisionList.parse(await read('decisions?limit=200'));
    const decided = (name: string) => items.find(({ dealName }) => dealName === name);
    const { id } = await only('deal', 'shoal');
    const [entry] = await h.runtime.db.query<{ day: string }>(
      `select to_char(changed_at at time zone 'UTC', 'YYYY-MM-DD') as day
         from deal.opportunity_stage_history where opportunity_id = $1`,
      [id],
    );
    expect(decided('Project Example Shoal')).toMatchObject({
      decision: 'passed',
      decidedOn: null,
      recordedOn: entry?.day,
      passReasonCode: null,
      note: null,
    });
    expect(decided('Project Example Quay')).toMatchObject({
      decision: 'taken',
      decidedOn: '2024-02-15',
      recordedOn: null,
    });
    const log = offerLog.parse(await read('offers'));
    expect(log.items.find(({ opportunityId }) => opportunityId === id)).toMatchObject({
      answer: 'passed',
      answeredOn: null,
      days: null,
      passReasonCode: null,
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

  it('stands where its stage and its outcome say together', async () => {
    const passed = { outcome: 'deal_outcome.passed', passReason: 'pass_reason.timing' };
    const day = { decidedOn: '2024-02-15' };
    const given: [name: string, values: BookValues, says: string[], stands: string | null][] = [
      [
        'Closed alone',
        { stage: 'deal_stage.closed', ...day },
        ['warning: closed_is_taken'],
        'Closed',
      ],
      [
        'Closed and taken',
        { stage: 'deal_stage.closed', outcome: 'deal_outcome.taken', ...day },
        [],
        'Closed',
      ],
      ['Passed alone', { stage: 'deal_stage.passed', ...day }, ['note: no_pass_reason'], 'Passed'],
      [
        'Passed at the committee',
        { stage: 'deal_stage.ic', ...passed, ...day },
        ['note: stage_when_passed'],
        'Passed',
      ],
      [
        'Closed with a pass reason',
        { stage: 'deal_stage.closed', passReason: 'pass_reason.timing', ...day },
        ['note: outcome_from_reason'],
        'Passed',
      ],
      [
        'Taken and not closed',
        { stage: 'deal_stage.ic', outcome: 'deal_outcome.taken', ...day },
        ['warning: answer_not_kept'],
        'IC',
      ],
      [
        'On its way to the committee',
        { stage: 'deal_stage.diligence', decidedOn: '2025-08-20' },
        ['note: decision_to_come'],
        'Diligence',
      ],
      [
        'Passed and taken',
        { stage: 'deal_stage.passed', outcome: 'deal_outcome.taken', ...day },
        ['error: stage_against_outcome'],
        null,
      ],
    ];
    const rows = given.map(([name, values]) => old(`Project Stands ${name}`, values));
    const reading = await ops.read(rows);
    expect(
      reading.rows.map((row) => row.findings.map(({ severity, code }) => `${severity}: ${code}`)),
    ).toEqual(given.map(([, , says]) => says));
    const sound = rows.filter((_row, i) => given[i]?.[3] !== null);
    await takeAndApprove(ops, sound);
    for (const [name, , , stands] of given)
      if (stands !== null)
        expect([
          name,
          (await columnsOf((await onlyNamed(`Project Stands ${name}`)).id)).stage,
        ]).toEqual([name, stands]);
    // The same file again says nothing new of any of them.
    expect(new Set(effectsOf((await ops.read(sound)).rows))).toEqual(new Set(['unchanged']));
  });

  it('keeps a note as why it was passed, under the reason the list has for words of their own', async () => {
    const vale = { stage: 'deal_stage.passed', note: 'The price went past ours' };
    const done = await takeAndApprove(ops, [old('Project Example Vale', vale)]);
    expect(says(done.rows[0])).toEqual([
      'note: No decision date is given, so how long the answer took cannot be worked out.',
    ]);
    const { id, values } = await only('deal', 'vale');
    expect(values).toMatchObject({
      outcome: 'deal_outcome.passed',
      passReason: 'pass_reason.other',
      note: 'The price went past ours',
    });
    expect(await columnsOf(id)).toMatchObject({
      pass_reason_code: 'pass_reason.other',
      pass_note: 'The price went past ours',
    });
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
        passReason: 'pass_reason.timing',
      }),
    ]);
    const decided =
      'error: The decision date (Jan 15, 2024) is before the day the deal came in (Feb 1, 2024). Correct one of the two.';
    const reason =
      'error: The deal was taken, and a pass reason is given. Take one of the two out.';
    // Every one of them is said at once, and none that a day or a reason is missing that is given.
    expect(reading.rows.map((row) => says(row))).toEqual([
      [reason],
      ['error: The deal was passed, and an amount received is given. Take one of the two out.'],
      [decided, reason],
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
    expect(effectsOf(kept.rows)).toEqual(['unchanged']);
    expect(says(kept.rows[0])).toContain(
      'note: Outcome is never empty once a deal was brought in as finished, so the one on record is kept. Give another to change it.',
    );
  });

  it('is put right in its form by the outcome alone: what was said of the last one goes with it', async () => {
    await takeAndApprove(ops, [
      old('Project Example Weir', {
        stage: 'deal_stage.passed',
        note: 'Too early for the fund',
        decidedOn: '2024-02-20',
        passReason: 'pass_reason.timing',
      }),
    ]);
    const { id } = await only('deal', 'weir');
    const put = async (outcome: string): Promise<string[]> =>
      changesOf(
        (await ops.enter({ kind: 'deal', recordId: id, values: { outcome } })).rows[0],
      ).sort();
    expect(await put('deal_outcome.taken')).toEqual([
      'Outcome: deal_outcome.passed to deal_outcome.taken',
      'Pass reason: pass_reason.timing to none',
    ]);
    expect(await columnsOf(id)).toMatchObject({
      stage: 'Closed',
      pass_reason_code: null,
      pass_note: null,
      decided_on: expect.anything(),
    });
    expect((await eventsOf(h, id)).at(-1)).toMatchObject({
      action: 'opportunity.update',
      details: {
        stage: { before: 'Passed', after: 'Closed' },
        passNote: { before: 'Too early for the fund', after: null },
      },
    });
    await ops.enter({ kind: 'deal', recordId: id, values: { receivedAmount: '4000000.00' } });
    expect(await put('deal_outcome.passed')).toEqual([
      'Amount received: 4000000.00 to none',
      'Outcome: deal_outcome.taken to deal_outcome.passed',
    ]);
    // The words that went with the first pass are of its own step, and are no reason for this one.
    expect(await columnsOf(id)).toMatchObject({
      stage: 'Passed',
      pass_reason_code: null,
      pass_note: null,
      received_amount: null,
    });
  });

  it('is a deal of the pipeline again once it is reopened, and its answer stays in its history', async () => {
    const { id } = await only('deal', 'weir');
    await ops.enter({
      kind: 'deal',
      recordId: id,
      values: { passReason: 'pass_reason.timing', askedAmount: '9000000.00' },
    });
    const answer = await h
      .http()
      .post(`/api/v1/opportunities/${id}/commands`)
      .set('authorization', h.as('deal.one'))
      .set('idempotency-key', randomUUID())
      .send({ command: 'reopen', reason: 'The sponsor came back with a lower price' });
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    expect(await columnsOf(id)).toMatchObject({
      stage: 'Screening',
      outcome: null,
      decided_on: null,
      pass_reason_code: null,
      asked_amount: null,
      received_amount: null,
    });
    const moves = await h.runtime.db.query<{ to_stage: string }>(
      `select to_stage from deal.opportunity_stage_history where opportunity_id = $1
        order by changed_at, id`,
      [id],
    );
    expect(moves.map(({ to_stage: to }) => to)).toEqual([
      'Passed',
      'Closed',
      'Passed',
      'Screening',
    ]);
    const reading = await ops.read([
      old('Project Example Weir', { stage: 'deal_stage.passed', passReason: 'pass_reason.timing' }),
    ]);
    expect(says(reading.rows[0])).toEqual([
      'warning: This deal is at Screening here, and only the pipeline moves it. Pass it on its page: the day and the reason are kept with that step.',
    ]);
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
    // The day a committee is to meet is no answer, and nobody has to look at it.
    const planned = await ops.read([old('Project Example Live', { decidedOn: '2025-08-20' })]);
    expect(says(planned.rows[0])).toEqual([
      'note: Aug 20, 2025 has not come yet, so it is not kept as the decision date. The day is recorded with the decision.',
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
