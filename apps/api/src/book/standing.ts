import { eq, inArray, ne } from 'drizzle-orm';
import { D, pooledFigures, pooledOnDate, poolCoverage, toDecimalString } from '@pb/calc';
import type { Decimal, PositionOnDate } from '@pb/calc';
import { canonicalJson } from '@pb/contracts';
import type { BookFigures, BookKind, BookPool, BookPools } from '@pb/contracts';
import { asSystemActor, schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { z } from 'zod';
import { compareText } from '../common/order.js';
import { figuresInput, loadInvestmentsOnRecord } from '../portfolio/loaders.js';
import type { PositionOnRecord } from '../portfolio/loaders.js';
import { onDateAsAsked } from '../portfolio/metrics.js';
import { askedIn, loadExchange } from '../portfolio/money.js';
import type { BookCurrency, ExchangeFrom } from '../portfolio/money.js';

/*
 * What the book says once rows of a file are in it (decision 0041, D23). What every position had
 * paid in, had received and was worth is worked out as every page works it out, before the first
 * of its rows is added and after the last, and kept with the file: the figures move on, and what a
 * file did stays. They are kept position by position and pooled for each reader over the ones they
 * may see, so nobody outside a wall is told a sum that holds what is behind it (SEC-5.3).
 *
 * A vehicle's own totals are in its currency and those of every vehicle in the book's (docs/08 rule
 * 19.2), so a position of a vehicle in another currency is kept in both.
 */

const amount = z.string().nullable();
const figures = z.object({
  paidIn: amount,
  received: amount,
  value: amount,
  /** What an exchange rate leaves open, and the ones that were missing; left out with none. */
  waits: z
    .object({
      paidIn: z.boolean(),
      received: z.boolean(),
      value: z.boolean(),
      /** Its payments are totals without a day, so no rate counts for them (rule 19.5). */
      undated: z.boolean(),
      needed: z.array(z.object({ currency: z.string(), day: z.string() })),
    })
    .optional(),
});
type Figures = z.infer<typeof figures>;
const standing = figures.extend({
  vehicle: z.uuid(),
  held: z.boolean(),
  /** How its payments are known (docs/08 section 18). */
  payments: z.enum(['dated', 'stated', 'missing']),
  /** The figures in its vehicle's currency; left out where that is the book's. */
  inVehicle: figures.extend({ currency: z.string() }).optional(),
});
type Standing = z.infer<typeof standing>;
/** Every position on one day, by its id. */
export type Standings = ReadonlyMap<string, Standing>;

const moment = z.object({ at: z.string(), asOf: z.string() });
type Moment = z.infer<typeof moment>;

export const keptFigures = z.object({
  before: moment,
  after: moment,
  between: z.boolean(),
  positions: z.array(
    z.object({
      id: z.uuid(),
      /** Null while it was not there. */
      before: standing.nullable(),
      /** Left out while it stands as it did. */
      after: standing.nullable().optional(),
    }),
  ),
});
export type KeptFigures = z.infer<typeof keptFigures>;

/** The kinds of a row that can move what a vehicle holds, has paid in, has received or is worth. */
const MOVES_FIGURES: ReadonlySet<BookKind> = new Set([
  'holding',
  'commitment',
  'cash_flow',
  'mark',
  'statement',
  'notice',
  // Of a position in another currency than its vehicle or the book.
  'exchange_rate',
]);
export const movesFigures = (kinds: readonly BookKind[]): boolean =>
  kinds.some((kind) => MOVES_FIGURES.has(kind));

const figuresOf = ({ totals, nav, conversion }: PositionOnDate): Figures => ({
  paidIn: toDecimalString(totals.contributions),
  received: toDecimalString(totals.distributions),
  value: toDecimalString(nav),
  ...(conversion === undefined || (conversion.needed.length === 0 && !conversion.undated)
    ? {}
    : {
        waits: {
          paidIn: conversion.open.paidIn,
          received: conversion.open.received,
          value: conversion.open.value,
          undated: conversion.undated,
          needed: conversion.needed.map(({ currency, day }) => ({ currency, day })),
        },
      }),
});

/** The vehicles that are kept in another currency than the book's, each with what puts amounts into it. */
async function otherVehicles(
  tx: Tx,
  asked: BookCurrency,
  positions: readonly PositionOnRecord[],
): Promise<ReadonlyMap<string, { currency: string; exchangeFrom: ExchangeFrom }>> {
  const v = schema.vehicle;
  const vehicles = await tx
    .select({ id: v.id, currency: v.currency })
    .from(v)
    .where(ne(v.currency, asked.currency));
  const held = positions.map(({ row }) => row.currency);
  const into = new Map<string, ExchangeFrom>();
  for (const currency of new Set(vehicles.map((one) => one.currency)))
    into.set(currency, await loadExchange(tx, askedIn(asked, currency), held));
  return new Map(
    vehicles.map(({ id, currency }) => [id, { currency, exchangeFrom: into.get(currency)! }]),
  );
}

/** Every position on a day, the ones the person may not see included: for what is kept, never answered. */
export const standingsOn = (tx: Tx, asOf: string, asked: BookCurrency): Promise<Standings> =>
  asSystemActor(tx, async (stx) => {
    const positions = await loadInvestmentsOnRecord(stx, asOf, asked);
    const others = await otherVehicles(stx, asked, positions);
    return new Map(
      positions.map((position): [string, Standing] => {
        const { row } = position;
        const onRecord = figuresInput(position);
        const inBook = onDateAsAsked(onRecord, asOf);
        const other = others.get(row.vehicleId);
        return [
          row.id,
          {
            vehicle: row.vehicleId,
            held: row.isActive,
            payments: inBook.payments,
            ...figuresOf(inBook),
            ...(other === undefined
              ? {}
              : {
                  inVehicle: {
                    currency: other.currency,
                    ...figuresOf(
                      onDateAsAsked(
                        { ...onRecord, exchange: other.exchangeFrom(row.currency) },
                        asOf,
                      ),
                    ),
                  },
                }),
          },
        ];
      }),
    );
  });

const areSame = (a: Figures | undefined, b: Figures | undefined): boolean =>
  a?.paidIn === b?.paidIn && a?.received === b?.received && a?.value === b?.value;
/** An open figure can wait for fewer rates than it did, and is open all the same. */
const waitAlike = (a: Figures | undefined, b: Figures | undefined): boolean =>
  canonicalJson(a?.waits ?? null) === canonicalJson(b?.waits ?? null);

/** Whether the line of its vehicle, which is in the vehicle's currency, says the same of it. */
const isSameInVehicle = (a: Standing | null, b: Standing | null): boolean =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.vehicle === b.vehicle &&
    a.held === b.held &&
    a.payments === b.payments &&
    a.inVehicle?.currency === b.inVehicle?.currency &&
    areSame(a.inVehicle ?? a, b.inVehicle ?? b));

