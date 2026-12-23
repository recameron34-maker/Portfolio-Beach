import { z } from 'zod';
import {
  COST_REASONS,
  LACKING_RECORDS,
  MARK_REASONS,
  OWNERSHIP_REASONS,
  PAYOFF_CHANGES,
  SECURITIES_FINDINGS,
  SHARES_REASONS,
  SECURITIES_TERMS,
  SECURITIES_TERM_REASONS,
  TIE_OUT_REASONS,
  WATERFALL_REASONS,
  WATERFALL_ROLES,
  ZERO,
} from '@pb/calc';
import type { Decimal, WaterfallAllocation } from '@pb/calc';
import { decimalString, isoDate, person, uuid } from './schemas.js';

/*
 * The reads of the securities a position holds in its company (decision 0035, slice S9; docs/08
 * section 15). Every figure is worked out at read time by the rules of @pb/calc from the Current
 * records entered through the position (D8, D21), and travels as a decimal string at ten places,
 * or null beside the first reason the rule gives. A read answers one position: none totals our
 * holdings in a company across positions. A record's own terms travel as the record holds them.
 */

/** A figure as it travels: a decimal string held to ten places. */
const figure = decimalString;
/** A figure the answer may not give: null beside its reason. */
const maybe = decimalString.nullable();
/** A taxonomy code of the record (`docs/03`, the sixteen domains of decision 0035). */
const code = z.string().nullable();

/** A securities term a rule found missing, named as the record's column in camel case. */
export const securitiesTerm = z.enum(SECURITIES_TERMS);

/** A record that lacks terms a rule needs: a table by its date, an event by its key, a class by its id. */
export const recordLacking = z.object({
  record: z.enum(LACKING_RECORDS),
  key: z.string(),
  terms: z.array(securitiesTerm),
});
export type RecordLackingRead = z.infer<typeof recordLacking>;

/** Something a record states that cannot be right; the answer is still given beside it (rule 15.5). */
export const securitiesFinding = z.object({
  code: z.enum(SECURITIES_FINDINGS),
  classId: uuid.nullable(),
  eventKey: z.string().nullable(),
  shares: maybe,
});

/**
 * Every term of one version of a class as the record holds it (decision 0035, section 4): null
 * is a term the documents did not give, never a usual value.
 */
export const securityTerms = z.object({
  effectiveFrom: isoDate,
  nameInDocuments: z.string(),
  currency: z.string(),
  votesPerShare: maybe,
  votesAsConverted: z.boolean().nullable(),
  parValue: maybe,
  originalIssuePrice: maybe,
  underlyingClassId: uuid.nullable(),
  seniorityRank: z.number().int().nullable(),
  preferenceMultiple: maybe,
  preferenceBase: code,
  preferenceStatedAmount: maybe,
  participation: code,
  participationCapMultiple: maybe,
  participationCapBasis: code,
  minimumMultiple: maybe,
  minimumReturnRate: maybe,
  dividendRate: maybe,
  dividendCumulative: z.boolean().nullable(),
  dividendForm: code,
  dividendElectionDefault: code,
  compounding: code,
  dayCount: code,
  accrualStartDate: isoDate.nullable(),
  firstCompoundingDate: isoDate.nullable(),
  accruedInPreference: z.boolean().nullable(),
  pikIssuePrice: maybe,
  fractionalShareRule: code,
  fractionalPlaces: z.number().int().nullable(),
  convertible: z.boolean().nullable(),
  conversionPrice: maybe,
  conversionRatioStated: maybe,
  conversionNumerator: code,
  accruedOnConversion: code,
  conversionPricePlaces: z.number().int().nullable(),
  antiDilution: code,
  antiDilutionCountsPreferred: z.boolean().nullable(),
  antiDilutionCountsOptions: z.boolean().nullable(),
  antiDilutionCountsPool: z.boolean().nullable(),
  antiDilutionCountsWarrants: z.boolean().nullable(),
  exercisePrice: maybe,
  expiryDate: isoDate.nullable(),
  participationThreshold: maybe,
  maturityDate: isoDate.nullable(),
  saleRepaymentMultiple: maybe,
  saleConversionPrice: maybe,
  /** Shown only: no rule reads it. */
  valuationCap: maybe,
  /** Shown only: no rule reads it. */
  discountRate: maybe,
});
export type SecurityTerms = z.infer<typeof securityTerms>;

