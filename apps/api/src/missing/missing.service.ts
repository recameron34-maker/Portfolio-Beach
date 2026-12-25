import { Inject, Injectable } from '@nestjs/common';
import { eq, lte } from 'drizzle-orm';
import type { AdapterSet, Principal } from '@pb/adapters';
import { USEFUL_NEEDS } from '@pb/contracts';
import type { BookKind, BookNeed, BookValues, MissingData, MissingRecord } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { loadOperatingRows } from '../analytics/analytics.service.js';
import { everyField, loadValuesOf } from '../book/records.js';
import { configInteger } from '../common/definitions.js';
import { compareText } from '../common/order.js';
import { ADAPTERS, DEFINITIONS } from '../common/tokens.js';
import { DbService } from '../db/db.service.js';
import { loadCommitments } from '../portfolio/commitments.js';
import { loadInvestmentsWithMetrics } from '../portfolio/loaders.js';
import type { NavSeriesOptions } from '../portfolio/metrics.js';
import { IN_ITS_OWN, inBookCurrency, loadExchanges } from '../portfolio/money.js';
import type { BookCurrency, CurrencyDefinitions } from '../portfolio/money.js';
import { readsClasses } from '../securities/records.js';
import { loadVersionRefs } from '../underwriting/rows.js';
import { RESTS_ON, judgeNeeds } from './needs.js';
import type {
  BookFacts,
  ClientShare,
  CurrencyFacts,
  Gap,
  HolderRecord,
  RecordWanted,
} from './needs.js';

/*
 * What is missing (docs/04 M1, decision 0041 D17): the rows every figure is worked out from, read
 * once as the person who asks, judged by the functions that work the figures out (needs.ts), and
 * each gap with the record that closes it, filled in with what is known. A position behind a wall
 * and a client's own commitment are in no count and in no gap of a person who may not see them
 * (SEC-5.2, SEC-5.3).
 */

/** The settings of the figures whose exchange rates are asked for. */
interface Definitions extends CurrencyDefinitions {
  priorYearPeriodEndToleranceDays?: unknown;
  analytics?: { navSeriesQuarters?: unknown };
}

/** What the facts of a book are read with. */
interface Settings {
  inBook: BookCurrency;
  series: NavSeriesOptions;
}

@Injectable()
export class MissingService {
  constructor(
    private readonly db: DbService,
    @Inject(ADAPTERS) private readonly adapters: AdapterSet,
    @Inject(DEFINITIONS) private readonly definitions: Definitions,
  ) {}

  async read(principal: Principal, requestId: string, asOf: string): Promise<MissingData> {
    const { analytics, priorYearPeriodEndToleranceDays } = this.definitions;
    const settings: Settings = {
      inBook: inBookCurrency(this.definitions),
      series: {
        quarters: configInteger(analytics?.navSeriesQuarters, 'analytics.navSeriesQuarters'),
        toleranceDays: configInteger(
          priorYearPeriodEndToleranceDays,
          'priorYearPeriodEndToleranceDays',
        ),
      },
    };
    return this.db.run(principal, requestId, async (tx, audit) => {
      const facts = await loadFacts(tx, principal, asOf, settings);
      await audit({ action: 'missing.read', entity: 'core.investment' });
      // Naming a client's own commitment, or its share of a vehicle, is a read of that (SEC-11.1).
      if (facts.commitments.some(({ row }) => row.clientName !== null))
        await audit({ action: 'commitment.read', entity: 'core.commitment' });
      if (facts.shares.length > 0) await audit({ action: 'client.read', entity: 'core.client' });

      const needs = judgeNeeds(facts).filter(({ of }) => of > 0);
      const recordOf = await loadWanted(
        tx,
        needs.flatMap(({ gaps }) => gaps),
        this.adapters.clock.zone,
      );
      const heldBackBy = (gaps: readonly Gap[]): number =>
        gaps.reduce((sum, { holdsBack }) => sum + holdsBack.length, 0);
      const isUseful = (need: BookNeed): number => Number(USEFUL_NEEDS.has(need));
      return {
        asOf,
        lines: needs.map(({ need, of, gaps }) => ({ need, has: of - gaps.length, of })),
        gaps: needs
          .filter(({ gaps }) => gaps.length > 0)
          .sort(
            (a, b) =>
              isUseful(a.need) - isUseful(b.need) || heldBackBy(b.gaps) - heldBackBy(a.gaps),
          )
          .map(({ need, gaps }) => ({
            need,
            holdsBack: RESTS_ON[need].filter((one) =>
              gaps.some(({ holdsBack }) => holdsBack.includes(one)),
            ),
            items: gaps.map((gap) => ({
              ...gap.about,
              why: gap.why,
              holdsBack: gap.holdsBack,
              record: recordOf(gap),
            })),
          })),
      };
    });
  }
}

/**
 * Everything on record by the date that the person may see, with what its needs are judged by. Each
 * is judged in its own currency: a figure that is there and waits for an exchange rate elsewhere is
 * not missing, the rate is.
 */
