import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { AdapterSet, Principal } from '@pb/adapters';
import { CALC_VERSION, D, ONE, ZERO, againstLimit } from '@pb/calc';
import type { Decimal } from '@pb/calc';
import { LIMIT_MEASURES, limitMeasure } from '@pb/contracts';
import type {
  CountedOne,
  DealLimit,
  DealLimits,
  LimitList,
  LimitOnRecord,
  LimitRow,
} from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { mayBeNamed } from '../book/records-parties.js';
import { bookSettingsOf } from '../book/settings.js';
import type { BookDefinitions } from '../book/settings.js';
import { dealTakes, loadVehicleHoldings } from '../capital-left/holdings.js';
import type { VehicleHoldings } from '../capital-left/holdings.js';
import { zoneOf } from '../common/dates.js';
import { configDecimal, configError } from '../common/definitions.js';
import { grouped } from '../common/grouped.js';
import { compareText } from '../common/order.js';
import { ProblemError } from '../common/problem.js';
import { ADAPTERS, DEFINITIONS } from '../common/tokens.js';
import { DbService } from '../db/db.service.js';
import { allocationsOf, loadAllocationRows } from '../pipeline/allocations.js';
import { ENTITY, NOT_FOUND, loadOpportunities, stageOf } from '../pipeline/rows.js';
import { str } from '../portfolio/metrics.js';
import {
  clientTakes,
  exposureOfClient,
  exposureOfVehicle,
  knownBy,
  linedBy,
  placesOfDeal,
} from './counted.js';
import type { Counted, Exposure, Known, Place } from './counted.js';

/*
 * The limits on record beside what is held and agreed (docs/08 rule 27.5, decision 0041 D27). Whose
 * limits a caller is told of is what row-level security leaves of mon.exposure_limit, and what
 * counts against them is what the caller may read of the book.
 */

type Holder = LimitOnRecord['holder'];

/** How many lines of a limit are answered beside the ones that are over or near. */
const LARGEST = 5;

const byHolder = (a: LimitOnRecord, b: LimitOnRecord): number =>
  // The vehicles before the clients.
  compareText(b.holder.kind, a.holder.kind) ||
  compareText(a.holder.name, b.holder.name) ||
  LIMIT_MEASURES.indexOf(a.measure) - LIMIT_MEASURES.indexOf(b.measure) ||
  compareText(a.asOf, b.asOf);

const byTitle = (title: string): string => title.trim().toLowerCase();

/** The documents of these titles, by the title: only where the caller may open exactly one. */
async function loadDocuments(
  tx: Tx,
  titles: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  if (titles.length === 0) return new Map();
  const d = schema.document;
  const title = sql<string>`lower(btrim(${d.title}))`;
  const rows = await tx
    .select({ id: d.id, title })
    .from(d)
    .where(inArray(title, [...new Set(titles.map(byTitle))]));
  const ids = grouped(
    rows,
    (row) => row.title,
    ({ id }) => id,
  );
  return new Map(
    [...ids].flatMap(([key, [id, second]]) =>
      id === undefined || second !== undefined ? [] : [[key, id] as const],
    ),
  );
}

interface Limits {
  inForce: LimitOnRecord[];
  /** The last word on record is that there is none. */
  ended: LimitOnRecord[];
  later: LimitOnRecord[];
}

/** Every limit the caller may read: for each holder and what it is on, the one in force on the day. */
async function loadLimits(tx: Tx, asOf: string, where?: SQL): Promise<Limits> {
  const l = schema.exposureLimit;
  const rows = await tx
    .select({
      id: l.id,
      vehicle: { id: schema.vehicle.id, name: schema.vehicle.name },
      client: { id: schema.client.id, name: schema.client.name },
      measure: l.measure,
      share: l.share,
      asOf: l.asOf,
      document: l.document,
      page: l.page,
      note: l.note,
    })
    .from(l)
    .leftJoin(schema.vehicle, eq(schema.vehicle.id, l.vehicleId))
    .leftJoin(schema.client, eq(schema.client.id, l.clientId))
    .where(and(eq(l.status, 'record_status.approved'), where))
    .orderBy(asc(l.asOf), asc(l.id));
  const documents = await loadDocuments(
    tx,
    rows.flatMap(({ document }) => document ?? []),
  );
  const all = rows.flatMap(({ vehicle, client, measure, share, ...row }): LimitOnRecord[] => {
    const holder: Holder | null =
      vehicle !== null
        ? { kind: 'vehicle', ...vehicle }
        : client !== null
          ? { kind: 'client', ...client }
          : null;
    if (holder === null) return [];
    const documentId = documents.get(byTitle(row.document ?? '')) ?? null;
    const limit = D(share).toFixed();
    return [{ ...row, holder, measure: limitMeasure.parse(measure), limit, documentId }];
  });
  const each = grouped(
    all.toSorted(byHolder),
    ({ holder, measure }) => `${holder.id}|${measure}`,
    (one) => one,
  );
  const last = [...each.values()].flatMap((its) => its.findLast((one) => one.asOf <= asOf) ?? []);
  const isEnded = ({ limit }: LimitOnRecord): boolean => ONE.lte(limit);
  return {
    inForce: last.filter((one) => !isEnded(one)),
    ended: last.filter(isEnded),
    later: [...each.values()].flat().filter((one) => one.asOf > asOf),
  };
}

