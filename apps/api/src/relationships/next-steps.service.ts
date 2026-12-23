import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq } from 'drizzle-orm';
import type { AdapterSet, Principal } from '@pb/adapters';
import { noteKind } from '@pb/contracts';
import type { NextStep, NextStepCommandBody, OpenNextStep, nextStepListQuery } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { attempt, nextStepMachine } from '@pb/workflows';
import type { NextStepCommand, NextStepState } from '@pb/workflows';
import type { z } from 'zod';
import { ProblemError, workflowProblem } from '../common/problem.js';
import { ADAPTERS } from '../common/tokens.js';
import { requireUuid } from '../common/validate.js';
import { DbService } from '../db/db.service.js';
import type { AuditWriter } from '../db/db.service.js';
import { NOTE_ENTITY, aboutOf, occurredOn, onRecord, stepOf } from './interactions.js';
import type { StepRow } from './interactions.js';
import { aboutSubject, subjectOf } from './subject.js';

/*
 * The next step of a note: a task of ops.task that says which note asked for it (docs/18
 * section 27, decision 0041 D24). The database shows it to whoever may read that note and to
 * nobody else (follows_record, migration 0096), and it is moved by the machine alone.
 */

const { appUser, interaction, investment, opportunity, sponsor, task } = schema;
const company = schema.portfolioCompany;
const NOT_FOUND = 'Next step not found';
const missing = (): ProblemError => new ProblemError(404, 'not-found', NOT_FOUND);
/** More than anybody has open at once: the list has no pages. */
const MOST_SHOWN = 200;

/** Moves a next step by its machine and says so on the trail of its note. */
export async function moveStep(
  tx: Tx,
  audit: AuditWriter,
  principal: Principal,
  step: { id: string; state: string; ownerId: string | null; noteId: string; writerId: string },
  command: NextStepCommand,
): Promise<NextStepState> {
  const result = attempt(nextStepMachine, step.state as NextStepState, command, {
    actorId: principal.userId,
    actorRoles: principal.roles,
    record: { people: [step.ownerId, step.writerId] },
  });
  if (!result.ok) throw workflowProblem(result);
  await tx.update(task).set({ state: result.to }).where(eq(task.id, step.id));
  await audit({
    action: `next_step.${command}`,
    entity: NOTE_ENTITY,
    entityId: step.noteId,
    details: { taskId: step.id, state: { before: step.state, after: result.to } },
  });
  return result.to;
}

/** A step with the note it came from, and who wrote that. */
interface StepOnRecord extends StepRow {
  noteId: string;
  writerId: string;
}

/** The step, or a 404 where the caller may not read its note. */
async function stepOnRecord(tx: Tx, id: string): Promise<StepOnRecord> {
  const [step] = await tx
    .select({
      id: task.id,
      title: task.title,
      dueDate: task.dueDate,
      ownerId: task.ownerId,
      owner: appUser.displayName,
      state: task.state,
      noteId: interaction.id,
      writerId: interaction.capturedBy,
    })
    .from(task)
    .innerJoin(appUser, eq(appUser.id, task.ownerId))
    .innerJoin(interaction, eq(interaction.id, task.regardingId))
    .where(and(eq(task.id, id), eq(task.regardingEntity, NOTE_ENTITY), onRecord));
  if (step === undefined) throw missing();
  return step;
}

@Injectable()
export class NextStepsService {
  constructor(
    private readonly db: DbService,
    @Inject(ADAPTERS) private readonly adapters: AdapterSet,
  ) {}

  /** The steps still open that the caller may read, the first due first. */
  async open(
    principal: Principal,
    requestId: string,
    query: z.infer<typeof nextStepListQuery>,
  ): Promise<OpenNextStep[]> {
    const { clock } = this.adapters;
    const reader = { principal, today: clock.today() };
    return this.db.run(principal, requestId, async (tx) => {
      const { mine, opportunityId, investmentId } = query;
      for (const [kind, id] of [
        ['deal', opportunityId],
        ['position', investmentId],
      ] as const)
        if (id !== undefined) await subjectOf(tx, kind, id);
      const rows = await tx
        .select({
          id: task.id,
          title: task.title,
          dueDate: task.dueDate,
          ownerId: task.ownerId,
          owner: appUser.displayName,
          state: task.state,
          noteId: interaction.id,
          noteType: interaction.type,
          occurredOn: occurredOn(clock.zone),
          writerId: interaction.capturedBy,
          sponsorId: sponsor.id,
          sponsorName: sponsor.name,
          opportunityId: interaction.opportunityId,
          dealName: opportunity.name,
          investmentId: interaction.investmentId,
          investmentNumber: investment.investmentNumber,
          companyName: company.name,
        })
        .from(task)
        .innerJoin(appUser, eq(appUser.id, task.ownerId))
        .innerJoin(interaction, eq(interaction.id, task.regardingId))
        .innerJoin(sponsor, eq(sponsor.id, interaction.sponsorId))
        .leftJoin(opportunity, eq(opportunity.id, interaction.opportunityId))
        .leftJoin(investment, eq(investment.id, interaction.investmentId))
        .leftJoin(company, eq(company.id, investment.portfolioCompanyId))
        .where(
          and(
            eq(task.regardingEntity, NOTE_ENTITY),
            eq(task.state, nextStepMachine.initial),
            onRecord,
            mine === 'true' ? eq(task.ownerId, principal.userId) : undefined,
            opportunityId === undefined ? undefined : await aboutSubject(tx, 'deal', opportunityId),
            investmentId === undefined
              ? undefined
              : await aboutSubject(tx, 'position', investmentId),
          ),
        )
        .orderBy(asc(task.dueDate), asc(task.createdAt), asc(task.id))
        .limit(MOST_SHOWN);
      return rows.flatMap((row) => {
        const step = stepOf(reader, row, row.writerId);
        return step === null
          ? []
          : [
              {
                ...step,
                noteId: row.noteId,
                noteType: noteKind.parse(row.noteType),
                occurredOn: row.occurredOn,
                sponsor: { id: row.sponsorId, name: row.sponsorName },
                about: aboutOf(row),
              },
            ];
      });
    });
  }

  async command(
    principal: Principal,
    requestId: string,
    id: string,
    { command }: NextStepCommandBody,
  ): Promise<NextStep> {
    requireUuid(id, NOT_FOUND);
    return this.db.run(principal, requestId, async (tx, audit) => {
      // Locked before its state is read: two people finish it once.
      const [locked] = await tx
        .select({ id: task.id })
        .from(task)
        .where(and(eq(task.id, id), eq(task.regardingEntity, NOTE_ENTITY)))
        .for('update');
      if (locked === undefined) throw missing();
      const held = await stepOnRecord(tx, locked.id);
      const state = await moveStep(tx, audit, principal, held, command);
      return this.shown(principal, { ...held, state });
    });
  }

  /** One next step in whatever state it is in. */
  async one(principal: Principal, requestId: string, id: string): Promise<NextStep> {
    requireUuid(id, NOT_FOUND);
    return this.db.run(principal, requestId, async (tx) =>
      this.shown(principal, await stepOnRecord(tx, id)),
    );
  }

  private shown(principal: Principal, step: StepOnRecord): NextStep {
    const shown = stepOf({ principal, today: this.adapters.clock.today() }, step, step.writerId);
    if (shown === null) throw missing();
    return shown;
  }
}
