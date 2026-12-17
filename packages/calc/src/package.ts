import type { TypedCashFlow } from './cashflows.js';
import type { IsoDate } from './dates.js';
import type { Decimal, DecimalInput } from './decimal.js';
import { CalcError, D, ZERO, travels } from './decimal.js';
import { moic } from './multiples.js';
import { flaggedIrr } from './pooled.js';
import type { IrrFlag } from './pooled.js';

/*
 * Report package totals and since-inception figures (docs/08 section 17, decision 0031 S16).
 * The report engine calls these and nothing else works the figures out, so a page, the API, the
 * static preview and a file show one figure. Every answer travels as a decimal string (section
 * 1); sums are exact and nothing is rounded but a multiple and a rate, to the ten places they
 * travel with. A missing input gives a missing result that names the lines it lacks (rule 10):
 * a total is never taken over the lines that have the figure, and never from another quarter.
 */

const DECIMAL = /^-?\d+(?:\.\d+)?$/;
const REFUSED = 'invalid_package_input';

/** A stored figure, or none; anything else is refused by name. */
function figure(value: DecimalInput | null, what: string): Decimal | null {
  if (value === null) return null;
  if (typeof value === 'string' ? !DECIMAL.test(value) : !value.isFinite())
    throw new CalcError(`${what} is not a decimal figure`, REFUSED);
  return D(value);
}

/** Position numbers sorted as a database sorts text, code unit by code unit. */
// The default sort compares UTF-16 code units, which is that order.
const sorted = (refs: readonly string[]): string[] => [...refs].sort();

function unique(refs: readonly string[]): void {
  if (new Set(refs).size !== refs.length)
    throw new CalcError('a position number is given twice', REFUSED);
}

/** The five money columns of a package's line (docs/08 section 7), in the order a page shows them. */
export const PACKAGE_COLUMNS = [
  'beginNav',
  'contributions',
  'distributions',
  'gainLoss',
  'endNav',
] as const;
export type PackageColumn = (typeof PACKAGE_COLUMNS)[number];

/** What 17.1 reads of a line: its number, its vehicle and its five figures as stored. */
export interface PackageTotalLine {
  ref: string;
  vehicleRef: string;
  /** Entered during the quarter: no begin NAV by design, which counts as zero in its total. */
  enteredInPeriod: boolean;
  beginNav: DecimalInput | null;
  contributions: DecimalInput | null;
  distributions: DecimalInput | null;
  gainLoss: DecimalInput | null;
  endNav: DecimalInput | null;
}

/** A total, or none and the lines that lack the figure, by position number. */
export interface PackageTotal {
  value: string | null;
  /** Empty when the total stands; otherwise every line that lacks the figure, in number order. */
  missing: string[];
}

export type PackageColumnTotals = Record<PackageColumn, PackageTotal>;

export interface PackageTotals {
  overall: PackageColumnTotals;
  /** One entry per vehicle of the lines, in the order of the vehicles' references. */
  vehicles: { vehicleRef: string; totals: PackageColumnTotals }[];
}

function total(values: readonly { ref: string; value: Decimal | null }[]): PackageTotal {
  let sum = ZERO;
  const missing: string[] = [];
  for (const { ref, value } of values) {
    if (value === null) missing.push(ref);
    else sum = sum.plus(value);
  }
  return missing.length > 0
    ? { value: null, missing: sorted(missing) }
    : { value: travels(sum), missing: [] };
}

function columnTotals(lines: readonly PackageTotalLine[]): PackageColumnTotals {
  const of = (column: PackageColumn): PackageTotal =>
    total(
      lines.map((line) => {
        const value = figure(line[column], `the ${column} of ${line.ref}`);
        // A line entered during the quarter starts from zero (docs/08 section 7).
        const counted =
          value === null && column === 'beginNav' && line.enteredInPeriod ? ZERO : value;
        return { ref: line.ref, value: counted };
      }),
    );
  return {
    beginNav: of('beginNav'),
    contributions: of('contributions'),
    distributions: of('distributions'),
    gainLoss: of('gainLoss'),
    endNav: of('endNav'),
  };
}

/**
 * 17.1, column totals: the total of each money column over the lines of a package and over the
 * lines of each of its vehicles. A missing figure makes its column's total missing and names the
 * lines that lack it, but for the begin NAV of a line entered during the quarter, which is zero.
 */
export function packageTotals(lines: readonly PackageTotalLine[]): PackageTotals {
  unique(lines.map((line) => line.ref));
  const vehicles = sorted([...new Set(lines.map((line) => line.vehicleRef))]);
  return {
    overall: columnTotals(lines),
    vehicles: vehicles.map((vehicleRef) => ({
      vehicleRef,
      totals: columnTotals(lines.filter((line) => line.vehicleRef === vehicleRef)),
    })),
  };
}

