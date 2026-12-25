import { describe, expect, it } from 'vitest';
import {
  ALLOCATIONS_FIXED_REFUSAL,
  CLOSING_CONFIRMED_REFUSAL,
  CLOSING_NOT_CONFIRMED_REFUSAL,
  CLOSING_REENTERED_REASON,
  POSITION_EXISTS_REFUSAL,
  allocationTotals,
  checklistCounts,
  closingGate,
  confirmRefusal,
  decisionsNewestFirst,
  diligenceGate,
  fundCommitmentGate,
  icGateDecision,
  icRoundStart,
  largestShare,
  latestReopen,
  missingReceived,
  missingReceivedRefusal,
  missingReceivedRefusalOf,
  requiredItemsComplete,
  tieOut,
  tieOutFromTotals,
  totalsForReader,
  vehicleShares,
  vehiclesTakingPart,
} from './controls-closing.js';
import type { ChecklistItem, GateTask, RoundDecision, StageMove } from './controls-closing.js';

/*
 * The pure rules the API and the web preview share for the pipeline gates and the closing
 * (docs/04 M7, M8, M22; docs/18 sections 4 and 12). Instants here are text that sorts as time
 * does: the API passes UTC timestamps to the microsecond, the preview its own sequence keys.
 */

const EM_DASH = String.fromCharCode(0x2014);

describe('the refusals both sides answer', () => {
  it('words them once, without an em dash', () => {
    expect(CLOSING_CONFIRMED_REFUSAL).toBe(
      'the closing is confirmed; change the close date or ask operations to reopen it',
    );
    expect(POSITION_EXISTS_REFUSAL).toBe(
      'the position exists; record the change through a deal change request',
    );
    expect(CLOSING_NOT_CONFIRMED_REFUSAL).toBe('the closing is not confirmed by operations (M8)');
    expect(ALLOCATIONS_FIXED_REFUSAL).toBe(
      'allocations are fixed once the deal is closed (M22); raise a change request instead',
    );
    expect(CLOSING_REENTERED_REASON).toBe(
      'The deal reached Closing again with a new close date and commitment; operations confirm again',
    );
    for (const text of [
      ALLOCATIONS_FIXED_REFUSAL,
      CLOSING_CONFIRMED_REFUSAL,
      POSITION_EXISTS_REFUSAL,
      CLOSING_NOT_CONFIRMED_REFUSAL,
      CLOSING_REENTERED_REASON,
    ])
      expect(text).not.toContain(EM_DASH);
  });
});

