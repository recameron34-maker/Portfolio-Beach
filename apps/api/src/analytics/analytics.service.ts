import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, notInArray } from 'drizzle-orm';
import type { Principal } from '@pb/adapters';
import {
  CALC_VERSION,
  D,
  ZERO,
  addDays,
  addMonths,
  alignedQuarterEnd,
  exchanged,
  latestLocked,
  latestPeriod,
  latestQuarterEndOnOrBefore,
  lockedNear,
  ratesMissing,
  valueChange,
  yearOf,
} from '@pb/calc';
import type {
  DayOfEach,
  Decimal,
  MissingPayments,
  OpenExchange,
  PeriodRow,
  RateNeeded,
  StatedTotals,
} from '@pb/calc';
import type {
  AnalyticsSummary,
  ExposureBucket,
  InvestmentValueCreation,
  ValueCreation,
  ValueCreationFilters,
  Watchlist,
  WatchlistItem,
  WatchlistPosition,
} from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { dueQuarter, quarterlyStanding } from '@pb/workflows';
import type { DueQuarter, QuarterlyRecord, QuarterlyStanding } from '@pb/workflows';
import { configDecimal, configError, configInteger } from '../common/definitions.js';
import { DEFINITIONS } from '../common/tokens.js';
import { DbService } from '../db/db.service.js';
import { ProblemError } from '../common/problem.js';
import { FUND_COMMITMENT_DEAL_TYPE } from '../portfolio/commitment-position.js';
import {
  enteredBy,
  figuresInput,
  heldOn,
  loadInvestmentRows,
  loadInvestmentsOnRecord,
  loadInvestmentsWithFigures,
  loadInvestmentsWithMetrics,
  withValue,
} from '../portfolio/loaders.js';
import type { InvestmentBaseRow, InvestmentFigures } from '../portfolio/loaders.js';
import {
  lockedNavSeries,
  onDate,
  operatingView,
  pooledPositionMetrics,
  statedEntryDate,
  str,
  waitsForARate,
} from '../portfolio/metrics.js';
import type { FlowRow, OperatingRow, OperatingView, ValuationRow } from '../portfolio/metrics.js';
import { IN_ITS_OWN, bookCurrencyOf, inBookCurrency, loadExchanges } from '../portfolio/money.js';
import type { BookCurrency, CurrencyAsked, CurrencyDefinitions } from '../portfolio/money.js';
import { compareDecimalDesc, compareText, sumCalculable } from '../common/order.js';
import { fmtDate } from '../common/dates.js';
import { fmtMoneyM, plural } from '../common/format.js';
import {
  VALUE_CREATION_DEAL_TYPES,
  computePosition,
  coversDealType,
  entryBandsOf,
  filteredPositions,
  leftOutOf,
  rollupOf,
  seriesOf,
  valueCreationCsv,
} from './value-creation.js';
import type { EntryBands, ViewSettings } from './value-creation.js';

/** Calculation settings from config/definitions.json (docs/03 section 4); only the keys this service reads. */
interface Definitions extends CurrencyDefinitions {
  priorYearPeriodEndToleranceDays?: number;
  watchlist?: Record<string, number | string>;
  analytics?: {
    navSeriesQuarters?: number;
    topPositions?: number;
    entryMultipleBands?: unknown;
    entryLeverageBands?: unknown;
  };
  [key: string]: unknown;
}

type WatchFlag = WatchlistItem['flags'][number];

/** One visible investment with everything the aggregate views derive from (loaders.ts). */
interface Position {
  row: InvestmentBaseRow;
  summary: InvestmentFigures;
  flows: FlowRow[];
  valuations: ValuationRow[];
  exchange: OpenExchange;
}

/** Watchlist thresholds, parsed once per request from config; never hard-coded. */
export interface Thresholds {
  raw: Record<string, number | string>;
  netDebtToEbitdaMax: Decimal;
  ebitdaYoYDeclinePct: Decimal;
  markdownPct: Decimal;
  /** Days after a quarter ends by which a company's or a loan's figures for it are expected. */
  missingFinancialsDays: number;
  /** The same for the value of a holding. */
  missingValuationDays: number;
  maturityWithinMonths: number;
  priorYearToleranceDays: number;
}

/** The credit side of a position: facility maturity plus the status columns of each performance row. */
export interface CreditInputs {
  maturityDate: string | null;
  rows: {
    periodEnd: string;
    status: string;
    isEntrySnapshot: boolean;
    covenantStatus: string | null;
    paymentStatus: string | null;
  }[];
}

export interface WatchInputs {
  dealType: string;
  /** The currency the position is kept in. */
  currency: string;
  /** The day the position was entered; null while nobody has stated it. */
  entryDate: string | null;
  /** The approved cash flows: what moved since the latest mark, and what the mark rests on. */
  flows: readonly FlowRow[];
  /** What schedules and capital account statements say was paid in and received (docs/08 section 18). */
  statements: readonly StatedTotals[];
  valuations: readonly ValuationRow[];
  operating: readonly OperatingRow[];
  credit: CreditInputs | null;
}

/** What late figures are judged by: what a position is, since when, and the quarters of its company or loan. */
export type QuarterlyInputs = Pick<WatchInputs, 'dealType' | 'entryDate' | 'operating' | 'credit'>;

const OUTFLOW_TYPES = new Set(['flow_type.contribution', 'flow_type.fee', 'flow_type.expense']);

/** The one bucket of fund positions in the exposure cuts by sector and by geography. */
const FUND_COMMITMENTS_BUCKET = { key: 'fund_commitments', label: 'Fund commitments' } as const;

/* ---- pure helpers ---- */

const navOf = (p: Position): Decimal | null => (p.summary.nav === null ? null : D(p.summary.nav));

