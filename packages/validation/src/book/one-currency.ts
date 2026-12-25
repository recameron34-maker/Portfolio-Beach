import type { BookFinding } from '@pb/contracts';
import { bookCurrencyOf, isSameCurrency as agree } from './currencies.js';
import { EACH_IN_ITS_OWN } from './measures.js';
import type { AmountSaid, RowSaid } from './row-currency.js';
import { counted, listed, say, upper } from './say.js';
import type { Fact } from './sheet-facts.js';
import type { TotalSaid } from './totals.js';

/*
 * Amounts under several currencies that are all in one (decision 0041, D26). A list often says in
 * a column, or in the headings over its groups, what each investment is in, beside amounts that
 * somebody converted already. Read by those, dollars would go on record as euros. Four things in
 * a file speak against it. A total that adds up such rows does, because euros and dollars have no
 * sum; but a spreadsheet adds up anything, so it settles it only where the one currency is named
 * as well. A title that names one does, though it can be about something else; so does a second
 * column that says another currency, "Fund currency" beside "Local currency". A column of exchange
 * rates does: each is a rate to use, or one that was used. And so does a heading over the
 * currencies that calls them something else, "Region". What the file does not settle is asked
 * once, and only the rows wait that would be read otherwise.
 */

/** A list as the file has it, with the rows that a person leaves out: its totals add those up too. */
export interface ListSaid {
  rows: readonly RowSaid[];
  totals: readonly TotalSaid[];
}

export interface OneCurrencyInput extends ListSaid {
  /** What is said over the table of all its amounts; two that differ are both here. */
  titles: readonly Fact[];
  /** The words of a title that names no one currency. */
  open?: Fact | undefined;
  /** The column that gives exchange rates: 'column E, "FX rate",'. */
  rates?: string | undefined;
  bookCurrency: string;
  /** What a person said of it: all in "one", or "each" in its own. */
  answer: string | null;
  /** What gives the rows their currencies. */
  column?: CodesColumn | undefined;
  /** That column is known to be of the amounts. */
  isOfAmounts: boolean;
}

/** The column that gives the rows their currencies. */
export interface CodesColumn {
  /** 'column C, "Currency",'. */
  words: string;
  cell: string;
  /** Another one that says the same currency for all of them, and not what this one does. */
  beside?: Fact;
  /** What else speaks against it being of the amounts: 'no heading says what currency the amounts are in'. */
  against?: string;
  /** What to do where neither one currency nor what this column says is right. */
  instead?: string;
}

/** A total that names a currency, for an amount it is over. */
export interface NamedTotal {
  named: string;
  cell: string;
  /** It is the sum of its rows, so what it is in they are in. */
  isSum: boolean;
  /** Only the dollar sign of its format names it. */
  isPlain: boolean;
  /** It stands beside the amounts and not under them. */
  isBeside?: true;
}

/** What every amount without a currency of its own is in. */
export type InOne =
  /** The file or a person says so. */
  | { is: 'known'; currency: string; from: string; finding: BookFinding }
  /** Either in this one or as the rows say: the amounts that wait, and what speaks against each. */
  | { is: 'asked'; currency: string; question: string; waits: ReadonlySet<string>; against: string }
  /** In one, and the file names two for it. */
  | { is: 'unsure'; why: string };

export interface CurrencyOfAll {
  /** For each amount, by its cell, the total that names a currency for it. */
  under: ReadonlyMap<string, NamedTotal>;
  all: InOne | null;
}

export const BOOK_CURRENCY = 'the currency of the book, because the file names none';

/** The cells of the amounts that carry nothing about their currency, so that another place says it. */
export const silentCells = (amounts: readonly AmountSaid[]): string[] =>
  amounts.flatMap(({ cell, typed, heading, open, reported }) =>
    typed === null && heading === null && open === undefined && reported === undefined ? cell : [],
  );

