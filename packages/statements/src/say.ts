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

/** "a", "a and b", "a, b and c", and of a hundred the first few: "a, b, c, d, e, f, g and 93 more". */
export function listed(parts: readonly string[]): string {
  if (parts.length < 2) return parts[0] ?? '';
  const more = parts.length - MOST_LISTED;
  if (more > 1) return `${parts.slice(0, MOST_LISTED).join(', ')} and ${String(more)} more`;
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1] ?? ''}`;
}
const MOST_LISTED = 7;
