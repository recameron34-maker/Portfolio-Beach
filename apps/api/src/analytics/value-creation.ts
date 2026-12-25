import {
  CalcError,
  D,
  alignedQuarterEnd,
  bandKeyOf,
  entryCohortBands,
  entrySnapshot,
  entryStake,
  equityValue,
  evToEbitda,
  exchanged,
  gainByDriver,
  gainInCurrency,
  indexedLevel,
  latestPeriod,
  lockedNear,
  movedBetween,
  netDebtToEbitda,
  sinceEntryMeasures,
  statesInvestment,
  toSignedFlows,
  totalGain,
  turnBands,
  valueChange,
  valueCreationBridge,
  valueCreationRollup,
  yearOf,
} from '@pb/calc';
import type {
  CashFlow,
  Decimal,
  GainByDriver,
  GainInCurrency,
  OpenExchange,
  PositionOnDate,
  PositionOnDateInput,
  SinceEntryMeasures,
  StatedTotals,
  ValueCreationBridge,
} from '@pb/calc';
import { matchesValueCreationFilters } from '@pb/contracts';
import type {
  BridgeReason,
  ValueCreation,
  ValueCreationFilters,
  ValueCreationPoint,
  ValueCreationPosition,
  ValueCreationReason,
  ValueCreationSeriesPoint,
} from '@pb/contracts';
import { toCsv } from '@pb/validation';
import { configDecimal, configError } from '../common/definitions.js';
import { compareText } from '../common/order.js';
import { QUARTERLY_REPORTING_DEAL_TYPES } from '../documents/expected.js';
import { figuresInput } from '../portfolio/loaders.js';
import type { InvestmentBaseRow, LoadedPosition } from '../portfolio/loaders.js';
import { onDateAsAsked, positionFigures, str, typedFlows } from '../portfolio/metrics.js';
import type { OperatingRow, PositionFigures, ValuationRow } from '../portfolio/metrics.js';
import { asGiven } from '../portfolio/money.js';
import type { Exchanges } from '../portfolio/money.js';

/*
 * Value creation and entry metric analytics (docs/04 M13 and M20, docs/08 section 8), pure so the
 * service, the tests and the export judge a position the same way. Nothing here reads the
 * database or the clock: the service loads the rows under the caller's row-level security and
 * passes the as-of day in. Every figure comes from @pb/calc as a Decimal and leaves as the
 * contract's decimal string; a figure that is not calculable is null with the reason beside it.
 */

/**
 * The deal types these views cover: equity co-investments and continuation vehicles, the ones
 * whose sponsors report the company's quarterly figures (mon.quarterly_performance). Private
 * credit and primary fund positions are counted as left out, never shown as empty rows.
 */
export const VALUE_CREATION_DEAL_TYPES: readonly string[] = QUARTERLY_REPORTING_DEAL_TYPES;

export const coversDealType = (dealType: string): boolean =>
  VALUE_CREATION_DEAL_TYPES.includes(dealType);

/** The band edges of the two entry metrics, in turns, from config/definitions.json `analytics`. */
export interface EntryBands {
  multiple: Decimal[];
  leverage: Decimal[];
}

/** Band edges from config: a non-empty, strictly ascending list of numbers, else a configuration problem that names the key. */
function configEdges(value: unknown, key: string): Decimal[] {
  if (!Array.isArray(value) || value.length === 0) throw configError(key);
  const edges = value.map((item: unknown) => configDecimal(item, key));
  try {
    turnBands(edges);
  } catch (error) {
    if (error instanceof CalcError) throw configError(key);
    throw error;
  }
  return edges;
}

/** `analytics.entryMultipleBands` and `analytics.entryLeverageBands`; never a default in code (rules 9 and 10). */
export function entryBandsOf(definitions: { analytics?: unknown }): EntryBands {
  const analytics = (definitions.analytics ?? {}) as Record<string, unknown>;
  return {
    multiple: configEdges(analytics.entryMultipleBands, 'analytics.entryMultipleBands'),
    leverage: configEdges(analytics.entryLeverageBands, 'analytics.entryLeverageBands'),
  };
}

