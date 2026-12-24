import type { BookChoices, BookFinding, BookKind, BookReading, BookRow } from '@pb/contracts';
import { bookField } from '@pb/validation';
import { isAboutTotals, listAsked, mayBeEmpty, saidAnswer } from './answers.js';
import type { TotalsQuestion } from './answers.js';
import {
  askedBy,
  currencyOf,
  hasOwnProblem,
  isFromAnswer,
  isSheetLeftOut,
  lowerFirst,
  ownProblems,
  RECORD_LACKED,
  rowsText,
  stillAsked,
  valueText,
} from './book.js';
import type { NameItem, NeedItem, SettleItem } from './book.js';
import {
  isColumnSaid,
  rowsLeftOut,
  saidColumn,
  saidKind,
  saidName,
  saidSameAs,
  sayName,
  saySameAs,
} from './choices.js';
import type { Place } from './choices.js';

/*
 * What a file still asks (decision 0041, D7). An answered question keeps its place in the list, so
 * nothing moves under the hand of the person who answers the next one.
 */

export interface QuestionNow {
  item: SettleItem;
  answered: boolean;
  /** Why the answer given does not settle it, in the words of the reading. */
  notTaken?: string;
}

function isSaid(item: SettleItem, choices: BookChoices): boolean {
  switch (item.is) {
    case 'kind':
      return saidKind(choices, item.sheet) !== null || isSheetLeftOut(choices, item.sheet);
    case 'name':
      return saidName(choices, item.party, item.name) !== undefined;
    case 'need':
      if (item.column !== undefined) return isColumnSaid(choices, item.sheet, item.column);
      return (
        saidAnswer(choices, item.sheet, item.field) !== null ||
        saidColumn(choices, item.sheet, item.field) !== null
      );
  }
}

/** What the reading says of a name that is asked about still. */
function saidOfName(reading: BookReading, { party, name }: NameItem): string | undefined {
  for (const { kind, values, findings } of reading.rows) {
    const about = findings.find(
      ({ severity, field }) =>
        severity === 'error' &&
        field !== null &&
        values[field] === name &&
        bookField(kind, field)?.party === party,
    );
    if (about !== undefined) return about.message;
  }
  return undefined;
}

/**
 * The questions a file has asked that still stand, and those answered. One that another answer made
 * needless is gone. `readWith` is what had been said when the file was read so: an answer given
 * since counts until it is read, one taken back since is asked for again at once, and a question
 * that is asked although its answer was read was not settled by it.
 */
export function questionsNow(
  asked: readonly SettleItem[],
  choices: BookChoices,
  reading: BookReading,
  readWith: BookChoices,
): QuestionNow[] {
  const open = new Set(askedBy(reading).map((item) => item.key));
  const read = new Set(reading.sheets.filter((sheet) => sheet.use).map((sheet) => sheet.name));
  return asked.flatMap((item): QuestionNow[] => {
    const said = isSaid(item, choices);
    if (item.is === 'need' && !read.has(item.sheet)) return [];
    if (!open.has(item.key) && !said && !isSaid(item, readWith)) return [];
    // A sheet left out is settled, whatever the reader still makes of it.
    const leftOut = item.is === 'kind' && isSheetLeftOut(choices, item.sheet);
    const again = said && readWith === choices && open.has(item.key);
    const notTaken = again && item.is === 'name' ? saidOfName(reading, item) : undefined;
    return [
      {
        item,
        answered: leftOut || (said && !again),
        ...(notTaken === undefined ? {} : { notTaken }),
      },
    ];
  });
}

/** From this many rows on a file is large: what is only looked at to check it waits behind one line. */
export const LARGE_FILE = 300;

/* ---- Names that are written in two ways ---- */

/** A name that is one other name, or one of its own: a press of one of two. */
export const isPair = (item: SettleItem): item is NameItem =>
  item.is === 'name' &&
  (item.candidates.length === 0 ? item.otherName !== undefined : item.candidates.length === 1);

