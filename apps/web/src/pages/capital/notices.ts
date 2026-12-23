import type {
  CapitalNoticeCommand,
  CapitalNoticeRow,
  CapitalNoticeState,
  FundCommitmentRow,
} from '@pb/contracts';
import { capitalNoticeMachine } from '@pb/workflows';
import definitions from '../../../../../config/definitions.json';
import { privateMode } from '../../app/env.js';
import type { BarDatum } from '../../components/charts/index.js';
import type { Tone } from '../../components/ui.js';
import { unconverted } from '../../lib/currency-words.js';
import { formatMoneyM, formatMoneyMIn, labelOf, plural } from '../../lib/format.js';
import { isSettled, noticeState } from '../../lib/notices.js';

/**
 * Reminder days before a due date (config/definitions.json capitalActivity). The list endpoint
 * reports its own window; a single notice does not, so its page reads the configured list.
 */
export const ALERT_DAYS_BEFORE_DUE: readonly number[] =
  definitions.capitalActivity.alertDaysBeforeDue;

/** The seven states in the order of docs/18 section 3. */
export const NOTICE_STATES: readonly CapitalNoticeState[] = capitalNoticeMachine.states;

/** The states a filter offers: one for each word this build has for them. */
export function statesShown(): CapitalNoticeState[] {
  const words = NOTICE_STATES.map((state) => noticeState(state).word);
  return NOTICE_STATES.filter((_state, at) => words.indexOf(words[at] ?? '') === at);
}

/** A command the notice's page offers as a step. What says whether it was paid is no step of a ticket's. */
export type NoticeStepCommand = Exclude<CapitalNoticeCommand, 'settle' | 'reopen'>;

/** Of those the private portal has one: it keeps no instructions, drafts no ticket and funds nothing. */
export const isStepHere = (command: CapitalNoticeCommand): command is NoticeStepCommand =>
  privateMode ? command === 'review' : command !== 'settle' && command !== 'reopen';

/** Who the notice is about: the company for a deal notice, the sponsor fund for a commitment notice. */
export function noticeSubject(
  n: Pick<CapitalNoticeRow, 'companyName' | 'sponsorFundName' | 'vehicleName'>,
): string {
  return n.companyName ?? n.sponsorFundName ?? n.vehicleName;
}

/** $M for dollars; another currency keeps its code in place of the dollar sign ("EUR 2.5M"). */
export function noticeAmount(amount: string | null, currency: string): string {
  return formatMoneyMIn(amount, currency);
}

export interface NoticeCounts {
  overdue: number;
  dueSoon: number;
  inFlight: number;
  reconciled: number;
}

/** Tile counts (counts of notices, never money): due-date alerts apply until the money moves. */
export function noticeCounts(
  items: readonly CapitalNoticeRow[],
  alertDaysBeforeDue: number,
): NoticeCounts {
  const counts: NoticeCounts = { overdue: 0, dueSoon: 0, inFlight: 0, reconciled: 0 };
  for (const n of items) {
    if (n.state === 'Reconciled') counts.reconciled += 1;
    else counts.inFlight += 1;
    if (isSettled(n.state)) continue;
    if (n.daysToDue < 0) counts.overdue += 1;
    else if (n.daysToDue <= alertDaysBeforeDue) counts.dueSoon += 1;
  }
  return counts;
}

export interface NoticeFilters {
  state: CapitalNoticeState | '';
  noticeType: string;
  vehicle: string;
  includeReconciled: boolean;
}

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The register under its filters, latest due date first; `vehicle` is the id of one. */
export function filterNotices(
  items: readonly CapitalNoticeRow[],
  f: NoticeFilters,
): CapitalNoticeRow[] {
  return items
    .filter(
      (n) =>
        (f.state === '' || noticeState(n.state).word === noticeState(f.state).word) &&
        (f.noticeType === '' || n.noticeType === f.noticeType) &&
        (f.vehicle === '' || n.vehicleId === f.vehicle) &&
        (f.includeReconciled || n.state !== 'Reconciled'),
    )
    .sort(
      (a, b) =>
        compareText(b.dueDate, a.dueDate) ||
        compareText(b.issueDate, a.issueDate) ||
        compareText(a.id, b.id),
    );
}

/** In flight or due soon: the most urgent due date first. */
export function byDueDate(items: readonly CapitalNoticeRow[]): CapitalNoticeRow[] {
  return [...items].sort((a, b) => compareText(a.dueDate, b.dueDate) || compareText(a.id, b.id));
}

