import {
  D,
  ZERO,
  addMonths,
  alignedQuarterEnd,
  containingQuarterEnd,
  flowKindOf,
  isQuarterEnd,
  latestLocked,
  movedBetween,
  positionValue,
  toCents,
  toDecimalString,
  valueOnDate,
} from '@pb/calc';
import type { Decimal, StatedTotals, TypedCashFlow } from '@pb/calc';
import { STALE_FOOTNOTE, rankMovers } from './qa.js';
import type { QaLine, QaSnapshot } from './qa.js';
import type { Realization } from './words.js';

/*
 * The package snapshot (docs/08 section 7): the lines of a reporting package for one quarter,
 * built from Locked marks, approved cash flows and approved statements of what was paid in and
 * received, and from nothing else. It is the input of the QA rules and, stored on the package,
 * what a later package ties out to. Pure: it reads what it is given and returns the snapshot.
 */

/** One position as the record holds it: only Locked marks, only approved flows and statements. */
export interface PositionRecord {
  /** The position's number. */
  ref: string;
  vehicleRef: string;
  entryDate: string;
  /** The day it was sold; null while it is held. Something may still be owed for it after that. */
  exitDate: string | null;
  /**
   * Its Locked marks, each with its own period end: the date the sponsor closed its books on,
   * which may sit a few days from the calendar quarter end the mark reports for.
   */
  marks: readonly { periodEnd: string; nav: string }[];
  flows: readonly TypedCashFlow[];
  /** What others state was paid in and received (docs/08 section 18). */
  statements: readonly StatedTotals[];
}

export interface SnapshotRequest {
  /** A calendar quarter end. */
  periodEnd: string;
  asOf: string;
  label: 'preliminary' | 'final';
  basis: 'gross' | 'net';
  positions: readonly PositionRecord[];
  /** Each client's ownership share of a vehicle, as a rate between 0 and 1. */
  shares: readonly { clientRef: string; vehicleRef: string; ownershipPct: string }[];
  priorRelease: QaSnapshot['priorRelease'];
  commentary: QaSnapshot['commentary'];
  moversCount: number;
  /**
   * How many days a mark may be dated from a calendar quarter end and still report for it
   * (`priorYearPeriodEndToleranceDays` of config/definitions.json, the tolerance of every
   * quarter match on the platform).
   */
  toleranceDays: number;
}

/** One position as a caller reads it from the record: every version of every mark, every approved flow. */
export interface PositionSource {
  /** The position's number. */
  ref: string;
  vehicleRef: string;
  /**
   * The names on record as the caller reads them: the company, the vehicle that holds the
   * position and the sponsor. The snapshot's figures never read them; buildPackageContent
   * writes them into the content, so a file prints the names its package was approved with.
   */
  companyName: string;
  vehicleName: string;
  sponsorName: string;
  entryDate: string;
  exitDate: string | null;
  /** The versions of its marks in any state; a package reads the Locked ones (docs/18 section 1). */
  valuations: readonly { periodEnd: string; state: string; fairValue: string }[];
  /** Its approved cash flows, each with the stored flow type (the taxonomy code). */
  flows: readonly { date: string; flowType: string; amount: string }[];
  /** The approved statements of what was paid in and received; an empty list when there are none. */
  statements: readonly StatedTotals[];
  /**
   * Its realization outlook on record at generation (`mon.realization_outlook`), read under the
   * preparer's rights as the rest is; null or absent when none is on record. The snapshot's
   * figures never read it; buildPackageContent writes it into the line (decision 0031, D23).
   */
  outlook?: Realization | null | undefined;
}

/**
 * What a package is generated from, as the record holds it. The API reads it from its tables
 * and the static preview from its recordings; both hand it to snapshotRequestOf, so the
 * snapshot is built from one reading of the record whoever generates it.
 */
