import type { BookFinding } from '@pb/contracts';

/* How the file reader words what it found: one shape for a finding, and lists as a sentence has them. */

export const say = (
  code: string,
  severity: BookFinding['severity'],
  message: string,
  field: string | null = null,
  cell: string | null = null,
): BookFinding => ({ code, severity, message, field, cell });

/** "A", "A and B", "A, B and C". */
export function listed(words: readonly string[], joint: 'and' | 'or' = 'and'): string {
  const last = words.at(-1) ?? '';
  return words.length < 2 ? last : `${words.slice(0, -1).join(', ')} ${joint} ${last}`;
}

/** Row numbers as a sentence has them: "4", "4 to 6 and 9", or what stands for each. Long lists are cut. */
export function spans(
  numbers: readonly number[],
  shown: (number: number) => string = String,
): string {
  const runs: [number, number][] = [];
  for (const number of [...numbers].sort((a, b) => a - b)) {
    const run = runs.at(-1);
    if (run !== undefined && number <= run[1] + 1) run[1] = number;
    else runs.push([number, number]);
  }
  const words = runs.flatMap(([from, to]) => {
    if (from === to) return [shown(from)];
    return to === from + 1 ? [shown(from), shown(to)] : [`${shown(from)} to ${shown(to)}`];
  });
  return words.length > 6 ? `${words.slice(0, 5).join(', ')} and more` : listed(words);
}

/** The words as the start of a sentence. */
export const upper = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

/** "1 row", "12 rows". */
export const counted = (count: number, one: string, many = `${one}s`): string =>
  `${count} ${count === 1 ? one : many}`;

/** Labels over a column that name nothing in the middle of a sentence. */
const NAMED_IN_SENTENCES: Readonly<Record<string, string>> = {
  'As of': 'as-of date',
  'Answer by': 'day to answer by',
  'Parked until': 'day it is parked until',
  'Offered to us': 'amount offered to us',
  'Expected to raise next': 'day of the next raise',
  'Invested as of': 'day of the share invested',
  'Who decided last time': 'people who decided last time',
  'What they wanted to see': 'points they wanted to see',
};
/** A label as the middle of a sentence has it: "Stated IRR" is "stated IRR", and "EBITDA" stays. */
export const inSentence = (label: string): string =>
  NAMED_IN_SENTENCES[label] ??
  label.replace(/\b\p{Lu}(?=\p{Ll})/gu, (letter) => letter.toLowerCase());

/** An amount with its thousands apart: "5,600,100.00". */
export function moneyWords(amount: string): string {
  const [, minus = '', whole = '', rest = ''] = /^(-?)(\d+)(\D.*)?$/.exec(amount) ?? [];
  let grouped = whole.slice(-3);
  for (let end = whole.length - 3; end > 0; end -= 3)
    grouped = `${whole.slice(Math.max(0, end - 3), end)},${grouped}`;
  return `${minus}${grouped}${rest}`;
}
