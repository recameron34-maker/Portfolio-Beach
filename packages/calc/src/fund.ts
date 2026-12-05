import type { TypedCashFlow } from './cashflows.js';
import { summarizeFlows, toSignedFlows } from './cashflows.js';
import type { IsoDate } from './dates.js';
import type { Decimal, DecimalInput } from './decimal.js';
import { CalcError, D, ONE, ZERO, heldAsItTravels, toCents, travels, wide } from './decimal.js';
import { dpi, rvpi, tvpi, unfunded, valueChange } from './multiples.js';
import type { MarkRow } from './periods.js';
import { lockedNear } from './periods.js';
import type { IrrFlag } from './pooled.js';
import { flaggedIrr } from './pooled.js';
import { qtdGainLoss } from './rollforward.js';
import type { StatementTolerances } from './suggestion.js';
import { previousQuarterEnd, quartersBetween } from './suggestion.js';
import { DISTRIBUTION_CHARACTERS, RETURNED_CAPITAL_ANSWER } from './terms.js';
import type {
  AccountUncheckedReason,
  CommitmentMarkReason,
  DistributionCharacter,
  DistributionPartsReason,
  IncomeYieldReason,
  NotComparableReason,
  PerformanceScope,
  RecallablesBasis,
  ReportedChangeReason,
} from './terms.js';

/*
 * Fund commitments and credit funds (docs/08 section 13, decision 0027): what we hold in a fund an
 * outside manager runs, from our own approved cash flows and Locked marks, and how the manager's
 * figures and statements sit beside it. The cash flows of a commitment are after the manager's
 * fees and carry and before our own vehicle's fees, so its TVPI and IRR are what the product calls
 * gross for a position; a recallable distribution counts as distributed, and as paid in again
 * when it is recalled.
 *
 * This file holds rules 13.1 to 13.5, 13.7 and 13.9. Money comes in as dollars and is rounded half
 * up to the cent only where a rule says so; answers travel as decimal strings (section 1). A
 * missing input gives the reason, never a zero and never another quarter's figure; when several
 * reasons apply, the first listed is given. Nothing here replaces a rule that exists: paid-in,
 * the multiples, unfunded, the IRR with its flag, the roll-forward and the mark that counts for a
 * quarter are called, not copied.
 */

const invalid = (message: string): CalcError => new CalcError(message, 'invalid_fund_input');

/** An amount or a tolerance as the record or config holds it: never below zero. */
function notNegative(value: DecimalInput, name: string): Decimal {
  const parsed = D(value);
  if (parsed.lt(ZERO)) throw invalid(`${name} cannot be below zero`);
  return parsed;
}

/**
 * The character of a part or of a flow, as the record holds it: one of the four codes. Any other
 * (another spelling, a label, an empty text) is refused: taken as it came, what it names would be
 * in what was distributed and in none of the sums by character.
 */
function knownCharacter(character: DistributionCharacter): DistributionCharacter {
  if (!DISTRIBUTION_CHARACTERS.includes(character))
    throw invalid(`not a character of a distribution: ${String(character)}`);
  return character;
}

/** Refuses a flow whose character is neither missing (null) nor one of the four codes. */
function knownCharacters(flows: readonly FundFlow[]): void {
  for (const flow of flows) if (flow.character !== null) knownCharacter(flow.character);
}

/* ---- 13.1 The parts of a distribution ---- */

/** One part of a distribution notice, as a person set it. */
export interface DistributionPart {
  character: DistributionCharacter;
  /** The part's amount in dollars. */
  amount: DecimalInput;
  /** How much of it the manager may call again: from nothing to the whole part. */
  recallable: DecimalInput;
}

/** A cash flow to write for a distribution: its kind, its amount to the cent and its character. */
export interface PartFlow {
  kind: 'distribution' | 'recallable';
  amount: string;
  /** Null for a distribution booked whole. */
  character: DistributionCharacter | null;
}

/** The flows a funded distribution notice is booked as, and why its parts were not applied. */
export interface DistributionFlows {
  flows: PartFlow[];
  reason: DistributionPartsReason | null;
}

