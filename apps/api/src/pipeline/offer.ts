import { eq } from 'drizzle-orm';
import { OFFER_TERMS } from '@pb/contracts';
import type { DealOffer } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';

/*
 * Where each term of an offer was read (decision 0041, D33). It is kept beside the terms, as the
 * one who gave them said it, and moves with them: a term that changes takes the source of the
 * change, one that is taken away has none.
 */

type TermSource = schema.TermSource;
export type TermSources = Record<string, TermSource>;
type Given = Readonly<Record<string, string | null | undefined>>;

/** Where the terms of a new deal were read. */
export function sourcesOf(terms: Given, source: TermSource): TermSources {
  const out: TermSources = {};
  for (const term of OFFER_TERMS) if ((terms[term] ?? null) !== null) out[term] = source;
  return out;
}

/**
 * The same once some of them change. When only the words for the source are given, they are the
 * words of every term that had none.
 */
export function sourcesAfter(held: TermSources, changed: Given, source: TermSource): TermSources {
  const out: TermSources = {};
  const terms = OFFER_TERMS.filter((term) => term in changed);
  for (const term of OFFER_TERMS) {
    const before = held[term];
    if (terms.includes(term)) {
      if ((changed[term] ?? null) !== null) out[term] = source;
    } else if (before !== undefined) {
      const named = terms.length === 0 && 'termsFrom' in changed && before.from === null;
      out[term] = named ? { ...before, from: source.from } : before;
    }
  }
  return out;
}

/** The terms offered on a deal the caller was shown, each with where it was read. */
export async function loadOffer(tx: Tx, opportunityId: string): Promise<DealOffer> {
  const o = schema.opportunity;
  const row = (
    await tx
      .select({
        strategy: o.strategy,
        roundSize: o.roundSize,
        offeredAmount: o.offeredAmount,
        offeredFee: o.offeredFee,
        offeredCarry: o.offeredCarry,
        offeredCostShare: o.offeredCostShare,
        termsFrom: o.termsFrom,
        sources: o.termSources,
      })
      .from(o)
      .where(eq(o.id, opportunityId))
  )[0];
  const { sources, ...terms } = row ?? {
    strategy: null,
    roundSize: null,
    offeredAmount: null,
    offeredFee: null,
    offeredCarry: null,
    offeredCostShare: null,
    termsFrom: null,
    sources: null,
  };
  return {
    ...terms,
    sources: OFFER_TERMS.flatMap((term) => {
      const source = sources?.[term];
      return source === undefined || terms[term] === null ? [] : [{ term, ...source }];
    }),
  };
}
