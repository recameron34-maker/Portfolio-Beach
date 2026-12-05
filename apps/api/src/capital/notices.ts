import { and, asc, desc, eq, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { daysBetween } from '@pb/calc';
import type { CapitalNoticeRow } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { DECIMAL_PATTERN } from '@pb/contracts';

const notice = schema.capitalNotice;

/** The register order: latest due date first, then latest issue date, then id (the list cursor key). */
export const REGISTER_ORDER: readonly SQL[] = [
  desc(notice.dueDate),
  desc(notice.issueDate),
  asc(notice.id),
];

/** Soonest due date first, then id: the attention list and the weekly report. */
export const DUE_ORDER: readonly SQL[] = [asc(notice.dueDate), asc(notice.id)];

/**
 * The split jsonb as text values, built in Postgres so a JSON number keeps its exact numeric text
 * and never passes through a JS number. Anything other than an object reads as empty.
 */
const SPLIT_TEXT = sql<string | null>`(
  select jsonb_object_agg(e.key, e.value #>> '{}')
  from jsonb_each(case when jsonb_typeof(${notice.split}) = 'object' then ${notice.split} else '{}'::jsonb end) as e
)::text`;

/** The split as a map of decimal strings, keys kept and sorted; an entry that is not an amount is left out, never invented. */
function splitOf(text: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (text === null) return out;
  const values = JSON.parse(text) as Record<string, unknown>;
  for (const key of Object.keys(values).sort()) {
    const value = values[key];
    if (typeof value === 'string' && DECIMAL_PATTERN.test(value)) out[key] = value;
  }
  return out;
}

/**
 * The notices of a position, as a condition for buildNoticeRows (it reads the commitment that
 * query joins): those keyed by the position and, for a fund commitment's position, those keyed by
 * the commitment that names it and by no position of their own. The notices of a fund are keyed
 * by its commitment (decision 0027), so its position lists them the way it reads its flows
 * (loadPositionFlows); a notice keyed by a position is that position's and no other's.
 */
export function noticesOfPosition(investmentId: string): SQL | undefined {
  return or(
    eq(notice.investmentId, investmentId),
    and(isNull(notice.investmentId), eq(schema.commitment.positionId, investmentId)),
  );
}

export interface NoticeRowOptions {
  /** Sort keys; the register order when omitted. */
  orderBy?: readonly SQL[];
  limit?: number;
}

/**
 * Visible capital notices as contract rows (M16), as of a date: only notices issued on or before
 * it, with vehicle, position or fund names, the split as decimal strings, the approved cash flows
 * created from each notice up to that date (one batched query; in the notice's own direction,
 * unsigned like its amount; null when none yet, never 0) and whole days from the as-of date to the
 * due date (negative when overdue). Row-level security decides which notices exist for the caller
 * (SEC-5.1, SEC-5.3).
 */
export async function buildNoticeRows(
  tx: Tx,
  asOf: string,
  where?: SQL,
  options: NoticeRowOptions = {},
): Promise<CapitalNoticeRow[]> {
  const query = tx
    .select({
      id: notice.id,
      noticeType: notice.noticeType,
      state: notice.state,
      vehicleId: notice.vehicleId,
      vehicleName: schema.vehicle.name,
      investmentId: notice.investmentId,
      investmentNumber: schema.investment.investmentNumber,
      companyName: schema.portfolioCompany.name,
      commitmentId: notice.commitmentId,
      sponsorFundName: schema.sponsorFund.name,
      issueDate: notice.issueDate,
      dueDate: notice.dueDate,
      amount: notice.amount,
      currency: notice.currency,
      split: SPLIT_TEXT,
      scenarioTag: notice.scenarioTag,
      rowVersion: notice.rowVersion,
    })
    .from(notice)
    .innerJoin(schema.vehicle, eq(schema.vehicle.id, notice.vehicleId))
    .leftJoin(schema.investment, eq(schema.investment.id, notice.investmentId))
    .leftJoin(
      schema.portfolioCompany,
      eq(schema.portfolioCompany.id, schema.investment.portfolioCompanyId),
    )
    .leftJoin(schema.commitment, eq(schema.commitment.id, notice.commitmentId))
    .leftJoin(schema.sponsorFund, eq(schema.sponsorFund.id, schema.commitment.sponsorFundId))
    .where(and(lte(notice.issueDate, asOf), where))
    .orderBy(...(options.orderBy ?? REGISTER_ORDER));
  const notices = await (options.limit === undefined ? query : query.limit(options.limit));
  if (notices.length === 0) return [];

  const flow = schema.cashFlow;
  const settledRows = await tx
    // Cash flows are signed from the investor's side; a notice's amount is not, so the total is too.
    .select({ noticeId: flow.sourceNoticeId, total: sql<string>`abs(sum(${flow.amount}))::text` })
    .from(flow)
    .where(
      and(
        inArray(
          flow.sourceNoticeId,
          notices.map((n) => n.id),
        ),
        eq(flow.status, 'record_status.approved'),
        lte(flow.flowDate, asOf),
      ),
    )
    .groupBy(flow.sourceNoticeId);
  const settled = new Map<string, string>();
  for (const r of settledRows) if (r.noticeId !== null) settled.set(r.noticeId, r.total);

  return notices.map((n) => ({
    id: n.id,
    noticeType: n.noticeType,
    state: n.state,
    vehicleId: n.vehicleId,
    vehicleName: n.vehicleName,
    investmentId: n.investmentId,
    investmentNumber: n.investmentNumber,
    companyName: n.companyName,
    commitmentId: n.commitmentId,
    sponsorFundName: n.sponsorFundName,
    issueDate: n.issueDate,
    dueDate: n.dueDate,
    amount: n.amount,
    currency: n.currency,
    split: splitOf(n.split),
    scenarioTag: n.scenarioTag,
    settledAmount: settled.get(n.id) ?? null,
    daysToDue: daysBetween(asOf, n.dueDate),
    rowVersion: n.rowVersion,
  }));
}
