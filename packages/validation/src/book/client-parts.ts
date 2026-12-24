import type { BookFinding } from '@pb/contracts';
import { normalizeName } from '../linking.js';
import type { ReadByFigure } from './by-figure.js';
import { isClientLike } from './client-names.js';
import { columnWords, isMoney, placeOf, placesOf } from './columns.js';
import { contentsOf, mostAre } from './contents.js';
import type { Heading } from './headings.js';
import { nameByContents } from './identity.js';
import { bookField } from './kinds.js';
import type { FileNames } from './names.js';
import { withPlanned } from './planned.js';
import { cellsHeld, whyLeftOut } from './read-table.js';
import { recognizeTable } from './recognize-table.js';
import type { ColumnUse, Recognition, SheetContext } from './recognize.js';
import { columnsRead } from './rows.js';
import { inSentence, say } from './say.js';
import { entryOfSheet } from './sheet-entry.js';
import { titlesOver } from './table.js';
import type { GridTable, TableColumn } from './table.js';
import { laidOut } from './turn.js';
import type { Laid } from './turn.js';
import { partyUnder } from './whose.js';
import type { Party } from './whose.js';
import { notRead, unread } from './wide.js';

/*
 * The part of each client in an investment (decision 0041, D51). The book keeps what a vehicle has
 * in an investment, and what a client has committed to a vehicle. How a deal is shared out among
 * the clients is neither: read as commitments, a client would have promised a vehicle what it has
 * in every one of its deals, and read as holdings, one company would be held once for each client.
 * A vehicle with one deal alone is the other way round: what its clients have in the deal is what
 * they committed to it. And a vehicle of one client can say whose it is on each of its holdings.
 */

const KEPT_OF_A_VEHICLE =
  'The book keeps what a vehicle has in an investment and not the part of each client';

/** The columns of a table that name the client and the investment each row is of. */
export interface ClientParts {
  clients: TableColumn;
  investments: TableColumn;
}

/** What the rows of a table are read as. */
type ReadAs = Pick<Recognition, 'kind' | 'columns'>;

/** The columns by whose names stand in them, the first of each. */
function columnsBy(
  table: GridTable,
  { kind, columns }: ReadAs,
  names: FileNames,
): (...parties: Party[]) => TableColumn | null {
  const contents = contentsOf(table);
  const isClient = (name: string): boolean => isClientLike(name) || names.has('client', name);
  const parties = table.columns.map((column) => {
    // "Investor" stands over our own vehicles as well: they invest in a company.
    const field = columns.find((use) => use.column.index === column.index)?.field ?? null;
    if (kind !== null && field === 'vehicle') return field;
    const texts = contents.get(column.index)?.texts ?? new Set<string>();
    const party = partyUnder(column.heading, texts, names);
    const isBare = party === null && column.heading.text === '';
    return isBare && mostAre(texts, isClient) ? 'client' : party;
  });
  return (...wanted) => {
    const at = parties.findIndex((party) => party !== null && wanted.includes(party));
    return table.columns[at] ?? null;
  };
}

/**
 * Whether the rows of a table each give what one client has in one investment. `read` is what they
 * would be read as: a payment, an account and a commitment to a fund can be of one client.
 */
export function clientParts(table: GridTable, read: ReadAs, names: FileNames): ClientParts | null {
  const { kind } = read;
  const isPromise = kind === 'client_commitment';
  if (kind !== null && !isPromise && bookField(kind, 'client') !== undefined) return null;
  const by = columnsBy(table, read, names);
  const clients = by('client');
  const investments = by('company', 'fund');
  if (clients === null || investments === null) return null;
  const vehicles = by('vehicle');

  const seen = new Map<string, Set<string>>();
  const last = { investment: '', vehicle: '' };
  for (let row = table.header + 1; row < table.end; row += 1) {
    const textIn = (column: TableColumn | null): string =>
      column === null ? '' : normalizeName(table.grid.rows[row]?.[column.index]?.text ?? '');
    // A name is often given once, over the clients that share the investment.
    last.investment = textIn(investments) || last.investment;
    last.vehicle = textIn(vehicles) || last.vehicle;
    const client = textIn(clients);
    if (table.repeats.has(row) || client === '' || last.investment === '') continue;
    // What the clients committed is of a vehicle, and anything else of an investment.
    const [of, one] = isPromise
      ? [last.vehicle, last.investment]
      : [`${last.vehicle}\n${last.investment}`, client];
    seen.set(of, (seen.get(of) ?? new Set()).add(one));
  }
  return [...seen.values()].some(({ size }) => size > 1) ? { clients, investments } : null;
}

const OF_ONE_CLIENT = 'it is the part of one client';
/** What a sheet is known for that gives the part of each client, and is not read. */
export const CLIENT_PARTS = 'client_parts';

