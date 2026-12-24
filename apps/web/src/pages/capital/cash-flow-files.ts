import type { CashFlowRow, CashFlowTotals } from '@pb/contracts';
import { labelOf } from '../../lib/format.js';
import type { FileColumn } from '../../lib/table-file.js';
import { noticeWords, paidOrReceived, sourceOf, subjectOf } from './cash-flows.js';
import type { TieLine } from './cash-flows.js';

/* The tables of the ledger as files (decision 0041, D27 and D31). */

/**
 * The payments: the columns of the page, and what stands on a second line there. The amount is
 * there once more with its sign, money out below zero: from that column a spreadsheet works out a
 * return, and by it Add files reads the payments again as they are on record.
 */
export const PAYMENTS: readonly FileColumn<CashFlowRow>[] = [
  ['Date', 'day', (row) => row.date],
  ['Inv #', 'text', (row) => row.investmentNumber],
  ['Investment or fund', 'text', subjectOf],
  ['Sponsor fund', 'text', (row) => row.sponsorFundName],
  ['Sponsor', 'text', (row) => row.sponsorName],
  ['Vehicle', 'text', (row) => row.vehicleName],
  ['Client', 'text', (row) => row.clientName],
  ['Type', 'text', (row) => labelOf(row.flowType)],
  ['Note', 'text', (row) => row.note],
  ['Paid out', 'money', (row) => paidOrReceived(row).paidOut],
  ['Received', 'money', (row) => paidOrReceived(row).received],
  ['Amount', 'money', (row) => row.amount],
  ['Currency', 'text', (row) => row.currency],
  ['Came from', 'text', (row) => sourceOf(row) ?? (row.notice && noticeWords(row.notice))],
  ['Notice', 'text', (row) => row.notice && noticeWords(row.notice)],
];

export interface SumLine {
  label: string;
  /** Null under the net, which is of everything over it. */
  count: number | null;
  paidOut: string | null;
  received: string;
}

/** The payments by type, then together, then what is left of the two sides. */
export const sumLines = ({ types, count, paidOut, received, net }: CashFlowTotals): SumLine[] => [
  ...types.map((of) => ({ ...of, label: labelOf(of.flowType) })),
  { label: 'Together', count, paidOut, received },
  { label: 'Net', count: null, paidOut: null, received: net },
];

export const BY_TYPE: readonly FileColumn<SumLine>[] = [
  ['Type', 'text', (line) => line.label],
  ['Payments', 'count', (line) => line.count],
  ['Paid out', 'money', (line) => line.paidOut],
  ['Received', 'money', (line) => line.received],
];

export const STEPS: readonly FileColumn<TieLine>[] = [
  ['What', 'text', (line) => line.label],
  ['Of', 'text', (line) => line.of],
  ['Invested', 'money', (line) => line.invested],
  ['Distributions', 'money', (line) => line.distributed],
];
