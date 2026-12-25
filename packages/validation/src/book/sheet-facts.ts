import { daysInMonth, parseIso } from '@pb/calc';
import type { BookKind } from '@pb/contracts';
import { datesIn, MADE, nameAmong, nameApart, spanOf, upToDay, wordsIn } from './beside-name.js';
import { dayOfCase } from './case-day.js';
import {
  currenciesOfRows,
  KEPT_IN_ONE,
  measureOfLine,
  measureOfPair,
} from './currency-in-title.js';
import { isFundLike, isNumber, isOneVehicle, isOurs, isVehicleLike } from './contents.js';
import {
  dayIn,
  fieldsOfHeading,
  headingKey,
  kindOfSheetName,
  namesFigure,
  oneDay,
  readHeading,
  timeAmong,
} from './headings.js';
import type { DayNamed, Heading } from './headings.js';
import { MADE_LABEL, PIVOT_FILTER } from './heading-words.js';
import { inBrackets } from './in-brackets.js';
import {
  AS_OF_KEY,
  fieldOfLabel,
  isLabel,
  measureBeside,
  pairInside,
  saysSomething,
} from './labels.js';
import {
  allowsAnother,
  isPairOfCurrencies,
  measureIn,
  measureOf,
  NO_ONE_CURRENCY,
  OF_A_RATE,
  SENTENCE_END,
  UNIT_WORDS,
  unmarked,
} from './measures.js';
import type { Measure } from './measures.js';
import { namesInPart, withoutOthers } from './names-in-title.js';
import type { NameInTitle } from './names-in-title.js';
import { isNoName } from './no-name.js';
import type { BookCell } from './reading.js';
import { signsAround } from './sign-words.js';
import type { SignsSaid } from './sign-words.js';
import { filledIn, titlesOver } from './table.js';
import type { GridTable, PlacedCell } from './table.js';
import { WHAT_IT_IS } from './title-words.js';
import { dayOfNoYear, lastTime } from './values.js';
import type { Unit } from './values.js';
import type { SaidElsewhere } from './workbook-facts.js';

/*
 * What a sheet says of all its rows outside its table (decision 0041, D7): the day of the
 * figures, their unit and currency, a vehicle or a client. It stands in the titles, in a label
 * with its value beside it, in a note under the table, in the sheet's name or in the file's.
 * Each fact keeps where it was found, so a person can look, and a column always wins over it.
 */

export interface Fact {
  value: string;
  /** Where it stands: "the title in A1", 'B2, beside "As of"', "the name of the sheet". */
  from: string;
}

/** A fact with a label that names the field it is for. The cell is read as any cell of the field is. */
export interface LabelledFact extends Fact {
  cell: BookCell;
}

/** A name, with the way a list in the file can write it when something stands beside it. */
export interface NamedFact extends Fact {
  whole?: string;
}

/** A day that could be either of two. */
export interface OpenDay {
  text: string;
  dayFirst: string;
  monthFirst: string;
  from: string;
  cell: string | null;
}

/** A currency that a line outside the table states. */
export interface StatedCurrency extends Fact {
  /** It is said over this very table, where two that differ cannot both be true. */
  isOver?: boolean;
  /** The line says itself that some of the rows can be in another: "USD 000s unless noted". */
  butNotAll?: true;
}

