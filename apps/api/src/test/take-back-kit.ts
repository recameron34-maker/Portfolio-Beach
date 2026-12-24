import { randomUUID } from 'node:crypto';
import type { Test } from 'supertest';
import { auditPage, bookOrigins, takeBack, takeBacksWaiting } from '@pb/contracts';
import type {
  AuditEventRow,
  BookKind,
  BookOrigins,
  TakeBack,
  TakeBackCommandBody,
  TakeBackWaiting,
} from '@pb/contracts';
import type { Harness } from './harness.js';

/* Taking back what a file wrote, as the page does it, and what the whole database says before and after. */

export interface TakeBackAs {
  show: (fileId: string) => Promise<TakeBack>;
  send: (fileId: string, body: TakeBackCommandBody) => Test;
  command: (fileId: string, body: TakeBackCommandBody) => Promise<TakeBack>;
  /** Asks for it as it is shown now. */
  ask: (fileId: string, more?: Partial<TakeBackCommandBody>) => Promise<TakeBack>;
  /** Approves it as it is shown now. */
  approve: (fileId: string) => Promise<TakeBack>;
  origins: (kind: BookKind, recordId: string) => Promise<BookOrigins>;
  /** What was asked to be taken back and waits for somebody to decide. */
  waiting: () => Promise<TakeBackWaiting[]>;
}

export function takeBackAs(h: Harness, who: string): TakeBackAs {
  const get = async (path: string): Promise<unknown> =>
    (await h.http().get(`/api/v1/book/${path}`).set('authorization', h.as(who)).expect(200)).body;
  const show: TakeBackAs['show'] = async (fileId) =>
    takeBack.parse(await get(`files/${fileId}/take-back`));
  const send: TakeBackAs['send'] = (fileId, body) =>
    h
      .http()
      .post(`/api/v1/book/files/${fileId}/take-back/commands`)
      .set('authorization', h.as(who))
      .set('idempotency-key', randomUUID())
      .send(body);
  const command: TakeBackAs['command'] = async (fileId, body) =>
    takeBack.parse((await send(fileId, body).expect(200)).body);
  return {
    show,
    send,
    command,
    ask: async (fileId, more = {}) =>
      command(fileId, {
        command: 'ask',
        reason: 'The wrong file was loaded',
        digest: (await show(fileId)).digest,
        ...more,
      }),
    approve: async (fileId) =>
      command(fileId, { command: 'approve', digest: (await show(fileId)).digest }),
    origins: async (kind, recordId) =>
      bookOrigins.parse(await get(`records/${kind}/${recordId}/origins`)),
    waiting: async () => takeBacksWaiting.parse(await get('take-backs')).items,
  };
}

/** What the list of files says became of one, beside its rows. */
export async function outcomeInList(h: Harness, fileId: string): Promise<unknown> {
  const answer = await h
    .http()
    .get('/api/v1/intake/files?source=book&limit=100')
    .set('authorization', h.as('ops.one'))
    .expect(200);
  const { items } = answer.body as { items: { id: string; outcome?: unknown }[] };
  return items.find(({ id }) => id === fileId)?.outcome;
}

/** What the audit trail tells somebody, of one action. */
export async function trailOf(
  h: Harness,
  action: string,
  who: string,
  q = '',
): Promise<AuditEventRow[]> {
  const answer = await h
    .http()
    .get(`/api/v1/audit/events?limit=200&action=${action}`)
    .query(q === '' ? {} : { q })
    .set('authorization', h.as(who))
    .expect(200);
  return auditPage.parse(answer.body).items;
}

/** Asked for by one person and approved by another. */
export async function takeItBack(
  h: Harness,
  fileId: string,
  { restOnly = false, asker = 'ops.one', approver = 'head.one' } = {},
): Promise<TakeBack> {
  await takeBackAs(h, asker).ask(fileId, { restOnly });
  return takeBackAs(h, approver).approve(fileId);
}

/** What a row says of itself beside the record: when and by whom it was written, and how often. */
const BOOKKEEPING = [
  'created_at',
  'created_by',
  'updated_at',
  'updated_by',
  'row_version',
  'taken_out_by',
];
/** What only passes through, and the corrections themselves. */
const NOT_THE_BOOK = [
  'core.book_correction',
  'ops.idempotency_key',
  'ops.job',
  'ops.outbox',
  'ops.schema_migration',
];

/** Who a comment names and whom an entry is for go with that comment and that entry. */
const IN_THE_BOOK: Readonly<Record<string, string>> = {
  'ops.comment_mention':
    'exists (select 1 from ops.comment c where c.id = t.comment_id and c.taken_out_by is null)',
  'ops.schedule_person':
    'exists (select 1 from ops.schedule_entry e where e.id = t.entry_id and e.taken_out_by is null)',
};

/** Every row in the book of every table of it, by table and id, without its bookkeeping. */
export type Book = Record<string, unknown>;

/**
 * The whole book as it stands: every table there is but the audit trail, the histories, the staged
 * rows and what passes through, read as the owner of the database, whom no rule filters.
 */
export async function wholeBook(h: Harness): Promise<Book> {
  const tables = await h.runtime.db.query<{ table: string; marked: boolean }>(`
    select n.nspname || '.' || c.relname as "table", exists (
        select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'taken_out_by'
      ) as marked
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where c.relkind = 'r' and n.nspname in ('core', 'deal', 'doc', 'mon', 'ops', 'rel', 'rpt')
       and (c.relname not like '%\\_history' or c.relname = 'opportunity_stage_history')
     order by 1`);
  const out: Book = {};
  for (const { table, marked } of tables) {
    if (NOT_THE_BOOK.includes(table)) continue;
    const rows = await h.runtime.db.query<{ said: Record<string, unknown> }>(
      `select to_jsonb(t) - $1::text[] as said from ${table} t
        where ${IN_THE_BOOK[table] ?? (marked ? 't.taken_out_by is null' : 'true')}`,
      [BOOKKEEPING],
    );
    for (const { said } of rows)
      out[`${table}|${typeof said.id === 'string' ? said.id : JSON.stringify(said)}`] = said;
  }
  return out;
}

/** What one state of the book says otherwise than another, row by row and column by column. */
export function differences(before: Book, after: Book): string[] {
  const text = (value: unknown): string => JSON.stringify(value ?? null);
  const out: string[] = [];
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const [was, is] = [before[key], after[key]] as (Record<string, unknown> | undefined)[];
    if (was === undefined) out.push(`${key} is new: ${text(is).slice(0, 300)}`);
    else if (is === undefined) out.push(`${key} is gone: ${text(was).slice(0, 300)}`);
    else
      for (const column of new Set([...Object.keys(was), ...Object.keys(is)]))
        if (text(was[column]) !== text(is[column]))
          out.push(`${key} ${column}: ${text(was[column])} became ${text(is[column])}`);
  }
  return out.sort();
}
