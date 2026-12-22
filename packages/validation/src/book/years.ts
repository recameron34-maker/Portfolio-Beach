import { dateWords } from '@pb/calc';
import type { BookFinding, BookSheetChoice } from '@pb/contracts';
import { cellsUnder } from './columns.js';
import { fieldsOfHeading, knownHeading, oneDay } from './headings.js';
import type { Heading } from './headings.js';
import type { BookCell } from './reading.js';
import { listed, say, upper } from './say.js';
import { trustOf } from './sheet-facts.js';
import type { SheetFacts } from './sheet-facts.js';
import type { GridTable, TableColumn } from './table.js';
import { LAST_OF_NO_YEAR, dateParts, dayInYear, isGap, lastTime, saidDay } from './values.js';
import type { UpTo } from './values.js';

/*
 * The year of a day that names none (decision 0041, D7): "Q3 NAV", "Sept 30", "Q1" to "Q4" side
 * by side. It is counted back from the day the figures are of, or taken from the order of the
 * columns, and said with where it is from. Where that is not enough a person is asked once, and
 * until then the figures have no day: one on record for the wrong year is worse than none.
 */

/* ---- The day to count back from ---- */

const DAYS = ['asOf', 'periodEnd'] as const;

/** The day a person gave for the figures of a sheet. */
function answered(choice: BookSheetChoice | undefined): UpTo | null {
  for (const field of DAYS) {
    const said = choice?.fixed?.[field];
    const parts = said === undefined ? null : dateParts(said);
    const day = parts === null ? null : oneDay(parts);
    if (day !== null) return { day, from: YOUR_ANSWER, isYear: false };
  }
  return null;
}
export const YOUR_ANSWER = 'your answer';

/** Whether a heading is over the day of the figures, and over nothing else. */
const headsDays = (heading: Heading): boolean =>
  (['holding', 'quarter'] as const).some((kind) =>
    fieldsOfHeading(kind, heading).some(
      ({ field, strength }) =>
        strength === 'strong' && DAYS.some((day) => day === field) && heading.period === null,
    ),
  );

/** The day of a cell that is one, for certain. */
function dayOfCell({ kind, text }: BookCell): string | null {
  if (kind === 'date') return text;
  const parts = kind === 'text' ? dateParts(text) : null;
  return parts === null ? null : oneDay(parts);
}

/** The one day a column gives all rows. */
function dayOfColumn(table: GridTable): UpTo | null {
  for (const column of table.columns) {
    if (!headsDays(column.heading)) continue;
    const days = new Set<string | null>();
    for (const cell of cellsUnder(table, column)) if (!isGap(cell.text)) days.add(dayOfCell(cell));
    const [day = null] = days;
    if (days.size === 1 && day !== null)
      return { day, from: `column ${column.letter}`, isYear: false };
  }
  return null;
}

/**
 * The day that days without a year are counted back from: a person's answer, then a column with
 * one day for every row, then what the titles say, the tab and the file. A year alone will do.
 */
export function upToOf(
  table: GridTable,
  { days, years }: SheetFacts,
  choice: BookSheetChoice | undefined,
): UpTo | null {
  const given = answered(choice) ?? dayOfColumn(table);
  if (given !== null) return given;
  const said = [
    ...days.map(({ value, from }) => ({
      day: value,
      from,
      // "FY26" is a year before it is the last day of one.
      isYear: years.some((year) => year.from === from && `${year.value}-12-31` === value),
    })),
    ...years.map(({ value, from }) => ({ day: `${value}-12-31`, from, isYear: true })),
  ];
  const rank = ({ from }: UpTo): number => trustOf({ value: '', from });
  return said.sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

/* ---- Days in the order they stand in ---- */

/** A heading over a column, or a line over a group of rows, that names a day. */
export interface DayStop {
  text: string;
  cell: string;
  /** The day it gives with its year. */
  day: string | null;
  /** The day it gives without. */
  yearless: string;
  isYear: boolean;
}

type Way = 'on' | 'back';

const yearOf = (day: string): number => Number(day.slice(0, 4));
const monthsBetween = (a: string, b: string): number =>
  Math.abs((yearOf(b) - yearOf(a)) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7)));

/** The next time a day comes round after another, or the last time before it. */
function nextTo(yearless: string, day: string, way: Way): string {
  const here = dayInYear(yearless, yearOf(day));
  if (way === 'on') return here > day ? here : dayInYear(yearless, yearOf(day) + 1);
  return here < day ? here : dayInYear(yearless, yearOf(day) - 1);
}