const isSame = (a: Standing | null, b: Standing | null): boolean =>
  a === b ||
  (a !== null &&
    b !== null &&
    isSameInVehicle(a, b) &&
    areSame(a, b) &&
    waitAlike(a, b) &&
    waitAlike(a.inVehicle, b.inVehicle));

type KeptPosition = KeptFigures['positions'][number];
const afterOf = ({ before, after }: KeptPosition): Standing | null =>
  after === undefined ? before : after;

/**
 * What is kept once more rows of a file are added: what was before its first row stays, and what
 * is after its last takes the place of what was after the one before.
 */
export function keepFigures(
  kept: KeptFigures | null,
  before: Standings,
  after: Standings,
  now: Moment,
): KeptFigures {
  const known = new Map((kept?.positions ?? []).map((position) => [position.id, position]));
  const first = (id: string): Standing | null =>
    kept === null ? (before.get(id) ?? null) : (known.get(id)?.before ?? null);
  const ids = [...new Set([...known.keys(), ...before.keys(), ...after.keys()])];
  // What stood after the last of its rows is no longer what stands before the next.
  const hasMoved = ids.some((id) => {
    const last = known.get(id);
    return !isSame(last === undefined ? null : afterOf(last), before.get(id) ?? null);
  });
  return {
    before: kept?.before ?? now,
    after: now,
    between: kept !== null && (kept.between || hasMoved),
    positions: ids.map((id) => {
      const [was, is] = [first(id), after.get(id) ?? null];
      return isSame(was, is) ? { id, before: was } : { id, before: was, after: is };
    }),
  };
}

