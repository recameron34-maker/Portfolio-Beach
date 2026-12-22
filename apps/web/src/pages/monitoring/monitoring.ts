import { containingQuarterEnd, latestQuarterEndOnOrBefore, nextQuarterEnd } from '@pb/calc';
import type { ExpectedDocumentStatus, MonitoringApproval, MonitoringBoardRow } from '@pb/contracts';
import definitions from '../../../../../config/definitions.json';
import type { Tone } from '../../components/ui.js';
import { formatDate, formatQuarter, labelOf, MISSING, plural } from '../../lib/format.js';
import { runStateWord } from '../../lib/states.js';
import type { FileColumn } from '../../lib/table-file.js';

/*
 * Pure helpers of the monitoring board (docs/04 M9, decision 0012): words for the three statuses
 * a row carries (their tones are the shared ones of lib/states.ts, the approval's is here), the
 * age of a report against its due date, the quarters a reader
 * may pick, and the columns of the board as a file. Nothing here reads the network or the DOM.
 */

/** The page header's context line. */
export const MONITORING_META =
  'Expected reports, extraction runs and approvals per active position, judged on the as-of day';

/** docs/04 M3: a report is late this many days after its due date, and missing after this many. */
export const LATE_AFTER_DAYS: number = definitions.documents.lateAfterDays;
export const MISSING_AFTER_DAYS: number = definitions.documents.missingAfterDays;
/** docs/04 M3: a quarter's reports are due this many days after it ends (the postmark's due day too). */
export const DUE_DAYS_AFTER_QUARTER_END: number =
  definitions.documents.expectedDueDaysAfterQuarterEnd;

/** What the thresholds line under the board says, from config, never a copy of the numbers. */
export function thresholdsLine(): string {
  return `A report counts as late ${plural(LATE_AFTER_DAYS, 'day')} after its due date and as missing after ${plural(MISSING_AFTER_DAYS, 'day')}.`;
}

export const DOCUMENT_STATUS_WORDS: Readonly<Record<ExpectedDocumentStatus, string>> = {
  expected: 'Expected',
  received: 'Received',
  late: 'Late',
  missing: 'Missing',
};

export function documentStatusWord(status: ExpectedDocumentStatus): string {
  return DOCUMENT_STATUS_WORDS[status];
}

export const APPROVAL_WORDS: Readonly<Record<MonitoringApproval, string>> = {
  none: 'None',
  pending: 'Pending',
  approved: 'Approved',
};

/** Pending waits for a reviewer; approved reached the record; none is nothing yet. */
const APPROVAL_TONES: Readonly<Record<MonitoringApproval, Tone>> = {
  none: 'neutral',
  pending: 'watch',
  approved: 'good',
};

export function approvalWord(approval: MonitoringApproval): string {
  return APPROVAL_WORDS[approval];
}

export function approvalTone(approval: MonitoringApproval): Tone {
  return APPROVAL_TONES[approval];
}

/**
 * The age of a report against its due date, in words: "due in 45 days" and "due today" before and
 * on the due date, "16 days past due" after it, and for a received report how early or late it
 * came. Null when the board has no due date for the row (the quarter's expected rows were not
 * generated): the board never invents a deadline, so the cell shows the missing placeholder.
 */
export function ageLabel(status: ExpectedDocumentStatus, ageDays: number | null): string | null {
  if (ageDays === null) return null;
  if (status === 'received') {
    if (ageDays < 0) return `received ${plural(-ageDays, 'day')} early`;
    if (ageDays === 0) return 'received on the due date';
    return `received ${plural(ageDays, 'day')} late`;
  }
  if (ageDays < 0) return `due in ${plural(-ageDays, 'day')}`;
  if (ageDays === 0) return 'due today';
  return `${plural(ageDays, 'day')} past due`;
}

/** "Due Aug 14, 2025" when the row has a due date; null otherwise. */
export function dueLabel(dueDate: string | null): string | null {
  return dueDate === null ? null : `Due ${formatDate(dueDate)}`;
}

/** The flags column: undecided flagged and invalid values of the latest run; the placeholder when no run exists. */
export function flagsText(row: Pick<MonitoringBoardRow, 'runId' | 'flagsCount'>): string {
  return row.runId === null ? MISSING : String(row.flagsCount);
}

/**
 * The day a quarter was approved. The synthetic seed approves quarters without a time, so a
 * row can be approved with no date: the placeholder, never an error (wave 2 as built).
 */
export function approvedOnText(approvedAt: string | null): string {
  return approvedAt === null ? MISSING : formatDate(approvedAt.slice(0, 10));
}

/** "Q2 2025 (Jun 30, 2025)": how the quarter picker names a quarter end. */
export function quarterLabel(periodEnd: string): string {
  return `${formatQuarter(periodEnd)} (${formatDate(periodEnd)})`;
}

/** Every calendar quarter end from the one containing `first` to the one on or before `last`, oldest first. */
export function quarterEndsBetween(first: string, last: string): string[] {
  const stop = latestQuarterEndOnOrBefore(last);
  const ends: string[] = [];
  let end = containingQuarterEnd(first);
  while (end <= stop) {
    ends.push(end);
    end = nextQuarterEnd(end);
  }
  return ends;
}

/**
 * The quarters a reader may pick, newest first: from the quarter the earliest position entered
 * through the latest quarter end on or before the as-of day, always including the quarter the
 * board answered (so the picker names it even when the positions list has not loaded).
 */
export function periodOptions(
  entryDates: readonly string[],
  asOf: string,
  answered: string,
): string[] {
  const ends = new Set<string>([answered]);
  const earliest = [...entryDates].sort()[0];
  if (earliest !== undefined) for (const end of quarterEndsBetween(earliest, asOf)) ends.add(end);
  return [...ends].sort((a, b) => b.localeCompare(a));
}

/** The board as a file (decision 0041, D31), what a cell stacks in a column of its own. */
export const BOARD: readonly FileColumn<MonitoringBoardRow>[] = [
  ['Company', 'text', (r) => r.companyName],
  ['Inv #', 'text', (r) => r.investmentNumber],
  ['Vehicle', 'text', (r) => r.vehicleName],
  ['Sponsor fund', 'text', (r) => r.sponsorFundName],
  ['Deal type', 'text', (r) => labelOf(r.dealType)],
  ['Report', 'text', (r) => documentStatusWord(r.documentStatus)],
  ['Due', 'day', (r) => r.dueDate],
  ['Timing', 'text', (r) => ageLabel(r.documentStatus, r.ageDays)],
  ['Run', 'text', (r) => (r.runState === null ? null : runStateWord(r.runState))],
  ['Flags', 'count', flagsText],
  ['Approval', 'text', (r) => approvalWord(r.approval)],
  ['Approved at', 'moment', (r) => r.approvedAt],
];
