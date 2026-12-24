import { randomUUID } from 'node:crypto';
import { RELATION_KINDS, isRelationKind } from '@pb/contracts';
import type { RelationKind } from '@pb/contracts';
import { BOOK_KIND_SPECS, normalizeName } from '@pb/validation';
import { fieldsOf } from './client-columns.js';
import { factNow, finding } from './model.js';
import type { ClientRecord, DraftRow, Party, Text } from './model.js';
import { facts } from './plan-parties.js';
import type { KindPlanner, Plan } from './plan.js';

/*
 * What a row of the investor relations workbook is about (decision 0041 D40): a record of a client
 * is known by what it says, so a workbook that is filled in further and loaded again finds what it
 * brought before.
 */

/** What makes two rows one record, beside the client: a workbook that is loaded again finds its own. */
const KNOWN_BY: Readonly<Record<Exclude<RelationKind, 'client_person'>, readonly string[]>> = {
  client_meeting: ['date', 'contactKind', 'subject'],
  client_request: ['askedOn', 'subject'],
  client_report: ['reportKind', 'about', 'howOften'],
  client_term: ['topic', 'about', 'subject'],
  client_interest: ['about'],
  client_date: ['date', 'subject'],
  client_answer: ['question'],
};
const alike = (value: Text): string => (value === null ? '' : normalizeName(value) || value);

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
  const same =
    kind === 'client_person' ? samePerson(row, own, others) : sameThing(kind, row, own, others);
  if (own !== undefined && same !== undefined) {
    const [field = 'client'] = kind === 'client_person' ? ['email'] : KNOWN_BY[kind];
    finding(
      row,
      'error',
      'already_on_record',
      kind === 'client_person'
        ? 'Another person of this client is on record with this email address.'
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
  facts(plan, row, record, fieldsOf(kind));
}

/** What a row says of a field: a form leaves out what it does not change. */
const says = (row: DraftRow, own: ClientRecord | undefined, field: string): Text =>
  own === undefined || row.given.has(field)
    ? (row.values[field] ?? null)
    : (own.facts[field] ?? null);

function sameThing(
  kind: Exclude<RelationKind, 'client_person'>,
  row: DraftRow,
  own: ClientRecord | undefined,
  others: readonly ClientRecord[],
): ClientRecord | undefined {
  const keys = KNOWN_BY[kind];
  const mine = keys.map((key) => alike(says(row, own, key))).join('|');
  return others.find((one) => keys.map((key) => alike(factNow(one, key))).join('|') === mine);
}

/** A person is known by the email address, and by the name while one of the two has none. */
function samePerson(
  row: DraftRow,
  own: ClientRecord | undefined,
  others: readonly ClientRecord[],
): ClientRecord | undefined {
  const email = says(row, own, 'email');
  const byEmail =
    email === null ? undefined : others.find((one) => factNow(one, 'email') === email);
  if (byEmail !== undefined || own !== undefined) return byEmail;
  const name = says(row, own, 'fullName');
  const named = others.filter((one) => alike(factNow(one, 'fullName')) === alike(name));
  const byName = email === null ? named[0] : named.find((one) => factNow(one, 'email') === null);
  if (byName === undefined && named.length > 0)
    finding(
      row,
      'note',
      'second_address',
      `${name ?? ''} is on record with another email address, so this adds a second person. If it is one person, leave this row out and change the address in their form.`,
      'email',
    );
  return byName;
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