/**
 * Why a term that no record states is known all the same: the record's other words settle it by a
 * written rule (docs/08 section 15, "What the words of a record settle"). Nothing else is ever
 * read in place of a term that was not given.
 */
export const SETTLED_BY = [
  /** The dividend accrues to the preference, so what has accrued is paid with it. */
  'accrues_to_the_preference',
  /** The preference is on the issue price and what has accrued. */
  'preference_holds_accrued',
  /** The dividend does not carry forward, so none is owed. */
  'not_cumulative',
  /** A class with a conversion price, a ratio or a class to convert into converts. */
  'has_conversion_terms',
  /** The one class of common on record. */
  'one_common_class',
  /** A ratio is that amount over the price, so with it the price is known at which what has accrued converts. */
  'ratio_gives_the_price',
  /** A conversion price divides the issue price, or the stated amount a preference is on. */
  'price_divides_the_issue_price',
  'price_divides_the_stated_amount',
  /** The preference of a note is what it is repaid in a sale; its conversion price is the one of a sale. */
  'note_repaid_at_its_preference',
  'note_converts_at_its_price',
  /** The one class with a claim comes first, for no other does. */
  'only_claim',
  /** The exercise price of a profits interest is what a share is paid before it takes anything. */
  'threshold_as_exercise_price',
] as const;
export type SettledBy = (typeof SETTLED_BY)[number];
export const settledTerm = z.object({
  term: securityTerms.keyof(),
  by: z.enum(SETTLED_BY),
});
export type SettledTerm = z.infer<typeof settledTerm>;

/**
 * Whether the classes on record, with their counts, are the whole company: what ownership and a
 * sale need beside the terms (rules 15.6 to 15.9).
 */
export const companyClasses = z.object({
  /** True while a person's word that these are all the classes holds: none was added since. */
  complete: z.boolean(),
  /** The latest word on it, with who gave it and when; null when nobody has. */
  said: z.object({ complete: z.boolean(), by: person, at: z.string() }).nullable(),
  /** The classes added since that word. */
  addedSince: z.array(uuid),
  /**
   * The classes in effect on the date whose shares outstanding are not on record by then: nobody
   * counted them, or their count is from before a dividend that was paid to us in more of them.
   */
  withoutCount: z.array(uuid),
});
export type CompanyClasses = z.infer<typeof companyClasses>;

/** What the records of a stack leave out of a waterfall, a curve or a mark, beside the answer. */
const stackNotes = {
  /** The date of the Current table rolled to the date; null when none is on or before it. */
  tableDate: isoDate.nullable(),
  missing: z.array(recordLacking),
  /** The classes no rule models, and those with a Current right that changes the waterfall. */
  notModeled: z.array(uuid),
  rightsNotModeled: z.array(uuid),
  findings: z.array(securitiesFinding),
};

/** What one class is paid at a company value (rule 15.7). */
export const waterfallClassPayout = z.object({
  classId: uuid,
  securityType: z.string().nullable(),
  role: z.enum(WATERFALL_ROLES),
  units: figure,
  rank: z.number().int().nullable(),
  claim: maybe,
  ratio: maybe,
  strike: maybe,
  convertsAbove: maybe,
  sharesUpTo: maybe,
  converted: z.boolean(),
  claimPaid: figure,
  shared: figure,
  payout: figure,
  perUnit: figure,
  ours: maybe,
  ourPayout: maybe,
});

/** The waterfall at one company value (rule 15.7): the price per common share and who is paid what. */
export const waterfallAllocation = z.object({
  price: maybe,
  residual: maybe,
  /** The classes converted, in the order they converted. */
  converted: z.array(uuid),
  classes: z.array(waterfallClassPayout),
  ourPayout: maybe,
  oursReason: z.enum(['no_vehicle_share']).nullable(),
  reason: z.enum(WATERFALL_REASONS).nullable(),
});
export type WaterfallAllocationRead = z.infer<typeof waterfallAllocation>;

