import { D, alignedQuarterEnd, containingQuarterEnd, isQuarterEnd } from '@pb/calc';
import type { BookKind } from '@pb/contracts';
import { bookFieldsOf } from '@pb/validation';
import { fmtDate } from '../common/dates.js';
import { fmtPct } from '../common/format.js';
import { APPROVED, QUARTERLY_FIGURE_KEYS } from '../intake/promote.js';
import { hasAmount, putRight } from './currency.js';
import { isEquity } from './finish.js';
import { linkFigure, meantBy } from './holders.js';
import { listNames } from './links.js';
import { NAMING, finding, holderName, labelOf, mention, statedBeginning } from './model.js';
import type { DraftRow, Facts, Position, QuarterOnRecord, Text } from './model.js';
import { afterItEnded } from './plan-positions.js';
import { sameRecord } from './plan-stated.js';
import type { KindPlanner, Plan } from './plan.js';
import { keptAsOne } from './stated.js';

/*
 * What a company says of itself for a quarter (decision 0041, D6). The figures are the company's,
 * so a row is recorded for every vehicle that holds it, or for the one it names. A loan and a fund
 * commitment have records of their own (docs/03 section 3). The quarter an investment is measured
 * from is the one a row says it is, once: from then on a row only fills its gaps, and what it holds
 * is put right in its own form (docs/18 section 2). How a quarter is written is intake/promote.ts.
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
  else if (subject?.kind === 'investment' && !isEquity(subject)) isLoan(row, [subject]);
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
  // A name that a person has to settle first is not read as a gap.
  if (company === null || (vehicle === null && (row.values.vehicle ?? null) !== null)) return;
  const held = plan.positions.running(company, vehicle, at);
  const keep = held.filter(isEquity);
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
  row.subject = all[0] ?? null;
  row.holders.push(...all);
  if (from !== null && !row.holders.includes(from)) row.holders.push(from);
}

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
export const KEPT_OF_QUARTER: ReadonlySet<string> = new Set([
  ...QUARTERLY_FIGURE_KEYS,
  'commentary',
]);
/** Whether it is the quarter the investment is measured from. */
const AT_ENTRY = 'atEntry';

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
  const atEntry = row.values[AT_ENTRY] === 'true';
  if (atEntry && !beganTogether(row, positions)) return;
  const differs = new Map<string, Differs[]>();
  const differ = (key: string, one: Differs): void => {
    differs.set(key, [...(differs.get(key) ?? []), one]);
  };
  const missing: Position[] = [];
  for (const position of positions) {
    const existing = quarterAt(plan, position, date);
    row.figure ??= existing?.id ?? null;
    const approved = existing?.status === APPROVED ? existing : null;
    if (approved === null) missing.push(position);
    if (atEntry && !isTheOne(plan, row, position, date)) return;
    const figures: Facts = {};
    for (const { key, label } of bookFieldsOf(row.kind)) {
      if (!KEPT_OF_QUARTER.has(key) || !plan.speaks(row, key)) continue;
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
      if (approved !== null) differ(key, { position, before, after });
    }
    const currency = putRight(row, existing);
    if (approved !== null && currency !== null)
      differ('currency', { position, before: approved.currency, after: currency });
    if (!inOneCurrency(plan, row, position, date)) return;
    const twin = plan.twinOf(row, `quarter|${position.id}|${date}`);
    if (twin !== null) keptAsOne(row, twin, 'quarter');
    const moves = movesEntry(row, existing);
    if (moves && atEntry) startsLate(row, position, date);
    if (moves && approved !== null) {
      const [before, after] = atEntry ? [null, 'true'] : ['true', null];
      differ(AT_ENTRY, { position, before, after });
    }
    if (Object.keys(figures).length === 0 && !moves && currency === null) continue;
    const putsRight =
      existing?.isEntrySnapshot === true && !(atEntry && fillsGaps(existing, figures));
    if (existing !== null && !mayChange(row, existing, figures, putsRight)) return;
    row.writes.push({
      what: 'quarter',
      position,
      periodEnd: date,
      figures,
      currency,
      existing,
      atEntry,
      putsRight,
    });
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

/** Two rows about one quarter give its figures in one currency. */
function inOneCurrency(plan: Plan, row: DraftRow, position: Position, date: string): boolean {
  if (!hasAmount(row)) return true;
  return plan.agrees(row, `quarter|${position.id}|${date}|currency`, row.currency, {
    field: 'currency',
    label: labelOf(row, 'currency'),
    about: `${holderName(position)} at ${fmtDate(date)}`,
  });
}

/** The quarter of an investment on record, also when its books closed a few days beside it. */
export function quarterAt(plan: Plan, position: Position, date: string): QuarterOnRecord | null {
  const all = plan.figures.quarters.get(position.id) ?? [];
  const { quarterTolerance } = plan.input;
  return (
    all.find((q) => q.periodEnd === date) ??
    all.find((q) => alignedQuarterEnd(q.periodEnd, quarterTolerance) === date) ??
    null
  );
}

/* ---- The quarter an investment is measured from ---- */

/**
 * A company that several vehicles hold has one quarter at entry for all of them only when they
 * came in on one day; else the row has to say whose it is.
 */
function beganTogether(row: DraftRow, positions: readonly Position[]): boolean {
  const [first] = positions;
  const began = new Set(positions.map(statedBeginning));
  if (first === undefined || positions.length === 1 || (began.size === 1 && !began.has(null)))
    return true;
  finding(
    row,
    'error',
    'whose_entry',
    `${listNames(positions.map((p) => apartFrom(p, row)))} are not on record as investing in ${first.company.name} on one day, and each is measured from its own entry. Give the vehicle or the investment number this row is for.`,
    'vehicle',
  );
  return false;
}

/** An investment is measured from one quarter: a row that gives another is told which it is. */
function isTheOne(plan: Plan, row: DraftRow, position: Position, date: string): boolean {
  const one = plan.figures.quarters.get(position.id)?.find((q) => q.isEntrySnapshot);
  if (one !== undefined && alignedQuarterEnd(one.periodEnd, plan.input.quarterTolerance) !== date) {
    finding(
      row,
      'error',
      'entry_taken',
      `${fmtDate(one.periodEnd)} is already the quarter this investment is measured from. Leave "At entry" empty, or have an approver take it back from that quarter first, in its own form under Records.`,
      AT_ENTRY,
    );
    return false;
  }
  return plan.agrees(row, `entry|${position.id}`, date, {
    field: AT_ENTRY,
    label: 'quarter at entry',
    about: holderName(position),
  });
}

/** Whether the row makes a quarter the one at entry, or takes that back from it in its own form. */
function movesEntry(row: DraftRow, existing: QuarterOnRecord | null): boolean {
  if (row.values[AT_ENTRY] === 'true') return existing?.isEntrySnapshot !== true;
  if (existing?.isEntrySnapshot !== true) return false;
  if (row.recordId !== null) return row.given.has(AT_ENTRY);
  if (row.values[AT_ENTRY] === 'false')
    finding(
      row,
      'note',
      'entry_kept',
      `${fmtDate(existing.periodEnd)} stays the quarter this investment is measured from. An approver takes that back in its own form, under Records.`,
      AT_ENTRY,
    );
  return false;
}

/**
 * An investment is measured from the quarter it was made in, or from the last figures known before
 * that. From a later one, what the company did until then would be in no growth since entry.
 */
function startsLate(row: DraftRow, position: Position, date: string): void {
  const made = statedBeginning(position);
  if (made === null || date <= containingQuarterEnd(made)) return;
  finding(
    row,
    'warning',
    'entry_is_late',
    `${fmtDate(date)} is after the quarter in which this investment was made, on ${fmtDate(made)}. Growth since entry would leave out what came before. Check the two dates.`,
    'periodEnd',
  );
}

/** Whether figures only stand where the record has none. */
const fillsGaps = (existing: QuarterOnRecord, figures: Facts): boolean =>
  Object.entries(figures).every(([key, after]) => {
    const held = existing.figures[key] ?? null;
    return after !== null && (held === null || held === after);
  });

/** What is not written over (docs/18 section 2), said before anyone approves it. */
function mayChange(
  row: DraftRow,
  existing: QuarterOnRecord,
  figures: Facts,
  putsRight: boolean,
): boolean {
  const on = fmtDate(existing.periodEnd);
  if (putsRight) {
    const isOwnForm = row.recordId !== null;
    const says = isOwnForm
      ? 'An approver changes what it holds, with a reason.'
      : fillsGaps(existing, figures)
        ? 'Answer Yes under "At entry" to fill in what its record lacks.'
        : 'Its figures are not changed here: an approver puts them right in its own form, under Records.';
    finding(
      row,
      isOwnForm ? 'warning' : 'error',
      'entry_quarter',
      `${on} is the quarter this investment is measured from. ${says}`,
      'periodEnd',
    );
    return isOwnForm;
  }
  if (existing.status !== 'record_status.superseded') return true;
  finding(
    row,
    'error',
    'quarter_taken_out',
    `The quarter at ${on} was taken out of the record, and is not put back from a file or a form. Leave this row out.`,
    'periodEnd',
  );
  return false;
}

/* ---- What is shown of it ---- */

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
        label: `${key === AT_ENTRY ? 'Quarter at entry,' : `${label} at`} ${fmtDate(date)}${alike ? '' : ` for ${apartFrom(position, row)}`}`,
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
export function inOneUnit(plan: Plan, row: DraftRow): void {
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
