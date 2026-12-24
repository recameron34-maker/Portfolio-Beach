import type { BookFinding, BookKind } from '@pb/contracts';
import { cellOf } from './across-parts.js';
import type { Named } from './across-parts.js';
import { currencyNamed } from './currencies.js';
import { knownHeading, readHeading } from './headings.js';
import type { Heading } from './headings.js';
import type { FileNames } from './names.js';
import { withArticle } from './no-place.js';
import { inSentence, listed, say } from './say.js';
import { isOverVintages } from './second-line.js';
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

/** The rows around the names that say something of each: right over them, and between them and the figures. */
export function rowsUnderNames(
  table: GridTable,
  own: readonly TableColumn[],
  named: readonly Named[],
  file: FileNames,
): UnderNames[] {
  const textsIn = (row: number, columns: readonly TableColumn[]): string[] =>
    columns.flatMap((column) => {
      const cell = cellOf(table, row, column);
      return isValue(cell) ? [cell?.text.trim() ?? ''] : [];
    });
  const columns = named.map(({ column }) => column);
  const over = [...(table.saidOfNames ?? [])].filter(([row]) => row < table.headerTop);
  const found = over.map(([row, words]): UnderNames => {
    const [label = ''] = textsIn(row, own);
    const cells = [...new Set(words.values())].map((index) => cellOf(table, row, { index }));
    const texts = cells.map((cell) => cell?.text.trim() ?? '');
    return { row, heading: headingOf(label, texts, file) };
  });
  for (let row = table.header + 1; row < table.end; row += 1) {
    const texts = textsIn(row, columns);
    const [label = '', another] = textsIn(row, own);
    if (another !== undefined || texts.length * 2 <= named.length) break;
    const heading = readHeading(label);
    if (label !== '' && knownHeading(heading) === null) break;
    const isDays = texts.every((text) => dateParts(text) !== null);
    const areYears =
      isOverVintages(heading) && texts.every((text) => /^(?:19|20)\d{2}$/.test(text));
    if (!((isDays || areYears) && label !== '') && !texts.every(holdsWords)) break;
    found.push({ row, heading: headingOf(label, texts, file) });
  }
  return found;
}

/** Where the word of a row stands that is said of the name in a column: under it, or further left over several. */
export const wordAt = ({ saidOfNames }: GridTable, row: number, column: number): number =>
  saidOfNames?.get(row)?.get(column) ?? column;

/** What some words are of the names they stand under: what the word before them says, or they do. */
function headingOf(label: string, texts: readonly string[], file: FileNames): Heading | null {
  if (label !== '') return readHeading(label);
  if (texts.every((text) => currencyNamed(text) !== null)) return readHeading('Currency');
  const party = partyOfNames(texts, file);
  return party === null ? null : readHeading(CALLED[party].heading);
}

/** What to say of words under the names that nothing explains, or that the record has no place for. */
export function sayNotKnown(
  table: GridTable,
  named: readonly Named[],
  { row, heading }: UnderNames,
  kind: BookKind | null,
): BookFinding {
  const texts = named.flatMap(({ column }) => {
    const cell = cellOf(table, row, column);
    return isValue(cell) ? [`"${cell?.text.trim() ?? ''}"`] : [];
  });
  const first = named.find(({ column }) => isValue(cellOf(table, row, column)));
  const cell = cellAt(table, row, first?.column.index ?? 0);
  if (heading !== null && kind !== null) {
    const words = inSentence(heading.text);
    const said = `Row ${row + 1} gives the ${words} of each name, and ${withArticle(kind)} has no place for it.`;
    return say('under_names', 'note', said, null, cell);
  }
  return say(
    'under_names',
    'warning',
    `Row ${row + 1} says ${listed([...new Set(texts)].slice(0, 3))} ${row < table.header ? 'over' : 'under'} the names, and no heading says what that is, so it is not read.`,
    null,
    cell,
  );
}
