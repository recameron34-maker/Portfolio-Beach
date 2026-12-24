import { addDays, addMonths, compareIso, dateWords } from '@pb/calc';
import type { IsoDate } from '@pb/calc';
import {
  datesIn,
  isMonth,
  isMonthEnd,
  periodIn,
  placesOf,
  readBothWays,
  startOf,
  withoutDates,
} from './dates.js';
import type { FoundDate, FoundPeriod } from './dates.js';
import { datedLabels, endOf, isOverFigures } from './dated.js';
import type { DatedLabel } from './dated.js';
import type { Heading } from './headings.js';
import { titlesOf } from './kind.js';
import { readPhrase } from './labels.js';
import type { Manner, Piece, ReadLine } from './lines.js';
import type { Paper } from './paper.js';
import type { Words } from './quotes.js';
import { dateFigure, foundAt, gap } from './reading.js';
import type { Found, ReadFigure } from './reading.js';
import { withoutNote } from './scale.js';
import type { Table } from './tables.js';
import type { Concept } from './vocabulary.js';
import { plainWords } from './words.js';

/*
 * The time a paper speaks of. Statements say it in a labelled line, in the title ("for the
 * quarter ended June 30, 2026"), in the row of the closing balance or over the columns, and they
 * carry other dates beside it: the day of the letter, the day the fund was formed. The places are
 * asked in that order, and a paper that says two days is not sure.
 */

export interface PaperPeriod {
  end: IsoDate | null;
  /** The first day: as printed, or worked out from "quarter ended". Only a printed one is answered. */
  start: IsoDate | null;
  figures: { period_end: ReadFigure; period_start: ReadFigure };
}

interface Said extends Found {
  period: FoundPeriod;
  /** The first day and where it is printed, when it is. */
  first: Found | null;
}

/** How far down its first page a paper's title may reach. */
const TITLE_LINES = 25;

export function periodOf(
  paper: Paper,
  lines: readonly ReadLine[],
  tables: readonly Table[],
  manner: Manner,
): PaperPeriod {
  const dated = datedLabels(lines, manner);
  const ends = dated.filter(({ name }) => name === 'period_end');
  const labelled = ends.map((one): Titled => ({ ...ofLabel(paper, one), heading: one.heading }));
  // "Statement date: June 30, 2026" is the date of the statement and no title.
  const others = new Set(dated.filter(({ name }) => name !== 'period_end').map((one) => one.at));
  // A date behind its own label is read by it: "As of | Sep-26" is no title of September.
  const isLabelled = (at: number, piece: Piece): boolean =>
    ends.some((one) => one.at === at && one.from >= piece.from && one.end <= piece.end);
  const titled = titleLines(paper, lines, manner)
    .filter((index) => !others.has(lines[index]?.at ?? -1))
    .flatMap((line) => inTitle(paper, lines, line, manner, isLabelled));
  // The day over a column is the paper's own where nothing else says one, or says the same.
  const all = [...labelled, ...titled];
  const own = all.filter(({ heading }) => !heading);
  const said = all.filter(
    ({ heading, period }) =>
      !heading || own.length === 0 || own.some((one) => one.period.end === period.end),
  );
  const over = [
    ...overColumns(paper, lines, manner),
    ...all.filter(({ heading, period }) => heading && period.start !== null),
  ];
  // "Six months ended June 30, 2026" is not the paper's own time beside a column of the quarter.
  const short = tables.some(({ headings }) => headings.some(isShortTime));
  const stretchTo = (end: IsoDate): Said | null => {
    const stretch = sameTime(over, { start: null, end });
    const start = stretch?.period.start ?? null;
    return short && start !== null && compareIso(start, startOf(end, 3)) < 0 ? null : stretch;
  };
  const [named] = said.toSorted((a, b) => Number(b.period.exact) - Number(a.period.exact));
  // "Q2 2026" in the title is settled by "Apr-26 - Jun-26" over the columns.
  const settled =
    named?.period.exact === false
      ? (sameTime(over, named.period) ?? byItsLastDay(paper, lines, dated, named.period, manner))
      : null;
  const first = settled ?? named;
  const other = said.find(({ period }) => first !== undefined && period.end !== first.period.end);
  if (first !== undefined) {
    const why =
      other !== undefined
        ? `The paper also says "${other.quote}".`
        : first.period.other !== null
          ? readBothWays(first.period.end, first.period.other)
          : first.period.exact
            ? null
            : `The paper names the time and not the day it ends: ${dateWords(first.period.end)} is its last.`;
    const longest = [...(settled === null ? [] : [settled]), ...own].find(
      ({ period }) => period.end === first.period.end && period.start !== null,
    );
    // "Period end" beside a title of the same day is the plainer place to look it up.
    const plain = ends.find(
      (one) =>
        one.date.exact && endOf(one) === first.period.end && plainWords(one.label).length > 0,
    );
    const cited = plain === undefined ? first : ofLabel(paper, plain);
    // "As of June 30, 2026" says no more, and "(Apr-26 - Jun-26)" stands over the columns.
    const stretch = longest ?? stretchTo(first.period.end);
    // The first day of a "quarter ended" is worked out, and may be printed over the columns.
    const printed = over.find(
      (one) =>
        stretch?.first === null &&
        one.first !== null &&
        one.period.end === first.period.end &&
        one.period.start === stretch.period.start,
    );
    return answer(paper, first.period.end, cited, why, printed ?? stretch, dated);
  }
  const closing = closingDay(paper, lines, tables);
  if (closing !== null) {
    const stretch = stretchTo(closing.iso);
    return answer(paper, closing.iso, closing.found, null, stretch, dated);
  }
  const stated = dated.find(({ name, date }) => name === 'statement' && isMonthEnd(date.iso));
  if (stated !== undefined) {
    const found = foundAt(paper.lines, stated.words, stated.at, stated);
    const why = 'The paper gives this as its own date and names no period end.';
    return answer(paper, stated.date.iso, found, why, null, dated);
  }
  const told = inSentences(paper, lines, manner);
  if (told !== null) {
    const why = 'The paper says this day in a sentence and names no period end.';
    return answer(paper, told.iso, told.found, why, null, dated);
  }
  const missing = gap('The paper does not say which day its period ends.');
  return { end: null, start: null, figures: { period_end: missing, period_start: gap() } };
}

