import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, isNull, lte, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { AdapterSet, Principal } from '@pb/adapters';
import { recordKind, scheduleKind, scheduleRepeat } from '@pb/contracts';
import type {
  Person,
  RecordKey,
  ScheduleCommandBody,
  ScheduleEntriesAdded,
  ScheduleEntryBody,
  ScheduleEntryRow,
} from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import {
  attempt,
  leaveOutFault,
  putBackFault,
  scheduleEntryMachine,
  scheduleFaults,
  stillLeftOut,
} from '@pb/workflows';
import type { ScheduleDays, ScheduleEntryState, ScheduleFacts } from '@pb/workflows';
import { dayOnRecord, zoneOf } from '../common/dates.js';
import { ProblemError, workflowProblem } from '../common/problem.js';
import { requireFreshRow } from '../common/row-version.js';
import { ADAPTERS } from '../common/tokens.js';
import { requireUuid } from '../common/validate.js';
import { DbService } from '../db/db.service.js';
import type { AuditWriter } from '../db/db.service.js';
import { loadRecordRefs, recordKeyText, requireInside, requireRecord } from './records.js';

/*
 * What the team writes on its schedule itself (decision 0041 D50, docs/18 section 26). An entry
 * follows the record it is about as a task does: one about a walled deal is read, changed and
 * cancelled inside its wall only, which row-level security holds (migration 0097), and nobody is
 * named who could not open it. The audit trail is read outside the walls, so its events carry no
 * title, no place and no note, only that they changed. What is wrong with an entry is one rule for
 * the form, this service and the preview (controls-schedule.ts of @pb/workflows).
 */

const entry = schema.scheduleEntry;
const named = schema.schedulePerson;
const author = alias(schema.appUser, 'schedule_author');
const changer = alias(schema.appUser, 'schedule_changer');
const canceller = alias(schema.appUser, 'schedule_canceller');
const ENTITY = 'ops.schedule_entry';
const NOT_FOUND = 'Entry not found';
/** What regarding_entity says of an entry about nothing on record, as ops.task does. */
const NOTHING = 'none';

/** An hour of the day without its seconds, as a person writes it. */
const hour = (column: typeof entry.startsAt | typeof entry.endsAt): SQL<string | null> =>
  sql<string | null>`to_char(${column}, 'HH24:MI')`;

const personOf = (id: string | null, name: string | null): Person | null =>
  id === null || name === null ? null : { id, name };

/** The record an entry is about, by the two columns that say so. */
const aboutOf = (regardingEntity: string, regardingId: string | null): RecordKey | null => {
  const entity = recordKind.safeParse(regardingEntity);
  return entity.success && regardingId !== null ? { entity: entity.data, id: regardingId } : null;
};

type Kept = typeof entry.$inferSelect;
const stateOf = ({ cancelledAt }: Pick<Kept, 'cancelledAt'>): ScheduleEntryState =>
  cancelledAt === null ? 'planned' : 'cancelled';

const daysOf = (kept: Kept): ScheduleDays => ({
  firstDay: kept.firstDay,
  lastDay: kept.lastDay,
  repeats: scheduleRepeat.parse(kept.repeats),
  repeatsUntil: kept.repeatsUntil,
  leftOut: kept.leftOut,
});

/** Everybody the entries are for, by entry, each list by name. */
async function peopleOf(tx: Tx, ids: readonly string[]): Promise<ReadonlyMap<string, Person[]>> {
  const out = new Map<string, Person[]>();
  if (ids.length === 0) return out;
  const { appUser } = schema;
  const rows = await tx
    .select({ entryId: named.entryId, id: appUser.id, name: appUser.displayName })
    .from(named)
    .innerJoin(appUser, eq(appUser.id, named.userId))
    .where(inArray(named.entryId, [...ids]))
    .orderBy(asc(appUser.displayName), asc(appUser.id));
  for (const { entryId, ...person } of rows)
    out.set(entryId, [...(out.get(entryId) ?? []), person]);
  return out;
}

