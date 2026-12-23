import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  CalcError,
  D,
  FIT_MEASURES,
  accountChecks,
  againstLimit,
  allInCoupon,
  allocateWaterfall,
  antiDilutionAdjustment,
  asConvertedShares,
  bandIndexOf,
  capitalizePik,
  cashOnCash,
  claimTotal,
  commitmentAccount,
  commitmentCounts,
  commitmentTakes,
  conversionRatio,
  conversionRatioWords,
  costHeldOn,
  costPerShare,
  currentYield,
  dealFit,
  directAlpha,
  distributionParts,
  dscr,
  ebitdaMargin,
  entryCohortBands,
  entrySnapshot,
  entryStake,
  evToEbitda,
  exposureAgainstRanges,
  figuresAsTheyTravel,
  gainByDriver,
  hasFlowBetween,
  heldMultipleMark,
  holdingFindings,
  holdingsOnDate,
  impliedCompanyValue,
  impliedStakeMark,
  incomeYield,
  indexedLevel,
  interestCoverage,
  investmentCounts,
  investmentTakes,
  ksPme,
  latestLockedBefore,
  latestPeriod,
  lockedForOrAfter,
  markComparison,
  markOnDate,
  median,
  leverageThroughTranche,
  loanToValue,
  navRollForward,
  netDebtToEbitda,
  netValueChange,
  ownershipOnDate,
  pacingByVintage,
  parRollForward,
  partSold,
  partThroughFund,
  partsSoldTogether,
  payoffCurve,
  payoffCurveOnDate,
  pikShareDividend,
  planHeadline,
  planMetrics,
  pooledFigures,
  pooledOnDate,
  positionOnDate,
  previousQuarterEnd,
  quartersBetween,
  reportedAsItTravels,
  reportedBesideOurs,
  reportedChange,
  reportedCompanyValue,
  restatedForSplits,
  saleOfAll,
  sameQuarterPriorYear,
  securityAccrual,
  securityPreference,
  sharesOutstanding,
  sinceEntryMeasures,
  sourceCrossCheck,
  splitFindings,
  statementMark,
  statementTieTolerance,
  tableTieOut,
  takahashiAlexander,
  toDecimalString,
  toDollars,
  totalGain,
  turnBands,
  underwritingComparison,
  unfunded,
  valueChange,
  valueCreationAttribution,
  valueCreationBridge,
  valueCreationRollup,
  waterfallOnDate,
  weightedAverage,
  xirr,
  yieldToMaturity,
} from './index.js';
import { capitalAnswer } from './test-kit/capital-answers.js';
import type { VehicleCase } from './test-kit/capital-answers.js';
import { afterASaleAnswers, statedAnswers } from './test-kit/stated-answers.js';
import type { SaleQuestions, StatedQuestions } from './test-kit/stated-answers.js';
import type {
  AccountRecord,
  AccrualTerms,
  AntiDilutionInput,
  BridgePoint,
  CashFlow,
  CommitmentHeld,
  ConversionTerms,
  CostInput,
  Decimal,
  DistributionPart,
  ExposureLineInput,
  ExposureRange,
  FundFlow,
  FundMark,
  HeldMultipleInput,
  HeldThroughFund,
  HoldingsInput,
  ImpliedValueInput,
  IndexPoint,
  InvestmentHeld,
  LimitInput,
  MarkComparisonInput,
  MarkInput,
  NetValueChangeInput,
  OperatingFigures,
  OurReturns,
  OwnershipInput,
  OwnershipTerms,
  PacingInput,
  PartSold,
  PaymentFrequency,
  PayoffCurveInput,
  PayoffCurveOnDateInput,
  PeriodRow,
  PikShareInput,
  PlanFigures,
  PositionOnDate,
  PositionOnDateInput,
  PreferenceTerms,
  ReportedFigure,
  ReportedReturns,
  ReportedTolerance,
  RollupPosition,
  SaleOfAll,
  SecurityEvent,
  SharesOutstandingInput,
  SplitFindingsInput,
  StakeMarkInput,
  StatementLines,
  TieOutInput,
  TieTolerances,
  UnderwritingCase,
  UnderwritingInputs,
  UnderwritingTolerances,
  WaterfallAllocationInput,
  WaterfallClass,
  WaterfallInput,
  WaterfallStackInput,
  WaterfallTerms,
} from './index.js';

/**
 * Golden-file tests (docs/08 section 9). The same fixture files are run by the Python cross-check
 * in apps/worker-py, so a value is only ever trusted when two implementations agree on it.
 */

interface Fixture {
  id: string;
  function: string;
  note: string;
  input: Record<string, unknown>;
  expected: Record<string, unknown>;
  tolerance: string;
}

const fixturesDir = join(import.meta.dirname, '..', 'fixtures');
const fixtures: Fixture[] = readdirSync(fixturesDir)
  .filter((f) => f.endsWith('.json'))
  .sort()
  .map((f) => JSON.parse(readFileSync(join(fixturesDir, f), 'utf8')) as Fixture);

function expectClose(actual: Decimal | null, expected: unknown, tolerance: string): void {
  if (expected === null) {
    expect(actual).toBeNull();
    return;
  }
  const want = expected as string;
  expect(actual, `expected ${want} but got null`).not.toBeNull();
  const diff = actual!.minus(D(want)).abs();
  expect(diff.lte(D(tolerance)), `expected ${want}, got ${actual!.toString()}`).toBe(true);
}

const flowsOf = (v: unknown): CashFlow[] => v as CashFlow[];

/** The codes a rule refuses a list of cases with; null for a case it answered. */
function refusals<T>(cases: readonly T[], run: (c: T) => unknown): (string | null)[] {
  return cases.map((c) => {
    try {
      run(c);
    } catch (error) {
      if (error instanceof CalcError) return error.code;
      throw error;
    }
    return null;
  });
}

/*
 * The terms a version of a class can record, by the rule that reads them (docs/08 section 15). A
 * fixture states the terms a case records and no others, so a term it does not state is not
 * recorded (null), and a key no rule knows is a mistake in the fixture, never a silent null.
 */
const DIVIDEND_TERM_KEYS = [
  'dividendRate',
  'dividendForm',
  'dividendElectionDefault',
  'dividendCumulative',
  'compounding',
  'dayCount',
  'accrualStartDate',
  'firstCompoundingDate',
] as const;
const CLASS_BASE_KEYS = ['originalIssuePrice', 'preferenceBase', 'preferenceStatedAmount'] as const;
const ACCRUAL_KEYS = ['base', ...DIVIDEND_TERM_KEYS] as const;
const PREFERENCE_KEYS = [
  ...CLASS_BASE_KEYS,
  'preferenceMultiple',
  'accruedInPreference',
  'minimumMultiple',
  'minimumReturnRate',
  ...DIVIDEND_TERM_KEYS,
] as const;
const CONVERSION_KEYS = [
  ...CLASS_BASE_KEYS,
  ...DIVIDEND_TERM_KEYS,
  'conversionPrice',
  'conversionRatioStated',
  'conversionNumerator',
  'accruedOnConversion',
] as const;

