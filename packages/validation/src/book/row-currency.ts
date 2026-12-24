import type { BookFinding } from '@pb/contracts';
import { bookCurrencyOf, isDollar, isSameCurrency as agree } from './currencies.js';
import { EACH_IN_ITS_OWN } from './measures.js';
import { BOOK_CURRENCY, currencyOfAll, silentCells, totalOver } from './one-currency.js';
import type { ListSaid, NamedTotal } from './one-currency.js';
import type { UnsaidCurrency } from './reading.js';
import { counted, listed, say, upper } from './say.js';
import type { Fact } from './sheet-facts.js';
import type { SaidElsewhere } from './workbook-facts.js';

/*
 * What currency the amounts of a row are in (decision 0041, D7). An amount can carry its own: a
 * sign in its cell, the words of its heading, the sign its format shows. The row can have a
 * currency column, its group a heading that names one, and the sheet a title. A column wins over
 * a title; two that cannot both be true hold the row until a person says which, because an amount
 * in the wrong currency is a wrong amount. The total under a row speaks for it as well, and shows
 * where a column is not about the amounts at all (one-currency.ts). A row that nothing says it of is
 * marked, since what it is about may be on record and settle it (D26). Every currency is as
 * `currencyNamed` gives it, so "$" is any dollar.
 */

/** One amount of a row, with what it says of its own currency. */
export interface AmountSaid {
  cell: string;
  /** The sign typed beside it. */
  typed: string | null;
  /** The currency its heading names, and where that stands. */
  heading: { named: string; cell: string } | null;
  /** What its heading says instead when it names none, or more than one: "Cost (local currency)". */
  open?: Fact | undefined;
  /** The column it is in, when that is in the currency of the report and not in the row's own. */
  reported?: string | undefined;
  /** The sign its number format shows. */
  shown: string | null;
}

export interface RowSaid {
  row: number;
  amounts: readonly AmountSaid[];
  /**
   * What the row's currency column holds: a code, or null when it is blank or names no currency,
   * which the cell itself is told. Left out without a column.
   */
  column?: { code: string | null; cell: string; unread?: boolean } | undefined;
  /** What the heading over the row says its amounts are in; `named` is null when it names no one currency. */
  over?: { named: string | null; words: string; cell: string } | undefined;
  /** A currency written behind a name on the row, which its amounts need not be in. */
  name?: { code: string; cell: string } | undefined;
  /** What another sheet says the investment is in, which its amounts here need not be. */
  beside?: { code: string; sheet: string; cell: string } | undefined;
}

export interface CurrencyInput {
  rows: readonly RowSaid[];
  bookCurrency: string;
  /** The currency a title, a note or a name states. */
  sheet: Fact | null;
  /** The ones stated over the table, where two that differ cannot both be true. */
  titles?: readonly Fact[];
  /**
   * That title is the heading of the first rows alone, as the other groups have theirs, or says
   * itself that some of the rows can be in another currency.
   */
  isOfFirst?: boolean;
  /** What one of them says of it and names none, or more than one. */
  open?: Fact | undefined;
  /** What one of them says the investments are in, which their amounts need not be: "EUR holdings". */
  ofRows?: Fact | undefined;
  /** What the other pages of the workbook say of all its sheets, for a sheet that says nothing. */
  elsewhere?: Pick<SaidElsewhere, 'currencies' | 'noCurrency'> | undefined;
  /** The column gives the currency a fund reports in, which the amounts need not be in. */
  local: boolean;
  /** The currency of the report, when the rows prove it. */
  report?: Fact | null;
  /** The list as the file has it, for what its totals and titles say of all of its amounts. */
  list?: ListSaid | undefined;
  /** The column that gives exchange rates: 'column E, "FX rate",'. */
  rates?: string | undefined;
  /** What a person said of the amounts: all in "one", or "each" in its own. */
  answer?: string | null;
  /**
   * The column of the currencies: 'column C, "Currency",'. One that is not headed as such can name
   * only those that are not in the usual one: "Capital call" over "Capital call (EUR)". Where it is
   * headed as something else, they need not be those of the amounts at all.
   */
  column?: { words: string; cell: string; isOfSome?: boolean; isUncalled?: boolean } | undefined;
  /** That column is known to be of the amounts, as in the entry workbook. */
  isOfAmounts?: boolean;
}

