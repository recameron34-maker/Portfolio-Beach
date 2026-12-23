import { and, asc, desc, eq, exists, gt, inArray, isNotNull, lte, not, or, sql } from 'drizzle-orm';
import type { AnyColumn, SQL } from 'drizzle-orm';
import type { Clock } from '@pb/adapters';
import {
  D,
  ONE,
  SHARES_MAY_MISS,
  ZERO,
  capitalLeft,
  commitmentCounts,
  commitmentTakes,
  investmentCounts,
  investmentTakes,
  latestStatement,
  onRecordAfter,
  openAsLastStated,
  positionOnDate,
  summarizeFlows,
} from '@pb/calc';
import type {
  CapitalLeft,
  Decimal,
  PaymentRecord,
  PaymentsKnown,
  PositionOnDate,
  Taken,
} from '@pb/calc';
import { capitalNoticeState } from '@pb/contracts';
import type { DealStage } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { stageOnDate } from '@pb/report-engine';
import { isSettled } from '@pb/workflows';
import { zoneOf } from '../common/dates.js';
import { grouped } from '../common/grouped.js';
import { compareText } from '../common/order.js';
import { loadMovesOf, loadOpportunities, stageOf } from '../pipeline/rows.js';
import type { LoadedOpportunity } from '../pipeline/rows.js';
import { loadCommitments } from '../portfolio/commitments.js';
import type { LoadedCommitment } from '../portfolio/commitments.js';
import { figuresInput, loadInvestmentsOnRecord } from '../portfolio/loaders.js';
import type { PositionOnRecord } from '../portfolio/loaders.js';
import { onDate, typedFlows } from '../portfolio/metrics.js';
import { stillAtCostOn } from '../portfolio/parts-sold.js';

/*
 * What each vehicle holds, has promised and keeps back, and what its clients committed, on a day
 * (docs/08 rules 27.4 and 27.5, decision 0041 D27). Every investment, commitment and deal stands in
 * it once, with what it takes of its vehicle and what it counts against a limit. All of it is read
 * as the caller may read it: what is past a wall is in no part and in no sum, and nothing says that
 * there is more.
 */

const alloc = schema.allocation;
const opp = schema.opportunity;
const notice = schema.capitalNotice;
const flow = schema.cashFlow;

export interface InvestmentHolding {
  position: PositionOnRecord;
  knownBy: PaymentsKnown['by'] | null;
  /**
   * What its vehicle committed to it: by its last schedule or statement that says so, or else what
   * it got of the deal it came from.
   */
  committed: { amount: Decimal; by: 'stated' | 'deal' } | null;
  /** What a schedule or a statement says may still be called for it, brought to the day. */
  open: Decimal | null;
  /** What is still invested in it at cost (rule 27.2). */
  atCost: Decimal | null;
  /** Called for it by the day and not paid by then. */
  called: Decimal;
  taken: Taken;
  /** What it counts against a limit; null where that is not on record. */
  counts: Decimal | null;
}

export interface CommitmentHolding {
  commitment: LoadedCommitment;
  knownBy: PaymentsKnown['by'] | null;
  isSold: boolean;
  taken: Taken;
  /** What it counts against a limit. */
  counts: Decimal;
}

/** What a vehicle takes of a deal agreed and not closed. */
export interface DealHolding {
  deal: AgreedDeal;
  amount: Decimal;
  /** `asked` while what one of its lines got is not on record, and what was asked for stands for it. */
  basis: 'received' | 'asked';
  /** What of it is for one client alone, and what for all of the vehicle: no client. */
  parts: readonly DealPart[];
}
export interface DealPart {
  clientId: string | null;
  amount: Decimal;
}
export interface AgreedDeal {
  row: LoadedOpportunity;
  /** The stage it was at on the day. */
  stage: DealStage;
}

export interface ClientCommitment {
  client: { id: string; name: string };
  amount: string;
  date: string;
  closingNumber: number;
  share: string | null;
}

