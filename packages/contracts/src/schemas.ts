import {
  ISO_DATE,
  PAYMENTS_BASES,
  STATEMENT_SOURCES,
  VALUE_CREATION_REASONS,
  isCalendarDate,
  isQuarterEnd,
} from '@pb/calc';
import { z } from 'zod';
import {
  CSV_MEDIA_TYPE,
  DECK_MEDIA_TYPE,
  DOCUMENT_MEDIA_TYPE,
  MAX_FILE_BYTES,
  PDF_MEDIA_TYPE,
  WORKBOOK_MEDIA_TYPE,
  base64Chars,
} from './route.js';
import type { FileMediaType } from './route.js';

/** A decimal amount or rate as text, never a float: the one pattern every reader checks against. */
export const DECIMAL_PATTERN = /^-?\d+(\.\d+)?$/;

/** Money, rates and multiples travel as decimal strings; the missing placeholder is null (docs/06 section 3). */
export const decimalString = z.string().regex(DECIMAL_PATTERN);

/**
 * A calendar date (YYYY-MM-DD) that exists, so an impossible date is a 400 'validation' at the
 * boundary instead of an error deep in Postgres or packages/calc. The calendar check is
 * packages/calc's isCalendarDate, the one every package judges a date by (CLAUDE.md rule 7); it
 * judges only strings of the right shape (the pattern reports the rest), and the OpenAPI document
 * carries format date.
 */
export const isoDate = z
  .string()
  .regex(ISO_DATE)
  .refine((value) => !ISO_DATE.test(value) || isCalendarDate(value), 'Not a real calendar date')
  .meta({ format: 'date' });
export const uuid = z.string().uuid();
export const currencyCode = z.string().regex(/^[A-Z]{3}$/, 'A three-letter currency code');
/**
 * Whoever did something. The portal itself is among them, under an id that no generator gave it, so
 * this is held to the form of a UUID and not to its version.
 */
export const actorId = z.guid();

/**
 * A control character other than tab, line feed and carriage return. The database refuses a NUL
 * byte in any text parameter (an error from inside the query, so a 500), and none of the others
 * belong in a value a person typed, so the boundary refuses them as a 400 'validation'.
 */
const FORBIDDEN_CONTROL = /[^\P{Cc}\t\n\r]/u;
const CONTROL_MESSAGE = 'Control characters are not allowed';

/** Free text a person writes, such as a reason: bounded, with no control characters beyond whitespace. */
export const plainText = (max: number): z.ZodString =>
  z
    .string()
    .max(max)
    .refine((value) => !FORBIDDEN_CONTROL.test(value), CONTROL_MESSAGE);

/**
 * Free text measured and kept without the spaces around it: the spaces are dropped first, so text
 * of spaces is empty and a minimum length refuses it, and what is stored is what was said.
 */
export const trimmedText = (max: number): z.ZodString =>
  z
    .string()
    .trim()
    .max(max)
    .refine((value) => !FORBIDDEN_CONTROL.test(value), CONTROL_MESSAGE);

/** One half of a character that is written as two, which no JSON column of the database takes. */
const HALF_CHARACTER = /\p{Cs}/u;

/** A code or name a list is filtered by: one bounded line of text, matched exactly, never empty. */
export const filterText = z
  .string()
  .min(1)
  .max(200)
  .refine((value) => !FORBIDDEN_CONTROL.test(value), CONTROL_MESSAGE)
  .refine((value) => !HALF_CHARACTER.test(value), 'Half of a character is not allowed');

export const appRole = z.enum([
  'viewer',
  'deal_team',
  'operations',
  'approver',
  'investor_relations',
  'platform_admin',
  'auditor',
  'service',
]);
export type AppRole = z.infer<typeof appRole>;

/**
 * The roles that read every client's data without an entitlement (SEC-5.2): operations, the
 * investment team (the deal team and approvers) and the auditor, by the owner's decision of
 * 2026-11-11. Investor relations reads the clients it is entitled to; a viewer and a platform
 * admin read none (SEC-5.4). Row-level security applies the rule (pb.sees_all_clients in
 * packages/db, migration 0017, which the access matrix pins); this is its one statement for the
 * API, the pages and the preview, which use it to say why a figure is or is not shown.
 */
export const ALL_CLIENT_ROLES: readonly AppRole[] = [
  'operations',
  'deal_team',
  'approver',
  'auditor',
];

/** True when one of the roles reads every client (ALL_CLIENT_ROLES). */
export const seesAllClients = (roles: readonly string[]): boolean =>
  roles.some((r) => (ALL_CLIENT_ROLES as readonly string[]).includes(r));

/** RFC 9457 problem details (docs/17 section 3). Never carries stack traces or data values. */
export const problemDetails = z.object({
  type: z.string().url(),
  title: z.string(),
  status: z.number().int(),
  detail: z.string().optional(),
  instance: z.string().optional(),
  request_id: z.string(),
  errors: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
});
export type ProblemDetails = z.infer<typeof problemDetails>;

export const principal = z.object({
  userId: uuid,
  externalId: z.string(),
  displayName: z.string(),
  roles: z.array(appRole),
  clientIds: z.array(uuid),
  /** True when the prototype mock identity is in use; the UI shows a banner. */
  mockIdentity: z.boolean(),
});
export type Principal = z.infer<typeof principal>;

export const mockUser = z.object({
  /** The app user's id (core.app_user), so a picker can name a person on a command (M11 route). */
  id: uuid.optional(),
  externalId: z.string(),
  displayName: z.string(),
  roles: z.array(appRole),
});
export type MockUser = z.infer<typeof mockUser>;
export const mockUserList = z.object({ users: z.array(mockUser) });

export const healthLive = z.object({ status: z.literal('ok'), version: z.string() });
export const healthReady = z.object({
  status: z.enum(['ok', 'degraded']),
  version: z.string(),
  checks: z.record(z.string(), z.object({ ok: z.boolean(), detail: z.string().optional() })),
  /**
   * The report templates loaded at start (config/report_templates.json), by code and version.
   * Absent from an answer recorded before templates existed.
   */
  reportTemplates: z
    .array(z.object({ code: z.string(), version: z.number().int(), format: z.string() }))
    .optional(),
});

export const featureFlag = z.object({
  key: z.string(),
  enabled: z.boolean(),
  description: z.string(),
});
export const featureFlagList = z.object({ flags: z.array(featureFlag) });
export const featureFlagPatch = z
  .object({ enabled: z.boolean(), reason: plainText(500).min(3) })
  .strict();

export const pageQuery = z
  .object({
    limit: z.coerce.number().int().min(1).max(200).default(50),
    /** Opaque, from the previous page's nextCursor; each list checks it against its own key shape. */
    cursor: z.string().min(1).max(512).optional(),
  })
  .strict();

export const investmentListQuery = pageQuery.extend({
  /** Words of its number, its company or another name of it, its sponsor, fund or vehicle (words.ts). */
  q: filterText.optional(),
  vehicleId: uuid.optional(),
  dealType: filterText.optional(),
  active: z.enum(['true', 'false']).optional(),
  asOf: isoDate.optional(),
});

/** Why a head office stands nowhere on the map (decision 0041, D22). */
export const HQ_UNPLACED = ['no_city', 'no_country', 'city_not_listed', 'several_cities'] as const;

/**
 * A portfolio company's head office: its city and country as given, one of them or both, and where
 * the co-investment map draws it. Coordinates are plain degrees, north and east positive; they are
 * positions, not money, so they travel as numbers. They are never guessed: without them `unplaced`
 * says why the company stands under "Not on the map".
 */
export const companyHq = z
  .object({
    city: z.string().min(1).nullable(),
    /** ISO 3166-1 alpha-2, in capitals. */
    country: z
      .string()
      .regex(/^[A-Z]{2}$/)
      .nullable(),
    latitude: z.number().min(-90).max(90).nullable(),
    longitude: z.number().min(-180).max(180).nullable(),
    unplaced: z.enum(HQ_UNPLACED).nullable().default(null),
  })
  .refine((hq) => hq.city !== null || hq.country !== null, 'a city, a country or both')
  .refine(
    (hq) => new Set([hq.latitude === null, hq.longitude === null, hq.unplaced !== null]).size === 1,
    'on the map, or the reason why it is not',
  );
export type CompanyHq = z.infer<typeof companyHq>;

/**
 * What a value of ours rests on (docs/08 section 2, "Value on a date"): the latest Locked mark on
 * or before the as-of date, and the cash since that the mark does not hold. The value is the mark
 * plus what was paid in less what was received since, and an IRR ends in the mark on
 * `countedFrom`: the mark's own date, or that of a payment after it which it holds (rule 18.5).
 */
export const reportedValue = z
  .object({
    amount: decimalString,
    date: isoDate,
    countedFrom: isoDate,
    paidInSince: decimalString,
    receivedSince: decimalString,
    /** More was received since than the mark holds: the value is 0, and no mark stands behind it. */
    usedUp: z.boolean(),
  })
  .strict();
export type ReportedValue = z.infer<typeof reportedValue>;

/**
 * How the payments behind a position's figures are known (docs/08 section 18): `dated`, every one
 * is on record with its day; `stated`, a schedule or a capital account statement gives them as
 * totals up to its date and the payments since are on record, so there is no IRR; `missing`, some
 * are neither on record nor stated (a value was given or money received with no payment before it,
 * or a later statement says more was paid), so what was paid in, what was received, every multiple
 * and the IRR are not known.
 */
export const paymentsBasis = z.enum(PAYMENTS_BASES);

/** What a source states of a position's payments, as totals up to its date (docs/08 section 18). */
export const statedPayments = z
  .object({
    asOf: isoDate,
    source: z.enum(STATEMENT_SOURCES),
    paidIn: decimalString,
    /** Null when the source does not say what was received: it is not known then, and not zero. */
    distributions: decimalString.nullable(),
  })
  .strict();
export type StatedPayments = z.infer<typeof statedPayments>;

/*
 * Amounts in more than one currency (docs/08 section 19, decision 0041 D26). What covers more than
 * one vehicle is in the book's currency, a vehicle's own page in the vehicle's, and a position's own
 * page in the position's. Every field below is left out of an answer in which nothing was put into
 * another currency, as in the whole of a book that has one.
 */

/** The exchange rates that figures wait for: a currency, and the days, each once and in order. */
export const ratesMissing = z.object({ currency: z.string(), days: z.array(isoDate) }).strict();
export type RatesMissing = z.infer<typeof ratesMissing>;

/** An exchange rate a figure was converted at: `date` is its own day, on or before the one asked for. */
export const rateUsed = z
  .object({ currency: z.string(), day: isoDate, date: isoDate, dollars: decimalString })
  .strict();
export type RateUsed = z.infer<typeof rateUsed>;

/** The figures of a position or a commitment that another currency can leave open. */
export const CONVERTED_FIGURES = [
  'committed',
  'paid_in',
  'received',
  'unfunded',
  'value',
  'irr',
] as const;
export type ConvertedFigure = (typeof CONVERTED_FIGURES)[number];

/**
 * What stands behind the figures of a record that is kept in another currency than the one they
 * are given in: the currency it is kept in, which of the figures are known in that one and open
 * here, and why they are: a rate that is not on record, or a total nobody gave a day of.
 */
export const converted = z
  .object({
    from: z.string(),
    open: z.array(z.enum(CONVERTED_FIGURES)).optional(),
    ratesMissing: z.array(ratesMissing).optional(),
    withoutDay: z.literal(true).optional(),
    /** The rates at which what is still open of a commitment counts: the last ones by the date. */
    openAt: z.array(rateUsed).optional(),
  })
  .strict();
export type Converted = z.infer<typeof converted>;

/**
 * One row of the portfolio grid (M9 metrics from packages/calc, null where not calculable). The
 * ids let a page link a position to its vehicle and sponsor, and tie a task to its company or its
 * fund. The last two default to null on parse so answers recorded before they existed still read.
 */
export const investmentSummary = z.object({
  id: uuid,
  investmentNumber: z.string(),
  companyId: uuid.nullable().default(null),
  companyName: z.string(),
  sponsorId: uuid,
  sponsorName: z.string(),
  sponsorFundId: uuid.nullable().default(null),
  sponsorFundName: z.string().nullable(),
  vehicleId: uuid,
  vehicleName: z.string(),
  dealType: z.string(),
  sector: z.string().nullable(),
  geography: z.string().nullable(),
  /** The company's head office; null when neither its city nor its country is recorded. */
  hq: companyHq.nullable(),
  /** The year of entryDate. */
  vintage: z.number().int(),
  entryDate: isoDate,
  /**
   * False when nobody gave the entry date and the payments on record do not show it: entryDate is
   * then only the first day the record knows of the position, and no page may show it as the day
   * it was bought (docs/08 rule 18.8). It defaults to true on parse so answers recorded before the
   * field existed still read.
   */
  entryDateKnown: z.boolean().default(true),
  exitDate: isoDate.nullable(),
  isActive: z.boolean(),
  /**
   * Years from the first contribution to the exit (realized) or the as-of date (held), in 365-day
   * years (docs/08 section 2); null without a contribution on or before the as-of date. Where the
   * payments are not all on record it runs from the entry date a person or a file gave.
   */
  holdingPeriodYears: decimalString.nullable(),
  invested: decimalString.nullable(),
  distributions: decimalString.nullable(),
  /**
   * How the payments behind these figures are known, and what a statement says of them: shown
   * also where the payments on record hold it. Both take their defaults on parse so answers
   * recorded before the fields existed still read.
   */
  payments: paymentsBasis.default('dated'),
  stated: statedPayments.nullable().default(null),
  /**
   * Our value on the as-of date: the latest Locked mark with the cash that moved since
   * (`reported`). For a sold position it is what is still owed, 0 once the sale is settled
   * (docs/08 section 2, "After a sale").
   */
  nav: decimalString.nullable(),
  /** The date of that mark. */
  navDate: isoDate.nullable(),
  /**
   * The mark behind the value; null once nothing is owed on a sale, and for a position with no
   * Locked mark. It defaults to null on parse so answers recorded before the field existed still
   * read.
   */
  reported: reportedValue.nullable().default(null),
  grossMoic: decimalString.nullable(),
  grossIrr: decimalString.nullable(),
  /**
   * Why grossIrr is missing or not meaningful; no_valuation: something still held or owed has no
   * Locked mark; payments_missing and undated_flows: a payment is not on record, or is known only
   * within a stated total (docs/08 section 18); rate_missing: an amount in another currency has no
   * exchange rate for its day (section 19).
   */
  irrFlag: z
    .enum([
      'short_period',
      'multiple_irr',
      'no_root',
      'same_sign',
      'insufficient_flows',
      'no_convergence',
      'no_valuation',
      'payments_missing',
      'undated_flows',
      'rate_missing',
    ])
    .nullable(),
  /**
   * For a fund commitment's position (decision 0027): the pooled commitment that names it, whose
   * approved cash flows are the position's own, and the strategy of the fund it is in. Both are
   * null for every other position, and default to null on parse so answers recorded before the
   * field existed still read.
   */
  commitmentId: uuid.nullable().default(null),
  fundStrategy: z.string().nullable().default(null),
  calcVersion: z.string(),
  /** Of a position that is kept in another currency than the one of these figures. */
  converted: converted.optional(),
});
export type InvestmentSummary = z.infer<typeof investmentSummary>;

export const investmentPage = z.object({
  items: z.array(investmentSummary),
  nextCursor: z.string().nullable(),
  asOf: isoDate,
});
export type InvestmentPage = z.infer<typeof investmentPage>;

/** The summary row (vehicle and sponsor ids included) plus the detail the workspace tabs read. */
/** One approved quarter's figures and the ratios docs/08 section 4 derives from them. */
export const operatingPeriod = z.object({
  periodEnd: isoDate,
  /** The currency the company reports it in; left out where it is the book's. */
  currency: z.string().optional(),
  revenueLtm: decimalString.nullable(),
  ebitdaLtm: decimalString.nullable(),
  ev: decimalString.nullable(),
  netDebt: decimalString.nullable(),
  evToEbitda: decimalString.nullable(),
  netDebtToEbitda: decimalString.nullable(),
  ebitdaMargin: decimalString.nullable(),
});

/**
 * Where a stated total of a position's payments is not what is on record by its date, within the
 * 2% of docs/08 rule 18.2, and by how much. `less` and `more`: so much of it is not on record, or
 * is on record beyond it; `later`: it counts a payment made after its date; `as_fees`: it counts as
 * paid in what is on record as a fee or an expense.
 */
export const apartFromStated = z
  .object({
    figure: z.enum(['paid_in', 'received']),
    by: decimalString,
    onRecord: z.enum(['less', 'more', 'later', 'as_fees']),
    /** The day from which the payments on record hold this total; null while some are missing. */
    heldOn: isoDate.nullable(),
  })
  .strict();
export type ApartFromStated = z.infer<typeof apartFromStated>;

/**
 * What a schedule or a capital account statement says of a position, beside what the record gives
 * on the same date (decision 0041, D17). Of ours, what was paid in and received is what the
 * payments on record add up to, null with none, so a stated total is never set beside itself; the
 * value, the multiple and the IRR are the position's own figures as of that date.
 */
export const statementBeside = z
  .object({
    asOf: isoDate,
    source: z.enum(STATEMENT_SOURCES),
    currency: z.string(),
    stated: z
      .object({
        committed: decimalString.nullable(),
        /** As it says, or its cost while it says that nothing came back (docs/08 rule 18.1). */
        paidIn: decimalString.nullable(),
        cost: decimalString.nullable(),
        distributions: decimalString.nullable(),
        recallable: decimalString.nullable(),
        unfunded: decimalString.nullable(),
        value: decimalString.nullable(),
        ownership: decimalString.nullable(),
        multiple: decimalString.nullable(),
        irr: decimalString.nullable(),
      })
      .strict(),
    ours: z
      .object({
        /** The amount of the commitment, for a position in a fund. */
        committed: decimalString.nullable(),
        paidIn: decimalString.nullable(),
        distributions: decimalString.nullable(),
        /** Only while every payment is on record: else it is what a statement says. */
        unfunded: decimalString.nullable(),
        value: decimalString.nullable(),
        multiple: decimalString.nullable(),
        irr: decimalString.nullable(),
        irrFlag: investmentSummary.shape.irrFlag,
      })
      .strict(),
    /** How the payments behind our multiple and IRR are known on that date. */
    payments: paymentsBasis,
    apart: z.array(apartFromStated),
    note: z.string().nullable(),
  })
  .strict();
export type StatementBeside = z.infer<typeof statementBeside>;

/**
 * What a position holds of one class of its company, for a line beside its other facts (decision
 * 0041, D21): a count, with the terms that say how it is told. A note of a dollar each is told by
 * its amount, and a page puts the classes in the order a sale pays them.
 */
export const classHeld = z
  .object({
    classId: uuid,
    shortName: z.string(),
    securityType: z.string(),
    /** Null while none of its terms has begun. */
    terms: z
      .object({
        originalIssuePrice: decimalString.nullable(),
        seniorityRank: z.number().int().nullable(),
      })
      .strict()
      .nullable(),
    /** Ours of it, 0 for none; null while our share of the vehicle that holds it is not on record. */
    held: decimalString.nullable(),
  })
  .strict();
export type ClassHeld = z.infer<typeof classHeld>;

