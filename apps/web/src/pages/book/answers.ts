import type { BookChoices } from '@pb/contracts';
import { BOOK_ANSWERS } from '@pb/validation';
import type { BookAnswer, BookQuestion } from '@pb/validation';

/*
 * What a sheet can be asked that is no field of a record: how its amounts and dates are written,
 * what the headings over its groups of rows name, whether figures of a paper that contradict each
 * other stand, and what its totals leave open. The question stands in the sheet's needs under one
 * of the keys of the list the reader has too (packages/validation/src/book/questions.ts), and its
 * answer goes back as a fact of the sheet under the same key.
 */

export type { BookAnswer };

/** The answers a question about how a sheet is written takes, or undefined for a field of a record. */
export const answersTo = (question: string): readonly BookAnswer[] | undefined =>
  Object.hasOwn(BOOK_ANSWERS, question) ? BOOK_ANSWERS[question as BookQuestion] : undefined;

/**
 * What is asked about the totals of some rows (decision 0041, D23): whether nothing came back, and
 * whether each was paid in once. In the same way it is asked of notices that are close to one on
 * record whether each is that one, put right (D39). The API asks it, about the rows it names; a yes
 * can be taken back for some of them, and no row waits for it.
 */
export type TotalsQuestion = Extract<BookQuestion, 'noneReceived' | 'paidOnce' | 'sameNotice'>;

export const isAboutTotals = (question: string): question is TotalsQuestion =>
  question === 'noneReceived' || question === 'paidOnce' || question === 'sameNotice';

/**
 * What is asked about payments whose sign is the other one than the rest of their sheet has
 * (decision 0041, D52): what they are, once for all of them. The rows wait until it is answered.
 */
export type SignsQuestion = Extract<
  BookQuestion,
  'paidOtherWay' | 'receivedOtherWay' | 'costOtherWay'
>;

export const isAboutSigns = (question: string): question is SignsQuestion =>
  question === 'paidOtherWay' || question === 'receivedOtherWay' || question === 'costOtherWay';

/**
 * The list a question is answered from when it asks what a word of the file is: "sector:fintech"
 * asks which sector "fintech" is, and "sector:*" what the others are. Null for any other question.
 * The file reader makes these keys (packages/validation/src/book/terms.ts, askedOfList).
 */
export function listAsked(question: string): string | null {
  const at = question.indexOf(':');
  return at < 1 ? null : question.slice(0, at);
}

/** Money without a direction is no record, so what it is cannot be left empty. */
const NEVER_EMPTY: ReadonlySet<string> = new Set(['flow_type', 'notice_type']);
/** What the reader takes for a word that is no value of its list. */
const LEFT_EMPTY: BookAnswer = { value: 'none', words: 'Leave it empty' };

/** Whether a word can go without a value of its list, which leaves the field empty. */
export const mayBeEmpty = (domain: string): boolean => !NEVER_EMPTY.has(domain);

/** What can be said of a word a list does not have: one of its values, or that it is left empty. */
export const answersOfList = (
  domain: string,
  terms: readonly { code: string; label: string }[],
): BookAnswer[] => [
  ...terms.map(({ code, label }) => ({ value: code, words: label })),
  ...(mayBeEmpty(domain) ? [LEFT_EMPTY] : []),
];

/**
 * What was answered to it. The unit of the amounts is said in one place only, whether the file
 * asks for it or the person changes it under "How it was read".
 */
export function saidAnswer(choices: BookChoices, sheet: string, question: string): string | null {
  const said = choices.sheets?.find((one) => one.sheet === sheet);
  return (question === 'scale' ? said?.scale : said?.fixed?.[question]) ?? null;
}