/** One visible position with everything the views derive from. */
export interface PositionInputs extends LoadedPosition {
  operating: OperatingRow[];
}

/** What is the same for every position of a view. */
export interface ViewSettings {
  bands: EntryBands;
  /** The book's currency: a company that reports in another one says which. */
  bookCurrency: string;
  /** What puts the figures of a company into the currency of our position in it. */
  exchanges: Exchanges;
}

const withCalcStatus = <Row extends OperatingRow>(rows: readonly Row[]): Row[] =>
  rows.map((r) => ({ ...r, status: r.status.replace('record_status.', '') }));

const multipleOf = (row: OperatingRow): Decimal | null =>
  row.ev === null ? null : evToEbitda(row.ev, row.ebitdaLtm);

const leverageOf = (row: OperatingRow): Decimal | null =>
  row.netDebt === null ? null : netDebtToEbitda(row.netDebt, row.ebitdaLtm);

function pointOf(row: OperatingRow, bookCurrency: string): ValueCreationPoint {
  return {
    periodEnd: row.periodEnd,
    ...(row.currency === bookCurrency ? {} : { currency: row.currency }),
    revenueLtm: row.revenueLtm,
    ebitdaLtm: row.ebitdaLtm,
    ev: row.ev,
    netDebt: row.netDebt,
    equityValue: str(equityValue(row.ev, row.netDebt)),
    evToEbitda: str(multipleOf(row)),
    netDebtToEbitda: str(leverageOf(row)),
  };
}

/** The day a position's company figures stop counting: the as-of date, or its exit when that came first. */
export const bridgeCutoff = (exitDate: string | null, asOf: string): string =>
  exitDate !== null && exitDate < asOf ? exitDate : asOf;

/**
 * The entry and current quarters of a position as of a date. Entry is the row flagged
 * is_entry_snapshot (never the earliest date), and only once it is approved and dated on or
 * before the as-of date: a forward-dated snapshot is no basis for a comparison as of an earlier
 * day, and `forwardDated` says that this is why there is no entry. Current is the latest approved
 * quarter on or before the as-of date (docs/08 section 5), or on or before the exit date of a
 * position realized by then: what the company did after we left is not our value creation. A
 * quarter that is not approved never counts.
 */
export function entryAndCurrent<Row extends OperatingRow>(
  operating: readonly Row[],
  asOf: string,
  exitDate: string | null,
): { entry: Row | null; current: Row | null; forwardDated: boolean } {
  const rows = withCalcStatus(operating);
  const flagged = entrySnapshot(rows);
  const snapshot = flagged !== null && flagged.status === 'approved' ? flagged : null;
  const forwardDated = snapshot !== null && snapshot.periodEnd > asOf;
  return {
    entry: forwardDated ? null : snapshot,
    current: latestPeriod(rows, bridgeCutoff(exitDate, asOf)),
    forwardDated,
  };
}

/** What a quarter has to give for the bridge. */
const BRIDGE_FIGURES = ['ebitdaLtm', 'ev', 'netDebt'] as const;
type BridgeFigure = (typeof BRIDGE_FIGURES)[number];

/** The figures of the bridge that a quarter lacks. */
export const lackingFigures = (row: OperatingRow): BridgeFigure[] =>
  BRIDGE_FIGURES.filter((figure) => row[figure] === null);

const givesFigures = (row: OperatingRow): row is OperatingRow & Record<BridgeFigure, string> =>
  lackingFigures(row).length === 0;

/**
 * The company's bridge between two quarters, or the first reason it cannot be computed. The
 * comparison with the underwritten base case reads the actual bridge through this too, so the two
 * cards of a deal page cannot disagree on it.
 */
