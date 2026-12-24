import type { PgTable } from 'drizzle-orm/pg-core';
import type { BookValues, RelationKind } from '@pb/contracts';
import type { schema } from '@pb/db';
import { BOOK_KIND_SPECS } from '@pb/validation';
import type { Text } from './model.js';
import type { To } from './write-parties.js';

/*
 * Where what investor relations keeps of its clients is kept (decision 0041 D40, migration 0102):
 * the facts of a client itself, and the people, meetings and calls, requests, reporting needs,
 * special terms, interest, key dates and answered questions beside it. Which column holds which
 * field stands here once, for a file, a form, a list and for taking a file back.
 */

type Columns<T extends PgTable> = Readonly<Record<string, keyof T['$inferInsert'] & string>>;

/** The facts of a client beside its name and the other names it goes by. */
export const CLIENT_COLUMNS = {
  status: 'statusCode',
  investorType: 'investorType',
  city: 'city',
  country: 'country',
  lookedAfterBy: 'lookedAfterBy',
  standIn: 'standIn',
  consultant: 'consultant',
  fiscalYearEnd: 'fiscalYearEnd',
  reportingCurrency: 'reportingCurrency',
  smallestCommitment: 'smallestCommitment',
  largestCommitment: 'largestCommitment',
  investsIn: 'investsIn',
  howTheyDecide: 'howTheyDecide',
  noMarketing: 'noMarketing',
  note: 'note',
  source: 'source',
} as const satisfies Columns<typeof schema.client>;

const PERSON_COLUMNS = {
  fullName: 'fullName',
  firm: 'firm',
  title: 'title',
  role: 'roleCode',
  email: 'email',
  phone: 'phone',
  city: 'city',
  advisoryCommittees: 'advisoryCommittees',
  prefers: 'prefers',
  stillThere: 'stillThere',
  leftOn: 'leftOn',
  note: 'note',
  source: 'source',
} as const satisfies Columns<typeof schema.clientPerson>;

/** One table for six kinds: a column means what the field of the kind says. */
const RECORD_COLUMNS = {
  about: 'about',
  contactKind: 'typeCode',
  requestKind: 'typeCode',
  reportKind: 'typeCode',
  topic: 'typeCode',
  stage: 'typeCode',
  subject: 'subject',
  date: 'onDate',
  askedOn: 'onDate',
  agreedOn: 'onDate',
  decisionExpected: 'onDate',
  due: 'dueDate',
  nextStepDue: 'dueDate',
  answeredOn: 'endedOn',
  endsOn: 'endedOn',
  status: 'statusCode',
  theirPeople: 'peopleThere',
  askedBy: 'peopleThere',
  goesTo: 'peopleThere',
  ourPeople: 'peopleHere',
  handledBy: 'peopleHere',
  nextStep: 'nextStep',
  toDo: 'nextStep',
  nextStepBy: 'nextStepBy',
  howOften: 'howOften',
  repeats: 'howOften',
  daysAfter: 'daysAfter',
  form: 'formCode',
  feesBasis: 'feesBasis',
  likelyAmount: 'amount',
  inCurrency: 'currency',
  howSure: 'howSure',
  whyDeclined: 'declinedBecause',
  note: 'note',
  wishes: 'note',
  source: 'source',
} as const satisfies Columns<typeof schema.clientRecord>;

const ANSWER_COLUMNS = {
  question: 'question',
  answer: 'answer',
  topic: 'topic',
  approvedBy: 'approvedBy',
  approvedOn: 'approvedOn',
  lookAgainOn: 'lookAgainOn',
  source: 'source',
} as const satisfies Columns<typeof schema.clientAnswer>;

const FLAGS = new Set(['noMarketing', 'stillThere']);
const COUNTS = new Set(['daysAfter']);
const kept = (field: string, value: Text): string | number | boolean | null =>
  value === null
    ? null
    : FLAGS.has(field)
      ? value === 'true'
      : COUNTS.has(field)
        ? Number(value)
        : value;

/** How the fields fill the columns of a table (write-parties.ts). */
export const filling = <T extends PgTable>(columns: Columns<T>): To<T> =>
  Object.fromEntries(
    Object.entries(columns).map(([field, column]) => [
      field,
      (value: Text) => ({ [column]: kept(field, value) }) as Partial<T['$inferInsert']>,
    ]),
  );

export const PERSON = filling<typeof schema.clientPerson>(PERSON_COLUMNS);
export const RECORD = filling<typeof schema.clientRecord>(RECORD_COLUMNS);
export const ANSWER = filling<typeof schema.clientAnswer>(ANSWER_COLUMNS);

/** How the facts of each of these records fill the columns of its table, by the table. */
export const RELATION_FACTS = {
  'rel.client_person': PERSON,
  'rel.client_record': RECORD,
  'rel.client_answer': ANSWER,
};

/** The kind of record each of the six is in its table. */
export const KIND_THERE = {
  client_meeting: 'meeting',
  client_request: 'request',
  client_report: 'report',
  client_term: 'term',
  client_interest: 'interest',
  client_date: 'date',
} as const satisfies Partial<Record<RelationKind, schema.ClientRecordKind>>;
export type RecordKind = keyof typeof KIND_THERE;
export const RECORD_KINDS = Object.keys(KIND_THERE) as RecordKind[];

/** The fields of a kind that its own table holds: all but the client it is of. */
export const fieldsOf = (kind: RelationKind): string[] =>
  BOOK_KIND_SPECS[kind].fields.map(({ key }) => key).filter((key) => key !== 'client');

/** A row as its columns hold it, in the words of a form. */
export type Held = Readonly<Record<string, unknown>>;
const said = (value: unknown): Text =>
  typeof value === 'string'
    ? value
    : typeof value === 'number' || typeof value === 'boolean'
      ? String(value)
      : null;
const columnsOfKind = (kind: RelationKind): Readonly<Record<string, string>> =>
  kind === 'client_person'
    ? PERSON_COLUMNS
    : kind === 'client_answer'
      ? ANSWER_COLUMNS
      : RECORD_COLUMNS;
export function valuesHeld(columns: Readonly<Record<string, string>>, row: Held): BookValues {
  const values: BookValues = {};
  for (const [field, column] of Object.entries(columns)) values[field] = said(row[column]);
  return values;
}
export function valuesOf(kind: RelationKind, row: Held): BookValues {
  const all = valuesHeld(columnsOfKind(kind), row);
  return Object.fromEntries(fieldsOf(kind).map((field) => [field, all[field] ?? null]));
}

/** The table that holds the records of each kind. */
export const TABLE_OF_RELATION = {
  client_person: 'rel.client_person',
  client_meeting: 'rel.client_record',
  client_request: 'rel.client_record',
  client_report: 'rel.client_record',
  client_term: 'rel.client_record',
  client_interest: 'rel.client_record',
  client_date: 'rel.client_record',
  client_answer: 'rel.client_answer',
} as const satisfies Record<RelationKind, string>;
