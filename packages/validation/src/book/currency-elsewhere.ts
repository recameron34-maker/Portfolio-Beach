import type { BookSheet } from '@pb/contracts';
import { bookCurrencyOf } from './currencies.js';
import type { BookReadRow } from './reading.js';
import { BOOK_CURRENCY } from './one-currency.js';
import { listed, say } from './say.js';
import { factsAround, trustOf } from './sheet-facts.js';
import type { GridTable } from './table.js';

/*
 * A sheet that names no currency is read in the one of the book, and is told so. "The file names no
 * currency" is only true where no other sheet names one either (decision 0041, D51): beside a sheet
 * in euros the words say which sheet that is, and beside one that is in another currency than the
 * book they are a warning, because the two are often in the same. A sheet that is not read can name
 * it as well: "Capital accounts by client (USD)".
 */

/** Where the one currency of such a sheet is from, once another sheet names one. */
const THE_SHEET_NAMES_NONE = 'the currency of the book, because the sheet names none';
const ASSUMED = 'currency_assumed';
const OF_THE_FILE = 'The file names no currency';

/** The currencies each sheet names itself, by its name. */
function namedBy(
  sheets: readonly BookSheet[],
  rows: readonly BookReadRow[],
): Map<string, string[]> {
  const named = new Map<string, Set<string>>();
  // Where some rows stand under no currency, which of them do is said on that sheet. And where a
  // person said that all are in one, it is the one of the book because the sheet names none.
  const isOpen = new Set(
    sheets.flatMap(({ name, findings, fixed }) =>
      findings.some(({ code }) => code === ASSUMED) ||
      fixed.some(({ from }) => from === BOOK_CURRENCY)
        ? [name]
        : [],
    ),
  );
  for (const { sheet, values } of rows) {
    const code = values.currency ?? null;
    if (typeof code !== 'string' || isOpen.has(sheet)) continue;
    named.set(sheet, (named.get(sheet) ?? new Set()).add(code));
  }
  return new Map([...named].map(([sheet, codes]) => [sheet, [...codes].sort()]));
}

/** The currencies that the lines over a table name, and its headings. */
export function saidOver(table: GridTable, fileName: string, bookCurrency: string): string[] {
  const over = factsAround(table, 'holding', fileName).currencies.filter(
    (fact) => trustOf(fact) === 0,
  );
  const named = [
    ...over.map(({ value }) => value),
    ...table.columns.flatMap(({ heading }) => heading.currency ?? []),
  ];
  return [...new Set(named.map((one) => bookCurrencyOf(one, bookCurrency)))].sort();
}

/** What the other sheets name, in a sentence. */
function saidBy(named: ReadonlyMap<string, readonly string[]>): string {
  const byCodes = new Map<string, string[]>();
  for (const [sheet, codes] of named) {
    const key = listed(codes);
    byCodes.set(key, [...(byCodes.get(key) ?? []), sheet]);
  }
  const [[codes, sheets] = ['', []], ...others] = byCodes;
  if (others.length > 0)
    return `Other sheets name ${listed([...new Set([...named.values()].flat())].sort())}.`;
  if (sheets.length > 2) return `The other sheets say ${codes}.`;
  const [one, two] = sheets.map((sheet) => `"${sheet}"`);
  return two === undefined
    ? `The sheet ${one ?? ''} says ${codes}.`
    : `The sheets ${one ?? ''} and ${two} say ${codes}.`;
}

/** The sheets of a file, with words about their currency that are true of the whole of it. */
export function withOtherCurrencies(
  sheets: BookSheet[],
  rows: readonly BookReadRow[],
  bookCurrency: string,
  /** What the sheets that are not read name, by the name of each. */
  unread: ReadonlyMap<string, readonly string[]>,
): BookSheet[] {
  const named = new Map([...namedBy(sheets, rows), ...unread]);
  if (named.size === 0) return sheets;
  const others = new Set([...named.values()].flat());
  const severity = others.has(bookCurrency) ? 'note' : 'warning';
  const message = `Nothing on this sheet names a currency, so its amounts are read as ${bookCurrency}, the currency of the book. ${saidBy(named)}`;
  return sheets.map((sheet) => ({
    ...sheet,
    fixed: sheet.fixed.map((fact) =>
      fact.from === BOOK_CURRENCY ? { ...fact, from: THE_SHEET_NAMES_NONE } : fact,
    ),
    findings: sheet.findings.map((finding) =>
      finding.code === ASSUMED && finding.message.startsWith(OF_THE_FILE)
        ? say(ASSUMED, severity, message, finding.field)
        : finding,
    ),
  }));
}
