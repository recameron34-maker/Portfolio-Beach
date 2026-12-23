import { compareIso } from '@pb/calc';
import type { IsoDate } from '@pb/calc';
import { datesIn, periodIn, withoutDates } from './dates.js';
import type { DayOrder, FoundDate, FoundPeriod } from './dates.js';
import { labelKey } from './labels.js';
import type { Manner, Piece, ReadLine } from './lines.js';
import { plainWords } from './words.js';

/*
 * The dates a paper labels. "Due date: July 15, 2026" may be one text, two cells, or a label over
 * its date, and the label decides which date it is: a paper carries its own date, the day money
 * is due, the day its period ends and the day a fund was formed, all written alike.
 */

export type DateName = 'period_end' | 'period_start' | 'statement' | 'notice' | 'due' | 'other';

const NAMES: Readonly<Record<DateName, readonly string[]>> = {
  period_end: [
    'period end',
    'period end date',
    'period ended',
    'period ending',
    'period',
    'for the period',
    'for the period ended',
    'reporting period',
    'reporting period end',
    'reporting date',
    'statement period',
    'accounting period',
    'accounting date',
    'quarter',
    'quarter end',
    'quarter ended',
    'quarter ending',
    'for the quarter ended',
    'for the quarter ending',
    'for the three months ended',
    'for the year ended',
    'year ended',
    'as of',
    'as at',
    'as of date',
    'statement as of',
    'report as of',
    'data as of',
    'valuation date',
    'valuation as of',
    'nav date',
    'nav as of',
    'balance sheet date',
    'measurement date',
    'qe',
    'q/e',
    'close of business',
  ],
  period_start: [
    'period start',
    'period start date',
    'period beginning',
    'period begin',
    'current period start',
    'start of period',
    'beginning of period',
  ],
  statement: ['statement date', 'date of statement', 'report date', 'date of report', 'date'],
  notice: [
    'notice date',
    'date of notice',
    'date of this notice',
    'notice issued',
    'notice issue date',
    'notification date',
    'date notified',
    'issue date',
    'issued',
    'issued on',
    'date issued',
    'date of issue',
    'letter date',
    'date of letter',
    'announcement date',
    'date sent',
    'sent on',
    'dated',
    'notice dated',
    'capital call notice date',
    'distribution notice date',
    'call notice date',
  ],
  due: [
    'due date',
    'date due',
    'due',
    'due by',
    'due on',
    'due on or before',
    'payment due',
    'payment due date',
    'payment due by',
    'payment due on',
    'date payment is due',
    'date notice is due',
    'capital call due date',
    'capital contribution due date',
    'contribution due date',
    'funds due',
    'funds due by',
    'funding date',
    'funding due date',
    'funding deadline',
    'payment deadline',
    'settlement date',
    'payment date',
    'date of payment',
    'expected payment date',
    'value date',
    'wire date',
    'drawdown date',
    'date of drawdown',
    'payable date',
    'payable on',
    'payable by',
    'distribution date',
    'date of distribution',
    'distribution payment date',
  ],
  other: [
    'inception date',
    'inception',
    'inception start',
    'commitment date',
    'initial closing',
    'initial closing date',
    'first closing',
    'final closing',
    'final closing date',
    'final close',
    'closing date',
    'commencement of operations',
    'current year start',
    'investment date',
    'initial investment date',
    'investment period end date',
    'fund termination date',
    'term end',
    'previous statement',
    'prior statement date',
  ],
};
const KNOWN: ReadonlyMap<string, DateName> = new Map(
  Object.entries(NAMES).flatMap(([name, labels]) =>
    labels.map((label) => [plainWords(label).join(' '), name as DateName] as const),
  ),
);

export interface DatedLabel {
  name: DateName;
  /** The label as printed. */
  label: string;
  date: FoundDate;
  /** The stretch of time, when the label is answered with one: "April 1 to June 30, 2026". */
  period: FoundPeriod | null;
  /** The label's words and the date's place, for a quote. */
  words: { at: number; text: string; from: number }[];
  at: number;
  from: number;
  end: number;
  /** Where the first day of the stretch stands, when it is printed. */
  first: { from: number; end: number } | null;
  /** Its words are the heading of a column: "Current quarter" beside the day over the next one. */
  heading: boolean;
}