export interface SnapshotSource {
  /** The package: its client, quarter, as-of date and labels. */
  clientRef: string;
  /** The client's name on record, for the content (buildPackageContent). */
  clientName: string;
  /** A calendar quarter end. */
  periodEnd: string;
  asOf: string;
  label: 'preliminary' | 'final';
  basis: 'gross' | 'net';
  /**
   * The client's commitments: the vehicle of each and the client's ownership share of it, as a
   * rate between 0 and 1; null while no share is on record.
   */
  commitments: readonly { vehicleRef: string; ownershipPct: string | null }[];
  /** The positions the preparer reads; those of a vehicle the client is not committed to are left out. */
  positions: readonly PositionSource[];
  /**
   * Every package released to this client on this basis, in any order: the quarter and version
   * of each, and the lines it showed; null for lines when the stored content cannot be read.
   */
  released: readonly {
    periodEnd: string;
    version: number;
    lines: readonly { ref: string; endNav: string | null }[] | null;
  }[];
  /** Why a begin NAV differs from the last released package, by position number. */
  explanations: Readonly<Record<string, string>>;
  moversCount: number;
  /** `priorYearPeriodEndToleranceDays` of config/definitions.json (SnapshotRequest.toleranceDays). */
  toleranceDays: number;
}

const text = (value: Decimal): string => toDecimalString(value) ?? '0';

/** Order by text, code unit by code unit: the order a database gives ids and ISO dates. */
const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The release a package of a quarter ties to (docs/08 section 7, QA-TIE-01), among the packages
 * released to its client on its basis, in any order: the latest earlier quarter, its highest
 * version; null with no earlier release. snapshotRequestOf ties to this one and to no other.
 * The generate step picks it twice, among the releases on record and among those its preparer
 * reads, and the machine refuses the generation unless both are the same release (decision 0031,
 * "Amended: S11, the prior release"): a release behind a wall the preparer is outside is never
 * passed over for an older one, nor for none.
 */
export function packagePriorRelease<R extends { periodEnd: string; version: number }>(
  released: readonly R[],
  periodEnd: string,
): R | null {
  return released
    .filter((r) => r.periodEnd < periodEnd)
    .reduce<R | null>(
      (best, r) =>
        best === null ||
        r.periodEnd > best.periodEnd ||
        (r.periodEnd === best.periodEnd && r.version > best.version)
          ? r
          : best,
      null,
    );
}

/**
 * The snapshot request of a package, read from the record. Nothing is computed here: the rules
 * that decide what a package may read are applied, and buildPackageSnapshot does the arithmetic.
 *
 *  - A mark counts only when it is Locked (docs/18 section 1) and dated on or before the as-of
 *    date: a sponsor's close a few days after a quarter end is not known before its date. Each
 *    keeps its own date; which quarter it reports for is buildPackageSnapshot's to say.
 *  - A flow counts when it is dated on or before the as-of date, and so does a statement.
 *  - The positions are those of the vehicles the client is committed to.
 *  - The client's share of a vehicle is its ownership on record, in vehicle order; a commitment
 *    with no share on record gives no client line (never a share of zero).
 *  - The prior release is the latest package released for an earlier quarter, its highest
 *    version (packagePriorRelease); the package ties to the end NAV of each line that release
 *    showed. A release whose stored lines cannot be read is no prior release: an older one is
 *    never read in its place. A release its preparer cannot read at all never reaches here: the
 *    generate step refuses first (packagePriorRelease).
 */