/** Whether days run one way, each at another time. The last quarter of a year ends with the year. */
function runs(days: readonly string[], stops: readonly DayStop[], way: Way): boolean {
  return days.every((day, i) => {
    const before = days[i - 1];
    if (before === undefined) return true;
    if (day === before) return stops[i]?.isYear !== stops[i - 1]?.isYear;
    return way === 'on' ? day > before : day < before;
  });
}

/** The days of some stops that run one way from the ones that are known; null when they do not. */
function along(
  stops: readonly DayStop[],
  known: readonly (string | null)[],
  way: Way,
): string[] | null {
  const from = known.findIndex((day) => day !== null);
  if (from < 0) return null;
  const days = known.map((day) => day ?? '');
  const back = way === 'on' ? 'back' : 'on';
  for (let i = from - 1; i >= 0; i -= 1) {
    const [here, after] = [stops[i], stops[i + 1]];
    if (here === undefined || after === undefined) return null;
    const day = days[i + 1] ?? '';
    const ends = after.isYear && day.slice(5) === here.yearless;
    days[i] = ends ? day : nextTo(here.yearless, day, back);
  }
  for (let i = from + 1; i < stops.length; i += 1)
    if (days[i] === '') days[i] = nextTo(stops[i]?.yearless ?? '', days[i - 1] ?? '', way);
  return runs(days, stops, way) ? days : null;
}

const spanOf = (days: readonly string[]): number =>
  days.reduce((sum, day, i) => sum + (i === 0 ? 0 : monthsBetween(days[i - 1] ?? day, day)), 0);

/** The way some stops run, by the shorter time they then take. */
function inOrder(
  stops: readonly DayStop[],
  known: (way: Way) => readonly (string | null)[],
): { days: string[]; way: Way } | null {
  const [on, back] = (['on', 'back'] as const).map((way) => {
    const days = along(stops, known(way), way);
    return days === null ? null : { days, way };
  });
  if (on === undefined || back === undefined || on === null || back === null)
    return on ?? back ?? null;
  const [forward, backward] = [spanOf(on.days), spanOf(back.days)];
  return forward === backward ? null : forward < backward ? on : back;
}

/** Whether days and the one they are counted back from leave no doubt about their years. */
function isSettled(
  stops: readonly DayStop[],
  days: readonly string[],
  { day, isYear }: UpTo,
): boolean {
  if (isYear) return true;
  // Under a day in September, "Q1" to "Q4" are of last year, or the last is still to come.
  const latest = stops.map((stop) => stop.day ?? lastTime(stop.yearless, day)).sort();
  return latest.at(-1) === [...days].sort().at(-1);
}

/** The days of stops that stand beside others with their year, where their order leaves no doubt. */
function besideOthers(stops: readonly DayStop[]): string[] | null {
  const placed = stops.filter(({ day }) => day !== null);
  const [only] = placed;
  if (only === undefined) return null;
  const found = inOrder(stops, () => stops.map(({ day }) => day));
  if (found === null) return null;
  const { days, way } = found;
  // Of two columns only a quarter right after another says which way they run.
  if (stops.length === 2)
    return way === 'on' && stops[0] === only && !only.isYear && spanOf(days) === 3 ? days : null;
  // Four quarters behind a year can be the quarters of it.
  const last = stops.findLastIndex(({ day }) => day !== null);
  const after = stops.slice(last + 1).map(({ yearless }) => yearless);
  return stops[last]?.isYear === true && after.includes('12-31') ? null : days;
}

/** The days of some stops, and what their years are taken from. */
export interface Dated {
  days: string[];
  because: string;
  /** Nothing but a year is given, and the stops run over the turn of one. */
  isLoose?: true;
}

/** The days of the stops of one figure, or null when a person has to say. */
export function datesOf(stops: readonly DayStop[], upTo: UpTo | null): Dated | null {
  const placed = stops.filter(({ day }) => day !== null);
  const beside = besideOthers(stops);
  const plain =
    upTo === null ? null : stops.map((stop) => stop.day ?? lastTime(stop.yearless, upTo.day));
  const isPlain = plain !== null && (runs(plain, stops, 'on') || runs(plain, stops, 'back'));
  const said = upTo === null ? '' : `${upTo.from} says ${saidDay(upTo)}`;
  if (beside !== null) {
    if (isPlain)
      return beside.every((day, i) => day === plain[i]) ? { days: plain, because: said } : null;
    const isAhead =
      upTo !== null &&
      !upTo.isYear &&
      placed.every(({ day }) => (day ?? '') <= upTo.day) &&
      beside.some((day) => day > upTo.day);
    if (isAhead) return null;
    return {
      days: beside,
      because: besideOf(placed.at(-1), stops.length - placed.length),
    };
  }
  if (isPlain) return { days: plain, because: said };
  if (placed.length > 0 || upTo === null) return null;
  const found = inOrder(stops, (way) => {
    const from = way === 'on' ? stops.length - 1 : 0;
    return stops.map(({ yearless }, i) => (i === from ? lastTime(yearless, upTo.day) : null));
  });
  if (found === null || !isSettled(stops, found.days, upTo)) return null;
  return { days: found.days, because: said, ...(upTo.isYear ? { isLoose: true } : {}) };
}