/** What the calendar shows of an entry; the days it falls on are the rule's. */
export interface TeamEntry extends ScheduleDays {
  id: string;
  kind: ScheduleFacts['kind'];
  title: string | null;
  startsAt: string | null;
  endsAt: string | null;
  place: string | null;
  about: RecordKey | null;
  people: string[];
}

/** The entries that can have a day in the window: not cancelled, begun by its end and not over before it. */
export async function loadTeamEntries(
  tx: Tx,
  { from, to }: { from: string; to: string },
): Promise<TeamEntry[]> {
  const rows = await tx
    .select({
      id: entry.id,
      kind: entry.kind,
      title: entry.title,
      firstDay: entry.firstDay,
      lastDay: entry.lastDay,
      startsAt: hour(entry.startsAt),
      endsAt: hour(entry.endsAt),
      place: entry.place,
      repeats: entry.repeats,
      repeatsUntil: entry.repeatsUntil,
      leftOut: entry.leftOut,
      regardingEntity: entry.regardingEntity,
      regardingId: entry.regardingId,
    })
    .from(entry)
    .where(
      and(
        isNull(entry.cancelledAt),
        lte(entry.firstDay, to),
        sql`case when ${entry.repeats} = 'never' then ${entry.lastDay} >= ${from}::date
          else coalesce(${entry.repeatsUntil} + (${entry.lastDay} - ${entry.firstDay}) >= ${from}::date, true) end`,
      ),
    )
    .orderBy(asc(entry.firstDay), asc(entry.id));
  const people = await peopleOf(
    tx,
    rows.map(({ id }) => id),
  );
  return rows.map(({ regardingEntity, regardingId, ...row }) => ({
    ...row,
    kind: scheduleKind.parse(row.kind),
    repeats: scheduleRepeat.parse(row.repeats),
    about: aboutOf(regardingEntity, regardingId),
    people: (people.get(row.id) ?? []).map(({ id }) => id),
  }));
}

/** Where something is wrong with an entry, and what: `under` says which one of several it is. */
const wrongWith = (facts: ScheduleFacts, under = ''): { path: string; message: string }[] =>
  scheduleFaults(facts).map(({ field, says }) => ({ path: `${under}${field}`, message: says }));

/** 400, with the sentence of each field, when the rule finds anything wrong with what was sent. */
function requireNone(wrong: ReturnType<typeof wrongWith>): void {
  if (wrong.length > 0) throw new ProblemError(400, 'validation', 'Invalid body', wrong);
}

/** An entry nobody has written yet, as the rule asks for it. */
const factsOfNew = ({ about, ...says }: ScheduleEntryBody): ScheduleFacts => ({
  ...says,
  leftOut: [],
  about: about !== null,
});

/** What was and what is, for the facts of a change that are different afterwards. */
function changed(before: Record<string, unknown>, after: Record<string, unknown>): object {
  return Object.fromEntries(
    Object.keys(after)
      .filter((fact) => JSON.stringify(before[fact]) !== JSON.stringify(after[fact]))
      .map((fact) => [fact, { before: before[fact], after: after[fact] }]),
  );
}

@Injectable()
export class ScheduleService {
  constructor(
    private readonly db: DbService,
    @Inject(ADAPTERS) private readonly adapters: AdapterSet,
  ) {}

  one(principal: Principal, requestId: string, id: string): Promise<ScheduleEntryRow> {
    requireUuid(id, NOT_FOUND);
    return this.db.run(principal, requestId, (tx) => this.read(tx, id));
  }

  add(principal: Principal, requestId: string, body: ScheduleEntryBody): Promise<ScheduleEntryRow> {
    requireNone(wrongWith(factsOfNew(body)));
    return this.db.run(principal, requestId, async (tx, audit) =>
      this.read(tx, await this.insert(tx, audit, body, '')),
    );
  }