export function bridgeOf(
  entry: OperatingRow | null,
  current: OperatingRow | null,
  forwardDated: boolean,
): { bridge: ValueCreationBridge | null; reason: BridgeReason | null } {
  if (entry === null)
    return {
      bridge: null,
      reason: forwardDated ? 'entry_snapshot_forward_dated' : 'no_entry_snapshot',
    };
  if (current === null) return { bridge: null, reason: 'no_current_quarter' };
  if (entry.currency !== current.currency) return { bridge: null, reason: 'other_currency' };
  if (!givesFigures(entry) || !givesFigures(current))
    return { bridge: null, reason: 'missing_figures' };
  const result = valueCreationBridge(
    { ebitda: entry.ebitdaLtm, ev: entry.ev, netDebt: entry.netDebt, revenue: entry.revenueLtm },
    {
      ebitda: current.ebitdaLtm,
      ev: current.ev,
      netDebt: current.netDebt,
      revenue: current.revenueLtm,
    },
  );
  return { bridge: result.value, reason: result.reason ?? null };
}

const figuresOf = (row: OperatingRow): Parameters<typeof sinceEntryMeasures>[0] => ({
  ebitda: row.ebitdaLtm,
  ev: row.ev,
  netDebt: row.netDebt,
});

/**
 * How the company changed since entry. Two quarters in two currencies are not compared (docs/08
 * rule 19.7): only a multiple of each, which has no currency, is set against the other.
 */
function sinceEntry(
  entry: OperatingRow | null,
  current: OperatingRow | null,
): SinceEntryMeasures | null {
  if (entry === null || current === null) return null;
  const measures = sinceEntryMeasures(figuresOf(entry), figuresOf(current));
  if (entry.currency === current.currency) return measures;
  return {
    ...measures,
    ebitdaGrowth: null,
    evGrowth: null,
    equityValueGrowth: null,
    netDebtChange: null,
  };
}

/** Signed flows as a row carries them, by date and then by amount, so a book always answers the same. */
const flowsInOrder = (flows: readonly CashFlow[]): ValueCreationPosition['flows'] =>
  flows
    .map((f) => ({ date: f.date, amount: D(f.amount) }))
    .sort((a, b) => compareText(a.date, b.date) || a.amount.comparedTo(b.amount))
    .map((f) => ({ date: f.date, amount: str(f.amount)! }));

/**
 * A position's approved flows on or before the as-of date, in its own currency: signed from our
 * side (paid out negative, received positive, fees and expenses included).
 */
export const signedFlows = (
  inputs: Pick<PositionInputs, 'flows'>,
  asOf: string,
): ValueCreationPosition['flows'] =>
  flowsInOrder(toSignedFlows(typedFlows(inputs.flows.filter((f) => f.flowDate <= asOf))));

type OurSide = Pick<PositionFigures, 'invested' | 'distributions' | 'nav'>;

/**
 * Our side in the position's own currency: it is what is set against the company, whatever
 * currency the row is in (docs/08 rule 19.7).
 */
function ownFigures(inputs: PositionInputs, asOf: string): OurSide {
  const { row, summary, exchange } = inputs;
  if (exchange.to === row.currency) return summary;
  return positionFigures({ ...figuresInput(inputs), exchange: asGiven(row.currency) }, asOf);
}

/** NAV and distributions less what was paid in; null while one of them is open. */
const gainOf = ({ invested, distributions, nav }: OurSide): Decimal | null =>
  invested === null || distributions === null || nav === null
    ? null
    : totalGain(distributions, nav, invested);

/**
 * Our gain by driver in the currency of the row, with what the exchange rate did beside the four
 * (docs/08 rule 19.7); null while the gain is open in it.
 */
function splitInCurrency(
  parts: GainByDriver,
  gain: Decimal | null,
  { conversion }: PositionOnDate,
  exchange: OpenExchange,
): GainInCurrency | null {
  const day = conversion?.partsOn ?? null;
  return gain === null || day === null ? null : gainInCurrency(parts, gain, day, exchange);
}

