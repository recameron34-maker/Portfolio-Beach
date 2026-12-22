import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  commitmentList,
  extractionRunDetail,
  investmentDetail,
  problemDetails,
  valuationSuggestionRow,
  vehicleDetail,
} from '@pb/contracts';
import type {
  ExtractionRun,
  FundCommitmentRow,
  ValuationSuggestionRow,
  VehicleDetail,
} from '@pb/contracts';
import { D, toDecimalString } from '@pb/calc';
import {
  CREDIT_FUND_CASE,
  MARKS_BEFORE_AS_OF,
  creditFundStatement,
  writeCreditFundCase,
} from './credit-fund-case.js';
import type { CreditFundCase } from './credit-fund-case.js';
import { PROBLEM, SUGGESTIONS, startSuggestionKit } from './suggestion-kit.js';
import type { SuggestionKit } from './suggestion-kit.js';

/*
 * The statement of a fund position suggests its mark (docs/18 section 14, docs/08 rule 12.1,
 * decision 0027: D3). The hand-built commitment to an outside credit fund is on record with its
 * marks up to March; the fund's capital account statement for June names the position by our
 * reference. Approving it opens a suggestion at its ending balance, a person accepts it, the mark
 * is prepared, approved twice and Locked, and from then on the credit vehicle and the commitment
 * row show it.
 *
 * A statement linked to no position still answers `fund_commitment`, and a direct loan still
 * answers `private_credit`: both are proven on the seeded book in suggestions.test.ts ("none
 * when"), unchanged.
 */

const C = CREDIT_FUND_CASE;
const SPONSOR_MARK = 'valuation_method.sponsor_mark';

