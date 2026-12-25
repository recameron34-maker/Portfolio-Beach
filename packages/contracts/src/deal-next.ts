import { z } from 'zod';
import { D } from '@pb/calc';
import * as s from './schemas.js';

/*
 * What a deal's row and its form carry beyond what the deal is (docs/04 M5, decision 0041 D33):
 * what comes next, what is offered, and the answer of one that was over before it was on record.
 * controls.ts lays these into the pipeline's own shapes.
 */

export const dealOutcomeCode = s.taxonomyCodeOf('deal_outcome');

/** The terms of an offer, each of which keeps where it was read. */
export const offerTerm = z.enum([
  'strategy',
  'roundSize',
  'offeredAmount',
  'offeredFee',
  'offeredCarry',
  'offeredCostShare',
]);
export type OfferTerm = z.infer<typeof offerTerm>;
export const OFFER_TERMS: readonly OfferTerm[] = offerTerm.options;

/** What a live deal is due first (dealDue of @pb/workflows), worked out on the day it is asked. */
export const dealDue = z.object({
  /** Our answer, its close, or another look at a deal that was set aside until a day. */
  what: z.enum(['answer', 'close', 'look_again']),
  on: s.isoDate,
  /** Due soon: within the days of config pipeline.reminders. */
  state: z.enum(['overdue', 'due_soon', 'later']),
  /** Set aside for now: nothing is asked of it before that day. */
  isParked: z.boolean(),
});
export type DealDueAnswer = z.infer<typeof dealDue>;

/** Laid into every row of a deal. Each default keeps an answer from before they were there readable. */
export const dealNextShape = {
  answerBy: s.isoDate.nullable().default(null),
  expectedClose: s.isoDate.nullable().default(null),
  nextStep: z.string().nullable().default(null),
  parkedUntil: s.isoDate.nullable().default(null),
  due: dealDue.nullable().default(null),
  /** Only on a deal brought in with its answer: whether it was taken or passed, and the day, when that is known. */
  outcome: dealOutcomeCode.nullable().default(null),
  decidedOn: s.isoDate.nullable().default(null),
};

const notNegative = s.decimalString.refine((v) => !D(v).isNegative(), 'Must not be negative');
/** A share of something: 0.0125 is 1.25%. */
const share = s.decimalString.refine(
  (v) => D(v).gte(0) && D(v).lte(1),
  'Must be between 0 and 1, where 1 is all of it',
);

/** What the form of a new deal may give of the same. */
export const dealNextBody = {
  answerBy: s.isoDate.optional(),
  expectedClose: s.isoDate.optional(),
  nextStep: s.trimmedText(500).min(1).optional(),
  parkedUntil: s.isoDate.optional(),
  /** Who leads it; the person who logs it when left out. */
  ownerId: s.uuid.optional(),
  strategy: s.taxonomyCodeOf('strategy').optional(),
  roundSize: notNegative.optional(),
  offeredAmount: notNegative.optional(),
  offeredFee: share.optional(),
  offeredCarry: share.optional(),
  offeredCostShare: share.optional(),
  /** The paper and the page the terms were read on. */
  termsFrom: s.trimmedText(300).min(1).optional(),
  /** On a deal that is a fund: the fund of the same sponsor before it. */
  previousFundId: s.uuid.optional(),
};