/** Every company and fund on record that the caller may know of. */
async function loadKnown(tx: Tx): Promise<Known> {
  const c = schema.portfolioCompany;
  const f = schema.sponsorFund;
  return knownBy(
    await tx
      .select({
        id: c.id,
        name: c.name,
        canonicalName: c.canonicalName,
        sector: c.sector,
        geography: c.geography,
      })
      .from(c)
      .where(await mayBeNamed(tx)),
    await tx.select({ id: f.id, name: f.name, canonicalName: f.canonicalName }).from(f),
  );
}

const clientsOf = (limits: readonly LimitOnRecord[]): string[] => [
  ...new Set(limits.flatMap(({ holder }) => (holder.kind === 'client' ? [holder.id] : []))),
];

/**
 * The vehicles in which each of these clients has a part: by what it committed to one, or by a
 * commitment or a line of a deal of its own there. It has nothing of any other.
 */
async function vehiclesOf(
  tx: Tx,
  clientIds: readonly string[],
): Promise<ReadonlyMap<string, readonly string[]>> {
  if (clientIds.length === 0) return new Map();
  const rows: { clientId: string | null; vehicleId: string }[] = [];
  for (const from of [schema.lpCommitment, schema.commitment, schema.allocation])
    rows.push(
      ...(await tx
        .selectDistinct({ clientId: from.clientId, vehicleId: from.vehicleId })
        .from(from)
        .where(inArray(from.clientId, [...clientIds]))),
    );
  return grouped(
    rows,
    ({ clientId }) => clientId,
    ({ vehicleId }) => vehicleId,
  );
}

const named = ({ kind, id, name }: Counted): CountedOne => ({ kind, id, name });

/** One limit beside everything that counts against it. */
function rowOf(
  limit: LimitOnRecord,
  { committed, counted, withoutShare }: Exposure,
  { nearAt, currency }: { nearAt: Decimal; currency: string },
): LimitRow {
  const { places, lines, unplaced } = linedBy(limit.measure, counted);
  const answer = againstLimit({
    limit: limit.limit,
    nearAt,
    base: committed,
    lines,
    unplaced: unplaced.map(({ amount }) => amount),
  });
  const shown = answer.lines.filter(
    ({ standing }, at) => at < LARGEST || standing === 'over' || standing === 'near',
  );
  const open = counted.filter(
    ({ amount, places: its }) => amount === null && its[limit.measure] !== undefined,
  );
  const noShare = withoutShare.filter(({ id }) => open.some(({ vehicleId }) => vehicleId === id));
  return {
    ...limit,
    currency,
    committed: str(committed),
    allowed: answer.allowed,
    standing: answer.standing,
    reason: answer.reason,
    lines: shown.map(({ key, ...line }) => {
      const { id, name } = places.get(key)!;
      return { id, name, ...line };
    }),
    others: answer.lines.length - shown.length,
    unplaced: { known: answer.unplaced, items: unplaced.map(named) },
    withoutAmount: open
      .filter(({ vehicleId }) => !noShare.some(({ id }) => id === vehicleId))
      .map(named),
    withoutShare: noShare,
  };
}

/* ---- a deal beside the limits ---- */

/** The lines of a deal for one vehicle. */
type DealLines = Parameters<typeof dealTakes>[0];

interface Taking {
  /** Null for a client whose share of a vehicle is not on record. */
  takes: Decimal | null;
  basis: DealLimit['basis'];
}

/** What a vehicle or a client takes of a deal; null where that is nothing. */
function takenBy(
  { kind, id }: Holder,
  vehicles: readonly VehicleHoldings[],
  lines: ReadonlyMap<string, DealLines>,
  asOf: string,
): Taking | null {
  const parts = vehicles
    .map((held): Taking => {
      const its = lines.get(held.vehicle.id) ?? [];
      if (kind === 'vehicle') {
        const { amount, basis } = dealTakes(held.vehicle.id === id ? its : []);
        return { takes: amount, basis };
      }
      const own = dealTakes(its.filter(({ clientId }) => clientId === null || clientId === id));
      return { takes: clientTakes(held, id, asOf, own.parts), basis: own.basis };
    })
    .filter(({ takes }) => takes?.isZero() !== true);
  if (parts.length === 0) return null;
  return {
    takes: parts.reduce<Decimal | null>(
      (sum, { takes }) => (sum === null || takes === null ? null : sum.plus(takes)),
      ZERO,
    ),
    basis: parts.some(({ basis }) => basis === 'asked') ? 'asked' : 'received',
  };
}

