import type { BookKind } from '@pb/contracts';
import type { Contents } from './contents.js';
import { isName } from './corner.js';
import { COUNTS_ROWS } from './heading-words.js';
import { knownHeading, readHeading } from './headings.js';
import type { ColumnUse } from './recognize.js';
import { IDENTITY } from './sections.js';

/*
 * Lists that show themselves by the names in one column alone (decision 0041, D51): vehicles,
 * sponsors, funds, companies, clients, and deals with little more. One word is then all the proof
 * there is, and "Owner" stands over the vehicle of an investment and over the person who has a
 * task. So the rest of the table must not say that its rows are of something else.
 */

/** The kinds a table can be of with a column of names and nothing more, or next to nothing. */
const BY_THEIR_NAMES: ReadonlySet<BookKind> = new Set<BookKind>([
  'vehicle',
  'sponsor',
  'fund',
  'company',
  'client',
  'deal',
]);
/** Fields that name the row beside the ones the kinds share. */
const NAMES_TOO: Partial<Record<BookKind, readonly string[]>> = { deal: ['name', 'company'] };

/**
 * What the names of a table are: of its rows, as in a list; said of rows that are something else,
 * as the people of a checklist are; or no names at all but the labels of a page.
 */
export type NamesAre = 'of the rows' | 'beside something else' | 'labels';

/** So many of the names must be words that head a column before they are taken for labels. */
const LABELS = 2;

/** Whether the cells of a column are words that head columns, as the labels of a page are. */
function areLabels({ texts }: Contents): boolean {
  let labels = 0;
  for (const text of texts) if (knownHeading(readHeading(text)) === 'certain') labels += 1;
  return labels >= LABELS && labels * 4 >= texts.size;
}

/** Whether a heading has a name beside it: "Vehicle | Sample Beach Co-Invest I" says whose the page is. */
function isBesideName(own: ColumnUse, columns: readonly ColumnUse[]): boolean {
  const beside = columns[columns.indexOf(own) + 1]?.column.heading;
  return beside !== undefined && knownHeading(beside) === null && isName(beside.text);
}

/** What the names are that a table is known by, for a kind that has little else to show. */
export function namesAre(
  kind: BookKind,
  columns: readonly ColumnUse[],
  contentsOf: (use: ColumnUse) => Contents,
): NamesAre {
  if (!BY_THEIR_NAMES.has(kind)) return 'of the rows';
  const keys = NAMES_TOO[kind] ?? IDENTITY[kind];
  const own = columns.find(({ field }) => field !== null && keys.includes(field));
  if (own === undefined || own.strength === 'given') return 'of the rows';
  const names = contentsOf(own);
  const filled = columns.filter((use) => use.reason !== COUNTS_ROWS && contentsOf(use).filled > 0);
  const [first] = filled;
  if ([own, first ?? own].some((use) => areLabels(contentsOf(use))) || isBesideName(own, columns))
    return 'labels';
  if (first === undefined || first === own || first.unknown !== true) return 'of the rows';
  const { numbers, dates, texts } = contentsOf(first);
  if (numbers + dates > 0 || texts.size === 0) return 'of the rows';
  const lost = filled.filter(({ unknown }) => unknown === true).length;
  const read = columns.filter(({ field }) => field !== null).length;
  // One name on several rows, each of which has another word before it: the rows are of those.
  const comeBack = names.texts.size < names.filled && texts.size > names.texts.size;
  return comeBack || (read <= lost && read <= 2) ? 'beside something else' : 'of the rows';
}