const isSum = ({ sum }: TotalSaid): boolean => sum !== null;
/** For each amount the total that speaks for it: one that is a sum first, then the one over the fewest. */
function nearest(
  totals: readonly TotalSaid[],
  silent: ReadonlySet<string>,
): ReadonlyMap<string, NamedTotal> {
  const found = new Map<string, NamedTotal>();
  const summed = new Set<string>();
  const inOrder = [...totals].sort(
    (a, b) => Number(isSum(b)) - Number(isSum(a)) || a.cells.length - b.cells.length,
  );
  for (const total of inOrder) {
    const { cell, named, isPlain, isBeside } = total;
    for (const { cell: amount } of total.cells) {
      if (isSum(total)) summed.add(amount);
      // Beside the sum of its rows another total is the same once more, in another currency.
      if (named === null || found.has(amount) || (!isSum(total) && summed.has(amount))) continue;
      if (silent.has(amount))
        found.set(amount, {
          ...{ named, cell, isSum: isSum(total), isPlain },
          ...(isBeside === true ? { isBeside } : {}),
        });
    }
  }
  return found;
}
/** The total that speaks for a row, by the cells of its amounts. */
export function totalOver(
  cells: readonly string[],
  under: ReadonlyMap<string, NamedTotal>,
): NamedTotal | undefined {
  const all = cells.flatMap((cell) => under.get(cell) ?? []);
  return all.find((total) => total.isSum) ?? all[0];
}

/** A row by its silent amounts, with what says their currency: its column, a heading or a total. */
interface Own {
  row: RowSaid;
  cells: readonly string[];
  code: string | null;
}

/** What the totals and the titles of a list say of the currency of its amounts. */
export function currencyOfAll(input: OneCurrencyInput): CurrencyOfAll {
  const { rows, totals, open, bookCurrency } = input;
  const silent = new Set(rows.flatMap(({ amounts }) => silentCells(amounts)));
  const sums = nearest(totals.filter(isSum), silent);
  const own = rows.map((row): Own => {
    const cells = silentCells(row.amounts);
    const sum = totalOver(cells, sums);
    const ofSum = sum === undefined || sum.isPlain ? null : sum.named;
    const named = cells.length === 0 ? null : (row.column?.code ?? row.over?.named ?? ofSum);
    return { row, cells, code: named === null ? null : bookCurrencyOf(named, bookCurrency) };
  });
  const codes = new Map(own.flatMap(({ cells, code }) => cells.map((cell) => [cell, code])));
  const mixed = totals.flatMap((total): Mixed[] => {
    const filled = total.cells.filter(({ isNil }) => !isNil);
    const among = [...new Set(filled.flatMap(({ cell }) => codes.get(cell) ?? []))].sort();
    return isSum(total) && among.length > 1 ? [{ total, among }] : [];
  });
  const others = totals.filter((one) => !mixed.some(({ total }) => total === one));
  // Of two columns "in local currency" is said of "Local currency", and not of the one beside it.
  const isOfOther =
    rows.some(({ column }) => column?.differs === true) &&
    !EACH_IN_ITS_OWN.test(input.column?.words ?? '');
  const isEach = open !== undefined && EACH_IN_ITS_OWN.test(open.value) && !isOfOther;
  const isKnown = input.isOfAmounts || isEach || input.answer === 'each';
  return { under: nearest(others, silent), all: isKnown ? null : inOne(input, own, mixed) };
}

/** A total that is the sum of amounts in several currencies. */
interface Mixed {
  total: TotalSaid;
  among: readonly string[];
}

