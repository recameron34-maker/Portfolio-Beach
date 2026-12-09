import { Inject, Injectable } from '@nestjs/common';
import { asc, inArray } from 'drizzle-orm';
import type { Principal } from '@pb/adapters';
import { CALC_VERSION, exposureAgainstRanges, pacingByVintage } from '@pb/calc';
import { EXPOSURE_DIMENSIONS, pacingPlanFor } from '@pb/contracts';
import type { PacingConfig, PacingExposureLine, PacingVehicle, PacingView } from '@pb/contracts';
import { asSystemActor, schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { compareDecimalDesc, compareText } from '../common/order.js';
import { PACING_CONFIG } from '../common/tokens.js';
import { DbService } from '../db/db.service.js';
import { loadPacingCommitments } from '../portfolio/commitments.js';
import type { PacingCommitmentRow } from '../portfolio/commitments.js';
import { asOfStatus, enteredBy, loadInvestmentRows } from '../portfolio/loaders.js';
import { loadCompanyExposures } from './analytics.service.js';

/** The commitments of each vehicle, counted. */
function countByVehicle(rows: readonly PacingCommitmentRow[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.vehicleId, (counts.get(row.vehicleId) ?? 0) + 1);
  return counts;
}

/**
 * What the whole record holds, counted as the system actor and never returned as rows: the
 * commitments of each vehicle made by the date and the positions held on it. The caller is told
 * only whether their own figures count fewer (decision 0033), never by how much.
 */
async function countWholeRecord(
  tx: Tx,
  asOf: string,
): Promise<{ commitments: Map<string, number>; activePositions: number }> {
  return asSystemActor(tx, async (stx) => ({
    commitments: countByVehicle(await loadPacingCommitments(stx, asOf)),
    activePositions: (await loadInvestmentRows(stx, { where: enteredBy(asOf) })).filter(
      (row) => asOfStatus(row, asOf).isActive,
    ).length,
  }));
}

/**
 * Pacing and exposure targets (docs/04 M17): rules 14.1 and 14.2 of docs/08 over the stored
 * commitments and the held NAV, beside the plans and the ranges of config/pacing.json. Actuals
 * against a plan only; nothing here is a forecast.
 */
@Injectable()
export class PacingService {
  constructor(
    private readonly db: DbService,
    @Inject(PACING_CONFIG) private readonly config: PacingConfig,
  ) {}

  /**
   * Every figure is built from what the caller may read (row-level security decides: client
   * entitlement, SEC-5.2, and information walls, SEC-5.3), a vehicle at a time and never across
   * currencies. Where the record holds more than the caller reads, the figure is marked partial.
   * A plan year after the year of the date is listed and marked ahead, and stays out of the total.
   * A vehicle is listed when the caller reads a commitment of it or config plans for it by name.
   */
  async view(principal: Principal, requestId: string, asOf: string): Promise<PacingView> {
    return this.db.run(principal, requestId, async (tx, audit) => {
      const own = await loadPacingCommitments(tx, asOf);
      const planned = this.config.plans.map((plan) => plan.vehicle);
      const plannedVehicles =
        planned.length === 0
          ? []
          : await tx
              .select({
                vehicleId: schema.vehicle.id,
                vehicleName: schema.vehicle.name,
                vehicleCurrency: schema.vehicle.currency,
              })
              .from(schema.vehicle)
              .where(inArray(schema.vehicle.name, planned))
              .orderBy(asc(schema.vehicle.name));
      const held = await loadCompanyExposures(tx, asOf);
      const whole = await countWholeRecord(tx, asOf);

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
          const plan = pacingPlanFor(this.config, vehicle.vehicleName);
          const input = { currency: vehicle.currency, commitments: rows };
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
            commitments: rows.length,
            partial: (whole.commitments.get(vehicle.vehicleId) ?? 0) > rows.length,
            ...every,
            years: every.years.map((year) => ({ ...year, ahead: year.year > asOfYear })),
            total: toDate.total,
          };
        });

      const dimensions = EXPOSURE_DIMENSIONS.map((dimension) => {
        const buckets = held.cuts[dimension];
        const labelOf = new Map(buckets.map((b) => [b.key, b.label]));
        const answer = exposureAgainstRanges(
          buckets.map((b) => ({ key: b.key, amount: b.nav })),
          this.config.exposure.ranges[dimension],
        );
        const lines = answer.lines
          .map((line): PacingExposureLine => ({
            ...line,
            label: labelOf.get(line.key) ?? held.labels.get(line.key) ?? line.key,
          }))
          .sort((a, b) => compareDecimalDesc(a.amount, b.amount) || compareText(a.label, b.label));
        return { dimension, outOfRange: answer.outOfRange, lines };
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
          partial: whole.activePositions > held.activePositions,
          dimensions,
        },
        calcVersion: CALC_VERSION,
      };
    });
  }
}