export interface VehicleHoldings {
  vehicle: { id: string; name: string; currency: string; investmentPeriodEnd: string | null };
  /** Every client's commitment on record, one made after the day too, by closing and name. */
  clients: ClientCommitment[];
  investments: InvestmentHolding[];
  commitments: CommitmentHolding[];
  /** One client's own commitments beside the pool of several: not paid from what they committed together. */
  outside: CommitmentHolding[];
  deals: DealHolding[];
  /** Every reserve in force from some day on, the newest first. */
  reserves: { id: string; asOf: string; amount: string; reason: string }[];
}

/**
 * What is known of the payments by the day: each of them while all are on record, what they come to
 * where a statement says it, and null while neither does (docs/08 section 18).
 */
function paymentsBy(
  record: PaymentRecord,
  { totals, stated, addedAfter }: PositionOnDate,
): PaymentsKnown | null {
  if (totals.contributions === null) return null;
  const paid = record.flows.filter(({ date }) => date <= record.asOf);
  if (addedAfter === null && totals.distributions !== null)
    return paid.length === 0 && stated === null ? null : { by: 'payments', flows: paid };
  const since = addedAfter === null ? summarizeFlows(paid) : onRecordAfter(record, addedAfter);
  return {
    by: 'totals',
    paidIn: totals.contributions,
    recallable: totals.recallable,
    backSince: since.recallable,
  };
}
const recordOf = ({ flows, statements }: PositionOnRecord, asOf: string): PaymentRecord => ({
  flows: typedFlows(flows),
  statements,
  asOf,
});
const paymentsOf = (position: PositionOnRecord, asOf: string): PaymentsKnown | null =>
  paymentsBy(recordOf(position, asOf), onDate(figuresInput(position), asOf));

/** The same for a commitment: from its investment where it has one, which holds its payments then. */
function paymentsOfCommitment(
  { row, own }: LoadedCommitment,
  position: PositionOnRecord | undefined,
  asOf: string,
): PaymentsKnown | null {
  if (position !== undefined) return paymentsOf(position, asOf);
  if (own !== null)
    return paymentsBy({ ...own, asOf }, positionOnDate({ ...own, asOf, exitDate: null }));
  // Its investment is entered after the day: what its own row says is all there is.
  return row.called === null
    ? null
    : { by: 'totals', paidIn: row.called, recallable: row.recallable, backSince: '0' };
}

/** What was called for investments by the day and not paid by then, by the investment. */
async function loadOpenCalls(
  tx: Tx,
  asOf: string,
  where: SQL | undefined,
): Promise<ReadonlyMap<string, Decimal[]>> {
  const answered = tx
    .select({ one: sql`1` })
    .from(flow)
    .where(and(eq(flow.sourceNoticeId, notice.id), eq(flow.status, 'record_status.approved')));
  const paidByThen = tx
    .select({ one: sql`1` })
    .from(flow)
    .where(
      and(
        eq(flow.sourceNoticeId, notice.id),
        eq(flow.status, 'record_status.approved'),
        lte(flow.flowDate, asOf),
      ),
    );
  const rows = await tx
    .select({
      investmentId: notice.investmentId,
      amount: notice.amount,
      state: notice.state,
      isPaid: sql<boolean>`exists ${answered}`,
    })
    .from(notice)
    .where(
      and(
        eq(notice.noticeType, 'notice_type.capital_call'),
        isNotNull(notice.investmentId),
        lte(notice.issueDate, asOf),
        not(exists(paidByThen)),
        where,
      ),
    );
  // One whose payment is dated later was open on the day, whatever its state says now.
  const open = rows.filter(
    ({ isPaid, state }) => isPaid || !isSettled(capitalNoticeState.parse(state)),
  );
  return grouped(
    open,
    ({ investmentId }) => investmentId,
    ({ amount }) => D(amount),
  );
}

