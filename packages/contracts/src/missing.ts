import { z } from 'zod';
import { bookKind, bookValues } from './book.js';
import { isoDate, uuid } from './schemas.js';

/*
 * What is missing (docs/04 M1, decision 0041 D17): what each position, commitment and client share
 * needs to have on record, how many have it, and every gap with the record that closes it. Whether
 * something is missing is never judged here or on the page: the answer is what the figures could
 * not be worked out for, by the functions that work them out.
 */

/** What has to be on record, in the order the page lists it. */
export const BOOK_NEEDS = [
  /** A Locked value of what is held; of a client's own commitment, the one its statement closes on. */
  'value',
  /** Every payment with its day. */
  'payments',
  /** What was received, where a source states totals. */
  'received',
  /**
   * The exchange rate of each day that an amount kept in one currency and shown in another counts
   * at (docs/08 section 19). A book of one currency needs none.
   */
  'exchange_rate',
  /** The date of the investment, stated by somebody. */
  'entry_date',
  /** The company's figures of its latest quarter. */
  'quarter',
  /** Its figures in the quarter the investment is measured from. */
  'entry_quarter',
  /** Sector and geography of the company. */
  'company',
  'commitment_amount',
  'commitment_date',
  /** The share of a vehicle that a client holds. */
  'client_share',
  /** The base case the investment was made on, confirmed. */
  'base_case',
  /** What a fund charges and how long it runs, of each fund with a commitment. */
  'fund_terms',
  /** A class of the company's shares or notes, with what is held of it and its terms. */
  'securities',
] as const;
export const bookNeed = z.enum(BOOK_NEEDS);
export type BookNeed = z.infer<typeof bookNeed>;

/**
 * Useful, and needed for none of our own figures (D21, D22): they come last wherever gaps are
 * listed, however many lack them, and a book that lacks nothing else is said to lack nothing.
 */
export const USEFUL_NEEDS: ReadonlySet<BookNeed> = new Set([
  'base_case',
  'fund_terms',
  'securities',
]);

/** What is not worked out, or not shown, without it. */
export const HELD_BACK = [
  'value',
  'paid_in',
  'received',
  'multiple',
  'irr',
  'holding_period',
  'unfunded',
  'vintage',
  /** How things stood on a day before the first one on record. */
  'earlier_dates',
  /** Revenue, EBITDA, the multiple and the leverage of the company. */
  'company_figures',
  'value_creation',
  /** The multiple and the leverage paid at entry, and the bands by them. */
  'entry_metrics',
  /** How the investment stands against its base case. */
  'plan',
  'sector',
  'geography',
  /** The client's own part of what the vehicle paid in, received and holds. */
  'client_figures',
  /** What the fund charges, and when its investment period and its term end. */
  'fund_terms',
  /** What each class of the company, and what is held of it, would receive in a sale. */
  'sale_proceeds',
  /** The NAV of an earlier quarter end. */
  'nav_by_quarter',
  /** What was committed, in another currency than the commitment's own. */
  'committed',
] as const;
export const heldBack = z.enum(HELD_BACK);
export type HeldBack = z.infer<typeof heldBack>;

/** One line of what the book holds: how many have it, of how many that need it. */
export const bookLine = z
  .object({ need: bookNeed, has: z.number().int().min(0), of: z.number().int().min(1) })
  .strict();
export type BookLine = z.infer<typeof bookLine>;

/** The record that closes a gap, as its form and a row of a file give it (book.ts). */
export const missingRecord = z
  .object({
    kind: bookKind,
    /** The record to complete; null for one to add. */
    id: uuid.nullable(),
    /** Every field of the kind by its key: what is known of the record, null where nothing is. */
    values: bookValues,
    /** The fields to fill in, by key. */
    missing: z.array(z.string().max(60)).min(1),
  })
  .strict();
export type MissingRecord = z.infer<typeof missingRecord>;

/** One position, commitment, client share or fund that lacks something, or an exchange rate they wait for. */
export const missingItem = z
  .object({
    /** The position it is about; null for a commitment that has none, a client's share, a fund and a rate. */
    investmentId: uuid.nullable(),
    commitmentId: uuid.nullable(),
    number: z.string().nullable(),
    /** The company or the fund. For a client's share, the client; for a rate, its currency and day. */
    name: z.string(),
    /** The vehicle; for the terms of a fund and for a rate, every one that has to do with it. */
    vehicleName: z.string(),
    /** Whose own commitment it is. */
    clientName: z.string().nullable(),
    /**
     * The day it has been held or committed since, as its own page gives it: the one somebody
     * stated, or for an investment else the day of its first payment, a fee included, while every
     * payment is on record. Null where neither is known.
     */
    since: isoDate.nullable(),
    /** What shows that it is missing, in words, where the need alone does not say it. */
    why: z.string().nullable(),
    holdsBack: z.array(heldBack).min(1),
    /** Null when no form of the book and no file can close it. */
    record: missingRecord.nullable(),
  })
  .strict();
export type MissingItem = z.infer<typeof missingItem>;

export const missingGap = z
  .object({
    need: bookNeed,
    /** What any of its items holds back. */
    holdsBack: z.array(heldBack).min(1),
    /** The one that holds back most first. */
    items: z.array(missingItem).min(1),
  })
  .strict();
export type MissingGap = z.infer<typeof missingGap>;

/** GET /data/missing. What no position, commitment or share needs on the day has no line. */
export const missingData = z
  .object({
    asOf: isoDate,
    lines: z.array(bookLine),
    /** The gaps, the one that holds back most figures first and what is only useful last. */
    gaps: z.array(missingGap),
  })
  .strict();
export type MissingData = z.infer<typeof missingData>;