/** Where one line of a limit stands with something added to it. */
function lineWith(
  { measure, limit }: LimitOnRecord,
  { committed, counted }: Exposure,
  nearAt: Decimal,
  { key }: Place,
  added: readonly (Decimal | null)[],
): NonNullable<DealLimit['after']> {
  const { lines, unplaced } = linedBy(measure, counted);
  const held = lines.find((line) => line.key === key)?.amounts ?? [];
  const { key: _key, ...line } = againstLimit({
    ...{ limit, nearAt, base: committed },
    lines: [{ key, amounts: [...held, ...added] }],
    unplaced: unplaced.map(({ amount }) => amount),
  }).lines[0]!;
  return line;
}

/** The worst first: over, near, not known, within; then the one that is fullest. */
const RANK = { over: 0, near: 1, within: 3 } as const;
const rankOf = ({ after }: DealLimit): number => {
  const standing = after?.standing ?? null;
  return standing === null ? 2 : RANK[standing];
};
const fullness = ({ after, limit }: DealLimit): Decimal => D(after?.share ?? '0').div(limit);
const byStanding = (a: DealLimit, b: DealLimit): number =>
  rankOf(a) - rankOf(b) || fullness(b).comparedTo(fullness(a)) || byHolder(a, b);

@Injectable()
export class LimitsService {
  constructor(
    private readonly db: DbService,
    @Inject(ADAPTERS) private readonly adapters: AdapterSet,
    @Inject(DEFINITIONS)
    private readonly definitions: BookDefinitions & { limits?: { nearAt?: unknown } },
  ) {}

  /** From which part of a limit on it is said to be near. */
  private nearAt(): Decimal {
    const nearAt = configDecimal(this.definitions.limits?.nearAt, 'limits.nearAt');
    if (nearAt.lte(ZERO) || nearAt.gt(ONE)) throw configError('limits.nearAt');
    return nearAt;
  }

  /** What counts for whoever has a limit, worked out once for each. */
  private exposures(
    vehicles: readonly VehicleHoldings[],
    known: Known,
    asOf: string,
  ): (holder: Holder) => { exposure: Exposure; currency: string } {
    const done = new Map<string, { exposure: Exposure; currency: string }>();
    return ({ kind, id }) => {
      const before = done.get(id);
      if (before !== undefined) return before;
      const held = vehicles.find(({ vehicle }) => vehicle.id === id);
      const own =
        kind === 'client' || held === undefined
          ? {
              exposure: exposureOfClient(vehicles, known, id, asOf),
              currency: bookSettingsOf(this.definitions).currency,
            }
          : {
              exposure: exposureOfVehicle(held, known, asOf),
              currency: held.vehicle.currency,
            };
      done.set(id, own);
      return own;
    };
  }

  /** What the vehicles hold that the limits of these are compared with: a client has a part of several. */
  private async held(
    tx: Tx,
    asOf: string,
    limits: readonly LimitOnRecord[],
    partsOf: ReadonlyMap<string, readonly string[]>,
  ): Promise<VehicleHoldings[]> {
    const vehicleIds = new Set(
      limits.flatMap(({ holder: { kind, id } }) =>
        kind === 'vehicle' ? [id] : (partsOf.get(id) ?? []),
      ),
    );
    const { clock } = this.adapters;
    return (await loadVehicleHoldings(tx, { asOf, clock, vehicleIds: [...vehicleIds] })).vehicles;
  }

