import { useCallback } from 'react';
import type { BookRow, BookSheet } from '@pb/contracts';
import { bookField } from '@pb/validation';
import { joinList } from '../../lib/format.js';
import { answersTo } from './answers.js';
import {
  count,
  EFFECT_WORDS,
  isAskedAbove,
  isAskedBy,
  isFromAnswer,
  isWordAsked,
  rowsText,
  STANDING_WORDS,
  standingOf,
} from './book.js';
import type { Standing } from './book.js';

/** One way to look at the rows: those whose state is this. */
export interface RowView {
  key: string;
  label: string;
  of: (row: BookRow) => boolean;
}

/** Shows some of the rows: those of a view, or of a question that names them. */
export type ShowRows = (view: string, rows?: readonly Pick<BookRow, 'sheet' | 'row'>[]) => void;

/** The rows a question named, wherever they stand once the file is read again. */
export const NAMED_ABOVE = 'named-above';
export function namedAbove(rows: readonly Pick<BookRow, 'sheet' | 'row'>[]): RowView {
  const places = new Set(rows.map(({ sheet, row }) => `${row}|${sheet}`));
  return {
    key: NAMED_ABOVE,
    label: 'From the question',
    of: ({ sheet, row }) => places.has(`${row}|${sheet}`),
  };
}

const CHANGED: RowView = {
  key: 'changed',
  label: EFFECT_WORDS.changed,
  of: (row) => row.effect === 'changed',
};

/** What taking each row in would do. */
export const EFFECT_VIEWS: readonly RowView[] = [
  { key: 'new', label: EFFECT_WORDS.new, of: (row) => row.effect === 'new' },
  CHANGED,
  { key: 'problem', label: EFFECT_WORDS.problem, of: (row) => row.effect === 'problem' },
  { key: 'unchanged', label: EFFECT_WORDS.unchanged, of: (row) => row.effect === 'unchanged' },
];

/** The payments an answer made, which stand in no line of the file. */
export const FROM_ANSWER = 'from-answer';

/**
 * The exchange rates the reading warns of. One that slipped moves every figure of its currency, and
 * a list has thousands of them, so nobody comes upon it by scrolling.
 */
export const TO_CHECK = 'to-check';
const RATES_TO_CHECK: RowView = {
  key: TO_CHECK,
  label: 'To check',
  of: ({ kind, findings }) =>
    kind === 'exchange_rate' && findings.some(({ severity }) => severity === 'warning'),
};

/** The ways to look at a file that was read: by what adding a row would do, or what an answer made. */
export const READING_VIEWS: readonly RowView[] = [
  ...EFFECT_VIEWS,
  RATES_TO_CHECK,
  { key: FROM_ANSWER, label: 'From your answer', of: isFromAnswer },
];

const STANDINGS: readonly Standing[] = [
  'waiting',
  'to_settle',
  'added',
  'on_record',
  'turned_down',
  'taken_back',
];

/** What has become of each row of a file taken in. */
export const STANDING_VIEWS: readonly RowView[] = STANDINGS.map((standing) => ({
  key: standing,
  label: STANDING_WORDS[standing],
  of: (row) => standingOf(row) === standing,
}));

/**
 * The ways to look at a file taken in: by what has become of each row and, whatever has, the rows
 * that change what was on record, the rates that look like a slip and the payments somebody's
 * answer made, which are the ones to look at before they are added.
 */
export const FILE_VIEWS: readonly RowView[] = [
  ...STANDING_VIEWS,
  CHANGED,
  RATES_TO_CHECK,
  { key: FROM_ANSWER, label: 'From an answer', of: isFromAnswer },
];

/** What a row waits for that is asked once over the rows: "As of and Currency"; null when nothing is. */
export function waitsFor(
  row: Pick<BookRow, 'kind' | 'findings'>,
  needs: BookSheet['needs'],
): string | null {
  const asked = row.findings.filter(
    (finding) => finding.severity === 'error' && isAskedAbove(finding, needs, row),
  );
  if (asked.length === 0) return null;
  const facts = needs.filter(
    (need) =>
      answersTo(need.field) === undefined &&
      asked.some((finding) => isAskedBy(finding, need, row.kind)),
  );
  // The question names the word; the row, whose word it may be, names the field.
  const words = asked.flatMap((finding) =>
    finding.field !== null && isWordAsked(finding, needs, row)
      ? [bookField(row.kind, finding.field)?.label ?? 'an answer']
      : [],
  );
  const waits = [...new Set([...facts.map((need) => need.label), ...words])];
  return waits.length === 0 ? 'an answer' : joinList(waits);
}

/** From this many rows on, the same thing is said over them and not under each. */
const SAID_ONCE_FROM = 4;

export interface SaidOnce {
  /** The code of a warning, or what rows wait for. */
  about: string;
  tone: 'bad' | 'watch';
  words: string;
}

/**
 * What is true of many rows of a sheet at once: a fact they all wait for, or what the reading
 * warns of on each, such as a column it does not have. Said once over the rows; each row's panel
 * still says it of that row. What only one row has is beside that row, however many have one.
 */
export function saidOnce(rows: readonly BookRow[], needs: BookSheet['needs'] = []): SaidOnce[] {
  const waits = new Map<string, number>();
  const seen = new Map<string, { first: BookRow; words: string; alike: boolean; rows: number }>();
  for (const row of rows) {
    const wait = waitsFor(row, needs);
    if (wait !== null) waits.set(wait, (waits.get(wait) ?? 0) + 1);
    for (const finding of row.findings) {
      const { code, severity, message } = finding;
      if (severity !== 'warning' || isWordAsked(finding, needs, row)) continue;
      const known = seen.get(code);
      if (known === undefined) seen.set(code, { first: row, words: message, alike: true, rows: 1 });
      else {
        known.rows += 1;
        known.alike &&= known.words === message;
      }
    }
  }
  return [
    ...[...waits].map(([about, n]) => ({
      about,
      tone: 'bad' as const,
      n,
      words: `${rowsText(n)} wait for ${about}, asked above.`,
    })),
    ...[...seen].map(([about, { first, words, alike, rows: n }]) => ({
      about,
      tone: 'watch' as const,
      n,
      words: alike
        ? `${rowsText(n)}: ${words}`
        : `Row ${count(first.row)}, and ${count(n - 1)} more like it: ${words}`,
    })),
  ]
    .filter(({ n }) => n >= SAID_ONCE_FROM)
    .map(({ about, tone, words }) => ({ about, tone, words }));
}

/** Brings a part of the page into view and gives it the focus: the keyboard goes on from there. */
export function goTo(part: HTMLElement | null): void {
  // What is folded away is opened for whoever is sent to it.
  part?.closest('details')?.setAttribute('open', '');
  part?.scrollIntoView({ block: 'start' });
  part?.focus({ preventScroll: true });
}

/** Goes to the rows, for a command elsewhere on the page that chose which are shown. */
export function useShowRows(): () => void {
  return useCallback(() => {
    requestAnimationFrame(() => goTo(document.querySelector<HTMLElement>('.pb-book-rows')));
  }, []);
}
