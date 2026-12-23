import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, gt } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Principal } from '@pb/adapters';
import type { InvestmentDetail, InvestmentPage, sponsorListQuery } from '@pb/contracts';
import { loadPositionSecurities, schema } from '@pb/db';
import { EQUITY_DEAL_TYPES, FUND_COMMITMENT_DEAL_TYPE } from '@pb/workflows';
import type { z } from 'zod';
import { decodeCursor, encodeCursor } from '../common/cursor.js';
import { configInteger } from '../common/definitions.js';
import { found } from '../common/names.js';
import { DEFINITIONS } from '../common/tokens.js';
import { ProblemError } from '../common/problem.js';
import { DbService } from '../db/db.service.js';
import { loadDealOf } from '../pipeline/deal-positions.js';
import { classesHeld, readsClasses } from '../securities/records.js';
import {
  asOfStatus,
  enteredBy,
  figuresInput,
  heldOn,
  loadInvestmentRows,
  loadPositionRecords,
  realizedBy,
  summarizeInvestment,
} from './loaders.js';
import { besideStatements } from './as-stated.js';
import { creditView, operatingView } from './metrics.js';
import { loadSaleMoney, partsIn, partsSoldBy, stillAtCostOn } from './parts-sold.js';
import {
  sponsorActiveInvestments,
  sponsorFundCount,
  vehicleActiveInvestments,
  vehicleLpCommitmentTotal,
} from '../common/subqueries.js';

export interface ListOptions {
  limit: number;
  cursor?: string | undefined;
  q?: string | undefined;
  vehicleId?: string | undefined;
  dealType?: string | undefined;
  active?: 'true' | 'false' | undefined;
  asOf: string;
}

/** Calculation settings from config/definitions.json (docs/03 section 4); only the keys this service reads. */
interface Definitions {
  priorYearPeriodEndToleranceDays?: number;
  [key: string]: unknown;
}

/** The grid's cursor is the last row's investment number, its sort key. */
const INVESTMENT_CURSOR = /^([A-Z0-9-]{1,32})$/;
/** The sponsor list's cursor is the last row's name, its sort key; any name, compared as a parameter. */
const SPONSOR_CURSOR = /^(.*)$/s;

@Injectable()
export class PortfolioService {
  constructor(
    private readonly db: DbService,
    @Inject(DEFINITIONS) private readonly definitions: Definitions,
  ) {}

  async list(principal: Principal, requestId: string, opts: ListOptions): Promise<InvestmentPage> {
    return this.db.run(principal, requestId, async (tx) => {
      const conditions: (SQL | undefined)[] = [enteredBy(opts.asOf)];
      if (opts.cursor !== undefined) {
        const [after = ''] = decodeCursor(opts.cursor, INVESTMENT_CURSOR);
        conditions.push(gt(schema.investment.investmentNumber, after));
      }
      if (opts.q !== undefined) conditions.push(found('investment', opts.q));
      if (opts.vehicleId !== undefined)
        conditions.push(eq(schema.investment.vehicleId, opts.vehicleId));
      if (opts.dealType !== undefined)
        conditions.push(eq(schema.investment.dealType, opts.dealType));
      if (opts.active !== undefined)
        conditions.push(opts.active === 'true' ? heldOn(opts.asOf) : realizedBy(opts.asOf));
      const rows = await loadInvestmentRows(tx, {
        where: and(...conditions),
        limit: opts.limit + 1,
      });
      const page = rows.slice(0, opts.limit);
      const recordOf = await loadPositionRecords(
        tx,
        page.map((r) => r.id),
      );
      const items = page.map((r) =>
        summarizeInvestment(asOfStatus(r, opts.asOf), recordOf(r.id), opts.asOf),
      );
      const last = page[page.length - 1];
      return {
        items,
        nextCursor:
          rows.length > opts.limit && last !== undefined
            ? encodeCursor([last.investmentNumber])
            : null,
        asOf: opts.asOf,
      };
    });
  }

