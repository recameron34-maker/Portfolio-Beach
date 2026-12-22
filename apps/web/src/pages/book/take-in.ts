import type { BookFile, BookReading, BookUploadBody } from '@pb/contracts';
import { describeActionError } from '../../app/mutations.js';
import { commandBook, takeBook } from './api.js';
import type { Arrival } from './arrival.js';
import { addable, approveBody, isWaiting, rowsText, takenWords } from './book.js';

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

/** What waits after the file is in, and what for. */
function waitingWords(forApprover: number, toSettle: number): string[] {
  return [
    forApprover === 0
      ? ''
      : `${rowsText(forApprover)} ${
          forApprover === 1 ? 'changes a locked value and waits' : 'change locked values and wait'
        } for an approver.`,
    toSettle === 0 ? '' : `${rowsText(toSettle)} ${toSettle === 1 ? 'is' : 'are'} left to settle.`,
  ].filter((words) => words !== '');
}

export interface TakeInRequest {
  body: BookUploadBody;
  roles: readonly string[];
  /** Leave every row waiting for someone else to check and add. */
  review: boolean;
  /** Why a locked value changes, when one does. */
  reason?: string;
}

/** Takes the file in and adds the rows that can be added, unless a second person is to look first. */
export async function takeIn({ body, roles, review, reason }: TakeInRequest): Promise<TakenFile> {
  const staged = await takeBook(body);
  const waiting = addable(staged.rows.filter(isWaiting), roles);
  const toSettle = staged.rows.filter((row) => row.status === 'flagged').length;
  const said = (file: BookFile, tone: Arrival['tone'], words: readonly string[]): TakenFile => ({
    file,
    arrival: { fileId: file.id, tone, words: words.join(' ') },
    words: takenWords(file.rows),
    leftToSettle: toSettle > 0,
  });
  const ready = waiting.rows.length;
  const before = staged.duplicate ? ['This file was taken in before.'] : [];
  if (review)
    return said(staged, 'good', [
      ...before,
      ready + waiting.forApprover.length === 0
        ? 'No row waits to be added.'
        : `${rowsText(ready + waiting.forApprover.length)} ${
            ready + waiting.forApprover.length === 1 ? 'waits' : 'wait'
          } here for someone to check and add ${ready + waiting.forApprover.length === 1 ? 'it' : 'them'}.`,
      ...waitingWords(0, toSettle),
    ]);
  const left = waitingWords(waiting.forApprover.length, toSettle);
  if (ready === 0)
    return said(staged, 'good', [
      ...before,
      staged.duplicate ? 'Nothing was added again.' : 'Nothing was added.',
      ...left,
    ]);
  try {
    const added = await commandBook(staged.id, approveBody(staged.rows, roles, reason));
    return said(added, 'good', [`${rowsText(ready)} added to the book.`, ...left]);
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
