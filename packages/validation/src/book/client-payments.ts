import type { BookFinding } from '@pb/contracts';
import { headingKey } from './headings.js';
import { OTHER_LIST } from './other-lists.js';
import { namesPayments } from './payments.js';
import type { ColumnUse } from './recognize.js';
import { say } from './say.js';

/*
 * Payments that look like promises (decision 0041, D51). The register of what clients committed
 * has a client or a vehicle and an amount on each row, and so has a list of the drawdowns of a
 * vehicle. Read as commitments, what a client pays in October is all it ever promised. What is
 * said of the clients in such a list is in accounts-of-clients.ts.
 */

/** Headings that go with a payment, and with no commitment. */
const OF_PAYMENTS: ReadonlySet<string> = new Set(
  (
    'due|due date|payable|call|call number|call no|notice|notice date|paid|paid on|received|received on|' +
    'wire|wired|wire received|wire ref|wire reference|settled|amount due|amount received|outstanding|difference'
  )
    .split('|')
    .map(headingKey),
);

/**
 * Whether the amounts of a register of commitments are what was called or paid: only "Amount"
 * stands over them, and the words over the table or beside them are those of payments. `names`
 * are the titles of the table, its tab and the name of its file.
 */
export function arePayments(columns: readonly ColumnUse[], names: readonly string[]): boolean {
  if (columns.find(({ field }) => field === 'committed')?.strength !== 'weak') return false;
  return (
    names.some(namesPayments) || columns.some(({ column }) => OF_PAYMENTS.has(column.heading.key))
  );
}

/** Calls and payments of our own vehicles that do not say what they were for. */
export const callsOfVehicles = (): BookFinding =>
  say(
    OTHER_LIST,
    'warning',
    'Its amounts are calls or payments of our own vehicles, with no fund and no company beside them, and not what was committed, so nothing is read. A cash flow needs the fund or the company it was with.',
  );
