import type { TransitionResult } from './machine.js';
import type { ReportingPackageCommand, ReportingPackageState } from './machines.js';
import { PACKAGE_POSITIONS_UNREAD, reportingPackageMachine } from './machines.js';

/*
 * What the reporting package machine reads beyond the state and the roles (docs/18 section 5),
 * written once for the API and the static preview: who prepared a package, for the segregation
 * of duties (SEC-5.6), whether its preparer reads every position of its client (decision 0031
 * S11, SEC-5.3), and which steps are investor relations' own, for the entitlement to the client
 * (SEC-5.2).
 */

/** The record keys the package machine reads for generate, regenerate, overrideQa and approve. */
export interface PackageCommandRecord {
  /** Whoever started the package. */
  preparedBy: string;
  /** Everyone who ran one of its generations, each once. */
  generatedBy: string[];
  /** Whoever submitted it for review; null until it is submitted. */
  submittedBy: string | null;
  /**
   * Whether the person generating reads every position the client holds on the period end:
   * false unless both counts were given and the read is exactly the count on record.
   */
  readsEveryPosition: boolean;
}

/**
 * The two counts of a generation (decision 0031 S11), taken from one snapshot of the book in the
 * transaction that reads it for the package: how many positions a package of the client holds
 * on the period end, counted as the book is (pb.client_position_counts, walled positions too),
 * and how many of them the preparer's own read returned, by the snapshot's rule
 * (packagePositionCount in @pb/report-engine).
 */
export interface PackagePositionCounts {
  /** Null when the count was not answered: the caller is not entitled to the client. */
  onRecord: number | null;
  read: number;
}

const isCount = (value: number | null): value is number =>
  value !== null && Number.isInteger(value) && value >= 0;

/**
 * The record of a package as the machine reads it. A package's figures are the reading of
 * whoever generated it, so every person in its generation runs is named beside whoever started
 * it and whoever submitted it; the machine refuses each of them where the table says so. For a
 * generation the caller gives the two counts, and the machine refuses it unless they are equal:
 * a preparer who read fewer positions than are on record would leave some out, and a read longer
 * than the count means the count went wrong (a definer that reads no row answers zero), so it is
 * refused too, as is a count that is missing or is no count: the control never passes by default.
 */
export function packageCommandRecord(
  pkg: {
    preparedBy: string;
    /** The generation runs of the package (its change log), in any order. */
    runs: readonly { by: string }[];
    submittedBy: string | null;
  },
  positions?: PackagePositionCounts,
): PackageCommandRecord {
  return {
    preparedBy: pkg.preparedBy,
    generatedBy: [...new Set(pkg.runs.map((run) => run.by))].sort(),
    submittedBy: pkg.submittedBy,
    readsEveryPosition:
      positions !== undefined &&
      isCount(positions.onRecord) &&
      isCount(positions.read) &&
      positions.read === positions.onRecord,
  };
}

/** The problem code of a generation refused because its preparer does not read every position. */
export const PACKAGE_POSITIONS_PROBLEM = 'package-positions-unread';

/**
 * How the API and the static preview answer a refusal of the package machine that is "every
 * position or no package" (decision 0031 S11): 422 with a problem code of its own beside the
 * package's other refusals, and the sentence alone, which names no position, company, deal or
 * wall and gives no count. Null for every other result: the machine's own mapping answers it.
 */
export function packagePositionsRefusal(
  result: TransitionResult<string>,
): { status: 422; code: string; detail: string } | null {
  return !result.ok &&
    result.code === 'precondition' &&
    result.message === `${reportingPackageMachine.name}: ${PACKAGE_POSITIONS_UNREAD}`
    ? { status: 422, code: PACKAGE_POSITIONS_PROBLEM, detail: PACKAGE_POSITIONS_UNREAD }
    : null;
}

/**
 * Whether a package in a state has review copies (docs/18 section 18, decision 0031 D19): its
 * content is generated and passed or had its failures overridden, and it is not yet approved, so
 * the content is the one an approval would lock. From Approved on a package has its kept files.
 */
export function packageHasReviewCopies(state: ReportingPackageState): boolean {
  return state === 'QAPassed' || state === 'InReview';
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
