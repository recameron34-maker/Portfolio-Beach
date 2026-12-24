import {
  D,
  STATEMENT_SOURCES,
  decimalStringOf,
  linesThatDiffer,
  statementAgainstRecord,
  statementInForce,
  statementTieTolerance,
} from '@pb/calc';
import type {
  LineCheck,
  LineTolerances,
  Noticed,
  StatedTotals,
  TieTolerances,
  TypedCashFlow,
} from '@pb/calc';
import type { CheckedLine } from '@pb/contracts';
import { FLOW_OF_NOTICE } from '@pb/workflows';
import { says } from './words.js';

/*
 * What a statement states of one account and what is on record of it, as the tables keep both,
 * put to the rule that sets the one against the other (statementAgainstRecord of @pb/calc, docs/08
 * section 28). The page of the checks, the question before a statement is approved and the
 * exception after it all come here, so none of them can say something else than the others.
 */

/** The amounts a statement states, by the columns of mon.position_statement. */
export interface StatedLines extends StatedTotals {
  periodStart: string | null;
  committed: string | null;
  opening: string | null;
  contributionsInPeriod: string | null;
  distributionsInPeriod: string | null;
  distributions: string | null;
  recallable: string | null;
  unfunded: string | null;
  value: string | null;
}

/** A notice as the register keeps it. */
export interface NoticeDue {
  noticeType: string;
  dueDate: string;
  amount: string;
}

/** What is on record of one account. */
export interface HeldAccount {
  /** What was committed; null for a position in a deal. */
  committed: string | null;
  /** The date it began as somebody stated it; null while it is only the first date known. */
  began: string | null;
  /** Every approved payment, those after the date of the statement too. */
  flows: readonly TypedCashFlow[];
  notices: readonly NoticeDue[];
  /** Every approved statement of it. */
  statements: readonly StatedLines[];
  /**
   * The values Locked for it; null for an account without a position, such as a client's own:
   * nothing is Locked for it, so its closing balance is what is known of its value.
   */
  marks: readonly { asOf: string; value: string }[] | null;
}

/** How far two amounts may be apart and still be the same one: what config says of a statement. */
export type CheckTolerances = TieTolerances & Pick<LineTolerances, 'contributionsTolerancePct'>;

/** The coarsest unit every line is whole in: a statement in thousands rounds each of its lines. */
export function unitOf(lines: readonly string[]): string {
  const whole = (unit: string): boolean => lines.every((line) => D(line).mod(unit).isZero());
  return whole('1000000') ? 'USD_M' : whole('1000') ? 'USD_K' : 'USD';
}

/** What calls money into the account or announces that it comes back; a fee is neither. */
function dueOf({ noticeType, dueDate, amount }: NoticeDue): Noticed[] {
  const flow = FLOW_OF_NOTICE[noticeType];
  if (flow === undefined || flow.flowType === 'flow_type.fee') return [];
  return [{ date: dueDate, way: flow.sign < 0 ? 'called' : 'paid_out', amount }];
}

/** Every line the statement gives, beside what our record of the account gives for it. */
export function checkLines(
  said: StatedLines,
  account: HeldAccount,
  tolerances: CheckTolerances,
): LineCheck[] {
  const { marks } = account;
  const stated = {
    asOf: said.asOf,
    periodStart: said.periodStart,
    committed: said.committed,
    opening: said.opening,
    contributionsInPeriod: said.contributionsInPeriod,
    distributionsInPeriod: said.distributionsInPeriod,
    // Where it gives none, the cost while nothing came back (docs/08 rule 18.1).
    paidIn: decimalOf(statementInForce([said], said.asOf)?.paidIn),
    distributions: said.distributions,
    recallable: said.recallable,
    unfunded: said.unfunded,
    value: marks === null ? null : said.value,
  };
  const { asOf: _asOf, periodStart: _periodStart, ...amounts } = stated;
  const given = Object.values(amounts).filter((amount) => amount !== null);
  if (given.length === 0) return [];
  return statementAgainstRecord(
    stated,
    {
      committed: account.committed,
      began: account.began,
      flows: account.flows,
      notices: account.notices.flatMap(dueOf),
      statements: account.statements,
      marks: marks ?? [],
    },
    {
      tieToleranceUsd: statementTieTolerance([unitOf(given)], tolerances),
      contributionsTolerancePct: tolerances.contributionsTolerancePct,
    },
  );
}

const decimalOf = (amount: ReturnType<typeof D> | undefined): string | null =>
  amount === undefined ? null : decimalStringOf(amount);

/** The lines as the API answers them, each with its sentence. */
export const answered = (
  checks: readonly LineCheck[],
  source: StatedTotals['source'],
): CheckedLine[] =>
  checks.map((check) => ({
    line: check.line,
    stated: check.stated,
    ours: check.ours,
    difference: check.difference,
    answer: check.answer,
    because: check.because,
    says: says(check, source),
  }));

/** How many of the lines a person has to look at. */
export const countOfDiffering = (checks: readonly LineCheck[]): number =>
  linesThatDiffer(checks).length;

/**
 * The statement of an account to check on a date: the latest with a line to compare, and of one
 * date the source that counts first.
 */
export const inOrder = <S extends { asOf: string; source: StatedTotals['source'] }>(
  statements: readonly S[],
): S[] =>
  [...statements].sort(
    (a, b) =>
      (a.asOf < b.asOf ? 1 : a.asOf > b.asOf ? -1 : 0) ||
      STATEMENT_SOURCES.indexOf(a.source) - STATEMENT_SOURCES.indexOf(b.source),
  );
