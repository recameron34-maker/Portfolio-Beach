import { fieldsOfHeading, headingKey } from './headings.js';
import type { TableColumn } from './table.js';

/*
 * "Value date" is a word of the bank for the day a payment counts, and of a valuation for the day
 * a value is of (decision 0041, D51). Beside a column "Value" it is the second: the amount of a
 * payment has another name there, or a column that says what kind of payment it is.
 */

const VALUE_DATE = headingKey('value date');

/** Whether a column of values stands beside the day they are of, and so holds no payments. */
export function isOfAValue({ heading }: TableColumn, columns: readonly TableColumn[]): boolean {
  if (heading.core !== 'value') return false;
  if (!columns.some((one) => one.heading.key === VALUE_DATE)) return false;
  return !columns.some((one) =>
    fieldsOfHeading('cash_flow', one.heading).some(
      ({ field, strength }) => field === 'flowType' && strength === 'strong',
    ),
  );
}
