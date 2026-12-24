import type { BookFinding, BookKind } from '@pb/contracts';
import { isMoney, placeOf } from './columns.js';
import { bookField } from './kinds.js';
import { makingOfClients, noClientBy } from './no-client.js';
import { ONCE_MADE, isOnlyApproved, isProForma, makingOf } from './not-made.js';
import type { Making } from './not-made.js';
import { isPlanned } from './plan-words.js';
import type { BookCell } from './reading.js';
import type { ColumnUse } from './recognize.js';
import { say, upper } from './say.js';
import { isListAhead, isOfTimeAhead } from './still-to-come.js';
import type { GridTable, TableColumn } from './table.js';
import { isGap } from './values.js';

/*
 * A sheet of what was never made (decision 0041, D51): "Approved by the committee, not funded
 * yet", "Soft circles for the final closing", "Payments to come". Its rows look like investments
 * held, commitments signed and calls paid, and none of them is one, so none is read. Where a
 * column says of each row how far it is, that decides, and not the words over all of them.
 */

/** Why a row that was not made is none of its kind, and what would make it one. */
export const NO_RECORD: Partial<Record<BookKind, { why: string; made: string }>> = {
  cash_flow: { why: 'What is not paid yet is no payment', made: 'paid' },
  commitment: { why: 'What is not signed yet is no commitment', made: 'signed' },
  client_commitment: { why: 'What is not signed yet is no commitment', made: 'signed' },
  holding: { why: 'What is not invested yet is not held', made: 'invested' },
  client: { why: 'Who has not signed yet is no client', made: 'clients' },
};

/** Why a book that is pro forma is none: "Pro forma portfolio after Project Cedar". */
const AS_IF = 'Pro forma is how it would stand once something else is done';

const ROWS_LOOKED_AT = 2000;
const YES = /^(?:yes|y|true|x|[\u2713\u2714])$/i;
const rowsOf = ({ grid, header, end }: GridTable): readonly (readonly BookCell[])[] =>
  grid.rows.slice(header + 1, Math.min(end, header + 1 + ROWS_LOOKED_AT));

/** Whether a column says how far each row is, and that some were made: "Closed", "Verbal", "In diligence". */
function saysWhich(table: GridTable, column: TableColumn, kind: BookKind): boolean {
  const texts = new Set(
    rowsOf(table).flatMap((row) => {
      const { kind: is, text } = row[column.index] ?? { kind: 'empty', text: '' };
      return is === 'text' && !isGap(text) ? [text.trim()] : [];
    }),
  );
  // Who is a prospect is said of some of them, and the others are the clients we have.
  if (kind === 'client') {
    const isNone = noClientBy(column.heading, texts);
    return isNone !== null && ![...texts].every(isNone);
  }
  // "Paid?" over yes and no.
  if (makingOf(column.heading.text, kind) === 'made')
    return [...texts].some((text) => YES.test(text));
  const said = [...texts].flatMap(
    (text) => makingOf(text, kind) ?? (isPlanned(text, true, kind) ? 'meant' : []),
  );
  return said.includes('made') && said.length * 2 >= texts.size;
}
/** Whether some column of a table does. */
export const tellsWhich = (table: GridTable, kind: BookKind): boolean =>
  table.columns.some((column) => saysWhich(table, column, kind));

/** Whether some row has a value, or money that has moved, by a column that is read and not of a time to come. */
const hasMoved = (
  table: GridTable,
  columns: readonly ColumnUse[],
  today: string | undefined,
): boolean =>
  columns.some(
    ({ field, column: { index, heading } }) =>
      field !== null &&
      ONCE_MADE.has(field) &&
      !isOfTimeAhead(heading.text, today) &&
      rowsOf(table).some((row) => /[1-9]/.test(row[index]?.text ?? '')),
  );

