import type { ConvertedFigure, WeeklyIssueDetail, WeeklyReport } from '@pb/contracts';
import { rowLacks, setLacks } from '../../lib/currency-words.js';
import type { Lack } from '../../lib/currency-words.js';
import { notCalculable, NOTHING_SAID_RECEIVED, openNote } from '../../lib/value-words.js';

/*
 * Why a sum of the weekly report is open. The report gives its sums and the lines under them, so
 * the reason is counted from those lines: how many show nothing for the figure the sum adds up.
 * The report's footnotes name them.
 */

type Schedule = NonNullable<(WeeklyReport | WeeklyIssueDetail['report'])['schedule']>;
/** Positions of the schedule, each with its own figures. */
export type ScheduleLines = readonly Schedule[number]['lines'][number][];

/** What a sum adds up, with the words for a line that has none of it. */
const LACKS = {
  invested: 'no figure for what was paid in',
  distributions: NOTHING_SAID_RECEIVED,
  nav: 'no Locked valuation',
} as const;
type Summed = keyof typeof LACKS;
/** What the figure is called where another currency leaves it open (docs/08 rule 19.6). */
const CONVERTED_AS = {
  invested: 'paid_in',
  distributions: 'received',
  nav: 'value',
} as const satisfies Record<Summed, ConvertedFigure>;
type Sums = Readonly<Record<Summed, string | null>>;

/** In the order the report shows them. */
const SUMMED = ['invested', 'distributions', 'nav'] as const;

/** The lines that have none of it at all: one known in its own currency alone is not among them. */
const lacking = (lines: ScheduleLines, of: Summed): Lack => {
  const { day, rate } = rowLacks(lines, CONVERTED_AS[of]);
  return { n: lines.filter((line) => line[of] === null).length - day.n - rate.n, what: LACKS[of] };
};

/** Every line of a schedule, whichever vehicle holds it. */
export const allLines = (schedule: Schedule | undefined): ScheduleLines =>
  (schedule ?? []).flatMap((v) => v.lines);

/** The reason in a sum's own cell; undefined where the lines do not give one. */
export function openSum(lines: ScheduleLines, of: Summed): string | undefined {
  const { day, rate } = rowLacks(lines, CONVERTED_AS[of]);
  return notCalculable(openNote(lines.length, [lacking(lines, of), day, rate]));
}

/** The reason in the cell of a multiple over the sums: that of the first of them that is open. */
export function openMultiple(lines: ScheduleLines, sums: Sums): string | undefined {
  const of = SUMMED.find((sum) => sums[sum] === null);
  return of === undefined ? undefined : openSum(lines, of);
}

/** The line under the report's own figures; null when each of them is there. */
export function openFiguresNote(lines: ScheduleLines, sums: Sums): string | null {
  const open = SUMMED.filter((of) => sums[of] === null);
  if (open.length === 0) return null;
  // The exchange rates the lines wait for are said once, whichever of the figures waits.
  const { day, rate } = setLacks(lines);
  const note = openNote(lines.length, [...open.map((of) => lacking(lines, of)), day, rate]);
  if (note === null) return null;
  return lines.length === 1 ? `${note}.` : `${note}. The footnotes say which.`;
}
