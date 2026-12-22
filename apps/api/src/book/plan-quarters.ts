import { D, alignedQuarterEnd, containingQuarterEnd, isQuarterEnd } from '@pb/calc';
import type { BookKind } from '@pb/contracts';
import { bookFieldsOf } from '@pb/validation';
import { EQUITY_DEAL_TYPES } from '@pb/workflows';
import { fmtDate } from '../common/dates.js';
import { fmtPct } from '../common/format.js';
import { APPROVED, QUARTERLY_FIGURE_KEYS } from '../intake/promote.js';
import { dealTypeIn } from './finish.js';
import { linkFigure, meantBy } from './holders.js';
import { listNames } from './links.js';
import { NAMING, factNow, finding, holderName, mention } from './model.js';
import type { DraftRow, Facts, Position, QuarterOnRecord, Text } from './model.js';
import { afterItEnded } from './plan-positions.js';
import { sameRecord } from './plan-stated.js';
import type { KindPlanner, Plan } from './plan.js';
import { keptAsOne } from './stated.js';

/*
 * What a company says of itself for a quarter (decision 0041, D6). The figures are the company's,
 * so a row is recorded for every vehicle that holds it, or for the one it names. A loan and a fund
 * commitment have records of their own (docs/03 section 3), and the quarter an investment is
 * measured from is never changed by a row. How a quarter is written is intake/promote.ts.
 */

export const QUARTER_PLANNERS = {
  quarter: { link: linkQuarter, compare: compareQuarter },
} satisfies Partial<Record<BookKind, KindPlanner>>;

/* ---- Which quarter, and whose ---- */

function linkQuarter(plan: Plan, row: DraftRow): void {
  readQuarterEnd(plan, row);
  plan.notYet(row, 'periodEnd');
  const at = row.values.periodEnd ?? null;
  const { investmentNumber = null, company = null } = row.values;
  // A form that names nothing anew stays with the investment its quarter stands on.
  const stays = row.recordId !== null && !NAMING.some((field) => row.given.has(field));
  if (!stays && investmentNumber === null && company !== null)
    if (meantBy(plan, row, 'company') === 'company') return linkCompany(plan, row, at);
  linkFigure(plan, row, at);
  const { subject } = row;
  if (subject?.kind === 'commitment')
    finding(
      row,
      'error',
      'not_a_company',
      `${holderName(subject)} is a commitment to a fund, and a quarter holds the figures of one company. Put in what the fund is worth as a value or a capital account statement.`,
      company === null ? 'investmentNumber' : 'company',
    );
  else if (subject?.kind === 'investment' && !keepsQuarters(subject)) isLoan(row, [subject]);
}

/** A sponsor may close its books a few days beside the quarter's end: the figures are the quarter's. */
function readQuarterEnd(plan: Plan, row: DraftRow): void {
  const date = row.values.periodEnd ?? null;
  if (date === null || isQuarterEnd(date)) return;
  const end = alignedQuarterEnd(date, plan.input.quarterTolerance);
  if (end === date)
    return finding(
      row,
      'error',
      'not_quarter_end',
      `${fmtDate(date)} is not the end of a quarter. Give the last day of the quarter the figures are for, such as ${containingQuarterEnd(date)}.`,
      'periodEnd',
    );
  row.values.periodEnd = end;
  finding(
    row,
    'note',
    'quarter_end_taken',
    `${fmtDate(date)} is read as the quarter that ends on ${fmtDate(end)}.`,
    'periodEnd',
  );
}

