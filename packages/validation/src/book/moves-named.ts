import type { BookFinding, BookKind } from '@pb/contracts';
import { ZERO, lastPlaceOf, rowsWith } from './adds-up.js';
import type { Amount } from './adds-up.js';
import { placesOf } from './columns.js';
import { SPONSORS_SHARE } from './heading-words.js';
import { fieldsOfHeading, readHeading } from './headings.js';
import type { Heading } from './headings.js';
import { bookField } from './kinds.js';
import { IN_PERIOD } from './moved-between.js';
import type { Moved } from './moved-between.js';
import type { ColumnUse } from './recognize.js';
import { inSentence, listed, say, upper } from './say.js';
import type { GridTable } from './table.js';

/*
 * What each line between the two balances of an account is (decision 0041, D51). "Marks" between
 * "Opening" and "Closing" is what the investment was marked up or down by, and no value: read as
 * one, a fund of 7.1 million was worth minus five thousand. "FX" there is money, and no exchange
 * rate. The amounts prove which columns are lines of the account, because the first balance and all
 * of them make the last one. So a heading there needs to say much less than elsewhere, and what it
 * is read as has to add up too. Two lines of one sort are one figure of the record.
 */

/** The lines of an account, with the way each counts: what is paid out is so whatever its sign. */
const COUNTS = {
  contributionsInPeriod: 'in',
  distributionsInPeriod: 'out',
  feesInPeriod: 'out',
  gainInPeriod: 'as written',
} as const;
type Line = keyof typeof COUNTS;
const isLine = (field: string | null): field is Line => field !== null && field in COUNTS;

/** Whether a column is a line of an account by its own words, of the period or of all time. */
const ofAccount = (field: string | null): boolean => isLine(field) || IN_PERIOD.has(field ?? '');

/** The words of a line, the ones that settle it first: "Income paid out" was paid out. */
const WORDS: readonly (readonly [Line, RegExp])[] = [
  [
    'distributionsInPeriod',
    /\b(?:paid out|paid to us|distribut\w*|dists?|returned|repaid|repayments?|withdrawn|withdrawals?|redeemed|redemptions?|proceeds|pay ?outs?|sales?|sold|disposals?)\b/i,
  ],
  [
    'contributionsInPeriod',
    /\b(?:calls?|called|contribut\w*|contribs?|drawn|draw ?downs?|draws|funded|invested|purchases?|additions?|subscriptions?|new money|paid in)\b/i,
  ],
  ['feesInPeriod', /\b(?:fees?|expenses?|exp|costs?|charges?)\b/i],
  [
    'gainInPeriod',
    /\b(?:gains?|loss(?:es)?|income|earned|earnings|accru\w*|interest|dividends?|coupons?|marks?|marked|re-?valuations?|valuations?|values?|apprec\w*|deprec\w*|fx|foreign exchange|currency|translation|uplifts?|write[- ]?(?:ups?|downs?|offs?)|p ?& ?l|pnl|yield|pik)\b/i,
  ],
];
/** "Interest paid" can be what we got and what was charged. */
const PAID_BY_WHOM = /\bpaid\b(?! (?:in|out|to us)\b)/i;
const SAYS_ALL_TIME = /\b(?:to date|cumulative|total|since inception)\b/i;

function lineOf({ text }: Heading): Line | null {
  if (PAID_BY_WHOM.test(text) || SAYS_ALL_TIME.test(text)) return null;
  return WORDS.find(([, words]) => words.test(text))?.[0] ?? null;
}

/** A column between the balances: what it is by its heading, or null where nothing says. */
type Named = readonly [use: ColumnUse, line: Line | null];
type Way = 'in' | 'out' | 'as written';

/**
 * The sponsor's share of the gains is no fee. It is counted with the gain, whichever way it is
 * written, and `net-of-carry.ts` does that and says so once the other lines are known.
 */
const isShare = ({ field, reason }: ColumnUse): boolean =>
  field === null && reason === SPONSORS_SHARE;
