import type { BookChoices, BookReading } from '@pb/contracts';
import { askedBy, hasOwnProblem, isSheetLeftOut } from './book.js';
import type { SettleItem } from './book.js';
import { saidColumn, saidFact, saidKind, saidName } from './choices.js';

/*
 * What a file still asks (decision 0041, D7). An answered question keeps its place in the list, so
 * nothing moves under the hand of the person who answers the next one.
 */

/** How a file writes its figures and dates: questions of the reader that are no field of a record. */
export const WRITING_ANSWERS: Readonly<
  Record<string, readonly { value: string; words: string }[]>
> = {
  dateOrder: [
    { value: 'day first', words: 'Day first: 31/12/2026' },
    { value: 'month first', words: 'Month first: 12/31/2026' },
  ],
  decimalMark: [
    { value: 'point', words: 'A point: 1,250.50' },
    { value: 'comma', words: 'A comma: 1.250,50' },
  ],
  percentStyle: [
    { value: 'points', words: '12.5 means 12.5%' },
    { value: 'fraction', words: '0.125 means 12.5%' },
  ],
};

export interface QuestionNow {
  item: SettleItem;
  answered: boolean;
}

function isSaid(item: SettleItem, choices: BookChoices): boolean {
  switch (item.is) {
    case 'kind':
      return saidKind(choices, item.sheet) !== null || isSheetLeftOut(choices, item.sheet);
    case 'name':
      return saidName(choices, item.party, item.name) !== undefined;
    case 'need':
      return (
        saidFact(choices, item.sheet, item.field) !== null ||
        saidColumn(choices, item.sheet, item.field) !== null
      );
  }
}

/**
 * The questions a file has asked that still stand, and those answered. One that another answer made
 * needless is gone. `settled` is whether the reading holds every answer: until it does, an answer
 * counts, and once it does, a question asked again was not answered by it.
 */
export function questionsNow(
  asked: readonly SettleItem[],
  choices: BookChoices,
  reading: BookReading,
  settled: boolean,
): QuestionNow[] {
  const open = new Set(askedBy(reading).map((item) => item.key));
  const read = new Set(reading.sheets.filter((sheet) => sheet.use).map((sheet) => sheet.name));
  return asked.flatMap((item): QuestionNow[] => {
    const said = isSaid(item, choices);
    if (item.is === 'need' && !read.has(item.sheet)) return [];
    if (!open.has(item.key) && !said) return [];
    // A sheet left out is settled, whatever the reader still makes of it.
    const leftOut = item.is === 'kind' && isSheetLeftOut(choices, item.sheet);
    return [{ item, answered: leftOut || (said && !(settled && open.has(item.key))) }];
  });
}

/** Rows that cannot be added for a reason of their own: a cell, or a link only they have. */
export const rowsWithProblems = (reading: BookReading): number =>
  reading.rows.filter((row) => hasOwnProblem(row, reading.sheets)).length;
