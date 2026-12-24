import { D } from '@pb/calc';
import { givenAlready, isMoney, whyNoRecord } from './columns.js';
import { contentsOf } from './contents.js';
import { knownHeading, readHeading, wordsBeside } from './headings.js';
import type { Heading } from './headings.js';
import { bookField } from './kinds.js';
import { amountIn } from './ledger-form.js';
import type { FileNames } from './names.js';
import type { ColumnUse, Recognition } from './recognize.js';
import { listed, say } from './say.js';
import { rowAt } from './table.js';
import type { GridTable, TableColumn } from './table.js';
import { isVehicleName } from './whose.js';
import { notRead } from './wide.js';

/*
 * A sheet that gives the same figure of an investment more than once side by side (decision 0041,
 * D7): a column for each vehicle, or "Cost" and "FMV" again under the name of the next one. One
 * row of it is several records, and its first group alone is a part of the book that looks like
 * all of it. It is known by the names, from the rest of the file or by their form, or by figures
 * that differ under words nothing here knows, and is not read.
 */

/** The columns of figures that stand for a vehicle or a client, by its own name or the one over it. */
function columnsOfParties(
  table: GridTable,
  isParty: (heading: Heading) => boolean,
): { column: TableColumn; name: string }[] {
  const contents = contentsOf(table);
  return table.columns.flatMap((column) => {
    const { heading, index } = column;
    const { filled = 0, numbers = 0 } = contents.get(index) ?? {};
    if (heading.text === '' || numbers * 2 <= filled) return [];
    const over = heading.groups?.find((group) => isParty(readHeading(group)));
    if (over !== undefined) return { column, name: over };
    // A name can stand under a date, and beside one it is part of what the column is called.
    const isOwn = heading.period === null || (heading.groups ?? []).length > 0;
    if (!isOwn || !isParty(heading)) return [];
    return { column, name: heading.period === null ? heading.text : wordsBeside(heading) };
  });
}

/** A sheet with a column for each vehicle, or each client, or with several for each. */
export function recognizeByParty(table: GridTable, names: FileNames): Recognition | null {
  for (const party of ['vehicle', 'client'] as const) {
    const all = columnsOfParties(table, (heading) => {
      const name = wordsBeside(heading);
      const isLike = party === 'vehicle' && isVehicleName(heading, name);
      return names.has(party, name) || (knownHeading(heading) === null && isLike);
    });
    const own = all.filter(({ name }, i) => all.findIndex((one) => one.name === name) === i);
    if (own.length < 2) continue;
    const shown = own.slice(0, 3).map(({ column: { letter }, name }) => `${letter} "${name}"`);
    const which = own.length > 3 ? `${shown.join(', ')} and ${own.length - 3} more` : listed(shown);
    const has = own.length === all.length ? 'a column' : 'columns';
    const none = whyNoRecord(
      table,
      all.map(({ column }) => column),
    );
    const one = party === 'vehicle' ? 'investment in a vehicle' : 'commitment of a client';
    return notRead(
      table,
      null,
      say(
        'by_party',
        'warning',
        `It has ${has} for each ${party} (${which}), and ${
          none ??
          `is not read yet: this portal takes one row for each ${one}. Give each ${party} its own rows, with a column that names the ${party}.`
        }`,
      ),
    );
  }
  return null;
}

/** A column that gives a figure another one gives already, and the first row where the two differ. */
interface Twice {
  read: ColumnUse;
  other: ColumnUse;
  row: number;
}

/** Whether two columns of a figure are in one currency and one unit, so that they can be compared. */
function areAlike(one: ColumnUse, two: ColumnUse): boolean {
  const [a, b] = [one.column.heading, two.column.heading];
  return (
    one.twin === undefined &&
    two.twin === undefined &&
    a.unit === b.unit &&
    a.currency === b.currency &&
    a.flags.has('local') === b.flags.has('local')
  );
}

/**
 * The first row on which a column has an amount that another does not have; null when there is
 * none. What is taken off elsewhere is the same with a minus: "(Less contributions)".
 */
function firstApart(table: GridTable, read: TableColumn, other: TableColumn): number | null {
  let first: number | null = null;
  let isTurned = true;
  for (let row = table.header + 1; row < table.end; row += 1) {
    if (table.repeats.has(row)) continue;
    const [taken, left] = [read, other].map(({ index }) => amountIn(table.grid.rows[row]?.[index]));
    if (typeof left !== 'string') continue;
    const [one, two] = [D(typeof taken === 'string' ? taken : '0'), D(left)];
    if (!one.eq(two)) first ??= row;
    isTurned &&= one.eq(two.negated());
    if (first !== null && !isTurned) return first;
  }
  return null;
}

/** The amounts of a table that are left out for another column of the same figure, and are no copy of it. */
function givenTwice(table: GridTable, { kind, columns }: Recognition): Twice[] {
  if (kind === null) return [];
  return columns.flatMap((other) => {
    const field = bookField(kind, other.second?.field ?? '');
    if (other.field !== null || field === undefined || !isMoney(field)) return [];
    const read = columns.find((use) => use.field === field.key && use.of === other.of);
    if (read === undefined || read.strength === 'given' || !areAlike(read, other)) return [];
    // A part of a figure, or the figure of an earlier date, is left out for that and may differ.
    if (other.reason !== givenAlready(kind, read.column, field.key)) return [];
    const row = firstApart(table, read.column, other.column);
    return row === null ? [] : { read, other, row: rowAt(table, row) };
  });
}

/** What the words over a column say of its figures that is no date and no side, or ''. */
const wordsOver = ({ groups = [] }: Heading): string =>
  groups
    .filter((group) => {
      const { core, flags, period, yearless } = readHeading(group);
      return core !== '' && flags.size === 0 && period === null && yearless === null;
    })
    .join(' ');

/** A sheet that gives its figures again under other words, when nothing says what those are of. */
export function recognizeByGroup(table: GridTable, recognition: Recognition): Recognition | null {
  for (const { read, other } of givenTwice(table, recognition)) {
    const [first, again] = [read, other].map(({ column }) => wordsOver(column.heading));
    if (first === undefined || again === undefined || first === again) continue;
    if (first === '' || again === '') continue;
    const from = (words: string): string => {
      const column = table.columns.find(({ heading }) => wordsOver(heading) === words);
      return `"${words}" (from column ${column?.letter ?? ''})`;
    };
    return notRead(
      table,
      null,
      say(
        'by_group',
        'warning',
        `The same figures stand under ${from(first)} and again under ${from(again)}. A row of this portal keeps one of each, so the sheet is not read yet. Give each its own rows, with a column that says which it is.`,
      ),
    );
  }
  return null;
}

/** A reading in which a column that is no copy of the one read in its place says so. */
export function withDifferences(table: GridTable, recognition: Recognition): Recognition {
  const twice = new Map(givenTwice(table, recognition).map(({ other, row }) => [other, row]));
  if (twice.size === 0) return recognition;
  const columns = recognition.columns.map((use) => {
    const row = twice.get(use);
    return row === undefined ? use : { ...use, differs: row };
  });
  return { ...recognition, columns };
}