/** The deals that were at Approved or Closing at some time, each with the stage it was at on the day. */
async function loadDealsOnce(tx: Tx, asOf: string, clock: Clock): Promise<AgreedDeal[]> {
  const agreed: DealStage[] = ['Approved', 'Closing'];
  const h = schema.opportunityStageHistory;
  const came = tx
    .select({ one: sql`1` })
    .from(h)
    .where(and(eq(h.opportunityId, opp.id), inArray(h.toStage, agreed)));
  const rows = await loadOpportunities(tx, {
    zone: zoneOf(clock),
    where: and(lte(opp.receivedDate, asOf), or(inArray(opp.stage, agreed), exists(came)))!,
    orderBy: [asc(opp.name), asc(opp.id)],
  });
  const moves = await loadMovesOf(
    tx,
    rows.map(({ id }) => id),
  );
  return rows.flatMap((row) => {
    const at = stageOnDate(
      {
        receivedDate: row.receivedDate,
        stage: stageOf(row.stage),
        moves: (moves.get(row.id) ?? [])
          .toSorted((a, b) => compareText(a.at, b.at))
          .map(({ fromStage, toStage, at: moment }) => ({
            // The instant is written in UTC and says no zone.
            on: clock.dayOf(`${moment}Z`),
            fromStage: fromStage === null ? null : stageOf(fromStage),
            toStage: stageOf(toStage),
          })),
      },
      asOf,
    );
    return at === null ? [] : [{ row, stage: at.stage }];
  });
}

type Line = Pick<
  typeof alloc.$inferSelect,
  'opportunityId' | 'investmentId' | 'vehicleId' | 'clientId' | 'requested' | 'received'
>;
const sumOf = (lines: readonly Line[], of: (line: Line) => string | null): Decimal =>
  lines.reduce((sum, line) => sum.plus(of(line) ?? '0'), ZERO);

/** What a vehicle got by some lines; null where there is none, or what one of them got is not on record. */
const gotBy = (lines: readonly Line[]): Decimal | null =>
  lines.length === 0 || lines.some(({ received }) => received === null)
    ? null
    : sumOf(lines, ({ received }) => received);

/** What some lines of a deal come to for their vehicle: what each got, or else what was asked for it. */
export function dealTakes(
  lines: readonly Pick<Line, 'clientId' | 'requested' | 'received'>[],
): Omit<DealHolding, 'deal'> {
  const parts = lines.map(({ clientId, received, requested }) => ({
    clientId,
    amount: D(received ?? requested),
  }));
  return {
    parts,
    amount: parts.reduce((sum, { amount }) => sum.plus(amount), ZERO),
    basis: lines.some(({ received }) => received === null) ? 'asked' : 'received',
  };
}

/**
 * What the vehicles take of the deals agreed by the day and not closed, by the vehicle, and those
 * no vehicle is named for yet. A line whose investment is entered by the day is counted there, and
 * one whose investment comes after the day stands with its deal until then, closed or not.
 */
async function loadAgreed(
  tx: Tx,
  asOf: string,
  clock: Clock,
  lines: readonly Line[],
): Promise<{ byVehicle: ReadonlyMap<string, DealHolding[]>; unplaced: AgreedDeal[] }> {
  const inv = schema.investment;
  const deals = await loadDealsOnce(tx, asOf, clock);
  const later = new Set(
    (await tx.select({ id: inv.id }).from(inv).where(gt(inv.entryDate, asOf))).map(({ id }) => id),
  );
  const byDeal = grouped(
    lines,
    ({ opportunityId }) => opportunityId,
    (line) => line,
  );
  // The lines of a position older than the pipeline name the position alone.
  const byInvestment = grouped(
    lines.filter(({ opportunityId }) => opportunityId === null),
    ({ investmentId }) => investmentId,
    (line) => line,
  );
  const holdings: { vehicleId: string; held: DealHolding }[] = [];
  const unplaced: AgreedDeal[] = [];
  for (const deal of deals) {
    const { id, investmentId } = deal.row;
    const own = [
      ...(byDeal.get(id) ?? []),
      ...(investmentId === null ? [] : (byInvestment.get(investmentId) ?? [])),
    ];
    const isAgreed = deal.stage === 'Approved' || deal.stage === 'Closing';
    if (isAgreed && own.length === 0) unplaced.push(deal);
    // An investment that is neither entered by the day nor known to come later is past a wall.
    const open = own.filter((line) =>
      line.investmentId === null
        ? isAgreed
        : later.has(line.investmentId) && (isAgreed || deal.stage === 'Closed'),
    );
    const ofVehicles = grouped(
      open,
      ({ vehicleId }) => vehicleId,
      (line) => line,
    );
    for (const [vehicleId, its] of ofVehicles) {
      const takes = dealTakes(its);
      if (!takes.amount.isZero()) holdings.push({ vehicleId, held: { deal, ...takes } });
    }
  }
  return {
    byVehicle: grouped(
      holdings,
      ({ vehicleId }) => vehicleId,
      ({ held }) => held,
    ),
    unplaced,
  };
}