/**
 * Rule 13.1: the cash flows to write for a distribution notice of `noticeAmount` that was funded
 * at `fundedAmount`. With no parts (none set, or an empty list) the distribution is booked whole:
 * one flow of the funded amount with no character, and no reason. Parts that do not add up to the
 * notice amount to the cent answer `parts_do_not_sum` and no flow: nothing is to be written from
 * them (the API refuses to store such parts, so this is a guard). A funded amount that is not the
 * notice amount is booked whole with `funded_differs_from_notice`: the parts stay on the notice
 * and are not applied. Otherwise each part, in the order income, return of capital, realised
 * gain, other, gives a `distribution` flow of its amount less what may be called again and a
 * `recallable` flow of that, each when above zero and each with the part's character, so the
 * flows add up to the notice amount.
 *
 * Each amount is taken to the cent first. A character that is not one of the four codes, a
 * character listed twice, an amount below zero and a recallable amount above its part are refused.
 */
export function distributionParts(
  noticeAmount: DecimalInput,
  fundedAmount: DecimalInput,
  parts: readonly DistributionPart[] | null,
): DistributionFlows {
  const notice = toCents(notNegative(noticeAmount, 'the notice amount'));
  const funded = toCents(notNegative(fundedAmount, 'the funded amount'));
  const whole: PartFlow[] = [{ kind: 'distribution', amount: travels(funded), character: null }];
  if (parts === null || parts.length === 0) return { flows: whole, reason: null };

  const stated = new Map<DistributionCharacter, { amount: Decimal; recallable: Decimal }>();
  let sum = ZERO;
  for (const part of parts) {
    knownCharacter(part.character);
    if (stated.has(part.character)) throw invalid(`${part.character} is listed twice`);
    const amount = toCents(notNegative(part.amount, 'a part of a distribution'));
    const recallable = toCents(notNegative(part.recallable, 'the recallable amount of a part'));
    if (recallable.gt(amount)) throw invalid('a part cannot be called again beyond its amount');
    stated.set(part.character, { amount, recallable });
    sum = sum.plus(amount);
  }
  if (!sum.eq(notice)) return { flows: [], reason: 'parts_do_not_sum' };
  if (!funded.eq(notice)) return { flows: whole, reason: 'funded_differs_from_notice' };

  const flows: PartFlow[] = [];
  for (const character of DISTRIBUTION_CHARACTERS) {
    const part = stated.get(character);
    if (part === undefined) continue;
    const kept = part.amount.minus(part.recallable);
    if (kept.gt(ZERO)) flows.push({ kind: 'distribution', amount: travels(kept), character });
    if (part.recallable.gt(ZERO))
      flows.push({ kind: 'recallable', amount: travels(part.recallable), character });
  }
  return { flows, reason: null };
}

/* ---- 13.2 Our account ---- */

/** An approved cash flow of a commitment, with what a distribution was booked as. */
export interface FundFlow extends TypedCashFlow {
  /** Null for a call, a fee, and a distribution that was never split into its parts. */
  character: DistributionCharacter | null;
}

/** A mark of the position that carries a commitment's value. */
export interface FundMark extends MarkRow {
  fairValue: DecimalInput;
}

/** What rule 13.2 reads. */
export interface CommitmentAccountInput {
  /** The commitment's amount. */
  commitment: DecimalInput;
  /** The commitment's approved cash flows; one dated after `asOf` is left out. */
  flows: readonly FundFlow[];
  asOf: IsoDate;
  /** The marks of the commitment's position, in any state; null when it has no position. */
  marks: readonly FundMark[] | null;
  /**
   * The day the commitment's position was realized; null while it is held. A position realized
   * on or before `asOf` holds nothing (section 2). Not read for a commitment with no position.
   */
  exitDate: IsoDate | null;
}

