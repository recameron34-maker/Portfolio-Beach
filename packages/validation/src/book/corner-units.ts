import { currencyNamed } from './currencies.js';
import type { Heading } from './headings.js';
import { isPairOfCurrencies } from './measures.js';

/*
 * A unit where the names of a table have their heading (decision 0041, D51): "$m | Q2-26 | Q3-26"
 * over companies and their values. It says of the amounts beside the names that they are in
 * millions, and nothing of the names, which have no heading then. Read as the heading of its own
 * column it was lost, and the sheet was asked for its unit and for what its rows are of.
 */

/** Whether a heading is a unit or a currency of money and nothing else: "$m", "(EUR 000)", "USD". */
export const isUnitAlone = (heading: Heading): boolean => {
  const { core, unit, currency, percent, multiple, period, yearless, flags } = heading;
  if (core !== '' || percent || multiple || flags.size > 0) return false;
  return (unit ?? currency) !== null && (period ?? yearless) === null;
};

/** Whether every one of some words is a currency: exchange rates stand beside them, and no names do. */
export const areCurrencies = (texts: Iterable<string>): boolean =>
  [...texts].every((text) => currencyNamed(text) !== null || isPairOfCurrencies(text));
