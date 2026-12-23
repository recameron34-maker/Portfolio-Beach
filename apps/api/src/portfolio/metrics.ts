import {
  CALC_VERSION,
  D,
  ZERO,
  alignedQuarterEnd,
  containingQuarterEnd,
  currentYield,
  ebitdaMargin,
  evToEbitda,
  flowKindOf,
  holdingPeriodYears,
  interestCoverage,
  latestPeriod,
  latestQuarterEndOnOrBefore,
  leverageThroughTranche,
  loanToValue,
  netDebtToEbitda,
  nextQuarterEnd,
  multiplesOnDate,
  pooledFigures,
  pooledMultipleFigures,
  pooledOnDate,
  positionOnDate,
  positionValue,
  reportedAsItTravels,
  poolCoverage,
  sameQuarterPriorYear,
  statedAsItTravels,
  toDecimalString,
  yoyGrowth,
} from '@pb/calc';
import type {
  IrrFlag,
  PaymentsBasis,
  PositionOnDate,
  PositionOnDateInput,
  ReportedFacts,
  StatedFacts,
  StatedTotals,
  TypedCashFlow,
} from '@pb/calc';
import type { PooledMetrics, SeriesPoint } from '@pb/contracts';

export interface FlowRow {
  flowDate: string;
  flowType: string;
  amount: string;
}

export interface ValuationRow {
  periodEnd: string;
  version: number;
  state: string;
  fairValue: string;
  method: string;
}

/** What a schedule or a statement says of a position, with the part of it that was sold that day. */
export type SaidOfPosition = StatedTotals & { shareSold?: string | null };

/** What the figures of a position are worked out from. */
export interface PositionInput {
  /** Its approved cash flows. */
  flows: readonly FlowRow[];
  /** What schedules and capital account statements say was paid in and received (docs/08 section 18). */
  statements: readonly SaidOfPosition[];
  valuations: readonly ValuationRow[];
  /** The day it was sold; from then on its value is what is still owed (docs/08 section 2). */
  exitDate: string | null;
}

/** The same with the day it was entered. */
export interface DatedPosition extends PositionInput {
  entryDate: string;
  /** `stated` when a person or a file gave the entry date, `first_on_record` when it is only the first date known. */
  entryDateBasis: string;
}

export interface PositionMetrics {
  /** The day the position was bought where that is known, otherwise the first day the record knows of it. */
  entryDate: string;
  entryDateKnown: boolean;
  invested: string | null;
  distributions: string | null;
  /** How the payments behind the figures are known (docs/08 section 18). */
  payments: PaymentsBasis;
  /** What a statement says of them, whether the figures rest on it or the record holds it. */
  stated: StatedFacts | null;
  /** The value on the as-of date: the latest Locked mark brought to it by the cash since. For a
   * sold position it is what is still owed. */
  nav: string | null;
  /** The date of that mark. */
  navDate: string | null;
  /** That mark and what moved since; null while there is none, and once nothing is owed after a sale. */
  reported: ReportedFacts | null;
  grossMoic: string | null;
  grossIrr: string | null;
  /** no_valuation: something still held has no Locked mark, so there is no terminal value. */
  irrFlag: IrrFlag;
  /**
   * First contribution to the exit (realized) or the as-of date (held), in 365-day years (docs/08
   * section 2); from the entry date as it was given where the payments are not all on record.
   */
  holdingPeriodYears: string | null;
  calcVersion: string;
}

/** The figures of a position without its return, for a page that shows none. */
export type PositionFigures = Omit<PositionMetrics, 'grossIrr' | 'irrFlag'>;

/** Decimal to the contract's decimal string (@pb/calc toDecimalString); null stays null. */
export const str = toDecimalString;

/*
 * A position stands in its own row, in the total and in every cut of it, and each asks what it came
 * to on the date. Its payments are read once and its figures worked out once for each date. Both
 * are kept with the lists as they were loaded, so for as long as a request holds those, and what a
 * figure was worked out from is frozen: none is kept that its record has outgrown.
 */
const typedOf = new WeakMap<readonly FlowRow[], readonly TypedCashFlow[]>();
const workedOut = new WeakMap<
  readonly TypedCashFlow[],
  { from: PositionOnDateInput; held: PositionOnDate }[]
>();

/** Approved flows as the calculation library reads them. */
export function typedFlows(flows: readonly FlowRow[]): readonly TypedCashFlow[] {
  const kept = typedOf.get(flows);
  if (kept !== undefined) return kept;
  const typed = Object.freeze(
    flows.map((f) => ({ date: f.flowDate, kind: flowKindOf(f.flowType), amount: D(f.amount) })),
  );
  typedOf.set(Object.freeze(flows), typed);
  return typed;
}

