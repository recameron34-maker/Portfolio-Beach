import type { BookFinding, BookKind } from '@pb/contracts';
import { D } from '@pb/calc';
import { placeOf } from './columns.js';
import { contentsOf } from './contents.js';
import { datesAmong, headingKey, piecesOf } from './headings.js';
import { areOfFigures, closesMonth, comesBack, datedRows } from './history.js';
import { RUNNING } from './heading-words.js';
import { amountIn } from './ledger-form.js';
import { paidOnThat } from './names-around.js';
import { WHAT_IS_LEFT } from './one-payment.js';
import { isPayday } from './paydays.js';
import type { ColumnUse } from './recognize.js';
import { say } from './say.js';
import { tabAndFile } from './sheet-facts.js';
import { areSumsOfPeriods, byDay } from './sums-by-period.js';
import type { GridTable } from './table.js';
import { termKey, termOf } from './terms.js';
import type { TermWords } from './terms.js';

/*
 * Whether a list is one of payments (decision 0041, D7 and D51). "Vehicle, Fund, Amount" heads a
 * list of commitments and a list of wires alike, and "Company, Contribution" a list of holdings
 * and one of calls. Taken for a commitment or a holding, one payment becomes all that was ever
 * promised or paid. What tells is around the amounts: the day the money moved, a type on each
 * line, a fee beside, the same fund again on another day, or a list that is called "Wires".
 */

