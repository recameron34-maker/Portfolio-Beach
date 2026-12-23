import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gte, lt, lte, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { z } from 'zod';
import type { AdapterSet, Principal } from '@pb/adapters';
import { D, decimalStringOf, summarizeFlows } from '@pb/calc';
import type { CashFlowPage, CashFlowRow, CashFlowTotals, cashFlowListQuery } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { apartOf, ledgerTotals, shownTogether } from '@pb/workflows';
import type { PaymentsOfType, PositionShown } from '@pb/workflows';
import { notesFromRows } from '../book/notes.js';
import { NAMES, PLACE } from '../book/records-figures.js';
import { originsOf } from '../book/records.js';
import { namesHold } from '../common/text-search.js';
import { bookSettingsOf } from '../book/settings.js';
import type { BookDefinitions } from '../book/settings.js';
import { decodeCursor, encodeCursor } from '../common/cursor.js';
import { ADAPTERS, DEFINITIONS } from '../common/tokens.js';
import { DbService } from '../db/db.service.js';
import { loadInvestmentsWithFigures } from '../portfolio/loaders.js';
import { typedFlows } from '../portfolio/metrics.js';
import type { FlowRow } from '../portfolio/metrics.js';

type Query = z.infer<typeof cashFlowListQuery>;
type Text = string | null;

const cf = schema.cashFlow;
const cn = schema.capitalNotice;
const inv = schema.investment;

