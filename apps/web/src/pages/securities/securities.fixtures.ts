import type {
  CapitalStructure,
  PositionSecurities,
  SecurityClassRead,
  SecurityHolding,
  SecurityRight,
  SecurityTerms,
} from '@pb/contracts';
import { SECURITY_TYPE } from '@pb/validation';
import { ID } from '../../test/fixtures.js';

/*
 * Contract-shaped answers about the classes of a made-up company (synthetic data only): a preferred
 * class of ours that is paid first and converts two for one, with common behind it. Each test says
 * what is different about its own.
 */

export const SEC_AS_OF = '2025-03-31';
export const SEC_PATH = `/api/v1/investments/${ID.inv1}/securities`;
export const SALE_PATH = `/api/v1/investments/${ID.inv1}/capital-structure`;

/** The ids of the n-th class, its version and the staged row they came from. */
const idOf = (group: string, n: number): string =>
  `00000000-0000-4000-8000-0000000${group}${String(n).padStart(3, '0')}`;
export const classId = (n: number): string => idOf('5c', n);
export const versionId = (n: number): string => idOf('5e', n);
export const rightId = (n: number): string => idOf('5f', n);

export const NO_SOURCE: NonNullable<SecurityHolding['source']> = {
  documentId: null,
  page: null,
  locator: null,
  note: 'holdings.xlsx, row 5 of Securities',
  intakeRowId: idOf('5a', 1),
  extractionRunId: null,
  promptVersion: null,
  modelId: null,
};

/** A class of which the record holds a name and a day, and no other term. */
export const NO_TERMS: SecurityTerms = {
  effectiveFrom: '2022-03-31',
  nameInDocuments: 'Series B Preferred',
  currency: 'USD',
  votesPerShare: null,
  votesAsConverted: null,
  parValue: null,
  originalIssuePrice: null,
  underlyingClassId: null,
  seniorityRank: null,
  preferenceMultiple: null,
  preferenceBase: null,
  preferenceStatedAmount: null,
  participation: null,
  participationCapMultiple: null,
  participationCapBasis: null,
  minimumMultiple: null,
  minimumReturnRate: null,
  dividendRate: null,
  dividendCumulative: null,
  dividendForm: null,
  dividendElectionDefault: null,
  compounding: null,
  dayCount: null,
  accrualStartDate: null,
  firstCompoundingDate: null,
  accruedInPreference: null,
  pikIssuePrice: null,
  fractionalShareRule: null,
  fractionalPlaces: null,
  convertible: null,
  conversionPrice: null,
  conversionRatioStated: null,
  conversionNumerator: null,
  accruedOnConversion: null,
  conversionPricePlaces: null,
  antiDilution: null,
  antiDilutionCountsPreferred: null,
  antiDilutionCountsOptions: null,
  antiDilutionCountsPool: null,
  antiDilutionCountsWarrants: null,
  exercisePrice: null,
  expiryDate: null,
  participationThreshold: null,
  maturityDate: null,
  saleRepaymentMultiple: null,
  saleConversionPrice: null,
  valuationCap: null,
  discountRate: null,
};

/** What a test says of a class: any of its facts, its terms one by one, and what we hold of it. */
export type ClassGiven = Partial<Omit<SecurityHolding, 'terms' | 'holding' | 'cost'>> & {
  n?: number;
  terms?: Partial<SecurityTerms> | null;
  held?: string | null;
  cost?: Partial<SecurityHolding['cost']>;
};

/** One class on the date, with nothing of it ours and no figure worked out unless it is said. */
export function classOf({
  n = 1,
  terms = {},
  held = '0',
  cost,
  ...given
}: ClassGiven = {}): SecurityHolding {
  const shortName = given.shortName ?? 'Series B Preferred';
  return {
    classId: classId(n),
    shortName,
    securityType: SECURITY_TYPE.preferred,
    versionId: versionId(n),
    version: 1,
    firstVersionId: versionId(n),
    terms: terms === null ? null : { ...NO_TERMS, nameInDocuments: shortName, ...terms },
    statedIn: {},
    settled: [],
    note: null,
    source: NO_SOURCE,
    rights: [],
    count: null,
    ourPart: null,
    holding: { direct: held ?? '0', viaVehicle: '0', lookThrough: '0', held },
    preference: null,
    unpaidSince: null,
    conversion: null,
    ownership: null,
    cost: {
      purchases: [],
      held,
      cost: null,
      averageCost: null,
      reason: 'no_shares_held',
      missing: [],
      ...cost,
    },
    valuePerShare: null,
    value: null,
    valueReason: 'no_locked_mark',
    valueMissing: [],
    valueToCost: null,
    valueToCostReason: 'no_locked_mark',
    ...given,
  };
}

