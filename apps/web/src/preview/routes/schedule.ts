import { addMonths, dateWords } from '@pb/calc';
import {
  calendarPage,
  calendarQuery,
  opportunityPage,
  scheduleCommandBody,
  scheduleEntriesBody,
  scheduleEntryBody,
  scheduleEntryRow,
  taskPage,
} from '@pb/contracts';
import type {
  CalendarEntry,
  CalendarPage,
  Person,
  RecordKey,
  RecordKind,
  RecordRef,
  ScheduleEntriesAdded,
  ScheduleEntryBody,
  ScheduleEntryRow,
} from '@pb/contracts';
import {
  attempt,
  calendarList,
  calendarWindow,
  closeDay,
  dealDays,
  isSettled,
  leaveOutFault,
  putBackFault,
  scheduleEntryMachine,
  scheduleFaults,
  stillLeftOut,
  taskDay,
  teamDays,
} from '@pb/workflows';
import type { ScheduleFacts } from '@pb/workflows';
import { dayOf } from '../../lib/day.js';
import { LIST_LIMIT } from '../../app/queries.js';
import { jsonResponse, workflowProblem } from '../problems.js';
import { OPPORTUNITIES_PATH, ensureClosings, ensureOpportunities } from '../state.js';
import type { SimActor, SimScheduleEntry } from '../state.js';
import { byText, defineSimRoute, personOf, recordActivity, staleIfMatch } from './common.js';
import type { SimContext, SimRequest } from './common.js';
import { investmentsOf, pagePath, recordsOf } from './records.js';
import type { ReaderRecords } from './records.js';
import { insiders, noRecord, refused } from './tasks.js';

/*
 * The team schedule (docs/18 section 26) in the browser. The days of the records are recorded, a
 * year in each answer; the deals, the tasks and what the team wrote itself are the session's, which
 * opens on those of the made-up book, so that what a visitor adds, finishes or takes off is on the
 * schedule as it is in the API (apps/api/src/work).
 */

/* ---- What was recorded ---- */

const MONTHS_RECORDED = 12;

/** The first month of a recorded year: the first of them ends with the month of the demo's day. */
export const recordedFrom = (asOf: string, year: number): string =>
  addMonths(`${asOf.slice(0, 7)}-01`, 1 + (year - 1) * MONTHS_RECORDED).slice(0, 7);
export const recordedCalendar = (month: string): string =>
  `/api/v1/calendar?month=${month}&months=${String(MONTHS_RECORDED)}`;
export const recordedTasks = (state: 'open' | 'done'): string =>
  `/api/v1/tasks?state=${state}&limit=${String(LIST_LIMIT)}`;

/** The years one reader has recorded, in their order. */
function recordedYears({ recordings }: SimContext, credential: string): CalendarPage[] {
  const pages: CalendarPage[] = [];
  for (;;) {
    const month = recordedFrom(recordings.asOf, pages.length);
    const page = recordings.read(credential, recordedCalendar(month), calendarPage);
    if (page === undefined) return pages;
    pages.push(page);
  }
}

/**
 * The tasks and the entries of the made-up book, laid into the session when the demo opens. One
 * reader is not shown what another is, so everybody's recordings are read.
 */
export function openTeamWork(ctx: SimContext): void {
  const { recordings, state } = ctx;
  const keyOf = (about: RecordRef | null): RecordKey | null =>
    about === null ? null : { entity: about.entity, id: about.id };
  for (const { externalId } of recordings.users) {
    for (const list of ['open', 'done'] as const)
      for (const { about, ...task } of recordings.read(externalId, recordedTasks(list), taskPage)
        ?.items ?? [])
        state.tasks.set(task.id, { ...task, about: keyOf(about) });
    const written = recordedYears(ctx, externalId).flatMap(({ entries }) =>
      entries.flatMap(({ kind, id }) => (kind === 'team' && id !== null ? [id] : [])),
    );
    for (const id of new Set(written)) {
      const row = recordings.read(externalId, pagePath('schedule-entries', id), scheduleEntryRow);
      if (row !== undefined) state.scheduleEntries.set(id, { ...row, about: keyOf(row.about) });
    }
  }
}

/* ---- The calendar ---- */

/** The records called by their own name in a file that leaves the portal. */
const NAMED_OUTSIDE: readonly RecordKind[] = [
  'core.sponsor',
  'core.sponsor_fund',
  'core.portfolio_company',
];

