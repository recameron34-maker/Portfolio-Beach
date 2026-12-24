import { eq, or } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { ProblemError } from '../common/problem.js';
import { requireUuid } from '../common/validate.js';
import { loadDealOf } from '../pipeline/deal-positions.js';
import type { Walled } from './interactions.js';

/*
 * What a list of interactions is of, and what a note is written about: a sponsor, or a deal or a
 * position of one (decision 0041 D24). Every deal and every position has a sponsor, so a note is
 * always with a sponsor, and is read by whoever may open both.
 */

export type SubjectKind = 'sponsor' | 'deal' | 'position';

const NOT_FOUND: Record<SubjectKind, string> = {
  sponsor: 'Sponsor not found',
  deal: 'Opportunity not found',
  position: 'Investment not found',
};

export interface Subject {
  sponsorId: string;
  opportunityId: string | null;
  investmentId: string | null;
  /**
   * The reader may open the sponsor. A deal is shown to people outside a wall of its sponsor,
   * which is named to them as not visible: nothing written down about the deal is theirs to read,
   * and nothing can be written down by them.
   */
  open: boolean;
  /** The records whose walls decide who reads it. */
  walled: Walled[];
}

/** An id that names nothing the caller may open is the same 404 as one that names nothing. */
export async function subjectOf(tx: Tx, kind: SubjectKind, id: string): Promise<Subject> {
  requireUuid(id, NOT_FOUND[kind]);
  const { sponsor, opportunity, investment } = schema;
  const missing = (): ProblemError => new ProblemError(404, 'not-found', NOT_FOUND[kind]);
  if (kind === 'sponsor') {
    const [row] = await tx.select({ id: sponsor.id }).from(sponsor).where(eq(sponsor.id, id));
    if (row === undefined) throw missing();
    return {
      sponsorId: row.id,
      opportunityId: null,
      investmentId: null,
      open: true,
      walled: [{ entity: 'sponsor', id: row.id }],
    };
  }
  if (kind === 'deal') {
    const [row] = await tx
      .select({ sponsorId: opportunity.sponsorId, seen: sponsor.id })
      .from(opportunity)
      .leftJoin(sponsor, eq(sponsor.id, opportunity.sponsorId))
      .where(eq(opportunity.id, id));
    if (row === undefined) throw missing();
    return {
      sponsorId: row.sponsorId,
      opportunityId: id,
      investmentId: null,
      open: row.seen !== null,
      walled: [
        { entity: 'sponsor', id: row.sponsorId },
        { entity: 'opportunity', id },
      ],
    };
  }
  // A position is read with its sponsor everywhere (loadInvestmentRows), so it is here as well.
  const [row] = await tx
    .select({ sponsorId: sponsor.id })
    .from(investment)
    .innerJoin(sponsor, eq(sponsor.id, investment.sponsorId))
    .where(eq(investment.id, id));
  if (row === undefined) throw missing();
  return {
    sponsorId: row.sponsorId,
    opportunityId: null,
    investmentId: id,
    open: true,
    walled: [
      { entity: 'sponsor', id: row.sponsorId },
      { entity: 'investment', id },
    ],
  };
}

/** The interactions of a subject: with a position, those about the deal it came from as well. */
export async function aboutSubject(
  tx: Tx,
  kind: SubjectKind,
  id: string,
): Promise<SQL | undefined> {
  const { interaction } = schema;
  if (kind === 'sponsor') return eq(interaction.sponsorId, id);
  if (kind === 'deal') return eq(interaction.opportunityId, id);
  const { opportunityId } = await loadDealOf(tx, id);
  return or(
    eq(interaction.investmentId, id),
    opportunityId === null ? undefined : eq(interaction.opportunityId, opportunityId),
  );
}
