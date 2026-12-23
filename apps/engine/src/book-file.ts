import type { Transaction } from '@electric-sql/pglite';
import { z } from 'zod';
import { createDb, loadMigrations, migrate } from '@pb/db';
import type { DbHandle, Migration } from '@pb/db';
import { asSaid, clientOf, endingOnFailure, letGo, whileRunning } from './database.js';
import type { BookRefusalReason } from './protocol.js';

/*
 * A saved book: the whole database of a team as one compressed file (decision 0041, D2). Every
 * row of every table is in it as Postgres itself writes it (COPY text), with the migrations it
 * was written under and where each sequence stood. Opening one builds the tables as they were,
 * puts the rows back, and then takes the later migrations as an installation would.
 *
 * It holds the record, its history and its audit trail. The files are kept elsewhere, by hash.
 */

/** The form of the file. A new form gets the next number, and the reader of this one stays. */
const BOOK_FORMAT = 1;

/** A refusal in words for the person who opened the book. What was in the file is never in them. */
export class BookRefusal extends Error {
  override readonly name = 'BookRefusal';
  constructor(
    readonly reason: BookRefusalReason,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

const damaged = (cause?: unknown): BookRefusal =>
  new BookRefusal(
    'damaged',
    'This book cannot be read: the file is damaged or incomplete. Open an earlier version of it.',
    { cause },
  );

const tableName = z.object({ schema: z.string(), name: z.string() });

const bookTable = tableName.extend({
  /** Every column but those the database works out by itself. */
  columns: z.array(z.string()).min(1),
  rows: z.number().int().nonnegative(),
  /** One line for each row. */
  copy: z.string(),
});

const bookEnvelope = z.object({
  format: z.literal(BOOK_FORMAT),
  /** The last migration the book was written under; all of them are rows of ops.schema_migration. */
  migration: z.string(),
  tables: z.array(bookTable),
  sequences: z.array(tableName.extend({ value: z.string().regex(/^\d+$/) })),
});

export type BookEnvelope = z.infer<typeof bookEnvelope>;
type BookTable = z.infer<typeof bookTable>;
type OwnTable = Omit<BookTable, 'rows' | 'copy'>;

const quoted = (name: string): string => `"${name.replaceAll('"', '""')}"`;
const nameOf = (table: { schema: string; name: string }): string =>
  `${quoted(table.schema)}.${quoted(table.name)}`;
const columnsOf = (table: OwnTable): string => table.columns.map(quoted).join(', ');

/** Dates, times and bytes are written one way, whatever the settings of the database. */
const PLAIN_TEXT = `set local timezone = 'UTC'; set local datestyle = 'ISO, YMD';
  set local intervalstyle = 'postgres'; set local bytea_output = 'hex';`;

/** The tables of the database's own schemas, and what of each has to be kept. */
async function tablesOf(tx: Transaction): Promise<OwnTable[]> {
  const { rows } = await tx.query<OwnTable>(`
    select n.nspname as schema, c.relname as name,
           array_agg(a.attname::text order by a.attnum) as columns
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      join pg_attribute a on a.attrelid = c.oid
       and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
     where c.relkind = 'r' and n.nspname !~ '^pg_' and n.nspname <> 'information_schema'
     group by n.nspname, c.relname
     order by n.nspname, c.relname`);
  return rows;
}

/** Text as it is: nothing at its start is taken for a mark of the file, and nothing is replaced. */
const reader = new TextDecoder('utf-8', { ignoreBOM: true, fatal: true });

const linesIn = (copy: string): number => {
  let lines = 0;
  for (let at = copy.indexOf('\n'); at >= 0; at = copy.indexOf('\n', at + 1)) lines += 1;
  return lines;
};

const streamed = (
  content: BlobPart,
  step: CompressionStream | DecompressionStream,
): globalThis.Response => new Response(new Blob([content]).stream().pipeThrough(step));

/** Everything a book holds, read in one transaction: one moment of the record. */
export function readBook(db: DbHandle): Promise<BookEnvelope> {
  return clientOf(db).transaction(async (tx): Promise<BookEnvelope> => {
    await tx.exec(PLAIN_TEXT);
    const tables: BookTable[] = [];
    for (const table of await tablesOf(tx)) {
      const { blob, affectedRows } = await tx.query(
        `copy ${nameOf(table)} (${columnsOf(table)}) to '/dev/blob'`,
      );
      const copy = blob === undefined ? '' : reader.decode(await blob.arrayBuffer());
      const rows = linesIn(copy);
      if (rows !== affectedRows)
        throw new Error('The book was not saved: a part of it is not in the file. Try again.');
      tables.push({ ...table, rows, copy });
    }
    const sequences = await tx.query<BookEnvelope['sequences'][number]>(
      `select schemaname as schema, sequencename as name, last_value::text as value
         from pg_sequences where last_value is not null order by 1, 2`,
    );
    const last = await tx.query<{ id: string }>('select max(id) as id from ops.schema_migration');
    const migration = last.rows[0]?.id;
    if (migration === undefined) throw new Error('This database has no migrations to name.');
    return { format: BOOK_FORMAT, migration, tables, sequences: sequences.rows };
  });
}

/** What was read of a book, as its file. */
export async function packBook(book: BookEnvelope): Promise<Uint8Array> {
  const file = streamed(JSON.stringify(book), new CompressionStream('gzip'));
  return new Uint8Array(await file.arrayBuffer());
}

/** The whole book as a file. */
export const writeBook = async (db: DbHandle): Promise<Uint8Array> => packBook(await readBook(db));

/** Reads the file and checks its form; the rows are checked by the database when they go in. */
async function unpackBook(bytes: Uint8Array): Promise<BookEnvelope> {
  let content: unknown;
  try {
    // The compression carries a checksum, so a cut or changed file already fails here.
    const file = streamed(bytes as Uint8Array<ArrayBuffer>, new DecompressionStream('gzip'));
    content = JSON.parse(await file.text());
  } catch (error) {
    throw damaged(error);
  }
  const form = z.object({ format: z.number() }).safeParse(content);
  if (form.success && form.data.format !== BOOK_FORMAT)
    throw new BookRefusal(
      'format',
      `This book was saved in a form this version of the app does not know (form ${form.data.format}). Reload the page to get the current version, then open the book again.`,
    );
  const envelope = bookEnvelope.safeParse(content);
  if (!envelope.success) throw damaged(envelope.error);
  if (envelope.data.tables.some((table) => linesIn(table.copy) !== table.rows)) throw damaged();
  return envelope.data;
}

/** The migrations a book was written under, from its own rows: their ids and content hashes. */
function appliedIn(book: BookEnvelope): Map<string, string> {
  const table = book.tables.find((t) => t.schema === 'ops' && t.name === 'schema_migration');
  const id = table?.columns.indexOf('id') ?? -1;
  const hash = table?.columns.indexOf('hash') ?? -1;
  if (table === undefined || table.rows === 0 || id < 0 || hash < 0) throw damaged();
  return new Map(
    table.copy
      .trimEnd()
      .split('\n')
      .map((line) => line.split('\t'))
      .map((values) => [values[id] ?? '', values[hash] ?? '']),
  );
}

/**
 * The migrations to build the tables with: exactly those the book was written under. A later
 * version may bring one with an id before the book's last; it is taken afterwards, like the rest.
 */
function stepsOf(book: BookEnvelope, migrations: readonly Migration[]): Migration[] {
  const known = new Map(migrations.map((m) => [m.id, m]));
  const applied = appliedIn(book);
  for (const [id, content] of applied) {
    const migration = known.get(id);
    if (migration === undefined)
      throw new BookRefusal(
        'newer',
        `This book was saved by a newer version of the app (its step ${id} is not known here). Reload the page to get the current version, then open the book again.`,
      );
    if (migration.hash !== content)
      throw new BookRefusal(
        'different',
        `This book was saved by another version of the app: its step ${id} is not the one this version has. Open it with the version that saved it.`,
      );
  }
  return migrations.filter((m) => applied.has(m.id));
}

/**
 * Takes out what the migrations wrote. That is a few hundred rows of a few tables, so those are
 * deleted: to truncate a table makes it and its indexes anew, and nothing may refer to it, so it
 * would be all of them.
 */
async function emptied(tx: Transaction, own: readonly OwnTable[]): Promise<void> {
  const filled = await tx.query<{ at: number }>(
    own
      .map((table, at) => `select ${at} as at where exists (select 1 from ${nameOf(table)})`)
      .join(' union all '),
  );
  const names = filled.rows.flatMap(({ at }) => own[at] ?? []).map(nameOf);
  await tx.exec(names.map((name) => `delete from ${name}`).join('; '));
}

/** Puts the rows of a book in place of what the migrations wrote, exactly as they were. */
async function loadRows(db: DbHandle, book: BookEnvelope): Promise<void> {
  await clientOf(db).transaction(async (tx) => {
    // The rows are a whole that was consistent when it was written, so nothing is to be worked
    // out from them again: no history, no version, no check of a link before its other end is in.
    await tx.exec(`${PLAIN_TEXT} set local session_replication_role = 'replica';`);
    const own = await tablesOf(tx);
    const shape = (tables: OwnTable[]): string =>
      JSON.stringify(tables.map((t) => [nameOf(t), t.columns.toSorted()]).toSorted());
    if (shape(own) !== shape(book.tables)) throw damaged();
    await emptied(tx, own);
    for (const table of book.tables) {
      if (table.rows === 0) continue;
      const { affectedRows } = await tx.query(
        `copy ${nameOf(table)} (${columnsOf(table)}) from '/dev/blob'`,
        [],
        { blob: new Blob([table.copy]) },
      );
      // A copy ends at a line that is only \\. and says nothing of the rows after it.
      if (affectedRows !== table.rows) throw damaged();
    }
    for (const { schema, name, value } of book.sequences)
      await tx.query(`select setval(format('%I.%I', $1::text, $2::text)::regclass, $3::bigint)`, [
        schema,
        name,
        value,
      ]);
  });
}

export interface OpenBookOptions {
  /** The migrations of this version of the app. */
  migrations?: readonly Migration[];
  /**
   * Makes the empty database a book is opened in. It is told which migrations will be asked of
   * it, so one that was made beforehand with exactly those can be used.
   */
  createDatabase?: (steps: readonly Migration[]) => Promise<DbHandle>;
}

/** Opens a saved book, or an empty one when there is none, at the last migration of this version. */
export const openBook = (
  bytes: Uint8Array | null,
  options: OpenBookOptions = {},
): Promise<DbHandle> =>
  opened(bytes, options).catch((error: unknown) => {
    throw asSaid(error);
  });

async function opened(bytes: Uint8Array | null, options: OpenBookOptions): Promise<DbHandle> {
  const migrations = [...(options.migrations ?? loadMigrations())];
  const book = bytes === null ? null : await unpackBook(bytes);
  const steps = book === null ? migrations : stepsOf(book, migrations);
  const db = endingOnFailure(
    await (options.createDatabase?.(steps) ?? createDb({ kind: 'pglite' })),
  );
  try {
    await whileRunning(db, async () => {
      await migrate(db, steps);
      if (book === null) return;
      await loadRows(db, book).catch((error: unknown) => {
        throw error instanceof BookRefusal ? error : damaged(error);
      });
      await migrate(db, migrations).catch((error: unknown) => {
        throw new BookRefusal(
          'upgrade',
          'This book could not be brought up to this version of the app. Nothing in it was changed. Report this, with the version you use, before you save anything.',
          { cause: error },
        );
      });
    });
    return db;
  } catch (error) {
    await letGo(db);
    throw error;
  }
}
