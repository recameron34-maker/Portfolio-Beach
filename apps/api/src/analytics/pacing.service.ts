import { Inject, Injectable } from '@nestjs/common';
import { asc, inArray, or } from 'drizzle-orm';
import type { Principal } from '@pb/adapters';
import { CALC_VERSION, exposureAgainstRanges, pacingByVintage } from '@pb/calc';
import {
  EXPOSURE_DIMENSIONS,
  pacingPlanFor,
  pacingPlansOffRecord,
  seesAllClients,
} from '@pb/contracts';
import type { PacingConfig, PacingExposureLine, PacingVehicle, PacingView } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import type { Logger } from '../common/logging.js';
import { compareDecimalDesc, compareText } from '../common/order.js';
import { DEFINITIONS, LOGGER, PACING_CONFIG } from '../common/tokens.js';
import { DbService } from '../db/db.service.js';
import { loadPacingCommitments } from '../portfolio/commitments.js';
import type { PacingCommitmentRow } from '../portfolio/commitments.js';
import { Converted, inBookCurrency, loadExchanges } from '../portfolio/money.js';
import type { CurrencyDefinitions, Exchanges } from '../portfolio/money.js';
import { loadCompanyExposures, NOT_RECORDED } from './analytics.service.js';
import { loadPlansOnRecord, sayPlansOffRecord } from './pacing-plans.js';

/**
 * The commitments of a vehicle in its own currency. What one in another is for is open and has no
 * day, so it counts at the last exchange rate by the date (docs/08 rule 19.4); one without a rate
 * stays as it is, which the rule counts apart (rule 14.1).
 */
function inItsCurrency(
  rows: readonly PacingCommitmentRow[],
  currency: string,
  asOf: string,
  exchanges: Exchanges,
): { commitments: readonly PacingCommitmentRow[] } & Pick<PacingVehicle, 'converted'> {
  if (rows.every((row) => row.currency === currency)) return { commitments: rows };
  const into = new Converted((from) => exchanges(from, currency));
  let count = 0;
  const commitments = rows.map((row) => {
    if (row.currency === currency) return row;
    const amount = into.open(row.amount, row.currency, asOf);
    if (amount === null) return row;
    count += 1;
    return { ...row, amount: amount.toFixed(), currency };
  });
  const ratesMissing = into.missing();
  return {
    commitments,
    converted: {
      count,
      openAt: into.counted() ?? [],
      ...(ratesMissing === undefined ? {} : { ratesMissing }),
    },
  };
}

/**
 * Pacing and exposure targets (docs/04 M17): rules 14.1 and 14.2 of docs/08 over the stored
 * commitments and the held NAV, beside the plans on record and the ranges of config/pacing.json.
 * A vehicle with no plan on record keeps the one the file holds under its name (decision 0041
 * D22). Actuals against a plan only; nothing here is a forecast.
 */
@Injectable()
export class PacingService {
  /** The paths of the plans already said to name no vehicle on record: each is said once a process. */
  private readonly reported = new Set<string>();

  constructor(
    private readonly db: DbService,
    @Inject(PACING_CONFIG) private readonly config: PacingConfig,
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(DEFINITIONS) private readonly definitions: CurrencyDefinitions,
  ) {}