/** The company's equity value at entry in the currency of our position, at the rate of that day. */
function equityAtEntry(
  entry: OperatingRow | null,
  currency: string,
  exchanges: Exchanges,
): Decimal | null {
  const equity = entry === null ? null : equityValue(entry.ev, entry.netDebt);
  if (entry === null || equity === null || entry.currency === currency) return equity;
  return exchanged(equity, entry.periodEnd, exchanges(entry.currency, currency)).amount;
}

/** One position's row: the company side from its quarters, our side from the portfolio's own metrics. */
export function computePosition(
  inputs: PositionInputs,
  asOf: string,
  { bands, bookCurrency, exchanges }: ViewSettings,
): ValueCreationPosition {
  const { row, summary, exchange } = inputs;
  const bought = summary.entryDateKnown ? summary.entryDate : null;
  const { entry, current, forwardDated } = entryAndCurrent(inputs.operating, asOf, row.exitDate);
  const measures = sinceEntry(entry, current);
  const { bridge, reason } = bridgeOf(entry, current, forwardDated);

  // Our side is the position's own summary (the figures the portfolio grid shows), never a
  // second calculation: invested, distributions and NAV as of the date, and the mark behind it.
  const { invested, distributions, nav } = summary;
  const own = ownFigures(inputs, asOf);
  const ownGain = gainOf(own);
  const gain = own === summary ? ownGain : gainOf(summary);
  const valuationGrowth =
    ownGain === null ? null : valueChange(D(own.nav!).plus(own.distributions!), own.invested);
  const ebitdaGrowth = measures?.ebitdaGrowth ?? null;
  // Our gain against the company's drivers at our entry stake (docs/08 section 8): without a
  // bridge the bridge's reason stands, otherwise the split says why it has none.
  const ours = bridge === null ? null : gainByDriver(ownGain, own.invested, bridge);
  const held = own === summary ? null : onDateAsAsked(figuresInput(inputs), asOf);
  const parts = ours?.value ?? null;
  const converted =
    parts === null || held === null ? null : splitInCurrency(parts, gain, held, exchange);
  const split: GainByDriver | null = held === null ? parts : converted;
  const gainReason: ValueCreationReason | null =
    ours === null ? reason : (ours.reason ?? (split === null ? 'no_rate' : null));
  const open = held?.conversion?.open;

  return {
    id: row.id,
    investmentNumber: row.investmentNumber,
    companyName: row.companyName,
    vehicleId: row.vehicleId,
    vehicleName: row.vehicleName,
    sponsorId: row.sponsorId,
    sponsorName: row.sponsorName,
    sector: row.sector,
    dealType: row.dealType,
    entryDate: bought,
    entryYear: bought === null ? null : yearOf(bought),
    exitDate: row.exitDate,
    isActive: row.isActive,
    status: row.isActive ? 'active' : 'realized',
    entry: entry === null ? null : pointOf(entry, bookCurrency),
    current: current === null ? null : pointOf(current, bookCurrency),
    growth: {
      ebitdaGrowth: str(ebitdaGrowth),
      evGrowth: str(measures?.evGrowth ?? null),
      equityValueGrowth: str(measures?.equityValueGrowth ?? null),
      multipleChange: str(measures?.multipleChange ?? null),
      netLeverageChange: str(measures?.netLeverageChange ?? null),
      netDebtChange: str(measures?.netDebtChange ?? null),
    },
    bridge:
      bridge === null
        ? null
        : {
            equityAtEntry: str(bridge.equityAtEntry)!,
            equityCurrent: str(bridge.equityCurrent)!,
            ebitdaGrowth: str(bridge.ebitdaGrowth)!,
            multipleExpansion: str(bridge.multipleExpansion)!,
            debtPaydown: str(bridge.debtPaydown)!,
            total: str(bridge.total)!,
            shares:
              bridge.shares === null
                ? null
                : {
                    ebitdaGrowth: str(bridge.shares.ebitdaGrowth)!,
                    multipleExpansion: str(bridge.shares.multipleExpansion)!,
                    debtPaydown: str(bridge.shares.debtPaydown)!,
                  },
            revenueGrowth: str(bridge.revenueGrowth),
            marginChange: str(bridge.marginChange),
          },
    notCalculable: reason,
    invested,
    payments: summary.payments,
    nav,
    reported: summary.reported,
    distributions,
    grossMoic: summary.grossMoic,
    grossIrr: summary.grossIrr,
    irrFlag: summary.irrFlag,
    valuationGrowth: str(valuationGrowth),
    valuationGrowthGap: str(
      valuationGrowth === null || ebitdaGrowth === null
        ? null
        : valuationGrowth.minus(ebitdaGrowth),
    ),
    // The stake needs the entry snapshot and our invested capital only, so it stands where the
    // bridge does not (a current quarter with EBITDA below zero, say).
    stake: str(entryStake(own.invested, equityAtEntry(entry, row.currency, exchanges))),
    gain: str(gain),
    gainByDriver:
      split === null
        ? null
        : {
            ebitdaGrowth: str(split.ebitdaGrowth)!,
            multipleExpansion: str(split.multipleExpansion)!,
            debtPaydown: str(split.debtPaydown)!,
            other: str(split.other)!,
            revenueGrowth: str(split.revenueGrowth),
            marginChange: str(split.marginChange),
            ...(converted === null ? {} : { exchangeRate: str(converted.exchangeRate)! }),
          },
    gainNotCalculable: gainReason,
    flows: held === null ? signedFlows(inputs, asOf) : flowsInOrder(held.signed),
    entryMultipleBand: bandKeyOf(entry === null ? null : multipleOf(entry), bands.multiple),
    entryLeverageBand: bandKeyOf(entry === null ? null : leverageOf(entry), bands.leverage),
    ...(summary.converted === undefined ? {} : { converted: summary.converted }),
    ...(open !== undefined && Object.values(open).includes(true) ? { openInCurrency: open } : {}),
  };
}

