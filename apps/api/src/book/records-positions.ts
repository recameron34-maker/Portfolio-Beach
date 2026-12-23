import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { BookKind, BookValues } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { FIRST_ON_RECORD, namedSponsor } from './model.js';
import type { Text } from './model.js';
import { plain } from './record.js';
import type { RecordRow, RecordsOf } from './records.js';

/*
 * The lists of what the vehicles hold and what they committed to funds (records.ts). Each shows
 * what it is, and how it stood at the latest date anyone stated anything of it: the schedule of
 * that date and the value locked for it. A figure of an earlier date is never shown under it.
 */

const i = schema.investment;
const cm = schema.commitment;
const v = schema.vehicle;
const s = schema.sponsor;
const f = schema.sponsorFund;
const c = schema.portfolioCompany;
const cl = schema.client;
const ps = schema.positionStatement;
const val = schema.valuation;

/** The figures of a schedule that the forms show. */
const FIGURES = [
  'committed',
  'cost',
  'paidIn',
  'distributions',
  'recallable',
  'unfunded',
  'value',
  'ownership',
  'statedMultiple',
  'statedIrr',
  'shareSold',
  'costSold',
  'note',
] as const;
/** Kept with more places than anyone states: shown without the zeros behind them. */
const SHARES: ReadonlySet<string> = new Set([
  'ownership',
  'statedMultiple',
  'statedIrr',
  'shareSold',
]);

interface Picture {
  figures: BookValues;
  updatedAt: Date;
}

/** How each holder stood at its latest date, by its id. */
async function latest(
  tx: Tx,
  holders: readonly { id: string; positionId: string | null }[],
  of: 'investment' | 'commitment',
): Promise<ReadonlyMap<string, Picture>> {
  if (holders.length === 0) return new Map();
  const holder = of === 'investment' ? ps.investmentId : ps.commitmentId;
  const statements = await tx
    .selectDistinctOn([holder], {
      holder,
      asOf: ps.asOf,
      at: ps.createdAt,
      committed: ps.committed,
      cost: ps.cost,
      paidIn: ps.paidIn,
      distributions: ps.distributions,
      recallable: ps.recallable,
      unfunded: ps.unfunded,
      value: ps.value,
      ownership: ps.ownership,
      statedMultiple: ps.statedMultiple,
      statedIrr: ps.statedIrr,
      shareSold: ps.shareSold,
      costSold: ps.costSold,
      note: ps.note,
    })
    .from(ps)
    .where(
      and(
        inArray(
          holder,
          holders.map(({ id }) => id),
        ),
        eq(ps.sourceKind, 'schedule'),
        eq(ps.status, 'record_status.approved'),
      ),
    )
    .orderBy(holder, desc(ps.asOf));
  const positions = holders.flatMap(({ positionId }) => positionId ?? []);
  const values =
    positions.length === 0
      ? []
      : await tx
          .selectDistinctOn([val.investmentId], {
            holder: val.investmentId,
            asOf: val.periodEnd,
            at: val.createdAt,
            value: val.fairValue,
          })
          .from(val)
          .where(and(inArray(val.investmentId, positions), eq(val.state, 'Locked')))
          .orderBy(val.investmentId, desc(val.periodEnd));
  const statementOf = new Map(statements.map((row) => [row.holder, row]));
  const valueOf = new Map(values.map((row) => [row.holder, row]));
  const out = new Map<string, Picture>();
  for (const { id, positionId } of holders) {
    const stated = statementOf.get(id);
    const locked = positionId === null ? undefined : valueOf.get(positionId);
    const asOf = [stated?.asOf ?? '', locked?.asOf ?? ''].sort().at(-1) ?? '';
    if (asOf === '') continue;
    const figures: BookValues = { asOf };
    if (stated?.asOf === asOf)
      for (const key of FIGURES) figures[key] = SHARES.has(key) ? plain(stated[key]) : stated[key];
    if (locked?.asOf === asOf) figures.value = locked.value;
    out.set(id, {
      figures,
      updatedAt: new Date(Math.max(stated?.at.getTime() ?? 0, locked?.at.getTime() ?? 0)),
    });
  }
  return out;
}

interface Held extends Omit<RecordRow, 'values'> {
  positionId: string | null;
  values: BookValues;
}

