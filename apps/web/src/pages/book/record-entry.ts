import type { BookFile, BookKind, BookNameChoice, BookParty, BookRecord } from '@pb/contracts';
import { D } from '@pb/calc';
import { BOOK_KIND_SPECS, bookField, bookFieldsOf, opensAloneInForm } from '@pb/validation';
import type { BookField } from '@pb/validation';
import { ApiError } from '../../api/client.js';
import { describeActionError } from '../../app/mutations.js';
import { changeWords, fieldsUsed, nameKey, oneOfWords, sentence } from './book.js';
import { asTyped, readTyped } from './form-values.js';
import { nameOf } from './names.js';

/*
 * One record in a form (decision 0041, D6): what was typed as the API takes it, what is wrong
 * with it, and what became of it. Pure: the form itself is RecordForm.tsx.
 */

/** What was typed, by field. */
export type Typed = Readonly<Record<string, string>>;
/**
 * What the page a form opens from has settled already, by field, as the record keeps it. Null is a
 * field that another one settles, as an investment's number does its company: the form neither asks
 * for it nor sends it.
 */
export type Facts = Readonly<Record<string, string | null>>;
/**
 * What the page a form opens from has to be told, by field, in the words that stand under it there:
 * the form cannot be sent without it, though the kind can do without it elsewhere.
 */
export type Asks = Readonly<Record<string, string>>;
/** What the person said of a name that is close to one on record, by its nameKey: that record, or null for a new one. */
export type SaidNames = Readonly<Record<string, string | null>>;

/** What only a new record is asked: once a deal is on record, the pipeline moves it and keeps its notes. */
const ASKED_ONCE: Readonly<Partial<Record<BookKind, readonly string[]>>> = {
  deal: ['stage', 'note'],
};
/**
 * How a deal ended. One that is on record is passed and closed on its page, so its form asks for
 * none of this until it is over: then the answer it was brought in with can be put right.
 */
const HOW_IT_ENDED: readonly string[] = [
  'outcome',
  'decidedOn',
  'passReason',
  'askedAmount',
  'receivedAmount',
];

/** Whether a form for a record on record still asks for a field. */
const isStillAsked = (kind: BookKind, { values }: BookRecord, key: string): boolean =>
  ASKED_ONCE[kind]?.includes(key) !== true &&
  !(kind === 'deal' && HOW_IT_ENDED.includes(key) && (values.outcome ?? null) === null);

/** The fields a form asks for: those the kind, or the record it changes, has a place for and nothing has settled. */
export const fieldsShown = (kind: BookKind, fixed: Facts, record: BookRecord | null): BookField[] =>
  fieldsUsed(kind, record === null ? [] : [record]).filter(
    ({ key }) => !(key in fixed) && (record === null || isStillAsked(kind, record, key)),
  );

/**
 * What a new record needs besides, which its fields do not say: the day it began, or for a fund
 * commitment the day of its figures in that place. One on record has it.
 */
const BEGINNING: Readonly<Partial<Record<BookKind, readonly string[]>>> = {
  client_commitment: ['commitmentDate'],
  commitment: ['commitmentDate', 'asOf'],
  deal: ['receivedDate'],
};

/** The groups of which the form is still to be given one, by the fields it shows. */
function groupsOpen(
  kind: BookKind,
  fixed: Facts,
  record: BookRecord | null,
  shown: readonly BookField[],
): string[][] {
  const began = record === null ? BEGINNING[kind] : undefined;
  return [...(BOOK_KIND_SPECS[kind].oneOf ?? []), ...(began === undefined ? [] : [began])]
    .filter((group) => !group.some((key) => key in fixed))
    .map((group) => group.filter((key) => shown.some((field) => field.key === key)));
}

const lacks = (record: BookRecord | null, key: string): boolean =>
  record !== null && (record.values[key] ?? null) === null;

/** Whether a new investment is only opened, by what was typed: payments and values follow then. */
const isOpenedAlone = (kind: BookKind, record: BookRecord | null, typed: Typed): boolean =>
  record === null && opensAloneInForm(kind, (key) => (typed[key] ?? '').trim() !== '');

/**
 * What a form cannot be sent without: the required fields, the last one left of a group, and what
 * its page asks for. What the record itself lacks is no fault of a change to something else.
 */
