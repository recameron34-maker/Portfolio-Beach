import { D, ZERO } from '@pb/calc';
import type { Decimal } from '@pb/calc';
import { joinWords } from './controls-override.js';
import { FUND_COMMITMENT_DEAL_TYPE } from './controls-suggestion.js';

/*
 * The pure rules of the pipeline gates and the closing (docs/04 M7, M8, M22; docs/18 sections 4
 * and 12), kept once for the API (apps/api/src/pipeline, apps/api/src/closing) and the web
 * preview's simulation (apps/web/src/preview/routes), so the two cannot drift apart: plain data
 * in, plain data out, no database and no clock. Each caller loads its rows and passes them in.
 *
 * An instant here is text that sorts as time does and is only ever compared, never parsed: the
 * API passes UTC timestamps to the microsecond in one fixed-width format, the preview passes the
 * keys of its own sequence. One call must use one kind of instant throughout.
 */

/* ---- The refusals both sides answer, word for word ---- */

/** 422 for a change to the allocation lines of a closed deal: they belong to the position, and change through a change request (M11). */
export const ALLOCATIONS_FIXED_REFUSAL =
  'allocations are fixed once the deal is closed (M22); raise a change request instead';

/** 422 for a change to the allocation lines or the checklist items of a confirmed closing. */
export const CLOSING_CONFIRMED_REFUSAL =
  'the closing is confirmed; change the close date or ask operations to reopen it';

/** 422 for a close date change or a reopen once the deal converted: the close date is the position's entry date. */
export const POSITION_EXISTS_REFUSAL =
  'the position exists; record the change through a deal change request';

/** 422 for Closing to Closed while operations have not confirmed the closing. */
export const CLOSING_NOT_CONFIRMED_REFUSAL = 'the closing is not confirmed by operations (M8)';

/** 422 for a look at a closing its deal does not close by any more (closesByClosing). */
export const CLOSING_NOT_IN_FORCE_REFUSAL =
  'the deal is not at its closing now: it was passed, or begins again at an earlier stage';

/** The reason on record when a confirmed closing returns to Open because its deal came back to Closing. */
export const CLOSING_REENTERED_REASON =
  'The deal reached Closing again with a new close date and commitment; operations confirm again';

/* ---- The allocation totals and the tie-out (M22, review finding D1-06) ---- */

/** An allocation line as the tie-out reads it: the amount received, when one is on record. */
export interface ReceivedLine {
  received: string | null;
}

/** An allocation line as the totals read it: what was asked for and what was received. */
export interface AllocationAmounts extends ReceivedLine {
  requested: string;
}

/** What the tie-out needs of a deal's lines: how many there are, how many have no received amount, and the received sum. */
export interface ReceivedTotals {
  lines: number;
  /** The sum of the received amounts on record, as a decimal string; a line with none adds nothing. */
  received: string;
  /** How many lines have no received amount yet. */
  missingReceived: number;
}

/**
 * The totals of every allocation line of a deal, as decimal strings to two places. They are the
 * same for every reader: the API reads them as the system actor, over all the lines whoever asks
 * (a reader may be shown fewer lines than the deal has, since a client line follows the client's
 * entitlement), and the preview computes them from the lines it holds. Only these figures leave
 * that read, never a line.
 */
export interface AllocationTotals extends ReceivedTotals {
  /** The sum of the requested amounts. */
  requested: string;
}

/** The totals as one reader is given them: with the number of lines of the deal that reader is not shown. */
export interface ReaderAllocationTotals {
  lines: number;
  hiddenLines: number;
  requested: string;
  received: string;
  missingReceived: number;
}

/** The received amounts against the closing commitment, as decimal strings to two places. */
export interface TieOut {
  commitment: string;
  allocated: string;
  difference: string;
  tiedOut: boolean;
}

/** How many lines have no received amount yet. */
export const missingReceived = (rows: readonly ReceivedLine[]): number =>
  rows.filter((r) => r.received === null).length;

const receivedTotals = (rows: readonly ReceivedLine[]): ReceivedTotals => ({
  lines: rows.length,
  received: rows
    .reduce((sum, r) => (r.received === null ? sum : sum.plus(r.received)), ZERO)
    .toFixed(2),
  missingReceived: missingReceived(rows),
});

/** The totals of the lines given: every line of the deal, for the figures to be the deal's. */
export function allocationTotals(rows: readonly AllocationAmounts[]): AllocationTotals {
  const { lines, received, missingReceived: missing } = receivedTotals(rows);
  return {
    lines,
    requested: rows.reduce((sum, r) => sum.plus(r.requested), ZERO).toFixed(2),
    received,
    missingReceived: missing,
  };
}