type StatedVersion = { effectiveFrom: string } & Record<string, unknown>;

function recorded<T>(version: StatedVersion, keys: readonly string[]): T {
  const unknown = Object.keys(version).filter((k) => k !== 'effectiveFrom' && !keys.includes(k));
  if (unknown.length > 0) throw new Error(`a fixture states an unknown term: ${unknown.join()}`);
  // The fixture is the record: its codes and figures are what a version would hold.
  return { ...Object.fromEntries(keys.map((k) => [k, null])), ...version } as T;
}

interface SecuritiesCase {
  name: string;
  rule: string;
  asOf: string;
  versions: StatedVersion[];
  events: SecurityEvent[];
}
const OWNERSHIP_KEYS = [
  ...CONVERSION_KEYS,
  'convertible',
  'underlyingClassId',
  'saleConversionPrice',
] as const;
const WATERFALL_KEYS = [
  ...OWNERSHIP_KEYS,
  'preferenceMultiple',
  'accruedInPreference',
  'minimumMultiple',
  'minimumReturnRate',
  'seniorityRank',
  'participation',
  'participationCapMultiple',
  'participationCapBasis',
  'exercisePrice',
  'participationThreshold',
  'saleRepaymentMultiple',
  'rights',
] as const;

/** A class as a file states it: its versions state the terms they record and no others. */
interface StatedClass {
  id: string;
  securityType: string;
  versions: StatedVersion[];
}

/** A case of a file that names its records once: the record it starts from and what differs. */
type RecordCase = { name: string; record?: string } & Record<string, unknown>;

/**
 * A case as it states a company's record. A list the case states takes the place of the record's;
 * "moreEvents" and "moreMovements" follow the record's own; and a class under "changedClasses"
 * takes the place of the record's class of the same id, or is added.
 */
function statedCase(
  c: RecordCase,
  records: Record<string, Record<string, unknown>>,
): Record<string, unknown> {
  if (c.record === undefined) return c;
  const full: Record<string, unknown> = { ...records[c.record] };
  for (const [key, value] of Object.entries(c)) {
    if (key === 'changedClasses') {
      const changed = new Map((value as StatedClass[]).map((cls) => [cls.id, cls]));
      const kept = (full.classes as StatedClass[]).map((cls) => {
        const mine = changed.get(cls.id);
        changed.delete(cls.id);
        return mine ?? cls;
      });
      full.classes = [...kept, ...changed.values()];
    } else if (key === 'moreEvents') {
      full.events = [...(full.events as unknown[]), ...(value as unknown[])];
    } else if (key === 'moreMovements') {
      full.movements = [...(full.movements as unknown[]), ...(value as unknown[])];
    } else if (key !== 'record') {
      full[key] = value;
    }
  }
  return full;
}

/** The classes of a stack as rules 15.7 to 15.9 read them; a version states its rights when it has any. */
function waterfallClasses(classes: readonly StatedClass[]): WaterfallStackInput['classes'] {
  return classes.map((cls) => ({
    ...cls,
    versions: cls.versions.map((v) => ({
      ...recorded<WaterfallTerms>(v, WATERFALL_KEYS),
      rights: (v.rights ?? []) as WaterfallTerms['rights'],
    })),
  }));
}