/**
 * The roll-up of the rows (docs/08 section 8): our gain by driver over the positions it is split
 * for, and the positions pooled by entry multiple band and by entry net leverage band. It is the
 * calculation library's own roll-up over the rows as the response carries them, so a page that
 * filters those rows rolls the rest up by the same rule, and the two cannot disagree.
 */
export function rollupOf(
  positions: readonly ValueCreationPosition[],
  bands: EntryBands,
): Pick<ValueCreation, 'portfolio' | 'cohorts'> {
  return valueCreationRollup(positions, {
    byEntryMultiple: entryCohortBands(bands.multiple),
    byEntryLeverage: entryCohortBands(bands.leverage),
  });
}

/** The visible positions these views do not cover, counted by deal type and ordered by label. */
export function leftOutOf(
  rows: readonly InvestmentBaseRow[],
  labels: ReadonlyMap<string, string>,
): ValueCreation['leftOut'] {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.dealType, (counts.get(row.dealType) ?? 0) + 1);
  return [...counts.entries()]
    .map(([dealType, count]) => ({ dealType, label: labels.get(dealType) ?? dealType, count }))
    .sort((a, b) => compareText(a.label, b.label) || compareText(a.dealType, b.dealType));
}

/**
 * A mark per 100 of the capital it was given for: everything paid in that the mark holds, by the
 * rule a client package's line goes by (docs/08 rule 18.10). A sponsor closing its books a few days
 * early or late, a deal valued at its closing and paid after it, and totals that count a call before
 * it is paid all put the last of it off the quarter end. Null where neither the payments on record
 * nor a statement tells what was paid in by then.
 */
function markIndexOf(
  mark: ValuationRow,
  position: Pick<PositionOnDateInput, 'flows' | 'statements' | 'marks'>,
): string | null {
  // An exit changes nothing of what was paid in.
  const { paidIn } = movedBetween({ ...position, exitDate: null }, null, mark.periodEnd);
  return paidIn === null ? null : str(indexedLevel(mark.fairValue, paidIn));
}

