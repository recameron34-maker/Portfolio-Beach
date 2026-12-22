import type { IsoDate } from '@pb/calc';
import { datesIn, periodIn, withoutDates } from './dates.js';
import type { FoundDate, FoundPeriod } from './dates.js';
import type { Manner, ReadLine } from './lines.js';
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
    'dated',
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
}

/** "As of" is a label though it has no plain words; "(" is none. */
const nameOf = (label: string): DateName | null =>
  /[a-z]/i.test(label) ? (KNOWN.get(plainWords(label).join(' ')) ?? null) : null;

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
      const answer = own === '' || own.endsWith(':') || nameOf(withoutDates(own, [])) !== null;
      if (!answer) return;
      const label = labelBefore(lines, index, place, own);
      const name = label === null ? null : nameOf(label.text);
      if (label === null || name === null) return;
      found.push({
        name,
        label: label.text,
        date: last,
        period: (period?.start ?? null) === null ? null : period,
        words: [label],
        at: line.at,
        from: piece.from + start,
        end: piece.from + last.end,
        first: opens && { from: piece.from + opens.from, end: piece.from + opens.end },
      });
    });
  });
  return found;
}

/** The words a date answers: before it in its own cell, in the cell before, or on the line above. */
function labelBefore(
  lines: readonly ReadLine[],
  index: number,
  place: number,
  own: string,
): { at: number; text: string; from: number } | null {
  const line = lines[index];
  const piece = line?.pieces[place];
  if (line === undefined || piece === undefined) return null;
  if (own !== '') return { at: line.at, text: withoutTail(own), from: piece.from };
  const before = line.pieces[place - 1];
  if (before !== undefined && datesIn(before.text, null).length === 0) {
    if (before.amount !== null) return null;
    return { at: line.at, text: withoutTail(before.text), from: before.from };
  }
  const above = lines[index - 1];
  if (above?.line.page !== line.line.page) return null;
  const over = above.pieces.find(
    (other) => other.amount === null && other.left < piece.right && other.right > piece.left,
  );
  return over === undefined ? null : { at: above.at, text: over.text, from: over.from };
}

/** A label without the colon or the dash that leads to its answer. */
function withoutTail(text: string): string {
  let end = text.length;
  while (end > 0 && ' :-'.includes(text[end - 1] ?? '')) end -= 1;
  return text.slice(0, end);
}

/** The last day of a stretch of time or of a date. */
export const endOf = (dated: DatedLabel): IsoDate => dated.period?.end ?? dated.date.iso;