/** "As of date" has no plain word but "date", which by itself is the day of the paper. */
const AS_OF = /^\W*as[\s-]+(?:of|at)(?:[\s-]+date)?\W*$/i;
/** "As of" is a label though it has no plain words; "(" is none. */
function nameOf(label: string, { order, called }: Manner): DateName | null {
  const meant = called.size === 0 ? undefined : called.get(labelKey(label, order));
  if (meant === undefined && AS_OF.test(label)) return 'period_end';
  const words = meant ?? label;
  return /[a-z]/i.test(words) ? (KNOWN.get(plainWords(words).join(' ')) ?? null) : null;
}

export function datedLabels(lines: readonly ReadLine[], manner: Manner): DatedLabel[] {
  const found: DatedLabel[] = [];
  lines.forEach((line, index) => {
    line.pieces.forEach((piece, place) => {
      if (piece.amount !== null && !/[-/. ]/.test(piece.text)) return;
      const dates = datesIn(piece.text, manner.order);
      const [first] = dates;
      const last = dates[dates.length - 1];
      if (first === undefined || last === undefined) return;
      const period = periodIn(piece.text, manner.order);
      const start = Math.min(first.from, period?.from ?? first.from);
      const opens = period?.first ?? null;
      const own = piece.text.slice(0, start).trim();
      const isLabel = (): boolean => nameOf(withoutDates(own, []), manner) !== null;
      const answer = own === '' || own.endsWith(':') || isLabel();
      if (!answer) return;
      const label = labelBefore(lines, index, place, own);
      const name = label === null ? null : nameOf(label.text, manner);
      if (label === null || name === null) return;
      if (name.startsWith('period') && !isOwnTime(piece, label, manner.order)) return;
      found.push({
        name,
        label: label.text,
        date: last,
        period: (period?.start ?? null) === null ? null : period,
        words: [{ at: label.at, text: label.text, from: label.from }],
        at: line.at,
        from: piece.from + start,
        end: piece.from + last.end,
        first: opens && { from: piece.from + opens.from, end: piece.from + opens.end },
        heading: isOverFigures(lines, index, label.place ?? piece),
      });
      if (name === 'due' && label.at !== line.at)
        found.push(...dueUnder(lines, index, piece, manner));
    });
  });
  return found;
}

/** The other days down the column under "Due date", where the money is due on more than one. */
const dueUnder = (
  lines: readonly ReadLine[],
  index: number,
  first: Piece,
  manner: Manner,
): DatedLabel[] =>
  linesUnder(lines, index, first).flatMap(({ at, time }) => {
    const [date] = datesIn(time.text, manner.order);
    if (date === undefined) return [];
    const [from, end] = [time.from + date.from, time.from + date.end];
    return [
      {
        name: 'due',
        label: '',
        date,
        period: null,
        words: [],
        at,
        from,
        end,
        first: null,
        heading: false,
      },
    ];
  });

/** Whether a piece holds a date and no words: "June 30, 2026", "Q2'26". */
function isDate(piece: Piece | undefined): boolean {
  if (piece === undefined) return false;
  const dates = datesIn(piece.text, null);
  return dates.length > 0 && !/\p{L}/u.test(withoutDates(piece.text, dates));
}

const overlaps = (a: Piece, b: Piece): boolean => a.left < b.right && a.right > b.left;

/** How many lines a heading may have below the one that is asked about. */
const HEADINGS_BELOW = 3;

/** Whether some words are the heading of a column. */
export const isOverFigures = (lines: readonly ReadLine[], index: number, heading: Piece): boolean =>
  figureUnder(lines, index, heading) !== null;

/** The first figure under some words that are the heading of a column: the name of its row stands to the left. */
export function figureUnder(
  lines: readonly ReadLine[],
  index: number,
  heading: Piece,
): Piece | null {
  const own = lines[index];
  const next = lines
    .slice(index + 1, index + 2 + HEADINGS_BELOW)
    .find((line) => line.figures || line.prose);
  if (next?.line.page !== own?.line.page || next === undefined || next.prose) return null;
  const [first] = next.pieces;
  if (first?.amount !== null || first.right >= heading.left) return null;
  return next.pieces.find((piece) => piece.amount !== null && overlaps(piece, heading)) ?? null;
}

