import { daysBetween } from '@pb/calc';
import { datesIn, readBothWays } from './dates.js';
import type { DayOrder, FoundDate } from './dates.js';
import { doubt } from './draft.js';
import type { Draft } from './draft.js';
import type { Fact } from './facts.js';
import { dueInProse } from './prose.js';
import { shortened } from './quotes.js';
import { dateFigure, foundAt, gap } from './reading.js';
import type { Found, ReadFigure } from './reading.js';
import type { Sheet } from './sheet.js';

/* The two days of a notice: when it was sent, and when the money is due. */

/** A day the paper gives, with where. */
interface Day extends Found {
  date: FoundDate;
}

export function readDays(sheet: Sheet, amounts: readonly Fact[], draft: Draft): void {
  const { dated, paper, lines, manner } = sheet;
  const labelled = (name: 'notice' | 'due' | 'statement'): Day[] =>
    dated
      .filter((one) => one.name === name)
      .map((one) => ({ date: one.date, ...foundAt(paper.lines, one.words, one.at, one) }));
  const notices = labelled('notice');
  const own = notices.length > 0 ? notices : labelled('statement');
  const head = own.length > 0 ? null : dayAtTheHead(sheet);
  const { figures } = draft;
  figures.notice_date =
    head === null
      ? dayFigure(own)
      : dayFigure([head], 'It stands at the head of the paper without a label.');
  const due = labelled('due');
  // "Notice date: July 1, 2026" under a title is a field, and ends no sentence of the lines over it.
  const fields = new Set(dated.map(({ at }) => at));
  const sentences = lines.filter(({ at, prose }) => prose || !fields.has(at));
  figures.due_date = dayFigure([
    ...(due.length > 0 ? due : dueInLabels(amounts)),
    ...dueInProse(sentences, manner).map(({ date, found }): Day => ({ date, ...found })),
  ]);
  checkOrder(draft);
}

/** One answer from every day a paper gives for one thing. */
function dayFigure(days: readonly Day[], lead: string | null = null): ReadFigure {
  const [first] = days;
  if (first === undefined) return gap();
  const { date } = first;
  const other = days.find((day) => day.date.iso !== date.iso);
  const why = [
    other === undefined ? null : `The paper also says "${other.quote}".`,
    date.other === null ? null : readBothWays(date.iso, date.other),
    date.exact ? null : 'The paper names no day of the month.',
    lead,
  ].filter((one) => one !== null);
  return dateFigure(date.iso, first, why.length === 0 ? null : why.join(' '));
}

/** "Amount due July 15, 2026" gives the day in the label of the amount. */
const dueInLabels = (amounts: readonly Fact[]): Day[] =>
  amounts.flatMap(({ label: { asOf, text }, found: { page } }) =>
    asOf !== null && /\b(?:due|payable|by|on)\b/i.test(text)
      ? [
          {
            date: { iso: asOf, start: null, exact: true, other: null, from: 0, end: text.length },
            page,
            quote: shortened(text),
          },
        ]
      : [],
  );

/** How far down a letter its own date may stand. */
const HEAD_LINES = 12;

/** "Luxembourg, " before the date of a letter: a place of up to three words. */
const PLACE = /^\p{Lu}[\p{L}.'-]*(?: \p{Lu}[\p{L}.'-]*){0,2}, ?(?=\d|\p{Lu}\p{Ll}+\.? \d)/u;

/** The day alone in a corner of the head of a letter. */
function dayAtTheHead({ lines, manner, dated }: Sheet): Day | null {
  const page = lines[0]?.line.page;
  const labelled = new Set(dated.map(({ at }) => at));
  for (const { line, prose, at } of lines.slice(0, HEAD_LINES)) {
    if (line.page !== page || prose) return null;
    if (labelled.has(at)) continue;
    for (const { text } of line.cells) {
      const date = wholeDay(text.slice(PLACE.exec(text)?.[0].length ?? 0), manner.order);
      if (date !== null) return { date, page: line.page, quote: shortened(text) };
    }
  }
  return null;
}

function wholeDay(text: string, order: DayOrder | null): FoundDate | null {
  const [date] = datesIn(text, order);
  return date?.exact === true && date.from === 0 && date.end === text.length ? date : null;
}

/** Money is due on the day of its notice or later. */
function checkOrder(draft: Draft): void {
  const { notice_date: notice, due_date: due } = draft.figures;
  if (!notice?.value || !due?.value) return;
  const days = daysBetween(notice.value, due.value);
  const many = `${String(Math.abs(days))} ${Math.abs(days) === 1 ? 'day' : 'days'}`;
  draft.checks.push({
    name: 'Due date after notice date',
    agrees: days >= 0,
    says:
      days >= 0
        ? `The money is due ${many} after the date of the notice.`
        : `The due date is ${many} before the date of the notice.`,
  });
  if (days < 0) doubt(draft, ['notice_date', 'due_date'], 'It is due before the notice is dated.');
}