function workOutOnce(from: PositionOnDateInput): PositionOnDate {
  const kept = workedOut.get(from.flows) ?? [];
  const keys = Object.keys(from) as (keyof PositionOnDateInput)[];
  const same = kept.find((one) => keys.every((key) => one.from[key] === from[key]));
  if (same !== undefined) return same.held;
  const held = positionOnDate(from);
  Object.freeze(from.marks);
  Object.freeze(from.statements);
  workedOut.set(from.flows, [...kept, { from, held }]);
  return held;
}

/** A position's payments and its value on the as-of date (docs/08 sections 2 and 18). */
export const onDate = (p: PositionInput, asOf: string): PositionOnDate =>
  workOutOnce({
    flows: typedFlows(p.flows),
    statements: p.statements,
    marks: p.valuations,
    asOf,
    exitDate: p.exitDate,
  });

/** The entry date as a person or a file gave it; null while it is only the first date known. */
export const statedEntryDate = ({
  entryDate,
  entryDateBasis,
}: Pick<DatedPosition, 'entryDate' | 'entryDateBasis'>): string | null =>
  entryDateBasis === 'stated' ? entryDate : null;

/**
 * The day a holding period starts: the first contribution, while every one is on record. Where
 * some are not, the first one on record is not the first there was, and the entry date counts if
 * somebody stated it.
 */
const heldSince = (p: DatedPosition, held: PositionOnDate): string | null =>
  held.totals.firstContributionDate ?? (held.payments === 'dated' ? null : statedEntryDate(p));

/**
 * The day a position was bought (docs/08 rule 18.8): as a person or a file gave it, otherwise the
 * day of the first payment, which the record shows only while every payment is on it. A fee may
 * have been paid before the first contribution.
 */
function entryOf(
  p: DatedPosition,
  held: PositionOnDate,
): Pick<PositionMetrics, 'entryDate' | 'entryDateKnown'> {
  const paid = held.totals.firstContributionDate;
  const first =
    paid === null
      ? null
      : p.flows.reduce((day, { flowDate }) => (flowDate < day ? flowDate : day), paid);
  const known = p.entryDateBasis === 'stated' ? p.entryDate : first;
  return { entryDate: known ?? p.entryDate, entryDateKnown: known !== null };
}

/** Whether the record, as it is on a date, says when a position was bought. */
export const isEntryDateKnown = (p: DatedPosition, asOf: string): boolean =>
  p.entryDateBasis === 'stated' || entryOf(p, onDate(p, asOf)).entryDateKnown;

/**
 * Gross deal-level metrics from what was paid in and received and the latest Locked valuation
 * (docs/08 sections 2 and 18): a pool of this one position, so a position and every view that
 * pools it answer by one rule.
 */
export function positionMetrics(position: DatedPosition, asOf: string): PositionMetrics {
  const { grossIrr, irrFlag } = pooledFigures(pooledOnDate([onDate(position, asOf)]));
  return { ...positionFigures(position, asOf), grossIrr, irrFlag };
}

/** The same without the return, which costs more to work out than all the rest. */
export function positionFigures(position: DatedPosition, asOf: string): PositionFigures {
  const held = onDate(position, asOf);
  const { invested, distributions, nav, grossMoic } = pooledMultipleFigures(
    multiplesOnDate([held]),
  );
  return {
    ...entryOf(position, held),
    invested,
    distributions,
    payments: held.payments,
    stated: statedAsItTravels(held.stated),
    nav,
    navDate: held.reported?.date ?? null,
    reported: reportedAsItTravels(held.reported),
    grossMoic,
    holdingPeriodYears: str(
      holdingPeriodYears(
        heldSince(position, held),
        position.exitDate !== null && position.exitDate < asOf ? position.exitDate : asOf,
      ),
    ),
    calcVersion: CALC_VERSION,
  };
}

export interface OperatingRow {
  periodEnd: string;
  status: string;
  isEntrySnapshot: boolean;
  revenueLtm: string | null;
  ebitdaLtm: string | null;
  ev: string | null;
  netDebt: string | null;
}

/** One quarter's approved figures and the ratios docs/08 section 4 derives from them. */
export interface OperatingPeriod {
  periodEnd: string;
  revenueLtm: string | null;
  ebitdaLtm: string | null;
  ev: string | null;
  netDebt: string | null;
  evToEbitda: string | null;
  netDebtToEbitda: string | null;
  ebitdaMargin: string | null;
}

export interface OperatingView extends OperatingPeriod {
  revenueYoy: string | null;
  ebitdaYoy: string | null;
  /** The same fiscal quarter one year earlier, exactly (docs/08 section 5); null when not on record. */
  priorYear: OperatingPeriod | null;
}

