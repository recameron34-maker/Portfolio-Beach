import type { BookKind } from '@pb/contracts';
import { bookFieldsOf } from '@pb/validation';
import type { Facts } from './record-entry.js';

/**
 * What a page about one investment has settled for a figure of it: its number names it alone, so
 * the form asks for no company, fund, vehicle or client.
 */
export const ofInvestment = (kind: BookKind, investmentNumber: string): Facts => ({
  ...Object.fromEntries(
    bookFieldsOf(kind)
      .filter((field) => field.party !== undefined)
      .map((field) => [field.key, null]),
  ),
  investmentNumber,
});