describe('the allocation tie-out (M22)', () => {
  it('sums the received amounts only, to two places, compared exactly', () => {
    expect(
      tieOut('15000000.00', [{ received: '10000000.00' }, { received: '5000000.00' }]),
    ).toEqual({
      commitment: '15000000.00',
      allocated: '15000000.00',
      difference: '0.00',
      tiedOut: true,
    });
    expect(tieOut('15000000', [{ received: '10000000.00' }, { received: '4999999.99' }])).toEqual({
      commitment: '15000000.00',
      allocated: '14999999.99',
      difference: '-0.01',
      tiedOut: false,
    });
    expect(tieOut('1.00', [{ received: '0.70' }, { received: '0.40' }])).toEqual({
      commitment: '1.00',
      allocated: '1.10',
      difference: '0.10',
      tiedOut: false,
    });
    // Decimal, never binary floating point: 0.1 + 0.2 is 0.3.
    expect(tieOut('0.30', [{ received: '0.10' }, { received: '0.20' }]).tiedOut).toBe(true);
  });

  it('never lets a line with no received amount tie, whatever the sum', () => {
    expect(tieOut('15000000.00', [{ received: '10000000.00' }, { received: null }])).toEqual({
      commitment: '15000000.00',
      allocated: '10000000.00',
      difference: '-5000000.00',
      tiedOut: false,
    });
    // The received amounts reach the commitment, and another line still has none.
    expect(tieOut('15000000.00', [{ received: '15000000.00' }, { received: null }])).toEqual({
      commitment: '15000000.00',
      allocated: '15000000.00',
      difference: '0.00',
      tiedOut: false,
    });
    expect(tieOut('0.00', [])).toEqual({
      commitment: '0.00',
      allocated: '0.00',
      difference: '0.00',
      tiedOut: true,
    });
    expect(tieOut('5.00', []).tiedOut).toBe(false);
  });

  it('counts the lines with no received amount and words the refusal in the singular and the plural', () => {
    expect(missingReceived([])).toBe(0);
    expect(missingReceived([{ received: '1.00' }, { received: null }, { received: null }])).toBe(2);
    expect(missingReceivedRefusal([{ received: '1.00' }])).toBeNull();
    expect(missingReceivedRefusal([{ received: null }])).toBe(
      'received amounts are missing on 1 line (M22)',
    );
    expect(missingReceivedRefusal([{ received: null }, { received: null }])).toBe(
      'received amounts are missing on 2 lines (M22)',
    );
  });

  it('names the missing received amounts in the confirmation refusal only when the tie-out is what refused', () => {
    // The count comes from the totals of every line, never from the lines one reader is shown.
    const refused = {
      command: 'confirm',
      code: 'precondition',
      itemsComplete: true,
      tiedOut: false,
      missingReceived: 1,
    } as const;
    expect(confirmRefusal(refused)).toBe('closing: received amounts are missing on 1 line (M22)');
    expect(confirmRefusal({ ...refused, missingReceived: 3 })).toBe(
      'closing: received amounts are missing on 3 lines (M22)',
    );
    // The checklist refusal comes first, as the machine orders them.
    expect(confirmRefusal({ ...refused, itemsComplete: false })).toBeNull();
    // Every line received and still short: the machine's own tie-out message stands.
    expect(confirmRefusal({ ...refused, missingReceived: 0 })).toBeNull();
    expect(confirmRefusal({ ...refused, tiedOut: true })).toBeNull();
    expect(confirmRefusal({ ...refused, code: 'role' })).toBeNull();
    expect(confirmRefusal({ ...refused, code: 'forbidden' })).toBeNull();
    expect(confirmRefusal({ ...refused, command: 'reopen' })).toBeNull();
    expect(confirmRefusal({ ...refused, command: 'changeCloseDate' })).toBeNull();
  });
});

describe('the allocation totals and the tie-out built from them (M22, D1-06)', () => {
  const lines = [
    { requested: '10000000.00', received: '10000000.00' },
    { requested: '12000000.00', received: '11999999.99' },
    { requested: '8000000.00', received: null },
  ];

  it('counts the lines and the ones with no received amount, and sums requested and received to two places', () => {
    expect(allocationTotals(lines)).toEqual({
      lines: 3,
      requested: '30000000.00',
      received: '21999999.99',
      missingReceived: 1,
    });
    // A deal with no line answers zeros.
    expect(allocationTotals([])).toEqual({
      lines: 0,
      requested: '0.00',
      received: '0.00',
      missingReceived: 0,
    });
    // Decimal, never binary floating point.
    expect(
      allocationTotals([
        { requested: '0.10', received: '0.10' },
        { requested: '0.20', received: '0.20' },
      ]),
    ).toMatchObject({ requested: '0.30', received: '0.30' });
  });

  it('builds the tie-out from the totals: every line received and the sum equal to the commitment', () => {
    expect(
      tieOutFromTotals('30000000.00', { lines: 3, received: '30000000.00', missingReceived: 0 }),
    ).toEqual({
      commitment: '30000000.00',
      allocated: '30000000.00',
      difference: '0.00',
      tiedOut: true,
    });
    // The sum reaches the commitment and a line still has no received amount: not tied.
    expect(
      tieOutFromTotals('30000000', { lines: 3, received: '30000000.00', missingReceived: 1 }),
    ).toEqual({
      commitment: '30000000.00',
      allocated: '30000000.00',
      difference: '0.00',
      tiedOut: false,
    });
    expect(
      tieOutFromTotals('30000000.00', { lines: 2, received: '29999999.99', missingReceived: 0 }),
    ).toEqual({
      commitment: '30000000.00',
      allocated: '29999999.99',
      difference: '-0.01',
      tiedOut: false,
    });
    // The sum as the database writes it for no line (a bare zero) reads as 0.00.
    expect(tieOutFromTotals('5.00', { lines: 0, received: '0', missingReceived: 0 })).toEqual({
      commitment: '5.00',
      allocated: '0.00',
      difference: '-5.00',
      tiedOut: false,
    });
  });

  it('is one rule: the tie-out of the lines equals the tie-out of their totals, whatever the lines', () => {
    const amounts = ['0.00', '0.01', '0.10', '0.20', '4999999.99', '5000000.00', '10000000.00'];
    const commitments = ['0.00', '0.30', '5000000.00', '15000000.00', '15000000.01'];
    let cases = 0;
    for (const a of [...amounts, null])
      for (const b of [...amounts, null])
        for (const c of [undefined, ...amounts, null]) {
          const rows = [a, b, ...(c === undefined ? [] : [c])].map((received, i) => ({
            requested: amounts[i] ?? '1.00',
            received,
          }));
          for (const commitment of commitments) {
            expect(tieOut(commitment, rows)).toEqual(
              tieOutFromTotals(commitment, allocationTotals(rows)),
            );
            cases += 1;
          }
        }
    expect(cases).toBeGreaterThan(2000);
    expect(tieOut('1.00', [])).toEqual(tieOutFromTotals('1.00', allocationTotals([])));
  });

  it('tells a reader how many lines are not shown, with the totals of every line', () => {
    const totals = allocationTotals(lines);
    // A reader shown every line: nothing hidden.
    expect(totalsForReader(totals, 3)).toEqual({
      lines: 3,
      hiddenLines: 0,
      requested: '30000000.00',
      received: '21999999.99',
      missingReceived: 1,
    });
    // A reader shown one line, and one shown none: the totals do not move.
    expect(totalsForReader(totals, 1)).toMatchObject({ lines: 3, hiddenLines: 2 });
    expect(totalsForReader(totals, 0)).toEqual({
      lines: 3,
      hiddenLines: 3,
      requested: '30000000.00',
      received: '21999999.99',
      missingReceived: 1,
    });
    // Never negative, whatever is passed.
    expect(totalsForReader(totals, 5).hiddenLines).toBe(0);
  });

  it('words the missing received refusal from a count as it does from the lines', () => {
    expect(missingReceivedRefusalOf(0)).toBeNull();
    expect(missingReceivedRefusalOf(1)).toBe('received amounts are missing on 1 line (M22)');
    expect(missingReceivedRefusalOf(2)).toBe('received amounts are missing on 2 lines (M22)');
    expect(missingReceivedRefusal(lines)).toBe(
      missingReceivedRefusalOf(allocationTotals(lines).missingReceived),
    );
  });
});

