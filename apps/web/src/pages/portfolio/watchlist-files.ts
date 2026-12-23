import type { WatchlistItem, WatchlistPosition } from '@pb/contracts';
import { labelOf } from '../../lib/format.js';
import { watchFlagLabel } from '../../lib/labels.js';
import type { FileColumn } from '../../lib/table-file.js';

/* The watchlist as columns (decision 0041, D31), for its page and for Home. */

export const POSITION: readonly FileColumn<WatchlistPosition>[] = [
  ['Company', 'text', (p) => p.companyName],
  ['Inv #', 'text', (p) => p.investmentNumber],
  ['Vehicle', 'text', (p) => p.vehicleName],
  ['Deal type', 'text', (p) => labelOf(p.dealType)],
];

/** One row for each position, as the page has it: its flags in one cell, each with its words. */
export const FLAGGED: readonly FileColumn<WatchlistItem>[] = [
  ...POSITION,
  ['Flags', 'text', (p) => p.flags.map((f) => watchFlagLabel(f.code)).join('; ')],
  ['What was found', 'text', (p) => p.flags.map((f) => f.message).join(' ')],
];
