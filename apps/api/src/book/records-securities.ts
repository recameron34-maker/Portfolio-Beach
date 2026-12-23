import { and, eq, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { BookKind } from '@pb/contracts';
import { loadSecuritiesOf, schema } from '@pb/db';
import type { Tx } from '@pb/db';
import type { ClassOnRecord, SecuritiesOnRecord } from './model.js';
import { AT, NAMES, PLACE, sortBy } from './records-figures.js';
import type { RecordsOf } from './records.js';
import { heldOn, perShare } from './security-holdings.js';
import { factsOfRight, securitiesOnRecord } from './security-record.js';

/*
 * The classes of shares and their rights as their forms show them (records.ts). The record of a
 * class is its terms from one day on, with what is held from that day and how many shares there
 * are: a row of the workbook that is made from it reads back as it is. Where a figure came from is
 * read from the staged rows, because a later form may have changed the holding alone.
 */

const cls = schema.securityClass;
const ver = schema.securityClassVersion;
const rgt = schema.securityRight;

/** The class by its name within its place, so its versions and its rights stand together. */
const byClass = (then: SQL): SQL => sortBy(sql`(lower(${cls.shortName}) || ' ' || ${then})`);

/** The last change of the terms, of what is held from their day on or of the count of that day. */
const changedAt = sql<Date>`greatest(
  ${ver.updatedAt},
  (select max(m.updated_at) from mon.holding_movement m
    where m.security_class_id = ${ver.classId} and m.movement_date = ${ver.effectiveFrom} and m.state = 'Current'),
  (select max(t.updated_at) from mon.capital_table t join mon.capital_table_line l on l.capital_table_id = t.id
    where l.security_class_id = ${ver.classId} and t.as_of_date = ${ver.effectiveFrom} and t.state = 'Current')
)`.mapWith(ver.updatedAt);

export const SECURITY_RECORDS = {
  security: async (tx, ask) => {
    const list = ask({
      sort: byClass(sql`${ver.effectiveFrom}::text`),
      id: ver.id,
      names: [...NAMES, cls.shortName, ver.nameInDocuments],
    });
    const rows = await tx
      .select({
        id: ver.id,
        sort: list.sort,
        updatedAt: changedAt,
        investmentId: ver.investmentId,
        classId: ver.classId,
        from: ver.effectiveFrom,
        currency: ver.currency,
        ...AT,
      })
      .from(ver)
      .innerJoin(cls, eq(cls.id, ver.classId))
      .innerJoin(PLACE, sql`place.id = ${ver.investmentId}`)
      .where(and(list.where, eq(ver.state, 'Current')))
      .orderBy(...list.orderBy)
      .limit(list.limit);
    const securities = await securitiesOf(
      tx,
      rows.map((row) => row.investmentId),
    );
    return rows.map(({ id, sort, updatedAt, investmentId, classId, from, currency, ...at }) => ({
      id,
      sort,
      updatedAt,
      values: {
        ...at,
        currency,
        ...asGiven(securities.get(investmentId)?.classes ?? [], { classId, id, from }),
      },
    }));
  },

  security_right: async (tx, ask) => {
    const list = ask({
      sort: byClass(sql`${rgt.rightType}`),
      id: rgt.id,
      names: [...NAMES, cls.shortName, rgt.summary],
    });
    const rows = await tx
      .select({
        id: rgt.id,
        sort: list.sort,
        updatedAt: rgt.updatedAt,
        at: { ...AT, securityClass: cls.shortName },
        right: {
          rightType: rgt.rightType,
          summary: rgt.summary,
          affectsWaterfall: rgt.affectsWaterfall,
          note: rgt.note,
        },
      })
      .from(rgt)
      .innerJoin(cls, eq(cls.id, rgt.securityClassId))
      .innerJoin(PLACE, sql`place.id = ${rgt.investmentId}`)
      .where(and(list.where, eq(rgt.state, 'Current')))
      .orderBy(...list.orderBy)
      .limit(list.limit);
    return rows.map(({ id, sort, updatedAt, at, right }) => ({
      id,
      sort,
      updatedAt,
      values: { ...at, ...factsOfRight(right) },
    }));
  },
} satisfies Partial<Record<BookKind, RecordsOf>>;

const securitiesOf = async (
  tx: Tx,
  investmentIds: readonly string[],
): Promise<ReadonlyMap<string, SecuritiesOnRecord>> =>
  investmentIds.length === 0
    ? new Map()
    : securitiesOnRecord(await loadSecuritiesOf(tx, [...new Set(investmentIds)]));

/** A class from one day on, as a row of the workbook gives it. */
function asGiven(
  classes: readonly ClassOnRecord[],
  { classId, id, from }: { classId: string; id: string; from: string },
): Record<string, string | null> {
  const own = classes.find((one) => one.id === classId);
  if (own === undefined) return {};
  const terms = own.terms.find((version) => version.id === id)?.terms ?? {};
  const held = heldOn(own.movements, from);
  const into = classes.find((one) => one.id === (terms.convertsInto ?? null));
  return {
    ...terms,
    convertsInto: into?.name ?? null,
    securityClass: own.name,
    securityType: own.securityType,
    termsFrom: from,
    sharesHeld: held?.shares ?? null,
    cost: held?.cost ?? null,
    costPerShare: held === null ? null : perShare(held),
    sharesOutstanding: own.counts.find(({ asOf }) => asOf === from)?.outstanding ?? null,
  };
}
