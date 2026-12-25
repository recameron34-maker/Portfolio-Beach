import { and, asc, eq, inArray } from 'drizzle-orm';
import { D } from '@pb/calc';
import { UNDERWRITING_REFUSALS, isCaseDateAllowed, underwritingBodyIssues } from '@pb/contracts';
import type {
  UnderwritingCaseBody,
  UnderwritingRevenueBounds,
  UnderwritingVersionRef,
} from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { configDecimal } from '../common/definitions.js';
import { ProblemError } from '../common/problem.js';
import type { AuditEntry } from '../db/db.service.js';
import { underwritingFormOf } from './comparison.js';
import { loadVersionRefs } from './rows.js';

/*
 * The Draft of a base case as it is written (docs/18 section 13), in the transaction of whoever
 * writes it: the page of an investment, one case at a time (underwriting.service.ts), and the book,
 * which brings many in from a file (book/write-base-cases.ts). The rules of a new case and of an
 * edit are asked here and nowhere else, so neither way takes a case the other would refuse.
 */

const kase = schema.underwritingCase;
const point = schema.underwritingCasePoint;
export const CASE_ENTITY = 'mon.underwriting_case';

export type CaseRecord = typeof kase.$inferSelect;
type CaseForm = 'equity' | 'credit';

/** Who writes a Draft, when, and where the event goes. */
export interface CaseWriter {
  tx: Tx;
  audit: (entry: AuditEntry) => Promise<void>;
  userId: string;
  at: Date;
}

export interface CasePosition {
  id: string;
  investmentNumber: string;
  dealType: string;
  /** What the figures of its first case are in, unless the case says otherwise. */
  currency: string;
}

/** `unitSanityBoundsUsd` of config/definitions.json: the revenue a plan may hold, never a default in code. */
export const revenueBoundsOf = ({
  unitSanityBoundsUsd: bounds,
}: {
  unitSanityBoundsUsd?: { revenueMin?: unknown; revenueMax?: unknown };
}): UnderwritingRevenueBounds => ({
  revenueMin: configDecimal(bounds?.revenueMin, 'unitSanityBoundsUsd.revenueMin'),
  revenueMax: configDecimal(bounds?.revenueMax, 'unitSanityBoundsUsd.revenueMax'),
});

/** A refusal of a create, an edit or a command on its preconditions (422), in the machine's wording. */
export const precondition = (detail: string): ProblemError =>
  new ProblemError(422, 'workflow-precondition', detail);

/** A refusal because of where the record stands (409). */
export const transition = (detail: string): ProblemError =>
  new ProblemError(409, 'workflow-transition', detail);

/** The body on its own: what its form asks for, in the currency its figures are kept in. */
function requireBody(
  form: CaseForm,
  body: UnderwritingCaseBody,
  bounds: UnderwritingRevenueBounds,
  currency: string,
): void {
  const inFull = { ...body, currency: body.currency ?? currency };
  const issues = underwritingBodyIssues(form, inFull, bounds);
  if (issues.length > 0) throw new ProblemError(400, 'validation', 'Invalid body', issues);
}

const versionsOf = async (tx: Tx, investmentId: string): Promise<UnderwritingVersionRef[]> =>
  (await loadVersionRefs(tx, [investmentId])).get(investmentId) ?? [];

/**
 * Whether the position takes this case as its next Draft, and as which version: a kind that holds a
 * base case (422), one Draft at a time (409), from version 2 a reason (422), and dated as a
 * Confirmed case, which it will correct, or later than every one (422).
 */
export async function checkNewDraft(
  tx: Tx,
  position: Pick<CasePosition, 'id' | 'dealType' | 'currency'>,
  body: UnderwritingCaseBody,
  bounds: UnderwritingRevenueBounds,
): Promise<{ form: CaseForm; version: number }> {
  const form = underwritingFormOf(position.dealType);
  if (form === null) throw precondition(UNDERWRITING_REFUSALS.noBaseCase);
  requireBody(form, body, bounds, position.currency);
  const others = await versionsOf(tx, position.id);
  if (others.some((v) => v.state === 'Draft')) throw transition(UNDERWRITING_REFUSALS.draftExists);
  const version = others.reduce((highest, v) => Math.max(highest, v.version), 0) + 1;
  if (version > 1 && body.revisionReason === undefined)
    throw precondition(UNDERWRITING_REFUSALS.reasonRequired);
  if (!isCaseDateAllowed(body.caseDate, others)) throw precondition(UNDERWRITING_REFUSALS.caseDate);
  return { form, version };
}

