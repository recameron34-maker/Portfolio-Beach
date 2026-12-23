import { and, asc, desc, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import type { AnyColumn, SQL } from 'drizzle-orm';
import type { Principal } from '@pb/adapters';
import { daysBetween } from '@pb/calc';
import { NOTE_WRITE_ROLES, interactionType, nextStepState } from '@pb/contracts';
import type { NextStep, NoteSubject, SponsorInteraction } from '@pb/contracts';
import { SYSTEM_USER_ID, schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { EXACT_AT_FORMAT, decodeAtWrittenIdCursor, encodeCursor } from '../common/cursor.js';

/*
 * How an interaction is read, wherever it is listed: with its sponsor, with the deal or the
 * position it is about, and as the answer to whoever wrote it (docs/04 M6, decision 0041 D24).
 * Row-level security decides what is found: the wall of the sponsor, and that of the deal or the
 * position (SEC-5.3). Nothing of a message is read but what the capture stored: when, who and the
 * draft summary. The subject hash, the message id and the lineage columns never leave here (rule 4).
 */

const { appUser, contact, interaction, interactionAttendee, investment, opportunity, task } =
  schema;
const company = schema.portfolioCompany;

/** What a task about an interaction is filed under: the next step of a note (docs/18 section 27). */
export const NOTE_ENTITY = 'rel.interaction';

/** Every interaction a reader is shown: a removed one keeps its message id and nothing else. */
export const onRecord = isNull(interaction.removedAt);
/** One a person wrote down: a captured one has the id its mailbox gave it. */
export const byHand = isNull(interaction.sourceMessageId);

/**
 * The day of an interaction. A person gives a day and no more, which is kept as its noon in UTC:
 * it is that day wherever it is read. A captured one has a moment, and the day it was in `zone`.
 */
export const occurredOn = (zone: string): SQL<string> =>
  sql<string>`to_char(${interaction.occurredAt} at time zone case when ${byHand} then 'UTC' else ${zone} end, 'YYYY-MM-DD')`;

/** Who asks, and on which day: what is due is counted from it. */
export interface Reader {
  principal: Principal;
  today: string;
}

export const writesNotes = (principal: Principal): boolean =>
  principal.roles.some((role) => (NOTE_WRITE_ROLES as readonly string[]).includes(role));

const exact = (at: AnyColumn): SQL<string> =>
  sql<string>`to_char(${at} at time zone 'UTC', ${EXACT_AT_FORMAT})`;

/** What an interaction is about, as its row names it: a deal, a position, or its sponsor alone. */
export const aboutOf = (row: {
  opportunityId: string | null;
  dealName: string | null;
  investmentId: string | null;
  investmentNumber: string | null;
  companyName: string | null;
}): NoteSubject | null => {
  if (row.opportunityId !== null && row.dealName !== null)
    return { kind: 'deal', id: row.opportunityId, name: row.dealName };
  if (row.investmentId !== null && row.investmentNumber !== null)
    return {
      kind: 'position',
      id: row.investmentId,
      name: `${row.companyName ?? ''} (${row.investmentNumber})`,
    };
  return null;
};

/** Who was on each of these interactions: the sponsor's contacts, and our own people. */
async function attendees(
  tx: Tx,
  ids: readonly string[],
): Promise<
  {
    interactionId: string;
    contactId: string | null;
    contactName: string | null;
    colleague: string | null;
  }[]
> {
  return tx
    .select({
      interactionId: interactionAttendee.interactionId,
      contactId: contact.id,
      contactName: contact.fullName,
      colleague: appUser.displayName,
    })
    .from(interactionAttendee)
    .leftJoin(contact, eq(contact.id, interactionAttendee.contactId))
    .leftJoin(appUser, eq(appUser.id, interactionAttendee.userId))
    .where(inArray(interactionAttendee.interactionId, [...ids]))
    .orderBy(asc(contact.fullName), asc(appUser.displayName));
}

/** A next step as its table holds it. */
export interface StepRow {
  id: string;
  title: string;
  dueDate: string | null;
  ownerId: string | null;
  owner: string;
  state: string;
}

/** The step as it is answered; null for a task that lacks what a next step always has. */
export function stepOf(
  { principal, today }: Reader,
  row: StepRow,
  writerId: string,
): NextStep | null {
  if (row.dueDate === null || row.ownerId === null) return null;
  return {
    id: row.id,
    title: row.title,
    dueDate: row.dueDate,
    daysToDue: daysBetween(today, row.dueDate),
    owner: { id: row.ownerId, name: row.owner },
    state: nextStepState.parse(row.state),
    isYours:
      writesNotes(principal) && (row.ownerId === principal.userId || writerId === principal.userId),
  };
}

/** The last step given with each note: one that was finished may be followed by another. */
async function lastSteps(tx: Tx, ids: readonly string[]): Promise<ReadonlyMap<string, StepRow>> {
  const rows = await tx
    .select({
      noteId: task.regardingId,
      id: task.id,
      title: task.title,
      dueDate: task.dueDate,
      ownerId: task.ownerId,
      owner: appUser.displayName,
      state: task.state,
    })
    .from(task)
    .innerJoin(appUser, eq(appUser.id, task.ownerId))
    .where(and(eq(task.regardingEntity, NOTE_ENTITY), inArray(task.regardingId, [...ids])))
    .orderBy(asc(task.createdAt), asc(task.id));
  return new Map(rows.map(({ noteId, ...row }) => [noteId ?? '', row]));
}

/** The interactions that match, newest first, a page of them: by their day, then as written. */
export async function readInteractions(
  tx: Tx,
  reader: Reader & { zone: string },
  where: SQL | undefined,
  page: { limit: number; cursor?: string | undefined },
): Promise<{ items: SponsorInteraction[]; nextCursor: string | null }> {
  const after = page.cursor === undefined ? undefined : decodeAtWrittenIdCursor(page.cursor);
  const rows = await tx
    .select({
      id: interaction.id,
      type: interaction.type,
      occurredAt: interaction.occurredAt,
      occurredOn: occurredOn(reader.zone),
      exactAt: exact(interaction.occurredAt),
      writtenAt: exact(interaction.createdAt),
      aiSummary: interaction.aiSummary,
      note: interaction.note,
      writerId: interaction.capturedBy,
      capturedBy: appUser.displayName,
      rowVersion: interaction.rowVersion,
      updatedAt: interaction.updatedAt,
      opportunityId: interaction.opportunityId,
      dealName: opportunity.name,
      investmentId: interaction.investmentId,
      investmentNumber: investment.investmentNumber,
      companyName: company.name,
    })
    .from(interaction)
    .innerJoin(appUser, eq(appUser.id, interaction.capturedBy))
    .leftJoin(opportunity, eq(opportunity.id, interaction.opportunityId))
    .leftJoin(investment, eq(investment.id, interaction.investmentId))
    .leftJoin(company, eq(company.id, investment.portfolioCompanyId))
    .where(
      and(
        where,
        onRecord,
        after === undefined
          ? undefined
          : sql`(${interaction.occurredAt}, ${interaction.createdAt}, ${interaction.id}) < (${after.at}::timestamptz, ${after.written}::timestamptz, ${after.id}::uuid)`,
      ),
    )
    .orderBy(desc(interaction.occurredAt), desc(interaction.createdAt), desc(interaction.id))
    .limit(page.limit + 1);
  const shown = rows.slice(0, page.limit);
  const last = shown.at(-1);
  if (last === undefined) return { items: [], nextCursor: null };
  const ids = shown.map(({ id }) => id);
  const people = await attendees(tx, ids);
  const steps = await lastSteps(tx, ids);
  return {
    items: shown.map((row) => {
      const on = people.filter(({ interactionId }) => interactionId === row.id);
      const step = steps.get(row.id);
      return {
        id: row.id,
        type: interactionType.parse(row.type),
        occurredAt: row.occurredAt.toISOString(),
        occurredOn: row.occurredOn,
        aiSummary: row.aiSummary,
        note: row.note,
        about: aboutOf(row),
        isYours: row.writerId === reader.principal.userId && writesNotes(reader.principal),
        correctedAt: row.note !== null && row.rowVersion > 1 ? row.updatedAt.toISOString() : null,
        nextStep: step === undefined ? null : stepOf(reader, step, row.writerId),
        contacts: on.flatMap(({ contactId, contactName }) =>
          contactId === null || contactName === null
            ? []
            : [{ id: contactId, fullName: contactName }],
        ),
        colleagues: on.flatMap(({ colleague }) => (colleague === null ? [] : [colleague])),
        capturedBy: row.capturedBy,
      };
    }),
    nextCursor:
      rows.length > page.limit ? encodeCursor([last.exactAt, last.writtenAt, last.id]) : null,
  };
}

/** A record a wall can stand in front of (core.walled_record). */
export interface Walled {
  entity: 'sponsor' | 'opportunity' | 'investment';
  id: string;
}

/**
 * Who a next step about these records can be given to: everybody on record, and behind a wall only
 * the people inside it. It is asked as the reader: a member of a wall is told of nobody else in it
 * (SEC-5.3), so a step about a walled deal is theirs to keep, while an approver, who may read the
 * members, can give it to any of them. Which roles a person signs in with is not on record, so
 * somebody who may not read notes can be named; they are shown nothing of it.
 */
export async function peopleFor(
  tx: Tx,
  records: readonly Walled[],
): Promise<{ id: string; name: string }[]> {
  const { wallMember, walledRecord } = schema;
  const walls = await tx
    .select({ entity: walledRecord.entity, id: walledRecord.entityId, wallId: walledRecord.wallId })
    .from(walledRecord)
    .where(
      or(
        ...records.map(({ entity, id }) =>
          and(eq(walledRecord.entity, entity), eq(walledRecord.entityId, id)),
        ),
      ),
    );
  const people = await tx
    .select({ id: appUser.id, name: appUser.displayName })
    .from(appUser)
    .where(and(eq(appUser.isActive, true), ne(appUser.id, SYSTEM_USER_ID)))
    .orderBy(asc(appUser.displayName), asc(appUser.id));
  if (walls.length === 0) return people;
  const members = await tx
    .select({ wallId: wallMember.wallId, userId: wallMember.userId })
    .from(wallMember)
    .where(inArray(wallMember.wallId, [...new Set(walls.map(({ wallId }) => wallId))]));
  const opens = (userId: string, { entity, id }: Walled): boolean => {
    const before = walls.filter((wall) => wall.entity === entity && wall.id === id);
    return (
      before.length === 0 ||
      members.some(
        (member) =>
          member.userId === userId && before.some(({ wallId }) => wallId === member.wallId),
      )
    );
  };
  return people.filter(({ id }) => records.every((record) => opens(id, record)));
}