/** What an investment takes of its vehicle, with what that is known from. */
function investmentHolding(
  position: PositionOnRecord,
  asOf: string,
  lines: readonly Line[],
  calls: readonly Decimal[],
): InvestmentHolding {
  const { statements, row } = position;
  const isSold = !row.isActive;
  const said = latestStatement(statements, asOf, (one) => one.committed !== null);
  const stated = said?.committed ?? null;
  const got = gotBy(lines);
  const committed: InvestmentHolding['committed'] =
    stated !== null
      ? { amount: D(stated), by: 'stated' }
      : got === null
        ? null
        : { amount: got, by: 'deal' };
  const open = openAsLastStated(recordOf(position, asOf), onDate(figuresInput(position), asOf));
  const cost = stillAtCostOn({ ...position, exitDate: row.exitDate }, asOf).amount;
  const atCost = cost === null ? null : D(cost);
  const called = calls.reduce((sum, amount) => sum.plus(amount), ZERO);
  const paid = paymentsOf(position, asOf);
  const held = { paid, committed: committed?.amount ?? null, open, atCost, called, isSold };
  const counts = investmentCounts(held);
  return {
    ...{ position, knownBy: paid?.by ?? null, committed, open, atCost, called },
    taken: investmentTakes(held),
    counts: counts === null ? null : D(counts),
  };
}

/** What a commitment to a fund takes of its vehicle, with what that is known from. */
function commitmentHolding(
  commitment: LoadedCommitment,
  position: PositionOnRecord | undefined,
  asOf: string,
): CommitmentHolding {
  const { amount, unfunded } = commitment.row;
  const paid = paymentsOfCommitment(commitment, position, asOf);
  const isSold = position !== undefined && !position.row.isActive;
  const held = { amount, paid, unfunded, isSold };
  return {
    ...{ commitment, knownBy: paid?.by ?? null, isSold },
    taken: commitmentTakes(held),
    counts: D(commitmentCounts(held)),
  };
}

async function loadClients(tx: Tx, where: SQL | undefined) {
  const l = schema.lpCommitment;
  const rows = await tx
    .select({
      vehicleId: l.vehicleId,
      client: { id: schema.client.id, name: schema.client.name },
      amount: l.amount,
      date: l.commitmentDate,
      closingNumber: l.closingNumber,
      share: l.ownershipPct,
    })
    .from(l)
    .innerJoin(schema.client, eq(schema.client.id, l.clientId))
    .where(where);
  return grouped(
    rows.toSorted(
      (a, b) => a.closingNumber - b.closingNumber || compareText(a.client.name, b.client.name),
    ),
    ({ vehicleId }) => vehicleId,
    ({ vehicleId: _v, ...client }): ClientCommitment => client,
  );
}

async function loadReserves(tx: Tx, where: SQL | undefined) {
  const r = schema.vehicleReserve;
  const rows = await tx
    .select({
      vehicleId: r.vehicleId,
      id: r.id,
      asOf: r.asOf,
      amount: r.amount,
      reason: r.reason,
    })
    .from(r)
    .where(and(eq(r.status, 'record_status.approved'), where))
    .orderBy(desc(r.asOf), asc(r.id));
  return grouped(
    rows,
    ({ vehicleId }) => vehicleId,
    ({ vehicleId: _v, ...reserve }) => reserve,
  );
}

/**
 * Whether one client's own commitment is its vehicle's: in a vehicle of that client alone. A share
 * that is not the whole says that there are others, whoever of them the caller may read.
 */
const isOfItAlone = (clients: readonly ClientCommitment[], clientId: string): boolean =>
  clients.every(
    ({ client, share }) =>
      client.id === clientId && (share === null || ONE.minus(share).lte(SHARES_MAY_MISS)),
  );

/** The reserve in force on the day: the newest that is not of a later one. */
export const reserveOn = (
  { reserves }: VehicleHoldings,
  asOf: string,
): VehicleHoldings['reserves'][number] | undefined =>
  reserves.find((reserve) => reserve.asOf <= asOf);

