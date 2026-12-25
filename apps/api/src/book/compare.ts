import type { TieTolerances } from '@pb/calc';
import type {
  BookKind,
  BookNameChoice,
  BookSheetChoice,
  UnderwritingRevenueBounds,
} from '@pb/contracts';
import type { Tx } from '@pb/db';
import { answerTo } from '@pb/validation';
import { standsNowFor } from '../join/closed.js';
import type { Asking } from './asked.js';
import { declinedBefore } from './declined.js';
import { loadFigureHolders, loadFigures, loadWithAmounts } from './figures.js';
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
  /** The time zone the days of the portal are counted in. */
  zone: string;
  quarterTolerance: number;
  sameFlowDays: number;
  tie: TieTolerances;
  sanity: SanityLimits;
  unusualTerms: UnusualTerms;
  askAboveTimes: string;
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

export async function compareRows(tx: Tx, given: Compared): Promise<Planned> {
  const { sheets, zone, ...against } = given;
  const input = { ...against, ...(await pastJoins(tx, given)) };
  const { clientIds } = input.sees;
  const kinds = new Set(input.rows.map((row) => row.kind));
  // Payments and notices speak for or against what is asked of the rows that state a total.
  const isAsked = sheets !== undefined && (kinds.has('holding') || kinds.has('commitment'));
  const beside: BookKind[] = isAsked ? ['cash_flow', 'notice'] : [];
  return planBook({
    ...input,
    record: await loadRecord(tx, kinds, clientIds, zone),
    figureHolders: await loadFigureHolders(tx, input.rows, clientIds),
    notes: await notesOf(tx, input.rows, zone),
    figuresOf: (holders) => loadFigures(tx, new Set([...kinds, ...beside]), holders, clientIds),
    withAmounts: (records) => loadWithAmounts(tx, records, clientIds),
    ...(sheets === undefined ? {} : { asking: askingOf(tx, sheets, clientIds) }),
  });
}

/**
 * The rows and what was said of their names, with the record that stands now for each one that was
 * joined with another since: "it is that one" is still true of a record under its new name.
 */
async function pastJoins(
  tx: Tx,
  { rows, names }: Pick<Compared, 'rows' | 'names'>,
): Promise<Pick<Compared, 'rows' | 'names'>> {
  const now = await standsNowFor(
    tx,
    [...rows, ...names].flatMap(({ recordId }) => recordId ?? []),
  );
  if (now.size === 0) return { rows, names };
  const led = <T extends { recordId?: string | null }>(one: T): T => {
    const to = now.get(one.recordId ?? '');
    return to === undefined ? one : { ...one, recordId: to };
  };
  return { rows: rows.map(led), names: names.map(led) };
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
    return said !== null && isApart ? 'no' : said;
  },
  isApart: (sheet, question, row) =>
    sheets.find((one) => one.sheet === sheet)?.except?.[question]?.includes(row) === true,
  declined: (holders) =>
    declinedBefore(
      tx,
      holders.map(({ id }) => id),
      clientIds,
    ),
});

/** The note that stands beside each record a form gives another one. */
async function notesOf(
  tx: Tx,
  rows: readonly RowInput[],
  zone: string,
): Promise<ReadonlyMap<string, Text>> {
  const notes = new Map<string, Text>();
  for (const { kind, recordId = null, given } of rows)
    if (recordId !== null && given?.has('note') === true) {
      const held = (await loadValuesOf(tx, kind, [recordId], zone)).get(recordId);
      notes.set(recordId, held?.note ?? null);
    }
  return notes;
}