export const investmentDetail = investmentSummary.extend({
  /** The currency the position is kept in, and every amount of its own here; left out where it is the book's. */
  currency: z.string().optional(),
  /**
   * What it comes to in the book's currency, which is where it stands in every list and total: each
   * payment at the rate of its own day, and the value at the rates of `valueAt`. Left out of a
   * position that is kept in that currency.
   */
  inBookCurrency: investmentSummary
    .pick({
      invested: true,
      distributions: true,
      nav: true,
      grossMoic: true,
      grossIrr: true,
      irrFlag: true,
    })
    .extend({ currency: z.string(), converted, valueAt: z.array(rateUsed) })
    .strict()
    .optional(),
  /**
   * The commitment behind a fund position that is kept in another currency than the book's, in the
   * position's own as its other figures are: the list of commitments has it in the book's. Left out
   * of every other position.
   */
  commitment: z.lazy(() => fundCommitmentRow).optional(),
  companyId: uuid,
  sponsorFundId: uuid.nullable(),
  /**
   * The close date from the closing record (deal.closing), the single source of every close date
   * (docs/04 M8); null when no closing names the position. Defaults to null on parse so responses
   * recorded before Phase 3 still read.
   */
  closeDate: isoDate.nullable().default(null),
  /**
   * The pipeline record the position came from (deal.opportunity.investment_id) and the closing
   * record that carries its close date (deal.closing.investment_id); null for a position that
   * predates the pipeline or whose records sit behind a wall. Both default to null on parse for
   * the same reason closeDate does.
   */
  opportunityId: uuid.nullable().default(null),
  closingId: uuid.nullable().default(null),
  companyDescription: z.string().nullable(),
  latestPeriodEnd: isoDate.nullable(),
  cashFlows: z.array(z.object({ date: isoDate, flowType: z.string(), amount: decimalString })),
  valuations: z.array(
    z.object({
      periodEnd: isoDate,
      version: z.number().int(),
      state: z.string(),
      fairValue: decimalString,
      method: z.string(),
    }),
  ),
  credit: z
    .object({
      facilityType: z.string(),
      baseRate: z.string(),
      spread: decimalString,
      cashCoupon: decimalString,
      pikCoupon: decimalString,
      maturityDate: isoDate,
      latest: z
        .object({
          periodEnd: isoDate,
          parValue: decimalString.nullable(),
          fairValue: decimalString.nullable(),
          currentYield: decimalString.nullable(),
          interestCoverage: decimalString.nullable(),
          leverageThroughTranche: decimalString.nullable(),
          loanToValue: decimalString.nullable(),
          covenantStatus: z.string().nullable(),
          paymentStatus: z.string().nullable(),
        })
        .nullable(),
    })
    .nullable(),
  operating: operatingPeriod
    .extend({
      revenueYoy: decimalString.nullable(),
      ebitdaYoy: decimalString.nullable(),
      /**
       * The same fiscal quarter one year earlier, exactly (docs/08 section 5), with its own
       * figures; null when it is not on record, never the nearest quarter.
       */
      priorYear: operatingPeriod.nullable(),
    })
    .nullable(),
  /**
   * The approved statements of the position dated by the as-of date, the newest first; a fund
   * position's are its commitment's. Defaults to none on parse so answers recorded before the
   * field existed still read.
   */
  statements: z.array(statementBeside).default([]),
  /**
   * The classes of shares and notes of the company with what we hold of each on the as-of date.
   * Null for a position that holds none of its own (a fund, a loan) and for a role that does not
   * read them, so none on record is told from none shown. It defaults to null on parse so answers
   * recorded before the field existed still read.
   */
  heldAs: z.array(classHeld).nullable().default(null),
});
export type InvestmentDetail = z.infer<typeof investmentDetail>;

export const sponsorSummary = z.object({
  id: uuid,
  name: z.string(),
  tier: z.string(),
  hqGeography: z.string().nullable(),
  fundCount: z.number().int(),
  activeInvestments: z.number().int(),
});
export const sponsorPage = z.object({
  items: z.array(sponsorSummary),
  nextCursor: z.string().nullable(),
});
export type SponsorPage = z.infer<typeof sponsorPage>;

/** The sponsors by name; `q` finds one by any name it goes by. */
export const sponsorListQuery = pageQuery.extend({ q: filterText.optional() });

export const vehicleSummary = z.object({
  id: uuid,
  name: z.string(),
  vehicleType: z.string(),
  vintage: z.number().int().nullable(),
  activeInvestments: z.number().int(),
  /** LP commitment total, visible only to roles entitled to client data; null otherwise. */
  lpCommitmentsTotal: decimalString.nullable(),
  /** The vehicle's currency, which that total is in; left out of a list where it is the book's. */
  currency: z.string().optional(),
});
export const vehicleList = z.object({ items: z.array(vehicleSummary) });
export type VehicleList = z.infer<typeof vehicleList>;

/** `q` finds a vehicle by any name it goes by. */
export const vehicleListQuery = z.object({ q: filterText.optional() }).strict();

/**
 * The quarter that is due on the as-of date (docs/04 M9, decision 0041 D15; dueQuarter in
 * @pb/workflows): the latest quarter end whose figures are expected by then, the day they were
 * expected from, and the days allowed after a quarter ends, from config.
 */
export const dueQuarter = z.object({
  quarterEnd: isoDate,
  since: isoDate,
  days: z.number().int(),
});
export type DueQuarter = z.infer<typeof dueQuarter>;

export const dataHealth = z.object({
  asOf: isoDate,
  orphanInvestments: z.number().int(),
  openExceptions: z.number().int(),
  /**
   * Active positions that owe the figures of their company or loan and have none approved for the
   * quarter that is due: the late ones of the watchlist and those it lists as withoutFigures.
   */
  staleInvestments: z.number().int(),
  /** The quarter staleInvestments was judged by. */
  financialsDue: dueQuarter,
  vehiclesWithOwnershipGap: z.array(
    z.object({ vehicleName: z.string(), ownershipTotal: decimalString }),
  ),
  /**
   * The latest quarter end a valuation version the reader reads, dated on or before the as-of
   * date, reports for: the period the valuation board opens on. Null with no such version, and a
   * version's own date only where none reports for a quarter end (latestQuarterOf).
   */
  latestValuationQuarter: isoDate.nullable(),
  /**
   * The Locked versions that report for that quarter, counted by the board's own rule
   * (latestQuarterMarks in @pb/workflows): a mark dated a few days off the quarter end counts in it.
   */
  lockedValuationsLatestQuarter: z.number().int(),
  activeInvestments: z.number().int(),
});
export type DataHealth = z.infer<typeof dataHealth>;

/** What a value in a file is, which decides how a spreadsheet shows it (decision 0041, D31). */
export const VALUE_KINDS = [
  'text',
  /** Dollars and cents. */
  'money',
  /** A rate as the API has it: 0.125 for 12.5 percent. */
  'percent',
  'multiple',
  /** A decimal that is none of these, such as years held. */
  'number',
  'count',
  'year',
  /** An ISO date. */
  'day',
  /** An ISO time in UTC. */
  'moment',
] as const;
export type ValueKind = (typeof VALUE_KINDS)[number];

/** A sheet of "Everything, for your own models" (everything.ts): what a row is, and its columns in their order. */
export const dataSheet = z.object({
  name: z.string(),
  says: z.string(),
  columns: z.array(z.object({ name: z.string(), kind: z.enum(VALUE_KINDS), says: z.string() })),
});
export type DataSheet = z.infer<typeof dataSheet>;

export const dataDictionary = z.object({
  source: z.literal('config/definitions.json'),
  definitions: z.record(z.string(), z.unknown()),
  /** What each column of that file holds, and the version of its names. */
  everything: z.object({ version: z.number().int().positive(), sheets: z.array(dataSheet) }),
});
export type DataDictionary = z.infer<typeof dataDictionary>;

/* ------------------------------------------------------------------------------------------------
 * Shared pieces for the aggregate views (vehicles, sponsors, clients, analytics, reports).
 * ---------------------------------------------------------------------------------------------- */

export const irrFlag = investmentSummary.shape.irrFlag;

/** The multiples of a set of positions and the sums they are worked out from (docs/08 section 2). */
const pooledMultiples = z.object({
  count: z.number().int(),
  invested: decimalString.nullable(),
  distributions: decimalString.nullable(),
  nav: decimalString.nullable(),
  dpi: decimalString.nullable(),
  rvpi: decimalString.nullable(),
  tvpi: decimalString.nullable(),
  grossMoic: decimalString.nullable(),
});

/**
 * What a set of positions leaves open and what the rest of it comes to (docs/08 section 18), so a
 * page can put "38 of 40 positions" beside a figure the whole set does not have. The multiples
 * are over the positions that have a value, what was paid in and what was received; the IRR over
 * those that have a value and every payment on record. Each is null when that is every position
 * or none.
 */
export const poolCoverage = z
  .object({
    /** Positions held, or sold and still owed something, with no Locked mark. */
    withoutValue: z.number().int(),
    /** Positions something paid into which is neither on record nor stated, so all else is open. */
    withoutPayments: z.number().int(),
    /**
     * Positions whose receipts alone are open: nobody states them, somebody says more than is known,
     * or what a sale brought is not on record.
     */
    withoutDistributions: z.number().int(),
    /** Positions whose payments are stated as totals, so no IRR runs over them. */
    withoutDates: z.number().int(),
    /**
     * In a pool of more than one currency (docs/08 section 19), left out in every other: positions
     * a figure of which waits for an exchange rate, those whose stated totals no day says how to
     * convert, and the rates themselves.
     */
    withoutRate: z.number().int().optional(),
    withoutDay: z.number().int().optional(),
    ratesMissing: z.array(ratesMissing).optional(),
    multiplesOver: pooledMultiples.strict().nullable(),
    irrOver: z
      .object({ count: z.number().int(), grossIrr: decimalString.nullable(), irrFlag })
      .strict()
      .nullable(),
  })
  .strict();
export type PoolCoverage = z.infer<typeof poolCoverage>;

/** Pooled gross metrics over a set of positions: flows pooled, NAV summed, IRR over the pooled flows (docs/08). */
export const pooledMetrics = pooledMultiples.extend({
  grossIrr: decimalString.nullable(),
  irrFlag,
  /**
   * Null when every position has all of it. It defaults to null on parse so answers recorded
   * before the field existed still read.
   */
  coverage: poolCoverage.nullable().default(null),
});
export type PooledMetrics = z.infer<typeof pooledMetrics>;

export const seriesPoint = z.object({
  periodEnd: isoDate,
  value: decimalString.nullable(),
  /** The exchange rates the value waits for, where it is open for want of them. */
  ratesMissing: z.array(ratesMissing).optional(),
});
export type SeriesPoint = z.infer<typeof seriesPoint>;

/**
 * What moved in a year. A payment in another currency without an exchange rate of its day leaves
 * its year open, and the running net from that year on (docs/08 rule 19.6).
 */
export const flowSeriesPoint = z.object({
  period: z.string(),
  contributions: decimalString.nullable(),
  distributions: decimalString.nullable(),
  net: decimalString.nullable(),
  cumulativeNet: decimalString.nullable(),
  /** The exchange rates the year waits for. */
  ratesMissing: z.array(ratesMissing).optional(),
});

/**
 * One part of the portfolio: the count and what was invested are of its active positions, and the
 * NAV adds what is still owed for its sold ones, so the parts add up to the NAV of all positions
 * (docs/08 section 2, "After a sale"). A part that holds nothing but such money counts 0.
 */
export const exposureBucket = z.object({
  key: z.string(),
  label: z.string(),
  count: z.number().int(),
  invested: decimalString.nullable(),
  nav: decimalString.nullable(),
  /**
   * Share of the NAV of the active positions that have a value, a rate between 0 and 1; null
   * where none in the bucket has one, or that NAV is zero.
   */
  navShare: decimalString.nullable(),
  /**
   * How many of the `count` are not in `nav`, having no Locked mark, and how many not in
   * `invested`, with payments missing from the record (docs/08 section 18): what a page says beside
   * the sums. 0 on parse for an answer recorded before the counts existed.
   */
  withoutValue: z.number().int().default(0),
  withoutPayments: z.number().int().default(0),
  /**
   * Where a position is kept in another currency (docs/08 section 19): how many are not in `nav`,
   * and how many not in `invested`, for want of an exchange rate, or of a day to take one of. Each
   * is left out at none.
   */
  withoutRate: z.number().int().optional(),
  investedWithoutRate: z.number().int().optional(),
});
export type ExposureBucket = z.infer<typeof exposureBucket>;

/**
 * One vehicle's NAV split by deal type (the stacked chart on the Exposure tab). Segments are
 * exposure buckets keyed by deal type code with taxonomy labels; their NAV shares are of the total
 * NAV, like every other bucket.
 */
export const vehicleDealTypeRow = z.object({
  /** The vehicle id, the same key as the vehicle's bucket in exposures.vehicle. */
  key: uuid,
  label: z.string(),
  segments: z.array(exposureBucket),
});
export type VehicleDealTypeRow = z.infer<typeof vehicleDealTypeRow>;

export const asOfQuery = z.object({ asOf: isoDate.optional() }).strict();

/* ---- Analytics (M12 portfolio analysis, M13 in-app analytics) ---- */

export const analyticsSummary = z.object({
  asOf: isoDate,
  activeInvestments: z.number().int(),
  realizedInvestments: z.number().int(),
  /** Over every visible position, active and realized. */
  totals: pooledMetrics,
  /** Over active positions only. */
  active: pooledMetrics,
  /** Over realized positions only. */
  realized: pooledMetrics,
  exposures: z.object({
    sector: z.array(exposureBucket),
    geography: z.array(exposureBucket),
    dealType: z.array(exposureBucket),
    vehicle: z.array(exposureBucket),
    sponsor: z.array(exposureBucket),
    vintage: z.array(exposureBucket),
    /**
     * NAV per vehicle and deal type over the positions with a value, as Decimal sums (a held
     * position with no Locked mark is left out). Vehicles by total NAV, largest first, then name;
     * each vehicle's segments in the order of the dealType buckets. Segment NAVs sum to the
     * vehicle's NAV in `vehicle`; a vehicle with no value at all has no row.
     */
    vehicleByDealType: z.array(vehicleDealTypeRow),
    /** By the currency a position is kept in; left out where that is the book's for all of them. */
    currency: z.array(exposureBucket).optional(),
  }),
  /**
   * NAV at each calendar quarter end, oldest first, the latest `analytics.navSeriesQuarters`
   * points: every visible position held then at its latest Locked mark for that quarter or an
   * earlier one, with the cash that moved between that mark and the quarter end, and what was
   * still owed for one sold by then. Null for a quarter end at which a position, or one that may
   * have been held then because nobody says when it was bought, has no value yet (docs/08 section
   * 2 and rule 18.8), never a partial sum.
   */
  navSeries: z.array(seriesPoint),
  /** Investment-level cash flows grouped by calendar year, oldest first. */
  flowsByYear: z.array(flowSeriesPoint),
  /** The largest values: of positions held, and of sales something is still owed for. */
  topPositions: z.array(
    z.object({
      id: uuid,
      investmentNumber: z.string(),
      companyName: z.string(),
      vehicleName: z.string(),
      nav: decimalString.nullable(),
      /** Of the NAV of the active positions that have a value, as in the exposure buckets. */
      navShare: decimalString.nullable(),
      grossMoic: decimalString.nullable(),
      /** What the multiple stands on, so a page can say why there is none (docs/08 section 18). */
      invested: decimalString.nullable().default(null),
      distributions: decimalString.nullable().default(null),
      payments: paymentsBasis.default('dated'),
      converted: converted.optional(),
    }),
  ),
  calcVersion: z.string(),
});
export type AnalyticsSummary = z.infer<typeof analyticsSummary>;

/* ---- Vehicles, commitments, clients (M17, decision 0004) ---- */

/**
 * Why a commitment shows no value of ours: it has no position yet, it is a client's separate
 * account and no statement of it gives a value by the as-of date (no mark is kept for a
 * client-directed commitment), or its position has no Locked mark on or before the as-of date.
 */
export const commitmentMarkReason = z.enum(['no_position', 'client_directed', 'no_locked_mark']);
export type CommitmentMarkReason = z.infer<typeof commitmentMarkReason>;

/**
 * What a sponsor's fund charges and how long it runs, as its documents state it: shares as
 * decimals (0.02 is 2%). Null is not on record, never free of charge.
 */
export const fundTerms = z.object({
  managementFee: decimalString.nullable(),
  carriedInterest: decimalString.nullable(),
  preferredReturn: decimalString.nullable(),
  /** The last day it can make new investments. */
  investmentPeriodEnd: isoDate.nullable(),
  /** The day it ends, without extensions. */
  termEnd: isoDate.nullable(),
});
export type FundTerms = z.infer<typeof fundTerms>;
/** A fund nobody has given the terms of. */
export const NO_FUND_TERMS: FundTerms = {
  managementFee: null,
  carriedInterest: null,
  preferredReturn: null,
  investmentPeriodEnd: null,
  termEnd: null,
};

export const fundCommitmentRow = z.object({
  id: uuid,
  vehicleId: uuid,
  vehicleName: z.string(),
  vehicleType: z.string(),
  sponsorId: uuid,
  sponsorName: z.string(),
  sponsorFundId: uuid,
  sponsorFundName: z.string(),
  vintage: z.number().int().nullable(),
  strategy: z.string().nullable(),
  /** The fund's own terms; none on parse for an answer recorded before the field existed. */
  terms: fundTerms.default(NO_FUND_TERMS),
  /** Set only for client-directed (separate account) commitments the caller is entitled to see. */
  clientName: z.string().nullable(),
  /** Null only for want of an exchange rate, for a commitment in another currency. */
  amount: decimalString.nullable(),
  called: decimalString.nullable(),
  distributed: decimalString.nullable(),
  recallable: decimalString.nullable(),
  unfunded: decimalString.nullable(),
  /** How the calls and distributions are known, and what a statement says of them (docs/08 section 18). */
  payments: paymentsBasis.default('dated'),
  stated: statedPayments.nullable().default(null),
  commitmentDate: isoDate,
  /**
   * False when nobody gave the commitment date: commitmentDate is then the earliest date on record
   * for it, which is no date to show (docs/08 rule 18.8).
   */
  commitmentDateKnown: z.boolean().default(true),
  /**
   * The position that carries the commitment's mark (docs/03 section 2, decision 0027) with its
   * number, and our value in the fund as that position shows it: its latest Locked mark on or
   * before the as-of date with the cash that moved since (docs/08 rule 13.2). A client's separate
   * account has no position: its value is the one its latest statement gives, brought to the date
   * the same way, and it counts in no figure of the vehicle. Without a mark `markReason` says why,
   * and the value is null, never 0. All default to null on parse so answers recorded before the
   * fields existed still read.
   */
  positionId: uuid.nullable().default(null),
  investmentNumber: z.string().nullable().default(null),
  nav: decimalString.nullable().default(null),
  navDate: isoDate.nullable().default(null),
  /** What states the value, for a client's own commitment; null for a Locked mark of a position. */
  navSource: z.enum(STATEMENT_SOURCES).nullable().default(null),
  reported: reportedValue.nullable().default(null),
  markReason: commitmentMarkReason.nullable().default(null),
  /**
   * What the commitment has returned on the same date (docs/08 rule 13.2): what came back over
   * what was called, that and the value over what was called, and the IRR over the dated cash
   * flows with the value as the last, or the flag that says why there is none. Our own account in
   * the fund, so after the manager's fees and carry. They default to null on parse as above.
   */
  dpi: decimalString.nullable().default(null),
  tvpi: decimalString.nullable().default(null),
  irr: decimalString.nullable().default(null),
  irrFlag: irrFlag.default(null),
  /** Of a commitment that is kept in another currency than the one of these figures. */
  converted: converted.optional(),
});
export type FundCommitmentRow = z.infer<typeof fundCommitmentRow>;

export const commitmentList = z.object({
  asOf: isoDate,
  items: z.array(fundCommitmentRow),
  totals: z.object({
    amount: decimalString.nullable(),
    called: decimalString.nullable(),
    distributed: decimalString.nullable(),
    unfunded: decimalString.nullable(),
  }),
  calcVersion: z.string(),
});
export type CommitmentList = z.infer<typeof commitmentList>;

export const lpCommitmentRow = z.object({
  clientId: uuid,
  clientName: z.string(),
  amount: decimalString,
  closingNumber: z.number().int(),
  ownershipPct: decimalString.nullable(),
  commitmentDate: isoDate,
});

export const vehicleDetail = vehicleSummary.extend({
  asOf: isoDate,
  currency: z.string(),
  closingCount: z.number().int(),
  finalCloseDate: isoDate.nullable(),
  /** The last day it can make new investments, and the day it ends without extensions. */
  investmentPeriodEnd: isoDate.nullable().default(null),
  termEnd: isoDate.nullable().default(null),
  metrics: pooledMetrics,
  positions: z.array(investmentSummary),
  fundCommitments: z.array(fundCommitmentRow),
  /** Null when the caller is not entitled to client data (never an empty list in that case). */
  lpCommitments: z.array(lpCommitmentRow).nullable(),
  /** The analytics NAV series rule over this vehicle's positions (docs/08 section 2). */
  navSeries: z.array(seriesPoint),
  calcVersion: z.string(),
});
export type VehicleDetail = z.infer<typeof vehicleDetail>;

