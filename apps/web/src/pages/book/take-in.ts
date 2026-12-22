import type { BookFile, BookReading, BookRow, BookUploadBody } from '@pb/contracts';
import { describeActionError } from '../../app/mutations.js';
import { commandBook, takeBook } from './api.js';
import type { Arrival } from './arrival.js';
import {
  addable,
  addedSince,
  addedWords,
  approveBody,
  isWaiting,
  rowsText,
  takenWords,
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
  /** What became of the rows, for the file's line on Add files: "41 added, 1 to settle". */
  words: string;
  leftToSettle: boolean;
}

export interface TakeInRequest {
  body: BookUploadBody;
  /** The rows as the page showed them. */
  shown: readonly BookRow[];
  roles: readonly string[];
  /** Leave every row waiting for someone else to check and add. */
  review: boolean;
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

/**
 * Takes the file in and adds the rows that can be added, unless a second person is to look first.
 * The words say what happened; what is left, and who moves it on, the file's own page says.
 */
export async function takeIn({
  body,
  shown,
  roles,
  review,
  reason,
}: TakeInRequest): Promise<TakenFile> {
  const staged = await takeBook(body);
  const waiting = addable(staged.rows.filter(isWaiting), roles);
  const said = (file: BookFile, tone: Arrival['tone'], words: readonly string[]): TakenFile => ({
    file,
    arrival: { fileId: file.id, tone, words: words.join(' ') },
    words: takenWords(file.rows),
    leftToSettle: file.rows.some((row) => row.status === 'flagged'),
  });
  const before = staged.duplicate ? ['This file was taken in before.'] : [];
  if (review) {
    const n = waiting.rows.length + waiting.forApprover.length;
    return said(staged, 'good', [
      ...before,
      n === 0
        ? 'No row waits to be added.'
        : `${rowsText(n)} ${n === 1 ? 'waits' : 'wait'} here for someone to check and add ${n === 1 ? 'it' : 'them'}.`,
    ]);
  }
  if (waiting.rows.length === 0)
    return said(staged, 'good', [
      ...before,
      staged.duplicate ? 'Nothing was added again.' : 'Nothing was added.',
    ]);
  if (!asShown(staged.rows, shown))
    return said(staged, 'bad', [
      'Nothing was added yet: the record changed after this file was read.',
      'The rows below are compared with it as it is now. Look them over, then add them.',
    ]);
  try {
    const added = await commandBook(staged.id, approveBody(staged.rows, roles, reason));
    return said(added, 'good', [addedWords(addedSince(staged.rows, added.rows))]);
  } catch (error) {
    return said(staged, 'bad', [
      'The file was taken in, but its rows are not added yet.',
      describeActionError(error),
    ]);
  }
}

/** Which rows "Add" would leave behind, said beside the button; null when it leaves none. */
export function whatIsLeft(reading: BookReading, roles: readonly string[]): string | null {
  const { forApprover, toSettle } = addable(reading.rows, roles);
  const words = [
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
