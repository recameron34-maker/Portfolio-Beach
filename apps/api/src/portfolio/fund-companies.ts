import { and, asc, eq, inArray, notInArray } from 'drizzle-orm';
import { D, ZERO, rvpi } from '@pb/calc';
import type { FundCompany, FundHoldings } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { companiesPastWalls } from '../book/record.js';
import { compareText } from '../common/order.js';
import { str } from './metrics.js';

/*
 * What sponsors' funds hold (docs/04 M6; decision 0041, D22): each company with what the whole
 * fund has in it at the latest date on record, up to the date of the page. A company the reader
 * may not know is held (docs/05 SEC-5.3) is not in the list, and not in its total.
 */

type Stated = Omit<FundCompany, 'id' | 'companyName' | 'sector'>;
const NOTHING_STATED: Stated = {
  asOf: null,
  currency: null,
  cost: null,
  value: null,
  multiple: null,
  ownership: null,
};

/** What is held over what it cost: the residual value to paid-in of docs/08 section 2, at the fund's level. */
const multipleOf = (cost: string | null, value: string | null): string | null =>
  cost === null || value === null ? null : str(rvpi(value, cost));

/**
 * The largest value first, a company without one after those with one, then by name. Values in two
 * currencies have no order between them: they are listed currency by currency.
 */
const byValue = (a: FundCompany, b: FundCompany): number => {
  if (a.value !== null && b.value !== null) {
    if (a.currency !== b.currency) return compareText(a.currency ?? '', b.currency ?? '');
    if (a.value !== b.value) return D(b.value).cmp(D(a.value));
  }
  if ((a.value === null) !== (b.value === null)) return a.value === null ? 1 : -1;
  return a.companyName < b.companyName ? -1 : 1;
};

export async function loadFundCompanies(
  tx: Tx,
  fundIds: readonly string[],
  asOf: string,
): Promise<ReadonlyMap<string, FundHoldings>> {
  if (fundIds.length === 0) return new Map();
  const h = schema.fundHolding;
  const c = schema.portfolioCompany;
  const x = schema.fundHoldingValue;
  const hidden = [...(await companiesPastWalls(tx))];
  const holdings = await tx
    .select({ id: h.id, fundId: h.sponsorFundId, companyId: c.id, name: c.name, sector: c.sector })
    .from(h)
    .innerJoin(c, eq(c.id, h.portfolioCompanyId))
    .where(
      and(
        inArray(h.sponsorFundId, [...fundIds]),
        hidden.length === 0 ? undefined : notInArray(c.id, hidden),
      ),
    );
  const listed = new Set(holdings.map(({ fundId, companyId }) => `${fundId}|${companyId}`));
  const stated = new Map<string, Stated>();
  const later = new Map<string, string>();
  // In the order of their dates, so the last one up to the page's date is the one that is kept.
  for (const row of await tx
    .select({
      fundId: x.sponsorFundId,
      companyId: x.portfolioCompanyId,
      asOf: x.asOf,
      currency: x.currency,
      cost: x.cost,
      value: x.value,
      ownership: x.ownership,
    })
    .from(x)
    .where(and(inArray(x.sponsorFundId, [...fundIds]), eq(x.status, 'record_status.approved')))
    .orderBy(asc(x.asOf))) {
    const { fundId, companyId, ownership, ...figures } = row;
    if (!listed.has(`${fundId}|${companyId}`)) continue;
    if (figures.asOf > asOf) later.set(fundId, figures.asOf);
    else
      stated.set(`${fundId}|${companyId}`, {
        ...figures,
        multiple: multipleOf(figures.cost, figures.value),
        ownership: ownership === null ? null : str(D(ownership)),
      });
  }
  return new Map(
    fundIds.map((fundId): [string, FundHoldings] => {
      const companies = holdings
        .filter((held) => held.fundId === fundId)
        .map(({ id, companyId, name, sector }) => ({
          id,
          companyName: name,
          sector,
          ...(stated.get(`${fundId}|${companyId}`) ?? NOTHING_STATED),
        }))
        .toSorted(byValue);
      const latest = companies.reduce<string | null>(
        (last, { asOf: at }) => (at !== null && (last === null || at > last) ? at : last),
        null,
      );
      return [
        fundId,
        {
          asOf: latest,
          laterAsOf: later.get(fundId) ?? null,
          companies,
          total: totalAt(companies, latest),
        },
      ];
    }),
  );
}

/** Only figures of one date and one currency add up, and only of a company that has both of them. */
function totalAt(companies: readonly FundCompany[], asOf: string | null): FundHoldings['total'] {
  let [cost, value, counted] = [ZERO, ZERO, 0];
  const currencies = new Set<string | null>();
  for (const company of companies) {
    if (company.asOf !== asOf || company.cost === null || company.value === null) continue;
    cost = cost.plus(company.cost);
    value = value.plus(company.value);
    counted += 1;
    currencies.add(company.currency);
  }
  if (counted === 0 || currencies.size > 1) return null;
  const [sumOfCost, sumOfValue] = [str(cost), str(value)];
  if (sumOfCost === null || sumOfValue === null) return null;
  return {
    companies: counted,
    cost: sumOfCost,
    value: sumOfValue,
    multiple: multipleOf(sumOfCost, sumOfValue),
  };
}