  /** Several in one go: each with an event of its own, and none of them where one is refused. */
  addAll(
    principal: Principal,
    requestId: string,
    entries: readonly ScheduleEntryBody[],
  ): Promise<ScheduleEntriesAdded> {
    const under = (at: number): string => `entries.${String(at)}.`;
    requireNone(entries.flatMap((body, at) => wrongWith(factsOfNew(body), under(at))));
    return this.db.run(principal, requestId, async (tx, audit) => {
      const ids: string[] = [];
      for (const [at, body] of entries.entries())
        ids.push(await this.insert(tx, audit, body, under(at)));
      return { ids };
    });
  }

  /** Writes a sound entry and its event, for people who can open the record it is about. */
  private async insert(
    tx: Tx,
    audit: AuditWriter,
    { about, people: asked, ...says }: ScheduleEntryBody,
    under: string,
  ): Promise<string> {
    const people = [...new Set(asked)];
    if (about !== null) await requireRecord(tx, about);
    await requireInside(tx, about, people, `${under}people`);
    const added = (
      await tx
        .insert(entry)
        .values({
          ...says,
          regardingEntity: about?.entity ?? NOTHING,
          regardingId: about?.id ?? null,
        })
        .returning()
    )[0];
    if (added === undefined)
      throw new ProblemError(500, 'internal', 'schedule: the entry was not written');
    if (people.length > 0)
      await tx.insert(named).values(people.map((userId) => ({ entryId: added.id, userId })));
    const { title: _title, place: _place, note: _note, ...when } = says;
    await audit({
      action: 'schedule_entry.add',
      entity: ENTITY,
      entityId: added.id,
      details: {
        ...when,
        about,
        people,
        state: { before: null, after: scheduleEntryMachine.initial },
      },
    });
    return added.id;
  }

  command(
    principal: Principal,
    requestId: string,
    id: string,
    body: ScheduleCommandBody,
    ifMatch: readonly number[] | undefined,
  ): Promise<ScheduleEntryRow> {
    requireUuid(id, NOT_FOUND);
    return this.db.run(principal, requestId, async (tx, audit) => {
      // Read first and locked then, as a task is: one the caller does not read is not found, and
      // one they read and may not change is refused by role.
      const seen = (await tx.select({ id: entry.id }).from(entry).where(eq(entry.id, id)))[0];
      if (seen === undefined) throw new ProblemError(404, 'not-found', NOT_FOUND);
      const kept = (await tx.select().from(entry).where(eq(entry.id, id)).for('update'))[0];
      if (kept === undefined) throw new ProblemError(404, 'not-found', NOT_FOUND);
      requireFreshRow(ifMatch, kept.rowVersion, 'schedule_entry');
      const from = stateOf(kept);
      const days = daysOf(kept);
      const result = attempt(scheduleEntryMachine, from, body.command, {
        actorId: principal.userId,
        actorRoles: principal.roles,
        record: {
          dayFault:
            body.command === 'leave_out'
              ? leaveOutFault(days, body.day)
              : body.command === 'put_back'
                ? putBackFault(days, body.day)
                : null,
        },
      });
      if (!result.ok) throw workflowProblem(result);
      const state = { before: from, after: result.to };
      const details =
        body.command === 'change'
          ? await this.change(tx, kept, body)
          : await this.move(tx, kept, body, principal.userId);
      await audit({
        action: `schedule_entry.${body.command}`,
        entity: ENTITY,
        entityId: id,
        details: { state, ...details },
      });
      return this.read(tx, id);
    });
  }

