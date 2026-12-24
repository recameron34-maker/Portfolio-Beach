import { and, eq, inArray, or, sql } from 'drizzle-orm';
import type { AnyColumn, SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import type {
  BookKind,
  BookRecord,
  BookRecordCounts,
  BookRecordList,
  BookValues,
} from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { BOOK_KIND_ORDER, BOOK_KIND_SPECS } from '@pb/validation';
import type { BookLists } from '@pb/validation';
import { decodeCursor, encodeCursor } from '../common/cursor.js';
import { namesHold } from '../common/text-search.js';
import { FIGURE_RECORDS } from './records-figures.js';
import { PARTY_RECORDS } from './records-parties.js';
import { PLAN_RECORDS } from './records-plans.js';
import { POSITION_RECORDS } from './records-positions.js';
import { SECURITY_RECORDS } from './records-securities.js';
import { NOTED_BY_ROW, notesFromRows } from './notes.js';
import type { Text } from './model.js';
import { pageOf } from './paper.js';
import { BOOK_SOURCES, LOCATOR, cameFrom, documentsKeeping } from './staged.js';
import { titleOf } from './titles.js';

/*
 * What is on record of a kind, as its form shows it (decision 0041, D6): the values by the same
 * field keys a file and a form use, so what is read here can be sent back changed. Read as the
 * person who asks: a record past a wall, its own or its sponsor's, is not in the list.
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
  /** Where it came from, when its own record says so in words. */
  source?: Text;
  /** Said when no file and no form of the book is known to have given it. */
  otherwise?: string;
  /**
   * The row of the file it came from, when its table keeps that (staged.ts): one row may give
   * several figures. Beside a source in words it is the row that may have given it.
   */
  locator?: Text;
  /** Said beside where it came from, of a record that is not in force yet. */
  standing?: string;
  /** The document its own table names, for one that was read outside the book. */
  document?: { id: Text; page: number | null };
}

/** The part of a kind's query that is the same for every kind. */
export interface Asked {
  sort: SQL<string>;
  where: SQL | undefined;
  orderBy: SQL[];
  limit: number;
}
export type Ask = (list: { sort: SQL; id: PgColumn; names: readonly (AnyColumn | SQL)[] }) => Asked;
export type RecordsOf = (tx: Tx, ask: Ask) => Promise<RecordRow[]>;

const RECORDS: ReadonlyMap<string, RecordsOf> = new Map(
  Object.entries({
    ...PARTY_RECORDS,
    ...POSITION_RECORDS,
    ...FIGURE_RECORDS,
    ...PLAN_RECORDS,
    ...SECURITY_RECORDS,
  }),
);

/** The records of a kind that answer what is asked; none for a kind no part of the book lists. */
async function rowsOf(tx: Tx, kind: BookKind, ask: Ask): Promise<RecordRow[]> {
  const read = RECORDS.get(kind);
  return typeof read === 'function' ? read(tx, ask) : [];
}