/** Our figures on one commitment (rule 13.2), each as it travels. */
export interface CommitmentAccount {
  /** The contributions called and paid. Null, as every figure of the flows is, with no approved flow. */
  paidIn: string | null;
  /** Everything received, what may be called again included. */
  distributed: string | null;
  recallable: string | null;
  /** Commitment less paid-in plus recallable, as it comes out: below zero when more was called than committed. */
  unfunded: string | null;
  incomeToDate: string | null;
  returnOfCapitalToDate: string | null;
  realisedGainToDate: string | null;
  otherToDate: string | null;
  /** What was distributed with no parts set. The five add up to `distributed`. */
  notSplitToDate: string | null;
  /**
   * The position's latest Locked mark on or before the date; 0 for a position realized by the
   * date; null with `markReason`.
   */
  nav: string | null;
  /** The period end of that mark; null with no mark, and for a realized position. */
  navDate: IsoDate | null;
  markReason: CommitmentMarkReason | null;
  dpi: string | null;
  rvpi: string | null;
  tvpi: string | null;
  /** The IRR over the flows with the mark as the last flow, on the as-of date. */
  irr: string | null;
  irrFlag: IrrFlag;
}

/** True for a flow that counts as distributed (`summarizeFlows`): for a commitment, a distribution or a recallable one. */
const isDistributed = (flow: TypedCashFlow): boolean =>
  flow.kind === 'distribution' ||
  flow.kind === 'recallable' ||
  flow.kind === 'interest' ||
  flow.kind === 'principal';

/** The latest Locked mark on or before a date; on equal period ends the first listed. */
function latestLockedOnOrBefore(marks: readonly FundMark[], asOf: IsoDate): FundMark | null {
  let best: FundMark | null = null;
  for (const mark of marks) {
    if (mark.state !== 'Locked' || mark.periodEnd > asOf) continue;
    if (best === null || mark.periodEnd > best.periodEnd) best = mark;
  }
  return best;
}

/**
 * Rule 13.2: our account on a commitment at a date, from its amount, its approved flows on or
 * before the date and, when it has a position, that position's latest Locked mark on or before
 * the date. Paid-in, distributed, recallable, unfunded, DPI, RVPI, TVPI and the IRR are the
 * existing functions over those flows with the mark as terminal value. What was distributed is
 * also summed by its character, and what was never split by none: the five add up to distributed.
 *
 * With no approved flow every figure of the flows is null, never 0 (decision 0008). With no
 * position, or no Locked mark, the NAV, RVPI, TVPI and IRR are null with the reason. A position
 * realized on or before the date holds nothing, as every realized position (section 2): the NAV
 * is 0 with no date and no reason, never its last mark, and the IRR is over the cash alone.
 * Unfunded is answered as it comes out, also below zero; nothing is floored. A flow whose
 * character is not one of the four codes is refused.
 */
export function commitmentAccount(input: CommitmentAccountInput): CommitmentAccount {
  knownCharacters(input.flows);
  const realized = input.marks !== null && input.exitDate !== null && input.exitDate <= input.asOf;
  const mark =
    input.marks === null || realized ? null : latestLockedOnOrBefore(input.marks, input.asOf);
  const markReason: CommitmentMarkReason | null =
    input.marks === null ? 'no_position' : realized || mark !== null ? null : 'no_locked_mark';
  const nav = realized ? ZERO : mark === null ? null : D(mark.fairValue);
  const flows = input.flows.filter((flow) => flow.date <= input.asOf);
  const signed = toSignedFlows(flows);
  // The mark of a position still held is the last flow; a realized one ended with its cash.
  if (mark !== null) signed.push({ date: input.asOf, amount: D(mark.fairValue) });
  const { grossIrr, irrFlag } = flaggedIrr(signed, nav !== null);
  const marked = { nav: travels(nav), navDate: mark?.periodEnd ?? null, markReason };

  if (flows.length === 0) {
    return {
      paidIn: null,
      distributed: null,
      recallable: null,
      unfunded: null,
      incomeToDate: null,
      returnOfCapitalToDate: null,
      realisedGainToDate: null,
      otherToDate: null,
      notSplitToDate: null,
      ...marked,
      dpi: null,
      rvpi: null,
      tvpi: null,
      irr: null,
      irrFlag,
    };
  }

  const summary = summarizeFlows(flows);
  const byCharacter = new Map<DistributionCharacter, Decimal>();
  let notSplit = ZERO;
  for (const flow of flows) {
    if (!isDistributed(flow)) continue;
    const amount = D(flow.amount).abs();
    if (flow.character === null) notSplit = notSplit.plus(amount);
    else byCharacter.set(flow.character, (byCharacter.get(flow.character) ?? ZERO).plus(amount));
  }
  const sumOf = (character: DistributionCharacter): string =>
    travels(byCharacter.get(character) ?? ZERO);

  return {
    paidIn: travels(summary.contributions),
    distributed: travels(summary.distributions),
    recallable: travels(summary.recallable),
    unfunded: travels(unfunded(input.commitment, summary.contributions, summary.recallable)),
    incomeToDate: sumOf('income'),
    returnOfCapitalToDate: sumOf('return_of_capital'),
    realisedGainToDate: sumOf('realized_gain'),
    otherToDate: sumOf('other'),
    notSplitToDate: travels(notSplit),
    ...marked,
    dpi: travels(dpi(summary.distributions, summary.contributions)),
    rvpi: nav === null ? null : travels(rvpi(nav, summary.contributions)),
    tvpi: nav === null ? null : travels(tvpi(summary.distributions, nav, summary.contributions)),
    irr: travels(grossIrr),
    irrFlag,
  };
}