  /** The whole entry as the person left it, on every day it comes; what its event says of it. */
  private async change(
    tx: Tx,
    kept: Kept,
    { command: _command, people: asked, ...says }: ScheduleCommandBody & { command: 'change' },
  ): Promise<object> {
    const leftOut = stillLeftOut({ ...says, leftOut: kept.leftOut });
    const about = aboutOf(kept.regardingEntity, kept.regardingId);
    requireNone(wrongWith({ ...says, leftOut, about: about !== null }));
    const before = (await tx.select().from(named).where(eq(named.entryId, kept.id)))
      .map(({ userId }) => userId)
      .sort();
    const people = [...new Set(asked)].sort();
    const [joined, gone] = [
      people.filter((id) => !before.includes(id)),
      before.filter((id) => !people.includes(id)),
    ];
    await requireInside(tx, about, joined, 'people');
    await this.write(tx, kept, { ...says, leftOut });
    if (gone.length > 0)
      await tx.delete(named).where(and(eq(named.entryId, kept.id), inArray(named.userId, gone)));
    if (joined.length > 0)
      await tx.insert(named).values(joined.map((userId) => ({ entryId: kept.id, userId })));
    const { title, place, note, ...when } = says;
    const [startsAt, endsAt] = [kept.startsAt, kept.endsAt].map((at) => at?.slice(0, 5) ?? null);
    return {
      ...changed(
        { ...daysOf(kept), kind: kept.kind, startsAt, endsAt, people: before },
        { ...when, leftOut, people },
      ),
      titleChanged: title !== kept.title,
      placeChanged: place !== kept.place,
      noteChanged: note !== kept.note,
    };
  }

  /** One day left out or put back, or all of it cancelled; what its event says of it. */
  private async move(
    tx: Tx,
    kept: Kept,
    body: Exclude<ScheduleCommandBody, { command: 'change' }>,
    by: string,
  ): Promise<object> {
    if (body.command === 'cancel') {
      await this.write(tx, kept, { cancelledAt: sql`now()`, cancelledBy: by });
      return {};
    }
    const others = kept.leftOut.filter((day) => day !== body.day);
    await this.write(tx, kept, {
      leftOut: body.command === 'leave_out' ? [...others, body.day].sort() : others,
    });
    return { day: body.day };
  }

  private async write(
    tx: Tx,
    { id, rowVersion }: Kept,
    set: Parameters<ReturnType<Tx['update']>['set']>[0],
  ): Promise<void> {
    const written = await tx
      .update(entry)
      .set(set)
      .where(and(eq(entry.id, id), eq(entry.rowVersion, rowVersion)))
      .returning();
    if (written.length === 0)
      throw new ProblemError(
        409,
        'conflict',
        'schedule: somebody else changed the entry first; open it again',
      );
  }

  private async read(tx: Tx, id: string): Promise<ScheduleEntryRow> {
    const zone = zoneOf(this.adapters.clock);
    const row = (
      await tx
        .select({
          kept: entry,
          startsAt: hour(entry.startsAt),
          endsAt: hour(entry.endsAt),
          createdOn: dayOnRecord(entry.createdAt, zone),
          createdBy: author.displayName,
          changedOn: dayOnRecord(entry.updatedAt, zone),
          changedBy: changer.displayName,
          cancelledOn: sql<string | null>`${dayOnRecord(entry.cancelledAt, zone)}`,
          cancelledBy: canceller.displayName,
        })
        .from(entry)
        .leftJoin(author, eq(author.id, entry.createdBy))
        .leftJoin(changer, eq(changer.id, entry.updatedBy))
        .leftJoin(canceller, eq(canceller.id, entry.cancelledBy))
        .where(eq(entry.id, id))
    )[0];
    if (row === undefined) throw new ProblemError(404, 'not-found', NOT_FOUND);
    const { kept } = row;
    const about = aboutOf(kept.regardingEntity, kept.regardingId);
    const names = await loadRecordRefs(tx, zone, about === null ? [] : [about]);
    return {
      id,
      kind: scheduleKind.parse(kept.kind),
      title: kept.title,
      ...daysOf(kept),
      leftOut: kept.leftOut,
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      place: kept.place,
      note: kept.note,
      about: about === null ? null : (names.get(recordKeyText(about)) ?? null),
      people: (await peopleOf(tx, [id])).get(id) ?? [],
      cancelled:
        row.cancelledOn === null
          ? null
          : { on: row.cancelledOn, by: personOf(kept.cancelledBy, row.cancelledBy) },
      createdOn: row.createdOn,
      createdBy: personOf(kept.createdBy, row.createdBy),
      changedOn: row.changedOn,
      changedBy: personOf(kept.updatedBy, row.changedBy),
      rowVersion: kept.rowVersion,
    };
  }
}
