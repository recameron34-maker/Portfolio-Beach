import { commitmentTakes, investmentTakes } from './capital.js';
import type { CommitmentHeld, InvestmentHeld } from './capital.js';
import type { DecimalInput } from './decimal.js';
import { CalcError, D, Decimal, ONE, ZERO, travels, wide } from './decimal.js';

/*
 * The limits of a vehicle or a client (docs/08 section 27, rule 27.5, decision 0041 D27): at most
 * so much of what was committed in one company, one sponsor, one sector, one region or one fund.
 * Here is what a holding counts against such a limit and where the limit stands. Nothing in it is
 * a view on whether a limit is wise: the documents say what it is, and a person records it.
 */

const invalid = (message: string): CalcError => new CalcError(message, 'invalid_limit');

function amountOf(raw: DecimalInput, what: string): Decimal {
  const amount = D(raw);
  if (amount.lt(ZERO)) throw invalid(`${what} cannot be below zero`);
  return amount;
}

/**
 * What an investment counts: what is still invested in it at cost, and what is still to be paid
 * for it. Fees are not invested. Null where nothing says it.
 */
export function investmentCounts(held: InvestmentHeld): string | null {
  if (held.isSold) return travels(ZERO);
  const { takes, promised } = investmentTakes(held);
  const atCost = held.atCost === null ? null : amountOf(held.atCost, 'a cost');
  if (held.paid !== null) return travels(atCost?.plus(promised) ?? null);
  // Of one whose payments are not on record: all that was committed to it, or else its cost.
  return takes ?? travels(atCost?.plus(held.called) ?? null);
}

/** What a commitment to a fund counts: the whole of it, or what the fund has of it where that is more. */
export function commitmentCounts(held: CommitmentHeld): string {
  if (held.isSold) return travels(ZERO);
  const { takes, fees } = commitmentTakes(held);
  return travels(Decimal.max(held.amount, D(takes ?? held.amount).minus(fees)));
}

/** A company, a sponsor, a sector, a region or a fund: what the limit is on one of. */
export interface LimitLine {
  key: string;
  /** What each holding and each deal agreed counts in it; null for one of which nothing says it. */
  amounts: readonly (DecimalInput | null)[];
}

export interface LimitInput {
  /** Above nothing and at most everything: '0.15' for 15%. */
  limit: DecimalInput;
  /** From which part of the limit on a line is near it: '0.9' for 90%. */
  nearAt: DecimalInput;
  /** What was committed; null while that is not known. */
  base: DecimalInput | null;
  lines: readonly LimitLine[];
  /** What counts and has no line, because nobody has said which one it belongs to. */
  unplaced: readonly (DecimalInput | null)[];
}

/** Over is above the limit alone: one that is reached exactly has no room and is kept. */
export type LimitStanding = 'over' | 'near' | 'within';

/**
 * Why more may count than is known: nothing is committed on record, what a holding in it counts is
 * not on record, or an amount without a place may belong to it. The first that applies.
 */
export const LIMIT_REASONS = ['no_base', 'no_amount', 'unplaced'] as const;
export type LimitReason = (typeof LIMIT_REASONS)[number];

interface Standing {
  /**
   * On what is known, a warning always; "within" only where all that is not known could not
   * change it. Null where nothing can be said.
   */
  standing: LimitStanding | null;
  /** Null where the standing is the last word. */
  reason: LimitReason | null;
}

export interface LimitLineAnswer extends Standing {
  key: string;
  /** What is known to count: at least that. */
  known: string;
  /** The same where all of it is known. */
  amount: string | null;
  /** What is known of it as a share of what was committed. */
  share: string | null;
  /** What is allowed less the amount: below zero where it is over. */
  room: string | null;
}

export interface LimitAnswer extends Standing {
  /** What the limit comes to: all the room there is in a line nothing is in yet. */
  allowed: string | null;
  /** The largest first. The limit stands as the worst of them does. */
  lines: LimitLineAnswer[];
  /** What is known to count and has no line. */
  unplaced: string;
}

interface Sum {
  known: Decimal;
  isWhole: boolean;
}

const sumOf = (amounts: readonly (DecimalInput | null)[], what: string): Sum => ({
  known: amounts.reduce<Decimal>(
    (sum, raw) => (raw === null ? sum : sum.plus(amountOf(raw, what))),
    ZERO,
  ),
  isWhole: !amounts.includes(null),
});

/** A share of everything, above nothing. */
function partOf(raw: DecimalInput, what: string): Decimal {
  const part = D(raw);
  if (part.lte(ZERO) || part.gt(ONE)) throw invalid(`${what} is more than 0 and at most 1`);
  return part;
}

/** Rule 27.5: where a limit stands, with the room each of its lines has left. */
export function againstLimit({
  limit,
  nearAt,
  base: committed,
  lines,
  unplaced,
}: LimitInput): LimitAnswer {
  const most = partOf(limit, 'a limit');
  const near = partOf(nearAt, 'from where a limit is near');
  const base = committed === null ? ZERO : amountOf(committed, 'what was committed');
  const allowed = base.isZero() ? null : base.times(most);
  const free = sumOf(unplaced, 'an amount without a place');

  const standingAt = (amount: Decimal, room: Decimal): LimitStanding => {
    if (amount.gt(room)) return 'over';
    return amount.gte(room.times(near)) ? 'near' : 'within';
  };
  const standingOf = ({ known, isWhole }: Sum): Standing => {
    if (allowed === null) return { standing: null, reason: 'no_base' };
    const least = standingAt(known, allowed);
    // It is no better than what is known, and no worse than with everything that is not.
    const worst = isWhole && free.isWhole ? standingAt(known.plus(free.known), allowed) : 'over';
    if (least === worst) return { standing: least, reason: null };
    return {
      standing: least === 'within' ? null : least,
      reason: isWhole ? 'unplaced' : 'no_amount',
    };
  };

  const keys = new Set<string>();
  const answered = lines.map(({ key, amounts }): LimitLineAnswer => {
    if (keys.has(key)) throw invalid(`${key} is listed twice`);
    keys.add(key);
    const sum = sumOf(amounts, `an amount of ${key}`);
    return {
      key,
      known: travels(sum.known),
      amount: travels(sum.isWhole ? sum.known : null),
      share: allowed === null ? null : travels(wide(sum.known).div(wide(base))),
      room: travels(sum.isWhole && allowed !== null ? allowed.minus(sum.known) : null),
      ...standingOf(sum),
    };
  });
  answered.sort((a, b) => D(b.known).comparedTo(a.known) || (a.key < b.key ? -1 : 1));

  // What has no place may all belong to a line that nothing on record is in.
  const all: Standing[] = [...answered, standingOf({ known: ZERO, isWhole: true })];
  const isAny = (one: LimitStanding | null): boolean =>
    all.some(({ standing }) => standing === one);
  return {
    allowed: travels(allowed),
    standing: isAny('over') ? 'over' : isAny('near') ? 'near' : isAny(null) ? null : 'within',
    reason: LIMIT_REASONS.find((one) => all.some(({ reason }) => reason === one)) ?? null,
    lines: answered,
    unplaced: travels(free.known),
  };
}