/** A position nobody says the value of, in its own currency or in any other. */
const isUnvalued = ({ summary }: Position): boolean =>
  summary.nav === null && !waitsForARate(summary, 'value');

/** Share of a total as a rate; null when either side is not calculable or the total is zero. */
function navShareOf(nav: Decimal | null, total: Decimal | null): string | null {
  return nav === null || total === null || total.isZero() ? null : str(nav.div(total));
}

/** A rate as a percentage with one decimal for messages, for example 0.225 to "22.5". */
const pct = (rate: Decimal): string => rate.times(100).toFixed(1);

/**
 * Buckets over the positions the value is in, with each NAV's share of the total. The count, what
 * was invested and how many positions each sum leaves out (docs/08 section 18) are of the active
 * ones, as the figures beside them are: a sold one adds what is still owed for it, nothing else.
 * One that a sum leaves out for want of an exchange rate is counted apart from one nobody valued.
 */
function exposures(
  positions: readonly Position[],
  totalNav: Decimal | null,
  keyOf: (p: Position) => { key: string; label: string },
): ExposureBucket[] {
  const groups = new Map<string, { label: string; members: Position[] }>();
  for (const p of positions) {
    const { key, label } = keyOf(p);
    const group = groups.get(key) ?? { label, members: [] };
    group.members.push(p);
    groups.set(key, group);
  }
  return [...groups.entries()]
    .map(([key, { label, members }]) => {
      const active = members.filter((p) => p.row.isActive);
      return {
        key,
        label,
        count: active.length,
        // With only money of sales still to come nothing is invested: zero, and not unknown.
        invested: active.length === 0 ? ZERO : sumCalculable(active, (p) => p.summary.invested),
        nav: sumCalculable(members, navOf),
        withoutValue: active.filter(isUnvalued).length,
        withoutPayments: active.filter((p) => p.summary.payments === 'missing').length,
        withoutRate: active.filter((p) => waitsForARate(p.summary, 'value')).length,
        investedWithoutRate: active.filter((p) => waitsForARate(p.summary, 'paid_in')).length,
      };
    })
    .sort((a, b) => compareDecimalDesc(a.nav, b.nav) || compareText(a.label, b.label))
    .map(({ withoutRate, investedWithoutRate, ...g }) => ({
      ...g,
      invested: str(g.invested),
      nav: str(g.nav),
      navShare: navShareOf(g.nav, totalNav),
      ...(withoutRate === 0 ? {} : { withoutRate }),
      ...(investedWithoutRate === 0 ? {} : { investedWithoutRate }),
    }));
}

/** The cut by the currency a position is kept in; none while that is the book's for all of them. */
function currencyExposures(
  positions: readonly Position[],
  totalNav: Decimal | null,
): Pick<AnalyticsSummary['exposures'], 'currency'> {
  if (positions.every((p) => p.summary.converted === undefined)) return {};
  return {
    currency: exposures(positions, totalNav, ({ row }) => ({
      key: row.currency,
      label: row.currency,
    })),
  };
}

/** The bucket of the positions whose value in a cut nobody recorded. */
export const NOT_RECORDED = { key: 'unknown', label: 'Not recorded' } as const;

/** The bucket of a taxonomy code with its label; a code nobody recorded is its own bucket. */
const taxonomyBucket =
  (labels: ReadonlyMap<string, string>) =>
  (code: string | null): { key: string; label: string } =>
    code === null ? NOT_RECORDED : { key: code, label: labels.get(code) ?? code };

/** The bucket of the year a position was bought in. */
function entryYearBucket({ summary }: Position): { key: string; label: string } {
  if (!summary.entryDateKnown) return NOT_RECORDED;
  const year = String(yearOf(summary.entryDate));
  return { key: year, label: year };
}

/**
 * The cut of the NAV by a company's sector or geography: the Exposure tab's buckets,
 * and the ones the pacing view sets beside its target ranges, so one share is one figure on both
 * (decision 0033). A fund position has no sector and no country of its own: its NAV is one bucket
 * in both cuts, never spread over the fund's holdings and never read as a value nobody recorded
 * (decision 0027, D15).
 */
export function companyExposures(
  positions: readonly Position[],
  totalNav: Decimal | null,
  labels: ReadonlyMap<string, string>,
  dimension: 'sector' | 'geography',
): ExposureBucket[] {
  const taxonomy = taxonomyBucket(labels);
  return exposures(positions, totalNav, (p) =>
    p.row.dealType === FUND_COMMITMENT_DEAL_TYPE
      ? FUND_COMMITMENTS_BUCKET
      : taxonomy(p.row[dimension]),
  );
}

/** The NAV of the positions the transaction can see, which the shares are of, and both company cuts of it. */
export async function loadCompanyExposures(
  tx: Tx,
  asOf: string,
  asked: CurrencyAsked,
): Promise<{
  activePositions: number;
  /** Those of them with no Locked mark, which are in neither the NAV nor a share of it. */
  withoutValue: number;
  /** Those whose value waits for an exchange rate alone, which are in neither as well. */
  withoutRate: number;
  heldNav: string | null;
  labels: ReadonlyMap<string, string>;
  cuts: Record<'sector' | 'geography', ExposureBucket[]>;
}> {
  const positions = withValue(await loadInvestmentsWithFigures(tx, asOf, asked));
  const labels = await loadLabels(tx);
  const nav = sumCalculable(positions, navOf);
  return {
    activePositions: positions.filter((p) => p.row.isActive).length,
    withoutValue: positions.filter(isUnvalued).length,
    withoutRate: positions.filter((p) => waitsForARate(p.summary, 'value')).length,
    heldNav: str(nav),
    labels,
    cuts: {
      sector: companyExposures(positions, nav, labels, 'sector'),
      geography: companyExposures(positions, nav, labels, 'geography'),
    },
  };
}