export interface SheetFacts {
  /** The days the figures can be of, the surest first. */
  days: Fact[];
  /** The first day of the period, when a title gives both ends. */
  start: Fact | null;
  open: OpenDay[];
  /** Days that are not said to be of the figures: when a file was made, most often. Only ever offered. */
  otherDays: Fact[];
  /** Years that stand by themselves, for the quarters and days that name none: "NAV by quarter, 2026". */
  years: Fact[];
  unit: {
    unit: Unit;
    from: string;
    /**
     * The sheet asks for whole amounts. So the unit holds only where the amounts are too small to be
     * whole, and is asked about where they are not: such a line can be about the file they came from.
     */
    asksWhole?: true;
  } | null;
  /** As `currencyNamed` gives it. */
  currency: Fact | null;
  /** Every currency that is stated, the one above first. */
  currencies: readonly StatedCurrency[];
  /** One said of the investments or the vehicle, which their amounts need not be in: "EUR holdings". */
  ofRows?: Fact;
  /** A unit that something else is said against, or that only some rows are said to be in. */
  apart?: Fact & { against: string };
  /**
   * What is said of the unit, the currency or the day and cannot be read, in the file's own words:
   * "in local currency", "as of the last close". A record must not go in as if nothing was said.
   */
  unread: { unit?: Fact; currency?: Fact; day?: Fact };
  /** Facts with a label, by the field of the kind the label names. */
  labelled: ReadonlyMap<string, LabelledFact & NamedFact>;
  /** What is left of the titles, the tab and the file once all else is taken out: names, most often. */
  names: NamedFact[];
  /** What is left of them and only says what a sheet is: a name where the file lists it, and else none. */
  phrases?: readonly NamedFact[];
  /** What the titles have in brackets, where a vehicle can stand behind the company. */
  inside?: readonly Fact[];
  /** Figures beside a label over the table, by the label: of all its rows together, most often. */
  figures: readonly Fact[];
  /** The titles of a table that was put together, and has none of its own. */
  titles?: readonly string[];
  /** What to say of a field that is asked for, where its table says more of it than that no column has it. */
  asks?: Readonly<Record<string, string>>;
  /** What a minus and brackets mean, where a line says it. */
  signs?: SignsSaid;
  /** What the other pages of the workbook say of all its sheets, for what this one does not say. */
  elsewhere?: SaidElsewhere | undefined;
}

/** For a table that says everything itself. */
export const NO_FACTS: SheetFacts = {
  days: [],
  start: null,
  open: [],
  otherDays: [],
  years: [],
  unit: null,
  currency: null,
  currencies: [],
  unread: {},
  labelled: new Map(),
  names: [],
  figures: [],
};

/** A unit with what another place says instead. */
export const against = (
  { value, from }: Fact,
  other: NonNullable<SheetFacts['unit']>,
): NonNullable<SheetFacts['apart']> => ({
  value,
  from,
  against: `${other.from} says ${UNIT_WORDS[other.unit]}`,
});

/** A title is written with care, a tab in a hurry, and a file is often a copy of another. */
export function trustOf({ from }: Fact): number {
  if (from.startsWith('the name of the file')) return 2;
  return from.startsWith('the name of the sheet') ? 1 : 0;
}

/** A line of text outside the table. */
interface Line {
  text: string;
  from: string;
  cell: string | null;
  /** A title is written for the reader; a tab or a file is named in a hurry; a note qualifies. */
  where: 'title' | 'sheet' | 'file' | 'note';
  /** It stands over this very table, and not over the first one of the sheet alone. */
  isOver?: boolean;
}

interface Pair {
  label: string;
  value: BookCell;
  from: string;
  cell: string;
  isOver: boolean;
}

const isMonthEnd = (iso: string): boolean => {
  const { year, month, day } = parseIso(iso);
  return day === daysInMonth(year, month);
};

/* ---- Labels ---- */

const asText = (text: string): BookCell => ({ text, kind: 'text', percent: false });

/** The rows outside a table that hold what is said of it: its titles, and the notes under it. */
function rowsAround(
  table: GridTable,
  titleRows: number,
): { over: PlacedCell[][]; above: PlacedCell[][]; notes: PlacedCell[][] } {
  const { grid, top, header, end } = table;
  const range = (from: number, to: number): PlacedCell[][] =>
    Array.from({ length: Math.max(0, to - from) }, (_, i) => filledIn(grid, from + i));
  // Notes stand under the last row that holds more than one cell.
  let last = end;
  while (last > header + 1 && filledIn(grid, last - 1).length < 2) last -= 1;
  // What stands over the first table of a sheet is said of the whole of it.
  const above = range(0, Math.min(titleRows, top));
  return { over: titlesOver(table), above, notes: range(last, end) };
}

