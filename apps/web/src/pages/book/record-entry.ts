import type {
  BookChange,
  BookFile,
  BookKind,
  BookNameChoice,
  BookParty,
  BookRecord,
} from '@pb/contracts';
import { D } from '@pb/calc';
import { BOOK_KIND_SPECS, bookField, bookFieldsOf } from '@pb/validation';
import type { BookField } from '@pb/validation';
import { ApiError } from '../../api/client.js';
import { describeActionError } from '../../app/mutations.js';
import { changeText, nameKey, oneOfWords, sentence } from './book.js';
import { asTyped, readTyped } from './form-values.js';
import { nameOf } from './names.js';

/*
 * One record in a form (decision 0041, D6): what was typed as the API takes it, what is wrong
 * with it, and what became of it. Pure: the form itself is RecordForm.tsx.
 */

/** What was typed, by field. */
export type Typed = Readonly<Record<string, string>>;
/** What the page a form opens from has settled already, by field, as the record keeps it. */
export type Facts = Readonly<Record<string, string>>;
/** What the person said of a name that is close to one on record, by its nameKey: that record, or null for a new one. */
export type SaidNames = Readonly<Record<string, string | null>>;

/** The fields a form asks for: every one of the kind that is not settled. */
export const fieldsShown = (kind: BookKind, fixed: Facts): BookField[] =>
  bookFieldsOf(kind).filter((field) => !(field.key in fixed));

/** What the form opens with: the record as it stands, or nothing yet. */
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
  'count',
]);

function isSame(field: BookField, a: string | null, b: string | null): boolean {
  if (a === null || b === null) return a === b;
  return FIGURES.has(field.type) ? D(a).eq(D(b)) : a === b;
}

export interface FormNow {
  kind: BookKind;
  /** The record it changes, or null for a new one. */
  record: BookRecord | null;
  fixed: Facts;
  typed: Typed;
}

export interface ReadForm {
  /** What would be written: for a change, only the fields that changed. */
  values: Record<string, string | null>;
  /** What is wrong, by field. */
  problems: Record<string, string>;
}

const NEEDED = 'This is needed.';

export function readForm({ kind, record, fixed, typed }: FormNow): ReadForm {
  const start = startOf(kind, record);
  const values: Record<string, string | null> = { ...fixed };
  const problems: Record<string, string> = {};
  const given = new Set(Object.keys(fixed));
  for (const field of fieldsShown(kind, fixed)) {
    const { key } = field;
    const text = typed[key] ?? '';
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
    else if (field.required === true) problems[key] = NEEDED;
    if (record === null ? read.value !== null : !isSame(field, read.value, before))
      values[key] = read.value;
  }
  for (const group of BOOK_KIND_SPECS[kind].oneOf ?? []) {
    const [first] = group;
    if (first !== undefined && !group.some((key) => given.has(key)))
      problems[first] = `Give at least one of ${oneOfWords(kind, group)}.`;
  }
  return { values, problems };
}

/** The groups a form still has to be given one of, in words; what the page settled is given. */
export const groupsAsked = (kind: BookKind, fixed: Facts): string[] =>
  (BOOK_KIND_SPECS[kind].oneOf ?? [])
    .filter((group) => !group.some((key) => key in fixed))
    .map((group) => `Give at least one of ${oneOfWords(kind, group)}.`);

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
  /** About the form as a whole, or about a field it does not show. */
  rest: readonly string[];
}

/** What a refusal is about, each part where the person can act on it. Nothing of the form was kept. */
export function refusalOf(error: unknown, shown: readonly Pick<BookField, 'key'>[]): Refusal {
  const fields: Record<string, string> = {};
  const rest: string[] = [];
  let reason: string | null = null;
  const issues = error instanceof ApiError ? (error.problem.errors ?? []) : [];
  for (const { path, message } of issues) {
    const key = path.startsWith('values.') ? path.slice('values.'.length) : null;
    const words = sentence(message);
    if (path === 'reason') reason = words;
    else if (key !== null && shown.some((field) => field.key === key))
      fields[key] = [fields[key], words].filter((one) => one !== undefined).join(' ');
    else if (key !== null || path === 'values') rest.push(words);
    else return { fields: {}, reason: null, rest: [describeActionError(error)] };
  }
  return { fields, reason, rest: issues.length === 0 ? [describeActionError(error)] : rest };
}

/* ---- What became of it ---- */

/** As many changes as one line can say; the record itself shows the rest. */
const MOST_CHANGES = 4;

const changeWords = (change: BookChange, row: BookFile['rows'][number]): string => {
  const { before, after } = changeText(change, row);
  const from = change.before === null ? 'no value' : before;
  return `${change.label} from ${from} to ${change.after === null ? 'no value' : after}.`;
};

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
): string {
  const row = file.rows[0];
  if (row === undefined || !isOnRecord(file)) return WAITS;
  if (row.effect === 'unchanged')
    return `Nothing changed: ${row.title} is on record as you entered it.`;
  const { label } = BOOK_KIND_SPECS[kind];
  const said = [`${label} ${row.effect === 'new' ? 'added' : 'changed'}: ${row.title}.`];
  if (row.effect === 'changed') {
    said.push(
      ...row.changes.slice(0, MOST_CHANGES).map((change) => changeWords(change, row)),
      ...(row.changes.length > MOST_CHANGES
        ? [`And ${row.changes.length - MOST_CHANGES} more.`]
        : []),
    );
    // A list a value cannot be taken out of, a type a record cannot be without: said, not swallowed.
    if (isChange)
      for (const key of Object.keys(sent))
        if (!row.changes.some((change) => change.field === key))
          said.push(`${bookField(kind, key)?.label ?? key} stays as it was.`);
  }
  for (const finding of row.findings)
    if (finding.severity !== 'error') said.push(sentence(finding.message));
  return said.join(' ');
}
