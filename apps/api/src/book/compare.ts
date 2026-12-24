import type {
  BookKind,
  BookNameChoice,
  BookSheetChoice,
  UnderwritingRevenueBounds,
} from '@pb/contracts';
import type { Tx } from '@pb/db';
import { answerTo } from '@pb/validation';
import type { NoticeCheckSettings, SettlementRule } from '@pb/workflows';
import type { CheckTolerances } from '../against-record/lines.js';
import type { Asking } from './asked.js';
import { declinedBefore } from './declined.js';
import { loadFigureHolders, loadFigures } from './figures.js';
import type { Planned } from './finish.js';
import { planBook } from './plan.js';
import type { RowInput } from './plan.js';
import type { Text } from './model.js';
import { loadRecord } from './record.js';
import type { ReaderSees } from './record.js';
import { loadValuesOf } from './records.js';
import type { SanityLimits, UnusualTerms } from './settings.js';

/* Rows held against the record as it is in this transaction: read, staged and approved the same way. */

/** What every comparison is made with, beside the rows. */
export interface Against {
  sees: ReaderSees;
  currency: string;
  today: string;
  quarterTolerance: number;
  sameFlowDays: number;
  tie: CheckTolerances;
  settlement: SettlementRule;
  noticeChecks: NoticeCheckSettings;
  sanity: SanityLimits;
  unusualTerms: UnusualTerms;
  revenueBounds: UnderwritingRevenueBounds;
  irrTolerance: string;
}

export interface Compared extends Against {
  rows: readonly RowInput[];
  names: readonly BookNameChoice[];
  /** The rows being approved, by number; every row counts when left out. */
  taking?: ReadonlySet<number>;
  /** The one row is a form somebody filled in, and no file says where its figures come from. */
  isForm?: true;
  /**
   * What the person said about each sheet: given while a file is read and taken in, and only then
   * is it asked about its totals (asked.ts).
   */
  sheets?: readonly BookSheetChoice[];
}

export async function compareRows(tx: Tx, input: Compared): Promise<Planned> {
  const { sheets, ...against } = input;
  const { clientIds } = input.sees;
  const kinds = new Set(input.rows.map((row) => row.kind));
  // Payments and notices speak for or against what is asked of the rows that state a total.
  const isAsked = sheets !== undefined && (kinds.has('holding') || kinds.has('commitment'));
  const beside: BookKind[] = isAsked ? ['cash_flow', 'notice'] : [];
  return planBook({
    ...against,
    record: await loadRecord(tx, kinds, clientIds),
    figureHolders: await loadFigureHolders(tx, input.rows, clientIds),
    notes: await notesOf(tx, input.rows),
    figuresOf: (holders) => loadFigures(tx, new Set([...kinds, ...beside]), holders, clientIds),
    ...(sheets === undefined ? {} : { asking: askingOf(tx, sheets, clientIds) }),
  });
}

/** What the person said about each sheet: a yes is a no for the rows it was taken back for. */
const askingOf = (
  tx: Tx,
  sheets: readonly BookSheetChoice[],
  clientIds: readonly string[],
): Asking => ({
  answer: (sheet, question, row) => {
    const choice = sheets.find((one) => one.sheet === sheet);
    const said = answerTo(choice, question);
    const isApart = row !== undefined && choice?.except?.[question]?.includes(row) === true;
    return said === 'yes' && isApart ? 'no' : said;
  },
  declined: (holders) =>
    declinedBefore(
      tx,
      holders.map(({ id }) => id),
      clientIds,
    ),
});

/** The note that stands beside each record a form gives another one. */
async function notesOf(tx: Tx, rows: readonly RowInput[]): Promise<ReadonlyMap<string, Text>> {
  const notes = new Map<string, Text>();
  for (const { kind, recordId = null, given } of rows)
    if (recordId !== null && given?.has('note') === true) {
      const held = (await loadValuesOf(tx, kind, [recordId])).get(recordId);
      notes.set(recordId, held?.note ?? null);
    }
  return notes;
}