export const clientVehicleShare = z.object({
  vehicleId: uuid,
  vehicleName: z.string(),
  vehicleType: z.string(),
  /** Null only for want of an exchange rate, for a vehicle in another currency. */
  commitment: decimalString.nullable(),
  closingNumber: z.number().int(),
  ownershipPct: decimalString.nullable(),
  commitmentDate: isoDate,
  /** The client's share of the vehicle's pooled figures: position times ownership (docs/03 section 4). */
  invested: decimalString.nullable(),
  distributions: decimalString.nullable(),
  nav: decimalString.nullable(),
  grossMoic: decimalString.nullable(),
  /** How many positions of the vehicle those are pooled over. */
  positions: z.number().int().default(0),
  /**
   * What those positions leave open (docs/08 section 18), its sums at the client's ownership; null
   * when nothing is open, and with no ownership on record, which leaves every share open.
   */
  coverage: poolCoverage.nullable().default(null),
  /** Of a commitment to a vehicle that is kept in another currency than the one of these figures. */
  converted: converted.optional(),
});

export const clientSummary = z.object({
  id: uuid,
  name: z.string(),
  /**
   * A client, a prospect or a former client (decision 0041 D40); null where nobody said, which is a
   * client. Defaults to null on parse so answers recorded before the field existed still read.
   */
  status: z.string().nullable().default(null),
  reportingBases: z.array(z.string()),
  reportingCadence: z.string(),
  vehicles: z.array(clientVehicleShare),
  /**
   * What the client itself committed to funds through a separate account. No position of ours and
   * no pool holds it, so it counts in none of the totals (docs/08 rule 18.9). Defaults to none on
   * parse so answers recorded before the field existed still read.
   */
  ownCommitments: z.array(fundCommitmentRow).default([]),
  totals: z.object({
    commitment: decimalString.nullable(),
    invested: decimalString.nullable(),
    distributions: decimalString.nullable(),
    nav: decimalString.nullable(),
    grossMoic: decimalString.nullable(),
  }),
});
export type ClientSummary = z.infer<typeof clientSummary>;

export const clientList = z.object({
  asOf: isoDate,
  items: z.array(clientSummary),
  calcVersion: z.string(),
});
export type ClientList = z.infer<typeof clientList>;

/** `q` finds a client by any name it goes by. */
export const clientListQuery = asOfQuery.extend({ q: filterText.optional() });

/* ---- Sponsors (M6 relationship intelligence, firm-side data only in the prototype) ---- */

/**
 * A company a sponsor's fund holds, with what the whole fund has in it at the latest date given.
 * None of it is ours: our part of it is not worked out here.
 */
export const fundCompany = z.object({
  id: uuid,
  companyName: z.string(),
  sector: z.string().nullable(),
  /** The date of the figures; null while no figure of it is on record. */
  asOf: isoDate.nullable(),
  currency: z.string().nullable(),
  cost: decimalString.nullable(),
  value: decimalString.nullable(),
  /** Value over cost, without what it has paid back; null with either missing, or with no cost. */
  multiple: decimalString.nullable(),
  /** The fund's share of the company. */
  ownership: decimalString.nullable(),
});
export type FundCompany = z.infer<typeof fundCompany>;

/** What a sponsor's fund holds, as its reports state it. */
export const fundHoldings = z.object({
  /** The latest date with figures, on or before the date of the page; null with none. */
  asOf: isoDate.nullable(),
  /** The latest date with figures after the date of the page, which are not shown; null with none. */
  laterAsOf: isoDate.nullable(),
  /** The largest value first; a company without a figure last. */
  companies: z.array(fundCompany),
  /** The companies with a cost and a value at `asOf`, added up; null when none has both. */
  total: z
    .object({
      companies: z.number().int(),
      cost: decimalString,
      value: decimalString,
      multiple: decimalString.nullable(),
    })
    .nullable(),
});
export type FundHoldings = z.infer<typeof fundHoldings>;
/** What an answer recorded before the field existed says of a fund. */
export const NO_FUND_HOLDINGS: FundHoldings = {
  asOf: null,
  laterAsOf: null,
  companies: [],
  total: null,
};

export const sponsorFundRow = z.object({
  id: uuid,
  name: z.string(),
  vintage: z.number().int().nullable(),
  strategy: z.string().nullable(),
  sizeTarget: decimalString.nullable(),
  sizeFinal: decimalString.nullable(),
  currency: z.string(),
  terms: fundTerms.default(NO_FUND_TERMS),
  aliases: z.array(z.string()),
  holdings: z.number().int(),
  ourPositions: z.number().int(),
  /** Our commitment to this fund across visible commitments; null when none. */
  ourCommitment: decimalString.nullable(),
  held: fundHoldings.default(NO_FUND_HOLDINGS),
});

export const sponsorDetail = sponsorSummary.extend({
  /** The date the positions, commitment flows and pooled metrics are calculated as of. */
  asOf: isoDate,
  description: z.string().nullable(),
  funds: z.array(sponsorFundRow),
  positions: z.array(investmentSummary),
  commitments: z.array(fundCommitmentRow),
  metrics: pooledMetrics,
  totalCommitted: decimalString.nullable(),
  calcVersion: z.string(),
});
export type SponsorDetail = z.infer<typeof sponsorDetail>;
export type SponsorSummary = z.infer<typeof sponsorSummary>;
export type VehicleSummary = z.infer<typeof vehicleSummary>;

/* ---- Contacts and interactions (M6) ---- */

/**
 * The roles that read a sponsor's contacts and interactions. Contact names and addresses, mail
 * metadata and summaries are personal data, so they are role-gated (docs/05 section 2): a viewer,
 * investor relations and a platform admin read none of it (SEC-5.4).
 */
export const RELATIONSHIP_READ_ROLES = ['deal_team', 'approver', 'operations', 'auditor'] as const;

/** A person at a sponsor, with the counters of the interactions on record (docs/04 M6). */
export const sponsorContact = z.object({
  id: uuid,
  fullName: z.string(),
  title: z.string().nullable(),
  email: z.string(),
  /** Interactions on record that name this contact; a removed interaction never counts. */
  interactions: z.number().int().nonnegative(),
  /** When the latest of them happened; null when there is none. */
  lastInteractionAt: z.string().nullable(),
  /** The day of the latest, counted as each says its own (`occurredOn`). */
  lastInteractionOn: isoDate.nullable(),
});
export type SponsorContact = z.infer<typeof sponsorContact>;

export const sponsorContactList = z.object({ items: z.array(sponsorContact) });
export type SponsorContactList = z.infer<typeof sponsorContactList>;

export const interactionType = z.enum(['email', 'meeting', 'call', 'event', 'note']);

/** The states of the next step of a note (docs/18 section 27). */
export const NEXT_STEP_STATES = ['open', 'done', 'cancelled'] as const;
export const nextStepState = z.enum(NEXT_STEP_STATES);
export type NextStepState = z.infer<typeof nextStepState>;

/** What somebody has to do after a call, a meeting or a note: the task it became. */
export const nextStep = z.object({
  id: uuid,
  title: z.string(),
  dueDate: isoDate,
  /** Counted from the day of the answer; below zero once the day has gone by. */
  daysToDue: z.number().int(),
  /** Whose step it is. */
  owner: z.object({ id: uuid, name: z.string() }),
  state: nextStepState,
  /** The reader may finish, drop or take it up again: it is theirs, or they wrote the note. */
  isYours: z.boolean(),
});
export type NextStep = z.infer<typeof nextStep>;

/** What a note is about, where that is more than its sponsor: one deal or one position. */
export const noteSubject = z.object({
  kind: z.enum(['deal', 'position']),
  id: uuid,
  name: z.string(),
});
export type NoteSubject = z.infer<typeof noteSubject>;

/**
 * One interaction: captured from a mailbox (when, who was on it and the summary a model drafted
 * from the redacted message), or written down by a person who was there (decision 0041, D24). A
 * captured one has no subject and no body: neither is stored (rule 4, SEC-6.4).
 */
export const sponsorInteraction = z.object({
  id: uuid,
  type: interactionType,
  occurredAt: z.string(),
  /** Its day: the one somebody gave for a note, or the day the portal was on for a captured one. */
  occurredOn: isoDate,
  /** A draft a model wrote and nobody approved; null when the record holds none. */
  aiSummary: z.string().nullable(),
  /** What a person wrote about it. Null for a captured one, which never holds a message's text. */
  note: z.string().nullable(),
  about: noteSubject.nullable(),
  /** The reader wrote it, or it came from their mailbox: only they take it back, and correct a note. */
  isYours: z.boolean(),
  /** When what it says was last put right; null when it stands as it was written. */
  correctedAt: z.string().nullable(),
  nextStep: nextStep.nullable(),
  /** The sponsor's contacts who were on it, by name. */
  contacts: z.array(z.object({ id: uuid, fullName: z.string() })),
  /** Our people who were on it, by display name: only those who opted in to capture (SEC-13.1). */
  colleagues: z.array(z.string()),
  /** The person whose mailbox it was captured from, or who wrote it down. */
  capturedBy: z.string(),
});
export type SponsorInteraction = z.infer<typeof sponsorInteraction>;

/** The interactions of a sponsor, a deal or a position, newest first. */
export const sponsorInteractionPage = z.object({
  /** The day of the answer. */
  asOf: isoDate,
  items: z.array(sponsorInteraction),
  nextCursor: z.string().nullable(),
  /** Who a next step can be given to: the people on record inside the walls of what it is about. */
  people: z.array(z.object({ id: uuid, name: z.string() })),
});
export type SponsorInteractionPage = z.infer<typeof sponsorInteractionPage>;

/* ---- Valuations (M10) ---- */

export const valuationState = z.enum([
  'Draft',
  'OpsPrepared',
  'DealTeamApproved',
  'Locked',
  'Reopened',
]);
export type ValuationState = z.infer<typeof valuationState>;

export const valuationListQuery = pageQuery.extend({
  /**
   * A quarter end selects every version that reports for that quarter (quarterEnd), including a
   * sponsor reporting a few days either side of it; any other date matches that period end exactly.
   */
  periodEnd: isoDate.optional(),
  state: valuationState.optional(),
  investmentId: uuid.optional(),
  vehicleId: uuid.optional(),
  asOf: isoDate.optional(),
});

export const valuationRow = z.object({
  id: uuid,
  investmentId: uuid,
  investmentNumber: z.string(),
  companyName: z.string(),
  vehicleName: z.string(),
  dealType: z.string(),
  periodEnd: isoDate,
  /**
   * The calendar quarter end this version reports for: the period end folded to the nearest
   * quarter end when within priorYearPeriodEndToleranceDays (a sponsor that closes its books a few
   * days early), otherwise the period end itself. The same rule as the NAV series.
   */
  quarterEnd: isoDate,
  version: z.number().int(),
  state: valuationState,
  method: z.string(),
  /** The currency the position is kept in, which its amounts are in; left out where it is the book's. */
  currency: z.string().optional(),
  fairValue: decimalString,
  /** Latest Locked fair value for the previous quarter end, when one exists. */
  priorFairValue: decimalString.nullable(),
  changePct: decimalString.nullable(),
  lockHash: z.string().nullable(),
  preparedBy: z.string().nullable(),
  dealTeamApprovedBy: z.string().nullable(),
  approvedBy: z.string().nullable(),
  approvedAt: z.string().nullable(),
  reopenReason: z.string().nullable(),
  rowVersion: z.number().int(),
});
export type ValuationRow = z.infer<typeof valuationRow>;

export const valuationPage = z.object({
  items: z.array(valuationRow),
  nextCursor: z.string().nullable(),
  asOf: isoDate,
  /** Distinct quarter ends (quarterEnd) of the versions visible to the caller, latest first. */
  periods: z.array(isoDate),
});
export type ValuationPage = z.infer<typeof valuationPage>;

/* ---- Capital activity (M16) ---- */

export const capitalNoticeState = z.enum([
  'Received',
  'Extracted',
  'Reviewed',
  'TicketDrafted',
  'TicketApproved',
  'Funded',
  'Reconciled',
]);
export type CapitalNoticeState = z.infer<typeof capitalNoticeState>;

export const capitalNoticeListQuery = pageQuery.extend({
  /** Words of the company, the fund, the vehicle or the investment number it names (words.ts). */
  q: filterText.optional(),
  state: capitalNoticeState.optional(),
  vehicleId: uuid.optional(),
  /**
   * The notices of a position: those keyed by it and, for a fund commitment's position, those
   * keyed by the commitment linked to it and by no position of their own (decision 0027).
   */
  investmentId: uuid.optional(),
  noticeType: filterText.optional(),
  dueFrom: isoDate.optional(),
  dueTo: isoDate.optional(),
  asOf: isoDate.optional(),
});

export const capitalNoticeRow = z.object({
  id: uuid,
  noticeType: z.string(),
  state: capitalNoticeState,
  vehicleId: uuid,
  vehicleName: z.string(),
  investmentId: uuid.nullable(),
  investmentNumber: z.string().nullable(),
  companyName: z.string().nullable(),
  commitmentId: uuid.nullable(),
  sponsorFundName: z.string().nullable(),
  issueDate: isoDate,
  dueDate: isoDate,
  amount: decimalString,
  currency: z.string(),
  split: z.record(z.string(), decimalString),
  scenarioTag: z.string().nullable(),
  /**
   * Approved cash flows created from this notice up to the as-of date, in the notice's own
   * direction (unsigned like amount); null when none yet.
   */
  settledAmount: decimalString.nullable(),
  /** Days from the as-of date to the due date; negative when overdue. */
  daysToDue: z.number().int(),
  rowVersion: z.number().int(),
});
export type CapitalNoticeRow = z.infer<typeof capitalNoticeRow>;

export const capitalNoticePage = z.object({
  items: z.array(capitalNoticeRow),
  nextCursor: z.string().nullable(),
  asOf: isoDate,
  /** The notices that are still to be paid or finished: every one that is not Reconciled. */
  attention: z.array(capitalNoticeRow),
  /**
   * Those of both lists that a payment on record could answer and that a person settles, because
   * the rule did not (docs/18 section 3). Their own pages offer it.
   */
  toConfirm: z.array(uuid),
  /** Those of the rest with cash flows on record in their time that are not their whole amount. */
  otherAmounts: z.array(uuid),
  alertDaysBeforeDue: z.number().int(),
});
export type CapitalNoticePage = z.infer<typeof capitalNoticePage>;

/* ---- Wire instruction register and trade tickets as the notice carries them (M16, SEC-12) ---- */

/** A person named on a record: the app user's id and display name. */
export const person = z.object({ id: uuid, name: z.string() });
export type Person = z.infer<typeof person>;

export const wireInstructionState = z.enum(['Proposed', 'Verified', 'Rejected', 'Superseded']);
export type WireInstructionState = z.infer<typeof wireInstructionState>;

/** Where the callback number came from: never the notice or the email that asked for the change. */
export const callbackNumberSource = z.enum([
  'prior_instruction',
  'sponsor_website',
  'known_contact',
  'fund_administrator',
]);
export type CallbackNumberSource = z.infer<typeof callbackNumberSource>;

export const callbackResult = z.enum(['confirmed', 'not_confirmed']);
export type CallbackResult = z.infer<typeof callbackResult>;

export const wireCounterparty = z.object({
  kind: z.enum(['sponsor_fund', 'investment']),
  id: uuid,
  name: z.string(),
});
export type WireCounterparty = z.infer<typeof wireCounterparty>;

/** The logged callback (SEC-12.2): by whom, when, from which number source, with what result. */
export const wireCallback = z.object({
  by: person,
  at: z.string(),
  numberSource: callbackNumberSource,
  result: callbackResult,
});
export type WireCallback = z.infer<typeof wireCallback>;

/** One version of a counterparty's wire instruction, masked: what every role sees (SEC-12.2). */
export const wireInstructionRow = z.object({
  id: uuid,
  counterparty: wireCounterparty,
  version: z.number().int().min(1),
  state: wireInstructionState,
  /** "<bank name> ****<last four digits>": what every role sees. */
  bankDetailsMasked: z.string(),
  proposedBy: person,
  proposedAt: z.string(),
  sourceNote: z.string().nullable(),
  callback: wireCallback.nullable(),
  verifiedAt: z.string().nullable(),
  rejectionReason: z.string().nullable(),
  active: z.boolean(),
  rowVersion: z.number().int(),
});
export type WireInstructionRow = z.infer<typeof wireInstructionRow>;

export const tradeTicketState = z.enum(['Drafted', 'Approved', 'Funded', 'Withdrawn']);
export type TradeTicketState = z.infer<typeof tradeTicketState>;

/**
 * Why a ticket cannot be released (SEC-12.3), each one shown on the ticket. verifier_within_hold:
 * the active instruction was proposed inside the hold window and the caller proposed it or made
 * the callback that verified it, so a third person releases the ticket.
 */
export const releaseBlocker = z.enum([
  'unverified_instruction',
  'changed_within_hold',
  'same_person',
  'no_instruction',
  'verifier_within_hold',
]);
export type ReleaseBlocker = z.infer<typeof releaseBlocker>;

export const tradeTicketRow = z.object({
  id: uuid,
  capitalNoticeId: uuid,
  amount: decimalString,
  currency: z.string(),
  fundingDate: isoDate,
  preparedBy: person,
  preparedAt: z.string(),
  approvedBy: person.nullable(),
  approvedAt: z.string().nullable(),
  /**
   * The instruction version the ticket was approved against; null until approved, and null for a
   * reader outside the register's roles (operations, approver, auditor, platform_admin).
   */
  wireInstruction: z
    .object({
      id: uuid,
      version: z.number().int().min(1),
      state: wireInstructionState,
      bankDetailsMasked: z.string(),
    })
    .nullable(),
  state: tradeTicketState,
  release: z.object({ allowed: z.boolean(), blockers: z.array(releaseBlocker) }),
  rowVersion: z.number().int(),
});
export type TradeTicketRow = z.infer<typeof tradeTicketRow>;

/** The SEC-12.4 alerts a notice carries. */
export const capitalNoticeAlert = z.enum([
  'wire_changed',
  'urgency_language',
  'due_within_two_business_days',
  'unverified_instruction',
]);
export type CapitalNoticeAlert = z.infer<typeof capitalNoticeAlert>;

/** One cash flow as a notice shows it: the way the money went is the sign of the amount. */
const noticeCashFlow = z.object({ id: uuid, flowType: z.string(), amount: decimalString });

/**
 * A payment on record that could answer a notice: approved cash flows of its own investment or
 * commitment, of one day, that name no notice and add up to its whole amount (docs/18 section 3).
 */
export const noticePayment = z.object({
  date: isoDate,
  /** Days from the due date to the payment; negative before it. */
  daysFromDue: z.number().int(),
  cashFlows: z.array(noticeCashFlow).min(1),
});
export type NoticePayment = z.infer<typeof noticePayment>;

/** One a person may choose, with what they should know of it. */
export const offeredPayment = noticePayment.extend({
  /** The first day the same amount went back the other way, soon after it; null when none did. */
  cameBackOn: isoDate.nullable(),
});
export type OfferedPayment = z.infer<typeof offeredPayment>;

/**
 * Cash flows on record that went the way of a notice in its time, of one day, and are not its whole
 * amount: a payment short by the bank's fee, or a part of it. They settle nothing as they stand.
 */
export const otherAmount = noticePayment.extend({
  /** What they come to less the amount of the notice, both without a sign: below zero when short. */
  difference: decimalString,
});
export type OtherAmount = z.infer<typeof otherAmount>;

/**
 * One notice with its cash flows, the hold, plain notes, its trade ticket, the counterparty's
 * active instruction (masked) and the SEC-12.4 alerts. Never carries bank details in clear.
 */
export const capitalNoticeDetail = capitalNoticeRow.extend({
  /** The client whose own commitment to a fund this is; null for a vehicle's. */
  clientName: z.string().nullable(),
  /**
   * The position whose page lists its cash flows: its investment, or the one that stands for its
   * commitment. Null for a commitment that has none, as a client's own.
   */
  positionId: uuid.nullable(),
  /** The cash flows that name this notice: its payment, or what it became when it was funded. */
  cashFlows: z.array(noticeCashFlow.extend({ date: isoDate, status: z.string() })),
  /**
   * The payments on record a person may say this one was, the nearest to its due date first; empty
   * once the notice is paid or its ticket is approved. Nothing here has settled it: two of them are
   * as near as each other, one is dated out of time or came back, or a person opened the notice
   * again.
   */
  payments: z.array(offeredPayment),
  /** What is on record beside them in another amount, the nearest to its own first; empty as they are. */
  otherAmounts: z.array(otherAmount),
  /** Set when the sponsor's wire instructions changed inside the hold window (SEC-12.3). */
  wireChangeHold: z.object({ until: isoDate, holdDays: z.number().int() }).nullable(),
  notes: z.array(z.string()),
  /** The notice's trade ticket with its release check (SEC-12.3); null until one is drafted. */
  ticket: tradeTicketRow.nullable(),
  /**
   * The counterparty's active Verified instruction, masked (SEC-12.2); null when none, and null
   * for a reader outside the register's roles (operations, approver, auditor, platform_admin):
   * the unverified_instruction alert says whether one is on file.
   */
  activeWireInstruction: wireInstructionRow.nullable(),
  /** The alerts in the contract's order; empty when nothing needs attention. */
  alerts: z.array(capitalNoticeAlert),
});
export type CapitalNoticeDetail = z.infer<typeof capitalNoticeDetail>;