/** What a record is called in a file that leaves the portal, where its own list says it. */
async function outsideOf(records: ReaderRecords, about: RecordRef | null): Promise<string | null> {
  if (about === null) return null;
  if (NAMED_OUTSIDE.includes(about.entity)) return about.name;
  // What we call a deal among ourselves stays here.
  if (about.entity === 'deal.opportunity')
    return (
      (await records.ask(OPPORTUNITIES_PATH, opportunityPage))?.items.find(
        ({ id }) => id === about.id,
      )?.companyName ?? null
    );
  if (about.entity !== 'core.investment') return null;
  const held = await investmentsOf((path, schema) => records.ask(path, schema));
  return held.find(({ id }) => id === about.id)?.companyName ?? null;
}

/** Whether an entry is kept by the session, so that its recording is not what counts. */
const isKept = ({ kind, what }: CalendarEntry): boolean =>
  kind === 'team' || kind === 'deal' || what === 'task_due' || what === 'question_due';

/** The days of the deals and of their closings, as the session stands, without their name outside. */
async function daysOfDeals(
  { state, recordings }: SimContext,
  records: ReaderRecords,
): Promise<Omit<CalendarEntry, 'outside'>[]> {
  const closings = ensureClosings(state, recordings);
  const days: Omit<CalendarEntry, 'outside'>[] = [];
  for (const { row, closingId } of ensureOpportunities(state, recordings).values()) {
    const about = await records.ref({ entity: 'deal.opportunity', id: row.id });
    if (about === null) continue;
    const closing = closings.get(closingId ?? '');
    const closeDate = closing?.closeDate ?? null;
    days.push(...dealDays({ ...row, about, closeDate }, recordings.asOf));
    const day =
      closing === undefined ? null : closeDay({ ...closing, about, dealStage: row.stage });
    if (day !== null) days.push(day);
  }
  return days;
}

/** GET /api/v1/calendar: the days of the months asked for, as the session stands. */
export const calendarRoute = defineSimRoute({
  method: 'GET',
  path: '/api/v1/calendar',
  what: 'query',
  body: null,
  query: calendarQuery,
  handle: async (req, ctx) => {
    const { asOf } = ctx.recordings;
    const { month, months, kind } = req.query;
    const window = calendarWindow(month, months, asOf);
    const years = recordedYears(ctx, req.credential);
    const [first, last] = [years[0], years.at(-1)];
    if (
      first === undefined ||
      last === undefined ||
      window.from < first.from ||
      window.to > last.to
    )
      return refused(
        req.url.pathname,
        404,
        'not-found',
        first === undefined || last === undefined
          ? 'The demo holds no days of the team schedule'
          : `The demo holds the days from ${dateWords(first.from)} to ${dateWords(last.to)}`,
      );
    const records = recordsOf(ctx, req.credential);
    // Something that goes over the end of a recorded year is in both.
    const days = new Map<string, CalendarEntry>();
    for (const entry of years.flatMap(({ entries }) => entries)) {
      const paid = entry.kind === 'notice' ? ctx.state.notices?.get(entry.id ?? '') : undefined;
      if (!isKept(entry))
        days.set(
          entry.key,
          paid === undefined ? entry : { ...entry, done: isSettled(paid.row.state) },
        );
    }
    for (const day of await daysOfDeals(ctx, records))
      days.set(day.key, { ...day, outside: await outsideOf(records, day.about) });
    for (const { about: key, ...task } of ctx.state.tasks.values()) {
      const about = key === null ? null : await records.ref(key);
      if (key !== null && about === null) continue;
      const day = taskDay({ ...task, about });
      if (day !== null) days.set(day.key, { ...day, outside: await outsideOf(records, about) });
    }
    for (const { about: key, people, ...entry } of ctx.state.scheduleEntries.values()) {
      const about = key === null ? null : await records.ref(key);
      if (entry.cancelled !== null || (key !== null && about === null)) continue;
      const outside = await outsideOf(records, about);
      const says = { ...entry, about, people: people.map(({ id }) => id) };
      for (const day of teamDays(says, window, asOf)) days.set(day.key, { ...day, outside });
    }
    const entries = [...days.values()].filter((entry) => kind === undefined || entry.kind === kind);
    const body: CalendarPage = {
      ...first,
      ...window,
      asOf,
      entries: calendarList(entries, window).flatMap(({ key }) => days.get(key) ?? []),
      more: 0,
    };
    return jsonResponse(200, body, { simulated: true });
  },
});