/** The name it is close to: the one on record, or the other one of the file. */
export const otherOf = ({ candidates, otherName }: NameItem): string =>
  candidates[0]?.name ?? otherName ?? '';

/** Says of a name that it is the one it is close to, or that they are two. */
export function sayPair(choices: BookChoices, item: NameItem, isSame: boolean): BookChoices {
  const { party, name, candidates, otherName } = item;
  const [known] = candidates;
  if (!isSame) return sayName(choices, party, name, null);
  if (known !== undefined) return sayName(choices, party, name, known.id);
  return otherName === undefined ? choices : saySameAs(choices, party, name, otherName);
}

export function saidPair(choices: BookChoices, { party, name }: NameItem): 'same' | 'two' | null {
  const said = saidName(choices, party, name);
  if (said === undefined) return null;
  return said !== null || saidSameAs(choices, party, name) !== null ? 'same' : 'two';
}

/** As many names as are asked about one by one. More of them are one question, with one answer for all. */
const NAMES_ONE_BY_ONE = 3;

/** Names that are asked about together. */
export interface PairsNow {
  pairs: readonly (QuestionNow & { item: NameItem })[];
}

/** The questions as they stand on the page: many names of one other each stand where the first of them did. */
export function groupsOf(questions: readonly QuestionNow[]): (QuestionNow | PairsNow)[] {
  const pairs = questions.flatMap((one) => (isPair(one.item) ? [{ ...one, item: one.item }] : []));
  if (pairs.length <= NAMES_ONE_BY_ONE) return [...questions];
  const first = questions.findIndex(({ item }) => isPair(item));
  return questions.flatMap((one, at): (QuestionNow | PairsNow)[] =>
    at === first ? [{ pairs }] : isPair(one.item) ? [] : [one],
  );
}

/** As many questions as the page has for these: many names of one other each are one of them. */
function asQuestions(items: readonly SettleItem[]): number {
  const pairs = items.filter(isPair).length;
  return items.length - (pairs > NAMES_ONE_BY_ONE ? pairs - 1 : 0);
}

/**
 * How many open questions hold no row back: a sheet nobody has said the rows of is not read, two
 * new names that are close are opened as two, a word that is in no list is left empty, and a
 * holding is added without what its totals leave open.
 */
export const openAnyway = (reading: BookReading, choices: BookChoices): number =>
  asQuestions(
    stillAsked(reading, choices).filter((item) => {
      if (item.is === 'kind') return true;
      if (item.is === 'name') return item.candidates.length === 0;
      if (isAboutTotals(item.field)) return true;
      const list = listAsked(item.field);
      return list !== null && mayBeEmpty(list);
    }),
  );

/**
 * The rows that find no investment only because their name may be another one of the file written
 * in two ways: they wait for the answer about the names, and nothing else is said of them until
 * it is given. Told to leave them out, a person would lose payments that one press brings in.
 */
export function waitForNames(reading: BookReading): BookRow[] {
  const open = openNames(reading);
  return open.size === 0
    ? []
    : reading.rows.filter((row) =>
        ownProblems(row, reading.sheets).some((one) => isOfOpenName(one, row, open)),
      );
}
const openNames = (reading: BookReading): ReadonlySet<string> =>
  new Set(
    askedBy(reading).flatMap((item) =>
      item.is === 'name' && item.otherName !== undefined ? [`${item.party}|${item.name}`] : [],
    ),
  );
const isOfOpenName = (
  { code }: Pick<BookFinding, 'code'>,
  { links }: BookRow,
  open: ReadonlySet<string>,
): boolean =>
  Object.hasOwn(RECORD_LACKED, code) &&
  links.some(({ party, name }) => open.has(`${party}|${name}`));

/**
 * Whether a reason is dealt with by what has been left out since the file was read: every row it
 * holds back, or the row before it that says otherwise.
 */
