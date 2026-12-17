import { and, asc, eq, gt, inArray, isNull, lte, or } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { CompanyHq, InvestmentSummary } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { FUND_COMMITMENT_DEAL_TYPE } from './commitment-position.js';
import { positionMetrics } from './metrics.js';
import type { FlowRow, ValuationRow } from './metrics.js';

/** The investment row every list, detail and aggregate view starts from. RLS decides what is visible. */
export interface InvestmentBaseRow {
  id: string;
  investmentNumber: string;
  companyName: string;
  sponsorName: string;
  sponsorFundName: string | null;
  vehicleName: string;
  dealType: string;
  entryDate: string;
  exitDate: string | null;
  isActive: boolean;
  sector: string | null;
  geography: string | null;
  hqCity: string | null;
  hqCountry: string | null;
  hqLatitude: string | null;
  hqLongitude: string | null;
  vehicleId: string;
  sponsorId: string;
  sponsorFundId: string | null;
  companyId: string;
  /** The strategy of the position's fund, whatever the deal type; only a fund position answers it (summarizeInvestment). */
  sponsorFundStrategy: string | null;
  /** The pooled commitment that names this position as its own (core.commitment.position_id); null for every other position. */
  commitmentId: string | null;
}

export const INVESTMENT_SELECT = {
  id: schema.investment.id,
  investmentNumber: schema.investment.investmentNumber,
  companyName: schema.portfolioCompany.name,
  sponsorName: schema.sponsor.name,
  sponsorFundName: schema.sponsorFund.name,
  vehicleName: schema.vehicle.name,
  dealType: schema.investment.dealType,
  entryDate: schema.investment.entryDate,
  exitDate: schema.investment.exitDate,
  isActive: schema.investment.isActive,
  sector: schema.portfolioCompany.sector,
  geography: schema.portfolioCompany.geography,
  hqCity: schema.portfolioCompany.hqCity,
  hqCountry: schema.portfolioCompany.hqCountry,
  hqLatitude: schema.portfolioCompany.hqLatitude,
  hqLongitude: schema.portfolioCompany.hqLongitude,
  vehicleId: schema.vehicle.id,
  sponsorId: schema.sponsor.id,
  sponsorFundId: schema.investment.sponsorFundId,
  companyId: schema.portfolioCompany.id,
  sponsorFundStrategy: schema.sponsorFund.strategy,
  commitmentId: schema.commitment.id,
};

/*
 * Status as of a date, from the entry and exit dates: the is_active column says only how things
 * stand today. A position exists as of a date once entered, and is held until the day it exits.
 */

/** Entered on or before the as-of date: the positions that exist as of it. */
export const enteredBy = (asOf: string): SQL => lte(schema.investment.entryDate, asOf);

/** Held on the as-of date: entered by it and not exited by it. */
export const heldOn = (asOf: string): SQL | undefined =>
  and(
    enteredBy(asOf),
    or(isNull(schema.investment.exitDate), gt(schema.investment.exitDate, asOf)),
  );

/** Exited on or before the as-of date. */
export const realizedBy = (asOf: string): SQL => lte(schema.investment.exitDate, asOf);

/** A row whose isActive says whether it is held on the as-of date rather than today. */
export function asOfStatus(row: InvestmentBaseRow, asOf: string): InvestmentBaseRow {
  return { ...row, isActive: row.exitDate === null || row.exitDate > asOf };
}

/**
 * Visible investments with their company, sponsor, fund and vehicle names, ordered by investment number.
 *
 * The three inner joins are part of the wall, not only of the names: a position whose sponsor is
 * behind a wall the caller is outside of returns no row (SEC-5.3). pb.position_readable (migration
 * 0044) repeats exactly these joins for the read rule of a package and of a weekly issue, so a
 * join added or dropped here is added or dropped there in the same change.
 */
export async function loadInvestmentRows(
  tx: Tx,
  options: { where?: SQL | undefined; limit?: number | undefined } = {},
): Promise<InvestmentBaseRow[]> {
  const query = tx
    .select(INVESTMENT_SELECT)
    .from(schema.investment)
    .innerJoin(
      schema.portfolioCompany,
      eq(schema.portfolioCompany.id, schema.investment.portfolioCompanyId),
    )
    .innerJoin(schema.sponsor, eq(schema.sponsor.id, schema.investment.sponsorId))
    .innerJoin(schema.vehicle, eq(schema.vehicle.id, schema.investment.vehicleId))
    .leftJoin(schema.sponsorFund, eq(schema.sponsorFund.id, schema.investment.sponsorFundId))
    // One commitment at most names a position (the column is unique), so no row is doubled.
    .leftJoin(schema.commitment, eq(schema.commitment.positionId, schema.investment.id))
    .where(options.where)
    .orderBy(asc(schema.investment.investmentNumber));
  return options.limit === undefined ? query : query.limit(options.limit);
}

/**
 * The approved cash flows of a set of positions, oldest first and the flows of one day by id, so
 * two reads never differ: the one reader of a position's flows (docs/08 section 13, decision
 * 0027). A position's flows are those keyed by it (investment_id) and, for a fund commitment's
 * position, those keyed by the commitment alone (commitment_id, with no position of their own):
 * the calls and distributions of a fund are booked on the commitment, and the position that
 * carries its mark reads them as its own.
 *
 * A flow keyed both ways is the flow of the position it is keyed by, and of no other: it counts
 * once, also when its commitment names another position. The read policy of mon.cash_flow and the
 * commitment's own row (loadCommitmentRows) take such a row the same way.
 *
 * Row-level security decides what is read: a flow keyed by a commitment is visible through the
 * commitment, which follows the wall of its position (migration 0025).
 */
