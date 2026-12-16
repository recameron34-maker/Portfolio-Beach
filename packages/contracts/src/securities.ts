import { z } from 'zod';

/*
 * config/securities.json (docs/08 section 15, decision 0035): the settings the rules for
 * securities read. Config, never code: no rule holds a default, and an installation's own values
 * go in the securities.json of its config folder. Every figure is a decimal string, never a
 * number. The terms of a security are never here: they come from the record.
 */

/** A share of the mark from 0 to 1, at up to the ten places a result travels with. */
const shareOfMark = z.string().regex(/^(0(\.\d{1,10})?|1(\.0{1,10})?)$/);

/** Dollars and at most cents, never below zero. */
const dollars = z.string().regex(/^(0|[1-9]\d*)(\.\d{1,2})?$/);

/** A part of the last breakpoint, at up to ten places: above zero, since rule 15.8 refuses a reach of nothing. */
const reach = z.string().regex(/^(?=.*[1-9])(0|[1-9]\d*)(\.\d{1,10})?$/);

/**
 * A count of shares, never below zero, at up to the eight places a count is recorded with
 * (`SHARE_COUNT_PLACES` of the calc package; the lint test holds the two together).
 */
const shareCount = z.string().regex(/^(0|[1-9]\d*)(\.\d{1,8})?$/);

export const securitiesConfig = z
  .object({
    _note: z.string().optional(),
    /** Rule 15.9: how far the mark may sit from the waterfall at the reported company value and still tie. */
    tieOut: z
      .object({
        /** The share of the mark a tie-out may differ by. */
        tolerancePct: shareOfMark,
        /** The dollar floor of that tolerance: the greater of the two is the tolerance. */
        toleranceUsd: dollars,
      })
      .strict(),
    /** Rule 15.8: how far past the last breakpoint the curve's end point is, as a part of it. */
    payoffCurve: z.object({ reach }).strict(),
    /** Rule 15.5: the most a rolled count may differ from a staged table's count and still tie. */
    rollForward: z.object({ toleranceShares: shareCount }).strict(),
  })
  .strict();
export type SecuritiesConfig = z.infer<typeof securitiesConfig>;