/**
 * The indexed series of one position: the entry snapshot (the company lines at 100), then each
 * approved quarter after it on or before the as-of date, or on or before the exit of a position
 * realized by then (the series stops where its bridge does). The company lines are indexed to the
 * entry figures, which a quarter in another currency is not set against (docs/08 rule 19.7); `markIndex` is the Locked mark that counts for the quarter (lockedNear, the
 * valuation board's rule) per 100 of the capital it was given for. A figure that is missing, or
 * whose base is not positive, is null: never carried and never zero.
 */
export function seriesOf(
  inputs: Pick<PositionInputs, 'flows' | 'valuations' | 'operating'> & {
    statements: readonly StatedTotals[];
    row: Pick<InvestmentBaseRow, 'exitDate'>;
  },
  asOf: string,
  toleranceDays: number,
): ValueCreationSeriesPoint[] {
  const { entry } = entryAndCurrent(inputs.operating, asOf, inputs.row.exitDate);
  const cutoff = bridgeCutoff(inputs.row.exitDate, asOf);
  const company = (
    row: OperatingRow,
  ): Pick<ValueCreationSeriesPoint, 'ebitdaIndex' | 'evIndex' | 'equityValueIndex'> => {
    const base = entry?.currency === row.currency ? entry : null;
    return {
      ebitdaIndex: str(indexedLevel(row.ebitdaLtm, base?.ebitdaLtm ?? null)),
      evIndex: str(indexedLevel(row.ev, base?.ev ?? null)),
      equityValueIndex: str(
        indexedLevel(
          equityValue(row.ev, row.netDebt),
          base === null ? null : equityValue(base.ev, base.netDebt),
        ),
      ),
    };
  };
  const points: ValueCreationSeriesPoint[] = [];
  if (entry !== null)
    points.push({ periodEnd: entry.periodEnd, isEntry: true, ...company(entry), markIndex: null });
  const flows = typedFlows(inputs.flows);
  const { statements } = inputs;
  // What is still owed after a sale is no value of the company, nor is the zero that settles it.
  const marks = inputs.valuations.filter(
    (v) =>
      v.periodEnd <= asOf && statesInvestment(v, inputs.row.exitDate, { flows, statements, asOf }),
  );
  const position = { flows, statements, marks };
  const quarters = withCalcStatus(inputs.operating)
    .filter(
      (r) =>
        !r.isEntrySnapshot &&
        r.status === 'approved' &&
        r.periodEnd <= cutoff &&
        (entry === null || r.periodEnd > entry.periodEnd),
    )
    .sort((a, b) => compareText(a.periodEnd, b.periodEnd));
  for (const quarter of quarters) {
    const mark = lockedNear(
      marks,
      alignedQuarterEnd(quarter.periodEnd, toleranceDays),
      toleranceDays,
    );
    points.push({
      periodEnd: quarter.periodEnd,
      isEntry: false,
      ...company(quarter),
      markIndex: mark === null ? null : markIndexOf(mark, position),
    });
  }
  return points;
}

/**
 * The export's columns, in order: identity, the company at entry and now, the bridge, then ours.
 * How the payments of a position are known (docs/08 section 18) came last, so that the others
 * stay where a reader of the file has them.
 */