const besideOf = (stop: Pick<DayStop, 'text' | 'cell'> | undefined, count: number): string =>
  `${count === 1 ? 'it stands' : 'they stand'} beside "${stop?.text ?? ''}" in ${stop?.cell ?? ''}`;

/** Places for days whose year nothing gives, in the order they stand in. */
function withoutYears(stops: readonly DayStop[]): string[] {
  const open = stops.map((stop) => ({ ...stop, day: null, isYear: false }));
  const known = (way: Way): (string | null)[] => {
    const from = way === 'on' ? open.length - 1 : 0;
    return open.map(({ yearless }, i) => (i === from ? lastTime(yearless, LAST_OF_NO_YEAR) : null));
  };
  const found = inOrder(open, known) ?? { days: along(open, known('on'), 'on') };
  return found.days ?? open.map(({ yearless }) => lastTime(yearless, LAST_OF_NO_YEAR));
}

/* ---- The headings of a table ---- */

/** A heading whose year was found. */
export interface YearTaken {
  text: string;
  cell: string;
  day: string;
  because: string;
  isLoose: boolean;
}

/** Headings whose year nothing gives, with what was looked at in vain. */
export interface YearsOpen {
  stops: readonly Pick<DayStop, 'text' | 'cell'>[];
  upTo: UpTo | null;
  /** They are values of a column, and stand over nothing. */
  areCells?: true;
}

export interface YearsTaken {
  taken: readonly YearTaken[];
  open: YearsOpen | null;
}
export const NO_YEARS: YearsTaken = { taken: [], open: null };

/** A month alone says when only beside a word that is known: "Sept NAV", and not "March Capital". */
function isDay(heading: Heading): boolean {
  if (heading.yearless === null) return false;
  if (heading.core === '' || knownHeading(heading) !== null) return true;
  return /\d|\b(?:quarter|qtr|half)\b/i.test(heading.text);
}

const isFilled = (table: GridTable, column: TableColumn): boolean => {
  for (const { text } of cellsUnder(table, column)) if (!isGap(text)) return true;
  return false;
};

interface ColumnStop extends DayStop {
  column: TableColumn;
}

/** The columns of one figure that name a day, from left to right. */
function stopsOf(
  table: GridTable,
  core: string,
  lacking: readonly TableColumn[],
): readonly ColumnStop[] {
  return table.columns.flatMap((column): ColumnStop[] => {
    const { text, period, yearless, isYear, flags } = column.heading;
    const { cell } = column;
    if (column.heading.core !== core || flags.has('forecast')) return [];
    if (period !== null)
      return [{ column, text, cell, day: period, yearless: period.slice(5), isYear }];
    return yearless !== null && lacking.includes(column)
      ? [{ column, text, cell, day: null, yearless, isYear: false }]
      : [];
  });
}

/** The same day in the heading of another figure, with its year: "Q3 Comments" beside "Q3 2026 NAV". */
function sameDays(
  own: readonly DayStop[],
  others: readonly Pick<ColumnStop, 'text' | 'cell' | 'day'>[],
): Dated | null {
  let first: Pick<DayStop, 'text' | 'cell'> | undefined;
  const days = own.map(({ yearless }) => {
    const same = others.filter(
      ({ day }) => day !== null && dayInYear(yearless, yearOf(day)) === day,
    );
    first ??= same[0];
    return new Set(same.map(({ day }) => day)).size === 1 ? (same[0]?.day ?? null) : null;
  });
  const known = days.flatMap((day) => day ?? []);
  return known.length === own.length ? { days: known, because: besideOf(first, own.length) } : null;
}