  /**
   * Every figure is built from what the caller may read (row-level security decides: client
   * entitlement, SEC-5.2, and information walls, SEC-5.3), a vehicle at a time and in its own
   * currency; the held NAV is in the book's. Nothing is counted past what the caller reads, and nothing in the answer marks
   * that more exists: a wall never reveals that a record is there (decision 0033, item 25).
   * A vehicle is listed when the caller reads a commitment of it. A planned vehicle the caller
   * reads nothing of is listed only for a caller entitled to every client: for anyone else it
   * could be a client's plan, beside a zero the record does not prove (item 26).
   * A plan year after the year of the date is listed, compared with nothing and out of the total.
   */
  async view(principal: Principal, requestId: string, asOf: string): Promise<PacingView> {
    const asked = inBookCurrency(this.definitions);
    return this.db.run(principal, requestId, async (tx, audit) => {
      const own = await loadPacingCommitments(tx, asOf);
      const onRecord = await loadPlansOnRecord(tx);
      const readsAll = seesAllClients(principal.roles);
      const inConfig = readsAll ? this.config.plans.map((plan) => plan.vehicle) : [];
      const plannedVehicles =
        readsAll && inConfig.length + onRecord.size > 0
          ? await tx
              .select({
                vehicleId: schema.vehicle.id,
                vehicleName: schema.vehicle.name,
                vehicleCurrency: schema.vehicle.currency,
              })
              .from(schema.vehicle)
              .where(
                or(
                  inArray(schema.vehicle.name, inConfig),
                  inArray(schema.vehicle.id, [...onRecord.keys()]),
                ),
              )
              .orderBy(asc(schema.vehicle.name))
          : [];
      if (inConfig.length > 0)
        await this.reportPlansOffRecord(
          tx,
          plannedVehicles.map((v) => v.vehicleName),
        );
      const held = await loadCompanyExposures(tx, asOf, asked);
      const exchanges = await loadExchanges(
        tx,
        asked,
        own.flatMap((row) => [row.currency, row.vehicleCurrency]),
      );

      const asOfYear = Number(asOf.slice(0, 4));
      const listed = new Map(
        [...plannedVehicles, ...own].map((v) => [
          v.vehicleId,
          { vehicleId: v.vehicleId, vehicleName: v.vehicleName, currency: v.vehicleCurrency },
        ]),
      );
      const vehicles = [...listed.values()]
        .sort(
          (a, b) =>
            compareText(a.vehicleName, b.vehicleName) || compareText(a.vehicleId, b.vehicleId),
        )
        .map((vehicle): PacingVehicle => {
          const rows = own.filter((row) => row.vehicleId === vehicle.vehicleId);
          const kept = onRecord.get(vehicle.vehicleId);
          const plan = kept ?? pacingPlanFor(this.config, vehicle.vehicleName);
          const { commitments, converted } = inItsCurrency(rows, vehicle.currency, asOf, exchanges);
          const input = { currency: vehicle.currency, commitments };
          const every = pacingByVintage({ ...input, plan });
          // The total is the rule's own, over the plan up to the year of the date: a plan year
          // that has not begun is not yet to be met, and counting it would read as a shortfall.
          const toDate = pacingByVintage({
            ...input,
            plan:
              plan === null
                ? null
                : {
                    currency: plan.currency,
                    years: Object.fromEntries(
                      Object.entries(plan.years).filter(([year]) => Number(year) <= asOfYear),
                    ),
                  },
          });
          return {
            ...vehicle,
            hasPlan: plan !== null,
            planOnRecord: kept !== undefined,
            commitments: rows.length,
            ...every,
            // A plan year that has not begun is compared with nothing, for every reader of the
            // route: no shortfall is answered for a year still ahead (item 27).
            years: every.years.map((year) =>
              year.year > asOfYear && year.planned !== null
                ? {
                    ...year,
                    difference: null,
                    shareOfPlan: null,
                    reason: 'plan_year_ahead' as const,
                    ahead: true,
                  }
                : { ...year, ahead: year.year > asOfYear },
            ),
            total: toDate.total,
            ...(converted === undefined ? {} : { converted }),
          };
        });

      const dimensions = EXPOSURE_DIMENSIONS.map((dimension) => {
        const buckets = held.cuts[dimension];
        const labelOf = new Map(buckets.map((b) => [b.key, b.label]));
        const answer = exposureAgainstRanges(
          buckets.map((b) => ({ key: b.key, amount: b.nav, unplaced: b.key === NOT_RECORDED.key })),
          this.config.exposure.ranges[dimension],
        );
        const lines = answer.lines
          .map((line): PacingExposureLine => ({
            ...line,
            label: labelOf.get(line.key) ?? held.labels.get(line.key) ?? line.key,
          }))
          .sort((a, b) => compareDecimalDesc(a.amount, b.amount) || compareText(a.label, b.label));
        const unplaced = lines.find((line) => line.key === NOT_RECORDED.key)?.share ?? null;
        return { dimension, outOfRange: answer.outOfRange, unplaced, lines };
      });

      await audit({ action: 'analytics.read', entity: 'core.investment' });
      // Disclosing a client's own commitment is an audited sensitive read (SEC-11.1).
      if (own.some((row) => row.clientDirected))
        await audit({ action: 'commitment.read', entity: 'core.commitment' });
      return {
        asOf,
        vehicles,
        exposure: {
          base: this.config.exposure.base,
          heldNav: held.heldNav,
          activePositions: held.activePositions,
          withoutValue: held.withoutValue,
          ...(held.withoutRate === 0 ? {} : { withoutRate: held.withoutRate }),
          dimensions,
        },
        calcVersion: CALC_VERSION,
      };
    });
  }

  /**
   * The plans of config whose vehicle is not on record, said once a process (decision 0033, item
   * 33). The start says them of the book it finds; a book loaded after it is checked here, where
   * the view already reads the vehicles the plans name. Over a record with no vehicle at all, no
   * book is loaded to hold the names, and nothing is said.
   */
  private async reportPlansOffRecord(tx: Tx, found: readonly string[]): Promise<void> {
    const unreported = pacingPlansOffRecord(this.config, new Set(found)).filter(
      (problem) => !this.reported.has(problem.path),
    );
    if (unreported.length === 0) return;
    if (found.length === 0) {
      const any = await tx.select({ id: schema.vehicle.id }).from(schema.vehicle).limit(1);
      if (any.length === 0) return;
    }
    for (const { path } of unreported) this.reported.add(path);
    sayPlansOffRecord(this.logger, unreported);
  }
}
