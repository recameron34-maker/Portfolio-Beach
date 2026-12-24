import type { BookFinding } from '@pb/contracts';
import { contentsOf, isNumber } from './contents.js';
import type { Words } from './figures.js';
import { readHeading } from './headings.js';
import { figureSaidIn, keptNowhere } from './kept-nowhere.js';
import type { SheetContext } from './recognize.js';
import { CLIENT, VEHICLE, canTakeAName, oneInvestment, rowsOf } from './rows-of.js';
import { isTotalName } from './rows.js';
import { listed, say } from './say.js';
import type { GridTable, TableColumn } from './table.js';

/*
 * What a table with a column for each date holds that is no figure of an investment (decision
 * 0041, D51): marks of who does what in which week, the headcount of each company, the value of
 * each sector, what each customer bought. The dates say nothing of all that, and a table with no
 * name for its rows took one from the title or the file: "Development Q3 2026" was a company with
 * three values on each day. The columns beside the figures and the words around them do say it.
 */

export interface UnderDates {
  table: GridTable;
  context: SheetContext;
  /** The columns with a date that can be read, and all those without one. */
  dated: readonly TableColumn[];
  beside: readonly TableColumn[];
  /** The words around the table, the likeliest to name its figures first. */
  around: readonly Words[];
}

const quoted = (words: readonly string[]): string => listed(words.map((word) => `"${word}"`));
const WORDS_SHOWN = 3;

/** Whether a text is a day of some year or of none: "30 Nov". */
const isSomeDay = (text: string): boolean => {
  const { period, yearless } = readHeading(text);
  return period !== null || yearless !== null;
};

/** Why a table with words under its dates holds no figure: "x" in the weeks some work takes. */
export function wordsUnderDates({ table, dated }: UnderDates): BookFinding | null {
  const contents = contentsOf(table);
  const all = dated.flatMap(({ index }) => contents.get(index) ?? []);
  // A young list has a figure or two among many cells that say "not held".
  if (table.end - table.header < 3 || all.some(({ numbers }) => numbers > 0)) return null;
  const words = [...new Set(all.flatMap(({ texts }) => [...texts]))]
    .filter((text) => !isSomeDay(text))
    .slice(0, WORDS_SHOWN);
  if (words.length === 0) return null;
  return say(
    'no_records',
    'note',
    `Under its dates stand words such as ${quoted(words)} and not figures, so there is nothing to record from it.`,
  );
}

/** What the first line of words that names a figure says, where no record keeps that figure. */
export function nowhereByDate({ beside, around }: UnderDates): BookFinding | 'several' | null {
  // Over the names themselves the word says what the rows are: the customers, and not how many.
  const heads = new Set(beside.map(({ heading }) => heading.core));
  for (const { text, from } of around) {
    const said = figureSaidIn(text);
    if (said === null || (said.is === 'known' && said.isLoose)) continue;
    if (said.is === 'known') return null;
    if (said.is === 'several') return 'several';
    if (heads.has(said.word) || heads.has(readHeading(said.word).core)) continue;
    return say(
      'ratios_by_date',
      'note',
      `It gives a figure for each date that is not recorded: ${said.what}, as ${from} says.`,
    );
  }
  return null;
}

/** How many rows of a table have a figure under a date, without its totals. */
function rowsOfFigures({ table, dated, beside }: UnderDates): number {
  let rows = 0;
  for (let row = table.header + 1; row < table.end; row += 1) {
    const cells = table.grid.rows[row] ?? [];
    if (beside.some(({ index }) => isTotalName(cells[index]?.text ?? ''))) continue;
    if (dated.some(({ index }) => isNumber(cells[index]))) rows += 1;
  }
  return rows;
}

const NOTHING = 'so there is nothing to record from it.';

