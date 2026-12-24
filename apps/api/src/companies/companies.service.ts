import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { Principal } from '@pb/adapters';
import { CALC_VERSION } from '@pb/calc';
import type { Decimal } from '@pb/calc';
import type { CompanyDetail, CompanyList, CompanyPosition } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import {
  loadLabels,
  loadQuarterly,
  watchOn,
  watchThresholds,
} from '../analytics/analytics.service.js';
import type { Definitions } from '../analytics/analytics.service.js';
import { bookSettingsOf } from '../book/settings.js';
import type { BookDefinitions } from '../book/settings.js';
import { configInteger } from '../common/definitions.js';
import { grouped } from '../common/grouped.js';
import { compareDecimalDesc, compareText, sumCalculable } from '../common/order.js';
import { ProblemError } from '../common/problem.js';
import { DEFINITIONS } from '../common/tokens.js';
import { DbService } from '../db/db.service.js';
import { dealsAbout } from '../pipeline/about.js';
import { FUND_COMMITMENT_DEAL_TYPE } from '../portfolio/commitment-position.js';
import {
  figuresInput,
  headOffice,
  loadInvestmentsWithFigures,
  summarizeInvestment,
  withValue,
} from '../portfolio/loaders.js';
import { lockedNavSeries, pooledPositionMetrics, str } from '../portfolio/metrics.js';
import { readsRecord } from '../work/records.js';
import {
  byValueHeld,
  companyAcross,
  costOf,
  countedPart,
  directOf,
  loadCompanies,
  loadHeldByFunds,
  quartersTogether,
} from './across.js';
import type { Across, Held, HeldByFund } from './across.js';

interface Loaded extends Across {
  /** Positions held that have no value, and are in no NAV here. */
  withoutValue: number;
  /** What our positions in funds are of that NAV. */
  inFunds: CompanyList['totals']['inFunds'];
  /** The positions in each company, by the company; those of a fund commitment are the fund's. */
  held: ReadonlyMap<string, Held[]>;
  heldByFunds: ReadonlyMap<string, HeldByFund[]>;
}

@Injectable()
export class CompaniesService {
  constructor(
    private readonly db: DbService,
    @Inject(DEFINITIONS) private readonly definitions: Definitions & BookDefinitions,
  ) {}

  /** Everything held on the date as the caller may read it, by the company it is in. */
  private async load(tx: Tx, asOf: string): Promise<Loaded> {
    const thresholds = watchThresholds(this.definitions);
    const positions = await loadInvestmentsWithFigures(tx, asOf);
    const isInFund = ({ row }: { row: { dealType: string } }): boolean =>
      row.dealType === FUND_COMMITMENT_DEAL_TYPE;
    const inCompanies = positions.filter((position) => !isInFund(position));
    const valued = withValue(positions);
    const navOf = (of: typeof valued): Decimal | null =>
      sumCalculable(of, ({ summary }) => summary.nav);
    const quarterly = await loadQuarterly(
      tx,
      inCompanies.map(({ row }) => row),
    );
    const watch = watchOn(asOf, thresholds, await loadLabels(tx));
    const held = inCompanies.map((position): Held => {
      const own = quarterly.get(position.row.id)!;
      return {
        position,
        cost: costOf(position, asOf),
        quarterly: own,
        // The watchlist is of the positions held: one that was sold is watched no longer.
        flags: position.row.isActive ? watch(position, own).flags : [],
      };
    });
    return {
      asOf,
      currency: bookSettingsOf(this.definitions).currency,
      toleranceDays: thresholds.priorYearToleranceDays,
      nav: navOf(valued),
      withoutValue: positions.filter(({ row, summary }) => row.isActive && summary.nav === null)
        .length,
      inFunds: {
        positions: positions.filter((one) => isInFund(one) && one.row.isActive).length,
        value: str(navOf(valued.filter(isInFund))),
      },
      held: grouped(
        held,
        ({ position }) => position.row.companyId,
        (one) => one,
      ),
      heldByFunds: grouped(
        await loadHeldByFunds(tx, asOf),
        ({ companyId }) => companyId,
        (one) => one,
      ),
    };
  }

