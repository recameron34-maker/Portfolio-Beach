import { asc, eq } from 'drizzle-orm';
import type { PacingPlan } from '@pb/calc';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import type { Logger } from '../common/logging.js';

/*
 * Where a vehicle's plan by vintage year comes from (decision 0041 D22): the rows in force of
 * mon.pacing_plan, and for a vehicle with none of them the plan config/pacing.json holds under
 * its name. A plan is read whole from one of the two, never a year from each.
 */

/** ISO 4217's own code for no currency. */
const NO_CURRENCY = 'XXX';

/** The plans in force that the caller reads, by vehicle. */
export async function loadPlansOnRecord(tx: Tx): Promise<Map<string, PacingPlan>> {
  const { pacingPlan: plan } = schema;
  const rows = await tx
    .select({
      vehicleId: plan.vehicleId,
      year: plan.year,
      amount: plan.targetCommitments,
      currency: plan.currency,
    })
    .from(plan)
    .where(eq(plan.status, 'record_status.approved'))
    .orderBy(asc(plan.vehicleId), asc(plan.year));
  const plans = new Map<string, { currency: string; years: Record<string, string> }>();
  for (const { vehicleId, year, amount, currency } of rows) {
    const of = plans.get(vehicleId) ?? { currency, years: {} };
    plans.set(vehicleId, of);
    of.years[String(year)] = amount;
    // Years in two currencies are no plan in either: nothing is compared with it.
    if (of.currency !== currency) of.currency = NO_CURRENCY;
  }
  return plans;
}

/** Says which plans of config stand beside nothing, by their path and never by the vehicle's name. */
export function sayPlansOffRecord(logger: Logger, problems: readonly { path: string }[]): void {
  for (const { path } of problems)
    logger.warn(
      { file: 'pacing.json', path },
      'a pacing plan of config names a vehicle that is not on record, so nothing is set beside it',
    );
}
