import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { AdapterSet, Principal } from '@pb/adapters';
import { addDays } from '@pb/calc';
import { noteKind } from '@pb/contracts';
import type { NextStepBody, NoteBody, NoteVersion, SponsorInteraction } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { nextStepMachine } from '@pb/workflows';
import { ProblemError } from '../common/problem.js';
import { ADAPTERS } from '../common/tokens.js';
import { requireUuid } from '../common/validate.js';
import { DbService } from '../db/db.service.js';
import type { AuditWriter } from '../db/db.service.js';
import { NOTE_ENTITY, byHand, onRecord, peopleFor, readInteractions } from './interactions.js';
import type { Walled } from './interactions.js';
import { moveStep } from './next-steps.service.js';
import { subjectOf } from './subject.js';
import type { SubjectKind } from './subject.js';

/*
 * A call, a meeting or a note a person writes down (docs/04 M6, docs/18 section 27, decision 0041
 * D24). It is a row of rel.interaction beside the captured ones, in the writer's own name. Its
 * writer alone corrects it: what it said before stays in the history of the table and is on the
 * audit trail with what it says now, for whoever may read the note. Taking one back is
 * CaptureService.remove, as for one that was captured.
 */

const { appUser, contact, interaction, interactionAttendee, task } = schema;
const NOT_FOUND = 'Note not found';

/** The day is all a person gives: noon in UTC is that day wherever it is read. */
const noonOf = (day: string): Date => new Date(`${day}T12:00:00Z`);
const dayOf = (at: Date): string => at.toISOString().slice(0, 10);

const invalid = (path: string, message: string): ProblemError =>
  new ProblemError(400, 'validation', 'Invalid body', [{ path, message }]);

interface Person {
  id: string;
  name: string;
}

const named = (people: readonly Person[]): string | null =>
  people.length === 0 ? null : people.map(({ name }) => name).join(', ');

@Injectable()
export class NotesService {
  constructor(
    private readonly db: DbService,
    @Inject(ADAPTERS) private readonly adapters: AdapterSet,
  ) {}

  async add(
    principal: Principal,
    requestId: string,
    kind: SubjectKind,
    id: string,
    body: NoteBody,
  ): Promise<SponsorInteraction> {
    this.requireDays(body);
    return this.db.run(principal, requestId, async (tx, audit) => {
      const { open, sponsorId, opportunityId, investmentId, walled } = await subjectOf(
        tx,
        kind,
        id,
      );
      if (!open)
        throw new ProblemError(
          403,
          'forbidden',
          'A note is kept with the sponsor of the deal, which you may not open.',
        );
      const there = await contactsOf(tx, sponsorId, body.contactIds);
      const [written] = await tx
        .insert(interaction)
        .values({
          type: body.type,
          occurredAt: noonOf(body.occurredOn),
          sponsorId,
          opportunityId,
          investmentId,
          note: body.note,
          capturedBy: principal.userId,
        })
        .returning();
      if (written === undefined)
        throw new ProblemError(500, 'internal', 'The note was not written');
      await addThere(tx, written.id, sponsorId, there);
      // The words are on the record and in its history: the event says only what was written down.
      await audit({
        action: 'note.add',
        entity: NOTE_ENTITY,
        entityId: written.id,
        details: {
          type: body.type,
          occurredOn: body.occurredOn,
          contacts: there.length,
          opportunityId,
          investmentId,
        },
      });
      if (body.nextStep)
        await giveStep(tx, audit, written.id, body.nextStep, await peopleFor(tx, walled));
      return this.read(tx, principal, written.id);
    });
  }