  /**
   * 404 for anything the caller cannot see (docs/17 section 3); a successful open is an audited
   * sensitive read (SEC-11.1). The prior-year tolerance comes from config; without it the read is
   * a 500 'configuration' problem before the database is touched, never a default in code.
   */
  async detail(
    principal: Principal,
    requestId: string,
    id: string,
    asOf: string,
  ): Promise<InvestmentDetail> {
    const tolerance = configInteger(
      this.definitions.priorYearPeriodEndToleranceDays,
      'priorYearPeriodEndToleranceDays',
    );
    return this.db.run(principal, requestId, async (tx, audit) => {
      // Not found before its entry date as well: as of then, the position did not exist.
      const rows = await loadInvestmentRows(tx, {
        where: and(eq(schema.investment.id, id), enteredBy(asOf)),
        limit: 1,
      });
      const found = rows[0];
      if (found === undefined) throw new ProblemError(404, 'not-found', 'Investment not found');
      const row = asOfStatus(found, asOf);
      const description = (
        await tx
          .select({ description: schema.portfolioCompany.description })
          .from(schema.portfolioCompany)
          .where(eq(schema.portfolioCompany.id, row.companyId))
          .limit(1)
      )[0];
      const record = (await loadPositionRecords(tx, [row.id]))(row.id);
      const summary = summarizeInvestment(row, record, asOf);

      const operatingRows = await tx
        .select({
          periodEnd: schema.quarterlyPerformance.periodEnd,
          status: schema.quarterlyPerformance.status,
          isEntrySnapshot: schema.quarterlyPerformance.isEntrySnapshot,
          revenueLtm: schema.quarterlyPerformance.revenueLtm,
          ebitdaLtm: schema.quarterlyPerformance.ebitdaLtm,
          ev: schema.quarterlyPerformance.ev,
          netDebt: schema.quarterlyPerformance.netDebt,
        })
        .from(schema.quarterlyPerformance)
        .where(eq(schema.quarterlyPerformance.investmentId, row.id));
      const operating = operatingView(operatingRows, asOf, tolerance);

      let credit: InvestmentDetail['credit'] = null;
      const terms = (
        await tx
          .select()
          .from(schema.creditTerms)
          .where(eq(schema.creditTerms.investmentId, row.id))
          .limit(1)
      )[0];
      if (terms !== undefined) {
        const creditRows = await tx
          .select({
            periodEnd: schema.creditPerformance.periodEnd,
            status: schema.creditPerformance.status,
            isEntrySnapshot: schema.creditPerformance.isEntrySnapshot,
            parValue: schema.creditPerformance.parValue,
            fairValue: schema.creditPerformance.fairValue,
            ebitdaLtm: schema.creditPerformance.ebitdaLtm,
            cashInterestExpenseLtm: schema.creditPerformance.cashInterestExpenseLtm,
            netDebtThroughTranche: schema.creditPerformance.netDebtThroughTranche,
            ev: schema.creditPerformance.ev,
            covenantStatus: schema.creditPerformance.covenantStatus,
            paymentStatus: schema.creditPerformance.paymentStatus,
          })
          .from(schema.creditPerformance)
          .where(eq(schema.creditPerformance.investmentId, row.id));
        credit = {
          facilityType: terms.facilityType,
          baseRate: terms.baseRate,
          spread: terms.spread,
          cashCoupon: terms.cashCoupon,
          pikCoupon: terms.pikCoupon,
          maturityDate: terms.maturityDate,
          latest: creditView(creditRows, terms.cashCoupon, asOf),
        };
      }
      // The close date comes from the closing record alone (docs/04 M8): no other table carries one.
      // The closing's id and the pipeline record's id let the deal workspace open both (M5, M8);
      // under the caller's row-level security a walled record reads as absent, so each is null.
      const { opportunityId, closing } = await loadDealOf(tx, row.id);
      // What a fund position's account was committed for; none for a position in a deal.
      const commitment =
        row.commitmentId === null
          ? undefined
          : (
              await tx
                .select({ amount: schema.commitment.amount })
                .from(schema.commitment)
                .where(eq(schema.commitment.id, row.commitmentId))
                .limit(1)
            )[0];
      // A commitment to a fund has no cost beside what was paid in, and no part of it is sold here.
      const isDeal = row.dealType !== FUND_COMMITMENT_DEAL_TYPE;
      const held = { ...record, exitDate: row.exitDate };
      const hasParts = partsIn(record.statements).length > 0;
      const moneyOf = await loadSaleMoney(tx, hasParts ? [row.id] : []);
      const heldAs =
        readsClasses(principal) && EQUITY_DEAL_TYPES.includes(row.dealType)
          ? classesHeld(await loadPositionSecurities(tx, row.id), asOf)
          : null;
      await audit({ action: 'investment.read', entity: 'core.investment', entityId: row.id });
      const latestPeriodEnd = credit?.latest?.periodEnd ?? operating?.periodEnd ?? null;
      return {
        // The summary row carries the vehicle and sponsor ids; the detail adds the rest.
        ...summary,
        companyId: row.companyId,
        sponsorFundId: row.sponsorFundId,
        closeDate: closing?.closeDate ?? null,
        opportunityId,
        closingId: closing?.id ?? null,
        companyDescription: description?.description ?? null,
        latestPeriodEnd,
        cashFlows: record.flows.map((f) => ({
          date: f.flowDate,
          flowType: f.flowType,
          amount: f.amount,
        })),
        valuations: record.valuations.map((v) => ({
          periodEnd: v.periodEnd,
          version: v.version,
          state: v.state,
          fairValue: v.fairValue,
          method: v.method,
        })),
        credit,
        operating,
        statements: besideStatements(
          { ...figuresInput({ row, ...record }), statements: record.statements },
          commitment?.amount ?? null,
          asOf,
        ),
        heldAs,
        stillAtCost: isDeal ? stillAtCostOn(held, asOf) : null,
        partsSold: partsSoldBy(held.statements, moneyOf(row.id), asOf).map(({ shown }) => shown),
      };
    });
  }

