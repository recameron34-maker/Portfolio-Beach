import { and, eq, getTableColumns, sql } from 'drizzle-orm';
import type { AnyColumn, SQL } from 'drizzle-orm';
import type { BookKind, RelationKind } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { namesOf } from '../common/names.js';
import { KIND_THERE, RECORD_KINDS, valuesOf } from './client-columns.js';
import type { Held, RecordKind } from './client-columns.js';
import type { ClientRecord, Party } from './model.js';
import type { RecordRow, RecordsOf } from './records.js';

/* What investor relations keeps of its clients, as it is on record (records.ts). */

const { client: cl, clientPerson: p, clientRecord: r, clientAnswer: a } = schema;

type Kept = Held & { id: string; sort: string; updatedAt: Date; client?: string };
const rowOf = (kind: RelationKind, row: Kept): RecordRow => ({
  id: row.id,
  sort: row.sort,
  updatedAt: row.updatedAt,
  values: { ...(row.client === undefined ? {} : { client: row.client }), ...valuesOf(kind, row) },
});

const people: RecordsOf = async (tx, ask) => {
  const list = ask({
    sort: sql`lower(${p.fullName})`,
    id: p.id,
    names: [p.fullName, p.firm, p.email, ...namesOf('client')],
    client: p.clientId,
  });
  const rows = await tx
    .select({ ...getTableColumns(p), sort: list.sort, client: cl.name })
    .from(p)
    .innerJoin(cl, eq(cl.id, p.clientId))
    .where(list.where)
    .orderBy(...list.orderBy)
    .limit(list.limit);
  return rows.map((row) => rowOf('client_person', row));
};

/** What a list of each kind is sorted by: the day it is about, or what it is. */
const SORT: Readonly<Record<RecordKind, SQL | AnyColumn>> = {
  client_meeting: r.onDate,
  client_request: r.onDate,
  client_report: cl.name,
  client_term: cl.name,
  client_interest: r.about,
  client_date: r.onDate,
};
const recordsOf =
  (kind: RecordKind): RecordsOf =>
  async (tx, ask) => {
    const list = ask({
      sort: sql`lower(coalesce(${SORT[kind]}::text, ''))`,
      id: r.id,
      names: [r.subject, r.about, r.peopleThere, r.peopleHere, ...namesOf('client')],
      client: r.clientId,
    });
    const rows = await tx
      .select({ ...getTableColumns(r), sort: list.sort, client: cl.name })
      .from(r)
      .innerJoin(cl, eq(cl.id, r.clientId))
      .where(and(list.where, eq(r.kind, KIND_THERE[kind])))
      .orderBy(...list.orderBy)
      .limit(list.limit);
    return rows.map((row) => rowOf(kind, row));
  };

const answers: RecordsOf = async (tx, ask) => {
  const list = ask({
    sort: sql`lower(${a.question})`,
    id: a.id,
    names: [a.question, a.answer],
  });
  const rows = await tx
    .select({ ...getTableColumns(a), sort: list.sort })
    .from(a)
    .where(list.where)
    .orderBy(...list.orderBy)
    .limit(list.limit);
  return rows.map((row) => rowOf('client_answer', row));
};

export const CLIENT_RECORDS = {
  client_person: people,
  client_meeting: recordsOf('client_meeting'),
  client_request: recordsOf('client_request'),
  client_report: recordsOf('client_report'),
  client_term: recordsOf('client_term'),
  client_interest: recordsOf('client_interest'),
  client_date: recordsOf('client_date'),
  client_answer: answers,
} satisfies Record<RelationKind, RecordsOf>;

/** Every one of the kinds a file has rows of, as a row is held against it (plan-client-records.ts). */
export async function loadClientRecords(
  tx: Tx,
  clientOf: (id: string) => Party,
  kinds: ReadonlySet<BookKind>,
): Promise<ClientRecord[]> {
  const record = (
    of: RelationKind,
    row: Held & { id: string; clientId?: string },
  ): ClientRecord => ({
    kind: 'client_record',
    of,
    id: row.id,
    onRecord: true,
    client: row.clientId === undefined ? null : clientOf(row.clientId),
    facts: valuesOf(of, row),
    said: new Map(),
  });
  const there = new Map<string, RecordKind>(RECORD_KINDS.map((kind) => [KIND_THERE[kind], kind]));
  return [
    ...(kinds.has('client_person')
      ? (await tx.select().from(p).orderBy(p.createdAt, p.id)).map((row) =>
          record('client_person', row),
        )
      : []),
    ...(RECORD_KINDS.some((kind) => kinds.has(kind))
      ? (await tx.select().from(r).orderBy(r.createdAt, r.id)).flatMap((row) => {
          const kind = there.get(row.kind);
          return kind === undefined ? [] : [record(kind, row)];
        })
      : []),
    ...(kinds.has('client_answer')
      ? (await tx.select().from(a).orderBy(a.createdAt, a.id)).map((row) =>
          record('client_answer', row),
        )
      : []),
  ];
}