export function fieldsNeeded(
  kind: BookKind,
  fixed: Facts,
  record: BookRecord | null,
  typed: Typed = {},
  asks: Asks = {},
): ReadonlySet<string> {
  const shown = fieldsShown(kind, fixed, record);
  const alone = groupsOpen(kind, fixed, record, shown).filter((group) => group.length === 1);
  const without = isOpenedAlone(kind, record, typed) ? DATE_OF_FIGURES : null;
  return new Set(
    [
      ...shown
        .filter((field) => field.required === true || field.key in asks)
        .map((field) => field.key),
      ...alone.flat(),
    ].filter((key) => !lacks(record, key) && key !== without),
  );
}

/** The date of the figures, in the kinds whose record shows the latest it has. */
const DATE_OF_FIGURES = 'asOf';
const SHOWN_AT_LATEST: ReadonlySet<BookKind> = new Set(['holding', 'commitment', 'fund_holding']);

/** Whether a field is the date that the figures after it in the form belong to. */
export const isDateOfFigures = (kind: BookKind, field: Pick<BookField, 'key'>): boolean =>
  SHOWN_AT_LATEST.has(kind) && field.key === DATE_OF_FIGURES;

/**
 * The record a form changes, as far as it stands for the date that was typed. The figures of a
 * date stay with it: a form that gives another date starts without them, and carries none over.
 */
export function standingAt(
  kind: BookKind,
  record: BookRecord | null,
  typed: Typed,
): BookRecord | null {
  const date = (typed[DATE_OF_FIGURES] ?? '').trim();
  if (record === null || !SHOWN_AT_LATEST.has(kind)) return record;
  if (date === '' || date === record.values[DATE_OF_FIGURES]) return record;
  const keys = bookFieldsOf(kind).map(({ key }) => key);
  const figures = keys.slice(keys.indexOf(DATE_OF_FIGURES) + 1);
  return {
    ...record,
    values: { ...record.values, ...Object.fromEntries(figures.map((key) => [key, null])) },
  };
}

/** What stands in the fields that nobody has typed in: the record as it stands, or nothing yet. */
export function startOf(kind: BookKind, record: BookRecord | null): Record<string, string> {
  return Object.fromEntries(
    bookFieldsOf(kind).map((field) => [
      field.key,
      asTyped(field, record?.values[field.key] ?? null),
    ]),
  );
}

/** Whether anything was typed that would be lost. */
export const isTouched = (start: Typed, typed: Typed): boolean =>
  Object.keys(typed).some((key) => (typed[key] ?? '').trim() !== (start[key] ?? '').trim());

const FIGURES: ReadonlySet<BookField['type']> = new Set([
  'amount',
  'signed',
  'percent',
  'multiple',
  'quantity',
  'count',
]);

function isSame(field: BookField, a: string | null, b: string | null): boolean {
  if (a === null || b === null) return a === b;
  return FIGURES.has(field.type) ? D(a).eq(D(b)) : a === b;
}

/**
 * Whether a field says what it said when the form was sent. A figure is written out in full once
 * the person leaves its field ("0.92" becomes "0.9200"), and says the same then.
 */
export function saysTheSame(kind: BookKind, key: string, sent: Typed, now: Typed): boolean {
  if (sent[key] === now[key]) return true;
  const field = bookField(kind, key);
  if (field === undefined) return false;
  const [was, is] = [sent, now].map((typed) => readTyped(field, typed[key] ?? ''));
  return (
    was !== undefined &&
    is !== undefined &&
    'value' in was &&
    'value' in is &&
    isSame(field, was.value, is.value)
  );
}

export interface FormNow {
  kind: BookKind;
  /** The record it changes, or null for a new one. */
  record: BookRecord | null;
  fixed: Facts;
  asks?: Asks | undefined;
  /** Only the fields that somebody typed in. */
  typed: Typed;
}

export interface ReadForm {
  /** What would be written: for a change, only the fields that changed. */
  values: Record<string, string | null>;
  /** What is wrong, by field. */
  problems: Record<string, string>;
}

const NEEDED = 'This is needed.';

