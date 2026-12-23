import { and, asc, desc, eq, inArray, or } from 'drizzle-orm';
import { STATEMENT_SOURCES } from '@pb/calc';
import type { StatedTotals, StatementSource } from '@pb/calc';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';

/*
 * What others state of our positions and commitments (mon.position_statement, decision 0041 D8):
 * a schedule of investments or a capital account statement, as totals up to its date. The
 * figures read them beside the dated cash flows (docs/08 section 18).
 */

/** One approved statement as the figures read it. */
export interface StatementRow extends StatedTotals {
  id: string;
  asOf: string;
  paidIn: string | null;
  cost: string | null;
  distributions: string | null;
  recallable: string | null;
  unfunded: string | null;
  /** What moved in its own period: with these it also says what the period opened with (rule 18.5). */
  periodStart: string | null;
  contributionsInPeriod: string | null;
  distributionsInPeriod: string | null;
  /** The value it closes on. A position's is Locked as a mark of its own; a client's own account has none. */
  value: string | null;
  /** What it says besides, which no figure of ours is worked out from. */
  currency: string;
  committed: string | null;
  ownership: string | null;
  statedMultiple: string | null;
  statedIrr: string | null;
  /** The part of it that was sold that day, and what that part had cost: `cost` is then what is left. */
  shareSold: string | null;
  costSold: string | null;
  /** The payment and the notice on record that are the money of that part. */
  saleFlowId: string | null;
  saleNoticeId: string | null;
  note: string | null;
}

/** The kind of source, as the table's check constraint lists them. */
function sourceOf(kind: string): StatementSource {
  const source = STATEMENT_SOURCES.find((s) => s === kind);
  if (source === undefined) throw new Error(`not a kind of statement: ${kind}`);
  return source;
}

/**
 * The approved statements of a set of positions and of commitments, each with the one of the two
 * it is keyed by, oldest first, and of one date the source that counts first (STATEMENT_SOURCES).
 * Row-level security decides what is read: a statement is visible to whoever may see the position
 * or the commitment it is about (migration 0055; SEC-5.2, SEC-5.3).
 */
export async function loadStatements(
  tx: Tx,
  of: { investments: readonly string[]; commitments: readonly string[] },
): Promise<(StatementRow & { investmentId: string | null; commitmentId: string | null })[]> {
  const s = schema.positionStatement;
  const keyed = [
    ...(of.investments.length === 0 ? [] : [inArray(s.investmentId, [...of.investments])]),
    ...(of.commitments.length === 0 ? [] : [inArray(s.commitmentId, [...of.commitments])]),
  ];
  if (keyed.length === 0) return [];
  const rows = await tx
    .select({
      id: s.id,
      investmentId: s.investmentId,
      commitmentId: s.commitmentId,
      asOf: s.asOf,
      sourceKind: s.sourceKind,
      paidIn: s.paidIn,
      cost: s.cost,
      distributions: s.distributions,
      recallable: s.recallable,
      unfunded: s.unfunded,
      periodStart: s.periodStart,
      contributionsInPeriod: s.contributionsInPeriod,
      distributionsInPeriod: s.distributionsInPeriod,
      value: s.value,
      currency: s.currency,
      committed: s.committed,
      ownership: s.ownership,
      statedMultiple: s.statedMultiple,
      statedIrr: s.statedIrr,
      shareSold: s.shareSold,
      costSold: s.costSold,
      saleFlowId: s.saleFlowId,
      saleNoticeId: s.saleNoticeId,
      note: s.note,
    })
    .from(s)
    .where(and(or(...keyed), eq(s.status, 'record_status.approved')))
    .orderBy(asc(s.asOf), asc(s.sourceKind), desc(s.id));
  return rows.map(({ sourceKind, ...row }) => ({ ...row, source: sourceOf(sourceKind) }));
}
