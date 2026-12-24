import { cellReference, parseCellReference } from '@pb/xlsx';
import { contentsOf } from './contents.js';
import { calledBy, OTHER_LIST, plainWords, UNKNOWN } from './other-lists.js';
import type { Recognition, SheetContext } from './recognize.js';
import { say } from './say.js';
import { NAMES_INVESTMENT } from './sections.js';
import { rowsUnder } from './table.js';
import type { GridTable, TableColumn } from './table.js';
import { notRead } from './wide.js';

/*
 * How a purchase is paid for (decision 0041, D51). A table of sources and uses has a loan, some
 * cash and fees on it, and reads as the figures of a company or as what we paid. The loan is of
 * the buyer and the cash is left over from the purchase, so none of it is a record. Such a table
 * says itself what it is: in its headings, down its side or in its title.
 */

/** Both are said of many. A deal has a "Source", who brought it, and a "Use of proceeds". */
const SOURCES =
  /^(?:total )?(?:sources|ressources|mittelherkunft)(?: of (?:the )?(?:funds?|capital|cash|financing|money))?$/;
const USES =
  /^(?:total )?(?:uses|emplois|mittelverwendung)(?: of (?:the )?(?:funds?|proceeds|capital|cash|financing|money))?$/;
const BOTH =
  /\bsources (?:and|&|\/|\+) uses\b|\bs ?& ?u\b|\bemplois (?:et|\/) ressources\b|\bmittelherkunft und (?:mittel)?verwendung\b/;

/** What says so, and the cell that is shown. */
interface Said {
  by: string;
  cell: string | null;
}
const quoted = (text: string): string => `"${text.trim()}"`;

/** Its two halves side by side, each with a heading. */
function inHeadings({ columns }: GridTable): Said | null {
  const headed = (words: RegExp): TableColumn | undefined =>
    columns.find(({ heading }) => words.test(plainWords(heading.text)));
  const [sources, uses] = [headed(SOURCES), headed(USES)];
  return sources === undefined || uses === undefined
    ? null
    : {
        by: `its headings ${quoted(sources.heading.text)} and ${quoted(uses.heading.text)}`,
        cell: sources.cell,
      };
}

/** Where a label stands, and what it says. */
interface Label {
  text: string;
  row: number;
  cell: string;
}
/** What stands down the side of a table, with the word over it, or the labels of a page. */
function labelsOf(table: GridTable, isPage: boolean): readonly Label[] {
  const placed = ({ heading, cell }: TableColumn): Label => ({
    text: heading.text,
    row: (parseCellReference(cell)?.row ?? 0) + 1,
    cell,
  });
  if (isPage) return table.columns.map(placed);
  const contents = contentsOf(table);
  const side = table.columns.find(({ index }) => (contents.get(index)?.texts.size ?? 0) > 0);
  if (side === undefined) return [];
  const under = rowsUnder(table).map((row) => ({
    text: table.grid.rows[row]?.[side.index]?.text ?? '',
    row: row + 1,
    cell: cellReference({ row, column: side.index }),
  }));
  return [placed(side), ...under];
}

/** Its two halves under each other, with nothing that is read standing over them. */
function downTheSide(table: GridTable, { columns }: Recognition, isPage: boolean): Said | null {
  const labels = labelsOf(table, isPage);
  const saying = (words: RegExp): Label | undefined =>
    labels.find(({ text }) => words.test(plainWords(text)));
  const [sources, uses] = [saying(SOURCES), saying(USES)];
  if (sources === undefined || uses === undefined) return null;
  const isRead = new Set(
    columns.flatMap(({ field, column }) => (field === null ? [] : column.cell)),
  );
  const first = Math.min(sources.row, uses.row);
  if (isPage && labels.some(({ row, cell }) => row < first && isRead.has(cell))) return null;
  return {
    by: `${quoted(sources.text)} in ${sources.cell} and ${quoted(uses.text)} in ${uses.cell}`,
    cell: sources.cell,
  };
}

/** Its name, where no column names whose the figures are. */
function inItsName(table: GridTable, { columns }: Recognition, context: SheetContext): Said | null {
  if (columns.some(({ field }) => field !== null && NAMES_INVESTMENT.has(field))) return null;
  const line = calledBy(table, context).find(({ plain }) => BOTH.test(plain));
  return line === undefined ? null : { by: `${line.from} (${quoted(line.text)})`, cell: null };
}

/** What a table of sources and uses is, to be left out for it; null for every other table. */
export function sourcesAndUses(
  table: GridTable,
  recognition: Recognition | null,
  context: SheetContext,
  isPage = false,
): Recognition | null {
  if (recognition === null || context.kind !== undefined) return null;
  if (Object.keys(context.given ?? {}).length > 0) return null;
  if (!recognition.use && !UNKNOWN.has(recognition.finding?.code ?? '')) return null;
  const said =
    inHeadings(table) ??
    downTheSide(table, recognition, isPage) ??
    inItsName(table, recognition, context);
  if (said === null) return null;
  return notRead(
    table,
    null,
    say(
      OTHER_LIST,
      'note',
      `By ${said.by} this is a table of where the money for a purchase comes from and where it goes. This portal keeps what our own vehicles put in, and not how the rest is paid for, so nothing on it is read. If its rows are a record all the same, say what they are.`,
      null,
      said.cell,
    ),
  );
}
