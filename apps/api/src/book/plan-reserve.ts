import type { BookKind } from '@pb/contracts';
import { fmtDate } from '../common/dates.js';
import { finding, labelOf } from './model.js';
import type { DraftRow, ReserveOnRecord } from './model.js';
import type { KindPlanner, Plan } from './plan.js';
import { keptAsOne } from './stated.js';

/*
 * What a vehicle keeps back and does not invest (docs/08 rule 27.4, decision 0041 D27): an amount
 * and what it is for, from a day until a later one is recorded. One that differs takes the place of
 * the one of its day, which is kept as it was. The form of one may move it to another day.
 */

export const RESERVE_PLANNERS = {
  reserve: { link: linkReserve, compare: compareReserve },
} satisfies Partial<Record<BookKind, KindPlanner>>;

/** The one its form is about. */
const heldBy = (plan: Plan, row: DraftRow): ReserveOnRecord | null =>
  plan.input.record.reserves.find(({ id }) => id === row.recordId) ?? null;

function linkReserve(plan: Plan, row: DraftRow): void {
  const held = heldBy(plan, row);
  const own = held === null ? null : (plan.parties.find(held.vehicleId) ?? null);
  const vehicle = plan.party(row, 'vehicle', 'vehicle', own);
  row.subject = vehicle;
  plan.currency(row, vehicle);
}

function compareReserve(plan: Plan, row: DraftRow): void {
  const { subject: vehicle } = row;
  const { asOf = null, reserve = null, reason = null } = row.values;
  if (vehicle?.kind !== 'vehicle' || asOf === null || reserve === null || reason === null) return;
  const held = heldBy(plan, row);
  const day = fmtDate(asOf);
  if (held !== null && held.vehicleId !== vehicle.id) {
    const name = plan.parties.find(held.vehicleId)?.name ?? 'another vehicle';
    const message = `This form is about a reserve of ${name}. Add the one of another vehicle as a new one.`;
    return finding(row, 'error', 'other_record', message, 'vehicle');
  }
  const there =
    plan.input.record.reserves.find((one) => one.vehicleId === vehicle.id && one.asOf === asOf) ??
    null;
  if (held !== null && there !== null && there.id !== held.id) {
    const message = `${vehicle.name} has another reserve from ${day}. Change that one, or give this one its own day.`;
    return finding(row, 'error', 'other_record', message, 'asOf');
  }

  const key = `reserve|${vehicle.id}|${asOf}`;
  const about = `${vehicle.name} from ${day}`;
  const label = labelOf(row, 'reserve');
  if (!plan.agrees(row, key, reserve, { field: 'reserve', label, about })) return;
  const why = { field: 'reason', label: labelOf(row, 'reason'), about, isText: true };
  // Of two rows that keep the same amount the first says what it is for.
  const isSaid = plan.agrees(row, `${key}|reason`, reason, why);
  const replaces = held ?? there;
  row.figureIsNew = replaces === null;
  row.figure = replaces?.id ?? null;
  const twin = plan.twinOf(row, key);
  if (twin !== null) keptAsOne(row, twin, 'reserve');

  const before = replaces?.figures ?? {};
  const figures = {
    ...((before.amount ?? null) === reserve ? {} : { amount: reserve }),
    ...((before.reason ?? null) === reason || !isSaid ? {} : { reason }),
    ...(replaces === null || replaces.asOf === asOf ? {} : { asOf }),
  };
  if (Object.keys(figures).length === 0) return;
  if (replaces !== null)
    for (const [field, column] of COLUMNS) {
      const after = figures[column];
      if (after === undefined) continue;
      const was = before[column] ?? null;
      row.changes.push({ label: labelOf(row, field), field, before: was, after });
    }
  row.writes.push({ what: 'reserve', vehicle, asOf, figures, replaces });
}

/** The fields of the form with the columns they are kept in. */
const COLUMNS = [
  ['asOf', 'asOf'],
  ['reserve', 'amount'],
  ['reason', 'reason'],
] as const;
