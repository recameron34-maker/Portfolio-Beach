import { and, eq, inArray, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import type { BookKind, BookRecord, BookRecordList, BookValues } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { BOOK_KIND_SPECS } from '@pb/validation';
import type { BookLists } from '@pb/validation';
import { decodeCursor, encodeCursor } from '../common/cursor.js';
import { PARTY_RECORDS } from './records-parties.js';
import { titleOf } from './titles.js';

/*
 * What is on record of a kind, as its form shows it (decision 0041, D6): the values by the same
 * field keys a file and a form use, so what is read here can be sent back changed. Read as the
 * person who asks: a record past a wall is not in the list, and a name past one is a gap.
 */

export interface RecordPage {
  q?: string | undefined;
  cursor?: string | undefined;
  limit: number;
}

export interface RecordRow {
  id: string;
  /** What the list is sorted by, as the database compares it. */
  sort: string;
  updatedAt: Date;
  values: BookValues;
}

/** The part of a kind's query that is the same for every kind. */
export interface Asked {
  sort: SQL<string>;
  where: SQL | undefined;
  orderBy: SQL[];
  limit: number;
}
export type Ask = (list: { sort: SQL; id: PgColumn; names: readonly (PgColumn | SQL)[] }) => Asked;
export type RecordsOf = (tx: Tx, ask: Ask) => Promise<RecordRow[]>;

const RECORDS: Partial<Record<BookKind, RecordsOf>> = { ...PARTY_RECORDS };

const CURSOR = /^([^\n]*)\|([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

/** Every word looked for is in one of the names, whatever its case; the text is never a pattern. */
function found(q: string | undefined, names: readonly (PgColumn | SQL)[]): SQL[] {
  const all = sql`lower(concat_ws(' ', ${sql.join(
    names.map((name) => sql`${name}`),
    sql`, `,
  )}))`;
  return (q ?? '')
    .split(/\s+/)
    .filter((word) => word !== '')
    .map((word) => sql`position(lower(${word}) in ${all}) > 0`);
}

const asked =
  (page: RecordPage, id?: string): Ask =>
  (list) => {
    const conditions = found(page.q, list.names);
    if (id !== undefined) conditions.push(eq(list.id, id));
    if (page.cursor !== undefined) {
      const [sort = '', after = ''] = decodeCursor(page.cursor, CURSOR);
      conditions.push(sql`(${list.sort}, ${list.id}) > (${sort}, ${after}::uuid)`);
    }
    return {
      sort: sql<string>`${list.sort}`,
      where: and(...conditions),
      orderBy: [sql`${list.sort}`, sql`${list.id}`],
      limit: page.limit + 1,
    };
  };

export async function loadRecords(
  tx: Tx,
  kind: BookKind,
  page: RecordPage,
  lists: BookLists,
): Promise<BookRecordList> {
  const rows = (await RECORDS[kind]?.(tx, asked(page))) ?? [];
  const shown = rows.slice(0, page.limit);
  const last = shown.at(-1);
  return {
    kind,
    items: await toRecords(tx, kind, shown, lists),
    nextCursor:
      rows.length > page.limit && last !== undefined ? encodeCursor([last.sort, last.id]) : null,
  };
}

/** One record by its id, or null when there is none the person may see. */
export async function loadRecordOf(
  tx: Tx,
  kind: BookKind,
  id: string,
  lists: BookLists,
): Promise<BookRecord | null> {
  const rows = (await RECORDS[kind]?.(tx, asked({ limit: 1 }, id))) ?? [];
  return (await toRecords(tx, kind, rows, lists))[0] ?? null;
}

async function toRecords(
  tx: Tx,
  kind: BookKind,
  rows: readonly RecordRow[],
  lists: BookLists,
): Promise<BookRecord[]> {
  const sources = await sourcesOf(
    tx,
    rows.map((row) => row.id),
  );
  return rows.map(({ id, updatedAt, values: given }) => {
    const values: BookValues = {};
    for (const { key } of BOOK_KIND_SPECS[kind].fields) values[key] = given[key] ?? null;
    return {
      id,
      title: titleOf({ kind, subject: null, holders: [], values }, lists),
      values,
      source: sources.get(id) ?? null,
      updatedAt: updatedAt.toISOString(),
    };
  });
}

/** Where each record came from last: the file with its sheet and row, or the form. */
async function sourcesOf(tx: Tx, ids: readonly string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const r = schema.intakeRow;
  const f = schema.intakeFile;
  const rows = await tx
    .selectDistinctOn([r.targetId], {
      targetId: r.targetId,
      source: f.source,
      fileName: f.fileName,
      sheet: sql<string | null>`${r.payload} ->> 'sheet'`,
      row: sql<string | null>`${r.payload} ->> 'row'`,
    })
    .from(r)
    .innerJoin(f, eq(f.id, r.intakeFileId))
    .where(
      and(
        inArray(r.targetId, [...ids]),
        eq(r.status, 'promoted'),
        inArray(f.source, ['book', 'entry']),
      ),
    )
    .orderBy(r.targetId, sql`${r.promotedAt} desc`, sql`${r.id}`);
  return new Map(
    rows.flatMap(({ targetId, source, fileName, sheet, row }): [string, string][] =>
      targetId === null
        ? []
        : [
            [
              targetId,
              source === 'entry'
                ? `Entered in the ${fileName}`
                : `${fileName}, row ${row ?? '?'} of ${sheet ?? '?'}`,
            ],
          ],
    ),
  );
}