describe('the closing checklist and the closing gate (M8)', () => {
  const item = (required: boolean, status: string): ChecklistItem => ({ required, status });

  it('is complete when every required item is received or waived; optional items never block', () => {
    expect(requiredItemsComplete([])).toBe(true);
    expect(requiredItemsComplete([item(true, 'received'), item(true, 'waived')])).toBe(true);
    expect(requiredItemsComplete([item(true, 'received'), item(false, 'open')])).toBe(true);
    expect(requiredItemsComplete([item(true, 'open'), item(false, 'received')])).toBe(false);
    expect(
      checklistCounts([item(true, 'open'), item(false, 'open'), item(true, 'received')]),
    ).toEqual({ itemsOpen: 2, itemsRequiredOpen: 1 });
    expect(checklistCounts([])).toEqual({ itemsOpen: 0, itemsRequiredOpen: 0 });
  });

  it('reads clear only when the checklist is complete, the allocations tie and operations confirmed', () => {
    const complete = [item(true, 'received')];
    expect(closingGate(null)).toEqual({
      checklistComplete: false,
      allocationTiedOut: false,
      confirmed: false,
      ok: false,
    });
    expect(closingGate({ state: 'Open', items: complete, tiedOut: true })).toEqual({
      checklistComplete: true,
      allocationTiedOut: true,
      confirmed: false,
      ok: false,
    });
    expect(closingGate({ state: 'OpsConfirmed', items: complete, tiedOut: true })).toEqual({
      checklistComplete: true,
      allocationTiedOut: true,
      confirmed: true,
      ok: true,
    });
    // A confirmed closing whose lines or items no longer hold does not read clear.
    expect(closingGate({ state: 'OpsConfirmed', items: complete, tiedOut: false }).ok).toBe(false);
    expect(
      closingGate({ state: 'OpsConfirmed', items: [item(true, 'open')], tiedOut: true }),
    ).toEqual({ checklistComplete: false, allocationTiedOut: true, confirmed: true, ok: false });
  });
});