/** The cursor is "date|id" of the last row, the list's sort key. */
const CURSOR =
  /^(\d{4}-\d{2}-\d{2})\|([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

/** Where payments belong: a position, or a commitment that has none (book/records-figures.ts). */
const AT = {
  id: sql<string>`place.id`,
  entryDate: sql<Text>`place.entry_date::text`,
  investmentNumber: sql<Text>`place.number`,
  companyName: sql<Text>`place.company`,
  sponsorFundName: sql<Text>`place.fund`,
  sponsorName: sql<string>`place.sponsor`,
  vehicleName: sql<string>`place.vehicle`,
  clientName: sql<Text>`place.client`,
  investmentId: sql<Text>`place.position_id`,
  vehicleId: sql<string>`place.vehicle_id`,
  sponsorId: sql<string>`place.sponsor_id`,
  sponsorFundId: sql<Text>`place.sponsor_fund_id`,
};
type Place = Pick<
  CashFlowRow,
  | 'investmentNumber'
  | 'companyName'
  | 'sponsorFundName'
  | 'sponsorName'
  | 'vehicleName'
  | 'clientName'
  | 'investmentId'
  | 'vehicleId'
  | 'sponsorId'
  | 'sponsorFundId'
> & { id: string; entryDate: Text };
type Places = ReadonlyMap<string, Place>;

/** The position a payment is keyed by, else its commitment: the one place it counts in (loadPositionFlows). */
const OF = sql<string>`coalesce(${cf.investmentId}, ${cf.commitmentId})`;

/**
 * Every place the caller reads that answers what is asked of one: a few hundred, where the
 * payments are thousands, so names are looked through here and never once for each payment.
 */
async function placesOf(tx: Tx, query: Query): Promise<Places> {
  const is = (column: SQL, id: string | undefined): SQL | undefined =>
    id === undefined ? undefined : sql`${column} = ${id}`;
  const places: Place[] = await tx
    .select(AT)
    .from(PLACE)
    .where(
      and(
        is(AT.vehicleId, query.vehicleId),
        is(AT.investmentId, query.investmentId),
        is(AT.sponsorFundId, query.sponsorFundId),
        is(AT.sponsorId, query.sponsorId),
        query.q === undefined ? undefined : namesHold([...NAMES, AT.sponsorName], query.q),
      ),
    );
  return new Map(places.map((place) => [place.id, place]));
}

/** The payments of these places that are asked for; one taken out of the record is superseded, not approved. */
const paymentsOf = (places: Places, query: Query): SQL | undefined =>
  and(
    eq(cf.status, 'record_status.approved'),
    sql`${OF} = any(${`{${[...places.keys()].join(',')}}`}::uuid[])`,
    query.flowType === undefined ? undefined : eq(cf.flowType, query.flowType),
    query.from === undefined ? undefined : gte(cf.flowDate, query.from),
    query.to === undefined ? undefined : lte(cf.flowDate, query.to),
  );

/** The rows after the last one of the page before: the day falls, and of one day the id. */
function afterCursor(cursor: string | undefined): SQL | undefined {
  if (cursor === undefined) return undefined;
  const [date = '', id = ''] = decodeCursor(cursor, CURSOR, [1]);
  return or(lt(cf.flowDate, date), and(eq(cf.flowDate, date), lt(cf.id, id)));
}

/**
 * The ledger (decision 0041, D27). It adds up what is on record; what a position, a vehicle and
 * Home show is asked of their own loader, so the two are compared here and never worked out twice.
 */
@Injectable()
export class LedgerService {
  constructor(
    private readonly db: DbService,
    @Inject(ADAPTERS) private readonly adapters: AdapterSet,
    @Inject(DEFINITIONS) private readonly definitions: BookDefinitions,
  ) {}

  /** A page of the payments asked for, newest first, and with the first page what all of them come to. */
  async list(principal: Principal, requestId: string, query: Query): Promise<CashFlowPage> {
    const today = this.adapters.clock.today();
    const { currency } = bookSettingsOf(this.definitions);
    return this.db.run(principal, requestId, async (tx, audit) => {
      const places = await placesOf(tx, query);
      const rows = await tx
        .select({
          id: cf.id,
          of: OF,
          date: cf.flowDate,
          flowType: cf.flowType,
          amount: cf.amount,
          currency: cf.currency,
          locator: cf.sourceLocator,
          documentId: cf.sourceDocumentId,
          page: cf.sourcePage,
          noticeId: cf.sourceNoticeId,
          noticeType: cn.noticeType,
          dueDate: cn.dueDate,
          noticeDocumentId: cn.sourceDocumentId,
        })
        .from(cf)
        .leftJoin(cn, eq(cn.id, cf.sourceNoticeId))
        .where(and(paymentsOf(places, query), afterCursor(query.cursor)))
        .orderBy(desc(cf.flowDate), desc(cf.id))
        .limit(query.limit + 1);
      const page = rows.slice(0, query.limit);
      const last = page.at(-1);
      const items = await toRows(tx, page, places);
      const totals =
        query.cursor === undefined ? await totalsOf(tx, query, places, { today, currency }) : null;
      // Opening what was paid for a client's own commitment is a read that is written down.
      if (
        items.some(({ clientName }) => clientName !== null) ||
        totals?.apart.some(({ why }) => why === 'client_account') === true
      )
        await audit({ action: 'commitment.read', entity: 'core.commitment' });
      return {
        items,
        nextCursor:
          rows.length > query.limit && last !== undefined
            ? encodeCursor([last.date, last.id])
            : null,
        totals,
      };
    });
  }
}

/** A payment as it is read, before it is said where it belongs and where it came from. */
type ReadRow = Pick<CashFlowRow, 'id' | 'date' | 'flowType' | 'amount' | 'currency'> & {
  of: string;
  locator: Text;
  documentId: Text;
  page: number | null;
  noticeId: Text;
  noticeType: Text;
  dueDate: Text;
  noticeDocumentId: Text;
};

/** The payments with where each belongs and came from and what was noted of it, as the book's records say it. */
async function toRows(tx: Tx, rows: readonly ReadRow[], places: Places): Promise<CashFlowRow[]> {
  const origins = await originsOf(
    tx,
    rows.map(({ id, locator, documentId, page, noticeDocumentId }) => ({
      id,
      locator,
      // One that a notice booked says so by the notice, and stands on its paper.
      document:
        documentId === null && locator === null
          ? { id: noticeDocumentId, page: null }
          : { id: documentId, page },
    })),
  );
  const notes = await notesFromRows(
    tx,
    rows.map(({ id, locator }) => ({ id, locator, asOf: null })),
  );
  return rows.flatMap(({ id, of, date, flowType, amount, currency, ...from }) => {
    const place = places.get(of);
    if (place === undefined) return [];
    const { id: _id, entryDate: _entered, ...belongs } = place;
    const { noticeId, noticeType, dueDate } = from;
    const document = origins.documents.get(id);
    return [
      {
        id,
        date,
        flowType,
        amount: decimalStringOf(D(amount)),
        currency,
        ...belongs,
        note: notes.get(id) ?? null,
        source: origins.words.get(id) ?? null,
        ...(document === undefined ? {} : { document }),
        notice:
          noticeId === null || noticeType === null || dueDate === null
            ? null
            : { id: noticeId, noticeType, dueDate },
      },
    ];
  });
}

/** What the payments asked for come to, by type and together, and what the pages show for the same. */
async function totalsOf(
  tx: Tx,
  query: Query,
  places: Places,
  { today, currency }: { today: string; currency: string },
): Promise<CashFlowTotals> {
  const asOf = query.to ?? today;
  const later = sql<boolean>`${cf.flowDate} > ${asOf}::date`;
  const groups = await tx
    .select({
      of: OF.as('of_place'),
      later: later.as('is_later'),
      flowType: cf.flowType,
      date: sql<string>`min(${cf.flowDate})::text`,
      count: sql<number>`count(*)::int`,
      amount: sql<string>`sum(${cf.amount})::text`,
    })
    .from(cf)
    .where(paymentsOf(places, query))
    .groupBy(sql`of_place`, sql`is_later`, cf.flowType);
  const sums = groups.flatMap(({ of, later: isLater, ...sum }): PaymentsOfType[] => {
    const place = places.get(of);
    return place === undefined ? [] : [{ ...sum, why: apartOf(place, isLater, asOf) }];
  });
  return { currency, ...ledgerTotals(sums), shown: await shownOf(tx, query, asOf) };
}

/** What the payments of a position listed by a day come to. */
const listedBy = (flows: FlowRow[], asOf: string): PositionShown['listed'] => {
  const { contributions, distributions } = summarizeFlows(
    typedFlows(flows).filter(({ date }) => date <= asOf),
  );
  return { paidIn: contributions, received: distributions };
};

/**
 * What the position, the vehicle and Home show as paid in and received on the last day asked for,
 * from the loader their pages read. Null when the list is narrowed by what no page has a figure of.
 */
async function shownOf(tx: Tx, query: Query, asOf: string): Promise<CashFlowTotals['shown']> {
  if (query.flowType !== undefined || query.from !== undefined || (query.q ?? '').trim() !== '')
    return null;
  const positions = await loadInvestmentsWithFigures(
    tx,
    asOf,
    and(
      query.vehicleId === undefined ? undefined : eq(inv.vehicleId, query.vehicleId),
      query.investmentId === undefined ? undefined : eq(inv.id, query.investmentId),
      query.sponsorFundId === undefined ? undefined : eq(inv.sponsorFundId, query.sponsorFundId),
      query.sponsorId === undefined ? undefined : eq(inv.sponsorId, query.sponsorId),
    ),
  );
  if (positions.length === 0) return null;
  const shown = positions.map(({ summary, flows }) => ({
    payments: summary.payments,
    invested: summary.invested,
    distributions: summary.distributions,
    listed: listedBy(flows, asOf),
  }));
  return { asOf, ...shownTogether(shown) };
}