  /**
   * The limits in force and where each stands. It says what the clients of a vehicle, or a client,
   * committed, so whoever is told of one is on the trail (SEC-11.1).
   */
  async list(
    principal: Principal,
    requestId: string,
    {
      asOf,
      vehicleId,
      clientId,
    }: { asOf: string; vehicleId?: string | undefined; clientId?: string | undefined },
  ): Promise<LimitList> {
    const nearAt = this.nearAt();
    const l = schema.exposureLimit;
    return this.db.run(principal, requestId, async (tx, audit) => {
      const { inForce, ended, later } = await loadLimits(
        tx,
        asOf,
        and(
          vehicleId === undefined ? undefined : eq(l.vehicleId, vehicleId),
          clientId === undefined ? undefined : eq(l.clientId, clientId),
        ),
      );
      const answer = (items: LimitRow[]): LimitList => ({
        ...{ asOf, nearAt: nearAt.toFixed(), items, ended, later },
        calcVersion: CALC_VERSION,
      });
      if (inForce.length === 0) return answer([]);
      const partsOf = await vehiclesOf(tx, clientsOf(inForce));
      const vehicles = await this.held(tx, asOf, inForce, partsOf);
      // Only a deal is placed by what else is on record.
      const hasDeals = vehicles.some(({ deals }) => deals.length > 0);
      const of = this.exposures(vehicles, hasDeals ? await loadKnown(tx) : knownBy([], []), asOf);
      await audit({
        action: 'exposure_limit.read',
        ...(vehicleId !== undefined
          ? { entity: 'core.vehicle', entityId: vehicleId }
          : clientId !== undefined
            ? { entity: 'core.client', entityId: clientId }
            : { entity: 'mon.exposure_limit' }),
      });
      return answer(
        inForce.map((limit) => {
          const { exposure, currency } = of(limit.holder);
          return rowOf(limit, exposure, { nearAt, currency });
        }),
      );
    });
  }

  /** Where the limits of whoever takes a part of a deal stand without it, and with it. */
  async ofDeal(
    principal: Principal,
    requestId: string,
    id: string,
    asOf: string,
  ): Promise<DealLimits> {
    const nearAt = this.nearAt();
    return this.db.run(principal, requestId, async (tx, audit) => {
      const deal = (
        await loadOpportunities(tx, {
          zone: zoneOf(this.adapters.clock),
          where: eq(schema.opportunity.id, id),
        })
      )[0];
      if (deal === undefined) throw new ProblemError(404, 'not-found', NOT_FOUND);
      const answer = (
        rest: Partial<Pick<DealLimits, 'open' | 'items' | 'withoutLimit'>>,
      ): DealLimits => ({
        ...{ opportunityId: id, asOf, nearAt: nearAt.toFixed() },
        ...{ open: null, items: [], withoutLimit: [], calcVersion: CALC_VERSION },
        ...rest,
      });
      const stage = stageOf(deal.stage);
      if (stage === 'Closed' || stage === 'Passed') return answer({ open: 'settled' });
      const rows = await loadAllocationRows(tx, allocationsOf(id, deal.investmentId));
      if (rows.length === 0) return answer({ open: 'no_vehicle' });
      const lines = grouped(
        rows,
        ({ vehicle }) => vehicle.id,
        ({ client, requested, received }) => ({
          clientId: client?.id ?? null,
          requested,
          received,
        }),
      );
      const { inForce } = await loadLimits(tx, asOf);
      const partsOf = await vehiclesOf(tx, clientsOf(inForce));
      const limits = inForce.filter(({ holder: { kind, id: holderId } }) =>
        (kind === 'vehicle' ? [holderId] : (partsOf.get(holderId) ?? [])).some((one) =>
          lines.has(one),
        ),
      );
      const withoutLimit = [
        ...new Map(rows.map(({ vehicle }) => [vehicle.id, vehicle])).values(),
      ].filter((vehicle) => !limits.some(({ holder }) => holder.id === vehicle.id));
      if (limits.length === 0) return answer({ withoutLimit });

      // From its approval on the deal stands among what the vehicles agreed to: it is counted once.
      const vehicles = (await this.held(tx, asOf, limits, partsOf)).map((held) => ({
        ...held,
        deals: held.deals.filter((one) => one.deal.row.id !== id),
      }));
      const known = await loadKnown(tx);
      const of = this.exposures(vehicles, known, asOf);
      const places = placesOfDeal(deal, known);
      const items = limits.flatMap((limit): DealLimit[] => {
        const place = places[limit.measure];
        const taken = takenBy(limit.holder, vehicles, lines, asOf);
        if (place === undefined || taken === null) return [];
        const { exposure, currency } = of(limit.holder);
        const { committed } = exposure;
        const at = (...added: (Decimal | null)[]): DealLimit['after'] =>
          place === null ? null : lineWith(limit, exposure, nearAt, place, added);
        return [
          {
            ...limit,
            currency,
            committed: str(committed),
            allowed: againstLimit({
              ...{ limit: limit.limit, nearAt, base: committed },
              ...{ lines: [], unplaced: [] },
            }).allowed,
            place: place === null ? null : { id: place.id, name: place.name },
            takes: str(taken.takes),
            basis: taken.basis,
            before: at(),
            after: at(taken.takes),
          },
        ];
      });
      if (items.length > 0)
        await audit({ action: 'exposure_limit.read', entity: ENTITY, entityId: id });
      return answer({ items: items.toSorted(byStanding), withoutLimit });
    });
  }
}
