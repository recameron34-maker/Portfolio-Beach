import { z } from 'zod';
import { decimalString, isoDate, uuid } from './schemas.js';
import { recordRef } from './tasks.js';

/*
 * The calendar of what is due (decision 0041 D32, docs/18 section 26): the days the record names,
 * for the months asked for. The words are the page's; the codes are the rule's
 * (controls-calendar.ts of @pb/workflows, which the API and the preview both run).
 */

export const calendarKind = z.enum([
  'notice',
  'deal',
  'documents',
  'quarter',
  'base_case',
  'commitment',
  'term',
  'task',
]);
export type CalendarKind = z.infer<typeof calendarKind>;

/** What the day is of a record. */
export const calendarDay = z.enum([
  'notice_due',
  'answer_by',
  'expected_close',
  'close',
  'papers_due',
  'quarter_end',
  'values_due',
  'client_reports_due',
  'planned_exit',
  'committed',
  'investment_period_end',
  'term_end',
  'task_due',
  'question_due',
  'diligence_due',
]);
export type CalendarDay = z.infer<typeof calendarDay>;

const count = z.number().int().nonnegative();

export const calendarEntry = z
  .object({
    /** What the day is and of which record: no two entries have the same. */
    key: z.string(),
    kind: calendarKind,
    what: calendarDay,
    on: isoDate,
    /** The record the day is of; null for the days of a quarter. */
    id: uuid.nullable(),
    about: recordRef.nullable(),
    /**
     * The company, the fund or the manager it concerns: what a calendar file may name, since it
     * leaves the portal. Null for a client, for a vehicle of ours, which can carry the name of one,
     * and for what somebody here typed.
     */
    outside: z.string().nullable(),
    facts: z
      .object({
        /** What a task says. */
        text: z.string().nullable(),
        /** The type of a notice or of a paper. */
        code: z.string().nullable(),
        periodEnd: isoDate.nullable(),
        amount: decimalString.nullable(),
        currency: z.string().nullable(),
        /** How many papers, values or reports a quarter has, and how many of them are still out. */
        open: count.nullable(),
        all: count.nullable(),
      })
      .strict(),
    /** Nothing is left to do about it: it was paid, closed, received, finished, or has passed. */
    done: z.boolean(),
  })
  .strict();
export type CalendarEntry = z.infer<typeof calendarEntry>;

/** A month as `YYYY-MM`. */
export const calendarMonth = z
  .string()
  .regex(/^\d{4}-(?:0[1-9]|1[0-2])$/, 'must be a month as YYYY-MM')
  .refine((month) => month >= '1900' && month < '2200', 'must be a month from 1900 to 2199');

/** The most months one answer holds: a year, for the list and its calendar file. */
export const CALENDAR_MONTHS_MAX = 12;
/** The most entries one answer holds; `more` says how many it leaves out, the latest ones. */
export const CALENDAR_ENTRIES_MAX = 3000;

export const calendarQuery = z
  .object({
    /** The first month; the month of the day it is read on when it is left out. */
    month: calendarMonth.optional(),
    months: z.coerce.number().int().min(1).max(CALENDAR_MONTHS_MAX).default(1),
    /** The day on the reader's own calendar, which near midnight is not the clock's. */
    on: isoDate.optional(),
  })
  .strict();
export type CalendarQuery = z.infer<typeof calendarQuery>;

export const calendarPage = z
  .object({
    /** The day it was read on. */
    asOf: isoDate,
    /** The first and the last day of the months. */
    from: isoDate,
    to: isoDate,
    entries: z.array(calendarEntry).max(CALENDAR_ENTRIES_MAX),
    more: count,
    /** The days of records the reader's role does not open: nothing is said of them. */
    hidden: z.array(calendarDay),
  })
  .strict();
export type CalendarPage = z.infer<typeof calendarPage>;