/** The one currency of all the amounts, where something says that they are in one. */
function inOne(
  input: OneCurrencyInput,
  own: readonly Own[],
  mixed: readonly Mixed[],
): InOne | null {
  const { open, rates, bookCurrency, column } = input;
  const beside = column?.beside === undefined ? [] : [column.beside];
  const titles = input.titles.length > 0 ? input.titles : beside;
  const [sum] = mixed;
  const names: Fact[] = [
    ...titles,
    ...mixed.flatMap(({ total: { named, isPlain, cell } }) =>
      named === null || isPlain ? [] : [{ value: named, from: `the total in cell ${cell}` }],
    ),
  ];
  const [name] = names;
  const other = name && names.find(({ value }) => !agree(value, name.value));
  if (name !== undefined && other !== undefined)
    // Two titles that differ are about something else. A sum of all the amounts is in one.
    return sum === undefined
      ? null
      : {
          is: 'unsure',
          why: `${name.from} says ${name.value} and ${other.from} says ${other.value}`,
        };
  const currency = name === undefined ? bookCurrency : bookCurrencyOf(name.value, bookCurrency);
  const from = name?.from ?? BOOK_CURRENCY;
  const others = own.filter(({ code }) => code !== null && code !== currency);
  // Where two columns both name several, a row that this one has in dollars is open as well.
  const isOpen = ({ row, code }: Own): boolean =>
    titles.length === 0 && code !== null && row.column?.differs === true;
  const doubted = others.length > 0 ? others : own.filter(isOpen);
  if (doubted.length === 0 || (others.length === 0 && input.answer === 'one')) return null;
  const saying = saysOf(doubted, column);
  const known = (why?: string): InOne => ({
    ...{ is: 'known', currency, from },
    finding: takenAs(currency, saying, { why, cell: column?.cell ?? null }),
  });
  if (input.answer === 'one') return known();

  // A row that names none is in what a title says, whatever the others are in.
  const waiting =
    titles.length > 0 ? others : own.filter((one) => one.code !== currency || isOpen(one));
  const waits = new Set(waiting.flatMap(({ cells }) => cells));
  const which = name === undefined ? 'because the file names none' : `as ${from} says`;
  const instead = column?.instead === undefined ? '' : ` ${column.instead}`;
  const ask = `Are the amounts all in one currency already, or each in its own? One would be ${currency}, ${which}.${instead}`;
  if (sum !== undefined) {
    const { cell, isBeside } = sum.total;
    // A heading over each column stands as near its amounts as the one over their total.
    const isNamed = titles.length > 0 || (name !== undefined && isBeside !== true);
    if (isNamed && isShown(others, mixed)) {
      const shows = titles.length > 0 ? ` and the total in cell ${cell} shows` : '';
      return known(`as ${from} says${shows}, which adds them all up`);
    }
    return {
      ...{ is: 'asked', currency, waits },
      against: `, and the total in cell ${cell} adds up amounts in several currencies`,
      question: `The total in cell ${cell} adds up ${isBeside === true ? 'columns' : 'rows'} in ${listed(sum.among)}, and amounts in different currencies have no sum. ${ask}`,
    };
  }
  const words =
    name !== undefined
      ? `${from} says ${name.value}`
      : open !== undefined
        ? `${open.from} says "${open.value}"`
        : rates !== undefined
          ? `${rates} gives exchange rates`
          : (column?.against ?? null);
  // One total of them all speaks of the same amounts as a title, so only one of the two is right.
  const isOfTotal = doubted.every(
    ({ row }) => (row.column?.code ?? row.over?.named ?? null) === null,
  );
  if (words === null || (isOfTotal && new Set(own.map(({ code }) => code)).size === 1)) return null;
  return {
    ...{ is: 'asked', currency, waits },
    against: ` and ${words}`,
    question: `${upper(words)}, and ${saying}. ${ask}`,
  };
}

/** What gives some rows their own currencies: 'column C, "Currency", says EUR and GBP in 2 rows'. */
function saysOf(others: readonly Own[], column: OneCurrencyInput['column']): string {
  const codes = [...new Set(others.flatMap(({ code }) => code ?? []))].sort();
  const isBy = (of: (row: RowSaid) => string | null | undefined): boolean =>
    others.some(({ row }) => (of(row) ?? null) !== null);
  const who = isBy((row) => row.column?.code)
    ? `${column?.words ?? 'the currency column'} says`
    : isBy(({ over }) => over?.named)
      ? 'the headings over the rows say'
      : 'the totals under the rows say';
  const rows = new Set(others.map(({ row }) => row.row)).size;
  return `${who} ${listed(codes)} in ${counted(rows, 'row')}`;
}

/**
 * Whether totals show every amount of some rows to be in the one they name. A column without such
 * a total can still be in the currency of each row; and a total that is only near the sum of its
 * rows can be of them converted, at a rate near one.
 */
function isShown(rows: readonly Own[], mixed: readonly Mixed[]): boolean {
  const exact = mixed.filter(({ total }) => total.sum === 'exact');
  const added = new Set(exact.flatMap(({ total }) => total.cells.map(({ cell }) => cell)));
  return rows.every(({ cells }) => cells.every((cell) => added.has(cell)));
}

/** Says that the rows give the currency of each investment, and what the amounts are in instead. */
function takenAs(
  currency: string,
  says: string,
  { why, cell }: { why: string | undefined; cell: string | null },
): BookFinding {
  const reason = why === undefined ? '' : `, ${why}`;
  const message = `${upper(says)}. That is taken for the currency of each investment itself: the amounts are in ${currency}${reason}.`;
  // Without a reason in the file a person said so.
  return say('currency_local', why === undefined ? 'note' : 'warning', message, 'currency', cell);
}
