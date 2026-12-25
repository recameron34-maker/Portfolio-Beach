import { randomUUID } from 'node:crypto';
import { and, inArray, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { D } from '@pb/calc';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { inChunks } from '../common/batch.js';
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
 *
 * The quarters of a file are promoted together (promoteQuarters): each is read, checked and
 * audited as one alone is, and a thousand of them take a few statements.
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
  currency: string;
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

export interface QuarterToPromote {
  /** Names the promoter in refusals ('staging' for an intake, 'extraction' for a run). */
  label: string;
  investmentId: string;
  periodEnd: string;
  /** The row the reviewer was shown (the staged row's target); else any row at (investment, period end). */
  targetId?: string | null;
  figures: QuarterlyFigures;
  /**
   * What the figures are in; US dollars when left out. A quarter on record keeps its currency, and
   * figures in another one are refused: nothing is converted (docs/08 rule 19.1).
   */
  currency?: string;
  /** Its own form says what its figures are in: all of them are read in `currency` from here on. */
  putsCurrencyRight?: boolean;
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
}

export interface PromoteQuarterInput extends QuarterToPromote {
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

/** One of many: with its audit event, which the caller writes in the order it owes. */
export interface PromotedOfMany extends PromotedQuarter {
  event: AuditEntry;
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
  currency: quarter.currency,
  status: quarter.status,
  isEntrySnapshot: quarter.isEntrySnapshot,
};

const currencyOf = ({ currency = 'USD' }: QuarterToPromote): string => currency;

/** Whether a promotion may write the entry snapshot: an approver puts it right, or only gaps are filled. */
function mayWriteEntry(
  held: QuarterOnRecord,
  { atEntry, figures, narrative }: QuarterToPromote,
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

/** A quarter's figures as the record holds them. */
type Stored = Pick<QuarterOnRecord, 'id' | QuarterlyFigureKey>;

/** The figures of a quarter for the keys a promotion names. */
function figuresOf(row: Stored, keys: readonly QuarterlyFigureKey[]): QuarterlyFigures {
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

/** The columns a promotion may write on a quarter that is on record; each writes those it names. */
const WRITABLE = [
  ...QUARTERLY_FIGURE_KEYS,
  'currency',
  'highlights',
  'commentary',
  'isEntrySnapshot',
  'status',
  'sourceDocumentId',
  'sourcePage',
  'sourceLocator',
  'extractionRunId',
  'promptVersion',
  'modelId',
  'approvedBy',
  'approvedAt',
  'approvalReason',
] as const;
type Writes = Partial<Record<(typeof WRITABLE)[number], unknown>>;

/** What one promotion writes, whether the quarter is on record or not. */
function writesOf(input: QuarterToPromote): Writes {
  return {
    ...given(input.figures),
    // What those on record are in already, unless this puts it right (refuse).
    currency: currencyOf(input),
    status: APPROVED,
    ...input.approval,
    ...given(input.lineage),
    ...given(input.narrative),
    // A second entry snapshot of one position is refused by its index (docs/03).
    ...(input.atEntry === undefined ? {} : { isEntrySnapshot: input.atEntry.is }),
  };
}

/** The quarter each promotion is about, as it stands in this transaction; null where there is none. */
async function onRecord(
  tx: Tx,
  inputs: readonly QuarterToPromote[],
): Promise<(QuarterOnRecord | null)[]> {
  const byId = new Map<string, QuarterOnRecord>();
  const byDate = new Map<string, QuarterOnRecord>();
  for (const batch of inChunks(inputs)) {
    const shown = batch.flatMap((input) => input.targetId ?? []);
    const others = batch.filter((input) => (input.targetId ?? null) === null);
    const rows = await tx
      .select({ ...RECORD_COLUMNS, investmentId: quarter.investmentId })
      .from(quarter)
      .where(
        or(
          shown.length === 0 ? undefined : inArray(quarter.id, shown),
          others.length === 0
            ? undefined
            : and(
                inArray(quarter.investmentId, [...new Set(others.map((o) => o.investmentId))]),
                inArray(quarter.periodEnd, [...new Set(others.map((o) => o.periodEnd))]),
              ),
        ),
      );
    for (const { investmentId, ...row } of rows) {
      byId.set(row.id, row);
      byDate.set(`${investmentId}|${row.periodEnd}`, row);
    }
  }
  return inputs.map(({ targetId, investmentId, periodEnd }) =>
    targetId !== undefined && targetId !== null
      ? (byId.get(targetId) ?? null)
      : (byDate.get(`${investmentId}|${periodEnd}`) ?? null),
  );
}

/** Refuses a promotion that the quarter on record does not allow. */
function refuse(input: QuarterToPromote, existing: QuarterOnRecord | null): void {
  const { label, putsCurrencyRight = false } = input;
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
  if (existing !== null && existing.currency !== currencyOf(input) && !putsCurrencyRight)
    throw quarterPrecondition(
      `${label}: the quarter on record is in ${existing.currency}, and these figures are in ${currencyOf(input)}`,
    );
  input.check?.(existing);
}

/** The quarters the record lacked, each with its figures as stored. */
async function create(
  tx: Tx,
  added: readonly { id: string; input: QuarterToPromote }[],
): Promise<Stored[]> {
  const stored: Stored[] = [];
  for (const batch of inChunks(added))
    stored.push(
      ...(await tx
        .insert(quarter)
        .values(
          batch.map(({ id, input }) => ({
            id,
            investmentId: input.investmentId,
            periodEnd: input.periodEnd,
            ...given(input.figures),
            status: APPROVED,
            ...input.approval,
            ...given(input.lineage),
            isEntrySnapshot: input.atEntry?.is ?? false,
            currency: currencyOf(input),
            highlights: input.narrative?.highlights ?? [],
            commentary: input.narrative?.commentary ?? null,
          })),
        )
        .returning()),
    );
  return stored;
}

/** A column of the quarter an update is about. */
const column = (key: keyof typeof quarter.$inferSelect): SQL =>
  sql`q.${sql.identifier(quarter[key].name)}`;

/** The quarters on record that a promotion replaces, each in the columns it names and in no other. */
async function replace(
  tx: Tx,
  replaced: readonly { id: string; input: QuarterToPromote }[],
): Promise<Stored[]> {
  const stored: Stored[] = [];
  for (const batch of inChunks(replaced)) {
    const items = batch.map(({ id, input }) => ({ id, sets: writesOf(input) }));
    const set = WRITABLE.flatMap((key) =>
      items.some(({ sets }) => key in sets)
        ? sql`${sql.identifier(quarter[key].name)} = case when x.sets ? ${key}
            then (x.sets->>${key})::${sql.raw(quarter[key].getSQLType())} else ${column(key)} end`
        : [],
    );
    const figures = (['id', ...QUARTERLY_FIGURE_KEYS] as const).map(
      (key) => sql`${column(key)} as ${sql.identifier(key)}`,
    );
    const { rows } = await tx.execute<Stored>(sql`
      update mon.quarterly_performance q
         set ${sql.join(set, sql`, `)}
        from jsonb_to_recordset(${JSON.stringify(items)}::jsonb) as x(id uuid, sets jsonb)
       where q.id = x.id
      returning ${sql.join(figures, sql`, `)}`);
    stored.push(...rows);
  }
  return stored;
}

/**
 * Writes the approved figures of many quarters, no two of them about one, in the transaction
 * given and under the identity it holds: each into the quarter on record, or into the one the
 * record lacked. Every one is read and checked before any is written. Answers in the order given,
 * each with its audit event, which the caller owes the trail.
 */
export async function promoteQuarters(
  tx: Tx,
  inputs: readonly QuarterToPromote[],
): Promise<PromotedOfMany[]> {
  const held = await onRecord(tx, inputs);
  const all = inputs.map((input, i) => {
    const existing = held[i] ?? null;
    refuse(input, existing);
    return { id: existing?.id ?? randomUUID(), input, existing };
  });
  const created = await create(
    tx,
    all.filter(({ existing }) => existing === null),
  );
  const replaced = await replace(
    tx,
    all.filter(({ existing }) => existing !== null),
  );
  const stored = new Map([...created, ...replaced].map((row) => [row.id, row]));
  return all.map(({ id, input, existing }) => {
    const row = stored.get(id);
    if (row === undefined)
      throw quarterPrecondition(
        `${input.label}: the quarter ${existing === null ? 'was not written' : 'on record cannot be updated by this caller'}`,
      );
    return promoted(input, existing, row);
  });
}

/** What became of one quarter, with the event that says so. */
function promoted(
  input: QuarterToPromote,
  existing: QuarterOnRecord | null,
  row: Stored,
): PromotedOfMany {
  const keys = QUARTERLY_FIGURE_KEYS.filter((key) => key in input.figures);
  const before: QuarterlyFigures =
    existing === null
      ? Object.fromEntries(keys.map((key) => [key, null]))
      : figuresOf(existing, keys);
  // The figures after are the values as stored, read back from the row written (rule 6: the
  // audit records what the record now holds).
  const after = figuresOf(row, keys);
  const { atEntry } = input;
  const currency = currencyOf(input);
  return {
    id: row.id,
    created: existing === null,
    before,
    after,
    event: {
      action: 'quarterly_performance.promote',
      entity: 'mon.quarterly_performance',
      entityId: row.id,
      reason: input.approval.approvalReason,
      details: {
        ...input.details,
        before: {
          ...before,
          ...(atEntry === undefined ? {} : { isEntrySnapshot: existing?.isEntrySnapshot ?? false }),
          ...(existing === null || existing.currency === currency
            ? {}
            : { currency: existing.currency }),
        },
        after: {
          ...after,
          ...(atEntry === undefined ? {} : { isEntrySnapshot: atEntry.is }),
          // US dollars go without saying, unless they are what is put right.
          ...((existing?.currency ?? 'USD') === currency ? {} : { currency }),
        },
      },
    },
  };
}

/**
 * One quarter, written and audited: into the quarter on record, or the one the record lacked, in
 * the transaction given, under the identity the transaction holds (the caller's own row-level
 * security for an intake, the system actor for an extraction run). Refuses the entry snapshot,
 * unless the promotion is about it, and whatever the promoter's check refuses.
 */
export async function promoteQuarterlyPerformance(
  tx: Tx,
  audit: (entry: AuditEntry) => Promise<void>,
  input: PromoteQuarterInput,
): Promise<PromotedQuarter> {
  const [one] = await promoteQuarters(tx, [input]);
  if (one === undefined) throw quarterPrecondition(`${input.label}: the quarter was not written`);
  const { event, ...written } = one;
  await audit(event);
  // The figures a suggestion rests on may just have moved (this quarter's, or the earlier
  // quarter's of a later suggestion).
  if (input.suggestions !== null)
    await input.suggestions.refreshPosition(tx, audit, input.investmentId);
  return written;
}