/** What a purchase of a class cost, as the read gives it for the shares held. */
export const boughtAt = (
  shares: string,
  cost: string,
  each: string,
  { times = 1 }: { times?: number } = {},
): SecurityHolding['cost'] => ({
  purchases: Array.from({ length: times }, (_, i) => ({
    key: idOf('5b', i + 1),
    movementDate: '2022-03-31',
    heldVia: 'held_via.direct',
    shares,
    cost,
    pricePaid: each,
    splitFactor: '1',
    restatedShares: shares,
    restatedPrice: each,
  })),
  held: shares,
  cost,
  averageCost: each,
  reason: null,
  missing: [],
});

/** The class of the brief: 1.25 million of ours at 10.00, paid first, or two common for one. */
export const SERIES_B: SecurityHolding = classOf({
  n: 1,
  held: '1250000',
  terms: {
    originalIssuePrice: '10.0000000000',
    seniorityRank: 1,
    preferenceMultiple: '1.000000',
    preferenceBase: 'preference_base.issue_price',
    participation: 'participation.none',
    dividendRate: '0.00000000',
    convertible: true,
    conversionPrice: '5.0000000000',
    conversionNumerator: 'conversion_numerator.issue_price',
    underlyingClassId: classId(2),
    antiDilution: 'anti_dilution.weighted_average',
    votesPerShare: '1.000000',
  },
  settled: [
    { term: 'conversionNumerator', by: 'price_divides_the_issue_price' },
    { term: 'underlyingClassId', by: 'one_common_class' },
  ],
  count: { outstanding: '2000000', countedOn: '2022-03-31' },
  ourPart: '0.625',
  preference: { perShare: '10', accreted: '10', accrued: '0', reason: null, missing: [] },
  conversion: { perUnit: '2', words: '2:1', stated: '2:1', reason: null, missing: [] },
  ownership: {
    outstanding: '2000000',
    ratio: '2',
    asConverted: '4000000',
    fullyDiluted: '4000000',
    ours: '1250000',
    part: '0.25',
  },
  cost: boughtAt('1250000', '12500000', '10'),
});

/** The common behind it: none of ours, six million outstanding. */
export const COMMON: SecurityHolding = classOf({
  n: 2,
  shortName: 'Common',
  securityType: SECURITY_TYPE.common,
  terms: { nameInDocuments: 'Common Stock', votesPerShare: '1.000000' },
  count: { outstanding: '6000000', countedOn: '2022-03-31' },
  ourPart: '0',
  ownership: {
    outstanding: '6000000',
    ratio: '1',
    asConverted: '6000000',
    fullyDiluted: '6000000',
    ours: '0',
    part: '0',
  },
});

export const rightOf = (over: Partial<SecurityRight> & { n?: number } = {}): SecurityRight => {
  const { n = 1, ...given } = over;
  return {
    id: rightId(n),
    version: 1,
    rowVersion: 1,
    rightType: 'right_type.board_seat',
    summary: 'The holders appoint one of five directors.',
    affectsWaterfall: false,
    note: null,
    source: NO_SOURCE,
    ...given,
  };
};

/** One movement of a class of ours: the purchase that the class's cost names, unless it is said. */
export const movementOf = (
  over: Partial<PositionSecurities['movements'][number]> & { n?: number } = {},
): PositionSecurities['movements'][number] => {
  const { n = 1, ...given } = over;
  return {
    id: idOf('5d', n),
    recordKey: idOf('5b', n),
    version: 1,
    rowVersion: 1,
    classId: classId(1),
    movementDate: '2022-03-31',
    movementKind: 'movement_kind.purchase',
    heldVia: 'held_via.direct',
    shares: '1250000',
    cost: '12500000',
    cashFlowId: null,
    capitalEventKey: null,
    source: { ...NO_SOURCE, note: `Opening balance. ${NO_SOURCE.note ?? ''}` },
    ...given,
  };
};

