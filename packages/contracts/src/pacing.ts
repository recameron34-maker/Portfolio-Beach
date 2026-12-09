import { CalcError, exposureAgainstRanges } from '@pb/calc';
import type { PacingPlan } from '@pb/calc';
import { z } from 'zod';
import { taxonomyCodeOf } from './schemas.js';

/*
 * config/pacing.json (docs/04 M17, docs/08 section 14, decision 0033): the plan each vehicle's
 * commitments are set beside, by vintage year, and the target ranges the shares of held NAV are
 * set beside. Config, never code: an installation's own values go in the pacing.json of its
 * config folder. Money and shares are decimal strings, never numbers. What the file leaves out
 * has no plan or no range, and none is assumed.
 */

/** The base an exposure share is taken of: the latest Locked marks of the active positions. */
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
