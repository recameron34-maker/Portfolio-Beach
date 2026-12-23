import type { BookChoices, BookReading, BookRow } from '@pb/contracts';
import { bookField } from '@pb/validation';
import { saidAnswer } from './answers.js';
import type { TotalsQuestion } from './answers.js';
import {
  askedBy,
  hasOwnProblem,
  isFromAnswer,
  isSheetLeftOut,
  ownProblems,
  RECORD_LACKED,
} from './book.js';
import type { NameItem, NeedItem, SettleItem } from './book.js';
import { isColumnSaid, saidColumn, saidKind, saidName } from './choices.js';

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
  rows: number;
  /** What is said of the first row it holds. */
  words: string;
  help: Help;
}

/** The book holds one currency for now, and does not take in every kind of record yet. */
const NOT_TAKEN_YET: ReadonlySet<string> = new Set(['currency', 'kind']);

/** What helps, by the code of what is wrong. */
const helpOf = (code: string): Help =>
  Object.hasOwn(RECORD_LACKED, code) ? 'record' : NOT_TAKEN_YET.has(code) ? 'nothing' : 'file';

/**
 * Why rows cannot be added, the reason that holds most of them first. The same thing on two
 * hundred rows is one reason: it is most often one column or one word, corrected in one place.
 */
export function problemReasons(reading: BookReading): ProblemReason[] {
  const reasons = new Map<string, { code: string; words: string; rows: Set<number> }>();
  reading.rows.forEach((row, at) => {
    for (const { code, field, message } of ownProblems(row, reading.sheets)) {
      const key = `${code}|${field ?? ''}`;
      const known = reasons.get(key) ?? { code, words: message, rows: new Set<number>() };
      known.rows.add(at);
      reasons.set(key, known);
    }
  });
  return [...reasons.values()]
    .map(({ code, words, rows }) => ({ words, rows: rows.size, help: helpOf(code) }))
    .sort((a, b) => b.rows - a.rows);
}