/**
 * NAV per vehicle split by deal type (the stacked chart on the Exposure tab): the positions with a
 * value, grouped by vehicle, each vehicle's segments the deal type buckets of its positions
 * (Decimal sums, shares of the total NAV). Vehicles by total NAV, largest first, then name;
 * segments follow the order of the deal type buckets so every bar stacks alike.
 */
export function vehicleByDealType(
  positions: readonly Position[],
  totalNav: Decimal | null,
  dealTypes: readonly ExposureBucket[],
  dealTypeOf: (p: Position) => { key: string; label: string },
): AnalyticsSummary['exposures']['vehicleByDealType'] {
  const rank = new Map(dealTypes.map((b, i) => [b.key, i]));
  const rankOf = (key: string): number => rank.get(key) ?? dealTypes.length;
  const byVehicle = new Map<string, { label: string; positions: Position[] }>();
  for (const p of positions) {
    if (p.summary.nav === null) continue;
    const vehicle = byVehicle.get(p.row.vehicleId) ?? { label: p.row.vehicleName, positions: [] };
    vehicle.positions.push(p);
    byVehicle.set(p.row.vehicleId, vehicle);
  }
  return [...byVehicle.entries()]
    .map(([key, v]) => ({
      key,
      label: v.label,
      nav: sumCalculable(v.positions, navOf),
      segments: exposures(v.positions, totalNav, dealTypeOf).sort(
        (a, b) => rankOf(a.key) - rankOf(b.key) || compareText(a.key, b.key),
      ),
    }))
    .sort((a, b) => compareDecimalDesc(a.nav, b.nav) || compareText(a.label, b.label))
    .map(({ key, label, segments }) => ({ key, label, segments }));
}

/** What moved in one year; a sum is null from the first payment on that has no exchange rate. */
interface YearOfFlows {
  contributions: Decimal | null;
  distributions: Decimal | null;
  needed: RateNeeded[];
}

const plus = (sum: Decimal | null, amount: Decimal | null): Decimal | null =>
  sum === null || amount === null ? null : sum.plus(amount);

/**
 * Approved investment-level flows by calendar year: absolute sums, net and the running net. A year
 * between two others in which nothing moved is there with nothing in it, so no chart skips it.
 * Each payment counts at the exchange rate of its own day (docs/08 rule 19.3); one without a rate
 * leaves the sums it is in open and names the rate.
 */
function flowsByYear(
  positions: readonly Position[],
  asOf: string,
): AnalyticsSummary['flowsByYear'] {
  const nothing = (): YearOfFlows => ({ contributions: ZERO, distributions: ZERO, needed: [] });
  const years = new Map<string, YearOfFlows>();
  for (const p of positions) {
    for (const f of p.flows) {
      if (f.flowDate > asOf) continue;
      const period = f.flowDate.slice(0, 4);
      const y = years.get(period) ?? nothing();
      const { amount, needed } = exchanged(f.amount, f.flowDate, p.exchange);
      const side = OUTFLOW_TYPES.has(f.flowType) ? 'contributions' : 'distributions';
      y[side] = plus(y[side], amount?.abs() ?? null);
      y.needed.push(...needed);
      years.set(period, y);
    }
  }
  const held = [...years.keys()].map(Number);
  const from = Math.min(...held);
  let cumulative: Decimal | null = ZERO;
  return Array.from({ length: held.length === 0 ? 0 : Math.max(...held) - from + 1 }, (_y, i) =>
    String(from + i),
  ).map((period) => {
    const { contributions, distributions, needed } = years.get(period) ?? nothing();
    const net = plus(distributions, contributions?.neg() ?? null);
    cumulative = plus(cumulative, net);
    return {
      period,
      contributions: str(contributions),
      distributions: str(distributions),
      net: str(net),
      cumulativeNet: str(cumulative),
      ...(needed.length === 0 ? {} : { ratesMissing: ratesMissing(needed) }),
    };
  });
}

function topPositions(
  positions: readonly Position[],
  totalNav: Decimal | null,
  limit: number,
): AnalyticsSummary['topPositions'] {
  return positions
    .map((p) => ({ p, nav: navOf(p) }))
    .sort(
      (a, b) =>
        compareDecimalDesc(a.nav, b.nav) ||
        compareText(a.p.row.investmentNumber, b.p.row.investmentNumber),
    )
    .slice(0, limit)
    .map(({ p, nav }) => ({
      id: p.row.id,
      investmentNumber: p.row.investmentNumber,
      companyName: p.row.companyName,
      vehicleName: p.row.vehicleName,
      nav: p.summary.nav,
      navShare: navShareOf(nav, totalNav),
      grossMoic: p.summary.grossMoic,
      invested: p.summary.invested,
      distributions: p.summary.distributions,
      payments: p.summary.payments,
      ...(p.summary.converted === undefined ? {} : { converted: p.summary.converted }),
    }));
}

/** What shows that payments are missing (docs/08 section 18), in words; `more`: of which total a statement gives more. */
const PAYMENTS_MISSING: Record<MissingPayments['shownBy'], (date: string, more: string) => string> =
  {
    receipt: (date) => `No payment is on record before the first money received, on ${date}`,
    mark: (date) => `No payment is on record on or before the Locked valuation for ${date}`,
    statement: (date, more) =>
      `The statement of ${date} says that more was ${more} than is on record`,
    exit: (date) => `No payment is on record on or before the sale on ${date}`,
    sale: (date) => `What was received for the sale on ${date} is not on record`,
  };

