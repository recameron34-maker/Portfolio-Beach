import { and, eq, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import type { BookKind } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Text } from './model.js';
import type { RecordsOf } from './records.js';

/*
 * The lists of figures (records.ts): each with the investment or the fund account it belongs to,
 * named the way a file names it, by position and then by date.
 */

const cf = schema.cashFlow;

/**
 * Every investment and every fund account by its id, as a file names it. The position that
 * carries the value of a commitment is named as the commitment it belongs to.
 */
const PLACE = sql`(
  select i.id, i.investment_number as number, case when k.id is null then c.name end as company,
         f.name as fund, v.name as vehicle, cl.name as client
    from core.investment i
    join core.portfolio_company c on c.id = i.portfolio_company_id
    join core.vehicle v on v.id = i.vehicle_id
    left join core.sponsor_fund f on f.id = i.sponsor_fund_id
    left join core.commitment k on k.position_id = i.id
    left join core.client cl on cl.id = k.client_id
  union all
  select k.id, i.investment_number, null, f.name, v.name, cl.name
    from core.commitment k
    join core.vehicle v on v.id = k.vehicle_id
    join core.sponsor_fund f on f.id = k.sponsor_fund_id
    left join core.investment i on i.id = k.position_id
    left join core.client cl on cl.id = k.client_id
) as place`;
const AT = {
  investmentNumber: sql<Text>`place.number`,
  company: sql<Text>`place.company`,
  fund: sql<Text>`place.fund`,
  vehicle: sql<string>`place.vehicle`,
  client: sql<Text>`place.client`,
};
const NAMES = Object.values(AT);

/** The place of a figure that hangs on an investment or on a commitment (docs/03: on one alone). */
const isAt = (table: { investmentId: PgColumn; commitmentId: PgColumn }): SQL =>
  sql`place.id = coalesce(${table.commitmentId}, ${table.investmentId})`;

/** Sorted by where it belongs, then by its date. */
const sortBy = (date: PgColumn): SQL =>
  sql`lower(concat_ws(' ', place.company, place.fund, place.vehicle, place.client)) || ' ' || ${date}::text`;

export const FIGURE_RECORDS = {
  cash_flow: async (tx, ask) => {
    const list = ask({ sort: sortBy(cf.flowDate), id: cf.id, names: NAMES });
    const rows = await tx
      .select({
        id: cf.id,
        sort: list.sort,
        updatedAt: cf.updatedAt,
        locator: cf.sourceLocator,
        noticeId: cf.sourceNoticeId,
        ...AT,
        date: cf.flowDate,
        flowType: cf.flowType,
        // The type says which way it went, so the forms show and take the amount without a sign.
        amount: sql<string>`abs(${cf.amount})`,
        currency: cf.currency,
      })
      .from(cf)
      .innerJoin(PLACE, isAt(cf))
      .where(and(list.where, eq(cf.status, 'record_status.approved')))
      .orderBy(...list.orderBy)
      .limit(list.limit);
    return rows.map(({ id, sort, updatedAt, locator, noticeId, ...values }) => ({
      id,
      sort,
      updatedAt,
      locator,
      ...(noticeId === null ? {} : { source: 'Booked from a capital notice' }),
      values,
    }));
  },
} satisfies Partial<Record<BookKind, RecordsOf>>;
