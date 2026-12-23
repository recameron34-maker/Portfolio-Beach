import { z } from 'zod';
import { dealStage, decimalString, isoDate, uuid } from './schemas.js';

/*
 * What a vehicle has left to invest (docs/08 rule 27.4, decision 0041 D27): what its clients
 * committed, less what its investments and its commitments to funds take of that, the deals agreed
 * and not closed, and the reserve it keeps. It rests on what each client committed, so it is for
 * those who read every client alone (SEC-5.2).
 */

const named = z.object({ id: uuid, name: z.string() });

/** What one investment or commitment takes of what the clients of its vehicle committed. */
const capitalTaken = z.object({
  /** Null where it is not on record. */
  paidIn: decimalString.nullable(),
  fees: decimalString,
  /** Of what came back, what may be called again. */
  cameBack: decimalString,
  /** Still to be paid for it, what may be called again included; all it takes while `paidIn` is null. */
  promised: decimalString,
  /** Null while neither what was paid for it nor what was committed to it is on record: its vehicle has no total then. */
  takes: decimalString.nullable(),
});

/** What its payments are known by: each of them, or what a statement says they come to. */
const paymentsKnownBy = z.enum(['payments', 'totals']);

export const capitalLeftRow = z.object({
  vehicle: named,
  currency: z.string(),
  /** The last day it can make new investments; null while it is not on record. */
  investmentPeriodEnd: isoDate.nullable(),
  /** What its clients committed by the day; null while it is not known to be all of it. */
  committed: decimalString.nullable(),
  committedOnRecord: decimalString,
  /** `none`: no client's commitment is on record by the day. `not_whole`: their shares are not those of all. */
  clientsMissing: z.enum(['none', 'not_whole']).nullable(),
  /** What the shares of its clients come to; null unless each of them has one. */
  shares: decimalString.nullable(),
  /** For the holdings whose payments are known; null while nothing says what one of the others takes. */
  paidIn: decimalString.nullable(),
  fees: decimalString,
  cameBack: decimalString,
  promised: decimalString,
  /** What the others take: each counts with what was committed to it. */
  countedWhole: decimalString,
  /** What it takes of the deals agreed and not closed. */
  deals: decimalString,
  /** The reserve in force; null while none is on record. */
  reserve: decimalString.nullable(),
  taken: decimalString.nullable(),
  /** Below zero where more is taken than its clients committed. */
  left: decimalString.nullable(),
  leftShare: decimalString.nullable(),
  /** How many of its holdings leave it without a total: neither what was paid nor what was committed is on record. */
  withoutPayments: z.number().int(),
});
export type CapitalLeftRow = z.infer<typeof capitalLeftRow>;

/** A deal agreed and not closed: at Approved or Closing on the day. */
const agreedDeal = named.extend({ stage: dealStage });

export const capitalLeftList = z.object({
  asOf: isoDate,
  /** Every vehicle, in the order of the list of vehicles. */
  items: z.array(capitalLeftRow),
  /** Deals agreed that no vehicle is named for yet: they are in no figure. */
  unplacedDeals: z.array(agreedDeal),
  calcVersion: z.string(),
});
export type CapitalLeftList = z.infer<typeof capitalLeftList>;

export const capitalLeftDetail = capitalLeftRow.extend({
  asOf: isoDate,
  clients: z.array(
    z.object({
      client: named,
      amount: decimalString,
      date: isoDate,
      closingNumber: z.number().int(),
      share: decimalString.nullable(),
      /** Made after the day: not counted yet. */
      isLater: z.boolean(),
    }),
  ),
  /** Every investment entered by the day but those a commitment to a fund counts, the largest first. */
  investments: z.array(
    capitalTaken.extend({
      id: uuid,
      investmentNumber: z.string(),
      companyName: z.string(),
      isSold: z.boolean(),
      /** Null while what was paid for it is not on record: it counts with what was committed to it then. */
      knownBy: paymentsKnownBy.nullable(),
      /** What the vehicle committed to it; null where nothing says it. */
      committed: decimalString.nullable(),
      /** Who says so: its last schedule or statement that does, or else the deal it came from, by what the vehicle got. */
      committedBy: z.enum(['stated', 'deal']).nullable(),
      /** What a schedule or a statement says may still be called for it, brought to the day. */
      open: decimalString.nullable(),
      /** What is still invested in it at cost; null where that is not on record. */
      atCost: decimalString.nullable(),
      /** Called for it and not paid by the day. */
      called: decimalString,
    }),
  ),
  /** The commitments to funds it counts whole, the largest first. */
  commitments: z.array(
    capitalTaken.extend({
      id: uuid,
      fund: named,
      amount: decimalString,
      date: isoDate,
      isSold: z.boolean(),
      /** Null while what was paid of it is not on record: it counts whole then. */
      knownBy: paymentsKnownBy.nullable(),
      /** The investment that carries its value; null for one without. */
      investment: z.object({ id: uuid, investmentNumber: z.string() }).nullable(),
      /** The client whose own it is, in a vehicle of that client alone. */
      client: named.nullable(),
    }),
  ),
  /** One client's own commitments beside the pool of several: not paid from what they committed together. */
  outside: z.array(z.object({ id: uuid, fund: named, amount: decimalString, client: named })),
  agreedDeals: z.array(
    agreedDeal.extend({
      amount: decimalString,
      /** `asked` while what one of its lines got is not on record, and what was asked for stands for it. */
      basis: z.enum(['received', 'asked']),
    }),
  ),
  unplacedDeals: z.array(agreedDeal),
  /** Every reserve on record, the newest first. */
  reserves: z.array(
    z.object({
      id: uuid,
      asOf: isoDate,
      amount: decimalString,
      reason: z.string(),
      state: z.enum(['in_force', 'replaced', 'later']),
    }),
  ),
  calcVersion: z.string(),
});
export type CapitalLeftDetail = z.infer<typeof capitalLeftDetail>;
