import type { GridTable } from './table.js';

/*
 * What listed shares are worth day by day (decision 0041, D51): "Date | Share price | Shares held |
 * Value". How many shares are held is said of what is still there, and never of a payment: a list
 * of sales says how many were sold. Without it "Value" on ordinary days could be either.
 */
const HELD = /\b(?:shares|units|securities) (?:still )?(?:held|owned)\b/i;

/** Whether a table says of each line how many shares are held on that day. */
export const saysSharesHeld = ({ columns }: GridTable): boolean =>
  columns.some(({ heading }) => HELD.test(heading.text));