/**
 * The M22 tie-out from the totals of every line: the received amounts against the commitment,
 * compared exactly. Tied out means every line has a received amount and they sum to the
 * commitment; `allocated` is the sum of the received amounts on record, so a line with none adds
 * nothing and keeps the tie-out false. A requested amount is what was asked for, not what the deal
 * got: it never stands in (rule 10). This is the one rule: the API passes the totals it read as
 * the system actor, and `tieOut` below passes the totals of the lines it is given.
 */
export function tieOutFromTotals(commitment: string, totals: ReceivedTotals): TieOut {
  const allocated = D(totals.received);
  const target = D(commitment);
  return {
    commitment: target.toFixed(2),
    allocated: allocated.toFixed(2),
    difference: allocated.minus(target).toFixed(2),
    tiedOut: totals.missingReceived === 0 && allocated.comparedTo(target) === 0,
  };
}

/** The M22 tie-out of the lines given (tieOutFromTotals over their totals): the lines must be every line of the deal. */
export function tieOut(commitment: string, rows: readonly ReceivedLine[]): TieOut {
  return tieOutFromTotals(commitment, receivedTotals(rows));
}

/** How many lines of the deal a reader shown `shown` of them is not shown; never negative. */
export const hiddenLineCount = (totals: Pick<ReceivedTotals, 'lines'>, shown: number): number =>
  Math.max(0, totals.lines - shown);

/** The totals as a reader shown `shown` lines is given them: the same figures, with the count of lines not shown. */
export function totalsForReader(totals: AllocationTotals, shown: number): ReaderAllocationTotals {
  return {
    lines: totals.lines,
    hiddenLines: hiddenLineCount(totals, shown),
    requested: totals.requested,
    received: totals.received,
    missingReceived: totals.missingReceived,
  };
}

/** What a failed tie-out says when `missing` lines have no received amount (the plain M22 refusal stands otherwise): null when none is. */
export function missingReceivedRefusalOf(missing: number): string | null {
  return missing === 0
    ? null
    : `received amounts are missing on ${missing} ${missing === 1 ? 'line' : 'lines'} (M22)`;
}

/** missingReceivedRefusalOf for the lines given: every line of the deal. */
export function missingReceivedRefusal(rows: readonly ReceivedLine[]): string | null {
  return missingReceivedRefusalOf(missingReceived(rows));
}

/**
 * The detail the confirmation answers in place of the machine's tie-out refusal when received
 * amounts are missing (M22), or null when the machine's own message stands: the command is not
 * confirm, the refusal is not a precondition, a required item is still open (the checklist
 * refusal comes first, as the machine orders them), or every line has a received amount. The
 * count is the deal's (the totals of every line), so the refusal reads the same whoever asks.
 */
export function confirmRefusal(input: {
  command: string;
  /** The code of the refusal the machine gave. */
  code: 'forbidden' | 'role' | 'precondition';
  itemsComplete: boolean;
  tiedOut: boolean;
  /** How many lines of the deal have no received amount (AllocationTotals.missingReceived). */
  missingReceived: number;
}): string | null {
  if (
    input.command !== 'confirm' ||
    input.code !== 'precondition' ||
    !input.itemsComplete ||
    input.tiedOut
  )
    return null;
  const missing = missingReceivedRefusalOf(input.missingReceived);
  return missing === null ? null : `closing: ${missing}`;
}

/* ---- The closing checklist and the closing gate (M8) ---- */

/** A checklist item as the gate reads it. */
export interface ChecklistItem {
  required: boolean;
  /** open, received or waived. */
  status: string;
}

/** The M8 gate: every required item received or waived. */
export const requiredItemsComplete = (items: readonly ChecklistItem[]): boolean =>
  items.every((i) => !i.required || i.status !== 'open');

/** How many items are still open, and how many of those are required. */
export function checklistCounts(items: readonly ChecklistItem[]): {
  itemsOpen: number;
  itemsRequiredOpen: number;
} {
  return {
    itemsOpen: items.filter((i) => i.status === 'open').length,
    itemsRequiredOpen: items.filter((i) => i.required && i.status === 'open').length,
  };
}

/** The closing gate as the opportunity shows it; `ok` is what Closing to Closed needs. */
export interface ClosingGate {
  checklistComplete: boolean;
  allocationTiedOut: boolean;
  /** Operations confirmed the closing record (docs/18 section 12). */
  confirmed: boolean;
  ok: boolean;
}

/**
 * The closing gate from the closing's state, its checklist and its tie-out; a deal with no
 * closing record yet has none of the three. Clear only when the checklist is complete, the
 * allocations tie out and operations confirmed.
 */