export const VALUE_CREATION_CSV_COLUMNS = [
  'investmentNumber',
  'companyName',
  'vehicleName',
  'sponsorName',
  'sector',
  'dealType',
  'entryDate',
  'entryYear',
  'exitDate',
  'status',
  'entryPeriodEnd',
  'entryRevenueLtm',
  'entryEbitdaLtm',
  'entryEv',
  'entryNetDebt',
  'entryEquityValue',
  'entryEvToEbitda',
  'entryNetDebtToEbitda',
  'currentPeriodEnd',
  'currentRevenueLtm',
  'currentEbitdaLtm',
  'currentEv',
  'currentNetDebt',
  'currentEquityValue',
  'currentEvToEbitda',
  'currentNetDebtToEbitda',
  'ebitdaGrowth',
  'evGrowth',
  'equityValueGrowth',
  'multipleChange',
  'netLeverageChange',
  'netDebtChange',
  'bridgeEbitdaGrowth',
  'bridgeMultipleExpansion',
  'bridgeDebtPaydown',
  'bridgeTotal',
  'shareEbitdaGrowth',
  'shareMultipleExpansion',
  'shareDebtPaydown',
  'bridgeRevenueGrowth',
  'bridgeMarginChange',
  'notCalculable',
  'invested',
  'nav',
  'distributions',
  'grossMoic',
  'grossIrr',
  'irrFlag',
  'valuationGrowth',
  'valuationGrowthGap',
  'stake',
  'gain',
  'gainEbitdaGrowth',
  'gainMultipleExpansion',
  'gainDebtPaydown',
  'gainOther',
  'gainRevenueGrowth',
  'gainMarginChange',
  'gainNotCalculable',
  'entryMultipleBand',
  'entryLeverageBand',
  'investmentId',
  'payments',
] as const;

/**
 * The columns after those where something is in another currency than the book's: that of our
 * figures in the file, then the position's own and those the company reports in, what the exchange
 * rate did to our gain, and the rates that figures wait for.
 */
export const VALUE_CREATION_CURRENCY_COLUMNS = [
  'currency',
  'positionCurrency',
  'entryCurrency',
  'currentCurrency',
  'gainExchangeRate',
  'ratesMissing',
] as const;
type CsvColumn =
  (typeof VALUE_CREATION_CSV_COLUMNS)[number] | (typeof VALUE_CREATION_CURRENCY_COLUMNS)[number];

