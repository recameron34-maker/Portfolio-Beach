import { and, eq, inArray, or, sql } from 'drizzle-orm';
import type { TieTolerances } from '@pb/calc';
import type { BookKind, BookNameChoice, BookSheetChoice } from '@pb/contracts';
import { asSystemActor, schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { answerTo } from '@pb/validation';
import { DECLINED_AS } from './asked.js';
import type { AskedQuestion, Asking, Declined } from './asked.js';
import { loadFigureHolders, loadFigures } from './figures.js';
import type { Planned } from './finish.js';
import { planBook } from './plan.js';
import type { RowInput } from './plan.js';
import type { Text } from './model.js';
import { loadRecord } from './record.js';
import type { ReaderSees } from './record.js';
import { loadValuesOf } from './records.js';
import type { SanityLimits } from './settings.js';
import { TARGET_ENTITY } from './staged.js';

/* Rows held against the record as it is in this transaction: read, staged and approved the same way. */

/** What every comparison is made with, beside the rows. */
export interface Against {
  sees: ReaderSees;
  currency: string;
  today: string;
  quarterTolerance: number;
  sameFlowDays: number;
  tie: TieTolerances;
  sanity: SanityLimits;
}

export interface Compared extends Against {
  rows: readonly RowInput[];
  names: readonly BookNameChoice[];
  /** The rows being approved, by number; every row counts when left out. */
  taking?: ReadonlySet<number>;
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
  // Payments and notices speak for or against what is asked, whichever kinds the file has.
  const beside: BookKind[] = sheets === undefined ? [] : ['cash_flow', 'notice'];
  return planBook({
    ...against,
    record: await loadRecord(tx, kinds, clientIds),
    figureHolders: await loadFigureHolders(tx, input.rows, clientIds),
    notes: await notesOf(tx, input.rows),
    figuresOf: (holders) => loadFigures(tx, new Set([...kinds, ...beside]), holders, clientIds),
    ...(sheets === undefined ? {} : { asking: askingOf(tx, sheets, clientIds) }),
  });
}

const askingOf = (
  tx: Tx,
  sheets: readonly BookSheetChoice[],
  clientIds: readonly string[],
): Asking => ({
  answer: (sheet, question) =>
    answerTo(
      sheets.find((choice) => choice.sheet === sheet),
      question,
    ),
  declined: (holders) =>
    declinedOf(
      tx,
      holders.map(({ id }) => id),
      clientIds,
    ),
});

/**
 * What was answered with a no before, by investment or commitment: the note stands on the row that
 * was approved with it. As the system, because whoever said it may have seen more than the reader.
 */
async function declinedOf(
  tx: Tx,
  ids: readonly string[],
  clientIds: readonly string[],
): Promise<Declined> {
  const declined = new Map<string, Set<AskedQuestion>>();
  if (ids.length === 0) return declined;
  const r = schema.intakeRow;
  const said = (question: AskedQuestion) =>
    sql<boolean>`${r.validation} @> ${JSON.stringify([{ code: DECLINED_AS[question] }])}::jsonb`;
  const rows = await asSystemActor(
    tx,
    (stx) =>
      stx
        .select({
          id: r.targetId,
          noneReceived: said('noneReceived'),
          paidOnce: said('paidOnce'),
        })
        .from(r)
        .where(
          and(
            eq(r.status, 'promoted'),
            inArray(r.targetEntity, [TARGET_ENTITY.holding, TARGET_ENTITY.commitment]),
            inArray(r.targetId, [...ids]),
            or(said('noneReceived'), said('paidOnce')),
          ),
        ),
    { clientIds },
  );
  for (const { id, ...answered } of rows) {
    if (id === null) continue;
    const of = declined.get(id) ?? new Set();
    declined.set(id, of);
    for (const question of ['noneReceived', 'paidOnce'] as const)
      if (answered[question]) of.add(question);
  }
  return declined;
}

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
