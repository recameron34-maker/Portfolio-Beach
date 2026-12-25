import { eq } from 'drizzle-orm';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { inChunks } from '../common/batch.js';
import {
  ANSWER,
  KIND_THERE,
  PERSON,
  RECORD,
  RECORD_KINDS,
  TABLE_OF_RELATION,
} from './client-columns.js';
import type { ClientRecord } from './model.js';
import { notWritten } from './work.js';
import type { NewFact, Work } from './work.js';
import { columnsOf, patchOf } from './write-parties.js';

/* What investor relations keeps of a client, written once each (work.ts). */

export async function writeClientRecords(work: Work): Promise<void> {
  const { tx } = work.approval;
  const { clientPerson: p, clientRecord: r, clientAnswer: a } = schema;
  const all = work.newOf('client_record');
  const people = all.filter(({ entity }) => entity.of === 'client_person');
  const answers = all.filter(({ entity }) => entity.of === 'client_answer');
  const records = all.flatMap(({ entity }) => {
    const kind = RECORD_KINDS.find((one) => one === entity.of);
    return kind === undefined ? [] : [{ entity, kind: KIND_THERE[kind] }];
  });
  const clientId = ({ client }: ClientRecord): string => client?.id ?? '';
  for (const batch of inChunks(people))
    await tx.insert(p).values(
      batch.map(({ entity }) => ({
        fullName: '',
        ...columnsOf(PERSON, entity.facts),
        id: entity.id,
        clientId: clientId(entity),
      })),
    );
  for (const batch of inChunks(records))
    await tx.insert(r).values(
      batch.map(({ entity, kind }) => ({
        ...columnsOf(RECORD, entity.facts),
        id: entity.id,
        clientId: clientId(entity),
        kind,
      })),
    );
  for (const batch of inChunks(answers))
    await tx.insert(a).values(
      batch.map(({ entity }) => ({
        question: '',
        answer: '',
        ...columnsOf(ANSWER, entity.facts),
        id: entity.id,
      })),
    );
  // What was said of a client stays in its record: an event names the record and what changed of it.
  for (const { entity, row } of all)
    work.event(`${entity.of}.create`, TABLE_OF_RELATION[entity.of], entity.id, row, {
      ...(entity.client === null ? {} : { clientId: entity.client.id }),
    });
  for (const { entity, facts: changed } of work.changesOf('client_record')) {
    if ((await update(tx, entity, changed)) !== 1) throw notWritten('A record of a client');
    for (const row of new Set(changed.map((f) => f.row)))
      work.event(`${entity.of}.update`, TABLE_OF_RELATION[entity.of], entity.id, row, {
        fields: changed.filter((f) => f.row === row).map((f) => f.write.field),
      });
  }
}

async function update(
  tx: Tx,
  { of, id }: ClientRecord,
  changed: readonly NewFact[],
): Promise<number> {
  const { clientPerson: p, clientRecord: r, clientAnswer: a } = schema;
  if (of === 'client_person')
    return (await tx.update(p).set(patchOf(PERSON, changed)).where(eq(p.id, id)).returning())
      .length;
  if (of === 'client_answer')
    return (await tx.update(a).set(patchOf(ANSWER, changed)).where(eq(a.id, id)).returning())
      .length;
  return (await tx.update(r).set(patchOf(RECORD, changed)).where(eq(r.id, id)).returning()).length;
}
