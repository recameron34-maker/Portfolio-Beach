import { eq, inArray } from 'drizzle-orm';
import { D, pooledFigures, pooledOnDate, poolCoverage, toDecimalString } from '@pb/calc';
import type { Decimal, PositionOnDate } from '@pb/calc';
import type { BookFigures, BookKind, BookPool, BookPools } from '@pb/contracts';
import { asSystemActor, schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { z } from 'zod';
import { compareText } from '../common/order.js';
import {
  asOfStatus,
  enteredBy,
  loadInvestmentRows,
  loadPositionRecords,
} from '../portfolio/loaders.js';
import { onDate } from '../portfolio/metrics.js';

/*
 * What the book says once rows of a file are in it (decision 0041, D23). What every position had
 * paid in, had received and was worth is worked out as every page works it out, before the first
 * of its rows is added and after the last, and kept with the file: the figures move on, and what a
 * file did stays. They are kept position by position and pooled for each reader over the ones they
 * may see, so nobody outside a wall is told a sum that holds what is behind it (SEC-5.3).
 */

const amount = z.string().nullable();
const standing = z.object({
  vehicle: z.uuid(),
  held: z.boolean(),
  /** How its payments are known (docs/08 section 18). */
  payments: z.enum(['dated', 'stated', 'missing']),
  paidIn: amount,
  received: amount,
  value: amount,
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
]);
export const movesFigures = (kinds: readonly BookKind[]): boolean =>
  kinds.some((kind) => MOVES_FIGURES.has(kind));

/** Every position on a day, the ones the person may not see included: for what is kept, never answered. */
export const standingsOn = (tx: Tx, asOf: string): Promise<Standings> =>
  asSystemActor(tx, async (stx) => {
    const rows = await loadInvestmentRows(stx, { where: enteredBy(asOf) });
    const recordOf = await loadPositionRecords(
      stx,
      rows.map((row) => row.id),
    );
    return new Map(
      rows.map((row) => {
        const { isActive: held } = asOfStatus(row, asOf);
        const { payments, totals, nav } = onDate(
          { ...recordOf(row.id), exitDate: row.exitDate },
          asOf,
        );
        return [
          row.id,
          {
            vehicle: row.vehicleId,
            held,
            payments,
            paidIn: toDecimalString(totals.contributions),
            received: toDecimalString(totals.distributions),
            value: toDecimalString(nav),
          },
        ];
      }),
    );
  });

const isSame = (a: Standing | null, b: Standing | null): boolean =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.vehicle === b.vehicle &&
    a.held === b.held &&
    a.payments === b.payments &&
    a.paidIn === b.paidIn &&
    a.received === b.received &&
    a.value === b.value);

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
const asPosition = ({ payments, paidIn, received, value }: Standing): PositionOnDate => ({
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
});

function pool(positions: readonly Standing[]): BookPool {
  const each = positions.map(asPosition);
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
  const moved = vehiclesOf(seen.filter(({ after }) => after !== undefined));
  const pools = (counts: (standing: Standing) => boolean): BookPools => {
    const at = (when: 'before' | 'after'): BookPool =>
      pool(each.flatMap(({ [when]: one }) => (one !== null && counts(one) ? [one] : [])));
    return { before: at('before'), after: at('after') };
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
      .map(({ id, name }) => ({ id, name, ...pools(({ vehicle }) => vehicle === id) })),
    unchanged: vehiclesOf(seen).size - moved.size,
    all: pools(() => true),
    held: pools(({ held }) => held),
  };
}