/* ---- Investment performance series (M9 Performance tab) ---- */

/**
 * Where a quarter's figures came from (the lineage columns of mon.quarterly_performance, SEC-9.4,
 * docs/11 I1 click-to-source): the document, the extraction run that read it when one did, the
 * page the leading figure sits on and the locator inside it. Null for a quarter with no source
 * document, such as the synthetic seed or an accounting import.
 */
export const quarterSource = z.object({
  documentId: uuid,
  runId: uuid.nullable(),
  page: z.number().int().nullable(),
  locator: z.string().nullable(),
});
export type QuarterSource = z.infer<typeof quarterSource>;

export const quarterRow = z.object({
  periodEnd: isoDate,
  /** The currency the company reports it in; left out where it is the book's. */
  currency: z.string().optional(),
  isEntrySnapshot: z.boolean(),
  status: z.string(),
  revenueLtm: decimalString.nullable(),
  ebitdaLtm: decimalString.nullable(),
  ev: decimalString.nullable(),
  netDebt: decimalString.nullable(),
  cash: decimalString.nullable(),
  totalEquity: decimalString.nullable(),
  evToEbitda: decimalString.nullable(),
  netDebtToEbitda: decimalString.nullable(),
  ebitdaMargin: decimalString.nullable(),
  revenueYoy: decimalString.nullable(),
  ebitdaYoy: decimalString.nullable(),
  highlights: z.array(z.string()),
  source: quarterSource.nullable(),
});
export type QuarterRow = z.infer<typeof quarterRow>;

export const creditQuarterRow = z.object({
  periodEnd: isoDate,
  parValue: decimalString.nullable(),
  costBasis: decimalString.nullable(),
  fairValue: decimalString.nullable(),
  accruedInterest: decimalString.nullable(),
  cashInterestLtm: decimalString.nullable(),
  pikCapitalizedLtm: decimalString.nullable(),
  principalRepaidLtm: decimalString.nullable(),
  fundedAmount: decimalString.nullable(),
  ebitdaLtm: decimalString.nullable(),
  cashInterestExpenseLtm: decimalString.nullable(),
  netDebtThroughTranche: decimalString.nullable(),
  ev: decimalString.nullable(),
  currentYield: decimalString.nullable(),
  interestCoverage: decimalString.nullable(),
  leverageThroughTranche: decimalString.nullable(),
  loanToValue: decimalString.nullable(),
  covenantStatus: z.string().nullable(),
  paymentStatus: z.string().nullable(),
});

export const creditTermsDetail = z.object({
  facilityType: z.string(),
  seniorityRank: z.number().int(),
  commitmentAmount: decimalString.nullable(),
  baseRate: z.string(),
  floor: decimalString.nullable(),
  spread: decimalString,
  cashCoupon: decimalString,
  pikCoupon: decimalString,
  oid: decimalString.nullable(),
  upfrontFee: decimalString.nullable(),
  maturityDate: isoDate,
  paymentFrequency: z.string(),
  effectiveDate: isoDate,
  amortization: z.array(z.object({ date: isoDate, amount: decimalString })),
  callProtection: z.array(z.object({ until: isoDate, premium: decimalString })),
  covenants: z.array(z.object({ name: z.string(), level: decimalString, test: z.string() })),
  allInCoupon: decimalString.nullable(),
  yieldToMaturity: decimalString.nullable(),
  pastMaturity: z.boolean(),
});

export const investmentPerformance = z.object({
  investmentId: uuid,
  asOf: isoDate,
  entry: quarterRow.nullable(),
  quarters: z.array(quarterRow),
  /** Ratios of the latest approved quarter against the entry snapshot (docs/08 section 4). */
  sinceEntry: z
    .object({
      periodEnd: isoDate,
      revenueGrowth: decimalString.nullable(),
      ebitdaGrowth: decimalString.nullable(),
      multipleDelta: decimalString.nullable(),
      evToEbitdaAtEntry: decimalString.nullable(),
      netDebtToEbitdaAtEntry: decimalString.nullable(),
    })
    .nullable(),
  credit: z.object({ terms: creditTermsDetail, quarters: z.array(creditQuarterRow) }).nullable(),
  realizationOutlook: z
    .object({
      horizonMonths: z.number().int(),
      outlook: z.string(),
      note: z.string().nullable(),
      setAt: z.string().nullable(),
    })
    .nullable(),
  calcVersion: z.string(),
});
export type InvestmentPerformance = z.infer<typeof investmentPerformance>;

/* ---- Monitoring watchlist (M9, thresholds from config/definitions.json) ---- */

export const watchFlagCode = z.enum([
  'no_locked_valuation',
  'stale_valuation',
  'late_financials',
  'value_used_up',
  'payments_missing',
  'negative_ebitda',
  'leverage_above_max',
  'ebitda_decline',
  'markdown',
  'covenant_breach',
  'covenant_waiver',
  'payment_not_current',
  'maturity_within_12_months',
  'past_maturity',
]);
export type WatchFlagCode = z.infer<typeof watchFlagCode>;

export const watchFlag = z.object({
  code: watchFlagCode,
  severity: z.enum(['watch', 'bad']),
  message: z.string(),
  value: decimalString.nullable(),
  threshold: decimalString.nullable(),
});

export const watchlistPosition = z.object({
  investmentId: uuid,
  investmentNumber: z.string(),
  companyName: z.string(),
  vehicleName: z.string(),
  dealType: z.string(),
});
export type WatchlistPosition = z.infer<typeof watchlistPosition>;

export const watchlistItem = watchlistPosition.extend({ flags: z.array(watchFlag) });
export type WatchlistItem = z.infer<typeof watchlistItem>;

export const watchlist = z.object({
  asOf: isoDate,
  thresholds: z.record(z.string(), z.union([z.number(), z.string()])),
  /** The quarters lateness was judged by: a value's (stale_valuation), a company's or loan's figures' (late_financials). */
  due: z.object({ valuation: dueQuarter, financials: dueQuarter }),
  items: z.array(watchlistItem),
  /**
   * The positions that owe the figures of their company or loan and have given none since entry:
   * no flag says so, and nothing of what the company reports was there to look at. One of them can
   * be flagged as well, for its value or its payments.
   */
  withoutFigures: z.array(watchlistPosition),
  /** Every position held on the day, once. `unknown`: no flag, and one of withoutFigures, so not clear. */
  counts: z.object({
    watch: z.number().int(),
    bad: z.number().int(),
    clear: z.number().int(),
    unknown: z.number().int(),
  }),
  calcVersion: z.string(),
});
export type Watchlist = z.infer<typeof watchlist>;

/* ---- Audit, taxonomy, walls (SEC-11, SEC-5.3) ---- */

/** What the trail is asked for, whichever part of it is read. */
export const auditFilters = z.object({
  entity: filterText.optional(),
  entityId: uuid.optional(),
  action: filterText.optional(),
  /** Who did it. */
  actorId: actorId.optional(),
  /** Words of what the record is called, as the person who asks may read it. */
  q: filterText.optional(),
  /** The first and the last day, in UTC, both among them. */
  from: isoDate.optional(),
  to: isoDate.optional(),
  /** changes: without what was only opened, which the trail keeps as well (SEC-11.1). */
  show: z.enum(['changes']).optional(),
});
export type AuditFilters = z.infer<typeof auditFilters>;

export const auditQuery = pageQuery
  .extend({
    ...auditFilters.shape,
    /** The key of an event, for the ones after it; `cursor` gives the ones before. */
    newer: pageQuery.shape.cursor,
  })
  .refine(({ cursor, newer }) => cursor === undefined || newer === undefined, {
    message: 'Ask for the events before one or after one, not both',
    path: ['newer'],
  });

/** A fact that was written over, or written for the first time (before: null). */
export const auditChange = z.object({
  field: z.string(),
  /** The date the figure is for, where one record holds figures for several: the plan of a base case. */
  on: isoDate.optional(),
  before: z.string().nullable(),
  after: z.string().nullable(),
});
export type AuditChange = z.infer<typeof auditChange>;

/** Two records that were joined, or may be one (doubles.ts), by their ids: the one that stays first. */
export const recordPair = z.object({
  kind: z.enum(['sponsor', 'fund', 'company', 'client', 'contact']),
  stays: uuid,
  leaves: uuid,
});
export type RecordPair = z.infer<typeof recordPair>;

export const auditEventRow = z.object({
  id: z.string(),
  at: z.string(),
  actorName: z.string().nullable(),
  actorType: z.string(),
  action: z.string(),
  entity: z.string(),
  entityId: z.string().nullable(),
  /**
   * What the record is called, and its day where records share a name. Read as the person who
   * asks: null for a record past a wall (SEC-5.3), for one that is gone, and for no one record.
   * `takenOut`: an approved correction took it out of the book, so it has no page any more.
   */
  record: z
    .object({
      name: z.string(),
      date: isoDate.nullable(),
      /** The currency its amounts are kept in; left out where they are US dollars. */
      currency: z.string().optional(),
      takenOut: z.literal(true).optional(),
    })
    .nullable(),
  /**
   * Old value and new, where the event keeps them; none without the record. Another record is given
   * by its name to whoever may read it, and by its id to anybody else.
   */
  changes: z.array(auditChange),
  /** The two records an event about a join is of (doubles.ts), for the page where it can be undone. */
  pair: recordPair.optional(),
  /** Of a list that was taken away (SEC-5.5): which, how many rows, and the hash of an evidence file. */
  taken: z
    .object({ list: z.string(), rows: z.number().int(), sha256: z.string().nullable() })
    .nullable(),
  reason: z.string().nullable(),
  requestId: z.string().nullable(),
});
export type AuditEventRow = z.infer<typeof auditEventRow>;

export const auditPage = z.object({
  items: z.array(auditEventRow),
  /** The key the older events begin after, and the one the newer ones do; null where there are none. */
  nextCursor: z.string().nullable(),
  previousCursor: z.string().nullable(),
});
export type AuditPage = z.infer<typeof auditPage>;

export const taxonomy = z.object({
  domains: z.array(
    z.object({
      domain: z.string(),
      terms: z.array(
        z.object({
          code: z.string(),
          label: z.string(),
          /** What the term means in plain words, where its list has them. */
          plainWords: z.string().optional(),
          parentCode: z.string().nullable(),
          active: z.boolean(),
          sortOrder: z.number().int(),
        }),
      ),
    }),
  ),
});
export type Taxonomy = z.infer<typeof taxonomy>;

export const wallList = z.object({
  walls: z.array(
    z.object({
      id: uuid,
      name: z.string(),
      description: z.string().nullable(),
      members: z.array(z.object({ userId: uuid, displayName: z.string() })),
      records: z.array(
        z.object({ entity: z.string(), entityId: uuid, label: z.string().nullable() }),
      ),
    }),
  ),
});
export type WallList = z.infer<typeof wallList>;

/* ---- Deal stages (docs/18 section 4) ---- */

/** The stages of a deal in pipeline order: Sourced to Closing while live, then Closed or Passed. */
export const dealStage = z.enum([
  'Sourced',
  'Screening',
  'Prescreen',
  'Diligence',
  'IC',
  'Approved',
  'Closing',
  'Closed',
  'Passed',
]);
export type DealStage = z.infer<typeof dealStage>;

/* ---- Weekly report (M12) ---- */

/** A position the weekly report names, by its number (decision 0031 D29). */
export const weeklyPosition = z.object({
  ref: z.string(),
  companyName: z.string(),
  vehicleName: z.string(),
  /**
   * Held on the as-of date: one of the positions the figures stand on. False for a position a
   * capital notice names and the as-of date does not hold.
   */
  held: z.boolean(),
});
export type WeeklyPosition = z.infer<typeof weeklyPosition>;

/** The weekly report as an issue of content version 1 kept it: no pipeline and no schedule. */
const weeklyReportV1 = z.object({
  asOf: isoDate,
  /** Latest quarter end on or before the as-of date. */
  periodEnd: isoDate,
  preparedFor: z.string(),
  /** Every position the report names, by number: an issue lists them as its lines. */
  positions: z.array(weeklyPosition),
  /** Without `coverage`: an issue is read as it was kept, and a footnote says what is left open. */
  summary: pooledMetrics.omit({ coverage: true }).extend({ activeInvestments: z.number().int() }),
  byVehicle: z.array(
    z.object({
      vehicleId: uuid,
      vehicleName: z.string(),
      vehicleType: z.string(),
      count: z.number().int(),
      invested: decimalString.nullable(),
      distributions: decimalString.nullable(),
      nav: decimalString.nullable(),
      grossMoic: decimalString.nullable(),
    }),
  ),
  /** Largest Locked fair value changes against the prior quarter, up and down. */
  movers: z.array(
    z.object({
      investmentId: uuid,
      investmentNumber: z.string(),
      companyName: z.string(),
      periodEnd: isoDate,
      priorFairValue: decimalString.nullable(),
      fairValue: decimalString,
      changePct: decimalString.nullable(),
    }),
  ),
  staleValuations: z.array(
    z.object({
      investmentId: uuid,
      investmentNumber: z.string(),
      companyName: z.string(),
      latestLockedPeriodEnd: isoDate.nullable(),
      footnote: z.string(),
    }),
  ),
  capitalActivity: z.array(capitalNoticeRow),
  /** Deterministic commentary assembled from the figures above; never a model call in the prototype. */
  commentary: z.object({
    paragraphs: z.array(z.string()),
    source: z.enum(['template', 'mock_assistant']),
    aiDraft: z.boolean(),
  }),
  footnotes: z.array(z.string()),
  calcVersion: z.string(),
});

/** A live stage of the pipeline section: its deals, their recorded targets and how many have none. */
export const weeklyPipelineStage = z.object({
  stage: dealStage,
  count: z.number().int().min(0),
  /** The recorded target commitments added up, one total per currency, by currency. */
  totals: z.array(z.object({ currency: z.string(), total: decimalString })),
  /** The deals of the stage with no target commitment recorded: in no total. */
  unrecorded: z.number().int().min(0),
});

/** A live deal on the as-of date, on one line. */
export const weeklyPipelineLine = z.object({
  opportunityId: uuid,
  name: z.string(),
  companyName: z.string(),
  /** The sponsor's name as the reader read it; "Not visible" for one they may not read. */
  sponsorName: z.string(),
  /** The sponsor the line names; null for one the reader may not read, whose name says so. */
  sponsorId: uuid.nullable(),
  /** The deal type's label, never its code. */
  dealTypeLabel: z.string(),
  /** The stage it was in on the as-of date, read from its stage history. */
  stage: dealStage,
  /** Null when no target commitment is recorded: the missing placeholder, never a zero. */
  targetCommitment: decimalString.nullable(),
  currency: z.string(),
  stageEnteredOn: isoDate,
  /** Days from the day it entered its stage to the as-of date. */
  daysInStage: z.number().int().min(0),
  /** The days config pipeline.stageAgingDays gives its stage, and whether it has sat there longer. */
  agingDays: z.number().int().min(0),
  aging: z.boolean(),
});

/** A deal that closed or was passed in the days of the section's window. */
export const weeklyPipelineMove = z.object({
  opportunityId: uuid,
  name: z.string(),
  companyName: z.string(),
  sponsorName: z.string(),
  sponsorId: uuid.nullable(),
  fromStage: dealStage.nullable(),
  /** The stage it settled in: Closed or Passed. */
  toStage: dealStage,
  movedOn: isoDate,
  /** The pass reason's label; null for a close, and for a pass the deal has moved on from since. */
  passReason: z.string().nullable(),
});

/**
 * The roles that read the pipeline: those of its read routes (GET /opportunities and GET
 * /opportunities/{id}; a contract test holds them equal). The weekly report's pipeline section
 * is theirs and the system actor's, so a platform admin reads none of it (SEC-5.4): their live
 * report leaves it out and row-level security keeps from them every issue that holds it
 * (pb.content_opportunities_visible, packages/db).
 */
export const PIPELINE_READ_ROLES = [
  'viewer',
  'deal_team',
  'operations',
  'approver',
  'investor_relations',
  'auditor',
] as const;

/** True when one of the roles reads the pipeline (PIPELINE_READ_ROLES). */
export const readsPipeline = (roles: readonly string[]): boolean =>
  roles.some((r) => (PIPELINE_READ_ROLES as readonly string[]).includes(r));

/** The pipeline as the reader reads it on the as-of date (decision 0031, As built: S38). */
export const weeklyPipeline = z.object({
  /** config reporting.pipelineActivityDays: the moves are those of the days ending on the as-of date. */
  activityDays: z.number().int().min(0),
  /** Every live stage, Sourced to Closing, in pipeline order. */
  stages: z.array(weeklyPipelineStage),
  /** Every live deal, by stage in pipeline order, then by name. */
  opportunities: z.array(weeklyPipelineLine),
  /** The deals closed or passed in the window, by day, then by name. */
  moves: z.array(weeklyPipelineMove),
});
export type WeeklyPipeline = z.infer<typeof weeklyPipeline>;

/** A position held on the as-of date, with its own results as the portfolio grid gives them. */
export const weeklyScheduleLine = z.object({
  investmentId: uuid,
  investmentNumber: z.string(),
  companyName: z.string(),
  invested: decimalString.nullable(),
  distributions: decimalString.nullable(),
  nav: decimalString.nullable(),
  grossMoic: decimalString.nullable(),
  grossIrr: decimalString.nullable(),
  /** Why the gross IRR is not shown as a figure; the report's footnote names the word shown. */
  irrFlag,
  /** Of a position that is kept in another currency than the report's, which is the book's. */
  converted: converted.optional(),
});

/** The positions one vehicle holds on the as-of date, by number. */
export const weeklyScheduleVehicle = z.object({
  vehicleId: uuid,
  vehicleName: z.string(),
  lines: z.array(weeklyScheduleLine),
});
export type WeeklyScheduleVehicle = z.infer<typeof weeklyScheduleVehicle>;

export const weeklyReport = weeklyReportV1.extend({
  /** Null for a reader whose role does not read the pipeline (PIPELINE_READ_ROLES). */
  pipeline: weeklyPipeline.nullable(),
  /** The schedule of investments: every vehicle of byVehicle, in its order, with its positions. */
  schedule: z.array(weeklyScheduleVehicle),
});
export type WeeklyReport = z.infer<typeof weeklyReport>;

/** The report of an issue of content version 2: issued by operations, who read the pipeline. */
export const issuedWeeklyReport = weeklyReport.extend({ pipeline: weeklyPipeline });
export type IssuedWeeklyReport = z.infer<typeof issuedWeeklyReport>;

/* ---- Kept report files (rpt.report_file, decision 0031 D10 and D29) ---- */

/**
 * One kept file: made once, at the approval of a package or at the issue of a weekly report,
 * from one template version, and never changed. The bytes come from a file route.
 */
export const reportFile = z.object({
  /** The template's code. */
  code: z.string(),
  templateVersion: z.number().int(),
  /** A workbook, a PDF, a Word document or a deck: the formats a writer exists for (REPORT_TEMPLATE_FORMATS). */
  format: z.enum(['xlsx', 'pdf', 'docx', 'pptx']),
  /** The template's title; its code when the templates file no longer holds that version. */
  title: z.string(),
  fileName: z.string(),
  mediaType: z.string(),
  /** The size of the file in bytes. */
  bytes: z.number().int().positive(),
  /** SHA-256 of the bytes, hex. */
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});
export type ReportFile = z.infer<typeof reportFile>;

/* ---- Weekly issue (M12, docs/18 section 23, decision 0031 D29) ---- */

/** What an issue's content holds beside the report, in every version. */
const weeklyIssueContentFields = {
  lines: z.array(weeklyPosition),
  /**
   * Every commitment a notice of the report is read through, or names the fund of: whoever
   * reads the issue reads each of them, so a client's separate account stays its client's.
   */
  commitments: z.array(uuid),
  /** The sentence of each note the issue's files print, as config worded it at the issue. */
  notes: z.array(z.object({ code: z.enum(['classification']), text: z.string() })),
  /** The words the files print in place of a figure, as config worded them at the issue. */
  words: z.object({ irrNotMeaningful: z.string().min(1) }),
};