export interface CurrenciesSettled {
  /** For each row, its code, or null and why it is held; with a mark where nothing says it. */
  rows: {
    code: string | null;
    finding: BookFinding | null;
    unsaid?: UnsaidCurrency;
    /** What it names while it waits for the answer whether all are in one. */
    named?: string;
  }[];
  /** The one currency of the sheet, when no column gives it. */
  fixed: Fact | null;
  /** Why the currency must be asked, once for the sheet. */
  question: string | null;
  /** Why it must be asked whether they are all in one. */
  whetherOne: string | null;
  findings: BookFinding[];
}

/** Where an amount's currency is said. */
type Source =
  | 'typed'
  | 'heading'
  | 'shown'
  | 'column'
  | 'over'
  | 'total'
  | 'all'
  | 'sheet'
  | 'page'
  | 'report'
  | 'others'
  | 'name'
  | 'beside'
  | 'rows'
  | 'book';
/** The ones that speak for one row. */
const OF_THE_ROW: ReadonlySet<Source> = new Set(['typed', 'shown', 'column', 'over'] as const);
interface Statement {
  named: string;
  /** "cell E5", for the middle of a sentence. */
  where: string;
  source: Source;
}

/** What a cell shows until someone changes it: no sign, or a dollar's. Any other was chosen. */
const isPlain = (shown: string | null): boolean => shown === null || shown === '$';
const saysSo = ({ named, where }: Statement): string => `${where} says ${named}`;
const SAY_WHICH = 'Say which it is.';
const namesNone = ({ value, from, but }: Fact & { but?: string | null }): string =>
  `${from} says "${value}", and ${but ?? 'that names no one currency'}`;
/** A row that waits for a person, and whether for the same reason as every row like it. */
interface Held {
  row: number;
  why: string;
  ofAll: boolean;
  /** What to do where no answer can be right, because the row holds two currencies. */
  instead?: string | undefined;
}
/**
 * The question for the whole sheet, or null when there is none. An answer stands above everything
 * in the file, so where the rows that say it themselves are in two currencies no one answer can be
 * right, and where they are in one the question says so.
 */
function questionOf(held: readonly Held[], stated: ReadonlyMap<string, number>): string | null {
  const first = held.find(({ ofAll }) => ofAll) ?? held[0];
  if (first === undefined || stated.size > 1) return null;
  if (held.some(({ instead }) => instead !== undefined)) return null;
  const others = held.length - 1;
  const same = others === 0 ? '' : ` The same is so in ${counted(others, 'more row')}.`;
  const why = first.ofAll ? `${upper(first.why)}.` : `In row ${first.row} ${first.why}.${same}`;
  const [[code, count] = []] = stated;
  if (code === undefined || count === undefined) return why;
  const rest = count === 1 ? 'The other row is' : `The other ${counted(count, 'row')} are`;
  return `${why} ${rest} in ${code}, and an answer here is for every row.`;
}
/** The two of some statements that cannot both be true, or null. A bare sign gives way to a name. */
function disagreement(all: readonly Statement[]): [Statement, Statement] | null {
  const first = surest(all);
  const other = first && all.find(({ named }) => !agree(named, first.named));
  return first === undefined || other === undefined ? null : [first, other];
}
const surest = (all: readonly Statement[]): Statement | undefined =>
  all.find(({ named }) => named !== '$') ?? all[0];