/** The same of a position, from the day of the statement that each of its totals falls short of. */
export function paymentsMissing(
  { shownBy, date }: MissingPayments,
  { paidIn, received }: DayOfEach,
): string {
  const more = [
    ...(paidIn === date ? ['paid in'] : []),
    ...(received === date ? ['received'] : []),
  ];
  return PAYMENTS_MISSING[shownBy](fmtDate(date), more.join(' and '));
}

/**
 * What the cash says about the Locked marks of a position still held (docs/08 section 2, "Value on
 * a date", and section 18). More came back since the latest one than it holds: the position shows
 * no value and is waiting for its exit or a new mark. Payments into it are neither on record nor
 * stated: it has no multiple and no IRR, and neither has a pool that holds it.
 */
function cashFlags(
  input: Pick<WatchInputs, 'flows' | 'statements' | 'valuations' | 'currency'>,
  asOf: string,
): WatchFlag[] {
  const { reported, missing, shortOf } = onDate({ ...input, exitDate: null }, asOf);
  const flags: WatchFlag[] = [];
  if (reported?.usedUp === true) {
    const received = str(reported.receivedSince)!;
    const held = str(reported.amount.plus(reported.paidInSince))!;
    flags.push({
      code: 'value_used_up',
      severity: 'bad',
      message: `Cash received since the Locked valuation for ${fmtDate(reported.date)} (${fmtMoneyM(received, input.currency)}) is more than that value and what was paid in since (${fmtMoneyM(held, input.currency)}), so no value is left: record the exit, or enter a new valuation`,
      value: received,
      threshold: held,
    });
  }
  if (missing !== null) {
    flags.push({
      code: 'payments_missing',
      severity: 'bad',
      message: `${paymentsMissing(missing, shortOf)}, so what was paid in, MOIC and IRR are not shown: add the payments made up to then, or what was paid in and received in total`,
      value: null,
      threshold: null,
    });
  }
  return flags;
}

type QuarterlyItem = QuarterlyRecord['item'];

/** The quarter that is due on a day, for values and for figures: each has its own number of days. */
const dueOn = (asOf: string, t: Thresholds): Record<QuarterlyItem, DueQuarter> => ({
  valuation: dueQuarter(asOf, t.missingValuationDays),
  financials: dueQuarter(asOf, t.missingFinancialsDays),
});

/** What a late value and late figures are called, and how each names the newest on record. */
const LATE: Record<
  QuarterlyItem,
  { code: WatchFlag['code']; owed: (quarterEnd: string) => string; newest: string }
> = {
  valuation: {
    code: 'stale_valuation',
    owed: (quarterEnd) => `The value for ${quarterEnd} has been due`,
    newest: 'the latest Locked valuation is for',
  },
  financials: {
    code: 'late_financials',
    owed: (quarterEnd) => `The figures for ${quarterEnd} have been due`,
    newest: 'the newest approved ones are for',
  },
};

/** Quarters as the calculation library reads them: a status without its domain. */
const asPeriods = <Row extends { status: string }>(rows: readonly Row[]): Row[] =>
  rows.map((row) => ({ ...row, status: row.status.replace('record_status.', '') }));

/** The quarters a company has given figures for: one approved with its commentary alone has not come. */
const withFigures = (rows: readonly OperatingRow[]): OperatingRow[] =>
  rows.filter((r) => [r.revenueLtm, r.ebitdaLtm, r.ev, r.netDebt].some((v) => v !== null));

/** The quarters that give every one of these figures. */
const giving = <Row extends object>(rows: readonly Row[], ...figures: (keyof Row)[]): Row[] =>
  rows.filter((row) => figures.every((figure) => row[figure] !== null));

/** The newest approved quarter with figures by a day, of the company or of the loan. */
const newestFigures = (
  { operating, credit }: Pick<WatchInputs, 'operating' | 'credit'>,
  asOf: string,
): string | null =>
  latestPeriod(asPeriods<PeriodRow>([...withFigures(operating), ...(credit?.rows ?? [])]), asOf)
    ?.periodEnd ?? null;

/** How a position stands to the quarter whose figures are due: asked here by the watchlist and by Data health. */
export function figuresStanding(
  input: QuarterlyInputs,
  asOf: string,
  due: DueQuarter,
  toleranceDays: number,
): QuarterlyStanding {
  const { dealType, entryDate } = input;
  const newest = newestFigures(input, asOf);
  return quarterlyStanding({ item: 'financials', dealType, entryDate, newest }, due, toleranceDays);
}

/**
 * The flag of a value or of figures that are late (docs/04 M9, decision 0041 D15): the newest on
 * record is for an older quarter than the one that is due. The sentence names both quarters and
 * since when. With nothing on record at all there is no delay to report, only a gap.
 */
function lateFlag(
  item: QuarterlyItem,
  newest: string | null,
  input: Pick<WatchInputs, 'dealType' | 'entryDate'>,
  asOf: string,
  t: Thresholds,
): WatchFlag[] {
  const due = dueOn(asOf, t)[item];
  const record = { item, newest, dealType: input.dealType, entryDate: input.entryDate };
  if (newest === null || quarterlyStanding(record, due, t.priorYearToleranceDays) !== 'late')
    return [];
  const { code, owed, newest: onRecord } = LATE[item];
  return [
    {
      code,
      severity: 'watch',
      message: `${owed(fmtDate(due.quarterEnd))} since ${fmtDate(due.since)}, ${plural(due.days, 'day')} after the quarter ended; ${onRecord} ${fmtDate(newest)}`,
      value: null,
      threshold: null,
    },
  ];
}

/**
 * Monitoring flags for one active position (docs/04 M9): what a person should look at. Every
 * threshold comes from config. A figure that is not calculable raises no flag of its own, and
 * neither does a quarter nobody gave us: the pages that show the figure say why it is missing.
 * What a company or a loan reports is judged, limit by limit, by the newest quarter that gives the
 * figures of that limit, and the sentence names that quarter: a newer one that leaves a figure out
 * does not clear what the last one said of it.
 */