  async correct(
    principal: Principal,
    requestId: string,
    id: string,
    body: NoteBody,
  ): Promise<SponsorInteraction> {
    requireUuid(id, NOT_FOUND);
    this.requireDays(body);
    return this.db.run(principal, requestId, async (tx, audit) => {
      const [held] = await tx
        .select()
        .from(interaction)
        .where(
          and(
            eq(interaction.id, id),
            eq(interaction.capturedBy, principal.userId),
            byHand,
            onRecord,
          ),
        )
        .for('update');
      if (held === undefined) throw new ProblemError(404, 'not-found', NOT_FOUND);
      const was = await thereOn(tx, id);
      const there = await contactsOf(tx, held.sponsorId, body.contactIds);
      const [gone, come] = [without(was, there), without(there, was)];
      const changes = {
        type: { before: held.type, after: body.type },
        occurredOn: { before: dayOf(held.occurredAt), after: body.occurredOn },
        note: { before: held.note, after: body.note },
      };
      const put: Record<string, { before: string | null; after: string | null }> =
        Object.fromEntries(
          Object.entries(changes).filter(([, { before, after }]) => before !== after),
        );
      // Told by who they are: two people can have one name.
      if (gone.length + come.length > 0) put.contacts = { before: named(was), after: named(there) };
      if (Object.keys(put).length > 0) {
        if (gone.length > 0)
          await tx.delete(interactionAttendee).where(
            and(
              eq(interactionAttendee.interactionId, id),
              inArray(
                interactionAttendee.contactId,
                gone.map((person) => person.id),
              ),
            ),
          );
        await addThere(tx, id, held.sponsorId, come);
        await tx
          .update(interaction)
          .set({
            type: body.type,
            note: body.note,
            ...(changes.occurredOn.before === body.occurredOn
              ? {}
              : { occurredAt: noonOf(body.occurredOn) }),
          })
          .where(eq(interaction.id, id));
        await audit({
          action: 'note.correct',
          entity: NOTE_ENTITY,
          entityId: id,
          details: put,
        });
      }
      if (body.nextStep !== undefined) await settleStep(tx, audit, principal, held, body.nextStep);
      return this.read(tx, principal, id);
    });
  }

  /** One interaction, captured or written by hand, as the lists show it. */
  async one(principal: Principal, requestId: string, id: string): Promise<SponsorInteraction> {
    requireUuid(id, NOT_FOUND);
    return this.db.run(principal, requestId, (tx) => this.read(tx, principal, id));
  }

  /** What a note said before each correction, the latest first. */
  async versions(principal: Principal, requestId: string, id: string): Promise<NoteVersion[]> {
    requireUuid(id, NOT_FOUND);
    return this.db.run(principal, requestId, async (tx) => {
      const [held] = await tx
        .select({ id: interaction.id })
        .from(interaction)
        .where(and(eq(interaction.id, id), byHand, onRecord));
      if (held === undefined) throw new ProblemError(404, 'not-found', NOT_FOUND);
      const { rows } = await tx.execute<{
        type: string;
        occurred_on: string;
        note: string;
        at: string;
      }>(sql`select row_image->>'type' as type,
          to_char((row_image->>'occurred_at')::timestamptz at time zone 'UTC', 'YYYY-MM-DD') as occurred_on,
          row_image->>'note' as note, to_char(at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as at
        from rel.interaction_history where row_id = ${id}::uuid order by history_id`);
      return rows
        .flatMap((said, n) => {
          const next = rows[n + 1];
          // Putting right who was there leaves the words as they were.
          return next === undefined ||
            (next.note === said.note &&
              next.type === said.type &&
              next.occurred_on === said.occurred_on)
            ? []
            : [
                {
                  type: noteKind.parse(said.type),
                  occurredOn: said.occurred_on,
                  note: said.note,
                  until: next.at,
                },
              ];
        })
        .reverse();
    });
  }

  private async read(tx: Tx, principal: Principal, id: string): Promise<SponsorInteraction> {
    const { clock } = this.adapters;
    const reader = { principal, today: clock.today(), zone: clock.zone };
    const { items } = await readInteractions(tx, reader, eq(interaction.id, id), { limit: 1 });
    const [note] = items;
    if (note === undefined) throw new ProblemError(404, 'not-found', NOT_FOUND);
    return note;
  }

  private requireDays({ occurredOn, nextStep }: NoteBody): void {
    // The day is that of the portal's zone: a person further east may be a day ahead of it.
    if (occurredOn > addDays(this.adapters.clock.today(), 1))
      throw invalid('occurredOn', 'The day has not come yet: give today or an earlier day');
    if (nextStep && nextStep.dueDate < occurredOn)
      throw invalid('nextStep.dueDate', 'The next step is due before the day of the note');
  }
}

/** The contacts named, each on record with this sponsor, or a 400 on the field. */
async function contactsOf(tx: Tx, sponsorId: string, ids: readonly string[]): Promise<Person[]> {
  const wanted = [...new Set(ids)];
  if (wanted.length === 0) return [];
  const found = await tx
    .select({ id: contact.id, name: contact.fullName })
    .from(contact)
    .where(and(eq(contact.sponsorId, sponsorId), inArray(contact.id, wanted)))
    .orderBy(asc(contact.fullName), asc(contact.id));
  if (found.length < wanted.length)
    throw invalid('contactIds', 'Not a contact on record with this sponsor');
  return found;
}