function periodFigures(row: OperatingRow): OperatingPeriod {
  const ev = row.ev === null ? null : D(row.ev);
  return {
    periodEnd: row.periodEnd,
    revenueLtm: row.revenueLtm,
    ebitdaLtm: row.ebitdaLtm,
    ev: row.ev,
    netDebt: row.netDebt,
    evToEbitda: ev === null ? null : str(evToEbitda(ev, row.ebitdaLtm)),
    netDebtToEbitda: row.netDebt === null ? null : str(netDebtToEbitda(row.netDebt, row.ebitdaLtm)),
    ebitdaMargin: row.ebitdaLtm === null ? null : str(ebitdaMargin(row.ebitdaLtm, row.revenueLtm)),
  };
}

/**
 * Latest approved quarter with its ratios, the growth against the same quarter a year earlier
 * and that quarter's own figures (docs/08 sections 4 and 5); the prior year is the exact match
 * or nothing, never the nearest quarter.
 */
export function operatingView(
  rows: readonly OperatingRow[],
  asOf: string,
  priorYearToleranceDays: number,
): OperatingView | null {
  const mapped = rows.map((r) => ({ ...r, status: r.status.replace('record_status.', '') }));
  const latest = latestPeriod(mapped, asOf);
  if (latest === null) return null;
  const prior = sameQuarterPriorYear(
    mapped.filter((r) => r.status === 'approved'),
    latest.periodEnd,
    { toleranceDays: priorYearToleranceDays },
  );
  return {
    ...periodFigures(latest),
    revenueYoy: str(yoyGrowth(latest.revenueLtm, prior?.revenueLtm ?? null)),
    ebitdaYoy: str(yoyGrowth(latest.ebitdaLtm, prior?.ebitdaLtm ?? null)),
    priorYear: prior === null ? null : periodFigures(prior),
  };
}

export interface CreditRow {
  periodEnd: string;
  status: string;
  isEntrySnapshot: boolean;
  parValue: string | null;
  fairValue: string | null;
  ebitdaLtm: string | null;
  cashInterestExpenseLtm: string | null;
  netDebtThroughTranche: string | null;
  ev: string | null;
  covenantStatus: string | null;
  paymentStatus: string | null;
}

export interface CreditView {
  periodEnd: string;
  parValue: string | null;
  fairValue: string | null;
  currentYield: string | null;
  interestCoverage: string | null;
  leverageThroughTranche: string | null;
  loanToValue: string | null;
  covenantStatus: string | null;
  paymentStatus: string | null;
}

export function creditView(
  rows: readonly CreditRow[],
  cashCoupon: string,
  asOf: string,
): CreditView | null {
  const mapped = rows.map((r) => ({ ...r, status: r.status.replace('record_status.', '') }));
  const latest = latestPeriod(mapped, asOf);
  if (latest === null) return null;
  return {
    periodEnd: latest.periodEnd,
    parValue: latest.parValue,
    fairValue: latest.fairValue,
    currentYield:
      latest.parValue === null || latest.fairValue === null
        ? null
        : str(currentYield(cashCoupon, latest.parValue, latest.fairValue)),
    interestCoverage: str(interestCoverage(latest.ebitdaLtm, latest.cashInterestExpenseLtm)),
    leverageThroughTranche:
      latest.netDebtThroughTranche === null
        ? null
        : str(leverageThroughTranche(latest.netDebtThroughTranche, latest.ebitdaLtm)),
    loanToValue:
      latest.netDebtThroughTranche === null
        ? null
        : str(loanToValue(latest.netDebtThroughTranche, latest.ev)),
    covenantStatus: latest.covenantStatus,
    paymentStatus: latest.paymentStatus,
  };
}

/**
 * Pooled gross metrics over a set of positions (vehicle, sponsor, client slice, whole portfolio):
 * what was paid in and received and the value on the as-of date, summed, and one IRR over what
 * each position's own IRR runs over, each value on its own date (docs/08 sections 2 and 3).
 * Pooled flows can change sign more than once, so the IRR flag matters. Never a JS number for
 * money.
 *
 * A set with no position at all (the primary program, a sponsor the caller holds nothing with, a
 * reader behind every wall) has nothing to pool: every figure is null, never 0, and the IRR flag
 * says why (docs/06 section 3). One held position with no Locked mark leaves the pool without a
 * NAV, a MOIC and an IRR (CLAUDE.md rule 10), and one whose payments are not known leaves it
 * without what was paid in, what was received and every multiple; `coverage` says how many
 * positions leave what open and what the others come to (docs/08 section 18). The rule is
 * pooledOnDate of @pb/calc, and the value creation cohorts pool by its pooledReturns too, so every
 * view that pools gets its answer there.
 */
