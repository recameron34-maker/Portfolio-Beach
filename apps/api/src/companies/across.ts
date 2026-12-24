import { and, eq, gt, inArray, isNull, lte, or } from 'drizzle-orm';
import { partThroughFund } from '@pb/calc';
import type { Decimal } from '@pb/calc';
import type { CompanyFigures, CompanyFund, CompanyQuarter, CompanyRow } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { navShareOf, withFigures } from '../analytics/analytics.service.js';
import type { QuarterlyInputs, Watched } from '../analytics/analytics.service.js';
import { grouped } from '../common/grouped.js';
import { compareDecimalDesc, compareText, sumCalculable } from '../common/order.js';
import { loadFundCompanies } from '../portfolio/fund-companies.js';
import { withValue } from '../portfolio/loaders.js';
import type { InvestmentFigures, LoadedPosition } from '../portfolio/loaders.js';
import { operatingView, str } from '../portfolio/metrics.js';
import { stillAtCostOn } from '../portfolio/parts-sold.js';

/*
 * A company across the vehicles and the funds that hold it (docs/08 rule 27.3, decision 0041 D27).
 * Everything is read as the caller may read it: a position or a fund past a wall is in no row, no
 * sum and no count, and a company held only past one is not named (fund-companies.ts).
 */

/** A position in a company with its figures, what is still at cost and what the watchlist says of it. */
export interface Held {
  position: LoadedPosition<InvestmentFigures>;
  cost: string | null;
  quarterly: QuarterlyInputs;
  flags: Watched['flags'];
}

export const costOf = (
  { row, flows, statements, valuations }: LoadedPosition<InvestmentFigures>,
  asOf: string,
): string | null =>
  stillAtCostOn({ flows, statements, valuations, exitDate: row.exitDate }, asOf).amount;

/* ---- the funds ---- */

export interface FundThatHolds {
  id: string;
  name: string;
  sponsor: { id: string; name: string };
  finalSize: string | null;
  currency: string;
}

/** Every fund the caller may read. */
async function loadFunds(tx: Tx): Promise<FundThatHolds[]> {
  const f = schema.sponsorFund;
  const s = schema.sponsor;
  return tx
    .select({
      id: f.id,
      name: f.name,
      sponsor: { id: s.id, name: s.name },
      finalSize: f.sizeFinal,
      currency: f.currency,
    })
    .from(f)
    .innerJoin(s, eq(s.id, f.sponsorId));
}

interface Committed {
  amount: string;
  currency: string;
}

/**
 * What our vehicles have committed to each fund and still hold: a client's own account is not a
 * vehicle's, and a commitment whose position was sold is held no longer.
 */
async function loadOurCommitments(tx: Tx, asOf: string): Promise<ReadonlyMap<string, Committed[]>> {
  const c = schema.commitment;
  const i = schema.investment;
  const rows = await tx
    .select({ fundId: c.sponsorFundId, amount: c.amount, currency: c.currency })
    .from(c)
    .leftJoin(i, eq(i.id, c.positionId))
    .where(
      and(
        isNull(c.clientId),
        lte(c.commitmentDate, asOf),
        or(isNull(i.exitDate), gt(i.exitDate, asOf)),
      ),
    );
  return grouped(
    rows,
    ({ fundId }) => fundId,
    ({ amount, currency }) => ({ amount, currency }),
  );
}

/** One sum for each currency, in the order of their codes. */
function sums(committed: readonly Committed[]): Committed[] {
  const each = [...new Set(committed.map(({ currency }) => currency))].toSorted(compareText);
  return each.map((currency) => ({
    currency,
    amount: str(
      sumCalculable(committed, (one) => (one.currency === currency ? one.amount : null)),
    )!,
  }));
}

/** A company a fund holds, with what our part of it is. */
export interface HeldByFund {
  companyId: string;
  fund: CompanyFund;
}