/** The currencies a whole sheet names beside its amounts. */
function namedOn(
  rows: readonly RowSaid[],
  of: (row: RowSaid) => readonly (string | null)[],
): string[] {
  const found = new Set(rows.flatMap((row) => of(row).filter((named) => named !== null)));
  // A bare dollar sign is the same as the one dollar that is named.
  if (found.has('$') && [...found].some((named) => named !== '$' && isDollar(named)))
    found.delete('$');
  return [...found];
}

/** What is said over the table of the currency of all its amounts, with the first that says another. */
function statedBy({ sheet, titles = [] }: CurrencyInput): Statement[] {
  if (sheet === null) return [];
  const other = titles.some(({ from }) => from === sheet.from)
    ? titles.find(({ value }) => !agree(value, sheet.value))
    : undefined;
  return [sheet, ...(other === undefined ? [] : [other])].map(({ value, from }) => ({
    named: value,
    where: from,
    source: 'sheet',
  }));
}

/** What another page of the workbook says, where the sheet says nothing of all its amounts itself. */
const statedByPages = ({ sheet, open, elsewhere }: CurrencyInput): Statement[] =>
  sheet !== null || open !== undefined
    ? []
    : (elsewhere?.currencies ?? []).map(({ value, from }) => ({
        named: value,
        where: from,
        source: 'page',
      }));

/**
 * What speaks against it: another currency anywhere on the sheet. Where the page says itself that a
 * sheet can state another, only the sign that the cells are shown with does.
 */
function againstPage(
  { rows, elsewhere }: CurrencyInput,
  [page]: readonly Statement[],
): Statement | null {
  if (page === undefined) return null;
  const isUnless = elsewhere?.currencies[0]?.isUnless === true;
  for (const { amounts, column, over } of rows)
    for (const [named, where, isShown] of [
      ...amounts.map(({ shown, cell }) => [shown, `the format of cell ${cell}`, true] as const),
      ...amounts.map(({ typed, cell }) => [typed, `cell ${cell}`, false] as const),
      ...amounts.map(
        ({ heading }) =>
          [heading?.named ?? null, `the heading in ${heading?.cell ?? ''}`, false] as const,
      ),
      [column?.code ?? null, `cell ${column?.cell ?? ''}`, false] as const,
      [over?.named ?? null, `the heading over the rows in ${over?.cell ?? ''}`, false] as const,
    ])
      if (named !== null && (isShown || !isUnless) && !agree(named, page.named))
        return { named, where, source: 'others' };
  return null;
}

/** A row settled, with what said it. */
type Settled = CurrenciesSettled['rows'][number] & {
  from?: Source;
  /** It waits for the answer whether all of them are in one. */
  waits?: true;
};

/** A row that waits because the file leaves its currency open, with what it does name. */
const leftOpen = (held: Settled, named?: string): Settled => ({
  ...held,
  unsaid: { by: 'asked', ...(named === undefined ? {} : { named }) },
});
/**
 * A row that the answer about all of them settles: in the one, or in its own. It waits for that
 * question like a day that can be read two ways, so nothing is said to be wrong with its cell.
 */
const waitFor = (
  own: Statement | undefined,
  against: string,
  cell: string | undefined,
): Settled => {
  const says = own === undefined ? 'nothing in the row names a currency' : saysSo(own);
  const message = `${upper(says)}${against}. ${SAY_WHICH}`;
  return {
    code: null,
    finding: say('asked', 'error', message, 'currency', cell ?? null),
    waits: true,
    ...(own === undefined ? {} : { named: own.named }),
  };
};
const ofTotal = ({ named, cell }: NamedTotal): Statement => ({
  named,
  where: `the total in cell ${cell}`,
  source: 'total',
});
/** The same under words that name no one currency, where they leave each amount in its own. */
const leftOpenBy = (held: Settled, words: string): Settled =>
  EACH_IN_ITS_OWN.test(words) ? leftOpen(held) : held;

