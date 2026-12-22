import type { TieTolerances } from '@pb/calc';
import type { BookNameChoice } from '@pb/contracts';
import type { Tx } from '@pb/db';
import { loadFigureHolders, loadFigures } from './figures.js';
import type { Planned } from './finish.js';
import { planBook } from './plan.js';
import type { RowInput } from './plan.js';
import type { Text } from './model.js';
import { loadRecord } from './record.js';
import type { ReaderSees } from './record.js';
import { loadValuesOf } from './records.js';
import type { SanityLimits } from './settings.js';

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
}

export async function compareRows(tx: Tx, input: Compared): Promise<Planned> {
  const { clientIds } = input.sees;
  const kinds = new Set(input.rows.map((row) => row.kind));
  return planBook({
    ...input,
    record: await loadRecord(tx, kinds, clientIds),
    figureHolders: await loadFigureHolders(tx, input.rows, clientIds),
    notes: await notesOf(tx, input.rows),
    figuresOf: (holders) => loadFigures(tx, kinds, holders, clientIds),
  });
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