/**
 * `rpt.weekly_issue.content`: the report as its issuer read it, its positions under `lines`.
 * Version 1 is read as it was kept; version 2 adds the pipeline and the schedule to the report
 * and lists every opportunity and every sponsor its pipeline names, which whoever reads the
 * issue must read (the wall on a deal and the wall on a sponsor, SEC-5.3).
 */
export const weeklyIssueContent = z.discriminatedUnion('contentVersion', [
  z.object({
    contentVersion: z.literal(1),
    ...weeklyIssueContentFields,
    report: weeklyReportV1.omit({ positions: true }),
  }),
  z.object({
    contentVersion: z.literal(2),
    ...weeklyIssueContentFields,
    opportunities: z.array(uuid),
    sponsors: z.array(uuid),
    report: issuedWeeklyReport.omit({ positions: true }),
  }),
]);
export type WeeklyIssueContent = z.infer<typeof weeklyIssueContent>;

/**
 * What an issue's count is read from: the number of each line of its content and whether the
 * as-of date holds it, which the insert guard of the table checks on every row. The list of the
 * issues reads no more of a row than this, so a row whose content no longer parses in whole
 * fails its own page alone, and the list still answers.
 */
export const weeklyIssueLines = z.object({
  lines: z.array(z.object({ ref: z.string().min(1), held: z.boolean() })),
});
export type WeeklyIssueLines = z.infer<typeof weeklyIssueLines>;

/** Issue the report as the caller reads it for a date; today when none is given. */
export const weeklyIssueBody = z.object({ asOf: isoDate.optional() }).strict();
export type WeeklyIssueBody = z.infer<typeof weeklyIssueBody>;

/**
 * An issue as its readers know it: named by its as-of date and the time it was issued, and by
 * no number. The row keeps the order of a date's issues, counted over every one of them, read or
 * not, so it is never answered: a gap in it would tell a reader that an issue they cannot read
 * exists (decision 0031, D29 as amended, the version; SEC-5.3).
 */
export const weeklyIssueSummary = z.object({
  id: uuid,
  asOf: isoDate,
  periodEnd: isoDate,
  /** SHA-256 of the content's canonical JSON, hex (SEC-9.3). */
  contentHash: z.string().regex(/^[0-9a-f]{64}$/),
  /** The positions the issue holds: its lines held on the as-of date. */
  positionsHeld: z.number().int().min(0),
  /**
   * How many positions held on the as-of date the caller can read, the issue's own among them:
   * counted when they read it, under their own row-level security, so it is never fewer than
   * positionsHeld and never counts a position they cannot read. Nothing says how many positions
   * are on record (decision 0031, D29 as amended; SEC-5.3).
   */
  positionsReadable: z.number().int().min(0),
  issuedBy: z.string(),
  /** The issue time, an ISO timestamp in UTC: with the as-of date, what names the issue. */
  issuedAt: z.string(),
  /** The files made at the issue, by template code; each is read from the file route by its format. */
  files: z.array(reportFile),
});
export type WeeklyIssueSummary = z.infer<typeof weeklyIssueSummary>;

/** The issues the caller reads (every position in each), newest first: by as-of date, then the latest issued. */
export const weeklyIssueList = z.object({ items: z.array(weeklyIssueSummary) });
export type WeeklyIssueList = z.infer<typeof weeklyIssueList>;

export const weeklyIssueDetail = weeklyIssueSummary.extend({
  /** The report as issued; an issue of content version 1 has no pipeline and no schedule. */
  report: issuedWeeklyReport.partial({ pipeline: true, schedule: true }),
});
export type WeeklyIssueDetail = z.infer<typeof weeklyIssueDetail>;

/* ---- Intake: staging, validation, approval, then production (M2, SEC-9.1) ---- */

/** docs/18 section 2. A row moves new > validated | flagged > approved > promoted; rejected is terminal. */
export const stagingState = z.enum([
  'new',
  'validated',
  'flagged',
  'approved',
  'rejected',
  'promoted',
]);
export type StagingState = z.infer<typeof stagingState>;

export const intakeFinding = z.object({
  /** A packages/validation rule id, such as TIE-01, or LAYOUT-01 for a file-level problem. */
  ruleId: z.string(),
  severity: z.enum(['error', 'warning']),
  message: z.string(),
  field: z.string().nullable(),
  expected: z.string().nullable(),
  actual: z.string().nullable(),
});
export type IntakeFinding = z.infer<typeof intakeFinding>;

export const intakeLink = z.object({
  /** docs/03 section 5: matched by number or exact name; never linked from a near miss or a guarded pair. */
  status: z.enum(['matched', 'unmatched', 'guarded', 'ambiguous']),
  investmentId: uuid.nullable(),
  investmentNumber: z.string().nullable(),
  companyName: z.string().nullable(),
  candidates: z.array(
    z.object({
      investmentNumber: z.string(),
      companyName: z.string(),
      reason: z.enum(['near miss', 'match guard']),
    }),
  ),
});
export type IntakeLink = z.infer<typeof intakeLink>;

export const intakeChange = z.object({
  field: z.enum(['revenueLtm', 'ebitdaLtm', 'ev', 'netDebt']),
  /** The file's text and the record's figure; text so the reviewer sees what the file said. */
  before: z.string().nullable(),
  after: z.string().nullable(),
});
export type IntakeChange = z.infer<typeof intakeChange>;

export const intakeRow = z.object({
  id: uuid,
  /** The file's data line, the row's own locator for lineage. */
  rowNo: z.number().int(),
  /** The layout's key columns joined with a pipe: the idempotency key within a file. */
  naturalKey: z.string(),
  targetEntity: z.literal('quarterly_performance'),
  /** The quarterly performance row the import would replace, once linked; null for a new quarter. */
  targetId: uuid.nullable(),
  investmentNumber: z.string().nullable(),
  companyName: z.string().nullable(),
  periodEnd: z.string().nullable(),
  figures: z.object({
    revenueLtm: z.string().nullable(),
    ebitdaLtm: z.string().nullable(),
    ev: z.string().nullable(),
    netDebt: z.string().nullable(),
    fairValue: z.string().nullable(),
  }),
  link: intakeLink,
  diff: z.object({
    kind: z.enum(['new', 'changed', 'unchanged']),
    changes: z.array(intakeChange),
  }),
  findings: z.array(intakeFinding),
  status: stagingState,
  /** The reviewer's reason on a rejection, or the approval note. */
  decision: z.string().nullable(),
  decidedBy: z.string().nullable(),
  promotedAt: z.string().nullable(),
});
export type IntakeRow = z.infer<typeof intakeRow>;

export const intakeCounts = z.object({
  new: z.number().int(),
  validated: z.number().int(),
  flagged: z.number().int(),
  approved: z.number().int(),
  rejected: z.number().int(),
  promoted: z.number().int(),
});
export type IntakeCounts = z.infer<typeof intakeCounts>;

/**
 * Where an intake file came from (stg.intake_file.source): the accounting export, the weekly
 * report values, a look-through reconcile run or an operations workbook drop (docs/04 M2); a file
 * of the team's own or one record from a form (the book, decision 0041).
 */
export const intakeSource = z.enum([
  'accounting',
  'weekly',
  'lookthrough',
  'ops_drop',
  'book',
  'entry',
]);
export type IntakeSource = z.infer<typeof intakeSource>;

/**
 * An intake file. Its status sums up its rows: flagged while any row is flagged, validated while
 * any row waits for approval, promoted once every row is promoted or rejected (rejected when all
 * are), and new only while the file itself was refused (fileFindings) and holds no rows.
 */
export const intakeFile = z.object({
  id: uuid,
  source: intakeSource,
  fileName: z.string(),
  /** SHA-256 of the file text, the idempotency key with the source (docs/04 M2). */
  contentHash: z.string(),
  /**
   * The ops-drop template the workbook matched (config/ops_drop_templates.json); null for every
   * other source. Optional until every producer sets it (the accounting intake and the preview
   * were written before it existed); a reader treats an absent value as null.
   */
  templateSignature: z.string().nullable(),
  receivedAt: z.string(),
  receivedBy: z.string().nullable(),
  rowCount: z.number().int(),
  status: stagingState,
  counts: intakeCounts,
  fileFindings: z.array(intakeFinding),
  /** Data exceptions the import opened (unmatched or guarded names, fair values that do not tie). */
  exceptions: z.number().int(),
  rowVersion: z.number().int(),
  /**
   * What became of a file of the book beside its rows (decision 0041 D39): what it wrote was taken
   * back, whole or but for what later work rests on, or is asked to be; or a newer reading of the
   * same file took its place while it waited.
   */
  outcome: z.enum(['taken_back', 'partly_taken_back', 'take_back_asked', 'set_aside']).optional(),
});
export type IntakeFile = z.infer<typeof intakeFile>;

export const intakeFileDetail = intakeFile.extend({
  /** The staged rows the caller may see, in file order. */
  rows: z.array(intakeRow),
  /** Rows linked to investments not visible to the caller; never a reason to show them. */
  hiddenRows: z.number().int(),
});
export type IntakeFileDetail = z.infer<typeof intakeFileDetail>;

export const intakeFilePage = z.object({
  items: z.array(intakeFile),
  nextCursor: z.string().nullable(),
});
export type IntakeFilePage = z.infer<typeof intakeFilePage>;

export const intakeFileListQuery = pageQuery.extend({
  status: stagingState.optional(),
  source: intakeSource.optional(),
});

/** An export the accounting system dropped in the folder the adapter watches. */
export const intakeExportList = z.object({
  items: z.array(z.object({ id: z.string(), name: z.string(), receivedAt: z.string() })),
});
export type IntakeExportList = z.infer<typeof intakeExportList>;

/** Import an export: the file's text as uploaded, or one the adapter lists by id. */
export const intakeImportBody = z.union([
  z
    .object({
      fileName: plainText(200).min(1),
      /** The CSV as text; the API refuses more than definitions.intake.maxFileBytes. */
      csv: z.string().min(1).max(2_000_000),
    })
    .strict(),
  z.object({ exportId: plainText(200).min(1) }).strict(),
]);
export type IntakeImportBody = z.infer<typeof intakeImportBody>;

/** The staged file, with `duplicate` true when the same content was imported before (nothing new was staged). */
export const intakeImportResult = intakeFileDetail.extend({ duplicate: z.boolean() });
export type IntakeImportResult = z.infer<typeof intakeImportResult>;

export const intakeCommand = z.enum(['approve', 'reject']);
export type IntakeCommand = z.infer<typeof intakeCommand>;

/**
 * approve: every validated row (or the rows named) becomes approved and is promoted in the same
 * transaction with an audit event per row. reject: every flagged row (or the rows named) is
 * rejected with the reason, which is required.
 */
export const intakeCommandBody = z
  .object({
    command: intakeCommand,
    reason: plainText(500).min(3).optional(),
    rowIds: z.array(uuid).min(1).max(5000).optional(),
  })
  .strict();
export type IntakeCommandBody = z.infer<typeof intakeCommandBody>;

/* ---- Weekly report values (M2 weekly-report-intake, docs/18 sections 1 and 2) ---- */

/**
 * What a weekly value is compared with: the latest Locked mark on record, or the weekly value
 * promoted before it when no Locked mark is newer.
 */
export const weeklyPriorSource = z.enum(['locked_mark', 'weekly']);
export type WeeklyPriorSource = z.infer<typeof weeklyPriorSource>;

/**
 * One staged weekly value (stg.valuation). Cells stay text as the file wrote them: a reviewer sees
 * exactly what the report said, and a cell that is not a date or a decimal is null here and named
 * by a finding, never guessed. On approval the value becomes a Draft valuation of method
 * weekly_report through the valuation machine (valuationId); a Locked mark is never touched.
 */
export const weeklyRow = z.object({
  id: uuid,
  /** The file's data line, the row's own locator for lineage. */
  rowNo: z.number().int(),
  investmentNumber: z.string().nullable(),
  companyName: z.string().nullable(),
  /** The report date as the file wrote it (YYYY-MM-DD when it is a real day). */
  reportDate: z.string().nullable(),
  /** The reported value as the file wrote it, a decimal string when it is one. */
  reportedValue: z.string().nullable(),
  /**
   * The currency of the two values where the position is kept in another than US dollars: the file
   * names none, so its value is read in the position's own (docs/08 rule 19.1).
   */
  currency: z.string().optional(),
  priorValue: decimalString.nullable(),
  priorSource: weeklyPriorSource.nullable(),
  priorDate: isoDate.nullable(),
  /** The change against the prior as a decimal fraction (0.12 = up 12%); null without a prior or a value. */
  variancePct: decimalString.nullable(),
  /** Set when the move against the prior is at or beyond intake.weeklyVarianceThresholdPct. */
  flag: z.enum(['above_threshold']).nullable(),
  link: intakeLink,
  findings: z.array(intakeFinding),
  status: stagingState,
  /** The reviewer's reason on a rejection, or the approval note. */
  decision: z.string().nullable(),
  decidedBy: z.string().nullable(),
  decidedAt: z.string().nullable(),
  /** The Draft valuation the approval created (mon.valuation), once promoted. */
  valuationId: uuid.nullable(),
});
export type WeeklyRow = z.infer<typeof weeklyRow>;

export const weeklyFileDetail = intakeFile.extend({
  /** The staged values the caller may see, in file order. */
  rows: z.array(weeklyRow),
  /** Rows linked to investments not visible to the caller; never a reason to show them. */
  hiddenRows: z.number().int(),
});
export type WeeklyFileDetail = z.infer<typeof weeklyFileDetail>;

/** Import a weekly values file: the CSV as uploaded, or one the weekly drop folder lists by id. */
export const weeklyImportBody = z.union([
  z
    .object({
      fileName: plainText(200).min(1),
      /** The CSV as text; the API refuses more than definitions.intake.maxFileBytes. */
      csv: z.string().min(1).max(2_000_000),
    })
    .strict(),
  z.object({ dropId: plainText(200).min(1) }).strict(),
]);
export type WeeklyImportBody = z.infer<typeof weeklyImportBody>;

/** The staged file, with `duplicate` true when the same content was imported before (nothing new was staged). */
export const weeklyImportResult = weeklyFileDetail.extend({ duplicate: z.boolean() });
export type WeeklyImportResult = z.infer<typeof weeklyImportResult>;

/* ---- Look-through reconcile (M2 lookthrough-reconcile, M1 taxonomy) ---- */

/** The fields a provider row is compared on: sector and geography against the taxonomy, exposures against approved values. */
export const lookthroughField = z.enum(['sector', 'geography', 'exposureAtCost', 'exposureAtNav']);
export type LookthroughField = z.infer<typeof lookthroughField>;

/** One difference between the provider and the record: what the record says and what the provider sent, as text. */
export const lookthroughDifference = z.object({
  field: lookthroughField,
  expected: z.string().nullable(),
  actual: z.string().nullable(),
});
export type LookthroughDifference = z.infer<typeof lookthroughDifference>;

/**
 * One provider row of a reconcile run. The provider's texts are kept as sent; `mapped` is what
 * config/lookthrough_mapping.json makes of them (null for a label the mapping does not know);
 * `approved` is the record's exposure at cost and at the latest Locked mark. Every difference is a
 * data exception; the approved values never change from a provider file.
 */
export const lookthroughRow = z.object({
  id: uuid,
  rowNo: z.number().int(),
  investmentNumber: z.string().nullable(),
  companyName: z.string(),
  /**
   * The provider's as-of text as sent, not an ISO date: the API stages a value that is not a
   * calendar date and flags it (the LT-TYPE-01 finding names the malformed value), and the run
   * must stay readable with that row in it. The run's own date is `lookthroughRunDetail.asOf`.
   */
  asOf: z.string(),
  provider: z.object({
    sector: z.string(),
    geography: z.string(),
    exposureAtCost: z.string(),
    exposureAtNav: z.string(),
  }),
  mapped: z.object({
    /** A taxonomy sector code, or null when the provider's label is not in the mapping. */
    sector: z.string().nullable(),
    geography: z.string().nullable(),
  }),
  approved: z.object({
    exposureAtCost: decimalString.nullable(),
    exposureAtNav: decimalString.nullable(),
  }),
  differences: z.array(lookthroughDifference),
  link: intakeLink,
  findings: z.array(intakeFinding),
  status: stagingState,
  /** Data exceptions this row opened (one per difference, plus one per unresolved link). */
  exceptions: z.number().int(),
});
export type LookthroughRow = z.infer<typeof lookthroughRow>;

export const lookthroughRunDetail = intakeFile.extend({
  asOf: isoDate,
  rows: z.array(lookthroughRow),
  hiddenRows: z.number().int(),
});
export type LookthroughRunDetail = z.infer<typeof lookthroughRunDetail>;

/** Reconcile the provider's extract for one as-of date against the taxonomy and the approved values. */
export const lookthroughReconcileBody = z.object({ asOf: isoDate }).strict();
export type LookthroughReconcileBody = z.infer<typeof lookthroughReconcileBody>;

/** The run, with `duplicate` true when the same extract was reconciled before (nothing new was staged). */
export const lookthroughReconcileResult = lookthroughRunDetail.extend({ duplicate: z.boolean() });
export type LookthroughReconcileResult = z.infer<typeof lookthroughReconcileResult>;

/* ---- Ops drop workbooks (M2 ops-drop-import) ---- */

/** The two ways an ops-drop workbook arrives: uploaded as base64, or listed by the ops drop folder. */
const opsDropUpload = z
  .object({ fileName: plainText(200).min(1), workbookBase64: z.string().min(1) })
  .strict();
const opsDropFromFolder = z.object({ dropId: plainText(200).min(1) }).strict();

/**
 * Import an operations workbook: the file as base64 as uploaded, or one the ops drop folder lists
 * by id. The workbook limit is config (definitions.intake.maxWorkbookBase64Chars): the API builds
 * the schema with it, and the route table documents the shape without a limit. The workbook is
 * parsed by template signature (sheet names plus header hash); an unknown template is refused.
 */
export function opsDropImportBody(
  maxWorkbookBase64Chars?: number,
): z.ZodUnion<readonly [typeof opsDropUpload, typeof opsDropFromFolder]> {
  const upload =
    maxWorkbookBase64Chars === undefined
      ? opsDropUpload
      : opsDropUpload.extend({ workbookBase64: z.string().min(1).max(maxWorkbookBase64Chars) });
  return z.union([upload, opsDropFromFolder]);
}
export type OpsDropImportBody = z.infer<ReturnType<typeof opsDropImportBody>>;

/* ---- Data exceptions (M1 Data Health, M2; ops.data_exception, docs/18 section 9) ---- */

export const dataExceptionState = z.enum(['open', 'acknowledged', 'resolved', 'wont_fix']);
export type DataExceptionState = z.infer<typeof dataExceptionState>;

/**
 * A data exception as the exceptions page shows it. The context names the staged row or the
 * position it is about only when the caller may see them (the row's own policy decides); a
 * candidate is listed by reason only, the names being on the staged row (decision 0009).
 */
export const dataException = z.object({
  id: uuid,
  /** The intake or job that opened it, such as accounting_import or lookthrough_reconcile. */
  source: z.string(),
  entity: z.string(),
  entityId: uuid.nullable(),
  ruleId: z.string(),
  expected: z.string().nullable(),
  actual: z.string().nullable(),
  /** A core.taxonomy_term code of the exception_severity domain. */
  severity: z.string(),
  /** The owner's display name, when one is assigned. */
  owner: z.string().nullable(),
  state: dataExceptionState,
  externalTicket: z.string().nullable(),
  candidates: z.array(z.object({ reason: z.string() })),
  createdAt: z.string(),
  updatedAt: z.string(),
  rowVersion: z.number().int(),
  context: z.object({
    intakeFileId: uuid.nullable(),
    intakeFileName: z.string().nullable(),
    rowNo: z.number().int().nullable(),
    investmentId: uuid.nullable(),
    investmentNumber: z.string().nullable(),
    companyName: z.string().nullable(),
  }),
});
export type DataException = z.infer<typeof dataException>;

export const dataExceptionPage = z.object({
  items: z.array(dataException),
  nextCursor: z.string().nullable(),
});
export type DataExceptionPage = z.infer<typeof dataExceptionPage>;

export const dataExceptionListQuery = pageQuery.extend({
  state: dataExceptionState.optional(),
  source: filterText.optional(),
  severity: filterText.optional(),
  /** Only the exceptions about the rows of this intake file or reconcile run. */
  intakeFileId: uuid.optional(),
});

