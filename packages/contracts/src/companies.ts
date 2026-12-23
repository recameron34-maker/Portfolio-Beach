import { NO_PART_REASONS } from '@pb/calc';
import { z } from 'zod';
import {
  companyHq,
  dealStage,
  decimalString,
  investmentDetail,
  investmentSummary,
  isoDate,
  pooledMetrics,
  seriesPoint,
  uuid,
  watchFlag,
} from './schemas.js';

/*
 * Companies, whoever holds them (docs/04 M9, docs/08 rule 27.3, decision 0041 D27): our vehicles
 * themselves, and the funds they are in. What our vehicles hold themselves is a part of the NAV;
 * what we have through funds is an estimate, stands apart, and is added to nothing.
 */

const named = z.object({ id: uuid, name: z.string() });

/** What our vehicles hold of a company themselves. */
export const companyDirect = z.object({
  /** Positions held on the date, and those sold by it. */
  held: z.number().int(),
  sold: z.number().int(),
  /** The vehicles with a position in it, by name, and whether each still holds one on the date. */
  vehicles: z.array(named.extend({ holds: z.boolean() })),
  /** What the positions that have a value are worth, and what is still owed for one sold. */
  value: decimalString.nullable(),
  /** How many of those held have no value, and are in no sum. */
  withoutValue: z.number().int(),
  /** The cost still held (docs/08 rule 27.2) of the positions held of which it is known. */
  cost: decimalString.nullable(),
  withoutCost: z.number().int(),
  /** The value over the NAV of everything held, our positions in funds among it. */
  share: decimalString.nullable(),
});

/** What we have of a company through funds, as an estimate. */
export const companyThroughFunds = z.object({
  /** The funds that hold it and that a vehicle of ours is in, by name. */
  funds: z.array(named),
  /** How many of them our part can be estimated for. */
  estimated: z.number().int(),
  value: decimalString.nullable(),
  /** The funds on record that hold it and that no vehicle of ours is in, by name. */
  otherFunds: z.array(named),
});

/** The newest quarter of a company's own figures. */
export const companyFigures = investmentDetail.shape.operating.unwrap();
export type CompanyFigures = z.infer<typeof companyFigures>;

export const companyRow = named.extend({
  sector: z.string().nullable(),
  geography: z.string().nullable(),
  /** The sponsors of the positions in it and of the funds that hold it, by name. */
  sponsors: z.array(named),
  direct: companyDirect,
  through: companyThroughFunds,
  figures: companyFigures.nullable(),
  /** How many flags the watchlist has on the positions held in it, by how serious they are. */
  flags: z.object({ bad: z.number().int(), watch: z.number().int() }),
});
export type CompanyRow = z.infer<typeof companyRow>;

export const companyList = z.object({
  asOf: isoDate,
  currency: z.string(),
  /** The largest value held first, then the largest part through funds, then by name. */
  items: z.array(companyRow),
  totals: z.object({
    /**
     * What each share is of: the value of everything held, over what has one. With nothing left
     * out it is the NAV of Home. What is held directly is a part of it, and our positions in
     * funds are the rest.
     */
    nav: decimalString.nullable(),
    withoutValue: z.number().int(),
    inFunds: z.object({ positions: z.number().int(), value: decimalString.nullable() }),
    direct: z.object({
      companies: z.number().int(),
      value: decimalString.nullable(),
      withoutValue: z.number().int(),
      cost: decimalString.nullable(),
      withoutCost: z.number().int(),
      share: decimalString.nullable(),
    }),
    through: z.object({
      companies: z.number().int(),
      funds: z.number().int(),
      /** Holdings of those funds our part is estimated for, of all of them. */
      estimated: z.number().int(),
      holdings: z.number().int(),
      value: decimalString.nullable(),
    }),
  }),
  calcVersion: z.string(),
});
export type CompanyList = z.infer<typeof companyList>;

/** A position in the company, with what is still at cost and what the watchlist says of it. */
export const companyPosition = investmentSummary.extend({
  cost: decimalString.nullable(),
  flags: z.array(watchFlag),
});
export type CompanyPosition = z.infer<typeof companyPosition>;

/** Why there is no estimate of our part (docs/08 rule 27.3). */
export const companyNoPart = z.enum(NO_PART_REASONS);
export type CompanyNoPart = z.infer<typeof companyNoPart>;

/** A fund that holds the company, with what its reports state and what our part of that is. */
export const companyFund = named.extend({
  sponsor: named,
  /** The day and the currency of what it states of the company, on or before the date. */
  asOf: isoDate.nullable(),
  currency: z.string().nullable(),
  cost: decimalString.nullable(),
  value: decimalString.nullable(),
  ownership: decimalString.nullable(),
  /** The last day on or before the date it has stated figures of any company for. */
  statedOn: isoDate.nullable(),
  /** What the fund closed at, in its own currency. */
  finalSize: z.object({ amount: decimalString, currency: z.string() }).nullable(),
  ours: z.object({
    /** What our vehicles have committed to the fund and still hold, one sum for each currency. */
    committed: z.array(z.object({ amount: decimalString, currency: z.string() })),
    /** What that is of the fund's final size. */
    share: decimalString.nullable(),
    /** That share of the cost and of the value above, in their currency. */
    cost: decimalString.nullable(),
    value: decimalString.nullable(),
    reason: companyNoPart.nullable(),
  }),
});
export type CompanyFund = z.infer<typeof companyFund>;

/** One quarter of the company's own figures, and the position it was given for. */
export const companyQuarter = companyFigures.omit({ priorYear: true }).extend({
  investment: z.object({ id: uuid, investmentNumber: z.string() }),
});
export type CompanyQuarter = z.infer<typeof companyQuarter>;

/** A deal about the company, in the pipeline or past it. */
export const companyDeal = named.extend({ stage: dealStage, receivedDate: isoDate });
export type CompanyDeal = z.infer<typeof companyDeal>;

export const companyDetail = companyRow.extend({
  asOf: isoDate,
  currency: z.string(),
  description: z.string().nullable(),
  hq: companyHq.nullable(),
  /** Over every position in it, sold ones too. */
  metrics: pooledMetrics,
  /** Those held first, each group by investment number. */
  positions: z.array(companyPosition),
  /** The funds that hold it, the largest part of ours first. */
  funds: z.array(companyFund),
  /** The newest first. */
  deals: z.array(companyDeal),
  /**
   * Its quarters on record, the newest first. Where two positions give one quarter with other
   * figures each has its row; where they agree the first of them stands for both.
   */
  quarters: z.array(companyQuarter),
  /** What our positions in it were worth at each quarter end, oldest first. */
  values: z.array(seriesPoint),
  calcVersion: z.string(),
});
export type CompanyDetail = z.infer<typeof companyDetail>;
