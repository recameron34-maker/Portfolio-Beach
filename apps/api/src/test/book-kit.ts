import { randomUUID } from 'node:crypto';
import type { Test } from 'supertest';
import { expect } from 'vitest';
import { bookFile, bookReading, bookRecordList } from '@pb/contracts';
import type {
  BookChoices,
  BookCommandBody,
  BookEntryBody,
  BookFile,
  BookFinding,
  BookKind,
  BookReading,
  BookRecordList,
  BookRow,
  BookSheet,
  BookValues,
} from '@pb/contracts';
import type { BookFileReading } from '@pb/validation';
import type { BookFileReader } from '../book/reader.js';
import type { Harness } from './harness.js';

/*
 * The book's tests hand in rows, not workbooks: the bytes of a "file" are its rows as JSON, and
 * the reader here gives them back the way the real one hands them to the API. Everything after
 * the reading is the code that runs for a real file.
 */

export interface GivenRow {
  kind: BookKind;
  values: BookValues;
  sheet?: string;
  row?: number;
  findings?: BookFinding[];
}
interface GivenFile {
  rows: GivenRow[];
  findings?: BookFinding[];
  totals?: BookSheet['totals'];
}

const FIRST_ROW = 2;

export const rowsReader: BookFileReader = {
  grids: ({ bytes }) => [
    {
      name: 'rows',
      rows: [[{ text: Buffer.from(bytes).toString('utf8'), kind: 'text', percent: false }]],
    },
  ],
  read: ({ grids }): BookFileReading => {
    const given = JSON.parse(grids[0]?.rows[0]?.[0]?.text ?? '{"rows":[]}') as GivenFile;
    const next = new Map<string, number>();
    const rows = given.rows.map((row) => {
      const sheet = row.sheet ?? 'Sheet 1';
      const at = row.row ?? next.get(sheet) ?? FIRST_ROW;
      next.set(sheet, at + 1);
      return {
        sheet,
        row: at,
        kind: row.kind,
        values: row.values,
        cells: Object.fromEntries(Object.keys(row.values).map((key) => [key, `A${at}`])),
        findings: row.findings ?? [],
      };
    });
    const names = [...new Set(rows.map((row) => row.sheet))];
    return {
      rows,
      sheets: names.map((name): BookSheet => {
        const kind = rows.find((row) => row.sheet === name)?.kind ?? null;
        return {
          name,
          use: true,
          kind,
          confidence: 'sure',
          headerRow: 1,
          scale: '1',
          columns: [
            { letter: 'A', heading: 'Name', field: 'company', scale: '1', samples: ['a sample'] },
          ],
          fixed: [],
          needs: [],
          skipped: [{ row: 1, reason: 'A heading', text: 'the text of it' }],
          totals: given.totals ?? [],
          findings: [],
          rowCount: rows.filter((row) => row.sheet === name).length,
        };
      }),
      findings: given.findings ?? [],
    };
  },
};

export const fileOf = (given: Given): string =>
  Buffer.from(JSON.stringify('rows' in given ? given : { rows: given })).toString('base64');

type Given = readonly GivenRow[] | GivenFile;

/** The calls a page makes, each answer read with its contract. */
export interface BookAs {
  post: (path: string, body: object) => Test;
  upload: (given: Given, choices?: BookChoices, fileName?: string) => object;
  read: (given: Given, choices?: BookChoices) => Promise<BookReading>;
  take: (given: Given, choices?: BookChoices, fileName?: string) => Promise<BookFile>;
  command: (id: string, body: BookCommandBody) => Promise<BookFile>;
  enter: (body: BookEntryBody) => Promise<BookFile>;
  file: (id: string) => Promise<BookFile>;
  records: (kind: BookKind, query?: string) => Promise<BookRecordList>;
}

export function bookAs(h: Harness, who: string): BookAs {
  const post = (path: string, body: object) =>
    h
      .http()
      .post(`/api/v1/book/${path}`)
      .set('authorization', h.as(who))
      .set('idempotency-key', randomUUID())
      .send(body);
  const upload: BookAs['upload'] = (given, choices, fileName = 'holdings.xlsx') => ({
    fileName,
    contentBase64: fileOf(given),
    ...(choices === undefined ? {} : { choices }),
  });
  return {
    post,
    upload,
    read: async (given, choices) =>
      bookReading.parse((await post('readings', upload(given, choices)).expect(200)).body),
    take: async (given, choices, fileName) =>
      bookFile.parse((await post('files', upload(given, choices, fileName)).expect(201)).body),
    command: async (id, body) =>
      bookFile.parse((await post(`files/${id}/commands`, body).expect(200)).body),
    enter: async (body) => bookFile.parse((await post('entries', body).expect(201)).body),
    file: async (id) =>
      bookFile.parse(
        (await h.http().get(`/api/v1/book/files/${id}`).set('authorization', h.as(who)).expect(200))
          .body,
      ),
    records: async (kind, query = '') =>
      bookRecordList.parse(
        (
          await h
            .http()
            .get(`/api/v1/book/records/${kind}${query}`)
            .set('authorization', h.as(who))
            .expect(200)
        ).body,
      ),
  };
}
/** Takes a file in and approves every row of it, as operations would alone. */
export async function takeAndApprove(
  book: BookAs,
  given: Given,
  choices?: BookChoices,
  reason?: string,
): Promise<BookFile> {
  const staged = await book.take(given, choices);
  expect(problemsOf(staged.rows)).toEqual([]);
  return book.command(staged.id, {
    command: 'approve',
    ...(reason === undefined ? {} : { reason }),
  });
}

export interface AuditRow {
  action: string;
  entity: string;
  actor_id: string | null;
  reason: string | null;
  details: Record<string, unknown>;
}

/** The audit trail of one record, oldest first. */
export const eventsOf = (h: Harness, entityId: string | undefined): Promise<AuditRow[]> =>
  h.runtime.db.query<AuditRow>(
    'select action, entity, actor_id, reason, details from audit.event where entity_id = $1 order by id',
    [entityId ?? ''],
  );

/** How many rows a table holds, to say that nothing was written. */
export const countOf = async (h: Harness, table: string): Promise<number> =>
  (await h.runtime.db.query<{ n: number }>(`select count(*)::int as n from ${table}`))[0]?.n ?? -1;

/** What is wrong with rows, in the words a person reads. */
export const problemsOf = (rows: readonly BookRow[]): string[] =>
  rows.flatMap((row) =>
    row.findings
      .filter((f) => f.severity === 'error')
      .map((f) => `${row.sheet} ${row.row}: ${f.message}`),
  );

/** What rows would do, one line each. */
export const effectsOf = (rows: readonly BookRow[]): string[] => rows.map((row) => row.effect);

export const changesOf = (row: BookRow | undefined): string[] =>
  (row?.changes ?? []).map((c) => `${c.label}: ${c.before ?? 'none'} to ${c.after ?? 'none'}`);