describe('the stage history as the gates read it (docs/18 section 4)', () => {
  const walk = (...stages: string[]): StageMove[] =>
    stages.map((toStage, i) => ({
      fromStage: i === 0 ? null : (stages[i - 1] ?? null),
      toStage,
      at: `2025-06-01T10:00:0${i}.000000`,
    }));

  it('starts an IC round at the latest move into IC, or at a later reopen from Passed', () => {
    expect(icRoundStart([])).toBeNull();
    expect(icRoundStart(walk('Sourced', 'Screening'))).toBeNull();
    const first = walk('Sourced', 'Screening', 'Prescreen', 'Diligence', 'IC');
    expect(icRoundStart(first)).toBe('2025-06-01T10:00:04.000000');
    const reopened = walk(
      'Sourced',
      'Screening',
      'Prescreen',
      'Diligence',
      'IC',
      'Approved',
      'Passed',
      'Screening',
    );
    expect(icRoundStart(reopened)).toBe('2025-06-01T10:00:07.000000');
    expect(latestReopen(reopened)).toBe('2025-06-01T10:00:07.000000');
    expect(latestReopen(first)).toBeNull();
    // Back at IC, the round starts at the new entry; the reopen stays the latest reopen.
    const again = [
      ...reopened,
      { fromStage: 'Screening', toStage: 'Prescreen', at: '2025-06-01T10:00:08.000000' },
      { fromStage: 'Prescreen', toStage: 'Diligence', at: '2025-06-01T10:00:09.000000' },
      { fromStage: 'Diligence', toStage: 'IC', at: '2025-06-01T10:00:10.000000' },
    ];
    expect(icRoundStart(again)).toBe('2025-06-01T10:00:10.000000');
    expect(latestReopen(again)).toBe('2025-06-01T10:00:07.000000');
    // The order of the rows passed in does not matter.
    expect(icRoundStart([...again].reverse())).toBe('2025-06-01T10:00:10.000000');
  });
});

describe('the diligence gate (M7)', () => {
  const task = (status: string, changedAt: string | null, requiredForIc = true): GateTask => ({
    status,
    requiredForIc,
    changedAt,
  });
  const reopenAt5: StageMove[] = [{ fromStage: 'Passed', toStage: 'Screening', at: '05' }];

  it('counts the open tasks required for IC and is clear when none is', () => {
    expect(diligenceGate([], [])).toEqual({ requiredOpen: 0, ok: true, carriedOver: 0 });
    expect(
      diligenceGate(
        [task('open', '01'), task('done', '02'), task('waived', '03'), task('open', '04', false)],
        [],
      ),
    ).toEqual({ requiredOpen: 1, ok: false, carriedOver: 0 });
  });

  it('counts as carried over the required tasks done or waived before the latest reopen from Passed', () => {
    const tasks = [
      task('done', '02'),
      task('waived', '03'),
      // Done again after the reopen: this round's work.
      task('done', '06'),
      // Still open, last changed before the reopen: open, not carried over.
      task('open', '01'),
      // Not required for IC: never counted.
      task('done', '02', false),
      // No instant on record: never counted as before the reopen.
      task('done', null),
    ];
    expect(diligenceGate(tasks, reopenAt5)).toEqual({
      requiredOpen: 1,
      ok: false,
      carriedOver: 2,
    });
    // Strictly before: a task changed at the very instant of the reopen is not carried over.
    expect(diligenceGate([task('done', '05')], reopenAt5).carriedOver).toBe(0);
    // Without a reopen nothing is carried over.
    expect(
      diligenceGate(tasks, [{ fromStage: 'Diligence', toStage: 'IC', at: '09' }]).carriedOver,
    ).toBe(0);
    // The latest reopen is the one that counts.
    expect(
      diligenceGate(
        [task('done', '06')],
        [...reopenAt5, { fromStage: 'Passed', toStage: 'Screening', at: '07' }],
      ).carriedOver,
    ).toBe(1);
  });
});

