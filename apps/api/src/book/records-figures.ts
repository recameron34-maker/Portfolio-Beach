import { and, eq, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import type { BookKind } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Text } from './model.js';
import { plain } from './record.js';
import type { RecordsOf } from './records.js';

/*
 * The lists of figures (records.ts): each with the investment or the fund account it belongs to,
 * named the way a file names it, by position and then by date.
 */

const cf = schema.cashFlow;
const val = schema.valuation;
const ps = schema.positionStatement;
const qp = schema.quarterlyPerformance;
const cn = schema.capitalNotice;

/**
 * Every investment and every fund account by its id, as a file names it, with the records it
 * belongs to. The position that carries the value of a commitment is named as the commitment it
 * belongs to. The sponsor is joined for its wall: what is held with a sponsor is shown only with
 * it, as on every page.
 */
export const PLACE = sql`(
  select i.id, i.investment_number as number, case when k.id is null then c.name end as company,
         f.name as fund, v.name as vehicle, cl.name as client, s.name as sponsor,
         i.id as position_id, i.entry_date, i.vehicle_id, i.sponsor_id, i.sponsor_fund_id
    from core.investment i
    join core.portfolio_company c on c.id = i.portfolio_company_id
    join core.vehicle v on v.id = i.vehicle_id
    join core.sponsor s on s.id = i.sponsor_id
    left join core.sponsor_fund f on f.id = i.sponsor_fund_id
    left join core.commitment k on k.position_id = i.id
    left join core.client cl on cl.id = k.client_id
  union all
  select k.id, i.investment_number, null, f.name, v.name, cl.name, s.name,
         i.id, i.entry_date, k.vehicle_id, f.sponsor_id, k.sponsor_fund_id
    from core.commitment k
    join core.vehicle v on v.id = k.vehicle_id
    join core.sponsor_fund f on f.id = k.sponsor_fund_id
    join core.sponsor s on s.id = f.sponsor_id
    left join core.investment i on i.id = k.position_id
    left join core.client cl on cl.id = k.client_id
) as place`;
export const AT = {
  investmentNumber: sql<Text>`place.number`,
  company: sql<Text>`place.company`,
  fund: sql<Text>`place.fund`,
  vehicle: sql<string>`place.vehicle`,
  client: sql<Text>`place.client`,
};
export const NAMES = Object.values(AT);

/** The place of a figure that hangs on an investment or on a commitment (docs/03: on one alone). */
const isAt = (table: { investmentId: PgColumn; commitmentId: PgColumn }): SQL =>
  sql`place.id = coalesce(${table.commitmentId}, ${table.investmentId})`;

/** Sorted by where it belongs, then by its date, or by what else tells those of one place apart. */
export const sortBy = (then: PgColumn | SQL): SQL =>
  sql`lower(concat_ws(' ', place.company, place.fund, place.vehicle, place.client)) || ' ' || ${then}::text`;

/** Said of a payment that a notice booked, which has no file of its own (docs/18 section 3). */
export const sourceOfFlow = (noticeId: Text, locator: Text): { source?: string } =>
  noticeId === null || locator !== null ? {} : { source: 'Booked from a capital notice' };