/**
 * 17.3, the client's share: the sum of the stored client lines (each already to the cent), never
 * the share of the total end NAV, so the column adds up as printed. Given one entry per line of
 * the vehicles the client holds a share of, with no NAV where the line has no client line; the
 * total is missing when any is, and names those lines.
 */
export function clientShareTotal(
  lines: readonly { ref: string; nav: DecimalInput | null }[],
): PackageTotal {
  unique(lines.map((line) => line.ref));
  return total(
    lines.map((line) => ({
      ref: line.ref,
      value: figure(line.nav, `the client line of ${line.ref}`),
    })),
  );
}

/** What 17.4 and 17.5 read of a line: its number, its end NAV and its approved flows. */
export interface SinceInceptionLine {
  ref: string;
  endNav: DecimalInput | null;
  /** Every approved flow of the position, in any order, with section 1's signs. */
  flows: readonly TypedCashFlow[];
}

/** Why a multiple is missing: no end NAV (first), or nothing invested. */
export type SinceInceptionReason = 'no_end_nav' | 'nothing_invested';

/** Since inception, as the figures travel. */
export interface SinceInceptionFigures {
  invested: string;
  distributions: string;
  totalValue: string | null;
  grossMoic: string | null;
  moicReason: SinceInceptionReason | null;
  grossIrr: string | null;
  /** Section 2's flag: `no_valuation` with no end NAV, `short_period` under a year, or why no rate. */
  irrFlag: IrrFlag;
  /** The lines with no end NAV, in number order; empty when every line has one. */
  missing: string[];
}

const RECEIVED = new Set(['distribution', 'interest', 'principal', 'recallable']);
const KINDS = new Set([...RECEIVED, 'contribution', 'fee', 'expense']);

function pooled(lines: readonly SinceInceptionLine[], periodEnd: IsoDate): SinceInceptionFigures {
  unique(lines.map((line) => line.ref));
  let invested = ZERO;
  let received = ZERO;
  let end = ZERO;
  const missing: string[] = [];
  const signed: { date: IsoDate; amount: Decimal }[] = [];
  for (const line of lines) {
    const nav = figure(line.endNav, `the end NAV of ${line.ref}`);
    if (nav === null) missing.push(line.ref);
    else end = end.plus(nav);
    for (const flow of line.flows) {
      if (!KINDS.has(flow.kind))
        throw new CalcError(`a flow of ${line.ref} is of no kind section 1 knows`, REFUSED);
      const amount = figure(flow.amount, `a flow of ${line.ref}`);
      if (amount === null) throw new CalcError(`a flow of ${line.ref} has no amount`, REFUSED);
      // Gross figures: a flow after the period end is not known yet; fees and expenses are in neither.
      if (flow.date > periodEnd) continue;
      if (flow.kind === 'contribution') {
        invested = invested.plus(amount.abs());
        signed.push({ date: flow.date, amount: amount.abs().neg() });
      } else if (RECEIVED.has(flow.kind)) {
        received = received.plus(amount.abs());
        signed.push({ date: flow.date, amount: amount.abs() });
      }
    }
  }
  if (missing.length > 0)
    return {
      invested: travels(invested),
      distributions: travels(received),
      totalValue: null,
      grossMoic: null,
      moicReason: 'no_end_nav',
      grossIrr: null,
      irrFlag: 'no_valuation',
      missing: sorted(missing),
    };
  const totalValue = received.plus(end);
  // The end NAV is the last flow, on the period end; a position exited at zero adds none.
  if (!end.isZero()) signed.push({ date: periodEnd, amount: end });
  const { grossIrr, irrFlag } = flaggedIrr(signed, true);
  const multiple = moic(received, end, invested);
  return {
    invested: travels(invested),
    distributions: travels(received),
    totalValue: travels(totalValue),
    grossMoic: travels(multiple),
    moicReason: multiple === null ? 'nothing_invested' : null,
    grossIrr: travels(grossIrr),
    irrFlag,
    missing: [],
  };
}

/**
 * 17.4, since inception, per line: invested and distributions to the period end, total value,
 * gross MOIC and gross IRR with the end NAV as the last flow. With no end NAV the last three are
 * not calculable this quarter; with nothing invested there is no multiple.
 */
export function sinceInception(
  line: SinceInceptionLine,
  periodEnd: IsoDate,
): SinceInceptionFigures {
  return pooled([line], periodEnd);
}

/**
 * 17.5, since inception, in total: the sums over the lines, the multiple of the sums, and the
 * rate of every line's flows pooled with the total end NAV on the period end. Missing, and
 * naming the lines, when any line has no end NAV.
 */
export function sinceInceptionTotal(
  lines: readonly SinceInceptionLine[],
  periodEnd: IsoDate,
): SinceInceptionFigures {
  return pooled(lines, periodEnd);
}
