import { D } from '@pb/calc';
import { bookFieldsOf } from '@pb/validation';
import { fmtDate } from '../common/dates.js';
import { hasAmount, putRight } from './currency.js';
import { entityName, finding, labelOf } from './model.js';
import type { DraftRow, Facts, FundHolding } from './model.js';
import type { Plan } from './plan.js';
import { dateOfFigures, keptAsOne } from './stated.js';

/*
 * What a sponsor's fund has in one of its companies at a date (decision 0041, D22), held against
 * what is on record for that date. The figures are the whole fund's, as its report states them:
 * our part of them is worked out where it is shown and never taken in. A row without a figure
 * says that the fund holds the company, and nothing more.
 */

/** The figures kept (mon.fund_holding_value), by the field that gives each. */
export const HELD_FIGURES: ReadonlySet<string> = new Set(['cost', 'value', 'ownership']);

export function compareHeld(plan: Plan, row: DraftRow): void {
  const holding = row.subject;
  if (holding?.kind !== 'fund_holding') return;
  const asOf = dateOfFigures(plan, row);
  if (asOf === null) return emptiedWithoutDate(row, holding);
  const on = fmtDate(asOf);
  const replaces = holding.dated.find((held) => held.asOf === asOf) ?? null;
  const about = `${entityName(holding)} at ${on}`;
  const figures: Facts = {};
  const changes: DraftRow['changes'] = [];
  for (const { key, label } of bookFieldsOf(row.kind)) {
    if (!HELD_FIGURES.has(key) || !plan.speaks(row, key)) continue;
    const after = row.values[key] ?? null;
    const said = `held|${holding.id}|${asOf}|${key}`;
    if (!plan.agrees(row, said, after, { field: key, label, about })) continue;
    figures[key] = after;
    const before = replaces?.figures[key] ?? null;
    if (before !== after) changes.push({ label: `${label} at ${on}`, field: key, before, after });
  }
  const field = 'currency';
  const label = labelOf(row, field);
  const currency = putRight(row, replaces);
  if (currency !== null)
    changes.push({
      label: `${label} at ${on}`,
      field,
      before: replaces?.currency ?? null,
      after: currency,
    });
  if (Object.keys(figures).length === 0 && currency === null) return;
  const said = `held|${holding.id}|${asOf}|${field}`;
  if (hasAmount(row) && !plan.agrees(row, said, row.currency, { field, label, about })) return;
  if (holding.onRecord) row.changes.push(...changes);
  const twin = plan.twinOf(row, `held|${holding.id}|${asOf}`);
  if (twin !== null) keptAsOne(row, twin, 'fund holding');
  if (D(figures.value ?? '0').isNegative())
    finding(
      row,
      'warning',
      'value_negative',
      'The value is less than zero. Check its sign.',
      'value',
    );
  if (changes.length > 0) row.writes.push({ what: 'fund_held', holding, asOf, figures, replaces });
}

/** A form that empties the figures and their date does not say which of them are to go. */
function emptiedWithoutDate(row: DraftRow, holding: FundHolding): void {
  const isEmptied = row.recordId !== null && row.given.has('asOf') && holding.dated.length > 0;
  if (isEmptied && !row.findings.some((f) => f.field === 'asOf'))
    finding(
      row,
      'error',
      'missing',
      'As of is missing: it says whose figures are taken out. Leave it as it was, or leave the figures.',
      'asOf',
    );
}
