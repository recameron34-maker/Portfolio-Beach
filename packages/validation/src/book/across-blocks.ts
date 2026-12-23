import { cellReference, parseCellReference } from '@pb/xlsx';
import { normalizeName } from '../linking.js';
import { isCheck, isSum } from './across-parts.js';
import { namedAt } from './columns.js';
import { headingUnder, knownHeading, readHeading, wordsBeside } from './headings.js';
import type { Heading } from './headings.js';
import type { GridTable, Place, SaidOver, TableColumn } from './table.js';
import { canBeName, namesNobody, partiesUnder } from './whose.js';

/*
 * How a table with several columns under each name is built (decision 0041, D51): which row of its
 * headings holds the names, which columns are under each of them, and what stands under all of
 * them alike. "Cost" can stand under the vehicle or over it, and a quarter end between the two:
 * the names are taken out of the headings, and what is left says what the figures are.
 */

/** A name over several columns. */
export interface Block {
  name: string;
  at: Place;
  heading: Heading;
  columns: ReadonlyMap<Part, TableColumn>;
  /** The currency its columns say, where the other names have another. */
  currency: SaidOver<string> | null;
}

/** What stands under several names alike: one figure, one date or one label of each. */
export interface Part {
  heading: Heading;
  /** Where the first of them says what it is. */
  cell: string;
  /** Its columns, one for each name that has it. */
  columns: readonly TableColumn[];
}

/** Columns under a word that is no name, with the figure each of them is where the names have it too. */
export interface Beside {
  is: 'a sum' | 'a check' | 'of nobody';
  text: string;
  at: Place;
  columns: ReadonlyMap<TableColumn, Part | null>;
}

/** What the headings of a table are made of, once it is known in which row its names stand. */
export interface Blocks {
  names: readonly Block[];
  parts: readonly Part[];
  /** The columns that say something of a whole row, by the heading they have without the names. */
  shared: ReadonlyMap<TableColumn, Heading>;
  beside: readonly Beside[];
  /** Columns of whole rows that are what stands under the names as well: the row's own "Cost". */
  twins: ReadonlyMap<TableColumn, Part>;
  /** What stands beside the names and says what they are: "Vehicle" over "Company". */
  called: readonly string[];
  /** The table without its title, where that is the first of the names. */
  around: GridTable;
}

/* ---- The words over a column ---- */

/** One of the words over a column, and the cell it stands in. */
interface Word {
  text: string;
  at: Place;
}
interface Headed {
  column: TableColumn;
  words: readonly Word[];
}

/** The cell a word over a column stands in: the nearest one that is not empty, to the left first. */
function placeOver(
  { grid, header }: GridTable,
  text: string,
  from: number,
  column: number,
): Place | null {
  const isIt = (row: number, at: number): boolean =>
    readHeading(grid.rows[row]?.[at]?.text ?? '').text === text;
  for (let row = from; row < header; row += 1) {
    const cells = grid.rows[row] ?? [];
    let left = column;
    while (left > 0 && (cells[left]?.kind ?? 'empty') === 'empty') left -= 1;
    if (isIt(row, left)) return { row, column: left };
    // A date typed over the middle of its columns stands behind the first of them.
    const right = cells.findIndex((_, at) => at > column && isIt(row, at));
    if (right >= 0) return { row, column: right };
  }
  return null;
}

/** The words over a column from the top, the ones of its own heading last. */
function wordsOver(table: GridTable, { index, heading, cell }: TableColumn): Word[] {
  const own = parseCellReference(cell);
  if (heading.text === '' || own === null) return [];
  const words: Word[] = [];
  let from = table.headerTop;
  for (const text of heading.groups ?? []) {
    const at = placeOver(table, text, from, index);
    if (at === null) return [];
    words.push({ text, at });
    from = at.row + 1;
  }
  const { text } = readHeading(table.grid.rows[own.row]?.[own.column]?.text ?? '');
  return [...words, { text, at: own }];
}