/** One breakpoint of the payoff curve (rule 15.8): what changes there and who is paid what. */
export const payoffPoint = z.object({
  value: figure,
  price: figure,
  changes: z.array(
    z.object({
      code: z.enum(PAYOFF_CHANGES),
      classId: uuid.nullable(),
      rank: z.number().int().nullable(),
    }),
  ),
  classes: z.array(
    z.object({
      classId: uuid,
      converted: z.boolean(),
      payout: figure,
      perUnit: figure,
      ourPayout: maybe,
    }),
  ),
  ourPayout: maybe,
});

/** Rule 15.8 for a position on a date: every breakpoint of the stack it records, then the end point. */
export const securitiesPayoff = z.object({
  investmentId: uuid,
  asOf: isoDate,
  /** `securities.payoffCurve.reach` of config/securities.json. */
  reach: decimalString,
  ...stackNotes,
  points: z.array(payoffPoint),
  oursReason: z.enum(['no_vehicle_share']).nullable(),
  reason: z.enum(WATERFALL_REASONS).nullable(),
  calcVersion: z.string(),
});
export type SecuritiesPayoff = z.infer<typeof securitiesPayoff>;

/**
 * The period end of a Locked mark: a calendar quarter end names the Locked mark that reports for
 * that quarter (within the quarter-end tolerance of docs/08 section 5), any other date the mark of
 * that day; the latest Locked one on or before today when none is named.
 */
export const securitiesAtMarkQuery = z.object({ periodEnd: isoDate.optional() }).strict();

/**
 * Rule 15.9 for a position: the company value its Locked mark implies, the waterfall there (the
 * value per share of every class), and the mark against the waterfall at the position's own
 * reported company value for the same period (approved quarterly ev less net debt). A difference
 * outside the tolerance is shown, never adjusted.
 */
export const securitiesAtMark = z.object({
  investmentId: uuid,
  /**
   * The period end read: the Locked mark's, or the one named when it has no Locked mark; null
   * when none is named and the position has no Locked mark on or before today.
   */
  periodEnd: isoDate.nullable(),
  /**
   * The approved quarterly figures that report for the same quarter as that period end (within the
   * quarter-end tolerance, never an entry snapshot), as recorded; null when none is recorded.
   */
  ev: maybe,
  netDebt: maybe,
  /** `securities.tieOut` of config/securities.json. */
  tolerancePct: decimalString,
  toleranceUsd: decimalString,
  ...stackNotes,
  mark: maybe,
  impliedValue: maybe,
  /** Where a level stretch at the mark ends; null for one value and for a stretch that never ends. */
  upperEnd: maybe,
  endless: z.boolean(),
  atImplied: waterfallAllocation.nullable(),
  atUpperEnd: waterfallAllocation.nullable(),
  reason: z.enum(MARK_REASONS).nullable(),
  reportedValue: maybe,
  atReported: waterfallAllocation.nullable(),
  difference: maybe,
  differenceOfMark: maybe,
  tolerance: maybe,
  ties: z.boolean().nullable(),
  tieOutReason: z.enum(TIE_OUT_REASONS).nullable(),
  calcVersion: z.string(),
});
export type SecuritiesAtMark = z.infer<typeof securitiesAtMark>;

/** One measure of ownership (rule 15.6): its total, our units in it and our fraction, or its reason. */
const ownershipMeasure = z.object({
  total: maybe,
  ours: maybe,
  ownership: maybe,
  reason: z.enum(OWNERSHIP_REASONS).nullable(),
});

/** One purchase of a class: what it cost a share, then and in the shares of the date (rule 15.10). */
const purchasePrice = z.object({
  key: uuid,
  movementDate: isoDate,
  heldVia: z.string(),
  shares: figure,
  /** Null when the source does not say what the shares cost. */
  cost: maybe,
  pricePaid: maybe,
  splitFactor: maybe,
  restatedShares: maybe,
  restatedPrice: maybe,
});

/**
 * Where a record was read (SEC-9.4): the document and page, or the note, and the staged row and
 * the reading of a term document that brought it.
 */
const recordSource = z.object({
  documentId: uuid.nullable(),
  page: z.number().int().nullable(),
  locator: z.string().nullable(),
  note: z.string().nullable(),
  intakeRowId: uuid,
  extractionRunId: uuid.nullable(),
  promptVersion: z.string().nullable(),
  modelId: z.string().nullable(),
});

