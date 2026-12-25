import { isoDate, mayUse, routeRoles } from '@pb/contracts';
import type {
  AllocationRow,
  AllocationsPutBody,
  AllocationTieOut,
  ClosingDetail,
  ClosingItem,
  ClosingSummary,
  DealStage,
  DiligenceTask,
  FitMeasureKey,
  IcDecision,
  LegalTerm,
  ListAddress,
  OpportunityBoardRow,
  OpportunityGates,
  OpportunityRow,
  Person,
  Taxonomy,
} from '@pb/contracts';
import {
  ALLOCATIONS_FIXED_REFUSAL,
  allocationTotals,
  CLOSING_CONFIRMED_REFUSAL,
  CLOSING_NOT_CONFIRMED_REFUSAL,
  compareDue,
  dealStageMachine,
  missingReceived,
  missingReceivedRefusal,
  POSITION_EXISTS_REFUSAL,
  tieOut,
  waitsForConflict,
} from '@pb/workflows';
import type { DecisionSearch } from '@pb/workflows';
import definitions from '../../../../../config/definitions.json';
import type { StepStatus } from '../../components/StepStrip.js';
import type { Tone } from '../../components/ui.js';
import { formatDate, formatMoneyM, labelOf, MISSING, plural } from '../../lib/format.js';
import { WHO_READS_EVERY_CLIENT } from '../../lib/roles.js';
import { humanizeState } from '../../lib/states.js';
import { eachInItsOwn } from '../../lib/table-file.js';
import type { FileColumn } from '../../lib/table-file.js';
import { isFairValue } from '../valuations/board.js';
import { withoutReferences } from '../../lib/references.js';
import { dueWords } from './deal-words.js';

/*
 * Pure helpers for the pipeline pages (docs/04 M5, M8, M22; docs/18 sections 4 and 12). No
 * components here: the pages render what these decide, and the tests beside this file prove the
 * decisions without a DOM.
 */

/** The nine stages in the order of docs/18 section 4, Passed last; the board shows one column each. */
export const STAGES: readonly DealStage[] = dealStageMachine.states;

/** The stages a live deal moves through in order (every stage but Passed): the progress strip. */
export const LIVE_STAGES: readonly DealStage[] = STAGES.filter((s) => s !== 'Passed');

export function isDealStage(value: string): value is DealStage {
  return (STAGES as readonly string[]).includes(value);
}

/**
 * Days an opportunity may sit in a stage before it reads as aging (config/definitions.json
 * pipeline.stageAgingDays). Closed and Passed carry no entry: a settled deal never ages.
 */
export const STAGE_AGING_DAYS: Readonly<Partial<Record<DealStage, number>>> =
  definitions.pipeline.stageAgingDays;

export function isAging(stage: DealStage, daysInStage: number): boolean {
  const limit = STAGE_AGING_DAYS[stage];
  return limit !== undefined && daysInStage > limit;
}

/** Aging reads as watch (someone's attention); within the guide it needs nobody. */
export function agingTone(stage: DealStage, daysInStage: number): Tone {
  return isAging(stage, daysInStage) ? 'watch' : 'neutral';
}

export function daysInStageLabel(daysInStage: number): string {
  return `${plural(daysInStage, 'day')} in stage`;
}

/** "40 days", and "40+ days" for a deal brought in at its stage: it had been there for a time nobody gave. */
export function daysWords(row: Pick<OpportunityRow, 'daysInStage' | 'broughtIn'>): string {
  return row.broughtIn ? `${row.daysInStage}+ days` : plural(row.daysInStage, 'day');
}

/** Why its days may be more than those counted; null for a deal that came to its stage here. */
export function broughtInHint(
  row: Pick<OpportunityRow, 'stage' | 'stageEnteredOn' | 'broughtIn'>,
): string | null {
  return row.broughtIn
    ? `Already at ${humanizeState(row.stage)} when it was recorded here on ${formatDate(row.stageEnteredOn)}`
    : null;
}

/** Why a card reads as aging, for its title; null while it sits within the guide. */
export function agingHint(stage: DealStage, daysInStage: number): string | null {
  const limit = STAGE_AGING_DAYS[stage];
  if (limit === undefined || daysInStage <= limit) return null;
  return `Over the ${limit}-day guide for ${stage}`;
}

