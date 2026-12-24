import type { BookKind } from '@pb/contracts';
import type { Contents } from './contents.js';
import { MONEY_MOVED, OF_TWELVE_MONTHS } from './heading-words.js';
import { headingKey } from './heading-key.js';
import type { HeadingMatch } from './headings.js';

/*
 * The day of a payment (decision 0041, D7 and D51). A list of payments has a day on each line and
 * calls it as the team does: "Paid", "Wired", "Settled", "Bank date". Over amounts such a word is
 * how much was paid. Over days it is when, whatever else it could mean, so there it is as sure as
 * "Date". Of several days of one payment the record keeps the one the money moved on: the day of
 * the notice before it would make every return the portal shows a little wrong.
 */

const MOVED: ReadonlySet<string> = new Set(MONEY_MOVED.split('|').map(headingKey));
/** The same with the word "date", which every kind of sheet knows. */
const PAYDAYS: ReadonlySet<string> = new Set(
  'payment date|date paid|paid date|date of payment|wire date|settlement date|cash date|cash flow date|flow date|funding date|date funded|funded date|drawdown date|contribution date'
    .split('|')
    .map(headingKey),
);
/** What moved, with the word "date": the day of that payment, and in no other kind of sheet a day. */
const DAYS_OF_MOVES: ReadonlySet<string> = new Set(
  'contribution date|contributed date|capital contribution date|drawdown date|date drawn|draw date|distribution date|distributed date|distribution payment date|repayment date|date repaid'
    .split('|')
    .map(headingKey),
);
/** A call has the day it was asked for and the one it was paid on, and this can be either. */
const DAYS_OF_CALLS: ReadonlySet<string> = new Set(
  'called date|capital call date|capital called date'.split('|').map(headingKey),
);
/** Whether a heading over days says for certain that they are those on which money moved. */
export const isPayday = (key: string): boolean => MOVED.has(key) || PAYDAYS.has(key);

/** Whether a column holds days: the odd "tbc" among them is one that is not known yet. */
const areDays = ({ filled, numbers, dates }: Contents): boolean =>
  dates > 0 && numbers === 0 && dates * 2 > filled;

/** What moves, so that a heading of it over days is the day it moved: "Called on", "Distributed". */
const MOVES: ReadonlySet<string> = new Set([
  'amount',
  'contribution',
  'distribution',
  'recallable',
  'fee',
  'expense',
]);

/** Twelve months, over the day each of them ends. */
const MONTHS_UP_TO: ReadonlySet<string> = new Set(OF_TWELVE_MONTHS.split('|').map(headingKey));

/** Money that came in, which is no day an investment was made on. */
const CAME_IN = /\b(?:received|receipt|in|credited|credit)\b/;

/** What a heading can mean once the cells under it are known to be days, or not. */
export function overDays(
  kind: BookKind,
  key: string,
  matches: readonly HeadingMatch[],
  contents: Contents,
): readonly HeadingMatch[] {
  // "Funded" beside each investment is the day it was made.
  if (kind === 'holding' && isPayday(key) && !CAME_IN.test(key) && areDays(contents))
    return [{ field: 'entryDate', strength: 'weak' }];
  // "LTM to" over days is where those months end, and over figures it is no day.
  if (kind === 'quarter' && matches.length === 0 && MONTHS_UP_TO.has(key) && areDays(contents))
    return [{ field: 'periodEnd', strength: 'strong' }];
  if (kind !== 'cash_flow' || !areDays(contents)) return matches;
  const date = matches.find(({ field }) => field === 'date');
  if (date?.strength === 'strong') return matches;
  if (MOVED.has(key) || DAYS_OF_MOVES.has(key)) return [{ field: 'date', strength: 'strong' }];
  if (DAYS_OF_CALLS.has(key)) return [{ field: 'date', strength: 'weak' }];
  if (date !== undefined || !matches.some(({ field }) => MOVES.has(field ?? ''))) return matches;
  return [{ field: 'date', strength: 'weak' }];
}

/** Words of a day, by how long before or after the money moved it can be. */
const NEAR_IT = /\b(?:received|receipt|effective|activity|distribution|distributed)\b/;
/** The day a system keeps the line under: the money moved on it, or on an effective day beside it. */
const KEPT_UNDER = /\b(?:transaction|txn|trx|trans)\b/;
const ENTERED = /\b(?:posting|booking|book|accounting|gl|trade|process|entry)\b/;
const DUE = /\b(?:due|payable)\b/;
const BEFORE_IT =
  /\b(?:call|called|notice|issue|issued|sent|declared|declaration|request|requested|approved|approval|signed|record|instructed|created)\b/;
const OF_A_PERIOD = /\b(?:asof|end|period|quarter|month)\b/;
const PLAIN = headingKey('Date');

/**
 * Of two days of a payment, how much one gives way: to the day the money moved, then to the day
 * that is only called "Date", to when it was due, and last of all when it was called for.
 */
export function afterPayday(key: string): number {
  if (MOVED.has(key)) return 0;
  if (ENTERED.test(key)) return 2;
  if (DUE.test(key)) return 3;
  if (BEFORE_IT.test(key)) return 4;
  if (OF_A_PERIOD.test(key)) return 5;
  if (NEAR_IT.test(key)) return 0.5;
  if (KEPT_UNDER.test(key)) return 0.75;
  return key === PLAIN ? 1 : 0;
}
