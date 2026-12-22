import type { DecimalValue } from '@pb/calc';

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

/** "a", "a and b", "a, b and c". */
export function listed(parts: readonly string[]): string {
  if (parts.length < 2) return parts[0] ?? '';
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1] ?? ''}`;
}