/** Why the rows of a table are no investments where their names are those of figures: "ARR", "Customers". */
function figuresInRows({ table, beside }: UnderDates): BookFinding | null {
  const contents = contentsOf(table);
  for (const { index } of beside) {
    const { filled = 0, numbers = 0, texts = new Set<string>() } = contents.get(index) ?? {};
    const names = [...texts].filter((text) => !isTotalName(text));
    if (names.length === 0 || numbers * 2 > filled) continue;
    const nowhere = names.filter((name) =>
      // A company can have such a word in its name, and most of several do not.
      names.length === 1
        ? keptNowhere(readHeading(name)) !== null
        : figureSaidIn(name)?.is === 'nowhere',
    );
    const known = names.filter((name) => figureSaidIn(name)?.is === 'known');
    if (nowhere.length === 0 || (nowhere.length + known.length) * 2 <= names.length) continue;
    return say(
      'ratios_by_date',
      'note',
      `Its rows are figures that are not recorded, such as ${quoted(nowhere.slice(0, WORDS_SHOWN))}, ${NOTHING}`,
    );
  }
  return null;
}

/**
 * Why the rows of a table are no investments, by what tells them apart, or that they are cash
 * flows added up by period; null when they can be investments.
 */
export function rowsByDate(under: UnderDates): BookFinding | 'cash flows' | null {
  const { table, beside, context } = under;
  const rows = rowsOf(table, beside, context);
  // "Hotels" under "Sector" is one, and among other figures it is how many a company runs.
  const figures = rows === null || rows.is === 'unknown' ? figuresInRows(under) : null;
  if (figures !== null) return figures;
  if (rows === null) return null;
  if (rows.is === 'flows') return 'cash flows';
  if (rows.is === 'currencies') return NO_INVESTMENT_BY_CURRENCY;
  if (rows.is === 'unknown') {
    // Several rows cannot each give the figure of the one company a title names.
    if (rowsOfFigures(under) < 2 || !canTakeAName(table, context.fileName)) return null;
    const { letter, heading, cell } = rows.column;
    return say(
      'rows_not_named',
      'warning',
      `Nothing says that what column ${letter}, "${heading.text}", names are investments, so nothing on this sheet is read. If they are, say what the rows are and choose "Company" for that column.`,
      null,
      cell,
    );
  }
  if (rows.first === CLIENT)
    return say(
      'added_up',
      'warning',
      'Its rows are clients. The portal records what a client committed to a vehicle, from a list with a row for each, and no other figure of a client, so nothing on it is read.',
    );
  const one = oneInvestment(table, context.fileName);
  if (rows.first !== VEHICLE)
    return one === null || one.isTab
      ? addedUp(rows.by)
      : say(
          'added_up',
          'note',
          `It splits the figures by ${rows.by}, and the record keeps them for ${one.value} as a whole, ${NOTHING}`,
        );
  // Under the name of one company, a row for each vehicle is what each of them holds of it.
  return one === null ? ofEach(rows.by) : null;
}

/** What is said of a table that has the figures of each of our vehicles and names nothing they hold. */
export const ofEach = (by: string): BookFinding =>
  say(
    'added_up',
    'warning',
    `It gives the figures of each ${by} as a whole, and the record has them for each investment, so nothing on it is read. If they are of one company or one fund, say what the rows are to have them read.`,
  );

/** What is said of a table that has a rate or a sum for each currency. */
export const NO_INVESTMENT_BY_CURRENCY: BookFinding = say(
  'added_up',
  'note',
  `It has a row for each currency and none for an investment, ${NOTHING}`,
);

/** What is said of a table that has sums and no line for an investment. */
export const addedUp = (by: string): BookFinding =>
  say(
    'added_up',
    'note',
    `It adds the figures up by ${by}, without a line for each investment, so there is nothing to record from it.`,
  );

/** Why nothing is known of the figures under bare dates, with what the sheet does say of them. */
export function noneNamed(around: readonly Words[]): string {
  const dated = 'Each of its columns is a date, and';
  const title = around.find(({ loose }) => !loose);
  if (title === undefined)
    return `${dated} no heading, no title and no name says which figure stands under them.`;
  const { text, from } = title;
  return figureSaidIn(text)?.is === 'several'
    ? `${dated} ${from}, "${text}", names more than one figure.`
    : `${dated} ${from}, "${text}", names no figure this portal knows.`;
}
