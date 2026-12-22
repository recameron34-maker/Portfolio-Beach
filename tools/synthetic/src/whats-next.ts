import { addDays, addMonths, containingQuarterEnd } from '@pb/calc';
import type { SyntheticDataset } from '@pb/db';
import type { Closing, DealStage, Opportunity } from './controls.js';

/*
 * What comes next (docs/14 section 10; decision 0041, D33): on the live deals of the pipeline the
 * day the sponsor wants an answer by, the expected close and the next step, and on the funds we
 * are in when their manager is expected to raise the next one. Every day is counted from the
 * dataset's as-of date and nothing is drawn from a stream, so adding these moved no other value.
 * One live deal and most funds say nothing, so a page shows a gap beside what is known.
 */

export type DealNextRow = NonNullable<SyntheticDataset['nextOfDeals']>[number];
export type FundNextRow = NonNullable<SyntheticDataset['nextOfFunds']>[number];

export interface GeneratedNext {
  nextOfDeals: DealNextRow[];
  nextOfFunds: FundNextRow[];
}

interface DealSpec {
  step: string;
  /** Days from the as-of date; a deal in closing takes the day of its closing. */
  answerIn?: number;
  closeIn?: number;
  parkedFor?: number;
}

/** By stage, in the order of the pipeline; a deal past the end of its list says nothing. */
const DEALS: Partial<Record<DealStage, readonly DealSpec[]>> = {
  Sourced: [
    { step: 'First call with the sponsor', answerIn: 12 },
    { step: 'Look again once the adviser opens the data room', parkedFor: 30 },
  ],
  // The deal that has sat in its stage past the limit is also late with its answer.
  Screening: [{ step: 'Decide whether to go on at the new price', answerIn: -4 }],
  Prescreen: [{ step: 'Send the sponsor our questions on the plan', answerIn: 18, closeIn: 80 }],
  Diligence: [
    { step: 'Go through the customer calls with the sponsor', answerIn: 9, closeIn: 55 },
    { step: 'Finish the value of each company in the vehicle', answerIn: 21, closeIn: 70 },
  ],
  IC: [{ step: 'The committee meets on it', answerIn: 3, closeIn: 35 }],
  Approved: [{ step: 'Sign the subscription papers', closeIn: 25 }],
  Closing: [{ step: 'Confirm the wire instructions by telephone' }],
};

interface FundSpec {
  /** Months from the as-of date; below zero, the month has passed and the manager has not come. */
  raiseIn: number;
  investedShare: string;
  wantedToSee: string;
}

/** For the youngest funds we are in that no later fund of the sponsor follows, newest first. */
const FUNDS: readonly FundSpec[] = [
  { raiseIn: 8, investedShare: '0.72', wantedToSee: 'Two exits from this fund before the next' },
  { raiseIn: 17, investedShare: '0.55', wantedToSee: 'The growth team still in place' },
  { raiseIn: -1, investedShare: '0.96', wantedToSee: 'More cash back than was called' },
];

export interface NextBase {
  asOf: string;
  users: SyntheticDataset['users'];
  sponsorFunds: SyntheticDataset['sponsorFunds'];
  commitments: SyntheticDataset['commitments'];
  opportunities: readonly Opportunity[];
  closings: readonly Closing[];
}

function nextOfDeals({ asOf, opportunities, closings }: NextBase): DealNextRow[] {
  const inDays = (days: number | undefined): string | null =>
    days === undefined ? null : addDays(asOf, days);
  const taken = new Map<DealStage, number>();
  return opportunities.flatMap(({ id, stage }) => {
    const nth = taken.get(stage) ?? 0;
    taken.set(stage, nth + 1);
    const spec = DEALS[stage]?.[nth];
    if (spec === undefined) return [];
    const closing = closings.find((c) => c.opportunityId === id);
    return [
      {
        opportunityId: id,
        answerBy: inDays(spec.answerIn),
        expectedClose: closing?.closeDate ?? inDays(spec.closeIn),
        nextStep: spec.step,
        parkedUntil: inDays(spec.parkedFor),
      },
    ];
  });
}

function nextOfFunds({ asOf, users, sponsorFunds, commitments }: NextBase): FundNextRow[] {
  const committed = new Set(commitments.map((c) => c.sponsorFundId));
  const decidedBy = users.find((u) => u.externalId === 'head.one')?.displayName ?? null;
  return sponsorFunds
    .filter(
      (fund) =>
        committed.has(fund.id) &&
        fund.strategy !== 'strategy.credit' &&
        !sponsorFunds.some(
          (other) =>
            other.sponsorId === fund.sponsorId && (other.vintage ?? 0) > (fund.vintage ?? 0),
        ),
    )
    .sort((a, b) => (b.vintage ?? 0) - (a.vintage ?? 0))
    .slice(0, FUNDS.length)
    .map((fund, i) => {
      const { raiseIn, investedShare, wantedToSee } = FUNDS[i]!;
      return {
        sponsorFundId: fund.id,
        nextRaiseOn: `${addMonths(asOf, raiseIn).slice(0, 7)}-01`,
        investedShare,
        // The manager's last report: of the quarter before the as-of date.
        investedAsOf: containingQuarterEnd(addMonths(asOf, -3)),
        decidedBy,
        wantedToSee,
      };
    });
}

export function generateNext(base: NextBase): GeneratedNext {
  return { nextOfDeals: nextOfDeals(base), nextOfFunds: nextOfFunds(base) };
}
