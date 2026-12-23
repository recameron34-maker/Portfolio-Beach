import { z } from 'zod';
import { LIMIT_REASONS } from '@pb/calc';
import { asOfQuery, decimalString, isoDate, uuid } from './schemas.js';

/*
 * The limits of a vehicle or a client and where each stands (docs/08 rule 27.5, decision 0041 D27):
 * at most a share of what was committed in one company, one sponsor, one sector, one region or one
 * fund. Beside what is held each of them says what the clients of a vehicle, or a client, committed:
 * one of a vehicle is for those who read every client, one of a client for those who may read that
 * client (SEC-5.2).
 */

export const LIMIT_MEASURES = [
  'limit_measure.company',
  'limit_measure.sponsor',
  'limit_measure.sector',
  'limit_measure.region',
  'limit_measure.fund',
] as const;
export const limitMeasure = z.enum(LIMIT_MEASURES);
export type LimitMeasure = z.infer<typeof limitMeasure>;

const named = z.object({ id: uuid, name: z.string() });

/** A limit as somebody recorded it. */
export const limitOnRecord = z.object({
  id: uuid,
  holder: named.extend({ kind: z.enum(['vehicle', 'client']) }),
  measure: limitMeasure,
  /** At most this share; 1 says that there is no such limit from the day on. */
  limit: decimalString,
  /** The day it counts from. */
  asOf: isoDate,
  /** What says so, by its title, and where it does. */
  document: z.string().nullable(),
  page: z.string().nullable(),
  /** The one document of that title the reader may open; null where there is none, or more than one. */
  documentId: uuid.nullable(),
  note: z.string().nullable(),
});
export type LimitOnRecord = z.infer<typeof limitOnRecord>;

const standing = {
  /**
   * Over is above the limit alone, near is from the configured part of it on. Null where nothing
   * can be said: `reason` says why.
   */
  standing: z.enum(['over', 'near', 'within']).nullable(),
  /** Why more may count than is known; null where the standing is the last word. */
  reason: z.enum(LIMIT_REASONS).nullable(),
};

/** What a limit is on one of: its name, or the code of a sector or a region. */
export const limitPlace = z.object({
  /** Null for a sector or a region, and for a company or a fund only a deal names. */
  id: uuid.nullable(),
  name: z.string(),
});
export type LimitPlace = z.infer<typeof limitPlace>;

const measured = {
  /** What is known to count in it: at least that. */
  known: decimalString,
  /** The same where all of it is known. */
  amount: decimalString.nullable(),
  /** What is known of it as a share of what was committed. */
  share: decimalString.nullable(),
  /** What it may still take: below zero where it is over. */
  room: decimalString.nullable(),
  ...standing,
};

export const limitLine = limitPlace.extend(measured);
export type LimitLine = z.infer<typeof limitLine>;

/** An investment, a commitment to a fund or a deal agreed that a limit cannot be told of. */
const countedOne = named.extend({ kind: z.enum(['investment', 'commitment', 'deal']) });
export type CountedOne = z.infer<typeof countedOne>;

export const limitRow = limitOnRecord.extend({
  currency: z.string(),
  /** By the clients of the vehicle, or by the client; null while it is not known to be all of it. */
  committed: decimalString.nullable(),
  /** What the limit comes to. */
  allowed: decimalString.nullable(),
  /** As the worst of its lines. */
  ...standing,
  /** Every line that is over or near, and the largest of the others: the largest first. */
  lines: z.array(limitLine),
  /** How many more there are. */
  others: z.number().int(),
  /** What counts without a line, because its sponsor, its sector or its region is not on record. */
  unplaced: z.object({ known: decimalString, items: z.array(countedOne) }),
  /** What counts with an amount that is not on record. */
  withoutAmount: z.array(countedOne),
  /** The vehicles of which a client's share is not on record: nothing says what it has of what they hold. */
  withoutShare: z.array(named),
});
export type LimitRow = z.infer<typeof limitRow>;

export const limitListQuery = asOfQuery
  .extend({ vehicleId: uuid.optional(), clientId: uuid.optional() })
  .strict();

export const limitList = z.object({
  asOf: isoDate,
  /** From which part of a limit on it is said to be near, from the configuration. */
  nearAt: decimalString,
  /** The ones in force: of the vehicles first, each in the order of what they are on. */
  items: z.array(limitRow),
  /** The ones that ended: the last word on record is that there is none. Nothing is compared with them. */
  ended: z.array(limitOnRecord),
  /** The ones recorded to count from a later day. */
  later: z.array(limitOnRecord),
  calcVersion: z.string(),
});
export type LimitList = z.infer<typeof limitList>;

/** What a deal would do to one limit of a vehicle or a client that takes a part of it. */
export const dealLimit = limitOnRecord.extend({
  currency: z.string(),
  committed: decimalString.nullable(),
  allowed: decimalString.nullable(),
  /** The company, the sponsor, the sector, the region or the fund of the deal; null while it is not on record. */
  place: limitPlace.nullable(),
  /** What the holder takes of the deal; null for a client whose share of the vehicle is not on record. */
  takes: decimalString.nullable(),
  /** `asked` while what one of its lines got is not on record, and what was asked for stands for it. */
  basis: z.enum(['received', 'asked']),
  /** Null without a place. */
  before: z.object(measured).nullable(),
  after: z.object(measured).nullable(),
});
export type DealLimit = z.infer<typeof dealLimit>;

export const dealLimits = z.object({
  opportunityId: uuid,
  asOf: isoDate,
  nearAt: decimalString,
  /** `settled` once it is closed or passed; `no_vehicle` while no line of its allocations names one. */
  open: z.enum(['settled', 'no_vehicle']).nullable(),
  /** The worst after the deal first. */
  items: z.array(dealLimit),
  /** The vehicles that take a part of it and have no limit in force. */
  withoutLimit: z.array(named),
  calcVersion: z.string(),
});
export type DealLimits = z.infer<typeof dealLimits>;