/** Settles the currency of every row of a sheet. */
export function settleCurrencies(input: CurrencyInput): CurrenciesSettled {
  const { rows, bookCurrency, report = null, answer = null } = input;
  const columnCodes = namedOn(rows, ({ column }) => [column?.code ?? null]);
  const elsewhere = namedOn(rows, ({ amounts }) =>
    amounts.map(({ typed, heading, shown }) => typed ?? heading?.named ?? shown),
  );
  const sheetSays: Statement[] = statedBy(input);
  const pageSays = statedByPages(input);
  const speaksAgainst = againstPage(input, pageSays);
  // "All amounts in local currency" on the cover holds for a sheet that says nothing itself.
  const open =
    input.open ?? (sheetSays.length > 0 ? null : input.elsewhere?.noCurrency) ?? undefined;
  // A cover speaks of the amounts as a title does, unless it says itself that a sheet can differ.
  const isUnless = input.elsewhere?.currencies[0]?.isUnless === true;
  const titles = [...(input.isOfFirst === true ? [] : sheetSays), ...(isUnless ? [] : pageSays)];
  const { under, all } = currencyOfAll({
    ...(input.list ?? { rows, totals: [] }),
    ...{ bookCurrency, answer, column: input.column, open, rates: input.rates },
    titles: titles.map(({ named, where }) => ({ value: named, from: where })),
    isOfAmounts: input.isOfAmounts === true,
  });
  const reportSays: Statement[] =
    report === null ? [] : [{ named: report.value, where: report.from, source: 'report' }];
  /** What a column overrules, by what both say: how many rows. */
  const overruled = new Map<string, { by: Statement; other: Statement; count: number }>();
  const overrule = (by: Statement, others: readonly Statement[]): void => {
    for (const other of others) {
      if (agree(other.named, by.named)) continue;
      const key = [by.source, by.named, other.where].join('|');
      overruled.set(key, { by, other, count: (overruled.get(key)?.count ?? 0) + 1 });
    }
  };
  const formatted = new Map<string, number>();
  const add = (counts: Map<string, number>, key: string): void => {
    counts.set(key, (counts.get(key) ?? 0) + 1);
  };
  const sources = new Set<Source>();
  const codes = new Set<string>();
  const held: Held[] = [];
  /** What the rows say themselves, by currency: how many rows. */
  const stated = new Map<string, number>();

  const settled = rows.map(({ row, amounts, column, over, name, beside }): Settled => {
    const hold = (why: string, ofAll = false, instead?: string): Settled => {
      held.push({ row, why, ofAll, instead });
      const cell = column?.cell ?? null;
      return { code: null, finding: say('currency_unsure', 'error', why, 'currency', cell) };
    };
    const take = ({ named, source }: Statement, finding: BookFinding | null = null): Settled => {
      sources.add(source);
      const code = bookCurrencyOf(named, bookCurrency);
      codes.add(code);
      if (OF_THE_ROW.has(source)) add(stated, code);
      return { code, finding, from: source };
    };

    const own = amounts.flatMap(({ cell, typed, heading }): Statement[] => {
      if (typed !== null) return [{ named: typed, where: `cell ${cell}`, source: 'typed' }];
      if (heading === null) return [];
      return [{ named: heading.named, where: `the heading in ${heading.cell}`, source: 'heading' }];
    });
    const silent = silentCells(amounts);
    const total = totalOver(silent, under);
    /** Holds a row whose total is their sum in another currency, unless a person said of each what it is. */
    const contradicted = (said: Statement): Settled | null =>
      total === undefined ||
      !total.isSum ||
      total.isPlain ||
      answer === 'each' ||
      agree(total.named, said.named)
        ? null
        : hold(`${saysSo(said)} and ${saysSo(ofTotal(total))}`);
    const shown = amounts.flatMap(({ cell, typed, heading, shown: sign }): Statement[] =>
      sign === null || typed !== null || heading !== null
        ? []
        : [{ named: sign, where: `the format of cell ${cell}`, source: 'shown' }],
    );
    const isBare = ({ typed, heading }: AmountSaid): boolean => typed === null && heading === null;
    const reported = amounts.find((one) => one.reported !== undefined && isBare(one))?.reported;
    if (column !== undefined && reported !== undefined) {
      // The column says what the investment is in, and these amounts are in what the report is in.
      const ofReport = [sheetSays, reportSays, pageSays].find((said) => said.length > 0) ?? [];
      const says = surest([...own, ...ofReport, ...shown]);
      const code = says?.named ?? bookCurrency;
      const isOwn = column.code !== null && agree(column.code, code);
      const beside = amounts.some((one) => one.reported === undefined && isBare(one));
      if (beside && column.code !== null && !isOwn)
        return hold(
          `the amounts in ${reported} are in the currency of the report, and others on the row are in ${column.code}, as cell ${column.cell} says`,
          false,
          'Leave one of the two out.',
        );
      const two = disagreement([...own, ...ofReport]);
      if (two !== null) return hold(`${saysSo(two[0])} and ${saysSo(two[1])}`);
      if (says !== undefined) return take(says);
      if (column.code === null ? columnCodes.every((one) => agree(one, bookCurrency)) : isOwn)
        return take({ named: bookCurrency, where: '', source: 'column' });
      return hold(
        `the amounts in ${reported} are in the currency of the report, not in that of the investment, and nothing says which that is`,
        true,
      );
    }
    const columnSays: Statement[] =
      column === undefined || column.code === null || (input.local && own.length > 0)
        ? []
        : [{ named: column.code, where: `cell ${column.cell}`, source: 'column' }];

    const two = disagreement([...columnSays, ...own]);
    if (two !== null) return hold(`${saysSo(two[0])} and ${saysSo(two[1])}`);
    const overSays: Statement[] =
      over === undefined || over.named === null
        ? []
        : [
            {
              named: over.named,
              where: `the heading over the row in ${over.cell}`,
              source: 'over',
            },
          ];
    const [byColumn] = columnSays;
    if (all?.is === 'known' && silent.length > 0) {
      const where = all.from === BOOK_CURRENCY ? 'your answer for all amounts' : all.from;
      const one: Statement = { named: all.currency, where, source: 'all' };
      const mixed = disagreement([one, ...own]);
      return mixed === null ? take(one) : hold(`${saysSo(mixed[0])} and ${saysSo(mixed[1])}`);
    }
    if (all?.is === 'unsure' && silent.length > 0) return hold(all.why, true);
    if (all?.is === 'asked' && silent.some((cell) => all.waits.has(cell))) {
      const itself = byColumn ?? overSays[0] ?? (total && ofTotal(total));
      return waitFor(itself, all.against, column?.cell);
    }
    if (byColumn !== undefined) {
      const other = contradicted(byColumn);
      if (other !== null) return other;
      overrule(byColumn, [...(answer === 'each' ? [] : sheetSays), ...overSays]);
      if (shown.some(({ named }) => !agree(named, byColumn.named))) add(formatted, byColumn.named);
      return take(byColumn);
    }
    if (own.length < amounts.length) {
      if (column?.unread === true) return { code: null, finding: null };
      // A heading that says the amounts are in some other currency stands above the title.
      const local = amounts.find(
        ({ typed, heading, shown, open }) =>
          open !== undefined && typed === null && heading === null && isPlain(shown),
      );
      if (local?.open !== undefined)
        return leftOpenBy(hold(namesNone(local.open), true), local.open.value);
      if (over?.named === null) {
        const words = { value: over.words, from: `the heading over the row in ${over.cell}` };
        return leftOpenBy(hold(namesNone(words)), over.words);
      }
    } else if (own[0] !== undefined) overrule(surest(own) ?? own[0], overSays);
    // Amounts without a sign of their own are in what the heading over them says, or in what the
    // sheet does, or in what they are shown as.
    const around = [overSays, sheetSays].find((said) => said.length > 0) ?? pageSays;
    const rest = own.length === amounts.length ? [] : around.length > 0 ? around : shown;
    const [title, against] = around;
    if (rest !== overSays && rest === around && title !== undefined) {
      const other = against ?? (rest === pageSays ? speaksAgainst : null);
      if (other !== null) return hold(`${saysSo(title)} and ${saysSo(other)}`, true);
    }
    const mixed = disagreement([...own, ...rest]);
    if (mixed !== null) return hold(`${saysSo(mixed[0])} and ${saysSo(mixed[1])}`);
    if (rest === overSays && input.isOfFirst !== true) {
      const two = disagreement([...overSays, ...sheetSays]);
      if (two !== null) return hold(`${saysSo(two[0])} and ${saysSo(two[1])}`);
    }
    if (title !== undefined && rest === around) {
      const other = shown.find(({ named }) => !agree(named, title.named));
      if (other !== undefined && !isPlain(other.named))
        return hold(`${saysSo(title)} and ${saysSo(other)}`);
      if (other !== undefined) add(formatted, title.named);
    }
    const said = surest([...own, ...rest]);
    // All that say it count as its sources, or which one is named would hang on the order of the columns.
    if (said !== undefined) for (const { source } of own) sources.add(source);
    // Under "in local currency" a dollar sign nobody chose is no answer.
    const isUnsaid = open !== undefined && said?.source === 'shown' && isPlain(said.named);
    if (said !== undefined && !isUnsaid)
      return (
        (amounts.every(({ typed }) => typed !== null) ? null : contradicted(said)) ?? take(said)
      );
    return blank({ column, name, beside }, total, take, hold);
  });

  /** A row that says nothing of its currency, on a sheet that names none for it either. */
  function blank(
    { column, name, beside }: Pick<RowSaid, 'column' | 'name' | 'beside'>,
    total: NamedTotal | undefined,
    take: (said: Statement, finding?: BookFinding) => Settled,
    hold: (why: string, ofAll?: boolean) => Settled,
  ): Settled {
    if (total?.isSum === true) return take(ofTotal(total));
    if (open !== undefined) return leftOpenBy(hold(namesNone(open), true), open.value);
    const others =
      column === undefined ? elsewhere : columnCodes.length > 0 ? columnCodes : elsewhere;
    const [only] = others;
    if (only === undefined) {
      /** One said of the investments, which is taken where it is the book's and asked about where not. */
      const ofThem = (named: string, source: Source, says: string, ofAll = false): Settled =>
        agree(named, bookCurrency)
          ? take({ named, where: '', source })
          : leftOpen(hold(says, ofAll), named);
      if (name !== undefined)
        return ofThem(
          name.code,
          'name',
          `the name in cell ${name.cell} says ${name.code}, and nothing here says what the amounts are in`,
        );
      if (beside !== undefined)
        return ofThem(
          beside.code,
          'beside',
          `cell ${beside.cell} of the sheet "${beside.sheet}" says ${beside.code} for this investment, and nothing here says what its amounts are in`,
        );
      if (input.ofRows !== undefined) {
        const { value, from } = input.ofRows;
        const says = `${from} says ${value}, and nothing here says what the amounts are in`;
        return ofThem(value, 'rows', says, true);
      }
      // One that is not their sum can be of them all converted, or of one row more than is here.
      if (total !== undefined && !agree(total.named, bookCurrency))
        return leftOpen(
          hold(
            `${saysSo(ofTotal(total))}, and it is not the sum of the ${total.isBeside === true ? 'amounts beside it' : 'rows over it'}`,
            true,
          ),
          total.named,
        );
      return {
        ...take({ named: bookCurrency, where: '', source: 'book' }),
        unsaid: { by: 'book' },
      };
    }
    if (others.length > 1 || input.column?.isOfSome === true) {
      const what =
        column === undefined
          ? 'nothing in the row names a currency'
          : `cell ${column.cell} names no currency`;
      return leftOpen(hold(`${what}, and the sheet has ${listed(others)}`));
    }
    // One sign can stand for all of them, on the first row and under the line, as accountants write it.
    if (column === undefined) return take({ named: only, where: '', source: 'others' });
    const taken = take(
      { named: only, where: '', source: 'column' },
      say(
        'currency_blank',
        'warning',
        `Cell ${column.cell} gives no currency. ${only} is taken, as in every other row.`,
        'currency',
        column.cell,
      ),
    );
    return { ...taken, unsaid: { by: 'blank', named: taken.code ?? only } };
  }

  const [code] = codes;
  const isWhole = held.length === 0 && !settled.some(({ waits }) => waits === true);
  const one = codes.size === 1 && isWhole && !sources.has('column') ? code : undefined;
  const question = questionOf(held, stated);
  const next = question === null ? 'Write it in the file, and add the file again.' : SAY_WHICH;
  const instead = new Map(held.map((one) => [one.row, one.instead]));
  const nextFor = new Map(rows.map(({ row }, i) => [i, instead.get(row)]));
  const findings: BookFinding[] = [];
  if (sources.has('book')) {
    const count = settled.filter(({ from }) => from === 'book').length;
    const isPart = sources.has('over') || sources.has('name');
    const stands = count === 1 ? 'stands' : 'stand';
    findings.push(
      say(
        'currency_assumed',
        isPart && codes.size > 1 ? 'warning' : 'note',
        isPart
          ? `${counted(count, 'row')} ${stands} under no currency, so the amounts there are read as ${bookCurrency}, the currency of the book.`
          : `The file names no currency, so its amounts are read as ${bookCurrency}, the currency of the book.`,
        'currency',
      ),
    );
  }
  if (one === undefined) findings.push(...saidOfGroups(rows, settled, under, bookCurrency));
  if (sources.has('others'))
    findings.push(
      say(
        'currency_of_others',
        'warning',
        `Only some of the amounts say what currency they are in, and those say ${listed(elsewhere)}. The others are read as the same.`,
        'currency',
      ),
    );
  for (const { by, other, count } of overruled.values()) {
    const [what, taken] =
      by.source === 'column'
        ? ['the currency column', 'The column is taken.']
        : [by.where, `${by.named} is taken.`];
    findings.push(
      say(
        'currency_overruled',
        'warning',
        `${upper(saysSo(other))}, and ${what} says ${by.named} in ${counted(count, 'row')}. ${taken}`,
        'currency',
      ),
    );
  }
  for (const [named, count] of formatted)
    findings.push(
      say(
        'currency_shown',
        'warning',
        `In ${counted(count, 'row')} the cells show another sign than ${named} beside the amounts. That is how the cells are formatted, and ${named} is taken.`,
        'currency',
      ),
    );
  const ofAll = all?.is === 'known' ? all : null;
  if (ofAll !== null) findings.push(ofAll.finding);
  findings.push(...ownCurrencies(rows, settled));
  return {
    rows: settled.map(({ code: own, finding, unsaid, named }, i) => ({
      code: own,
      finding:
        finding?.code === 'currency_unsure'
          ? { ...finding, message: `${upper(finding.message)}. ${nextFor.get(i) ?? next}` }
          : finding,
      ...(unsaid === undefined ? {} : { unsaid }),
      ...(named === undefined ? {} : { named: bookCurrencyOf(named, bookCurrency) }),
    })),
    fixed:
      one === undefined
        ? null
        : { value: one, from: ofAll?.from ?? fromWhere(input, sources, under) },
    question,
    whetherOne: all?.is === 'asked' ? all.question : null,
    findings,
  };
}

