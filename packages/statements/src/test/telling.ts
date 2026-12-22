import type { PaperReading, ReadFigure } from '../reading.js';
import { NOT_STATED } from '../reading.js';

/*
 * A reading as lines of text, so a test can hold all of it against what the paper says: every
 * figure with its unit, its page and its quote, every gap that has a reason of its own, every
 * check and every note.
 */

/** `total_commitment = 25000000 USD, p1 "Total commitment $25,000,000"`, with a question mark when it is not sure. */
function figure(key: string, { value, unit, page, quote, sure, why, amount }: ReadFigure): string {
  const place = quote === null ? '' : `, p${String(page)} "${quote}"`;
  if (value === null) return `${key}: none${place}. ${String(why)}`;
  const mark = sure ? '=' : '?=';
  const other = unit === null && amount !== null ? ` (${amount})` : '';
  return `${key} ${mark} ${value}${unit === null ? '' : ` ${unit}`}${other}${place}${why === null ? '' : `. ${why}`}`;
}

export interface Told {
  kind: string;
  names: string[];
  figures: string[];
  /** The keys of the figures the paper does not state. */
  missing: string;
  checks: string[];
  notes: string[];
}

export function tell(reading: PaperReading): Told {
  const { kind, evidence, currency, figures, checks, notes, holdings } = reading;
  const names = (['fund', 'investor', 'manager', 'company'] as const).flatMap((role) =>
    reading[role].value === null && reading[role].why === NOT_STATED
      ? []
      : [figure(role, reading[role])],
  );
  const entries = Object.entries(figures);
  const plain = ([, { value, why, quote }]: [string, ReadFigure]): boolean =>
    value === null && why === NOT_STATED && quote === null;
  return {
    kind: `${String(kind)} in ${String(currency)}: ${evidence.join(' | ')}`,
    names,
    figures: [
      ...entries.filter((entry) => !plain(entry)).map(([key, one]) => figure(key, one)),
      ...holdings.map(
        ({ company, security, cost, value }) =>
          `${company}${security === null ? '' : ` [${security}]`}: ${figure('cost', cost)}; ${figure('value', value)}`,
      ),
    ],
    missing: entries
      .filter(plain)
      .map(([key]) => key)
      .join(' '),
    checks: checks.map(({ name, agrees, says }) => `${agrees ? 'yes' : 'NO'} ${name}: ${says}`),
    notes: [...notes],
  };
}
