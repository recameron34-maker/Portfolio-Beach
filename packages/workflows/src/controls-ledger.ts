import { D, decimalStringOf, flowKindOf, sumOfAll, summarizeFlows } from '@pb/calc';
import type { DecimalInput } from '@pb/calc';

/*
 * What the payments of a list come to (docs/04 M16; decision 0041, D27), for the API, which has
 * the database add them up by type and place, and for the web preview, which has them one by one.
 * docs/08 section 2 says which types are paid in and which are received.
 */

/** Why no figure of a page counts a payment that is on record. */
export const LEDGER_APART = ['client_account', 'no_investment', 'after_the_day'] as const;
export type LedgerApart = (typeof LEDGER_APART)[number];

/**
 * Why a payment counts in none of the figures of a day: it is of a client's own commitment, or of
 * a commitment no investment is on record for yet, or it came after the day or for an investment
 * made after it. Null for one that counts.
 */
export function apartOf(
  of: { investmentId: string | null; clientName: string | null; entryDate?: string | null },
  isLater: boolean,
  day: string,
): LedgerApart | null {
  if (of.investmentId === null) return of.clientName === null ? 'no_investment' : 'client_account';
  return isLater || (of.entryDate ?? day) > day ? 'after_the_day' : null;
}

/** Some payments of one type, added up, and why no figure counts them. */
export interface PaymentsOfType {
  flowType: string;
  /** The day of the first of them. */
  date: string;
  count: number;
  /** Signed from our side: what was paid out is below zero. */
  amount: DecimalInput;
  why: LedgerApart | null;
}

export interface LedgerSums {
  count: number;
  /** Contributions alone, as every figure of what was invested. */
  paidIn: string;
  received: string;
  feesAndExpenses: string;
  /** Everything that went out: contributions, fees and expenses. */
  paidOut: string;
  net: string;
}

export interface LedgerTotals extends LedgerSums {
  types: { flowType: string; count: number; paidOut: string; received: string }[];
  apart: (LedgerSums & { why: LedgerApart })[];
}

function sumsOf(parts: readonly PaymentsOfType[]): LedgerSums {
  const { contributions, distributions, feesAndExpenses } = summarizeFlows(
    parts.map(({ date, flowType, amount }) => ({ date, kind: flowKindOf(flowType), amount })),
  );
  return {
    count: parts.reduce((n, { count }) => n + count, 0),
    paidIn: decimalStringOf(contributions),
    received: decimalStringOf(distributions),
    feesAndExpenses: decimalStringOf(feesAndExpenses),
    paidOut: decimalStringOf(contributions.plus(feesAndExpenses)),
    net: decimalStringOf(parts.reduce((sum, { amount }) => sum.plus(D(amount)), D('0'))),
  };
}

/** What they come to together, by type, and apart by why no figure counts them. */
export function ledgerTotals(payments: readonly PaymentsOfType[]): LedgerTotals {
  const byType = new Map<string, PaymentsOfType[]>();
  for (const sum of payments) byType.set(sum.flowType, [...(byType.get(sum.flowType) ?? []), sum]);
  return {
    ...sumsOf(payments),
    types: [...byType]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([flowType, parts]) => {
        const { count, paidOut, received } = sumsOf(parts);
        return { flowType, count, paidOut, received };
      }),
    apart: LEDGER_APART.flatMap((why) => {
      const parts = payments.filter((sum) => sum.why === why);
      return parts.length === 0 ? [] : [{ why, ...sumsOf(parts) }];
    }),
  };
}

/** What a position shows as invested and distributed on a day, beside its payments listed by then. */
export interface PositionShown {
  /** How its payments are known (docs/08 section 18). */
  payments: 'dated' | 'stated' | 'missing';
  invested: DecimalInput | null;
  distributions: DecimalInput | null;
  listed: { paidIn: DecimalInput; received: DecimalInput };
}

export interface LedgerShown {
  investments: number;
  /** Null while a payment of one of them is missing. */
  paidIn: string | null;
  received: string | null;
  /** Those whose totals are stated without all of their payments, and by how much they go past them. */
  stated: { investments: number; paidIn: string; received: string | null } | null;
  missing: number;
}

const figureOf = (figure: DecimalInput | null): ReturnType<typeof D> | null =>
  figure === null ? null : D(figure);
const text = (figure: ReturnType<typeof D> | null): string | null =>
  figure === null ? null : decimalStringOf(figure);

/** What the pages of these positions show together, and what it holds that the payments listed do not. */
export function shownTogether(positions: readonly PositionShown[]): LedgerShown {
  const of = (basis: PositionShown['payments']): PositionShown[] =>
    positions.filter(({ payments }) => payments === basis);
  const stated = of('stated').map(({ invested, distributions, listed }) => ({
    paidIn: figureOf(invested)?.minus(D(listed.paidIn)) ?? null,
    received: figureOf(distributions)?.minus(D(listed.received)) ?? null,
  }));
  return {
    investments: positions.length,
    paidIn: text(sumOfAll(positions.map(({ invested }) => figureOf(invested)))),
    received: text(sumOfAll(positions.map(({ distributions }) => figureOf(distributions)))),
    stated:
      stated.length === 0
        ? null
        : {
            investments: stated.length,
            // Only a position nothing is known of has no paid-in, and none of those is among these.
            paidIn: text(sumOfAll(stated.map(({ paidIn }) => paidIn))) ?? '0',
            received: text(sumOfAll(stated.map(({ received }) => received))),
          },
    missing: of('missing').length,
  };
}
