import type {
  AnalyticsSummary,
  EntryCohort,
  ExposureBucket,
  InvestmentSummary,
  PacingExposureLine,
  PacingVehicle,
  ValueCreationPosition,
} from '@pb/contracts';
import { noRateWords } from '../../lib/currency-words.js';
import { labelOf } from '../../lib/format.js';
import { headOfficeText, whyUnplaced } from '../../lib/head-office.js';
import { statusWord } from '../../lib/position-file.js';
import { inOneCurrency, irrValue, NOT_CALCULABLE_BECAUSE } from '../../lib/table-file.js';
import type { FileColumn, FileColumns } from '../../lib/table-file.js';
import { entryDay, owedOn, stillOwed } from '../../lib/value-words.js';
import { gainReason } from './value-creation.js';

/* The tables of the analytics tabs as columns (decision 0041, D31), in the words of the page. */

type YearOfFlows = AnalyticsSummary['flowsByYear'][number];

/** Why a figure over some years is open: an exchange rate no payment of another currency has (docs/08 section 19). */
export const yearsWaitFor = (years: readonly YearOfFlows[]): string | undefined => {
  const missing = years.flatMap((y) => y.ratesMissing ?? []);
  return missing.length === 0 ? undefined : noRateWords(missing);
};

/** The years, with why one of them is open: its own payments wait for a rate, or those before it. */
export const cashYears = (years: readonly YearOfFlows[]): readonly FileColumn<YearOfFlows>[] => [
  ['Year', 'year', (y) => y.period],
  ['Contributions', 'money', (y) => y.contributions],
  ['Distributions', 'money', (y) => y.distributions],
  ['Net', 'money', (y) => y.net],
  ['Cumulative net', 'money', (y) => y.cumulativeNet],
  ...(yearsWaitFor(years) === undefined
    ? []
    : ([
        [NOT_CALCULABLE_BECAUSE, 'text', (y) => yearsWaitFor(years.slice(0, years.indexOf(y) + 1))],
      ] satisfies FileColumn<YearOfFlows>[])),
];

/**
 * The buckets of one cut; beside a sum over some of a bucket's positions, how many it leaves out,
 * and for want of what. The want of an exchange rate has a column only where there is one.
 */
export const bucketColumns =
  (cut: string): FileColumns<ExposureBucket> =>
  (buckets) => {
    const withoutRate = (
      heading: string,
      of: 'withoutRate' | 'investedWithoutRate',
    ): readonly FileColumn<ExposureBucket>[] =>
      buckets.some((b) => b[of]) ? [[heading, 'count', (b) => b[of] ?? 0]] : [];
    return [
      [cut, 'text', (b) => b.label],
      ['Positions', 'count', (b) => b.count],
      ['Invested', 'money', (b) => b.invested],
      ['Without payments on record', 'count', (b) => b.withoutPayments],
      ...withoutRate('Without an exchange rate for a payment', 'investedWithoutRate'),
      ['NAV', 'money', (b) => b.nav],
      ['Without a Locked valuation', 'count', (b) => b.withoutValue],
      ...withoutRate('Without an exchange rate for the value', 'withoutRate'),
      ['Share of NAV', 'percent', (b) => b.navShare],
    ];
  };

export const LARGEST = inOneCurrency<AnalyticsSummary['topPositions'][number]>(
  [
    ['Inv #', 'text', (p) => p.investmentNumber],
    ['Company', 'text', (p) => p.companyName],
    ['Vehicle', 'text', (p) => p.vehicleName],
    ['NAV', 'money', (p) => p.nav],
    ['Share of NAV', 'percent', (p) => p.navShare],
    ['Gross MOIC', 'multiple', (p) => p.grossMoic],
  ],
  (p) => p,
);

/** What a position and a pool of them have alike. */
type Returns = Pick<InvestmentSummary, 'grossMoic' | 'grossIrr' | 'irrFlag'>;
const MOIC: FileColumn<Returns> = ['Gross MOIC', 'multiple', (p) => p.grossMoic];
const IRR: FileColumn<Returns> = ['Gross IRR', 'percent', irrValue];

type Position = FileColumn<InvestmentSummary>;
const NUMBER: Position = ['Inv #', 'text', (p) => p.investmentNumber];
const COMPANY: Position = ['Company', 'text', (p) => p.companyName];
const SPONSOR: Position = ['Sponsor', 'text', (p) => p.sponsorName];
const VEHICLE: Position = ['Vehicle', 'text', (p) => p.vehicleName];
const DEAL_TYPE: Position = ['Deal type', 'text', (p) => labelOf(p.dealType)];
const NAV: Position = ['NAV', 'money', (p) => p.nav];
const HEAD_OFFICE: Position = [
  'Head office',
  'text',
  ({ hq }) => (hq === null ? null : headOfficeText(hq)),
];

/** Once every sale is paid in full the column of what is still owed would hold nothing but zeros. */
export const somethingOwed = (sales: readonly Pick<InvestmentSummary, 'nav'>[]): boolean =>
  sales.some(({ nav }) => nav === null || stillOwed(nav) !== null);

const ofPositions = (columns: FileColumns<InvestmentSummary>): FileColumns<InvestmentSummary> =>
  inOneCurrency(columns, (p) => p);

