import type { BookSheet } from '@pb/contracts';
import type { BookReadRow } from './reading.js';
import { BOOK_CURRENCY } from './row-currency.js';
import { listed, say } from './say.js';

/*
 * A sheet that names no currency is read in the one of the book, and is told so. "The file names no
 * currency" is only true where no other sheet names one either (decision 0041, D51): beside a sheet
 * in euros the words say which sheet that is, and beside one that is in another currency than the
 * book they are a warning, because the two are often in the same.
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
  // Where some rows stand under no currency, which of them do is said on that sheet.
  const isOpen = new Set(
    sheets.flatMap(({ name, findings }) =>
      findings.some(({ code }) => code === ASSUMED) ? [name] : [],
    ),
  );
  for (const { sheet, values } of rows) {
    const code = values.currency ?? null;
    if (typeof code !== 'string' || isOpen.has(sheet)) continue;
    named.set(sheet, (named.get(sheet) ?? new Set()).add(code));
  }
  return new Map([...named].map(([sheet, codes]) => [sheet, [...codes].sort()]));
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
): BookSheet[] {
  const named = namedBy(sheets, rows);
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