/** Read by the extraction of the document hub: a paper of the book says which file and which page. */
const FROM_DOCUMENT = 'Read from a document';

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
      // One that settled a notice later came from its own file or form, and says so.
      ...sourceOfFlow(noticeId, locator),
      values,
    }));
  },

  mark: async (tx, ask) => {
    const list = ask({ sort: sortBy(val.periodEnd), id: val.id, names: NAMES });
    const rows = await tx
      .select({
        id: val.id,
        sort: list.sort,
        updatedAt: val.updatedAt,
        source: sql<Text>`${val.inputs} ->> 'source'`,
        // The statement of that day, which may be what stated it: then both say the same source.
        // One of a fund hangs on the commitment, and its value on the position that carries it.
        locator: sql<Text>`(
          select stated.source_locator from ${ps} stated
           where (stated.investment_id = ${val.investmentId}
               or stated.commitment_id = (
                 select k.id from core.commitment k where k.position_id = ${val.investmentId}))
             and stated.as_of = ${val.periodEnd}
             and stated.source_kind = 'capital_account'
             and stated.status = 'record_status.approved'
           order by stated.updated_at desc, stated.id
           limit 1)`,
        ...AT,
        asOf: val.periodEnd,
        value: val.fairValue,
        currency: val.currency,
        method: val.method,
        note: sql<Text>`${val.inputs} ->> 'note'`,
      })
      .from(val)
      .innerJoin(PLACE, sql`place.id = ${val.investmentId}`)
      .where(and(list.where, eq(val.state, 'Locked')))
      .orderBy(...list.orderBy)
      .limit(list.limit);
    return rows.map(({ id, sort, updatedAt, source, locator, ...values }) => ({
      id,
      sort,
      updatedAt,
      source,
      locator,
      values,
    }));
  },

  statement: async (tx, ask) => {
    const list = ask({ sort: sortBy(ps.asOf), id: ps.id, names: NAMES });
    const rows = await tx
      .select({
        id: ps.id,
        sort: list.sort,
        updatedAt: ps.updatedAt,
        ...AT,
        asOf: ps.asOf,
        periodStart: ps.periodStart,
        currency: ps.currency,
        opening: ps.opening,
        contributionsInPeriod: ps.contributionsInPeriod,
        distributionsInPeriod: ps.distributionsInPeriod,
        feesInPeriod: ps.feesInPeriod,
        gainInPeriod: ps.gainInPeriod,
        value: ps.value,
        committed: ps.committed,
        paidIn: ps.paidIn,
        distributions: ps.distributions,
        recallable: ps.recallable,
        unfunded: ps.unfunded,
        statedMultiple: ps.statedMultiple,
        statedIrr: ps.statedIrr,
        note: ps.note,
      })
      .from(ps)
      .innerJoin(PLACE, isAt(ps))
      .where(
        and(
          list.where,
          eq(ps.sourceKind, 'capital_account'),
          eq(ps.status, 'record_status.approved'),
        ),
      )
      .orderBy(...list.orderBy)
      .limit(list.limit);
    return rows.map(({ id, sort, updatedAt, ...values }) => ({
      id,
      sort,
      updatedAt,
      values: {
        ...values,
        statedMultiple: plain(values.statedMultiple),
        statedIrr: plain(values.statedIrr),
      },
    }));
  },

  quarter: async (tx, ask) => {
    const list = ask({ sort: sortBy(qp.periodEnd), id: qp.id, names: NAMES });
    const rows = await tx
      .select({
        id: qp.id,
        sort: list.sort,
        updatedAt: qp.updatedAt,
        locator: qp.sourceLocator,
        isEntrySnapshot: qp.isEntrySnapshot,
        documentId: qp.sourceDocumentId,
        page: qp.sourcePage,
        ...AT,
        periodEnd: qp.periodEnd,
        revenueLtm: qp.revenueLtm,
        ebitdaLtm: qp.ebitdaLtm,
        ev: qp.ev,
        netDebt: qp.netDebt,
        cash: qp.cash,
        totalEquity: qp.totalEquity,
        currency: qp.currency,
        commentary: qp.commentary,
      })
      .from(qp)
      .innerJoin(PLACE, sql`place.id = ${qp.investmentId}`)
      .where(and(list.where, eq(qp.status, 'record_status.approved')))
      .orderBy(...list.orderBy)
      .limit(list.limit);
    return rows.map(
      ({ id, sort, updatedAt, locator, isEntrySnapshot, documentId, page, ...values }) => ({
        id,
        sort,
        updatedAt,
        locator,
        ...(isEntrySnapshot
          ? { source: 'The quarter the investment is measured from' }
          : documentId === null
            ? {}
            : { otherwise: FROM_DOCUMENT, document: { id: documentId, page } }),
        values: { ...values, atEntry: isEntrySnapshot ? 'true' : null },
      }),
    );
  },

  notice: async (tx, ask) => {
    const list = ask({ sort: sortBy(cn.dueDate), id: cn.id, names: NAMES });
    const rows = await tx
      .select({
        id: cn.id,
        sort: list.sort,
        updatedAt: cn.updatedAt,
        documentId: cn.sourceDocumentId,
        ...AT,
        noticeType: cn.noticeType,
        issueDate: cn.issueDate,
        dueDate: cn.dueDate,
        amount: cn.amount,
        currency: cn.currency,
      })
      .from(cn)
      .innerJoin(PLACE, isAt(cn))
      .where(list.where)
      .orderBy(...list.orderBy)
      .limit(list.limit);
    return rows.map(({ id, sort, updatedAt, documentId, ...values }) => ({
      id,
      sort,
      updatedAt,
      ...(documentId === null
        ? {}
        : { otherwise: FROM_DOCUMENT, document: { id: documentId, page: null } }),
      values,
    }));
  },
} satisfies Partial<Record<BookKind, RecordsOf>>;
