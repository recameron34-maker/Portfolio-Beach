import { and, eq, notInArray, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { BookKind } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { namesOf } from '../common/names.js';
import { loadEnds } from '../deals/ended.js';
import { FUND_STAND_IN_DESCRIPTION } from '../portfolio/commitment-position.js';
import { stageCode, stageNote } from '../pipeline/rows.js';
import { FUND_TERMS, fundTermsOf } from '../portfolio/fund-terms.js';
import { CLIENT_COLUMNS, valuesHeld } from './client-columns.js';
import { DEAL_COLUMNS, dealFacts } from './deal-columns.js';
import { NOT_STATED, namedSponsor } from './model.js';
import type { Text } from './model.js';
import { companiesPastWalls, plain } from './record.js';
import type { RecordRow, RecordsOf } from './records.js';

/* The lists of the records that say who and what there is (records.ts). */

const year = (value: number | null): string | null => (value === null ? null : String(value));

/**
 * A row of a list: what is left beside its id, its order, its time and what else it goes by is what
 * the form shows.
 */
const rowOf = <
  T extends { id: string; sort: string; updatedAt: Date; otherNames?: readonly string[] },
>(
  row: T,
  values: (given: Omit<T, 'id' | 'sort' | 'updatedAt' | 'otherNames'>) => RecordRow['values'],
): RecordRow => {
  const { id, sort, updatedAt, otherNames = [], ...given } = row;
  return { id, sort, updatedAt, otherNames, values: values(given) };
};

/** The other names kept of a record. */
const goesBy = (table: 'record_alias' | 'fund_alias', of: string, id: string): SQL<string[]> =>
  sql.raw(
    `array(select a.alias from core.${table} a where a.${of} = ${id} order by a.alias)`,
  ) as SQL<string[]>;
const VEHICLE_NAMES = goesBy('record_alias', 'vehicle_id', '"core"."vehicle"."id"');
const SPONSOR_NAMES = goesBy('record_alias', 'sponsor_id', '"core"."sponsor"."id"');
const CLIENT_NAMES = goesBy('record_alias', 'client_id', '"core"."client"."id"');
const FUND_NAMES = goesBy('fund_alias', 'sponsor_fund_id', '"core"."sponsor_fund"."id"');

const v = schema.vehicle;
const s = schema.sponsor;
const f = schema.sponsorFund;
const c = schema.portfolioCompany;
const cl = schema.client;
const lp = schema.lpCommitment;
const h = schema.fundHolding;
const ct = schema.contact;
const o = schema.opportunity;
const rn = schema.restrictedName;
/** The fund before the one a deal is for. */
const before = alias(schema.sponsorFund, 'previous_fund');

/** Leaves out a company the reader may not know is held, in whatever list it is named. */
export async function mayBeNamed(tx: Tx): Promise<SQL | undefined> {
  const hidden = [...(await companiesPastWalls(tx))];
  return hidden.length === 0 ? undefined : notInArray(c.id, hidden);
}

export const PARTY_RECORDS = {
  vehicle: async (tx, ask) => {
    const list = ask({ sort: sql`lower(${v.name})`, id: v.id, names: namesOf('vehicle') });
    const rows = await tx
      .select({
        id: v.id,
        sort: list.sort,
        updatedAt: v.updatedAt,
        vehicle: v.name,
        vehicleType: v.vehicleType,
        vintage: v.vintage,
        currency: v.currency,
        finalCloseDate: v.finalCloseDate,
        investmentPeriodEnd: v.investmentPeriodEnd,
        termEnd: v.termEnd,
        otherNames: VEHICLE_NAMES,
      })
      .from(v)
      .where(list.where)
      .orderBy(...list.orderBy)
      .limit(list.limit);
    return rows.map((row) => rowOf(row, (g) => ({ ...g, vintage: year(g.vintage) })));
  },

  // The sponsor that stands for "nobody has said" is no manager to choose or to change.
  sponsor: async (tx, ask) => {
    const list = ask({ sort: sql`lower(${s.name})`, id: s.id, names: namesOf('sponsor') });
    const rows = await tx
      .select({
        id: s.id,
        sort: list.sort,
        updatedAt: s.updatedAt,
        sponsor: s.name,
        tier: s.tier,
        geography: s.hqGeography,
        description: s.description,
        otherNames: SPONSOR_NAMES,
      })
      .from(s)
      .where(and(list.where, sql`${s.name} <> ${NOT_STATED}`))
      .orderBy(...list.orderBy)
      .limit(list.limit);
    return rows.map((row) => rowOf(row, (g) => g));
  },

  fund: async (tx, ask) => {
    const list = ask({ sort: sql`lower(${f.name})`, id: f.id, names: namesOf('fund') });
    const rows = await tx
      .select({
        id: f.id,
        sort: list.sort,
        updatedAt: f.updatedAt,
        fund: f.name,
        sponsor: s.name,
        vintage: f.vintage,
        strategy: f.strategy,
        sizeTarget: f.sizeTarget,
        sizeHardCap: f.sizeHardCap,
        sizeFinal: f.sizeFinal,
        currency: f.currency,
        ...FUND_TERMS,
        nextRaise: f.nextRaiseOn,
        investedShare: f.investedShare,
        investedAsOf: f.investedAsOf,
        decidedBy: f.decidedBy,
        wantedToSee: f.wantedToSee,
        otherNames: FUND_NAMES,
      })
      .from(f)
      .innerJoin(s, eq(s.id, f.sponsorId))
      .where(list.where)
      .orderBy(...list.orderBy)
      .limit(list.limit);
    return rows.map((row) =>
      rowOf(row, (g) => ({
        ...g,
        ...fundTermsOf(g),
        sponsor: namedSponsor(g.sponsor),
        vintage: year(g.vintage),
        investedShare: plain(g.investedShare),
      })),
    );
  },

  // A company that only stands for a fund in a fund position is the fund's record, not a company.
  company: async (tx, ask) => {
    const alsoKnownAs = sql<
      string | null
    >`(select string_agg(a.alias, '; ' order by a.alias) from core.company_alias a where a.portfolio_company_id = ${sql.raw('"core"."portfolio_company"."id"')})`;
    const list = ask({ sort: sql`lower(${c.name})`, id: c.id, names: namesOf('company') });
    const rows = await tx
      .select({
        id: c.id,
        sort: list.sort,
        updatedAt: c.updatedAt,
        company: c.name,
        sector: c.sector,
        geography: c.geography,
        description: c.description,
        alsoKnownAs,
        headOfficeCity: c.hqCity,
        headOfficeCountry: c.hqCountry,
      })
      .from(c)
      .where(
        and(
          list.where,
          sql`${c.description} is distinct from ${FUND_STAND_IN_DESCRIPTION}`,
          await mayBeNamed(tx),
        ),
      )
      .orderBy(...list.orderBy)
      .limit(list.limit);
    return rows.map((row) => rowOf(row, (g) => g));
  },

  client: async (tx, ask) => {
    const list = ask({ sort: sql`lower(${cl.name})`, id: cl.id, names: namesOf('client') });
    const rows = await tx
      .select({
        id: cl.id,
        sort: list.sort,
        updatedAt: cl.updatedAt,
        client: cl.name,
        alsoKnownAs: sql<string | null>`array_to_string(${CLIENT_NAMES}, '; ')`,
        held: cl,
      })
      .from(cl)
      .where(list.where)
      .orderBy(...list.orderBy)
      .limit(list.limit);
    return rows.map((row) =>
      rowOf(row, ({ client, alsoKnownAs, held }) => ({
        client,
        alsoKnownAs: alsoKnownAs === '' ? null : alsoKnownAs,
        ...valuesHeld(CLIENT_COLUMNS, held),
      })),
    );
  },

  client_commitment: async (tx, ask) => {
    const sort = sql`lower(${cl.name} || ' ' || ${v.name})`;
    const list = ask({ sort, id: lp.id, names: [cl.name, v.name] });
    const rows = await tx
      .select({
        id: lp.id,
        sort: list.sort,
        updatedAt: lp.updatedAt,
        client: cl.name,
        vehicle: v.name,
        committed: lp.amount,
        currency: lp.currency,
        commitmentDate: lp.commitmentDate,
        closingNumber: lp.closingNumber,
        ownership: lp.ownershipPct,
      })
      .from(lp)
      .innerJoin(cl, eq(cl.id, lp.clientId))
      .innerJoin(v, eq(v.id, lp.vehicleId))
      .where(list.where)
      .orderBy(...list.orderBy)
      .limit(list.limit);
    return rows.map((row) =>
      rowOf(row, (g) => ({
        ...g,
        closingNumber: String(g.closingNumber),
        ownership: plain(g.ownership),
      })),
    );
  },

  // With the figures of the latest date, which is the one its form changes.
  fund_holding: async (tx, ask) => {
    const sort = sql`lower(${f.name} || ' ' || ${c.name})`;
    const list = ask({ sort, id: h.id, names: [f.name, c.name, s.name] });
    const rows = await tx
      .select({
        id: h.id,
        sort: list.sort,
        updatedAt: sql<Date>`greatest(${h.updatedAt}, held.updated_at)`.mapWith(h.updatedAt),
        locator: sql<Text>`held.source_locator`,
        fund: f.name,
        company: c.name,
        sponsor: s.name,
        sector: c.sector,
        geography: c.geography,
        asOf: sql<Text>`held.as_of::text`,
        cost: sql<Text>`held.cost::text`,
        value: sql<Text>`held.value::text`,
        ownership: sql<Text>`held.ownership::text`,
        currency: sql<Text>`held.currency::text`,
      })
      .from(h)
      .innerJoin(f, eq(f.id, h.sponsorFundId))
      .innerJoin(c, eq(c.id, h.portfolioCompanyId))
      .innerJoin(s, eq(s.id, f.sponsorId))
      .leftJoin(
        sql`lateral (
          select x.as_of, x.cost, x.value, x.ownership, x.currency, x.source_locator, x.updated_at
            from mon.fund_holding_value x
           where x.sponsor_fund_id = ${h.sponsorFundId}
             and x.portfolio_company_id = ${h.portfolioCompanyId}
             and x.status = 'record_status.approved'
           order by x.as_of desc limit 1
        ) held`,
        sql`true`,
      )
      .where(and(list.where, await mayBeNamed(tx)))
      .orderBy(...list.orderBy)
      .limit(list.limit);
    return rows.map(({ locator, ...row }) => ({
      ...rowOf(row, (g) => ({
        ...g,
        sponsor: namedSponsor(g.sponsor),
        ownership: plain(g.ownership),
      })),
      locator,
    }));
  },

  contact: async (tx, ask) => {
    const sort = sql`lower(${ct.fullName})`;
    const list = ask({ sort, id: ct.id, names: namesOf('contact') });
    const rows = await tx
      .select({
        id: ct.id,
        sort: list.sort,
        updatedAt: ct.updatedAt,
        fullName: ct.fullName,
        sponsor: s.name,
        email: ct.email,
        title: ct.title,
        otherNames: ct.otherEmails,
      })
      .from(ct)
      .innerJoin(s, eq(s.id, ct.sponsorId))
      .where(list.where)
      .orderBy(...list.orderBy)
      .limit(list.limit);
    return rows.map((row) => rowOf(row, (g) => g));
  },

  deal: async (tx, ask) => {
    const sort = sql`lower(${o.name})`;
    const list = ask({ sort, id: o.id, names: [...namesOf('deal'), s.name] });
    const rows = await tx
      .select({
        id: o.id,
        sort: list.sort,
        updatedAt: o.updatedAt,
        name: o.name,
        company: o.companyName,
        sponsor: s.name,
        fund: f.name,
        dealType: o.dealType,
        sector: o.sector,
        geography: o.geography,
        receivedDate: o.receivedDate,
        targetCommitment: o.targetCommitment,
        currency: o.currency,
        source: o.source,
        stage: stageCode,
        note: stageNote,
        owner: schema.appUser.displayName,
        previousFund: before.name,
        ...DEAL_COLUMNS,
      })
      .from(o)
      .innerJoin(s, eq(s.id, o.sponsorId))
      .leftJoin(f, eq(f.id, o.sponsorFundId))
      // Two entries of one fund that were joined can leave a deal with its own fund before it.
      .leftJoin(
        before,
        and(
          eq(before.id, o.previousFundId),
          sql`${o.previousFundId} is distinct from ${o.sponsorFundId}`,
        ),
      )
      .leftJoin(schema.appUser, eq(schema.appUser.id, o.ownerId))
      .where(list.where)
      .orderBy(...list.orderBy)
      .limit(list.limit);
    const ends = await loadEnds(
      tx,
      list.zone,
      rows.map(({ id }) => id),
    );
    return rows.map((row) => rowOf(row, (g) => ({ ...dealFacts(g), ...ends.get(row.id) })));
  },

  restricted_name: async (tx, ask) => {
    const list = ask({ sort: sql`lower(${rn.name})`, id: rn.id, names: [rn.name] });
    const rows = await tx
      .select({
        id: rn.id,
        sort: list.sort,
        updatedAt: rn.updatedAt,
        name: rn.name,
        reason: rn.reason,
        startsOn: rn.startsOn,
        endsOn: rn.endsOn,
      })
      .from(rn)
      .where(list.where)
      .orderBy(...list.orderBy)
      .limit(list.limit);
    return rows.map((row) => rowOf(row, (g) => g));
  },
} satisfies Partial<Record<BookKind, RecordsOf>>;