/** Writes a Draft that was checked; it names the writer as the person who entered it. */
export async function insertDraft(
  { tx, audit, userId, at }: CaseWriter,
  position: CasePosition,
  { form, version }: { form: CaseForm; version: number },
  body: UnderwritingCaseBody,
): Promise<CaseRecord> {
  const inserted = (
    await tx
      .insert(kase)
      .values({
        investmentId: position.id,
        version,
        form,
        ...columnsOf(form, body),
        currency: body.currency ?? position.currency,
        revisionReason: version === 1 ? null : (body.revisionReason ?? null),
        enteredBy: userId,
        enteredAt: at,
      })
      .returning()
  )[0];
  if (inserted === undefined) throw new Error('the base case insert returned no row');
  const points = await insertPoints(tx, inserted.id, body.points ?? []);
  await audit({
    action: 'underwriting_case.create',
    entity: CASE_ENTITY,
    entityId: inserted.id,
    ...(inserted.revisionReason === null ? {} : { reason: inserted.revisionReason }),
    details: {
      investmentId: position.id,
      investmentNumber: position.investmentNumber,
      version,
      form,
      state: { before: null, after: inserted.state },
      terms: termsOf(inserted),
      points: points.length,
      plan: planOf(points),
    },
  });
  return inserted;
}

/** Whether a Draft takes these figures in place of its own: the rules of a new one, beside its other versions. */
export async function checkEdit(
  tx: Tx,
  locked: CaseRecord,
  body: UnderwritingCaseBody,
  bounds: UnderwritingRevenueBounds,
): Promise<CaseForm> {
  if (locked.state !== 'Draft') throw transition(UNDERWRITING_REFUSALS.notDraft(locked.state));
  const form = locked.form === 'credit' ? 'credit' : 'equity';
  requireBody(form, body, bounds, locked.currency);
  if (locked.version > 1 && body.revisionReason === undefined)
    throw precondition(UNDERWRITING_REFUSALS.reasonRequired);
  const others = (await versionsOf(tx, locked.investmentId)).filter(
    (v) => v.version !== locked.version,
  );
  if (!isCaseDateAllowed(body.caseDate, others)) throw precondition(UNDERWRITING_REFUSALS.caseDate);
  return form;
}

/**
 * Replaces the terms and the plan of a Draft whole; the writer becomes the person who last changed
 * the figures. The case comes first, naming its editor, then the points, which are written only
 * under a Draft by the person it names. The case row is written on every edit, so its row version
 * moves even when only the plan changes.
 */
export async function rewriteDraft(
  { tx, audit, userId, at }: CaseWriter,
  locked: CaseRecord,
  form: CaseForm,
  body: UnderwritingCaseBody,
): Promise<CaseRecord> {
  const written = await claimCase(tx, locked, {
    ...columnsOf(form, body),
    currency: body.currency ?? locked.currency,
    revisionReason: locked.version === 1 ? null : (body.revisionReason ?? null),
    enteredBy: userId,
    enteredAt: at,
  });
  const points = await replacePoints(tx, locked.id, body.points ?? []);
  await audit({
    action: 'underwriting_case.edit',
    entity: CASE_ENTITY,
    entityId: locked.id,
    details: {
      investmentId: locked.investmentId,
      version: locked.version,
      state: { before: locked.state, after: written.state },
      terms: { before: termsOf(locked, written), after: termsOf(written, locked) },
      points: { before: points.before.length, after: points.after.length },
      plan: { before: planOf(points.before), after: planOf(points.after) },
    },
  });
  return written;
}

/** Writes with a guard on the state and row version read under the lock, and hands back the row written. */
export async function claimCase(
  tx: Tx,
  locked: CaseRecord,
  values: Partial<typeof kase.$inferInsert>,
): Promise<CaseRecord> {
  const written = (
    await tx
      .update(kase)
      .set(values)
      .where(
        and(
          eq(kase.id, locked.id),
          eq(kase.state, locked.state),
          eq(kase.rowVersion, locked.rowVersion),
        ),
      )
      .returning()
  )[0];
  if (written === undefined) throw transition(UNDERWRITING_REFUSALS.raced);
  return written;
}

