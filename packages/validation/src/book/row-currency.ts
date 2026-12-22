import type { BookFinding } from '@pb/contracts';
import { bookCurrencyOf, isDollar } from './currencies.js';
import { counted, listed, say } from './say.js';
import type { Fact } from './sheet-facts.js';

/*
 * What currency the amounts of a row are in (decision 0041, D7). An amount can carry its own: a
 * sign in its cell, the words of its heading, the sign its format shows. The row can have a
 * currency column, and the sheet a title that names one. A column wins over a title; two that
 * cannot both be true hold the row until a person says which, because an amount in the wrong
 * currency is a wrong amount. Every currency is as `currencyNamed` gives it, so "$" is any dollar.
 */

/** One amount of a row, with what it says of its own currency. */
export interface AmountSaid {
  cell: string;
  /** The sign typed beside it. */
  typed: string | null;
  /** The currency its heading names, and where that stands. */
  heading: { named: string; cell: string } | null;
  /** The sign its number format shows. */
  shown: string | null;
}

export interface RowSaid {
  row: number;
  amounts: readonly AmountSaid[];
  /** What the row's currency column holds: a code, or null when it is blank. Left out without a column. */
  column?: { code: string | null; cell: string } | undefined;
  /** What another sheet says the investment is in, which its amounts here need not be. */
  beside?: { code: string; sheet: string; cell: string } | undefined;
}

export interface CurrencyInput {
  rows: readonly RowSaid[];
  bookCurrency: string;
  /** The currency a title, a note or a name states. */
  sheet: Fact | null;
  /** The column gives the currency a fund reports in, which the amounts need not be in. */
  local: boolean;
}

export interface CurrenciesSettled {
  /** For each row, its code, or null and why it is held. */
  rows: { code: string | null; finding: BookFinding | null }[];
  /** The one currency of the sheet, when no column gives it. */
  fixed: Fact | null;
  /** Why the currency must be asked, once for the sheet. */
  question: string | null;
  findings: BookFinding[];
}

/** Where an amount's currency is said. */
type Source = 'typed' | 'heading' | 'shown' | 'column' | 'sheet' | 'others' | 'beside' | 'book';
interface Statement {
  named: string;
  /** "cell E5", for the middle of a sentence. */
  where: string;
  source: Source;
}

export const BOOK_CURRENCY = 'the currency of the book, because the file names none';

const agree = (a: string, b: string): boolean =>
  a === b || (a === '$' && isDollar(b)) || (b === '$' && isDollar(a));
const upper = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
const says = ({ named, where }: Statement): string => `${where} says ${named}`;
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

