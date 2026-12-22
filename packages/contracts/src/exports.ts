import { z } from 'zod';
import { LIST_NAMES, LISTS, filterHolds, filtersOf } from './lists.js';
import type { ListDefinition } from './lists.js';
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

export const exportCommand = z
  .strictObject({
    list: z.enum(LIST_NAMES),
    /** The record whose page holds the table; only for a list that belongs to one. */
    record: uuid.optional(),
    filters: z.record(z.string(), z.string().max(LONGEST_VALUE)).default({}),
    rows: z.number().int().min(0).max(MOST_ROWS),
    reason: trimmedText(500).min(SHORTEST_REASON).optional(),
  })
  .superRefine(({ list, record, filters }, ctx) => {
    const { of }: ListDefinition = LISTS[list];
    if ((of !== undefined) !== (record !== undefined))
      ctx.addIssue({
        code: 'custom',
        path: ['record'],
        message:
          record === undefined
            ? 'Say which record the list is of'
            : 'This list is of no one record',
      });
    const known = filtersOf(list);
    for (const [key, value] of Object.entries(filters)) {
      const filter = Object.hasOwn(known, key) ? known[key] : undefined;
      if (filter === undefined || !filterHolds(filter, value))
        ctx.addIssue({
          code: 'custom',
          path: ['filters', key],
          message:
            filter === undefined ? 'The list has no such filter' : 'Not a value of the filter',
        });
    }
  });
export type ExportCommand = z.input<typeof exportCommand>;

/** What the first sheet of the file says beside what it holds. */
export const exportRecord = z.object({
  /** When the trail has it, in UTC. */
  at: z.string(),
  by: z.string(),
  /** The one currency every amount is in, as its code. */
  currency: z.string(),
  /** How the file is to be treated (SEC-2.2). */
  classification: z.string(),
});
export type ExportRecord = z.infer<typeof exportRecord>;

/** The problem that asks for a reason: the page asks the person and sends the same again with it. */
export const REASON_NEEDED = 'reason-needed';
