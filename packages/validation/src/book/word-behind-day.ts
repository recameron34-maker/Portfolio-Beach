import type { BookFinding } from '@pb/contracts';
import { withoutDays } from './beside-name.js';
import { figureOf, isOnlyDay } from './figures.js';
import { knownHeading } from './headings.js';
import type { ColumnUse } from './recognize.js';
import { say } from './say.js';
import type { TableColumn } from './table.js';

/*
 * A word behind the day over one column of a row of days (decision 0041, D51): "30-Sep-26 v2"
 * beside "30-Jun-26" and "31-Mar-26". It says something of that column alone, so the others are
 * read. What nobody can tell from the word is left out of the record, and the reason names it.
 */

const NOT_FINAL = /\b(?:preliminary|prelim|provisional|draft)\b/i;
/** Says of the columns that are read which of them give figures that can still change. */
export const sayNotFinal = (columns: readonly ColumnUse[]): BookFinding[] =>
  columns.flatMap(({ column: { letter, cell, heading }, field, of }) =>
    field !== null && of !== undefined && NOT_FINAL.test(heading.text)
      ? [
          say(
            'not_final',
            'note',
            `Column ${letter}, "${heading.text}", is read like the others, and says that its figures are not final.`,
            null,
            cell,
          ),
        ]
      : [],
  );

/** Two days over columns make a row of them. */
const A_ROW = 2;

/** The columns whose heading has a day and a word nobody knows, each with why it is not read. */
export function wordsBehindDays(dated: readonly TableColumn[]): Map<TableColumn, string> {
  const unknown = new Map<TableColumn, string>();
  if (dated.filter(({ heading }) => isOnlyDay(heading)).length < A_ROW) return unknown;
  for (const column of dated) {
    const { heading } = column;
    if (isOnlyDay(heading) || knownHeading(heading) !== null || figureOf(heading) !== null)
      continue;
    const word = withoutDays(heading.text);
    unknown.set(column, `what "${word}" says of the figures under it is not known`);
  }
  return unknown;
}
