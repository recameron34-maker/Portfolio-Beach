import { and, eq } from 'drizzle-orm';
import { D } from '@pb/calc';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { ProblemError } from '../common/problem.js';
import type { AuditEntry } from '../db/db.service.js';
import type { SuggestionDerivationService } from '../suggestions/derivation.service.js';

/*
 * The one write into mon.quarterly_performance (docs/04 M2 and M4, SEC-9.1, SEC-9.4, CLAUDE.md
 * rules 5, 6 and 7): the accounting import promotes an approved staged row through it, the
 * extraction review promotes an approved run through it, and so does what a person enters
 * (decision 0041). The quarter on record is read again in the approval transaction (decision 0009,
 * promotion safety), the entry snapshot is written by nothing that does not say it is about the
 * entry snapshot (docs/18 section 2), the promoter's own check runs before anything is written,
 * and the figures replace the matched quarter or create the quarter the record lacked, with the
 * approver, the time, the reason and the lineage columns. The audit event carries the figures
 * before and after as the record now holds them, read back from the row written, never from the
 * file or the model. The Open valuation suggestions of the position are derived again in the same
 * transaction (docs/18 section 14), so a suggestion never outlives the figures it was worked out
 * from.
 */

const quarter = schema.quarterlyPerformance;
/** The record status a promotion writes (docs/03): what reports, the one-pager and the monitoring board read. */
export const APPROVED = 'record_status.approved';

/** The figure columns a promotion may write, in the record's order. */
export const QUARTERLY_FIGURE_KEYS = [
  'revenueLtm',
  'ebitdaLtm',
  'ev',
  'netDebt',
  'cash',
  'totalEquity',
] as const;
export type QuarterlyFigureKey = (typeof QUARTERLY_FIGURE_KEYS)[number];

/** What a promotion writes: only the keys given are written; a null writes the missing placeholder. */
export type QuarterlyFigures = Partial<Record<QuarterlyFigureKey, string | null>>;

/** The quarter on record as the promotion reads it, under the identity the caller holds. */
export interface QuarterOnRecord {
  id: string;
  periodEnd: string;
  revenueLtm: string | null;
  ebitdaLtm: string | null;
  ev: string | null;
  netDebt: string | null;
  cash: string | null;
  totalEquity: string | null;
  commentary: string | null;
  status: string;
  isEntrySnapshot: boolean;
}

export interface QuarterApproval {
  approvedBy: string;
  approvedAt: Date;
  approvalReason: string;
}

/** The lineage columns of mon.quarterly_performance (SEC-9.4); a key left out keeps what the record holds. */
export interface QuarterLineage {
  sourceDocumentId?: string | null;
  sourcePage?: number | null;
  sourceLocator?: string | null;
  extractionRunId?: string | null;
  promptVersion?: string | null;
  modelId?: string | null;
}

/** The narrative of the quarter; a key left out keeps what the record holds (an empty list and null on a new row). */
export interface QuarterNarrative {
  highlights?: string[];
  commentary?: string | null;
}

export interface PromoteQuarterInput {
  /** Names the promoter in refusals ('staging' for an intake, 'extraction' for a run). */
  label: string;
  investmentId: string;
  periodEnd: string;
  /** The row the reviewer was shown (the staged row's target); else any row at (investment, period end). */
  targetId?: string | null;
  figures: QuarterlyFigures;
  /** The currency of a quarter the promotion creates; US dollars when left out. A quarter on record keeps its own. */
  currency?: string;
  approval: QuarterApproval;
  lineage?: QuarterLineage;
  narrative?: QuarterNarrative;
  /**
   * What a person says of the quarter an investment is measured from (docs/18 section 2); left
   * out, a promotion never writes the entry snapshot and makes none. `is`: whether this quarter is
   * the one from here on. What it holds is only added to, unless an approver puts it right.
   */
  atEntry?: { is: boolean; putsRight: boolean };
  /** The promoter's own check of the quarter on record (null when none), before anything is written; it throws to refuse. */
  check?: (existing: QuarterOnRecord | null) => void;
  /** What the audit event carries beside the figures before and after: ids and names, never content. */
  details: Record<string, unknown>;
  /**
   * What the promotion owes the valuation suggestions of the position (docs/18 section 14,
   * decision 0023): once the figures are written, every Open suggestion of the position is
   * derived again as the system actor, whoever approves the promotion, and none is created. An
   * accounting import passes the derivation. The extraction review passes null: the run it is
   * approving is not on record as approved until the promotion has answered, so it derives the
   * suggestions itself, straight after, where its approval may also open one.
   */
  suggestions: Pick<SuggestionDerivationService, 'refreshPosition'> | null;
}

export interface PromotedQuarter {
  id: string;
  /** True when the quarter was created, false when the quarter on record was replaced. */
  created: boolean;
  before: QuarterlyFigures;
  after: QuarterlyFigures;
}

/** A refusal of the promotion: the record is not in the state the reviewer was shown (422). */
export const quarterPrecondition = (detail: string): ProblemError =>
  new ProblemError(422, 'workflow-precondition', detail);

const RECORD_COLUMNS = {
  id: quarter.id,
  periodEnd: quarter.periodEnd,
  revenueLtm: quarter.revenueLtm,
  ebitdaLtm: quarter.ebitdaLtm,
  ev: quarter.ev,
  netDebt: quarter.netDebt,
  cash: quarter.cash,
  totalEquity: quarter.totalEquity,
  commentary: quarter.commentary,
  status: quarter.status,
  isEntrySnapshot: quarter.isEntrySnapshot,
};

