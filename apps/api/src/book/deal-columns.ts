import { D } from '@pb/calc';
import { schema } from '@pb/db';
import type { Text } from './model.js';

/*
 * What a deal keeps beyond what it is (decision 0041, D33): the columns by the field that gives
 * them, for the book, its lists and its writer alike.
 */

const o = schema.opportunity;

export const DEAL_COLUMNS = {
  answerBy: o.answerBy,
  expectedClose: o.expectedClose,
  nextStep: o.nextStep,
  parkedUntil: o.parkedUntil,
  strategy: o.strategy,
  roundSize: o.roundSize,
  offeredAmount: o.offeredAmount,
  offeredFee: o.offeredFee,
  offeredCarry: o.offeredCarry,
  offeredCostShare: o.offeredCostShare,
  termsFrom: o.termsFrom,
  outcome: o.outcome,
  decidedOn: o.decidedOn,
  passReason: o.passReasonCode,
  askedAmount: o.askedAmount,
  receivedAmount: o.receivedAmount,
} as const;

/** How the same fields fill the columns again. */
export const TO_DEAL_COLUMNS = {
  answerBy: (v: Text) => ({ answerBy: v }),
  expectedClose: (v: Text) => ({ expectedClose: v }),
  nextStep: (v: Text) => ({ nextStep: v }),
  parkedUntil: (v: Text) => ({ parkedUntil: v }),
  strategy: (v: Text) => ({ strategy: v }),
  roundSize: (v: Text) => ({ roundSize: v }),
  offeredAmount: (v: Text) => ({ offeredAmount: v }),
  offeredFee: (v: Text) => ({ offeredFee: v }),
  offeredCarry: (v: Text) => ({ offeredCarry: v }),
  offeredCostShare: (v: Text) => ({ offeredCostShare: v }),
  termsFrom: (v: Text) => ({ termsFrom: v }),
  outcome: (v: Text) => ({ outcome: v }),
  decidedOn: (v: Text) => ({ decidedOn: v }),
  passReason: (v: Text) => ({ passReasonCode: v }),
  askedAmount: (v: Text) => ({ askedAmount: v }),
  receivedAmount: (v: Text) => ({ receivedAmount: v }),
} as const;

const share = (value: Text): Text => (value === null ? null : D(value).toFixed());

/** The columns of a deal as facts: a share without the zeros its column pads it with. */
export const dealFacts = <
  T extends { offeredFee: Text; offeredCarry: Text; offeredCostShare: Text },
>(
  read: T,
): T => ({
  ...read,
  offeredFee: share(read.offeredFee),
  offeredCarry: share(read.offeredCarry),
  offeredCostShare: share(read.offeredCostShare),
});