/**
 * Each fit measure at its floor, in the words a card can carry (decision 0033), named as the fit
 * chart names its axes. The floors are config (dealFit.flagAtOrBelow), so the words say only what
 * holds at any floor: never what a floor of 0 would mean ("no room left"), which a raised floor
 * would make false.
 */
const FIT_FLAG_WORDS: Record<FitMeasureKey, string> = {
  sponsor_relationship: 'sponsor tier at its floor',
  track_record: 'track record at its floor',
  fund_relationship: 'fund commitment at its floor',
  sector_room: 'sector room at its floor',
  sponsor_room: 'sponsor room at its floor',
  geography_room: 'geography room at its floor',
  size_fit: 'deal size at its floor',
};

/** What the flag is, once, under the board: a draft, like the scores it reads. */
export const FIT_FLAG_NOTE =
  'Draft fit flag: a deal in flight is flagged when one of its portfolio fit scores sits at its floor. A score with a missing input raises nothing; open the deal for the figures behind it.';

/**
 * The fund-fit flag of a card in words: the measures the API answered as at or below their floor
 * (config/definitions.json dealFit.flagAtOrBelow), said to be a draft on the card itself. Null
 * when none is, or when none was worked out; nothing is scored or compared here.
 */
export function fitFlagText(flags: readonly FitMeasureKey[] | null): string | null {
  if (flags === null || flags.length === 0) return null;
  return `Draft fit flag: ${flags.map((key) => FIT_FLAG_WORDS[key]).join('; ')}`;
}

/** The deals of a deal lead and of a deal type; one that is not set leaves every deal in. */
export function filterOpportunities<R extends OpportunityRow>(
  rows: readonly R[],
  { lead, dealType }: ListAddress<'deals'>,
): R[] {
  return rows.filter(
    (r) =>
      (lead === undefined || r.owner?.id === lead) &&
      (dealType === undefined || r.dealType === dealType),
  );
}

/** Every search of the decisions, each set to nothing: what "Clear search" writes. */
export const NO_DECISION_SEARCH: Record<keyof ListAddress<'decisions'>, string> = {
  q: '',
  sponsor: '',
  decision: '',
  reason: '',
  from: '',
  to: '',
};

/** The search of the decisions as the route takes it; the address holds only what can be asked. */
export const decisionSearch = ({
  sponsor,
  reason,
  ...asked
}: ListAddress<'decisions'>): DecisionSearch => ({
  ...asked,
  sponsorId: sponsor,
  passReasonCode: reason,
});

/** The sponsor and the fund of a deal, in one line. */
export const sponsorText = (row: OpportunityRow): string =>
  row.sponsorFund === null ? row.sponsor.name : `${row.sponsor.name}, ${row.sponsorFund.name}`;

/** A deal that was over before it came here, and whose day nobody gave: no days count from it. */
export const isUndated = (row: Pick<OpportunityRow, 'outcome' | 'decidedOn'>): boolean =>
  row.outcome !== null && row.decidedOn === null;

/** The board and the closed deals as one table, stage by stage as they are drawn. */
export const BOARD_FILE = eachInItsOwn<OpportunityBoardRow>(
  [
    ['Deal', 'text', (r) => r.name],
    ['Company', 'text', (r) => r.companyName],
    ['Sponsor', 'text', (r) => r.sponsor.name],
    ['Fund', 'text', (r) => r.sponsorFund?.name],
    ['Deal type', 'text', (r) => labelOf(r.dealType)],
    ['Stage', 'text', (r) => humanizeState(r.stage)],
    ['Due first', 'text', (r) => (r.due === null ? null : dueWords(r.due).text)],
    ['Due on', 'day', (r) => r.due?.on],
    ['Next step', 'text', (r) => r.nextStep],
    ['Target', 'money', (r) => r.targetCommitment],
    ['Deal lead', 'text', (r) => r.owner?.name ?? 'No deal lead'],
    ['Days in stage', 'count', (r) => (isUndated(r) ? null : r.daysInStage)],
    // Of such a deal the days are at least those counted.
    ['Already at this stage when recorded', 'text', (r) => (r.broughtIn ? 'Yes' : null)],
    ['Draft fit flag', 'text', (r) => fitFlagText(r.fitFlags)],
  ],
  (r) => r.currency,
);

/**
 * Rows per stage column, every stage present: what is due first stands first, then the longest in
 * its stage, and what is set aside for now stands last (docs/18 section 4).
 */
