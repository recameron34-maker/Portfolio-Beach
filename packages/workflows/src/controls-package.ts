import type { TransitionResult } from './machine.js';
import type { ReportingPackageCommand, ReportingPackageState } from './machines.js';
import {
  PACKAGE_POSITIONS_UNREAD,
  PACKAGE_PRIOR_RELEASE_UNREAD,
  reportingPackageMachine,
} from './machines.js';

/*
 * What the reporting package machine reads beyond the state and the roles (docs/18 section 5),
 * written once for the API and the static preview: who prepared a package, for the segregation
 * of duties (SEC-5.6), whether its preparer reads every position of its client and the release
 * it ties to (decision 0031 S11 and its amendment, SEC-5.3), and which steps are investor
 * relations' own, for the entitlement to the client (SEC-5.2).
 */

/**
 * The record keys the package machine reads for generate, regenerate, overrideQa, submit and
 * approve.
 */
export interface PackageCommandRecord {
  /** Whoever started the package. */
  preparedBy: string;
  /** Everyone who ran one of its generations, each once. */
  generatedBy: string[];
  /** Everyone who set or withdrew one of its overrides, each once (decision 0031 D23). */
  overriddenBy: string[];
  /** Whoever submitted it for review; null until it is submitted. */
  submittedBy: string | null;
  /** The elements whose override was set or withdrawn after its latest generation, each once. */
  overriddenSinceGeneration: string[];
  /**
   * The company of each position the caller names, as pairs of position number and company, in
   * the order of the numbers: what a refusal that names a position says beside its number, as
   * the package page does. Empty when the caller names none.
   */
  positionNames: [string, string][];
  /**
   * Whether the person generating reads every position the client holds on the period end:
   * false unless both counts were given and the read is exactly the count on record.
   */
  readsEveryPosition: boolean;
  /**
   * Whether the person generating reads the release the package ties to: false unless both
   * picks were given and name the same release, or both found none.
   */
  readsPriorRelease: boolean;
}

/**
 * One entry of a package's change log as the rules read it: a generation run, or an override
 * set or withdrawn, which names its element.
 */
export interface PackageLogEntry {
  by: string;
  elementId?: string | undefined;
}

/**
 * The two counts of a generation (decision 0031 S11), taken from one snapshot of the book in the
 * transaction that reads it for the package: how many positions of the client's vehicles were
 * entered by the period end, sold since or not, counted as the book is (walled positions too), and
 * how many of them the preparer's own read returned, by the snapshot's rule (packagePositionCount
 * in @pb/report-engine). The database never gives the first as a number (migration 0044):
 * pb.client_position_counts answers only whether it is the count of the read, so the API knows
 * the count on record when the answer is yes, and not otherwise. The static preview holds the
 * whole synthetic book and counts both itself.
 */
export interface PackagePositionCounts {
  /**
   * Null when the count on record is not known: the database answered that it is not the count
   * of the read, or did not answer (the caller is not one a generation runs as).
   */
  onRecord: number | null;
  read: number;
}

/** A release by what names it among the releases of a client on a basis: its quarter and its version. */
export interface PackageReleaseRef {
  periodEnd: string;
  version: number;
}

/**
 * The two picks of a generation (decision 0031, "Amended: S11, the prior release"), taken in the
 * transaction that reads the book for the package: the release the package ties to (the latest
 * earlier quarter released to the client on the basis, its highest version: packagePriorRelease
 * in @pb/report-engine), picked among the releases on record, walled ones too, and picked among
 * those the preparer's own read returned. Null where a pick finds no release. The API reads the
 * first as the system actor and keeps only the quarter and the version, to compare; the static
 * preview holds every package of the session and picks both itself.
 */
export interface PackagePriorRelease {
  onRecord: PackageReleaseRef | null;
  read: PackageReleaseRef | null;
}

const unique = (values: readonly string[]): string[] => [...new Set(values)].sort();

const isRelease = (value: PackageReleaseRef): boolean =>
  value.periodEnd !== '' && Number.isInteger(value.version) && value.version >= 1;

/**
 * Whether the two picks name one release: the same quarter and version, or none on either side.
 * A read that finds a release the record does not hold is the record's read gone wrong, and a
 * pick that is no release is never one: both are refused, never passed.
 */
const sameRelease = (prior: PackagePriorRelease): boolean =>
  prior.onRecord === null || prior.read === null
    ? prior.onRecord === null && prior.read === null
    : isRelease(prior.onRecord) &&
      isRelease(prior.read) &&
      prior.onRecord.periodEnd === prior.read.periodEnd &&
      prior.onRecord.version === prior.read.version;

const isCount = (value: number | null): value is number =>
  value !== null && Number.isInteger(value) && value >= 0;

/**
 * The record of a package as the machine reads it, from its change log in the order it was
 * written. A package's figures are the reading of whoever generated it and of whoever set or
 * withdrew an override of it, so each of those people is named beside whoever started it and
 * whoever submitted it; the machine refuses each of them where the table says so. An override
 * written after the latest run takes effect only at the next one, so the elements it is on are
 * named too. The order of the log, not the clock, tells which came last.
 * For a generation the caller gives the two counts, and the machine refuses it unless they are
 * equal: a preparer who read fewer positions than are on record would leave some out, and a read
 * longer than the count means the count went wrong (a definer that reads no row answers zero),
 * so it is refused too, as is a count that is missing or is no count: the control never passes
 * by default.
 * For a generation the caller also gives the two picks of the release the package ties to, and
 * the machine refuses it unless they name the same release: a preparer who cannot read the last
 * release would tie the package to an older one, or to none (decision 0031, "Amended: S11, the
 * prior release"). Picks that are missing are refused as well.
 */