/** The text around a table: labels with their values, and lines. */
function readAround(
  table: GridTable,
  fileName: string,
  titleRows: number,
): { pairs: Pair[]; lines: Line[] } {
  const pairs: Pair[] = [];
  const lines: Line[] = [];
  const { headings } = table;
  const { over, above, notes } = rowsAround(table, titleRows);
  for (const row of [...over, ...above, ...notes]) {
    const where = notes.includes(row) ? 'note' : 'title';
    const isOver = over.includes(row);
    const cells = row.filter(({ cell }) => cell.kind !== 'error');
    for (let i = 0; i < cells.length; i += 1) {
      const { cell, at } = cells[i] ?? { cell: asText(''), at: '' };
      const from = where === 'title' ? `the title in ${at}` : `the note in ${at}`;
      const inside = cell.kind === 'text' ? pairInside(cell.text) : null;
      const next = cells[i + 1];
      if (inside !== null)
        pairs.push({ label: inside.label, value: asText(inside.value), from, cell: at, isOver });
      else if (
        next !== undefined &&
        !(headings?.has(at) === true && headings.has(next.at)) &&
        cell.kind === 'text' &&
        isLabel(cell.text)
      ) {
        const label = cell.text.trim();
        pairs.push({
          label: unmarked(label, ': '),
          value: next.cell,
          from: `${next.at}, beside "${label}"`,
          cell: next.at,
          isOver,
        });
        i += 1;
      } else lines.push({ text: cell.text, from, cell: at, where, isOver });
    }
  }
  for (const named of tabAndFile(table, fileName)) lines.push({ ...named, cell: null });
  return { pairs, lines };
}

/** What a tab and a file are called. The one sheet of a text file has no name but the file's. */
export function tabAndFile(
  { grid }: GridTable,
  fileName: string,
): { text: string; from: string; where: 'sheet' | 'file' }[] {
  const text = fileName.replace(/\.[a-z]{2,5}$/i, '');
  const file = { text, from: 'the name of the file', where: 'file' } as const;
  if (grid.name === text) return [file];
  return [{ text: grid.name, from: 'the name of the sheet', where: 'sheet' }, file];
}

/** The lines of text over a table, for telling what it holds. */
export const titlesOf = (table: GridTable): string[] =>
  titlesOver(table)
    .flat()
    .flatMap(({ cell: { kind, text } }) => (kind === 'text' ? [text.trim()] : []));

const CAPITAL_ACCOUNT = /\b(?:capital accounts?|pcaps?|partners?['\u2019]?s?['\u2019]? capital)\b/i;
/** Whether some words say that a table is of an account with a fund, whatever its columns are called. */
export const saysCapitalAccount = (text: string): boolean => CAPITAL_ACCOUNT.test(text);

/* ---- Days ---- */

/** What stands before a day that has nothing to do with the figures. */
const NOT_OF_FIGURES =
  /\b(?:printed|prepared|created|updated|generated|exported|run|saved|modified|sent|issued|downloaded|retrieved|published|revised|refreshed|extracted|vintage|since|inception|founded|formed|closed|closing|(?:first|second|interim|final|last|initial) close|due|version)\b/i;
/** "Closed" of the things a list is of, and not of the day they closed. */
const CLOSED_ONES =
  /\bclosed (?=(?:co|deals?|investments?|coinvestments?|transactions?|funds?|positions?|holdings?)\b)/gi;
/** What says a day is the one the figures are of. */
const OF_FIGURES =
  /\b(?:as (?:of|at)|end(?:ed|ing|s)?|per|through|thru|until|quarter|period|months?|year|reporting date|valuation date|nav date|balance|valued)\b/i;

/** Whether a day in some words is one the figures can be of, and not when the sheet was printed. */
export const isOfFigures = (words: string, day: string): boolean =>
  !NOT_OF_FIGURES.test(words) && (OF_FIGURES.test(words) || isMonthEnd(day));

