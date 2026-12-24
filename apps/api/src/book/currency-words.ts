import { BOOK_PARTIES } from '@pb/contracts';
import type { BookSheet } from '@pb/contracts';
import { joinList } from '../common/format.js';
import type { PlannedRow } from './model.js';

/*
 * What is said of a whole sheet whose file names no currency (docs/08 section 19, rule 19.1;
 * decision 0041, D26). The reader says what it took for one: that of the book. Once the rows are
 * linked each is in the currency of what it is about, and the sheet says that instead. It is worked
 * out for whoever opens the file, from the rows they may read, and never kept with it.
 */

/** A row as it is compared, or as it is kept (staged.ts). */
type SettledRow = Pick<PlannedRow, 'sheet' | 'unsaid' | 'values' | 'findings'>;

/**
 * As the readers write it: `BOOK_CURRENCY` of @pb/validation, the same of a sheet beside one that
 * names a currency (currency-elsewhere.ts there), and of a paper in @pb/statements.
 */
const OF_THE_BOOK = /^the currency of the book, (because the (file|sheet|paper) names none)$/;
/** The end of the sentence that says it, behind which another can say what the other sheets name. */
const IN_THAT_OF_THE_BOOK = /[A-Z]{3}, the currency of the book\.(?=$| )/;

const says = ({ findings }: SettledRow, code: string): boolean =>
  findings.some((finding) => finding.code === code);

export const withCurrenciesTaken = (
  sheets: readonly BookSheet[],
  rows: readonly SettledRow[],
): BookSheet[] =>
  sheets.map((sheet) => {
    const own = rows.filter((row) => row.sheet === sheet.name && row.unsaid !== null);
    return own.length === 0 ? sheet : answered(inTheirOwn(sheet, own), rows);
  });

/** The fields that say what a row is about. */
const NAMES_IT: ReadonlySet<string> = new Set([...BOOK_PARTIES, 'investmentNumber']);

/** Whether that is known. A row that only waits for a day, say, is in the currency of what it is about. */
const isLinked = ({ findings }: SettledRow): boolean =>
  !findings.some(
    ({ severity, field }) => severity === 'error' && (field === null || NAMES_IT.has(field)),
  );

/** The sheet, where rows that nothing names a currency for are in another one than the book. */
function inTheirOwn(sheet: BookSheet, own: readonly SettledRow[]): BookSheet {
  const taken = own.filter(
    (row) =>
      (row.unsaid?.by === 'book' || row.unsaid?.by === 'total') &&
      (isLinked(row) || says(row, 'currency_taken')),
  );
  if (!taken.some((row) => says(row, 'currency_taken'))) return sheet;
  const currencies = [...new Set(taken.flatMap(({ values }) => values.currency ?? []))].sort();
  const [one = '', ...others] = currencies;
  const isOne = others.length === 0;
  const words = isOne
    ? `${one}, the currency of what they are about.`
    : `${joinList(currencies)}, each in the currency of what it is about.`;
  return {
    ...sheet,
    fixed: sheet.fixed.map((fact) => {
      const [, why, what] = fact.field === 'currency' ? (OF_THE_BOOK.exec(fact.from) ?? []) : [];
      if (why === undefined) return fact;
      const about = what === 'paper' ? 'it is' : isOne ? 'its rows are' : 'each row is';
      // Left empty where the rows differ: one can still be given for all of them.
      return { ...fact, value: isOne ? one : '', from: `what ${about} about, ${why}` };
    }),
    findings: sheet.findings.map((finding) =>
      finding.field === 'currency' && IN_THAT_OF_THE_BOOK.test(finding.message)
        ? {
            ...finding,
            severity: 'warning',
            message: finding.message.replace(IN_THAT_OF_THE_BOOK, words),
          }
        : finding,
    ),
  };
}

/** The sheet without its question for a currency, once the record has answered it for every row. */
function answered(sheet: BookSheet, rows: readonly SettledRow[]): BookSheet {
  const own = rows.filter((row) => row.sheet === sheet.name);
  const isAnswered =
    own.some(({ unsaid }) => unsaid?.by === 'asked') &&
    !own.some((row) => says(row, 'currency_unsure'));
  return isAnswered
    ? { ...sheet, needs: sheet.needs.filter(({ field }) => field !== 'currency') }
    : sheet;
}
