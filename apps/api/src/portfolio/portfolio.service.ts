import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, gt } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Principal } from '@pb/adapters';
import type { InvestmentDetail, InvestmentPage, sponsorListQuery } from '@pb/contracts';
import { loadPositionSecurities, schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { EQUITY_DEAL_TYPES } from '@pb/workflows';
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
  loadPositions,
  realizedBy,
  summarizeInvestment,
} from './loaders.js';
import type { PositionOnRecord } from './loaders.js';
import { besideStatements } from './as-stated.js';
import { loadCommitmentRows } from './commitments.js';
import { creditView, onDateAsAsked, operatingView, positionMetrics } from './metrics.js';
import type { OperatingPeriod } from './metrics.js';
import { IN_ITS_OWN, inBookCurrency, loadExchange, ratesSaid } from './money.js';
import type { CurrencyAsked, CurrencyDefinitions } from './money.js';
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
interface Definitions extends CurrencyDefinitions {
  priorYearPeriodEndToleranceDays?: number;
  [key: string]: unknown;
}

/**
 * What a position that is kept in another currency comes to in the book's, where it stands in
 * every list and total (docs/08 rule 19.2): beside its own figures on its page.
 */
async function figuresInBookCurrency(
  tx: Tx,
  position: PositionOnRecord,
  currency: string,
  asked: CurrencyAsked,
  asOf: string,
): Promise<Pick<InvestmentDetail, 'currency' | 'inBookCurrency'>> {
  const { currency: from } = position.row;
  if (from === currency) return {};
  const exchange = (await loadExchange(tx, asked, [from]))(from);
  const there = { ...figuresInput(position), exchange };
  const { invested, distributions, nav, grossMoic, grossIrr, irrFlag, converted } = positionMetrics(
    there,
    asOf,
  );
  return {
    currency: from,
    inBookCurrency: {
      currency,
      invested,
      distributions,
      nav,
      grossMoic,
      grossIrr,
      irrFlag,
      converted: converted ?? { from },
      valueAt: ratesSaid(onDateAsAsked(there, asOf).conversion?.valueAt ?? []),
    },
  };
}

/** A quarter as an answer carries it: its currency only where that is not the book's. */
const quarterSaid = <Period extends OperatingPeriod>(
  { currency, ...period }: Period,
  book: string,
): Omit<Period, 'currency'> & { currency?: string } =>
  currency === book ? period : { ...period, currency };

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

  /** The positions of a page of the grid, in the book's currency (docs/08 rule 19.2). */
  async list(principal: Principal, requestId: string, opts: ListOptions): Promise<InvestmentPage> {
    const asked = inBookCurrency(this.definitions);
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
      const positions = await loadPositions(
        tx,
        page.map((r) => asOfStatus(r, opts.asOf)),
        asked,
      );
      const items = positions.map((p) => summarizeInvestment(p, opts.asOf));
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
   * a 500 'configuration' problem before the database is touched, never a default in code. Every
   * figure is in the position's own currency, with the book's beside it where that is another
   * (docs/08 rule 19.2).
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
    const asked = inBookCurrency(this.definitions);
    const book = asked.currency;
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
      const position = (await loadPositions(tx, [row], IN_ITS_OWN))[0]!;
      const summary = summarizeInvestment(position, asOf);
      const beside = await figuresInBookCurrency(tx, position, book, asked, asOf);

      const operatingRows = await tx
        .select({
          periodEnd: schema.quarterlyPerformance.periodEnd,
          status: schema.quarterlyPerformance.status,
          isEntrySnapshot: schema.quarterlyPerformance.isEntrySnapshot,
          revenueLtm: schema.quarterlyPerformance.revenueLtm,
          ebitdaLtm: schema.quarterlyPerformance.ebitdaLtm,
          ev: schema.quarterlyPerformance.ev,
          netDebt: schema.quarterlyPerformance.netDebt,
          currency: schema.quarterlyPerformance.currency,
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
      const inItsOwn =
        beside.currency === undefined || row.commitmentId === null
          ? undefined
          : (
              await loadCommitmentRows(
                tx,
                asOf,
                IN_ITS_OWN,
                eq(schema.commitment.id, row.commitmentId),
              )
            )[0];
      const heldAs =
        readsClasses(principal) && EQUITY_DEAL_TYPES.includes(row.dealType)
          ? classesHeld(await loadPositionSecurities(tx, row.id), asOf)
          : null;
      await audit({ action: 'investment.read', entity: 'core.investment', entityId: row.id });
      const latestPeriodEnd = credit?.latest?.periodEnd ?? operating?.periodEnd ?? null;
      return {
        // The summary row carries the vehicle and sponsor ids; the detail adds the rest.
        ...summary,
        ...beside,
        ...(inItsOwn === undefined ? {} : { commitment: inItsOwn }),
        companyId: row.companyId,
        sponsorFundId: row.sponsorFundId,
        closeDate: closing?.closeDate ?? null,
        opportunityId,
        closingId: closing?.id ?? null,
        companyDescription: description?.description ?? null,
        latestPeriodEnd,
        cashFlows: position.flows.map((f) => ({
          date: f.flowDate,
          flowType: f.flowType,
          amount: f.amount,
        })),
        valuations: position.valuations.map((v) => ({
          periodEnd: v.periodEnd,
          version: v.version,
          state: v.state,
          fairValue: v.fairValue,
          method: v.method,
        })),
        credit,
        operating:
          operating === null
            ? null
            : {
                ...quarterSaid(operating, book),
                priorYear:
                  operating.priorYear === null ? null : quarterSaid(operating.priorYear, book),
              },
        statements: besideStatements(
          { ...figuresInput(position), statements: position.statements },
          commitment?.amount ?? null,
          asOf,
        ),
        heldAs,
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
      currency?: string;
    }[];
  }> {
    const book = inBookCurrency(this.definitions).currency;
    return this.db.run(principal, requestId, async (tx) => {
      const rows = await tx
        .select({
          id: schema.vehicle.id,
          name: schema.vehicle.name,
          vehicleType: schema.vehicle.vehicleType,
          vintage: schema.vehicle.vintage,
          activeInvestments: vehicleActiveInvestments,
          lpCommitmentsTotal: vehicleLpCommitmentTotal,
          currency: schema.vehicle.currency,
        })
        .from(schema.vehicle)
        .where(q === undefined ? undefined : found('vehicle', q))
        .orderBy(desc(schema.vehicle.vintage), asc(schema.vehicle.name));
      // What its clients committed is in the vehicle's own currency, which is said where it is another.
      return {
        items: rows.map(({ currency, ...row }) => (currency === book ? row : { ...row, currency })),
      };
    });
  }
}