/* ---- What the team writes ---- */

const NOT_FOUND = 'Entry not found';

/** The entry as this reader is shown it, or null for one about a record they do not read. */
async function shownEntry(
  records: ReaderRecords,
  { about: key, ...entry }: SimScheduleEntry,
): Promise<ScheduleEntryRow | null> {
  const about = key === null ? null : await records.ref(key);
  return key !== null && about === null ? null : { ...entry, about };
}

/** Where something is wrong with an entry, and what: `under` says which one of several it is. */
const wrongWith = (facts: ScheduleFacts, under = ''): { path: string; message: string }[] =>
  scheduleFaults(facts).map(({ field, says }) => ({ path: `${under}${field}`, message: says }));

/** The refusal of what something is wrong with, field by field; null for what is sound. */
const unsound = (wrong: ReturnType<typeof wrongWith>, instance: string): Response | null =>
  wrong.length === 0 ? null : refused(instance, 400, 'validation', 'Invalid body', wrong);

/** An entry nobody has written yet, as the rule asks for it. */
const factsOfNew = ({ about, ...says }: ScheduleEntryBody): ScheduleFacts => ({
  ...says,
  leftOut: [],
  about: about !== null,
});

const byName = (people: readonly Person[]): Person[] =>
  people.toSorted((a, b) => byText(a.name, b.name) || byText(a.id, b.id));

/** GET /api/v1/schedule-entries/{id}: one entry with its note and the days left out. */
export const scheduleEntryRoute = defineSimRoute({
  method: 'GET',
  path: '/api/v1/schedule-entries/{id}',
  what: 'query',
  body: null,
  handle: async (req, ctx) => {
    const kept = ctx.state.scheduleEntries.get(req.params.id ?? '');
    const row = kept === undefined ? null : await shownEntry(recordsOf(ctx, req.credential), kept);
    return row === null
      ? refused(req.url.pathname, 404, 'not-found', NOT_FOUND)
      : jsonResponse(200, row, { simulated: true, etag: row.rowVersion });
  },
});

/** A sound entry as it is kept, not yet laid into the session; the refusal of a record or a person. */
async function newEntry(
  { url, credential, actor }: SimRequest<unknown>,
  ctx: SimContext,
  { about: key, people: asked, ...says }: ScheduleEntryBody,
  under: string,
): Promise<{ kept: SimScheduleEntry; row: ScheduleEntryRow } | Response> {
  const about = key === null ? null : await recordsOf(ctx, credential).ref(key);
  if (key !== null && about === null) return noRecord(url.pathname);
  const people = insiders(ctx, about, asked, `${under}people`, url.pathname);
  if (people instanceof Response) return people;
  const on = dayOf(ctx.env.now());
  const by = personOf(actor);
  const kept: SimScheduleEntry = {
    id: ctx.env.newId(),
    ...says,
    about: key,
    people: byName(people),
    leftOut: [],
    cancelled: null,
    createdOn: on,
    createdBy: by,
    changedOn: on,
    changedBy: by,
    rowVersion: 1,
  };
  return { kept, row: { ...kept, about } };
}

function keep(ctx: SimContext, actor: SimActor, kept: SimScheduleEntry): void {
  ctx.state.scheduleEntries.set(kept.id, kept);
  recordActivity(ctx, actor, {
    action: 'schedule_entry.add',
    entity: 'schedule_entry',
    entityId: kept.id,
    reason: null,
    from: null,
    to: scheduleEntryMachine.initial,
    // As in the API: the trail is read outside the walls, so it carries no words of an entry.
    details: { kind: kept.kind, firstDay: kept.firstDay },
  });
}

/** POST /api/v1/schedule-entries: a meeting, a trip, time away; for the people named or the whole team. */
export const addScheduleEntryRoute = defineSimRoute({
  method: 'POST',
  path: '/api/v1/schedule-entries',
  what: 'body',
  body: scheduleEntryBody,
  handle: async (req, ctx) => {
    const wrong = unsound(wrongWith(factsOfNew(req.body)), req.url.pathname);
    if (wrong !== null) return wrong;
    const made = await newEntry(req, ctx, req.body, '');
    if (made instanceof Response) return made;
    keep(ctx, req.actor, made.kept);
    return jsonResponse(201, made.row, { simulated: true, etag: made.kept.rowVersion });
  },
});

