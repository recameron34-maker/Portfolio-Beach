import { dateWords } from '@pb/calc';
import type { BookKind } from '@pb/contracts';
import { cellsUnder, givenAlready, placeOf } from './columns.js';
import { daysUnder } from './days-under.js';
import type { ColumnUse } from './recognize.js';
import { factsAround } from './sheet-facts.js';
import type { GridTable } from './table.js';
import { isGap } from './values.js';

/*
 * The day of a value that was brought forward (decision 0041, D51). Managers report late, so a
 * list for a quarter end has the last statement with its day and beside it the value of today:
 * "Statement date | NAV per statement | NAV 30-Sep-26". The last is of the day in its heading or
 * in the title, and never of the day of the statement it started from.
 */

/** What the column of days is called when they are those of the last papers, not of the figures. */
const OF_LAST_PAPER = /\b(?:statement|pcap|report|reported|last|latest|received)\b/;
/** A value worked out from the last statement and what was paid since. */
const ROLLED = /\b(?:roll|rolled|forward|brought|adjusted)\b/;
/** Always of a later day than the paper it started from; "Adjusted" can be of the same. */
const SURELY_ROLLED = /\b(?:roll|rolled|forward|brought)\b/;

const filled = (table: GridTable, { column }: ColumnUse): number =>
  [...cellsUnder(table, column)].filter(({ text }) => !isGap(text)).length;

/** Lets a value go by its own day where the days in the column beside it are of older statements. */
export function goByItsOwnDay(
  table: GridTable,
  kind: BookKind,
  uses: readonly ColumnUse[],
  fileName: string,
): void {
  const dated = uses.find(({ field }) => field === 'asOf');
  const read = uses.find(({ field }) => field === 'value');
  if (dated === undefined || read === undefined) return;
  if (dated.strength === 'given' || read.strength === 'given') return;
  const days = daysUnder(table, dated.column);
  const isLater = (day: string | undefined): day is string =>
    day !== undefined && days.length > 0 && (days[0] ?? '') < day && (days.at(-1) ?? '') <= day;
  // What the person would see first: the value that is read, then the others in their order.
  const values = [
    read,
    ...uses.filter(
      (use) =>
        use.second?.field === 'value' &&
        !use.column.heading.flags.has('estimate') &&
        filled(table, use) >= filled(table, read),
    ),
  ];
  const { heading } = dated.column;
  const isOfPaper = OF_LAST_PAPER.test(heading.key);
  let own = values.find(
    ({ column }) => !column.heading.isYear && isLater(column.heading.period ?? undefined),
  );
  let day = own?.column.heading.period ?? '';
  if (own === undefined && isOfPaper) {
    own = values.find(({ column }) => ROLLED.test(column.heading.key));
    if (own === undefined) return;
    const [titled] = factsAround(table, kind, fileName).days;
    if (isLater(titled?.value)) day = titled.value;
    else {
      // Nothing says to which day it was brought, and the statement has a day of its own.
      const stated = values.find(({ column }) => !ROLLED.test(column.heading.key));
      if (stated === undefined && !SURELY_ROLLED.test(own.column.heading.key)) return;
      if (stated !== undefined) {
        take(kind, uses, stated);
        return;
      }
    }
  }
  if (own === undefined) return;
  const place = `${placeOf(own.column)} ("${own.column.heading.text}")`;
  const is =
    day === ''
      ? `is brought forward from it to a day nothing here says`
      : `is of ${dateWords(day)}`;
  Object.assign(dated, {
    field: null,
    reason: isOfPaper
      ? `it is the day of the last statement, and ${place} ${is}`
      : `its days are older than that of ${place}, which ${is}`,
  });
  take(kind, uses, own);
  for (const use of values)
    if (use !== own && !ROLLED.test(use.column.heading.key))
      use.reason = `it is what the last statement gave, and ${place} ${is}`;
}

/** Reads one of the columns of the value, and says of the others that it gives the value already. */
function take(kind: BookKind, uses: readonly ColumnUse[], own: ColumnUse): void {
  for (const use of uses) {
    if (use === own || (use.field !== 'value' && use.second?.field !== 'value')) continue;
    use.second ??= { field: 'value', strength: use.strength ?? 'weak' };
    Object.assign(use, { field: null, reason: givenAlready(kind, own.column, 'value') });
  }
  const { strength } = own.second ?? own;
  Object.assign(own, { field: 'value', strength, reason: null });
}