/** What the lines of a list of payments are called, in the singular as `headingKey` leaves them. */
const PAYMENTS: ReadonlySet<string> = new Set(
  (
    'wire|wire transfer|transfer|payment|receipt|call|capital call|drawdown|capital drawdown|' +
    'contribution|capital contribution|distribution|capital distribution|proceeds|dividend|' +
    'follow on|follow ons|follow on investment|follow on funding|cash movement|money movement|cash flow|call and distribution|' +
    'capital call and distribution|contribution and distribution|payment and receipt|' +
    'payment to fund|payment calendar|wire log|payment run'
  )
    .split('|')
    .map(headingKey),
);
/** What is left of a title once it stops to say what the list is of. */
const HEAD_ENDS =
  /[,;:|(_[]| - | (?:to|on|from|into|by|for|of|in|at|as|since|between|per|with|made|paid|received|sent|issued|our|we) /i;
/** "Distributions to date" are no payments, and neither is what is still to be called. */
const NO_PAYMENTS =
  /\b(?:to date|todate|cumulative|since inception|itd|unfunded|uncalled|undrawn|by (?:quarter|year|month|vintage)|summary|plan|forecast|budget|policy|terms)\b/i;
/** Whose payments they are, before the word for them: "Client drawdowns", "FoF calls". */
const LONGEST_NAME = 3;

/** Whether some words over a list say that its lines are payments. */
export function namesPayments(text: string): boolean {
  if (NO_PAYMENTS.test(text)) return false;
  return text.split(/ - |[:|(_]/).some((part) => {
    const [head = ''] = `${part.trim()} `.split(HEAD_ENDS);
    const words = piecesOf(head).map(({ word }) => word);
    for (const { at, length } of datesAmong(words).reverse()) words.splice(at, length);
    const named = words.filter(
      (word) => !/^(?:\d+|no\.?|nr\.?|#\d*|q[1-4]|h[12]|ytd|log|list)$/i.test(word),
    );
    for (let from = 0; from < named.length; from += 1)
      if (
        named.length - from <= LONGEST_NAME &&
        PAYMENTS.has(headingKey(named.slice(from).join(' ')))
      )
        return true;
    return PAYMENTS.has(headingKey(named.slice(0, 2).join(' ')));
  });
}

/** Headings that go with a payment, and with no commitment. */
const GOES_WITH_PAYMENTS: ReadonlySet<string> = new Set(
  (
    'due|due date|payable|call|call number|call no|notice|notice date|paid|paid on|received|received on|' +
    'wire|wired|wire received|wire ref|wire reference|settled|amount due|amount received|outstanding|difference'
  )
    .split('|')
    .map(headingKey),
);

/**
 * Whether the amounts of a register of commitments are what was called or paid: only "Amount"
 * stands over them, and the words over the table or beside them are those of payments. `names`
 * are the titles of the table, its tab and the name of its file.
 */
export function arePayments(columns: readonly ColumnUse[], names: readonly string[]): boolean {
  if (columns.find(({ field }) => field === 'committed')?.strength !== 'weak') return false;
  return (
    names.some(namesPayments) ||
    columns.some(({ column }) => GOES_WITH_PAYMENTS.has(column.heading.key))
  );
}

/** What a sheet is called after, once the words say that its lines are payments: "Contributions to co-investments". */
export const kindNamed = (name: string, kind: BookKind | null): BookKind | null =>
  kind === null || kind === 'cash_flow' || kind === 'notice' || !namesPayments(name) ? kind : null;

const columnOf = (uses: readonly ColumnUse[], ...fields: string[]): ColumnUse | undefined =>
  uses.find(({ field }) => field !== null && fields.includes(field));
const placesOf = (uses: readonly ColumnUse[], ...fields: string[]): number[] =>
  uses.flatMap(({ field, column }) =>
    field !== null && fields.includes(field) ? [column.index] : [],
  );
/** Whose payments they are, and with whom. */
const NAMES = ['company', 'fund', 'investmentNumber', 'vehicle', 'client'];
const MONEY = ['amount', 'contribution', 'distribution', 'recallable'];

/** Whether some amounts under some columns are above nought and some below. */
export function goBothWays(
  { grid, header, end, repeats }: GridTable,
  at: readonly number[],
): boolean {
  const signs = new Set<boolean>();
  for (let row = header + 1; row < end; row += 1)
    for (const index of repeats.has(row) ? [] : at) {
      const amount = amountIn(grid.rows[row]?.[index]);
      if (amount !== null && !D(amount).isZero()) signs.add(D(amount).isNegative());
    }
  return signs.size > 1;
}

/** Whether the lines of a list read as cash flows show that they are payments, whatever their amounts are called. */
export function linesArePayments(table: GridTable, flow: readonly ColumnUse[]): boolean {
  const day = columnOf(flow, 'date');
  const money = placesOf(flow, ...MONEY);
  if (day === undefined || money.length === 0) return false;
  const { filled = 0, dates = 0 } = contentsOf(table).get(day.column.index) ?? {};
  if (dates === 0 || dates * 2 < filled) return false;
  if (isPayday(day.column.heading.key)) return true;
  if (placesOf(flow, 'fee', 'expense').length > 0 || goBothWays(table, money)) return true;
  const rows = datedRows(table, day.column.index, placesOf(flow, ...NAMES));
  return comesBack(rows) && !areOfFigures(rows);
}

/**
 * Whether the days of a list are ordinary ones. An account is drawn up at the end of a month or a
 * quarter, and money moves on any day, also on those.
 */
export function onOrdinaryDays(
  table: GridTable,
  flow: readonly ColumnUse[],
  field: 'date' | 'asOf' = 'date',
): boolean {
  const day = columnOf(flow, field);
  if (day === undefined) return false;
  const rows = datedRows(table, day.column.index, placesOf(flow, ...NAMES));
  const days = new Set(rows.map((row) => row.day));
  const ordinary = [...days].filter((one) => !closesMonth(one));
  return days.size > 1 && ordinary.length * 2 >= days.size;
}

/**
 * Whether each amount of a list moves the balance beside it, from one ordinary day to the next:
 * "Called" beside "Unfunded" or "Total called". An account gives a balance too, at its quarter ends.
 */
export const movesBalance = (table: GridTable, flow: readonly ColumnUse[]): boolean =>
  flow.some(({ reason }) => reason === RUNNING || reason === WHAT_IS_LEFT) &&
  onOrdinaryDays(table, flow);

/** Whether what was paid is often less on one day than on the one before, as no total to date is. */
export function fallsBack(table: GridTable, flow: readonly ColumnUse[]): boolean {
  const day = columnOf(flow, 'date')?.column.index;
  if (day === undefined) return false;
  const whose = placesOf(flow, ...NAMES);
  return placesOf(flow, 'contribution', 'distribution').some((amount) =>
    areSumsOfPeriods(byDay(table, { whose, day, amount }), []),
  );
}

/** What is so at a day, and moves on none. */
const BALANCES: ReadonlySet<string> = new Set([
  'value',
  'unfunded',
  'opening',
  'committed',
  'cost',
]);
/**
 * Whether the lines read as an account give a balance. "Amount" alone is taken for a commitment
 * only where nothing better is there, and what was paid on a payday is no cost to date.
 */
export function holdsBalance(flow: readonly ColumnUse[], account: readonly ColumnUse[]): boolean {
  const day = columnOf(flow, 'date');
  const isPaid = day !== undefined && isPayday(day.column.heading.key);
  return account.some(
    ({ field, strength }) =>
      field !== null &&
      BALANCES.has(field) &&
      !(field === 'committed' && strength === 'weak') &&
      !(field === 'cost' && isPaid),
  );
}

/** What is said of an investment, and of no payment for it. */
const OF_HOLDINGS: ReadonlySet<string> = new Set(['value', 'ownership', 'exitDate']);
/** The day an investment was made, as a heading has it: a payment has a day and is not made. */
const WAS_MADE = /\b(?:invested|investment|acquired|acquisition|closed|entry|bought|purchased)\b/;
/** Whether some line gives what was paid and what came back, as totals to date do. */
function giveBoth({ grid, header, end, repeats }: GridTable, uses: readonly ColumnUse[]): boolean {
  const [paid, back] = [placesOf(uses, 'paidIn', 'cost'), placesOf(uses, 'distributions')];
  const says = (row: number, at: readonly number[]): boolean =>
    at.some((index) => {
      const amount = amountIn(grid.rows[row]?.[index]);
      return amount !== null && !D(amount).isZero();
    });
  for (let row = header + 1; row < end; row += 1)
    if (!repeats.has(row) && says(row, paid) && says(row, back)) return true;
  return false;
}
/**
 * Whether a list names each investment once, with what it is worth, the share of it or what came
 * back so far: then the day it was funded is the day it was made, and the amount is all that was
 * paid in.
 */
export function listsHoldings(
  table: GridTable,
  flow: readonly ColumnUse[],
  holding: readonly ColumnUse[],
): boolean {
  const made = columnOf(holding, 'entryDate')?.column.heading.key ?? '';
  const saysMore = holding.some(
    ({ field, strength }) => OF_HOLDINGS.has(field ?? '') && strength !== 'weak',
  );
  if (!saysMore && !(WAS_MADE.test(made) && giveBoth(table, holding))) return false;
  const day = columnOf(flow, 'date');
  if (day === undefined || placesOf(holding, 'company', 'investmentNumber').length === 0)
    return false;
  return !comesBack(datedRows(table, day.column.index, placesOf(flow, ...NAMES)));
}

/** The amount a kind is known by, where its heading only loosely says so. */
const KNOWN_BY: Partial<Record<BookKind, string>> = {
  commitment: 'committed',
  client_commitment: 'committed',
  deal: 'targetCommitment',
};
/** Whether all that makes a list one of commitments or deals is a column headed "Amount". */
export const isLooselyCalled = (kind: BookKind, columns: readonly ColumnUse[]): boolean =>
  columns.some(({ field, strength }) => field === KNOWN_BY[kind] && strength === 'weak') &&
  !columns.some(({ field, strength }) => field === 'sponsor' && strength === 'strong');

/** Whether a remark begins with the type of a payment: "Call due 15 October". */
function beginsWithType(text: string, types: TermWords): boolean {
  const words = termKey(text).split(' ');
  return [1, 2, 3].some(
    (count) => words.length > count && termOf(words.slice(0, count).join(' '), types) !== null,
  );
}

/** Which column says of most of its lines what was paid: by a type, or at the start of a remark. */
function speaksOfPayments(
  table: GridTable,
  flow: readonly ColumnUse[],
  types: TermWords,
): ColumnUse | undefined {
  const typed = flow.find(({ field, bears }) => field === 'flowType' && bears === true);
  if (typed !== undefined) return typed;
  return flow.find(({ field, column }) => {
    if (field !== null && field !== 'note' && field !== 'flowType') return false;
    const { texts, numbers = 0, dates = 0 } = contentsOf(table).get(column.index) ?? {};
    if (texts === undefined || texts.size === 0 || numbers + dates > 0) return false;
    const said = [...texts].filter((text) => beginsWithType(text, types));
    return said.length * 2 > texts.size;
  });
}

/** A list of payments that does not say when each was paid. */
export const NO_PAYDAY = 'no_payday';
/** Why the amounts of a list are payments that lack their day; null when nothing says so. */
export function paidOnNoDay(
  table: GridTable,
  kind: BookKind,
  flow: readonly ColumnUse[],
  around: { names: readonly string[]; types: TermWords; fileName: string },
): BookFinding | null {
  if (columnOf(flow, 'date') !== undefined || placesOf(flow, ...MONEY).length === 0) return null;
  const by = speaksOfPayments(table, flow, around.types);
  const title = around.names.find(namesPayments);
  if (by === undefined && title === undefined) return null;
  const why =
    by === undefined
      ? `it is called "${title?.trim() ?? ''}"`
      : `${placeOf(by.column)} says so of the lines`;
  return say(
    NO_PAYDAY,
    'warning',
    `The amounts look like payments, because ${why}, and not like ${WHAT[kind] ?? 'figures to date'}. No column gives the day each was paid, so nothing is read. Add the day on each line, or say that the rows are cash flows and give the day once for them all.${paidOnThat(tabAndFile(table, around.fileName))}`,
  );
}
const WHAT: Partial<Record<BookKind, string>> = {
  commitment: 'commitments',
  client_commitment: 'commitments',
  deal: 'what a deal is meant to take',
};