/** What each fund the caller may read holds, with what our part of it is. */
export async function loadHeldByFunds(tx: Tx, asOf: string): Promise<HeldByFund[]> {
  const funds = await loadFunds(tx);
  const ours = await loadOurCommitments(tx, asOf);
  const heldBy = await loadFundCompanies(
    tx,
    funds.map(({ id }) => id),
    asOf,
  );
  return funds.flatMap(({ finalSize, currency, ...fund }) => {
    const { asOf: statedOn, companies } = heldBy.get(fund.id)!;
    const commitments = ours.get(fund.id) ?? [];
    return companies.map((held): HeldByFund => {
      const { companyId, value, cost, ownership } = held;
      const part = partThroughFund({
        commitments,
        finalSize,
        currency,
        stated: held.asOf === null ? null : { asOf: held.asOf, value, cost },
        fundStatedOn: statedOn,
      });
      return {
        companyId: companyId!,
        fund: {
          ...fund,
          asOf: held.asOf,
          currency: held.currency,
          cost,
          value,
          ownership,
          statedOn,
          finalSize: finalSize === null ? null : { amount: finalSize, currency },
          ours: { committed: sums(commitments), ...part },
        },
      };
    });
  });
}

/* ---- the row of a company ---- */

type Company = Pick<CompanyRow, 'id' | 'name' | 'sector' | 'geography'>;

/** Companies by their ids. */
export async function loadCompanies(
  tx: Tx,
  ids: readonly string[],
): Promise<ReadonlyMap<string, Company>> {
  if (ids.length === 0) return new Map();
  const c = schema.portfolioCompany;
  const rows = await tx
    .select({ id: c.id, name: c.name, sector: c.sector, geography: c.geography })
    .from(c)
    .where(inArray(c.id, [...ids]));
  return new Map(rows.map((row) => [row.id, row]));
}

const navOf = ({ position }: Held): string | null => position.summary.nav;

/** Held first, then the larger value, then by number: whose word counts first about the company. */
const leading = (a: Held, b: Held): number =>
  Number(b.position.row.isActive) - Number(a.position.row.isActive) ||
  compareDecimalDesc(navOf(a), navOf(b)) ||
  compareText(a.position.row.investmentNumber, b.position.row.investmentNumber);

type Quarter = QuarterlyInputs['operating'][number];

/** The approved quarters of a position that give a figure, up to a date. */
const quartersOf = ({ quarterly }: Held, asOf: string): Quarter[] =>
  withFigures(quarterly.operating).filter(
    ({ status, periodEnd }) => status === 'record_status.approved' && periodEnd <= asOf,
  );

/**
 * The newest quarter of the company's own figures: of one quarter that several positions give, the
 * first of them counts, whole, so its ratios are never those of two sources.
 */
function newestFigures(
  held: readonly Held[],
  asOf: string,
  toleranceDays: number,
): CompanyFigures | null {
  const quarters = new Map<string, Quarter>();
  for (const one of held.toSorted(leading))
    for (const quarter of quartersOf(one, asOf)) {
      const key = `${quarter.periodEnd} ${String(quarter.isEntrySnapshot)}`;
      if (!quarters.has(key)) quarters.set(key, quarter);
    }
  return operatingView([...quarters.values()], asOf, toleranceDays);
}

/** Two quarters that say the same, whichever position each was given for. */
const saysOf = ({ revenueLtm, ebitdaLtm, ev, netDebt }: Quarter): string =>
  JSON.stringify([revenueLtm, ebitdaLtm, ev, netDebt]);

/**
 * The company's quarters, the newest first, each with its growth by the figures of the same
 * position. Where positions give one quarter differently each has its row.
 */
export function quartersTogether(
  held: readonly Held[],
  asOf: string,
  toleranceDays: number,
): CompanyQuarter[] {
  const seen = new Set<string>();
  return held
    .toSorted(leading)
    .flatMap((one) => {
      const { id, investmentNumber } = one.position.row;
      const own = quartersOf(one, asOf);
      return own.flatMap((quarter): CompanyQuarter[] => {
        const key = `${quarter.periodEnd} ${saysOf(quarter)}`;
        if (quarter.isEntrySnapshot || seen.has(key)) return [];
        const view = operatingView(own, quarter.periodEnd, toleranceDays);
        if (view === null) return [];
        seen.add(key);
        const { priorYear: _p, ...figures } = view;
        return [{ ...figures, investment: { id, investmentNumber } }];
      });
    })
    .toSorted((a, b) => compareText(b.periodEnd, a.periodEnd));
}