async function loadFacts(
  tx: Tx,
  principal: Principal,
  asOf: string,
  settings: Settings,
): Promise<BookFacts> {
  const positions = await loadInvestmentsWithMetrics(tx, asOf, IN_ITS_OWN);
  const ids = positions.map(({ row }) => row.id);
  const quarters = await loadOperatingRows(tx, ids);
  const versions = await loadVersionRefs(tx, ids);
  const commitments = await loadCommitments(tx, asOf, IN_ITS_OWN);
  const shares = await loadShares(tx, asOf);
  const held = [
    ...positions.map(({ row }) => row.currency),
    ...commitments.map(({ exchange }) => exchange.from),
    ...shares.map(({ currency }) => currency),
    ...[...quarters.values()].flat().map(({ currency }) => currency),
  ];
  return {
    asOf,
    positions: positions.map((p) => ({
      ...p,
      quarters: quarters.get(p.row.id) ?? [],
      versions: versions.get(p.row.id) ?? [],
    })),
    commitments,
    shares,
    withClasses: readsClasses(principal) ? await loadWithClasses(tx) : null,
    currencies: await loadCurrencies(tx, held, settings),
  };
}

/** What puts the figures into the currencies the pages show them in; null in a book of one. */
async function loadCurrencies(
  tx: Tx,
  held: readonly string[],
  { inBook, series }: Settings,
): Promise<CurrencyFacts | null> {
  const { id, currency } = schema.vehicle;
  const vehicles = await tx.select({ id, currency }).from(schema.vehicle);
  const each = new Set([inBook.currency, ...held, ...vehicles.map((v) => v.currency)]);
  if (each.size < 2) return null;
  return {
    bookCurrency: inBook.currency,
    vehicleCurrency: new Map(vehicles.map((v) => [v.id, v.currency])),
    exchanges: await loadExchanges(tx, inBook, each),
    openDaysBack: inBook.openDaysBack,
    series,
  };
}

/** The positions of which a class of shares or notes is on record. */
async function loadWithClasses(tx: Tx): Promise<ReadonlySet<string>> {
  const v = schema.securityClassVersion;
  const rows = await tx
    .selectDistinct({ id: v.investmentId })
    .from(v)
    .where(eq(v.state, 'Current'));
  return new Set(rows.map(({ id }) => id));
}

/** What each client the person is entitled to committed to a vehicle by the date. */
async function loadShares(tx: Tx, asOf: string): Promise<ClientShare[]> {
  const l = schema.lpCommitment;
  const rows = await tx
    .select({
      id: l.id,
      clientName: schema.client.name,
      vehicleName: schema.vehicle.name,
      amount: l.amount,
      currency: l.currency,
      commitmentDate: l.commitmentDate,
      finalCloseDate: schema.vehicle.finalCloseDate,
      ownershipPct: l.ownershipPct,
    })
    .from(l)
    .innerJoin(schema.client, eq(schema.client.id, l.clientId))
    .innerJoin(schema.vehicle, eq(schema.vehicle.id, l.vehicleId))
    .where(lte(l.commitmentDate, asOf));
  return rows.sort(
    (a, b) =>
      compareText(a.clientName, b.clientName) ||
      compareText(a.vehicleName, b.vehicleName) ||
      compareText(a.id, b.id),
  );
}

/** What the rows of a kind say to name an investment or a commitment (docs/18, "The book"). */
const NAMED_BY: Record<HolderRecord['kind'], readonly string[]> = {
  holding: ['company', 'vehicle', 'currency'],
  commitment: ['fund', 'vehicle', 'client', 'currency'],
};

/** The records the gaps ask for, each with what is known of it: read together, a query for each kind. */
async function loadWanted(
  tx: Tx,
  gaps: readonly Gap[],
  zone: string,
): Promise<(gap: Gap) => MissingRecord | null> {
  const ids = new Map<BookKind, Set<string>>();
  for (const { record } of gaps) {
    if (record === null) continue;
    const named = record.id === null ? record.holder : record;
    if (named === null) continue;
    ids.set(named.kind, (ids.get(named.kind) ?? new Set()).add(named.id));
  }
  const values = new Map<BookKind, ReadonlyMap<string, BookValues>>();
  for (const [kind, wanted] of ids)
    values.set(kind, await loadValuesOf(tx, kind, [...wanted], zone));

  const known = (wanted: RecordWanted, number: string | null): BookValues | null => {
    if (wanted.id !== null) return values.get(wanted.kind)?.get(wanted.id) ?? null;
    const { holder, kind } = wanted;
    if (holder === null) return everyField(kind, wanted.known);
    const named = values.get(holder.kind)?.get(holder.id);
    if (named === undefined) return null;
    const names =
      kind === holder.kind
        ? named
        : Object.fromEntries(NAMED_BY[holder.kind].map((key) => [key, named[key] ?? null]));
    return everyField(kind, { ...names, investmentNumber: number, ...wanted.known });
  };
  return ({ about, record }) => {
    if (record === null) return null;
    const given = known(record, about.number);
    if (given === null) return null;
    const missing = [...record.missing];
    return {
      kind: record.kind,
      id: record.id,
      values: { ...given, ...Object.fromEntries(missing.map((key) => [key, null])) },
      missing,
    };
  };
}