export function evaluateFlags(
  input: WatchInputs,
  asOf: string,
  t: Thresholds,
  labels: ReadonlyMap<string, string>,
): WatchFlag[] {
  const flags: WatchFlag[] = [];
  const labelOf = (code: string): string => labels.get(code) ?? code;

  const locked = latestLocked(input.valuations, asOf);
  if (locked === null) {
    flags.push({
      code: 'no_locked_valuation',
      severity: 'bad',
      message: `No Locked valuation on or before ${fmtDate(asOf)}`,
      value: null,
      threshold: null,
    });
  }
  flags.push(...lateFlag('valuation', locked?.periodEnd ?? null, input, asOf, t));
  flags.push(...cashFlags(input, asOf));

  const newestGiving = (by: string, ...figures: (keyof OperatingRow)[]): OperatingView | null =>
    operatingView(giving(input.operating, ...figures), by, t.priorYearToleranceDays);
  const operating = newestGiving(asOf, 'ebitdaLtm');
  const indebted = newestGiving(asOf, 'ebitdaLtm', 'netDebt');
  // A fall is measured against the same quarter last year: the newest quarter that has it.
  let compared = operating;
  while (compared?.priorYear === null)
    compared = newestGiving(addDays(compared.periodEnd, -1), 'ebitdaLtm');
  if (operating !== null) {
    if (operating.ebitdaLtm !== null && D(operating.ebitdaLtm).lte(0)) {
      flags.push({
        code: 'negative_ebitda',
        severity: 'bad',
        message: `EBITDA LTM of ${fmtMoneyM(operating.ebitdaLtm, operating.currency)} for ${fmtDate(operating.periodEnd)} is at or below zero`,
        value: operating.ebitdaLtm,
        threshold: '0',
      });
    }
    if (indebted !== null && indebted.netDebtToEbitda !== null) {
      const leverage = D(indebted.netDebtToEbitda);
      if (leverage.gt(t.netDebtToEbitdaMax)) {
        // Two decimals unless the figure rounds onto the limit, when the message would read as equal.
        const limit = t.netDebtToEbitdaMax.toFixed(2);
        const shown = leverage.toFixed(2) === limit ? leverage.toFixed(4) : leverage.toFixed(2);
        flags.push({
          code: 'leverage_above_max',
          severity: 'bad',
          message: `Net debt to EBITDA of ${shown}x for ${fmtDate(indebted.periodEnd)} is above the ${limit}x limit`,
          value: indebted.netDebtToEbitda,
          threshold: str(t.netDebtToEbitdaMax),
        });
      }
    }
    if (compared !== null && compared.ebitdaYoy !== null) {
      const yoy = D(compared.ebitdaYoy);
      const limit = t.ebitdaYoYDeclinePct.neg();
      if (yoy.lte(limit)) {
        flags.push({
          code: 'ebitda_decline',
          severity: 'watch',
          message: `EBITDA LTM for ${fmtDate(compared.periodEnd)} fell ${pct(yoy.neg())}% against the same quarter last year (limit ${pct(t.ebitdaYoYDeclinePct)}%)`,
          value: compared.ebitdaYoy,
          threshold: str(limit),
        });
      }
    }
  }

  if (locked !== null) {
    // The previous quarter's Locked mark, by the valuation board's rule (docs/08 section 2): with
    // no mark for that quarter there is no markdown to measure, never a jump across quarters.
    const previous = lockedNear(
      input.valuations.filter((v) => v.periodEnd <= asOf),
      latestQuarterEndOnOrBefore(
        addDays(alignedQuarterEnd(locked.periodEnd, t.priorYearToleranceDays), -1),
      ),
      t.priorYearToleranceDays,
    );
    // A markdown is measured against a positive prior mark, with the one value change rule.
    if (previous !== null && D(previous.fairValue).gt(0)) {
      const change = valueChange(locked.fairValue, previous.fairValue);
      const limit = t.markdownPct.neg();
      if (change?.lt(limit)) {
        flags.push({
          code: 'markdown',
          severity: 'watch',
          message: `Locked fair value for ${fmtDate(locked.periodEnd)} is ${pct(change.neg())}% below ${fmtDate(previous.periodEnd)} (limit ${pct(t.markdownPct)}%)`,
          value: str(change),
          threshold: str(limit),
        });
      }
    }
  }

  if (input.credit !== null) {
    const quarters = asPeriods(input.credit.rows);
    const covenants = latestPeriod(giving(quarters, 'covenantStatus'), asOf);
    if (covenants?.covenantStatus === 'covenant_status.breach') {
      flags.push({
        code: 'covenant_breach',
        severity: 'bad',
        message: `Covenant status is ${labelOf(covenants.covenantStatus)} for ${fmtDate(covenants.periodEnd)}`,
        value: null,
        threshold: null,
      });
    } else if (covenants?.covenantStatus === 'covenant_status.waiver') {
      flags.push({
        code: 'covenant_waiver',
        severity: 'watch',
        message: `Covenant status is ${labelOf(covenants.covenantStatus)} for ${fmtDate(covenants.periodEnd)}`,
        value: null,
        threshold: null,
      });
    }
    const payments = latestPeriod(giving(quarters, 'paymentStatus'), asOf);
    if (payments !== null && payments.paymentStatus !== 'payment_status.current') {
      flags.push({
        code: 'payment_not_current',
        severity: 'bad',
        message: `Payment status is ${labelOf(payments.paymentStatus!)} for ${fmtDate(payments.periodEnd)}`,
        value: null,
        threshold: null,
      });
    }
    const maturity = input.credit.maturityDate;
    if (maturity !== null) {
      if (maturity < asOf) {
        flags.push({
          code: 'past_maturity',
          severity: 'bad',
          message: `Facility matured on ${fmtDate(maturity)} and the position is still active`,
          value: null,
          threshold: null,
        });
      } else if (maturity <= addMonths(asOf, t.maturityWithinMonths)) {
        flags.push({
          code: 'maturity_within_12_months',
          severity: 'watch',
          message: `Facility matures on ${fmtDate(maturity)}, within ${t.maturityWithinMonths} months of ${fmtDate(asOf)}`,
          value: null,
          threshold: String(t.maturityWithinMonths),
        });
      }
    }
  }

  flags.push(...lateFlag('financials', newestFigures(input, asOf), input, asOf, t));
  return flags;
}

