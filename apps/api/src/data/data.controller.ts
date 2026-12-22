import { Controller, Get, Inject, Query, Req } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { AdapterSet, Principal } from '@pb/adapters';
import type { DataHealth } from '@pb/contracts';
import { dueQuarter, latestQuarterMarks, quarterlyStanding } from '@pb/workflows';
import { CurrentPrincipal } from '../auth/principal.js';
import type { RequestWithPrincipal } from '../auth/principal.js';
import { configInteger } from '../common/definitions.js';
import { ADAPTERS, DEFINITIONS } from '../common/tokens.js';
import { asOfOrToday } from '../common/validate.js';
import { DbService } from '../db/db.service.js';
import { heldOn, loadInvestmentRows } from '../portfolio/loaders.js';

interface Definitions {
  watchlist?: { missingFinancialsDays?: unknown };
  priorYearPeriodEndToleranceDays?: unknown;
}

/** M1: Data Health and Data Dictionary pages. */
@Controller('api/v1')
export class DataController {
  constructor(
    private readonly db: DbService,
    @Inject(DEFINITIONS) private readonly definitions: Definitions & Record<string, unknown>,
    @Inject(ADAPTERS) private readonly adapters: AdapterSet,
  ) {}

  @Get('data-health')
  async health(
    @Query() query: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<DataHealth> {
    const asOf = asOfOrToday(query, this.adapters.clock);
    const financialsDue = dueQuarter(
      asOf,
      configInteger(
        this.definitions.watchlist?.missingFinancialsDays,
        'watchlist.missingFinancialsDays',
      ),
    );
    // The tolerance of every quarter match (docs/08 section 5), as the valuation board reads it.
    const tolerance = configInteger(
      this.definitions.priorYearPeriodEndToleranceDays,
      'priorYearPeriodEndToleranceDays',
    );
    return this.db.run(principal, req.id ?? 'unknown', async (tx) => {
      const one = async <T>(query: ReturnType<typeof sql>): Promise<T> =>
        (await tx.execute<Record<string, T>>(query)).rows[0]!.n as T;
      const orphanInvestments = await one<number>(sql`
        select count(*)::int as n from core.investment i
        left join core.vehicle v on v.id = i.vehicle_id
        left join core.sponsor s on s.id = i.sponsor_id
        left join core.sponsor_fund f on f.id = i.sponsor_fund_id
        where i.is_active and (v.id is null or s.id is null or (i.sponsor_fund_id is not null and f.id is null))`);
      const openExceptions = await one<number>(
        sql`select count(*)::int as n from ops.data_exception where state in ('open', 'acknowledged')`,
      );
      // The positions held on the day, with the newest approved quarter of each one's company or
      // loan: an entry snapshot is no quarter, and one dated later is not known yet. The
      // watchlist reads the same rows and asks the same rule (quarterlyStanding); this count adds
      // the positions with nothing on record at all, which are a gap here and no delay there.
      const held = await loadInvestmentRows(tx, { where: heldOn(asOf) });
      const quarters = await tx.execute<{ id: string; newest: string }>(sql`
        select q.investment_id as id, max(q.period_end)::text as newest
        from (
          select investment_id, period_end, status, is_entry_snapshot from mon.quarterly_performance
          union all
          select investment_id, period_end, status, is_entry_snapshot from mon.credit_performance
        ) q
        where q.status = 'record_status.approved' and not q.is_entry_snapshot
          and q.period_end <= ${asOf}::date
        group by q.investment_id`);
      const newestOf = new Map(quarters.rows.map((row) => [row.id, row.newest]));
      const staleInvestments = held.filter(({ id, dealType, entryDate }) => {
        const newest = newestOf.get(id) ?? null;
        const record = { item: 'financials', dealType, entryDate, newest } as const;
        const standing = quarterlyStanding(record, financialsDue, tolerance);
        return standing === 'late' || standing === 'none_on_record';
      }).length;
      const gaps = await tx.execute<{ vehicleName: string; ownershipTotal: string }>(sql`
        select v.name as "vehicleName", coalesce(sum(l.ownership_pct), 0)::text as "ownershipTotal"
        from core.vehicle v left join core.lp_commitment l on l.vehicle_id = v.id
        where v.final_close_date is not null
        group by v.name having abs(coalesce(sum(l.ownership_pct), 0) - 1) > 0.000001
        order by v.name`);
      // The valuation board's rule, shared with it and with the static preview
      // (latestQuarterMarks): a version reports for the quarter end it is dated within the
      // tolerance of, so a sponsor that closes its books a few days early counts in its quarter
      // here as on the board. The latest period end is within the tolerance of the latest
      // quarter, so every version that reports for it is dated within twice the tolerance of
      // that period end; the rule itself picks the quarter and counts.
      const versions = await tx.execute<{ periodEnd: string; state: string }>(sql`
        select v.period_end::text as "periodEnd", v.state
        from mon.valuation v
        where v.period_end <= ${asOf}::date
          and v.period_end >= (
            select max(period_end) from mon.valuation where period_end <= ${asOf}::date
          ) - make_interval(days => ${2 * tolerance})`);
      const marks = latestQuarterMarks(versions.rows, asOf, tolerance);
      return {
        asOf,
        orphanInvestments,
        openExceptions,
        staleInvestments,
        financialsDue,
        vehiclesWithOwnershipGap: gaps.rows,
        latestValuationQuarter: marks.quarterEnd,
        lockedValuationsLatestQuarter: marks.locked,
        activeInvestments: held.length,
      };
    });
  }

  @Get('data-dictionary')
  dictionary(): { source: 'config/definitions.json'; definitions: Record<string, unknown> } {
    return { source: 'config/definitions.json', definitions: this.definitions };
  }
}