export function packageCommandRecord(
  pkg: {
    preparedBy: string;
    changeLog: readonly PackageLogEntry[];
    submittedBy: string | null;
    /** The company of each position of the package's latest content, by position number. */
    positionNames?: ReadonlyMap<string, string> | undefined;
  },
  positions?: PackagePositionCounts,
  priorRelease?: PackagePriorRelease,
): PackageCommandRecord {
  const runs = pkg.changeLog.filter((entry) => entry.elementId === undefined);
  const lastRun = pkg.changeLog.reduce(
    (last, entry, i) => (entry.elementId === undefined ? i : last),
    -1,
  );
  const overrides = (entries: readonly PackageLogEntry[]) =>
    entries.flatMap((entry) => (entry.elementId === undefined ? [] : [entry]));
  return {
    preparedBy: pkg.preparedBy,
    generatedBy: unique(runs.map((run) => run.by)),
    overriddenBy: unique(overrides(pkg.changeLog).map((entry) => entry.by)),
    submittedBy: pkg.submittedBy,
    overriddenSinceGeneration: unique(
      overrides(pkg.changeLog.slice(lastRun + 1)).map((entry) => entry.elementId ?? ''),
    ),
    positionNames: [...(pkg.positionNames ?? [])].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    readsEveryPosition:
      positions !== undefined &&
      isCount(positions.onRecord) &&
      isCount(positions.read) &&
      positions.read === positions.onRecord,
    readsPriorRelease: priorRelease !== undefined && sameRelease(priorRelease),
  };
}

/** The problem code of a generation refused because its preparer does not read every position. */
export const PACKAGE_POSITIONS_PROBLEM = 'package-positions-unread';

/**
 * The problem code of a generation refused because its preparer does not read the release the
 * package ties to.
 */
export const PACKAGE_PRIOR_RELEASE_PROBLEM = 'package-prior-release-unread';

/** The two sentences a generation is refused with for what its preparer does not read, each with its code. */
const GENERATION_REFUSALS: readonly { code: string; detail: string }[] = [
  { code: PACKAGE_POSITIONS_PROBLEM, detail: PACKAGE_POSITIONS_UNREAD },
  { code: PACKAGE_PRIOR_RELEASE_PROBLEM, detail: PACKAGE_PRIOR_RELEASE_UNREAD },
];

/**
 * How the API and the static preview answer a refusal of the package machine for what the
 * preparer of a generation does not read: "every position or no package" (decision 0031 S11)
 * and "the true last release or no package" (its amendment). Each is 422 with a problem code of
 * its own beside the package's other refusals, and the sentence alone, which names no position,
 * company, deal or wall and gives no count. Null for every other result: the machine's own
 * mapping answers it.
 */
export function packageGenerationRefusal(
  result: TransitionResult<string>,
): { status: 422; code: string; detail: string } | null {
  if (result.ok || result.code !== 'precondition') return null;
  const refusal = GENERATION_REFUSALS.find(
    ({ detail }) => result.message === `${reportingPackageMachine.name}: ${detail}`,
  );
  return refusal === undefined ? null : { status: 422, ...refusal };
}

/**
 * Whether a package in a state has review copies (docs/18 section 18, decision 0031 D19): its
 * content is generated and passed or had its failures overridden, and it is not yet approved, so
 * the content is the one an approval would lock. From Approved on a package has its kept files.
 */
export function packageHasReviewCopies(state: ReportingPackageState): boolean {
  return state === 'QAPassed' || state === 'InReview';
}

/**
 * Whether a package's page names the files it will become (decision 0031, S25 decision 8): its
 * content is generated and not yet approved, so an approval would make the files that content
 * records. In Draft a content kept from before a send back is about to be built anew; from
 * Approved on the package has the files themselves.
 */
export function packagePlansFiles(state: ReportingPackageState): boolean {
  return (
    state === 'Generated' || state === 'QAFailed' || state === 'QAPassed' || state === 'InReview'
  );
}

/** The sentence of the 422 workflow-precondition a review copy answers in any other state. */
export const REVIEW_COPY_REFUSAL =
  'A review copy is made only while the package is QA passed or In review.';

const INVESTOR_RELATIONS = 'investor_relations';

/**
 * Whether a command, from a state, is one the actor could only take as investor relations: the
 * table lists the roles of the step, and of those the actor holds investor relations alone.
 * Investor relations act for the clients they are entitled to (SEC-5.2), whatever a second role
 * lets them read, so such a step needs the entitlement to the package's client. A step the actor
 * may take under another role of the table (an approver approving, operations releasing) does
 * not: those roles act for every client. False where the table refuses the command or the actor
 * holds none of its roles: the machine answers those.
 */
export function packageStepIsInvestorRelations(
  from: ReportingPackageState,
  command: ReportingPackageCommand,
  actorRoles: readonly string[],
): boolean {
  const held = reportingPackageMachine.transitions
    .filter((t) => t.from === from && t.command === command)
    .flatMap((t) => t.roles.filter((role) => actorRoles.includes(role)));
  return held.length > 0 && held.every((role) => role === INVESTOR_RELATIONS);
}