export function readForm({ kind, record: opened, fixed, asks, typed }: FormNow): ReadForm {
  const record = standingAt(kind, opened, typed);
  const start = startOf(kind, record);
  const shown = fieldsShown(kind, fixed, record);
  const needed = fieldsNeeded(kind, fixed, record, typed, asks);
  const values: Record<string, string | null> = Object.fromEntries(
    Object.entries(fixed).filter(([, value]) => value !== null),
  );
  const problems: Record<string, string> = {};
  const given = new Set<string>();
  for (const field of shown) {
    const { key } = field;
    const text = typed[key] ?? start[key] ?? '';
    const before = record?.values[key] ?? null;
    // What nobody typed over is not read again: a figure on record may be finer than a form takes.
    const untouched = record !== null && text === start[key];
    const read = untouched ? { value: before } : readTyped(field, text);
    if ('problem' in read) {
      problems[key] = read.problem;
      given.add(key);
      continue;
    }
    if (read.value !== null) given.add(key);
    else if (needed.has(key)) problems[key] = NEEDED;
    if (record === null ? read.value !== null : !isSame(field, read.value, before))
      values[key] = read.value;
  }
  const groups = isOpenedAlone(kind, opened, typed) ? [] : groupsOpen(kind, fixed, opened, shown);
  for (const group of groups) {
    const [first] = group;
    if (first === undefined || group.length === 1 || group.some((key) => given.has(key))) continue;
    if (group.every((key) => lacks(opened, key))) continue;
    problems[first] = atLeastOne(kind, group);
  }
  return { values, problems };
}

/**
 * What the form showed in the fields it sends: the API writes over nothing else. The figures of
 * another date are not the ones it was opened with, and take the place of none of them.
 */
export function shownIn({ kind, record, typed }: FormNow, sent: readonly string[]): Facts {
  const standing = standingAt(kind, record, typed);
  return Object.fromEntries(
    sent.flatMap((key) => {
      const [was, stands] = [record, standing].map((one) => one?.values[key] ?? null);
      return was === undefined || was !== stands ? [] : [[key, was]];
    }),
  );
}

const atLeastOne = (kind: BookKind, group: readonly string[]): string =>
  `Give at least one of ${oneOfWords(kind, group)}.`;

/** What a new investment can be added with in the place of a figure and its date. */
const OR_ALONE =
  ' To add its payments and values later, give its investment date or its exit date instead, and leave As of empty.';

/** The groups a form still has to be given one of, in words. A field that is needed is marked instead. */
export const groupsAsked = (kind: BookKind, fixed: Facts): string[] => {
  const shown = fieldsShown(kind, fixed, null);
  const canBeAlone =
    opensAloneInForm(kind, (key) => key === 'entryDate') && !('entryDate' in fixed);
  return groupsOpen(kind, fixed, null, shown)
    .filter((group) => group.length > 1)
    .map((group) => atLeastOne(kind, group) + (canBeAlone ? OR_ALONE : ''));
};

/* ---- Names that are close to one on record ---- */

const NAME_CHARACTER = /[\p{L}\p{N}]/u;

/** Whether a name stands in a text as itself, and not as the start or the end of a longer one. */
function standsIn(text: string, name: string): boolean {
  for (let at = text.indexOf(name); at >= 0 && name !== ''; at = text.indexOf(name, at + 1)) {
    const before = text.charAt(at - 1);
    const after = text.charAt(at + name.length);
    if (!NAME_CHARACTER.test(before) && !NAME_CHARACTER.test(after)) return true;
  }
  return false;
}

/**
 * The records a refusal names. The API alone says which names are close (one rule, over every
 * other name a record goes by), and says it in a sentence: the name as typed, in quotation marks,
 * then the records.
 */
export function candidatesIn(
  message: string,
  party: BookParty,
  records: readonly BookRecord[],
): BookRecord[] {
  const about = message.replace(/^"[^"]*"/, '');
  const named = records.filter((record) => standsIn(about, nameOf(party, record)));
  // "Example Growth" stands in "Example Growth Partners III" too, though only the longer is meant.
  return named.filter(
    (one) =>
      !named.some((other) => {
        const [short, long] = [nameOf(party, one), nameOf(party, other)];
        return (
          long !== short && long.includes(short) && !standsIn(about.replaceAll(long, ''), short)
        );
      }),
  );
}

/** What the person said of the names the form holds now, as the API takes it. */
export function namesSaid(kind: BookKind, typed: Typed, said: SaidNames): BookNameChoice[] {
  return bookFieldsOf(kind).flatMap(({ key, party }) => {
    if (party === undefined) return [];
    const name = (typed[key] ?? '').trim();
    const recordId = said[nameKey(party, name)];
    return recordId === undefined ? [] : [{ party, name, recordId }];
  });
}