/**
 * A Current movement of our holding (rule 15.5) as recorded: what moved, when and how it is held,
 * its cash flow and company event, and where it was read. `recordKey` is the key a purchase of
 * `cost.purchases` names; `rowVersion` is the tag a change sends back as If-Match (docs/17 section 3).
 */
export const holdingMovementRead = z.object({
  id: uuid,
  recordKey: uuid,
  version: z.number().int(),
  rowVersion: z.number().int(),
  classId: uuid,
  movementDate: isoDate,
  movementKind: z.string(),
  heldVia: z.string(),
  shares: decimalString,
  /** Null when the source does not say what the shares cost. */
  cost: maybe,
  cashFlowId: uuid.nullable(),
  capitalEventKey: uuid.nullable(),
  source: recordSource,
});
export type HoldingMovementRead = z.infer<typeof holdingMovementRead>;

/**
 * A Current right of a class, in plain words (D3). It is a record of its own: a change to it leaves
 * the terms of its class as they are (decision 0041, D21).
 */
export const securityRight = z.object({
  id: uuid,
  version: z.number().int(),
  /** The tag a change sends back as If-Match (docs/17 section 3). */
  rowVersion: z.number().int(),
  rightType: z.string(),
  summary: z.string(),
  /**
   * Whether it changes who gets what in a sale of the company: then the terms alone do not say what
   * is paid. Null when nobody has said, and then it is read as one that does.
   */
  affectsWaterfall: z.boolean().nullable(),
  /** What the person who recorded it noted beside it. */
  note: z.string().nullable(),
  source: recordSource,
});
export type SecurityRight = z.infer<typeof securityRight>;

/** One class recorded through the position, with our holding of it and its figures on the date. */
export const securityHolding = z.object({
  classId: uuid,
  shortName: z.string(),
  securityType: z.string(),
  /** The Current version in effect on the date; null when none is in effect yet. */
  versionId: uuid.nullable(),
  version: z.number().int().nullable(),
  /**
   * The first Current version. A term that no version states is given there: what is stated holds
   * from its day on, so given later it would still be missing before.
   */
  firstVersionId: uuid,
  /**
   * The terms in effect on the date: what the version states, else what an earlier one stated, for
   * a term a version leaves out is as it was. Null is a term nobody gave.
   */
  terms: securityTerms.nullable(),
  /** The version each term was stated in, by term; one that is given and not here is settled. */
  statedIn: z.record(z.string(), uuid),
  /** The terms no record states and its other words settle, each with why. */
  settled: z.array(settledTerm),
  /** What the person who recorded the version in effect noted beside it, and where it was read. */
  note: z.string().nullable(),
  source: recordSource.nullable(),
  /** The Current rights of the class, whatever the date. */
  rights: z.array(securityRight),
  /** All shares of the class on the date, and the day they were counted; null with no count by then. */
  count: z.object({ outstanding: figure, countedOn: isoDate }).nullable(),
  /** Our part of the class: our shares over all of them. */
  ourPart: maybe,
  /** Rule 15.5: our shares held directly, the vehicle's shares, and our part of them. */
  holding: z.object({ direct: figure, viaVehicle: figure, lookThrough: maybe, held: maybe }),
  /** Rule 15.1, for a preferred class: the preference a share, its accreted amount and what has accrued. */
  preference: z
    .object({
      perShare: maybe,
      accreted: maybe,
      accrued: maybe,
      reason: z.enum(SECURITIES_TERM_REASONS).nullable(),
      missing: z.array(recordLacking),
    })
    .nullable(),
  /**
   * The day since which a dividend or an interest that is paid in cash counts as still owed, for
   * want of a payment on record (docs/08 section 15). Null where none of it does, and while the
   * first payment may still be to come. It defaults to null on parse so answers recorded before
   * the field existed still read.
   */
  unpaidSince: isoDate.nullable().default(null),
  /** Common shares a unit converts into (rules 15.3 and 15.6), for a class that may convert. */
  conversion: z
    .object({
      perUnit: maybe,
      /** "2:1" when whole, four decimals otherwise. */
      words: z.string().nullable(),
      /** The same before anything accrued converts with the shares: the ratio the terms state. */
      stated: z.string().nullable(),
      reason: z.enum(['term_missing', 'instrument_not_modeled']).nullable(),
      missing: z.array(recordLacking),
    })
    .nullable(),
  /**
   * Rule 15.6: the class's count rolled to the date, what the whole class counts for in each
   * measure, and our units of it; null when the roll gives the class no count.
   */
  ownership: z
    .object({
      outstanding: figure,
      ratio: maybe,
      asConverted: maybe,
      fullyDiluted: maybe,
      ours: maybe,
      /** Our part of the company, as converted, that comes with this class: the parts add up to the position's. */
      part: maybe,
    })
    .nullable(),
  /**
   * Rule 15.10: each purchase, our shares and their cost, and the average cost of a share held.
   * `cost_not_recorded` when a change to our shares does not say what it cost.
   */
  cost: z.object({
    purchases: z.array(purchasePrice),
    held: maybe,
    cost: maybe,
    averageCost: maybe,
    reason: z.enum([...COST_REASONS, 'cost_not_recorded']).nullable(),
    missing: z.array(recordLacking),
  }),
  /**
   * Rule 15.9 at the latest Locked mark on or before the date: the value of a share of the class
   * at the company value the mark implies (the lower end of a range), and our payout of the class
   * there, our part of the mark, on what we held at its period end (a class the mark's stack
   * leaves out is paid nothing). `valueReason` is the mark's reason when it gives no value, or
   * `term_missing` for a class whose terms take effect only after the mark's period end.
   */
  valuePerShare: maybe,
  value: maybe,
  valueReason: z.enum(MARK_REASONS).nullable(),
  /**
   * What the value lacks, record by record, beside `stack_incomplete` or `term_missing`: what the
   * stack at the mark lacks, or the class itself when its terms take effect after the mark.
   */
  valueMissing: z.array(recordLacking),
  /** Rule 15.10: the value of a share at the mark over the average cost of a share held. */
  valueToCost: maybe,
  /** 15.10's own reasons first (`no_cost` among them), then the mark's, as the rule orders them. */
  valueToCostReason: z.enum([...MARK_REASONS, 'no_cost', 'cost_not_recorded']).nullable(),
});
export type SecurityHolding = z.infer<typeof securityHolding>;