/** What some words over a column say together, the innermost the most. */
function headingOf(words: readonly Word[]): Heading {
  const [own, ...above] = [...words].reverse();
  return above.reduce<Heading>(
    (under, { text }) => headingUnder(text, under),
    readHeading(own?.text ?? ''),
  );
}

/**
 * The columns of a table with the words over each. The word over the first column of all is taken
 * for a title of the table, and where it stands over the columns beside it too it is their name.
 */
function headed(table: GridTable): { all: Headed[]; around: GridTable } {
  const { corner } = table;
  const all = table.columns.map((column) => ({ column, words: wordsOver(table, column) }));
  const isCorner = ({ at }: Word): boolean => at.row === corner?.row && at.column === corner.column;
  const word = all.flatMap(({ words }) => words.slice(0, -1).filter(isCorner))[0];
  if (word === undefined) return { all, around: table };
  return {
    all: all.map((one) =>
      one.column.index === corner?.column ? { ...one, words: [word, ...one.words] } : one,
    ),
    around: { ...table, corner: undefined },
  };
}

/* ---- The names, and what stands under them ---- */

/** The name a heading is, without the unit and the currency it says its amounts are in. */
export const nameIn = (heading: Heading): string =>
  heading.unit === null && heading.currency === null ? heading.text : wordsBeside(heading);

/** Whether some words over columns can be a name. A year can be a part of it: "Co-Invest 2021". */
const isNameLike = (heading: Heading): boolean =>
  heading.core !== '' &&
  heading.yearless === null &&
  (heading.period === null || heading.isYear) &&
  canBeName(heading);

/** A column under some words, what it is without them, and the cell that says so. */
interface Under {
  column: TableColumn;
  heading: Heading;
  cell: string;
}
interface Grouped {
  over: Word;
  heading: Heading;
  under: Under[];
}

/** What a column is, whoever it is of. */
function keyOf(heading: Heading, hasCurrency: boolean): string {
  const { core, percent, multiple, period, yearless, flags, currency } = heading;
  const how = [percent, multiple, period, yearless, [...flags].sort()];
  return JSON.stringify([core, ...how, hasCurrency ? currency : null]);
}

/** How the columns under the names are told apart, or null where two under one name are the same. */
function tellApart(names: readonly Grouped[]): ((heading: Heading) => string) | null {
  // "Cost (EUR)" and "Cost (USD)" under one name are two figures, and one where each name has its own.
  for (const hasCurrency of [false, true]) {
    const by = (heading: Heading): string => keyOf(heading, hasCurrency);
    const isClear = ({ under }: Grouped): boolean =>
      new Set(under.map(({ heading }) => by(heading))).size === under.length;
    if (names.every(isClear)) return by;
  }
  return null;
}

/** One value where all have the same one; undefined where they differ. */
function oneOf<T>(values: readonly T[]): T | undefined {
  const [first, ...others] = new Set(values);
  return others.length === 0 ? first : undefined;
}

/** What stands under several names, by what tells it apart; null where a figure has two units. */
function partsOf(
  names: readonly Grouped[],
  by: (heading: Heading) => string,
): Map<string, Part> | null {
  const found = new Map<string, Under[]>();
  for (const { under } of names)
    for (const one of under) {
      const key = by(one.heading);
      found.set(key, [...(found.get(key) ?? []), one]);
    }
  const parts = new Map<string, Part>();
  for (const [key, under] of found) {
    const columns = under.map(({ column }) => column);
    const unit = oneOf(columns.map(({ heading }) => heading.unit));
    const [first] = under;
    if (unit === undefined || first === undefined) return null;
    const currency = oneOf(columns.map(({ heading }) => heading.currency)) ?? null;
    parts.set(key, { heading: { ...first.heading, unit, currency }, cell: first.cell, columns });
  }
  return parts;
}