const read = (value: string | null): Decimal | null => (value === null ? null : D(value));

/** A position as the pools read it: no IRR is asked of what is kept, so its flows are not there. */
const asPosition = (
  { payments }: Standing,
  { paidIn, received, value, waits }: Figures,
): PositionOnDate => ({
  payments,
  missing: null,
  shortOf: { paidIn: null, received: null },
  totals: {
    contributions: read(paidIn),
    distributions: read(received),
    recallable: null,
    firstContributionDate: null,
  },
  stated: null,
  addedAfter: null,
  nav: read(value),
  reported: null,
  signed: [],
  ...(waits === undefined
    ? {}
    : {
        conversion: {
          from: '',
          to: '',
          open: {
            paidIn: waits.paidIn,
            received: waits.received,
            value: waits.value,
            irr: false,
          },
          undated: waits.undated,
          needed: waits.needed,
          used: [],
          valueAt: [],
          partsOn: null,
        },
      }),
});

/** Positions pooled in one currency: the book's, or the one of the vehicle they are all in. */
function pool(
  positions: readonly Standing[],
  figuresIn: (standing: Standing) => Figures = (standing) => standing,
): BookPool {
  const each = positions.map((standing) => asPosition(standing, figuresIn(standing)));
  const { count, invested, distributions, nav, grossMoic } = pooledFigures(pooledOnDate(each));
  const coverage = poolCoverage(each);
  return {
    count,
    held: positions.filter(({ held }) => held).length,
    invested,
    distributions,
    nav,
    grossMoic,
    coverage: coverage === null ? null : { ...coverage, irrOver: null },
  };
}

/** What is kept of a file, pooled over the positions the caller may see. */
export async function figuresShown(tx: Tx, kept: KeptFigures): Promise<BookFigures> {
  const i = schema.investment;
  // The same join as every page's: a position is read by who may read it and its sponsor.
  const visible = await tx
    .select({ id: i.id })
    .from(i)
    .innerJoin(schema.sponsor, eq(schema.sponsor.id, i.sponsorId));
  const theirs = new Set(visible.map(({ id }) => id));
  const seen = kept.positions.filter(({ id }) => theirs.has(id));
  const each = seen.map((position) => ({ before: position.before, after: afterOf(position) }));
  const vehiclesOf = (positions: readonly KeptPosition[]): Set<string> =>
    new Set(
      positions.flatMap((position) =>
        [position.before, afterOf(position)].flatMap((one) => one?.vehicle ?? []),
      ),
    );
  const moved = vehiclesOf(seen.filter((one) => !isSameInVehicle(one.before, afterOf(one))));
  const pools = (
    counts: (standing: Standing) => boolean,
    figuresIn?: (standing: Standing) => Figures,
  ): BookPools => {
    const at = (when: 'before' | 'after'): BookPool =>
      pool(
        each.flatMap(({ [when]: one }) => (one !== null && counts(one) ? [one] : [])),
        figuresIn,
      );
    return { before: at('before'), after: at('after') };
  };
  /** A vehicle in its own currency; in the book's where that currency itself was changed. */
  const vehiclePools = (id: string): BookPools & { currency?: string } => {
    const ofIt = ({ vehicle }: Standing): boolean => vehicle === id;
    const kept = each.flatMap(({ before, after }) => [before, after]);
    const currencies = new Set(
      kept.flatMap((one) => (one !== null && ofIt(one) ? [one.inVehicle?.currency] : [])),
    );
    const [currency] = currencies;
    return currencies.size !== 1 || currency === undefined
      ? pools(ofIt)
      : { ...pools(ofIt, (one) => one.inVehicle ?? one), currency };
  };
  const v = schema.vehicle;
  const names =
    moved.size === 0
      ? []
      : await tx
          .select({ id: v.id, name: v.name })
          .from(v)
          .where(inArray(v.id, [...moved]));
  return {
    before: kept.before,
    after: kept.after,
    between: kept.between,
    vehicles: names
      .sort((a, b) => compareText(a.name, b.name))
      .map(({ id, name }) => ({ id, name, ...vehiclePools(id) })),
    unchanged: vehiclesOf(seen).size - moved.size,
    all: pools(() => true),
    held: pools(({ held }) => held),
  };
}
