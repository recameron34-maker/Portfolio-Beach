import { and, asc, eq, gt, inArray, isNotNull, isNull, or, sum } from 'drizzle-orm';
import type { DealPosition } from '@pb/contracts';
import { asSystemActor, schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { fundCommitmentGate } from '@pb/workflows';
import type { FundCommitmentGate } from '@pb/workflows';
import { compareText } from '../common/order.js';
import { loadPositionRecords } from '../portfolio/loaders.js';
import { allocationsOf } from './allocations.js';

/*
 * A deal and the positions it became (docs/18 section 4). The deal and its closing name one
 * position, the largest; the lines of the deal carry each vehicle's own, so that is how a deal
 * finds all of its positions and how each position finds its deal. A line may be a client's, which
 * not every reader is shown (migration 0017), so the link is read as the system actor and the deal,
 * the closing and the positions behind it are then read under the caller's own row-level security:
 * a walled record stays absent, and no line, client or amount of a client leaves this file.
 */

const alloc = schema.allocation;
const opp = schema.opportunity;
const inv = schema.investment;
const commitment = schema.commitment;

/**
 * The positions of a closed deal by vehicle name, each with what is on record for it by now. The
 * lines of a position older than the pipeline name the position alone (allocationsOf).
 */
export async function loadDealPositions(
  tx: Tx,
  deal: { id: string; investmentId: string | null },
): Promise<DealPosition[]> {
  if (deal.investmentId === null) return [];
  const amounts = await asSystemActor(tx, (sys) =>
    sys
      .select({ investmentId: alloc.investmentId, amount: sum(alloc.received) })
      .from(alloc)
      .where(and(allocationsOf(deal.id, deal.investmentId), isNotNull(alloc.investmentId)))
      .groupBy(alloc.investmentId),
  );
  const amountOf = new Map(amounts.map((a) => [a.investmentId, a.amount]));
  const ids = amounts.flatMap((a) => a.investmentId ?? []);
  if (ids.length === 0) return [];
  const rows = await tx
    .select({
      investmentId: inv.id,
      investmentNumber: inv.investmentNumber,
      commitmentId: commitment.id,
      vehicle: { id: schema.vehicle.id, name: schema.vehicle.name },
    })
    .from(inv)
    .innerJoin(schema.vehicle, eq(schema.vehicle.id, inv.vehicleId))
    .leftJoin(commitment, eq(commitment.positionId, inv.id))
    .where(inArray(inv.id, ids));
  const recordOf = await loadPositionRecords(tx, ids);
  return rows
    .map((row) => {
      const { flows, valuations } = recordOf(row.investmentId);
      return {
        ...row,
        amount: amountOf.get(row.investmentId) ?? '0.00',
        hasPayments: flows.length > 0,
        hasValue: valuations.some((v) => v.state === 'Locked'),
      };
    })
    .sort(
      (a, b) =>
        compareText(a.vehicle.name, b.vehicle.name) ||
        compareText(a.investmentNumber, b.investmentNumber),
    );
}

/** The deal a position came from and the closing with its date, as far as the caller may read them. */
export async function loadDealOf(
  tx: Tx,
  investmentId: string,
): Promise<{ opportunityId: string | null; closing: { id: string; closeDate: string } | null }> {
  const line = await asSystemActor(tx, async (sys) => {
    const lines = await sys
      .select({ opportunityId: alloc.opportunityId })
      .from(alloc)
      .where(and(eq(alloc.investmentId, investmentId), isNotNull(alloc.opportunityId)))
      .limit(1);
    return lines[0]?.opportunityId ?? null;
  });
  const deal = (
    await tx
      .select({ id: opp.id })
      .from(opp)
      .where(or(eq(opp.investmentId, investmentId), line === null ? undefined : eq(opp.id, line)))
      .limit(1)
  )[0];
  const c = schema.closing;
  const closing = (
    await tx
      .select({ id: c.id, closeDate: c.closeDate })
      .from(c)
      .where(
        or(
          eq(c.investmentId, investmentId),
          deal === undefined ? undefined : eq(c.opportunityId, deal.id),
        ),
      )
      .limit(1)
  )[0];
  return { opportunityId: deal?.id ?? null, closing: closing ?? null };
}

/**
 * The gate of a deal into a fund (fundCommitmentGate), with the vehicles on the deal that already
 * have a commitment of their own to the fund. A vehicle whose line says it received nothing takes
 * no part. The commitments are read as the caller may read them: one behind a wall they are not on
 * is not named to them, and the database refuses a second one all the same.
 */
export async function loadFundCommitmentGate(
  tx: Tx,
  deal: { id: string; dealType: string; stage: string; sponsorFundId: string | null },
): Promise<FundCommitmentGate | null> {
  const gate = fundCommitmentGate({ ...deal, committed: [] });
  if (gate === null || !gate.ok || deal.sponsorFundId === null) return gate;
  const onDeal = await asSystemActor(tx, (sys) =>
    sys
      .selectDistinct({ vehicleId: alloc.vehicleId })
      .from(alloc)
      .where(
        and(eq(alloc.opportunityId, deal.id), or(isNull(alloc.received), gt(alloc.received, '0'))),
      ),
  );
  if (onDeal.length === 0) return gate;
  const already = await tx
    .select({ name: schema.vehicle.name })
    .from(commitment)
    .innerJoin(schema.vehicle, eq(schema.vehicle.id, commitment.vehicleId))
    .where(
      and(
        eq(commitment.sponsorFundId, deal.sponsorFundId),
        isNull(commitment.clientId),
        inArray(
          commitment.vehicleId,
          onDeal.map((line) => line.vehicleId),
        ),
      ),
    )
    .orderBy(asc(schema.vehicle.name));
  return fundCommitmentGate({ ...deal, committed: already.map((c) => c.name) });
}