const severityRank = (item: WatchlistItem): number =>
  item.flags.some((f) => f.severity === 'bad') ? 0 : 1;

/* ---- batched loaders (row-level security applies through the transaction) ---- */

async function loadLabels(tx: Tx): Promise<Map<string, string>> {
  const rows = await tx
    .select({ code: schema.taxonomyTerm.code, label: schema.taxonomyTerm.label })
    .from(schema.taxonomyTerm);
  return new Map(rows.map((r) => [r.code, r.label]));
}

/** A quarter of a company with the id of its record. */
export type QuarterRow = OperatingRow & { id: string };

/** The company quarters of a set of positions, oldest first, as the caller may read them. */
export async function loadOperatingRows(
  tx: Tx,
  ids: readonly string[],
): Promise<Map<string, QuarterRow[]>> {
  const out = new Map<string, QuarterRow[]>();
  if (ids.length === 0) return out;
  const rows = await tx
    .select({
      id: schema.quarterlyPerformance.id,
      investmentId: schema.quarterlyPerformance.investmentId,
      periodEnd: schema.quarterlyPerformance.periodEnd,
      status: schema.quarterlyPerformance.status,
      isEntrySnapshot: schema.quarterlyPerformance.isEntrySnapshot,
      revenueLtm: schema.quarterlyPerformance.revenueLtm,
      ebitdaLtm: schema.quarterlyPerformance.ebitdaLtm,
      ev: schema.quarterlyPerformance.ev,
      netDebt: schema.quarterlyPerformance.netDebt,
      currency: schema.quarterlyPerformance.currency,
    })
    .from(schema.quarterlyPerformance)
    .where(inArray(schema.quarterlyPerformance.investmentId, [...ids]))
    .orderBy(asc(schema.quarterlyPerformance.periodEnd));
  for (const { investmentId, ...row } of rows) {
    const list = out.get(investmentId);
    if (list === undefined) out.set(investmentId, [row]);
    else list.push(row);
  }
  return out;
}

/** What is the same for every position of a value creation view. */
async function viewSettings(
  tx: Tx,
  asked: BookCurrency,
  bands: EntryBands,
  positions: readonly { row: InvestmentBaseRow }[],
  operating: ReadonlyMap<string, readonly OperatingRow[]>,
): Promise<ViewSettings> {
  const exchanges = await loadExchanges(tx, asked, [
    ...positions.map(({ row }) => row.currency),
    ...[...operating.values()].flatMap((rows) => rows.map(({ currency }) => currency)),
  ]);
  return { bands, bookCurrency: asked.currency, exchanges };
}

async function loadCreditInputs(
  tx: Tx,
  ids: readonly string[],
): Promise<Map<string, CreditInputs>> {
  const out = new Map<string, CreditInputs>();
  if (ids.length === 0) return out;
  const terms = await tx
    .select({
      investmentId: schema.creditTerms.investmentId,
      maturityDate: schema.creditTerms.maturityDate,
    })
    .from(schema.creditTerms)
    .where(inArray(schema.creditTerms.investmentId, [...ids]));
  for (const t of terms) out.set(t.investmentId, { maturityDate: t.maturityDate, rows: [] });
  const rows = await tx
    .select({
      investmentId: schema.creditPerformance.investmentId,
      periodEnd: schema.creditPerformance.periodEnd,
      status: schema.creditPerformance.status,
      isEntrySnapshot: schema.creditPerformance.isEntrySnapshot,
      covenantStatus: schema.creditPerformance.covenantStatus,
      paymentStatus: schema.creditPerformance.paymentStatus,
    })
    .from(schema.creditPerformance)
    .where(inArray(schema.creditPerformance.investmentId, [...ids]))
    .orderBy(asc(schema.creditPerformance.periodEnd));
  for (const { investmentId, ...row } of rows) {
    const credit = out.get(investmentId) ?? { maturityDate: null, rows: [] };
    credit.rows.push(row);
    out.set(investmentId, credit);
  }
  return out;
}

/** What late figures are judged by for a set of positions, by position. */
export async function loadQuarterly(
  tx: Tx,
  rows: readonly InvestmentBaseRow[],
): Promise<Map<string, QuarterlyInputs>> {
  const ids = rows.map((row) => row.id);
  const operating = await loadOperatingRows(tx, ids);
  const credit = await loadCreditInputs(tx, ids);
  return new Map(
    rows.map((row) => [
      row.id,
      {
        dealType: row.dealType,
        entryDate: statedEntryDate(row),
        operating: operating.get(row.id) ?? [],
        credit: credit.get(row.id) ?? null,
      },
    ]),
  );
}

@Injectable()
export class AnalyticsService {
  constructor(
    private readonly db: DbService,
    @Inject(DEFINITIONS) private readonly definitions: Definitions,
  ) {}