const byName = (a: { name: string }, b: { name: string }): number => compareText(a.name, b.name);

/** Each once, by name. */
const distinct = (all: Iterable<{ id: string; name: string }>): { id: string; name: string }[] =>
  [...new Map([...all].map(({ id, name }) => [id, { id, name }])).values()].toSorted(byName);

/** The vehicles with a position in it: one that sold a position and holds another still holds it. */
function vehiclesOf(held: readonly Held[]): CompanyRow['direct']['vehicles'] {
  const holding = new Set(
    held
      .filter(({ position }) => position.row.isActive)
      .map(({ position }) => position.row.vehicleId),
  );
  return distinct(
    held.map(({ position: { row } }) => ({ id: row.vehicleId, name: row.vehicleName })),
  ).map((vehicle) => ({ ...vehicle, holds: holding.has(vehicle.id) }));
}

/** What a list of companies is made of. */
export interface Across {
  asOf: string;
  /** The currency the sums are in. */
  currency: string;
  toleranceDays: number;
  /** The value of everything held that has one, which each share is of. */
  nav: Decimal | null;
}

/** Our part through a fund as the sums take it: one in another currency is in none of them. */
export const countedPart = (fund: CompanyFund, currency: string): string | null =>
  fund.currency === currency ? fund.ours.value : null;

const isIn = ({ ours: { committed } }: CompanyFund): boolean => committed.length > 0;

/** What the positions in it are worth and cost, over those that say so. */
export function directOf(
  held: readonly Held[],
  nav: Decimal | null,
): Omit<CompanyRow['direct'], 'held' | 'sold' | 'vehicles'> {
  const active = held.filter(({ position }) => position.row.isActive);
  const counted = withValue(held.map(({ position }) => position));
  const value = sumCalculable(counted, ({ summary }) => summary.nav);
  return {
    value: str(value),
    withoutValue: active.filter((one) => navOf(one) === null).length,
    cost: str(sumCalculable(active, ({ cost }) => cost)),
    withoutCost: active.filter(({ cost }) => cost === null).length,
    share: navShareOf(value, nav),
  };
}

/** The row of a company, from the positions in it and the funds that hold it. */
export function companyAcross(
  company: Company,
  held: readonly Held[],
  funds: readonly CompanyFund[],
  { asOf, currency, toleranceDays, nav }: Across,
): CompanyRow {
  const active = held.filter(({ position }) => position.row.isActive);
  const flags = active.flatMap((one) => one.flags);
  const our = funds.filter(isIn);
  return {
    ...company,
    sponsors: distinct([
      ...held.map(({ position: { row } }) => ({ id: row.sponsorId, name: row.sponsorName })),
      ...funds.map(({ sponsor }) => sponsor),
    ]),
    direct: {
      held: active.length,
      sold: held.length - active.length,
      vehicles: vehiclesOf(held),
      ...directOf(held, nav),
    },
    through: {
      funds: distinct(our),
      estimated: our.filter((fund) => countedPart(fund, currency) !== null).length,
      value: str(sumCalculable(our, (fund) => countedPart(fund, currency))),
      otherFunds: distinct(funds.filter((fund) => !isIn(fund))),
    },
    figures: newestFigures(held, asOf, toleranceDays),
    flags: {
      bad: flags.filter(({ severity }) => severity === 'bad').length,
      watch: flags.filter(({ severity }) => severity === 'watch').length,
    },
  };
}

/** The largest value held first, then the largest part through funds, then by name. */
export const byValueHeld = (a: CompanyRow, b: CompanyRow): number =>
  compareDecimalDesc(a.direct.value, b.direct.value) ||
  compareDecimalDesc(a.through.value, b.through.value) ||
  byName(a, b);