/**
 * The groups of rows that are read in another currency than the book's, as the headings over them
 * or the totals under them say.
 */
function saidOfGroups(
  rows: readonly RowSaid[],
  settled: readonly Settled[],
  under: ReadonlyMap<string, NamedTotal>,
  bookCurrency: string,
): BookFinding[] {
  const counts = new Map<
    string,
    { code: string; what: string; count: number; cells: Set<string> }
  >();
  rows.forEach(({ over, amounts }, i) => {
    const { code = null, from } = settled[i] ?? {};
    const [what, cell] =
      from === 'over'
        ? ['heading', over?.cell]
        : from === 'total'
          ? ['total', totalOver(silentCells(amounts), under)?.cell]
          : [];
    if (what === undefined || cell === undefined || code === null || code === bookCurrency) return;
    const key = `${what} ${code}`;
    const { count = 0, cells = new Set<string>() } = counts.get(key) ?? {};
    counts.set(key, { code, what, count: count + 1, cells: cells.add(cell) });
  });
  return [...counts.values()].map(({ code, what, count, cells }) => {
    const [first = ''] = cells;
    const it = `${what === 'heading' ? 'over' : 'under'} ${count === 1 ? 'it' : 'them'}`;
    const says =
      cells.size === 1
        ? `the ${what} ${it} in ${first} says`
        : `the ${what}s ${it} say, as in ${first}`;
    const read = count === 1 ? 'is read' : 'are read';
    const message = `${counted(count, 'row')} ${read} in ${code}, as ${says}.`;
    return say('currency_over', 'warning', message, 'currency');
  });
}