  private thresholds(): Thresholds {
    const raw = this.definitions.watchlist;
    if (raw === undefined || typeof raw !== 'object') throw configError('watchlist');
    return {
      raw,
      netDebtToEbitdaMax: configDecimal(raw.netDebtToEbitdaMax, 'watchlist.netDebtToEbitdaMax'),
      ebitdaYoYDeclinePct: configDecimal(raw.ebitdaYoYDeclinePct, 'watchlist.ebitdaYoYDeclinePct'),
      markdownPct: configDecimal(raw.markdownPct, 'watchlist.markdownPct'),
      missingFinancialsDays: configInteger(
        raw.missingFinancialsDays,
        'watchlist.missingFinancialsDays',
      ),
      missingValuationDays: configInteger(
        raw.missingValuationDays,
        'watchlist.missingValuationDays',
      ),
      maturityWithinMonths: configInteger(
        raw.maturityWithinMonths,
        'watchlist.maturityWithinMonths',
      ),
      priorYearToleranceDays: configInteger(
        this.definitions.priorYearPeriodEndToleranceDays,
        'priorYearPeriodEndToleranceDays',
      ),
    };
  }

  /**
   * Portfolio analytics over every investment the caller can see (SEC-5.1, SEC-5.3): pooled
   * metrics for all, active and realized positions, the NAV by bucket, the Locked NAV series,
   * flows by year and the largest positions. Every figure is a Decimal in the book's currency
   * (docs/08 rule 19.2); null means not calculable.
   */
  async summary(principal: Principal, requestId: string, asOf: string): Promise<AnalyticsSummary> {
    const quarters = configInteger(
      this.definitions.analytics?.navSeriesQuarters,
      'analytics.navSeriesQuarters',
    );
    const top = configInteger(this.definitions.analytics?.topPositions, 'analytics.topPositions');
    const tolerance = configInteger(
      this.definitions.priorYearPeriodEndToleranceDays,
      'priorYearPeriodEndToleranceDays',
    );
    const asked = inBookCurrency(this.definitions);
    return this.db.run(principal, requestId, async (tx, audit) => {
      const positions = await loadInvestmentsWithFigures(tx, asOf, asked);
      const labels = await loadLabels(tx);
      const active = positions.filter((p) => p.row.isActive);
      const realized = positions.filter((p) => !p.row.isActive);
      const valued = withValue(positions);
      const nav = sumCalculable(valued, navOf);
      const taxonomy = taxonomyBucket(labels);
      const dealTypeOf = (p: Position): { key: string; label: string } => taxonomy(p.row.dealType);
      const dealTypes = exposures(valued, nav, dealTypeOf);
      await audit({ action: 'analytics.read', entity: 'core.investment' });
      return {
        asOf,
        activeInvestments: active.length,
        realizedInvestments: realized.length,
        totals: pooledPositionMetrics(positions.map(figuresInput), asOf),
        active: pooledPositionMetrics(active.map(figuresInput), asOf),
        realized: pooledPositionMetrics(realized.map(figuresInput), asOf),
        exposures: {
          sector: companyExposures(valued, nav, labels, 'sector'),
          geography: companyExposures(valued, nav, labels, 'geography'),
          dealType: dealTypes,
          vehicle: exposures(valued, nav, (p) => ({
            key: p.row.vehicleId,
            label: p.row.vehicleName,
          })),
          sponsor: exposures(valued, nav, (p) => ({
            key: p.row.sponsorId,
            label: p.row.sponsorName,
          })),
          vintage: exposures(valued, nav, entryYearBucket),
          vehicleByDealType: vehicleByDealType(valued, nav, dealTypes, dealTypeOf),
          ...currencyExposures(valued, nav),
        },
        // Every position, not only those held today: one sold since still had its value at the
        // earlier quarter ends, as each vehicle's own series counts it.
        navSeries: lockedNavSeries(positions.map(figuresInput), asOf, {
          quarters,
          toleranceDays: tolerance,
        }),
        flowsByYear: flowsByYear(positions, asOf),
        topPositions: topPositions(valued, nav, top),
        calcVersion: CALC_VERSION,
      };
    });
  }

  /**
   * The value creation view over the positions the transaction can see (row-level security
   * decides; nothing extra): the equity and continuation vehicle positions that exist as of the
   * date with their approved quarters, and the other visible positions counted by deal type.
   */
  private async loadValueCreation(tx: Tx, asOf: string, bands: EntryBands): Promise<ValueCreation> {
    const asked = inBookCurrency(this.definitions);
    const positions = await loadInvestmentsWithMetrics(
      tx,
      asOf,
      asked,
      inArray(schema.investment.dealType, [...VALUE_CREATION_DEAL_TYPES]),
    );
    const operating = await loadOperatingRows(
      tx,
      positions.map((p) => p.row.id),
    );
    const settings = await viewSettings(tx, asked, bands, positions, operating);
    const others = await loadInvestmentRows(tx, {
      where: and(
        enteredBy(asOf),
        notInArray(schema.investment.dealType, [...VALUE_CREATION_DEAL_TYPES]),
      ),
    });
    const rows = positions.map((p) =>
      computePosition({ ...p, operating: operating.get(p.row.id) ?? [] }, asOf, settings),
    );
    return {
      asOf,
      positions: rows,
      ...rollupOf(rows, bands),
      leftOut: leftOutOf(others, await loadLabels(tx)),
      calcVersion: CALC_VERSION,
    };
  }