/* ---- 13.3 Income yield, ours ---- */

/** What rule 13.3 reads. */
export interface IncomeYieldInput {
  /** Q: a calendar quarter end. */
  quarterEnd: IsoDate;
  /** The commitment's approved cash flows. */
  flows: readonly FundFlow[];
  /** The marks of the commitment's position, in any state; null when it has no position. */
  marks: readonly FundMark[] | null;
  /** `creditFunds.incomeYieldQuarters`: how many quarters the yield looks back. */
  windowQuarters: number;
  /** `priorYearPeriodEndToleranceDays`: how far a mark's period end may sit from its quarter end. */
  toleranceDays: number;
}

/** Our income yield on a commitment over the window to a quarter end (rule 13.3). */
export interface IncomeYield {
  /** I / ((B0 + B1) / 2) as it travels; null with the reason. */
  value: string | null;
  reason: IncomeYieldReason | null;
  /** I: the income received in the window; null when it was not summed (no mark, or parts missing). */
  income: string | null;
  /** B0: the Locked mark for the quarter the window starts at. */
  openingBalance: string | null;
  /** B1: the Locked mark for the quarter end. */
  closingBalance: string | null;
}

/**
 * Rule 13.3: the income received in the window to a quarter end Q over the average of the Locked
 * mark for Q and the one for the quarter the window starts at. A flow is in the window when it is
 * dated after that earlier quarter end and on or before Q; a mark counts for the quarter end it
 * reports for (`lockedNear`, as the valuation workflow finds marks). Reasons, in order: no Locked
 * mark for Q; none for the quarter the window starts at (a commitment held for less than the
 * window among them); a distribution in the window with no character, since some of it may be
 * income; an average balance at or below zero. A flow whose character is not one of the four
 * codes is refused, as in rule 13.2.
 */
export function incomeYield(input: IncomeYieldInput): IncomeYield {
  if (!Number.isInteger(input.windowQuarters) || input.windowQuarters < 1)
    throw invalid('the yield window must be a whole number of quarters, one or more');
  knownCharacters(input.flows);
  let start = input.quarterEnd;
  for (let back = 0; back < input.windowQuarters; back++) start = previousQuarterEnd(start);
  const marks = input.marks ?? [];
  const closing = lockedNear(marks, input.quarterEnd, input.toleranceDays);
  const opening = lockedNear(marks, start, input.toleranceDays);
  const answer = (
    reason: IncomeYieldReason | null,
    value: Decimal | null,
    income: Decimal | null,
  ): IncomeYield => ({
    value: travels(value),
    reason,
    income: travels(income),
    openingBalance: closing === null || opening === null ? null : travels(D(opening.fairValue)),
    closingBalance: closing === null ? null : travels(D(closing.fairValue)),
  });
  if (closing === null) return answer('no_closing_mark', null, null);
  if (opening === null) return answer('no_opening_mark', null, null);

  let income = ZERO;
  let partsMissing = false;
  for (const flow of input.flows) {
    if (flow.date <= start || flow.date > input.quarterEnd || !isDistributed(flow)) continue;
    if (flow.character === null) partsMissing = true;
    else if (flow.character === 'income') income = income.plus(D(flow.amount).abs());
  }
  if (partsMissing) return answer('parts_missing', null, null);
  const average = D(opening.fairValue).plus(D(closing.fairValue)).div(2);
  if (average.lte(ZERO)) return answer('non_positive_balance', null, income);
  return answer(null, income.div(average), income);
}