/** GET /investments/{id}/securities: what the position holds, class by class, on a date. */
export const positionSecurities = z.object({
  investmentId: uuid,
  asOf: isoDate,
  /**
   * Our share of the vehicle we hold through, the latest on or before the date (rule 15.5), and
   * the record it was read from, with its source; null when no share is on record by then.
   */
  vehicle: z.object({
    share: maybe,
    asOfDate: isoDate.nullable(),
    reason: z.enum(['no_vehicle_share']).nullable(),
    record: z
      .object({
        id: uuid,
        recordKey: uuid,
        version: z.number().int(),
        rowVersion: z.number().int(),
        source: recordSource,
      })
      .nullable(),
  }),
  /** Every Current movement on or before the date, oldest first: the ones the figures read. */
  movements: z.array(holdingMovementRead),
  /** Rule 15.6 for the stack the position records: both measures, each with its own reason. */
  ownership: z.object({
    tableDate: isoDate.nullable(),
    pool: maybe,
    asConverted: ownershipMeasure,
    fullyDiluted: ownershipMeasure,
    missing: z.array(recordLacking),
    notModeled: z.array(uuid),
    findings: z.array(securitiesFinding),
  }),
  /** The latest Locked mark on or before the date, and the company value it implies (rule 15.9). */
  mark: z.object({
    periodEnd: isoDate.nullable(),
    mark: maybe,
    impliedValue: maybe,
    upperEnd: maybe,
    endless: z.boolean(),
    reason: z.enum(MARK_REASONS).nullable(),
  }),
  company: companyClasses,
  /**
   * What our shares of the classes cost in all, and what the position has at cost by its own record,
   * while the two are more than 2% apart: a class, a purchase or a cost is then missing, or one of
   * them is wrong (docs/08 rule 15.10). `statedOn` is the day of the schedule or the capital account
   * that says it; null where it is what was paid in. Null while they agree, or while one of them is
   * not known. It defaults to null on parse so answers recorded before the field existed still read.
   */
  costApart: z
    .object({
      classes: figure,
      onRecord: figure,
      statedOn: isoDate.nullable(),
    })
    .strict()
    .nullable()
    .default(null),
  classes: z.array(securityHolding),
  calcVersion: z.string(),
});
export type PositionSecurities = z.infer<typeof positionSecurities>;

