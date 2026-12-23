import { CalcError, EXPOSURE_REASONS, PACING_REASONS, exposureAgainstRanges } from '@pb/calc';
import type { PacingPlan } from '@pb/calc';
import { z } from 'zod';
import { decimalString, isoDate, ratesMissing, rateUsed, taxonomyCodeOf, uuid } from './schemas.js';

/*
 * config/pacing.json (docs/04 M17, docs/08 section 14, decision 0033): the target ranges the
 * shares of held NAV are set beside, and the plan by vintage year of a vehicle that has none on
 * record (mon.pacing_plan, decision 0041 D22). Config, never code: an installation's own values
 * go in the pacing.json of its config folder. Money and shares are decimal strings, never
 * numbers. What the file leaves out has no plan or no range, and none is assumed.
 */

/**
 * The base an exposure share is taken of: our value on the as-of date of the positions held, with
 * what is still owed on sales (docs/08 section 2).
 */
export const EXPOSURE_BASES = ['held_nav'] as const;
export type ExposureBase = (typeof EXPOSURE_BASES)[number];

/** The dimensions a target range may be set on; each is a cut the Exposure tab already draws. */
export const EXPOSURE_DIMENSIONS = ['sector', 'geography'] as const;
export type ExposureDimension = (typeof EXPOSURE_DIMENSIONS)[number];

/** A planned amount: dollars and at most cents, never below zero. */
const plannedAmount = z.string().regex(/^(0|[1-9]\d*)(\.\d{1,2})?$/);

/**
 * A share of the base from 0 to 1 at up to the ten places a result travels with. A share that is
 * not one ends the reading of the file there, so the rules below are only ever tried on figures.
 */
const targetShare = z.string().regex(/^(0(\.\d{1,10})?|1(\.0{1,10})?)$/, { abort: true });

/** The plan of one vehicle, named as the record names it (core.vehicle.name, matched exactly). */
export const pacingPlanEntry = z
  .object({
    vehicle: z.string().min(1),
    currency: z.string().regex(/^[A-Z]{3}$/),
    /** The planned commitments by vintage year. A year left out has no plan. */
    years: z
      .record(z.string().regex(/^[1-9][0-9]{3}$/), plannedAmount)
      .refine((years) => Object.keys(years).length > 0, 'A plan has at least one year'),
  })
  .strict();
export type PacingPlanEntry = z.infer<typeof pacingPlanEntry>;

/** A floor, a ceiling or both; a bound left out is none. */
export const exposureTargetRange = z
  .object({
    low: targetShare.nullable().default(null),
    high: targetShare.nullable().default(null),
  })
  .strict();
export type ExposureTargetRange = z.infer<typeof exposureTargetRange>;

const rangesOf = (dimension: ExposureDimension): z.ZodType<Record<string, ExposureTargetRange>> =>
  z.record(taxonomyCodeOf(dimension), exposureTargetRange).default({});

export const pacingConfig = z
  .object({
    _note: z.string().optional(),
    plans: z.array(pacingPlanEntry),
    exposure: z
      .object({
        base: z.enum(EXPOSURE_BASES),
        /** By dimension, then by taxonomy code. A code left out has no range. */
        ranges: z.object({ sector: rangesOf('sector'), geography: rangesOf('geography') }).strict(),
      })
      .strict(),
  })
  .strict()
  .superRefine((file, ctx) => {
    const vehicles = file.plans.map((plan) => plan.vehicle);
    if (new Set(vehicles).size !== vehicles.length)
      ctx.addIssue({ code: 'custom', path: ['plans'], message: 'A vehicle has one plan' });
    // The ranges are tried on the rule itself, so what the rule refuses the file is refused for.
    for (const dimension of EXPOSURE_DIMENSIONS) {
      try {
        exposureAgainstRanges([], file.exposure.ranges[dimension]);
      } catch (error) {
        if (!(error instanceof CalcError)) throw error;
        ctx.addIssue({
          code: 'custom',
          path: ['exposure', 'ranges', dimension],
          message: error.message,
        });
      }
    }
  });
export type PacingConfig = z.infer<typeof pacingConfig>;

/** The plan of a vehicle as rule 14.1 takes it; null when config has none for that name. */
export function pacingPlanFor(config: PacingConfig, vehicleName: string): PacingPlan | null {
  const entry = config.plans.find((plan) => plan.vehicle === vehicleName);
  return entry === undefined ? null : { currency: entry.currency, years: entry.years };
}

/**
 * The plans whose vehicle the record does not hold, each named by its path in the file, as a
 * problem of the file is named, and never by the name it gives: a vehicle's name is business
 * content, and the logs that carry these carry none (CLAUDE.md 3c). Empty when the record holds
 * every one. A plan meets its vehicle only by the exact name (pacingPlanFor), so a plan under a
 * name the record lacks stands beside nothing and is never shown: whoever reads the file says so
 * in the log. It is no fault of the book, whose own plans are on record.
 */
export function pacingPlansOffRecord(
  config: PacingConfig,
  vehicleNames: ReadonlySet<string>,
): { path: string; message: string }[] {
  return config.plans.flatMap((plan, index) =>
    vehicleNames.has(plan.vehicle)
      ? []
      : [{ path: `plans.${index}.vehicle`, message: 'the vehicle is not on record' }],
  );
}

