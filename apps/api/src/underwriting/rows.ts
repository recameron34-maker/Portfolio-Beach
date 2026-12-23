import { asc, eq, inArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { underwritingKindOf } from '@pb/contracts';
import type {
  UnderwritingCaseVersion,
  UnderwritingPoint,
  UnderwritingVersionRef,
} from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';

/*
 * The versions of a position's underwritten base case as they are read (docs/04 M9, decision
 * 0022). Row-level security decides what the transaction sees: a case follows its position, so a
 * caller who cannot open the position finds no version of it. The source document is joined under
 * the same security, so it is named only to a reader who can open it.
 */

const kase = schema.underwritingCase;
const point = schema.underwritingCasePoint;
const position = schema.investment;
const enterer = alias(schema.appUser, 'underwriting_enterer');
const confirmer = alias(schema.appUser, 'underwriting_confirmer');

/** What the rules over the versions read of each, oldest first, by position. */
export async function loadVersionRefs(
  tx: Tx,
  investmentIds: readonly string[],
): Promise<Map<string, UnderwritingVersionRef[]>> {
  const out = new Map<string, UnderwritingVersionRef[]>();
  if (investmentIds.length === 0) return out;
  const rows = await tx
    .select({
      investmentId: kase.investmentId,
      version: kase.version,
      state: kase.state,
      caseDate: kase.caseDate,
    })
    .from(kase)
    .where(inArray(kase.investmentId, [...investmentIds]))
    .orderBy(asc(kase.version));
  for (const { investmentId, ...ref } of rows) {
    const list = out.get(investmentId);
    if (list === undefined) out.set(investmentId, [ref]);
    else list.push(ref);
  }
  return out;
}

/**
 * The Drafts of the positions the transaction sees, one for each at most, with the names a
 * position goes by, in the order of those names.
 */
export const loadDrafts = (
  tx: Tx,
): Promise<
  {
    record: typeof kase.$inferSelect;
    investmentNumber: string;
    companyName: string;
    vehicleName: string;
  }[]
> =>
  tx
    .select({
      record: kase,
      investmentNumber: position.investmentNumber,
      companyName: schema.portfolioCompany.name,
      vehicleName: schema.vehicle.name,
    })
    .from(kase)
    .innerJoin(position, eq(position.id, kase.investmentId))
    .innerJoin(schema.portfolioCompany, eq(schema.portfolioCompany.id, position.portfolioCompanyId))
    .innerJoin(schema.vehicle, eq(schema.vehicle.id, position.vehicleId))
    .where(eq(kase.state, 'Draft'))
    .orderBy(
      asc(sql`lower(${schema.portfolioCompany.name})`),
      asc(sql`lower(${schema.vehicle.name})`),
      asc(position.investmentNumber),
    );

/** Every version of a position's base case, oldest first, each with its plan points in date order. */
export const loadVersions = async (
  tx: Tx,
  investmentId: string,
): Promise<UnderwritingCaseVersion[]> =>
  (await loadVersionsOf(tx, [investmentId])).get(investmentId) ?? [];

/** The same of several positions at once, by position. */
export async function loadVersionsOf(
  tx: Tx,
  investmentIds: readonly string[],
): Promise<Map<string, UnderwritingCaseVersion[]>> {
  const out = new Map<string, UnderwritingCaseVersion[]>();
  if (investmentIds.length === 0) return out;
  const rows = await tx
    .select({
      record: kase,
      enteredByName: enterer.displayName,
      confirmedByName: confirmer.displayName,
      documentId: schema.document.id,
      documentTitle: schema.document.title,
    })
    .from(kase)
    .innerJoin(enterer, eq(enterer.id, kase.enteredBy))
    .leftJoin(confirmer, eq(confirmer.id, kase.confirmedBy))
    .leftJoin(schema.document, eq(schema.document.id, kase.sourceDocumentId))
    .where(inArray(kase.investmentId, [...investmentIds]))
    .orderBy(asc(kase.version));
  if (rows.length === 0) return out;

  const points = new Map<string, UnderwritingPoint[]>();
  const pointRows = await tx
    .select({
      caseId: point.caseId,
      periodEnd: point.periodEnd,
      revenueLtm: point.revenueLtm,
      ebitdaLtm: point.ebitdaLtm,
      netDebt: point.netDebt,
    })
    .from(point)
    .where(
      inArray(
        point.caseId,
        rows.map((r) => r.record.id),
      ),
    )
    .orderBy(asc(point.periodEnd));
  for (const { caseId, ...figures } of pointRows) {
    const list = points.get(caseId);
    if (list === undefined) points.set(caseId, [figures]);
    else list.push(figures);
  }

  // What a version is follows from the versions of its own position.
  const refs = new Map<string, UnderwritingVersionRef[]>();
  for (const { record } of rows) {
    const { investmentId, version, state, caseDate } = record;
    refs.set(investmentId, [...(refs.get(investmentId) ?? []), { version, state, caseDate }]);
  }
  for (const { record, enteredByName, confirmedByName, documentId, documentTitle } of rows) {
    const { version, state, caseDate } = record;
    const versions = out.get(record.investmentId) ?? [];
    out.set(record.investmentId, versions);
    versions.push({
      id: record.id,
      investmentId: record.investmentId,
      version,
      // The column holds 'equity' or 'credit' and nothing else (a check constraint of migration 0021).
      form: record.form === 'credit' ? 'credit' : 'equity',
      state,
      kind: underwritingKindOf({ version, state, caseDate }, refs.get(record.investmentId) ?? []),
      caseDate,
      plannedExitDate: record.plannedExitDate,
      exitMultiple: record.exitMultiple,
      grossMoic: record.grossMoic,
      grossIrr: record.grossIrr,
      underwrittenYield: record.underwrittenYield,
      annualLossRate: record.annualLossRate,
      currency: record.currency,
      note: record.note,
      revisionReason: record.revisionReason,
      withdrawnReason: record.withdrawnReason,
      source: {
        document:
          documentId === null || documentTitle === null
            ? null
            : { id: documentId, name: documentTitle },
        page: record.sourcePage,
        locator: record.sourceLocator,
        note: record.sourceNote,
      },
      enteredBy: { id: record.enteredBy, name: enteredByName },
      enteredAt: record.enteredAt.toISOString(),
      confirmedBy:
        record.confirmedBy === null
          ? null
          : { id: record.confirmedBy, name: confirmedByName ?? '' },
      confirmedAt: record.confirmedAt === null ? null : record.confirmedAt.toISOString(),
      points: points.get(record.id) ?? [],
      rowVersion: record.rowVersion,
    });
  }
  return out;
}