export function closingGate(
  closing: { state: string; items: readonly ChecklistItem[]; tiedOut: boolean } | null,
): ClosingGate {
  const checklistComplete = closing !== null && requiredItemsComplete(closing.items);
  const allocationTiedOut = closing?.tiedOut === true;
  const confirmed = closing?.state === 'OpsConfirmed';
  return {
    checklistComplete,
    allocationTiedOut,
    confirmed,
    ok: checklistComplete && allocationTiedOut && confirmed,
  };
}

/* ---- The stage history as the gates read it (docs/18 section 4) ---- */

/** One stage history row: where the deal moved from and to, and the instant it moved. */
export interface StageMove {
  fromStage: string | null;
  toStage: string;
  at: string;
}

const latest = (instants: readonly string[]): string | null =>
  instants.reduce<string | null>((max, at) => (max === null || at > max ? at : max), null);

/** The instant of the latest reopen from Passed; null when the deal was never reopened. */
export function latestReopen(history: readonly StageMove[]): string | null {
  return latest(history.filter((h) => h.fromStage === 'Passed').map((h) => h.at));
}

/** When each IC round began: the moves into IC, and the reopens from Passed. */
const roundStarts = (history: readonly StageMove[]): string[] =>
  history.filter((h) => h.toStage === 'IC' || h.fromStage === 'Passed').map((h) => h.at);

/**
 * The instant the current IC round began: the latest move into IC, or a later reopen from Passed
 * (no decision can follow that one until the deal is at IC again, since a decision is recorded
 * only at IC). Null when the deal never reached IC.
 */
export const icRoundStart = (history: readonly StageMove[]): string | null =>
  latest(roundStarts(history));

/* ---- The diligence gate (M7) ---- */

/** A diligence task as the gate reads it, with the instant of its last change (null when none is on record). */
export interface GateTask {
  /** open, done or waived. */
  status: string;
  requiredForIc: boolean;
  changedAt: string | null;
}

/** The diligence gate as the detail shows it; the machine reads `ok`. */
export interface DiligenceGate {
  /** Tasks required for IC that are still open. */
  requiredOpen: number;
  ok: boolean;
  /** Tasks required for IC that were done or waived before the deal was last reopened from Passed. */
  carriedOver: number;
}

/**
 * The gate to IC: how many tasks required for IC are still open. A task done or waived before a
 * pass stays done when the deal is reopened (the work was done); the gate counts those as carried
 * over, from the task's last change against the latest reopen in the stage history, so the people
 * taking the deal to IC again can see what predates the reopen.
 */
export function diligenceGate(
  tasks: readonly GateTask[],
  history: readonly StageMove[],
): DiligenceGate {
  const required = tasks.filter((t) => t.requiredForIc);
  const reopenedAt = latestReopen(history);
  const requiredOpen = required.filter((t) => t.status === 'open').length;
  return {
    requiredOpen,
    ok: requiredOpen === 0,
    carriedOver: required.filter(
      (t) =>
        t.status !== 'open' &&
        reopenedAt !== null &&
        t.changedAt !== null &&
        t.changedAt < reopenedAt,
    ).length,
  };
}

/* ---- The IC decision gate (M7) ---- */

/** An IC decision as the gate reads it, with the instant its record was written. */
export interface RoundDecision {
  id: string;
  /** The day the committee decided, as yyyy-mm-dd. */
  decisionDate: string;
  /** approved, declined or deferred. */
  decision: string;
  recordedAt: string;
  /** Whether it stands on the votes of a committee (docs/18 section 4.2). */
  onVotes: boolean;
}

const descending = (a: string, b: string): number => (a < b ? 1 : a > b ? -1 : 0);

/**
 * The decisions of a deal, the one that counts first: by round, and within one by the day that was
 * decided, then the instant it was recorded, then the id. The day an approver types may rightly be
 * the one the committee met, a day or two before the record moved. A round in which a committee
 * voted goes by the instant first: a deferral begins the votes again whatever day it names, so
 * what was recorded after it took its place.
 */
export function decisionsNewestFirst<T extends RoundDecision>(
  decisions: readonly T[],
  history: readonly StageMove[],
): T[] {
  const starts = roundStarts(history);
  const roundOf = (d: T): number => starts.filter((at) => at <= d.recordedAt).length;
  const voted = new Set(decisions.filter((d) => d.onVotes).map(roundOf));
  const byDay = (a: T, b: T): number => descending(a.decisionDate, b.decisionDate);
  const byRecord = (a: T, b: T): number => descending(a.recordedAt, b.recordedAt);
  return [...decisions].sort((a, b) => {
    const [first, then] = voted.has(roundOf(a)) ? [byRecord, byDay] : [byDay, byRecord];
    return roundOf(b) - roundOf(a) || first(a, b) || then(a, b) || descending(a.id, b.id);
  });
}

