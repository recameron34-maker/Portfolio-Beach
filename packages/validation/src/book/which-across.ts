import type { BookFinding } from '@pb/contracts';
import { contentsOf } from './contents.js';
import { isOverParties, knownHeading, readHeading } from './headings.js';
import { resultsOfPart } from './monthly-results.js';
import { accountOfWhole } from './no-account.js';
import type { Recognition } from './recognize.js';
import { isTotalName } from './rows.js';
import { listed, say } from './say.js';
import type { GridTable, TableColumn } from './table.js';
import { whichFigures } from './which-figures.js';
import type { Which } from './which-figures.js';
import { notRead } from './wide.js';

/*
 * Cases, classes and periods across the top of a table (decision 0041, D51), where none of them is
 * on record: "Downside | Base | Upside", "Common | Series A Preferred", "QTD | YTD | Since
 * inception". They were taken for investments, and a person was told to turn the table, which made
 * a company of each. The words say what stands there, and where such figures go. The partners of a
 * fund stand side by side the same way: "Limited partners | General partner | Total", and so does
 * one figure from two sides: "Our books | Administrator".
 */

/** So many of the words are said; the rest are counted. */
const WORDS_SAID = 3;
/** What a table is compared by that has such words over its columns, for the reason it is left out. */
function sideBySide(over: readonly { letter: string; words: string }[]): BookFinding | null {
  const all = new Set(over.map(({ words }) => whichFigures(words)));
  if (over.length === 0 || all.has(null)) return null;
  const more = over.length - WORDS_SAID;
  const said = over
    .slice(0, more > 1 ? WORDS_SAID : over.length)
    .map(({ letter, words }) => `${letter} "${words}"`);
  const which = listed(more > 1 ? [...said, `${String(more)} more`] : said);
  const only = (...some: readonly Which[]): boolean =>
    [...all].every((one) => one !== null && some.includes(one));
  if (only('class'))
    return say(
      'on_its_side',
      'warning',
      `It has a column for each class (${which}), and nothing on it is read. The portal keeps the type, the shares, the price and the cost of each class: add those on a list with a row for each, under "Company", "Class" and the figures.`,
    );
  if (all.has('period') && only('period', 'now'))
    return say(
      'flows_by_period',
      'warning',
      `It adds figures up by period (${which}), and is not read: what was paid is recorded on its day. Add it as a list with a date on each line.`,
    );
  if (only('case') && over.every(({ words }) => readHeading(words).period !== null))
    return say(
      'planned',
      'warning',
      `Its columns are of times that are planned (${which}). What is planned or expected is not on record, so nothing on it is read. If they are the years of a base case, say what its rows are and they are read.`,
    );
  if (only('case'))
    return say(
      'on_its_side',
      'warning',
      `It has a column for each case (${which}) and none for an investment, so nothing on it is read. The portal keeps the base case of an investment: add it on a list with a row for each, under "Company", "Case date" and the figures.`,
    );
  if (only('source'))
    return say(
      'on_its_side',
      'warning',
      `It gives one figure from ${over.length === 2 ? 'two' : 'several'} sources (${which}), and nothing says which of them to keep, so nothing on it is read. Leave only the column to keep, under a heading that says what it is, such as "NAV", and load the file again.`,
    );
  return say(
    'on_its_side',
    'warning',
    `It sets figures of one investment side by side (${which}), and nothing says which day each column is of, so nothing on it is read. Write the day over each column, such as "30 Sep 2026", and load the file again.`,
  );
}

/**
 * What is said of a table with such words over its columns, that nothing could read, or null when
 * it is another one. Its rows are figures, and one of them at least is known by its name: where
 * the rows are companies, "Actual" and "Budget" stand over the figures of each. It is said to a
 * person who chose what the rows are as well: as rows, "Cost" and "Fair value" would be names.
 */
export function whichAcross(table: GridTable): Recognition | null {
  const contents = contentsOf(table);
  const filled = table.columns.filter(({ index }) => (contents.get(index)?.filled ?? 0) > 0);
  const [label, ...others] = filled;
  if (label === undefined) return null;
  const amounts = others.filter(({ index }) => (contents.get(index)?.numbers ?? 0) > 0);
  if (amounts.length < 2) return null;
  // A ledger has a day or a fund on each line, and "Actual | Forecast" over what was paid.
  const isOfALine = ({ index, heading }: TableColumn): boolean =>
    (contents.get(index)?.dates ?? 0) > 0 || isOverParties(heading);
  if (others.some((column) => !amounts.includes(column) && isOfALine(column))) return null;
  const { texts } = contents.get(label.index) ?? { texts: new Set<string>() };
  const left = resultsOfPart(amounts, texts) ?? accountOfWhole(table);
  if (left !== null) return notRead(table, null, left);
  if (![...texts].some((text) => knownHeading(readHeading(text)) !== null)) return null;
  // The words of the first row of headings: "Common | Preferred" can have the types of each under it.
  const over = amounts.map(({ index, letter }) => {
    const rows = table.grid.rows.slice(table.headerTop, table.header + 1);
    const cell = rows.map((row) => row[index]).find((one) => (one?.text ?? '').trim() !== '');
    return { letter, words: cell?.text.trim() ?? '' };
  });
  const finding = sideBySide(over.filter(({ words }) => !isTotalName(words)));
  return finding === null ? null : notRead(table, null, finding);
}