async function withPictures(
  tx: Tx,
  rows: readonly Held[],
  of: 'investment' | 'commitment',
): Promise<RecordRow[]> {
  const pictures = await latest(tx, rows, of);
  return rows.map(({ positionId: _positionId, ...row }) => {
    const picture = pictures.get(row.id);
    if (picture === undefined) return row;
    return {
      ...row,
      updatedAt: picture.updatedAt > row.updatedAt ? picture.updatedAt : row.updatedAt,
      values: { ...row.values, ...picture.figures, ...own(row.values) },
    };
  });
}

/** The date something began, once somebody stated it: the first one known is not shown as if they had. */
const statedDate = (date: string, basis: string): Text => (basis === FIRST_ON_RECORD ? null : date);

/** What the record itself says stands before what a schedule says of it: a commitment is what was committed. */
const own = (values: BookValues): BookValues =>
  Object.fromEntries(Object.entries(values).filter(([, value]) => value !== null));

export const POSITION_RECORDS = {
  // The position of a fund commitment is the commitment's record, and is changed there.
  holding: async (tx, ask) => {
    const sort = sql`lower(${c.name} || ' ' || ${v.name} || ' ' || ${i.investmentNumber})`;
    const list = ask({
      sort,
      id: i.id,
      names: [i.investmentNumber, c.name, v.name, f.name, s.name],
    });
    const rows = await tx
      .select({
        id: i.id,
        sort: list.sort,
        updatedAt: i.updatedAt,
        investmentNumber: i.investmentNumber,
        company: c.name,
        vehicle: v.name,
        sponsor: s.name,
        fund: f.name,
        dealType: i.dealType,
        entryDate: i.entryDate,
        basis: i.entryDateBasis,
        exitDate: i.exitDate,
        sector: c.sector,
        geography: c.geography,
        currency: i.currency,
      })
      .from(i)
      .innerJoin(c, eq(c.id, i.portfolioCompanyId))
      .innerJoin(v, eq(v.id, i.vehicleId))
      .innerJoin(s, eq(s.id, i.sponsorId))
      .leftJoin(f, eq(f.id, i.sponsorFundId))
      .where(
        and(
          list.where,
          sql`not exists (select 1 from core.commitment k where k.position_id = ${i.id})`,
        ),
      )
      .orderBy(...list.orderBy)
      .limit(list.limit);
    return withPictures(
      tx,
      rows.map(({ id, sort: at, updatedAt, basis, ...values }) => ({
        id,
        sort: at,
        updatedAt,
        positionId: id,
        values: {
          ...values,
          sponsor: namedSponsor(values.sponsor),
          entryDate: statedDate(values.entryDate, basis),
        },
      })),
      'investment',
    );
  },

  commitment: async (tx, ask) => {
    const sort = sql`lower(${f.name} || ' ' || ${v.name} || ' ' || coalesce(${cl.name}, ''))`;
    const list = ask({ sort, id: cm.id, names: [f.name, v.name, cl.name, s.name] });
    const rows = await tx
      .select({
        id: cm.id,
        sort: list.sort,
        updatedAt: cm.updatedAt,
        positionId: cm.positionId,
        vehicle: v.name,
        fund: f.name,
        sponsor: s.name,
        client: cl.name,
        committed: cm.amount,
        currency: cm.currency,
        commitmentDate: cm.commitmentDate,
        basis: cm.dateBasis,
        vintage: f.vintage,
        strategy: f.strategy,
      })
      .from(cm)
      .innerJoin(v, eq(v.id, cm.vehicleId))
      .innerJoin(f, eq(f.id, cm.sponsorFundId))
      .innerJoin(s, eq(s.id, f.sponsorId))
      .leftJoin(cl, eq(cl.id, cm.clientId))
      .where(list.where)
      .orderBy(...list.orderBy)
      .limit(list.limit);
    return withPictures(
      tx,
      rows.map(({ id, sort: at, updatedAt, positionId, basis, ...values }) => ({
        id,
        sort: at,
        updatedAt,
        positionId,
        values: {
          ...values,
          sponsor: namedSponsor(values.sponsor),
          commitmentDate: statedDate(values.commitmentDate, basis),
          vintage: values.vintage === null ? null : String(values.vintage),
        },
      })),
      'commitment',
    );
  },
} satisfies Partial<Record<BookKind, RecordsOf>>;