/* ---- 13.4 The manager's figure beside ours ---- */

/** Our figures of rule 13.2, as they travel; null for one that is not calculable. */
export interface OurReturns {
  tvpi: DecimalInput | null;
  dpi: DecimalInput | null;
  irr: DecimalInput | null;
  /** What we hold that the manager may call again; null with no approved flow. */
  recallable: DecimalInput | null;
}

/** The performance a manager's report states, as reported, with the two facts that say what it is. */
export interface ReportedReturns {
  netTvpi: DecimalInput | null;
  netDpi: DecimalInput | null;
  /** The net IRR with the fund's subscription line as the manager ran it. */
  netIrr: DecimalInput | null;
  /** Whose money the figures are stated for; null when the report does not say. */
  performanceScope: PerformanceScope | null;
  /** How the multiples treat recalled amounts; null when the report does not say. */
  recallablesBasis: RecallablesBasis | null;
}

/** `creditFunds.reportedTolerance`: how far apart a pair may be before it differs. */
export interface ReportedTolerance {
  multiple: DecimalInput;
  irr: DecimalInput;
}

/** One of our figures beside the manager's. */
export interface BesidePair {
  ours: string | null;
  reported: string | null;
  /** Ours less reported; null when either is missing. Stated also for a pair that is not comparable. */
  difference: string | null;
  /** Whether the two are on one basis, by the two facts of the report. */
  comparable: boolean;
  /** True when a comparable pair is at or beyond the tolerance apart; null when nothing is flagged. */
  differs: boolean | null;
  /** Why the pair is not comparable; null when it is. */
  reason: NotComparableReason | null;
}

/** The manager's net TVPI, net DPI and net IRR beside our TVPI, DPI and IRR (rule 13.4). */
export interface ReportedBesideOurs {
  tvpi: BesidePair;
  dpi: BesidePair;
  irr: BesidePair;
}

/**
 * Rule 13.4: difference = ours less reported, and whether the pair may be compared at all. A
 * multiple is comparable only when the report is for our own account and either counts recalled
 * amounts as ours do or we hold nothing recallable (the two bases then give the same multiple).
 * The IRR is comparable when the report is for our own account: netting a recalled amount moves
 * no cash flow. A comparable pair differs when the difference, as it travels, is at or above the
 * tolerance. A pair that is not comparable is never flagged and carries the first reason that
 * applies of `whole_fund`, `scope_not_stated`, `net_of_recallables` and
 * `recallables_basis_not_stated`. A second reported IRR without the fund's facility is another
 * figure and is never passed here.
 */
