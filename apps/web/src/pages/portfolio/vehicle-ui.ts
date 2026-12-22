import type { VehicleDetail, VehicleSummary } from '@pb/contracts';
import type { BarDatum } from '../../components/charts/index.js';
import { formatDate, MISSING } from '../../lib/format.js';
import { WHO_READS_EVERY_CLIENT } from '../../lib/roles.js';

/**
 * Who may read client (LP) commitments: operations, the investment team (the deal team and
 * approvers) and auditors see every client, an investor relations user only the clients they are
 * entitled to, a viewer and a platform admin none (SEC-5.2, SEC-5.4).
 */
export const CLIENT_DATA_VISIBILITY = `Client commitments are visible to ${WHO_READS_EVERY_CLIENT}, and to entitled investor relations users`;

/**
 * Under a table of fund commitments: why a row can show the placeholder with no reason of its own
 * (docs/08 section 2). One whose calls are stated shows them, and one with payments missing says so.
 */
export const NO_CASH_FLOW_NOTE = `A commitment with no cash flow and no statement on record by the as-of date shows ${MISSING} for called, distributed and unfunded.`;

export function closingsLabel(count: number): string {
  return count === 1 ? '1 closing' : `${count} closings`;
}

export function finalCloseLabel(date: VehicleDetail['finalCloseDate']): string {
  return date === null ? 'Final close not yet' : `Final close ${formatDate(date)}`;
}

/** Bars for the active position count per vehicle, largest first; ties keep name order. */
export function activePositionBars(items: readonly VehicleSummary[]): BarDatum[] {
  return [...items]
    .sort((a, b) => b.activeInvestments - a.activeInvestments || a.name.localeCompare(b.name))
    .map((v) => ({
      label: v.name,
      value: v.activeInvestments,
      display: String(v.activeInvestments),
    }));
}
