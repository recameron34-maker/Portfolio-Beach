import { z } from 'zod';
import { decimalString, isoDate, uuid } from './schemas.js';
import { recordRef } from './tasks.js';

/*
 * The team schedule (decision 0041 D32, docs/18 section 26): the days the record names, the tasks
 * of each person and what the team wrote down itself, for the months asked for. The words are the
 * page's; the codes are the rule's (controls-calendar.ts of @pb/workflows, which the API and the
 * preview both run).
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
  /** What the team wrote on the schedule itself: a meeting, a trip, days away. */
  'team',
]);
export type CalendarKind = z.infer<typeof calendarKind>;

/** What the day is of a record. */
export const calendarDay = z.enum([
  'notice_due',
  'answer_by',
  'expected_close',
  'look_again',
  'close',
  'papers_due',
  'quarter_end',
  'values_due',
  'client_reports_due',
  'planned_exit',
  'committed',
  'investment_period_end',
  'term_end',
  'loan_matures',
  'task_due',
  'question_due',
  'diligence_due',
  'step_due',
  'meeting',
  'annual_meeting',
  'travel',
  'away',
  'other',
]);
export type CalendarDay = z.infer<typeof calendarDay>;

const count = z.number().int().nonnegative();
/** An hour of the day where the thing happens, on the clock of 24 hours. */
export const hour = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, 'must be an hour as HH:MM');

export const calendarEntry = z
  .object({
    /** What the day is and of which record: no two entries have the same. */
    key: z.string(),
    kind: calendarKind,
    what: calendarDay,
    on: isoDate,
    /** The last day of something longer than one day; null for what is on one day. */
    until: isoDate.nullable(),
    /** From when and until when, where somebody said; null for a day to know of. */
    startsAt: hour.nullable(),
    endsAt: hour.nullable(),
    place: z.string().nullable(),
    /** Whom it is for. None: the whole team, or nobody was named. */
    people: z.array(uuid),
    wholeTeam: z.boolean(),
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
    /** Only what is of this kind: who is away is asked of the team's own entries alone. */
    kind: calendarKind.optional(),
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
    /** The time zone its days are counted in and its hours are of. */
    zone: z.string(),
    entries: z.array(calendarEntry).max(CALENDAR_ENTRIES_MAX),
    more: count,
    /** The days of records the reader's role does not open: nothing is said of them. */
    hidden: z.array(calendarDay),
  })
  .strict();
export type CalendarPage = z.infer<typeof calendarPage>;
