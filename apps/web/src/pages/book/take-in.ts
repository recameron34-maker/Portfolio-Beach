import type { BookChoices, BookFile, BookReading, BookRow, BookUploadBody } from '@pb/contracts';
import { describeActionError } from '../../app/mutations.js';
import { commandFile, isRefused, OutcomeUnknownError, takeBook } from './api.js';
import type { Arrival } from './arrival.js';
import {
  addable,
  addedSince,
  addedWords,
  approveBody,
  count,
  isFromAnswer,
  isWaiting,
  openAnyway,
  readyRows,
  rowsText,
} from './book.js';

/*
 * Taking a file in (decision 0041, D6): it is kept with its rows as they were read, and the rows
 * that can be added are added by the person who may, in the same press. Rows that are not ready
 * stay with the file and are never lost.
 */

export interface TakenFile {
  /** The file as it now stands. */
  file: BookFile;
  arrival: Arrival;
}

export interface TakeInRequest {
  body: BookUploadBody;
  /** The rows as the page showed them. */
  shown: readonly BookRow[];
  roles: readonly string[];
  /** Leave every row waiting for someone else to check and add. */
  review: boolean;
  /**
   * Of a file with several papers in it, the ones that were checked: only these are added, by where
   * they stand among the rows as the page showed them (checked.ts).
   */
  checked?: readonly BookRow[];
  /** Why a locked value changes, when one does. */
  reason?: string;
}

/**
 * Whether every row that waits is as the person saw it. The record can have moved on between the
 * reading and the press: a row that was new then can change a figure now, and nobody has seen that.
 */
function asShown(staged: readonly BookRow[], shown: readonly BookRow[]): boolean {
  if (staged.length !== shown.length) return false;
  const says = (row: BookRow | undefined): string =>
    JSON.stringify([
      row?.sheet,
      row?.row,
      row?.effect,
      row?.changes.map(({ field, before, after }) => [field, before, after]),
    ]);
  return staged.every((row, at) => !isWaiting(row) || says(row) === says(shown[at]));
}

/** Left for review, a file is where it should be once it is in: with no answer nobody knows. */
const takeForReview = async (body: BookUploadBody): Promise<BookFile> => {
  try {
    return await takeBook(body);
  } catch (error) {
    throw isRefused(error) ? error : new OutcomeUnknownError();
  }
};

/**
 * Takes the file in and adds the rows that can be added, unless a second person is to look first.
 * The words say what happened; what is left, and who moves it on, the file's own page says.
 */
export async function takeIn({
  body,
  shown,
  roles,
  review,
  checked,
  reason,
}: TakeInRequest): Promise<TakenFile> {
  const staged = await (review ? takeForReview(body) : takeBook(body));
  const waiting = addable(staged.rows.filter(isWaiting), roles);
  const said = (file: BookFile, tone: Arrival['tone'], words: readonly string[]): TakenFile => ({
    file,
    arrival: { fileId: file.id, tone, words: words.join(' ') },
  });
  const before = staged.duplicate ? ['This file was taken in before.'] : [];
  if (review) {
    const n = readyRows(waiting);
    return said(staged, 'good', [
      ...before,
      n === 0
        ? 'No row waits to be added.'
        : `${rowsText(n)} ${n === 1 ? 'waits' : 'wait'} here for someone to check and add ${n === 1 ? 'it' : 'them'}.`,
    ]);
  }
  if (waiting.rows.length === 0) {
    const down = staged.rows.filter((row) => row.status === 'rejected').length;
    if (down > 0)
      return said(staged, 'bad', [
        ...before,
        `Nothing was added again: ${count(down)} of its rows ${down === 1 ? 'was' : 'were'} turned down then.`,
      ]);
    return said(staged, 'good', [
      ...before,
      staged.duplicate ? 'Nothing was added again.' : 'Nothing was added.',
    ]);
  }
  if (!asShown(staged.rows, shown))
    return said(staged, 'bad', [
      'Nothing was added yet: the record changed after this file was read.',
      'The rows below are compared with it as it is now. Look them over, then add them.',
    ]);
  const isAdded = (row: BookRow): boolean => {
    const seen = shown[staged.rows.indexOf(row)];
    return checked === undefined || (seen !== undefined && checked.includes(seen));
  };
  // What is on record already is closed with the papers that are added: nothing of it is new.
  const rows = [...waiting.rows.filter(isAdded), ...waiting.unchanged];
  if (checked !== undefined && !waiting.rows.some(isAdded))
    return said(staged, 'bad', [
      ...before,
      'Nothing was added: what you checked is not waiting any more.',
    ]);
  try {
    const added = await commandFile(
      staged,
      approveBody(reason, checked === undefined ? undefined : rows),
    );
    return said(added, 'good', [addedWords(addedSince(staged.rows, added.rows))]);
  } catch (error) {
    if (error instanceof OutcomeUnknownError) throw error;
    return said(staged, 'bad', [
      'The file was taken in, but its rows are not added yet.',
      describeActionError(error),
    ]);
  }
}

/** Which rows "Add" would leave behind, said beside the button; null when it leaves none. */
export function whatIsLeft(reading: BookReading, roles: readonly string[]): string | null {
  const { forApprover, forDealTeam, toSettle } = addable(reading.rows, roles);
  const words = [
    forDealTeam.length === 0
      ? ''
      : `${rowsText(forDealTeam.length)} of ${forDealTeam.length === 1 ? 'a base case is' : 'base cases are'} left for the deal team.`,
    forApprover.length === 0
      ? ''
      : `${rowsText(forApprover.length)} ${
          forApprover.length === 1
            ? 'changes a locked value and is'
            : 'change locked values and are'
        } left for an approver.`,
    toSettle.length === 0
      ? ''
      : `${rowsText(toSettle.length)} to settle ${toSettle.length === 1 ? 'is' : 'are'} left waiting.`,
  ].filter((text) => text !== '');
  return words.length === 0 ? null : words.join(' ');
}

/** Which questions "Add" would leave open though nothing waits for them; null when it leaves none. */
export function whatStaysOpen(reading: BookReading, choices: BookChoices): string | null {
  const n = openAnyway(reading, choices);
  if (n === 0) return null;
  return n === 1
    ? '1 question below is still open. What is added now is added without its answer.'
    : `${count(n)} questions below are still open. What is added now is added without their answers.`;
}

/**
 * How many rows that are new as the file is read now stand in the book already, as it was read
 * when it was taken in before. A cash flow is known by its own date, type and amount: read in
 * thousands this time, it would stand in the book beside itself. A payment that an answer makes
 * now is not the holding it is of, which was added then.
 */
export function addedBefore(now: readonly BookRow[], then: readonly BookRow[]): number {
  const placeOf = (row: BookRow): string => `${row.row}|${isFromAnswer(row)}|${row.sheet}`;
  const inBook = new Set(
    then.filter((row) => row.status === 'promoted' || row.effect === 'unchanged').map(placeOf),
  );
  return now.filter((row) => row.effect === 'new' && inBook.has(placeOf(row))).length;
}