/** Distinct notice type codes, ordered by their label. */
export function noticeTypes(items: readonly Pick<CapitalNoticeRow, 'noticeType'>[]): string[] {
  return [...new Set(items.map((n) => n.noticeType))].sort((a, b) =>
    labelOf(a).localeCompare(labelOf(b)),
  );
}

/** The vehicles the notices are of, each once, by name. */
export function noticeVehicles(
  items: readonly Pick<CapitalNoticeRow, 'vehicleId' | 'vehicleName'>[],
): { id: string; name: string }[] {
  return [...new Map(items.map((n) => [n.vehicleId, n.vehicleName]))]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Cash flow status codes ("record_status.approved"): approved or promoted is good, rejected bad, anything else waits. */
export function cashFlowTone(status: string): Tone {
  const tail = status.slice(status.indexOf('.') + 1);
  if (tail === 'approved' || tail === 'promoted') return 'good';
  if (tail === 'rejected') return 'bad';
  return 'watch';
}

/* ---- Commitments and unfunded ---- */

export function isOverCalled(row: Pick<FundCommitmentRow, 'unfunded'>): boolean {
  return row.unfunded !== null && Number(row.unfunded) < 0;
}

export interface UnfundedChart {
  bars: BarDatum[];
  /** Commitments left out because no cash flow is recorded, so unfunded is not known. */
  omitted: number;
  /** Commitments left out because payments are missing from the record. */
  missing: number;
  /** Commitments left out because they are kept in another currency, with no exchange rate for it. */
  unrated: number;
  /** Labels of the bars that read below zero: called beyond the commitment. */
  overCalled: string[];
}

/** Whether what is left to call of a commitment is known in its own currency alone. */
const isUnrated = (row: FundCommitmentRow): boolean =>
  unconverted(row.converted, 'unfunded') !== undefined;

/**
 * Unfunded per commitment for the chart, largest first. Number is used for bar geometry only; each
 * label shows the API's figure. A fund committed to from two vehicles or accounts keeps one bar
 * each, named with the account so the bars stay distinct.
 */
export function unfundedChart(rows: readonly FundCommitmentRow[]): UnfundedChart {
  const known = rows.filter((r) => r.unfunded !== null);
  const open = rows.filter((r) => r.unfunded === null);
  const unrated = open.filter(isUnrated).length;
  const missing = open.filter((r) => r.payments === 'missing' && !isUnrated(r)).length;
  const perFund = new Map<string, number>();
  for (const r of known) perFund.set(r.sponsorFundName, (perFund.get(r.sponsorFundName) ?? 0) + 1);
  const used = new Set<string>();
  const labelled = known.map((r) => {
    const base =
      (perFund.get(r.sponsorFundName) ?? 0) > 1
        ? `${r.sponsorFundName} (${r.clientName ?? r.vehicleName})`
        : r.sponsorFundName;
    let label = base;
    for (let n = 2; used.has(label); n += 1) label = `${base} ${n}`;
    used.add(label);
    return { row: r, label };
  });
  const bars = labelled
    .map(({ row, label }) => ({
      label,
      value: Number(row.unfunded),
      display: formatMoneyM(row.unfunded),
    }))
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
  return {
    bars,
    omitted: open.length - missing - unrated,
    missing,
    unrated,
    overCalled: labelled.filter(({ row }) => isOverCalled(row)).map(({ label }) => label),
  };
}

/** The plain-language caveats under the chart: what is left out and what reads below zero. */
export function unfundedCaveats(chart: UnfundedChart): string[] {
  const out: string[] = [];
  const leftOut = (n: number, what: string): void => {
    if (n > 0)
      out.push(
        n === 1
          ? `1 commitment has ${what}, so its unfunded is not known and it is left out.`
          : `${plural(n, 'commitment')} have ${what}, so their unfunded is not known and they are left out.`,
      );
  };
  leftOut(chart.omitted, 'no recorded cash flow');
  leftOut(chart.missing, 'payments missing from the record');
  leftOut(chart.unrated, 'no exchange rate for its currency');
  if (chart.overCalled.length > 0) {
    const names = chart.overCalled.join(', ');
    out.push(
      chart.overCalled.length === 1
        ? `${names} is called beyond its commitment, so its unfunded reads below zero.`
        : `${names} are called beyond their commitments, so their unfunded reads below zero.`,
    );
  }
  return out;
}