/** "This quarter" and "Current period" over a column, without the days they are. */
const isShortTime = ({ when, start }: Heading): boolean =>
  (when === 'quarter' || when === 'period' || when === 'month') && start === null;

function answer(
  paper: Paper,
  end: IsoDate,
  found: Found,
  why: string | null,
  stretch: Said | null,
  dated: readonly DatedLabel[],
): PaperPeriod {
  const begins = dated.find(({ name }) => name === 'period_start');
  const start = begins?.date.iso ?? stretch?.period.start ?? null;
  const named = stretch?.period.start ?? null;
  const first =
    begins === undefined
      ? (stretch?.first ?? null)
      : foundAt(paper.lines, begins.words, begins.at, begins);
  return {
    end,
    start,
    figures: {
      period_end: dateFigure(end, found, why),
      period_start:
        start !== null && first !== null
          ? dateFigure(start, first, null)
          : named !== null
            ? gap(`The paper names the time ended ${dateWords(end)} and not its first day.`)
            : gap(),
    },
  };
}

function ofLabel(paper: Paper, one: DatedLabel): Said {
  const { date, period, words, at, from, end } = one;
  const read = period ?? {
    start: date.start,
    end: date.iso,
    exact: date.exact,
    other: date.other,
    from: date.from,
    to: date.end,
    first: null,
  };
  // "As of: Sep-26" prints the month that a time ends in, and "Period: Sep-26" the whole of it.
  const isLast = isMonth(date) && read.first === null && !/\bperiod$/i.test(one.label);
  const whole = isLast ? { ...read, start: null } : read;
  return {
    ...foundAt(paper.lines, words, at, { from, end }),
    period: named(one.label, whole),
    first: one.first === null ? null : foundAt(paper.lines, words, at, one.first),
  };
}

/** The stretches of time over the columns: "(Apr-26 - Jun-26)", in one line or in two. */
function overColumns(paper: Paper, lines: readonly ReadLine[], manner: Manner): Said[] {
  return lines.flatMap((line, index) => {
    if (line.figures || line.prose) return [];
    return line.pieces.flatMap((piece): Said[] => {
      const upper = { at: line.at, text: piece.text, from: piece.from };
      const said =
        stretchOver(paper, upper, null, manner) ??
        stretchOver(paper, upper, wordsUnder(lines, index, piece), manner);
      return said === null ? [] : [said];
    });
  });
}