export const dataExceptionCommand = z.enum(['acknowledge', 'resolve', 'wont_fix', 'set_ticket']);
export type DataExceptionCommand = z.infer<typeof dataExceptionCommand>;

/** An external ticket reference: one short line of plain text, such as a help desk number. */
export const externalTicket = plainText(64).min(1);

/**
 * acknowledge, resolve and wont_fix move the exception through docs/18 section 9; resolve and
 * wont_fix need a reason. set_ticket records the external ticket number and is not a transition.
 */
export const dataExceptionCommandBody = z
  .object({
    command: dataExceptionCommand,
    reason: plainText(500).min(3).optional(),
    externalTicket: externalTicket.optional(),
  })
  .strict()
  .superRefine((body, ctx) => {
    if ((body.command === 'resolve' || body.command === 'wont_fix') && body.reason === undefined)
      ctx.addIssue({ code: 'custom', path: ['reason'], message: 'A reason is required' });
    if (body.command === 'set_ticket' && body.externalTicket === undefined)
      ctx.addIssue({
        code: 'custom',
        path: ['externalTicket'],
        message: 'An external ticket is required',
      });
  });
export type DataExceptionCommandBody = z.infer<typeof dataExceptionCommandBody>;

/* ---- Config files the intakes read (rule 9: config over code) ---- */

/** A taxonomy code of one domain, such as sector.software: the domain, a dot, then the code. */
export const taxonomyCodeOf = (domain: string): z.ZodString =>
  // eslint-disable-next-line security/detect-non-literal-regexp -- the domain is a taxonomy name written in code
  z.string().regex(new RegExp(`^${domain}\\.[a-z0-9_]+$`));

/**
 * config/lookthrough_mapping.json: the provider's plain labels mapped onto the firm's taxonomy
 * codes (docs/04 M1: outside sources are mapped to the taxonomy and never override it). A provider
 * label the mapping does not know maps to nothing and the reconcile flags it.
 */
export const lookthroughMapping = z
  .object({
    _note: z.string().optional(),
    sector: z.record(z.string().min(1), taxonomyCodeOf('sector')),
    geography: z.record(z.string().min(1), taxonomyCodeOf('geography')),
  })
  .strict();
export type LookthroughMapping = z.infer<typeof lookthroughMapping>;

/** The unit separator the header cells are joined by before hashing (U+001F). */
export const TEMPLATE_HEADER_SEPARATOR = '\u001f';

/** A currency as a total names it: the three capital letters of its ISO 4217 code. */
const totalCurrency = z.string().regex(/^[A-Z]{3}$/);

/** A cell by its address in a sheet, as a spreadsheet writes it: the column's letters, then the row. */
const cellAddress = z.string().regex(/^[A-Z]{1,3}[1-9][0-9]{0,6}$/);

/**
 * Where a workbook holds the totals its rows must add up to (decision 0034, slice A1), one per
 * currency and never across currencies. Either total rows: a row of the header sheet whose cell
 * under `labelHeader` reads a `label` (the spaces around it aside, capitals as written) holds,
 * under each header of `totals`, the total of that currency's rows. Or cells: one cell, named by
 * its sheet and address, per currency and summed header. The template only points: the rule that
 * compares, and shows a difference as a finding without correcting it, is TH-TIE-01 of
 * packages/validation/src/holdings/rules.ts (slice A2), and a total row is never a holding.
 */
export const templateControlTotal = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('total_row'),
      labelHeader: z.string().min(1),
      rows: z
        .array(z.object({ currency: totalCurrency, label: z.string().min(1) }).strict())
        .min(1),
      totals: z.array(z.string().min(1)).min(1),
    })
    .strict(),
  z
    .object({
      kind: z.literal('cells'),
      cells: z
        .array(
          z
            .object({
              currency: totalCurrency,
              header: z.string().min(1),
              sheet: z.string().min(1),
              cell: cellAddress,
            })
            .strict(),
        )
        .min(1),
    })
    .strict(),
]);
export type TemplateControlTotal = z.infer<typeof templateControlTotal>;

/** What is wrong with a control total against the template it belongs to, each with its path. */
function controlTotalProblems(
  total: TemplateControlTotal,
  template: { sheets: readonly string[]; header: readonly string[] },
): { path: (string | number)[]; message: string }[] {
  const problems: { path: (string | number)[]; message: string }[] = [];
  const say = (path: (string | number)[], message: string): void =>
    void problems.push({ path: ['controlTotal', ...path], message });
  const distinct = (values: readonly string[]): boolean => new Set(values).size === values.length;
  if (total.kind === 'total_row') {
    if (!template.header.includes(total.labelHeader))
      say(['labelHeader'], 'The label column must be one of the header cells');
    for (const [i, header] of total.totals.entries()) {
      if (!template.header.includes(header))
        say(['totals', i], 'A totalled column must be one of the header cells');
      if (header === total.labelHeader)
        say(['totals', i], 'The label column cannot also hold a total');
    }
    if (!distinct(total.totals)) say(['totals'], 'A column is totalled once');
    if (!distinct(total.rows.map((row) => row.currency)))
      say(['rows'], 'Each currency has one total row');
    // A label is compared with the spaces around it left out, as the cell it names is read.
    const labels = total.rows.map((row) => row.label.trim());
    if (!distinct(labels)) say(['rows'], 'Each total row has a label of its own');
    for (const [i, label] of labels.entries())
      if (label === '') say(['rows', i, 'label'], 'A label is more than spaces');
    return problems;
  }
  for (const [i, cell] of total.cells.entries()) {
    if (!template.header.includes(cell.header))
      say(['cells', i, 'header'], 'A totalled column must be one of the header cells');
    if (!template.sheets.includes(cell.sheet))
      say(['cells', i, 'sheet'], 'The sheet of a total must be one of the sheets');
  }
  if (
    !distinct(
      total.cells.map((cell) => `${cell.currency}${TEMPLATE_HEADER_SEPARATOR}${cell.header}`),
    )
  )
    say(['cells'], 'Each currency and column has one total');
  if (!distinct(total.cells.map((cell) => `${cell.sheet}${TEMPLATE_HEADER_SEPARATOR}${cell.cell}`)))
    say(['cells'], 'A cell holds one total');
  return problems;
}

/**
 * A workbook template by its signature: the sheet names plus the SHA-256 of the header cells
 * joined by TEMPLATE_HEADER_SEPARATOR, and the layout column each header maps onto, so a known
 * workbook is read through the layout's rules. A workbook whose signature matches no template is
 * refused. config/ops_drop_templates.json holds the operations workbook templates, whose columns
 * are the accounting layout's (config/accounting_layout.json); the Team holdings read of decision
 * 0034 takes the same format, with the control total it may name.
 */
export const opsDropTemplate = z
  .object({
    name: z.string().regex(/^[a-z0-9-]+$/),
    sheets: z.array(z.string().min(1)).min(1),
    headerSheet: z.string().min(1),
    header: z.array(z.string().min(1)).min(1),
    headerHash: z.string().regex(/^[0-9a-f]{64}$/),
    /** Header cell to the layout column name (for the operations drop, config/accounting_layout.json). */
    columns: z.record(z.string().min(1), z.string().min(1)),
    /** Where the workbook holds the totals its rows must add up to; left out when it holds none. */
    controlTotal: templateControlTotal.optional(),
  })
  .strict()
  .superRefine((template, ctx) => {
    if (template.controlTotal !== undefined)
      for (const problem of controlTotalProblems(template.controlTotal, template))
        ctx.addIssue({ code: 'custom', path: problem.path, message: problem.message });
    if (!template.sheets.includes(template.headerSheet))
      ctx.addIssue({
        code: 'custom',
        path: ['headerSheet'],
        message: 'The header sheet must be one of the sheets',
      });
    for (const [i, cell] of template.header.entries()) {
      if (!(cell in template.columns))
        ctx.addIssue({
          code: 'custom',
          path: ['header', i],
          message: 'Every header cell needs a column mapping',
        });
    }
    if (new Set(template.header).size !== template.header.length)
      ctx.addIssue({ code: 'custom', path: ['header'], message: 'Header cells must be distinct' });
    const targets = Object.values(template.columns);
    if (new Set(targets).size !== targets.length)
      ctx.addIssue({
        code: 'custom',
        path: ['columns'],
        message: 'Each accounting column may be mapped once',
      });
  });
export type OpsDropTemplate = z.infer<typeof opsDropTemplate>;

export const opsDropTemplates = z
  .object({
    _note: z.string().optional(),
    templates: z.array(opsDropTemplate).min(1),
  })
  .strict()
  .superRefine((file, ctx) => {
    const names = file.templates.map((t) => t.name);
    if (new Set(names).size !== names.length)
      ctx.addIssue({
        code: 'custom',
        path: ['templates'],
        message: 'Template names must be distinct',
      });
    // The operations workbook intake stages every row below the header and compares no total.
    // A template that names one would have its total row staged as a figure, so it is refused
    // here until that intake reads a control total as the Team holdings read does.
    for (const [i, template] of file.templates.entries())
      if (template.controlTotal !== undefined)
        ctx.addIssue({
          code: 'custom',
          path: ['templates', i, 'controlTotal'],
          message: 'The operations workbook intake does not read a control total yet',
        });
  });
export type OpsDropTemplates = z.infer<typeof opsDropTemplates>;

/* ---- Config files the pipeline and the closing read (docs/04 M5, M7, M8; rule 9) ---- */

/** One item of config/closing_checklist.json: a stable code, the label the checklist shows and whether it blocks confirmation. */
export const closingChecklistItem = z
  .object({
    code: z.string().regex(/^[a-z0-9_]+$/),
    label: z.string().min(1),
    required: z.boolean(),
  })
  .strict();
export type ClosingChecklistItem = z.infer<typeof closingChecklistItem>;

/**
 * config/closing_checklist.json: the required-document checklist every closing starts with
 * (docs/18 section 12). Operations cannot confirm a closing while a required item is open; an
 * optional item is tracked but never blocks.
 */
export const closingChecklist = z
  .object({ _note: z.string().optional(), items: z.array(closingChecklistItem).min(1) })
  .strict()
  .superRefine((file, ctx) => {
    const codes = file.items.map((i) => i.code);
    if (new Set(codes).size !== codes.length)
      ctx.addIssue({ code: 'custom', path: ['items'], message: 'Item codes must be distinct' });
  });
export type ClosingChecklist = z.infer<typeof closingChecklist>;

/** One task of a diligence template: its workstream code, its title and whether it gates IC. */
export const diligenceTemplateTask = z
  .object({
    workstream: taxonomyCodeOf('diligence_workstream'),
    title: z.string().min(1),
    requiredForIc: z.boolean(),
  })
  .strict();
export type DiligenceTemplateTask = z.infer<typeof diligenceTemplateTask>;

/**
 * config/diligence_templates.json: the tasks an opportunity starts with on entering Diligence, by
 * deal type code, with the default list for a deal type without a template (docs/18 section 4).
 */
export const diligenceTemplates = z
  .object({
    _note: z.string().optional(),
    templates: z.record(taxonomyCodeOf('deal_type'), z.array(diligenceTemplateTask).min(1)),
    default: z.array(diligenceTemplateTask).min(1),
  })
  .strict();
export type DiligenceTemplates = z.infer<typeof diligenceTemplates>;

/** The template of a deal type: its own list, else the default. */
export function diligenceTemplateFor(
  templates: DiligenceTemplates,
  dealType: string,
): DiligenceTemplateTask[] {
  return templates.templates[dealType] ?? templates.default;
}

/* ---- Documents (M3 document hub, docs/18 section 6, migration 0011, decision 0012) ---- */

/** A quarter end (packages/calc isQuarterEnd), the period a report covers: the only date a tracker or a batch runs for. */
export const quarterEndDate = isoDate
  .refine((value) => !isCalendarDate(value) || isQuarterEnd(value), 'Not a quarter end')
  .meta({ format: 'date' });

/** A core.taxonomy_term code of the doc_type domain (docs/04 M3), such as doc_type.quarterly_financials. */
export const docTypeCode = taxonomyCodeOf('doc_type');

/** docs/18 section 6: Received > Classified | NeedsReview; NeedsReview > Classified (a person); Duplicate links to the original. */
export const documentReviewStatus = z.enum(['Received', 'Classified', 'NeedsReview', 'Duplicate']);
export type DocumentReviewStatus = z.infer<typeof documentReviewStatus>;

export const documentConfidentiality = z.enum(['internal', 'confidential', 'restricted']);
export type DocumentConfidentiality = z.infer<typeof documentConfidentiality>;

/** docs/18 section 7: Queued > Running > Succeeded | Failed | NeedsRetry; NeedsRetry > Running within the retry budget. */
export const extractionRunState = z.enum([
  'Queued',
  'Running',
  'Succeeded',
  'Failed',
  'NeedsRetry',
]);
export type ExtractionRunState = z.infer<typeof extractionRunState>;

/** What the classifier found: matched keywords, and other candidates by reason only (never a value). */
export const classifierEvidence = z.object({
  keywords: z.array(z.string()),
  candidates: z.array(z.object({ reason: z.string() })),
});
export type ClassifierEvidence = z.infer<typeof classifierEvidence>;

/**
 * A document of the hub as the list and the detail show it: the store's metadata, the links a
 * classification made (sponsor, fund, investment, period), the classifier's confidence and
 * evidence, the duplicate it was found to be, and its latest extraction run. Only metadata travels;
 * the document itself is read page by page through its pages route.
 */
export const documentSummary = z.object({
  id: uuid,
  title: z.string(),
  fileName: z.string(),
  folder: z.string(),
  docType: docTypeCode.nullable(),
  reviewStatus: documentReviewStatus,
  sponsorId: uuid.nullable(),
  sponsorFundId: uuid.nullable(),
  sponsorFundName: z.string().nullable(),
  investmentId: uuid.nullable(),
  investmentNumber: z.string().nullable(),
  companyName: z.string().nullable(),
  /**
   * The deal the paper belongs to (decision 0041, D24). It then names no position and no fund, and
   * whoever may not open the deal is not shown it.
   */
  opportunityId: uuid.nullable().default(null),
  opportunityName: z.string().nullable().default(null),
  periodEnd: isoDate.nullable(),
  confidentiality: documentConfidentiality,
  /** SHA-256 of the bytes, hex: the duplicate key. */
  contentHash: z.string(),
  sizeBytes: z.number().int(),
  pageCount: z.number().int().nullable(),
  receivedAt: z.string(),
  indexedAt: z.string(),
  /** The classifier's confidence as decimal text between 0 and 1; null until classified. */
  classificationConfidence: decimalString.nullable(),
  classifierEvidence,
  /** The display name of the person who classified it; null when the classifier did, or nobody yet. */
  classifiedBy: z.string().nullable(),
  classifiedAt: z.string().nullable(),
  duplicateOfId: uuid.nullable(),
  latestRun: z.object({ id: uuid, state: extractionRunState }).nullable(),
  /** The later paper about the same that replaces this one (decision 0041, D39), when the caller may open it. */
  replacedById: uuid.optional(),
});
export type DocumentSummary = z.infer<typeof documentSummary>;

/** Another indexed item with the same content hash. */
export const documentDuplicate = z.object({
  id: uuid,
  fileName: z.string(),
  folder: z.string(),
  indexedAt: z.string(),
  reviewStatus: documentReviewStatus,
});
export type DocumentDuplicate = z.infer<typeof documentDuplicate>;

/* Two papers about the same: a statement, a report or a notice that came again (decision 0041, D39). */

/** The kinds of the book a paper gives figures of. */
export const paperKind = z.enum(['statement', 'quarter', 'fund_holding', 'notice']);
/** A figure the later of two papers gives otherwise than the earlier one, or alone. */
export const paperChange = z.object({
  kind: paperKind,
  /** What the figure is of, such as an account or a quarter of a company. */
  about: z.string(),
  field: z.string(),
  earlier: z.string().nullable(),
  later: z.string(),
  /** What each of the two states its amounts in, as far as one of them says. */
  currencies: z.object({ earlier: z.string().nullable(), later: z.string().nullable() }),
});
export type PaperChange = z.infer<typeof paperChange>;
/** How many of the changes between two papers are listed; `figures.changed` counts them all. */
export const PAPER_CHANGES = 50;

/**
 * How two papers about the same stand: the later one replaces the earlier one, it says the same, it
 * waits for approval, both count because somebody said so, or nobody has said yet.
 */
export const paperStanding = z.enum(['replaced', 'same', 'waits', 'beside', 'open']);
/** Another paper about the same as this one: of the same account, company or fund, and the same day. */
export const otherPaper = z.object({
  id: uuid,
  title: z.string(),
  addedAt: z.string(),
  /** It is the later one of the two. */
  isLater: z.boolean(),
  stands: paperStanding,
  /** The person who said how they stand, and when; null where their figures say it, or nobody has. */
  saidBy: z.string().nullable(),
  saidAt: z.string().nullable(),
  /**
   * How many figures the earlier one gives, how many of them the later one gives too, and how many
   * it gives otherwise or in addition. Null where one of the two was not read, or its rows are not
   * for this reader.
   */
  figures: z
    .object({ given: z.number().int(), again: z.number().int(), changed: z.number().int() })
    .nullable(),
  /** The first of what changed, at most PAPER_CHANGES. */
  changes: z.array(paperChange),
});
export type OtherPaper = z.infer<typeof otherPaper>;

export const documentDetail = documentSummary.extend({
  /** Every other document with the same content hash the caller may see. */
  duplicates: z.array(documentDuplicate),
  /**
   * The files of the book its content was taken in as, newest first (decision 0041, D24): only
   * those the caller may read a row of. GET /book/files/{id} gives each with its rows. Left out
   * where no file is ever taken in, which is the demo.
   */
  takenInAs: z.array(z.object({ fileId: uuid, receivedAt: z.string() })).optional(),
  /** The other papers about the same, newest first; left out where there is none. */
  otherPapers: z.array(otherPaper).optional(),
});
export type DocumentDetail = z.infer<typeof documentDetail>;

/** The text of a document page by page, as lines (packages/pdf lines, top to bottom). */
export const documentPages = z.object({
  documentId: uuid,
  pageCount: z.number().int(),
  pages: z.array(z.object({ number: z.number().int().min(1), lines: z.array(z.string()) })),
});
export type DocumentPages = z.infer<typeof documentPages>;

export const documentPage = z.object({
  items: z.array(documentSummary),
  nextCursor: z.string().nullable(),
});
export type DocumentPage = z.infer<typeof documentPage>;

/**
 * Newest first (indexedAt, id). `q` is a full-text query over title, file name and text excerpt:
 * every word of it, each found by how it begins. The documents of a position (`investmentId`) are
 * its own, its fund's where it stands for our account there, and those of the deal it came from.
 */
export const documentListQuery = pageQuery.extend({
  q: filterText.optional(),
  docType: docTypeCode.optional(),
  reviewStatus: documentReviewStatus.optional(),
  investmentId: uuid.optional(),
  sponsorFundId: uuid.optional(),
  opportunityId: uuid.optional(),
  periodEnd: isoDate.optional(),
});

/** What a scan of the store did: rows created, items found to repeat an indexed hash, items already indexed. */
export const documentIndexResult = z.object({
  indexed: z.number().int(),
  duplicates: z.number().int(),
  unchanged: z.number().int(),
});
export type DocumentIndexResult = z.infer<typeof documentIndexResult>;

/**
 * A person classifies a document (NeedsReview > Classified, docs/18 section 6; the index leaves no
 * document in Received, a classifier that is off or fails flags it for review): the type, and the
 * links the type needs. The service's own commands (autoClassify, flagForReview, markDuplicate)
 * are internal and never arrive through this body.
 */
const documentClassifyCommand = z
  .object({
    command: z.literal('classify'),
    docType: docTypeCode,
    investmentId: uuid.optional(),
    sponsorFundId: uuid.optional(),
    /** The deal it belongs to, instead of a position or a fund. */
    opportunityId: uuid.optional(),
    periodEnd: isoDate.optional(),
    reason: plainText(500).optional(),
  })
  .strict();
/**
 * What a person says a document is: the type, and the links the type needs. One added to a deal may
 * leave its type to its own words, and waits for a person when they do not say.
 */
export const documentFacts = documentClassifyCommand
  .omit({ command: true })
  .partial({ docType: true })
  .refine((facts) => facts.docType !== undefined || facts.opportunityId !== undefined, {
    path: ['docType'],
    message: 'Say what kind of document it is.',
  });
