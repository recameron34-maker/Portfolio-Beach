import { z } from 'zod';
import { hour } from './calendar.js';
import { isoDate, person, trimmedText, uuid } from './schemas.js';
import { recordRef, taskAbout } from './tasks.js';

/*
 * What the team writes on its schedule itself (decision 0041 D50, docs/18 section 26): a meeting,
 * a manager's annual meeting, travel, time away or something else, for the people named or for the
 * whole team, about a record or about none, once or again and again. The days it falls on are in
 * the calendar with everything else (calendar.ts); here is the entry itself, as it is written and
 * changed. What two of its fields have to say to each other is one rule for the form, the API and
 * the preview (controls-schedule.ts of @pb/workflows), so no body here asks it a second time.
 */

export const scheduleKind = z.enum(['meeting', 'annual_meeting', 'travel', 'away', 'other']);
export type ScheduleEntryKind = z.infer<typeof scheduleKind>;

/** How often it comes again. A month without its day has it on its last one. */
export const scheduleRepeat = z.enum(['never', 'weekly', 'two_weekly', 'monthly']);
export type ScheduleEntryRepeat = z.infer<typeof scheduleRepeat>;

export const SCHEDULE_TITLE_MAX = 200;
export const SCHEDULE_PLACE_MAX = 200;
export const SCHEDULE_NOTE_MAX = 2000;
/** The most people one entry names; for more there is the whole team. */
export const SCHEDULE_PEOPLE_MAX = 60;
/** The most entries added in one go. */
export const SCHEDULE_ROWS_MAX = 200;

export const scheduleEntryRow = z
  .object({
    id: uuid,
    kind: scheduleKind,
    /** Null for time away nobody said more about: no reason is asked for. */
    title: z.string().nullable(),
    /** The first time: from its first day to its last, which is the same for something on one day. */
    firstDay: isoDate,
    lastDay: isoDate,
    startsAt: hour.nullable(),
    endsAt: hour.nullable(),
    place: z.string().nullable(),
    note: z.string().nullable(),
    /** What it is about; null for an entry about nothing on record. */
    about: recordRef.nullable(),
    /** Whom it is for, by name. None: the whole team. */
    people: z.array(person),
    repeats: scheduleRepeat,
    /** The last day it begins again on; null when it goes on without an end. */
    repeatsUntil: isoDate.nullable(),
    /** Days it would have begun on and does not. */
    leftOut: z.array(isoDate),
    cancelled: z.object({ on: isoDate, by: person.nullable() }).strict().nullable(),
    createdOn: isoDate,
    createdBy: person.nullable(),
    /** The last change; the day it was added when nobody has changed it. */
    changedOn: isoDate,
    changedBy: person.nullable(),
    rowVersion: z.number().int(),
  })
  .strict();
export type ScheduleEntryRow = z.infer<typeof scheduleEntryRow>;

const written = (max: number) => trimmedText(max).min(1).nullable().default(null);

/** Everything a person says of an entry but the record it is about, which never changes. */
const says = {
  kind: scheduleKind,
  title: written(SCHEDULE_TITLE_MAX),
  firstDay: isoDate,
  lastDay: isoDate,
  startsAt: hour.nullable().default(null),
  endsAt: hour.nullable().default(null),
  place: written(SCHEDULE_PLACE_MAX),
  note: written(SCHEDULE_NOTE_MAX),
  people: z.array(uuid).max(SCHEDULE_PEOPLE_MAX).default([]),
  repeats: scheduleRepeat.default('never'),
  repeatsUntil: isoDate.nullable().default(null),
};

export const scheduleEntryBody = z
  .object({ ...says, about: taskAbout.nullable().default(null) })
  .strict();
export type ScheduleEntryBody = z.infer<typeof scheduleEntryBody>;

/** The entries a team brings over from a sheet: all of them are added, or none is. */
export const scheduleEntriesBody = z
  .object({ entries: z.array(scheduleEntryBody).min(1).max(SCHEDULE_ROWS_MAX) })
  .strict();
export type ScheduleEntriesBody = z.infer<typeof scheduleEntriesBody>;
/** What was added, in the order it was sent. */
export const scheduleEntriesAdded = z.object({ ids: z.array(uuid) }).strict();
export type ScheduleEntriesAdded = z.infer<typeof scheduleEntriesAdded>;

/**
 * docs/18 section 26. A change gives the whole entry, since its fields hold together, and is of
 * every day it comes on. One day can be left out and put back, by the day it would have begun.
 */
export const scheduleCommandBody = z.discriminatedUnion('command', [
  z.object({ command: z.literal('change'), ...says }).strict(),
  z.object({ command: z.literal('leave_out'), day: isoDate }).strict(),
  z.object({ command: z.literal('put_back'), day: isoDate }).strict(),
  z.object({ command: z.literal('cancel') }).strict(),
]);
export type ScheduleCommandBody = z.infer<typeof scheduleCommandBody>;