/** The words of the next line under some words, when they are the only ones there. */
function wordsUnder(
  lines: readonly ReadLine[],
  index: number,
  { left, right }: Piece,
): Words | null {
  const next = lines[index + 1];
  if (next === undefined || next.figures || next.line.page !== lines[index]?.line.page) return null;
  const [only, second] = next.pieces.filter((piece) => piece.left < right && piece.right > left);
  if (only === undefined || second !== undefined) return null;
  return { at: next.at, text: only.text, from: only.from };
}

function stretchOver(paper: Paper, upper: Words, lower: Words | null, manner: Manner): Said | null {
  const text = lower === null ? upper.text : `${upper.text} ${lower.text}`;
  const dates = datesIn(text, manner.order);
  const period = periodIn(text, manner.order);
  if (period?.exact !== true || period.start === null) return null;
  if (readPhrase(withoutDates(text, placesOf(dates, period))) === null) return null;
  const { length } = upper.text;
  // "QTD" over "(Apr-26 - Jun-26)": the lower line says it by itself.
  if (lower !== null && (period.first === null || period.first.from > length)) return null;
  // A day whose year stands on the second line is looked up where it begins.
  const at = ({ from, end }: { from: number; end: number }): Found => {
    const [words, shift] = lower !== null && from > length ? [lower, length + 1] : [upper, 0];
    const place = { from: from - shift, end: Math.min(end - shift, words.text.length) };
    return foundAt(paper.lines, [], words.at, {
      from: words.from + place.from,
      end: words.from + place.end,
    });
  };
  const last = lower === null ? undefined : dates[dates.length - 1];
  return {
    ...at(last ?? { from: 0, end: text.length }),
    period,
    first: period.first && at(period.first),
  };
}

/** The stretch over the columns that ends with a time and starts with it, or else the shortest. */
function sameTime(
  over: readonly Said[],
  { start, end }: Pick<FoundPeriod, 'start' | 'end'>,
): Said | null {
  // "(Mar-21 - Jun-26)" is the time since inception, and no paper is for that.
  const same = over.filter(
    ({ period }) => period.end === end && compareIso(period.start ?? '', yearBefore(end)) >= 0,
  );
  const shortest = same.toSorted((a, b) => compareIso(b.period.start ?? '', a.period.start ?? ''));
  return same.find(({ period }) => period.start === start) ?? shortest[0] ?? null;
}

const yearBefore = (end: IsoDate): IsoDate => addMonths(addDays(end, 1), -12);

/**
 * "Q2 2026" ends in June, or when the company's own second quarter does. The date of the report
 * says which, and so does "LTM Jun-26" or "June 30, 2026" over a column of figures.
 */
function byItsLastDay(
  paper: Paper,
  lines: readonly ReadLine[],
  dated: readonly DatedLabel[],
  period: FoundPeriod,
  manner: Manner,
): Said | null {
  const { end } = period;
  if (isMonth({ ...period, iso: end })) return null;
  const isLast = (date: FoundDate): boolean =>
    date.iso === end && date.other === null && (date.exact || isMonth(date));
  const stated = dated.find(({ name, date }) => name === 'statement' && isLast(date));
  const over = lines.flatMap((line, index) =>
    line.figures || line.prose
      ? []
      : line.pieces.flatMap((piece) => {
          const isDay = datesIn(piece.text, manner.order).some(isLast);
          return isDay && isOverFigures(lines, index, piece) ? [{ at: line.at, ...piece }] : [];
        }),
  );
  const [found] = stated === undefined ? over : [stated];
  if (found === undefined) return null;
  const words = stated?.words ?? [];
  return {
    ...foundAt(paper.lines, words, found.at, found),
    period: { ...period, exact: true },
    first: null,
  };
}

/** "Quarter ended: June 30, 2026": the label says how long the time is. */
function named(label: string, period: FoundPeriod): FoundPeriod {
  if (period.start !== null) return period;
  const read = periodIn(`${label.replace(/\bend\b/i, 'ended')} ${period.end}`, null);
  return { ...period, start: read?.start ?? null };
}

/**
 * The lines a title can stand on: the first of the paper that hold no running text, and not two
 * dates side by side, which are the headings of columns.
 */