  /**
   * Every company somebody holds or our vehicles have held, one row each. What is held directly
   * and our positions in funds add up to the NAV of Home; what we have through funds is an
   * estimate and is in no NAV (docs/08 rule 27.3).
   */
  async list(principal: Principal, requestId: string, asOf: string): Promise<CompanyList> {
    return this.db.run(principal, requestId, async (tx) => {
      const loaded = await this.load(tx, asOf);
      const { held, heldByFunds, currency, nav, withoutValue, inFunds } = loaded;
      const ids = [...new Set([...held.keys(), ...heldByFunds.keys()])];
      const companies = await loadCompanies(tx, ids);
      const items = ids.map((id) =>
        companyAcross(
          companies.get(id)!,
          held.get(id) ?? [],
          (heldByFunds.get(id) ?? []).map(({ fund }) => fund),
          loaded,
        ),
      );
      const direct = items.filter((item) => item.direct.held > 0 || item.direct.value !== null);
      const through = items.filter((item) => item.through.funds.length > 0);
      const ours = [...heldByFunds.values()]
        .flat()
        .filter(({ fund }) => fund.ours.committed.length > 0);
      return {
        asOf,
        currency,
        items: items.toSorted(byValueHeld),
        totals: {
          nav: str(nav),
          withoutValue,
          inFunds,
          direct: { companies: direct.length, ...directOf([...held.values()].flat(), nav) },
          through: {
            companies: through.length,
            funds: new Set(ours.map(({ fund }) => fund.id)).size,
            holdings: ours.length,
            estimated: ours.filter(({ fund }) => countedPart(fund, currency) !== null).length,
            value: str(sumCalculable(ours, ({ fund }) => countedPart(fund, currency))),
          },
        },
        calcVersion: CALC_VERSION,
      };
    });
  }

  /**
   * One company with everything the caller may read of it, held or not: a task or a deal may be
   * about one nobody holds yet. 404 for one that is not on record, and for one of which all that
   * is known is past a wall: the answer never says which.
   */
  async detail(
    principal: Principal,
    requestId: string,
    id: string,
    asOf: string,
  ): Promise<CompanyDetail> {
    const quarters = configInteger(
      this.definitions.analytics?.navSeriesQuarters,
      'analytics.navSeriesQuarters',
    );
    return this.db.run(principal, requestId, async (tx, audit) => {
      const loaded = await this.load(tx, asOf);
      const own = loaded.held.get(id) ?? [];
      const funds = (loaded.heldByFunds.get(id) ?? []).map(({ fund }) => fund);
      const c = schema.portfolioCompany;
      const found =
        own.length > 0 ||
        funds.length > 0 ||
        (await readsRecord(tx, { entity: 'core.portfolio_company', id }))
          ? (await tx.select().from(c).where(eq(c.id, id)).limit(1))[0]
          : undefined;
      if (found === undefined) throw new ProblemError(404, 'not-found', 'Company not found');
      await audit({ action: 'company.read', entity: 'core.portfolio_company', entityId: id });
      const { name, sector, geography, description } = found;
      const figures = own.map(({ position }) => figuresInput(position));
      const { toleranceDays, currency } = loaded;
      return {
        ...companyAcross({ id, name, sector, geography }, own, funds, loaded),
        asOf,
        currency,
        description,
        hq: headOffice(found.hqCity, found.hqCountry, found.hqLatitude, found.hqLongitude),
        metrics: pooledPositionMetrics(figures, asOf),
        positions: own
          .map(({ position: { row, ...record }, cost, flags }): CompanyPosition => ({
            ...summarizeInvestment(row, record, asOf),
            cost,
            flags,
          }))
          .toSorted(
            (a, b) =>
              Number(b.isActive) - Number(a.isActive) ||
              compareText(a.investmentNumber, b.investmentNumber),
          ),
        funds: funds.toSorted(
          (a, b) =>
            compareDecimalDesc(countedPart(a, currency), countedPart(b, currency)) ||
            compareDecimalDesc(a.value, b.value) ||
            compareText(a.name, b.name),
        ),
        deals: await dealsAbout(tx, id),
        quarters: quartersTogether(own, asOf, toleranceDays),
        values: lockedNavSeries(figures, asOf, { quarters, toleranceDays }),
        calcVersion: CALC_VERSION,
      };
    });
  }
}
