import { z } from 'zod';
import type { RowKey } from '../take-back/tables.js';
import { keyOf } from '../take-back/tables.js';
import { linkName } from './tables.js';
import type { Link } from './tables.js';

/*
 * What a join did, as core.book_correction.moved keeps it (decision 0041 D39, migration 0095): by
 * the ids of rows, so that undoing it finds each of them again. Of a person it keeps no name, no
 * address and no title: the record that closed still has them.
 */

const ids = z.array(z.string());
/** The ids of rows by their table, or by the column of it that names a record. */
const byName = z.record(z.string(), ids);

export const moved = z.object({
  /** The rows that were given the record that stays. */
  links: byName,
  /** What both had: the rows that left the book. */
  doubled: byName,
  /** The other names that were added, by their table. */
  names: byName,
  /** How many other addresses the person had before. */
  addresses: z.number().int().min(0),
  /** The columns the record that stays took from the other, each with what it said before, as the text of its JSON. */
  took: z.record(z.string(), z.string().nullable()),
  /**
   * The company that stands for the fund that stays, whether it was written here, and those that
   * closed with the other fund, each with the positions that were in it.
   */
  standIn: z.object({ to: z.string().nullable(), isNew: z.boolean(), closed: byName }).nullable(),
  /** Every row that named the record that stays before. */
  before: byName,
});
export type Moved = z.infer<typeof moved>;

export function put(into: Record<string, string[]>, name: string, id: string): void {
  const known = into[name];
  if (known === undefined) into[name] = [id];
  else known.push(id);
}

export const linksIn = (rows: Readonly<Record<string, readonly string[]>>): [Link, string[]][] =>
  Object.entries(rows).map(([name, of]) => {
    const at = name.lastIndexOf('.');
    return [{ table: name.slice(0, at), column: name.slice(at + 1) }, [...of]];
  });

/** A row in one of its columns, as one text. */
export const place = (link: Link, id: string): string => `${linkName(link)}|${id}`;

/** Every row a join gave the other record, left out, added or closed beside the record itself. */
export function touchedBy({ links, doubled, names, standIn }: Moved): RowKey[] {
  return [
    ...linksIn(links).flatMap(([{ table }, of]) => of.map((id) => keyOf(table, id))),
    ...[doubled, names].flatMap((rows) =>
      Object.entries(rows).flatMap(([table, of]) => of.map((id) => keyOf(table, id))),
    ),
    ...(standIn === null
      ? []
      : Object.keys(standIn.closed).map((id) => keyOf('core.portfolio_company', id))),
  ];
}