/**
 * The decision the gate reads: the first of that order, where it is of the current IC round. A
 * round starts when the deal enters IC; a deal that was passed and reopened walks to IC again, and
 * what the committee decided before the pass is history, not the gate: only a decision recorded
 * since the round began counts, and from a reopen until the next IC none does. Null when the round
 * has no decision.
 */
export function icGateDecision<T extends RoundDecision>(
  decisions: readonly T[],
  history: readonly StageMove[],
): T | null {
  const start = icRoundStart(history);
  const [last] = decisionsNewestFirst(decisions, history);
  return start === null || last === undefined || last.recordedAt < start ? null : last;
}

/* ---- What a deal becomes when it closes (docs/18 section 4) ---- */

/** What one vehicle received of a deal, over all of its lines. */
export interface VehicleShare {
  vehicle: { id: string; name: string };
  /** Above zero, as a decimal string to two places. */
  amount: string;
}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The vehicles a deal closes into, each with what it received: its own line and the lines of the
 * clients in it added up. A vehicle that received nothing takes no part. By name.
 */
export function vehicleShares(
  lines: readonly (ReceivedLine & { vehicle: VehicleShare['vehicle'] })[],
): VehicleShare[] {
  const sums = new Map<string, { vehicle: VehicleShare['vehicle']; amount: Decimal }>();
  for (const { vehicle, received } of lines) {
    if (received === null) continue;
    const sum = sums.get(vehicle.id) ?? { vehicle, amount: ZERO };
    sums.set(vehicle.id, { vehicle: sum.vehicle, amount: sum.amount.plus(received) });
  }
  return [...sums.values()]
    .filter(({ amount }) => amount.gt(ZERO))
    .map(({ vehicle, amount }) => ({ vehicle, amount: amount.toFixed(2) }))
    .sort((a, b) => byText(a.vehicle.name, b.vehicle.name) || byText(a.vehicle.id, b.vehicle.id));
}

/**
 * The vehicles of a closing by name: each that is on its deal, but for one that received nothing.
 * One whose share nobody has given yet is named, because it may still take part.
 */
export const vehiclesTakingPart = (
  lines: readonly (ReceivedLine & { vehicle: string })[],
): string[] =>
  [
    ...new Set(
      lines
        .filter(({ received }) => received === null || D(received).gt(ZERO))
        .map((line) => line.vehicle),
    ),
  ].sort(byText);

/**
 * The share whose position the deal and its closing name: the largest, the first by name where two
 * are equal. The others are reached through the lines, which carry each vehicle's own position.
 */
export const largestShare = (shares: readonly VehicleShare[]): VehicleShare | undefined =>
  [...shares].sort(
    (a, b) => D(b.amount).comparedTo(D(a.amount)) || byText(a.vehicle.name, b.vehicle.name),
  )[0];

/** Whether the commitments a deal into a fund becomes can be written, and why not. */
export interface FundCommitmentGate {
  ok: boolean;
  reason: string | null;
}

/** The stages from which a deal into a fund has to be able to become its commitments. */
const FUND_GATE_STAGES: readonly string[] = ['Approved', 'Closing'];

/**
 * The gate of a deal into a fund, from Approved until it closes; null for every other deal and at
 * every other stage. It stops the opening of the closing and, as the last guard, the close itself.
 * One vehicle has one commitment to a fund: more money for the same fund raises the amount of the
 * commitment on record, which is a change of that record and not a new one.
 */
export function fundCommitmentGate(deal: {
  dealType: string;
  stage: string;
  sponsorFundId: string | null;
  /** The names of the vehicles on the deal that already have a commitment of their own to the fund. */
  committed: readonly string[];
}): FundCommitmentGate | null {
  if (deal.dealType !== FUND_COMMITMENT_DEAL_TYPE || !FUND_GATE_STAGES.includes(deal.stage))
    return null;
  if (deal.sponsorFundId === null)
    return { ok: false, reason: 'Name the fund this commitment is to.' };
  if (deal.committed.length === 0) return { ok: true, reason: null };
  const names = joinWords(deal.committed);
  return {
    ok: false,
    reason:
      deal.committed.length === 1
        ? `${names} already has a commitment to this fund. Raise the amount of that commitment instead, and leave the vehicle out of this deal.`
        : `${names} already have a commitment to this fund. Raise the amounts of those commitments instead, and leave the vehicles out of this deal.`,
  };
}