/** Every investment in the company that runs in the quarter, of one vehicle when the row names it. */
function linkCompany(plan: Plan, row: DraftRow, at: Text): void {
  const vehicle = plan.party(row, 'vehicle');
  const company = plan.party(row, 'company');
  plan.currency(row, vehicle);
  // A name that a person has to settle first is not read as a gap.
  if (company === null || (vehicle === null && (row.values.vehicle ?? null) !== null)) return;
  const held = plan.positions.running(company, vehicle, at);
  const keep = held.filter(keepsQuarters);
  const loans = held.filter((position) => !keep.includes(position));
  if (loans.length > 0 && keep.length === 0) return isLoan(row, loans);
  if (loans.length > 0) {
    mention(row, ...loans);
    finding(
      row,
      'note',
      'loan_left_out',
      `${listNames(loans.map((p) => p.vehicle.name))} holds ${company.name} as a loan, and a loan keeps its own quarters: this one is not recorded there.`,
    );
  }
  // The form of a quarter is about the one investment it stands on, whoever else holds the company.
  const from = plan.heldFigure(row);
  const own = keep.filter((position) => position === from);
  const all = plan.positions.useEvery(row, company, vehicle, own.length > 0 ? own : keep);
  for (const position of all) plan.currency(row, position.vehicle);
  row.subject = all[0] ?? null;
  row.holders.push(...all);
  if (from !== null && !row.holders.includes(from)) row.holders.push(from);
}

/** Only an equity investment has the quarters of its company (mon.quarterly_performance). */
const keepsQuarters = (position: Position): boolean =>
  EQUITY_DEAL_TYPES.includes(
    factNow(position, 'dealType') ?? dealTypeIn(factNow(position.vehicle, 'vehicleType')),
  );

function isLoan(row: DraftRow, loans: readonly Position[]): void {
  mention(row, ...loans);
  finding(
    row,
    'error',
    'is_loan',
    `${listNames(loans.map(holderName))} is a loan. A loan keeps its own quarters, and they cannot be put in from a file or a form yet.`,
  );
}

/* ---- What of it is on record ---- */

/** The figures of a quarter and what is said beside them. */
const KEPT: ReadonlySet<string> = new Set([...QUARTERLY_FIGURE_KEYS, 'commentary']);

/** One figure that differs from the approved quarter of one investment. */
interface Differs {
  position: Position;
  before: Text;
  after: Text;
}

function compareQuarter(plan: Plan, row: DraftRow): void {
  const date = row.values.periodEnd ?? null;
  if (row.subject === null || date === null || !isQuarterEnd(date)) return;
  if (!ownQuarter(plan, row, date)) return;
  const positions = row.holders.filter((holder) => holder.kind === 'investment');
  // Every one of them has ended when the first has (PositionLinks.running).
  if (positions[0] !== undefined)
    afterItEnded(row, positions[0], { date, field: 'periodEnd', what: 'figure' });
  const differs = new Map<string, Differs[]>();
  const missing: Position[] = [];
  for (const position of positions) {
    const existing = onRecord(plan, position, date);
    row.figure ??= existing?.id ?? null;
    const approved = existing?.status === APPROVED ? existing : null;
    if (approved === null) missing.push(position);
    const figures: Facts = {};
    for (const { key, label } of bookFieldsOf(row.kind)) {
      if (!KEPT.has(key) || !plan.speaks(row, key)) continue;
      const after = row.values[key] ?? null;
      const agreed = plan.agrees(row, `quarter|${position.id}|${date}|${key}`, after, {
        field: key,
        label,
        about: `${holderName(position)} at ${fmtDate(date)}`,
        isText: key === 'commentary',
      });
      const before = approved?.figures[key] ?? null;
      if (!agreed || before === after) continue;
      figures[key] = after;
      if (approved !== null)
        differs.set(key, [...(differs.get(key) ?? []), { position, before, after }]);
    }
    const twin = plan.twinOf(row, `quarter|${position.id}|${date}`);
    if (twin !== null) keptAsOne(row, twin, 'quarter');
    if (Object.keys(figures).length === 0) continue;
    if (existing !== null && !mayChange(row, existing)) return;
    row.writes.push({ what: 'quarter', position, periodEnd: date, figures, existing });
  }
  showChanges(row, date, positions.length - missing.length, differs);
  row.figureIsNew = missing.length > 0 && row.changes.length === 0;
  if (missing.length > 0 && missing.length < positions.length)
    finding(
      row,
      'note',
      'new_for_some',
      `It is not on record for ${listNames(missing.map((p) => p.vehicle.name))} yet, and is added there.`,
    );
  if (row.writes.some((write) => write.what === 'quarter')) inOneUnit(plan, row);
}

