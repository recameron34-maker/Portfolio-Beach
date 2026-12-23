import { D } from '@pb/calc';
import type { DecimalValue } from '@pb/calc';
import type { Scale } from './amounts.js';
import { wholeUnits } from './facts.js';
import type { Fact } from './facts.js';

/** Digits with their thousands parted: "18,420,000.50". The digits are kept as they are. */
export function grouped(digits: string): string {
  const negative = digits.startsWith('-');
  const [whole = '', fraction] = digits.replace('-', '').split('.');
  let out = '';
  for (let at = 0; at < whole.length; at += 1) {
    if (at > 0 && (whole.length - at) % 3 === 0) out += ',';
    out += whole[at] ?? '';
  }
  return `${negative ? '-' : ''}${out}${fraction === undefined ? '' : `.${fraction}`}`;
}

/** A figure in words for a check: grouped, with as many decimals as the paper prints. */
export const said = (value: DecimalValue, places: number): string => grouped(value.toFixed(places));

const SCALES: Readonly<Record<Scale, string>> = {
  ones: '',
  thousands: ' (in thousands)',
  millions: ' (in millions)',
  billions: ' (in billions)',
};

/** How a sum over some lines writes its amounts: in the unit they share, or else in whole units. */
export interface Shown {
  /** Whole units in, words out. */
  show: (value: DecimalValue) => string;
  /** " (in thousands)", to end a sentence with, or nothing for whole units. */
  unit: string;
}

export function shownFor(facts: readonly Pick<Fact, 'scale' | 'places'>[]): Shown {
  const scale = facts[0]?.scale ?? 'ones';
  const shared = facts.every((fact) => fact.scale === scale) ? scale : 'ones';
  const one = wholeUnits({ value: '1', scale: shared }) ?? D('1');
  const places = Math.max(0, ...facts.map((fact) => (fact.scale === shared ? fact.places : 0)));
  return { show: (value) => said(value.div(one), places), unit: SCALES[shared] };
}

/** The end of a sentence, without a second stop behind "L.P.". */
export const ended = (text: string): string => (text.endsWith('.') ? text : `${text}.`);

const joined = (parts: readonly string[]): string =>
  parts.length < 2
    ? (parts[0] ?? '')
    : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1] ?? ''}`;

/** "a", "a and b", "a, b and c", and of a hundred the first few: "a, b, c, d, e, f, g and 93 more". */
export function listed(parts: readonly string[]): string {
  const more = parts.length - MOST_LISTED;
  return joined(more > 1 ? [...parts.slice(0, MOST_LISTED), `${String(more)} more`] : parts);
}
const MOST_LISTED = 7;

/** Pages to turn to, every one of them: "2", "1 and 2", "1, 3 to 9 and 12". */
export function pagesSaid(pages: readonly number[]): string {
  const runs: number[][] = [];
  for (const page of pages) {
    const run = runs.at(-1);
    if (run?.at(-1) === page - 1) run.push(page);
    else runs.push([page]);
  }
  return joined(
    runs.flatMap((run) =>
      run.length > 2 ? `${String(run[0])} to ${String(run.at(-1))}` : run.map(String),
    ),
  );
}