/** Whether a promotion may write the entry snapshot: an approver puts it right, or only gaps are filled. */
function mayWriteEntry(
  held: QuarterOnRecord,
  { atEntry, figures, narrative }: PromoteQuarterInput,
): boolean {
  if (atEntry === undefined) return false;
  if (atEntry.putsRight) return true;
  const adds = QUARTERLY_FIGURE_KEYS.every((key) => {
    const [before, after] = [held[key], figures[key]];
    return after === undefined || before === null || (after !== null && D(after).eq(before));
  });
  const says = narrative?.commentary;
  return (
    adds &&
    atEntry.is &&
    (says === undefined || held.commentary === null || says === held.commentary)
  );
}

/** The figures of a row for the keys a promotion names. */
function figuresOf(
  row: Record<QuarterlyFigureKey, string | null>,
  keys: readonly QuarterlyFigureKey[],
): QuarterlyFigures {
  const out: QuarterlyFigures = {};
  for (const key of keys) out[key] = row[key];
  return out;
}

/** Keys with a value given; an undefined value is not a write. */
function given<T extends object>(value: T | undefined): Partial<T> {
  const out: Partial<T> = {};
  if (value === undefined) return out;
  for (const [k, v] of Object.entries(value))
    if (v !== undefined) (out as Record<string, unknown>)[k] = v;
  return out;
}

/**
 * Writes the approved figures into the quarter on record, or creates it, in the transaction
 * given, under the identity the transaction holds (the caller's own row-level security for an
 * intake, the system actor for an extraction run), and audits the promotion with the figures
 * before and after. Refuses the entry snapshot, unless the promotion is about it, and whatever the
 * promoter's check refuses.
 */
export async function promoteQuarterlyPerformance(
  tx: Tx,
  audit: (entry: AuditEntry) => Promise<void>,
  input: PromoteQuarterInput,
): Promise<PromotedQuarter> {
  const { label } = input;
  const existing: QuarterOnRecord | null =
    (
      await tx
        .select(RECORD_COLUMNS)
        .from(quarter)
        .where(
          input.targetId !== undefined && input.targetId !== null
            ? eq(quarter.id, input.targetId)
            : and(
                eq(quarter.investmentId, input.investmentId),
                eq(quarter.periodEnd, input.periodEnd),
              ),
        )
        .limit(1)
    )[0] ?? null;
  // The entry snapshot is the position's opening record (docs/03): no import and no extraction
  // ever changes it.
  if (existing?.isEntrySnapshot === true && !mayWriteEntry(existing, input))
    throw quarterPrecondition(
      `${label}: the quarter on record is the entry snapshot, which a promotion never changes`,
    );
  // A superseded quarter is history (docs/03 record_status): a promotion never revives it; a
  // draft may be approved.
  if (existing?.status === 'record_status.superseded')
    throw quarterPrecondition(
      `${label}: the quarter on record is superseded, which a promotion never revives`,
    );
  input.check?.(existing);

  const keys = QUARTERLY_FIGURE_KEYS.filter((key) => key in input.figures);
  const figures = given(input.figures);
  const lineage = given(input.lineage);
  const narrative = given(input.narrative);
  // A second entry snapshot of one position is refused by its index (docs/03).
  const flag = input.atEntry === undefined ? {} : { isEntrySnapshot: input.atEntry.is };
  let written: Record<QuarterlyFigureKey, string | null> & { id: string };
  let before: QuarterlyFigures;
  let created: boolean;
  if (existing !== null) {
    const updated = await tx
      .update(quarter)
      .set({ ...figures, status: APPROVED, ...input.approval, ...lineage, ...narrative, ...flag })
      .where(eq(quarter.id, existing.id))
      .returning();
    const result = updated[0];
    if (result === undefined)
      throw quarterPrecondition(`${label}: the quarter on record cannot be updated by this caller`);
    written = result;
    before = figuresOf(existing, keys);
    created = false;
  } else {
    const inserted = await tx
      .insert(quarter)
      .values({
        investmentId: input.investmentId,
        periodEnd: input.periodEnd,
        ...figures,
        status: APPROVED,
        ...input.approval,
        ...lineage,
        isEntrySnapshot: false,
        ...flag,
        currency: input.currency ?? 'USD',
        highlights: narrative.highlights ?? [],
        commentary: narrative.commentary ?? null,
      })
      .returning();
    const result = inserted[0];
    if (result === undefined) throw quarterPrecondition(`${label}: the quarter was not written`);
    written = result;
    before = Object.fromEntries(keys.map((key) => [key, null]));
    created = true;
  }
  // The figures after are the values as stored, read back from the row written (rule 6: the
  // audit records what the record now holds).
  const after = figuresOf(written, keys);
  const flagged = input.atEntry !== undefined;
  await audit({
    action: 'quarterly_performance.promote',
    entity: 'mon.quarterly_performance',
    entityId: written.id,
    reason: input.approval.approvalReason,
    details: {
      ...input.details,
      before: flagged ? { ...before, isEntrySnapshot: existing?.isEntrySnapshot ?? false } : before,
      after: { ...after, ...flag },
    },
  });
  // The figures a suggestion rests on may just have moved (this quarter's, or the earlier
  // quarter's of a later suggestion).
  if (input.suggestions !== null)
    await input.suggestions.refreshPosition(tx, audit, input.investmentId);
  return { id: written.id, created, before, after };
}
