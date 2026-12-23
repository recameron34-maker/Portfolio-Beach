import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, eq, isNotNull, max, sql } from 'drizzle-orm';
import type { AdapterSet, Principal } from '@pb/adapters';
import type { SponsorContactList, SponsorInteractionPage } from '@pb/contracts';
import { schema } from '@pb/db';
import { ADAPTERS } from '../common/tokens.js';
import { DbService } from '../db/db.service.js';
import { occurredOn, onRecord, peopleFor, readInteractions, writesNotes } from './interactions.js';
import { aboutSubject, subjectOf } from './subject.js';
import type { SubjectKind } from './subject.js';

/*
 * The read side of contacts and interactions (docs/04 M6, docs/handoff/spec-relationships.md).
 * Row-level security decides everything a caller sees here: a sponsor behind a wall is not found,
 * and with it its contacts, its interactions and their attendees (SEC-5.3); the controller's role
 * gate keeps the personal data from the roles that read none of it (docs/05 section 2). Nothing of
 * a message is read but what the capture stored: when, who and the draft summary. The subject
 * hash, the message id and the lineage columns never leave this service (rule 4).
 */

const { contact, interaction, interactionAttendee } = schema;

@Injectable()
export class RelationshipsService {
  constructor(
    private readonly db: DbService,
    @Inject(ADAPTERS) private readonly adapters: AdapterSet,
  ) {}

  /** The contacts of a sponsor by name, each with the count and the latest date of its interactions. */
  async contacts(
    principal: Principal,
    requestId: string,
    sponsorId: string,
  ): Promise<SponsorContactList> {
    return this.db.run(principal, requestId, async (tx) => {
      await subjectOf(tx, 'sponsor', sponsorId);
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
          lastOn: sql<string>`max(${occurredOn(this.adapters.clock.zone)})`,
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
          lastInteractionOn: byContact.get(p.id)?.lastOn ?? null,
        })),
      };
    });
  }

  /**
   * The interactions of a sponsor, a deal or a position, newest first, and to whom a next step
   * about it can be given (nobody, for a reader who writes none).
   */
  async interactions(
    principal: Principal,
    requestId: string,
    kind: SubjectKind,
    id: string,
    page: { limit: number; cursor?: string | undefined },
  ): Promise<SponsorInteractionPage> {
    const { clock } = this.adapters;
    const today = clock.today();
    return this.db.run(principal, requestId, async (tx) => {
      const { open, walled } = await subjectOf(tx, kind, id);
      const which = await aboutSubject(tx, kind, id);
      const reader = { principal, today, zone: clock.zone };
      const found = await readInteractions(tx, reader, which, page);
      const people = open && writesNotes(principal) ? await peopleFor(tx, walled) : [];
      return { asOf: today, ...found, people };
    });
  }
}