/** The currency the columns of a name say, where it is not that of every name. */
function currencyOf(
  under: readonly Under[],
  partOf: (one: Under) => Part | undefined,
): SaidOver<string> | null {
  const own = under.find(
    (one) =>
      one.column.heading.currency !== null &&
      partOf(one)?.heading.currency !== one.column.heading.currency,
  )?.column;
  if (own === undefined) return null;
  return { named: own.heading.currency, words: namedAt(own), cell: own.cell };
}

/** The rows the words over the columns of a table stand in, from the top. */
export const levelsOf = ({ headerTop, header }: GridTable): number[] =>
  Array.from({ length: header - headerTop + 1 }, (_, i) => headerTop + i);

/**
 * What a table is made of when its names stand in one row of the headings, or null where that row
 * holds no two names with a figure they share.
 */
export function blocksAt(table: GridTable, level: number): Blocks | null {
  const { all, around } = headed(table);
  const shared = new Map<TableColumn, Heading>();
  const called = new Set<string>();
  const besides = new Map<string, Grouped & { is: Beside['is'] }>();
  const named = new Map<string, Grouped>();
  const add = <T extends Grouped>(to: Map<string, T>, key: string, one: T): void => {
    const own = to.get(key);
    if (own === undefined) to.set(key, one);
    else own.under.push(...one.under);
  };
  for (const { column, words } of all) {
    const over = words.find(({ at }) => at.row === level);
    const rest = words.filter((one) => one !== over);
    if (over === undefined || rest.length === 0) {
      shared.set(column, column.heading);
      continue;
    }
    const { text } = over;
    const heading = readHeading(text);
    const own = headingOf(rest);
    const cell = cellReference((rest.at(-1) ?? over).at);
    const one = { over, heading, under: [{ column, heading: own, cell }] };
    const isKnown = knownHeading(heading) !== null;
    if (isCheck(text)) add(besides, text, { ...one, is: 'a check' });
    else if (isSum(text)) add(besides, text, { ...one, is: 'a sum' });
    else if (!isKnown && namesNobody(text)) add(besides, text, { ...one, is: 'of nobody' });
    else if (isNameLike(heading)) add(named, normalizeName(nameIn(heading)), one);
    else {
      const areBoth = partiesUnder(heading).length > 0 && partiesUnder(own).length > 0;
      shared.set(column, areBoth ? own : column.heading);
      if (areBoth) called.add(text);
    }
  }

  const by = tellApart([...named.values()]);
  if (by === null) return null;
  const count = new Map<string, number>();
  for (const { under } of named.values())
    for (const { heading } of under) count.set(by(heading), (count.get(by(heading)) ?? 0) + 1);
  // "Key dates" over "Signing" and "Closing" stands beside the names and has nothing they have.
  const isName = ({ under }: Grouped): boolean =>
    under.some(({ heading }) => (count.get(by(heading)) ?? 0) > 1);
  const names = [...named.values()].filter(isName);
  for (const { under } of [...named.values()].filter((one) => !isName(one)))
    for (const { column } of under) shared.set(column, column.heading);
  const parts = partsOf(names, by);
  if (names.length < 2 || parts === null) return null;
  const partOf = ({ heading }: Under): Part | undefined => parts.get(by(heading));
  return {
    names: names.map(({ over, heading, under }) => ({
      name: nameIn(heading),
      at: over.at,
      heading,
      columns: new Map(
        under.flatMap((one): [Part, TableColumn][] => {
          const part = partOf(one);
          return part === undefined ? [] : [[part, one.column]];
        }),
      ),
      currency: currencyOf(under, partOf),
    })),
    parts: [...parts.values()],
    shared: new Map([...shared].sort(([a], [b]) => a.index - b.index)),
    beside: [...besides.values()].map(({ is, over, under }) => ({
      is,
      text: over.text,
      at: over.at,
      columns: new Map(under.map((one) => [one.column, partOf(one) ?? null])),
    })),
    twins: new Map(
      [...shared].flatMap(([column, heading]) => {
        const part = parts.get(by(heading));
        return part === undefined ? [] : [[column, part] as const];
      }),
    ),
    called: [...called],
    around,
  };
}
