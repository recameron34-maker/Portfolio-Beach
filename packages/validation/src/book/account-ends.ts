import { D } from '@pb/calc';
import { givenAlready } from './columns.js';
import { headingKey } from './headings.js';
import type { Heading } from './headings.js';
import { amountIn } from './ledger-form.js';
import type { ColumnUse } from './recognize.js';
import type { GridTable } from './table.js';

/*
 * The two ends of the period of an account (decision 0041, D51). A roll forward heads both with
 * their day, "NAV 30-Jun-26 | Contributions | Distributions | NAV 30-Sep-26", and the first is what
 * the account began with. A list of the statements of a quarter has accounts whose statement is
 * not in: all it knows of them is what they began with, and that is nothing to record.
 */

/** What moved between the two ends, with the way it counts. */
const MOVED: Readonly<Record<string, 1 | -1 | 0>> = {
  contributionsInPeriod: 1,
  distributionsInPeriod: -1,
  feesInPeriod: -1,
  gainInPeriod: 0,
};

/** Reads the earlier of two dated values of an account as the balance it began with. */
export function findOpening(table: GridTable, uses: readonly ColumnUse[]): void {
  if (uses.some(({ field }) => field === 'opening')) return;
  const moved = uses.filter(({ field }) => field !== null && field in MOVED);
  const balances = uses
    .filter(
      ({ field, second, strength, column: { heading } }) =>
        strength !== 'given' &&
        (field === 'value' || second?.field === 'value') &&
        heading.period !== null &&
        !heading.flags.has('estimate'),
    )
    .sort((a, b) => ((a.column.heading.period ?? '') < (b.column.heading.period ?? '') ? -1 : 1));
  const [last, first] = [balances.at(-1), balances.at(-2)];
  if (moved.length === 0 || last === undefined || first === undefined) return;
  if (first.column.heading.period === last.column.heading.period) return;
  const at = moved.map((use) => uses.indexOf(use));
  const [from, to] = [first, last].map((use) => uses.indexOf(use)).sort((a, b) => a - b);
  const isAround = at.every((one) => one > (from ?? 0) && one < (to ?? 0));
  if (!isAround && !addUp(table, first, moved, last)) return;
  Object.assign(last, { field: 'value', strength: 'strong', reason: null });
  Object.assign(first, { field: 'opening', strength: 'strong', reason: null });
  for (const use of balances)
    if (use !== last && use !== first) {
      use.second ??= { field: 'value', strength: 'strong' };
      Object.assign(use, { field: null, reason: givenAlready('statement', last.column, 'value') });
    }
}

const keysOf = (words: string): ReadonlySet<string> => new Set(words.split('|').map(headingKey));
/** What a roll forward calls what moved, which means something else without the two balances. */
const CALLED: readonly (readonly [string, ReadonlySet<string>])[] = [
  [
    'contributionsInPeriod',
    keysOf(
      'purchase|addition|invested|funded|paid in|bought|new investment|follow on|follow ons|follow on investment|further investment|new money|cost added|capital invested|investment made',
    ),
  ],
  [
    'distributionsInPeriod',
    keysOf(
      'sale|sold|disposal|exit|realized|realization|received|returned|paid out|repaid|repayment|cash received|capital returned|proceeds from sales|sales and settlements',
    ),
  ],
  [
    'gainInPeriod',
    keysOf(
      'revaluation|value change|value movement|valuation movement|fair value movement|unrealized movement|uplift|write up|write down|mark up|mark down|mark to market',
    ),
  ],
];

/** The field of a statement for what moved between two balances, by the words over it alone. */
export function moveNamed({ core, key }: Heading): string | undefined {
  const words = [core, key].map((one) => one.replace(/^inperiod /, ''));
  return CALLED.find(([, keys]) => words.some((one) => keys.has(one)))?.[0];
}

/**
 * Reads what stands beside the two balances of an account as what moved between them. It is sure
 * of it where the rows add up so.
 */
export function nameMoves(table: GridTable, uses: readonly ColumnUse[]): void {
  const has = (key: string): boolean => uses.some(({ field }) => field === key);
  const [first, last] = ['opening', 'value'].map((key) => uses.find(({ field }) => field === key));
  if (first === undefined || last === undefined) return;
  const named: ColumnUse[] = [];
  for (const use of uses) {
    const { field, unknown, column, strength } = use;
    if (field !== null || unknown !== true || strength === 'given') continue;
    const key = moveNamed(column.heading);
    if (key === undefined || has(key)) continue;
    Object.assign(use, { field: key, strength: 'weak', reason: null });
    delete use.unknown;
    named.push(use);
  }
  const moved = uses.filter(({ field }) => field !== null && field in MOVED);
  if (named.length > 0 && addUp(table, first, moved, last))
    for (const use of named) use.strength = 'strong';
}

/** Whether the first balance and what moved come to the last one, on every row that gives them all. */
function addUp(
  table: GridTable,
  first: ColumnUse,
  moved: readonly ColumnUse[],
  last: ColumnUse,
): boolean {
  let isSeen = false;
  for (let row = table.header + 1; row < table.end; row += 1) {
    const amountOf = ({ column }: ColumnUse): string | null =>
      amountIn(table.grid.rows[row]?.[column.index]);
    const [from, to] = [amountOf(first), amountOf(last)];
    if (from === null || to === null) continue;
    const sum = moved.reduce((all, use) => {
      const amount = D(amountOf(use) ?? '0');
      const way = MOVED[use.field ?? ''] ?? 0;
      return all.plus(way === 0 ? amount : amount.abs().times(way));
    }, D(from));
    if (sum.minus(to).abs().gt(1)) return false;
    isSeen = true;
  }
  return isSeen;
}

export const NOT_IN =
  'It has the balance the account began with and none for its end, so the statement of the period is not in yet.';

/** What an account can say of its period besides the balance it began with. */
const SAYS = [
  'value',
  'unfunded',
  'committed',
  'paidIn',
  'distributions',
  'recallable',
  ...Object.keys(MOVED),
];

/** Whether an account has the balance it began with and nothing else. */
export const isOpeningAlone = (valueOf: (field: string) => string | null): boolean =>
  valueOf('opening') !== null && SAYS.every((field) => valueOf(field) === null);
