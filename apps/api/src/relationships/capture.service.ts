import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { and, arrayOverlaps, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { AdapterSet, MailMessage, Principal } from '@pb/adapters';
import {
  SKIP_SUMMARY,
  addRedactionCounts,
  buildInput,
  interactionSummarySchema,
  messagePage,
  normalizeSubject,
  promptRef,
  quotesMessage,
  redact,
  summaryProblem,
  zeroRedactionCounts,
} from '@pb/ai';
import { schema } from '@pb/db';
import type { AppRole } from '@pb/db';
import { nextStepMachine } from '@pb/workflows';
import type { Logger } from '../common/logging.js';
import { ProblemError } from '../common/problem.js';
import { ADAPTERS, DEFINITIONS, LOGGER } from '../common/tokens.js';
import { requireUuid } from '../common/validate.js';
import { DbService } from '../db/db.service.js';
import { FlagsService } from '../flags/flags.service.js';
import { NOTE_ENTITY } from './interactions.js';
import { moveStep } from './next-steps.service.js';
import { captureSettingsOf } from './settings.js';

/*
 * Mail capture (docs/04 M6, docs/handoff/spec-relationships.md). A signed-in person who has
 * opted in asks for their own mailbox to be read (decision 0028, D28: delegated, no stored token,
 * no background run). A message in scope becomes one interaction: metadata, the people on it and
 * a summary. The subject and the body live in this method's memory for one run and go nowhere
 * else: not to the database, not to a log, not into an error (rule 4, SEC-6.4, SEC-11.4), and
 * to the model only after redaction (SEC-8.7).
 */

/** The switch (ops.feature_flag): off, no mailbox is read and no model is asked. */
export const CAPTURE_SWITCH = 'adapter.mail';

/** The roles that work with sponsors: they opt in, capture and remove what they captured. */
const CAPTURE_ROLES: readonly AppRole[] = ['deal_team', 'approver', 'operations'];

/** Why a message a run read left no row. Anything behind a wall is counted as excluded, so the count never confirms a wall. */
export const SKIP_REASONS = [
  'internal_only',
  'automated',
  'no_known_contact',
  'several_sponsors',
  'excluded',
  'duplicate',
  'failed',
] as const;
export type SkipReason = (typeof SKIP_REASONS)[number];

export interface CaptureResult {
  /** Messages the mailbox gave for the lookback window. */
  read: number;
  /** Interactions stored by this run. */
  captured: number;
  skipped: Record<SkipReason, number>;
}

export interface CaptureOptIn {
  scopes: string[];
  optedInAt: string;
}

interface Candidate {
  message: MailMessage;
  sponsorId: string;
  contactIds: string[];
  userIds: string[];
  summary: string;
  modelId: string;
}

const { contact, captureOptin, interaction, interactionAttendee, task } = schema;
const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');
const notOptedIn = (): ProblemError =>
  new ProblemError(409, 'not-opted-in', 'Mail capture is opt-in: opt in before capturing');

@Injectable()
export class CaptureService {
  constructor(
    private readonly db: DbService,
    @Inject(ADAPTERS) private readonly adapters: AdapterSet,
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(DEFINITIONS) private readonly definitions: unknown,
    private readonly flags: FlagsService,
  ) {}

  /** The person's own opt-in, or null (SEC-13.1). */
  async optInOf(principal: Principal, requestId: string): Promise<CaptureOptIn | null> {
    const rows = await this.db.run(principal, requestId, (tx) =>
      tx.select().from(captureOptin).where(eq(captureOptin.userId, principal.userId)),
    );
    const row = rows[0];
    return row ? { scopes: row.scopes, optedInAt: row.optedInAt.toISOString() } : null;
  }

  /** Opts the person in to mail capture; a second call changes nothing. */
  async optIn(principal: Principal, requestId: string): Promise<CaptureOptIn> {
    this.requireCaptureRole(principal);
    await this.db.run(principal, requestId, async (tx, audit) => {
      const added = await tx
        .insert(captureOptin)
        .values({
          userId: principal.userId,
          scopes: ['mail'],
          optedInAt: new Date(this.adapters.clock.now()),
        })
        .onConflictDoNothing({ target: captureOptin.userId })
        .returning();
      if (added.length > 0)
        await audit({ action: 'relationships.opt_in', entity: 'rel.capture_optin' });
    });
    const current = await this.optInOf(principal, requestId);
    if (current === null) throw notOptedIn();
    return current;
  }

  /** Opts the person out: the row is deleted, and what was captured stays until they remove it. */
  async optOut(principal: Principal, requestId: string): Promise<void> {
    await this.db.run(principal, requestId, async (tx, audit) => {
      const removed = await tx
        .delete(captureOptin)
        .where(eq(captureOptin.userId, principal.userId))
        .returning();
      if (removed.length > 0)
        await audit({ action: 'relationships.opt_out', entity: 'rel.capture_optin' });
    });
  }

  /**
   * Removes an interaction the person captured (SEC-13.2), or a note they wrote by hand: the
   * summary, the subject hash and the words are blanked and the attendees deleted; the message id
   * stays, so the message is never captured again. A next step of a note that is still open is
   * dropped with it. Somebody else's interaction, and one that does not exist, are the same 404.
   */
  async remove(principal: Principal, requestId: string, interactionId: string): Promise<void> {
    const missing = 'Unknown interaction';
    requireUuid(interactionId, missing);
    await this.db.run(principal, requestId, async (tx, audit) => {
      const own = await tx
        .select({ messageId: interaction.sourceMessageId })
        .from(interaction)
        .where(
          and(
            eq(interaction.id, interactionId),
            eq(interaction.capturedBy, principal.userId),
            isNull(interaction.removedAt),
          ),
        )
        .for('update');
      const [held] = own;
      if (held === undefined) throw new ProblemError(404, 'not-found', missing);
      await tx
        .delete(interactionAttendee)
        .where(eq(interactionAttendee.interactionId, interactionId));
      await tx
        .update(interaction)
        .set({
          removedAt: new Date(this.adapters.clock.now()),
          aiSummary: null,
          subjectHash: null,
          note: null,
        })
        .where(eq(interaction.id, interactionId));
      await audit(
        held.messageId === null
          ? { action: 'note.remove', entity: NOTE_ENTITY, entityId: interactionId }
          : {
              action: 'relationships.remove_interaction',
              entity: NOTE_ENTITY,
              entityId: interactionId,
            },
      );
      const steps = await tx
        .select()
        .from(task)
        .where(
          and(
            eq(task.regardingEntity, NOTE_ENTITY),
            eq(task.regardingId, interactionId),
            eq(task.state, nextStepMachine.initial),
          ),
        );
      for (const step of steps)
        await moveStep(
          tx,
          audit,
          principal,
          { ...step, noteId: interactionId, writerId: principal.userId },
          'cancel',
        );
    });
  }

  /** Reads the person's own mailbox for the lookback window and stores what is in scope. */
  async capture(principal: Principal, requestId: string): Promise<CaptureResult> {
    this.requireCaptureRole(principal);
    if (!(await this.flags.isEnabled(CAPTURE_SWITCH)))
      throw new ProblemError(
        409,
        'kill-switch',
        `Mail capture is switched off (${CAPTURE_SWITCH})`,
      );
    const settings = captureSettingsOf(this.definitions);
    // The opt-in comes first: without one the mailbox is never read (SEC-13.1).
    const mailbox = await this.db.run(principal, requestId, async (tx) => {
      const optedIn = await tx
        .select({ id: captureOptin.id })
        .from(captureOptin)
        .where(
          and(
            eq(captureOptin.userId, principal.userId),
            sql`'mail' = any (${captureOptin.scopes})`,
          ),
        );
      if (optedIn.length === 0) throw notOptedIn();
      const me = await tx
        .select({ email: schema.appUser.email })
        .from(schema.appUser)
        .where(eq(schema.appUser.id, principal.userId));
      return me[0]?.email ?? null;
    });
    if (mailbox === null || mailbox === '') throw notOptedIn();

    const since = new Date(
      this.adapters.clock.nowMs() - settings.lookbackDays * 86_400_000,
    ).toISOString();
    let messages: MailMessage[];
    try {
      messages = await this.adapters.mail.listMessages(mailbox, since);
    } catch (error) {
      // The name only: an adapter's message may quote what it was reading.
      this.logger.warn(
        { request_id: requestId, user_id: principal.userId, error_name: errorName(error) },
        'mail capture: the mailbox could not be read',
      );
      throw new ProblemError(502, 'mail-unavailable', 'The mailbox could not be read');
    }
    messages = [...messages].sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));

    const skipped = Object.fromEntries(SKIP_REASONS.map((r) => [r, 0])) as Record<
      SkipReason,
      number
    >;
    const redactions = zeroRedactionCounts();
    const lower = (address: string): string => address.trim().toLowerCase();
    const participants = (m: MailMessage): string[] => [m.from, ...m.to].map(lower);
    const addresses = [...new Set(messages.flatMap(participants))];

    // The contacts the person can see. A contact of a walled sponsor is not among them outside the
    // wall, and a message with such a participant is left alone (below): read as an unknown
    // address it would be summarized, names and all, under another sponsor (SEC-5.3).
    const known =
      addresses.length === 0
        ? []
        : await this.db.run(principal, requestId, (tx) =>
            tx
              .select({
                id: contact.id,
                sponsorId: contact.sponsorId,
                email: contact.email,
                otherEmails: contact.otherEmails,
              })
              .from(contact)
              .where(reachedAt(addresses)),
          );
    // A main address says who it is before another one does.
    const contactByEmail = new Map([
      ...known.flatMap((c) => c.otherEmails.map((address) => [lower(address), c] as const)),
      ...known.map((c) => [c.email, c] as const),
    ]);
    const background = await this.background(
      messages.map((m) => m.id),
      addresses,
    );
    const visible = new Set(known.map((c) => c.id));
    const behindWall = new Set(
      background.contacts
        .filter((c) => !visible.has(c.id))
        .flatMap((c) => [c.email, ...c.otherEmails].map(lower)),
    );
    const seen = new Set(background.captured);
    const ref = promptRef('interaction_summary');
    const candidates: Candidate[] = [];
    let tokensIn = 0;
    let tokensOut = 0;

    for (const message of messages) {
      const sender = lower(message.from);
      if (message.isInternalOnly) {
        skipped.internal_only += 1;
        continue;
      }
      const localPart = sender.split('@')[0] ?? '';
      if (settings.automatedSenderPrefixes.some((prefix) => localPart.startsWith(prefix))) {
        skipped.automated += 1;
        continue;
      }
      if (participants(message).some((address) => behindWall.has(address))) {
        skipped.excluded += 1;
        continue;
      }
      const contacts = [...new Set(participants(message))].flatMap((address) => {
        const found = contactByEmail.get(address);
        return found ? [found] : [];
      });
      if (contacts.length === 0) {
        skipped.no_known_contact += 1;
        continue;
      }
      const sponsorIds = [...new Set(contacts.map((c) => c.sponsorId))];
      const sponsorId = sponsorIds[0];
      if (sponsorIds.length !== 1 || sponsorId === undefined) {
        skipped.several_sponsors += 1;
        continue;
      }
      if (seen.has(message.id)) {
        skipped.duplicate += 1;
        continue;
      }
      seen.add(message.id);
      const text = `${message.subject}\n${message.body}`.toLowerCase();
      if (
        settings.excludedMarkers.some((marker) => text.includes(marker)) ||
        // A walled sponsor may be named in its own interactions, which sit behind its wall.
        background.walledNames.some((w) => w.sponsorId !== sponsorId && mentions(text, w.name))
      ) {
        skipped.excluded += 1;
        continue;
      }
      const subject = redact(message.subject);
      const body = redact(message.body);
      addRedactionCounts(redactions, subject.counts);
      addRedactionCounts(redactions, body.counts);
      let summary: string;
      let modelId: string;
      try {
        const input = buildInput({
          metadata: { message_key: sha256(message.id) },
          pages: [messagePage(subject.text, body.text)],
        });
        const res = await this.adapters.ai.complete(
          { promptId: ref.promptId, promptVersion: ref.promptVersion, input },
          interactionSummarySchema,
        );
        tokensIn += res.tokensIn;
        tokensOut += res.tokensOut;
        summary = res.output.summary;
        modelId = res.modelId;
      } catch (error) {
        // Never the message of the error: a model or a parser may quote its input in it.
        this.logger.warn(
          { request_id: requestId, prompt_id: ref.promptId, error_name: errorName(error) },
          'mail capture: the summary call failed',
        );
        skipped.failed += 1;
        seen.delete(message.id);
        continue;
      }
      if (summary.trim() === SKIP_SUMMARY) {
        skipped.excluded += 1;
        continue;
      }
      // A summary that repeats the message is the message: refused whatever the model did (rule 4).
      const problem =
        summaryProblem(summary) ??
        (quotesMessage(
          summary,
          [message.subject, message.body, subject.text, body.text],
          settings.quote,
        )
          ? 'quoted'
          : null);
      if (problem !== null) {
        this.logger.warn(
          { request_id: requestId, prompt_id: ref.promptId, refused: problem },
          'mail capture: the summary was refused',
        );
        skipped.failed += 1;
        continue;
      }
      const addressed = new Set(participants(message));
      candidates.push({
        message,
        sponsorId,
        contactIds: contacts.map((c) => c.id),
        userIds: [
          principal.userId,
          ...background.optedIn
            .filter((u) => u.id !== principal.userId && addressed.has(u.email))
            .map((u) => u.id),
        ],
        summary: summary.trim(),
        modelId,
      });
    }

    let captured = 0;
    await this.db.run(principal, requestId, async (tx, audit) => {
      for (const c of candidates) {
        const stored = await tx
          .insert(interaction)
          .values({
            sponsorId: c.sponsorId,
            type: 'email',
            occurredAt: new Date(c.message.receivedAt),
            subjectHash: sha256(normalizeSubject(c.message.subject)),
            aiSummary: c.summary,
            capturedBy: principal.userId,
            sourceMessageId: c.message.id,
            promptId: ref.promptId,
            promptVersion: ref.promptVersion,
            modelId: c.modelId,
          })
          .onConflictDoNothing({ target: interaction.sourceMessageId })
          .returning();
        const id = stored[0]?.id;
        if (id === undefined) {
          // Somebody captured the same message while this run was reading.
          skipped.duplicate += 1;
          continue;
        }
        await tx.insert(interactionAttendee).values([
          ...c.contactIds.map((contactId) => ({
            interactionId: id,
            sponsorId: c.sponsorId,
            contactId,
          })),
          ...c.userIds.map((userId) => ({ interactionId: id, sponsorId: c.sponsorId, userId })),
        ]);
        captured += 1;
      }
      await audit({
        action: 'relationships.capture',
        entity: 'rel.interaction',
        details: { read: messages.length, captured, skipped },
      });
    });

    this.logger.info(
      {
        request_id: requestId,
        user_id: principal.userId,
        prompt_id: ref.promptId,
        prompt_version: ref.promptVersion,
        tokens_in: tokensIn,
        tokens_out: tokensOut,
        read: messages.length,
        captured,
        skipped,
        redactions,
      },
      'mail capture',
    );
    return { read: messages.length, captured, skipped };
  }

  /**
   * What a run needs that the person may not read, looked up as the system actor and never
   * returned: which of the messages are already captured (by anyone, removed ones included),
   * every contact among the participants, so one the person cannot see is told from a stranger,
   * the names of walled deals, of the companies of walled positions and of walled sponsors and
   * their people (lowercased), so a message about one is never summarized (SEC-5.3), and who has
   * opted in, so a colleague is named as an attendee only then (SEC-13.1). A company and a sponsor
   * are named by every name they go by, the one of a record joined with them among them.
   */
  private background(
    messageIds: readonly string[],
    addresses: readonly string[],
  ): Promise<{
    captured: string[];
    contacts: { id: string; email: string; otherEmails: string[] }[];
    /** A walled sponsor's names carry its id; a deal's and a company's apply under every sponsor. */
    walledNames: { name: string; sponsorId: string | null }[];
    optedIn: { id: string; email: string }[];
  }> {
    return this.db.runAsSystem(async (tx) => {
      const captured =
        messageIds.length === 0
          ? []
          : await tx
              .select({ id: interaction.sourceMessageId })
              .from(interaction)
              .where(inArray(interaction.sourceMessageId, [...messageIds]));
      const contacts =
        addresses.length === 0
          ? []
          : await tx
              .select({ id: contact.id, email: contact.email, otherEmails: contact.otherEmails })
              .from(contact)
              .where(reachedAt(addresses));
      const walled = (entity: string) =>
        tx
          .select({ id: schema.walledRecord.entityId })
          .from(schema.walledRecord)
          .where(eq(schema.walledRecord.entity, entity));
      const deals = await tx
        .select({ name: schema.opportunity.name, company: schema.opportunity.companyName })
        .from(schema.opportunity)
        .where(inArray(schema.opportunity.id, walled('opportunity')));
      const positions = await tx
        .select({ company: schema.portfolioCompany.name })
        .from(schema.investment)
        .innerJoin(
          schema.portfolioCompany,
          eq(schema.portfolioCompany.id, schema.investment.portfolioCompanyId),
        )
        .where(inArray(schema.investment.id, walled('investment')));
      const otherCompanies = await tx
        .select({ company: schema.companyAlias.alias })
        .from(schema.investment)
        .innerJoin(
          schema.companyAlias,
          eq(schema.companyAlias.portfolioCompanyId, schema.investment.portfolioCompanyId),
        )
        .where(inArray(schema.investment.id, walled('investment')));
      const sponsors = await tx
        .select({ sponsorId: schema.sponsor.id, name: schema.sponsor.name })
        .from(schema.sponsor)
        .where(inArray(schema.sponsor.id, walled('sponsor')));
      const otherSponsors = await tx
        .select({ sponsorId: schema.recordAlias.sponsorId, name: schema.recordAlias.alias })
        .from(schema.recordAlias)
        .where(inArray(schema.recordAlias.sponsorId, walled('sponsor')));
      const people = await tx
        .select({ sponsorId: contact.sponsorId, name: contact.fullName })
        .from(contact)
        .where(inArray(contact.sponsorId, walled('sponsor')));
      const optedIn = await tx
        .select({ id: schema.appUser.id, email: schema.appUser.email })
        .from(captureOptin)
        .innerJoin(schema.appUser, eq(schema.appUser.id, captureOptin.userId))
        .where(sql`'mail' = any (${captureOptin.scopes})`);
      const names = [
        ...[
          ...deals.flatMap((d) => [d.name, d.company]),
          ...[...positions, ...otherCompanies].map((p) => p.company),
        ].map((name) => ({ name, sponsorId: null })),
        ...sponsors,
        ...otherSponsors,
        ...people,
      ];
      return {
        captured: captured.flatMap((r) => r.id ?? []),
        contacts,
        walledNames: names
          .map((w) => ({ ...w, name: w.name.trim().toLowerCase() }))
          .filter((w) => w.name !== ''),
        optedIn: optedIn.map((u) => ({ id: u.id, email: u.email.trim().toLowerCase() })),
      };
    });
  }

  private requireCaptureRole(principal: Principal): void {
    if (!principal.roles.some((role) => CAPTURE_ROLES.includes(role)))
      throw new ProblemError(403, 'forbidden', 'Mail capture is for people who work with sponsors');
  }
}

/** Whoever is reached at one of these addresses, be it the main one or another of theirs. */
const reachedAt = (addresses: readonly string[]): SQL | undefined =>
  or(
    inArray(schema.contact.email, [...addresses]),
    arrayOverlaps(schema.contact.otherEmails, [...addresses]),
  );

/**
 * Whether a lowercased text names a lowercased name. A name of four characters or more is matched
 * anywhere; a shorter one only as a word of its own, so it is still matched and an ordinary word
 * that happens to hold it is not.
 */
export function mentions(text: string, name: string): boolean {
  if (name === '') return false;
  if (name.length >= 4) return text.includes(name);
  const inWord = (char: string | undefined): boolean =>
    char !== undefined && /[\p{L}\p{N}]/u.test(char);
  for (let at = text.indexOf(name); at !== -1; at = text.indexOf(name, at + 1))
    if (!inWord(text[at - 1]) && !inWord(text[at + name.length])) return true;
  return false;
}

/** An error by its class name alone, for a log line that must carry no content. */
function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'unknown';
}
