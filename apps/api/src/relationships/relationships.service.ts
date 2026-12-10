import { Injectable } from '@nestjs/common';
import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  max,
  or,
  sql,
} from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Principal } from '@pb/adapters';
import { interactionType } from '@pb/contracts';
import type { SponsorContactList, SponsorInteractionPage } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { AT_ID_CURSOR, EXACT_AT_FORMAT, decodeAtIdCursor, encodeCursor } from '../common/cursor.js';
import { ProblemError } from '../common/problem.js';
import { DbService } from '../db/db.service.js';

/*
 * The read side of contacts and interactions (docs/04 M6, docs/handoff/spec-relationships.md).
 * Row-level security decides everything a caller sees here: a sponsor behind a wall is not found,
 * and with it its contacts, its interactions and their attendees (SEC-5.3); the controller's role
 * gate keeps the personal data from the roles that read none of it (docs/05 section 2). Nothing of
 * a message is read but what the capture stored: when, who and the draft summary. The subject
 * hash, the message id and the lineage columns never leave this service (rule 4).
 */

const { contact, interaction, interactionAttendee, appUser, sponsor } = schema;

/** Every interaction a reader is shown: a removed one keeps its message id and nothing else. */
const onRecord = isNull(interaction.removedAt);

@Injectable()
export class RelationshipsService {
  constructor(private readonly db: DbService) {}

  /** A sponsor the caller cannot see is the same 404 as one that does not exist. */
  private async requireSponsor(tx: Tx, sponsorId: string): Promise<void> {
    const rows = await tx
      .select({ id: sponsor.id })
      .from(sponsor)
      .where(eq(sponsor.id, sponsorId))
      .limit(1);
    if (rows.length === 0) throw new ProblemError(404, 'not-found', 'Sponsor not found');
  }

  /** The contacts of a sponsor by name, each with the count and the latest date of its interactions. */
  async contacts(
    principal: Principal,
    requestId: string,
    sponsorId: string,
  ): Promise<SponsorContactList> {
    return this.db.run(principal, requestId, async (tx) => {
      await this.requireSponsor(tx, sponsorId);
      const people = await tx
        .select({
          id: contact.id,
          fullName: contact.fullName,
          title: contact.title,
          email: contact.email,
        })
        .from(contact)
        .where(eq(contact.sponsorId, sponsorId))
        .orderBy(asc(contact.fullName), asc(contact.id));
      // Counted by the database, from the sponsor's interactions (interaction_sponsor_idx).
      const seen = await tx
        .select({
          contactId: interactionAttendee.contactId,
          interactions: count(),
          lastAt: max(interaction.occurredAt),
        })
        .from(interaction)
        .innerJoin(interactionAttendee, eq(interactionAttendee.interactionId, interaction.id))
        .where(
          and(
            eq(interaction.sponsorId, sponsorId),
            onRecord,
            isNotNull(interactionAttendee.contactId),
          ),
        )
        .groupBy(interactionAttendee.contactId);
      const byContact = new Map(seen.map((row) => [row.contactId, row]));
      return {
        items: people.map((p) => ({
          ...p,
          interactions: byContact.get(p.id)?.interactions ?? 0,
          lastInteractionAt: byContact.get(p.id)?.lastAt?.toISOString() ?? null,
        })),
      };
    });
  }

  /** The interactions of a sponsor, newest first, paged on (occurred at, id). */
  async interactions(
    principal: Principal,
    requestId: string,
    sponsorId: string,
    opts: { limit: number; cursor?: string | undefined },
  ): Promise<SponsorInteractionPage> {
    const conditions: (SQL | undefined)[] = [eq(interaction.sponsorId, sponsorId), onRecord];
    if (opts.cursor !== undefined) {
      const key = decodeAtIdCursor(opts.cursor, AT_ID_CURSOR);
      const at = sql`${key.at}::timestamptz`;
      conditions.push(
        or(
          lt(interaction.occurredAt, at),
          and(eq(interaction.occurredAt, at), lt(interaction.id, sql`${key.id}::uuid`)),
        ),
      );
    }
    return this.db.run(principal, requestId, async (tx) => {
      await this.requireSponsor(tx, sponsorId);
      const rows = await tx
        .select({
          id: interaction.id,
          type: interaction.type,
          occurredAt: interaction.occurredAt,
          exactAt: sql<string>`to_char(${interaction.occurredAt} at time zone 'UTC', ${EXACT_AT_FORMAT})`,
          aiSummary: interaction.aiSummary,
          capturedBy: appUser.displayName,
        })
        .from(interaction)
        .innerJoin(appUser, eq(appUser.id, interaction.capturedBy))
        .where(and(...conditions))
        .orderBy(desc(interaction.occurredAt), desc(interaction.id))
        .limit(opts.limit + 1);
      const page = rows.slice(0, opts.limit);
      const ids = page.map((r) => r.id);
      const people =
        ids.length === 0
          ? []
          : await tx
              .select({
                interactionId: interactionAttendee.interactionId,
                contactId: contact.id,
                contactName: contact.fullName,
                colleague: appUser.displayName,
              })
              .from(interactionAttendee)
              .leftJoin(contact, eq(contact.id, interactionAttendee.contactId))
              .leftJoin(appUser, eq(appUser.id, interactionAttendee.userId))
              .where(inArray(interactionAttendee.interactionId, ids))
              .orderBy(asc(contact.fullName), asc(appUser.displayName));
      const last = page[page.length - 1];
      return {
        items: page.map((r) => {
          const on = people.filter((p) => p.interactionId === r.id);
          return {
            id: r.id,
            type: interactionType.parse(r.type),
            occurredAt: r.occurredAt.toISOString(),
            aiSummary: r.aiSummary,
            contacts: on.flatMap((p) =>
              p.contactId === null || p.contactName === null
                ? []
                : [{ id: p.contactId, fullName: p.contactName }],
            ),
            colleagues: on.flatMap((p) => (p.colleague === null ? [] : [p.colleague])),
            capturedBy: r.capturedBy,
          };
        }),
        nextCursor:
          rows.length > opts.limit && last !== undefined
            ? encodeCursor([last.exactAt, last.id])
            : null,
      };
    });
  }
}
