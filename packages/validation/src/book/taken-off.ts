import { D } from '@pb/calc';
import type { BookFinding, BookKind } from '@pb/contracts';
import type { Filled } from './positions.js';
import { say } from './say.js';

/*
 * Net debt the way it is taken off (decision 0041, D51). "EV 698.9 | Net debt (261.3) | Equity
 * 437.6" has a debt of 261.3 in it, and "2.4" two rows on is cash. The record keeps what is owed,
 * so the sign is turned: where the equity beside it proves how it is written, or the heading says
 * "Less". Where neither does, a column without one figure above nothing is pointed out.
 */

interface Row {
  values: Map<string, Filled>;
}
/** What rounding can leave between the enterprise value less the debt and the equity. */
const NEARLY = '0.02';
/** So many companies with more cash than debt, and none with less, are worth a word. */
const ALL_IN_CASH = 3;
const SAYS_LESS = /^\s*(?:less|minus|deduct|deducting)\b/i;

/** Which way a row has its net debt: taken off, owed, or null where it does not tell. */
function writtenAs({ values }: Row): 'taken off' | 'owed' | null {
  const amountOf = (key: string): string | null => values.get(key)?.value ?? null;
  const [whole, debt, equity] = [amountOf('ev'), amountOf('netDebt'), amountOf('totalEquity')];
  if (whole === null || debt === null || equity === null) return null;
  const near = D(debt).abs().times(NEARLY);
  const isLeft = (left: ReturnType<typeof D>): boolean => left.minus(equity).abs().lte(near);
  const [added, taken] = [isLeft(D(whole).plus(debt)), isLeft(D(whole).minus(debt))];
  if (added === taken) return null;
  return added ? 'taken off' : 'owed';
}

/** Whether a row has the cash beside it that makes its net debt fall below nothing. */
const hasSoMuchCash = ({ values }: Row, debt: string): boolean => {
  const cash = values.get('cash')?.value ?? null;
  return cash !== null && D(cash).gte(D(debt).neg());
};

const turned = (value: string): string => {
  if (D(value).isZero()) return value;
  return value.startsWith('-') ? value.slice(1) : `-${value}`;
};

/** "Column E" or "Row 6", by the cells the figures stand in. */
function placeOf(cells: readonly string[]): string {
  const [letters, rows] = [/[A-Z]+/, /\d+/].map(
    (part) => new Set(cells.map((cell) => part.exec(cell)?.[0] ?? '')),
  );
  if (letters?.size === 1) return `Column ${[...letters].join('')}`;
  return rows?.size === 1 ? `Row ${[...rows].join('')}` : 'The sheet';
}

/** Turns the net debt of the rows into what is owed, and gives what is to be said of it. */
export function asOwed(
  kind: BookKind,
  rows: readonly Row[],
  heading: string | null,
): BookFinding | null {
  if (kind !== 'quarter') return null;
  const given = rows.flatMap((row) => {
    const filled = row.values.get('netDebt');
    const { value = null, cell = null } = filled ?? {};
    return filled === undefined || value === null || cell === null
      ? []
      : [{ row, filled, value, cell, as: writtenAs(row) }];
  });
  const [first] = given;
  if (first === undefined) return null;
  const place = placeOf(given.map(({ cell }) => cell));
  const [isTaken, isOwed] = (['taken off', 'owed'] as const).map((as) =>
    given.some((one) => one.as === as),
  );
  const below = given.filter(({ value }) => D(value).isNegative());
  const isSaid = !isOwed && SAYS_LESS.test(heading ?? '') && below.length * 2 > given.length;
  if (isTaken && isOwed) {
    const other = given.find(({ as }) => as === 'taken off');
    const message = `${place} has net debt written in two ways: in ${other?.cell ?? ''} it is added to the enterprise value to give the equity value, and in other rows it is taken from it. It is read as written, as debt that is owed. Check the signs.`;
    return say('sign_open', 'warning', message, 'netDebt', other?.cell);
  }
  if (isTaken || isSaid) {
    for (const { row, filled, value } of given)
      row.values.set('netDebt', { ...filled, value: turned(value) });
    const why = isTaken ? 'as the equity value beside it shows' : 'as its heading says';
    const message = `${place} has net debt the way it is taken off the enterprise value, ${why}. It is kept as what is owed, so each sign is turned: brackets are debt, and a figure without them is cash.`;
    return say('sign_flipped', 'note', message, 'netDebt', first.cell);
  }
  const companies = new Set(given.map(({ row }) => row.values.get('company')?.value ?? null));
  const isPlain = given.some(({ row, value }) => hasSoMuchCash(row, value));
  if (isOwed || isPlain || below.length < given.length || companies.size < ALL_IN_CASH) return null;
  const message = `${place} has net debt below nothing for every company, which means more cash than debt at each. If the brackets only say that it is taken off, give the figures without them.`;
  return say('sign_open', 'warning', message, 'netDebt', first.cell);
}