/** Whether the row is still about the quarter its form was opened on. */
function ownQuarter(plan: Plan, row: DraftRow, date: string): boolean {
  if (row.recordId === null) return true;
  const held = [...plan.figures.quarters.values()].flat().find((q) => q.id === row.recordId);
  return sameRecord(plan, row, {
    what: 'quarter',
    date,
    field: 'periodEnd',
    held:
      held === undefined
        ? undefined
        : alignedQuarterEnd(held.periodEnd, plan.input.quarterTolerance),
  });
}

/** The quarter of an investment on record, also when its books closed a few days beside it. */
function onRecord(plan: Plan, position: Position, date: string): QuarterOnRecord | null {
  const all = plan.figures.quarters.get(position.id) ?? [];
  const { quarterTolerance } = plan.input;
  return (
    all.find((q) => q.periodEnd === date) ??
    all.find((q) => alignedQuarterEnd(q.periodEnd, quarterTolerance) === date) ??
    null
  );
}

/** What a promotion never writes over (docs/18 section 2), said before anyone approves it. */
function mayChange(row: DraftRow, existing: QuarterOnRecord): boolean {
  const on = fmtDate(existing.periodEnd);
  if (existing.isEntrySnapshot)
    finding(
      row,
      'error',
      'entry_quarter',
      `${on} is the quarter this investment is measured from, and its figures are not changed here. Leave this row out.`,
      'periodEnd',
    );
  else if (existing.status === 'record_status.superseded')
    finding(
      row,
      'error',
      'quarter_taken_out',
      `The quarter at ${on} was taken out of the record, and is not put back from a file or a form. Leave this row out.`,
      'periodEnd',
    );
  else return true;
  return false;
}

/** One line for each figure that changes; one for each vehicle when they do not change alike. */
function showChanges(
  row: DraftRow,
  date: string,
  known: number,
  differs: ReadonlyMap<string, readonly Differs[]>,
): void {
  for (const { key, label } of bookFieldsOf(row.kind)) {
    const own = differs.get(key) ?? [];
    const [first] = own;
    if (first === undefined) continue;
    const alike = own.length === known && own.every(({ before }) => before === first.before);
    for (const { position, before, after } of alike ? [first] : own)
      row.changes.push({
        label: `${label} at ${fmtDate(date)}${alike ? '' : ` for ${apartFrom(position, row)}`}`,
        field: key,
        before,
        after,
      });
  }
}

/** What tells an investment in a company apart from the others: its vehicle, with its number when that holds it twice. */
function apartFrom(position: Position, row: DraftRow): string {
  const { name } = position.vehicle;
  const twice = row.holders.filter((holder) => holder.vehicle === position.vehicle).length > 1;
  return twice && position.number !== null ? `${name} (${position.number})` : name;
}

/** Figures that cannot belong together are most often written in different units. */
function inOneUnit(plan: Plan, row: DraftRow): void {
  const { ebitdaMarginAbsMax, evToEbitdaMax } = plan.input.sanity;
  const { revenueLtm = null, ebitdaLtm = null, ev = null } = row.values;
  if (ebitdaLtm === null) return;
  if (revenueLtm !== null && D(revenueLtm).gt(0)) {
    const margin = D(ebitdaLtm).div(revenueLtm);
    if (margin.abs().gt(ebitdaMarginAbsMax))
      finding(
        row,
        'warning',
        'margin_high',
        `EBITDA is ${fmtPct(margin.toFixed())} of revenue here. Check that the two are in the same unit.`,
        'ebitdaLtm',
      );
  }
  if (ev !== null && D(ebitdaLtm).gt(0) && D(ev).div(ebitdaLtm).gt(evToEbitdaMax))
    finding(
      row,
      'warning',
      'multiple_high',
      `The enterprise value is ${D(ev).div(ebitdaLtm).toFixed(1)} times EBITDA here. Check that the two are in the same unit.`,
      'ev',
    );
}