export async function loadPositionFlows(
  tx: Tx,
  ids: readonly string[],
): Promise<Map<string, FlowRow[]>> {
  const flows = new Map<string, FlowRow[]>();
  if (ids.length === 0) return flows;
  const named = await tx
    .select({ id: schema.commitment.id, positionId: schema.commitment.positionId })
    .from(schema.commitment)
    .where(inArray(schema.commitment.positionId, [...ids]));
  const positionOf = new Map<string, string>();
  for (const c of named) if (c.positionId !== null) positionOf.set(c.id, c.positionId);
  const byPosition = inArray(schema.cashFlow.investmentId, [...ids]);
  const flowRows = await tx
    .select({
      investmentId: schema.cashFlow.investmentId,
      commitmentId: schema.cashFlow.commitmentId,
      flowDate: schema.cashFlow.flowDate,
      flowType: schema.cashFlow.flowType,
      amount: schema.cashFlow.amount,
    })
    .from(schema.cashFlow)
    .where(
      and(
        // With no commitment naming any of the positions the query is the one it always was.
        positionOf.size === 0
          ? byPosition
          : or(byPosition, inArray(schema.cashFlow.commitmentId, [...positionOf.keys()])),
        eq(schema.cashFlow.status, 'record_status.approved'),
      ),
    )
    .orderBy(asc(schema.cashFlow.flowDate), asc(schema.cashFlow.id));
  const wanted = new Set(ids);
  for (const f of flowRows) {
    // The one position a row belongs to: the one it is keyed by, else the one its commitment
    // names. A row keyed by a position outside the set is that position's and is left out.
    const owner =
      f.investmentId !== null
        ? wanted.has(f.investmentId)
          ? f.investmentId
          : undefined
        : f.commitmentId === null
          ? undefined
          : positionOf.get(f.commitmentId);
    if (owner === undefined) continue;
    const row = { flowDate: f.flowDate, flowType: f.flowType, amount: f.amount };
    const list = flows.get(owner);
    if (list === undefined) flows.set(owner, [row]);
    else list.push(row);
  }
  return flows;
}

/** Approved cash flows (by date) and every valuation version (by period, version) for a set of investments, batched. */
export async function loadFlowsAndValuations(
  tx: Tx,
  ids: readonly string[],
): Promise<{ flows: Map<string, FlowRow[]>; valuations: Map<string, ValuationRow[]> }> {
  const valuations = new Map<string, ValuationRow[]>();
  if (ids.length === 0) return { flows: new Map(), valuations };
  const flows = await loadPositionFlows(tx, ids);
  const valRows = await tx
    .select({
      investmentId: schema.valuation.investmentId,
      periodEnd: schema.valuation.periodEnd,
      version: schema.valuation.version,
      state: schema.valuation.state,
      fairValue: schema.valuation.fairValue,
      method: schema.valuation.method,
    })
    .from(schema.valuation)
    .where(inArray(schema.valuation.investmentId, [...ids]))
    .orderBy(asc(schema.valuation.periodEnd), asc(schema.valuation.version));
  for (const v of valRows) {
    (valuations.get(v.investmentId) ??
      valuations.set(v.investmentId, []).get(v.investmentId))!.push({
      periodEnd: v.periodEnd,
      version: v.version,
      state: v.state,
      fairValue: v.fairValue,
      method: v.method,
    });
  }
  return { flows, valuations };
}

/** The head office as the contract carries it: the table holds all four parts or none. */
export function headOffice(
  city: string | null,
  country: string | null,
  latitude: string | null,
  longitude: string | null,
): CompanyHq | null {
  if (city === null || country === null || latitude === null || longitude === null) return null;
  return { city, country, latitude: Number(latitude), longitude: Number(longitude) };
}

/**
 * The grid row: base columns (with the vehicle and sponsor ids pages link to) plus the calculated
 * position metrics as of a date. The fund and company ids stay with the detail.
 */
export function summarizeInvestment(
  row: InvestmentBaseRow,
  flows: readonly FlowRow[],
  valuations: readonly ValuationRow[],
  asOf: string,
): InvestmentSummary {
  const {
    sponsorFundId: _f,
    companyId: _c,
    sponsorFundStrategy,
    hqCity,
    hqCountry,
    hqLatitude,
    hqLongitude,
    ...base
  } = row;
  return {
    ...base,
    // The fund's strategy is a fact of the position only where the position is the fund itself.
    fundStrategy: row.dealType === FUND_COMMITMENT_DEAL_TYPE ? sponsorFundStrategy : null,
    hq: headOffice(hqCity, hqCountry, hqLatitude, hqLongitude),
    vintage: Number(row.entryDate.slice(0, 4)),
    ...positionMetrics(flows, valuations, asOf, row.isActive, row.exitDate),
  };
}

/**
 * Everything the aggregate views need for the visible investments that exist as of a date, loaded
 * in three queries, each row's isActive saying whether it is held on that date.
 */
export async function loadInvestmentsWithMetrics(
  tx: Tx,
  asOf: string,
  where?: SQL,
): Promise<
  {
    row: InvestmentBaseRow;
    summary: InvestmentSummary;
    flows: FlowRow[];
    valuations: ValuationRow[];
  }[]
> {
  const rows = (await loadInvestmentRows(tx, { where: and(enteredBy(asOf), where) })).map((r) =>
    asOfStatus(r, asOf),
  );
  const { flows, valuations } = await loadFlowsAndValuations(
    tx,
    rows.map((r) => r.id),
  );
  return rows.map((row) => {
    const f = flows.get(row.id) ?? [];
    const v = valuations.get(row.id) ?? [];
    return { row, summary: summarizeInvestment(row, f, v, asOf), flows: f, valuations: v };
  });
}
