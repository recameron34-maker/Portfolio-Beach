import { daysInMonth, parseIso } from '@pb/calc';
import type { BookKind } from '@pb/contracts';
import { cellReference } from '@pb/xlsx';
import { isFundLike, isVehicleLike } from './contents.js';
import { currencyNamed } from './currencies.js';
import {
  datesAmong,
  dayIn,
  fieldsOfHeading,
  headingKey,
  kindOfSheetName,
  knownHeading,
  namesTwo,
  oneDay,
  piecesOf,
  readHeading,
} from './headings.js';
import type { DateAmong, DayNamed, Heading } from './headings.js';
import { MADE_LABEL, UNIT_LABEL } from './heading-words.js';
import { bookField } from './kinds.js';
import type { BookCell } from './reading.js';
import type { GridTable } from './table.js';
import { dayOfNoYear, isGap, lastTime } from './values.js';
import type { Unit } from './values.js';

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

/** A day that could be either of two. */
export interface OpenDay {
  text: string;
  dayFirst: string;
  monthFirst: string;
  from: string;
  cell: string | null;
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
  unit: { unit: Unit; from: string } | null;
  /** As `currencyNamed` gives it. */
  currency: Fact | null;
  /**
   * What is said of the unit, the currency or the day and cannot be read, in the file's own words:
   * "in local currency", "as of the last close". A record must not go in as if nothing was said.
   */
  unread: { unit?: Fact; currency?: Fact; day?: Fact };
  /** Facts with a label, by the field of the kind the label names. */
  labelled: ReadonlyMap<string, LabelledFact>;
  /** What is left of the titles, the tab and the file once all else is taken out: names, most often. */
  names: Fact[];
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
  unread: {},
  labelled: new Map(),
  names: [],
};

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
}

interface Pair {
  label: string;
  value: BookCell;
  from: string;
  cell: string;
}

const isMonthEnd = (iso: string): boolean => {
  const { year, month, day } = parseIso(iso);
  return day === daysInMonth(year, month);
};

/* ---- Labels ---- */

/** The labels of a unit that ask for one: "Figures: unaudited" says nothing of it. */
const NAMES_UNIT = /\b(?:units?|scale|denominations?|in)$/i;
/** Labels of what is a note on the whole and names nothing. */
const NOTE_LABEL = /^(?:notes?|footnotes?|n\.?b\.?|remarks?|basis)$/i;

const asText = (text: string): BookCell => ({ text, kind: 'text', percent: false });
/** Whether what stands beside a label is an answer to it: "see the notes", "1:1000", and no "n/a". */
const saysSomething = (text: string): boolean => /[a-z:]/i.test(text) && !isGap(text);

/** A text without some marks at its ends. */
function unmarked(text: string, marks: string): string {
  let [from, to] = [0, text.length];
  while (from < to && marks.includes(text[from] ?? '')) from += 1;
  while (to > from && marks.includes(text[to - 1] ?? '')) to -= 1;
  return text.slice(from, to);
}

/** Whether a cell is a label for the cell beside it. */
function isLabel(text: string): boolean {
  if (text.trim().endsWith(':')) return true;
  const label = text.trim();
  if (UNIT_LABEL.test(label) || MADE_LABEL.test(label)) return true;
  const heading = readHeading(label);
  if (heading.period !== null) return false;
  return knownHeading(heading) !== null || heading.key === AS_OF_KEY;
}
const AS_OF_KEY = headingKey('as of');

/** "Client: Trial Endowment" in one cell, taken apart; null when the text is no such pair. */
function pairInside(text: string): { label: string; value: string } | null {
  const at = text.indexOf(':');
  // A colon inside a time of day stands between digits.
  if (at < 1 || /\d/.test(text[at - 1] ?? '')) return null;
  const [label, value] = [text.slice(0, at).trim(), text.slice(at + 1).trim()];
  if (value === '' || NOTE_LABEL.test(label) || label.split(/\s+/).length > 4) return null;
  return isLabel(label) ? { label, value } : null;
}