function titleLines(paper: Paper, lines: readonly ReadLine[], manner: Manner): number[] {
  const page = lines[0]?.line.page;
  // A title with a long name in it is as long as a line of running text.
  const titles = new Set(titlesOf(paper).map(({ at }) => at));
  return lines.flatMap((line, index) => {
    const dates = line.pieces.flatMap(({ text }) => {
      const found = datesIn(text, manner.order);
      return found.length === 0 ? [] : [{ found, bare: withoutDates(text, found).trim() === '' }];
    });
    const plain = !line.prose || titles.has(line.at);
    const title = index < TITLE_LINES && line.line.page === page && plain;
    // "Q2 2026 | June 30, 2026" is one time said in two ways.
    const [one, two] = dates.map(({ found, bare }) => (bare ? found[0] : undefined));
    const twice = dates.length === 2 && one?.iso === two?.iso && one?.exact !== two?.exact;
    return title && (dates.length < 2 || twice) ? [index] : [];
  });
}

/** Words that lead to the day a paper is for. */
const LEADS =
  /\b(?:as (?:of|at)|close of business(?: on)?|ended|ending|q\/?e|(?:year|quarter)[ -]to[ -]date|[yq]td|for the (?:period|quarter|month|year)(?: from)?|through)[\s:]*$/i;
/** The words a title is made of beside its date. */
const TITLES =
  /\b(?:statements?|reports?|reporting|summary|review|update|letter|financials?|quarterly|valuation|nav|overview|snapshot|(?:fact|tear) ?sheet|highlights|schedule|presentation|profile|results|commentary)\b/i;
/** Words that make a date the date of something else. */
const ELSEWHERE =
  /\b(?:agreement|dated|inception|formed|formation|commenced|commencement|closing|commitment (?:date|period)|investment (?:date|period)|term|since|prior|previous|due|payable|prepared|issued|printed|generated|page|amended)\b/i;

/** A time a title names, or the heading of a column: one says more of the paper than the other. */
interface Titled extends Said {
  heading: boolean;
}

/** The period a line of the title names, if it names one. */
function inTitle(
  paper: Paper,
  lines: readonly ReadLine[],
  index: number,
  manner: Manner,
  isLabelled: (at: number, piece: Piece) => boolean,
): Titled[] {
  const line = lines[index];
  if (line === undefined) return [];
  return line.pieces.flatMap((piece): Titled[] => {
    if (isLabelled(line.at, piece)) return [];
    const lead = leadAbove(lines, index, piece, manner);
    const text = lead === null ? piece.text : `${lead.text} ${piece.text}`;
    const period = periodIn(text, manner.order);
    if (period === null || ELSEWHERE.test(text)) return [];
    const without = (words: string): string =>
      withoutDates(words, placesOf(datesIn(words, manner.order), period));
    // "30-Sep-24" in a row of figures is the day of an investment, and no title.
    const alone = !line.figures && saysNoDay(without(text).trim(), period.first !== null);
    const lone = alone && (!period.exact || isMonthEnd(period.end));
    const asked = LEADS.test(without(text.slice(0, period.to)));
    if (!lone && !asked && !(TITLES.test(text) && (!period.exact || isMonthEnd(period.end))))
      return [];
    const words = [
      ...(lead === null ? [] : [lead]),
      { at: line.at, text: piece.text, from: piece.from },
    ];
    const shift = lead === null ? 0 : lead.text.length + 1;
    const until = (end: number): Found =>
      foundAt(paper.lines, words, line.at, { from: piece.from, end: piece.from + end - shift });
    // "April 1, 2026 to June 30, 2026": a first day of its own stands in the text.
    const start = period.first && until(period.first.end);
    const heading = isOverFigures(lines, index, piece);
    return [{ ...until(period.to), period, first: start, heading }];
  });
}

const AS_OF = /\bas (?:of|at)\s*$/i;
/** "Please find below your account as of June 30, 2026": the one month's end that sentences lead to. */
function inSentences(
  paper: Paper,
  lines: readonly ReadLine[],
  manner: Manner,
): { iso: IsoDate; found: Found } | null {
  const days = lines.flatMap(({ prose, pieces, at }) =>
    pieces.flatMap(({ text, from }) =>
      datesIn(prose ? text : '', manner.order).flatMap((date) => {
        const before = text.slice(0, date.from);
        const lead = AS_OF.exec(before);
        const isIt = date.exact && date.other === null && isMonthEnd(date.iso);
        return lead !== null && isIt && !ELSEWHERE.test(before)
          ? [{ iso: date.iso, at, from: from + lead.index, end: from + date.end }]
          : [];
      }),
    ),
  );
  const [first] = days;
  if (first === undefined || days.some(({ iso }) => iso !== first.iso)) return null;
  return { iso: first.iso, found: foundAt(paper.lines, [], first.at, first) };
}