/** A whole year, and no end of one: "FY26", "fiscal year 2026". */
const WHOLE_YEAR = /^(?:fy|cy|year)\W?\d+$/i;

/** Files what the days of a line are: the figures' own, or some other. */
function readDays(line: Line, kind: BookKind, lead: string, found: Finding): void {
  const { dates, words } = datesIn(line.text);
  const { from } = line;
  if (dates.length === 0) {
    readPartOfDay(line, lead, found);
    return;
  }
  const time = line.where === 'title' ? timeAmong(words) : null;
  const end = time === null ? null : oneDay(time.last.parts);
  if (time !== null && end !== null) {
    if (time.start !== null) found.start ??= { value: time.start, from };
    found.stated.push({ value: end, from });
    return;
  }
  for (const { at, text, parts } of dates) {
    // "Closed co-investments at 30 June 2026" is a list of closed ones, and that is its day.
    const before = [lead, ...words.slice(Math.max(0, at - 4), at)]
      .join(' ')
      .replace(CLOSED_ONES, '');
    if (NOT_OF_FIGURES.test(`${before} ${text}`)) continue;
    const isYear = WHOLE_YEAR.test(text);
    const stated = OF_FIGURES.test(isYear ? before : `${before} ${text}`);
    const day = oneDay(parts);
    if (day === null) {
      const { dayFirst, monthFirst } = parts;
      if (stated && dayFirst !== null && monthFirst !== null)
        found.open.push({ text: plainDate(text), dayFirst, monthFirst, from, cell: line.cell });
      continue;
    }
    if (line.where === 'note' && !stated) continue;
    // It is the year of quarters that name none, and the end of it is when a company closes its
    // books. Holdings are of a day, and can be put together at any time of the year.
    if (isYear) found.years.push({ value: day.slice(0, 4), from });
    if (isYear && !stated && kind !== 'quarter') {
      const lead = /^fiscal$/i.test(words[at - 1] ?? '') ? `${words[at - 1] ?? ''} ` : '';
      found.year ??= { value: `${lead}${text}`, from };
    } else if (stated || parts.period !== null || isMonthEnd(day))
      found[placeOf(line, stated)].push({ value: day, from });
    else found.otherDays.push({ value: day, from });
  }
}

/** Where the days the figures can be of are filed, the surest place first. */
const PLACES = ['stated', 'bare', 'sheet', 'file', 'note'] as const;
type DayPlace = (typeof PLACES)[number];
const placeOf = ({ where }: Line, stated: boolean): DayPlace =>
  where !== 'title' ? where : stated ? 'stated' : 'bare';

/** Files a year that stands by itself, or a day whose year stands somewhere else. */
function readPartOfDay(line: Line, lead: string, found: Finding): void {
  const { where, from } = line;
  const text = where === 'title' ? line.text : line.text.replace(/[-_]+/g, ' ');
  const words = wordsIn(text);
  const day = dayIn(words);
  const stated = OF_FIGURES.test(`${lead} ${text}`);
  if (day === null || day.forecast || NOT_OF_FIGURES.test(text)) return;
  if (where === 'note' && !stated) return;
  if (day.isYear) {
    const year = ownYear(text);
    if (year === null) return;
    found.years.push({ value: year, from });
    if (where !== 'file') found.year ??= { value: year, from };
    return;
  }
  const place = placeOf(line, stated);
  if (day.period !== null) found[place].push({ value: day.period, from });
  // "March" can be the first word of a name.
  else if (day.yearless !== null && (stated || !day.isMonth || day.rest.length === 0))
    found.parts.push({ yearless: day.yearless, text: onlyDay(words, day), from, place });
}

/** The words of a day without what leads up to it: "as of September 30" is "September 30". */
function onlyDay(words: readonly string[], { rest, yearless }: DayNamed): string {
  const left = [...rest];
  let own = words.filter((word) => {
    const at = left.indexOf(word);
    if (at >= 0) left.splice(at, 1);
    return at < 0;
  });
  while (own.length > 1 && dayOfNoYear(own.slice(1).join(' ')) === yearless) own = own.slice(1);
  return own.join(' ');
}

