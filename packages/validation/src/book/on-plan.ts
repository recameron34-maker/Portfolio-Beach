import type { BookKind } from '@pb/contracts';

/*
 * The word "plan" of something that is there (decision 0041, D51). "On plan" says how a company
 * does, and "Exit planned" that it is still held. A row with one of them is on record, and one that
 * is itself only planned is not.
 */

/** "On plan", "Per plan", "In line with budget", "Ahead of forecast". */
const AGAINST_PLAN =
  /^(?:(?:trading|performing|tracking|running|broadly|slightly|well) )*(?:on|per|as per|to|at|in line with|according to|ahead of|above|below|behind|under|over|off|against|vs\.?|versus) (?:the |our |its )?(?:original |entry |base case )?(?:plan|budget|forecast|target|expectations?|schedule|underwriting|(?:base|ic|investment) case)$/i;
/** "Exit planned", "Sale expected 2027", "Planned IPO", "Expected exit Q4 2027". */
const ENDS_LATER =
  /\b(?:exit|sale|ipo|listing|realisation|realization|disposal|divestment|refinancing|dividend|recap)\b/i;

/** What is held already, and has figures of its own. */
const HELD: ReadonlySet<BookKind> = new Set([
  'holding',
  'mark',
  'quarter',
  'commitment',
  'fund_holding',
] as const);

/** Whether words with "plan" in them are said of a row that is on record all the same. */
export const isHowItDoes = (kind: BookKind | undefined, text: string): boolean =>
  kind !== undefined && HELD.has(kind) && (AGAINST_PLAN.test(text.trim()) || ENDS_LATER.test(text));