/** Investments another sheet has in another currency than their amounts are read in here. */
function ownCurrencies(
  rows: readonly RowSaid[],
  settled: CurrenciesSettled['rows'],
): BookFinding[] {
  const counts = new Map<string, { own: string; code: string; sheet: string; count: number }>();
  rows.forEach(({ beside }, i) => {
    const code = settled[i]?.code ?? null;
    if (beside === undefined || code === null || agree(beside.code, code)) return;
    const { code: own, sheet } = beside;
    const key = [own, code, sheet].join('|');
    counts.set(key, { own, code, sheet, count: (counts.get(key)?.count ?? 0) + 1 });
  });
  return [...counts.values()].map(({ own, code, sheet, count }) =>
    say(
      'currency_own',
      'warning',
      `The sheet "${sheet}" says ${own} for ${counted(count, 'row')} whose amounts here are in ${code}. That is taken for the currency of the investment itself, and the amounts stay in ${code}.`,
      'currency',
    ),
  );
}

/** Where the one currency of a sheet is said, the plainest place first. */
function fromWhere(
  { rows, sheet, elsewhere, report, ofRows }: CurrencyInput,
  sources: ReadonlySet<Source>,
  under: ReadonlyMap<string, NamedTotal>,
): string {
  if (sources.has('heading')) {
    const headed = rows.flatMap(({ amounts }) =>
      amounts.flatMap(({ heading }) => heading?.cell ?? []),
    );
    return `the heading in ${headed[0] ?? ''}`;
  }
  if (sources.has('typed')) return 'the signs beside the amounts';
  if (sources.has('sheet')) return sheet?.from ?? '';
  if (sources.has('page')) return elsewhere?.currencies[0]?.from ?? '';
  if (sources.has('over')) {
    const cells = new Set(rows.flatMap(({ over }) => over?.cell ?? []));
    const [first = ''] = cells;
    return cells.size === 1
      ? `the heading over the rows in ${first}`
      : `the headings over the rows, as in ${first}`;
  }
  if (sources.has('total')) {
    const [first] = [...under.values()].sort((a, b) => Number(b.isSum) - Number(a.isSum));
    return `the total in cell ${first?.cell ?? ''}`;
  }
  if (sources.has('report')) return report?.from ?? '';
  const named = sources.has('name') ? rows.find((row) => row.name !== undefined) : undefined;
  if (named !== undefined) return `the name in cell ${named.name?.cell ?? ''}`;
  const beside = sources.has('beside') ? rows.find((row) => row.beside !== undefined) : undefined;
  if (beside !== undefined) return `the sheet "${beside.beside?.sheet ?? ''}"`;
  if (sources.has('rows')) return ofRows?.from ?? '';
  return sources.has('shown') ? 'the signs the amounts are shown with' : BOOK_CURRENCY;
}
