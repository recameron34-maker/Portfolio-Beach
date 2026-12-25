import { inArray } from 'drizzle-orm';
import { conflictResult } from '@pb/contracts';
import type { OpportunityGates } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { normalizeName } from '@pb/validation';
import { conflictGate, conflictInForce } from '@pb/workflows';
import { grouped } from '../common/grouped.js';
import { standsNowFor } from '../join/closed.js';
import { FUND_COMMITMENT_DEAL_TYPE } from '../portfolio/commitment-position.js';
import { instantOf, loadMovesOf } from './rows.js';
import type { LoadedOpportunity } from './rows.js';

/*
 * The gate of the look for a conflict (docs/18 section 4.1, decision 0041 D33): what somebody other
 * than the deal lead said last, since the deal was last reopened and of the names it goes by now.
 * The rule is the shared one of @pb/workflows (controls-deal.ts), which the web preview follows too.
 */

const check = schema.conflictCheck;

/** A deal as its gate reads it. */
export type GatedDeal = Pick<
  LoadedOpportunity,
  'id' | 'stage' | 'dealType' | 'companyName' | 'sponsorFundId'
>;

/** What somebody looks at when they look for a conflict in a deal. */
export type LookedAt = Pick<typeof check.$inferSelect, 'companyName' | 'sponsorFundId'>;

/**
 * What a deal is into: its company as it is named, or its fund once that is on record. The company
 * named on a deal into a fund only stands for the fund.
 */
export const lookedAt = ({ dealType, companyName, sponsorFundId }: GatedDeal): LookedAt =>
  dealType === FUND_COMMITMENT_DEAL_TYPE && sponsorFundId !== null
    ? { companyName: null, sponsorFundId }
    : { companyName, sponsorFundId: null };

/** Whether both are one company or one fund: a name written otherwise is the same name (names.ts). */
const isSame = (a: LookedAt, b: LookedAt): boolean =>
  a.sponsorFundId === b.sponsorFundId &&
  normalizeName(a.companyName ?? '') === normalizeName(b.companyName ?? '');

/** The gate of each of these deals. */
export async function loadConflictGates(
  tx: Tx,
  deals: readonly GatedDeal[],
  isRequired: boolean,
): Promise<ReadonlyMap<string, OpportunityGates['conflict']>> {
  if (deals.length === 0) return new Map();
  const ids = deals.map(({ id }) => id);
  const checks = await tx
    .select({
      id: check.opportunityId,
      result: check.result,
      companyName: check.companyName,
      sponsorFundId: check.sponsorFundId,
      at: instantOf(check.createdAt),
    })
    .from(check)
    .where(inArray(check.opportunityId, ids));
  // A fund that was joined with another since is that one now, and was looked at all the same.
  const now = await standsNowFor(
    tx,
    checks.flatMap(({ sponsorFundId }) => sponsorFundId ?? []),
  );
  const said = grouped(
    checks,
    (one) => one.id,
    (one) => ({ ...one, sponsorFundId: now.get(one.sponsorFundId ?? '') ?? one.sponsorFundId }),
  );
  const moves = await loadMovesOf(tx, ids);
  return new Map(
    deals.map((deal) => {
      const history = moves.get(deal.id) ?? [];
      const last = conflictInForce(said.get(deal.id) ?? [], history);
      const look =
        last === null
          ? null
          : { result: conflictResult.parse(last.result), isOfNow: isSame(last, lookedAt(deal)) };
      return [deal.id, conflictGate(deal.stage, look, history, isRequired)];
    }),
  );
}

export async function loadConflictGate(
  tx: Tx,
  deal: GatedDeal,
  isRequired: boolean,
): Promise<OpportunityGates['conflict']> {
  const gate = (await loadConflictGates(tx, [deal], isRequired)).get(deal.id);
  if (gate === undefined) throw new Error('a deal that was asked for has its gate');
  return gate;
}