/** Settles the currency of every row of a sheet. */
export function settleCurrencies(input: CurrencyInput): CurrenciesSettled {
  const { rows, bookCurrency, sheet } = input;
  const columnCodes = namedOn(rows, ({ column }) => [column?.code ?? null]);
  const elsewhere = namedOn(rows, ({ amounts }) =>
    amounts.map(({ typed, heading, shown }) => typed ?? heading?.named ?? shown),
  );
  const sheetSays: Statement[] =
    sheet === null ? [] : [{ named: sheet.value, where: sheet.from, source: 'sheet' }];
  /** What a column overrules, by what it says: how many rows. */
  const overruled = new Map<string, number>();
  const formatted = new Map<string, number>();
  const add = (counts: Map<string, number>, key: string): void => {
    counts.set(key, (counts.get(key) ?? 0) + 1);
  };
  const sources = new Set<Source>();
  const codes = new Set<string>();
  const held: { row: number; why: string }[] = [];

  const settled = rows.map(({ row, amounts, column, beside }) => {
    const hold = (why: string): CurrenciesSettled['rows'][number] => {
      held.push({ row, why });
      const finding = say(
        'currency_unsure',
        'error',
        `${upper(why)}. Say which it is.`,
        'currency',
        column?.cell ?? null,
      );
      return { code: null, finding };
    };
    const take = (
      { named, source }: Statement,
      finding: BookFinding | null = null,
    ): CurrenciesSettled['rows'][number] => {
      sources.add(source);
      const code = bookCurrencyOf(named, bookCurrency);
      codes.add(code);
      return { code, finding };
    };

    const own = amounts.flatMap(({ cell, typed, heading }): Statement[] => {
      if (typed !== null) return [{ named: typed, where: `cell ${cell}`, source: 'typed' }];
      if (heading === null) return [];
      return [{ named: heading.named, where: `the heading in ${heading.cell}`, source: 'heading' }];
    });
    const shown = amounts.flatMap(({ cell, typed, heading, shown: sign }): Statement[] =>
      sign === null || typed !== null || heading !== null
        ? []
        : [{ named: sign, where: `the format of cell ${cell}`, source: 'shown' }],
    );
    const columnSays: Statement[] =
      column === undefined || column.code === null || (input.local && own.length > 0)
        ? []
        : [{ named: column.code, where: `cell ${column.cell}`, source: 'column' }];

    const stated = disagreement([...columnSays, ...own]);
    if (stated !== null) return hold(`${says(stated[0])} and ${says(stated[1])}`);
    const [byColumn] = columnSays;
    if (byColumn !== undefined) {
      if (sheetSays.some(({ named }) => !agree(named, byColumn.named)))
        add(overruled, byColumn.named);
      if (shown.some(({ named }) => !agree(named, byColumn.named))) add(formatted, byColumn.named);
      return take(byColumn);
    }
    // Amounts without a sign of their own are in what the sheet says, or in what they are shown as.
    const rest = own.length === amounts.length ? [] : sheetSays.length > 0 ? sheetSays : shown;
    const mixed = disagreement([...own, ...rest]);
    if (mixed !== null) return hold(`${says(mixed[0])} and ${says(mixed[1])}`);
    const [title] = sheetSays;
    if (title !== undefined && rest === sheetSays) {
      const other = shown.find(({ named }) => !agree(named, title.named));
      // A dollar sign is what a cell shows until someone changes it; any other sign was chosen.
      if (other !== undefined && other.named !== '$')
        return hold(`${says(title)} and ${says(other)}`);
      if (other !== undefined) add(formatted, title.named);
    }
    const said = surest([...own, ...rest]);
    // All that say it count as its sources, or which one is named would hang on the order of the columns.
    if (said !== undefined) for (const { source } of own) sources.add(source);
    if (said !== undefined) return take(said);
    return blank({ column, beside }, take, hold);
  });

  /** A row that says nothing of its currency, on a sheet that says nothing of it either. */
  function blank(
    { column, beside }: Pick<RowSaid, 'column' | 'beside'>,
    take: (said: Statement, finding?: BookFinding) => CurrenciesSettled['rows'][number],
    hold: (why: string) => CurrenciesSettled['rows'][number],
  ): CurrenciesSettled['rows'][number] {
    const others =
      column === undefined ? elsewhere : columnCodes.length > 0 ? columnCodes : elsewhere;
    const [only] = others;
    if (only === undefined) {
      if (beside === undefined) return take({ named: bookCurrency, where: '', source: 'book' });
      const { code, sheet: other, cell } = beside;
      if (agree(code, bookCurrency)) return take({ named: code, where: '', source: 'beside' });
      return hold(
        `cell ${cell} of the sheet "${other}" says ${code} for this investment, and nothing here says what its amounts are in`,
      );
    }
    if (others.length > 1) {
      const what =
        column === undefined
          ? 'nothing in the row names a currency'
          : `cell ${column.cell} names no currency`;
      return hold(`${what}, and the sheet has ${listed(others)}`);
    }
    if (column === undefined) return take({ named: only, where: '', source: 'others' });
    return take(
      { named: only, where: '', source: 'column' },
      say(
        'currency_blank',
        'warning',
        `Cell ${column.cell} gives no currency. ${only} is taken, as in every other row.`,
        'currency',
        column.cell,
      ),
    );
  }

  const [code] = codes;
  const one = codes.size === 1 && held.length === 0 && !sources.has('column') ? code : undefined;
  const [first] = held;
  const findings: BookFinding[] = [];
  if (sources.has('book'))
    findings.push(
      say(
        'currency_assumed',
        'note',
        `The file names no currency, so its amounts are read as ${bookCurrency}, the currency of the book.`,
        'currency',
      ),
    );
  if (sources.has('others'))
    findings.push(
      say(
        'currency_of_others',
        'warning',
        `Only some of the amounts say what currency they are in, and those say ${listed(elsewhere)}. The others are read as the same.`,
        'currency',
      ),
    );
  for (const [named, count] of overruled)
    findings.push(
      say(
        'currency_overruled',
        'warning',
        `${upper(sheet?.from ?? '')} says ${sheet?.value ?? ''}, and the currency column says ${named} in ${counted(count, 'row')}. The column is taken.`,
        'currency',
      ),
    );
  for (const [named, count] of formatted)
    findings.push(
      say(
        'currency_shown',
        'warning',
        `In ${counted(count, 'row')} the cells show another sign than ${named} beside the amounts. That is how the cells are formatted, and ${named} is taken.`,
        'currency',
      ),
    );
  findings.push(...ownCurrencies(rows, settled));
  return {
    rows: settled,
    fixed: one === undefined ? null : { value: one, from: fromWhere(input, sources) },
    question:
      first === undefined
        ? null
        : `In row ${first.row} ${first.why}.${held.length === 1 ? '' : ` The same is so in ${counted(held.length - 1, 'more row')}.`}`,
    findings,
  };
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
function fromWhere({ rows, sheet }: CurrencyInput, sources: ReadonlySet<Source>): string {
  if (sources.has('heading')) {
    const headed = rows.flatMap(({ amounts }) =>
      amounts.flatMap(({ heading }) => heading?.cell ?? []),
    );
    return `the heading in ${headed[0] ?? ''}`;
  }
  if (sources.has('typed')) return 'the signs beside the amounts';
  if (sources.has('sheet')) return sheet?.from ?? '';
  const beside = sources.has('beside') ? rows.find((row) => row.beside !== undefined) : undefined;
  if (beside !== undefined) return `the sheet "${beside.beside?.sheet ?? ''}"`;
  return sources.has('shown') ? 'the signs the amounts are shown with' : BOOK_CURRENCY;
}