/** Gives the days in the headings of a table their years. */
export function withYears(
  table: GridTable,
  upTo: () => UpTo | null,
): YearsTaken & { table: GridTable } {
  const all = table.columns.filter(({ heading }) => isDay(heading));
  if (all.length === 0) return { table, taken: [], open: null };
  // A quarter with nothing under it yet is still to come, and says nothing of the others.
  const filled = all.filter((column) => isFilled(table, column));
  const lacking = filled.length > 0 ? filled : all;
  const day = upTo();
  const taken = new Map<TableColumn, YearTaken>();
  const open = new Map<TableColumn, string>();
  const take = (own: readonly ColumnStop[], days: readonly string[], found: Dated): void => {
    own.forEach(({ column, text, cell }, i) => {
      const { because, isLoose = false } = found;
      taken.set(column, { text, cell, day: days[i] ?? '', because, isLoose });
    });
  };
  const unsettled: (readonly ColumnStop[])[] = [];
  for (const core of new Set(lacking.map(({ heading }) => heading.core))) {
    const stops = stopsOf(table, core, lacking);
    const own = stops.filter((stop) => stop.day === null);
    if (own.length === 0) continue;
    const found = datesOf(stops, day);
    if (found === null) unsettled.push(own);
    else
      take(
        own,
        found.days.filter((_, i) => stops[i]?.day === null),
        found,
      );
  }
  const others = [
    ...table.columns.flatMap(({ cell, heading: { text, period, isYear, flags } }) =>
      period === null || isYear || flags.has('forecast') ? [] : [{ text, cell, day: period }],
    ),
    ...taken.values(),
  ];
  for (const own of unsettled) {
    const found = sameDays(own, others);
    if (found !== null) take(own, found.days, found);
    else {
      const days = withoutYears(own);
      own.forEach(({ column }, i) => open.set(column, days[i] ?? ''));
    }
  }
  const columns = table.columns.map((column) => {
    const value = taken.get(column)?.day ?? open.get(column);
    if (value === undefined) return column;
    return { ...column, heading: { ...column.heading, period: value, yearless: null } };
  });
  const stops = table.columns
    .filter((column) => open.has(column))
    .map(({ cell, heading: { text } }) => ({ text, cell }));
  return {
    table: { ...table, columns },
    taken: table.columns.flatMap((column) => taken.get(column) ?? []),
    open: open.size === 0 ? null : { stops, upTo: day },
  };
}

/* ---- In words ---- */

const named = ({ text, cell }: Pick<DayStop, 'text' | 'cell'>): string => `"${text}" in ${cell}`;
/** More headings than these are named by the first and the last. */
const MOST_NAMED = 4;
const listOf = (words: readonly string[]): string =>
  words.length <= MOST_NAMED ? listed(words) : `${words[0] ?? ''} to ${words.at(-1) ?? ''}`;

/** Says which years some headings were read in, and why. */
export function sayYears(taken: readonly YearTaken[]): BookFinding[] {
  return [...new Set(taken.map(({ because }) => because))].map((reason) => {
    const some = taken.filter(({ because }) => because === reason);
    const [give, are] = some.length === 1 ? ['gives', 'is'] : ['give', 'are'];
    const headings = listOf(some.map(named));
    const days = listOf(some.map(({ day }) => dateWords(day)));
    const isLoose = some.some((one) => one.isLoose);
    const check = isLoose ? ' They run over the turn of a year, so check that this is right.' : '';
    return say(
      'year_taken',
      isLoose ? 'warning' : 'note',
      `${headings} ${give} no year, and ${are} read as of ${days}, because ${reason}.${check}`,
    );
  });
}

/** Why the day of the figures is asked for, where headings name days and no year. */
export function whyNoYear({ stops: all, upTo, areCells }: YearsOpen, what = 'day'): string {
  const stops = all.filter(({ text }, i) => all.findIndex((one) => one.text === text) === i);
  const [only] = stops;
  const hint =
    upTo === null ? '' : ` ${upper(upTo.from)} says ${saidDay(upTo)}, which does not settle it.`;
  if (only !== undefined && stops.length === 1) {
    const where = areCells === true ? only.cell : `The heading in ${only.cell}`;
    return `Nothing in the file says which ${what} the figures are of. ${where} says "${only.text}" and gives no year.${hint}`;
  }
  return `Nothing in the file says of which year ${listOf(stops.map(named))} are.${hint} Give the day of the latest of them, and the others follow.`;
}

/** What is said of a figure under a heading whose year is asked for. */
export const noYearAbove = (text: string): string =>
  `"${text}" names no year. Give the day of the latest one once for the sheet.`;