/** A line of a capitalization table as recorded: the count of a class and, where given, who holds it. */
const capitalTableLine = z.object({
  classId: uuid,
  outstanding: decimalString,
  heldBySponsor: maybe,
  heldByManagement: maybe,
  heldByCoInvestors: maybe,
  heldByOthers: maybe,
});

/** One class of the stack as rule 15.7 reads it on the date. */
export const stackClass = z.object({
  classId: uuid,
  securityType: z.string().nullable(),
  role: z.enum(WATERFALL_ROLES),
  units: figure,
  ours: maybe,
  rank: z.number().int().nullable(),
  /** What a unit of a claim is owed, and what the class is owed in all (its preference total). */
  claim: maybe,
  claimTotal: maybe,
  participation: code,
  capBasis: code,
  cap: maybe,
  ratio: maybe,
  convertible: z.boolean(),
  kept: maybe,
  strike: maybe,
});

/**
 * GET /investments/{id}/capital-structure: the company's capital structure as recorded through the
 * position (D21) on a date. The waterfall at the reported company value is read on the stack of
 * that quarter's end, and the one at the mark on the stack of the mark's period end (rule 15.9).
 */
export const capitalStructure = z.object({
  investmentId: uuid,
  asOf: isoDate,
  /** The Current table on or before the date, as recorded; null when there is none. */
  table: z
    .object({
      id: uuid,
      version: z.number().int(),
      rowVersion: z.number().int(),
      asOfDate: isoDate,
      isComplete: z.boolean(),
      reservedUnissuedOptions: maybe,
      lines: z.array(capitalTableLine),
    })
    .nullable(),
  /**
   * That table rolled to the date by the events after it (rule 15.5): each class's count and the
   * pool, with what stops the count (`missing`) and what leaves the pool unknown (`poolMissing`).
   */
  outstanding: z.object({
    complete: z.boolean().nullable(),
    pool: maybe,
    classes: z.array(z.object({ classId: uuid, outstanding: figure })),
    reason: z.enum(SHARES_REASONS).nullable(),
    missing: z.array(recordLacking),
    poolMissing: z.array(recordLacking),
    findings: z.array(securitiesFinding),
  }),
  /**
   * The stack the waterfall reads, most senior first (the claims by rank, then the residual, then
   * the classes over it); empty when it gives none, and then `reason` and `missing` say why.
   */
  stack: z.array(stackClass),
  /**
   * The classes whose first terms start after the date: on it none of them is counted or asked for,
   * so a sale pays the others as if they were not there. It defaults to none on parse so answers
   * recorded before the field existed still read.
   */
  notBegun: z.array(uuid).default([]),
  ...stackNotes,
  reason: z.enum(WATERFALL_REASONS).nullable(),
  /** The payoff curve of the stack (rule 15.8): every breakpoint, then the end point, or none beside its reason. */
  curve: z.object({
    points: z.array(payoffPoint),
    oursReason: z.enum(['no_vehicle_share']).nullable(),
    reason: z.enum(WATERFALL_REASONS).nullable(),
  }),
  company: companyClasses,
  /**
   * The rights that change who is paid what, or of which nobody has said: no rule models one, so
   * each stops every waterfall of the answer, unless the answer was asked for on the terms alone.
   */
  rights: z.object({ leftOut: z.boolean(), changing: z.array(uuid) }),
  /**
   * A sale of the company on the date: the value asked for, else where a look starts (the reported
   * company value, or without one the value the mark implies), what each class is paid there with
   * everything accrued to the date, and what we receive over what our shares cost.
   */
  sale: z.object({
    value: maybe,
    /** Where the value comes from; null when there is none to start from. */
    from: z.enum(['asked', 'reported', 'mark']).nullable(),
    waterfall: waterfallAllocation.nullable(),
    cost: maybe,
    multiple: maybe,
    /** Why there is no multiple beside a waterfall that is there. */
    multipleReason: z.enum(['no_cost', 'cost_not_recorded', 'no_vehicle_share']).nullable(),
  }),
  /** The latest approved quarter on or before the date, never an entry snapshot, and the waterfall at its value. */
  reported: z.object({
    periodEnd: isoDate.nullable(),
    ev: maybe,
    netDebt: maybe,
    value: maybe,
    reason: z.enum(['no_reported_value']).nullable(),
    waterfall: waterfallAllocation.nullable(),
  }),
  /** The latest Locked mark on or before the date, the company value it implies and the waterfall there. */
  mark: z.object({
    periodEnd: isoDate.nullable(),
    mark: maybe,
    impliedValue: maybe,
    upperEnd: maybe,
    endless: z.boolean(),
    reason: z.enum(MARK_REASONS).nullable(),
    atImplied: waterfallAllocation.nullable(),
    atUpperEnd: waterfallAllocation.nullable(),
  }),
  calcVersion: z.string(),
});
export type CapitalStructure = z.infer<typeof capitalStructure>;