/** POST /api/v1/schedule-entries/batch: several in one go, and none of them where one is refused. */
export const addScheduleEntriesRoute = defineSimRoute({
  method: 'POST',
  path: '/api/v1/schedule-entries/batch',
  what: 'body',
  body: scheduleEntriesBody,
  handle: async (req, ctx) => {
    const { entries } = req.body;
    const under = (at: number): string => `entries.${String(at)}.`;
    const wrong = unsound(
      entries.flatMap((body, at) => wrongWith(factsOfNew(body), under(at))),
      req.url.pathname,
    );
    if (wrong !== null) return wrong;
    const made: SimScheduleEntry[] = [];
    for (const [at, body] of entries.entries()) {
      const one = await newEntry(req, ctx, body, under(at));
      if (one instanceof Response) return one;
      made.push(one.kept);
    }
    for (const kept of made) keep(ctx, req.actor, kept);
    const added: ScheduleEntriesAdded = { ids: made.map(({ id }) => id) };
    return jsonResponse(201, added, { simulated: true });
  },
});

/** POST /api/v1/schedule-entries/{id}/commands: change it on all its days, leave one out, put it back, cancel it. */
export const scheduleCommandRoute = defineSimRoute({
  method: 'POST',
  path: '/api/v1/schedule-entries/{id}/commands',
  what: 'command',
  body: scheduleCommandBody,
  handle: async (req, ctx) => {
    const instance = req.url.pathname;
    const body = req.body;
    const kept = ctx.state.scheduleEntries.get(req.params.id ?? '');
    const row = kept === undefined ? null : await shownEntry(recordsOf(ctx, req.credential), kept);
    if (kept === undefined || row === null) return refused(instance, 404, 'not-found', NOT_FOUND);
    const stale = staleIfMatch(req.headers, kept.rowVersion, instance);
    if (stale !== null) return stale;
    const from = kept.cancelled === null ? 'planned' : 'cancelled';
    const moved = attempt(scheduleEntryMachine, from, body.command, {
      actorId: req.actor.userId,
      actorRoles: req.actor.roles,
      record: {
        dayFault:
          body.command === 'leave_out'
            ? leaveOutFault(kept, body.day)
            : body.command === 'put_back'
              ? putBackFault(kept, body.day)
              : null,
      },
    });
    if (!moved.ok) return workflowProblem(moved, { instance, simulated: true });
    const on = dayOf(ctx.env.now());
    const by = personOf(req.actor);
    let next: SimScheduleEntry = {
      ...kept,
      changedOn: on,
      changedBy: by,
      rowVersion: kept.rowVersion + 1,
    };
    if (body.command === 'change') {
      const { command: _command, people: asked, ...says } = body;
      const leftOut = stillLeftOut({ ...says, leftOut: kept.leftOut });
      const wrong = unsound(wrongWith({ ...says, leftOut, about: kept.about !== null }), instance);
      if (wrong !== null) return wrong;
      const stay = kept.people.filter(({ id }) => asked.includes(id));
      const joined = insiders(
        ctx,
        row.about,
        asked.filter((id) => !stay.some((one) => one.id === id)),
        'people',
        instance,
      );
      if (joined instanceof Response) return joined;
      next = { ...next, ...says, leftOut, people: byName([...stay, ...joined]) };
    } else if (body.command === 'cancel') next = { ...next, cancelled: { on, by } };
    else {
      const others = kept.leftOut.filter((day) => day !== body.day);
      next.leftOut = body.command === 'leave_out' ? [...others, body.day].toSorted() : others;
    }
    ctx.state.scheduleEntries.set(next.id, next);
    recordActivity(ctx, req.actor, {
      action: `schedule_entry.${body.command}`,
      entity: 'schedule_entry',
      entityId: next.id,
      reason: null,
      from,
      to: moved.to,
      details: 'day' in body ? { day: body.day } : {},
    });
    const shown: ScheduleEntryRow = { ...next, about: row.about };
    return jsonResponse(200, shown, { simulated: true, etag: next.rowVersion });
  },
});
