import { z } from 'zod';
import {
  decimalString,
  investmentSummary,
  irrFlag,
  isoDate,
  pooledMetrics,
  uuid,
} from './schemas.js';

/*
 * Where a figure comes from (decision 0041, D28): what a figure of a position, of a vehicle or of
 * the whole portfolio is made of. A pool is made of its positions, a multiple of what was
 * received, the value and what was paid in, and those of payments, stated totals and Locked
 * values, each with the file and row or the document and page that gave it. The lines are read off
 * the functions the figures themselves come from, so they add up to the figure to the last cent.
 */

/** The figures that can be followed, by the names they have in a pool (`pooledMetrics`). */
export const TRACED_FIGURES = [
  'invested',
  'distributions',
  'nav',
  'grossMoic',
  'dpi',
  'rvpi',
  'tvpi',
  'grossIrr',
] as const;
export const tracedFigure = z.enum(TRACED_FIGURES);
export type TracedFigure = z.infer<typeof tracedFigure>;

/** Which positions a pool is of: every one, those held, or those that were sold. */
export const pooledPositions = z.enum(['all', 'active', 'realized']);
export type PooledPositions = z.infer<typeof pooledPositions>;

export const figureTraceQuery = z
  .object({
    of: z.enum(['position', 'vehicle', 'portfolio']),
    /** The position or the vehicle; none for the portfolio. */
    id: uuid.optional(),
    figure: tracedFigure,
    positions: pooledPositions.default('all'),
    asOf: isoDate.optional(),
  })
  .strict()
  .refine(({ of, id }) => (id === undefined) === (of === 'portfolio'), {
    message: 'Name the position or the vehicle by its id; the portfolio has none',
    path: ['id'],
  });
export type FigureTraceQuery = z.infer<typeof figureTraceQuery>;

/** Where a record came from, as far as the reader may open it. */
const origin = {
  /** The file with its sheet and row or its page, or the form; null where nobody says it to this reader. */
  source: z.string().nullable(),
  /** The document it stands in, at its page. */
  document: z.object({ id: uuid, page: z.number().int().min(1).nullable() }).optional(),
  /** The row of the file it was loaded from, for a reader of such files. */
  row: z.object({ fileId: uuid, rowId: uuid }).optional(),
};

/** What a line adds to the figure, below zero for what it takes off, and the day it counts on. */
const part = { amount: decimalString, on: isoDate };

/** What a page needs to name a position and to say why a figure of it is open. */
export const tracedPosition = investmentSummary.pick({
  id: true,
  investmentNumber: true,
  companyName: true,
  sponsorFundName: true,
  vehicleId: true,
  vehicleName: true,
  dealType: true,
  isActive: true,
  exitDate: true,
  payments: true,
  invested: true,
  distributions: true,
  nav: true,
  grossMoic: true,
});
export type TracedPosition = z.infer<typeof tracedPosition>;

export const traceLine = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('payment'),
    ...part,
    id: uuid,
    flowType: z.string(),
    ...origin,
    /** The capital notice it settled. */
    notice: z.object({ id: uuid, noticeType: z.string(), dueDate: isoDate }).nullable(),
  }),
  /** A total as a statement gives it, in the place of the payments it holds. */
  z.object({
    kind: z.literal('stated'),
    ...part,
    id: uuid,
    by: z.enum(['schedule', 'capital_account']),
    /** Read from what is left at cost, where the statement names no total for what was paid in. */
    atCost: z.boolean(),
    ...origin,
  }),
  /** A Locked value; in a return, where it ends. */
  z.object({
    kind: z.literal('mark'),
    ...part,
    id: uuid,
    /** The date it carries, where the return counts it on a later day. */
    periodEnd: isoDate,
    version: z.number().int(),
    method: z.string(),
    ...origin,
  }),
  /** What moved since that value as the totals of a statement tell it, beyond the payments listed. */
  z.object({
    kind: z.literal('moved'),
    ...part,
    side: z.enum(['paid_in', 'received']),
    id: uuid,
    by: z.enum(['schedule', 'capital_account']),
    ...origin,
  }),
  /** More came back than the value could hold: what brings it up to zero. */
  z.object({ kind: z.literal('floor'), ...part }),
  /** A figure that a multiple is made of; null while that one is open. */
  z.object({
    kind: z.literal('figure'),
    figure: z.enum(['invested', 'distributions', 'nav']),
    amount: decimalString.nullable(),
  }),
  /** What one position has in a sum of a pool; null while it is open, and the sum with it. */
  z.object({
    kind: z.literal('position'),
    amount: decimalString.nullable(),
    position: tracedPosition,
  }),
  /** What one position puts into the return of a pool: its payments and the value they end in. */
  z.object({
    kind: z.literal('return'),
    position: tracedPosition,
    payments: z.number().int(),
    /** What went out, fees among it, and what came back, both as positive sums. */
    paid: decimalString,
    received: decimalString,
    end: z.object(part).nullable(),
    /** The return of the position by itself. */
    grossIrr: decimalString.nullable(),
    irrFlag,
  }),
]);
export type TraceLine = z.infer<typeof traceLine>;

const pool = { positions: pooledPositions, metrics: pooledMetrics };

/** What a figure is of, with every figure its own page shows for the same day. */
export const tracedSubject = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('position'), position: investmentSummary }),
  z.object({ kind: z.literal('vehicle'), id: uuid, name: z.string(), ...pool }),
  z.object({ kind: z.literal('portfolio'), ...pool }),
]);
export type TracedSubject = z.infer<typeof tracedSubject>;

export const figureTrace = z.object({
  asOf: isoDate,
  of: tracedSubject,
  figure: tracedFigure,
  /** The figure as its page shows it; null while it is open: the lines are then what is on record of it. */
  value: decimalString.nullable(),
  lines: z.array(traceLine),
  /** How many positions of a pool have nothing in this figure, and are in no line. */
  withNothing: z.number().int(),
  calcVersion: z.string(),
});
export type FigureTrace = z.infer<typeof figureTrace>;