/**
 * What a sale brings us over what our shares cost, or why there is no such figure beside a
 * waterfall that is there. The API works by it, and the demo for a value somebody types.
 */
export function saleMultiple(
  { ourPayout, oursReason }: Pick<WaterfallAllocation, 'ourPayout' | 'oursReason'>,
  cost: Decimal | null,
): {
  multiple: Decimal | null;
  multipleReason: CapitalStructure['sale']['multipleReason'];
} {
  if (ourPayout === null)
    return { multiple: null, multipleReason: oursReason ?? 'no_vehicle_share' };
  if (cost === null) return { multiple: null, multipleReason: 'cost_not_recorded' };
  if (cost.lte(ZERO)) return { multiple: null, multipleReason: 'no_cost' };
  return { multiple: ourPayout.div(cost), multipleReason: null };
}

/** What every version of a securities record says of itself: its state, and who entered, changed and approved it, when and why. */
const versionLine = {
  id: uuid,
  version: z.number().int(),
  /** The record's row version, the tag a change sends back as If-Match (docs/17 section 3). */
  rowVersion: z.number().int(),
  state: z.enum(['Current', 'Superseded', 'Withdrawn']),
  revisionReason: z.string().nullable(),
  withdrawnReason: z.string().nullable(),
  /** Where it was read: the document and page, and the intake row and reading that brought it. */
  source: recordSource,
  enteredBy: person,
  changedBy: z.array(person),
  approvedBy: person,
  approvedAt: z.string(),
};

/** One version of a class's terms, as that version states them. */
export const securityClassVersionRead = z.object({
  ...versionLine,
  note: z.string().nullable(),
  terms: securityTerms,
});

/** One version of a right of a class; the versions of one right share its key. */
export const securityRightVersionRead = z.object({
  ...versionLine,
  recordKey: uuid,
  rightType: z.string(),
  summary: z.string(),
  affectsWaterfall: z.boolean().nullable(),
  note: z.string().nullable(),
});

/** GET /security-classes/{id}: every version of a class and of its rights, oldest first. */
export const securityClassRead = z.object({
  id: uuid,
  investmentId: uuid,
  shortName: z.string(),
  securityType: z.string(),
  versions: z.array(securityClassVersionRead),
  rights: z.array(securityRightVersionRead),
});
export type SecurityClassRead = z.infer<typeof securityClassRead>;

/**
 * The date a capital structure is read on, the company value to see a sale at (the reported one when
 * none is asked for), and whether to leave out the rights that change who is paid what.
 */
export const capitalStructureQuery = z
  .object({
    asOf: isoDate.optional(),
    /** Dollars, cents at most, below a quadrillion. */
    value: z
      .string()
      .regex(/^\d{1,15}(\.\d{1,2})?$/)
      .optional(),
    withoutRights: z.enum(['true', 'false']).optional(),
  })
  .strict();

/**
 * A person's word on whether the classes on record are all the company has. It names the classes
 * they saw, so a class added since is never covered by it.
 */
export const classListBody = z
  .object({ complete: z.boolean(), classIds: z.array(uuid).min(1).max(200) })
  .strict();
export type ClassListBody = z.infer<typeof classListBody>;
