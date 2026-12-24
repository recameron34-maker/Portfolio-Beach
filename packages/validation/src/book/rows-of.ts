import {
  contentsOf,
  isCompanyLike,
  isFundLike,
  isOurs,
  isVehicleLike,
  mostAre,
} from './contents.js';
import type { Contents } from './contents.js';
import { isName } from './corner.js';
import { countryOf } from './countries.js';
import { DATED_KINDS } from './figures.js';
import { wordsOf } from './heading-key.js';
import { OF_NO_INVESTMENT, SAYS_HOW_SHOWN } from './heading-words.js';
import { EITHER_INVESTMENT, fieldsOfHeading, headingKey, isWordOfHeadings } from './headings.js';
import type { Heading } from './headings.js';
import { BOOK_KIND_ORDER } from './kinds.js';
import { lineOver } from './line-over.js';
import { isTotalName } from './rows.js';
import { listed } from './say.js';
import { groupedBy, IDENTITY } from './sections.js';
import { factsAround, trustOf } from './sheet-facts.js';
import type { GridTable, TableColumn } from './table.js';
import { termOf, wordsOfList } from './terms.js';
import type { TermLists } from './terms.js';
import { WHAT_IT_IS, isHowFar } from './title-words.js';

/*
 * What the rows of a table are when no column names an investment (decision 0041, D51): sums by
 * sector, by region or by vehicle, currencies, the customers of a company, the parts of a piece of
 * work. Such a table has the figures of a book under the headings of a book, and only the words
 * beside them say that no row of it is an investment.
 */

/** What a row is, by the field its column would give a record, as the middle of a sentence has it. */
const SUMMED_BY: Readonly<Record<string, string>> = {
  vehicle: 'vehicle',
  client: 'client',
  sponsor: 'sponsor',
  sector: 'sector',
  geography: 'region',
  headOfficeCountry: 'country',
  strategy: 'strategy',
  dealType: 'type of deal',
  vehicleType: 'type of vehicle',
  vintage: 'vintage',
  stage: 'stage',
  tier: 'tier',
};
const CURRENCY = 'currency';
export const VEHICLE = 'vehicle';
export const CLIENT = 'client';
export const YEAR = 'year';
const byWord: ReadonlyMap<string, string> = new Map(
  OF_NO_INVESTMENT.flatMap(([words, what]) =>
    words.split('|').map((word): [string, string] => [headingKey(word), what]),
  ),
);

export type RowsOf =
  /** Each row adds up investments: by sector, by vehicle and sector. `first` is what the first column has. */
  | { is: 'sums'; by: string; first: string }
  /** Each row is a currency, so what stands beside it is a rate or a sum. */
  | { is: 'currencies' }
  /** The rows are types of cash flows, as a pivot table has them: "Capital call", "Dividend". */
  | { is: 'flows' }
  /** The rows are told apart by a column nobody knows the heading of: "Customer". */
  | { is: 'unknown'; column: TableColumn };

/** Whether a heading is over the names or the numbers of investments, for certain or loosely. */
const namesInvestments = (heading: Heading): boolean =>
  EITHER_INVESTMENT.has(heading.key) ||
  DATED_KINDS.some((kind) =>
    fieldsOfHeading(kind, heading).some(
      ({ field }) => field !== null && IDENTITY[kind].includes(field),
    ),
  );

/** Whether a name is one of our own vehicles for certain. A continuation vehicle can be an investment. */
const isOurVehicle = (name: string): boolean =>
  isOurs(name) && !/\b(?:cv|continuation|spv)\b/i.test(name);

/** Whether a list has our own vehicles and nothing else: beside the others one for a single company is ours. */
const areOurVehicles = (names: readonly string[]): boolean =>
  names.some(isOurVehicle) && names.every(isOurs);

/** The texts of a column that can be names: no total, and no part of the row before it. */
const namesAmong = ({ texts }: Contents): string[] =>
  [...texts].filter((text) => !isTotalName(text) && !/^(?:of which|thereof|incl)/i.test(text));

/** What a column without a heading tells the rows apart by, from its cells. */
export function byCells(contents: Contents, lists: TermLists): string | null {
  if (contents.currencies * 2 > contents.filled) return CURRENCY;
  const names = namesAmong(contents);
  if (names.length === 0) return null;
  const lines = names.map((name) => groupedBy(name, lists));
  for (const what of new Set(lines))
    if (what !== null && lines.filter((one) => one === what).length * 2 > names.length) return what;
  if (mostAre(names, (name) => countryOf(name) !== null)) return 'country';
  return names.length > 1 && areOurVehicles(names) ? VEHICLE : null;
}

/** The fields of every kind a heading can be over. */
const fieldsOf = (heading: Heading): string[] =>
  BOOK_KIND_ORDER.flatMap((kind) =>
    fieldsOfHeading(kind, heading).flatMap(({ field }) => field ?? []),
  );

/** What a column tells the rows apart by, from its heading; null when nothing knows it. */
function byHeading({ heading }: TableColumn, contents: Contents): string | null {
  const fields = fieldsOf(heading);
  if (fields.includes('currency')) return CURRENCY;
  // "Owner", "Account" and "Investor" are said of others too, and only the names tell that they are vehicles.
  const isVehicle = /\bvehicle\b/.test(heading.key) || mostAre(namesAmong(contents), isVehicleLike);
  if (isVehicle && fields.includes('vehicle')) return VEHICLE;
  const own = byWord.get(heading.core) ?? byWord.get(heading.key);
  if (own !== undefined) return own;
  const field = Object.keys(SUMMED_BY).find((key) => key !== 'vehicle' && fields.includes(key));
  return field === undefined ? null : (SUMMED_BY[field] ?? null);
}

