import type { BookFinding, BookKind } from '@pb/contracts';
import { isFundLike, isOurs } from './contents.js';
import { headingKey } from './headings.js';
import { namesPayments } from './payments.js';
import type { ColumnUse } from './recognize.js';
import { say } from './say.js';

/*
 * What our clients pay to our vehicles, and get back from them (decision 0041, D51). The book has
 * a commitment for each client and no payments of clients: its cash flows are between a vehicle
 * and what it is invested in. A list of the drawdowns of a vehicle looks like either. Read as
 * commitments, what a client pays in October is all it ever promised; read as cash flows, the
 * vehicle would have paid its own clients' money a second time.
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

/** "Calls issued to clients", "Flows between the vehicle and its investors". */
const WITH_CLIENTS =
  /\b(?:to|from|by|for|with|and|between|of) (?:(?:our|its|the|their|all) )?(?:clients?|investors|limited partners|lps)\b/i;
/** "Client contributions" over the amounts. "LP contributions" can be our own, to a fund. */
const BY_CLIENTS =
  /^clients? (?:.* )?(?:contribution|distribution|drawdown|call|called|payment|paid|received|flow|amount)\b/;

const OF_CLIENTS =
  'It lists what clients paid or got back. A cash flow here is between one of our vehicles and an investment or a fund, and of a client only the commitment is kept, so nothing is read.';
const OF_VEHICLES =
  'Its amounts are calls or payments of our own vehicles, with no fund and no company beside them, and not what was committed, so nothing is read. A cash flow needs the fund or the company it was with.';

/**
 * Why a list of payments between our clients and our vehicles is not read; null when it is none.
 * `names` are the words over the table: its titles, its tab, the name of its file.
 */
export function paidByClients(
  { kind, columns }: { kind: BookKind; columns: readonly ColumnUse[] },
  names: readonly string[],
): BookFinding | null {
  const use = (...fields: string[]): ColumnUse | undefined =>
    columns.find(({ field }) => field !== null && fields.includes(field));
  if (use('company', 'fund', 'investmentNumber') !== undefined) return null;
  // A client with an account of its own can be in a sponsor's fund, which a title then names.
  const inFund = names.some((name) => isFundLike(name) && !isOurs(name));
  const saysClients =
    columns.some(({ column }) => BY_CLIENTS.test(column.heading.key)) ||
    (!inFund && names.some((name) => WITH_CLIENTS.test(name)));
  const isOfClients = use('client') !== undefined || saysClients;
  const refused = (message: string): BookFinding => say('of_clients', 'warning', message);
  if (kind === 'cash_flow')
    return isOfClients && (saysClients || use('vehicle') !== undefined || !inFund)
      ? refused(OF_CLIENTS)
      : null;
  if (kind !== 'client_commitment' || use('committed')?.strength !== 'weak') return null;
  const isPaid =
    names.some(namesPayments) || columns.some(({ column }) => OF_PAYMENTS.has(column.heading.key));
  return isPaid ? refused(isOfClients ? OF_CLIENTS : OF_VEHICLES) : null;
}