describe('golden fixtures', () => {
  it('has at least the 16 cases docs/08 requires', () => {
    expect(fixtures.length).toBeGreaterThanOrEqual(16);
  });

  for (const fx of fixtures) {
    it(`${fx.id}: ${fx.note.slice(0, 80)}`, () => {
      const tol = fx.tolerance;
      switch (fx.function) {
        case 'xirr': {
          const r = xirr(flowsOf(fx.input.flows));
          expectClose(r.value, fx.expected.value, tol);
          expect(r.reason ?? null).toBe(fx.expected.reason);
          expect(r.shortPeriod).toBe(fx.expected.shortPeriod);
          break;
        }
        case 'xirr_and_unfunded': {
          const r = xirr(flowsOf(fx.input.flows));
          expectClose(r.value, fx.expected.irr, tol);
          expect(r.reason ?? null).toBe(fx.expected.reason);
          const u = unfunded(
            fx.input.commitment as string,
            fx.input.contributions as string,
            fx.input.recallableDistributions as string,
          );
          expectClose(u, fx.expected.unfunded, tol);
          break;
        }
        case 'value_change': {
          const cases = fx.input.cases as { current: string | null; prior: string | null }[];
          const results = fx.expected.results as (string | null)[];
          expect(results.length).toBe(cases.length);
          cases.forEach((c, i) => expectClose(valueChange(c.current, c.prior), results[i], tol));
          break;
        }
        case 'operating_ratios': {
          const cases = fx.input.cases as {
            ev: string;
            netDebt: string;
            ebitda: string;
            revenue: string;
          }[];
          const results = fx.expected.results as Record<string, string | null>[];
          cases.forEach((c, i) => {
            const e = results[i]!;
            expectClose(evToEbitda(c.ev, c.ebitda), e.evToEbitda, tol);
            expectClose(netDebtToEbitda(c.netDebt, c.ebitda), e.netDebtToEbitda, tol);
            expectClose(ebitdaMargin(c.ebitda, c.revenue), e.ebitdaMargin, tol);
          });
          break;
        }
        case 'same_quarter_prior_year': {
          const cases = fx.input.cases as { target: string; rows: { periodEnd: string }[] }[];
          const results = fx.expected.results as (string | null)[];
          cases.forEach((c, i) => {
            const rows: PeriodRow[] = c.rows.map((r) => ({
              ...r,
              status: 'approved',
              isEntrySnapshot: false,
            }));
            const found = sameQuarterPriorYear(rows, c.target, {
              toleranceDays: fx.input.toleranceDays as number,
            });
            expect(found?.periodEnd ?? null).toBe(results[i]);
          });
          break;
        }
        case 'latest_period': {
          const rows = fx.input.rows as PeriodRow[];
          expect(latestPeriod(rows, fx.input.reportingDate as string)?.periodEnd).toBe(
            fx.expected.periodEnd,
          );
          expect(entrySnapshot(rows)?.periodEnd).toBe(fx.expected.entrySnapshotPeriodEnd);
          break;
        }
        case 'to_dollars': {
          const cases = fx.input.cases as { value: string; unit: string }[];
          const results = fx.expected.results as string[];
          cases.forEach((c, i) => {
            const e = results[i]!;
            if (e.startsWith('THROWS:')) {
              expect(() => toDollars(c.value, c.unit)).toThrow(CalcError);
              try {
                toDollars(c.value, c.unit);
              } catch (err) {
                expect((err as CalcError).code).toBe(e.slice('THROWS:'.length));
              }
            } else {
              expect(toDollars(c.value, c.unit).eq(e)).toBe(true);
            }
          });
          break;
        }
        case 'nav_roll_forward': {
          const cases = fx.input.cases as Parameters<typeof navRollForward>[0][];
          const results = fx.expected.results as { passed: boolean; difference: string }[];
          cases.forEach((c, i) => {
            const r = navRollForward(c, fx.input.toleranceUsd as string);
            expect(r.passed).toBe(results[i]!.passed);
            expectClose(r.difference, results[i]!.difference, tol);
          });
          break;
        }
        case 'pme': {
          const input = {
            flows: flowsOf(fx.input.flows),
            nav: fx.input.nav as string,
            navDate: fx.input.navDate as string,
            index: fx.input.index as IndexPoint[],
          };
          expectClose(ksPme(input), fx.expected.ksPme, tol);
          const da = directAlpha(input);
          expectClose(da.value, fx.expected.directAlpha, tol);
          expectClose(da.irr.value, fx.expected.adjustedIrr, tol);
          const plain = xirr([...input.flows, { date: input.navDate, amount: input.nav }]);
          expectClose(plain.value, fx.expected.plainIrr, tol);
          break;
        }
        case 'attribution': {
          type P = Parameters<typeof valueCreationAttribution>[0];
          const r = valueCreationAttribution(fx.input.entry as P, fx.input.current as P);
          expect(r).not.toBeNull();
          for (const key of [
            'equityAtEntry',
            'equityCurrent',
            'revenueGrowth',
            'marginChange',
            'multipleChange',
            'netDebtChange',
            'total',
          ] as const) {
            expectClose(r![key], fx.expected[key], tol);
          }
          expect(
            r!.revenueGrowth
              .plus(r!.marginChange)
              .plus(r!.multipleChange)
              .plus(r!.netDebtChange)
              .eq(r!.total),
          ).toBe(true);
          const nc = fx.input.nullCase as { entry: P; current: P };
          expect(valueCreationAttribution(nc.entry, nc.current)).toBe(fx.expected.nullCase);
          break;
        }
        case 'value_creation_bridge': {
          const cases = fx.input.cases as { entry: BridgePoint; current: BridgePoint }[];
          const results = fx.expected.results as Record<string, unknown>[];
          expect(results.length).toBe(cases.length);
          cases.forEach((c, i) => {
            const e = results[i]!;
            const r = valueCreationBridge(c.entry, c.current);
            expect(r.reason ?? null).toBe(e.reason);
            if (e.reason !== null) {
              expect(r.value).toBeNull();
              return;
            }
            const b = r.value!;
            for (const key of [
              'equityAtEntry',
              'equityCurrent',
              'ebitdaGrowth',
              'multipleExpansion',
              'debtPaydown',
              'total',
              'revenueGrowth',
              'marginChange',
            ] as const) {
              expectClose(b[key], e[key], tol);
            }
            // The parts are the whole, to the last place: no tolerance here.
            expect(b.ebitdaGrowth.plus(b.multipleExpansion).plus(b.debtPaydown).eq(b.total)).toBe(
              true,
            );
            expect(b.equityCurrent.minus(b.equityAtEntry).eq(b.total)).toBe(true);
            if (b.revenueGrowth !== null && b.marginChange !== null)
              expect(b.revenueGrowth.plus(b.marginChange).eq(b.ebitdaGrowth)).toBe(true);
            const shares = e.shares as Record<string, string> | null;
            if (shares === null) expect(b.shares).toBeNull();
            else {
              expect(b.shares).not.toBeNull();
              for (const key of ['ebitdaGrowth', 'multipleExpansion', 'debtPaydown'] as const)
                expectClose(b.shares![key], shares[key], tol);
            }
          });
          break;
        }
        case 'since_entry_measures': {
          const cases = fx.input.cases as { entry: OperatingFigures; current: OperatingFigures }[];
          const results = fx.expected.results as Record<string, string | null>[];
          expect(results.length).toBe(cases.length);
          const equityOf = (p: OperatingFigures): Decimal | null =>
            p.ev === null || p.netDebt === null ? null : D(p.ev).minus(D(p.netDebt));
          cases.forEach((c, i) => {
            const e = results[i]!;
            const m = sinceEntryMeasures(c.entry, c.current);
            for (const key of [
              'ebitdaGrowth',
              'evGrowth',
              'equityValueGrowth',
              'multipleChange',
              'netLeverageChange',
              'netDebtChange',
            ] as const) {
              expectClose(m[key], e[key], tol);
            }
            expectClose(indexedLevel(c.current.ebitda, c.entry.ebitda), e.ebitdaIndex, tol);
            expectClose(indexedLevel(c.current.ev, c.entry.ev), e.evIndex, tol);
            expectClose(
              indexedLevel(equityOf(c.current), equityOf(c.entry)),
              e.equityValueIndex,
              tol,
            );
          });
          break;
        }
        case 'gain_by_driver': {
          const bridges = fx.input.bridges as Record<
            string,
            { entry: BridgePoint; current: BridgePoint }
          >;
          const cases = fx.input.cases as {
            bridge: string;
            distributions: string;
            nav: string;
            invested: string;
          }[];
          const results = fx.expected.results as Record<string, string | null>[];
          expect(results.length).toBe(cases.length);
          cases.forEach((c, i) => {
            const e = results[i]!;
            const points = bridges[c.bridge]!;
            const bridge = valueCreationBridge(points.entry, points.current).value!;
            const gain = totalGain(c.distributions, c.nav, c.invested);
            expectClose(gain, e.gain, tol);
            const r = gainByDriver(gain, c.invested, bridge);
            if ('split' in e) {
              expect(r.value).toBeNull();
              expect(r.reason).toBe(e.reason);
              return;
            }
            expect(r.reason).toBeUndefined();
            const split = r.value!;
            for (const key of [
              'stake',
              'ebitdaGrowth',
              'multipleExpansion',
              'debtPaydown',
              'other',
              'revenueGrowth',
              'marginChange',
            ] as const) {
              expectClose(split[key], e[key], tol);
            }
            expectClose(entryStake(c.invested, bridge.equityAtEntry), e.stake, tol);
            // The four parts are the gain, to the last place: no tolerance here.
            expect(
              split.ebitdaGrowth
                .plus(split.multipleExpansion)
                .plus(split.debtPaydown)
                .plus(split.other)
                .eq(gain!),
            ).toBe(true);
          });
          break;
        }
        case 'value_creation_rollup': {
          const input = fx.input as {
            asOf: string;
            edges: { multiple: string[]; leverage: string[] };
            positions: (RollupPosition & { id: string })[];
            cases: string[][];
          };
          const results = fx.expected.results as unknown[];
          expect(results.length).toBe(input.cases.length);
          const bands = {
            byEntryMultiple: entryCohortBands(input.edges.multiple),
            byEntryLeverage: entryCohortBands(input.edges.leverage),
          };
          input.cases.forEach((ids, i) => {
            const rows = input.positions.filter((p) => ids.includes(p.id));
            expect(rows.length).toBe(ids.length);
            // The figures as they travel: the golden strings, to the letter.
            expect(valueCreationRollup(rows, bands), `case ${i + 1}`).toEqual(results[i]);
          });
          break;
        }
        case 'position_on_date': {
          const input = fx.input as {
            positions: Record<string, Omit<PositionOnDateInput, 'asOf'>>;
            cases: { position: string; asOf: string }[];
            pools: { positions: string[]; asOf: string }[];
          };
          const on = (name: string, asOf: string): PositionOnDate =>
            positionOnDate({ ...input.positions[name]!, asOf });
          // Each answer as it travels: the golden strings, to the letter.
          expect(
            input.cases.map(({ position, asOf }) => {
              const held = on(position, asOf);
              return {
                ...pooledFigures(pooledOnDate([held])),
                reported: reportedAsItTravels(held.reported),
              };
            }),
          ).toEqual(fx.expected.cases);
          expect(
            input.pools.map(({ positions, asOf }) =>
              pooledFigures(pooledOnDate(positions.map((name) => on(name, asOf)))),
            ),
          ).toEqual(fx.expected.pools);
          break;
        }
        case 'stated_totals':
          expect(statedAnswers(fx.input as unknown as StatedQuestions)).toEqual(fx.expected);
          break;
        case 'after_a_sale':
          expect(afterASaleAnswers(fx.input as unknown as SaleQuestions)).toEqual(fx.expected);
          break;
        case 'entry_bands': {
          const sets = fx.input.bandSets as { edges: string[]; values: string[] }[];
          const expected = fx.expected.bandSets as (
            string | { labels: string[]; indexes: number[] }
          )[];
          expect(expected.length).toBe(sets.length);
          sets.forEach((set, i) => {
            const e = expected[i]!;
            if (typeof e === 'string') {
              const code = e.slice('THROWS:'.length);
              for (const run of [
                (): unknown => turnBands(set.edges),
                (): unknown => bandIndexOf('9', set.edges),
              ]) {
                expect(run).toThrow(CalcError);
                try {
                  run();
                } catch (err) {
                  expect((err as CalcError).code).toBe(code);
                }
              }
              return;
            }
            const bands = turnBands(set.edges);
            expect(bands.map((b) => b.label)).toEqual(e.labels);
            expect(bands.map((b) => b.index)).toEqual(e.labels.map((_, n) => n));
            expect(set.values.map((v) => bandIndexOf(v, set.edges))).toEqual(e.indexes);
          });
          const averages = fx.input.weightedAverages as { weight: string; value: string }[][];
          const wanted = fx.expected.weightedAverages as (string | null)[];
          expect(wanted.length).toBe(averages.length);
          averages.forEach((items, i) => expectClose(weightedAverage(items), wanted[i], tol));
          break;
        }
        case 'deal_fit': {
          type Inputs = Parameters<typeof dealFit>[0];
          const thresholds = fx.input.thresholds as Parameters<typeof dealFit>[1];
          const cases = fx.input.cases as Inputs[];
          const wanted = fx.expected.cases as Record<string, string | null>[];
          expect(wanted.length).toBe(cases.length);
          cases.forEach((inputs, i) => {
            const measures = dealFit(inputs, thresholds);
            expect(measures.map((m) => m.key)).toEqual(FIT_MEASURES);
            for (const m of measures) {
              expectClose(m.score, wanted[i]![m.key], tol);
              // A measure has a score or a reason it has none, never both and never neither.
              expect(m.score === null, `case ${i + 1} ${m.key}`).toBe(m.missing !== null);
            }
          });
          const lists = fx.input.medians as string[][];
          const medians = fx.expected.medians as (string | null)[];
          expect(medians.length).toBe(lists.length);
          lists.forEach((values, i) => expectClose(median(values), medians[i], tol));
          break;
        }
        case 'plan_tracking': {
          const input = fx.input as {
            onPlanTolerance: string;
            plans: Record<string, PlanFigures[]>;
            cases: { plan: string; quarter: PlanFigures | null }[];
          };
          const results = fx.expected.results as { metrics: unknown[]; headline: string | null }[];
          expect(results.length).toBe(input.cases.length);
          input.cases.forEach((c, i) => {
            const rows = planMetrics(input.plans[c.plan]!, c.quarter, input.onPlanTolerance);
            // The rows as they travel: the golden strings, to the letter.
            expect(rows, `case ${i + 1}`).toEqual(results[i]!.metrics);
            expect(planHeadline(rows), `case ${i + 1}`).toBe(results[i]!.headline);
          });
          break;
        }
        case 'underwriting_comparison': {
          const input = fx.input as {
            tolerances: UnderwritingTolerances;
            cases: { case: UnderwritingCase; inputs: UnderwritingInputs }[];
          };
          const results = fx.expected.results as unknown[];
          expect(results.length).toBe(input.cases.length);
          input.cases.forEach((c, i) => {
            // The comparison as it travels: the golden strings, to the letter.
            expect(
              underwritingComparison(c.case, c.inputs, input.tolerances),
              `case ${i + 1}`,
            ).toEqual(results[i]);
          });
          break;
        }
        case 'statement_mark': {
          type Read = { value: string; unit: string } | null;
          const input = fx.input as {
            settings: TieTolerances & { contributionsTolerancePct: string };
            cases: {
              lines: Record<Exclude<keyof StatementLines, 'share'>, Read>;
              share: string | null;
              recordContributions: string;
            }[];
          };
          const results = fx.expected.results as { tieToleranceUsd: string; mark: unknown }[];
          expect(results.length).toBe(input.cases.length);
          const dollars = (line: Read): string | null =>
            line === null ? null : toDollars(line.value, line.unit).toFixed();
          input.cases.forEach((c, i) => {
            // The tolerance follows the units the five balance lines were read in.
            const read = [
              c.lines.beginningBalance,
              c.lines.contributionsInPeriod,
              c.lines.distributionsInPeriod,
              c.lines.netGainLoss,
              c.lines.endingBalance,
            ].flatMap((line) => (line === null ? [] : [line.unit]));
            const tieToleranceUsd = statementTieTolerance(read, input.settings);
            expect(tieToleranceUsd.toFixed(), `case ${i + 1}`).toBe(results[i]!.tieToleranceUsd);
            // The answer as it travels: the golden strings, to the letter.
            expect(
              statementMark(
                {
                  beginningBalance: dollars(c.lines.beginningBalance),
                  contributionsInPeriod: dollars(c.lines.contributionsInPeriod),
                  distributionsInPeriod: dollars(c.lines.distributionsInPeriod),
                  netGainLoss: dollars(c.lines.netGainLoss),
                  endingBalance: dollars(c.lines.endingBalance),
                  contributionsToDate: dollars(c.lines.contributionsToDate),
                  share: c.share,
                },
                c.recordContributions,
                {
                  tieToleranceUsd,
                  contributionsTolerancePct: input.settings.contributionsTolerancePct,
                },
              ),
              `case ${i + 1}`,
            ).toEqual(results[i]!.mark);
          });
          break;
        }
        case 'fund_commitment_account': {
          const input = fx.input as {
            settings: {
              toleranceDays: number;
              incomeYieldQuarters: number;
              reportedTolerance: ReportedTolerance;
            };
            parts: {
              noticeAmount: string;
              fundedAmount: string;
              parts: DistributionPart[] | null;
            }[];
            accounts: {
              commitment: string;
              asOf: string;
              flows: FundFlow[];
              marks: FundMark[] | null;
              exitDate: string | null;
            }[];
            yields: { quarterEnd: string; flows: FundFlow[]; marks: FundMark[] | null }[];
            beside: { ours: OurReturns; reported: ReportedReturns }[];
            changes: { current: ReportedFigure; prior: ReportedFigure | null }[];
            netChanges: NetValueChangeInput[];
            /** What each implementation must refuse, by the rule that refuses it. */
            refused: (
              | {
                  rule: 'account';
                  commitment: string;
                  asOf: string;
                  flows: FundFlow[];
                  marks: FundMark[] | null;
                  exitDate: string | null;
                }
              | { rule: 'yield'; quarterEnd: string; flows: FundFlow[]; marks: FundMark[] | null }
              | {
                  rule: 'parts';
                  noticeAmount: string;
                  fundedAmount: string;
                  parts: DistributionPart[];
                }
            )[];
          };
          const expected = fx.expected as Record<keyof Omit<typeof input, 'settings'>, unknown[]>;
          const { settings } = input;
          // Each answer as it travels: the golden strings, to the letter, the IRR among them.
          expect(
            input.parts.map((c) => distributionParts(c.noticeAmount, c.fundedAmount, c.parts)),
          ).toEqual(expected.parts);
          expect(
            input.accounts.map((c) =>
              commitmentAccount({
                commitment: c.commitment,
                flows: c.flows,
                asOf: c.asOf,
                marks: c.marks,
                exitDate: c.exitDate,
              }),
            ),
          ).toEqual(expected.accounts);
          expect(
            input.yields.map((c) =>
              incomeYield({
                quarterEnd: c.quarterEnd,
                flows: c.flows,
                marks: c.marks,
                windowQuarters: settings.incomeYieldQuarters,
                toleranceDays: settings.toleranceDays,
              }),
            ),
          ).toEqual(expected.yields);
          expect(
            input.beside.map((c) =>
              reportedBesideOurs(c.ours, c.reported, settings.reportedTolerance),
            ),
          ).toEqual(expected.beside);
          expect(input.changes.map((c) => reportedChange(c.current, c.prior))).toEqual(
            expected.changes,
          );
          // Beside the change net of cash, the plain change of the mark it is judged in place of.
          expect(
            input.netChanges.map((c) => {
              const plain = valueChange(c.end, c.begin);
              return {
                ...netValueChange({
                  end: c.end,
                  begin: c.begin,
                  contributions: c.contributions,
                  distributions: c.distributions,
                }),
                plainChange: plain === null ? null : toDecimalString(plain),
              };
            }),
          ).toEqual(expected.netChanges);
          // Each of these is refused with the library's own error, never answered.
          const refuses = (run: () => unknown): boolean => {
            try {
              run();
              return false;
            } catch (error) {
              if (error instanceof CalcError) return true;
              throw error;
            }
          };
          expect(
            input.refused.map((c) =>
              refuses(() => {
                if (c.rule === 'account')
                  return commitmentAccount({
                    commitment: c.commitment,
                    flows: c.flows,
                    asOf: c.asOf,
                    marks: c.marks,
                    exitDate: c.exitDate,
                  });
                if (c.rule === 'yield')
                  return incomeYield({
                    quarterEnd: c.quarterEnd,
                    flows: c.flows,
                    marks: c.marks,
                    windowQuarters: settings.incomeYieldQuarters,
                    toleranceDays: settings.toleranceDays,
                  });
                return distributionParts(c.noticeAmount, c.fundedAmount, c.parts);
              }),
            ),
          ).toEqual(expected.refused);
          break;
        }
        case 'statement_account_checks': {
          type Read = { value: string; unit: string } | null;
          type LineKey =
            Exclude<keyof StatementLines, 'share'> | 'distributionsToDate' | 'unfunded';
          const input = fx.input as {
            settings: TieTolerances & { contributionsTolerancePct: string };
            cases: {
              lines: Record<LineKey, Read>;
              share: string | null;
              record: AccountRecord;
            }[];
          };
          const results = fx.expected.results as {
            tieToleranceUsd: string;
            checkToleranceUsd: string;
            mark: unknown;
            checks: unknown;
          }[];
          expect(results.length).toBe(input.cases.length);
          const dollars = (line: Read): string | null =>
            line === null ? null : toDollars(line.value, line.unit).toFixed();
          const unitsOf = (lines: readonly Read[]): string[] =>
            lines.flatMap((line) => (line === null ? [] : [line.unit]));
          input.cases.forEach((c, i) => {
            const { contributionsTolerancePct } = input.settings;
            const balance = [
              c.lines.beginningBalance,
              c.lines.contributionsInPeriod,
              c.lines.distributionsInPeriod,
              c.lines.netGainLoss,
              c.lines.endingBalance,
            ];
            // Rule 12.1 ties the five balance lines by their own units, as it always has.
            const tieToleranceUsd = statementTieTolerance(unitsOf(balance), input.settings);
            // Rule 13.5 takes the coarsest unit any line of the statement was read in.
            const checkToleranceUsd = statementTieTolerance(
              unitsOf([
                ...balance,
                c.lines.contributionsToDate,
                c.lines.distributionsToDate,
                c.lines.unfunded,
              ]),
              input.settings,
            );
            const mark = statementMark(
              {
                beginningBalance: dollars(c.lines.beginningBalance),
                contributionsInPeriod: dollars(c.lines.contributionsInPeriod),
                distributionsInPeriod: dollars(c.lines.distributionsInPeriod),
                netGainLoss: dollars(c.lines.netGainLoss),
                endingBalance: dollars(c.lines.endingBalance),
                contributionsToDate: dollars(c.lines.contributionsToDate),
                share: c.share,
              },
              c.record.paidIn,
              { tieToleranceUsd, contributionsTolerancePct },
            );
            const checks = accountChecks(
              {
                beginningBalance: dollars(c.lines.beginningBalance),
                contributionsToDate: dollars(c.lines.contributionsToDate),
                distributionsToDate: dollars(c.lines.distributionsToDate),
                unfunded: dollars(c.lines.unfunded),
                share: c.share,
              },
              c.record,
              { tieToleranceUsd: checkToleranceUsd, contributionsTolerancePct },
            );
            expect(
              {
                tieToleranceUsd: tieToleranceUsd.toFixed(),
                checkToleranceUsd: checkToleranceUsd.toFixed(),
                // What rule 12.1 answers stands beside the new checks, unchanged.
                mark: {
                  value: mark.value,
                  reason: mark.reason,
                  ties: mark.ties,
                  contributionsDiffer: mark.contributionsCheck.differs,
                },
                checks,
              },
              `case ${i + 1}`,
            ).toEqual(results[i]);
          });
          break;
        }
        case 'suggested_mark': {
          const input = fx.input as {
            varianceFlag: string;
            stake: StakeMarkInput[];
            heldMultiple: HeldMultipleInput[];
            comparisons: Omit<MarkComparisonInput, 'varianceFlag'>[];
            crossChecks: { other: string | null; suggested: string | null }[];
          };
          const expected = fx.expected as Record<
            keyof Omit<typeof input, 'varianceFlag'>,
            unknown[]
          >;
          // Each answer as it travels: the golden strings, to the letter.
          expect(input.stake.map(impliedStakeMark)).toEqual(expected.stake);
          expect(input.heldMultiple.map(heldMultipleMark)).toEqual(expected.heldMultiple);
          expect(
            input.comparisons.map((c) =>
              markComparison({ ...c, varianceFlag: input.varianceFlag }),
            ),
          ).toEqual(expected.comparisons);
          expect(
            input.crossChecks.map((c) =>
              sourceCrossCheck(c.other, c.suggested, input.varianceFlag),
            ),
          ).toEqual(expected.crossChecks);
          break;
        }
        case 'reference_marks': {
          const input = fx.input as {
            toleranceDays: number;
            cases: {
              quarterEnd: string;
              marks: { id: string; periodEnd: string; state: string }[];
              flows: { date: string }[];
            }[];
            previousQuarterEnd: { quarterEnd: string }[];
            quartersBetween: { from: string; to: string }[];
          };
          const expected = fx.expected as {
            results: unknown[];
            previousQuarterEnd: string[];
            quartersBetween: number[];
          };
          expect(expected.results.length).toBe(input.cases.length);
          const answers = input.cases.map((c) => {
            const found = latestLockedBefore(c.marks, c.quarterEnd, input.toleranceDays);
            return {
              reference:
                found === null
                  ? null
                  : {
                      mark: found.mark.id,
                      reportsFor: found.reportsFor,
                      previousQuarter: found.previousQuarter,
                      ageQuarters: found.ageQuarters,
                    },
              lockedForOrAfter: lockedForOrAfter(c.marks, c.quarterEnd, input.toleranceDays),
              // Rule 12.2's test: a flow after the reference mark's own date, on or before the quarter end.
              flowsSinceReference:
                found === null ? null : hasFlowBetween(c.flows, found.mark.periodEnd, c.quarterEnd),
            };
          });
          expect(answers).toEqual(expected.results);
          expect(input.previousQuarterEnd.map((c) => previousQuarterEnd(c.quarterEnd))).toEqual(
            expected.previousQuarterEnd,
          );
          expect(input.quartersBetween.map((c) => quartersBetween(c.from, c.to))).toEqual(
            expected.quartersBetween,
          );
          break;
        }
        case 'credit_yield': {
          type Terms = Parameters<typeof allInCoupon>[0];
          expectClose(allInCoupon(fx.input.terms as Terms), fx.expected.allInCoupon, tol);
          expectClose(
            allInCoupon(fx.input.floorCase as Terms),
            fx.expected.allInCouponFloored,
            tol,
          );
          const y = fx.input.ytm as Parameters<typeof yieldToMaturity>[0];
          expectClose(
            currentYield(y.cashCoupon, y.par, y.fairValue),
            fx.expected.currentYield,
            tol,
          );
          const r = yieldToMaturity(y);
          expectClose(r.value, fx.expected.ytm, tol);
          expectClose(r.parAtMaturity, fx.expected.parAtMaturity, tol);
          expect(r.flows.length).toBe(fx.expected.flowCount);
          break;
        }
        case 'pik_roll': {
          let par = D(fx.input.par as string);
          for (let q = 0; q < (fx.input.quarters as number); q++) {
            par = capitalizePik(
              par,
              fx.input.pikCoupon as string,
              fx.input.frequency as PaymentFrequency,
            );
          }
          expectClose(par, fx.expected.parAfter, tol);
          expectClose(
            cashOnCash(fx.input.cashInterestReceived as string, fx.input.averageFunded as string),
            fx.expected.cashOnCash,
            tol,
          );
          expect(
            parRollForward(fx.input.rollForward as Parameters<typeof parRollForward>[0]).passed,
          ).toBe(fx.expected.rollForwardPassed);
          break;
        }
        case 'credit_ratios': {
          const cases = fx.input.cases as Record<string, string>[];
          const results = fx.expected.results as Record<string, string | null>[];
          cases.forEach((c, i) => {
            const e = results[i]!;
            expectClose(interestCoverage(c.ebitda!, c.cashInterest!), e.interestCoverage, tol);
            expectClose(
              leverageThroughTranche(c.netDebtThroughTranche!, c.ebitda!),
              e.leverageThroughTranche,
              tol,
            );
            expectClose(loanToValue(c.netDebtThroughTranche!, c.ev!), e.ltv, tol);
            expectClose(
              dscr({
                ebitdaLtm: c.ebitda!,
                cashTaxes: c.cashTaxes!,
                maintenanceCapex: c.maintenanceCapex!,
                cashInterestLtm: c.cashInterest!,
                scheduledPrincipalLtm: c.scheduledPrincipal!,
              }),
              e.dscr,
              tol,
            );
          });
          break;
        }
        case 'sales_and_capital': {
          const input = fx.input as {
            sales: SaleOfAll[];
            costs: PositionOnDateInput[];
            parts: PartSold[];
            pools: { parts: PartSold[] }[];
            throughFunds: HeldThroughFund[];
            investments: InvestmentHeld[];
            commitments: CommitmentHeld[];
            vehicles: VehicleCase[];
            investmentCounts: InvestmentHeld[];
            commitmentCounts: CommitmentHeld[];
            limits: LimitInput[];
            /** What each implementation must refuse, by the rule that refuses it. */
            refused: (
              | ({ rule: 'sale' } & SaleOfAll)
              | ({ rule: 'part' } & PartSold)
              | ({ rule: 'through_fund' } & HeldThroughFund)
              | ({ rule: 'investment' } & InvestmentHeld)
              | ({ rule: 'commitment' } & CommitmentHeld)
              | ({ rule: 'vehicle' } & VehicleCase)
              | ({ rule: 'investment_counts' } & InvestmentHeld)
              | ({ rule: 'commitment_counts' } & CommitmentHeld)
              | ({ rule: 'limit' } & LimitInput)
            )[];
          };
          // Each answer as it travels: the golden strings, to the letter.
          expect(input.sales.map((c) => saleOfAll(c))).toEqual(fx.expected.sales);
          expect(input.costs.map((c) => costHeldOn(c))).toEqual(fx.expected.costs);
          expect(input.parts.map((c) => partSold(c))).toEqual(fx.expected.parts);
          expect(input.pools.map((c) => partsSoldTogether(c.parts))).toEqual(fx.expected.pools);
          expect(input.throughFunds.map((c) => partThroughFund(c))).toEqual(
            fx.expected.throughFunds,
          );
          expect(input.investments.map((c) => investmentTakes(c))).toEqual(fx.expected.investments);
          expect(input.commitments.map((c) => commitmentTakes(c))).toEqual(fx.expected.commitments);
          expect(input.vehicles.map(capitalAnswer)).toEqual(fx.expected.vehicles);
          expect(input.investmentCounts.map(investmentCounts)).toEqual(
            fx.expected.investmentCounts,
          );
          expect(input.commitmentCounts.map(commitmentCounts)).toEqual(
            fx.expected.commitmentCounts,
          );
          expect(input.limits.map(againstLimit)).toEqual(fx.expected.limits);
          expect(
            refusals(input.refused, (c) => {
              if (c.rule === 'sale') return saleOfAll(c);
              if (c.rule === 'part') return partSold(c);
              if (c.rule === 'investment') return investmentTakes(c);
              if (c.rule === 'commitment') return commitmentTakes(c);
              if (c.rule === 'investment_counts') return investmentCounts(c);
              if (c.rule === 'commitment_counts') return commitmentCounts(c);
              if (c.rule === 'limit') return againstLimit(c);
              return c.rule === 'vehicle' ? capitalAnswer(c) : partThroughFund(c);
            }),
          ).toEqual(fx.expected.refused);
          break;
        }
        case 'pacing_and_exposure': {
          const input = fx.input as {
            pacing: PacingInput[];
            exposure: { lines: ExposureLineInput[]; ranges: Record<string, ExposureRange> }[];
            /** What each implementation must refuse, by the rule that refuses it. */
            refused: (
              | ({ rule: 'pacing' } & PacingInput)
              | {
                  rule: 'exposure';
                  lines: ExposureLineInput[];
                  ranges: Record<string, ExposureRange>;
                }
            )[];
          };
          // Each answer as it travels: the golden strings, to the letter.
          expect(input.pacing.map((c) => pacingByVintage(c))).toEqual(fx.expected.pacing);
          expect(input.exposure.map((c) => exposureAgainstRanges(c.lines, c.ranges))).toEqual(
            fx.expected.exposure,
          );
          const codes = input.refused.map((c) => {
            try {
              if (c.rule === 'pacing') pacingByVintage(c);
              else exposureAgainstRanges(c.lines, c.ranges);
            } catch (error) {
              if (error instanceof CalcError) return error.code;
              throw error;
            }
            return null;
          });
          expect(codes).toEqual(fx.expected.refused);
          break;
        }
        case 'security_accrual_and_preference': {
          const input = fx.input as { cases: SecuritiesCase[]; refused: SecuritiesCase[] };
          const run = (c: SecuritiesCase): unknown =>
            figuresAsTheyTravel(
              c.rule === 'accrual'
                ? securityAccrual({
                    asOf: c.asOf,
                    versions: c.versions.map((v) => recorded<AccrualTerms>(v, ACCRUAL_KEYS)),
                    events: c.events,
                  })
                : securityPreference({
                    asOf: c.asOf,
                    versions: c.versions.map((v) => recorded<PreferenceTerms>(v, PREFERENCE_KEYS)),
                    events: c.events,
                  }),
            );
          const expected = fx.expected.results as unknown[];
          expect(input.cases.length).toBe(expected.length);
          // Each answer as it travels: the golden strings, to the letter.
          input.cases.forEach((c, i) => {
            expect(run(c), c.name).toEqual(expected[i]);
          });
          expect(refusals(input.refused, run)).toEqual(fx.expected.refused);
          break;
        }
        case 'pik_share_dividend': {
          type PikCase = PikShareInput & { name: string; repeat?: number };
          const input = fx.input as { cases: PikCase[]; refused: PikCase[] };
          const run = ({ name: _name, repeat, ...terms }: PikCase): unknown => {
            if (repeat === undefined) return figuresAsTheyTravel(pikShareDividend(terms));
            // A holding paid in shares period after period: each period is paid on the holding
            // the one before left, kept exact.
            let held = D(terms.held);
            let cashInLieu = D('0');
            const issued: Decimal[] = [];
            for (let period = 0; period < repeat; period += 1) {
              const answer = pikShareDividend({ ...terms, held });
              if (answer.issued === null || answer.cashInLieu === null) {
                throw new Error(`fixture ${fx.id} repeats a case that has no answer`);
              }
              issued.push(answer.issued);
              cashInLieu = cashInLieu.plus(answer.cashInLieu);
              held = held.plus(answer.issued);
            }
            return figuresAsTheyTravel({ issued, held, cashInLieu });
          };
          const expected = fx.expected.results as unknown[];
          expect(input.cases.length).toBe(expected.length);
          input.cases.forEach((c, i) => {
            expect(run(c), c.name).toEqual(expected[i]);
          });
          expect(refusals(input.refused, run)).toEqual(fx.expected.refused);
          break;
        }
        case 'conversion_and_anti_dilution': {
          type ConversionCase = SecuritiesCase & {
            rule: 'conversion';
            targetSecurityType: string | null;
            shares: string | null;
          };
          type AntiDilutionCase = AntiDilutionInput & { name: string; rule: 'anti_dilution' };
          type Case = ConversionCase | AntiDilutionCase;
          const input = fx.input as { cases: Case[]; refused: Case[] };
          const run = (c: Case): unknown => {
            if (c.rule === 'conversion') {
              const answer = conversionRatio({
                asOf: c.asOf,
                versions: c.versions.map((v) => recorded<ConversionTerms>(v, CONVERSION_KEYS)),
                events: c.events,
                targetSecurityType: c.targetSecurityType,
              });
              const { ratio } = answer;
              return figuresAsTheyTravel({
                ...answer,
                words: ratio === null ? null : conversionRatioWords(ratio),
                asConverted:
                  ratio === null || c.shares === null ? null : asConvertedShares(c.shares, ratio),
              });
            }
            const { name: _name, rule: _rule, ...terms } = c;
            const answer = antiDilutionAdjustment(terms);
            return figuresAsTheyTravel({
              ...answer,
              words: answer.ratio === null ? null : conversionRatioWords(answer.ratio),
            });
          };
          const expected = fx.expected.results as unknown[];
          expect(input.cases.length).toBe(expected.length);
          input.cases.forEach((c, i) => {
            expect(run(c), c.name).toEqual(expected[i]);
          });
          expect(refusals(input.refused, run)).toEqual(fx.expected.refused);
          break;
        }
        case 'shares_on_a_date': {
          type Records = Record<string, Record<string, unknown>>;
          const input = fx.input as {
            records: Records;
            cases: RecordCase[];
            refused: RecordCase[];
          };
          // The file is the record: each case states the inputs of the rule it names.
          const run = (stated: RecordCase): unknown => {
            const c = statedCase(stated, input.records);
            switch (c.rule) {
              case 'outstanding':
                return figuresAsTheyTravel(
                  sharesOutstanding(c as unknown as SharesOutstandingInput),
                );
              case 'tie_out':
                return figuresAsTheyTravel(tableTieOut(c as unknown as TieOutInput));
              case 'holdings': {
                const holdings = holdingsOnDate(c as unknown as HoldingsInput);
                const outstanding =
                  c.tables === null
                    ? null
                    : sharesOutstanding(c as unknown as SharesOutstandingInput);
                return figuresAsTheyTravel({
                  ...holdings,
                  findings: holdingFindings(holdings, outstanding),
                });
              }
              case 'restated':
                return figuresAsTheyTravel(
                  restatedForSplits(c as unknown as Parameters<typeof restatedForSplits>[0]),
                );
              case 'split_findings': {
                const { classes, events } = c as unknown as {
                  classes: StatedClass[];
                  events: SplitFindingsInput['events'];
                };
                return figuresAsTheyTravel(
                  splitFindings({
                    classes: classes.map((cls) => ({
                      ...cls,
                      versions: cls.versions.map((v) =>
                        recorded<{ effectiveFrom: string; underlyingClassId: string | null }>(v, [
                          'underlyingClassId',
                        ]),
                      ),
                    })),
                    events,
                  }),
                );
              }
              default:
                throw new Error(`a case of rule 15.5 names an unknown rule: ${String(c.rule)}`);
            }
          };
          const expected = fx.expected.results as unknown[];
          expect(input.cases.length).toBe(expected.length);
          input.cases.forEach((c, i) => {
            expect(run(c), c.name).toEqual(expected[i]);
          });
          expect(refusals(input.refused, run)).toEqual(fx.expected.refused);
          break;
        }
        case 'ownership': {
          type Records = Record<string, Record<string, unknown>>;
          const input = fx.input as {
            records: Records;
            cases: RecordCase[];
            refused: RecordCase[];
          };
          const run = (stated: RecordCase): unknown => {
            const c = statedCase(stated, input.records) as unknown as Omit<
              OwnershipInput,
              'classes'
            > & { classes: StatedClass[] };
            return figuresAsTheyTravel(
              ownershipOnDate({
                ...c,
                classes: c.classes.map((cls) => ({
                  ...cls,
                  versions: cls.versions.map((v) => recorded<OwnershipTerms>(v, OWNERSHIP_KEYS)),
                })),
              }),
            );
          };
          const expected = fx.expected.results as unknown[];
          expect(input.cases.length).toBe(expected.length);
          input.cases.forEach((c, i) => {
            expect(run(c), c.name).toEqual(expected[i]);
          });
          expect(refusals(input.refused, run)).toEqual(fx.expected.refused);
          break;
        }
        case 'waterfall': {
          type Records = Record<string, Record<string, unknown>>;
          const input = fx.input as {
            records: Records;
            cases: RecordCase[];
            refused: RecordCase[];
          };
          const run = (stated: RecordCase): unknown => {
            if (stated.rule === 'allocation') {
              return figuresAsTheyTravel(
                allocateWaterfall(stated as unknown as WaterfallAllocationInput),
              );
            }
            if (stated.rule === 'claim_total') {
              const row = stated as unknown as Pick<WaterfallClass, 'role' | 'units' | 'claim'>;
              return figuresAsTheyTravel({ claimTotal: claimTotal(row) });
            }
            const c = statedCase(stated, input.records) as unknown as Omit<
              WaterfallInput,
              'classes' | 'value'
            > & { classes: StatedClass[]; values: WaterfallInput['value'][] };
            const classes = waterfallClasses(c.classes);
            return c.values.map((value) =>
              figuresAsTheyTravel(waterfallOnDate({ ...c, classes, value })),
            );
          };
          const expected = fx.expected.results as unknown[];
          expect(input.cases.length).toBe(expected.length);
          input.cases.forEach((c, i) => {
            expect(run(c), c.name).toEqual(expected[i]);
          });
          expect(refusals(input.refused, run)).toEqual(fx.expected.refused);
          break;
        }
        case 'payoff_curve': {
          type Records = Record<string, Record<string, unknown>>;
          const input = fx.input as {
            records: Records;
            cases: RecordCase[];
            refused: RecordCase[];
          };
          const run = (stated: RecordCase): unknown => {
            if (stated.rule === 'prepared') {
              return figuresAsTheyTravel(payoffCurve(stated as unknown as PayoffCurveInput));
            }
            const c = statedCase(stated, input.records) as unknown as Omit<
              PayoffCurveOnDateInput,
              'classes'
            > & { classes: StatedClass[] };
            return figuresAsTheyTravel(
              payoffCurveOnDate({ ...c, classes: waterfallClasses(c.classes) }),
            );
          };
          const expected = fx.expected.results as unknown[];
          expect(input.cases.length).toBe(expected.length);
          input.cases.forEach((c, i) => {
            expect(run(c), c.name).toEqual(expected[i]);
          });
          expect(refusals(input.refused, run)).toEqual(fx.expected.refused);
          break;
        }
        case 'mark_and_tie_out': {
          type Records = Record<string, Record<string, unknown>>;
          const input = fx.input as {
            records: Records;
            cases: RecordCase[];
            refused: RecordCase[];
          };
          const run = (stated: RecordCase): unknown => {
            if (stated.rule === 'implied') {
              return figuresAsTheyTravel(
                impliedCompanyValue(stated as unknown as ImpliedValueInput),
              );
            }
            if (stated.rule === 'reported') {
              const { ev, netDebt } = stated as unknown as Pick<MarkInput, 'ev' | 'netDebt'>;
              return figuresAsTheyTravel({ reportedValue: reportedCompanyValue(ev, netDebt) });
            }
            const c = statedCase(stated, input.records) as unknown as Omit<MarkInput, 'classes'> & {
              classes: StatedClass[];
            };
            return figuresAsTheyTravel(markOnDate({ ...c, classes: waterfallClasses(c.classes) }));
          };
          const expected = fx.expected.results as unknown[];
          expect(input.cases.length).toBe(expected.length);
          input.cases.forEach((c, i) => {
            expect(run(c), c.name).toEqual(expected[i]);
          });
          expect(refusals(input.refused, run)).toEqual(fx.expected.refused);
          break;
        }
        case 'cost_per_share': {
          type CostCase = CostInput<string> & { name: string };
          const input = fx.input as { cases: CostCase[]; refused: CostCase[] };
          const run = (c: CostCase): unknown => figuresAsTheyTravel(costPerShare(c));
          const expected = fx.expected.results as unknown[];
          expect(input.cases.length).toBe(expected.length);
          input.cases.forEach((c, i) => {
            expect(run(c), c.name).toEqual(expected[i]);
          });
          expect(refusals(input.refused, run)).toEqual(fx.expected.refused);
          break;
        }
        case 'takahashi_alexander': {
          const rows = takahashiAlexander(
            fx.input as unknown as Parameters<typeof takahashiAlexander>[0],
          );
          const expected = fx.expected.rows as Record<string, string | number>[];
          expect(rows.length).toBe(expected.length);
          rows.forEach((r, i) => {
            const e = expected[i]!;
            expect(r.year).toBe(e.year);
            expectClose(r.contribution, e.contribution, tol);
            expectClose(r.distribution, e.distribution, tol);
            expectClose(r.nav, e.nav, tol);
            expectClose(r.unfunded, e.unfunded, tol);
          });
          break;
        }
        default:
          throw new Error(`fixture ${fx.id} uses an unknown function ${fx.function}`);
      }
    });
  }
});
