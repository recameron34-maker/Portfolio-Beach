import type { BookKind } from '@pb/contracts';
import { finding, labelOf } from './model.js';
import type { DraftRow, PlanOnRecord } from './model.js';
import type { KindPlanner, Plan } from './plan.js';
import { keptAsOne } from './stated.js';

/*
 * What a vehicle plans to commit to funds in a vintage year (decision 0041, D22): one amount for a
 * vehicle and a year. An amount that differs takes the place of the one on record, which is kept as
 * it was. A year nobody gives has no plan, and no year is worked out from another.
 */

export const COMMITMENT_PLAN_PLANNERS = {
  commitment_plan: { link: linkPlan, compare: comparePlan },
} satisfies Partial<Record<BookKind, KindPlanner>>;

const heldBy = (plan: Plan, row: DraftRow): PlanOnRecord | null =>
  plan.input.record.commitmentPlans.find(({ id }) => id === row.recordId) ?? null;

function linkPlan(plan: Plan, row: DraftRow): void {
  const held = heldBy(plan, row);
  const own = held === null ? null : (plan.parties.find(held.vehicleId) ?? null);
  row.subject = plan.party(row, 'vehicle', 'vehicle', own);
}

function comparePlan(plan: Plan, row: DraftRow): void {
  const { subject: vehicle } = row;
  const { year = null, planned = null } = row.values;
  if (vehicle?.kind !== 'vehicle' || year === null || planned === null) return;
  const own = heldBy(plan, row);
  if (own !== null && (own.vehicleId !== vehicle.id || own.year !== year)) {
    const name = plan.parties.find(own.vehicleId)?.name ?? 'the vehicle';
    return finding(
      row,
      'error',
      'other_record',
      `This form is about the plan of ${name} for ${own.year}. Add the one of another ${own.vehicleId === vehicle.id ? 'year' : 'vehicle'} as a new one.`,
      own.vehicleId === vehicle.id ? 'year' : 'vehicle',
    );
  }
  const key = `commitment_plan|${vehicle.id}|${year}`;
  const about = `${vehicle.name} in ${year}`;
  // The amount and its currency are one figure: a row that gives another currency gives it anew.
  const given = { planned, currency: row.currency };
  for (const [field, after] of Object.entries(given))
    if (!plan.agrees(row, `${key}|${field}`, after, { field, label: labelOf(row, field), about }))
      return;
  const replaces =
    plan.input.record.commitmentPlans.find(
      (one) => one.vehicleId === vehicle.id && one.year === year,
    ) ?? null;
  row.figureIsNew = replaces === null;
  row.figure = replaces?.id ?? null;
  const twin = plan.twinOf(row, key);
  if (twin !== null) keptAsOne(row, twin, 'plan');
  const held = {
    planned: replaces?.figures.targetCommitments ?? null,
    currency: replaces?.currency ?? null,
  };
  const changes = (['planned', 'currency'] as const).flatMap((field) => {
    const [before, after] = [held[field], given[field]];
    return before === after
      ? []
      : [{ label: `${labelOf(row, field)} in ${year}`, field, before, after }];
  });
  if (changes.length === 0) return;
  if (replaces !== null) row.changes.push(...changes);
  const figures = { targetCommitments: planned };
  row.writes.push({ what: 'plan', vehicle, year, figures, replaces });
}