export function isLeftOut(
  { code, about }: Pick<ProblemReason, 'code' | 'about'>,
  choices: BookChoices,
): boolean {
  const out = new Set(rowsLeftOut(choices).map(({ sheet, row }) => `${row}|${sheet}`));
  const isOut = ({ sheet, row }: Place): boolean => out.has(`${row}|${sheet}`);
  return about.every(
    (row) =>
      isOut(row) ||
      row.findings.some(
        (one) => one.code === code && one.otherRow !== undefined && isOut(one.otherRow),
      ),
  );
}

/** How many things a file still needs of the person, as its page shows them: "2 things to settle". */
export function thingsToSettle(reading: BookReading, choices: BookChoices): number {
  return asQuestions(stillAsked(reading, choices)) + problemReasons(reading).length;
}

/* ---- What is asked about totals ---- */

/** The note each answer about totals leaves on the rows it reached (apps/api/src/book/asked.ts). */
const LEFT_BY: Readonly<Record<TotalsQuestion, { yes: string; about: string | null; no: string }>> =
  {
    noneReceived: { yes: 'from_answer', about: 'distributions', no: 'some_received' },
    paidOnce: { yes: 'from_answer', about: null, no: 'not_paid_once' },
    sameNotice: { yes: 'corrects_notice', about: null, no: 'another_notice' },
  };

/** The rows a yes gave something: the payments it made, those read with nothing received, or the notices that correct one on record. */
export const givenBy = (
  question: TotalsQuestion,
  sheet: string,
  rows: readonly BookRow[],
): BookRow[] =>
  rows.filter(
    (row) =>
      row.sheet === sheet &&
      row.findings.some(
        ({ code, field }) => code === LEFT_BY[question].yes && field === LEFT_BY[question].about,
      ),
  );

/**
 * The rows of the file a question about totals is about: those it named, and those its answer has
 * reached since, because another answer brought them to it.
 */
export function rowsAbout(
  question: TotalsQuestion,
  { sheet, rows = [] }: Pick<NeedItem, 'sheet' | 'rows'>,
  read: readonly BookRow[],
): BookRow[] {
  const { no } = LEFT_BY[question];
  const about = new Set([...rows, ...givenBy(question, sheet, read).map(({ row }) => row)]);
  return read.filter(
    (row) =>
      row.sheet === sheet &&
      !isFromAnswer(row) &&
      (about.has(row.row) || row.findings.some(({ code }) => code === no)),
  );
}

/** Rows that cannot be added for a reason of their own: a cell, or a link only they have. */
export const rowsWithProblems = (reading: BookReading): number =>
  reading.rows.filter((row) => hasOwnProblem(row, reading.sheets)).length;

/** What helps: adding a record that is missing, correcting the file, or neither of them for now. */
export type Help = 'record' | 'file' | 'nothing';

export interface ProblemReason {
  key: string;
  /** What is wrong, with the field it is about, and the kind of the first record it holds. */
  code: string;
  field: string | null;
  kind: BookKind;
  rows: number;
  /** The rows themselves, in the order of the file. */
  about: BookRow[];
  /** What is said of the first row it holds. */
  words: string;
  help: Help;
}

/** The book does not take in every kind of record yet. */
const NOT_TAKEN_YET: ReadonlySet<string> = new Set(['kind']);

/** What helps, by the code of what is wrong. */
const helpOf = (code: string): Help =>
  Object.hasOwn(RECORD_LACKED, code) ? 'record' : NOT_TAKEN_YET.has(code) ? 'nothing' : 'file';

/** Held back, and nothing is said about it: the row waits all the same. */
const UNSAID: Pick<BookFinding, 'code' | 'field' | 'message'> = {
  code: 'held',
  field: null,
  message: '',
};

/**
 * Why rows cannot be added, the reason that holds most of them first. The same thing on two
 * hundred rows is one reason: it is most often one column or one word, corrected in one place.
 */
