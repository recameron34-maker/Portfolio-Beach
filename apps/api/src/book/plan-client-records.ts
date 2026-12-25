import { randomUUID } from 'node:crypto';
import { RELATION_KINDS, isRelationKind } from '@pb/contracts';
import type { RelationKind } from '@pb/contracts';
import { BOOK_KIND_SPECS } from '@pb/validation';
import { fieldsOf } from './client-columns.js';
import { finding } from './model.js';
import type { ClientRecord, DraftRow, Party } from './model.js';
import { facts } from './plan-parties.js';
import type { KindPlanner, Plan } from './plan.js';
import { ADDRESS_TAKEN, KNOWN_BY, samePerson, sameThing, says } from './same-client-record.js';

/*
 * What a row of the investor relations workbook is about (decision 0041 D40): a record of a client
 * is known by what it says, so a workbook that is filled in further and loaded again finds what it
 * brought before.
 */

const planner: KindPlanner = { link: linkClientRecord };
export const CLIENT_RECORD_PLANNERS = Object.fromEntries(
  RELATION_KINDS.map((kind) => [kind, planner]),
) as Record<RelationKind, KindPlanner>;

function linkClientRecord(plan: Plan, row: DraftRow): void {
  const { kind } = row;
  if (!isRelationKind(kind)) return;
  const client = kind === 'client_answer' ? null : plan.party(row, 'client');
  if (client === null && kind !== 'client_answer') return;
  const onRecord = plan.input.record.clientRecords.filter(({ of }) => of === kind);
  const own = row.recordId === null ? undefined : onRecord.find(({ id }) => id === row.recordId);
  if (own !== undefined && own.client !== client) {
    finding(
      row,
      'error',
      'other_record',
      `This is kept of ${own.client?.name ?? 'another client'}. Add another client's as a new one.`,
      'client',
    );
    return;
  }
  const missing = BOOK_KIND_SPECS[kind].fields.some(
    ({ key, required }) => required === true && key !== 'client' && says(row, own, key) === null,
  );
  if (missing) return;
  const others = [
    ...onRecord.filter((one) => one.client === client),
    ...[...plan.newPairs.values()].filter(
      (one): one is ClientRecord =>
        one.kind === 'client_record' && one.of === kind && one.client === client,
    ),
  ].filter((one) => one !== own);
  const isPerson = kind === 'client_person';
  const found = isPerson ? samePerson(plan, row, own, others) : null;
  if (found?.isUnsure === true) return;
  const same = isPerson ? found?.person : sameThing(plan, kind, row, own, others);
  if (own !== undefined && same !== undefined) {
    const [field = 'client'] = isPerson ? ['email'] : KNOWN_BY[kind];
    finding(
      row,
      'error',
      'already_on_record',
      isPerson
        ? ADDRESS_TAKEN
        : 'Another record of this client says the same. Change that one, or say here what is different.',
      field,
    );
    return;
  }
  const record = own ?? same ?? opened(kind, client);
  if (!record.onRecord) {
    row.opens.add(record);
    plan.newPairs.set(`client_record|${record.id}`, record);
  }
  row.subject = record;
  const fields = fieldsOf(kind);
  // An address that is somebody else's is not kept of this one.
  facts(
    plan,
    row,
    record,
    found?.withoutAddress === true ? fields.filter((field) => field !== 'email') : fields,
  );
}

function opened(of: RelationKind, client: Party | null): ClientRecord {
  return {
    kind: 'client_record',
    of,
    id: randomUUID(),
    onRecord: false,
    client,
    facts: {},
    said: new Map(),
  };
}
