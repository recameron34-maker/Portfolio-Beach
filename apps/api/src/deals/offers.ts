import { isNotNull } from 'drizzle-orm';
import { D, ZERO } from '@pb/calc';
import type { Decimal } from '@pb/calc';
import type { OfferLog, OfferLogQuery, OfferRow } from '@pb/contracts';
import { asSystemActor, schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { daysToAnswer, logOffers } from '@pb/workflows';
import { compareText } from '../common/order.js';
import { NOT_VISIBLE } from '../pipeline/rows.js';
import type { AnsweredDeal } from './answers.js';

/*
 * The log of what each sponsor offered and what we answered (docs/04 M5, decision 0041 D33). A
 * deal the caller may not see is not in it and is not counted: no figure here says that there are
 * others. The amounts of a deal are the deal's own, read over all of its lines as every total of
 * a deal is (pipeline/allocations.ts); the clients named are the ones the caller may read, and the
 * row says when there are more.
 */

const alloc = schema.allocation;
const lp = schema.lpCommitment;

interface DealLines {
  asked: Decimal;
  /** Null while a line has no received amount: a part of it would read as all of it. */
  received: Decimal | null;
  /** The vehicles that took part, or may still: every one but those given nothing. */
  vehicles: Set<string>;
  clients: Set<string>;
}

/** The lines of every deal, over all of them: for deals the caller was shown alone. */
export async function loadLines(tx: Tx): Promise<Map<string, DealLines>> {
  const rows = await asSystemActor(tx, (sys) =>
    sys
      .select({
        opportunityId: alloc.opportunityId,
        vehicleId: alloc.vehicleId,
        clientId: alloc.clientId,
        requested: alloc.requested,
        received: alloc.received,
      })
      .from(alloc)
      .where(isNotNull(alloc.opportunityId)),
  );
  const out = new Map<string, DealLines>();
  for (const row of rows) {
    const id = row.opportunityId ?? '';
    const held = out.get(id) ?? {
      asked: ZERO,
      received: ZERO,
      vehicles: new Set<string>(),
      clients: new Set<string>(),
    };
    held.asked = held.asked.plus(row.requested);
    held.received =
      held.received === null || row.received === null ? null : held.received.plus(row.received);
    if (row.received === null || D(row.received).gt(0)) {
      held.vehicles.add(row.vehicleId);
      if (row.clientId !== null) held.clients.add(row.clientId);
    }
    out.set(id, held);
  }
  return out;
}

/** The clients behind each vehicle, over all of them. */
async function loadVehicleClients(tx: Tx): Promise<Map<string, Set<string>>> {
  const rows = await asSystemActor(tx, (sys) =>
    sys.selectDistinct({ vehicleId: lp.vehicleId, clientId: lp.clientId }).from(lp),
  );
  const out = new Map<string, Set<string>>();
  for (const { vehicleId, clientId } of rows)
    out.set(vehicleId, (out.get(vehicleId) ?? new Set()).add(clientId));
  return out;
}

export const money = (value: Decimal | null | undefined): string | null =>
  value?.toFixed(2) ?? null;

export async function loadOfferLog(
  tx: Tx,
  answers: readonly AnsweredDeal[],
  query: OfferLogQuery,
): Promise<OfferLog> {
  const { sponsorId, from, to } = query;
  const asked = answers.filter(
    ({ deal }) =>
      (sponsorId === undefined || deal.sponsorId === sponsorId) &&
      (from === undefined || deal.receivedDate >= from) &&
      (to === undefined || deal.receivedDate <= to),
  );
  if (asked.length === 0) return logOffers<OfferRow>([]);
  const lines = await loadLines(tx);
  const behind = await loadVehicleClients(tx);
  // The clients the caller may read, by the policy of the client itself.
  const readable = new Map(
    (await tx.select({ id: schema.client.id, name: schema.client.name }).from(schema.client)).map(
      (client) => [client.id, client.name],
    ),
  );
  const items = asked.map(({ deal, answer, answeredOn, followUp }): OfferRow => {
    const held = lines.get(deal.id);
    const taken = answer === 'taken' ? held : undefined;
    const clients = new Set([
      ...(taken?.clients ?? []),
      ...[...(taken?.vehicles ?? [])].flatMap((id) => [...(behind.get(id) ?? [])]),
    ]);
    const known = [...clients].flatMap((id) => {
      const name = readable.get(id);
      return name === undefined ? [] : [{ id, name }];
    });
    return {
      opportunityId: deal.id,
      name: deal.name,
      companyName: deal.companyName,
      sponsor: { id: deal.sponsorId, name: deal.sponsorName ?? NOT_VISIBLE },
      dealType: deal.dealType,
      offeredOn: deal.receivedDate,
      answer,
      answeredOn,
      days: daysToAnswer(deal.receivedDate, answeredOn),
      passReasonCode: deal.passReasonCode,
      passNote: deal.passNote,
      currency: deal.currency,
      offered: deal.offeredAmount,
      asked: money(held?.asked) ?? deal.askedAmount,
      received: held === undefined ? deal.receivedAmount : money(held.received),
      clients: known.sort((a, b) => compareText(a.name, b.name)),
      hasOtherClients: known.length < clients.size,
      followUp,
    };
  });
  return logOffers(items);
}