/*
 * The pacing view (GET /analytics/pacing): what rules 14.1 and 14.2 answer over the commitments
 * and the held NAV the caller may read, beside the plan and the ranges. Actuals against a plan,
 * never a forecast. Every figure is the caller's own: nothing in the answer says whether
 * the record holds more than the caller reads, because a wall never reveals that a record exists
 * (SEC-5.3). The page says so in words, to every reader alike.
 */

/** Why a year is not compared: the rule's own reasons, and a plan year that has not begun. */
export const PACING_YEAR_REASONS = [...PACING_REASONS, 'plan_year_ahead'] as const;

/** A year's or a total's figures beside the plan; null is the missing value, and `reason` says why. */
const pacingFigures = {
  committed: decimalString.nullable(),
  planned: decimalString.nullable(),
  /** Committed less planned: above zero is over the plan. */
  difference: decimalString.nullable(),
  /** Committed over planned, a rate (1 = on plan). */
  shareOfPlan: decimalString.nullable(),
  reason: z.enum(PACING_REASONS).nullable(),
};

/** One vehicle's commitments by the vintage of their funds, beside its plan (rule 14.1). */
export const pacingVehicle = z.object({
  vehicleId: uuid,
  vehicleName: z.string(),
  /** The vehicle's currency: every figure of the vehicle is in it. */
  currency: z.string().length(3),
  /** Whether the vehicle has a plan: the one on record, or else the one config holds under its name. */
  hasPlan: z.boolean(),
  /** Whether that plan is the one on record, which is read whole in place of the one of config. */
  planOnRecord: z.boolean().default(false),
  /** The commitments counted: those of the vehicle the caller may read, made by the date. */
  commitments: z.number().int(),
  /** Every year with a commitment or a plan figure, earliest first. */
  years: z.array(
    z.object({
      year: z.number().int(),
      ...pacingFigures,
      committed: decimalString,
      reason: z.enum(PACING_YEAR_REASONS).nullable(),
      /** The year is after the year of the as-of date: its plan is not yet to be met, it is compared with nothing and it is not in the total. */
      ahead: z.boolean(),
    }),
  ),
  /** Over the years with a plan figure up to the year of the as-of date. */
  total: z.object({ ...pacingFigures, plannedYears: z.number().int() }),
  /** Every commitment placed in a year, planned or not. */
  committedAllYears: decimalString,
  /**
   * What is in no year: a fund with no vintage, and a commitment in another currency there is no
   * exchange rate for (a count only).
   */
  apart: z.object({
    noVintage: z.object({ count: z.number().int(), amount: decimalString }),
    otherCurrency: z.object({ count: z.number().int() }),
  }),
  /**
   * The commitments made in another currency and counted in the vehicle's at the last exchange
   * rate by the date (docs/08 rule 19.4), and the rates that others wait for. Left out where every
   * commitment is in the vehicle's currency.
   */
  converted: z
    .object({
      count: z.number().int(),
      openAt: z.array(rateUsed),
      ratesMissing: z.array(ratesMissing).optional(),
    })
    .strict()
    .optional(),
});
export type PacingVehicle = z.infer<typeof pacingVehicle>;

export const EXPOSURE_STATUSES = ['below', 'within', 'above'] as const;

/** One bucket's share of the base beside its target range (rule 14.2). */
export const pacingExposureLine = z.object({
  /** A taxonomy code, or the Exposure tab's own key for a bucket without one. */
  key: z.string(),
  label: z.string(),
  amount: decimalString.nullable(),
  share: decimalString.nullable(),
  low: decimalString.nullable(),
  high: decimalString.nullable(),
  /** On a bound is within; null where none stands (`reason` says why). */
  status: z.enum(EXPOSURE_STATUSES).nullable(),
  reason: z.enum(EXPOSURE_REASONS).nullable(),
});
export type PacingExposureLine = z.infer<typeof pacingExposureLine>;

export const pacingView = z.object({
  asOf: isoDate,
  /** The vehicles with a commitment the caller may read, and for a caller entitled to every client those with only a plan, by name. */
  vehicles: z.array(pacingVehicle),
  exposure: z.object({
    base: z.enum(EXPOSURE_BASES),
    /** The base itself, of the positions the caller may read; what is owed on a sale is in it. */
    heldNav: decimalString.nullable(),
    activePositions: z.number().int(),
    /** How many of them have no Locked mark, so they are in neither the base nor a share. */
    withoutValue: z.number().int().default(0),
    /** How many have a value that waits for an exchange rate, in neither as well; left out at none. */
    withoutRate: z.number().int().optional(),
    dimensions: z.array(
      z.object({
        dimension: z.enum(EXPOSURE_DIMENSIONS),
        /** The lines below their floor or above their ceiling. */
        outOfRange: z.number().int(),
        /**
         * The share in positions with no sector (or geography) on record, which may belong to any
         * line; null where each has one, and by default in an answer recorded before the field.
         */
        unplaced: decimalString.nullable().default(null),
        /** Largest amount first, then by label; a range with nothing held is a line of zero. */
        lines: z.array(pacingExposureLine),
      }),
    ),
  }),
  calcVersion: z.string(),
});
export type PacingView = z.infer<typeof pacingView>;