/** Whether a column under a heading such as "Fund" names our own vehicles, each of them. */
const namesOurVehicles = ({ heading }: TableColumn, contents: Contents): boolean => {
  return areOurVehicles(namesAmong(contents)) && fieldsOf(heading).includes('vehicle');
};

/** Whether the names of a column are types of cash flows in good part: "Capital call", "Dividend". */
function areFlows(contents: Contents, lists: TermLists): boolean {
  const names = namesAmong(contents);
  const types = wordsOfList(lists, 'flow_type');
  const flows = names.filter((name) => termOf(name, types) !== null);
  return flows.length > 1 && flows.length * 5 >= names.length * 2;
}

/** Whether a name stands alone over the rows of a table that can be the investment they are of. */
function isUnderNames({ grid, header, end }: GridTable, column: number, lists: TermLists): boolean {
  for (let row = header + 1; row < end; row += 1) {
    const filled = (grid.rows[row] ?? []).filter(({ kind }) => kind !== 'empty');
    const text = grid.rows[row]?.[column]?.text ?? '';
    if (filled.length !== 1 || text === '' || isTotalName(text)) continue;
    const { name } = lineOver(text);
    if (isHowFar(name) || groupedBy(name, lists) !== null || isOurVehicle(name)) continue;
    if (isName(name) || isWrittenAsName(name)) return true;
  }
  return false;
}

/**
 * What the rows of a table are, from the columns beside its figures, or null when they can be
 * investments: a column or a line over them names those, a column without a heading can, or
 * nothing stands beside the figures.
 */
export function rowsOf(
  table: GridTable,
  beside: readonly TableColumn[],
  lists: TermLists,
): RowsOf | null {
  const all = contentsOf(table);
  const said: { column: TableColumn; by: string | null; names: number }[] = [];
  for (const column of beside) {
    const contents = all.get(column.index);
    const { filled = 0, numbers = 0, dates = 0, years = 0 } = contents ?? {};
    if (contents === undefined || filled === 0) continue;
    const isOfFigures = (numbers + dates) * 2 > filled;
    // "$m" over the names says what the amounts are in, and nothing of the names.
    const isHeaded = column.heading.core !== '';
    if (!isHeaded && isOfFigures) continue;
    if (areFlows(contents, lists)) return { is: 'flows' };
    const isOfOurs = isHeaded && namesOurVehicles(column, contents);
    if (isHeaded && !isOfOurs && namesInvestments(column.heading)) return null;
    const by = isOfOurs
      ? VEHICLE
      : isHeaded
        ? byHeading(column, contents)
        : byCells(contents, lists);
    if (!isHeaded && by === null) return null;
    if (isOfFigures && !((by === 'vintage' || by === YEAR) && years * 2 > filled)) continue;
    said.push({ column, by, names: namesAmong(contents).length });
  }
  const [first] = said;
  if (first === undefined || isUnderNames(table, first.column.index, lists)) return null;
  // Of columns nobody knows, the one with a word of its own on most rows says what they are.
  const unknown = said.filter(({ by }) => by === null).sort((a, b) => b.names - a.names)[0];
  if (unknown !== undefined && (unknown === first || unknown.names > first.names))
    return { is: 'unknown', column: unknown.column };
  const by = [...new Set(said.flatMap((one) => one.by ?? []))];
  if (by[0] === CURRENCY) return { is: 'currencies' };
  const sums = by.filter((what) => what !== CURRENCY);
  return { is: 'sums', by: listed(sums), first: sums[0] ?? '' };
}

/** Whether some words are written as a name, with one among them that heads nothing and says nothing of a sheet. */
function isWrittenAsName(text: string): boolean {
  const words = text.split(/\s+/);
  if (
    words.length > 6 ||
    !words.every((word) => /^(?:[\p{Lu}\d(&]|(?:and|of|the|de)$)/u.test(word))
  )
    return false;
  return words.some((word) => {
    const [key = ''] = wordsOf(word);
    if (/^(?:\d+|[ivx]+|q[1-4]|fy\d*)$/.test(key) || key.length < 2) return false;
    return !isWordOfHeadings(key) && !WHAT_IT_IS.has(key) && !SAYS_HOW_SHOWN.has(key);
  });
}

/** How far a name is to be trusted that only the name of the file has. */
const FILE = 2;
/**
 * The company or the sponsor's fund a table is of as a whole, from a label, a title or the tab. The
 * name of a file is no proof of one: it says what the file is as often as whose it is. A tab says
 * so in one word at times, "Alder" and "Travel" alike, which is why it is told apart.
 */
export function oneInvestment(
  table: GridTable,
  fileName: string,
): { value: string; isTab: boolean } | null {
  const { labelled, names } = factsAround(table, 'statement', fileName);
  const label = labelled.get('company') ?? labelled.get('fund');
  if (label !== undefined && !isOurVehicle(label.value))
    return { value: label.value, isTab: false };
  const found = names.find(
    (name) =>
      trustOf(name) < FILE &&
      !isOurVehicle(name.value) &&
      (isName(name.value) || isWrittenAsName(name.value)),
  );
  return found === undefined ? null : { value: found.value, isTab: trustOf(found) > 0 };
}

/** Whether a name can stand for the rows of a table that has none, wherever it is said. */
export const canTakeAName = (table: GridTable, fileName: string): boolean =>
  factsAround(table, 'statement', fileName).names.some(
    ({ value }) =>
      isCompanyLike(value) || (isFundLike(value) && !isOurs(value)) || !isVehicleLike(value),
  );