export function problemReasons(reading: BookReading): ProblemReason[] {
  const reasons = new Map<string, ProblemReason>();
  const open = openNames(reading);
  for (const row of reading.rows) {
    if (!hasOwnProblem(row, reading.sheets)) continue;
    const every = ownProblems(row, reading.sheets);
    const own = every.filter((one) => !isOfOpenName(one, row, open));
    for (const { code, field, message } of every.length === 0 ? [UNSAID] : own) {
      const key = `${code}|${field ?? ''}`;
      const known = reasons.get(key);
      if (known === undefined)
        reasons.set(key, {
          key,
          code,
          field,
          kind: row.kind,
          rows: 1,
          about: [row],
          words: message,
          help: helpOf(code),
        });
      else if (known.about.at(-1) !== row) {
        known.about.push(row);
        known.rows += 1;
      }
    }
  }
  return [...reasons.values()].sort((a, b) => b.rows - a.rows);
}

/** What many rows have in common, in one line; the words of the first of them stand under it. */
export function reasonTitle({
  code,
  field,
  kind,
  rows: n,
}: Pick<ProblemReason, 'code' | 'field' | 'kind' | 'rows'>): string {
  const rows = rowsText(n);
  const one = n === 1;
  const label = field === null ? undefined : bookField(kind, field)?.label;
  const what = label === undefined ? null : lowerFirst(label);
  if (Object.hasOwn(RECORD_LACKED, code))
    return `${rows} ${one ? 'is' : 'are'} about ${code === 'no_commitment' ? 'a commitment' : 'an investment'} that is not on record.`;
  if (code === 'rows_disagree' && what !== null)
    return `${rows} ${one ? 'gives' : 'give'} another ${what} than a row before ${one ? 'it' : 'them'}.`;
  if (code === 'missing')
    return what === null
      ? `${rows} ${one ? 'lacks' : 'lack'} a figure or a name.`
      : `${rows} ${one ? 'has' : 'have'} no ${what}.`;
  if (code === 'sign_differs')
    return `${rows} ${one ? 'has' : 'have'} another sign than the rest of ${one ? 'its' : 'their'} sheet.`;
  return `${rows} cannot be added as ${one ? 'it is' : 'they are'}.`;
}

/** The kinds whose row is one figure of a day: of two that differ one is right, and nothing else is lost with the other. */
const ONE_OF_A_DAY: ReadonlySet<BookKind> = new Set([
  'mark',
  'exchange_rate',
  'statement',
  'quarter',
  'commitment_plan',
]);

/** Of rows that give a figure twice: what is left out to keep the first of each, or the last. */
export function oneOfEach(
  reason: Pick<ProblemReason, 'code' | 'field' | 'about'>,
): { first: Place[]; last: Place[] } | null {
  if (reason.code !== 'rows_disagree') return null;
  const groups = new Map<string, Place[]>();
  for (const { kind, sheet, row, findings } of reason.about) {
    const before = findings.find(
      ({ code, field }) => code === reason.code && field === reason.field,
    )?.otherRow;
    if (before === undefined || !ONE_OF_A_DAY.has(kind)) return null;
    const key = `${before.row}|${before.sheet}`;
    groups.set(key, [...(groups.get(key) ?? [before]), { sheet, row }]);
  }
  const each = [...groups.values()];
  return {
    first: each.flatMap((places) => places.slice(1)),
    last: each.flatMap((places) => places.slice(0, -1)),
  };
}

/** How many rows a name stands in, so the person knows what an answer reaches. */
export const rowsNaming = (reading: BookReading, item: NameItem): number =>
  reading.rows.filter((row) =>
    row.links.some((link) => link.party === item.party && link.name === item.name),
  ).length;

/** A figure or a date of a row in words, or null where it gives none. */
export function textOf(row: BookRow, key: string): string | null {
  const value = row.values[key] ?? null;
  const field = bookField(row.kind, key);
  return value === null || field === undefined ? null : valueText(field, value, currencyOf(row));
}
