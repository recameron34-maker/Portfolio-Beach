import { and, asc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { docTypeCode } from '@pb/contracts';
import type { ExpectedDocument } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import {
  EQUITY_DEAL_TYPES,
  EXPECTED_DOC_TYPES,
  FUND_COMMITMENT_DEAL_TYPE,
  expectedLineKey,
  expectedRows,
  isLate,
  quartersFollowed,
} from '@pb/workflows';
import type {
  ExpectedSource,
  NamedCommitment,
  NamedPosition,
  OnFile,
  Reminded,
} from '@pb/workflows';
import { dayOnRecord } from '../common/dates.js';
import { configInteger } from '../common/definitions.js';
import { APPROVED } from '../intake/promote.js';
import { loadInvestmentRows } from '../portfolio/loaders.js';
import { receivedOnSql } from './rows.js';
import { documentSettingsOf } from './settings.js';

/*
 * What the quarters wait for, read over the database (docs/04 M3, docs/18 section 6, decision 0041
 * D32). The rule is controls-expected.ts of @pb/workflows; this file reads what it asks about,
 * under the caller's own row-level security: a position or a commitment past their walls has no
 * line for them, and a paper filed for one answers nothing they see. The lines are worked out with
 * every read and nothing is written: Expected documents, Monitoring, the position, My work and the
 * calendar all read them here.
 */

/**
 * The deal types with a value creation bridge and a quarterly record of a company: the equity
 * deal types, the list a valuation suggestion is worked out for (EQUITY_DEAL_TYPES of
 * @pb/workflows).
 */
export const QUARTERLY_REPORTING_DEAL_TYPES: readonly string[] = EQUITY_DEAL_TYPES;

const d = schema.document;
const x = schema.expectedDocument;
const r = schema.expectedReminder;
const c = schema.commitment;
const PAPERS: string[] = Object.values(EXPECTED_DOC_TYPES);

/* ---- The record, as the caller sees it ---- */

const loadPositions = async (tx: Tx): Promise<NamedPosition[]> =>
  (await loadInvestmentRows(tx)).map(
    ({
      id,
      dealType,
      companyId,
      companyName,
      vehicleId,
      vehicleName,
      sponsorFundId,
      sponsorFundName,
      sponsorFundStrategy,
      sponsorId,
      sponsorName,
      investmentNumber,
      entryDate,
      exitDate,
    }) => ({
      id,
      dealType,
      companyId,
      companyName,
      vehicleId,
      vehicleName,
      sponsorFundId,
      sponsorFundName,
      sponsorFundStrategy,
      sponsorId,
      sponsorName,
      investmentNumber,
      entryDate,
      exitDate,
    }),
  );

const loadCommitments = (tx: Tx): Promise<NamedCommitment[]> =>
  tx
    .select({
      id: c.id,
      vehicleId: c.vehicleId,
      vehicleName: schema.vehicle.name,
      sponsorFundId: c.sponsorFundId,
      sponsorFundName: schema.sponsorFund.name,
      strategy: schema.sponsorFund.strategy,
      sponsorId: schema.sponsor.id,
      sponsorName: schema.sponsor.name,
      positionId: c.positionId,
      commitmentDate: c.commitmentDate,
    })
    .from(c)
    .innerJoin(schema.vehicle, eq(schema.vehicle.id, c.vehicleId))
    .innerJoin(schema.sponsorFund, eq(schema.sponsorFund.id, c.sponsorFundId))
    .innerJoin(schema.sponsor, eq(schema.sponsor.id, schema.sponsorFund.sponsorId))
    .orderBy(asc(schema.vehicle.name), asc(schema.sponsorFund.name), asc(c.id));

type Answer = Omit<OnFile, 'receivedOn'> & { receivedOn: string | null };

/** A row that says neither when its paper came nor when it was approved answers nothing. */
const withDay = (rows: readonly Answer[]): OnFile[] =>
  rows.flatMap(({ receivedOn, ...row }) => (receivedOn === null ? [] : [{ ...row, receivedOn }]));

async function loadPapers(tx: Tx, zone: string): Promise<OnFile[]> {
  const rows = await tx
    .select({
      documentId: d.id,
      docType: d.docType,
      periodEnd: d.periodEnd,
      investmentId: d.investmentId,
      sponsorFundId: d.sponsorFundId,
      receivedOn: receivedOnSql(zone),
    })
    .from(d)
    .where(
      and(eq(d.reviewStatus, 'Classified'), inArray(d.docType, PAPERS), isNotNull(d.periodEnd)),
    )
    .orderBy(asc(d.indexedAt), asc(d.id));
  return withDay(
    rows.flatMap(({ docType, periodEnd, ...row }) =>
      docType === null || periodEnd === null
        ? []
        : [{ ...row, docType, periodEnd, commitmentId: null }],
    ),
  );
}

/** The day an answer came: its paper's, or the day the figures were approved when no paper is kept. */
const answeredOnSql = (approvedAt: AnyPgColumn, zone: string): SQL<string | null> =>
  sql<string | null>`coalesce(${receivedOnSql(zone)}, ${dayOnRecord(approvedAt, zone)})`;

/**
 * The approved figures and statements on record, each with the paper it was read from where the
 * caller sees one. Figures somebody entered or loaded without a paper answer a line all the same,
 * from the day they were approved: asking a manager for what is on record already helps nobody.
 */
async function loadFigures(tx: Tx, zone: string): Promise<OnFile[]> {
  const ofPosition = async (
    t: typeof schema.quarterlyPerformance | typeof schema.creditPerformance,
  ): Promise<Answer[]> => {
    const rows = await tx
      .select({
        investmentId: t.investmentId,
        periodEnd: t.periodEnd,
        documentId: d.id,
        receivedOn: answeredOnSql(t.approvedAt, zone),
      })
      .from(t)
      .leftJoin(d, eq(d.id, t.sourceDocumentId))
      .where(eq(t.status, APPROVED))
      .orderBy(asc(t.createdAt), asc(t.id));
    return rows.map((row) => ({
      ...row,
      docType: EXPECTED_DOC_TYPES.quarterlyFinancials,
      commitmentId: null,
      sponsorFundId: null,
    }));
  };
  const s = schema.positionStatement;
  const statements = await tx
    .select({
      investmentId: s.investmentId,
      commitmentId: s.commitmentId,
      periodEnd: s.asOf,
      documentId: d.id,
      receivedOn: answeredOnSql(s.approvedAt, zone),
    })
    .from(s)
    .leftJoin(d, eq(d.id, s.sourceDocumentId))
    .where(and(eq(s.status, APPROVED), eq(s.sourceKind, 'capital_account')))
    .orderBy(asc(s.createdAt), asc(s.id));
  return withDay([
    ...(await ofPosition(schema.quarterlyPerformance)),
    ...(await ofPosition(schema.creditPerformance)),
    ...statements.map((row) => ({
      ...row,
      docType: EXPECTED_DOC_TYPES.capitalAccountStatement,
      sponsorFundId: null,
    })),
  ]);
}

/** The last reminder on record for each line. */
async function loadReminded(tx: Tx): Promise<Map<string, Reminded>> {
  const rows = await tx
    .select({
      investmentId: r.investmentId,
      commitmentId: r.commitmentId,
      sponsorFundId: r.sponsorFundId,
      vehicleId: r.vehicleId,
      periodEnd: r.periodEnd,
      docType: r.docType,
      on: r.sentOn,
      by: schema.appUser.displayName,
    })
    .from(r)
    .innerJoin(schema.appUser, eq(schema.appUser.id, r.createdBy))
    .orderBy(asc(r.sentOn), asc(r.createdAt));
  return new Map(
    rows.map(({ on, by, docType, periodEnd, ...source }) => [
      expectedLineKey(docType, source, periodEnd),
      { on, by },
    ]),
  );
}

/* ---- The lines ---- */

/**
 * The quarters whose lines are asked for on a day, and the first that is followed by itself. The
 * book was begun today at the latest, however far ahead the day is that it is looked at for: the
 * quarters followed do not move with it.
 */
export async function loadFollowed(
  tx: Tx,
  { asOf, today, zone }: { asOf: string; today: string; zone: string },
): Promise<{ quarters: string[]; from: string | null }> {
  const since = await tx.execute<{ day: string | null }>(
    sql`select to_char(pb.book_since(${zone}), 'YYYY-MM-DD') as day`,
  );
  const begun = since.rows[0]?.day ?? null;
  const bookFrom = begun === null || begun < today ? begun : today;
  const opened = await tx.selectDistinct({ periodEnd: x.periodEnd }).from(x);
  const [from = null] = quartersFollowed(asOf, bookFrom, []);
  const quarters = quartersFollowed(
    asOf,
    bookFrom,
    opened.map(({ periodEnd }) => periodEnd),
  );
  return { quarters, from };
}

/** A line as the contract carries it, with the record it comes from (what a reminder is kept by). */
export interface LoadedExpected {
  row: ExpectedDocument;
  source: ExpectedSource;
}

/** The lines of the quarters given, as they stand on a day, for whoever the transaction acts as. */
export async function loadExpected(
  tx: Tx,
  definitions: unknown,
  at: { asOf: string; quarters: readonly string[]; zone: string },
): Promise<LoadedExpected[]> {
  const settings = documentSettingsOf(definitions);
  const { priorYearPeriodEndToleranceDays: tolerance } = (definitions ?? {}) as {
    priorYearPeriodEndToleranceDays?: unknown;
  };
  const toleranceDays = configInteger(tolerance, 'priorYearPeriodEndToleranceDays');
  if (at.quarters.length === 0) return [];
  const record = {
    positions: await loadPositions(tx),
    commitments: await loadCommitments(tx),
    papers: await loadPapers(tx, at.zone),
    figures: await loadFigures(tx, at.zone),
    reminded: await loadReminded(tx),
  };
  return expectedRows(record, at, settings, toleranceDays).map(({ row, source }) => ({
    row: { ...row, docType: docTypeCode.parse(row.docType) },
    source,
  }));
}

/** What is late or missing among the quarters followed: what somebody has to ask for. */
export async function loadLate(
  tx: Tx,
  definitions: unknown,
  { today, zone }: { today: string; zone: string },
): Promise<LoadedExpected[]> {
  const { quarters } = await loadFollowed(tx, { asOf: today, today, zone });
  const all = await loadExpected(tx, definitions, { asOf: today, quarters, zone });
  return all.filter(({ row }) => isLate(row.status));
}

/** The fund of a fund commitment's position; null for any other, which waits for no fund's papers. */
export async function fundOfPosition(tx: Tx, investmentId: string): Promise<string | null> {
  const i = schema.investment;
  const [position] = await tx
    .select({ sponsorFundId: i.sponsorFundId })
    .from(i)
    .where(and(eq(i.id, investmentId), eq(i.dealType, FUND_COMMITMENT_DEAL_TYPE)));
  return position?.sponsorFundId ?? null;
}