/** Rule 27.4 for one vehicle, over what it holds. */
export const leftOf = (held: VehicleHoldings, asOf: string): CapitalLeft =>
  capitalLeft({
    asOf,
    clients: held.clients,
    holdings: [...held.investments, ...held.commitments].map(({ taken }) => taken),
    deals: held.deals.map(({ amount }) => amount),
    reserve: reserveOn(held, asOf)?.amount ?? null,
  });

/**
 * Every vehicle in the order of the list of vehicles, or the ones asked for, with what it holds on
 * the day; and the deals agreed that no vehicle is named for, whichever are asked for.
 */
export async function loadVehicleHoldings(
  tx: Tx,
  opts: { asOf: string; clock: Clock; vehicleIds?: readonly string[] | undefined },
): Promise<{ vehicles: VehicleHoldings[]; unplacedDeals: AgreedDeal[] }> {
  const { asOf, clock, vehicleIds } = opts;
  const of = (column: AnyColumn): SQL | undefined =>
    vehicleIds === undefined ? undefined : inArray(column, [...vehicleIds]);
  const v = schema.vehicle;
  const vehicles = await tx
    .select({
      id: v.id,
      name: v.name,
      currency: v.currency,
      investmentPeriodEnd: v.investmentPeriodEnd,
    })
    .from(v)
    .where(of(v.id))
    .orderBy(desc(v.vintage), asc(v.name), asc(v.id));
  if (vehicles.length === 0) return { vehicles: [], unplacedDeals: [] };
  const clients = await loadClients(tx, of(schema.lpCommitment.vehicleId));
  const reserves = await loadReserves(tx, of(schema.vehicleReserve.vehicleId));
  const positions = await loadInvestmentsOnRecord(tx, asOf, of(schema.investment.vehicleId));
  const commitments = await loadCommitments(tx, asOf, of(schema.commitment.vehicleId));
  const calls = await loadOpenCalls(tx, asOf, of(notice.vehicleId));
  // Every line of every deal: whether one names any vehicle is asked of a deal, whichever this is of.
  const lines = await tx
    .select({
      opportunityId: alloc.opportunityId,
      investmentId: alloc.investmentId,
      vehicleId: alloc.vehicleId,
      clientId: alloc.clientId,
      requested: alloc.requested,
      received: alloc.received,
    })
    .from(alloc);
  const agreed = await loadAgreed(tx, asOf, clock, lines);

  const linesOf = grouped(
    lines,
    ({ investmentId }) => investmentId,
    (line) => line,
  );
  const positionOf = new Map(positions.map((position) => [position.row.id, position]));
  // A position that carries a commitment to a fund is counted by its commitment, never twice.
  const carries = new Set(commitments.flatMap(({ row }) => row.positionId ?? []));
  const invested = grouped(
    positions.filter(({ row }) => !carries.has(row.id)),
    ({ row }) => row.vehicleId,
    (position) => {
      const { id } = position.row;
      return investmentHolding(position, asOf, linesOf.get(id) ?? [], calls.get(id) ?? []);
    },
  );
  const committed = grouped(
    commitments,
    ({ row }) => row.vehicleId,
    (commitment) => {
      const { positionId } = commitment.row;
      const position = positionId === null ? undefined : positionOf.get(positionId);
      return commitmentHolding(commitment, position, asOf);
    },
  );
  return {
    unplacedDeals: agreed.unplaced,
    vehicles: vehicles.map((vehicle) => {
      const its = clients.get(vehicle.id) ?? [];
      const isPool = ({ commitment: { clientId } }: CommitmentHolding): boolean =>
        clientId === null || isOfItAlone(its, clientId);
      const all = committed.get(vehicle.id) ?? [];
      return {
        vehicle,
        clients: its,
        investments: invested.get(vehicle.id) ?? [],
        commitments: all.filter(isPool),
        outside: all.filter((commitment) => !isPool(commitment)),
        deals: agreed.byVehicle.get(vehicle.id) ?? [],
        reserves: reserves.get(vehicle.id) ?? [],
      };
    }),
  };
}
