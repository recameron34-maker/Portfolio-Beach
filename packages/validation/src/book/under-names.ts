import type { BookFinding } from '@pb/contracts';
import { cellOf } from './across-parts.js';
import type { Named } from './across-parts.js';
import { currencyNamed } from './currencies.js';
import { knownHeading, readHeading } from './headings.js';
import type { Heading } from './headings.js';
import type { FileNames } from './names.js';
import { listed, say } from './say.js';
import { cellAt } from './table.js';
import type { GridTable, TableColumn } from './table.js';
import { isValue } from './unfold.js';
import { dateParts, numberParts } from './values.js';
import { CALLED, partyOfNames } from './whose.js';

/*
 * What stands right under the names of a table, before its first figure (decision 0041, D7): the
 * vehicle of each company, the currency of each fund. It is of every figure under the name. What
 * it is, a word beside it says, or the words themselves do.
 */

/** A row of words under the names. */
export interface UnderNames {
  row: number;
  /** What the words are; null where nothing says it. */
  heading: Heading | null;
}

/** Whether a cell holds words, and no figure and no day. */
const holdsWords = (text: string): boolean =>
  numberParts(text) === null && dateParts(text) === null;

/** The rows between the names and the figures that say something of each name. */
export function rowsUnderNames(
  table: GridTable,
  own: readonly TableColumn[],
  named: readonly Named[],
  file: FileNames,
): UnderNames[] {
  const found: UnderNames[] = [];
  for (let row = table.header + 1; row < table.end; row += 1) {
    const labels = own.flatMap((column) => {
      const cell = cellOf(table, row, column);
      return isValue(cell) ? [cell?.text.trim() ?? ''] : [];
    });
    const texts = named.flatMap(({ column }) => {
      const cell = cellOf(table, row, column);
      return isValue(cell) ? [cell?.text.trim() ?? ''] : [];
    });
    const [label = '', another] = labels;
    if (another !== undefined || texts.length * 2 <= named.length) break;
    const heading = readHeading(label);
    if (label !== '' && knownHeading(heading) === null) break;
    const isDays = texts.every((text) => dateParts(text) !== null);
    if (!(isDays && label !== '') && !texts.every(holdsWords)) break;
    if (label !== '') {
      found.push({ row, heading });
      continue;
    }
    if (texts.every((text) => currencyNamed(text) !== null)) {
      found.push({ row, heading: readHeading('Currency') });
      continue;
    }
    const party = partyOfNames(texts, file);
    found.push({ row, heading: party === null ? null : readHeading(CALLED[party].heading) });
  }
  return found;
}

/** What to say of words under the names that nothing explains. */
export function sayNotKnown(
  table: GridTable,
  named: readonly Named[],
  { row }: UnderNames,
): BookFinding {
  const texts = named.flatMap(({ column }) => {
    const cell = cellOf(table, row, column);
    return isValue(cell) ? [`"${cell?.text.trim() ?? ''}"`] : [];
  });
  const first = named.find(({ column }) => isValue(cellOf(table, row, column)));
  return say(
    'under_names',
    'warning',
    `Row ${row + 1} says ${listed([...new Set(texts)].slice(0, 3))} under the names, and no heading says what that is, so it is not read.`,
    null,
    cellAt(table, row, first?.column.index ?? 0),
  );
}