export function snapshotRequestOf(source: SnapshotSource): SnapshotRequest {
  const vehicles = new Set(source.commitments.map((c) => c.vehicleRef));
  const positions: PositionRecord[] = source.positions
    .filter((p) => vehicles.has(p.vehicleRef))
    .map((p) => ({
      ref: p.ref,
      vehicleRef: p.vehicleRef,
      entryDate: p.entryDate,
      exitDate: p.exitDate,
      marks: p.valuations
        .filter((v) => v.state === 'Locked' && v.periodEnd <= source.asOf)
        .map((v) => ({ periodEnd: v.periodEnd, nav: v.fairValue })),
      flows: p.flows
        .filter((f) => f.date <= source.asOf)
        .map((f) => ({ date: f.date, kind: flowKindOf(f.flowType), amount: f.amount })),
      statements: p.statements.filter((t) => t.asOf <= source.asOf),
    }));

  const shares = source.commitments
    .map((c, index) => ({ ...c, index }))
    .sort((a, b) => byText(a.vehicleRef, b.vehicleRef) || a.index - b.index)
    .flatMap((c) =>
      c.ownershipPct === null
        ? []
        : [
            {
              clientRef: source.clientRef,
              vehicleRef: c.vehicleRef,
              ownershipPct: c.ownershipPct,
            },
          ],
    );

  const prior = packagePriorRelease(source.released, source.periodEnd);
  // Null with no earlier release, and for one whose stored lines cannot be read.
  const priorLines = prior?.lines ?? null;
  const priorRelease =
    priorLines === null
      ? null
      : {
          endNav: Object.fromEntries(
            priorLines.flatMap((l): [string, string][] =>
              l.endNav === null ? [] : [[l.ref, l.endNav]],
            ),
          ),
          explanations: source.explanations,
        };

  return {
    periodEnd: source.periodEnd,
    asOf: source.asOf,
    label: source.label,
    basis: source.basis,
    positions,
    shares,
    priorRelease,
    commentary: [],
    moversCount: source.moversCount,
    toleranceDays: source.toleranceDays,
  };
}

/** The latest of some ISO dates; null for none. */
const latest = (dates: readonly string[]): string | null =>
  dates.reduce<string | null>((max, d) => (max === null || d > max ? d : max), null);

/** Where a position stands at a quarter end. */
interface Standing {
  /** The day the quarter ends on for it: what moved up to that day is in its line. */
  day: string;
  /** What it is worth then; null when nothing says so. */
  nav: Decimal | null;
  /** The quarter the value is for, and the date of the mark behind it; null for a date with none. */
  reportsFor: string | null;
  markDate: string | null;
  /** What the next quarter starts from: null where a position held then has no mark of its own. */
  nextBegin: Decimal | null;
}

/**
 * Where a position stands at a quarter end (docs/08 section 7). A Locked mark reports for the
 * calendar quarter end it is dated within the tolerance of (alignedQuarterEnd), the rule of the
 * valuation board and the weekly report, so a sponsor that closes its books a few days early or
 * late is marked for the quarter here as it is there.
 *
 * - Held then, it is worth its mark for the quarter, on the day that mark is counted from
 *   (section 2: its own, or that of the first payment for a mark given before it). With none it is
 *   carried at the last mark for an earlier quarter, with the cash since, and the next quarter has
 *   no value to start from. A mark dated from its sale on says nothing of a day before the sale.
 * - Sold by then, it is worth what is still owed (section 2, "After a sale"), on the day of the
 *   mark that says so for the quarter, or on the calendar's quarter end.
 */