/**
 * The terms of a case as the audit trail keeps them, read back from the row written (rule 6). US
 * dollars go without saying, unless the version beside it is in another currency.
 */
const termsOf = (record: CaseRecord, beside: CaseRecord = record): Record<string, unknown> => ({
  caseDate: record.caseDate,
  plannedExitDate: record.plannedExitDate,
  ...(record.currency === 'USD' && beside.currency === 'USD' ? {} : { currency: record.currency }),
  exitMultiple: record.exitMultiple,
  grossMoic: record.grossMoic,
  grossIrr: record.grossIrr,
  underwrittenYield: record.underwrittenYield,
  annualLossRate: record.annualLossRate,
  sourceDocumentId: record.sourceDocumentId,
  sourcePage: record.sourcePage,
  sourceLocator: record.sourceLocator,
  hasSourceNote: record.sourceNote !== null,
  enteredBy: record.enteredBy,
});

type PointRecord = typeof point.$inferSelect;
/** The plan in date order, as the audit trail keeps it beside the terms. */
const planOf = (
  points: readonly PointRecord[],
): Pick<PointRecord, 'periodEnd' | 'revenueLtm' | 'ebitdaLtm' | 'netDebt'>[] =>
  points
    .map(({ periodEnd, revenueLtm, ebitdaLtm, netDebt }) => ({
      periodEnd,
      revenueLtm,
      ebitdaLtm,
      netDebt,
    }))
    .sort((a, b) => (a.periodEnd < b.periodEnd ? -1 : 1));

/** The columns a body sets, for its form: what the other form holds is null, never a leftover. */
function columnsOf(form: CaseForm, body: UnderwritingCaseBody) {
  return {
    caseDate: body.caseDate,
    plannedExitDate: body.plannedExitDate,
    exitMultiple: form === 'equity' ? (body.exitMultiple ?? null) : null,
    grossMoic: body.grossMoic,
    grossIrr: body.grossIrr,
    underwrittenYield: form === 'credit' ? (body.underwrittenYield ?? null) : null,
    annualLossRate: form === 'credit' ? (body.annualLossRate ?? null) : null,
    note: body.note ?? null,
    sourceDocumentId: body.sourceDocumentId ?? null,
    sourcePage: body.sourcePage ?? null,
    sourceLocator: body.sourceLocator ?? null,
    sourceNote: body.sourceNote ?? null,
  };
}

type PointBody = NonNullable<UnderwritingCaseBody['points']>[number];
const PLAN_FIGURES = ['revenueLtm', 'ebitdaLtm', 'netDebt'] as const;
const isSame = (kept: PointRecord, given: PointBody): boolean =>
  PLAN_FIGURES.every((field) => {
    const [before, after] = [kept[field], given[field]];
    return before === null || after === null ? before === after : D(before).eq(after);
  });

/**
 * The plan of a Draft as the body has it. A date that stays keeps its row, and one that says what
 * it said is not written at all, so the history of each date holds its own changes and no others.
 */
async function replacePoints(
  tx: Tx,
  caseId: string,
  points: readonly PointBody[],
): Promise<{ before: PointRecord[]; after: PointRecord[] }> {
  const before = await tx
    .select()
    .from(point)
    .where(eq(point.caseId, caseId))
    .orderBy(asc(point.periodEnd));
  const given = new Map(points.map((p) => [p.periodEnd, p]));
  const gone = before.filter((p) => !given.has(p.periodEnd));
  if (gone.length > 0)
    await tx.delete(point).where(
      inArray(
        point.id,
        gone.map((p) => p.id),
      ),
    );
  const after: PointRecord[] = [];
  for (const kept of before) {
    const now = given.get(kept.periodEnd);
    if (now === undefined) continue;
    given.delete(kept.periodEnd);
    if (isSame(kept, now)) after.push(kept);
    else after.push(...(await tx.update(point).set(now).where(eq(point.id, kept.id)).returning()));
  }
  return { before, after: [...after, ...(await insertPoints(tx, caseId, [...given.values()]))] };
}

async function insertPoints(
  tx: Tx,
  caseId: string,
  points: readonly PointBody[],
): Promise<PointRecord[]> {
  if (points.length === 0) return [];
  return tx
    .insert(point)
    .values(points.map((p) => ({ ...p, caseId })))
    .returning();
}