const CURSOR = /^([^\n]*)\|([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

const asked =
  (page: RecordPage, ids?: readonly string[]): Ask =>
  (list) => {
    const { q = '' } = page;
    const conditions: SQL[] = q.trim() === '' ? [] : [namesHold(list.names, q)];
    if (ids !== undefined) conditions.push(inArray(list.id, [...ids]));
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
  const rows = await rowsOf(tx, kind, asked(page));
  const shown = rows.slice(0, page.limit);
  const last = shown.at(-1);
  return {
    kind,
    items: await toRecords(tx, kind, shown, lists),
    nextCursor:
      rows.length > page.limit && last !== undefined ? encodeCursor([last.sort, last.id]) : null,
  };
}

/** Asks a kind's list for one row that says how many it would have, in place of what it is sorted by. */
const counted: Ask = ({ id }) => ({
  sort: sql<string>`(count(*) over ())::text`,
  where: undefined,
  orderBy: [sql`${id}`],
  limit: 1,
});

/**
 * How many records of each kind are on record. Each is counted by the query of its own list, so a
 * count can say no more than the list does: a record past a wall is in neither.
 */
export async function countRecords(tx: Tx): Promise<BookRecordCounts> {
  const kinds: BookRecordCounts['kinds'] = [];
  for (const kind of BOOK_KIND_ORDER) {
    const [row] = await rowsOf(tx, kind, counted);
    kinds.push({ kind, count: row === undefined ? 0 : Number(row.sort) });
  }
  return { kinds };
}

/** One record by its id, or null when there is none the person may see. */
export async function loadRecordOf(
  tx: Tx,
  kind: BookKind,
  id: string,
  lists: BookLists,
): Promise<BookRecord | null> {
  const rows = await rowsOf(tx, kind, asked({ limit: 1 }, [id]));
  return (await toRecords(tx, kind, rows, lists))[0] ?? null;
}

/** Every field of a kind by its key: what is given of it, null where nothing is. */
export function everyField(kind: BookKind, given: BookValues): BookValues {
  const values: BookValues = {};
  for (const { key } of BOOK_KIND_SPECS[kind].fields) values[key] = given[key] ?? null;
  return values;
}

/** The values of many records of a kind, by id: those of them that the person may see. */
export async function loadValuesOf(
  tx: Tx,
  kind: BookKind,
  ids: readonly string[],
): Promise<ReadonlyMap<string, BookValues>> {
  if (ids.length === 0) return new Map();
  const rows = await withNotes(tx, kind, await rowsOf(tx, kind, asked({ limit: ids.length }, ids)));
  return new Map(rows.map(({ id, values }) => [id, everyField(kind, values)]));
}

/** The records with what was said beside them, where they keep no note of their own (notes.ts). */
async function withNotes(tx: Tx, kind: BookKind, rows: RecordRow[]): Promise<RecordRow[]> {
  if (!BOOK_KIND_SPECS[kind].fields.some(({ key }) => key === 'note')) return rows;
  const byRow = NOTED_BY_ROW.has(kind);
  const asked = rows.filter(({ values }) => byRow || (values.note ?? null) === null);
  const notes = await notesFromRows(
    tx,
    asked.map(({ id, locator = null, values: { asOf = null } }) => ({ id, locator, asOf })),
  );
  return rows.map((row) => {
    const note = notes.get(row.id);
    return note === undefined ? row : { ...row, values: { ...row.values, note } };
  });
}

async function toRecords(
  tx: Tx,
  kind: BookKind,
  found: RecordRow[],
  lists: BookLists,
): Promise<BookRecord[]> {
  const { words, documents } = await originsOf(tx, found);
  const rows = await withNotes(tx, kind, found);
  return rows.map(({ id, updatedAt, values: given, standing }) => {
    const values = everyField(kind, given);
    const source = words.get(id) ?? null;
    const document = documents.get(id);
    return {
      id,
      title: titleOf({ kind, subject: null, holders: [], values }, lists),
      values,
      source: standing === undefined ? source : `${source ?? 'No source is named'} (${standing})`,
      ...(document === undefined ? {} : { document }),
      updatedAt: updatedAt.toISOString(),
    };
  });
}

interface FromRow {
  fileId: string;
  rowId: string;
  source: string;
  fileName: string;
  fileHash: Text;
  sheet: Text;
  row: string;
  kind: BookKind | null;
  cells: Record<string, string> | null;
}

/** Where records came from, each by its id. */
interface Origins {
  /** The file with its sheet and row or its page, or the form. */
  words: Map<string, string>;
  /** The document that keeps the file, at the page the figures stand on (decision 0041, D24). */
  documents: Map<string, NonNullable<BookRecord['document']>>;
  /** The staged row of a file that somebody added, which its page shows (decision 0041, D28). */
  rows: Map<string, { fileId: string; rowId: string }>;
}

/** What a record keeps of where it came from. */
type Kept = Pick<RecordRow, 'id' | 'source' | 'otherwise' | 'locator' | 'document'> & {
  /**
   * The records a row that gave this one may be about, as the row of a holding gives the value of
   * its position on a day: one of them is taken where it says the same source in words.
   */
  givenWith?: { ids: readonly string[]; on: string };
};

/** Where each record came from last. */
export async function originsOf(tx: Tx, records: readonly Kept[]): Promise<Origins> {
  const words = new Map<string, string>();
  /** The records that say in words of their own where they came from. */
  const own = new Set<string>();
  /** The file a record came from, by its content, and the page in it. */
  const files = new Map<string, { fileHash: string; page: number | null }>();
  const places: Origins['rows'] = new Map();
  /** The records that keep the row they came from, by that row. */
  const byRow = new Map<string, Map<number, string[]>>();
  const byTarget: string[] = [];
  for (const { id, source = null, otherwise, locator = null } of records) {
    const [, fileId, rowNo] = LOCATOR.exec(locator ?? '') ?? [];
    const said = source ?? otherwise;
    if (said !== undefined) words.set(id, said);
    if (source !== null) own.add(id);
    if (fileId !== undefined) {
      const rows = byRow.get(fileId) ?? new Map<number, string[]>();
      byRow.set(fileId, rows);
      rows.set(Number(rowNo), [...(rows.get(Number(rowNo)) ?? []), id]);
    }
    if (fileId === undefined || source !== null) byTarget.push(id);
  }
  const r = schema.intakeRow;
  const f = schema.intakeFile;
  const from = {
    fileId: f.id,
    rowId: r.id,
    source: f.source,
    fileName: f.fileName,
    fileHash: sql<Text>`${f.reading} ->> 'fileHash'`,
    sheet: sql<Text>`${r.payload} ->> 'sheet'`,
    // The accounting import keeps no row number of its own beside the staged row's.
    row: sql<string>`coalesce(${r.payload} ->> 'row', ${r.rowNo}::text)`,
    kind: sql<BookKind | null>`${r.payload} ->> 'kind'`,
    cells: sql<Record<string, string> | null>`${r.payload} -> 'cells'`,
  };
  /** Only a staged row of the book says which cell or page each value stands on. */
  const pageIn = ({ kind, cells }: FromRow): number | null =>
    kind === null || cells === null ? null : pageOf(kind, cells);
  const cameOf = (id: string, row: FromRow): void => {
    const { fileId, rowId, source, fileHash } = row;
    const page = pageIn(row);
    const came = cameFrom(row, { ...row, page });
    // One that says where it came from is led to a row only when that row says the same.
    if (own.has(id) && words.get(id) !== came) return;
    words.set(id, came);
    if (fileHash !== null) files.set(id, { fileHash, page });
    if (source === 'book') places.set(id, { fileId, rowId });
  };
  /** The rows taken in that are about these records. */
  const isAbout = (ids: readonly string[]): SQL | undefined =>
    and(inArray(r.targetId, [...ids]), eq(r.status, 'promoted'), inArray(f.source, BOOK_SOURCES));
  if (byTarget.length > 0) {
    const rows = await tx
      .selectDistinctOn([r.targetId], { targetId: r.targetId, ...from })
      .from(r)
      .innerJoin(f, eq(f.id, r.intakeFileId))
      .where(isAbout(byTarget))
      .orderBy(r.targetId, sql`${r.promotedAt} desc`, sql`${r.id}`);
    for (const { targetId, ...row } of rows) if (targetId !== null) cameOf(targetId, row);
  }
  if (byRow.size > 0) {
    const rows = await tx
      .select({ rowNo: r.rowNo, ...from })
      .from(r)
      .innerJoin(f, eq(f.id, r.intakeFileId))
      .where(
        or(
          ...[...byRow].map(([fileId, numbers]) =>
            and(eq(r.intakeFileId, fileId), inArray(r.rowNo, [...numbers.keys()])),
          ),
        ),
      );
    for (const { rowNo, ...row } of rows)
      for (const id of byRow.get(row.fileId)?.get(rowNo) ?? []) cameOf(id, row);
  }
  const given = records.flatMap(({ id, givenWith }) =>
    givenWith === undefined || !own.has(id) || places.has(id) ? [] : [{ id, ...givenWith }],
  );
  if (given.length > 0) {
    const rows = await tx
      .select({ targetId: r.targetId, asOf: sql<Text>`${r.payload} #>> '{values,asOf}'`, ...from })
      .from(r)
      .innerJoin(f, eq(f.id, r.intakeFileId))
      .where(isAbout(given.flatMap(({ ids }) => ids)))
      .orderBy(sql`${r.promotedAt} desc`, sql`${r.id}`);
    for (const { id, ids, on } of given) {
      const saying = rows.filter(
        (row) =>
          ids.includes(row.targetId ?? '') &&
          cameFrom(row, { ...row, page: pageIn(row) }) === words.get(id),
      );
      // A file loaded each quarter under one name says the same words of every quarter.
      const row = saying.find(({ asOf }) => asOf === on) ?? saying[0];
      if (row !== undefined) cameOf(id, row);
    }
  }
  return { words, documents: await documentsOf(tx, records, files), rows: places };
}

/** The documents of records, those the reader may open: the one that keeps the file, or the one the record names. */
async function documentsOf(
  tx: Tx,
  records: readonly Kept[],
  files: ReadonlyMap<string, { fileHash: string; page: number | null }>,
): Promise<Origins['documents']> {
  const documents: Origins['documents'] = new Map();
  const keeping = await documentsKeeping(tx, [
    ...new Set([...files.values()].map(({ fileHash }) => fileHash)),
  ]);
  for (const [id, { fileHash, page }] of files) {
    const document = keeping.get(fileHash);
    if (document !== undefined) documents.set(id, { id: document, page });
  }
  const named = records.flatMap(({ id, document }) =>
    document === undefined || document.id === null || documents.has(id)
      ? []
      : [{ id, document: { id: document.id, page: document.page } }],
  );
  if (named.length === 0) return documents;
  const d = schema.document;
  const seen = await tx
    .select({ id: d.id })
    .from(d)
    .where(inArray(d.id, [...new Set(named.map(({ document }) => document.id))]));
  const open = new Set(seen.map(({ id }) => id));
  for (const { id, document } of named) if (open.has(document.id)) documents.set(id, document);
  return documents;
}