/** One position as the export's cells; a figure that is not calculable is an empty cell, never a zero. */
function csvCells(
  p: ValueCreationPosition,
  multipleLabels: ReadonlyMap<string, string>,
  leverageLabels: ReadonlyMap<string, string>,
  bookCurrency: string,
): Record<CsvColumn, string | null> {
  const currencyOf = (point: ValueCreationPoint | null): string | null =>
    point === null ? null : (point.currency ?? bookCurrency);
  return {
    investmentNumber: p.investmentNumber,
    companyName: p.companyName,
    vehicleName: p.vehicleName,
    sponsorName: p.sponsorName,
    sector: p.sector,
    dealType: p.dealType,
    entryDate: p.entryDate,
    entryYear: p.entryYear === null ? null : String(p.entryYear),
    exitDate: p.exitDate,
    status: p.status,
    entryPeriodEnd: p.entry?.periodEnd ?? null,
    entryRevenueLtm: p.entry?.revenueLtm ?? null,
    entryEbitdaLtm: p.entry?.ebitdaLtm ?? null,
    entryEv: p.entry?.ev ?? null,
    entryNetDebt: p.entry?.netDebt ?? null,
    entryEquityValue: p.entry?.equityValue ?? null,
    entryEvToEbitda: p.entry?.evToEbitda ?? null,
    entryNetDebtToEbitda: p.entry?.netDebtToEbitda ?? null,
    currentPeriodEnd: p.current?.periodEnd ?? null,
    currentRevenueLtm: p.current?.revenueLtm ?? null,
    currentEbitdaLtm: p.current?.ebitdaLtm ?? null,
    currentEv: p.current?.ev ?? null,
    currentNetDebt: p.current?.netDebt ?? null,
    currentEquityValue: p.current?.equityValue ?? null,
    currentEvToEbitda: p.current?.evToEbitda ?? null,
    currentNetDebtToEbitda: p.current?.netDebtToEbitda ?? null,
    ebitdaGrowth: p.growth.ebitdaGrowth,
    evGrowth: p.growth.evGrowth,
    equityValueGrowth: p.growth.equityValueGrowth,
    multipleChange: p.growth.multipleChange,
    netLeverageChange: p.growth.netLeverageChange,
    netDebtChange: p.growth.netDebtChange,
    bridgeEbitdaGrowth: p.bridge?.ebitdaGrowth ?? null,
    bridgeMultipleExpansion: p.bridge?.multipleExpansion ?? null,
    bridgeDebtPaydown: p.bridge?.debtPaydown ?? null,
    bridgeTotal: p.bridge?.total ?? null,
    shareEbitdaGrowth: p.bridge?.shares?.ebitdaGrowth ?? null,
    shareMultipleExpansion: p.bridge?.shares?.multipleExpansion ?? null,
    shareDebtPaydown: p.bridge?.shares?.debtPaydown ?? null,
    bridgeRevenueGrowth: p.bridge?.revenueGrowth ?? null,
    bridgeMarginChange: p.bridge?.marginChange ?? null,
    notCalculable: p.notCalculable,
    invested: p.invested,
    nav: p.nav,
    distributions: p.distributions,
    grossMoic: p.grossMoic,
    grossIrr: p.grossIrr,
    irrFlag: p.irrFlag,
    valuationGrowth: p.valuationGrowth,
    valuationGrowthGap: p.valuationGrowthGap,
    stake: p.stake,
    gain: p.gain,
    gainEbitdaGrowth: p.gainByDriver?.ebitdaGrowth ?? null,
    gainMultipleExpansion: p.gainByDriver?.multipleExpansion ?? null,
    gainDebtPaydown: p.gainByDriver?.debtPaydown ?? null,
    gainOther: p.gainByDriver?.other ?? null,
    gainRevenueGrowth: p.gainByDriver?.revenueGrowth ?? null,
    gainMarginChange: p.gainByDriver?.marginChange ?? null,
    gainNotCalculable: p.gainNotCalculable,
    entryMultipleBand: multipleLabels.get(p.entryMultipleBand) ?? p.entryMultipleBand,
    entryLeverageBand: leverageLabels.get(p.entryLeverageBand) ?? p.entryLeverageBand,
    investmentId: p.id,
    payments: p.payments,
    currency: bookCurrency,
    positionCurrency: p.converted?.from ?? bookCurrency,
    entryCurrency: currencyOf(p.entry),
    currentCurrency: currencyOf(p.current),
    gainExchangeRate: p.gainByDriver?.exchangeRate ?? null,
    ratesMissing:
      p.converted?.ratesMissing
        ?.flatMap(({ currency, days }) => days.map((day) => `${currency} ${day}`))
        .join(', ') ?? null,
  };
}

/** Whether anything of a row is in another currency than the book's. */
const isInAnother = (p: ValueCreationPosition): boolean =>
  p.converted !== undefined || p.entry?.currency !== undefined || p.current?.currency !== undefined;

/** The positions of a view that pass its filters: the rule a page filters its own rows by. */
export function filteredPositions(
  view: ValueCreation,
  filters: ValueCreationFilters,
): ValueCreationPosition[] {
  return view.positions.filter((p) => matchesValueCreationFilters(p, filters));
}

/**
 * The positions as CSV: a header line and one line per position that passes the filters (every
 * position when none is set), with the band labels of the view. The columns are those of the view,
 * whatever a filter leaves of it.
 */
export function valueCreationCsv(
  view: ValueCreation,
  bookCurrency: string,
  filters: ValueCreationFilters = {},
): string {
  const columns = [
    ...VALUE_CREATION_CSV_COLUMNS,
    ...(view.positions.some(isInAnother) ? VALUE_CREATION_CURRENCY_COLUMNS : []),
  ];
  const multipleLabels = new Map(view.cohorts.byEntryMultiple.map((c) => [c.key, c.label]));
  const leverageLabels = new Map(view.cohorts.byEntryLeverage.map((c) => [c.key, c.label]));
  return toCsv(
    columns,
    filteredPositions(view, filters).map((p) => {
      const cells = csvCells(p, multipleLabels, leverageLabels, bookCurrency);
      return columns.map((column) => cells[column] ?? '');
    }),
  );
}