export function reportedBesideOurs(
  ours: OurReturns,
  reported: ReportedReturns,
  tolerance: ReportedTolerance,
): ReportedBesideOurs {
  const multipleTolerance = notNegative(tolerance.multiple, 'the tolerance of a multiple');
  const irrTolerance = notNegative(tolerance.irr, 'the tolerance of an IRR');
  const scopeReason: NotComparableReason | null =
    reported.performanceScope === 'whole_fund'
      ? 'whole_fund'
      : reported.performanceScope === null
        ? 'scope_not_stated'
        : null;
  const nothingRecallable = ours.recallable !== null && D(ours.recallable).isZero();
  const basisReason: NotComparableReason | null =
    nothingRecallable || reported.recallablesBasis === 'gross_of_recallables'
      ? null
      : reported.recallablesBasis === null
        ? 'recallables_basis_not_stated'
        : 'net_of_recallables';
  const pair = (
    mine: DecimalInput | null,
    theirs: DecimalInput | null,
    reason: NotComparableReason | null,
    edge: Decimal,
  ): BesidePair => {
    const difference =
      mine === null || theirs === null ? null : heldAsItTravels(D(mine).minus(D(theirs)));
    return {
      ours: mine === null ? null : travels(D(mine)),
      reported: theirs === null ? null : travels(D(theirs)),
      difference: travels(difference),
      comparable: reason === null,
      differs: reason !== null || difference === null ? null : difference.abs().gte(edge),
      reason,
    };
  };
  const multipleReason = scopeReason ?? basisReason;
  return {
    tvpi: pair(ours.tvpi, reported.netTvpi, multipleReason, multipleTolerance),
    dpi: pair(ours.dpi, reported.netDpi, multipleReason, multipleTolerance),
    irr: pair(ours.irr, reported.netIrr, scopeReason, irrTolerance),
  };
}

/* ---- 13.5 A statement against our record ---- */

/**
 * The lines of a capital account statement that rule 13.5 reads, in dollars; null for a line the
 * statement does not state. They are for the whole vehicle when the statement gives our share of
 * it, and for our own account when it gives none (as the lines of rule 12.1).
 */
export interface AccountStatementLines {
  beginningBalance: DecimalInput | null;
  contributionsToDate: DecimalInput | null;
  distributionsToDate: DecimalInput | null;
  unfunded: DecimalInput | null;
  /** Our share of the vehicle as a fraction; null when the lines are our own account. */
  share: DecimalInput | null;
}

/** Our record of the commitment a statement is set against, on or before the statement's period end. */
export interface AccountRecord {
  commitment: DecimalInput;
  /** The approved contributions. */
  paidIn: DecimalInput;
  /** Everything received, what may be called again included. */
  distributed: DecimalInput;
  recallable: DecimalInput;
  /**
   * What the approved statement for the quarter before says our interest was worth at its end
   * (its value by rule 12.1, at our share); null when there is none.
   */
  priorClose: DecimalInput | null;
}

/** Whether a statement opens where the one before closed. */
export interface PriorCloseCheck {
  /** The beginning balance at our share, to the cent. */
  statement: string;
  priorClose: string;
  /** Statement less prior close. */
  difference: string;
  agrees: boolean;
}

/** A figure of the statement against the same figure of our record. */
export interface RecordCheck {
  /** T: the statement's figure at our share, to the cent. */
  statement: string;
  /** R: ours. */
  record: string;
  /** T - R. */
  difference: string;
  /**
   * (T - R) / |R| as it travels: the difference over the size of our figure, so it carries the
   * sign of the difference also when our figure is below zero (an unfunded commitment called
   * beyond its amount); null when our figure is zero.
   */
  differencePct: string | null;
  agrees: boolean;
}

/** The capital the manager returned and nets out of both its contributions and its distributions. */
export interface ReturnedCapitalCheck {
  answer: typeof RETURNED_CAPITAL_ANSWER;
  /** The shortfall of the statement's contributions to date against ours. */
  amount: string;
}

/** What a capital account statement says against our record of the commitment (rule 13.5). */
export interface AccountChecks {
  /** Why nothing was checked; null when the checks ran. */
  notChecked: AccountUncheckedReason | null;
  /** (a) Null when the statement states no beginning balance or there is no statement before it. */
  opensAtPriorClose: PriorCloseCheck | null;
  /** (b) Null when the statement does not state its distributions to date. */
  distributionsToDate: RecordCheck | null;
  /** (c) Null when the statement does not state the unfunded commitment. */
  unfunded: RecordCheck | null;
  /** (d) Null unless the statement is short on both lines by the capital returned. */
  returnedCapital: ReturnedCapitalCheck | null;
}

