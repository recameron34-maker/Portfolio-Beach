import type { TieTolerances } from '@pb/calc';
import type { BookNameChoice, UnderwritingRevenueBounds } from '@pb/contracts';
import type { Tx } from '@pb/db';
import { loadFigureHolders, loadFigures } from './figures.js';
import type { Planned } from './finish.js';
import { planBook } from './plan.js';
import type { RowInput } from './plan.js';
import { loadRecord } from './record.js';
import type { ReaderSees } from './record.js';
import type { SanityLimits, UnusualTerms } from './settings.js';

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
  unusualTerms: UnusualTerms;
  revenueBounds: UnderwritingRevenueBounds;
}

export interface Compared extends Against {
  rows: readonly RowInput[];
  names: readonly BookNameChoice[];
  /** The rows being approved, by number; every row counts when left out. */
  taking?: ReadonlySet<number>;
  /** The one row is a form somebody filled in, and no file says where its figures come from. */
  isForm?: true;
}

export async function compareRows(tx: Tx, input: Compared): Promise<Planned> {
  const { clientIds } = input.sees;
  const kinds = new Set(input.rows.map((row) => row.kind));
  return planBook({
    ...input,
    record: await loadRecord(tx, kinds, clientIds),
    figureHolders: await loadFigureHolders(tx, input.rows, clientIds),
    figuresOf: (holders) => loadFigures(tx, kinds, holders, clientIds),
  });
}
