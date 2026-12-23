import type { OtherPaper, PaperChange } from '@pb/contracts';
import { bookField } from '@pb/validation';
import { plural } from '../../lib/format.js';
import { changeText, valueText } from '../book/book.js';
import { dayOf } from './documents.js';

/*
 * How two papers about the same stand, in words (decision 0041 D39): a statement, a report or a
 * notice that came again. "This one" is the paper of the page, or the file that is looked at.
 */

/** What a paper is called that a later one replaces, in its heading and in a list. */
export const REPLACED = 'Replaced by a later one';

/** What the later one does to the figures of the earlier one: "2 figures different or new, 1 left out". */
function figuresWords({ figures }: OtherPaper): string | null {
  if (figures === null) return null;
  const { given, again, changed } = figures;
  const left = given - again;
  const said = [
    ...(changed === 0 ? [] : [`${plural(changed, 'figure')} different or new`]),
    ...(left === 0 ? [] : [`${plural(left, 'figure')} left out`]),
  ];
  return said.length === 0 ? 'the same figures' : said.join(', ');
}

/** What is known of the two, in one or two sentences. */
export function standsWords(other: OtherPaper): string {
  const { isLater, stands } = other;
  const figures = figuresWords(other);
  const such = figures === null ? '' : `: ${figures}`;
  switch (stands) {
    case 'replaced':
      return isLater ? `It replaces this one${such}.` : `It was replaced by this one${such}.`;
    case 'same':
      return 'It gives the same figures as this one, so neither replaces the other.';
    case 'waits':
      if (figures === 'the same figures')
        return 'It gives the same figures as this one, and one of the two still waits to be added.';
      return isLater
        ? `It speaks of the same and waits to be added${such}. Once it is, its figures take the place of those from here.`
        : `It spoke of the same before${such}. Once this one is added, its figures take the place of those from there. If this one is the older of the two, turn its rows down.`;
    case 'beside':
      return `Both count${such}. Neither replaces the other.`;
    case 'open':
      return figures === null
        ? 'It is of the same type and the same period, for the same investment or fund.'
        : `It speaks of the same${such}.`;
  }
}

/** The two words a list and a heading have room for; null where nothing is out of force. */
export const standsBadge = ({ isLater, stands }: OtherPaper): string | null =>
  stands === 'replaced' ? (isLater ? 'Replaces this one' : 'Replaced') : null;

/** Who said how the two stand, or null where the figures say it. */
export const saidByWords = ({ saidBy, saidAt }: OtherPaper): string | null =>
  saidAt === null ? null : `Said by ${saidBy ?? 'somebody'} on ${dayOf(saidAt)}.`;

/** Whether a person may say how the two stand: where the figures do not, or somebody said it before. */
export const mayBeSaid = ({ stands, saidAt }: OtherPaper): boolean =>
  stands === 'open' || (saidAt !== null && stands !== 'waits');

export type PaperAnswer = 'replaces' | 'replaced' | 'beside';
export const PAPER_ANSWERS: readonly { value: PaperAnswer; words: string }[] = [
  { value: 'replaces', words: 'This one replaces it' },
  { value: 'replaced', words: 'It replaces this one' },
  { value: 'beside', words: 'Both count' },
];
export const isPaperAnswer = (value: string): value is PaperAnswer =>
  PAPER_ANSWERS.some((one) => one.value === value);

/** The answer that was given, as the page of this one says it. */
export function givenAnswer({ stands, isLater }: OtherPaper): PaperAnswer | null {
  if (stands === 'beside') return 'beside';
  if (stands !== 'replaced') return null;
  return isLater ? 'replaced' : 'replaces';
}

/** What was kept, for the status line. */
export function answeredWords(title: string, answer: PaperAnswer): string {
  if (answer === 'beside') return `Kept: this one and ${title} both count.`;
  return answer === 'replaces'
    ? `Kept: this one replaces ${title}, which stays on file.`
    : `Kept: ${title} replaces this one, which stays on file.`;
}

/** What a figure is called, and what each paper gives for it. */
export function changeWords({ kind, field, earlier, later, currencies }: PaperChange): {
  label: string;
  earlier: string;
  later: string;
} {
  const said = bookField(kind, field);
  const label = said?.label ?? field;
  if (currencies.earlier !== currencies.later)
    return {
      label,
      earlier: valueText(said, earlier, currencies.earlier),
      later: valueText(said, later, currencies.later),
    };
  const { before, after } = changeText(
    { field, label, before: earlier, after: later },
    { kind, values: { currency: currencies.later } },
  );
  return { label, earlier: before, later: after };
}