const SAID: PositionSecurities['company'] = {
  complete: true,
  said: {
    complete: true,
    by: { id: ID.user, name: 'Emerson Marchetti' },
    at: '2025-02-10T09:30:00.000Z',
  },
  addedSince: [],
  withoutCount: [],
};

/** What the position holds: the two classes, said to be all the company has. */
export const securitiesFixture = (over: Partial<PositionSecurities> = {}): PositionSecurities => ({
  investmentId: ID.inv1,
  asOf: SEC_AS_OF,
  vehicle: { share: null, asOfDate: null, reason: null, record: null },
  movements: [movementOf()],
  ownership: {
    tableDate: '2022-03-31',
    pool: null,
    asConverted: { total: '10000000', ours: '2500000', ownership: '0.25', reason: null },
    fullyDiluted: { total: null, ours: null, ownership: null, reason: 'term_missing' },
    missing: [],
    notModeled: [],
    findings: [],
  },
  mark: {
    periodEnd: null,
    mark: null,
    impliedValue: null,
    upperEnd: null,
    endless: false,
    reason: 'no_locked_mark',
  },
  company: SAID,
  costApart: null,
  classes: [COMMON, SERIES_B],
  calcVersion: '1.0.0',
  ...over,
});

/** The same company sold for 60 million: Series B converts and shares it with the common. */
export const saleFixture = (over: Partial<CapitalStructure> = {}): CapitalStructure => {
  const none = {
    periodEnd: null,
    ev: null,
    netDebt: null,
    value: null,
    reason: 'no_reported_value' as const,
    waterfall: null,
  };
  const paid = (value: string, price: string, b: string, common: string, converted: boolean) => ({
    value,
    price,
    classes: [
      {
        classId: classId(1),
        converted,
        payout: b,
        perUnit: converted ? String(Number(price) * 2) : String(Number(b) / 2_000_000),
        ourPayout: String(Number(b) * 0.625),
      },
      {
        classId: classId(2),
        converted: false,
        payout: common,
        perUnit: price,
        ourPayout: '0',
      },
    ],
    ourPayout: String(Number(b) * 0.625),
  });
  return {
    investmentId: ID.inv1,
    asOf: SEC_AS_OF,
    table: null,
    outstanding: {
      complete: true,
      pool: null,
      classes: [
        { classId: classId(1), outstanding: '2000000' },
        { classId: classId(2), outstanding: '6000000' },
      ],
      reason: null,
      missing: [],
      poolMissing: [],
      findings: [],
    },
    stack: [
      {
        classId: classId(1),
        securityType: SECURITY_TYPE.preferred,
        role: 'claim',
        units: '2000000',
        ours: '1250000',
        rank: 1,
        claim: '10',
        claimTotal: '20000000',
        participation: 'participation.none',
        capBasis: null,
        cap: null,
        ratio: '2',
        convertible: true,
        kept: null,
        strike: null,
      },
      {
        classId: classId(2),
        securityType: SECURITY_TYPE.common,
        role: 'residual',
        units: '6000000',
        ours: '0',
        rank: null,
        claim: null,
        claimTotal: null,
        participation: null,
        capBasis: null,
        cap: null,
        ratio: null,
        convertible: false,
        kept: null,
        strike: null,
      },
    ],
    notBegun: [],
    tableDate: '2022-03-31',
    missing: [],
    notModeled: [],
    rightsNotModeled: [],
    findings: [],
    reason: null,
    curve: {
      points: [
        {
          ...paid('0', '0', '0', '0', false),
          changes: [{ code: 'start', classId: null, rank: null }],
        },
        {
          ...paid('20000000', '0', '20000000', '0', false),
          changes: [
            { code: 'rank_whole', classId: null, rank: 1 },
            { code: 'residual_starts', classId: null, rank: null },
          ],
        },
        {
          ...paid('50000000', '5', '20000000', '30000000', false),
          changes: [{ code: 'converts_above', classId: classId(1), rank: null }],
        },
        {
          ...paid('62500000', '6.25', '25000000', '37500000', true),
          changes: [{ code: 'end', classId: null, rank: null }],
        },
      ],
      oursReason: null,
      reason: null,
    },
    company: SAID,
    rights: { leftOut: false, changing: [] },
    sale: {
      value: '60000000',
      from: 'reported',
      waterfall: {
        price: '6',
        residual: '60000000',
        converted: [classId(1)],
        classes: [
          {
            classId: classId(1),
            securityType: SECURITY_TYPE.preferred,
            role: 'claim',
            units: '2000000',
            rank: 1,
            claim: '10',
            ratio: '2',
            strike: null,
            convertsAbove: '5',
            sharesUpTo: null,
            converted: true,
            claimPaid: '0',
            shared: '24000000',
            payout: '24000000',
            perUnit: '12',
            ours: '1250000',
            ourPayout: '15000000',
          },
          {
            classId: classId(2),
            securityType: SECURITY_TYPE.common,
            role: 'residual',
            units: '6000000',
            rank: null,
            claim: null,
            ratio: null,
            strike: null,
            convertsAbove: null,
            sharesUpTo: null,
            converted: false,
            claimPaid: '0',
            shared: '36000000',
            payout: '36000000',
            perUnit: '6',
            ours: '0',
            ourPayout: '0',
          },
        ],
        ourPayout: '15000000',
        oursReason: null,
        reason: null,
      },
      cost: '12500000',
      multiple: '1.2',
      multipleReason: null,
    },
    reported: {
      ...none,
      periodEnd: '2024-12-31',
      ev: '75000000',
      netDebt: '15000000',
      value: '60000000',
      reason: null,
    },
    mark: {
      periodEnd: null,
      mark: null,
      impliedValue: null,
      upperEnd: null,
      endless: false,
      reason: 'no_locked_mark',
      atImplied: null,
      atUpperEnd: null,
    },
    calcVersion: '1.0.0',
    ...over,
  };
};