describe('a fund position: its statement suggests its mark (docs/18 section 14, decision 0027)', () => {
  let k: SuggestionKit;
  let fund: CreditFundCase;
  let run: ExtractionRun;
  let q2: string;
  let before: { vehicle: VehicleDetail; row: FundCommitmentRow };
  let suggestion: ValuationSuggestionRow;

  const suggestionsOf = async (who: string, query = ''): Promise<ValuationSuggestionRow[]> =>
    (await k.list(who, `&investmentId=${fund.positionId}&periodEnd=${q2}${query}`)).items;
  const vehicle = async (): Promise<VehicleDetail> =>
    vehicleDetail.parse(
      (await k.get('deal.three', `/api/v1/vehicles/${fund.vehicleId}?asOf=${q2}`).expect(200)).body,
    );
  const commitmentRow = async (): Promise<FundCommitmentRow> =>
    commitmentList
      .parse((await k.get('deal.three', `/api/v1/commitments?asOf=${q2}`).expect(200)).body)
      .items.find((c) => c.id === fund.commitmentId)!;

  beforeAll(async () => {
    k = await startSuggestionKit({ documents: (dataset) => [creditFundStatement(dataset)] });
    q2 = k.quarterEnd;
    expect(q2).toBe(C.asOf);
    // The marks on record stop at March: June is the quarter the statement is for.
    fund = await writeCreditFundCase(k.h, { marks: MARKS_BEFORE_AS_OF });
    await k.index();
    const fileName = creditFundStatement(k.h.dataset).fileName;
    run = (await k.extract([fileName])).get(fileName)!;
    before = { vehicle: await vehicle(), row: await commitmentRow() };
  }, 120_000);
  afterAll(async () => {
    await k.close();
  });

  it('links the statement to the position by our reference and reads its lines in dollars', async () => {
    expect(run).toMatchObject({
      investmentId: fund.positionId,
      investmentNumber: fund.investmentNumber,
      periodEnd: q2,
      state: 'Succeeded',
    });
    const detail = extractionRunDetail.parse(
      (await k.get('deal.three', `/api/v1/extraction/runs/${run.id}`).expect(200)).body,
    );
    const read = new Map(detail.values.map((v) => [v.field, [v.value, v.unit]]));
    expect(read.get('ending_capital_balance')).toEqual([C.statement.lines.endingBalance, 'USD']);
    expect(read.get('beginning_capital_balance')).toEqual([
      C.statement.lines.beginningBalance,
      'USD',
    ]);
    expect(read.get('contributions_to_date')).toEqual([
      C.statement.lines.contributionsToDate,
      'USD',
    ]);
    expect(read.get('total_commitment')).toEqual([C.statement.commitment.total, 'USD']);
    expect(read.get('unfunded_commitment')).toEqual([C.statement.commitment.unfunded, 'USD']);
  });

  it('carries the March mark until June is valued, without the 1,100,000.00 received in June', () => {
    expect(before.row).toMatchObject({
      positionId: fund.positionId,
      nav: '21320000',
      navDate: '2025-03-31',
      reported: { amount: '22420000', paidInSince: '0', receivedSince: '1100000' },
      markReason: null,
    });
    expect(before.vehicle.fundCommitments.find((c) => c.id === fund.commitmentId)?.nav).toBe(
      '21320000',
    );
  });

  it('opens a suggestion of 22,180,000.00 by rule 12.1 when the statement is approved, with both checks agreeing', async () => {
    expect(await suggestionsOf('ops.one', '&state=all')).toEqual([]);
    // A deal team reviewer approves the statement: they stand behind its figures.
    await k.approve('deal.two', run.id, 'req-fund-statement');
    const open = await suggestionsOf('ops.one');
    expect(open).toHaveLength(1);
    suggestion = open[0]!;
    expect(suggestion).toMatchObject({
      investmentId: fund.positionId,
      investmentNumber: fund.investmentNumber,
      periodEnd: q2,
      basis: 'capital_account_balance',
      method: SPONSOR_MARK,
      suggestedValue: '22180000.00',
      reasonCode: null,
      state: 'Open',
      inProgress: null,
      sourceReviewerIds: [k.userId('deal.two')],
      // A fund position has no quarterly record, so no other source sits beside the statement.
      crossChecks: [],
      // Set against the March mark, the quarter before.
      currentMark: {
        value: '22420000.00',
        periodEnd: '2025-03-31',
        reportsFor: '2025-03-31',
        previousQuarter: true,
        ageQuarters: 1,
      },
    });
    // The value is the statement's ending balance, our own account, read from its page.
    expect(suggestion.workings.inputs.map((i) => [i.key, i.value, i.source.kind])).toEqual([
      ['ending_capital_balance', '22180000', 'document'],
    ]);
    // Both checks of rule 12.1 agree: 22,420,000.00 + 0.00 - 1,100,000.00 + 860,000.00 is the
    // ending balance, and the statement's contributions to date are the commitment's approved
    // contributions, 23,500,000.00, read through the position.
    expect(suggestion.checks).toMatchObject({
      ownAccount: true,
      ties: true,
      tieDifference: '0',
      contributionsCheck: {
        statement: '23500000',
        record: '23500000',
        difference: '0',
        differs: false,
        notChecked: null,
      },
    });
    expect(suggestion.flags).toMatchObject({ ties: true, contributionsDiffer: false });
    // 22,180,000 - 22,420,000, and the same with the quarter's 1,100,000.00 distribution added back.
    expect(suggestion.comparison).toMatchObject({ change: '-240000', netOfFlows: '860000' });
    expect((await k.list('ops.one', `&state=all&extractionRunId=${run.id}`)).runOutcome).toEqual({
      outcome: 'opened',
      reason: null,
      suggestionId: suggestion.id,
    });
    // Reading it changed no mark.
    expect((await commitmentRow()).reported?.amount).toBe('22420000');
  });

  it('is accepted, prepared, approved twice and Locked as the mark of the quarter', async () => {
    const accepted = valuationSuggestionRow.parse(
      (
        await k
          .post('ops.two', `${SUGGESTIONS}/${suggestion.id}/commands`, { command: 'accept' })
          .set('if-match', `"${suggestion.rowVersion}"`)
          .expect(200)
      ).body,
    );
    expect(accepted).toMatchObject({ state: 'Accepted', decidedBy: { id: k.userId('ops.two') } });
    const draftId = accepted.valuationId!;
    expect(draftId).not.toBeNull();
    // Accepting writes no mark: the Draft is not a value anyone reports.
    expect((await commitmentRow()).reported?.amount).toBe('22420000');

    await k.valuationCommand('ops.one', draftId, { command: 'prepare' });
    // Whoever approved the statement's run takes neither approval of the mark it led to.
    const refused = await k
      .post('deal.two', `/api/v1/valuations/${draftId}/commands`, { command: 'dealTeamApprove' })
      .expect(422);
    expect(problemDetails.parse(refused.body).type).toBe(`${PROBLEM}workflow-precondition`);
    await k.valuationCommand('deal.one', draftId, { command: 'dealTeamApprove' });
    const locked = await k.valuationCommand('head.one', draftId, { command: 'lock' });
    expect(locked).toMatchObject({
      investmentId: fund.positionId,
      periodEnd: q2,
      state: 'Locked',
      method: SPONSOR_MARK,
      fairValue: '22180000.00',
    });
    expect(await suggestionsOf('ops.one')).toEqual([]);
  });

  it('shows the Locked mark on the position, on the commitment row and in the credit vehicle', async () => {
    const position = investmentDetail.parse(
      (await k.get('deal.three', `/api/v1/investments/${fund.positionId}?asOf=${q2}`).expect(200))
        .body,
    );
    expect(position).toMatchObject({ nav: C.nav, navDate: q2 });
    expect(await commitmentRow()).toMatchObject({
      called: C.paidIn,
      unfunded: C.unfunded,
      nav: C.nav,
      navDate: q2,
      markReason: null,
    });
    const after = await vehicle();
    expect(after.fundCommitments.find((c) => c.id === fund.commitmentId)).toMatchObject({
      nav: C.nav,
      navDate: q2,
    });
    // The vehicle's pooled NAV moved by the quarter's gain, 22,180,000 - 21,320,000: the cash the
    // fund paid out in June had left the March mark already.
    expect(after.metrics.nav).toBe(toDecimalString(D(before.vehicle.metrics.nav!).plus('860000')));
    const point = (v: VehicleDetail) => v.navSeries.find((p) => p.periodEnd === q2)!;
    expect(point(after).value).toBe(
      toDecimalString(D(point(before.vehicle).value!).plus('860000')),
    );
  });
});