  async sponsors(
    principal: Principal,
    requestId: string,
    { limit, cursor, q }: z.infer<typeof sponsorListQuery>,
  ): Promise<{
    items: {
      id: string;
      name: string;
      tier: string;
      hqGeography: string | null;
      fundCount: number;
      activeInvestments: number;
    }[];
    nextCursor: string | null;
  }> {
    return this.db.run(principal, requestId, async (tx) => {
      const after = cursor === undefined ? null : (decodeCursor(cursor, SPONSOR_CURSOR)[0] ?? '');
      const rows = await tx
        .select({
          id: schema.sponsor.id,
          name: schema.sponsor.name,
          tier: schema.sponsor.tier,
          hqGeography: schema.sponsor.hqGeography,
          fundCount: sponsorFundCount,
          activeInvestments: sponsorActiveInvestments,
        })
        .from(schema.sponsor)
        .where(
          and(
            q === undefined ? undefined : found('sponsor', q),
            after === null ? undefined : gt(schema.sponsor.name, after),
          ),
        )
        .orderBy(asc(schema.sponsor.name))
        .limit(limit + 1);
      const page = rows.slice(0, limit);
      const last = page[page.length - 1];
      return {
        items: page,
        nextCursor: rows.length > limit && last !== undefined ? encodeCursor([last.name]) : null,
      };
    });
  }

  async vehicles(
    principal: Principal,
    requestId: string,
    q?: string,
  ): Promise<{
    items: {
      id: string;
      name: string;
      vehicleType: string;
      vintage: number | null;
      activeInvestments: number;
      lpCommitmentsTotal: string | null;
    }[];
  }> {
    return this.db.run(principal, requestId, async (tx) => {
      const rows = await tx
        .select({
          id: schema.vehicle.id,
          name: schema.vehicle.name,
          vehicleType: schema.vehicle.vehicleType,
          vintage: schema.vehicle.vintage,
          activeInvestments: vehicleActiveInvestments,
          lpCommitmentsTotal: vehicleLpCommitmentTotal,
        })
        .from(schema.vehicle)
        .where(q === undefined ? undefined : found('vehicle', q))
        .orderBy(desc(schema.vehicle.vintage), asc(schema.vehicle.name));
      return { items: rows };
    });
  }
}
