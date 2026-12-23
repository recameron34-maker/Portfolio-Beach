import { and, asc, desc, eq } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Principal } from '@pb/adapters';
import { backgroundCheckState, backgroundOutcome, backgroundSubject } from '@pb/contracts';
import type {
  BackgroundCheckBody,
  BackgroundCheckCommandBody,
  BackgroundSubject,
  DealBackground,
} from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { normalizeName } from '@pb/validation';
import {
  NO_COMPANY_REFUSAL,
  NO_MORE_CHECKS_REFUSAL,
  attempt,
  backgroundCheckMachine,
  isLiveStage,
} from '@pb/workflows';
import { isUniqueViolation } from '../common/pg-errors.js';
import { ProblemError, workflowProblem } from '../common/problem.js';
import { requireUuid } from '../common/validate.js';
import type { AuditWriter } from '../db/db.service.js';
import { NOT_VISIBLE, conflict, person } from '../pipeline/rows.js';
import type { LoadedOpportunity } from '../pipeline/rows.js';
import { isFundDeal } from './names.js';

/*
 * That a background check was made (docs/18 section 4.4, decision 0040 D6 to D10, decision 0041
 * D33): on whom, by whom, when, and its outcome in one word. What was found is never kept here,
 * and no file of it: there is no field for either. The check has one task on the deal, which holds
 * the way to the committee until the outcome is recorded, and closes through it alone.
 */

const check = schema.backgroundCheck;
const task = schema.diligenceTask;
const contact = schema.contact;
const requester = alias(schema.appUser, 'check_requester');
const reviewer = alias(schema.appUser, 'check_reviewer');

const WORKSTREAM = 'diligence_workstream.background_check';
/** The task names what the check is on and never whom: every reader of the deal reads its tasks. */
const TASK_TITLES: Record<BackgroundSubject, string> = {
  contact: 'Background check: sponsor contact',
  sponsor: 'Background check: sponsor',
  company: 'Background check: company',
};
const CANCELLED = 'Background check cancelled';
const NOT_FOUND = 'Background check not found';
/** Who reads that a check was asked for, inside the wall of the deal (decision 0040 D8). */
const READERS: readonly string[] = ['deal_team', 'approver', 'auditor', 'service'];

const refuse = (path: string, message: string): ProblemError =>
  new ProblemError(400, 'validation', 'Invalid body', [{ path, message }]);

/** Whom a check is on: the sponsor, one of its people, or a company by the name it was given. */
const keyOf = (kind: string, contactId: string | null, company: string | null): string =>
  [kind, contactId ?? '', normalizeName(company ?? '')].join('|');

export async function loadDealBackground(
  tx: Tx,
  deal: LoadedOpportunity,
  principal: Principal,
  isRequired: boolean,
): Promise<DealBackground | null> {
  if (!principal.roles.some((role) => READERS.includes(role))) return null;
  const rows = await tx
    .select({
      id: check.id,
      subject: check.subjectKind,
      contactId: check.contactId,
      contactName: contact.fullName,
      companyName: check.companyName,
      state: check.state,
      madeBy: check.madeBy,
      madeOn: check.madeOn,
      outcome: check.outcome,
      requestedById: check.requestedBy,
      requestedByName: requester.displayName,
      reviewedById: check.reviewedBy,
      reviewedByName: reviewer.displayName,
    })
    .from(check)
    .leftJoin(contact, eq(contact.id, check.contactId))
    .leftJoin(requester, eq(requester.id, check.requestedBy))
    .leftJoin(reviewer, eq(reviewer.id, check.reviewedBy))
    .where(eq(check.opportunityId, deal.id))
    .orderBy(desc(check.createdAt), desc(check.id));
  const people = await tx
    .select({ id: contact.id, name: contact.fullName })
    .from(contact)
    .where(eq(contact.sponsorId, deal.sponsorId))
    .orderBy(asc(contact.fullName), asc(contact.id));
  const sponsorName = deal.sponsorName ?? NOT_VISIBLE;
  const open = new Set(
    rows.filter((r) => r.state === 'Open').map((r) => keyOf(r.subject, r.contactId, r.companyName)),
  );
  const subjects: DealBackground['subjects'] = [
    { kind: 'sponsor' as const, contactId: null, name: sponsorName },
    // The company a deal into a fund names only stands for the fund.
    ...(isFundDeal(deal)
      ? []
      : [{ kind: 'company' as const, contactId: null, name: deal.companyName }]),
    ...people.map((p) => ({ kind: 'contact' as const, contactId: p.id, name: p.name })),
  ];
  return {
    isRequired,
    subjects: subjects.filter(
      (s) => !open.has(keyOf(s.kind, s.contactId, s.kind === 'company' ? s.name : null)),
    ),
    checks: rows.map((r) => {
      const subject = backgroundSubject.parse(r.subject);
      return {
        id: r.id,
        subject,
        name: subject === 'sponsor' ? sponsorName : (r.contactName ?? r.companyName ?? NOT_VISIBLE),
        state: backgroundCheckState.parse(r.state),
        madeBy: r.madeBy,
        madeOn: r.madeOn,
        outcome: r.outcome === null ? null : backgroundOutcome.parse(r.outcome),
        requestedBy: { id: r.requestedById, name: r.requestedByName ?? NOT_VISIBLE },
        reviewedBy: person(r.reviewedById, r.reviewedByName),
      };
    }),
  };
}

