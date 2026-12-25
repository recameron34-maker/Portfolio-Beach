import type { BookKind } from '@pb/contracts';
import { givenAlready, isDate, isMoney } from './columns.js';
import { isSameCurrency } from './currencies.js';
import { UNIT_LABEL } from './heading-words.js';
import type { Heading } from './heading-text.js';
import { bookField } from './kinds.js';
import type { BookField } from './kinds.js';
import { measureOfCell } from './measures.js';
import type { ColumnUse } from './recognize.js';
import type { GridTable, TableColumn } from './table.js';
import { isGap } from './values.js';

/*
 * The column that says what currency each row is in (decision 0041, D26). Lists call it many
 * things: "Valuation currency", "Unit", "Local", or nothing at all. So it is known by its cells,
 * which are nothing but currencies: left unread, the euros of a list were dollars and nothing said
 * so. What stands over it decides only whether it is taken or asked about. Of two such columns it
 * is the one that the headings of the amounts speak of, "Local currency" beside "Local cost"; and
 * where they speak of neither, two that differ are asked about (one-currency.ts).
 */

/** Words over currencies that say they are those of the amounts, in the shared form of a heading. */
const OF_AMOUNTS =
  /\b(?:curr(?:ency)?|units?|denominated|denomination|reported|stated|shown|quoted|expressed|converted)\b/;
/** And of what else they can be: "Hedge currency", "Currency exposure", "Company currency". */
const OF_SOMETHING_ELSE =
  /\b(?:exposures?|hedged?|hedging|company|revenue|operating|underlying|business)\b/;

/** A column of nothing but currencies. */
export interface OfCurrencies {
  use: ColumnUse;
  /** The currency in each of its cells that is filled, by its row in the table. */
  codes: ReadonlyMap<number, string>;
  /** Its heading says that they are what amounts are in. */
  isCalled: boolean;
}

/** Whose currency a heading speaks of: "fund" for "Cost (fund currency)", "local" for "Local cost". */
function whoseOf({ text, flags }: Heading): string | null {
  const [, word = null] = /\b(\p{L}+) (?:currency|ccy|curr)\b/iu.exec(text) ?? [];
  if (flags.has('base')) return 'base';
  const isLocal = word === null || /^(?:local|original|native|own|foreign)$/i.test(word);
  return flags.has('local') && isLocal ? 'local' : (word?.toLowerCase() ?? null);
}

/** Those of some columns that the amounts can be in, by what their own headings say. */
function ofTheAmounts(
  found: OfCurrencies[],
  own: ColumnUse | undefined,
  amounts: readonly ColumnUse[],
): OfCurrencies[] {
  const itself = found.filter(({ use }) => use === own);
  const [whose, another] = new Set(
    // One with a twin is in the currency of the report (two-currencies.ts).
    amounts.flatMap(({ column, twin }) =>
      twin === undefined ? (whoseOf(column.heading) ?? []) : 'base',
    ),
  );
  const isSaid = amounts.some(({ column }) => column.heading.currency !== null);
  if (isSaid || another !== undefined) return itself;
  if (whose === undefined) return found;
  const named = found.filter(({ use }) => whoseOf(use.column.heading) === whose);
  if (named.length > 0) return named.map((one) => ({ ...one, isCalled: true }));
  return whose === 'base' ? itself : found;
}

/** The currencies in the cells of a column, or null where one of them says anything else. */
function codesUnder(
  { grid, header, end, repeats }: GridTable,
  { index }: TableColumn,
): ReadonlyMap<number, string> | null {
  const codes = new Map<number, string>();
  for (let row = header + 1; row < end; row += 1) {
    const text = grid.rows[row]?.[index]?.text.trim() ?? '';
    if (repeats.has(row) || isGap(text)) continue;
    // "Ron" under "Lead" is a person.
    const code = text === 'Ron' ? null : (measureOfCell(text)?.currency ?? null);
    if (code === null) return null;
    codes.set(row, code);
  }
  return codes;
}