export type DocumentFacts = z.infer<typeof documentFacts>;
/**
 * What a person says of two papers about the same where their figures do not say it (decision 0041,
 * D39): this one replaces the other, the other replaces this one, or both count.
 */
const documentCompareCommand = z
  .object({
    command: z.literal('compare'),
    otherId: uuid,
    answer: z.enum(['replaces', 'replaced', 'beside']),
  })
  .strict();
export type DocumentCompareCommand = z.infer<typeof documentCompareCommand>;
export const documentCommandBody = z.discriminatedUnion('command', [
  documentClassifyCommand,
  documentCompareCommand,
]);
export type DocumentCommandBody = z.infer<typeof documentCommandBody>;

/**
 * What a person may add to the hub (SEC-10.3), by the ending of the file's name, with the media
 * type it is given back as. An email is not among them: its attachment is what is kept (rule 4).
 */
export const DOCUMENT_FILES = {
  pdf: PDF_MEDIA_TYPE,
  xlsx: WORKBOOK_MEDIA_TYPE,
  docx: DOCUMENT_MEDIA_TYPE,
  pptx: DECK_MEDIA_TYPE,
  csv: CSV_MEDIA_TYPE,
} as const satisfies Readonly<Record<string, FileMediaType>>;
export type DocumentFileEnding = keyof typeof DOCUMENT_FILES;

/** The ending of a file's name in small letters, or null when files of that kind are not taken. */
export function documentFileEnding(fileName: string): DocumentFileEnding | null {
  const ending = fileName.slice(fileName.lastIndexOf('.') + 1).toLowerCase();
  return Object.hasOwn(DOCUMENT_FILES, ending) ? (ending as DocumentFileEnding) : null;
}

/** The folder of a document a person added by hand; every other one names where it was found. */
export const UPLOADS_FOLDER = 'uploads';

/** The bytes of a file as base64 text, whole; over the limit it says how large a file may be. */
export const fileBase64 = (maxChars = base64Chars(MAX_FILE_BYTES)): z.ZodString =>
  z
    .string()
    .min(1, 'This file is empty')
    .max(
      maxChars,
      `This file is too large: up to ${Math.floor((maxChars * 3) / 4 / 1024 / 1024)} MB can be added`,
    )
    .regex(/^[A-Za-z0-9+/]*={0,2}$/, 'The file did not arrive whole: add it again');

/**
 * A document a person adds (docs/04 M3), with what they say it is: checked as a classify command
 * is, and settled by it. With nothing said, the file is read and classified as an indexed one is.
 * The limit is config (documents.maxFileBytes), so the body is built with it.
 */
export function documentAddBody(maxBase64Chars?: number): z.ZodObject<{
  fileName: z.ZodString;
  contentBase64: z.ZodString;
  filedAs: z.ZodOptional<typeof documentFacts>;
}> {
  return z
    .object({
      fileName: trimmedText(200).min(1),
      contentBase64: fileBase64(maxBase64Chars),
      filedAs: documentFacts.optional(),
    })
    .strict();
}
export type DocumentAddBody = z.infer<ReturnType<typeof documentAddBody>>;

export const documentAddResult = z.object({
  /** The document as it now stands; null when it belongs to a record the caller may not open. */
  document: documentDetail.nullable(),
  /** The same file was here before, so nothing was added. */
  alreadyHere: z.boolean(),
});
export type DocumentAddResult = z.infer<typeof documentAddResult>;

/* ---- Expected documents (M3 tracker; worked out from the record, the clock and config, never stored) ---- */

/**
 * expected: not yet due; received: a classified document answers it, or approved figures on record
 * do; late: past due by less than definitions.documents.missingAfterDays beyond the lateAfterDays
 * grace; missing: later than that.
 */
export const expectedDocumentStatus = z.enum(['expected', 'received', 'late', 'missing']);
export type ExpectedDocumentStatus = z.infer<typeof expectedDocumentStatus>;

/** One paper a quarter waits for (docs/18 section 6). */
export const expectedDocument = z.object({
  /** Made of what the line is, so it is the same in every answer. */
  id: uuid,
  /** The position it is about: a company's, a borrower's, or the one of a fund commitment. */
  investmentId: uuid.nullable(),
  investmentNumber: z.string().nullable(),
  companyName: z.string().nullable(),
  /** The fund that sends it; null for the report of a company. */
  sponsorFundId: uuid.nullable(),
  sponsorFundName: z.string().nullable(),
  /** The commitment whose account it states. */
  commitmentId: uuid.nullable(),
  /** The vehicle of ours it is for; null for what a fund sends once to everyone in it. */
  vehicleId: uuid.nullable(),
  vehicleName: z.string().nullable(),
  /** The manager to ask. */
  sponsorId: uuid,
  sponsorName: z.string(),
  periodEnd: isoDate,
  docType: docTypeCode,
  dueDate: isoDate,
  /** Null also when approved figures on record answer it and no paper is kept. */
  receivedDocumentId: uuid.nullable(),
  /** The day the paper came, or the day those figures were approved. */
  receivedOn: isoDate.nullable(),
  /** The paper names the fund, several accounts of ours in it are waited for, and it does not say whose it is. */
  fundOnly: z.boolean(),
  status: expectedDocumentStatus,
  /**
   * Whole days from the due date to the as-of day (negative while not yet due); for a received
   * document, from the due date to the day it was received, so a late receipt keeps its age.
   */
  ageDays: z.number().int(),
  /** The day this manager's usually comes, from its last ones on record; null when too few are. */
  usualOn: isoDate.nullable(),
  /** The last time somebody recorded that they had asked for it. */
  reminded: z.object({ on: isoDate, by: z.string() }).nullable(),
});
export type ExpectedDocument = z.infer<typeof expectedDocument>;

export const expectedDocumentPage = z.object({
  items: z.array(expectedDocument),
  nextCursor: z.string().nullable(),
  /** The first quarter that is followed by itself; null while the book holds nothing. */
  followedFrom: isoDate.nullable(),
});
export type ExpectedDocumentPage = z.infer<typeof expectedDocumentPage>;

/** Newest due date first (dueDate, id). `asOf` is the day the status is judged on; the clock otherwise. */
export const expectedDocumentListQuery = pageQuery.extend({
  periodEnd: isoDate.optional(),
  status: expectedDocumentStatus.optional(),
  investmentId: uuid.optional(),
  sponsorFundId: uuid.optional(),
  sponsorId: uuid.optional(),
  asOf: isoDate.optional(),
});

/** What is late or missing, by the manager to ask, with the people there who are on record. */
export const lateDocuments = z.object({
  asOf: isoDate,
  managers: z.array(
    z.object({
      sponsorId: uuid,
      sponsorName: z.string(),
      contacts: z.array(
        z.object({
          id: uuid,
          fullName: z.string(),
          title: z.string().nullable(),
          email: z.string(),
        }),
      ),
      items: z.array(expectedDocument),
    }),
  ),
});
export type LateDocuments = z.infer<typeof lateDocuments>;

/** The most lines one reminder asks for. */
export const REMINDER_LINES_MAX = 200;

/** That a person asked a manager for papers, by their own mail: the app sends nothing. */
export const expectedReminderBody = z
  .object({
    sponsorId: uuid,
    contactId: uuid.nullable(),
    lines: z.array(uuid).min(1).max(REMINDER_LINES_MAX),
    sentOn: isoDate,
  })
  .strict();
export type ExpectedReminderBody = z.infer<typeof expectedReminderBody>;

export const expectedReminderResult = z.object({
  sendingId: uuid,
  sentOn: isoDate,
  recorded: z.number().int(),
});
export type ExpectedReminderResult = z.infer<typeof expectedReminderResult>;

/** Follow a quarter that is not followed by itself: one from before the book was kept here. */
export const expectedDocumentGenerateBody = z.object({ periodEnd: quarterEndDate }).strict();
export type ExpectedDocumentGenerateBody = z.infer<typeof expectedDocumentGenerateBody>;

export const expectedDocumentGenerateResult = z.object({
  periodEnd: isoDate,
  /** Lines this call opened; a quarter that is followed already has all of them. */
  created: z.number().int(),
  existing: z.number().int(),
});
export type ExpectedDocumentGenerateResult = z.infer<typeof expectedDocumentGenerateResult>;

/* ---- Extraction (M4; doc.extraction_run, stg.extracted_value; docs/18 section 7; SEC-8.4, SEC-9.1) ---- */

/** The units a model may declare; money is converted to dollars by packages/calc at promotion. */
export const extractionUnit = z.enum(['USD', 'USD_K', 'USD_M', 'USD_B', 'PCT', 'COUNT', 'DATE']);
export type ExtractionUnit = z.infer<typeof extractionUnit>;

/** The money units among them (config/extraction_schema.json kind 'money'). */
export const MONEY_UNITS: readonly ExtractionUnit[] = ['USD', 'USD_K', 'USD_M', 'USD_B'];

/** A field's kind in config/extraction_schema.json. */
export const extractionFieldKind = z.enum(['date', 'money', 'percent', 'count']);
export type ExtractionFieldKind = z.infer<typeof extractionFieldKind>;

/** clean: promotable as answered; flagged: reviewed first; invalid: never promoted unedited. */
export const extractionValidationState = z.enum(['clean', 'flagged', 'invalid']);
export type ExtractionValidationState = z.infer<typeof extractionValidationState>;

export const extractionDecision = z.enum(['accepted', 'edited', 'rejected']);
export type ExtractionDecision = z.infer<typeof extractionDecision>;

/** schema: the output failed validation (retried once); transient: the call failed (retried three times). */
export const extractionErrorKind = z.enum(['schema', 'transient']);
export type ExtractionErrorKind = z.infer<typeof extractionErrorKind>;

/** One validator finding on a value (packages/ai rule ids such as EXT-CITE-02); invalid outranks flagged. */
export const extractionFinding = z.object({
  ruleId: z.string(),
  severity: z.enum(['flagged', 'invalid']),
  message: z.string(),
});
export type ExtractionFinding = z.infer<typeof extractionFinding>;

/**
 * A staged field of a run as the review page shows it: the model's answer with its citation and
 * confidence, the validation's verdict, and the reviewer's decision. `value` is decimal text, an
 * ISO date or text, never a float; once a reviewer edits, `editedValue` in `editedUnit` is the
 * figure promotion takes, while `value` and `unit` stay what the model declared (migration 0012,
 * WF-1); an accept after an edit clears both. The label, kind and requirement come from
 * config/extraction_schema.json.
 */
export const extractedValue = z.object({
  id: uuid,
  field: z.string(),
  label: z.string(),
  kind: extractionFieldKind,
  required: z.boolean(),
  value: z.string().nullable(),
  unit: extractionUnit.nullable(),
  page: z.number().int().min(1).nullable(),
  quote: z.string().max(150).nullable(),
  confidence: decimalString.nullable(),
  validationState: extractionValidationState,
  findings: z.array(extractionFinding),
  decision: extractionDecision.nullable(),
  editedValue: z.string().nullable(),
  /** The unit of editedValue; null until a reviewer edits the row. */
  editedUnit: extractionUnit.nullable(),
  decidedBy: z.string().nullable(),
  decidedAt: z.string().nullable(),
});
export type ExtractedValue = z.infer<typeof extractedValue>;

export const extractionValueCounts = z.object({
  values: z.number().int(),
  clean: z.number().int(),
  flagged: z.number().int(),
  invalid: z.number().int(),
  /** Values with a reviewer decision. */
  decided: z.number().int(),
});
export type ExtractionValueCounts = z.infer<typeof extractionValueCounts>;

/**
 * An extraction run: one model call over one document against one schema, with its bookkeeping
 * (prompt, model, tokens, cost as decimal text, SEC-8.9), its state and retry counts, the review's
 * approval and the record the approved values became.
 */
export const extractionRun = z.object({
  id: uuid,
  documentId: uuid,
  documentTitle: z.string(),
  fileName: z.string(),
  investmentId: uuid.nullable(),
  investmentNumber: z.string().nullable(),
  companyName: z.string().nullable(),
  periodEnd: isoDate.nullable(),
  /** A key of config/extraction_schema.json, such as quarterly_financials. */
  schemaId: z.string(),
  promptId: z.string(),
  promptVersion: z.string(),
  modelId: z.string().nullable(),
  state: extractionRunState,
  batchId: uuid.nullable(),
  tokensIn: z.number().int().nullable(),
  tokensOut: z.number().int().nullable(),
  costUsd: decimalString.nullable(),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
  errorCode: z.string().nullable(),
  errorKind: extractionErrorKind.nullable(),
  schemaRetries: z.number().int(),
  transientRetries: z.number().int(),
  requestedBy: z.string().nullable(),
  approvedBy: z.string().nullable(),
  approvedAt: z.string().nullable(),
  /** The mon.quarterly_performance row the approved values were promoted into. */
  promotedRecordId: uuid.nullable(),
  counts: extractionValueCounts,
  rowVersion: z.number().int(),
});
export type ExtractionRun = z.infer<typeof extractionRun>;

export const extractionRunPage = z.object({
  items: z.array(extractionRun),
  nextCursor: z.string().nullable(),
});
export type ExtractionRunPage = z.infer<typeof extractionRunPage>;

/** Newest first (createdAt, id). */
export const extractionRunListQuery = pageQuery.extend({
  state: extractionRunState.optional(),
  documentId: uuid.optional(),
  investmentId: uuid.optional(),
  batchId: uuid.optional(),
});

/** A positioned text run of a page, as packages/pdf reads it (PDF points, origin bottom left). */
export const pageTextRun = z.object({
  x: z.number(),
  y: z.number(),
  size: z.number(),
  text: z.string(),
});
export type PageTextRun = z.infer<typeof pageTextRun>;

/** A page's layout for the review pane: the page is drawn from its runs and the cited quote is highlighted. */
export const pageLayout = z.object({
  number: z.number().int().min(1),
  width: z.number(),
  height: z.number(),
  runs: z.array(pageTextRun),
});
export type PageLayout = z.infer<typeof pageLayout>;

/**
 * The review page: the run, its document, every staged value with findings (flagged and invalid
 * first is the page's job), the drafted highlights and commentary (staged with the values, promoted
 * only on approval, and only from approved numbers), and the page layouts for click-to-source.
 */
export const extractionRunDetail = z.object({
  run: extractionRun,
  document: documentSummary,
  values: z.array(extractedValue),
  highlights: z.array(z.string()),
  commentary: z.string().nullable(),
  pages: z.array(pageLayout),
});
export type ExtractionRunDetail = z.infer<typeof extractionRunDetail>;

/** The state of the ops.job row a batch is (docs/17 jobs). */
export const extractionBatchState = z.enum([
  'queued',
  'running',
  'succeeded',
  'failed',
  'dead_letter',
]);
export type ExtractionBatchState = z.infer<typeof extractionBatchState>;

/** A batch: the ops.job that queued a set of runs, with their states and the tokens and cost they used. */
export const extractionBatch = z.object({
  id: uuid,
  state: extractionBatchState,
  progress: z.number().int().min(0).max(100),
  requestedBy: z.string().nullable(),
  createdAt: z.string(),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
  errorCode: z.string().nullable(),
  runs: z.object({
    total: z.number().int(),
    queued: z.number().int(),
    running: z.number().int(),
    succeeded: z.number().int(),
    failed: z.number().int(),
    needsRetry: z.number().int(),
  }),
  tokensIn: z.number().int(),
  tokensOut: z.number().int(),
  costUsd: decimalString,
});
export type ExtractionBatch = z.infer<typeof extractionBatch>;

export const extractionBatchPage = z.object({
  items: z.array(extractionBatch),
  nextCursor: z.string().nullable(),
});
export type ExtractionBatchPage = z.infer<typeof extractionBatchPage>;

/** Start a batch: the documents named, or every classified document of a type for a quarter. */
export const extractionBatchBody = z.union([
  z.object({ documentIds: z.array(uuid).min(1).max(500) }).strict(),
  z.object({ periodEnd: quarterEndDate, docType: docTypeCode }).strict(),
]);
export type ExtractionBatchBody = z.infer<typeof extractionBatchBody>;

/** A field key of config/extraction_schema.json, such as revenue_ltm. */
export const extractionFieldKey = z
  .string()
  .regex(/^[a-z][a-z0-9_]{0,63}$/)
  .meta({ description: 'A field key of the extraction schema' });

const runAcceptCommand = z
  .object({ command: z.literal('accept'), field: extractionFieldKey })
  .strict();
const runRejectCommand = z
  .object({
    command: z.literal('reject'),
    field: extractionFieldKey,
    reason: plainText(500).min(3).optional(),
  })
  .strict();
const runEditCommand = z
  .object({
    command: z.literal('edit'),
    field: extractionFieldKey,
    /** The corrected value as text: decimal digits, an ISO date or a count, as the unit says. */
    value: plainText(200),
    unit: extractionUnit.optional(),
    reason: plainText(500).optional(),
  })
  .strict();
const runAcceptCleanCommand = z.object({ command: z.literal('acceptClean') }).strict();
const runApproveCommand = z
  .object({ command: z.literal('approve'), reason: plainText(500).optional() })
  .strict();
const runRetryCommand = z.object({ command: z.literal('retry') }).strict();

/** True when a value's text fits the unit: digits for money and percent, a whole number for a count, a calendar date for a date. */
export function valueFitsUnit(value: string, unit: ExtractionUnit): boolean {
  switch (unit) {
    case 'USD':
    case 'USD_K':
    case 'USD_M':
    case 'USD_B':
    case 'PCT':
      return DECIMAL_PATTERN.test(value);
    case 'COUNT':
      return /^\d+$/.test(value);
    case 'DATE':
      return isCalendarDate(value);
  }
}

/**
 * The unit a value of a kind carries when nobody names one: a percent is a fraction, a count a
 * whole number, a date a calendar day. A money field always names its own unit (null here), so
 * an edit of one without a unit is refused by extractionRunCommandBody.
 */
export function naturalUnitOf(kind: ExtractionFieldKind): ExtractionUnit | null {
  switch (kind) {
    case 'money':
      return null;
    case 'percent':
      return 'PCT';
    case 'count':
      return 'COUNT';
    case 'date':
      return 'DATE';
  }
}

type ExtractionRunCommandSchema = z.ZodDiscriminatedUnion<
  readonly [
    typeof runAcceptCommand,
    typeof runRejectCommand,
    typeof runEditCommand,
    typeof runAcceptCleanCommand,
    typeof runApproveCommand,
    typeof runRetryCommand,
  ]
>;

/**
 * Review commands on a run. accept and reject decide one value; edit replaces its value (and,
 * for a money field, its unit: the API builds the schema with the money field keys of the run's
 * schema, config over code, and the route table documents the shape without them); acceptClean
 * accepts every clean undecided value; approve promotes the accepted and edited values into the
 * record in one audited transaction (SEC-9.1, SEC-11.1) once no required value is undecided or
 * invalid; retry queues a NeedsRetry or Failed run again within the budget (docs/18 section 7).
 */
export function extractionRunCommandBody(
  moneyFields: readonly string[] = [],
): ExtractionRunCommandSchema {
  return z
    .discriminatedUnion('command', [
      runAcceptCommand,
      runRejectCommand,
      runEditCommand,
      runAcceptCleanCommand,
      runApproveCommand,
      runRetryCommand,
    ])
    .superRefine((body, ctx) => {
      if (body.command !== 'edit') return;
      if (body.value.trim() === '')
        ctx.addIssue({ code: 'custom', path: ['value'], message: 'A value is required' });
      if (
        moneyFields.includes(body.field) &&
        (body.unit === undefined || !MONEY_UNITS.includes(body.unit))
      )
        ctx.addIssue({
          code: 'custom',
          path: ['unit'],
          message: 'A money edit needs a money unit',
        });
      if (body.unit !== undefined && !valueFitsUnit(body.value, body.unit))
        ctx.addIssue({
          code: 'custom',
          path: ['value'],
          message: 'The value does not fit the unit',
        });
    });
}
export type ExtractionRunCommandBody = z.infer<ExtractionRunCommandSchema>;

/* ---- Monitoring board and realization outlook (M9; decision 0012) ---- */

/** none: no succeeded run for the quarter; pending: a run awaits approval; approved: promoted into the record. */
export const monitoringApproval = z.enum(['none', 'pending', 'approved']);
export type MonitoringApproval = z.infer<typeof monitoringApproval>;