/** The rows outside a table that hold what is said of it, zero-based. */
function rowsAround(
  { grid, top, headerTop, header, end }: GridTable,
  titleRows: number,
): number[][] {
  const range = (from: number, to: number): number[] =>
    Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i);
  const filled = (row: number): number =>
    (grid.rows[row] ?? []).filter(({ kind }) => kind !== 'empty').length;
  // Notes stand under the last row that holds more than one cell.
  let last = end;
  while (last > header + 1 && filled(last - 1) < 2) last -= 1;
  // What stands over the first table of a sheet is said of the whole of it.
  const above = range(0, Math.min(titleRows, top));
  return [range(top, headerTop), above, range(last, end)];
}

/** The text around a table: labels with their values, and lines. */
function readAround(
  table: GridTable,
  fileName: string,
  titleRows: number,
): { pairs: Pair[]; lines: Line[] } {
  const pairs: Pair[] = [];
  const lines: Line[] = [];
  const [own = [], above = [], below = []] = rowsAround(table, titleRows);
  const titles = [...own, ...above];
  for (const row of [...titles, ...below]) {
    const where = titles.includes(row) ? 'title' : 'note';
    const cells = (table.grid.rows[row] ?? []).flatMap((cell, column) =>
      cell.kind === 'empty' || cell.kind === 'error'
        ? []
        : [{ cell, at: cellReference({ row, column }) }],
    );
    for (let i = 0; i < cells.length; i += 1) {
      const { cell, at } = cells[i] ?? { cell: asText(''), at: '' };
      const from = where === 'title' ? `the title in ${at}` : `the note in ${at}`;
      const inside = cell.kind === 'text' ? pairInside(cell.text) : null;
      const next = cells[i + 1];
      if (inside !== null)
        pairs.push({ label: inside.label, value: asText(inside.value), from, cell: at });
      else if (next !== undefined && cell.kind === 'text' && isLabel(cell.text)) {
        const label = cell.text.trim();
        pairs.push({
          label: unmarked(label, ': '),
          value: next.cell,
          from: `${next.at}, beside "${label}"`,
          cell: next.at,
        });
        i += 1;
      } else lines.push({ text: cell.text, from, cell: at, where });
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
export function titlesOf(table: GridTable): string[] {
  const titles: string[] = [];
  for (let row = table.top; row < table.headerTop; row += 1)
    for (const { kind, text } of table.grid.rows[row] ?? [])
      if (kind === 'text') titles.push(text.trim());
  return titles;
}

/* ---- Units and currencies ---- */

/** Words around a unit that add nothing to it. */
const AROUND_UNIT = new Set([
  ...headingKey(
    'all amounts figures values numbers are is unless otherwise noted stated indicated specified except ' +
      'per share data shown expressed presented reported reporting functional rounded nearest currency ' +
      'unaudited currencies note notes as units unit local base total totals dollar omitted',
  ).split(' '),
  ...'the to in of and or'.split(' '),
]);
/** Where a unit ends and what it does not hold for begins: "USD in thousands except per share data". */
const EXCEPTIONS = /\b(?:except|excluding|unless|other than)\b/i;
/** "Rounded to the nearest thousand" says how exact the amounts are, and not what they are written in. */
const ROUNDED = /\bnearest\b/i;
/** Units amounts are hardly ever written in, and that the reader does not apply. */
const ODD_UNIT = /\b(?:tens?|hundreds?) of (?:thousands|millions)\b|\bhundreds\b/i;
/** What says that amounts are in several currencies, or in one that it does not name. A fund can be called so. */
const NO_ONE_CURRENCY =
  /\b(?:local|own|original|native|respective|various|different|several|multiple|mixed|foreign|transaction|investment|deal|fund|reporting|base|functional|home) (?:currency|currencies|ccy)\b(?! (?:bond|credit|debt|emerging|fund|income))|\bcurrency of (?:the|each|every)\b/i;
/** A rate between two currencies, which is what no amount is in. */
const OF_A_RATE = /\b(?:fx|exchange|conversion|translation|spot) rates?\b|\brates? of exchange\b/i;

/** Whether a cell is nothing but two currencies, with or without a rate: "EUR/USD 1.10". */
function isPairOfCurrencies(text: string): boolean {
  if (!/[/=]/.test(text)) return false;
  const words = text.split(/[^\p{L}$\u20ac\u00a3]+/u).filter((word) => word !== '');
  return words.length === 2 && words.every((word) => currencyNamed(word) !== null);
}

interface Measure {
  unit: Unit | null;
  currency: string | null;
  /** The words of a unit or a currency that is none of those known, or more than one. */
  oddUnit: string | null;
  noCurrency: string | null;
}
const NO_MEASURE: Measure = { unit: null, currency: null, oddUnit: null, noCurrency: null };
/** Whether words name a currency, by its code or its sign. */
const NAMES_MONEY = /\b[A-Z]{3}\b|[$\u20ac\u00a3\u00a5]/;

/** A phrase that is a unit, a currency or both, and nothing else; null when it says anything more. */
function measureOf(phrase: string): Measure | null {
  const text = unmarked(phrase.split(EXCEPTIONS)[0] ?? '', ' .,;:');
  const isOdd = ODD_UNIT.test(text);
  const { unit, currency, core, flags } = readHeading(text.replace(ODD_UNIT, ' '));
  // "USD / EUR" and "local currency" are both of no one currency.
  const isOpen =
    currency === null && flags.has('local') && (/\bcurrenc/i.test(text) || NAMES_MONEY.test(text));
  if (unit === null && currency === null && !isOdd && !isOpen) return null;
  const rest = core.split(' ').filter((word) => word !== '' && !AROUND_UNIT.has(word));
  if (rest.length > 0) return null;
  return {
    unit: ROUNDED.test(text) || isOdd ? null : unit,
    currency,
    oddUnit: isOdd ? text : null,
    noCurrency: isOpen ? text : null,
  };
}

const BRACKETED = /[([]([^()[\]]*)[)\]]/g;
/** The parts of a line, what stands in brackets first. */
function partsOf(text: string): string[] {
  const inside = [...text.matchAll(BRACKETED)].flatMap((found) => (found[1] ?? '').split(/[;,]/));
  return [...inside, ...text.replace(BRACKETED, ' | ').split(/ - |[|;,_\u2013\u2014]/)].filter(
    (part) => part.trim() !== '' && !OF_A_RATE.test(part),
  );
}

/** The parts of a line that could be a unit: each part, what follows an "in", and words of both in one. */
function* phrasesOf(text: string): Generator<string> {
  for (const part of partsOf(text)) {
    yield part;
    const at = part.search(/\bin\s/i);
    if (at >= 0) yield part.slice(at + 3);
  }
  // "$000s" and "USDm" are a currency and a unit in one word, and can be nothing else.
  for (const word of text.replace(BRACKETED, ' ').split(/\s+/)) {
    const { unit, currency } = readHeading(word);
    if (unit !== null && currency !== null) yield word;
  }
}

/** The unit and the currency a line states. */
function measureIn(text: string): Measure {
  if (isPairOfCurrencies(text)) return NO_MEASURE;
  const measure = { ...NO_MEASURE };
  const named = new Set<string>();
  let several = false;
  for (const phrase of phrasesOf(text)) {
    const said = measureOf(phrase);
    if (said === null) continue;
    measure.unit ??= said.unit;
    measure.oddUnit ??= said.oddUnit;
    measure.noCurrency ??= said.noCurrency;
    if (said.currency !== null) named.add(said.currency);
    else if (said.noCurrency !== null && NAMES_MONEY.test(said.noCurrency)) several = true;
  }
  // "USD ($)" is the one dollar it names.
  const currency = [...named].find((one) => one !== '$') ?? [...named][0] ?? null;
  // "USD, EUR and GBP" is said by the parts of a line together.
  if (namesTwo(named) || (several && currency !== null)) measure.noCurrency = text.trim();
  else measure.currency = currency;
  const open = partsOf(text).find((part) => NO_ONE_CURRENCY.test(part));
  if (measure.currency === null && open !== undefined)
    measure.noCurrency ??= unmarked(open, ' .,;:');
  return measure;
}

/* ---- Days ---- */

/** What stands before a day that has nothing to do with the figures. */
const NOT_OF_FIGURES =
  /\b(?:printed|prepared|created|updated|generated|exported|run|saved|modified|sent|issued|downloaded|retrieved|published|revised|refreshed|extracted|vintage|since|inception|founded|formed|closed|closing|due|version)\b/i;
/** What says a day is the one the figures are of. */
const OF_FIGURES =
  /\b(?:as (?:of|at)|end(?:ed|ing|s)?|per|through|thru|until|quarter|period|months?|year|reporting date|valuation date|nav date|balance|valued)\b/i;
const BETWEEN_DAYS = /^(?:to|through|thru|until|till|and|-|\u2013|\u2014|bis)$/i;

interface Dated {
  dates: DateAmong[];
  words: string[];
}

const wordsIn = (text: string): string[] =>
  piecesOf(text.replace(/[\u2013\u2014]/g, ' - ')).map(({ word }) => word);

/** The days a line names. A dash or an underscore between a name and a date is only then taken for a space. */
function datesIn(text: string): Dated {
  for (const line of [text, text.replace(/[-_]+/g, ' ')]) {
    const words = wordsIn(line);
    const dates = datesAmong(words).filter(
      // A year by itself is more often a vintage or a part of a name.
      ({ text: date, forecast }) => !/^\d{4}$/.test(date) && !forecast,
    );
    if (dates.length > 0) return { dates, words };
  }
  return { dates: [], words: [] };
}

/** A whole year, and no end of one: "FY26", "fiscal year 2026". */
const WHOLE_YEAR = /^(?:fy|cy|year)\W?\d+$/i;

/** Files what the days of a line are: the figures' own, or some other. */
function readDays(line: Line, kind: BookKind, lead: string, found: Finding): void {
  const { dates, words } = datesIn(line.text);
  const [first, second] = dates;
  const { from } = line;
  if (first === undefined) {
    readPartOfDay(line, lead, found);
    return;
  }
  if (second !== undefined && line.where === 'title') {
    const between = words.slice(first.at + first.length, second.at);
    const [start, end] = [oneDay(first.parts), oneDay(second.parts)];
    if (between.every((word) => BETWEEN_DAYS.test(word)) && start !== null && end !== null) {
      found.start ??= { value: start, from };
      found.stated.push({ value: end, from });
      return;
    }
  }
  for (const { at, text, parts } of dates) {
    const before = [lead, ...words.slice(Math.max(0, at - 4), at)].join(' ');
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

/** Words that say what a sheet or a file is, not whose it is, in the form headings share. */
const WHAT_IT_IS = new Set(
  (
    'schedule of investments|investment schedule|schedule|soi|investment|holding|position|portfolio|' +
    'commitment|cash flow|cashflow|transaction|ledger|capital account statement|capital account|' +
    'capital statement|statement|pcap|nav|valuation|mark|financials|track record|summary|report|' +
    'reporting|tracker|book|workbook|list|register|overview|update|detail|data|file|export|' +
    'template|import|pipeline|contact|quarterly|monthly|annual|weekly|performance|activity|figures|' +
    'history|log|record|journal|capital call|capital call and distribution|contribution|distribution|' +
    'contribution and distribution|call|call and distribution|notice|quarterly figures|key figures|' +
    'analysis|model|master|final|draft|copy|confidential|private and confidential|' +
    'strictly private and confidential|unaudited|audited|estimated|preliminary|internal use only|' +
    'for internal use only|all|total|the|our|sheet|tab|table|beteiligung|beteiligungen|portfoliobericht|' +
    'ubersicht|aufstellung|kapitalkonto|participation|portefeuille|releve'
  )
    .split('|')
    .map(headingKey),
);
/** Words that end the names of companies too: "Trial Cedar Holdings" against "Sample Beach Co-Invest I Holdings". */
const ENDS_A_NAME = new Set(['holding', 'investment']);
/** A version, or the number a copy of a file is given. */
const VERSION = /^(?:v\d+(?:\.\d+)*|\(\d+\)|(?:sheet|tab|table|book)\d+)$/i;
const JOINS = /^(?:of|for|by|in|at|and|&)$/i;
const LEADS_TO_DAY =
  /^(?:as|of|at|for|the|on|last|per|dated|to|from|through|quarter|period|year|months?|half|ended|ending|end|-|stand|zum|vom|bis|au|du)$/i;
/** How a title says when a file was made, and by whom. */
const MADE =
  /^(?:(?:last |date )?(?:printed|prepared|created|updated|generated|exported|downloaded|extracted|refreshed|reviewed|approved|saved)|(?:report )?run)\b/i;
const LONGEST_NAME = 80;
const MOST_WORDS = 9;

/** The names left in a line once its dates, units and what the sheet is are taken out of it. */
function namesIn(line: Line): string[] {
  let text = line.where === 'title' ? line.text : line.text.replace(/_+/g, ' ');
  text = text.replace(/[([][^()[\]]*[)\]]/g, (inside) => (/^.\d+.$/.test(inside) ? '' : ' - '));
  for (const { text: date } of datesIn(text).dates) {
    // The date's words are looked for as they stand, whatever marks part them.
    const [start, end] = spanOf(text, date.split(' '));
    if (start < 0) continue;
    const before = text.slice(0, start).split(' ');
    for (;;) {
      const last = before.at(-1);
      const word = unmarked(last ?? '', ',(') || 'of';
      if (last === undefined || !(LEADS_TO_DAY.test(word) || MADE.test(word))) break;
      before.pop();
    }
    text = `${before.join(' ')} - ${text.slice(end)}`;
  }
  const year = ownYear(text);
  if (year !== null) text = text.replace(year, ' - ');
  return text
    .split(/ [-\u2013\u2014] |[|;:\n]|\s-$|^-\s/)
    .map((part) => trimmed(part))
    .filter(
      (part) =>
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

/** What a sheet of this very name would hold; null for a name of its own. */
const kindOfWholeName = (part: string): BookKind | null =>
  part.split(/\s+/).length <= 2 && !/[ivx\d]$/i.test(part) ? kindOfSheetName(part) : null;

/** Where some words stand in a text, one after the other: the start and the end, or -1 twice. */
function spanOf(text: string, words: readonly string[]): [number, number] {
  let start = -1;
  let at = 0;
  for (const word of words) {
    const found = text.indexOf(word, at);
    if (found < 0) return [-1, -1];
    if (start < 0) start = found;
    at = found + word.length;
  }
  return [start, at];
}

/** Whether "Holdings" at the end of some words is part of a name, and not what the sheet lists. */
function endsAName(words: readonly string[]): boolean {
  const last = words.at(-1) ?? '';
  const rest = words.slice(0, -1).join(' ');
  if (rest === '' || !ENDS_A_NAME.has(headingKey(last)) || !/^\p{Lu}/u.test(last)) return false;
  return !isVehicleLike(rest) && !/\s(?:[ivx]{1,5}|\d+)$/i.test(rest);
}

/** A part of a title without the words at its ends that say what the sheet is. */
function trimmed(part: string): string {
  let words = unmarked(part, ' ,-').split(/\s+/);
  const says = (some: readonly string[]): boolean => {
    const text = unmarked(some.join(' '), ',:-');
    return WHAT_IT_IS.has(headingKey(text)) || VERSION.test(text);
  };
  const lengths = [4, 3, 2, 1];
  for (;;) {
    const last = lengths.find((n) => n <= words.length && says(words.slice(-n)));
    if (last !== undefined && !(last === 1 && endsAName(words))) {
      words = words.slice(0, -last);
      continue;
    }
    const first = lengths.find((n) => n <= words.length && says(words.slice(0, n)));
    if (first === undefined) break;
    words = words.slice(first + (JOINS.test(words[first] ?? '') ? 1 : 0));
  }
  return unmarked(words.join(' '), ' ,:-');
}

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

/** The field of a kind a label is for; null when it is for none. */
function fieldOfLabel(kind: BookKind, heading: Heading, value: string): string | null {
  const fields = fieldsOfHeading(kind, heading).flatMap(({ field }) => field ?? []);
  // The investor of a fund is a client, or one of our vehicles when it is named like one.
  if (fields.includes('client') && fields.includes('vehicle') && isVehicleLike(value))
    return 'vehicle';
  return fields[0] ?? null;
}

/** Whether a label says the day beside it is the one of the figures. */
function labelsDay(kind: BookKind, label: string, heading: Heading): boolean {
  if (heading.key === AS_OF_KEY) return true;
  const strong = (of: BookKind): boolean =>
    fieldsOfHeading(of, heading).some(
      ({ field, strength }) => field !== null && DAY_FIELDS.has(field) && strength === 'strong',
    );
  return strong(kind) || strong('holding') || strong('quarter') || OF_FIGURES.test(label);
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
  const labelled = new Map<string, LabelledFact>();
  let unit: SheetFacts['unit'] = null;
  let currency: Fact | null = null;
  const unread: SheetFacts['unread'] = {};
  const measure = (said: Measure, from: string): void => {
    if (said.unit !== null) unit ??= { unit: said.unit, from };
    if (said.currency !== null) currency ??= { value: said.currency, from };
    if (said.oddUnit !== null) unread.unit ??= { value: said.oddUnit, from };
    if (said.noCurrency !== null) unread.currency ??= { value: said.noCurrency, from };
  };

  for (const { label, value, from, cell } of pairs) {
    if (MADE_LABEL.test(label)) continue;
    const heading = readHeading(label);
    const line: Line = { text: value.text, from, cell, where: 'title' };
    const field = fieldOfLabel(kind, heading, value.text);
    const isCurrency = field === 'currency' || /\bcurrency\b/.test(heading.key);
    const text = value.text.trim();
    if (UNIT_LABEL.test(label) || isCurrency) {
      const said = measureIn(text);
      measure(said, from);
      const isSaid = Object.values(said).some((one) => one !== null);
      if (!isSaid && saysSomething(text) && (isCurrency || NAMES_UNIT.test(label)))
        unread[isCurrency ? 'currency' : 'unit'] ??= { value: text, from };
      continue;
    }
    const isBare = heading.key === DATE_KEY && !OF_A_DAY.has(kind);
    if (isBare || labelsDay(kind, label, heading)) {
      if (datesIn(text).dates.length > 0 || dayIn(wordsIn(text)) !== null) {
        // "Date" alone can be the day somebody wrote the sheet, so it is taken as any day in a title.
        readDays(line, kind, isBare ? '' : 'as of', found);
        continue;
      }
      if (isBare || field === null || DAY_FIELDS.has(field)) {
        if (value.kind === 'text' && saysSomething(text)) unread.day ??= { value: text, from };
        continue;
      }
    }
    // "Cost ($000)" beside a figure says what the figure is, not what the rows are.
    if (field === null || DAY_FIELDS.has(field) || labelled.has(field)) continue;
    if (/^(?:amount|signed)$/.test(bookField(kind, field)?.type ?? '')) continue;
    labelled.set(field, { value: value.text.trim(), from, cell: value });
  }
  const names: Fact[] = [];
  for (const line of lines) {
    measure(measureIn(line.text), line.from);
    readDays(line, kind, '', found);
    if (line.where !== 'note')
      for (const value of namesIn(line)) names.push({ value, from: line.from });
  }
  joinParts(found, unread);
  if (found.year !== null) unread.day ??= found.year;
  const { start, open, otherDays, years } = found;
  // One place that says it is enough.
  if (unit !== null) delete unread.unit;
  if (currency !== null) delete unread.currency;
  return {
    days: PLACES.flatMap((place) => found[place]),
    start,
    open,
    otherDays,
    years,
    unit,
    currency,
    unread,
    labelled,
    names,
  };
}
