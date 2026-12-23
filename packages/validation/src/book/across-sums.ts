import { D } from '@pb/calc';
import { parseCellReference } from '@pb/xlsx';
import type { Beside, Block, Blocks, Part } from './across-blocks.js';
import { apartFrom, cellOf } from './across-parts.js';
import { cellsUnder, isMoney } from './columns.js';
import { isNumber } from './contents.js';
import { figureOf } from './figures.js';
import { fieldsOfHeading } from './headings.js';
import type { Heading } from './headings.js';
import { BOOK_KIND_ORDER, bookField } from './kinds.js';
import type { FileNames } from './names.js';
import type { GridTable, TableColumn } from './table.js';
import { isKnownName } from './whose.js';

/*
 * Columns that add up the ones of the names, whatever they are called (decision 0041, D51). The
 * cost of a row stands beside the cost of each vehicle, and "Combined programme" stands among the
 * vehicles as if it were one. Their figures tell: row by row they are what the others add up to.
 */

/** Whether a column gives in nearly every row what some others add up to, with or without what is of nobody. */
function addsUp(
  table: GridTable,
  column: TableColumn,
  names: readonly TableColumn[],
  others: readonly TableColumn[],
  isAlike: boolean,
): boolean {
  let compared = 0;
  let agreed = 0;
  let isOfSeveral = isAlike;
  for (let row = table.header + 1; row < table.end; row += 1) {
    if (table.repeats.has(row)) continue;
    const compare = (columns: readonly TableColumn[]) =>
      apartFrom(
        cellOf(table, row, column),
        columns.map((one) => cellOf(table, row, one)),
      );
    const alone = compare(names);
    const said = alone?.isApart === false ? alone : compare([...names, ...others]);
    if (said === null) continue;
    compared += 1;
    if (said.isApart) continue;
    agreed += 1;
    isOfSeveral ||= said.figures.filter((figure) => !D(figure).isZero()).length > 1;
  }
  return agreed > 1 && agreed * 4 >= compared * 3 && isOfSeveral;
}

/** Whether a heading is of something else than money wherever it is known: "EV/EBITDA", "Exit". */
function isOfNoMoney(heading: Heading): boolean {
  const fields = BOOK_KIND_ORDER.flatMap((kind) =>
    fieldsOfHeading(kind, heading).flatMap(({ field }) => bookField(kind, field ?? '') ?? []),
  );
  return fields.length > 0 && !fields.some(isMoney);
}
/**
 * Whether what stands under the names is an amount, which a column of sums can add up. Where its
 * word names no figure, as "Allocation" does, its cells tell: they are numbers and no percentages.
 */
export function isAmount(table: GridTable, { heading, columns }: Part): boolean {
  const named = figureOf(heading);
  if (named !== null) return named.is !== 'left out';
  if (isOfNoMoney(heading)) return false;
  const cells = columns.flatMap((column) => [...cellsUnder(table, column)]);
  return cells.filter(isNumber).length * 2 > cells.length && !cells.some(({ percent }) => percent);
}
const isRatio = ({ heading }: Part): boolean => figureOf(heading)?.is === 'left out';

/**
 * The names and the columns of a table with its sums put aside, or null where a column of the
 * whole row is what stands under the names too, and is no sum of theirs: then it can as well be
 * of the first of them.
 */
export function withoutSums(blocks: Blocks, file: FileNames): Blocks | null {
  const { around: table, twins, parts } = blocks;
  const ofNobody = (part: Part): TableColumn[] =>
    blocks.beside.flatMap(({ is, columns }) =>
      is === 'of nobody' ? [...columns].flatMap(([one, of]) => (of === part ? [one] : [])) : [],
    );
  const under = (names: readonly Block[], part: Part): TableColumn[] =>
    names.flatMap(({ columns }) => columns.get(part) ?? []);

  const isSum = (block: Block): boolean => {
    const others = blocks.names.filter((one) => one !== block);
    const amounts = parts.filter((part) => isAmount(table, part) && block.columns.has(part));
    return (
      amounts.length > 0 &&
      // A vehicle that takes half of every deal is as much as the others together, and has a name.
      !isKnownName(block.heading, block.name, file) &&
      amounts.every((part) => {
        const column = block.columns.get(part);
        return (
          column !== undefined && addsUp(table, column, under(others, part), ofNobody(part), false)
        );
      })
    );
  };
  const sums = blocks.names.filter(isSum);
  const names = blocks.names.filter((block) => !sums.includes(block));

  const beside: Beside[] = sums.map(({ name, at, columns }) => ({
    is: 'a sum',
    text: name,
    at,
    columns: new Map([...columns].map(([part, column]) => [column, part])),
  }));
  for (const [column, part] of twins) {
    if (isRatio(part)) continue;
    const at = parseCellReference(column.cell);
    if (!isAmount(table, part) || at === null) return null;
    if (!addsUp(table, column, under(names, part), ofNobody(part), true)) return null;
    beside.push({ is: 'a sum', text: column.heading.text, at, columns: new Map([[column, part]]) });
  }
  if (beside.length === 0) return blocks;
  if (names.length < 2) return null;
  const aside = new Set(beside.flatMap(({ columns }) => [...columns.keys()]));
  const isRead = (column: TableColumn): boolean => !aside.has(column);
  return {
    ...blocks,
    names,
    parts: parts.flatMap((part) => {
      const columns = part.columns.filter(isRead);
      return columns.length === 0 ? [] : [Object.assign(part, { columns })];
    }),
    shared: new Map([...blocks.shared].filter(([column]) => isRead(column))),
    beside: [...blocks.beside, ...beside],
  };
}
