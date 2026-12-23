import { eq } from 'drizzle-orm';
import { OFFER_TERMS } from '@pb/contracts';
import { schema } from '@pb/db';
import { answerCommand, answerOf, answeredStage, attempt, dealAnswerMachine } from '@pb/workflows';
import { ProblemError } from '../common/problem.js';
import { sourcesAfter } from '../pipeline/offer.js';
import type { TermSources } from '../pipeline/offer.js';
import type { Deal, Facts, Text } from './model.js';
import type { ApprovedRow, NewFact, Work } from './work.js';

/*
 * What goes with the facts of a deal when they are written (decision 0041, D33): where each term
 * was read, and where a deal stands whose answer is put right.
 */

/** Where a term was read, as the row that gives it says: its words, and the cell when it is of a file. */
export function termSource(
  work: Work,
  row: ApprovedRow,
  words: Text | undefined,
): schema.TermSource {
  const { file, today } = work.approval;
  const typed = file.source === 'entry';
  return {
    from: words ?? null,
    fileName: typed ? null : file.fileName,
    sheet: typed ? null : row.sheet,
    row: typed ? null : row.row,
    on: today,
  };
}

const changedBy = (facts: readonly NewFact[]): Facts =>
  Object.fromEntries(facts.map(({ write }) => [write.field, write.after]));

/** What goes with the facts of a deal and stands in no row. */
type Along = Pick<typeof schema.opportunity.$inferSelect, 'termSources' | 'stage' | 'passNote'>;

/** The sources of a deal whose terms, or the words for them, change. */
function sourcesPatch(
  work: Work,
  held: TermSources,
  facts: readonly NewFact[],
): Pick<Partial<Along>, 'termSources'> {
  let sources = held;
  // Row by row: each term is of the row that gives it.
  for (const row of new Set(facts.map((fact) => fact.row))) {
    const changed = changedBy(facts.filter((fact) => fact.row === row));
    const words = 'termsFrom' in changed ? changed.termsFrom : (row.values.termsFrom ?? null);
    sources = sourcesAfter(sources, changed, termSource(work, row, words));
  }
  return OFFER_TERMS.every((term) => sources[term] === held[term]) ? {} : { termSources: sources };
}

/**
 * Where a finished deal stands whose answer is put right, with the step in its history (docs/18
 * section 4.5). The note of the row that puts it right goes with that step, as it does with the first.
 */
async function answerPutRight(
  work: Work,
  deal: Deal,
  facts: readonly NewFact[],
): Promise<Pick<Partial<Along>, 'stage' | 'passNote'>> {
  const said = facts.find(({ write }) => write.field === 'outcome');
  const outcome = said?.write.after ?? null;
  if (said === undefined || outcome === null) return {};
  const { tx, principal, reason } = work.approval;
  const step = attempt(dealAnswerMachine, answerOf(said.write.before), answerCommand(outcome), {
    actorId: principal.userId,
    actorRoles: principal.roles,
    record: { isNew: false },
  });
  if (!step.ok) throw new ProblemError(422, 'workflow-precondition', step.message);
  const to = answeredStage(outcome);
  const note = said.row.values.note ?? null;
  await tx.insert(schema.opportunityStageHistory).values({
    opportunityId: deal.id,
    fromStage: answeredStage(said.write.before ?? ''),
    toStage: to,
    command: 'correct',
    reason: note ?? reason,
    changedBy: principal.userId,
  });
  return { stage: to, passNote: to === 'Passed' ? note : null };
}

/**
 * What a deal on file takes with its new facts, and each value of it before and after: no row says
 * it, and a deal keeps no history of its own, so the audit trail is where it is told.
 */
export async function goesAlong(
  work: Work,
  deal: Deal,
  facts: readonly NewFact[],
): Promise<{ patch: Partial<Along>; told: Record<string, { before: unknown; after: unknown }> }> {
  const { termSources, stage, passNote } = schema.opportunity;
  const held = (
    await work.approval.tx
      .select({ termSources, stage, passNote })
      .from(schema.opportunity)
      .where(eq(schema.opportunity.id, deal.id))
      .for('update')
  )[0];
  if (held === undefined) throw new Error('a deal that changes is not on file');
  const patch: Partial<Along> = {
    ...sourcesPatch(work, held.termSources, facts),
    ...(await answerPutRight(work, deal, facts)),
  };
  const before: Readonly<Record<string, unknown>> = held;
  return {
    patch,
    told: Object.fromEntries(
      Object.entries(patch).map(([field, after]) => [field, { before: before[field], after }]),
    ),
  };
}