function standingAt(
  position: PositionRecord,
  quarterEnd: string,
  asOf: string,
  toleranceDays: number,
): Standing {
  const { flows, statements, exitDate } = position;
  const soldOn = exitDate !== null && exitDate <= quarterEnd ? exitDate : null;
  // Every mark is Locked here (PositionRecord); the rules of @pb/calc read the state they are given.
  const marks = position.marks
    .filter((m) => exitDate === null || soldOn !== null || m.periodEnd < exitDate)
    .map((m) => ({
      periodEnd: m.periodEnd,
      fairValue: m.nav,
      state: 'Locked',
      reportsFor: alignedQuarterEnd(m.periodEnd, toleranceDays),
    }))
    .filter((m) => m.reportsFor <= quarterEnd);
  const mark = latestLocked(marks, asOf);
  const ofTheQuarter = mark !== null && mark.reportsFor === quarterEnd;

  if (soldOn !== null) {
    const day = ofTheQuarter && mark.periodEnd >= soldOn ? mark.periodEnd : quarterEnd;
    const { nav, reported } = positionValue({ flows, statements, marks, exitDate, asOf: day });
    return {
      day,
      nav,
      reportsFor:
        reported !== null
          ? alignedQuarterEnd(reported.date, toleranceDays)
          : nav === null
            ? null
            : quarterEnd,
      markDate: reported?.date ?? null,
      nextBegin: nav,
    };
  }

  if (mark === null)
    return { day: quarterEnd, nav: null, reportsFor: null, markDate: null, nextBegin: null };
  // A deal closed and valued in mid quarter and paid for after the quarter end is paid for in the
  // quarter it closed in, as its mark says.
  const { countedFrom } = valueOnDate(mark, flows, asOf, statements).reported;
  const day = ofTheQuarter || countedFrom > quarterEnd ? countedFrom : quarterEnd;
  const nav = ofTheQuarter ? D(mark.fairValue) : valueOnDate(mark, flows, day, statements).value;
  return {
    day,
    nav,
    reportsFor: mark.reportsFor,
    markDate: mark.periodEnd,
    nextBegin: ofTheQuarter ? nav : null,
  };
}

/**
 * One position's line for the quarter (docs/08 section 7), between the day the quarter before
 * ended on for it and the day this one does (standingAt), so every payment is in one line, once:
 * one between a sponsor's close and the calendar quarter end is in the next quarter's. What was
 * paid in and received between the two days is what the payments on record or the totals of one
 * source say (rule 18.10); where neither does it is null, and so is the gain or loss. A position
 * entered in the quarter starts from nothing, and whatever was paid by the end of it is in its
 * line.
 *
 * Null for a position sold by the start of the quarter when nothing was owed for it then or is
 * now, and nothing is known to have moved.
 */
function lineOf(
  position: PositionRecord,
  periodEnd: string,
  quarterStart: string,
  asOf: string,
  toleranceDays: number,
): QaLine | null {
  const { ref, flows, statements, marks, exitDate } = position;
  const enteredInPeriod = position.entryDate > quarterStart;
  const start = standingAt(position, quarterStart, asOf, toleranceDays);
  const end = standingAt(position, periodEnd, asOf, toleranceDays);
  const begin = enteredInPeriod ? null : start.nextBegin;
  const moved = movedBetween(
    {
      flows,
      statements,
      exitDate,
      marks: marks.map((m) => ({ periodEnd: m.periodEnd, fairValue: m.nav, state: 'Locked' })),
    },
    enteredInPeriod ? null : start.day,
    end.day,
  );

  if (exitDate !== null && exitDate <= quarterStart) {
    // A value that is not known counts as owed: the line is where that is said.
    const owed = [start.nav, end.nav].some((nav) => !nav?.isZero());
    const cash = [moved.paidIn, moved.received].some((a) => a !== null && !a.isZero());
    if (!owed && !cash) return null;
  }

  const base = enteredInPeriod ? ZERO : begin;
  const gainLoss =
    end.nav === null || base === null || moved.paidIn === null || moved.received === null
      ? null
      : end.nav.minus(base).minus(moved.paidIn).plus(moved.received);

  const inQuarter = (date: string): boolean =>
    (enteredInPeriod || date > start.day) && date <= end.day;
  const figureDates = [
    // The date of the mark behind the end NAV; the quarter end where nothing is owed any more.
    ...[end.markDate ?? end.reportsFor, begin === null ? null : start.markDate].filter(
      (date) => date !== null,
    ),
    ...flows.map((f) => f.date).filter(inQuarter),
    ...statements.map((t) => t.asOf).filter(inQuarter),
  ];

  return {
    ref,
    enteredInPeriod,
    beginNav: begin === null ? null : text(begin),
    contributions: moved.paidIn === null ? null : text(moved.paidIn),
    distributions: moved.received === null ? null : text(moved.received),
    gainLoss: gainLoss === null ? null : text(gainLoss),
    endNav: end.nav === null ? null : text(end.nav),
    endNavPeriodEnd: end.reportsFor,
    endNavMarkDate: end.markDate,
    recordedQuarterStartNav: start.nextBegin === null ? null : text(start.nextBegin),
    latestFigureDate: latest(figureDates),
  };
}