/** Asks for a check, with the one task of the deal that waits for it. */
export async function requestBackgroundCheck(
  tx: Tx,
  audit: AuditWriter,
  principal: Principal,
  deal: LoadedOpportunity,
  body: BackgroundCheckBody,
  isRequired: boolean,
): Promise<void> {
  if (!isLiveStage(deal.stage))
    throw new ProblemError(422, 'workflow-precondition', NO_MORE_CHECKS_REFUSAL);
  const result = attempt(backgroundCheckMachine, 'New', 'request', {
    actorId: principal.userId,
    actorRoles: principal.roles,
    record: {},
  });
  if (!result.ok) throw workflowProblem(result);
  if (body.subject === 'company' && isFundDeal(deal))
    throw new ProblemError(422, 'workflow-precondition', NO_COMPANY_REFUSAL);
  if (body.contactId !== undefined) {
    // One answer for a person who is not there and for one of another sponsor.
    const known = await tx
      .select({ id: contact.id })
      .from(contact)
      .where(and(eq(contact.id, body.contactId), eq(contact.sponsorId, deal.sponsorId)));
    if (known.length === 0) throw refuse('contactId', 'Not a contact of the sponsor of this deal');
  }
  let id: string | undefined;
  try {
    id = (
      await tx
        .insert(check)
        .values({
          opportunityId: deal.id,
          subjectKind: body.subject,
          contactId: body.contactId ?? null,
          companyName: body.subject === 'company' ? deal.companyName : null,
          state: result.to,
          requestedBy: principal.userId,
        })
        .returning()
    )[0]?.id;
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    throw new ProblemError(409, 'conflict', 'a check on them is asked for already');
  }
  if (id === undefined) throw new ProblemError(500, 'internal', 'background check: not recorded');
  await tx.insert(task).values({
    opportunityId: deal.id,
    workstream: WORKSTREAM,
    title: TASK_TITLES[body.subject],
    ownerId: principal.userId,
    status: 'open',
    requiredForIc: isRequired,
    backgroundCheckId: id,
  });
  await audit({
    action: 'background_check.request',
    entity: 'deal.background_check',
    entityId: id,
    details: { opportunityId: deal.id, subject: body.subject, state: result.to },
  });
}

/**
 * Records the outcome of a check, or cancels it. An outcome that lets the deal go on does its task;
 * "not accepted" leaves the task open, so only an approver's reason takes the deal on (0040 D10);
 * a cancelled check waives it.
 */
export async function backgroundCheckCommand(
  tx: Tx,
  audit: AuditWriter,
  principal: Principal,
  opportunityId: string,
  checkId: string,
  body: BackgroundCheckCommandBody,
  today: string,
): Promise<void> {
  requireUuid(checkId, NOT_FOUND);
  const held = (
    await tx
      .select({
        id: check.id,
        state: check.state,
        subject: check.subjectKind,
        requestedBy: check.requestedBy,
      })
      .from(check)
      .where(and(eq(check.id, checkId), eq(check.opportunityId, opportunityId)))
      .for('update')
  )[0];
  if (held === undefined) throw new ProblemError(404, 'not-found', NOT_FOUND);
  const from = backgroundCheckState.parse(held.state);
  const result = attempt(backgroundCheckMachine, from, body.command, {
    actorId: principal.userId,
    actorRoles: principal.roles,
    record: { requestedBy: held.requestedBy },
  });
  if (!result.ok) throw workflowProblem(result);
  if (body.command === 'record' && body.madeOn > today)
    throw refuse('madeOn', 'A check is recorded once it is made: this day is still to come');
  const outcome = body.command === 'record' ? body.outcome : null;
  const written = await tx
    .update(check)
    .set({
      state: result.to,
      ...(body.command === 'record'
        ? {
            madeBy: body.madeBy,
            madeOn: body.madeOn,
            outcome: body.outcome,
            reviewedBy: principal.userId,
          }
        : {}),
    })
    .where(and(eq(check.id, held.id), eq(check.state, from)))
    .returning();
  if (written[0] === undefined) throw conflict('background check');
  if (outcome !== 'not_accepted')
    await tx
      .update(task)
      .set(
        outcome === null
          ? { status: 'waived', waivedReason: CANCELLED }
          : { status: 'done', waivedReason: null },
      )
      .where(eq(task.backgroundCheckId, held.id));
  await audit({
    action: `background_check.${body.command}`,
    entity: 'deal.background_check',
    entityId: held.id,
    details: {
      opportunityId,
      subject: held.subject,
      state: { before: from, after: result.to },
      ...(outcome === null ? {} : { outcome }),
    },
  });
}