/**
 * The columns of nothing but currencies that the amounts can be in, the one that names the most
 * different ones first. Those headed as something else count where no other is, but for an amount,
 * a day and whatever a row is about. There are none beside a column that a person chose, or beside
 * a currency column whose own cells say more.
 */
function columnsOfCurrencies(
  kind: BookKind,
  table: GridTable,
  uses: readonly ColumnUse[],
): OfCurrencies[] {
  if (bookField(kind, 'currency') === undefined || kind === 'exchange_rate') return [];
  const own = uses.find(({ field, byCells }) => field === 'currency' && byCells !== true);
  if (own !== undefined && (own.strength === 'given' || codesUnder(table, own.column) === null))
    return [];
  const fieldOf = ({ field }: ColumnUse): BookField | undefined =>
    field === null ? undefined : bookField(kind, field);
  const found = uses.flatMap((use): OfCurrencies[] => {
    const field = fieldOf(use);
    // Under "Amount" or "As of" a currency is an error and its row waits, so nothing is lost there.
    const isOther = field !== undefined && (isMoney(field) || isDate(field) || field.required);
    const codes = use.strength === 'given' || isOther ? null : codesUnder(table, use.column);
    if (codes === null || codes.size === 0) return [];
    const { text, key } = use.column.heading;
    const isOfAmounts = UNIT_LABEL.test(text) || OF_AMOUNTS.test(key);
    return [{ use, codes, isCalled: use === own || (isOfAmounts && !OF_SOMETHING_ELSE.test(key)) }];
  });
  const amounts = uses.filter((use) => {
    const field = fieldOf(use);
    return field !== undefined && isMoney(field);
  });
  const theirs = ofTheAmounts(found, own, amounts);
  const called = theirs.filter(({ isCalled }) => isCalled);
  const all = called.length > 0 ? called : theirs;
  // Of a list of vehicles, without an amount to ask about, the first one stands.
  if (amounts.length === 0)
    return all.filter(({ use }, i) => (own === undefined ? i === 0 : use === own));
  const countOf = ({ codes }: OfCurrencies): number => new Set(codes.values()).size;
  return all.sort((a, b) => countOf(b) - countOf(a));
}

/** What says the currency of each row of a list. */
export interface CurrencyColumns {
  own: OfCurrencies | null;
  /** Another column that says a different one somewhere, or one where that is blank. */
  other: OfCurrencies | null;
}

/** The column that gives the rows their currencies, and the one beside it that says something else. */
export function currencyColumns(
  kind: BookKind,
  table: GridTable,
  uses: readonly ColumnUse[],
): CurrencyColumns {
  const [own = null, ...others] = columnsOfCurrencies(kind, table, uses);
  const saysMore = ({ codes }: OfCurrencies): boolean =>
    [...codes].some(([row, code]) => {
      const first = own?.codes.get(row);
      return first === undefined || !isSameCurrency(first, code);
    });
  return { own, other: others.find(saysMore) ?? null };
}

/** The columns of a list, with the one that gives each row its currency read as that. */
export function withCurrencies(kind: BookKind, table: GridTable, uses: ColumnUse[]): ColumnUse[] {
  const now = uses.find(({ field }) => field === 'currency');
  const { own } = currencyColumns(kind, table, uses);
  if (own === null || own.use === now) return uses;
  const { column, part, second } = own.use;
  const isKnown = second?.field === 'currency';
  const read: ColumnUse = {
    ...{ column, field: 'currency', strength: isKnown ? second.strength : 'weak', reason: null },
    ...(isKnown ? {} : { byCells: true }),
    // "Tranche" over them says which line of the company it is as well.
    ...(part && { part }),
  };
  const reason = givenAlready(kind, column, 'currency');
  return uses.map((use) =>
    use === own.use ? read : use === now ? { ...now, field: null, reason } : use,
  );
}
