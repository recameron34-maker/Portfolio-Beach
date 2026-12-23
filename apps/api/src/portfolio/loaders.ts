import { and, asc, eq, gt, inArray, isNull, lte, or } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { D, ZERO, yearOf } from '@pb/calc';
import type { OpenExchange } from '@pb/calc';
import type { CompanyHq, InvestmentSummary } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { placeOf } from '@pb/validation';
import { FUND_COMMITMENT_DEAL_TYPE } from './commitment-position.js';
import { positionFigures, positionMetrics, waitsForARate } from './metrics.js';
import type { DatedPosition, FlowRow, PositionFigures, ValuationRow } from './metrics.js';
import { loadExchange } from './money.js';
import type { CurrencyAsked } from './money.js';
import { loadStatements } from './statements.js';
import type { StatementRow } from './statements.js';

/** The investment row every list, detail and aggregate view starts from. RLS decides what is visible. */
export interface InvestmentBaseRow {
  id: string;
  investmentNumber: string;
  companyName: string;
  sponsorName: string;
  sponsorFundName: string | null;
  vehicleName: string;
  dealType: string;
  /** The currency the position is kept in, and each of its payments and values. */
  currency: string;
  entryDate: string;
  /** How the entry date is known: `stated`, or `first_on_record` (docs/03, core.investment). */
  entryDateBasis: string;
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
  currency: schema.investment.currency,
  entryDate: schema.investment.entryDate,
  entryDateBasis: schema.investment.entryDateBasis,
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

/** The pooled commitments that name one of a set of positions as their own, each with that position. */
async function positionsOfCommitments(
  tx: Tx,
  ids: readonly string[],
): Promise<Map<string, string>> {
  const named = await tx
    .select({ id: schema.commitment.id, positionId: schema.commitment.positionId })
    .from(schema.commitment)
    .where(inArray(schema.commitment.positionId, [...ids]));
  const positionOf = new Map<string, string>();
  for (const c of named) if (c.positionId !== null) positionOf.set(c.id, c.positionId);
  return positionOf;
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
  const positionOf = await positionsOfCommitments(tx, ids);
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

/**
 * The approved statements of what was paid into a set of positions and received from them (docs/08
 * section 18): those of the position itself and, for a fund commitment's position, those of its
 * commitment, as its calls and distributions are booked there too (loadPositionFlows).
 */
export async function loadPositionStatements(
  tx: Tx,
  ids: readonly string[],
): Promise<Map<string, StatementRow[]>> {
  if (ids.length === 0) return new Map();
  const positionOf = await positionsOfCommitments(tx, ids);
  const statements = await loadStatements(tx, {
    investments: ids,
    commitments: [...positionOf.keys()],
  });
  const out = new Map<string, StatementRow[]>();
  for (const { investmentId, commitmentId, ...statement } of statements) {
    const owner =
      investmentId ?? (commitmentId === null ? undefined : positionOf.get(commitmentId));
    if (owner === undefined) continue;
    const list = out.get(owner);
    if (list === undefined) out.set(owner, [statement]);
    else list.push(statement);
  }
  return out;
}

/** What is on record of a position's payments and value: approved flows and statements, and every valuation version. */
export type OnRecord = Pick<LoadedPosition, 'flows' | 'statements' | 'valuations'>;

/**
 * Everything the figures of a set of positions are worked out from, batched: approved cash flows
 * (by date), approved statements (by date) and every valuation version (by period, version). A
 * position with none of them is there with empty lists.
 */
export async function loadPositionRecords(
  tx: Tx,
  ids: readonly string[],
): Promise<(id: string) => OnRecord> {
  const valuations = new Map<string, ValuationRow[]>();
  if (ids.length === 0) return () => ({ flows: [], statements: [], valuations: [] });
  const flows = await loadPositionFlows(tx, ids);
  const statements = await loadPositionStatements(tx, ids);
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
  for (const { investmentId, ...valuation } of valRows) {
    const list = valuations.get(investmentId);
    if (list === undefined) valuations.set(investmentId, [valuation]);
    else list.push(valuation);
  }
  return (id) => ({
    flows: flows.get(id) ?? [],
    statements: statements.get(id) ?? [],
    valuations: valuations.get(id) ?? [],
  });
}

/**
 * The head office as the contract carries it. The made-up book holds its coordinates; of any other
 * the city is looked up here and not when it is recorded, so a list that has more cities later
 * places the companies already on record (decision 0041, D22).
 */
export function headOffice(
  city: string | null,
  country: string | null,
  latitude: string | null,
  longitude: string | null,
): CompanyHq | null {
  if (city === null && country === null) return null;
  const at = (north: number, east: number): CompanyHq => ({
    city,
    country,
    latitude: north,
    longitude: east,
    unplaced: null,
  });
  const nowhere = (unplaced: CompanyHq['unplaced']): CompanyHq => ({
    city,
    country,
    latitude: null,
    longitude: null,
    unplaced,
  });
  if (latitude !== null && longitude !== null) return at(Number(latitude), Number(longitude));
  if (city === null) return nowhere('no_city');
  if (country === null) return nowhere('no_country');
  const place = placeOf(city, country);
  if (place.is === 'found') return at(place.latitude, place.longitude);
  return nowhere(place.is === 'several' ? 'several_cities' : 'city_not_listed');
}

/** A grid row without the return of its position, for a page that shows none. */
export type InvestmentFigures = Omit<InvestmentSummary, 'grossIrr' | 'irrFlag'>;

/** A visible position as of a date with what its figures are worked out from. */
export interface LoadedPosition<Summary = InvestmentSummary> {
  row: InvestmentBaseRow;
  summary: Summary;
  flows: FlowRow[];
  statements: StatementRow[];
  valuations: ValuationRow[];
  /** What puts these, which are in the position's own currency, into the one it was loaded for. */
  exchange: OpenExchange;
}

/** The same as it stands on record, before any figure is worked out. */
export type PositionOnRecord = Omit<LoadedPosition, 'summary'>;

/** A loaded position as the metrics read it: the one place its parts are handed on from. */
export const figuresInput = (p: PositionOnRecord): DatedPosition => ({
  flows: p.flows,
  statements: p.statements,
  valuations: p.valuations,
  entryDate: p.row.entryDate,
  entryDateBasis: p.row.entryDateBasis,
  exitDate: p.row.exitDate,
  exchange: p.exchange,
});

/**
 * The positions the value of a portfolio is in: those still held, and those sold for which
 * something is still owed (docs/08 section 2, "After a sale"), whether or not there is an exchange
 * rate to say it in this currency. Every cut of the NAV runs over these, so its parts add up to the
 * NAV of all positions.
 */
export const withValue = <
  P extends {
    row: { isActive: boolean };
    summary: Pick<InvestmentSummary, 'nav' | 'converted'>;
  },
>(
  positions: readonly P[],
): P[] =>
  positions.filter(
    ({ row, summary }) =>
      row.isActive || D(summary.nav ?? ZERO).gt(ZERO) || waitsForARate(summary, 'value'),
  );

/** Base columns (with the vehicle and sponsor ids pages link to) and the figures worked out. */
function gridRow<Figures extends PositionFigures>(row: InvestmentBaseRow, figures: Figures) {
  const {
    sponsorFundId: _f,
    companyId: _c,
    entryDateBasis: _b,
    currency: _cur,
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
    vintage: yearOf(figures.entryDate),
    ...figures,
  };
}

/**
 * The grid row: base columns plus the calculated position metrics as of a date, in the currency
 * the position was loaded for. The fund and company ids stay with the detail.
 */
export const summarizeInvestment = (p: PositionOnRecord, asOf: string): InvestmentSummary =>
  gridRow(p.row, positionMetrics(figuresInput(p), asOf));

/** What is on record of a set of positions, each with what puts it into the currency asked for. */
export async function loadPositions(
  tx: Tx,
  rows: readonly InvestmentBaseRow[],
  asked: CurrencyAsked,
): Promise<PositionOnRecord[]> {
  const recordOf = await loadPositionRecords(
    tx,
    rows.map((r) => r.id),
  );
  const exchangeFrom = await loadExchange(
    tx,
    asked,
    rows.map((r) => r.currency),
  );
  return rows.map((row) => ({
    row,
    ...recordOf(row.id),
    exchange: exchangeFrom(row.currency),
  }));
}

/**
 * The visible investments that exist as of a date with what is on record of each, loaded in a few
 * batched queries, each row's isActive saying whether it is held on that date. `asked` is the
 * currency of every figure worked out from them: the book's for what covers more than one vehicle,
 * a vehicle's for its own page (docs/08 rule 19.2).
 */
export async function loadInvestmentsOnRecord(
  tx: Tx,
  asOf: string,
  asked: CurrencyAsked,
  where?: SQL,
): Promise<PositionOnRecord[]> {
  const rows = await loadInvestmentRows(tx, { where: and(enteredBy(asOf), where) });
  return loadPositions(
    tx,
    rows.map((r) => asOfStatus(r, asOf)),
    asked,
  );
}

/** The same with the figures of each but its return: for an aggregate view that shows none. */
export async function loadInvestmentsWithFigures(
  tx: Tx,
  asOf: string,
  asked: CurrencyAsked,
  where?: SQL,
): Promise<LoadedPosition<InvestmentFigures>[]> {
  const positions = await loadInvestmentsOnRecord(tx, asOf, asked, where);
  return positions.map((p) => ({
    ...p,
    summary: gridRow(p.row, positionFigures(figuresInput(p), asOf)),
  }));
}

/** The same with everything a grid row shows. */
export async function loadInvestmentsWithMetrics(
  tx: Tx,
  asOf: string,
  asked: CurrencyAsked,
  where?: SQL,
): Promise<LoadedPosition[]> {
  const positions = await loadInvestmentsOnRecord(tx, asOf, asked, where);
  return positions.map((p) => ({ ...p, summary: summarizeInvestment(p, asOf) }));
}