/** Calls that are open are of a few months. Payments of years under "Open" are of investments still held. */
function isOfYears(table: GridTable, columns: readonly ColumnUse[]): boolean {
  const at = columns.find(({ field }) => field === 'date')?.column.index;
  if (at === undefined) return false;
  const years = rowsOf(table).flatMap((row) => /\b20\d\d\b/.exec(row[at]?.text ?? '')?.[0] ?? []);
  return Math.max(...years.map(Number)) - Math.min(...years.map(Number)) > 1;
}

/** Whether a column gives the day each row was made on, and is called so: "Signed on", and not "Date" alone. */
const hasOwnDay = (columns: readonly ColumnUse[], kind: BookKind): boolean =>
  columns.some(
    ({ field, strength, column: { heading } }) =>
      (field === 'commitmentDate' || field === 'entryDate') &&
      (strength === 'strong' || makingOf(heading.text, kind) === 'made'),
  );

/** The kinds that are made on one day, which a title can put ahead of today for all of them. */
const MADE_ONCE: ReadonlySet<BookKind> = new Set(['commitment', 'client_commitment', 'holding']);
/** What a title says that leaves open whether its rows were made: "Approved at IC", "Commitments 2027". */
type Before = 'approved' | 'ahead';

/** A text over a table or its name, how to say where it stands, and its cell. */
type SaidAt = readonly [text: string, says: string, cell: string | null];

/** What stands over the only amount of a list says it of every row: "Approved commitment", "Commitment 2027". */
function overAmounts(kind: BookKind, columns: readonly ColumnUse[]): readonly SaidAt[] {
  const amounts = columns.filter(({ field: key }) => {
    const field = key === null ? undefined : bookField(kind, key);
    return field !== undefined && isMoney(field);
  });
  const [{ column } = {}, another] = amounts;
  if (column === undefined || another !== undefined) return [];
  return [[column.heading.text, `${upper(placeOf(column))} is called`, column.cell]];
}

/** What to say of a sheet whose nearest title or name says that its rows were not made, or that some were not. */
export function notMadeSheet(
  table: GridTable,
  { kind, columns }: { kind: BookKind; columns: readonly ColumnUse[] },
  places: readonly SaidAt[],
  today: string | undefined,
): BookFinding | null {
  const none = NO_RECORD[kind];
  if (none === undefined) return null;
  // "Proposals" over investments with a value names what is proposed for them.
  const isMade = hasMoved(table, columns, today) || isOfYears(table, columns);
  const isOpen = MADE_ONCE.has(kind) && !isMade && !hasOwnDay(columns, kind);
  const beforeOf = (text: string, isHeading = false): Before | null => {
    if (!isOpen) return null;
    if (isOnlyApproved(text, kind, isHeading)) return 'approved';
    const isAhead = isHeading ? isOfTimeAhead(text, today) : isListAhead(text, today);
    return isAhead ? 'ahead' : null;
  };
  const sayingOf = (text: string): Making | Before | null => {
    const making = kind === 'client' ? makingOfClients(text) : makingOf(text, kind);
    if (making !== null) return making === 'meant' && isMade ? null : making;
    return beforeOf(text);
  };
  const title = places.find(([text]) => sayingOf(text) !== null);
  const said = title ?? overAmounts(kind, columns).find(([text]) => beforeOf(text, true) !== null);
  if (said === undefined) return null;
  const [text, says, cell] = said;
  const making = title === undefined ? beforeOf(text, true) : sayingOf(text);
  if (making === null || making === 'made' || tellsWhich(table, kind)) return null;
  const before: Readonly<Record<string, string>> = {
    approved: `Approved is not yet ${none.made}`,
    ahead: 'That time has not come yet',
  };
  const why = isProForma(text) ? AS_IF : (before[making] ?? none.why);
  const message =
    making === 'both'
      ? `${says} "${text}", and nothing on the sheet says which of its rows are ${none.made}, so none is read. If all of them are, say what its rows are and they are read.`
      : `${says} "${text}". ${why}, so nothing on it is read. If these are ${none.made}, say what its rows are and they are read.`;
  return say('planned', 'warning', message, null, cell);
}
