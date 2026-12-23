import type { PaperKind } from '@pb/contracts';
import type { RememberedLabel } from '@pb/statements';
import { PAPER_KINDS } from '@pb/statements';
import { bookField } from '@pb/validation';
import type { BookFieldType } from '@pb/validation';
import { fmtDate } from '../common/dates.js';
import { fmtAmount, fmtShare, plural } from '../common/format.js';
import { BOOK_KIND_OF } from './load.js';
import type { TrialOutcome } from './trial.js';

/*
 * What is said of a label of a manager's papers (docs/18 section 29): the words for a kind of paper
 * and a field, and why a label is not remembered. A paper is named only to whoever may open it.
 */

/** "Capital account statement", as the review of a paper calls it. */
export const paperLabel = (kind: PaperKind): string => PAPER_KINDS[kind].label;

/** A field as its form calls it. */
export const fieldOf = (kind: PaperKind, key: string): { key: string; label: string } => ({
  key,
  label: bookField(BOOK_KIND_OF[kind], key)?.label ?? key,
});

const WRITTEN: Readonly<Partial<Record<BookFieldType, (value: string) => string>>> = {
  amount: fmtAmount,
  signed: fmtAmount,
  percent: fmtShare,
  multiple: (value) => `${value}x`,
  date: fmtDate,
  quarter_end: fmtDate,
};
function written(kind: PaperKind, field: string, value: string): string {
  const type = bookField(BOOK_KIND_OF[kind], field)?.type;
  return (type === undefined ? undefined : WRITTEN[type])?.(value) ?? `"${value}"`;
}

/**
 * Why a label is not used: the newest paper it would read otherwise, with the figure that was
 * approved and the one it would give, and how many more there are.
 */
export function readsOtherwise(
  { label, paperKind }: RememberedLabel,
  wrong: TrialOutcome['wrong'],
  start: 'is not remembered' | 'cannot be put in use',
): string {
  const [named, ...others] = wrong.filter(({ paper }) => paper.mayOpen);
  const hidden = wrong.length - others.length - (named === undefined ? 0 : 1);
  const theirs = `${plural(hidden, 'paper')} of this manager that you may not open`;
  if (named === undefined)
    return `"${label}" ${start}: ${theirs} would be read otherwise than it was approved.`;
  const { field, page, approved, read } = named.tried;
  const where = `${named.paper.file.fileName}${page === null ? '' : `, page ${String(page)}`}`;
  const instead =
    read === null
      ? 'would not be read any more'
      : `would be read as ${written(paperKind, field, read)}`;
  return [
    `"${label}" ${start}: a paper on record would be read otherwise than it was approved.`,
    `In ${where}, "${fieldOf(paperKind, field).label}" was approved as ${written(paperKind, field, approved)} and ${instead}.`,
    ...(others.length === 0 ? [] : [`So it is on ${plural(others.length, 'other paper')}.`]),
    ...(hidden === 0 ? [] : [`So it is on ${theirs}.`]),
  ].join(' ');
}

export const LABEL_REFUSALS = {
  notFound: 'No such label',
  noFile: 'No such file',
  noRow: 'No such row of a paper is on record. A label is remembered once its figure is approved.',
  notByHand: 'Nobody gave this by hand: it is read here by itself.',
  noManager:
    'The record does not say who manages this investment, so nothing can be remembered for its manager. Say who does on the page of the investment first.',
  notKept: 'This paper is not kept, so it cannot be read again and nothing is remembered from it.',
  gone: 'This paper cannot be read again, so nothing is remembered from it.',
  readAlready: 'It is read here by itself by now, so there is nothing to remember.',
  tooLong: 'What stands beside it is a sentence and not a label. It has to be given by hand again.',
  noOtherName:
    'Nothing else on the paper says whose it is, so a label for this name would never be looked for. It has to be given by hand again.',
  live: (label: string, manager: string): string =>
    `"${label}" is remembered for the papers of ${manager} already, or waits for an approver.`,
  raced: 'This label was changed at the same moment. Open the page again.',
} as const;
