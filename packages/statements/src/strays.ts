import { NO_HEADING } from './headings.js';
import type { Heading } from './headings.js';
import type { Row, Table } from './tables.js';

/*
 * A list of figures under a table often stands in the table's last column: "Cash 6,800", set to
 * the right edge of the page, ends where "LTM Jun-25" does and has nothing to do with it. Rows
 * that have a figure under last year or under the plan have one for now beside it, so a run of
 * rows with none for now is a list of its own, and the headings over it are not its headings.
 */

/** Rows from the first to the last that stand under no heading of now. */
interface Run {
  first: number;
  last: number;
}

export function withoutStrays(
  tables: readonly Table[],
  isOfNow: (heading: Heading) => boolean,
): Table[] {
  return tables.flatMap((table) => {
    const { headings, rows } = table;
    if (!headings.some(isOfNow) || headings.every(isOfNow)) return [table];
    // A column without a word over it, though one beside it reaches there, says nothing of now.
    const said = headings.filter(({ text, name }) => text !== '' || name !== null);
    const isNow = (heading: Heading): boolean =>
      isOfNow(heading) && (said.includes(heading) || !said.some(isOfNow));
    const runs = runsOf(rows, isNow);
    if (runs.length === 0) return [table];
    const within = (index: number): boolean =>
      runs.some(({ first, last }) => index >= first && index <= last);
    const strays = runs.map(({ first, last }): Table => ({
      page: table.page,
      headings: headings.map(() => NO_HEADING),
      naming: null,
      rows: rows.slice(first, last + 1).map((row): Row => ({
        ...row,
        figures: row.figures.map((figure) => ({ ...figure, heading: NO_HEADING })),
      })),
    }));
    const own = { ...table, rows: rows.filter((_row, index) => !within(index)) };
    return [...(own.rows.length === 0 ? [] : [own]), ...strays];
  });
}

/** One row alone may be an item of last year only; two of them, or one under words of its own, are a list. */
function runsOf(rows: readonly Row[], isNow: (heading: Heading) => boolean): Run[] {
  const runs: Run[] = [];
  let open: Run | null = null;
  rows.forEach(({ figures }, index) => {
    if (figures.some(({ heading }) => isNow(heading))) open = null;
    else if (open !== null) open.last = index;
    else {
      open = { first: index, last: index };
      runs.push(open);
    }
  });
  const begins = (index: number): boolean => {
    const [own, above] = [rows[index]?.section.texts ?? [], rows[index - 1]?.section.texts];
    return own.length > 0 && own !== above;
  };
  return runs.filter(({ first, last }) => last > first || begins(first));
}