/** The end of the quarter before the one that ends on periodEnd: where a package's quarter starts. */
const quarterStartOf = (periodEnd: string): string =>
  containingQuarterEnd(addMonths(periodEnd, -3));

/**
 * How many positions a package is generated from (decision 0031 S11): every position of the
 * vehicles the client is committed to that was entered by the quarter end, whether it was sold
 * since or not. A sold one can still have a line, for what is owed or came in late, and only its
 * record says so; so a preparer who does not read every one of them, sold long ago or not, is
 * refused. The generate step gives the count of the preparer's own read to
 * pb.client_position_counts, which counts the whole book by the same rule (migration 0056) and
 * answers whether the two are equal, never the number.
 */
export function packagePositionCount(source: {
  periodEnd: string;
  commitments: readonly { vehicleRef: string }[];
  /** What the rule reads of a position: a source's positions, or the book's own rows. */
  positions: readonly Pick<PositionSource, 'ref' | 'vehicleRef' | 'entryDate'>[];
}): number {
  const vehicles = new Set(source.commitments.map((c) => c.vehicleRef));
  const entered = source.positions.filter(
    (p) => vehicles.has(p.vehicleRef) && p.entryDate <= source.periodEnd,
  );
  return new Set(entered.map((p) => p.ref)).size;
}

/** The snapshot of one package: its lines, movers, footnotes and client lines, ready for the QA rules. */
export function buildPackageSnapshot(request: SnapshotRequest): QaSnapshot {
  const { periodEnd, asOf } = request;
  if (!isQuarterEnd(periodEnd))
    throw new Error(`a package period is a quarter end, not ${periodEnd}`);
  if (asOf < periodEnd)
    throw new Error(`the as-of date ${asOf} is before the period end ${periodEnd}`);
  const { toleranceDays } = request;
  if (!Number.isInteger(toleranceDays) || toleranceDays < 0)
    throw new Error(`the period end tolerance is a whole number of days, not ${toleranceDays}`);
  const quarterStart = quarterStartOf(periodEnd);

  const seen = new Set<string>();
  for (const p of request.positions) {
    if (seen.has(p.ref)) throw new Error(`two positions carry the number ${p.ref}`);
    seen.add(p.ref);
  }

  const lines = request.positions
    .filter((p) => p.entryDate <= periodEnd)
    .sort((a, b) => byText(a.ref, b.ref))
    .flatMap((p) => lineOf(p, periodEnd, quarterStart, asOf, toleranceDays) ?? []);

  const footnotes = lines
    .filter((l) => l.endNav !== null && l.endNavPeriodEnd !== null && l.endNavPeriodEnd < periodEnd)
    .map((l) => ({ ref: l.ref, code: STALE_FOOTNOTE }));

  const vehicleOf = new Map(request.positions.map((p) => [p.ref, p.vehicleRef]));
  const clientLines = request.shares.flatMap((share) =>
    lines.flatMap((line) =>
      line.endNav === null || vehicleOf.get(line.ref) !== share.vehicleRef
        ? []
        : [
            {
              clientRef: share.clientRef,
              ref: line.ref,
              ownershipPct: share.ownershipPct,
              // Dollars to the cent, rounded half up once, where the figure is written
              // (decision 0031, D16): the content, its hash and the file hold the same figure.
              nav: text(toCents(D(line.endNav).times(share.ownershipPct))),
            },
          ],
    ),
  );

  return {
    periodEnd,
    asOf,
    status: request.label,
    basis: request.basis,
    lines,
    movers: rankMovers(lines, request.moversCount),
    commentary: request.commentary,
    footnotes,
    clientLines,
    priorRelease: request.priorRelease,
  };
}
