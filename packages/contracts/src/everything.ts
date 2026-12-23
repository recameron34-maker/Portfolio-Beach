import { z } from 'zod';
import { exportRecord, reasonGiven } from './exports.js';
import { dataSheet, isoDate } from './schemas.js';

/*
 * "Everything, for your own models" (decision 0041, D31): one file with all that is on record for
 * the person who takes it and all that the portal works out from it, for the spreadsheets and
 * dashboards a team keeps beside the portal. Its sheets and columns are a promise. A released one
 * is never renamed, moved or taken out, and what is new stands after it, so a model that finds its
 * figures by sheet and column keeps working when the next file takes the place of this one.
 */

/** What the trail calls it, and what a person does. */
export const EVERYTHING = {
  list: 'everything',
  title: 'Everything, for your own models',
  /** What somebody could look for in it and not find: said where it is offered and on its first sheet. */
  without: 'Notes, tasks, documents and the steps of a deal are not in it.',
} as const;

export const everythingCommand = z.strictObject({
  /** The day the figures are worked out at; today when it is left out. */
  asOf: isoDate.optional(),
  /** What the page makes of it: a workbook, or a file of comma-separated values for each sheet. */
  format: z.enum(['workbook', 'csv']).default('workbook'),
  reason: reasonGiven,
});
export type EverythingCommand = z.input<typeof everythingCommand>;

export const everything = z.object({
  made: exportRecord,
  asOf: isoDate,
  version: z.number().int().positive(),
  /** Every sheet there is, always: one the reader has nothing of has its headings and no row. */
  sheets: z.array(
    dataSheet.extend({
      /** Whether the reader's role reads what the sheet holds. */
      isRead: z.boolean(),
      /** The rows, each value under its column as text; null is not on record, or not calculable. */
      lines: z.array(z.array(z.string().nullable())),
    }),
  ),
});
export type Everything = z.infer<typeof everything>;