/**
 * Rule 13.5: an approved capital account statement against our record of the commitment, beside
 * the two checks of rule 12.1 and changing nothing of that rule's answer. Every figure of the
 * statement is first taken at our share, to the cent; with a share not above 0 or above 1 nothing
 * is checked. `tieToleranceUsd` is `statementTieTolerance` for the coarsest unit any line of the
 * statement was read in.
 *
 * (a) The beginning balance against the prior statement's close, within the tie tolerance.
 * (b) Distributions to date against ours. (c) Unfunded against commitment less paid-in plus
 * recallable. (b) and (c) agree when the difference over the size of our figure, as it travels,
 * is at or below `contributionsTolerancePct`, or when the difference itself is at or below the tie
 * tolerance: a figure printed in thousands or millions was rounded before it was printed. With
 * our figure zero only the second test applies. (d) For the manager that nets returned capital:
 * the statement's contributions and distributions to date are both below ours by more than the
 * tie tolerance (a shortfall the rounding of a unit explains is not returned capital), the two
 * shortfalls are equal within that tolerance, and the larger is no more than our recallable to
 * date plus it; the amount answered is the shortfall in contributions.
 */
export function accountChecks(
  statement: AccountStatementLines,
  record: AccountRecord,
  tolerances: StatementTolerances,
): AccountChecks {
  const tie = notNegative(tolerances.tieToleranceUsd, 'the tie tolerance');
  const pctTolerance = notNegative(
    tolerances.contributionsTolerancePct,
    'the tolerance against the record',
  );
  const paidIn = notNegative(record.paidIn, 'the contributions on record');
  const distributed = notNegative(record.distributed, 'the distributions on record');
  const recallable = notNegative(record.recallable, 'the recallable amount on record');
  const ourUnfunded = D(record.commitment).minus(paidIn).plus(recallable);

  const stated = statement.share === null ? ONE : D(statement.share);
  if (!(stated.gt(ZERO) && stated.lte(ONE))) {
    return {
      notChecked: 'share_out_of_range',
      opensAtPriorClose: null,
      distributionsToDate: null,
      unfunded: null,
      returnedCapital: null,
    };
  }
  const ourPart = (line: DecimalInput | null): Decimal | null =>
    line === null ? null : toCents(wide(line).times(stated));

  const against = (line: DecimalInput | null, ours: Decimal): RecordCheck | null => {
    const theirs = ourPart(line);
    if (theirs === null) return null;
    const difference = theirs.minus(ours);
    // The existing rule divides by our figure as signed; over its size the answer keeps the
    // sign of the difference when our figure is below zero.
    const change = valueChange(theirs, ours);
    const pct =
      change === null ? null : heldAsItTravels(ours.isNegative() ? change.negated() : change);
    const withinPct = pct === null ? false : pct.abs().lte(pctTolerance);
    return {
      statement: travels(theirs),
      record: travels(ours),
      difference: travels(difference),
      differencePct: travels(pct),
      agrees: withinPct || difference.abs().lte(tie),
    };
  };

  const begins = ourPart(statement.beginningBalance);
  let opensAtPriorClose: PriorCloseCheck | null = null;
  if (begins !== null && record.priorClose !== null) {
    const priorClose = D(record.priorClose);
    const difference = begins.minus(priorClose);
    opensAtPriorClose = {
      statement: travels(begins),
      priorClose: travels(priorClose),
      difference: travels(difference),
      agrees: difference.abs().lte(tie),
    };
  }

  let returnedCapital: ReturnedCapitalCheck | null = null;
  const theirPaidIn = ourPart(statement.contributionsToDate);
  const theirDistributed = ourPart(statement.distributionsToDate);
  if (theirPaidIn !== null && theirDistributed !== null) {
    const shortPaidIn = paidIn.minus(theirPaidIn);
    const shortDistributed = distributed.minus(theirDistributed);
    const larger = shortPaidIn.gt(shortDistributed) ? shortPaidIn : shortDistributed;
    if (
      shortPaidIn.gt(tie) &&
      shortDistributed.gt(tie) &&
      shortPaidIn.minus(shortDistributed).abs().lte(tie) &&
      larger.lte(recallable.plus(tie))
    ) {
      returnedCapital = { answer: RETURNED_CAPITAL_ANSWER, amount: travels(shortPaidIn) };
    }
  }

  return {
    notChecked: null,
    opensAtPriorClose,
    distributionsToDate: against(statement.distributionsToDate, distributed),
    unfunded: against(statement.unfunded, ourUnfunded),
    returnedCapital,
  };
}

