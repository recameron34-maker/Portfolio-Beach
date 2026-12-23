import { filtersOf } from '@pb/contracts';
import type { ListAddress, ListFilterKind, ListName, ValueKind } from '@pb/contracts';
import type { FileValue, TableRows } from '@pb/report-engine';
import { formatDate, formatMonthYear, irrDisplay, labelOf, MISSING } from './format.js';

export type { TableRows } from '@pb/report-engine';

/*
 * A table as a file (decision 0041, D31). Beside its cells a table says what its columns hold, once
 * for the file: the heading as the page has it, what kind of value stands under it, and the value
 * itself as the API gave it, so a figure is a number in the file and to the cent, where the page
 * shows it in millions.
 */

/**
 * Null is a value that is not on record, and so is the sign the pages have for one. Words in a
 * column of figures stay words ("NM").
 */
type Value = string | number | null | undefined;
/** A value of its own kind, in a table whose rows are figures of several kinds. */
export interface OfKind {
  kind: ValueKind;
  value: Value;
}
export const as = (kind: ValueKind, value: Value): OfKind => ({ kind, value });

export type FileColumn<Row> = readonly [
  heading: string,
  kind: ValueKind,
  of: (row: Row) => Value | OfKind,
];
/**
 * Why a table has no file of its own. The last one: the audit trail keeps how many rows were taken,
 * and it is read by some who may open the page and are not shown each of them.
 */
export interface NoFile {
  none:
    | 'a form'
    | 'the facts of one record'
    | 'a file shown on the page'
    | 'the words of a chart'
    | 'how something works'
    | 'kept by the site and not by the book'
    | 'how many there are is not for every reader';
}

export interface TableFile {
  list: ListName;
  /** What the file is called where the name of the list is too wide: the kind of a list of records. */
  title?: string | undefined;
  /** Every row under the filters, not the ones on the page alone, in the page's order. */
  read: () => Promise<TableRows>;
  /** The filters as the address has them, which is how the audit trail keeps them. */
  filters: Readonly<Record<string, string>>;
  /** The same in words, for the first sheet: "Vehicle", "Sample Beach Co-Invest I". */
  narrowed: readonly (readonly [label: string, words: string])[];
  /** The date the figures are as of; left out where a list has none. */
  asOf?: string | null | undefined;
}

const asText = (value: Value): string | null =>
  value === null || value === undefined || value === '' || value === MISSING ? null : String(value);
const valueOf = (kind: ValueKind, said: Value | OfKind): FileValue =>
  typeof said === 'object' && said !== null
    ? { kind: said.kind, value: asText(said.value) }
    : { kind, value: asText(said) };

/** An IRR in full, or "NM" where the pages say that it means nothing. */
export const irrValue = (row: {
  grossIrr: string | null;
  irrFlag: string | null;
}): string | null => (irrDisplay(row) === 'NM' ? 'NM' : row.grossIrr);

/**
 * The file of a table: its columns, or how all of its rows decide them, and its rows or what reads
 * every one of them.
 */
export function tableFile<Row>(
  list: ListName,
  columns: readonly FileColumn<Row>[] | ((all: readonly Row[]) => readonly FileColumn<Row>[]),
  rows: readonly Row[] | (() => Promise<readonly Row[]>),
  {
    title,
    filters = {},
    narrowed = [],
    asOf,
  }: Partial<Pick<TableFile, 'title' | 'filters' | 'narrowed' | 'asOf'>> = {},
): TableFile {
  return {
    list,
    title,
    read: async () => {
      const all = typeof rows === 'function' ? await rows() : rows;
      const held = typeof columns === 'function' ? columns(all) : columns;
      return {
        // A spreadsheet shows a time without its zone, so the heading says it.
        columns: held.map(([heading, kind]) => [
          kind === 'moment' ? `${heading} (UTC)` : heading,
          kind,
        ]),
        lines: all.map((row) => held.map(([, kind, of]) => valueOf(kind, of(row)))),
      };
    },
    filters,
    narrowed,
    asOf,
  };
}

/** What a page calls the values of its filters. */
export type FilterNames<L extends ListName> = {
  [K in keyof ListAddress<L>]?: (value: NonNullable<ListAddress<L>[K]>) => string | undefined;
};

/** Every filter of an address is words under its key, whichever list it belongs to. */
const inAddress = (address: object): Readonly<Record<string, string>> =>
  address as Readonly<Record<string, string>>;

/** What a list is narrowed by, for its file: as the address has it and in words. */
export const underFilters = <L extends ListName>(
  list: L,
  address: ListAddress<L>,
  names?: FilterNames<L>,
): Pick<TableFile, 'filters' | 'narrowed'> => ({
  filters: inAddress(address),
  narrowed: filterWords(list, address, names),
});

/** How a value of each kind is told where the page has no name for it; the others stand as they are. */
const TOLD: Partial<Record<ListFilterKind, (value: string) => string>> = {
  date: formatDate,
  month: (month) => formatMonthYear(`${month}-01`),
  code: labelOf,
};

/**
 * The filters of an address in words. `names` says what the page calls a value: a vehicle by its
 * name, a state by its word. One it does not name is told as it is: a date, a code of the taxonomy.
 */
export function filterWords<L extends ListName>(
  list: L,
  address: ListAddress<L>,
  names: FilterNames<L> = {},
): (readonly [label: string, words: string])[] {
  return Object.entries(filtersOf(list)).flatMap(([key, { label, kind }]) => {
    const value = inAddress(address)[key];
    if (value === undefined) return [];
    const named = (names as Readonly<Record<string, (value: string) => string | undefined>>)[key];
    return [[label, named?.(value) ?? TOLD[kind]?.(value) ?? value] as const];
  });
}
