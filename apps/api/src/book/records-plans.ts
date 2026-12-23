import { and, eq, sql } from 'drizzle-orm';
import type { BookKind } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Text } from './model.js';
import { plain } from './record.js';
import { AT, NAMES, PLACE, sortBy } from './records-figures.js';
import type { RecordsOf } from './records.js';

/*
 * The lists of what was planned (records.ts): the base case of each investment, its plan by date,
 * and what a vehicle plans to commit by year; and the exchange rates, which are of no position
 * either. Of a base case the list has what is worked on for a date: the draft that waits, else the
 * one that is confirmed.
 */

const c = schema.underwritingCase;
const p = schema.underwritingCasePoint;
const pp = schema.pacingPlan;
const xr = schema.exchangeRate;
const v = schema.vehicle;
const d = schema.document;

/** A confirmed case whose correction waits is not the one to change. */
const IS_WORKED_ON = sql`(${c.state} = 'Draft' or (${c.state} = 'Confirmed' and not exists (
  select 1 from mon.underwriting_case w
   where w.investment_id = ${c.investmentId} and w.case_date = ${c.caseDate} and w.state = 'Draft')))`;
const standingOf = (state: string): { standing?: string } =>
  state === 'Draft' ? { standing: 'a draft, not confirmed yet' } : {};

/** Where the record of a case says its figures are from: its document, which only who may open it is told, or its note. */
const SOURCE = sql<Text>`coalesce(${d.title} || coalesce(', page ' || ${c.sourcePage}::text, ''), ${c.sourceNote})`;

export const PLAN_RECORDS = {
  base_case: async (tx, ask) => {
    const list = ask({ sort: sortBy(c.caseDate), id: c.id, names: NAMES });
    const rows = await tx
      .select({
        id: c.id,
        sort: list.sort,
        updatedAt: c.updatedAt,
        state: c.state,
        source: SOURCE,
        ...AT,
        caseDate: c.caseDate,
        plannedExit: c.plannedExitDate,
        exitMultiple: c.exitMultiple,
        moic: c.grossMoic,
        irr: c.grossIrr,
        currency: c.currency,
        // One that was made again and has no note says why, so the reason goes with it to another book.
        note: sql<Text>`coalesce(${c.note}, ${c.revisionReason})`,
      })
      .from(c)
      .innerJoin(PLACE, sql`place.id = ${c.investmentId}`)
      .leftJoin(d, eq(d.id, c.sourceDocumentId))
      // The base case of a loan has a yield, which only the page of the investment asks for.
      .where(and(list.where, IS_WORKED_ON, eq(c.form, 'equity')))
      .orderBy(...list.orderBy)
      .limit(list.limit);
    return rows.map(({ id, sort, updatedAt, state, source, ...values }) => ({
      id,
      sort,
      updatedAt,
      source,
      ...standingOf(state),
      values: {
        ...values,
        exitMultiple: plain(values.exitMultiple),
        moic: plain(values.moic),
        irr: plain(values.irr),
      },
    }));
  },

  base_case_year: async (tx, ask) => {
    const list = ask({
      sort: sql`${sortBy(c.caseDate)} || ' ' || ${p.periodEnd}::text`,
      id: p.id,
      names: NAMES,
    });
    const rows = await tx
      .select({
        id: p.id,
        sort: list.sort,
        updatedAt: p.updatedAt,
        state: c.state,
        source: SOURCE,
        ...AT,
        caseDate: c.caseDate,
        periodEnd: p.periodEnd,
        revenueLtm: p.revenueLtm,
        ebitdaLtm: p.ebitdaLtm,
        netDebt: p.netDebt,
        currency: c.currency,
      })
      .from(p)
      .innerJoin(c, eq(c.id, p.caseId))
      .innerJoin(PLACE, sql`place.id = ${c.investmentId}`)
      .leftJoin(d, eq(d.id, c.sourceDocumentId))
      .where(and(list.where, IS_WORKED_ON))
      .orderBy(...list.orderBy)
      .limit(list.limit);
    return rows.map(({ id, sort, updatedAt, state, source, ...values }) => ({
      id,
      sort,
      updatedAt,
      // A date that came with the whole case has no row of its own to name.
      ...(source === null ? {} : { otherwise: `As its base case: ${source}` }),
      ...standingOf(state),
      values,
    }));
  },

  commitment_plan: async (tx, ask) => {
    const list = ask({
      sort: sql`lower(${v.name}) || ' ' || ${pp.year}::text`,
      id: pp.id,
      names: [v.name, sql`${pp.year}::text`],
    });
    const rows = await tx
      .select({
        id: pp.id,
        sort: list.sort,
        updatedAt: pp.updatedAt,
        locator: pp.sourceLocator,
        vehicle: v.name,
        year: sql<string>`${pp.year}::text`,
        planned: pp.targetCommitments,
        currency: pp.currency,
      })
      .from(pp)
      .innerJoin(v, eq(v.id, pp.vehicleId))
      .where(and(list.where, eq(pp.status, 'record_status.approved')))
      .orderBy(...list.orderBy)
      .limit(list.limit);
    return rows.map(({ id, sort, updatedAt, locator, ...values }) => ({
      id,
      sort,
      updatedAt,
      locator,
      values,
    }));
  },

  exchange_rate: async (tx, ask) => {
    const list = ask({
      sort: sql`${xr.currency} || ' ' || ${xr.rateDate}::text`,
      id: xr.id,
      // Its name is its currency and its day, looked for as the list writes it or as a file does.
      names: [
        sql`${xr.currency} || to_char(${xr.rateDate}, ', Mon FMDD, YYYY FMMonth YYYY-MM-DD')`,
      ],
    });
    const rows = await tx
      .select({
        id: xr.id,
        sort: list.sort,
        updatedAt: xr.updatedAt,
        locator: xr.sourceLocator,
        date: xr.rateDate,
        currency: xr.currency,
        dollars: xr.dollars,
        note: xr.note,
      })
      .from(xr)
      .where(and(list.where, eq(xr.status, 'record_status.approved')))
      .orderBy(...list.orderBy)
      .limit(list.limit);
    return rows.map(({ id, sort, updatedAt, locator, ...values }) => ({
      id,
      sort,
      updatedAt,
      locator,
      values: { ...values, dollars: plain(values.dollars) },
    }));
  },
} satisfies Partial<Record<BookKind, RecordsOf>>;
