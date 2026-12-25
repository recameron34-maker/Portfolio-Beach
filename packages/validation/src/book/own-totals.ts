import type { BookFinding, BookKind } from '@pb/contracts';
import { contentsOf, isCompanyLike, isFundLike, isOurs, mostAre } from './contents.js';
import { isHowMany } from './cuts.js';
import { ofVehicle } from './facts-page.js';
import { COUNTS_THEM } from './heading-words.js';
import { isOfInvestors } from './kept-nowhere.js';
import { isInitialsOf, wordsOfName } from './names.js';
import type { FileNames } from './names.js';
import type { ColumnUse, Recognition } from './recognize.js';
import { isTotalName } from './rows.js';
import { say } from './say.js';
import { IDENTITY } from './sections.js';
import { factsAround, saysCapitalAccount, titlesOf, trustOf } from './sheet-facts.js';
import type { Fact } from './sheet-facts.js';
import { cellAt, filledIn, rowsUnder, titlesOver } from './table.js';
import type { GridTable } from './table.js';
import { levelIn, areOfAll } from './together.js';
import { ofEach } from './under-dates.js';

/*
 * Figures of one of our vehicles, or of all we hold together (decision 0041, D51). The performance
 * page of a vehicle and the front page of a quarterly book give paid in, distributed and NAV by
 * date, as an account with a fund does, and name no fund because there is none. So before the fund
 * is asked for, the sheet is looked at for what says whose total this is.
 */

/** The records that a table of figures by date without a name can be taken for. */
const OF_ONE: ReadonlySet<BookKind> = new Set<BookKind>([
  'statement',
  'mark',
  'holding',
  'commitment',
  'quarter',
]);
/** Words that say the figures are of an account, whose fund is then only missing. */
const OF_AN_ACCOUNT = /\b(?:account statements?|statements? of (?:our )?accounts?)\b/i;
/** Words that say they are of everything together. */
const OF_ALL =
  /\bportfolio\b(?! compan)|\bprogram(?:me)?\b|\b(?:all|combined|consolidated|aggregated?) (?:of )?(?:our )?(?:vehicles|funds|investments|companies|holdings|positions|deals)\b/i;
/** What the notes to the accounts of a vehicle call its investments, which is the name of none. */
const IN_A_NOTE = /^level (?:[123]|i{1,3}|one|two|three)\b/i;
/** A row that says how many are held: "Companies held", "Active investments". */
const HOW_MANY_HELD =
  /^(?:(?:portfolio|active|current|open|unrealized|remaining) )*(?:companies|investments|positions|holdings|funds|deals)(?: (?:held|owned|active|remaining|(?:in|of) (?:the |this )?(?:portfolio|sample|book|total|average|aggregate)))?$/i;
/** The labels over a table that say whose its figures are. */
const WHOSE: ReadonlySet<string> = new Set([
  'vehicle',
  'fund',
  'company',
  'sponsor',
  'investmentNumber',
]);
const ON_THE_TAB = 'the name of the sheet';
/** The code of what is said of such figures. */
export const OF_OUR_OWN = 'of_our_own';
const NAMED = 'If they are of one company or one fund, say what the rows are to have them read.';

interface Label {
  text: string;
  cell: string;
  /** What stands beside it or under it. */
  isCount: boolean;
}

/** What a table calls its figures: its headings and the text its rows begin with. */
function labelsOf(table: GridTable): Label[] {
  const { grid, header } = table;
  const contents = contentsOf(table);
  const headings = table.columns.map(({ heading, index }): Label => ({
    text: heading.text,
    cell: cellAt(table, header, index),
    isCount: isHowMany(heading, contents.get(index)),
  }));
  const rows = rowsUnder(table).flatMap((row): Label[] => {
    const [first, ...others] = filledIn(grid, row);
    if (first?.cell.kind !== 'text') return [];
    const texts = others.map(({ cell }) => cell.text.trim());
    const isWhole = texts.length > 0 && texts.every((text) => /^\d{1,4}$/.test(text));
    const text = first.cell.text.trim();
    const isCount =
      isWhole &&
      texts.some((one) => Number(one) !== 1) &&
      (COUNTS_THEM.test(text) || HOW_MANY_HELD.test(text));
    return [{ text, cell: first.at, isCount }];
  });
  return [...headings, ...rows];
}

/** Whether a line over some rows names what those are of. */
function hasNamesOver(table: GridTable): boolean {
  return rowsUnder(table).some((row) => {
    const [first, ...others] = filledIn(table.grid, row);
    return first?.cell.kind === 'text' && others.length === 0 && !isTotalName(first.cell.text);
  });
}

/** Whether a column that is not read could hold the names: the ones under "$m". */
function hasNamesLeft(table: GridTable, columns: readonly ColumnUse[]): boolean {
  const contents = contentsOf(table);
  return columns.some(({ column, field, strength, unknown }) => {
    const { numbers = 0, dates = 0, texts = [] } = contents.get(column.index) ?? {};
    const isOpen = unknown === true || (field === 'note' && strength === 'weak');
    const names = [...texts].filter((text) => !isTotalName(text));
    return isOpen && numbers + dates === 0 && names.length > 1;
  });
}

/** Whether every word of a name stands in some text. */
function hasWords(text: string, name: string): boolean {
  const words = new Set(wordsOfName(text));
  return wordsOfName(name).every((word) => words.has(word));
}