export function pooledPositionMetrics(
  positions: readonly PositionInput[],
  asOf: string,
): PooledMetrics {
  const held = positions.map((p) => onDate(p, asOf));
  return { ...pooledFigures(pooledOnDate(held)), coverage: poolCoverage(held) };
}

/**
 * A mark of the day of a sale or later is read from the sale on, and not on a day before it; nor is
 * the one of a day on which a part was sold, which is what was left of it then (docs/08 rule 27.2).
 */
const readsBy = (
  mark: ValuationRow,
  { exitDate, partDays }: { exitDate: string | null; partDays: ReadonlySet<string> },
  day: string,
): boolean =>
  mark.periodEnd <= day ||
  ((exitDate === null || exitDate <= day || mark.periodEnd < exitDate) &&
    !partDays.has(mark.periodEnd));

const partDaysOf = (statements: readonly SaidOfPosition[]): ReadonlySet<string> =>
  new Set(statements.filter((said) => (said.shareSold ?? null) !== null).map(({ asOf }) => asOf));

export interface NavSeriesOptions {
  /** How many of the latest points to keep (definitions.analytics.navSeriesQuarters). */
  quarters: number;
  /** How far a period end may sit from its calendar quarter end (definitions.priorYearPeriodEndToleranceDays). */
  toleranceDays: number;
}

/**
 * NAV at each calendar quarter end, oldest first, the latest `quarters` points: the NAV date rule
 * (docs/03 section 4) applied at every quarter end, the one NAV series rule for every view that
 * charts NAV by quarter (analytics, vehicle detail).
 *
 * Every position entered by a quarter end counts at its latest Locked mark reporting for that
 * quarter or an earlier one, brought to the quarter end by the cash since, and one sold by then at
 * what was still owed (positionValue). A mark within `toleranceDays` of a calendar quarter end reports
 * for it (alignedQuarterEnd, the prior-year tolerance of docs/08 section 5), so a sponsor closing
 * its books a few days early or late lands on the quarter; a mark further from any quarter end
 * reports from the next one. A position whose sponsor missed a quarter is carried at its earlier
 * mark and the cash since, as the NAV tiles carry it, so a missing mark never shows as a fall and
 * the last point of a quarter end is the tile. A mark dated on or after a sale says what was owed
 * from then on, so a quarter end before the sale does not read it. A quarter end at which a
 * position has no value is not calculable (null), never a partial sum (CLAUDE.md rule 10). Nor is
 * one before the first day on record of a position nobody says when it was bought (docs/08 rule
 * 18.8): it may have been held then. Only marks dated on or before the as-of date count, and the
 * series ends at the last quarter end on or before it.
 */
export function lockedNavSeries(
  positions: readonly DatedPosition[],
  asOf: string,
  options: NavSeriesOptions,
): SeriesPoint[] {
  if (options.quarters === 0) return [];
  const last = latestQuarterEndOnOrBefore(asOf);
  const marked = positions.map((p) => ({
    p,
    entryDateKnown: isEntryDateKnown(p, asOf),
    sold: { exitDate: p.exitDate, partDays: partDaysOf(p.statements) },
    flows: typedFlows(p.flows),
    marks: p.valuations
      .filter((v) => v.state === 'Locked' && v.periodEnd <= asOf)
      .map((v) => ({ v, reportsFor: alignedQuarterEnd(v.periodEnd, options.toleranceDays) })),
  }));
  let first: string | null = null;
  for (const { marks } of marked)
    for (const { reportsFor } of marks)
      if (first === null || reportsFor < first) first = reportsFor;
  if (first === null) return [];
  const quarterEnds: string[] = [];
  for (let q = containingQuarterEnd(first); q <= last; q = nextQuarterEnd(q)) quarterEnds.push(q);
  return quarterEnds.slice(-options.quarters).map((periodEnd) => {
    let total = ZERO;
    for (const { p, entryDateKnown, sold, flows, marks } of marked) {
      const { entryDate, exitDate, statements } = p;
      if (entryDate > periodEnd && entryDateKnown) continue;
      const known = marks
        .filter(({ v, reportsFor }) => reportsFor <= periodEnd && readsBy(v, sold, periodEnd))
        .map(({ v }) => v);
      // A mark given a few days late is read on its own day: it holds the cash up to then.
      const asOf = known.reduce((day, v) => (v.periodEnd > day ? v.periodEnd : day), periodEnd);
      const { nav } = positionValue({ flows, statements, marks: known, exitDate, asOf });
      if (nav === null) return { periodEnd, value: null };
      total = total.plus(nav);
    }
    return { periodEnd, value: str(total) };
  });
}
