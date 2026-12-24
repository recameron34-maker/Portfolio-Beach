import {
  D,
  ZERO,
  addMonths,
  alignedQuarterEnd,
  containingQuarterEnd,
  flowKindOf,
  isQuarterEnd,
  laterOf,
  lockedNear,
  movedBetween,
  movedInCurrency,
  positionValue,
  toCents,
  toDecimalString,
} from '@pb/calc';
import type { Decimal, Exchange, PositionOnDateInput, StatedTotals, TypedCashFlow } from '@pb/calc';
import { figuresIn, hasEndNav } from './exchange.js';
import type { FiguresInCurrency } from './exchange.js';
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
  /** The day it was entered; where nobody gave that, the first day the record knows of it. */
  entryDate: string;
  /** Whether that is the day it was entered. */
  entryDateKnown: boolean;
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
  /** What puts its amounts into the currency of the package; absent where they are in it. */
  exchange?: Exchange | undefined;
}

export interface SnapshotRequest {
  /** A calendar quarter end. */
  periodEnd: string;
  asOf: string;
  label: 'preliminary' | 'final';
  basis: 'gross' | 'net';
  positions: readonly PositionRecord[];
  /** The currency of the package, where it has to be named (QaSnapshot.currency). */
  currency?: string | undefined;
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
  /** The currency it is kept in; absent for the book's. */
  currency?: string | undefined;
  /** As PositionRecord has them. */
  entryDate: string;
  entryDateKnown: boolean;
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
   * The currency of the package and that of the book, and what puts an amount into the first
   * (docs/08 rules 19.2 and 19.8). Absent where every amount is in the book's.
   */
  currency?:
    { package: string; book: string; exchangeFrom: (currency: string) => Exchange } | undefined;
  /**
   * Every package released to this client on this basis, in any order: the quarter and version
   * of each, and the lines it showed; null for lines when the stored content cannot be read. Its
   * currency as its content names it: absent for the book's.
   */
  released: readonly {
    periodEnd: string;
    version: number;
    lines: readonly { ref: string; endNav: string | null }[] | null;
    currency?: string | undefined;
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
 *    generate step refuses first (packagePriorRelease). One in another currency than this package
 *    says so, since its figures cannot be set against this one's.
 *  - A position kept in another currency than the package's brings what puts it into that one. The
 *    package names its currency where it is not the book's, or where a position or the last release
 *    is in another; one that is all in the book's says nothing of any, as every one before did.
 */
export function snapshotRequestOf(source: SnapshotSource): SnapshotRequest {
  const vehicles = new Set(source.commitments.map((c) => c.vehicleRef));
  const held = source.positions.filter((p) => vehicles.has(p.vehicleRef));
  const money = source.currency;
  const currencyOf = (named: string | undefined): string | undefined => named ?? money?.book;
  const isConverted = (p: PositionSource): boolean =>
    money !== undefined && currencyOf(p.currency) !== money.package;
  const positions: PositionRecord[] = held.map((p) => ({
    ref: p.ref,
    vehicleRef: p.vehicleRef,
    entryDate: p.entryDate,
    entryDateKnown: p.entryDateKnown,
    exitDate: p.exitDate,
    marks: p.valuations
      .filter((v) => v.state === 'Locked' && v.periodEnd <= source.asOf)
      .map((v) => ({ periodEnd: v.periodEnd, nav: v.fairValue })),
    flows: p.flows
      .filter((f) => f.date <= source.asOf)
      .map((f) => ({ date: f.date, kind: flowKindOf(f.flowType), amount: f.amount })),
    statements: p.statements.filter((t) => t.asOf <= source.asOf),
    ...(isConverted(p) ? { exchange: money!.exchangeFrom(currencyOf(p.currency)!) } : {}),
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
  const priorCurrency = currencyOf(prior?.currency);
  const isPriorInAnother =
    money !== undefined && priorLines !== null && priorCurrency !== money.package;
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
          ...(isPriorInAnother ? { currency: priorCurrency } : {}),
        };
  const isNamed =
    money !== undefined &&
    (money.package !== money.book || isPriorInAnother || held.some(isConverted));

  return {
    periodEnd: source.periodEnd,
    asOf: source.asOf,
    label: source.label,
    basis: source.basis,
    ...(isNamed ? { currency: money.package } : {}),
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

/** What the value rules of @pb/calc read of a position. */
type Valued = Omit<PositionOnDateInput, 'asOf'>;

/** Where a position stands at a quarter end. */
interface Standing {
  /** The day the quarter ends on for it: its value is of that day, and so is the end of its line. */
  day: string;
  /** What it is worth then; null when nothing says so. */
  nav: Decimal | null;
  /** The last day a payment that the value holds can be dated: that day, or later if it was counted ahead. */
  upTo: string;
  /** The quarter the value is for, and the date of the mark behind it; null for a date with none. */
  reportsFor: string | null;
  markDate: string | null;
  /** What the next quarter starts from; null where the record does not say. */
  nextBegin: Decimal | null;
}

/**
 * Where a position stands at a quarter end (docs/08 section 7): its value on the day the quarter
 * ends on for it, by the rule of every page (section 2). A Locked mark reports for the calendar
 * quarter end it is dated within the tolerance of (lockedNear), the rule of the valuation board and
 * the weekly report, so a sponsor that closes its books a few days early or late is marked for the
 * quarter here as it is there. A mark dated from a sale on says nothing of a day before it.
 *
 * - Held then, the quarter ends on the date of its own mark. With none it ends on the calendar's,
 *   the last mark is brought on to it, and the next quarter has no value to start from.
 * - Sold by then, it ends on the calendar's quarter end, or on the later date of the mark that says
 *   what is still owed for the quarter. The next one starts from what is, unless what the sale
 *   brought is not on record.
 */
function standingAt(position: Valued, quarterEnd: string, toleranceDays: number): Standing {
  const { exitDate, marks } = position;
  const isSold = exitDate !== null && exitDate <= quarterEnd;
  const own = lockedNear(
    marks.filter((m) => isSold === (exitDate !== null && m.periodEnd >= exitDate)),
    quarterEnd,
    toleranceDays,
  );
  const closed = own?.periodEnd ?? quarterEnd;
  const day = isSold ? laterOf(closed, quarterEnd) : closed;
  const { nav, reported, holds, proceedsMissing } = positionValue({ ...position, asOf: day });
  const isNoStart = isSold ? proceedsMissing : own === null;
  return {
    day,
    nav,
    upTo: laterOf(holds.paidIn, holds.received),
    // Nothing owed any more is a value for the quarter itself.
    reportsFor:
      reported !== null
        ? alignedQuarterEnd(reported.date, toleranceDays)
        : nav === null
          ? null
          : quarterEnd,
    markDate: reported?.date ?? null,
    nextBegin: isNoStart ? null : nav,
  };
}

/**
 * One position's line for the quarter (docs/08 section 7), between the day the quarter before
 * ended on for it and the day this one does (standingAt), so every payment is in one line, once:
 * one between a sponsor's close and the calendar quarter end is in the next quarter's. What was
 * paid in and received between the two values is what the payments on record or the totals of one
 * source say (rule 18.10); where neither does it is null, and so is the gain or loss. A position
 * entered in the quarter starts from nothing, and whatever was paid by the end of it is in its
 * line. One the record first knows of in the quarter, with no word on when it was entered, was
 * not: what it was worth and what moved before that day is not known.
 *
 * Null for a position sold by the start of the quarter when nothing was owed for it then or is
 * now, and nothing is seen to have moved. Money that did, though nobody can say how much of it in
 * this quarter, has a line with its amount open. One the last release showed a value for
 * (`wasCarried`) has a line all the same: it is where that value is seen to be gone, and explained.
 */
function lineOf(
  position: PositionRecord,
  periodEnd: string,
  quarterStart: string,
  toleranceDays: number,
  wasCarried: boolean,
): QaLine | null {
  const { ref, flows, statements, exitDate } = position;
  // Every mark is Locked here (PositionRecord); the rules read the state they are given.
  const marks = position.marks.map((m) => ({ ...m, fairValue: m.nav, state: 'Locked' }));
  const valued = { flows, statements, exitDate, marks };
  const enteredInPeriod = position.entryDateKnown && position.entryDate > quarterStart;
  const start = standingAt(valued, quarterStart, toleranceDays);
  const end = standingAt(valued, periodEnd, toleranceDays);
  const from = enteredInPeriod ? null : start.day;
  const moved = movedBetween(valued, from, end.day);

  if (exitDate !== null && exitDate <= quarterStart && !wasCarried) {
    // A value that is not known counts as owed: the line is where that is said.
    const isOwed = [start.nav, end.nav].some((nav) => !nav?.isZero());
    if (!isOwed && !moved.hasMoved) return null;
  }

  const begin = enteredInPeriod ? null : start.nextBegin;
  // The amounts in the currency of the package. Which there are, what a value is and what moved is
  // told in the position's own; each value takes the rate of the day of the mark behind it.
  const { exchange } = position;
  const dayOf = (standing: Standing): string => standing.markDate ?? standing.day;
  const shown: Omit<FiguresInCurrency, 'exchange'> & Partial<FiguresInCurrency> =
    exchange === undefined
      ? { begin, paidIn: moved.paidIn, received: moved.received, end: end.nav }
      : figuresIn(
          {
            begin: begin === null ? null : { nav: begin, day: dayOf(start) },
            end: end.nav === null ? null : { nav: end.nav, day: dayOf(end) },
            startsFromNothing: enteredInPeriod,
          },
          movedInCurrency(valued, from, end.day, exchange),
          exchange,
        );
  const base = enteredInPeriod ? ZERO : shown.begin;
  const gainLoss =
    shown.end === null || base === null || shown.paidIn === null || shown.received === null
      ? null
      : shown.end.minus(base).minus(shown.paidIn).plus(shown.received);

  const isInLine = (date: string): boolean =>
    (enteredInPeriod || date > start.day) && date <= end.upTo;
  const figureDates = [
    // The date of the mark behind the end NAV; the quarter end where nothing is owed any more.
    ...[end.markDate ?? end.reportsFor, begin === null ? null : start.markDate].filter(
      (date) => date !== null,
    ),
    ...[...flows.map((f) => f.date), ...statements.map((t) => t.asOf)].filter(isInLine),
  ];

  const written = (amount: Decimal | null): string | null =>
    amount === null ? null : text(amount);
  return {
    ref,
    enteredInPeriod,
    beginNav: written(shown.begin),
    contributions: written(shown.paidIn),
    distributions: written(shown.received),
    gainLoss: written(gainLoss),
    endNav: written(shown.end),
    endNavPeriodEnd: end.reportsFor,
    endNavMarkDate: end.markDate,
    // What a position entered in the quarter was worth before it is no part of its line, and is not
    // asked a rate for.
    recordedQuarterStartNav: written(exchange === undefined ? start.nextBegin : shown.begin),
    latestFigureDate: latest(figureDates),
    ...(shown.exchange === undefined ? {} : { exchange: shown.exchange }),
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

  const lastNav = request.priorRelease?.endNav ?? {};
  const wasCarried = (ref: string): boolean => !D(lastNav[ref] ?? ZERO).isZero();
  const lines = request.positions
    .filter((p) => p.entryDate <= periodEnd)
    .sort((a, b) => byText(a.ref, b.ref))
    .flatMap((p) => lineOf(p, periodEnd, quarterStart, toleranceDays, wasCarried(p.ref)) ?? []);

  const footnotes = lines
    .filter((l) => hasEndNav(l) && l.endNavPeriodEnd !== null && l.endNavPeriodEnd < periodEnd)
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
    ...(request.currency === undefined ? {} : { currency: request.currency }),
    lines,
    movers: rankMovers(lines, request.moversCount),
    commentary: request.commentary,
    footnotes,
    clientLines,
    priorRelease: request.priorRelease,
  };
}