/** The year in a text that is no part of a name; null when it names none, or more than one. */
function ownYear(text: string): string | null {
  const [year, another] = wordsIn(text).filter((word) => /^(?:19|20)\d{2}$/.test(word));
  if (year === undefined || another !== undefined || endsWithYear(text, year)) return null;
  const at = text.lastIndexOf(year);
  const last = text.slice(0, at).trimEnd().split(' ').at(-1) ?? '';
  // "Trial 2020 Health Holdings" goes on behind it, and "Quarterly report 2026 Trial Cedar" does not.
  const isInside =
    /^\p{Lu}[\p{L}\d]*$/u.test(last) &&
    /^ \p{Lu}/u.test(text.slice(at + year.length)) &&
    !WHAT_IT_IS.has(headingKey(last));
  return isInside ? null : year;
}

/** Whether a year is the last word of a name, as that of a vehicle is: "Sample Beach Co-Invest 2021". */
function endsWithYear(text: string, year: string): boolean {
  const name =
    text
      .slice(0, text.lastIndexOf(year))
      .split(/ - |[|:,;(\u2013\u2014]/)
      .at(-1)
      ?.trim() ?? '';
  // One with a number of its own needs no year: "Sample Beach Co-Invest I 2026".
  return (
    (isVehicleLike(name) || isFundLike(`${name} II`)) && !/\s(?:[ivx]{1,5}|\d{1,2})$/i.test(name)
  );
}

/**
 * Gives the days without a year the one that stands in another place: "as of September 30" in a
 * file called "Holdings 2026". A day with its year in as good a place says more, and is taken.
 */
function joinParts(found: Finding, unread: SheetFacts['unread']): void {
  const years = [
    ...found.years.map(({ value, from }) => ({ value: `${value}-12-31`, from })),
    ...PLACES.flatMap((place) => found[place]),
    ...found.otherDays,
  ].sort((a, b) => trustOf(a) - trustOf(b));
  for (const { yearless, text, from, place } of found.parts) {
    const asGood = PLACES.slice(0, PLACES.indexOf(place) + 1);
    if (asGood.some((better) => found[better].length > 0)) continue;
    const [year] = years;
    if (year === undefined) unread.day ??= { value: text, from };
    else
      found[place].push({
        value: lastTime(yearless, year.value),
        from: `${from} (its year is from ${year.from})`,
      });
  }
}

/** A date without the words before it: "as of 3/4/2026" is asked about as "3/4/2026". */
const plainDate = (text: string): string => text.slice(Math.max(0, text.search(/\d/)));

/* ---- Names ---- */

const LONGEST_NAME = 80;
const MOST_WORDS = 9;

/** The names left in a line once its dates, units and what the sheet is are taken out of it. */
function namesIn(line: Line): NameInTitle[] {
  let text = line.where === 'title' ? withoutOthers(line.text) : line.text.replace(/_+/g, ' ');
  text = text.replace(/[([][^()[\]]*[)\]]/g, (inside) => (/^.\d+.$/.test(inside) ? '' : ' - '));
  const words = wordsIn(text);
  const time = timeAmong(words);
  const dated = datesIn(text).dates.map((date) => date.text.split(' '));
  if (time !== null) dated.unshift(words.slice(time.at, time.at + time.length));
  for (const date of dated) {
    // The date's words are looked for as they stand, whatever marks part them.
    const own = date.filter((word) => /[\p{L}\d]/u.test(word));
    const [start, end] = spanOf(text, own);
    if (start < 0) continue;
    text = `${upToDay(text, start)} - ${text.slice(end)}`;
  }
  const year = ownYear(text);
  if (year !== null) text = text.replace(year, ' - ');
  return text
    .split(/ [-\u2013\u2014] |[|;:\n]|\s-$|^-\s/)
    .flatMap((part) => namesInPart(nameAmong(part)))
    .filter(
      ({ name: part }) =>
        /\p{L}{2}/u.test(part) &&
        // A title that names somebody has a capital in it; a tab or a file may do without.
        (line.where !== 'title' || /\p{Lu}|\p{Lo}/u.test(part)) &&
        !MADE.test(part) &&
        !OF_A_RATE.test(part) &&
        !NO_ONE_CURRENCY.test(part) &&
        !isPairOfCurrencies(part) &&
        part.length <= LONGEST_NAME &&
        part.split(/\s+/).length <= MOST_WORDS &&
        measureOf(part) === null &&
        kindOfWholeName(part) === null,
    );
}

/** Whether a fact is said in one of some cells, with a label or without one. */
export const isSaidIn = ({ from }: Pick<Fact, 'from'>, cells: readonly string[]): boolean =>
  cells.some((cell) => from === `the title in ${cell}` || from.startsWith(`${cell}, beside `));

/** The names a title holds, for telling one that is the heading of the first group of rows. */
export const namesInTitle = (text: string): string[] =>
  namesIn({ text, from: '', cell: null, where: 'title' }).flatMap(({ name, isOfSheet }) =>
    isOfSheet === true ? [] : [name],
  );

/** The name with the unit or the currency right behind it, as a list of the file can have it. */
function wholeOf(name: string, { text }: Line): { whole?: string } {
  const at = text.indexOf(name);
  const behind = at < 0 ? '' : text.slice(at + name.length);
  const [beside = ''] = /^(?: ?\([^()]*\)|,? -? ?[A-Z]{3}\b)/.exec(behind) ?? [];
  return beside === '' || measureOf(beside) === null ? {} : { whole: `${name}${beside}` };
}

/** What a sheet of this very name would hold; null for a name of its own. */
const kindOfWholeName = (part: string): BookKind | null =>
  part.split(/\s+/).length <= 2 && !/[ivx\d]$/i.test(part) ? kindOfSheetName(part) : null;

/* ---- Together ---- */

interface Finding {
  start: Fact | null;
  open: OpenDay[];
  otherDays: Fact[];
  /** Days said to be of the figures, then the ones only standing there, by where they stand. */
  stated: Fact[];
  bare: Fact[];
  sheet: Fact[];
  file: Fact[];
  note: Fact[];
  years: Fact[];
  /** A year where a day is needed, in the words of the title. */
  year: Fact | null;
  /** Days whose year stands somewhere else, if anywhere. */
  parts: { yearless: string; text: string; from: string; place: DayPlace }[];
}

/** The fields of a kind that are the day its figures are of. */
const DAY_FIELDS = new Set(['asOf', 'periodEnd']);
/** A label that says "Date" and not of what. */
const DATE_KEY = headingKey('date');
/** The records that are themselves of a day. Over a list of any others a date is of the list. */
const OF_A_DAY: ReadonlySet<BookKind> = new Set(['cash_flow', 'notice'] as const);

/** The day one of the periods of a fund ends, which is no day of its figures: "Investment period end". */
const OF_ITS_TERMS =
  /\b(?:(?:re)?invest(?:ment|ing)|commitment|drawdown) period\b|\bterm (?:end|expir)/i;

/** Whether a label says the day beside it is the one of the figures. */
export function labelsDay(kind: BookKind, label: string, heading: Heading): boolean {
  if (heading.key === AS_OF_KEY) return true;
  const strong = (of: BookKind): boolean =>
    fieldsOfHeading(of, heading).some(
      ({ field, strength }) => field !== null && DAY_FIELDS.has(field) && strength === 'strong',
    );
  if (strong(kind) || strong('holding') || strong('quarter')) return true;
  return OF_FIGURES.test(label) && !OF_ITS_TERMS.test(label);
}

/**
 * What stands around a table that is true of all its rows. `titleRows` is how many rows the
 * sheet's own title takes, when the table is not the first one on it.
 */
export function factsAround(
  table: GridTable,
  kind: BookKind,
  fileName: string,
  titleRows = 0,
): SheetFacts {
  const { pairs, lines } = readAround(table, fileName, titleRows);
  const found: Finding = {
    start: null,
    open: [],
    otherDays: [],
    stated: [],
    bare: [],
    sheet: [],
    file: [],
    note: [],
    years: [],
    year: null,
    parts: [],
  };
  const labelled = new Map<string, LabelledFact & NamedFact>();
  const figures: Fact[] = [];
  const units: (Fact & { unit: Unit; isOver: boolean })[] = [];
  const currencies: StatedCurrency[] = [];
  const unread: SheetFacts['unread'] = {};
  const measure = (said: Measure, words: string, from: string, isOver = false): void => {
    if (said.unit !== null)
      units.push({ unit: said.unit, value: unmarked(words, ' ()[]'), from, isOver });
    if (said.currency !== null)
      currencies.push({
        ...{ value: said.currency, from, isOver },
        ...(allowsAnother(words) ? { butNotAll: true } : {}),
      });
    if (said.oddUnit !== null) unread.unit ??= { value: said.oddUnit, from };
    if (said.noCurrency !== null) unread.currency ??= { value: said.noCurrency, from };
  };

  const titled: NamedFact[] = [];
  let ofRows: Fact | undefined;
  for (const { label, value, from, cell, isOver } of pairs) {
    if (MADE_LABEL.test(label)) continue;
    // "All amounts in USD thousands. Source: ledger.xlsx" says the unit before its label.
    const [ahead = '', ...labels] = label.split(SENTENCE_END);
    if (labels.length > 0) measure(measureIn(ahead), ahead, from, isOver);
    const heading = readHeading(label);
    const line: Line = { text: value.text, from, cell, where: 'title' };
    const field = fieldOfLabel(kind, heading, value.text);
    const text = value.text.trim();
    if (PIVOT_FILTER.test(text)) continue;
    const said = measureBeside(label, text) ?? measureOfPair(label, text);
    if (said !== null) {
      measure(said, text, from, isOver);
      continue;
    }
    const isBare = heading.key === DATE_KEY && !OF_A_DAY.has(kind);
    if (isBare || labelsDay(kind, label, heading)) {
      if (datesIn(text).dates.length > 0 || dayIn(wordsIn(text)) !== null) {
        // "Date" alone can be the day somebody wrote the sheet, so it is taken as any day in a title.
        readDays(line, kind, isBare ? '' : 'as of', found);
        continue;
      }
      if (isBare || field === null || DAY_FIELDS.has(field.key)) {
        if (value.kind === 'text' && saysSomething(text)) unread.day ??= { value: text, from };
        continue;
      }
    }
    if (isOver && isNumber(value) && namesFigure(heading)) figures.push({ value: label, from });
    // "Commitments: all vehicles (US$ millions)" is a title, whatever its first word is.
    const isFigure = field === null || field.type === 'amount' || field.type === 'signed';
    if (isOver && value.kind === 'text' && isFigure) {
      const words = [...text.matchAll(/\(([^()\d]+)\)/g)].map((found) => found[1] ?? '').join('; ');
      measure(measureIn(words), words, from, isOver);
    }
    // "Cost ($000)" beside a figure says what the figure is, not what the rows are.
    if (field === null || DAY_FIELDS.has(field.key) || labelled.has(field.key)) continue;
    if (field.type === 'amount' || field.type === 'signed') {
      // "Commitment plan: Sample Harbor Fund V ($m)" is a title, and names whose it is behind the colon.
      const { name, beside, isNobody } = nameApart(text);
      const isTitle = isOver && value.kind === 'text' && !isNobody && isOurs(name);
      if (isTitle && isOneVehicle(name)) {
        titled.push({ value: name, from });
        readDays({ ...line, text: beside.join('; ') }, kind, '', found);
      }
      continue;
    }
    if (field.party === undefined || value.kind !== 'text') {
      labelled.set(field.key, { value: text, from, cell: value });
      continue;
    }
    const { name, beside, isNobody } = nameApart(text);
    const own = isNobody ? text : name;
    // "Investment" and "Value at 30-Sep-26" are the headings of two blocks, and no label with its value.
    const isOfBlock = beside.length > 0 && (isNobody || namesFigure(readHeading(own)));
    if (!isOfBlock)
      labelled.set(field.key, { value: own, whole: text, from, cell: { ...value, text: own } });
    const [kept] = KEPT_IN_ONE.has(field.party) ? currenciesOfRows(own) : [];
    if (kept !== undefined) ofRows ??= { value: kept, from };
    const words = beside.join('; ');
    measure(measureIn(words), words, from, isOver);
    readDays({ ...line, text: words }, kind, '', found);
  }
  const names: NamedFact[] = [...titled];
  const phrases: NamedFact[] = [];
  const inside: Fact[] = [];
  for (const line of lines) {
    const said = measureOfLine(line.text);
    measure(said, line.text, line.from, line.isOver);
    readDays(line, kind, '', found);
    if (line.where === 'note') continue;
    const { from } = line;
    const [own, another] =
      said.currency === null && said.noCurrency === null ? currenciesOfRows(line.text) : [];
    if (another !== undefined) unread.currency ??= { value: line.text.trim(), from };
    else if (own !== undefined) ofRows ??= { value: own, from };
    if (line.where === 'title')
      inside.push(...inBrackets(line.text).map((value) => ({ value, from: line.from })));
    for (const { name: value, whole, isOfSheet } of namesIn(line)) {
      const fact = {
        value,
        from: line.from,
        ...(whole === undefined ? wholeOf(value, line) : { whole }),
      };
      if (isOfSheet === true) phrases.push(fact);
      else if (!isNoName(value)) names.push(fact);
    }
  }
  joinParts(found, unread);
  if (found.year !== null) unread.day ??= found.year;
  const signs = signsAround([
    ...pairs.flatMap(({ label, value: { text }, from }) => [
      { text, from },
      { text: `${label}: ${text}`, from },
    ]),
    ...lines,
  ]);
  const { start, open, otherDays, years } = found;
  const days = PLACES.flatMap((place) => found[place]);
  const ofCase = dayOfCase(kind, lines, [...days, ...otherDays]);
  if (ofCase !== null && !labelled.has('caseDate')) {
    const cell: BookCell = { text: ofCase.value, kind: 'date', percent: false };
    labelled.set('caseDate', { ...ofCase, cell });
  }
  // One place that says it is enough, and two over one table cannot both be true.
  const [first] = units;
  const other =
    first?.isOver === true ? units.find((one) => one.isOver && one.unit !== first.unit) : undefined;
  if (first !== undefined) delete unread.unit;
  const [currency = null] = currencies;
  if (currency !== null) delete unread.currency;
  return {
    days,
    start,
    open,
    otherDays,
    years,
    unit:
      first === undefined || other !== undefined ? null : { unit: first.unit, from: first.from },
    ...(first === undefined || other === undefined ? {} : { apart: against(other, first) }),
    currency,
    currencies,
    ...(ofRows === undefined ? {} : { ofRows }),
    unread,
    labelled,
    names,
    phrases,
    inside,
    figures,
    ...(signs === undefined ? {} : { signs }),
  };
}

/**
 * What is said around a sheet of the entry workbook, of its amounts alone: the unit and the
 * currency. The sheet says all else in its columns, and the line over its headings explains it, so
 * no day and no name is taken from there.
 */
export function measuresAround(...around: Parameters<typeof factsAround>): SheetFacts {
  const { unit, apart, currency, currencies, unread } = factsAround(...around);
  const { day: _day, ...ofAmounts } = unread;
  return {
    ...NO_FACTS,
    unit: unit === null || unit.unit === '1' ? unit : { ...unit, asksWhole: true },
    ...(apart === undefined ? {} : { apart }),
    currency,
    currencies,
    unread: ofAmounts,
  };
}