describe('the IC decision gate (M7)', () => {
  const decision = (
    id: string,
    decisionDate: string,
    outcome: string,
    recordedAt: string,
    onVotes = false,
  ): RoundDecision => ({ id, decisionDate, decision: outcome, recordedAt, onVotes });
  const atIc: StageMove[] = [{ fromStage: 'Diligence', toStage: 'IC', at: '03' }];
  /** The gate from IC to Approved: the decision it reads is an approval. */
  const icDecisionApproved = (...of: Parameters<typeof icGateDecision>): boolean =>
    icGateDecision(...of)?.decision === 'approved';

  it('reads the latest decision of the current round: by decision date, then the record, then the id', () => {
    expect(icGateDecision([], atIc)).toBeNull();
    expect(icDecisionApproved([], atIc)).toBe(false);
    const approved = decision('a', '2025-06-20', 'approved', '04');
    expect(icGateDecision([approved], atIc)).toBe(approved);
    expect(icDecisionApproved([approved], atIc)).toBe(true);
    // A later decision date supersedes, whenever it was recorded.
    const declinedLater = decision('b', '2025-06-25', 'declined', '05');
    expect(icDecisionApproved([approved, declinedLater], atIc)).toBe(false);
    expect(icDecisionApproved([declinedLater, approved], atIc)).toBe(false);
    const approvedLatest = decision('c', '2025-06-30', 'approved', '06');
    expect(icDecisionApproved([approved, declinedLater, approvedLatest], atIc)).toBe(true);
    // The same date: the one recorded last, then the higher id.
    const sameDayFirst = decision('d', '2025-07-01', 'approved', '07');
    const sameDayLast = decision('e', '2025-07-01', 'deferred', '08');
    expect(icGateDecision([sameDayFirst, sameDayLast], atIc)).toBe(sameDayLast);
    expect(
      icGateDecision(
        [
          decision('x', '2025-07-01', 'approved', '07'),
          decision('y', '2025-07-01', 'declined', '07'),
        ],
        atIc,
      )?.id,
    ).toBe('y');
  });

  it('counts only decisions recorded since the deal last entered IC or left Passed', () => {
    const before = decision('a', '2025-06-20', 'approved', '04');
    const reopened: StageMove[] = [
      ...atIc,
      { fromStage: 'IC', toStage: 'Approved', at: '05' },
      { fromStage: 'Approved', toStage: 'Passed', at: '06' },
      { fromStage: 'Passed', toStage: 'Screening', at: '07' },
    ];
    // From the reopen until the next IC no decision counts.
    expect(icDecisionApproved([before], reopened)).toBe(false);
    const backAtIc: StageMove[] = [
      ...reopened,
      { fromStage: 'Diligence', toStage: 'IC', at: '09' },
    ];
    expect(icDecisionApproved([before], backAtIc)).toBe(false);
    // A decision of this round opens the gate, even one dated before the first round's.
    const thisRound = decision('b', '2025-06-10', 'approved', '10');
    expect(icDecisionApproved([before, thisRound], backAtIc)).toBe(true);
    expect(icGateDecision([before, thisRound], backAtIc)).toBe(thisRound);
    // Recorded at the very instant the round began counts (on or after).
    expect(icDecisionApproved([decision('c', '2025-06-10', 'approved', '09')], backAtIc)).toBe(
      true,
    );
    // A deal that never reached IC has no round: nothing counts.
    expect(icDecisionApproved([before], [])).toBe(false);
  });

  it('takes the one recorded last where a committee votes, whatever day was typed: a deferral begins the votes again', () => {
    const approved = decision('a', '2025-06-20', 'approved', '04', true);
    // Deferred after that, with a day before it.
    const deferred = decision('b', '2025-06-18', 'deferred', '05', true);
    expect(icGateDecision([approved, deferred], atIc)).toBe(deferred);
    // The votes given since carry it, and the day the committee met is the day before the deferral.
    const again = decision('c', '2025-06-17', 'approved', '06', true);
    expect(icGateDecision([deferred, again, approved], atIc)).toBe(again);
    // One recorded before the committee was set gives way as well, whatever its day.
    const single = decision('d', '2025-07-30', 'approved', '03.5');
    expect(icGateDecision([single, deferred], atIc)).toBe(deferred);
  });

  it('puts the decisions of a deal in one order for every page: the round, then the one in force first', () => {
    const history: StageMove[] = [
      ...atIc,
      { fromStage: 'Approved', toStage: 'Passed', at: '06' },
      { fromStage: 'Passed', toStage: 'Screening', at: '07' },
      { fromStage: 'Diligence', toStage: 'IC', at: '09' },
    ];
    const first = decision('a', '2025-06-20', 'deferred', '04');
    const later = decision('b', '2025-06-10', 'approved', '05');
    // The second round says a day before the first: it is the decision of the deal all the same.
    const second = decision('c', '2025-06-01', 'approved', '10', true);
    const last = decision('d', '2025-05-30', 'approved', '11', true);
    const order = decisionsNewestFirst([first, second, later, last], history);
    expect(order.map((d) => d.id)).toEqual(['d', 'c', 'a', 'b']);
    expect(icGateDecision([first, second, later, last], history)).toBe(last);
    // Recorded in the same instant: the later day, then the higher id.
    const same = (id: string, day: string): RoundDecision =>
      decision(id, day, 'approved', '12', true);
    expect(
      decisionsNewestFirst(
        [same('e', '2025-06-01'), same('g', '2025-06-02'), same('f', '2025-06-02')],
        history,
      ).map((d) => d.id),
    ).toEqual(['g', 'f', 'e']);
  });
});