/* ---- 13.7 A change in a reported figure ---- */

/** One figure of a manager's approved report, as reported. */
export interface ReportedFigure {
  /** The quarter the report is for. */
  periodEnd: IsoDate;
  value: DecimalInput;
  /** The basis the manager states the figure on (at cost, at fair value, ...); null when none is recorded. */
  basis: string | null;
  /** The manager's own words for what the figure is; null when the report gives none. */
  definition: string | null;
}

/** The change in a reported figure on the quarter before (rule 13.7). */
export interface ReportedChange {
  /** Current less prior, as it travels; null with the reason. */
  change: string | null;
  reason: ReportedChangeReason | null;
}

/** Runs of blanks a definition is compared without: spaces, tabs, line ends and the no-break space. */
const BLANKS = /[ \t\n\r\f\v\u00a0]+/g;

/** A definition as two quarters are compared on it: blanks collapsed and trimmed, lower case. */
const comparableText = (text: string): string =>
  text.replace(BLANKS, ' ').replace(/^ /, '').replace(/ $/, '').toLowerCase();

/**
 * Rule 13.7: current less prior for one figure code in a fund's two latest Approved reports.
 * `series_break` when the two state another basis, or when both carry a definition and the texts
 * differ after trimming, lower-casing and collapsing blanks; `no_prior_quarter` when there is no
 * earlier report or it is not for the quarter before. Nothing is recomputed and nothing is
 * converted from one basis to another.
 */
export function reportedChange(
  current: ReportedFigure,
  prior: ReportedFigure | null,
): ReportedChange {
  if (prior === null) return { change: null, reason: 'no_prior_quarter' };
  const worded =
    current.definition !== null &&
    prior.definition !== null &&
    comparableText(current.definition) !== comparableText(prior.definition);
  if (current.basis !== prior.basis || worded) return { change: null, reason: 'series_break' };
  if (quartersBetween(prior.periodEnd, current.periodEnd) !== 1)
    return { change: null, reason: 'no_prior_quarter' };
  return { change: travels(D(current.value).minus(D(prior.value))), reason: null };
}

/* ---- 13.9 A markdown net of cash ---- */

/** What rule 13.9 reads: two Locked marks a quarter apart and the cash between them. */
export interface NetValueChangeInput {
  /** The Locked mark for the quarter; null when there is none. */
  end: DecimalInput | null;
  /** The Locked mark for the quarter before; null when there is none. */
  begin: DecimalInput | null;
  /** The contributions paid in the quarter, as a positive sum. */
  contributions: DecimalInput;
  /** The distributions received in the quarter, what may be called again included, as a positive sum. */
  distributions: DecimalInput;
}

/** The quarter's change in a fund position's value, net of the cash that moved (rule 13.9). */
export interface NetValueChange {
  /** End less begin less contributions plus distributions; null when either mark is missing. */
  gainLoss: string | null;
  /** That gain over the beginning mark, as it travels; null also when the beginning mark is zero. */
  change: string | null;
}

/**
 * Rule 13.9: for a fund position a markdown is judged on `qtdGainLoss / begin`, not on the plain
 * change of the mark, because a distribution lowers a fund's balance without being a loss and a
 * call raises it without being a gain. Null when the beginning mark is zero or either is missing.
 */
export function netValueChange(input: NetValueChangeInput): NetValueChange {
  if (input.end === null || input.begin === null) return { gainLoss: null, change: null };
  const gainLoss = qtdGainLoss({
    endNav: input.end,
    beginNavOfQuarter: input.begin,
    contributionsQtd: notNegative(input.contributions, 'the contributions of the quarter'),
    distributionsQtd: notNegative(input.distributions, 'the distributions of the quarter'),
  });
  const begin = D(input.begin);
  return {
    gainLoss: travels(gainLoss),
    change: begin.isZero() ? null : travels(gainLoss.div(begin)),
  };
}