  /**
   * Value creation and entry metric analytics (docs/04 M13 and M20, docs/08 section 8) over every
   * equity and continuation vehicle position the caller can see (SEC-5.1, SEC-5.3): per position
   * the company's EBITDA bridge from the entry snapshot to the latest approved quarter (or to its
   * exit) and our gain set against its drivers at our entry stake, the roll-up of our gain by
   * driver, and performance pooled by entry multiple band and entry net leverage band. The band
   * edges come from config; without usable ones the read is a 500 'configuration' problem before
   * the database is touched.
   */
  async valueCreation(
    principal: Principal,
    requestId: string,
    asOf: string,
  ): Promise<ValueCreation> {
    const bands = entryBandsOf(this.definitions);
    return this.db.run(principal, requestId, async (tx, audit) => {
      const view = await this.loadValueCreation(tx, asOf, bands);
      await audit({ action: 'analytics.value_creation.read', entity: 'core.investment' });
      return view;
    });
  }

  /**
   * The positions the view shows the caller, narrowed by the view's filters, as CSV text with a
   * header line. The filters are the rule a page filters its own rows by, applied after row-level
   * security, so a filter never widens what a caller sees. Every export is audited with the
   * number of rows it carried (SEC-11.1).
   */
  async valueCreationExport(
    principal: Principal,
    requestId: string,
    asOf: string,
    filters: ValueCreationFilters,
  ): Promise<{ asOf: string; csv: string }> {
    const bands = entryBandsOf(this.definitions);
    return this.db.run(principal, requestId, async (tx, audit) => {
      const view = await this.loadValueCreation(tx, asOf, bands);
      await audit({
        action: 'analytics.value_creation.export',
        entity: 'core.investment',
        details: { asOf, rows: filteredPositions(view, filters).length },
      });
      return { asOf, csv: valueCreationCsv(view, bookCurrencyOf(this.definitions), filters) };
    });
  }

  /**
   * Value creation of one position: its row of the view and the indexed series by quarter. 404
   * for anything the caller cannot see, and before the position's entry date, as the one-pager
   * (docs/17 section 3); a successful open is an audited read (SEC-11.1). A deal type these views
   * do not cover answers no row and an empty series. Our figures are in the position's own
   * currency, as all of its page is (docs/08 rule 19.2).
   */
  async investmentValueCreation(
    principal: Principal,
    requestId: string,
    id: string,
    asOf: string,
  ): Promise<InvestmentValueCreation> {
    const bands = entryBandsOf(this.definitions);
    const asked = inBookCurrency(this.definitions);
    const tolerance = configInteger(
      this.definitions.priorYearPeriodEndToleranceDays,
      'priorYearPeriodEndToleranceDays',
    );
    return this.db.run(principal, requestId, async (tx, audit) => {
      const [found] = await loadInvestmentsWithMetrics(
        tx,
        asOf,
        IN_ITS_OWN,
        eq(schema.investment.id, id),
      );
      if (found === undefined) throw new ProblemError(404, 'not-found', 'Investment not found');
      await audit({
        action: 'investment.value_creation.read',
        entity: 'core.investment',
        entityId: found.row.id,
      });
      const { dealType, currency } = found.row;
      const base = {
        asOf,
        investmentId: found.row.id,
        dealType,
        ...(currency === asked.currency ? {} : { currency }),
      };
      if (!coversDealType(dealType))
        return { ...base, position: null, series: [], calcVersion: CALC_VERSION };
      const operating = await loadOperatingRows(tx, [found.row.id]);
      const inputs = { ...found, operating: operating.get(found.row.id) ?? [] };
      const settings = await viewSettings(tx, asked, bands, [found], operating);
      return {
        ...base,
        position: computePosition(inputs, asOf, settings),
        series: seriesOf(inputs, asOf, tolerance),
        calcVersion: CALC_VERSION,
      };
    });
  }

  /**
   * Monitoring watchlist (docs/04 M9): every visible active position evaluated against the
   * thresholds in config/definitions.json. Only flagged positions are listed, bad before watch;
   * those that owe figures and have never given any are named apart, for a position nobody could
   * look at is not a clear one.
   */
  async watchlist(principal: Principal, requestId: string, asOf: string): Promise<Watchlist> {
    const thresholds = this.thresholds();
    const due = dueOn(asOf, thresholds);
    return this.db.run(principal, requestId, async (tx, audit) => {
      const positions = await loadInvestmentsOnRecord(tx, asOf, IN_ITS_OWN, heldOn(asOf));
      const labels = await loadLabels(tx);
      const quarterly = await loadQuarterly(
        tx,
        positions.map((p) => p.row),
      );
      const items: WatchlistItem[] = [];
      const withoutFigures: WatchlistPosition[] = [];
      const counts = { watch: 0, bad: 0, clear: 0, unknown: 0 };
      for (const p of positions) {
        const { flows, statements, valuations } = p;
        const { currency } = p.row;
        const input = { ...quarterly.get(p.row.id)!, currency, flows, statements, valuations };
        const position: WatchlistPosition = {
          investmentId: p.row.id,
          investmentNumber: p.row.investmentNumber,
          companyName: p.row.companyName,
          vehicleName: p.row.vehicleName,
          dealType: p.row.dealType,
        };
        const standing = figuresStanding(
          input,
          asOf,
          due.financials,
          thresholds.priorYearToleranceDays,
        );
        if (standing === 'none_on_record') withoutFigures.push(position);
        const flags = evaluateFlags(input, asOf, thresholds, labels);
        if (flags.length === 0) {
          counts[standing === 'none_on_record' ? 'unknown' : 'clear'] += 1;
          continue;
        }
        const item = { ...position, flags };
        counts[severityRank(item) === 0 ? 'bad' : 'watch'] += 1;
        items.push(item);
      }
      items.sort(
        (a, b) =>
          severityRank(a) - severityRank(b) || compareText(a.investmentNumber, b.investmentNumber),
      );
      await audit({ action: 'watchlist.read', entity: 'core.investment' });
      return {
        asOf,
        thresholds: thresholds.raw,
        due,
        items,
        withoutFigures,
        counts,
        calcVersion: CALC_VERSION,
      };
    });
  }
}
