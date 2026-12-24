import type { BookScale, BookSheetChoice } from '@pb/contracts';
import { unitNamed } from './values.js';

/*
 * What a sheet can be asked that is no field of its kind (decision 0041, D7): how its amounts and
 * dates are written, and what the headings over its groups name. A question stands in the sheet's
 * `needs` under one of these keys, and its answer comes back in the choice's `fixed` under the
 * same key, as one of the values listed here. The page draws the answers from this list.
 */

export interface BookAnswer {
  value: string;
  words: string;
}

const answers = (list: string): BookAnswer[] =>
  list.split('|').map((one) => {
    const [value = '', words = ''] = one.split('=');
    return { value, words };
  });

export const BOOK_ANSWERS = {
  scale: answers('1=Whole amounts|1000=Thousands|1000000=Millions'),
  dateOrder: answers('day first=Day first: 31/12/2026|month first=Month first: 12/31/2026'),
  decimalMark: answers('point=A point: 1,250.50|comma=A comma: 1.250,50'),
  percentStyle: answers('points=12.5 means 12.5%|fraction=0.125 means 12.5%'),
  /** Of amounts under several currencies that a total adds up, or a title says are in one. */
  amountsIn: answers('one=All in one currency|each=Each in its own'),
  /** Of a figure over time whose heading does not say how much time: the record keeps twelve months. */
  months: answers('twelve=The last twelve months|quarter=One quarter, or another part of a year'),
  /** What the headings over groups of rows name. */
  sections: answers(
    'vehicle=The vehicle|sponsor=The sponsor|fund=The sponsor fund|client=The client|company=The company|' +
      'strategy=The strategy|sector=The sector|geography=The geography|dealType=The deal type|none=Nothing to record',
  ),
  /** Of figures on a paper that do not add up, or that something else on it speaks against. */
  asPrinted: answers('yes=Take them as printed|no=Leave them out'),
  /**
   * Of positions with a total paid in and every distribution empty, and of holdings with that total
   * and no payment with a date. The record has a say in both, so the comparison asks them
   * (apps/api/src/book/asked.ts), not the reader.
   */
  noneReceived: answers('yes=There were none so far|no=There were some, not in this file'),
  paidOnce: answers('yes=Yes, each in one payment|no=No, leave them as they are'),
  /** Of notices that are close to one on record and say something of it otherwise: asked there too. */
  sameNotice: answers('yes=Yes, correct what is on record|no=No, both count'),
  /**
   * Of payments whose sign is the other one than the rest of their sheet has, by what they are
   * said to be: the comparison asks them once for the sheet (apps/api/src/book/plan-flows.ts).
   */
  paidOtherWay: answers(
    'recallable=Money that came back and can be called again|distribution=Money that came back for good|' +
      'asType=Paid like the others, the sign is a slip',
  ),
  receivedOtherWay: answers(
    'contribution=Money we paid back|asType=Received like the others, the sign is a slip',
  ),
  costOtherWay: answers('distribution=A refund|asType=Paid like the others, the sign is a slip'),
  /** Of investments that only payments, values and other figures name (apps/api/src/book/unlisted.ts). */
  openHeld: answers('yes=Open them|no=Not now'),
  /** Of rows whose status nobody can place, beside others that are signed or not: "With the lawyers". */
  standing: answers('yes=Yes, read them|no=No, leave them out'),
  /** Which figure a sheet with a column for each quarter gives. */
  figure: answers(
    'revenueLtm=Revenue, last twelve months|ebitdaLtm=EBITDA, last twelve months|ev=Enterprise value|' +
      'netDebt=Net debt|cash=Cash|totalEquity=Total equity|value=Value (NAV)',
  ),
} as const satisfies Readonly<Record<string, readonly BookAnswer[]>>;
export type BookQuestion = keyof typeof BOOK_ANSWERS;

/** What a person answered to a question, or null when they did not or the words are none of the answers. */
export function answerTo(
  choice: BookSheetChoice | undefined,
  question: BookQuestion,
): string | null {
  const said = choice?.fixed?.[question]?.trim().toLowerCase();
  if (said === undefined) return null;
  const list: readonly BookAnswer[] = BOOK_ANSWERS[question];
  return (
    list.find(({ value, words }) => value.toLowerCase() === said || words.toLowerCase() === said)
      ?.value ?? null
  );
}

/** The unit a person gave for the amounts of a sheet, as a choice or as the answer to the question. */
export function scaleOf(choice: BookSheetChoice | undefined): BookScale | null {
  if (choice?.scale !== undefined) return choice.scale;
  const said = choice?.fixed?.scale?.trim();
  if (said === undefined) return null;
  const answer =
    answerTo(choice, 'scale') ?? unitNamed(said) ?? (/^whole/i.test(said) ? '1' : null);
  return answer === '1' || answer === '1000' || answer === '1000000' ? answer : null;
}