const thereOn = (tx: Tx, id: string): Promise<Person[]> =>
  tx
    .select({ id: contact.id, name: contact.fullName })
    .from(interactionAttendee)
    .innerJoin(contact, eq(contact.id, interactionAttendee.contactId))
    .where(eq(interactionAttendee.interactionId, id))
    .orderBy(asc(contact.fullName), asc(contact.id));

const without = (all: readonly Person[], left: readonly Person[]): Person[] =>
  all.filter(({ id }) => !left.some((person) => person.id === id));

async function addThere(
  tx: Tx,
  interactionId: string,
  sponsorId: string,
  people: readonly Person[],
): Promise<void> {
  if (people.length > 0)
    await tx
      .insert(interactionAttendee)
      .values(people.map(({ id }) => ({ interactionId, sponsorId, contactId: id })));
}

/** The name of a person on record, also of one who can be given nothing any more. */
async function nameOf(tx: Tx, userId: string | null): Promise<string | null> {
  if (userId === null) return null;
  const [person] = await tx
    .select({ name: appUser.displayName })
    .from(appUser)
    .where(eq(appUser.id, userId));
  return person?.name ?? null;
}

/** The person a step is given to, or a 400: one who could not open it would never see it. */
function requirePerson(people: readonly Person[], id: string): Person {
  const person = people.find((one) => one.id === id);
  if (person === undefined)
    throw invalid('nextStep.ownerId', 'Give the next step to somebody on the list');
  return person;
}

async function giveStep(
  tx: Tx,
  audit: AuditWriter,
  noteId: string,
  { title, dueDate, ownerId }: NextStepBody,
  people: readonly Person[],
): Promise<void> {
  const owner = requirePerson(people, ownerId);
  const [given] = await tx
    .insert(task)
    .values({
      regardingEntity: NOTE_ENTITY,
      regardingId: noteId,
      title,
      dueDate,
      ownerId,
      state: nextStepMachine.initial,
      priority: 'normal',
    })
    .returning();
  await audit({
    action: 'next_step.add',
    entity: NOTE_ENTITY,
    entityId: noteId,
    details: {
      taskId: given?.id ?? null,
      nextStep: { before: null, after: title },
      dueDate: { before: null, after: dueDate },
      owner: { before: null, after: owner.name },
    },
  });
}

/**
 * The next step as a correction gives it: one that is open is put right or dropped, and after one
 * that was finished or dropped another is given.
 */
async function settleStep(
  tx: Tx,
  audit: AuditWriter,
  principal: Principal,
  note: typeof interaction.$inferSelect,
  step: NextStepBody | null,
): Promise<void> {
  const [last] = await tx
    .select()
    .from(task)
    .where(and(eq(task.regardingEntity, NOTE_ENTITY), eq(task.regardingId, note.id)))
    .orderBy(desc(task.createdAt), desc(task.id))
    .limit(1)
    .for('update');
  const open = last?.state === nextStepMachine.initial ? last : undefined;
  if (step === null) {
    if (open !== undefined)
      await moveStep(
        tx,
        audit,
        principal,
        { ...open, noteId: note.id, writerId: note.capturedBy },
        'cancel',
      );
    return;
  }
  const walled: Walled[] = [
    { entity: 'sponsor', id: note.sponsorId },
    ...(note.opportunityId === null
      ? []
      : [{ entity: 'opportunity' as const, id: note.opportunityId }]),
    ...(note.investmentId === null
      ? []
      : [{ entity: 'investment' as const, id: note.investmentId }]),
  ];
  const people = await peopleFor(tx, walled);
  if (open === undefined) return giveStep(tx, audit, note.id, step, people);
  // Whoever has it keeps it, though they may have left the list since.
  const to = step.ownerId === open.ownerId ? null : requirePerson(people, step.ownerId);
  const changes = {
    nextStep: { before: open.title, after: step.title },
    dueDate: { before: open.dueDate, after: step.dueDate },
    ...(to === null ? {} : { owner: { before: await nameOf(tx, open.ownerId), after: to.name } }),
  };
  const put = Object.entries(changes).filter(([, { before, after }]) => before !== after);
  if (put.length === 0) return;
  await tx
    .update(task)
    .set({ title: step.title, dueDate: step.dueDate, ownerId: step.ownerId })
    .where(eq(task.id, open.id));
  await audit({
    action: 'next_step.change',
    entity: NOTE_ENTITY,
    entityId: note.id,
    details: { taskId: open.id, ...Object.fromEntries(put) },
  });
}