/** What stands beside the day of a paper and names no other: how final its figures are, and for whom. */
const ASIDE = new Set(
  plainWords(
    'all amounts figures values shown stated expressed presented reported except unless otherwise noted ' +
      'unaudited audited reviewed preliminary provisional estimated estimate final draft confidential ' +
      'monday tuesday wednesday thursday friday saturday sunday',
  ),
);
/** What leads to a first day and a last one: "Period from April 1, 2026 to June 30, 2026". */
const FROM_TO = new Set(
  plainWords('from between period quarter statement reporting covering activity'),
);
/** Whether the words beside a day are such, or the unit of the figures: "June 30, 2026 ($ in thousands)". */
function saysNoDay(rest: string, isStretch: boolean): boolean {
  return plainWords(withoutNote(rest).rest).every(
    (word) => ASIDE.has(word) || (isStretch && FROM_TO.has(word)),
  );
}

/** Words on the line above that lead to a date alone on its own line. */
function leadAbove(
  lines: readonly ReadLine[],
  index: number,
  piece: Piece,
  manner: Manner,
): { at: number; text: string; from: number } | null {
  if (withoutDates(piece.text, datesIn(piece.text, manner.order)).trim() !== '') return null;
  const above = lines[index - 1];
  if (above?.line.page !== lines[index]?.line.page) return null;
  const over = above?.pieces.find(({ left, right }) => left < piece.right && right > piece.left);
  if (above === undefined || over === undefined || !LEADS.test(over.text)) return null;
  return { at: above.at, text: over.text, from: over.from };
}

/** What stands at a day or runs to one, so that the last of its columns is of the paper's own time. */
const TIMED: ReadonlySet<Concept> = new Set<Concept>([
  'balance',
  'revenue',
  'ebitda',
  'adjusted_ebitda',
  'net_debt',
  'gross_debt',
  'enterprise_value',
  'total_equity',
  'fund_cost',
  'fund_fair_value',
]);
const isTimed = (name: Heading['name']): boolean => name !== null && TIMED.has(name.concept);

/** The latest day such a figure is put at, in its own row or over its column. */
function closingDay(
  paper: Paper,
  lines: readonly ReadLine[],
  tables: readonly Table[],
): { iso: IsoDate; found: Found } | null {
  let best: { iso: IsoDate; found: Found } | null = null;
  const offer = (iso: IsoDate | null, found: () => Found): void => {
    if (iso !== null && (best === null || compareIso(iso, best.iso) > 0))
      best = { iso, found: found() };
  };
  for (const table of tables)
    for (const row of table.rows) {
      const { name, asOf, text } = row.label;
      const last = row.parts.at(-1);
      const under = row.figures.some(
        ({ heading }) => heading.basis === null && isTimed(heading.name),
      );
      // "Q3 2026" is the time of the figure it has under "Closing balance".
      const isTime = name === null && readPhrase(withoutDates(text, datesIn(text, null))) !== null;
      if (last !== undefined && (isTimed(name) || (under && isTime)))
        offer(asOf, () =>
          foundAt(paper.lines, row.parts, last.at, {
            from: last.from,
            end: last.from + last.text.length,
          }),
        );
      for (const { heading } of row.figures)
        if (heading.basis === null && (isTimed(name) || isTimed(heading.name)))
          offer(heading.asOf, () => overColumn(paper, lines, table, heading.asOf));
    }
  return best;
}

/** Where the day over a column is printed. */
function overColumn(
  paper: Paper,
  lines: readonly ReadLine[],
  table: Table,
  day: IsoDate | null,
): Found {
  // "June 30," stands over a year of its own, which may be over several columns.
  for (const year of ['', ` ${day?.slice(0, 4) ?? ''}`])
    for (const line of lines) {
      if (line.line.page !== table.page || line.figures) continue;
      for (const { text, from } of line.pieces)
        if (datesIn(`${text}${year}`, null).some(({ iso }) => iso === day))
          return foundAt(paper.lines, [], line.at, { from, end: from + text.length });
    }
  return { page: table.page, quote: '' };
}
