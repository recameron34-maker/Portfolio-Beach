import { z } from 'zod';
import { decimalString, filterText, isoDate, pageQuery, uuid } from './schemas.js';

/*
 * The ledger: every payment on record in one list, whichever investment or fund it belongs to
 * (decision 0041, D27). What a position, a vehicle and the whole portfolio paid in and received is
 * worked out where their pages read it (docs/08 sections 2 and 18); beside the payments of a list
 * stands how they come to that same figure.
 */

export const cashFlowListQuery = pageQuery.extend({
  vehicleId: uuid.optional(),
  /** A position: the payments of a fund commitment are those of the position that carries its value. */
  investmentId: uuid.optional(),
  sponsorFundId: uuid.optional(),
  sponsorId: uuid.optional(),
  flowType: filterText.optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  /** Words that all stand in the names of where a payment belongs, whatever their case. */
  q: filterText.optional(),
});

export const cashFlowRow = z.object({
  id: uuid,
  date: isoDate,
  flowType: z.string(),
  /** Signed from the investor's side: what was paid out is below zero (docs/08 section 1). */
  amount: decimalString,
  currency: z.string(),
  /** Where it belongs, named as a file names it, so a download of the list reads back in. */
  investmentNumber: z.string().nullable(),
  companyName: z.string().nullable(),
  sponsorFundName: z.string().nullable(),
  sponsorName: z.string(),
  vehicleName: z.string(),
  /** The client whose own commitment it was paid for; null for a payment of a vehicle. */
  clientName: z.string().nullable(),
  note: z.string().nullable(),
  /** The position it counts in, whose page shows it; null for a commitment that has none. */
  investmentId: uuid.nullable(),
  vehicleId: uuid,
  sponsorId: uuid,
  sponsorFundId: uuid.nullable(),
  /** The file with its row or page, or the form; null where only the notice says it, or nobody does. */
  source: z.string().nullable(),
  /** The document it was read from, for whoever may open it. */
  document: z.object({ id: uuid, page: z.number().int().min(1).nullable() }).optional(),
  /** The notice it settled. */
  notice: z.object({ id: uuid, noticeType: z.string(), dueDate: isoDate }).nullable(),
});
export type CashFlowRow = z.infer<typeof cashFlowRow>;

/** What some payments come to: each amount a positive sum, and `net` what came back less what went out. */
export const cashFlowSums = z.object({
  count: z.number().int(),
  /** Contributions alone, as invested capital is counted (docs/08 section 2). */
  paidIn: decimalString,
  /** Distributions, interest, principal and what may be called again. */
  received: decimalString,
  feesAndExpenses: decimalString,
  /** Everything that went out: contributions, fees and expenses. */
  paidOut: decimalString,
  net: decimalString,
});
export type CashFlowSums = z.infer<typeof cashFlowSums>;

/**
 * Why no figure of a vehicle or of Home counts a payment that is on record: it was paid for a
 * client's own commitment (docs/08 rule 18.9), for a fund commitment that has no investment yet,
 * or it is dated after the day the figures are for, or belongs to an investment made after it.
 */
export const cashFlowApart = z.enum(['client_account', 'no_investment', 'after_the_day']);
export type CashFlowApart = z.infer<typeof cashFlowApart>;

export const cashFlowTotals = cashFlowSums.extend({
  currency: z.string(),
  types: z.array(
    z.object({
      flowType: z.string(),
      count: z.number().int(),
      paidOut: decimalString,
      received: decimalString,
    }),
  ),
  /** Those of the payments listed that no figure counts, by why; empty when all of them count. */
  apart: z.array(cashFlowSums.extend({ why: cashFlowApart })),
  /**
   * What the pages show as paid in and received for the investments the list is narrowed to, on its
   * last day or today: the payments listed, less those apart, with what `stated` adds. Null when
   * there is no such investment, and when the list is narrowed by what no page's figure is: a
   * type, a first day or words.
   */
  shown: z
    .object({
      asOf: isoDate,
      investments: z.number().int(),
      /** Null while a payment of one of them is missing, as on every page. */
      paidIn: decimalString.nullable(),
      received: decimalString.nullable(),
      /**
       * The investments whose figures rest on totals stated without all of their payments (docs/08
       * section 18), and by how much those go past the payments listed.
       */
      stated: z
        .object({
          investments: z.number().int(),
          paidIn: decimalString,
          /** Null while a statement of one of them does not say what was received. */
          received: decimalString.nullable(),
        })
        .nullable(),
      /** The investments of which payments are missing: nothing says what was paid in. */
      missing: z.number().int(),
    })
    .nullable(),
});
export type CashFlowTotals = z.infer<typeof cashFlowTotals>;

export const cashFlowPage = z.object({
  /** Newest first. */
  items: z.array(cashFlowRow),
  nextCursor: z.string().nullable(),
  /** Of every payment under the filters. With the first page alone: the pages after it have null. */
  totals: cashFlowTotals.nullable(),
});
export type CashFlowPage = z.infer<typeof cashFlowPage>;