const wayOf = ([use, line]: Named, share: Way): Way => {
  if (isShare(use)) return share;
  if (use.counts !== undefined) return 'out';
  return line === null ? 'as written' : COUNTS[line];
};

/** Whether the first balance and its lines, each the way it counts, make the last one on every row. */
function addsUp(rows: readonly (readonly Amount[])[], ways: readonly Way[]): boolean {
  const off = lastPlaceOf(rows.flat()).times(String(ways.length + 1));
  return rows.every((row) => {
    const sum = ways.reduce((so, way, i) => {
      const amount = row[i + 1] ?? ZERO;
      if (way === 'as written') return so.plus(amount);
      return way === 'in' ? so.plus(amount.abs()) : so.minus(amount.abs());
    }, row[0] ?? ZERO);
    const last = row.at(-1) ?? ZERO;
    return sum.minus(last).abs().lte(off);
  });
}

/** Whether two balances are of what an account is worth: what can still be called falls by a call. */
const areOfValue = ({ of }: Moved): boolean =>
  of === '' || fieldsOfHeading('statement', readHeading(of)).some(({ field }) => field === 'value');

/** Reads the lines between two balances of an account as what their words and the amounts make them. */
export function takeMoves(
  kind: BookKind,
  table: GridTable,
  uses: readonly ColumnUse[],
  moved: readonly Moved[],
): BookFinding[] {
  if (kind !== 'statement') return [];
  const notes: BookFinding[] = [];
  for (const one of moved) {
    const { before, after, between, isProven } = one;
    if (!isProven || !areOfValue(one)) continue;
    const inside = uses.filter(({ column }) => between.has(column.index));
    // "Net gain" beside its parts has them already.
    const isElsewhere = (line: Line): boolean =>
      uses.some((use) => use.field === line && !inside.includes(use));
    const lines = inside.map((use): Named => {
      if (isLine(use.field)) return [use, use.field];
      const isOpen = use.strength !== 'given' && !isShare(use);
      const line = isOpen ? lineOf(use.column.heading) : null;
      return [use, line !== null && isElsewhere(line) ? null : line];
    });
    const named = lines.flatMap(([use, line]) =>
      line === null || use.field === line ? [] : [[use, line] as const],
    );
    const rows = rowsWith(
      table,
      [before, ...inside.map(({ column }) => column), after].map(({ index }) => index),
    );
    // A bridge moves a value by its EBITDA and its multiple, and "FX" among them makes no account.
    const isAccount =
      lines.every(([use, line]) => line !== null || isShare(use)) ||
      inside.some(({ field }) => ofAccount(field));
    const comesOut = (share: Way): boolean =>
      addsUp(
        rows,
        lines.map((one) => wayOf(one, share)),
      );
    if (named.length === 0 || !isAccount) continue;
    if (!comesOut('as written') && !comesOut('out')) continue;
    for (const [use, field] of named) {
      delete use.unknown;
      Object.assign(use, { field, strength: 'strong', reason: null });
    }
    // The two balances are proven with them, whatever a line between them was taken for before.
    for (const [column, field] of [
      [before, 'opening'],
      [after, 'value'],
    ] as const) {
      const use = uses.find((other) => other.column === column);
      if (use === undefined || use.strength === 'given') continue;
      if (use.field !== field && uses.some((other) => other.field === field)) continue;
      delete use.unknown;
      Object.assign(use, { field, strength: 'strong', reason: null });
    }
    for (const field of new Set(named.map(([, line]) => line))) {
      const all = lines.filter(([, line]) => line === field).map(([{ column }]) => column);
      if (all.length < 2) continue;
      const label = inSentence(bookField(kind, field)?.label ?? field);
      const headings = listed(all.map(({ heading }) => `"${heading.text}"`));
      const message = `${upper(placesOf(all))}, ${headings}, are added up as the ${label}: with them the opening balance comes to the closing one.`;
      notes.push(say('lines_added', 'note', message, field));
    }
  }
  return notes;
}
