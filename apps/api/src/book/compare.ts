import type { BookNameChoice } from '@pb/contracts';
import type { Tx } from '@pb/db';
import { loadFigures } from './figures.js';
import type { Planned } from './finish.js';
import { planBook } from './plan.js';
import type { RowInput } from './plan.js';
import { loadRecord } from './record.js';
import type { ReaderSees } from './record.js';

/* Rows held against the record as it is in this transaction: read, staged and approved the same way. */

export interface Compared {
  rows: readonly RowInput[];
  names: readonly BookNameChoice[];
  sees: ReaderSees;
  currency: string;
  today: string;
  /** The rows being approved, by number; every row counts when left out. */
  taking?: ReadonlySet<number>;
}

export async function compareRows(tx: Tx, input: Compared): Promise<Planned> {
  const { clientIds } = input.sees;
  const kinds = new Set(input.rows.map((row) => row.kind));
  return planBook({
    ...input,
    record: await loadRecord(tx, kinds, clientIds),
    figuresOf: (holders) => loadFigures(tx, kinds, holders, clientIds),
  });
}