const together = (what: string, says: string, whose: string, cell: string | null): BookFinding =>
  say(
    OF_OUR_OWN,
    'warning',
    `It gives the figures of ${what}, as ${says} says, and the record has them for each${whose}, so nothing on it is read. ${NAMED}`,
    null,
    cell,
  );

/** Why the results of companies are of none of them: a title, the tab or a row that counts them says so. */
function ofAllCompanies(table: GridTable, labels: readonly Label[]): BookFinding | null {
  const what = 'several companies together';
  const count = labels.find(({ text, isCount }) => isCount && HOW_MANY_HELD.test(text));
  const title = titlesOver(table)
    .flat()
    .find(({ cell: { kind: is, text } }) => is === 'text' && areOfAll(text));
  if (title !== undefined) return together(what, `the title in ${title.at}`, '', title.at);
  if (count !== undefined)
    return together(what, `"${count.text}" in ${count.cell}`, '', count.cell);
  return areOfAll(table.grid.name) ? together(what, 'the name of the sheet', '', null) : null;
}

/**
 * Why a table of figures by date holds no record, or null when they can be of an investment.
 * `found` is what it would be read as, from `read` where the table was put together again, and
 * `names` what the other sheets name.
 */
export function ownTotals(
  { table, read }: { table: GridTable; read: GridTable },
  found: Recognition,
  fileName: string,
  names: FileNames,
): BookFinding | null {
  const { kind, use, columns } = found;
  if (!use || kind === null || !OF_ONE.has(kind)) return null;
  if (columns.some(({ field }) => field !== null && IDENTITY[kind].includes(field))) return null;
  if (columns.some(({ field }) => field === 'client')) return null;
  if (hasNamesOver(table)) return null;
  const level = levelIn(table, columns);
  if (level !== null)
    return together(
      'several investments together',
      `"${level.text}" in column ${level.column.letter} ("${level.column.heading.text}")`,
      '',
      level.column.cell,
    );
  if (hasNamesLeft(read, columns)) return null;
  const said = [...titlesOf(table), table.grid.name];
  if (said.some((text) => saysCapitalAccount(text) || OF_AN_ACCOUNT.test(text))) return null;

  const labels = labelsOf(table);
  const isOfCompanies = kind === 'quarter';
  const investors = labels.find(({ text }) => isOfInvestors(text));
  if (investors !== undefined && !isOfCompanies)
    return together(
      'a vehicle as a whole',
      `"${investors.text}" in ${investors.cell}`,
      ' investment',
      investors.cell,
    );

  const isOwn = (name: string): boolean =>
    names.has('vehicle', name) ||
    (isOurs(name) && !names.has('fund', name) && !names.has('company', name));
  const around = factsAround(table, 'statement', fileName);
  const labelled = [...around.labelled].flatMap(([field, fact]) =>
    WHOSE.has(field) ? [fact] : [],
  );
  const all: Fact[] = [...labelled, ...around.names];
  const own = all.find(({ value }) => isOwn(value));
  const hasForm = (name: string): boolean =>
    isFundLike(name) ||
    isCompanyLike(name) ||
    names.has('fund', name) ||
    names.has('company', name);
  const others = all.filter(
    ({ value }) =>
      !isOwn(value) &&
      !IN_A_NOTE.test(value) &&
      !(own !== undefined && isInitialsOf(value, own.value)),
  );
  if (others.some(({ value, from }) => hasForm(value) || trustOf({ value, from }) === 0))
    return null;
  // Of a word on the tab nothing tells whether it is a name, but that a title has it for something else.
  const onTab = others.find(({ from }) => from === ON_THE_TAB);
  const isWord =
    onTab !== undefined && said.slice(0, -1).some((text) => hasWords(text, onTab.value));
  const isOfFile = own !== undefined && trustOf(own) === 2;

  // What a company earned is of none of our vehicles, and its page can name the one that holds it.
  if (isOfCompanies) return ofAllCompanies(table, labels);

  const byVehicle = columns.find(({ field }) => field === 'vehicle');
  if (byVehicle !== undefined) {
    const vehicles = [...(contentsOf(read).get(byVehicle.column.index)?.texts ?? [])];
    if (!mostAre(vehicles, isOwn)) return null;
    if (vehicles.length > 1 && onTab === undefined)
      return { ...ofEach('vehicle'), code: OF_OUR_OWN };
  }
  if (own !== undefined && !isOfFile && (onTab === undefined || isWord))
    return { ...ofVehicle(own.value), code: OF_OUR_OWN };

  const count = labels.find(({ isCount }) => isCount);
  if (count !== undefined)
    return together(
      'several investments together',
      `"${count.text}" in ${count.cell}`,
      '',
      count.cell,
    );
  const title = titlesOver(table)
    .flat()
    .find(({ cell: { kind: is, text } }) => is === 'text' && OF_ALL.test(text));
  if (title !== undefined)
    return together('several investments together', `the title in ${title.at}`, '', title.at);
  if (OF_ALL.test(table.grid.name))
    return together('several investments together', 'the name of the sheet', '', null);
  // A file called after a vehicle can hold its accounts too, so what the sheet says comes first.
  return own === undefined || onTab !== undefined
    ? null
    : say(
        OF_OUR_OWN,
        'warning',
        `It gives the figures of ${own.value} as a whole, as the name of the file says, and the portal adds those up from its investments, so nothing on it is read. If it is an account with a fund, say so to have it read.`,
      );
}
