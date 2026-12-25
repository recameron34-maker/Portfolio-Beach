import type { BookKind } from '@pb/contracts';
import type { Heading } from './headings.js';
import { canBeProposed } from './in-pipeline.js';
import { titlesOver } from './table.js';
import type { GridTable } from './table.js';

/*
 * What a heading alone says of the rows under it (decision 0041, D51): only what is still to come
 * has a probability or an expected closing. A list of commitments with such a column looks like
 * one of what was signed, down to the last amount, and is one of what may be.
 */

const DONE_BY =
  '(?:clos(?:e|ing)|sign(?:ing|ature)|completion|success|commitment|committing|investment|investing|proceeding|happening)';
/** "Probability", "Likelihood of closing (%)", "Closing probability". Not "Probability of default". */
const HOW_LIKELY = new RegExp(
  `^(?:(?:our|current|estimated|${DONE_BY}) )?(?:probability|likelihood|chances?|prob)\\b\\.?(?: of (?:the |a )?${DONE_BY})?(?: ?\\(?(?:%|in %|pct)\\)?)?$`,
  'i',
);
/** Over a column that says how likely each row is. */
export const saysHowLikely = ({ text }: Pick<Heading, 'text'>): boolean =>
  HOW_LIKELY.test(text.trim());

const A_SHARE = /^(\d{1,3}(?:[.,]\d+)?) ?(%?)$/;
const A_RANGE = /^\d{1,3} ?%? ?(?:-|to) ?\d{1,3} ?%$/;
const IN_WORDS =
  /^(?:(?:very|quite|rather) )?(?:high|medium|med|low|likely|unlikely|probable|possible|hot|warm|cold|good|fair|poor)$|^50 ?\/ ?50$/i;
/** Whether a cell under such a heading is short of certain: "75%", "High". "100%" is not. */
export function isShortOfCertain(text: string): boolean {
  const plain = text.trim();
  const [, share, sign] = A_SHARE.exec(plain) ?? [];
  if (share === undefined) return A_RANGE.test(plain) || IN_WORDS.test(plain);
  const number = Number(share.replace(',', '.'));
  // A share is typed as 75%, as 75 and as 0.75.
  return number < (sign === '' && number <= 1 ? 1 : 100);
}

const EXPECTED =
  '(?:expected|exp|anticipated|target(?:ed)?|planned|scheduled|projected|proposed|estimated|est|likely|tentative)\\.?';
/** "Expected closing", "Target close date", "Closing (expected)". The final close of a fund is its own. */
const CLOSES = new RegExp(
  `^(?:${EXPECTED} (?:clos(?:e|ing)|signing|completion|commitment|investment)(?: (?:date|day|month|quarter))?|(?:clos(?:e|ing)|signing|completion)(?: (?:date|day))? ?\\(?${EXPECTED}\\)?)$`,
  'i',
);
/** Whether a column gives the day on which each row should be made, on a list of what was. */
export const saysWhenItCloses = ({ text }: Pick<Heading, 'text'>, kind: BookKind): boolean =>
  canBeProposed(kind) && CLOSES.test(text.trim());

/** Said of a sale, and so of what we hold: "Exits in progress", "Being sold". */
const OF_A_SALE = /\b(?:exit\w*|sale|sell\w*|sold|reali[sz]\w*|divest\w*|dispos\w*|ipos?)\b/i;
/** Who buys it. Beside a list of investments that is somebody they are sold to. */
const WHO_BUYS = /\b(?:buyers?|purchasers?|acquirers?|bidders?)\b/i;
const OF_CLOSING = new RegExp(`\\b${DONE_BY}\\b`, 'i');
/**
 * Whether how likely each row is, or when it should close, is said of its sale, which says nothing
 * against what is sold. A list of what we mean to buy can have the year of the exit as well, so a
 * heading that speaks of the closing goes before that one.
 */
export function isOfSale(
  table: GridTable,
  { text }: Pick<Heading, 'text'>,
  fileName: string,
): boolean {
  const over = titlesOver(table).flatMap((cells) => cells.map(({ cell }) => cell.text));
  const headings = table.columns.map(({ heading }) => heading.text);
  return (
    [table.grid.name, fileName, ...over].some((one) => OF_A_SALE.test(one)) ||
    headings.some((one) => WHO_BUYS.test(one)) ||
    (!OF_CLOSING.test(text) && headings.some((one) => OF_A_SALE.test(one)))
  );
}
