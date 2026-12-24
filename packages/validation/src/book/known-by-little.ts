import type { BookKind } from '@pb/contracts';
import { contentsOf } from './contents.js';
import { COUNTS_ROWS } from './heading-words.js';
import { BOOK_KIND_SPECS } from './kinds.js';
import { calledBy, isProof } from './other-lists.js';
import { namedKinds } from './recognize.js';
import type { Recognition, SheetContext } from './recognize.js';
import { listed, say } from './say.js';
import type { GridTable } from './table.js';

/*
 * What is known by little (decision 0041, D51). The name of a company, a manager beside it, a bare
 * "Date" and a remark stand on nearly every list a team keeps: surveys, insurance, press, visits,
 * folders. Where most headings beside them have no place in a record, the rows are as likely
 * something else, and a person says what they are before any is offered. So a deal needs more than
 * a company, a manager and a remark, and an investment without a figure a day that is said to be
 * the one it was made.
 */

/** The kinds that a few names are taken for, with the fields that name a row of them. */
const NAMED_BY: Partial<Record<BookKind, ReadonlySet<string>>> = {
  deal: new Set(['name', 'company', 'sponsor', 'fund']),
  holding: new Set(['investmentNumber', 'company', 'vehicle', 'sponsor', 'fund']),
};
const OF_DEALS = /\b(?:deals|pipeline|opportunities|deal ?flow)\b/;
/** So many headings without a place are no longer the few that everybody adds to a list. */
const MANY = 3;
/** So many of them are named. The rest is to be seen on the sheet. */
const SAID = 3;

/** The question about a table that is known by little, or null when what it holds is plain. */
export function knownByLittle(
  table: GridTable,
  recognition: Recognition | null,
  context: SheetContext,
): Recognition | null {
  if (recognition === null || context.kind !== undefined) return null;
  const { kind, use, columns, details } = recognition;
  const names = kind === null ? undefined : NAMED_BY[kind];
  if (kind === null || names === undefined || !use) return null;
  // With a figure of ours it is a holding whatever stands beside it.
  if (kind === 'holding' && details !== true) return null;
  if (columns.some(({ strength }) => strength === 'given') || namedKinds(table, context) === kind)
    return null;
  // "Deals we said no to" is no name of a kind, and says what the rows are all the same.
  if (kind === 'deal' && calledBy(table, context).some(({ plain }) => OF_DEALS.test(plain)))
    return null;

  const contents = contentsOf(table);
  const filled = columns.flatMap((one) => {
    const holds = contents.get(one.column.index);
    return holds === undefined || holds.filled === 0 || one.reason === COUNTS_ROWS
      ? []
      : [{ column: one.column, use: one, holds }];
  });
  if (filled.some((one) => isProof(one, kind, context))) return null;
  const lost = filled.filter(
    ({ column, use: { unknown } }) => unknown === true && column.heading.text !== '',
  );
  // A heading that is left out for a reason of its own belongs on a list of the kind all the same.
  const known = filled.filter(
    ({ use: { field, unknown } }) => unknown !== true && (field === null || names.has(field)),
  );
  if (lost.length < MANY || lost.length <= known.length) return null;

  const said = (some: typeof filled): string =>
    listed(some.map(({ column }) => `"${column.heading.text}"`));
  const has = said(filled.filter(({ use: { field } }) => field !== null));
  const { label, plural } = BOOK_KIND_SPECS[kind];
  const { details: _details, ...own } = recognition;
  return {
    ...own,
    confidence: 'unsure',
    use: false,
    finding: say(
      'known_by_little',
      'warning',
      `Nothing on the sheet says that its rows are ${plural.toLowerCase()}. They have ${has}, and most headings beside those have no place in a ${label.toLowerCase()}, such as ${said(lost.slice(0, SAID))}. Say what the rows are to have them read.`,
    ),
  };
}
