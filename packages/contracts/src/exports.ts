import { z } from 'zod';
import { LIST_NAMES, LISTS, filterHolds, filtersOf } from './lists.js';
import type { ListDefinition, ListName } from './lists.js';
import { trimmedText, uuid } from './schemas.js';

/*
 * What an export owes (SEC-5.5, SEC-11.1; decision 0041, D31). A page makes the file itself, from
 * the rows it was given and in the words it shows them in. Before it hands one over it says here
 * which list, which filters and how many rows, and is told who takes it, when, and what the first
 * sheet must say. A list a person may not read is refused, and so is a large one without a reason.
 */

const LONGEST_VALUE = 200;
const MOST_ROWS = 1_048_575;
const SHORTEST_REASON = 3;

/** Holds each filter a file was made under to the ones its list has. */
export function checkFilters(
  list: ListName,
  filters: Readonly<Record<string, string>>,
  ctx: z.core.$RefinementCtx,
): void {
  const known = filtersOf(list);
  for (const [key, value] of Object.entries(filters)) {
    const filter = Object.hasOwn(known, key) ? known[key] : undefined;
    if (filter === undefined || !filterHolds(filter, value))
      ctx.addIssue({
        code: 'custom',
        path: ['filters', key],
        message: filter === undefined ? 'The list has no such filter' : 'Not a value of the filter',
      });
  }
}

/** The filters of a list as its page has them, and what a large file is for. */
export const filtersTaken = z.record(z.string(), z.string().max(LONGEST_VALUE)).default({});
export const reasonGiven = trimmedText(500).min(SHORTEST_REASON).optional();

export const exportCommand = z
  .strictObject({
    list: z.enum(LIST_NAMES),
    /** The record whose page holds the table; of a list that belongs to one, and of no other. */
    record: uuid.optional(),
    filters: filtersTaken,
    rows: z.number().int().min(0).max(MOST_ROWS),
    reason: reasonGiven,
  })
  .superRefine(({ list, record, filters }, ctx) => {
    const { of, orOfNone }: ListDefinition = LISTS[list];
    if (record === undefined && of !== undefined && orOfNone !== true)
      ctx.addIssue({
        code: 'custom',
        path: ['record'],
        message: 'Say which record the list is of',
      });
    if (record !== undefined && of === undefined)
      ctx.addIssue({ code: 'custom', path: ['record'], message: 'This list is of no one record' });
    checkFilters(list, filters, ctx);
  });
export type ExportCommand = z.input<typeof exportCommand>;

/*
 * The two headings the first sheet of a file goes by when it says which currency its amounts are in
 * (docs/08 rule 19.2).
 */
/** Over the currency of each row's amounts, where they are not all in one. */
export const CURRENCY_COLUMN = 'Currency';
/** Over the one a record is kept in, where its amounts were put into the currency of the file. */
export const KEPT_IN_COLUMN = 'Kept in';

/** What the first sheet of the file says beside what it holds. */
export const exportRecord = z.object({
  /** When the trail has it, in UTC. */
  at: z.string(),
  by: z.string(),
  /** The currency of the book, as its code: that of every amount of a list over more than one vehicle. */
  currency: z.string(),
  /** How the file is to be treated (SEC-2.2). */
  classification: z.string(),
});
export type ExportRecord = z.infer<typeof exportRecord>;

/** The problem that asks for a reason, or for another one: the page asks the person and sends the same again with it. */
export const REASON_NEEDED = 'reason-needed';