describe('what a deal becomes when it closes (docs/18 section 4)', () => {
  const alder = { id: 'v-1', name: 'Alder Fund' };
  const birch = { id: 'v-2', name: 'Birch Fund' };
  const cedar = { id: 'v-3', name: 'Cedar Fund' };

  it('is a share for each vehicle that received something: its lines added up, by name', () => {
    expect(
      vehicleShares([
        { vehicle: cedar, received: '100.10' },
        { vehicle: birch, received: '0.00' },
        { vehicle: alder, received: '5000000.00' },
        { vehicle: cedar, received: '0.20' },
        { vehicle: birch, received: null },
      ]),
    ).toEqual([
      { vehicle: alder, amount: '5000000.00' },
      { vehicle: cedar, amount: '100.30' },
    ]);
    expect(vehicleShares([])).toEqual([]);
  });

  it('names the vehicles of a closing: each on the deal, but for one that received nothing', () => {
    const line = (vehicle: string, received: string | null) => ({ vehicle, received });
    const lines = [
      line('Trial Vehicle III', null),
      line('Trial Vehicle II', '0.00'),
      line('Trial Vehicle II', '0'),
      line('Trial Vehicle I', '0.00'),
      line('Trial Vehicle I', '0.01'),
    ];
    expect(vehiclesTakingPart(lines)).toEqual(['Trial Vehicle I', 'Trial Vehicle III']);
    expect(vehiclesTakingPart([])).toEqual([]);
  });

  it('names the largest share, the first by name where two are equal', () => {
    const share = (vehicle: typeof alder, amount: string) => ({ vehicle, amount });
    expect(largestShare([share(alder, '9.00'), share(birch, '10.00')])?.vehicle).toBe(birch);
    expect(largestShare([share(alder, '10.00'), share(birch, '10.00')])?.vehicle).toBe(alder);
    expect(largestShare([])).toBeUndefined();
  });
});

describe('the commitments a deal into a fund becomes (docs/18 section 4)', () => {
  const FUND = 'deal_type.primary_fund';
  const gate = (over: Partial<Parameters<typeof fundCommitmentGate>[0]> = {}) =>
    fundCommitmentGate({
      dealType: FUND,
      stage: 'Approved',
      sponsorFundId: 'fund-1',
      committed: [],
      ...over,
    });

  it('stands from Approved until the deal closes, and for a deal into a fund alone', () => {
    expect(gate()).toEqual({ ok: true, reason: null });
    expect(gate({ stage: 'Closing' })).toEqual({ ok: true, reason: null });
    for (const stage of [
      'Sourced',
      'Screening',
      'Prescreen',
      'Diligence',
      'IC',
      'Closed',
      'Passed',
    ])
      expect(gate({ stage, sponsorFundId: null }), stage).toBeNull();
    expect(gate({ dealType: 'deal_type.co_invest_equity', sponsorFundId: null })).toBeNull();
  });

  it('asks for the fund', () => {
    expect(gate({ sponsorFundId: null })).toEqual({
      ok: false,
      reason: 'Name the fund this commitment is to.',
    });
  });

  it('names the vehicles that already have a commitment to the fund, and what to do', () => {
    expect(gate({ committed: ['Alder Fund'] })?.reason).toBe(
      'Alder Fund already has a commitment to this fund. Raise the amount of that commitment instead, and leave the vehicle out of this deal.',
    );
    expect(gate({ committed: ['Alder Fund', 'Birch Fund'] })?.reason).toBe(
      'Alder Fund and Birch Fund already have a commitment to this fund. Raise the amounts of those commitments instead, and leave the vehicles out of this deal.',
    );
  });
});