/* ---- What the API says ---- */

export interface Refusal {
  /** Beside the fields they are about. */
  fields: Readonly<Record<string, string>>;
  /** Why a reason is asked for, when that is what is missing. */
  reason: string | null;
  /** Said where it only looks like a slip: it is saved as typed once the person says that it is right. */
  confirm?: string;
  /** About the form as a whole, or about a field it does not show. */
  rest: readonly string[];
}

/** What a refusal is about, each part where the person can act on it. Nothing of the form was kept. */
export function refusalOf(error: unknown, shown: readonly Pick<BookField, 'key'>[]): Refusal {
  const fields: Record<string, string> = {};
  const rest: string[] = [];
  let reason: string | null = null;
  let confirm: string | undefined;
  const issues = error instanceof ApiError ? (error.problem.errors ?? []) : [];
  for (const { path, message } of issues) {
    const key = path.startsWith('values.') ? path.slice('values.'.length) : null;
    const words = sentence(message);
    if (path === 'reason') reason = words;
    else if (path === 'confirmed') confirm = words;
    else if (key !== null && shown.some((field) => field.key === key))
      fields[key] = [fields[key], words].filter((one) => one !== undefined).join(' ');
    else if (key !== null || path === 'values') rest.push(words);
    else return { fields: {}, reason: null, rest: [describeActionError(error)] };
  }
  return {
    fields,
    reason,
    ...(confirm === undefined ? {} : { confirm }),
    rest: issues.length === 0 ? [describeActionError(error)] : rest,
  };
}

/** Said on the page when its form was closed by the time it failed: `enteredWords` of a failure. */
export function notEnteredWords(
  title: string,
  error: unknown,
  { fields, reason, rest }: Refusal,
): string {
  const why = [...Object.values(fields), reason ?? '', ...rest].join(' ').trim();
  // Only a refusal says that nothing was saved.
  return error instanceof ApiError
    ? `${title}: nothing was saved. ${why}`
    : `${sentence(title)} ${why}`;
}

/* ---- What became of it ---- */

/** As many changes as one line can say; the record itself shows the rest. */
export const MOST_CHANGES = 4;

const WAITS =
  'What you entered is kept, and waits for someone who may approve it. It is not on record yet.';

/** Whether what was entered is on record now, and not kept for someone else to approve. */
export const isOnRecord = (file: Pick<BookFile, 'rows'>): boolean =>
  file.rows[0]?.status === 'promoted';

/** What a form did, from the answer: never from what was asked. */
export function enteredWords(
  kind: BookKind,
  file: Pick<BookFile, 'rows'>,
  sent: Readonly<Record<string, string | null>>,
  isChange: boolean,
  /** What was asked about it before it was saved: the person has answered, so it is not said again. */
  answered: readonly string[] = [],
): string {
  const row = file.rows[0];
  if (row === undefined || !isOnRecord(file)) return WAITS;
  const found = row.findings
    .filter(
      ({ severity, message }) =>
        severity !== 'error' && !answered.some((words) => words.includes(message)),
    )
    .map(({ message }) => sentence(message));
  if (row.effect === 'unchanged')
    return found.length === 0
      ? `Nothing changed: ${row.title} is on record as you entered it.`
      : [sentence(`Nothing changed on ${row.title}`), ...found].join(' ');
  const { label } = BOOK_KIND_SPECS[kind];
  const said = [sentence(`${label} ${row.effect === 'new' ? 'added' : 'changed'}: ${row.title}`)];
  if (row.effect === 'changed') {
    said.push(
      ...row.changes.slice(0, MOST_CHANGES).map((change) => sentence(changeWords(change, row))),
      ...(row.changes.length > MOST_CHANGES
        ? [`And ${row.changes.length - MOST_CHANGES} more.`]
        : []),
    );
    // A list a value cannot be taken out of, a type a record cannot be without: said, not swallowed.
    if (isChange)
      for (const key of Object.keys(sent)) {
        const isSaid = [...row.changes, ...row.findings].some(({ field }) => field === key);
        // The date of a figure stands in the label of that figure.
        if (!isSaid && !isDateOfFigures(kind, { key }))
          said.push(`${bookField(kind, key)?.label ?? key} stays as it was.`);
      }
  }
  said.push(...found);
  return said.join(' ');
}