/** What to say of such a table, with the names across where it has a column for each client. */
export const partsNotRead = (
  { clients }: ClientParts,
  across: Pick<OfClients, 'has' | 'which'> | null,
): BookFinding =>
  across === null
    ? say(
        CLIENT_PARTS,
        'warning',
        `Each row gives what one client has in an investment: ${placeOf(clients)} names the clients. ${KEPT_OF_A_VEHICLE}, so nothing on it is read. With one row for each investment, its clients added up, it can be read.`,
        null,
        clients.cell,
      )
    : say(
        CLIENT_PARTS,
        'warning',
        `It has ${across.has} for each client (${across.which}). ${KEPT_OF_A_VEHICLE}, so nothing on it is read. With a column for the total of each investment it can be read.`,
        null,
        clients.cell,
      );

/** What becomes of a list with a row for each client of each investment; null for every other sheet. */
export function partsOfClients(
  table: GridTable,
  recognition: Recognition,
  context: SheetContext,
  names: FileNames,
): Recognition | null {
  // Whoever says what the rows are, or what a column holds, has looked at the sheet.
  if (context.kind !== undefined || Object.keys(context.given ?? {}).length > 0) return null;
  const parts = recognition.kind === null ? null : clientParts(table, recognition, names);
  return parts === null ? null : notRead(table, null, partsNotRead(parts, null));
}

/** A table with a column for each client, or several, once it is taken apart. */
export interface OfClients {
  table: GridTable;
  /** The end of its rows, where a second table stands under them. */
  end: number;
  /** The columns with the part of each client. */
  parts: readonly TableColumn[];
  /** The ones with what all the clients come to, each with the heading of its figure. */
  sums: ReadonlyMap<TableColumn, Heading>;
  /** The columns that say something of the whole row, as they are read. */
  others: ReadonlyMap<TableColumn, TableColumn>;
  /** How many columns each client has: "a column". */
  has: string;
  /** The names across, with the column of each. */
  which: string;
  /** The cell of the first of them. */
  cell: string;
  /** What says which figure one sum is, to follow it: ", as the title in A1 says". */
  why: string;
  /** What a person said of the columns, by their letters. */
  given: Readonly<Record<string, string | null>>;
  /** The rows that were left out before, zero-based, with the reason of each. */
  left: readonly (readonly [row: number, reason: string])[];
  titles: readonly string[];
  /** What else there is to say. */
  notes: readonly BookFinding[];
}

/**
 * Reads such a table by what all the clients come to: that is what the vehicle has. Null where the
 * sums are no amount of what the rows are.
 */
export function readTheWhole(
  { table, end, parts, sums, others, has, which, cell, why, given, left, titles, notes }: OfClients,
  context: SheetContext,
  names: FileNames,
): ReadByFigure | null {
  const readAs = new Map(
    table.columns.flatMap((column): [TableColumn, TableColumn][] => {
      const heading = sums.get(column);
      const as = heading === undefined ? others.get(column) : { ...column, heading };
      return as === undefined ? [] : [[column, as]];
    }),
  );
  const own = [...readAs.values()];
  const leftOut = new Set((context.choice?.leaveOut ?? []).map((row) => row - 1));
  const rows: Laid[] = [];
  for (let row = table.header + 1; row < end; row += 1)
    if (!table.repeats.has(row) && !leftOut.has(row))
      rows.push({
        row,
        cells: new Map(own.map(({ index }) => [index, { at: { row, column: index } }])),
      });
  const whole = { ...laidOut(table, own, rows), titles: titlesOver(table) };
  const known = nameByContents(whole, recognizeTable(whole, { ...context, given }), names);
  const found = withPlanned(whole, known, table);
  const { kind } = found;
  if (kind === null) return null;
  const useOf = ({ index }: TableColumn): ColumnUse | undefined =>
    found.columns.find((use) => use.column.index === index);
  const figures = [...sums.keys()].flatMap((column) => {
    const field = bookField(kind, useOf(column)?.field ?? '');
    return field !== undefined && isMoney(field) ? [field] : [];
  });
  const [figure, another] = figures;
  const [sum, more] = [...sums.keys()];
  if (figure === undefined || sum === undefined) return null;
  const read =
    more === undefined
      ? `${columnWords(sum)} is read for them all, as the ${inSentence(figure.label)}${another === undefined ? why : ''}`
      : `${placesOf([...sums.keys()])} are read for them all`;
  const layout = say(
    'by_name',
    'note',
    `It has ${has} for each client (${which}). ${KEPT_OF_A_VEHICLE}, so ${read}.`,
    null,
    cell,
  );
  const said = table.columns.flatMap((column) => {
    const held = cellsHeld(table, column);
    if (parts.includes(column)) return [whyLeftOut(unread(column, OF_ONE_CLIENT), held)];
    const use = useOf(column);
    return use?.field === null ? [whyLeftOut(use, held)] : [];
  });
  const taken = new Set(rows.map(({ row }) => row));
  return {
    recognition: {
      ...found,
      columns: columnsRead(found.columns),
      notes: [layout, ...said, ...notes, ...(found.notes ?? [])],
    },
    turned: {
      table: whole,
      facts: (around) => ({ ...around, titles: [...titles] }),
      entry: (sheet) =>
        entryOfSheet(sheet, {
          table,
          together: whole,
          left: left.filter(([row]) => !taken.has(row)),
          readAs: (column) => readAs.get(column),
        }),
    },
  };
}