const OPS_ONE = { id: ID.user, name: 'Sample Operations One' };
const APPROVED_AT = '2026-01-05T09:00:00.000Z';

/** Who, when and why, as every version of a record says it: entered and approved by one person. */
const lineOf = (id: string) => ({
  id,
  version: 1,
  rowVersion: 1,
  state: 'Current' as const,
  revisionReason: null,
  withdrawnReason: null,
  source: NO_SOURCE,
  enteredBy: OPS_ONE,
  changedBy: [],
  approvedBy: OPS_ONE,
  approvedAt: APPROVED_AT,
  note: null,
});

type ClassVersion = SecurityClassRead['versions'][number];
type RightVersion = SecurityClassRead['rights'][number];

/** One version of a class's terms, with what that version states and nothing else. */
export const versionOf = ({
  n = 1,
  terms = {},
  ...given
}: Partial<Omit<ClassVersion, 'terms'>> & {
  n?: number;
  terms?: Partial<SecurityTerms>;
}): ClassVersion => ({ ...lineOf(versionId(n)), terms: { ...NO_TERMS, ...terms }, ...given });

/** One version of a right; the versions of one right share its key. */
export const rightVersionOf = ({
  n = 1,
  key = 1,
  ...given
}: Partial<RightVersion> & { n?: number; key?: number } = {}): RightVersion => ({
  ...lineOf(rightId(n)),
  recordKey: idOf('5d', key),
  rightType: 'right_type.board_seat',
  summary: 'The holders appoint one of five directors.',
  affectsWaterfall: false,
  ...given,
});

/** Everything recorded of the preferred class: one version of its terms, and no right. */
export const historyFixture = (over: Partial<SecurityClassRead> = {}): SecurityClassRead => ({
  id: classId(1),
  investmentId: ID.inv1,
  shortName: 'Series B Preferred',
  securityType: SECURITY_TYPE.preferred,
  versions: [versionOf({ terms: { originalIssuePrice: '10' } })],
  rights: [],
  ...over,
});