export function groupByStage<R extends OpportunityRow>(rows: readonly R[]): Map<DealStage, R[]> {
  const columns = new Map<DealStage, R[]>(STAGES.map((s) => [s, []]));
  for (const r of rows) columns.get(r.stage)?.push(r);
  for (const list of columns.values()) list.sort(compareDue);
  return columns;
}

/** The deal leads named on the rows, once each, by name. */
export function ownerOptions(rows: readonly OpportunityRow[]): Person[] {
  const byId = new Map<string, Person>();
  for (const r of rows) if (r.owner !== null) byId.set(r.owner.id, r.owner);
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Distinct deal type codes on the rows, ordered by their label. */
export function dealTypeOptions(rows: readonly OpportunityRow[]): string[] {
  return [...new Set(rows.map((r) => r.dealType))].sort((a, b) =>
    labelOf(a).localeCompare(labelOf(b)),
  );
}

export type { StepStatus };

/**
 * The progress strip over the live stages: every stage before the current one is done, the rest
 * are still to come. A Passed deal sits on none of them (its header says Passed and why).
 */
export function stageSteps(stage: DealStage): { stage: DealStage; status: StepStatus }[] {
  const at = LIVE_STAGES.indexOf(stage);
  return LIVE_STAGES.map((s, i) => ({
    stage: s,
    status: at < 0 || i > at ? 'upcoming' : i === at ? 'current' : 'done',
  }));
}

/** The stage `advance` moves to from this one; null from Closed and Passed. */
export function nextStage(stage: DealStage): DealStage | null {
  const t = dealStageMachine.transitions.find((x) => x.from === stage && x.command === 'advance');
  return t === undefined ? null : t.to;
}

export interface GateLine {
  key: 'diligence' | 'conflict' | 'ic' | 'checklist' | 'tieOut' | 'confirmed' | 'fund';
  ok: boolean;
  /** Said where the deal went past it as it is, so that no step waits for it any more. */
  isBehind?: true;
  text: string;
}

/**
 * How many tasks required for IC were done or waived before the deal was last reopened from
 * Passed, in words; null when none was (a deal that was never reopened). The work stands, and the
 * people taking the deal to IC again should see that it predates the reopen.
 */
export function carriedOverNote(carriedOver: number): string | null {
  if (carriedOver <= 0) return null;
  return `${carriedOver} ${carriedOver === 1 ? 'was' : 'were'} done or waived before the deal was reopened`;
}

/**
 * Whether the deal may go on by the look for a conflict, in one sentence. It is the same for every
 * reader, and never says that a restricted name was found (docs/18 section 4.1).
 */
function conflictText({ ok, result }: OpportunityGates['conflict'], isPast: boolean): string {
  const next = isPast ? 'the next step' : 'the advance to IC';
  if (result === 'not_cleared')
    return `A conflict was found and is not cleared${ok ? '' : `; ${next} waits until it is`}.`;
  if (!ok)
    return `Nobody has said yet whether there is a conflict; ${next} waits for an approver other than the deal lead to say so.`;
  if (result === null) return 'No look for a conflict is on record, and none is asked for.';
  return result === 'none'
    ? 'Somebody other than the deal lead found no conflict.'
    : 'A conflict was found and is cleared with conditions.';
}

/** What is left of the tasks required for IC: what the next step waits for, or went without. */
function tasksText(
  { ok, requiredOpen, carriedOver }: OpportunityGates['diligence'],
  isPast: boolean,
): string {
  const carried = carriedOverNote(carriedOver);
  if (ok)
    return `Every diligence task required for IC is done or waived${carried === null ? '' : `; ${carried}`}.`;
  const isOne = requiredOpen === 1;
  const open = `${plural(requiredOpen, 'diligence task')} required for IC ${isOne ? 'is' : 'are'} still open`;
  const then = isPast
    ? `: the deal went to IC without ${isOne ? 'it' : 'them'}.`
    : '; the advance to IC waits for them (an approver may override with a reason).';
  return `${open}${then}${carried === null ? '' : ` ${carried}.`}`;
}

/**
 * The gates of docs/18 sections 4 and 12 as sentences, each saying whether it is clear and what
 * clears it. Nothing is said of a conflict where the deal went to the committee before anybody was
 * asked, and one that went there with its tasks open waits for them no more.
 */
export function gateLines(
  gates: OpportunityGates,
  hasClosing: boolean,
  stage: DealStage,
): GateLine[] {
  const fund = gates.fundCommitment;
  const { conflict, diligence } = gates;
  const isPast = STAGES.indexOf(stage) > STAGES.indexOf('Diligence');
  return [
    {
      key: 'diligence',
      ok: diligence.ok,
      ...(isPast && !diligence.ok ? { isBehind: true as const } : {}),
      text: tasksText(diligence, isPast),
    },
    ...(conflict.result === null && conflict.ok && isPast
      ? []
      : [
          {
            key: 'conflict' as const,
            ok: conflict.ok,
            text: conflictText(conflict, isPast),
          },
        ]),
    {
      key: 'ic',
      ok: gates.icDecision.ok,
      // A decision from before a pass is history: only one recorded since the deal last entered IC counts.
      text: gates.icDecision.ok
        ? 'An IC decision is recorded.'
        : 'No approved IC decision is recorded since the deal last entered IC; the advance from IC waits for one.',
    },
    {
      key: 'checklist',
      ok: gates.closing.checklistComplete,
      text: !hasClosing
        ? 'No closing record yet: it opens when the deal advances from Approved with a close date and a commitment.'
        : gates.closing.checklistComplete
          ? 'Every required closing item is received or waived.'
          : 'A required closing item is still open.',
    },
    {
      key: 'tieOut',
      ok: gates.closing.allocationTiedOut,
      text: !hasClosing
        ? 'The allocation tie-out starts once the closing record exists.'
        : gates.closing.allocationTiedOut
          ? 'The received amounts tie to the closing commitment.'
          : 'The received amounts do not tie to the closing commitment.',
    },
    {
      key: 'confirmed',
      ok: gates.closing.confirmed,
      text: !hasClosing
        ? 'Operations confirm the closing once the closing record exists.'
        : gates.closing.confirmed
          ? 'Operations confirmed the closing.'
          : 'Operations have not confirmed the closing; the advance to Closed waits for the confirmation.',
    },
    ...(fund === null
      ? []
      : [
          {
            key: 'fund' as const,
            ok: fund.ok,
            text: fund.reason ?? 'Each vehicle on the deal can take on its commitment to the fund.',
          },
        ]),
  ];
}

/** What the step from this stage asks of its own that is still missing; null when nothing is. */
function missingFor(
  stage: DealStage,
  gates: OpportunityGates,
  roles: readonly string[],
): string | null {
  switch (stage) {
    case 'Diligence':
      return gates.diligence.ok || roles.includes('approver')
        ? null
        : `${plural(gates.diligence.requiredOpen, 'diligence task')} required for IC still open; an approver may override with a reason`;
    case 'IC':
      return gates.icDecision.ok ? null : 'An IC decision record is required';
    case 'Closing': {
      const reasons: string[] = [];
      if (!gates.closing.checklistComplete) reasons.push('the closing checklist is incomplete');
      if (!gates.closing.allocationTiedOut)
        reasons.push('allocations do not tie to the closing commitment');
      // The API refuses Closing to Closed until operations confirmed, in these words.
      if (!gates.closing.confirmed) reasons.push(CLOSING_NOT_CONFIRMED_REFUSAL);
      return reasons.length === 0 ? null : capitalize(reasons.join('; '));
    }
    case 'Sourced':
    case 'Screening':
    case 'Prescreen':
    case 'Approved':
    case 'Closed':
    case 'Passed':
      return null;
  }
}

/**
 * The rule that blocks an advance from this stage for these roles, or null when the gates are
 * clear (docs/18 section 4). The API and the machine decide for real; this names the rule on the
 * disabled button before anyone tries.
 */
export function advanceBlocker(
  stage: DealStage,
  gates: OpportunityGates,
  roles: readonly string[],
): string | null {
  // Null at every stage where it does not stand: it holds Approved and Closing alone.
  if (gates.fundCommitment?.ok === false) return gates.fundCommitment.reason;
  // No role goes past a conflict with a reason: an approver can say in a minute what it needs.
  const conflict =
    !waitsForConflict(stage) || gates.conflict.ok
      ? null
      : gates.conflict.result === 'not_cleared'
        ? 'A conflict was found and is not cleared'
        : 'Somebody other than the deal lead says first whether there is a conflict';
  const reasons = [missingFor(stage, gates, roles), conflict].filter((reason) => reason !== null);
  return reasons.length === 0 ? null : reasons.join('. ');
}

/**
 * A rule of the shared control functions as the page words it: a capital first, and without the
 * reference to the control or module the rule cites for the audit trail (lib/references.ts).
 */
function capitalize(text: string): string {
  const plain = withoutReferences(text);
  return plain.charAt(0).toUpperCase() + plain.slice(1);
}

/** "Short by $0.5M" inside a sentence: only the first letter changes, the unit keeps its case. */
export function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

/* Status tones (docs/06: one meaning per colour, the badge always carries the word). */

/** A task required for IC that is still open waits on someone; done is settled; waived or optional open needs nobody. */
export function taskStatusTone(task: Pick<DiligenceTask, 'status' | 'requiredForIc'>): Tone {
  if (task.status === 'done') return 'good';
  return task.status === 'open' && task.requiredForIc ? 'watch' : 'neutral';
}

/** A required checklist item still open blocks the confirmation; received is settled; waived or optional open needs nobody. */
export function itemStatusTone(item: Pick<ClosingItem, 'status' | 'required'>): Tone {
  if (item.status === 'received') return 'good';
  return item.status === 'open' && item.required ? 'watch' : 'neutral';
}

const DECISION_TONES: Readonly<Record<IcDecision['decision'], Tone>> = {
  approved: 'good',
  declined: 'bad',
  deferred: 'watch',
};

export function decisionTone(decision: IcDecision['decision']): Tone {
  return DECISION_TONES[decision];
}

/** A draft term waits for someone to confirm it against its source; confirmed is settled. */
export function termStatusTone(status: LegalTerm['status']): Tone {
  return status === 'confirmed' ? 'good' : 'watch';
}

/** "Tied out", "Short by $0.5M" or "Over by $0.5M" against the closing commitment (M22). */
export function tieOutLabel(t: AllocationTieOut): string {
  if (t.tiedOut) return 'Tied out';
  const short = t.difference.startsWith('-');
  const size = formatMoneyM(short ? t.difference.slice(1) : t.difference);
  return short ? `Short by ${size}` : `Over by ${size}`;
}

export function tieOutTone(t: AllocationTieOut): Tone {
  return t.tiedOut ? 'good' : 'bad';
}

/** One row of the allocations editor as typed: ids from the pickers, amounts as text. */
export interface AllocationLine {
  vehicleId: string;
  clientId: string;
  requested: string;
  received: string;
}

/**
 * The lines of one vehicle as the pages show them (review finding D1-06): the vehicle's totals
 * lead, its own line (no client) comes next and its client lines sit under it, by client name.
 */
export interface VehicleGroup {
  vehicle: AllocationRow['vehicle'];
  /**
   * The vehicle's totals over its lines, to two places; `received` is null while no line has a
   * received amount. Both are null when lines of the deal are not shown to the reader: a total of
   * the lines shown would leave the others out, so none is stated (rule 10).
   */
  requested: string | null;
  received: string | null;
  /** The vehicle's own line (no client), when the reader is shown one. */
  vehicleLine: AllocationRow | null;
  clientLines: AllocationRow[];
}

/** The lines the reader is shown, grouped by vehicle name; `hiddenLines` is how many lines of the deal are not shown. */
export function groupByVehicle(
  rows: readonly AllocationRow[],
  hiddenLines: number,
): VehicleGroup[] {
  const byVehicle = new Map<string, AllocationRow[]>();
  for (const r of rows) byVehicle.set(r.vehicle.id, [...(byVehicle.get(r.vehicle.id) ?? []), r]);
  return [...byVehicle.values()]
    .map((lines): VehicleGroup => {
      const totals = allocationTotals(lines);
      const complete = hiddenLines === 0;
      return {
        vehicle: lines[0]?.vehicle ?? { id: '', name: '' },
        requested: complete ? totals.requested : null,
        received: complete && totals.missingReceived < totals.lines ? totals.received : null,
        vehicleLine: lines.find((l) => l.client === null) ?? null,
        clientLines: lines
          .filter((l) => l.client !== null)
          .sort(
            (a, b) =>
              (a.client?.name ?? '').localeCompare(b.client?.name ?? '') ||
              a.id.localeCompare(b.id),
          ),
      };
    })
    .sort(
      (a, b) =>
        a.vehicle.name.localeCompare(b.vehicle.name) || a.vehicle.id.localeCompare(b.vehicle.id),
    );
}

/** The lines in the order the pages show them: by vehicle, the vehicle's own line first, then its client lines. */
export function orderedByVehicle(rows: readonly AllocationRow[]): AllocationRow[] {
  return groupByVehicle(rows, 0).flatMap((g) => [
    ...(g.vehicleLine === null ? [] : [g.vehicleLine]),
    ...g.clientLines,
  ]);
}

/** The label of the disclosure that holds a vehicle's client lines: "Client breakdown (3 lines)". */
export function breakdownLabel(clientLines: number): string {
  return `Client breakdown (${plural(clientLines, 'line')})`;
}

/**
 * What a reader who is shown fewer lines than the deal has is told, or null when every line is
 * shown: how many are not, and who reads client-level lines (docs/05 SEC-5.2; the roles come from
 * the one list every page shares, WHO_READS_EVERY_CLIENT). A quiet line beside the client
 * breakdown, never a warning: the totals above it are the deal's either way.
 */
export function hiddenLinesNote(hiddenLines: number): string | null {
  if (hiddenLines <= 0) return null;
  return `${plural(hiddenLines, 'client line')} ${hiddenLines === 1 ? 'is' : 'are'} not shown. Client-level lines are for ${WHO_READS_EVERY_CLIENT}, and for readers entitled to the client.`;
}

/** The editor's lines from the rows, in the order the pages show them (orderedByVehicle). */
export function linesOf(rows: readonly AllocationRow[]): AllocationLine[] {
  return orderedByVehicle(rows).map((r) => ({
    vehicleId: r.vehicle.id,
    clientId: r.client?.id ?? '',
    requested: r.requested,
    received: r.received ?? '',
  }));
}

/** An amount as the form takes it: digits with an optional decimal point, never negative. */
export function isAmount(text: string): boolean {
  return isFairValue(text.trim());
}

/** An amount above zero (a commitment, a target): the contract's positiveDecimal. */
export function isPositiveAmount(text: string): boolean {
  return isAmount(text) && /[1-9]/.test(text);
}

/** A line the API would accept: a vehicle, a requested amount and, when typed, a received one. */
export function isCompleteLine(line: AllocationLine): boolean {
  return (
    line.vehicleId !== '' &&
    isAmount(line.requested) &&
    (line.received.trim() === '' || isAmount(line.received))
  );
}

/** The typed lines as the tie-out reads them: the received amount of each, null while none is typed. */
const receivedOf = (lines: readonly AllocationLine[]): { received: string | null }[] =>
  lines.map((l) => ({ received: l.received.trim() === '' ? null : l.received.trim() }));

/**
 * The allocated total as the API ties it out: the sum of the received amounts alone, to two
 * places (a requested amount never stands in for a received one, M22); null while a line is
 * incomplete, so the editor shows the placeholder, never a guess.
 */
export function allocatedTotal(lines: readonly AllocationLine[]): string | null {
  if (!lines.every(isCompleteLine)) return null;
  return tieOut('0', receivedOf(lines)).allocated;
}

/** How many typed lines have no received amount yet: each keeps the tie-out from closing (M22). */
export function missingReceivedLines(lines: readonly AllocationLine[]): number {
  return missingReceived(receivedOf(lines));
}

/**
 * Why the allocation lines take no change, or null while they do: fixed for good once the deal is
 * Closed, and held as confirmed while operations' confirmation of the closing stands (the API's
 * two refusals, in the same words). A confirmed closing of a deal that was passed and reopened
 * keeps its lines until the deal reaches Closing again or operations reopen the closing.
 */
export function allocationsLock(
  stage: DealStage,
  closing: Pick<ClosingSummary, 'state'> | null,
): string | null {
  if (stage === 'Closed') return capitalize(ALLOCATIONS_FIXED_REFUSAL);
  return closing?.state === 'OpsConfirmed' ? capitalize(CLOSING_CONFIRMED_REFUSAL) : null;
}

/**
 * Why a closing takes no change (docs/18 section 12), each null while it does. `items` is for
 * the checklist: what operations confirmed stays as confirmed until the closing is back to Open.
 * `move` is for the close date change and the reopen: once the deal converted, the close date is
 * the position's entry date, and a correction is a deal change request (M11).
 */
export function closingLock(closing: Pick<ClosingDetail, 'state' | 'investmentId'>): {
  items: string | null;
  move: string | null;
} {
  const move = closing.investmentId === null ? null : capitalize(POSITION_EXISTS_REFUSAL);
  const items =
    closing.state === 'OpsConfirmed' ? (move ?? capitalize(CLOSING_CONFIRMED_REFUSAL)) : null;
  return { items, move };
}

/** The PUT body for the typed lines; every line must be complete (isCompleteLine) first. */
export function allocationsBody(lines: readonly AllocationLine[]): AllocationsPutBody {
  return {
    allocations: lines.map((l) => ({
      vehicleId: l.vehicleId,
      ...(l.clientId === '' ? {} : { clientId: l.clientId }),
      requested: l.requested.trim(),
      ...(l.received.trim() === '' ? {} : { received: l.received.trim() }),
    })),
  };
}

/**
 * What stops the operations confirmation, in words (docs/18 section 12); empty when nothing does.
 * A failed tie-out names the lines with no received amount when there are any, as the API's
 * refusal does (a requested amount never stands in, M22), and the size of the gap otherwise. A
 * reader who is not shown every line cannot count them, so for that reader the blocker speaks of
 * the tie-out alone, which is the deal's (operations, who confirm, are shown every line).
 */
export function closingBlockers(
  closing: Pick<ClosingSummary, 'itemsRequiredOpen' | 'allocationTieOut'> & {
    allocations: readonly Pick<AllocationRow, 'received'>[];
  },
): string[] {
  const out: string[] = [];
  if (closing.itemsRequiredOpen > 0)
    out.push(
      `${plural(closing.itemsRequiredOpen, 'required closing item')} still open: a required closing document is missing`,
    );
  if (!closing.allocationTieOut.tiedOut) {
    const missing =
      closing.allocationTieOut.hiddenLines > 0 ? null : missingReceivedRefusal(closing.allocations);
    out.push(
      missing === null
        ? `Allocations do not tie to the closing commitment, ${lowerFirst(tieOutLabel(closing.allocationTieOut))}`
        : capitalize(missing),
    );
  }
  return out;
}

/** The IC conditions as typed, one per line; blank lines dropped. */
export function conditionsFromText(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

/** A legal term's fields as one line: "rate: 2%; basis: committed capital". */
export function termValueText(value: Readonly<Record<string, string | number | boolean>>): string {
  const parts = Object.entries(value).map(([k, v]) => `${k}: ${String(v)}`);
  return parts.length === 0 ? MISSING : parts.join('; ');
}

/** The term's fields as typed in the add form: a name and a value per row, both plain text. */
export interface TermField {
  name: string;
  value: string;
}

/** The value object of a term from its typed rows; rows with no name are dropped. */
export function termValueOf(fields: readonly TermField[]): Record<string, string> {
  const value: Record<string, string> = {};
  for (const f of fields) {
    const name = f.name.trim();
    if (name !== '') value[name] = f.value.trim();
  }
  return value;
}

export function personName(p: Person | null): string {
  return p === null ? MISSING : p.name;
}

/** A date as the form takes it (an input of type date gives yyyy-mm-dd). */
export function isIsoDate(text: string): boolean {
  return isoDate.safeParse(text).success;
}

/** The active terms of a taxonomy domain in their sort order, for a picker. */
export function termsOf(
  taxonomy: Taxonomy | undefined,
  domain: string,
): { code: string; label: string; plainWords?: string | undefined }[] {
  const found = taxonomy?.domains.find((d) => d.domain === domain);
  if (found === undefined) return [];
  return found.terms
    .filter((t) => t.active)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map(({ code, label, plainWords }) => ({ code, label, plainWords }));
}

export { mayUse, routeRoles };

/** The write routes the pipeline pages gate their forms on. */
export const PIPELINE_ROLES = {
  createOpportunity: routeRoles('POST', '/opportunities'),
  createTask: routeRoles('POST', '/opportunities/{id}/diligence-tasks'),
  taskCommand: routeRoles('POST', '/opportunities/{id}/diligence-tasks/{taskId}/commands'),
  icDecision: routeRoles('POST', '/opportunities/{id}/ic-decisions'),
  allocations: routeRoles('PUT', '/opportunities/{id}/allocations'),
  closingItem: routeRoles('POST', '/closings/{id}/items/{itemCode}/commands'),
  closingCommand: routeRoles('POST', '/closings/{id}/commands'),
  legalTerm: routeRoles('POST', '/closings/{id}/legal-terms'),
  legalTermCommand: routeRoles('POST', '/closings/{id}/legal-terms/{termId}/commands'),
} as const;