/** One active investment on the board for one quarter: its expected report, its run and its approval. */
export const monitoringBoardRow = z.object({
  investmentId: uuid,
  investmentNumber: z.string(),
  companyName: z.string(),
  vehicleName: z.string(),
  sponsorFundName: z.string().nullable(),
  dealType: z.string(),
  periodEnd: isoDate,
  /** Null when the quarter's expected rows were not generated for this investment. */
  expectedDocumentId: uuid.nullable(),
  documentStatus: expectedDocumentStatus,
  dueDate: isoDate.nullable(),
  ageDays: z.number().int().nullable(),
  documentId: uuid.nullable(),
  runId: uuid.nullable(),
  runState: extractionRunState.nullable(),
  /** Flagged plus invalid values on the latest run, undecided ones only. */
  flagsCount: z.number().int(),
  approval: monitoringApproval,
  approvedAt: z.string().nullable(),
});
export type MonitoringBoardRow = z.infer<typeof monitoringBoardRow>;

export const monitoringBoard = z.object({
  asOf: isoDate,
  periodEnd: isoDate,
  rows: z.array(monitoringBoardRow),
  counts: z.object({
    expected: z.number().int(),
    received: z.number().int(),
    late: z.number().int(),
    missing: z.number().int(),
    inReview: z.number().int(),
    approved: z.number().int(),
  }),
});
export type MonitoringBoard = z.infer<typeof monitoringBoard>;

/** The quarter to show (the latest quarter end on or before asOf when absent) and the day statuses are judged on. */
export const monitoringBoardQuery = z
  .object({ periodEnd: quarterEndDate.optional(), asOf: isoDate.optional() })
  .strict();

/** A text/csv body: the board's rows, one line each, with a header line. */
export const csvText = z.string().meta({ contentMediaType: 'text/csv' });

export const realizationOutlookCode = z.enum(['none', 'partial', 'full']);
export type RealizationOutlookCode = z.infer<typeof realizationOutlookCode>;

/** The realization outlook of an investment; outlook none with no setBy when nobody has set one. */
export const realizationOutlookDetail = z.object({
  investmentId: uuid,
  investmentNumber: z.string(),
  companyName: z.string(),
  outlook: realizationOutlookCode,
  horizonMonths: z.number().int(),
  note: z.string().nullable(),
  setBy: z.string().nullable(),
  setAt: z.string().nullable(),
});
export type RealizationOutlookDetail = z.infer<typeof realizationOutlookDetail>;

/** Set the outlook by hand (definitions.realizationFlagEditableOnlyManually): audited with the reason. */
export const realizationOutlookBody = z
  .object({
    outlook: realizationOutlookCode,
    horizonMonths: z.number().int().min(1).max(120),
    note: plainText(500).nullable(),
    reason: plainText(500).min(3),
  })
  .strict();
export type RealizationOutlookBody = z.infer<typeof realizationOutlookBody>;

/* ---- Config blocks the document hub and extraction read (rule 9: config over code) ---- */

/** A whole number of zero or more. */
const wholeNumber = z.number().int().min(0);

/** A decimal fraction between 0 and 1 as a JSON number (definitions.json keeps rates as decimals). */
const fraction = z.number().min(0).max(1);

/** Days after a quarter ends, and after the last quarter of a year. */
const reportDays = z.object({ quarter: wholeNumber, yearEnd: wholeNumber }).strict();

/**
 * config/definitions.json `documents`: when a company's report and a fund's papers are due (days
 * after the quarter end), when they count as late and then missing (days after the due date), how
 * many of a manager's last papers say when it usually sends, how long a manager that was asked for a
 * late paper has to answer before My work asks again, the search page size, the largest file a
 * person may add and the limits the PDF reader works to.
 */
export const documentDefinitions = z
  .object({
    _note: z.string().optional(),
    expectedDueDaysAfterQuarterEnd: wholeNumber,
    fundReportDueDays: z
      .object({
        fund: reportDays,
        fundOfFunds: reportDays,
        fundOfFundsStrategies: z.array(z.string().startsWith('strategy.')),
      })
      .strict(),
    lateAfterDays: wholeNumber,
    missingAfterDays: wholeNumber,
    usualArrival: z
      .object({ ofLast: z.number().int().min(1), atLeast: z.number().int().min(1) })
      .strict()
      .refine((d) => d.atLeast <= d.ofLast, {
        path: ['atLeast'],
        message: 'No more papers can be asked for than are looked at',
      }),
    askAgainAfterDays: wholeNumber,
    searchPageSize: z.number().int().min(1).max(200),
    maxFileBytes: z.number().int().min(1).max(MAX_FILE_BYTES),
    maxPdfBytes: z.number().int().min(1),
    maxPages: z.number().int().min(1),
  })
  .strict()
  .refine((d) => d.missingAfterDays > d.lateAfterDays, {
    path: ['missingAfterDays'],
    message: 'A document is missing only after it was late',
  });
export type DocumentDefinitions = z.infer<typeof documentDefinitions>;

/**
 * config/definitions.json `extraction`: batch concurrency, the token budgets per run and per day,
 * the quote length, the confidence below which a value is flagged, the retry budget per error kind
 * (docs/18 section 7) and the cost per thousand tokens as decimal strings, never floats.
 */
export const extractionDefinitions = z
  .object({
    _note: z.string().optional(),
    batchConcurrency: z.number().int().min(1),
    runTokenBudget: z.number().int().min(1),
    dayTokenBudget: z.number().int().min(1),
    quoteMaxChars: z.number().int().min(1).max(150),
    confidenceFlagBelow: fraction,
    schemaRetries: wholeNumber,
    transientRetries: wholeNumber,
    costPerThousandTokensUsd: z.object({ in: decimalString, out: decimalString }).strict(),
  })
  .strict();
export type ExtractionDefinitions = z.infer<typeof extractionDefinitions>;

/* ---- Value creation and entry metric analytics (M13, M20; docs/08 section 8) ---- */

/**
 * Why a figure of the value creation views is not calculable: the list of the calculation
 * library (VALUE_CREATION_REASONS in @pb/calc), which orders its roll-up by it. The first six
 * say why a company has no EBITDA bridge: no approved entry snapshot, an approved entry snapshot
 * dated after the as-of date, no approved quarter on or before the as-of date (or the exit), the
 * two ends reported in two currencies, an EBITDA, EV or net debt missing at either end, or an
 * EBITDA at or below zero at either end. The last three say why our gain is not set against a
 * bridge that stands: the company's equity value at entry is not positive (no stake), our own gain
 * is not calculable (no Locked valuation, or nothing invested), or no exchange rate is on record
 * to put the bridge or the stake into the currency of our gain (docs/08 section 19).
 */
export const valueCreationReason = z.enum(VALUE_CREATION_REASONS);
export type ValueCreationReason = z.infer<typeof valueCreationReason>;

/** The reasons a company has no bridge at all. */
export const bridgeReason = valueCreationReason.extract([
  'no_entry_snapshot',
  'entry_snapshot_forward_dated',
  'no_current_quarter',
  'other_currency',
  'missing_figures',
  'non_positive_ebitda',
]);
export type BridgeReason = z.infer<typeof bridgeReason>;

/** A company's figures at one end of the bridge, with the multiple and the net leverage read from them. */
export const valueCreationPoint = z
  .object({
    periodEnd: isoDate,
    /** The currency the company reports it in; left out where it is the book's. */
    currency: z.string().optional(),
    revenueLtm: decimalString.nullable(),
    ebitdaLtm: decimalString.nullable(),
    ev: decimalString.nullable(),
    netDebt: decimalString.nullable(),
    /** EV less net debt; null when either is missing. */
    equityValue: decimalString.nullable(),
    /** EV / EBITDA in turns; null when EBITDA is missing or not positive. */
    evToEbitda: decimalString.nullable(),
    /** Net debt / EBITDA in turns; null when EBITDA is missing or not positive. */
    netDebtToEbitda: decimalString.nullable(),
  })
  .strict();
export type ValueCreationPoint = z.infer<typeof valueCreationPoint>;

/** The three drivers a change in value is split into, as money or as shares of the total. */
export const valueCreationDrivers = z
  .object({
    ebitdaGrowth: decimalString,
    multipleExpansion: decimalString,
    /** Positive when net debt fell. */
    debtPaydown: decimalString,
  })
  .strict();

/**
 * The company's EBITDA bridge from the entry snapshot to the current quarter, in the currency the
 * company reports both in (docs/08 section 8): the three drivers sum to `total`, which is equityCurrent less
 * equityAtEntry. Shares are null when the total is zero; the revenue and margin parts of EBITDA
 * growth are null unless both quarters carry a positive revenue.
 */
export const valueCreationBridge = valueCreationDrivers
  .extend({
    equityAtEntry: decimalString,
    equityCurrent: decimalString,
    total: decimalString,
    shares: valueCreationDrivers.nullable(),
    revenueGrowth: decimalString.nullable(),
    marginChange: decimalString.nullable(),
  })
  .strict();
export type ValueCreationBridge = z.infer<typeof valueCreationBridge>;

/**
 * Our own gain by driver (docs/08 section 8): our share of each company driver at our entry
 * stake, and `other`, the gain less those three shares: what the company's equity value change
 * at our stake does not explain (our mark against the company's value, fees, the timing of
 * flows, follow-on investments and realizations). A position in another currency than the row has a
 * fifth, `exchangeRate`: what the exchange rate did (rule 19.7), left out of every other. The parts
 * sum to the gain exactly; revenue and margin open EBITDA growth.
 */
export const gainByDriver = valueCreationDrivers
  .extend({
    other: decimalString,
    revenueGrowth: decimalString.nullable(),
    marginChange: decimalString.nullable(),
    exchangeRate: decimalString.optional(),
  })
  .strict();
export type GainByDriver = z.infer<typeof gainByDriver>;

/** The key of the cohort that holds the positions with no entry figure to band (the calculation library's own). */
export { NOT_CALCULABLE_BAND } from '@pb/calc';

/** Held on the as-of date, or exited on or before it. */
export const valueCreationStatus = z.enum(['active', 'realized']);
export type ValueCreationStatus = z.infer<typeof valueCreationStatus>;

/**
 * One equity or continuation vehicle position in the value creation views. The company side
 * (entry, current, growth, bridge) is in the currency the company reports in; the rest is ours
 * (invested, NAV, distributions, MOIC, IRR, gain), in the book's currency in the view of every
 * position and in the position's own on its page (docs/08 rule 19.2). A figure that is not calculable is null, never 0, and
 * `notCalculable` and `gainNotCalculable` say why the bridge or the gain split is missing. The
 * row carries what a filter reads (vehicle, sponsor, sector, deal type, entry year, status) and
 * what the roll-up of @pb/calc reads (`flows` among them), so a page can roll a filtered set up
 * exactly as the API rolls up the whole.
 */
export const valueCreationPosition = z
  .object({
    id: uuid,
    investmentNumber: z.string(),
    companyName: z.string(),
    vehicleId: uuid,
    vehicleName: z.string(),
    sponsorId: uuid,
    sponsorName: z.string(),
    sector: z.string().nullable(),
    dealType: z.string(),
    /** The day it was bought; null when that is not known (docs/08 rule 18.8). */
    entryDate: isoDate.nullable(),
    /** The calendar year of entryDate. */
    entryYear: z.number().int().nullable(),
    exitDate: isoDate.nullable(),
    /** Held on the as-of date; the NAV of a position sold by then is what is still owed for it. */
    isActive: z.boolean(),
    /** `active` while held on the as-of date, `realized` once exited. */
    status: valueCreationStatus,
    /** The approved entry snapshot dated on or before the as-of date; null when there is none. */
    entry: valueCreationPoint.nullable(),
    /**
     * The latest approved quarter on or before the as-of date, or on or before the exit date for
     * a position realized by then (its bridge stops at its exit); null when there is none.
     */
    current: valueCreationPoint.nullable(),
    /** Since entry: ratios for EBITDA, EV and equity value; turns for the multiple and net leverage; money for net debt. */
    growth: z
      .object({
        ebitdaGrowth: decimalString.nullable(),
        evGrowth: decimalString.nullable(),
        equityValueGrowth: decimalString.nullable(),
        multipleChange: decimalString.nullable(),
        netLeverageChange: decimalString.nullable(),
        netDebtChange: decimalString.nullable(),
      })
      .strict(),
    bridge: valueCreationBridge.nullable(),
    /** Why there is no bridge; null when there is one. */
    notCalculable: bridgeReason.nullable(),
    invested: decimalString.nullable(),
    /** How the payments behind our side are known (docs/08 section 18): a pool is known as its least known. */
    payments: paymentsBasis.default('dated'),
    nav: decimalString.nullable(),
    /** The mark behind the NAV: a pooled IRR runs over `flows` up to its date and ends in it. */
    reported: reportedValue.nullable(),
    distributions: decimalString.nullable(),
    grossMoic: decimalString.nullable(),
    grossIrr: decimalString.nullable(),
    irrFlag,
    /**
     * Growth in our mark: (NAV + distributions) / invested - 1, the gross MOIC less one. In the
     * position's own currency whatever the row is in: it is set against what the company did, and
     * the exchange rate is none of that (docs/08 rule 19.7).
     */
    valuationGrowth: decimalString.nullable(),
    /** valuationGrowth less the company's EBITDA growth: positive when our mark ran ahead of earnings. */
    valuationGrowthGap: decimalString.nullable(),
    /**
     * Our entry stake: invested capital over the company's equity value at entry. Null without
     * an entry snapshot or invested capital, or when that equity value is not positive; and for a
     * company that reports in another currency than the position's, without an exchange rate of the
     * day of that snapshot.
     */
    stake: decimalString.nullable(),
    /** Our gain: NAV + distributions - invested. */
    gain: decimalString.nullable(),
    gainByDriver: gainByDriver.nullable(),
    /** Why our gain is not split by driver; null when it is. */
    gainNotCalculable: valueCreationReason.nullable(),
    /**
     * The position's cash flows on or before the as-of date, signed from our side (paid out
     * negative, received positive; fees and expenses included): with `reported`, what a pooled
     * IRR runs over.
     */
    flows: z.array(z.object({ date: isoDate, amount: decimalString }).strict()),
    /** The key of the position's cohort in cohorts.byEntryMultiple (NOT_CALCULABLE_BAND when it has no entry multiple). */
    entryMultipleBand: z.string(),
    /** The key of the position's cohort in cohorts.byEntryLeverage. */
    entryLeverageBand: z.string(),
    /** Of a position that is kept in another currency than the one of our figures here. */
    converted: converted.optional(),
    /**
     * Which of its figures are known in its own currency and open here, as the roll-up of @pb/calc
     * reads them (`converted.open` says it to a reader); left out where none is.
     */
    openInCurrency: z
      .object({
        value: z.boolean(),
        paidIn: z.boolean(),
        received: z.boolean(),
        irr: z.boolean(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type ValueCreationPosition = z.infer<typeof valueCreationPosition>;

/**
 * The positions of one entry metric band, pooled as every pooled view is (docs/08 sections 2 and
 * 3), with the invested-weighted EBITDA growth of the positions that have both figures. The bands
 * come from config and are all listed, lowest first, an empty one with a count of 0; the last
 * cohort (NOT_CALCULABLE_BAND, no bounds) holds the positions with no entry figure.
 */
export const entryCohort = pooledMetrics
  .omit({ coverage: true })
  .extend({
    key: z.string(),
    label: z.string(),
    /** The edge the band starts at, in turns; null for the lowest band and for "Not calculable". */
    lower: decimalString.nullable(),
    /** The edge the band stops short of, in turns; null for the highest band and for "Not calculable". */
    upper: decimalString.nullable(),
    ebitdaGrowth: decimalString.nullable(),
    /** How many of the cohort's positions the weighted EBITDA growth covers. */
    ebitdaGrowthPositions: z.number().int(),
  })
  .strict();
export type EntryCohort = z.infer<typeof entryCohort>;

/**
 * Value creation over every equity and continuation vehicle position the caller can see (M13,
 * M20). `portfolio` sums our gain by driver over the positions it can be split for, so its parts
 * sum to `portfolio.gain` and invested + gain = totalValue; the positions it cannot be split for
 * are counted by reason. `portfolio` and
 * `cohorts` are valueCreationRollup of @pb/calc over `positions`, so a page that filters the
 * positions rolls the rest up by the same rule. `leftOut` counts the visible positions of the
 * deal types these views do not cover (private credit, primary funds).
 */
export const valueCreation = z
  .object({
    asOf: isoDate,
    positions: z.array(valueCreationPosition),
    portfolio: z
      .object({
        /** Positions whose gain is split by driver and summed here. */
        positions: z.number().int(),
        /** Sums over those positions; null when there is none. */
        invested: decimalString.nullable(),
        nav: decimalString.nullable(),
        distributions: decimalString.nullable(),
        /** NAV + distributions: what the invested capital is worth now, so invested + gain = totalValue. */
        totalValue: decimalString.nullable(),
        gain: decimalString.nullable(),
        gainByDriver: gainByDriver.nullable(),
        notCalculable: z.array(
          z.object({ reason: valueCreationReason, count: z.number().int() }).strict(),
        ),
      })
      .strict(),
    cohorts: z
      .object({ byEntryMultiple: z.array(entryCohort), byEntryLeverage: z.array(entryCohort) })
      .strict(),
    leftOut: z.array(
      z.object({ dealType: z.string(), label: z.string(), count: z.number().int() }).strict(),
    ),
    calcVersion: z.string(),
  })
  .strict();
export type ValueCreation = z.infer<typeof valueCreation>;

/**
 * The filters of the value creation views: each narrows the positions to one vehicle, sponsor,
 * sector, deal type, entry year or status, and the ones that are set must all hold. A page
 * applies them to the rows it holds (matchesValueCreationFilters) and sends them to the export,
 * which applies the same rule.
 */
export const valueCreationFilters = z
  .object({
    vehicleId: uuid.optional(),
    sponsorId: uuid.optional(),
    sector: z.string().min(1).optional(),
    dealType: z.string().min(1).optional(),
    /** A calendar year, as four digits. */
    entryYear: z
      .string()
      .regex(/^\d{4}$/)
      .optional(),
    status: valueCreationStatus.optional(),
  })
  .strict();
export type ValueCreationFilters = z.infer<typeof valueCreationFilters>;

/** The export's query: the as-of date and the filters of the view it exports. */
export const valueCreationExportQuery = asOfQuery.extend(valueCreationFilters.shape).strict();

/** Whether a position passes every filter that is set: the one rule the page and the export share. */
export function matchesValueCreationFilters(
  position: Pick<
    ValueCreationPosition,
    'vehicleId' | 'sponsorId' | 'sector' | 'dealType' | 'entryYear' | 'status'
  >,
  filters: ValueCreationFilters,
): boolean {
  return (
    (filters.vehicleId === undefined || position.vehicleId === filters.vehicleId) &&
    (filters.sponsorId === undefined || position.sponsorId === filters.sponsorId) &&
    (filters.sector === undefined || position.sector === filters.sector) &&
    (filters.dealType === undefined || position.dealType === filters.dealType) &&
    (filters.entryYear === undefined || String(position.entryYear) === filters.entryYear) &&
    (filters.status === undefined || position.status === filters.status)
  );
}

/**
 * One point of a position's indexed series: the entry snapshot (every company line at 100) and
 * then each approved quarter on or before the as-of date. EBITDA, EV and equity value are indexed
 * to 100 at entry; `markIndex` is the Locked mark for the quarter per 100 of the capital paid in
 * that the mark holds (docs/08 rule 18.10), so cost reads as 100 on the same axis.
 * Null where a figure is missing or its base is not positive.
 */
export const valueCreationSeriesPoint = z
  .object({
    periodEnd: isoDate,
    isEntry: z.boolean(),
    ebitdaIndex: decimalString.nullable(),
    evIndex: decimalString.nullable(),
    equityValueIndex: decimalString.nullable(),
    markIndex: decimalString.nullable(),
  })
  .strict();
export type ValueCreationSeriesPoint = z.infer<typeof valueCreationSeriesPoint>;

/**
 * Value creation of one position (404 when not visible). `position` is its row of the portfolio
 * view; null, with an empty series, for a deal type these views do not cover.
 */
export const investmentValueCreation = z
  .object({
    asOf: isoDate,
    investmentId: uuid,
    dealType: z.string(),
    /** The position's own currency, which our figures here are in; left out where it is the book's. */
    currency: z.string().optional(),
    position: valueCreationPosition.nullable(),
    series: z.array(valueCreationSeriesPoint),
    calcVersion: z.string(),
  })
  .strict();
export type InvestmentValueCreation = z.infer<typeof investmentValueCreation>;