/** The words a date answers, and the dates beside it that answer the same words. */
interface Label {
  at: number;
  text: string;
  from: number;
  beside: readonly Piece[];
  /** Where they stand, when that is on the date's own line and not in its own text. */
  place?: Piece;
}

/** Before the date in its own cell, in the cell before, or on the line above. */
function labelBefore(
  lines: readonly ReadLine[],
  index: number,
  place: number,
  own: string,
): Label | null {
  const line = lines[index];
  const piece = line?.pieces[place];
  if (line === undefined || piece === undefined) return null;
  if (own !== '') return { at: line.at, text: withoutTail(own), from: piece.from, beside: [] };
  let first = place;
  while (isDate(line.pieces[first - 1])) first -= 1;
  let last = place;
  while (isDate(line.pieces[last + 1])) last += 1;
  const before = line.pieces[first - 1];
  if (before !== undefined && datesIn(before.text, null).length === 0) {
    if (before.amount !== null) return null;
    const beside = line.pieces.slice(first, last + 1).filter((other) => other !== piece);
    return {
      at: line.at,
      text: withoutTail(before.text),
      from: before.from,
      beside,
      place: before,
    };
  }
  const above = lines[index - 1];
  if (above?.line.page !== line.line.page) return null;
  const labelOf = (date: Piece): Piece | undefined =>
    above.pieces.find((other) => other.amount === null && overlaps(other, date));
  const over = labelOf(piece);
  // "Statement date | June 30, 2026" has its answer beside it.
  if (over === undefined || isDate(above.pieces[above.pieces.indexOf(over) + 1])) return null;
  const beside = line.pieces.filter(
    (other) => other !== piece && isDate(other) && [over, undefined].includes(labelOf(other)),
  );
  const listed = timesUnder(lines, index, piece);
  return { at: above.at, text: over.text, from: over.from, beside: [...beside, ...listed] };
}

/** "Q2 2026" and "Q3 2026" under the "Q1 2026" that names a row of figures. */
const timesUnder = (lines: readonly ReadLine[], index: number, first: Piece): Piece[] =>
  linesUnder(lines, index, first).map(({ time }) => time);

/** The times down a column from the first one, on the rows of figures they name. */
function linesUnder(
  lines: readonly ReadLine[],
  index: number,
  first: Piece,
): { at: number; time: Piece }[] {
  const out: { at: number; time: Piece }[] = [];
  const page = lines[index]?.line.page;
  for (const { at, line, figures, pieces } of lines.slice(index)) {
    const time = pieces.find(
      (piece) => overlaps(piece, first) && datesIn(piece.text, null).length > 0,
    );
    if (time === undefined || !figures || line.page !== page) break;
    if (time !== first) out.push({ at, time });
  }
  return out;
}

/** Words that ask for a time. "Valuation" before several dates is the name of their table. */
const ASKS = /\b(?:ended|ending|end|as (?:of|at)|start|date|period|quarter)\b/i;

/**
 * "Quarter ended | June 30, 2026 | March 31, 2026": the paper's own time is the latest of them. So
 * it is of the times down a column under "Period", where the last has another one over it.
 */
function isOwnTime(piece: Piece, { text, beside }: Label, order: DayOrder | null): boolean {
  if (beside.length === 0) return true;
  const end = ({ text }: Piece): string => periodIn(text, order)?.end ?? '';
  return ASKS.test(text) && beside.every((other) => compareIso(end(other), end(piece)) <= 0);
}

/** A label without the colon or the dash that leads to its answer. */
export function withoutTail(text: string): string {
  let end = text.length;
  while (end > 0 && ' :-'.includes(text[end - 1] ?? '')) end -= 1;
  return text.slice(0, end);
}

/** The last day of a stretch of time or of a date. */
export const endOf = (dated: DatedLabel): IsoDate => dated.period?.end ?? dated.date.iso;