/** A sold position holds nothing any more: what is still owed for it stands in place of its NAV. */
export const REALIZED = ofPositions((all) => [
  NUMBER,
  COMPANY,
  VEHICLE,
  DEAL_TYPE,
  ['Entry', 'day', entryDay],
  ['Exit', 'day', (p) => p.exitDate],
  ['Holding period in years', 'number', (p) => p.holdingPeriodYears],
  ['Invested', 'money', (p) => p.invested],
  ['Distributions', 'money', (p) => p.distributions],
  ...(somethingOwed(all) ? ([['Still owed', 'money', owedOn]] as const) : []),
  MOIC,
  IRR,
]);

export const CREDIT_BOOK = ofPositions([
  NUMBER,
  COMPANY,
  ['Sponsor fund', 'text', (p) => p.sponsorFundName ?? p.sponsorName],
  VEHICLE,
  ['Funded', 'money', (p) => p.invested],
  ['Fair value', 'money', (p) => p.nav],
  ['Distributions', 'money', (p) => p.distributions],
  MOIC,
  IRR,
  ['Status', 'text', (p) => statusWord(p.isActive)],
]);

export const ON_THE_MAP = ofPositions([
  COMPANY,
  NUMBER,
  HEAD_OFFICE,
  SPONSOR,
  VEHICLE,
  DEAL_TYPE,
  NAV,
  MOIC,
]);
export const NOT_ON_THE_MAP = ofPositions([
  COMPANY,
  NUMBER,
  HEAD_OFFICE,
  ['Not on the map because', 'text', (p) => whyUnplaced(p.hq)],
  SPONSOR,
  VEHICLE,
  DEAL_TYPE,
  NAV,
]);

type PlanFigures = Omit<PacingVehicle['total'], 'plannedYears' | 'reason'>;
/** A vintage of a vehicle's plan, or its total to date, with what the page says of it. */
export interface PlanLine {
  label: string;
  figures: PlanFigures;
  against: string;
}
/** The figures of a vehicle are in its own currency, which stands beside them. */
export const planColumns = (currency: string): readonly FileColumn<PlanLine>[] => [
  ['Vintage', 'year', (line) => line.label],
  ['Committed', 'money', (line) => line.figures.committed],
  ['Planned', 'money', (line) => line.figures.planned],
  ['Difference', 'money', (line) => line.figures.difference],
  ['Share of plan', 'percent', (line) => line.figures.shareOfPlan],
  ['Against plan', 'text', (line) => line.against],
  ['Currency', 'text', () => currency],
];

export const rangeColumns = (
  title: string,
  against: (line: PacingExposureLine) => string,
): readonly FileColumn<PacingExposureLine>[] => [
  [title, 'text', (line) => line.label],
  ['NAV', 'money', (line) => line.amount],
  ['Share of NAV', 'percent', (line) => line.share],
  ['Target from', 'percent', (line) => line.low],
  ['Target to', 'percent', (line) => line.high],
  ['Against range', 'text', against],
];

export const bandColumns = (measure: string): readonly FileColumn<EntryCohort>[] => [
  [measure, 'text', (c) => c.label],
  ['Positions', 'count', (c) => c.count],
  ['Invested', 'money', (c) => c.invested],
  ['NAV', 'money', (c) => c.nav],
  ['Distributions', 'money', (c) => c.distributions],
  MOIC,
  IRR,
  ['EBITDA growth', 'percent', (c) => c.ebitdaGrowth],
  ['Positions in EBITDA growth', 'count', (c) => c.ebitdaGrowthPositions],
];

/** The part of the gain that an exchange rate brought has a column where a gain has one, as on the page. */
export const VALUE_CREATION = inOneCurrency<ValueCreationPosition>(
  (positions) => [
    ['Inv #', 'text', (p) => p.investmentNumber],
    ['Company', 'text', (p) => p.companyName],
    ['Status', 'text', (p) => statusWord(p.isActive)],
    ['Entry EV / EBITDA', 'multiple', (p) => p.entry?.evToEbitda],
    ['Current EV / EBITDA', 'multiple', (p) => p.current?.evToEbitda],
    ['Entry net debt / EBITDA', 'multiple', (p) => p.entry?.netDebtToEbitda],
    ['Current net debt / EBITDA', 'multiple', (p) => p.current?.netDebtToEbitda],
    ['EBITDA growth', 'percent', (p) => p.growth.ebitdaGrowth],
    ['Mark growth', 'percent', (p) => p.valuationGrowth],
    ['Entry stake', 'percent', (p) => p.stake],
    ['Our gain', 'money', (p) => p.gain],
    ['Gain: EBITDA growth', 'money', (p) => p.gainByDriver?.ebitdaGrowth],
    ['Gain: multiple expansion', 'money', (p) => p.gainByDriver?.multipleExpansion],
    ['Gain: debt paydown', 'money', (p) => p.gainByDriver?.debtPaydown],
    ['Gain: mark and timing', 'money', (p) => p.gainByDriver?.other],
    ...(positions.some((p) => p.gainByDriver?.exchangeRate !== undefined)
      ? ([
          [
            'Gain: exchange rate',
            'money',
            (p) => p.gainByDriver && (p.gainByDriver.exchangeRate ?? '0'),
          ],
        ] satisfies FileColumn<ValueCreationPosition>[])
      : []),
    ['Not split because', 'text', gainReason],
    MOIC,
    IRR,
  ],
  (p) => p,
);
