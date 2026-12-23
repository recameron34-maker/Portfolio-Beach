/**
 * Writes random calculation cases with this library's results so the independent Python
 * implementation (apps/worker-py/calc_check) can recompute and compare them (docs/08, SEC-9.6).
 * Randomness comes from a seeded generator so a mismatch can always be reproduced.
 *
 * Usage: node dist/cross-check/generate.js <out.json> [seed] [casesPerKind]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { CALC_VERSION } from '../version.js';
import { D, toCents, toDecimalString } from '../decimal.js';
import type { Decimal } from '../decimal.js';
import {
  addDays,
  addMonths,
  containingQuarterEnd,
  daysBetween,
  daysInMonth,
  formatIso,
  nextQuarterEnd,
  parseIso,
} from '../dates.js';
import { xirr } from '../irr.js';
import { dpi, rvpi, totalGain, tvpi, valueChange } from '../multiples.js';
import { yieldToMaturity } from '../credit.js';
import type { PaymentFrequency } from '../credit.js';
import { valueCreationAttribution } from '../attribution.js';
import { gainByDriver, indexedLevel, sinceEntryMeasures, valueCreationBridge } from '../bridge.js';
import type { BridgePoint } from '../bridge.js';
import { bandIndexOf, entryCohortBands, turnBands, weightedAverage } from '../cohorts.js';
import { dealFit, median } from '../fit.js';
import type { FitInputs, FitThresholds } from '../fit.js';
import { valueCreationRollup } from '../rollup.js';
import { pooledFigures } from '../pooled.js';
import { STATEMENT_SOURCES } from '../payments.js';
import type { PaymentsBasis, StatedTotals, StatementSource } from '../payments.js';
import { pooledOnDate, positionOnDate, reportedAsItTravels } from '../value.js';
import type { PositionOnDateInput, ReportedFacts, ValuedMark } from '../value.js';
import { costHeldOn, partSold, partsSoldTogether, saleOfAll } from '../sale.js';
import type { PartSold, SaleOfAll } from '../sale.js';
import { partThroughFund } from '../through-fund.js';
import type { HeldThroughFund } from '../through-fund.js';
import { commitmentTakes, investmentTakes } from '../capital.js';
import type { CommitmentHeld, InvestmentHeld, PaymentsKnown } from '../capital.js';
import { againstLimit, commitmentCounts, investmentCounts } from '../limits.js';
import type { LimitInput } from '../limits.js';
import { planHeadline, planMetrics, underwritingComparison } from '../underwriting.js';
import type {
  PlanFigures,
  UnderwritingCase,
  UnderwritingInputs,
  UnderwritingTolerances,
} from '../underwriting.js';
import type { RollupPosition } from '../rollup.js';
import {
  hasFlowBetween,
  heldMultipleMark,
  impliedStakeMark,
  latestLockedBefore,
  lockedForOrAfter,
  markComparison,
  previousQuarterEnd,
  quartersBetween,
  sourceCrossCheck,
  statementMark,
  statementTieTolerance,
} from '../suggestion.js';
import type { StatementLines, TieTolerances } from '../suggestion.js';
import { toDollars } from '../units.js';
import { DISTRIBUTION_CHARACTERS, VALUE_CREATION_REASONS } from '../terms.js';
import { directAlpha, ksPme } from '../pme.js';
import {
  accountChecks,
  commitmentAccount,
  distributionParts,
  incomeYield,
  netValueChange,
  reportedBesideOurs,
  reportedChange,
} from '../fund.js';
import type {
  DistributionPart,
  FundFlow,
  FundMark,
  ReportedFigure,
  ReportedReturns,
} from '../fund.js';
import { exposureAgainstRanges, pacingByVintage } from '../pacing.js';
import type { ExposureLineInput, ExposureRange, PacingInput } from '../pacing.js';
import {
  antiDilutionAdjustment,
  asConvertedShares,
  conversionRatio,
  conversionRatioWords,
  figuresAsTheyTravel,
  pikShareDividend,
  securityAccrual,
  securityPreference,
} from '../securities.js';
import type {
  AntiDilutionInput,
  ConversionTerms,
  DividendTerms,
  PikShareInput,
  SecurityEvent,
} from '../securities.js';
import {
  allocateWaterfall,
  claimTotal,
  impliedCompanyValue,
  markOnDate,
  payoffCurve,
  payoffCurveOnDate,
  waterfallOnDate,
} from '../waterfall.js';
import type { WaterfallClass, WaterfallStackInput, WaterfallTerms } from '../waterfall.js';
import type { PerformanceScope, RecallablesBasis } from '../terms.js';
import type { CashFlow, FlowKind, IndexPoint, TypedCashFlow } from '../index.js';
import { capitalAnswer } from '../test-kit/capital-answers.js';
import type { VehicleCase } from '../test-kit/capital-answers.js';
import { afterASaleAnswers, statedAnswers } from '../test-kit/stated-answers.js';

/** mulberry32: small, fast, deterministic. Not for anything security related. */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const str = (d: Decimal | null): string | null => (d === null ? null : d.toString());

interface Case {
  id: number;
  kind: string;
  tolerance: string;
  input: unknown;
  result: unknown;
}

function run(seed: number, perKind: number): Case[] {
  const rnd = prng(seed);
  const int = (min: number, max: number): number => Math.floor(rnd() * (max - min + 1)) + min;
  // What has no sector or geography on record, drawn apart so every other case stays as it was.
  const unplaced = prng(seed + 1);
  const cases: Case[] = [];
  let id = 0;

  for (let i = 0; i < perKind; i++) {
    const flows: CashFlow[] = [{ date: '2016-01-01', amount: String(-int(100_000, 5_000_000)) }];
    const n = int(1, 6);
    for (let j = 0; j < n; j++) {
      const sign = rnd() < 0.3 ? -1 : 1;
      flows.push({
        date: addDays('2016-01-01', int(1, 3650)),
        amount: String(sign * int(10_000, 4_000_000)),
      });
    }
    // Every fourth set starts years earlier with a day that comes to nothing: it moves no rate.
    if (i % 4 === 0) {
      const date = '2004-01-01';
      flows.unshift({ date, amount: '-250000' }, { date, amount: '250000' });
    }
    const r = xirr(flows);
    cases.push({
      id: id++,
      kind: 'xirr',
      tolerance: '1e-9',
      input: { flows },
      result: { value: str(r.value), reason: r.reason ?? null },
    });
  }

  for (let i = 0; i < perKind; i++) {
    const contributions = String(int(1, 10_000_000));
    const distributions = String(int(0, 20_000_000));
    const nav = String(int(0, 20_000_000));
    cases.push({
      id: id++,
      kind: 'multiples',
      tolerance: '1e-20',
      input: { contributions, distributions, nav },
      result: {
        dpi: str(dpi(distributions, contributions)),
        rvpi: str(rvpi(nav, contributions)),
        tvpi: str(tvpi(distributions, nav, contributions)),
      },
    });
  }

  const frequencies: PaymentFrequency[] = ['monthly', 'quarterly', 'semiannual', 'annual'];
  for (let i = 0; i < perKind; i++) {
    const input = {
      asOf: '2025-03-31',
      fairValue: String(int(80, 105)),
      par: '100',
      cashCoupon: D(String(int(300, 1200)))
        .div(10000)
        .toString(),
      pikCoupon: D(String(int(0, 400)))
        .div(10000)
        .toString(),
      maturity: addDays('2025-03-31', int(90, 2500)),
      frequency: frequencies[int(0, 3)] ?? 'quarterly',
    };
    const r = yieldToMaturity(input);
    cases.push({
      id: id++,
      kind: 'ytm',
      tolerance: '1e-9',
      input,
      result: { value: str(r.value), parAtMaturity: str(r.parAtMaturity) },
    });
  }

  for (let i = 0; i < perKind; i++) {
    const point = (): { revenue: string; ebitda: string; ev: string; netDebt: string } => {
      const revenue = int(50, 1000);
      const ebitda = rnd() < 0.1 ? 0 : int(5, Math.floor(revenue / 2));
      return {
        revenue: String(revenue),
        ebitda: String(ebitda),
        ev: String(ebitda * int(6, 14)),
        netDebt: String(int(0, ebitda * 5)),
      };
    };
    const input = { entry: point(), current: point() };
    const r = valueCreationAttribution(input.entry, input.current);
    cases.push({
      id: id++,
      kind: 'attribution',
      tolerance: '1e-20',
      input,
      result:
        r === null
          ? { total: null }
          : {
              revenueGrowth: str(r.revenueGrowth),
              marginChange: str(r.marginChange),
              multipleChange: str(r.multipleChange),
              netDebtChange: str(r.netDebtChange),
              total: str(r.total),
            },
    });
  }

  for (let i = 0; i < perKind; i++) {
    const index: IndexPoint[] = [];
    let level = D('100');
    for (let q = 0; q <= 20; q++) {
      index.push({ date: addDays('2018-12-31', q * 91), level: level.toFixed(4) });
      level = level.times(D(String(int(90, 112))).div(100));
    }
    const flows: CashFlow[] = [{ date: '2018-12-31', amount: String(-int(500_000, 2_000_000)) }];
    for (let j = 0; j < int(1, 5); j++) {
      const sign = rnd() < 0.4 ? -1 : 1;
      flows.push({
        date: addDays('2018-12-31', int(1, 1800)),
        amount: String(sign * int(50_000, 900_000)),
      });
    }
    const input = {
      flows,
      nav: String(int(0, 3_000_000)),
      navDate: addDays('2018-12-31', 20 * 91),
      index,
    };
    const ks = ksPme(input);
    const da = directAlpha(input);
    cases.push({
      id: id++,
      kind: 'pme',
      tolerance: '1e-9',
      input,
      result: { ksPme: str(ks), directAlpha: str(da.value) },
    });
  }

  // Last, so the kinds above keep drawing the same random numbers for a given seed.
  const cents = (): string => String(int(0, 99)).padStart(2, '0');
  for (let i = 0; i < perKind; i++) {
    const prior = rnd() < 0.1 ? '0' : `${int(1, 50_000_000)}.${cents()}`;
    const current = `${int(0, 80_000_000)}.${cents()}`;
    cases.push({
      id: id++,
      kind: 'value_change',
      tolerance: '1e-20',
      input: { current, prior },
      result: { value: str(valueChange(current, prior)) },
    });
  }

  // The value creation analytics (docs/08 section 8), after every earlier kind for the same reason.
  const amount = (min: number, max: number): string => `${int(min, max)}.${cents()}`;
  for (let i = 0; i < perKind; i++) {
    const point = (): BridgePoint => {
      const ebitda = rnd() < 0.08 ? -int(0, 5_000_000) : int(100_000, 900_000_000);
      const ev = Math.abs(ebitda) * int(4, 18) + int(0, 999);
      const withRevenue = rnd() < 0.8;
      return {
        ebitda: `${ebitda}.${cents()}`,
        ev: `${ev}.${cents()}`,
        // Up to 110% of EV, so some entries have an equity value at or below zero (no stake).
        netDebt: `${Math.floor(ev * (int(-10, 110) / 100))}.${cents()}`,
        ...(withRevenue ? { revenue: amount(0, 4_000_000_000) } : {}),
      };
    };
    const input = {
      entry: point(),
      current: point(),
      distributions: amount(0, 60_000_000),
      nav: amount(0, 90_000_000),
      invested: rnd() < 0.05 ? '0' : amount(1, 60_000_000),
    };
    const r = valueCreationBridge(input.entry, input.current);
    const gain = totalGain(input.distributions, input.nav, input.invested);
    const b = r.value;
    const ours = b === null ? null : gainByDriver(gain, input.invested, b);
    const split = ours?.value ?? null;
    cases.push({
      id: id++,
      kind: 'bridge',
      tolerance: '1e-18',
      input,
      result: {
        reason: r.reason ?? null,
        bridge:
          b === null
            ? null
            : {
                equityAtEntry: str(b.equityAtEntry),
                equityCurrent: str(b.equityCurrent),
                ebitdaGrowth: str(b.ebitdaGrowth),
                multipleExpansion: str(b.multipleExpansion),
                debtPaydown: str(b.debtPaydown),
                total: str(b.total),
                revenueGrowth: str(b.revenueGrowth),
                marginChange: str(b.marginChange),
                shares:
                  b.shares === null
                    ? null
                    : {
                        ebitdaGrowth: str(b.shares.ebitdaGrowth),
                        multipleExpansion: str(b.shares.multipleExpansion),
                        debtPaydown: str(b.shares.debtPaydown),
                      },
              },
        gain: str(gain),
        splitReason: ours?.reason ?? null,
        split:
          split === null
            ? null
            : {
                stake: str(split.stake),
                ebitdaGrowth: str(split.ebitdaGrowth),
                multipleExpansion: str(split.multipleExpansion),
                debtPaydown: str(split.debtPaydown),
                other: str(split.other),
                revenueGrowth: str(split.revenueGrowth),
                marginChange: str(split.marginChange),
              },
      },
    });
  }

  for (let i = 0; i < perKind; i++) {
    const figure = (min: number, max: number): string | null =>
      rnd() < 0.1 ? null : `${int(min, max)}.${cents()}`;
    const figures = (): { ebitda: string | null; ev: string | null; netDebt: string | null } => ({
      ebitda: figure(-20_000_000, 900_000_000),
      ev: figure(0, 9_000_000_000),
      netDebt: figure(-500_000_000, 6_000_000_000),
    });
    const input = { entry: figures(), current: figures() };
    const m = sinceEntryMeasures(input.entry, input.current);
    cases.push({
      id: id++,
      kind: 'since_entry',
      tolerance: '1e-20',
      input,
      result: {
        ebitdaGrowth: str(m.ebitdaGrowth),
        evGrowth: str(m.evGrowth),
        equityValueGrowth: str(m.equityValueGrowth),
        multipleChange: str(m.multipleChange),
        netLeverageChange: str(m.netLeverageChange),
        netDebtChange: str(m.netDebtChange),
        ebitdaIndex: str(indexedLevel(input.current.ebitda, input.entry.ebitda)),
        evIndex: str(indexedLevel(input.current.ev, input.entry.ev)),
      },
    });
  }

  for (let i = 0; i < perKind; i++) {
    const edges: string[] = [];
    let edge = int(10, 80);
    for (let j = int(1, 6); j > 0; j--) {
      edges.push(D(String(edge)).div(10).toString());
      edge += int(1, 40);
    }
    const values = Array.from({ length: 6 }, () =>
      rnd() < 0.3
        ? (edges[int(0, edges.length - 1)] ?? '0')
        : D(String(int(-200, 2500)))
            .div(100)
            .toString(),
    );
    const weighted = Array.from({ length: int(0, 5) }, () => ({
      weight: rnd() < 0.1 ? '0' : amount(1, 50_000_000),
      value: D(String(int(-9000, 30_000)))
        .div(10_000)
        .toString(),
    }));
    cases.push({
      id: id++,
      kind: 'bands',
      tolerance: '1e-20',
      input: { edges, values, weighted },
      result: {
        labels: turnBands(edges).map((b) => b.label),
        indexes: values.map((v) => bandIndexOf(v, edges)),
        weightedAverage: str(weightedAverage(weighted)),
      },
    });
  }

  // The roll-up of the value creation views over rows as they travel, last for the same reason.
  const edges = { multiple: ['8', '10', '12'], leverage: ['4', '6'] };
  const bands = {
    byEntryMultiple: entryCohortBands(edges.multiple),
    byEntryLeverage: entryCohortBands(edges.leverage),
  };
  const pick = <T>(items: readonly T[]): T => {
    const item = items[int(0, items.length - 1)];
    if (item === undefined) throw new Error('nothing to pick from');
    return item;
  };
  /** A part of a gain as it travels: up to ten places. */
  const part = (): Decimal =>
    D(String(int(-40_000_000, 40_000_000))).plus(D(String(int(0, 99_999))).div('1e10'));
  const wire = (d: Decimal): string => {
    const text = toDecimalString(d);
    if (text === null) throw new Error('unreachable: a value was given');
    return text;
  };
  for (let i = 0; i < perKind; i++) {
    const positions: RollupPosition[] = [];
    for (let n = int(0, 6); n > 0; n--) {
      const invested = D(amount(1, 60_000_000));
      const contributed = addDays('2016-01-01', int(0, 2000));
      const flows = [{ date: contributed, amount: wire(invested.neg()) }];
      if (rnd() < 0.3) flows.push({ date: contributed, amount: `-${amount(1, 90_000)}` });
      let distributions = D('0');
      const receivedOn = addDays(contributed, int(30, 1300));
      if (rnd() < 0.6) {
        distributions = D(amount(1, 70_000_000));
        flows.push({ date: receivedOn, amount: wire(distributions) });
      }
      const held = rnd() < 0.7;
      const mark = rnd() < 0.1 ? null : D(amount(0, 90_000_000));
      // A row's value is its mark less what came back since; one that was used up is 0, and its
      // IRR, like that of a sold row with nothing owed, runs over the cash alone.
      const countedFrom = addDays(contributed, int(0, 1400));
      const left = mark === null || receivedOn <= countedFrom ? mark : mark.minus(distributions);
      const usedUp = left?.lt(0) ?? false;
      const nav = held && !usedUp ? left : D('0');
      const reported: ReportedFacts | null =
        held && mark !== null && left !== null
          ? {
              amount: wire(mark),
              date: countedFrom,
              countedFrom,
              paidInSince: '0',
              receivedSince: wire(mark.minus(left)),
              usedUp,
            }
          : null;
      // Mostly dated payments; now and then totals stated beside the little that is on record
      // (docs/08 section 18), what was received among them or not, or a value and nothing else.
      // Of a sold row whose payments are missing only the price of the sale is.
      const payments = pick<PaymentsBasis>([
        'dated',
        'dated',
        'dated',
        'dated',
        'stated',
        'missing',
      ]);
      const known = payments !== 'missing';
      const receivedKnown = known && (payments === 'dated' || rnd() < 0.7);
      const gain = nav === null || !receivedKnown ? null : distributions.plus(nav).minus(invested);
      const split = gain !== null && rnd() < 0.8 ? [part(), part(), part()] : null;
      const [ebitda, multiple, debt] = split ?? [];
      const revenue = rnd() < 0.6 ? part() : null;
      positions.push({
        payments,
        invested: known || !held ? wire(invested) : null,
        nav: nav === null ? null : wire(nav),
        reported,
        distributions: receivedKnown ? wire(distributions) : null,
        gain: gain === null ? null : wire(gain),
        gainByDriver:
          gain === null || ebitda === undefined || multiple === undefined || debt === undefined
            ? null
            : {
                ebitdaGrowth: wire(ebitda),
                multipleExpansion: wire(multiple),
                debtPaydown: wire(debt),
                other: wire(gain.minus(ebitda).minus(multiple).minus(debt)),
                revenueGrowth: revenue === null ? null : wire(revenue),
                marginChange: revenue === null ? null : wire(ebitda.minus(revenue)),
              },
        gainNotCalculable:
          gain === null
            ? 'no_gain'
            : split === null
              ? pick(VALUE_CREATION_REASONS.filter((r) => r !== 'no_gain'))
              : null,
        growth: {
          ebitdaGrowth:
            rnd() < 0.15
              ? null
              : wire(
                  D(String(int(-9000, 30_000)))
                    .div(10_000)
                    .plus(D(String(int(0, 999_999))).div('1e10')),
                ),
        },
        flows,
        entryMultipleBand: pick(bands.byEntryMultiple).key,
        entryLeverageBand: pick(bands.byEntryLeverage).key,
      });
    }
    cases.push({
      id: id++,
      kind: 'rollup',
      tolerance: '1e-9',
      input: { edges, positions },
      result: valueCreationRollup(positions, bands),
    });
  }

  // Deal fit measures, last again: scores at and around every threshold, and missing inputs.
  const fitThresholds: FitThresholds = {
    tierScores: {
      'sponsor_tier.core': '100',
      'sponsor_tier.active': '70',
      'sponsor_tier.new': '40',
      'sponsor_tier.watch': '15',
    },
    trackRecord: { zeroAtMoic: '1.0', fullAtMoic: '2.5' },
    fundRelationship: { fund: '100', otherFund: '60', none: '0' },
    caps: { sector: '0.25', sponsor: '0.2', geography: '0.7' },
    size: { low: '0.5', high: '1.5', limit: '3' },
  };
  const tiers = [...Object.keys(fitThresholds.tierScores), 'sponsor_tier.unscored', null];
  const share = (cap: number): string | null =>
    rnd() < 0.12
      ? null
      : D(String(int(0, Math.round(cap * 14_000))))
          .div(10_000)
          .toString();
  const unplacedShare = (): string =>
    unplaced() < 0.6
      ? '0'
      : D(String(Math.floor(unplaced() * 4_000)))
          .div(10_000)
          .toString();
  for (let i = 0; i < perKind; i++) {
    const positions = Array.from({ length: int(0, 7) }, () => amount(250_000, 60_000_000));
    const typical = median(positions);
    const inputs: FitInputs = {
      sponsorTier: pick(tiers),
      sponsorMoic:
        rnd() < 0.12
          ? null
          : D(String(int(0, 4000)))
              .div(1000)
              .toString(),
      commitment: pick(['fund', 'otherFund', 'none'] as const),
      sectorShare: share(0.25),
      sectorUnplaced: unplacedShare(),
      sponsorShare: share(0.2),
      geographyShare: share(0.7),
      geographyUnplaced: unplacedShare(),
      targetCommitment: rnd() < 0.12 ? null : amount(0, 150_000_000),
      medianPosition: typical === null ? null : typical.toString(),
    };
    cases.push({
      id: id++,
      kind: 'fit',
      tolerance: '1e-10',
      input: { thresholds: fitThresholds, inputs, positions },
      result: {
        scores: Object.fromEntries(
          dealFit(inputs, fitThresholds).map((m) => [m.key, str(m.score)]),
        ),
        median: str(typical),
      },
    });
  }

  // The quarter against the underwritten plan (docs/08 section 11, rules 1 to 3), last again:
  // dates on, between and outside the plan dates, missing figures, a plan in net cash, and
  // actuals on and a cent either side of the tolerance.
  const onPlanTolerance = '0.05';
  const maybe = (value: string, missing: number): string | null => (rnd() < missing ? null : value);
  for (let i = 0; i < perKind; i++) {
    const points: PlanFigures[] = [];
    let date = addDays('2019-01-01', int(0, 1500));
    for (let n = int(0, 5); n > 0; n--) {
      points.push({
        periodEnd: date,
        revenueLtm: maybe(amount(1_000_000, 4_000_000_000), 0.1),
        ebitdaLtm: maybe(amount(100_000, 900_000_000), 0.1),
        netDebt: maybe(amount(-200_000_000, 3_000_000_000), 0.1),
      });
      date = addDays(date, int(30, 500));
    }
    const first = points[0]?.periodEnd ?? '2021-06-30';
    const on = points.length > 0 && rnd() < 0.35 ? pick(points) : null;
    const edge = (planned: PlanFigures['netDebt']): string | null => {
      if (planned === null) return maybe(amount(-50_000_000, 4_000_000_000), 0.1);
      const factor = pick(['0.95', '1.05', '0.9', '1.1', '1']);
      const nudge = pick(['-0.01', '0', '0', '0.01']);
      return D(planned).times(factor).plus(nudge).toFixed(2);
    };
    const quarter: PlanFigures | null =
      rnd() < 0.05
        ? null
        : on !== null
          ? {
              periodEnd: on.periodEnd,
              revenueLtm: edge(on.revenueLtm),
              ebitdaLtm: edge(on.ebitdaLtm),
              netDebt: edge(on.netDebt),
            }
          : {
              periodEnd: addDays(first, int(-200, 2200)),
              revenueLtm: maybe(amount(-50_000_000, 4_000_000_000), 0.08),
              ebitdaLtm: maybe(amount(-50_000_000, 900_000_000), 0.08),
              netDebt: maybe(amount(-200_000_000, 3_000_000_000), 0.08),
            };
    const metrics = planMetrics(points, quarter, onPlanTolerance);
    cases.push({
      id: id++,
      kind: 'plan',
      tolerance: '1e-18',
      input: { points, quarter, onPlanTolerance },
      result: { metrics, headline: planHeadline(metrics) },
    });
  }

  // The whole comparison against the base case (docs/08 section 11, rules 4 to 6), last again:
  // equity cases and loans, held and realized, with every reason a caller can send or a plan can
  // give, a path before and after the planned exit, and planned drivers either side of zero.
  const tolerances: UnderwritingTolerances = { onPlanTolerance, irrTolerance: '0.02' };
  const rate = (minBp: number, maxBp: number): string =>
    D(String(int(minBp, maxBp)))
      .div(10_000)
      .toString();
  for (let i = 0; i < perKind; i++) {
    const entryDate = addDays('2017-01-01', int(0, 1800));
    const points: PlanFigures[] = [];
    let date = rnd() < 0.7 ? entryDate : addDays(entryDate, int(1, 400));
    for (let n = int(0, 5); n > 0; n--) {
      points.push({
        periodEnd: date,
        revenueLtm: maybe(amount(1_000_000, 4_000_000_000), 0.08),
        ebitdaLtm: maybe(amount(-5_000_000, 900_000_000), 0.08),
        netDebt: maybe(amount(-200_000_000, 3_000_000_000), 0.08),
      });
      date = addDays(date, int(120, 700));
    }
    const lastPlanDate = points[points.length - 1]?.periodEnd ?? addDays(entryDate, int(300, 2200));
    const isLoan = rnd() < 0.25;
    const base: UnderwritingCase = {
      form: isLoan ? 'credit' : 'equity',
      plannedExitDate: rnd() < 0.85 ? lastPlanDate : addDays(lastPlanDate, int(1, 300)),
      exitMultiple: isLoan ? null : rate(40_000, 180_000),
      grossMoic: rate(5_000, 40_000),
      grossIrr: rate(-2_000, 6_000),
      points: isLoan ? [] : points,
    };

    const entry: UnderwritingInputs['entry'] =
      isLoan || rnd() < 0.1
        ? null
        : {
            periodEnd: entryDate,
            ebitdaLtm: maybe(amount(-2_000_000, 900_000_000), 0.06),
            ev: maybe(amount(1_000_000, 9_000_000_000), 0.06),
            netDebt: maybe(amount(-200_000_000, 3_000_000_000), 0.06),
          };
    const figures = (periodEnd: string): PlanFigures => ({
      periodEnd,
      revenueLtm: maybe(amount(-50_000_000, 4_000_000_000), 0.08),
      ebitdaLtm: maybe(amount(-50_000_000, 900_000_000), 0.08),
      netDebt: maybe(amount(-200_000_000, 3_000_000_000), 0.08),
    });
    // The current quarter: on a plan date, between the first and the last, or anywhere at all.
    const firstPoint = points[0];
    const where = rnd();
    const currentDate =
      firstPoint === undefined || where < 0.25
        ? addDays(entryDate, int(-100, 2600))
        : where < 0.5
          ? pick(points).periodEnd
          : addDays(firstPoint.periodEnd, int(0, daysBetween(firstPoint.periodEnd, lastPlanDate)));
    const current = isLoan || rnd() < 0.08 ? null : figures(currentDate);
    const quarters: PlanFigures[] = [];
    if (!isLoan)
      for (let q = int(0, 6), at = int(0, 4); q > 0; q--, at += int(1, 4))
        quarters.push(figures(addDays(entryDate, at * 91)));
    if (current !== null && rnd() < 0.5) quarters.push(current);

    let bridge: UnderwritingInputs['bridge'] = null;
    let bridgeNotCalculable: UnderwritingInputs['bridgeNotCalculable'] = null;
    if (isLoan) bridge = null;
    else if (entry === null)
      bridgeNotCalculable = pick(['no_entry_snapshot', 'entry_snapshot_forward_dated'] as const);
    else if (current === null) bridgeNotCalculable = 'no_current_quarter';
    else if (rnd() < 0.15)
      bridgeNotCalculable = pick(['missing_figures', 'non_positive_ebitda'] as const);
    else {
      const [growth, multiple, paydown] = [part(), part(), part()];
      bridge = {
        ebitdaGrowth: wire(growth),
        multipleExpansion: wire(multiple),
        debtPaydown: wire(paydown),
        total: wire(growth.plus(multiple).plus(paydown)),
      };
    }

    const flows: { date: string; amount: string }[] = [];
    let invested = D('0');
    let distributions = D('0');
    // Half the positions are read well inside the plan, the rest up to seven years in.
    const horizon = rnd() < 0.5 ? int(30, 700) : int(30, 2600);
    if (rnd() >= 0.06) {
      const first = amount(100_000, 60_000_000);
      invested = D(first);
      flows.push({ date: entryDate, amount: `-${first}` });
      for (let n = int(0, 4); n > 0; n--) {
        const day = int(1, horizon);
        const value = amount(1, 30_000_000);
        if (rnd() < 0.3) {
          invested = invested.plus(value);
          flows.push({ date: addDays(entryDate, day), amount: `-${value}` });
        } else {
          distributions = distributions.plus(value);
          flows.push({ date: addDays(entryDate, day), amount: value });
        }
      }
    }
    const flagged = rnd() < 0.12;
    const asOf = addDays(entryDate, horizon);
    const isActive = rnd() < 0.8;
    // Most held positions have a mark their IRR ends in, dated anywhere up to the as-of date.
    const countedFrom = addDays(asOf, -int(0, pick([0, 90, horizon])));
    const since = (positive: boolean): Decimal =>
      flows.reduce((sum, f) => {
        const moved = D(f.amount);
        return f.date > countedFrom && moved.gt(0) === positive ? sum.plus(moved.abs()) : sum;
      }, D('0'));
    const inputs: UnderwritingInputs = {
      asOf,
      isActive,
      entry,
      current,
      quarters,
      bridge,
      bridgeNotCalculable,
      flows,
      payments: pick<PaymentsBasis>(['dated', 'dated', 'dated', 'dated', 'stated', 'missing']),
      invested: flows.length === 0 ? null : wire(invested),
      distributions: flows.length === 0 ? null : wire(distributions),
      reported:
        isActive && rnd() < 0.85
          ? {
              // The path never reads the mark itself: only where our IRR ends and what moved since.
              amount: amount(0, 90_000_000),
              date: countedFrom,
              countedFrom,
              paidInSince: wire(since(false)),
              receivedSince: wire(since(true)),
              usedUp: rnd() < 0.1,
            }
          : null,
      grossMoic: rnd() < 0.1 ? null : rate(0, 45_000),
      grossIrr: flagged ? null : rate(-6_000, 9_000),
      irrFlag: flagged
        ? pick(['no_valuation', 'multiple_irr', 'insufficient_flows'] as const)
        : rnd() < 0.1
          ? 'short_period'
          : null,
      yieldToMaturity: isLoan && rnd() < 0.85 ? rate(300, 2_500) : null,
    };
    cases.push({
      id: id++,
      kind: 'underwriting',
      tolerance: '1e-18',
      input: { case: base, inputs, tolerances },
      result: underwritingComparison(base, inputs, tolerances),
    });
  }

  // The mark a capital account statement gives (docs/08 section 12, rule 12.1), last again:
  // lines printed in each unit and in two, lines on, inside and beyond the tie tolerance, a line
  // not stated, a share in and out of range, and contributions on and around their tolerance.
  const tieSettings: TieTolerances = {
    rollForwardToleranceUsd: '1',
    tieToleranceByUnit: { USD_K: '2500', USD_M: '25000', USD_B: '25000000' },
  };
  const contributionsTolerancePct = '0.02';
  const moneyUnits = ['USD', 'USD_K', 'USD_M', 'USD_B'] as const;
  /** A figure as a statement prints it in a unit: cents in dollars, whole thousands, two places above. */
  const printed = (unit: string, min: number, max: number): string => {
    if (unit === 'USD') return amount(min * 1_000_000, max * 1_000_000);
    if (unit === 'USD_K') return String(int(min * 1_000, max * 1_000));
    if (unit === 'USD_M') return amount(min, max);
    return D(String(int(min * 10, max * 10)))
      .div(10_000)
      .toString();
  };
  for (let i = 0; i < perKind; i++) {
    const unit = pick(moneyUnits);
    const unitOf = (): string => (rnd() < 0.08 ? pick(moneyUnits) : unit);
    const read: [string, string][] = [];
    const line = (value: string, missing: number): string | null => {
      if (rnd() < missing) return null;
      const lineUnit = unitOf();
      read.push([value, lineUnit]);
      return toDollars(value, lineUnit).toFixed();
    };
    const begin = printed(unit, 1, 900);
    const paidIn = printed(unit, 0, 90);
    const paidOut = printed(unit, 0, 90);
    const gain = printed(unit, -90, 90);
    const beginningBalance = line(begin, 0.08);
    const contributionsInPeriod = line(paidIn, 0.08);
    const distributionsInPeriod = line(paidOut, 0.08);
    const netGainLoss = line(gain, 0.08);
    // The ending balance the four lines give, in dollars, moved by nothing, by an amount on or
    // around a tolerance, or by a lot; sometimes not stated, zero or below zero.
    const sum = toDollars(begin, unit)
      .plus(toDollars(paidIn, unit))
      .minus(toDollars(paidOut, unit))
      .plus(toDollars(gain, unit));
    const off = pick([
      '0',
      '0',
      '0',
      '1',
      '1.01',
      '2500',
      '2500.01',
      '25000',
      '25000.01',
      '-20000',
    ]);
    let endingBalance: string | null = sum.plus(off).toFixed(2);
    const how = rnd();
    if (how < 0.05) endingBalance = null;
    else if (how < 0.1) endingBalance = pick(['0.00', '-500000.00']);
    const units = read.map(([, lineUnit]) => lineUnit);
    if (endingBalance !== null) units.push(unit);
    const record = rnd() < 0.08 ? '0' : amount(100_000, 900_000_000);
    const contributionsToDate =
      rnd() < 0.15
        ? null
        : D(record === '0' ? amount(1, 900_000_000) : record)
            .times(pick(['1', '1.02', '0.98', '1.5', '0.5', '4']))
            .plus(pick(['-0.01', '0', '0', '0.01']))
            .toFixed(2);
    const part = rnd();
    const share =
      part < 0.5
        ? null
        : part < 0.85
          ? D(String(int(1, 10_000)))
              .div(10_000)
              .toString()
          : pick(['0', '-0.25', '1.0001', '1']);
    const lines: StatementLines = {
      beginningBalance,
      contributionsInPeriod,
      distributionsInPeriod,
      netGainLoss,
      endingBalance,
      contributionsToDate,
      share,
    };
    const tieToleranceUsd = statementTieTolerance(units, tieSettings);
    cases.push({
      id: id++,
      kind: 'statement_mark',
      tolerance: '0',
      input: { lines, units, record, settings: { ...tieSettings, contributionsTolerancePct } },
      result: {
        tieToleranceUsd: wire(tieToleranceUsd),
        mark: statementMark(lines, record, { tieToleranceUsd, contributionsTolerancePct }),
      },
    });
  }

  // The mark a sponsor's report gives (rules 12.2 and 12.3), last again: with an enterprise
  // value for the new quarter and without one, and every reason either rule can give.
  for (let i = 0; i < perKind; i++) {
    const referenceMark = rnd() < 0.06 ? null : rnd() < 0.04 ? '0.00' : amount(1, 900_000_000);
    const flowsSinceReferenceMark = rnd() < 0.08;
    const reference =
      rnd() < 0.06
        ? null
        : {
            ev: maybe(amount(1_000_000, 9_000_000_000), 0.06),
            netDebt: maybe(amount(-500_000_000, 6_000_000_000), 0.06),
            ebitda: maybe(amount(-20_000_000, 900_000_000), 0.08),
          };
    const ev = maybe(amount(1_000_000, 9_000_000_000), 0.45);
    const current = {
      netDebt: maybe(amount(-500_000_000, 6_000_000_000), 0.08),
      ebitda: maybe(amount(-20_000_000, 900_000_000), 0.08),
    };
    const input = {
      referenceMark,
      flowsSinceReferenceMark,
      reference,
      current: { ev, ...current },
    };
    cases.push({
      id: id++,
      kind: 'report_mark',
      tolerance: '0',
      input,
      result:
        ev === null
          ? heldMultipleMark({ referenceMark, flowsSinceReferenceMark, reference, current })
          : impliedStakeMark({
              referenceMark,
              flowsSinceReferenceMark,
              reference,
              current: { ev, netDebt: current.netDebt },
            }),
    });
  }

  // A value beside the mark on record and beside another source (rules 12.4 and 12.5), last
  // again: changes on and around the variance flag, a statement that starts on, near and off the
  // record, and every missing figure.
  const varianceFlag = '0.1';
  const beside = (base: string): string =>
    D(base)
      .times(pick(['1.1', '0.9', '1.05', '1.25', '1', '0.4']))
      .plus(pick(['-0.01', '0', '0', '0.01']))
      .toFixed(2);
  for (let i = 0; i < perKind; i++) {
    const mark = rnd() < 0.04 ? '0.00' : amount(100, 900_000_000);
    const suggested = rnd() < 0.08 ? null : mark === '0.00' ? amount(1, 900_000_000) : beside(mark);
    const tieToleranceUsd = pick(['1', '2500', '25000']);
    const statement =
      rnd() < 0.5
        ? null
        : {
            beginningBalance: maybe(
              D(mark)
                .plus(pick(['0', '0', tieToleranceUsd, `-${tieToleranceUsd}`, '0.01', '900000']))
                .plus(pick(['0', '0', '0.01', '-0.01']))
                .toFixed(2),
              0.1,
            ),
            contributionsInPeriod: maybe(amount(0, 90_000_000), 0.1),
            distributionsInPeriod: maybe(amount(0, 90_000_000), 0.1),
            tieToleranceUsd,
          };
    const comparison = {
      suggested,
      current: rnd() < 0.08 ? null : mark,
      currentIsPreviousQuarter: rnd() < 0.75,
      statement,
    };
    const other = rnd() < 0.08 || suggested === null ? null : beside(suggested);
    cases.push({
      id: id++,
      kind: 'mark_comparison',
      tolerance: '0',
      input: { comparison, other, varianceFlag },
      result: {
        comparison: markComparison({ ...comparison, varianceFlag }),
        crossCheck: sourceCrossCheck(other, suggested, varianceFlag),
      },
    });
  }

  // Which marks and flows count for a suggestion's quarter (section 12), last again: marks on,
  // just inside and just outside the tolerance of a quarter end, in the suggestion's own quarter,
  // before and after it and across year ends, in every state; flows on and around both edges.
  const nudges = [0, 0, 0, -3, 3, -7, 7, -8, 8, -1, 1, -45, 20];
  const states = ['Locked', 'Locked', 'Locked', 'Draft', 'Reopened', 'OpsPrepared'];
  for (let i = 0; i < perKind; i++) {
    const quarterEnd = containingQuarterEnd(
      `${int(2019, 2026)}-${pick(['02', '05', '08', '11'])}-15`,
    );
    const toleranceDays = pick([7, 7, 7, 0, 3, 10]);
    const marks = Array.from({ length: int(0, 5) }, (_, n) => {
      // A quarter end up to six quarters back, the suggestion's own, or the one after it.
      let base = rnd() < 0.12 ? nextQuarterEnd(quarterEnd) : quarterEnd;
      for (let back = int(0, 6); back > 0; back--) base = previousQuarterEnd(base);
      return { id: `m${n}`, periodEnd: addDays(base, pick(nudges)), state: pick(states) };
    });
    const flows = Array.from({ length: int(0, 3) }, () => {
      const anchor = marks.length > 0 && rnd() < 0.5 ? pick(marks).periodEnd : quarterEnd;
      return {
        date: rnd() < 0.6 ? addDays(anchor, pick([-1, 0, 1])) : addDays(quarterEnd, int(-400, 5)),
      };
    });
    const from = addDays(quarterEnd, int(-900, 200));
    const found = latestLockedBefore(marks, quarterEnd, toleranceDays);
    cases.push({
      id: id++,
      kind: 'reference_marks',
      tolerance: '0',
      input: { quarterEnd, toleranceDays, marks, flows, from },
      result: {
        answer: {
          reference:
            found === null
              ? null
              : {
                  mark: found.mark.id,
                  reportsFor: found.reportsFor,
                  previousQuarter: found.previousQuarter,
                  ageQuarters: found.ageQuarters,
                },
          lockedForOrAfter: lockedForOrAfter(marks, quarterEnd, toleranceDays),
          flowsSinceReference:
            found === null ? null : hasFlowBetween(flows, found.mark.periodEnd, quarterEnd),
        },
        previousQuarterEnd: previousQuarterEnd(quarterEnd),
        quartersFrom: quartersBetween(from, quarterEnd),
      },
    });
  }

  // Fund commitments (docs/08 section 13), last again. First the parts of a distribution notice
  // (rule 13.1): parts in any order that add up to the notice, are a cent off or are another
  // amount, with none, some or all of a part callable again, and a funded amount on and off the
  // notice.
  const shuffled = <T>(items: readonly T[]): T[] =>
    items
      .map((item) => ({ item, key: rnd() }))
      .sort((a, b) => a.key - b.key)
      .map(({ item }) => item);
  for (let i = 0; i < perKind; i++) {
    const how = rnd();
    const parts: DistributionPart[] | null =
      how < 0.15
        ? null
        : how < 0.2
          ? []
          : shuffled(DISTRIBUTION_CHARACTERS)
              .slice(0, int(1, 4))
              .map((character) => {
                const size = rnd() < 0.1 ? '0.00' : amount(0, 9_000_000);
                // Three places now and then: the part is taken to the cent before it is booked.
                const again = D(size)
                  .times(pick(['0', '0', '1', '0.4', '0.999']))
                  .toFixed(3);
                return { character, amount: size, recallable: again };
              });
    const stated = (parts ?? []).reduce((sum, part) => sum.plus(part.amount), D('0'));
    const noticeAmount =
      parts === null || parts.length === 0
        ? amount(1, 30_000_000)
        : stated.plus(pick(['0', '0', '0', '0', '0', '0.01', '1000'])).toFixed(2);
    const fundedAmount =
      rnd() < 0.75
        ? noticeAmount
        : D(noticeAmount)
            .plus(pick(['0.01', '250', '0.004']))
            .toFixed(3);
    cases.push({
      id: id++,
      kind: 'distribution_parts',
      tolerance: '0',
      input: { noticeAmount, fundedAmount, parts },
      result: distributionParts(noticeAmount, fundedAmount, parts),
    });
  }

  // Our account on a commitment and its income yield (rules 13.2 and 13.3): calls, fees and
  // receipts booked whole or by their parts, before and after the date; no position, no mark, and
  // marks on and around the quarter ends the yield reads, in every state; a position realized
  // before, on and after the date.
  for (let i = 0; i < perKind; i++) {
    const quarterEnd = containingQuarterEnd(
      `${int(2021, 2025)}-${pick(['02', '05', '08', '11'])}-15`,
    );
    const asOf = rnd() < 0.7 ? quarterEnd : addDays(quarterEnd, int(-60, 30));
    const start = addDays(quarterEnd, -int(200, 1500));
    const span = daysBetween(start, quarterEnd) + 60;
    const flows: FundFlow[] = [];
    if (rnd() > 0.06) {
      flows.push({
        date: start,
        kind: 'contribution',
        amount: `-${amount(1_000_000, 30_000_000)}`,
        character: null,
      });
      for (let n = int(0, 7); n > 0; n--) {
        const kind = pick<FlowKind>([
          'contribution',
          'distribution',
          'distribution',
          'distribution',
          'recallable',
          'fee',
        ]);
        const received = kind === 'distribution' || kind === 'recallable';
        flows.push({
          date: addDays(start, int(1, span)),
          kind,
          amount: received ? amount(1_000, 4_000_000) : `-${amount(1_000, 6_000_000)}`,
          character: received && rnd() < 0.85 ? pick(DISTRIBUTION_CHARACTERS) : null,
        });
      }
    }
    const windowQuarters = pick([4, 4, 4, 1, 2]);
    const toleranceDays = pick([7, 7, 0, 10]);
    let windowStart = quarterEnd;
    for (let back = windowQuarters; back > 0; back--) windowStart = previousQuarterEnd(windowStart);
    /** A mark around a quarter end; one the yield is to find is mostly Locked and close to it. */
    const markAt = (base: string, near: boolean): FundMark => ({
      periodEnd: addDays(base, near ? pick([0, 0, 0, 0, -3, 3, 8]) : pick(nudges)),
      state: near && rnd() < 0.85 ? 'Locked' : pick(states),
      fairValue: rnd() < 0.04 ? '0.00' : amount(100_000, 40_000_000),
    });
    let fundMarks: FundMark[] | null = null;
    if (rnd() > 0.08) {
      // Any quarter end from the one after the yield's to five before it, and most of the time
      // one for each of the two quarter ends the yield reads.
      fundMarks = Array.from({ length: int(0, 4) }, () => {
        let base = rnd() < 0.1 ? nextQuarterEnd(quarterEnd) : quarterEnd;
        for (let back = int(0, 5); back > 0; back--) base = previousQuarterEnd(base);
        return markAt(base, false);
      });
      if (rnd() < 0.8) fundMarks.push(markAt(quarterEnd, true));
      if (rnd() < 0.8) fundMarks.push(markAt(windowStart, true));
      fundMarks = shuffled(fundMarks);
    }
    const commitment = amount(5_000_000, 60_000_000);
    const exitDate = rnd() < 0.2 ? addDays(asOf, pick([0, 0, 1, -1, int(-400, 200)])) : null;
    cases.push({
      id: id++,
      kind: 'fund_account',
      tolerance: '0',
      input: {
        commitment,
        flows,
        asOf,
        marks: fundMarks,
        exitDate,
        quarterEnd,
        windowQuarters,
        toleranceDays,
      },
      result: {
        account: commitmentAccount({ commitment, flows, asOf, marks: fundMarks, exitDate }),
        incomeYield: incomeYield({
          quarterEnd,
          flows,
          marks: fundMarks,
          windowQuarters,
          toleranceDays,
        }),
      },
    });
  }

  // The manager's figures beside ours (rule 13.4): each scope and basis, stated or not, with and
  // without something recallable, and differences on, just inside and just beyond the tolerance.
  const reportedTolerance = { multiple: '0.02', irr: '0.01' };
  for (let i = 0; i < perKind; i++) {
    const mine = (minBp: number, maxBp: number): string | null =>
      maybe(
        D(rate(minBp, maxBp))
          .plus(pick(['0', '0', '0.00000000004', '0.0000000001']))
          .toString(),
        0.1,
      );
    const theirs = (base: string | null, edge: string): string | null =>
      base === null || rnd() < 0.1
        ? maybe(rate(0, 30_000), 0.5)
        : D(base)
            .plus(D(edge).times(pick(['0', '1', '-1', '0.5', '1.5', '-0.999999999', '1.00000001'])))
            .toString();
    const ours = {
      tvpi: mine(0, 30_000),
      dpi: mine(0, 20_000),
      irr: mine(-3000, 4000),
      recallable: pick(['0', '0.00', '125000.50', '0', null]),
    };
    const reported: ReportedReturns = {
      netTvpi: theirs(ours.tvpi, reportedTolerance.multiple),
      netDpi: theirs(ours.dpi, reportedTolerance.multiple),
      netIrr: theirs(ours.irr, reportedTolerance.irr),
      performanceScope: pick<PerformanceScope | null>([
        'our_account',
        'our_account',
        'our_account',
        'whole_fund',
        null,
      ]),
      recallablesBasis: pick<RecallablesBasis | null>([
        'gross_of_recallables',
        'gross_of_recallables',
        'net_of_recallables',
        null,
      ]),
    };
    cases.push({
      id: id++,
      kind: 'reported_beside',
      tolerance: '0',
      input: { ours, reported, tolerance: reportedTolerance },
      result: reportedBesideOurs(ours, reported, reportedTolerance),
    });
  }

  // A statement against our record of the commitment (rule 13.5): every line stated or not, on
  // the record, a tolerance off it in dollars or in percent, or well off; a manager that nets the
  // capital it returned, within what we hold as recallable and beyond it; every kind of share.
  for (let i = 0; i < perKind; i++) {
    const unit = pick(moneyUnits);
    const edge = statementTieTolerance([unit], tieSettings);
    const commitment = amount(5_000_000, 900_000_000);
    const paidIn = D(commitment).times(rate(0, 11_000)).toFixed(2);
    const distributed = rnd() < 0.1 ? '0.00' : D(paidIn).times(rate(0, 9000)).toFixed(2);
    const recallable = rnd() < 0.4 ? '0.00' : D(distributed).times(rate(0, 10_000)).toFixed(2);
    const priorClose = maybe(amount(0, 900_000_000), 0.2);
    const part = rnd();
    const share =
      part < 0.45
        ? null
        : part < 0.8
          ? D(String(int(1, 10_000)))
              .div(10_000)
              .toString()
          : pick(['0', '-0.25', '1.0001', '1']);
    const whole = share === null || !D(share).gt(0) ? D('1') : D(share);
    /** Our figure as the statement states it for the whole vehicle: on it, a tolerance off, or well off. */
    const stated = (figure: Decimal, missing: number): string | null =>
      rnd() < missing
        ? null
        : figure
            .times(pick(['1', '1', '1', '1', '1', '1.02', '0.98', '1.021', '0.6']))
            .plus(D(pick(['0', '0', '0', '1', '-1', '1.004', '-1.004'])).times(edge))
            .plus(pick(['0', '0', '0', '0.01', '-0.01']))
            .div(whole)
            .toFixed(2);
    // The manager that nets returned capital states both lines short by it: by all or half of
    // what we hold as recallable or by more, the two shortfalls equal or a tolerance apart.
    const nets = rnd() < 0.35 && D(recallable).gt(0);
    const returned = nets ? D(recallable).times(pick(['1', '1', '0.5', '1.05'])) : D('0');
    const short = (figure: Decimal, off: Decimal | string): string =>
      figure.minus(returned).plus(off).div(whole).toFixed(2);
    const apart = pick(['0', '0', '0.01', edge, edge.plus('0.01'), edge.neg()]);
    const statement = {
      beginningBalance:
        priorClose === null ? stated(D(commitment), 0.5) : stated(D(priorClose), 0.1),
      contributionsToDate: nets ? short(D(paidIn), '0') : stated(D(paidIn), 0.1),
      distributionsToDate: nets ? short(D(distributed), apart) : stated(D(distributed), 0.1),
      unfunded: stated(D(commitment).minus(paidIn).plus(recallable), 0.1),
      share,
    };
    const record = { commitment, paidIn, distributed, recallable, priorClose };
    cases.push({
      id: id++,
      kind: 'account_checks',
      tolerance: '0',
      input: {
        statement,
        record,
        units: [unit],
        settings: { ...tieSettings, contributionsTolerancePct },
      },
      result: {
        tieToleranceUsd: wire(edge),
        checks: accountChecks(statement, record, {
          tieToleranceUsd: edge,
          contributionsTolerancePct,
        }),
      },
    });
  }

  // A change in a reported figure and a markdown net of cash (rules 13.7 and 13.9): the quarter
  // before, another quarter and no report; one basis, another and none; a definition reworded,
  // respaced or in another case; marks present, missing and zero.
  const bases = ['at_cost', 'at_fair_value', null];
  const wordings = [
    'Loans on non-accrual at fair value',
    'loans on  non-accrual\tat fair value ',
    ' LOANS ON NON-ACCRUAL AT FAIR VALUE',
    'Loans on non-accrual at cost',
    null,
  ];
  for (let i = 0; i < perKind; i++) {
    const periodEnd = containingQuarterEnd(
      `${int(2020, 2026)}-${pick(['02', '05', '08', '11'])}-15`,
    );
    let priorEnd = periodEnd;
    for (let back = pick([1, 1, 1, 1, 1, 2, 0, 4]); back > 0; back--)
      priorEnd = previousQuarterEnd(priorEnd);
    const basis = pick(bases);
    const current: ReportedFigure = {
      periodEnd,
      value: rate(-5000, 90_000),
      basis,
      definition: pick(wordings),
    };
    const prior: ReportedFigure | null =
      rnd() < 0.1
        ? null
        : {
            periodEnd: rnd() < 0.1 ? addDays(priorEnd, pick([-1, 1, -30])) : priorEnd,
            value: rate(-5000, 90_000),
            basis: rnd() < 0.8 ? basis : pick(bases),
            definition: rnd() < 0.6 ? current.definition : pick(wordings),
          };
    const net = {
      end: maybe(amount(0, 900_000_000), 0.08),
      begin: rnd() < 0.05 ? '0.00' : maybe(amount(1, 900_000_000), 0.08),
      contributions: amount(0, 90_000_000),
      distributions: amount(0, 90_000_000),
    };
    cases.push({
      id: id++,
      kind: 'fund_changes',
      tolerance: '0',
      input: { current, prior, net },
      result: { change: reportedChange(current, prior), net: netValueChange(net) },
    });
  }

  // Pacing and exposure targets (docs/08 section 14), last again: commitments with and without a
  // vintage and in two currencies against a plan that may be missing, empty, in another currency
  // or zero in a year; and buckets with and without an amount against floors and ceilings.
  const year = (): number => int(2012, 2020);
  for (let i = 0; i < perKind; i++) {
    const planCurrency = pick(['USD', 'USD', 'USD', 'EUR']);
    const pacing: PacingInput = {
      currency: 'USD',
      commitments: Array.from({ length: int(0, 9) }, () => ({
        vintage: rnd() < 0.1 ? null : year(),
        amount: amount(0, 90_000_000),
        currency: pick(['USD', 'USD', 'USD', 'USD', 'EUR']),
      })),
      plan:
        rnd() < 0.15
          ? null
          : {
              currency: planCurrency,
              years: Object.fromEntries(
                Array.from({ length: int(0, 6) }, () => [
                  String(year()),
                  rnd() < 0.15 ? '0.00' : amount(1, 90_000_000),
                ]),
              ),
            },
    };
    const keys = ['sector.a', 'sector.b', 'sector.c', 'sector.d', 'sector.e', 'unknown'];
    const lines: ExposureLineInput[] = keys
      .filter(() => rnd() < 0.7)
      .map((key) => ({
        key,
        amount: rnd() < 0.1 ? null : rnd() < 0.1 ? '0.00' : amount(1, 900_000_000),
        ...(key === 'unknown' && unplaced() < 0.8 ? { unplaced: true } : {}),
      }));
    const ranges: Record<string, ExposureRange> = {};
    for (const key of [...keys, 'sector.f']) {
      if (rnd() < 0.4) continue;
      const [low, high] = [int(0, 5000), int(0, 5000)]
        .sort((a, b) => a - b)
        .map((n) => D(String(n)).div(10_000).toString()) as [string, string];
      const which = pick(['both', 'both', 'low', 'high'] as const);
      ranges[key] = {
        low: which === 'high' ? null : low,
        high: which === 'low' ? null : high,
      };
    }
    cases.push({
      id: id++,
      kind: 'pacing',
      tolerance: '0',
      input: { pacing, lines, ranges },
      result: { pacing: pacingByVintage(pacing), exposure: exposureAgainstRanges(lines, ranges) },
    });
  }

  // Securities held in a company (docs/08 section 15, rules 15.1 to 15.4), last again. A class
  // with one to three versions of its terms (a missing term here and there, a change of rate, of
  // form or of schedule), its dividend events in any order, and a date before, on or after its
  // accrual start; a holding paid in shares for one period or several; a conversion ratio with
  // and without an adjustment; and an issue priced by each kind of protection.
  const monthEnd = (iso: string): string => {
    const d = parseIso(iso);
    return formatIso({ ...d, day: daysInMonth(d.year, d.month) });
  };
  const rateOf = (max: number): string =>
    D(String(int(1, max)))
      .div(10_000)
      .toString();
  const paidForms = [
    'dividend_form.cash',
    'dividend_form.pik_accrete',
    'dividend_form.pik_shares',
  ] as const;
  const periodMonths: Record<string, number> = {
    'compounding.none': 0,
    'compounding.monthly': 1,
    'compounding.quarterly': 3,
    'compounding.semiannual': 6,
    'compounding.annual': 12,
  };
  const dayCounts = ['day_count.actual_365', 'day_count.actual_360', 'day_count.thirty_360'];
  /** One period on from a date, by the month-end rule when the date ends its month. */
  const onePeriodOn = (from: string, months: number): string =>
    from === monthEnd(from) ? monthEnd(addMonths(from, months)) : addMonths(from, months);
  /** The dividend terms of a class over one to three versions, earliest first. */
  const dividendVersions = (start: string, simpleOnly: boolean, gaps: number): DividendTerms[] => {
    /** True now and then: a term the record does not hold. */
    const gap = (chance: number): boolean => rnd() < chance * gaps;
    const schedule = (
      from: string,
    ): Pick<DividendTerms, 'compounding' | 'firstCompoundingDate'> => {
      const compounding = simpleOnly ? 'compounding.none' : pick(Object.keys(periodMonths));
      const months = periodMonths[compounding] ?? 0;
      const first =
        months === 0 || gap(0.05)
          ? null
          : rnd() < 0.65
            ? onePeriodOn(from, months)
            : addDays(from, int(5, 250));
      return { compounding: gap(0.03) ? null : compounding, firstCompoundingDate: first };
    };
    const terms = (effectiveFrom: string, from: DividendTerms | null): DividendTerms => ({
      effectiveFrom,
      dividendRate: gap(0.03) ? null : rnd() < 0.07 ? '0' : rateOf(2000),
      dividendForm: gap(0.03) ? null : pick([...paidForms, 'dividend_form.election']),
      dividendElectionDefault: gap(0.05) ? null : pick(paidForms),
      dividendCumulative: gap(0.05) ? null : rnd() < 0.75,
      // A later version keeps the schedule three times in four.
      ...(from !== null && rnd() < 0.75
        ? { compounding: from.compounding, firstCompoundingDate: from.firstCompoundingDate }
        : schedule(from === null ? start : effectiveFrom)),
      dayCount: from !== null && rnd() < 0.85 ? from.dayCount : gap(0.03) ? null : pick(dayCounts),
      accrualStartDate: gap(0.03) ? null : start,
    });
    const versions = [terms(addDays(start, -int(0, 60)), null)];
    let effective = start;
    for (let n = int(0, 2); n > 0; n -= 1) {
      effective = addDays(effective, int(1, 500));
      versions.push(terms(effective, versions.at(-1) ?? null));
    }
    return versions;
  };
  /** The dividend events of a class around its accrual start, in no order. */
  const dividendEvents = (start: string, adjustments: boolean): SecurityEvent[] => {
    const events: SecurityEvent[] = [];
    const add = (eventDate: string, kind: string, more: Partial<SecurityEvent> = {}): void => {
      events.push({
        key: `event-${String(events.length).padStart(2, '0')}`,
        eventDate,
        eventKind: `capital_event_kind.${kind}`,
        ...(rnd() < 0.2 ? { sequence: int(1, 3) } : {}),
        ...more,
      });
    };
    if (rnd() < 0.85) add(addDays(start, -int(0, 30)), 'issuance');
    const anyDate = (): string =>
      rnd() < 0.5 ? monthEnd(addDays(start, int(0, 1300))) : addDays(start, int(-20, 1300));
    for (let n = int(0, 10); n > 0; n -= 1) {
      const how = rnd();
      const perShare = { dividendPerShare: rnd() < 0.04 ? null : amount(0, 40) };
      if (how < 0.35) add(anyDate(), 'dividend_paid', perShare);
      else if (how < 0.5) add(anyDate(), 'dividend_declared', perShare);
      else if (how < 0.75) {
        add(anyDate(), 'dividend_election', {
          election:
            rnd() < 0.05 ? null : pick([...paidForms, ...paidForms, 'dividend_form.election']),
        });
      } else if (how < 0.9) add(anyDate(), 'pik_shares');
      else if (adjustments) {
        add(anyDate(), 'anti_dilution_adjustment', {
          newConversionPrice: rnd() < 0.08 ? null : amount(1, 60),
        });
      } else add(anyDate(), 'transfer');
    }
    return shuffled(events);
  };
  const classBase = (): Pick<
    ConversionTerms,
    'originalIssuePrice' | 'preferenceBase' | 'preferenceStatedAmount'
  > => {
    const preferenceBase =
      rnd() < 0.03
        ? null
        : pick([
            'preference_base.issue_price',
            'preference_base.issue_price',
            'preference_base.issue_price_and_accrued',
            'preference_base.stated_amount',
          ]);
    return {
      originalIssuePrice: rnd() < 0.04 ? null : amount(1, 2000),
      preferenceBase,
      preferenceStatedAmount:
        preferenceBase === 'preference_base.stated_amount' && rnd() < 0.95 ? amount(1, 2000) : null,
    };
  };
  const startDate = (): string => {
    const anyDay = addDays('2019-01-01', int(0, 1400));
    return rnd() < 0.5 ? monthEnd(anyDay) : anyDay;
  };
  for (let i = 0; i < perKind; i++) {
    const start = startDate();
    const asOf = addDays(start, rnd() < 0.08 ? -int(0, 90) : int(0, 1500));
    const dividends = dividendVersions(start, false, 1);
    const events = dividendEvents(start, false);
    if (rnd() < 0.25) {
      const base = rnd() < 0.04 ? null : amount(1, 2000);
      const versions = dividends.map((terms) => ({ ...terms, base }));
      cases.push({
        id: id++,
        kind: 'accrual',
        tolerance: '0',
        input: { rule: 'accrual', asOf, versions, events },
        result: figuresAsTheyTravel(securityAccrual({ asOf, versions, events })),
      });
      continue;
    }
    const base = classBase();
    const preference = {
      preferenceMultiple: rnd() < 0.03 ? null : pick(['1', '1.0', '1.5', '2', '0']),
      accruedInPreference: rnd() < 0.05 ? null : rnd() < 0.7,
      minimumMultiple: rnd() < 0.75 ? null : pick(['1.2', '1.5', '2.25']),
      minimumReturnRate: rnd() < 0.75 ? null : rateOf(2500),
    };
    const versions = dividends.map((terms) => ({ ...terms, ...base, ...preference }));
    cases.push({
      id: id++,
      kind: 'accrual',
      tolerance: '0',
      input: { rule: 'preference', asOf, versions, events },
      result: figuresAsTheyTravel(securityPreference({ asOf, versions, events })),
    });
  }

  for (let i = 0; i < perKind; i++) {
    const rule =
      rnd() < 0.04
        ? null
        : pick([
            'fractional_rule.round_down_cash',
            'fractional_rule.round_down_cash',
            'fractional_rule.round_half_up',
            'fractional_rule.keep_fractions',
          ]);
    const terms: PikShareInput = {
      held: rnd() < 0.7 ? String(int(0, 5_000_000)) : `${int(0, 90_000)}.${String(int(0, 9999))}`,
      base: rnd() < 0.04 ? null : amount(1, 2000),
      dividendRate: rnd() < 0.04 ? null : rnd() < 0.05 ? '0' : rateOf(2000),
      fraction: pick([
        { numerator: '1', denominator: '4' },
        { numerator: '1', denominator: '12' },
        { numerator: '1', denominator: '2' },
        { numerator: String(int(0, 366)), denominator: pick(['365', '360']) },
      ]),
      pikIssuePrice: rnd() < 0.04 ? null : amount(1, 2000),
      fractionalShareRule: rule,
      fractionalPlaces: rnd() < 0.06 ? null : pick([0, 0, 0, 2, 4, 8]),
    };
    const once = pikShareDividend(terms);
    const repeat = once.reason === null && rnd() < 0.5 ? int(2, 12) : null;
    let result: unknown = figuresAsTheyTravel(once);
    if (repeat !== null) {
      // Several periods in a row, each paid on the holding the one before left, kept exact.
      let held = D(terms.held);
      let cashInLieu = D('0');
      const issued: Decimal[] = [];
      for (let period = 0; period < repeat; period += 1) {
        const answer = pikShareDividend({ ...terms, held });
        if (answer.issued === null || answer.cashInLieu === null) {
          throw new Error('a period paid in shares has no answer');
        }
        issued.push(answer.issued);
        cashInLieu = cashInLieu.plus(answer.cashInLieu);
        held = held.plus(answer.issued);
      }
      result = figuresAsTheyTravel({ issued, held, cashInLieu });
    }
    cases.push({
      id: id++,
      kind: 'pik_shares',
      tolerance: '0',
      input: { ...terms, repeat },
      result,
    });
  }

  for (let i = 0; i < perKind; i++) {
    const start = startDate();
    const asOf = addDays(start, int(0, 1500));
    const base = classBase();
    const stated = rnd() < 0.2;
    const conversion = {
      conversionPrice: stated || rnd() < 0.05 ? null : amount(1, 60),
      conversionRatioStated: stated ? pick(['1', '2', '1.5', '0.3333333333']) : null,
      conversionNumerator:
        rnd() < 0.05
          ? null
          : pick([
              'conversion_numerator.issue_price',
              'conversion_numerator.issue_price',
              'conversion_numerator.stated_amount',
            ]),
      accruedOnConversion:
        rnd() < 0.05
          ? null
          : pick([
              'accrued_on_conversion.forfeited',
              'accrued_on_conversion.converts',
              'accrued_on_conversion.converts',
              'accrued_on_conversion.paid',
            ]),
    };
    const versions: ConversionTerms[] = dividendVersions(start, rnd() < 0.3, 0.3).map((terms) => ({
      ...terms,
      ...base,
      ...conversion,
      ...(rnd() < 0.5 ? { dividendRate: '0' } : {}),
    }));
    const events = dividendEvents(start, rnd() < 0.5);
    const targetSecurityType =
      rnd() < 0.05 ? null : rnd() < 0.88 ? 'security_type.common' : 'security_type.preferred';
    const shares = rnd() < 0.3 ? null : String(int(0, 9_000_000));
    const converted = conversionRatio({ asOf, versions, events, targetSecurityType });
    const count = (most: number): string | null => (rnd() < 0.04 ? null : String(int(0, most)));
    const flag = (): boolean | null => (rnd() < 0.04 ? null : rnd() < 0.6);
    const before = amount(1, 60);
    const issue: AntiDilutionInput = {
      conversionPrice: rnd() < 0.03 ? null : before,
      numerator: rnd() < 0.03 ? null : rnd() < 0.6 ? before : amount(1, 60),
      issue: {
        shares: rnd() < 0.05 ? '0' : String(int(1, 5_000_000)),
        // Below the price before most of the time: the issues a clause answers.
        price:
          rnd() < 0.04
            ? '0'
            : rnd() < 0.1
              ? before
              : rnd() < 0.2
                ? amount(0, 70)
                : D(before).times(int(10, 99)).div(100).toFixed(2),
      },
      antiDilution:
        rnd() < 0.03
          ? null
          : pick([
              'anti_dilution.none',
              'anti_dilution.full_ratchet',
              'anti_dilution.weighted_average',
              'anti_dilution.weighted_average',
              'anti_dilution.weighted_average',
            ]),
      antiDilutionCountsPreferred: flag(),
      antiDilutionCountsOptions: flag(),
      antiDilutionCountsPool: flag(),
      antiDilutionCountsWarrants: flag(),
      commonOutstanding: count(20_000_000),
      preferredAsConverted: count(9_000_000),
      optionsOutstanding: count(2_000_000),
      unissuedPool: count(1_000_000),
      warrantsOutstanding: count(500_000),
      conversionPricePlaces: pick([null, null, 0, 2, 4, 4, 10]),
    };
    const proposed = antiDilutionAdjustment(issue);
    cases.push({
      id: id++,
      kind: 'anti_dilution',
      tolerance: '0',
      input: {
        conversion: { rule: 'conversion', asOf, versions, events, targetSecurityType, shares },
        antiDilution: { rule: 'anti_dilution', ...issue },
      },
      result: {
        conversion: figuresAsTheyTravel({
          ...converted,
          words: converted.ratio === null ? null : conversionRatioWords(converted.ratio),
          asConverted:
            converted.ratio === null || shares === null
              ? null
              : asConvertedShares(shares, converted.ratio),
        }),
        antiDilution: figuresAsTheyTravel({
          ...proposed,
          words: proposed.ratio === null ? null : conversionRatioWords(proposed.ratio),
        }),
      },
    });
  }

  // The waterfall at one company value (docs/08 rule 15.7), last again. A prepared stack of up to
  // five claims of every kind of participation, some keeping more than their whole claim when they
  // convert, under common shares and classes over a threshold, at three values, with the claim
  // total of each class; and a company's record whose classes convert at ratios no decimal holds,
  // read at a value where a class sits exactly at its threshold, a cent above it and a cent below
  // it. Now and then the record lacks a term, holds a class or a right no rule models, or has no
  // complete table.
  const NO_PARTICIPATION = 'participation.none';
  const CAPPED = 'participation.capped';
  const participations = [NO_PARTICIPATION, 'participation.full', CAPPED];
  const capBases = ['cap_basis.total', 'cap_basis.participation_only'];
  const unstated: Omit<WaterfallClass, 'classId' | 'role' | 'units' | 'ours'> = {
    securityType: null,
    rank: null,
    claim: null,
    participation: null,
    capBasis: null,
    cap: null,
    ratio: null,
    convertible: false,
    kept: null,
    strike: null,
  };
  /** Our units of a class: a part of its units, or none. */
  const oursOf = (units: string): string =>
    rnd() < 0.4 ? '0' : D(units).times(int(1, 1000)).div(1000).toFixed();
  const noTerms = (effectiveFrom: string): WaterfallTerms => ({
    effectiveFrom,
    dividendRate: null,
    dividendForm: null,
    dividendElectionDefault: null,
    dividendCumulative: null,
    compounding: null,
    dayCount: null,
    accrualStartDate: null,
    firstCompoundingDate: null,
    originalIssuePrice: null,
    preferenceBase: null,
    preferenceStatedAmount: null,
    preferenceMultiple: null,
    accruedInPreference: null,
    minimumMultiple: null,
    minimumReturnRate: null,
    conversionPrice: null,
    conversionRatioStated: null,
    conversionNumerator: null,
    accruedOnConversion: null,
    convertible: null,
    underlyingClassId: null,
    saleConversionPrice: null,
    seniorityRank: null,
    participation: null,
    participationCapMultiple: null,
    participationCapBasis: null,
    exercisePrice: null,
    participationThreshold: null,
    saleRepaymentMultiple: null,
    rights: [],
  });
  const stacks: WaterfallClass[][] = [];
  const records: WaterfallStackInput[] = [];
  for (let i = 0; i < perKind; i++) {
    const prepared: WaterfallClass[] = [];
    const claims = int(0, 5);
    for (let n = 0; n < claims; n++) {
      const units = String(int(1, 800_000));
      const participation = pick(participations);
      const convertible = rnd() < 0.7;
      prepared.push({
        ...unstated,
        classId: `claim-${n}`,
        role: 'claim',
        units,
        ours: oursOf(units),
        rank: int(1, 3),
        claim: amount(0, 40),
        participation,
        capBasis: participation === CAPPED ? pick(capBases) : null,
        cap: participation === CAPPED ? amount(0, 90) : null,
        ratio:
          convertible || participation !== NO_PARTICIPATION
            ? pick(['1', '1', '2', '0.5', '1.5', '0.25', '3', '1.3333333333'])
            : null,
        convertible,
        kept: !convertible ? null : rnd() < 0.6 ? '0' : amount(0, 60),
      });
    }
    const shares = String(int(1, 3_000_000));
    prepared.push({
      ...unstated,
      classId: 'common',
      role: 'residual',
      units: shares,
      ours: oursOf(shares),
    });
    const over = int(0, 2);
    for (let n = 0; n < over; n++) {
      const units = String(int(1, 400_000));
      prepared.push({
        ...unstated,
        classId: `over-${n}`,
        role: 'threshold',
        units,
        ours: oursOf(units),
        strike: amount(0, 50),
      });
    }
    const claimed = prepared.reduce(
      (sum, cls) => sum.plus(D(cls.units).times(cls.claim ?? '0')),
      D('0'),
    );
    const allocations = [
      amount(0, 90_000_000),
      claimed.times(int(0, 4000)).div(1000).toFixed(),
      rnd() < 0.5 ? '0' : claimed.toFixed(),
    ].map((value) => ({ rule: 'allocation', value, classes: prepared }));

    // The record: common shares, one to three classes of preferred at 10.00 or 20.00 a share whose
    // units are multiples of 2,100, so each class converts into a whole number of common shares at
    // a ratio such as 10 / 7 or 20 / 21; options; loan notes.
    const asOf = '2026-09-30';
    const common = 1000 * int(100, 5000);
    const lines: Record<string, string> = { common: String(common) };
    const classes: WaterfallStackInput['classes'][number][] = [
      { id: 'common', securityType: 'security_type.common', versions: [noTerms('2020-01-31')] },
    ];
    interface Rung {
      id: string;
      rank: number;
      units: number;
      owed: Decimal;
      threshold: Decimal;
      asCommon: Decimal;
    }
    const rungs: Rung[] = [];
    let clean = true;
    const series = int(1, 3);
    for (let n = 1; n <= series; n++) {
      const id = `series-${n}`;
      const units = 2100 * int(1, 300);
      const issuePrice = pick(['10.00', '20.00']);
      const multiple = pick(['1.0', '1.0', '1.5', '2.0']);
      const conversionPrice = pick(['3.00', '6.00', '7.00', '7.50', '12.00', '15.00', '21.00']);
      const participation = rnd() < 0.75 ? NO_PARTICIPATION : pick(participations);
      const convertible = rnd() < 0.9;
      const rank = int(1, 2);
      if (participation !== NO_PARTICIPATION || !convertible) clean = false;
      lines[id] = String(units);
      classes.push({
        id,
        securityType: 'security_type.preferred',
        versions: [
          {
            ...noTerms('2024-01-31'),
            originalIssuePrice: issuePrice,
            preferenceBase: 'preference_base.issue_price',
            preferenceMultiple: multiple,
            dividendRate: '0',
            conversionPrice,
            conversionNumerator: 'conversion_numerator.issue_price',
            conversionRatioStated: convertible ? null : '1',
            convertible,
            underlyingClassId: 'common',
            seniorityRank: rank,
            participation,
            participationCapMultiple: participation === CAPPED ? pick(['2.0', '3.0']) : null,
            participationCapBasis: participation === CAPPED ? pick(capBases) : null,
          },
        ],
      });
      rungs.push({
        id,
        rank,
        units,
        owed: D(multiple).times(issuePrice),
        threshold: D(multiple).times(conversionPrice),
        asCommon: D(String(units)).times(issuePrice).div(conversionPrice),
      });
    }
    let optionUnits = 0;
    let strike = D('0');
    if (rnd() < 0.6) {
      optionUnits = 100 * int(1, 3000);
      const exercisePrice = amount(0, 30);
      strike = D(exercisePrice);
      lines.options = String(optionUnits);
      classes.push({
        id: 'options',
        securityType: 'security_type.option',
        versions: [{ ...noTerms('2024-01-31'), underlyingClassId: 'common', exercisePrice }],
      });
    }
    let notesOwed = D('0');
    if (rnd() < 0.4) {
      const units = 1000 * int(100, 9000);
      const saleRepaymentMultiple = pick(['1.0', '1.1']);
      notesOwed = D(String(units)).times(saleRepaymentMultiple);
      lines.notes = String(units);
      classes.push({
        id: 'notes',
        securityType: 'security_type.shareholder_loan_note',
        versions: [
          { ...noTerms('2024-01-31'), dividendRate: '0', seniorityRank: 1, saleRepaymentMultiple },
        ],
      });
    }
    // Now and then, something that gives no waterfall.
    let isComplete = true;
    const gap = rnd() < 0.3 ? int(1, 8) : 0;
    const first = classes[1];
    const termless = (
      term: 'seniorityRank' | 'participation' | 'convertible' | 'conversionPrice',
    ): void => {
      const version = first?.versions[0];
      if (first !== undefined && version !== undefined) {
        classes[1] = { ...first, versions: [{ ...version, [term]: null }] };
      }
    };
    if (gap === 1) termless('seniorityRank');
    if (gap === 2) termless('participation');
    if (gap === 3) termless('convertible');
    if (gap === 4) termless('conversionPrice');
    if (gap === 5) {
      lines.tracking = String(int(1, 5000));
      classes.push({
        id: 'tracking',
        securityType: 'security_type.other',
        versions: [noTerms('2024-01-31')],
      });
    }
    if (gap === 6) {
      const [shared] = classes;
      if (shared !== undefined) {
        classes[0] = {
          ...shared,
          versions: [
            {
              ...noTerms('2020-01-31'),
              rights: [{ affectsWaterfall: false }, { affectsWaterfall: true }],
            },
          ],
        };
      }
    }
    if (gap === 7) isComplete = false;
    if (gap === 8) lines.common = '0';
    if (gap !== 0) clean = false;

    const viaVehicle = rnd() < 0.25;
    const movements = Object.entries(lines)
      .filter(() => rnd() < 0.5)
      .map(([classId, units], n) => ({
        key: `buy-${n}`,
        classId,
        movementDate: '2026-01-31',
        movementKind: 'movement_kind.purchase',
        heldVia: viaVehicle && n === 0 ? 'held_via.vehicle' : 'held_via.direct',
        // At least one share, so a class with no units shows a holding above it.
        shares: String(int(1, Math.max(1, Number(units)))),
        cost: '0',
      }));
    const record: WaterfallStackInput = {
      asOf,
      classes,
      tables: [
        {
          asOfDate: '2025-12-31',
          isComplete,
          reservedUnissuedOptions: '0',
          lines: Object.entries(lines).map(([classId, outstanding]) => ({ classId, outstanding })),
        },
      ],
      events: [],
      movements,
      vehicleInterests:
        viaVehicle && rnd() < 0.7 ? [{ asOfDate: '2025-12-31', shareOfVehicle: '0.125' }] : [],
    };
    // The value at which one class sits exactly at its threshold: the classes with a lower one
    // have converted, every other claim is whole, and the price per common share is the threshold.
    const rung = pick(rungs);
    const converted = rungs.filter((other) => other.threshold.lt(rung.threshold));
    const sharing = converted.reduce((sum, other) => sum.plus(other.asCommon), D(String(common)));
    const above = rung.threshold.minus(strike);
    const tie = rungs
      .filter((other) => !converted.includes(other))
      .reduce((sum, other) => sum.plus(other.owed.times(other.units)), notesOwed)
      .plus(sharing.times(rung.threshold))
      .plus(above.gt(0) ? above.times(optionUnits) : D('0'));
    const values = [
      tie.toFixed(),
      tie.plus('0.01').toFixed(),
      tie.minus('0.01').toFixed(),
      amount(0, 400_000_000),
      '0',
    ];
    const onDate = values.map((value) => waterfallOnDate({ ...record, value }));
    stacks.push(prepared);
    records.push(record);
    if (clean) {
      // The generator's own arithmetic and the rule's agree on where the tie is.
      const [at, over] = onDate;
      if (at?.converted.includes(rung.id) !== false || over?.converted.includes(rung.id) !== true) {
        throw new Error(`a class is not read at its threshold: ${rung.id} at ${tie.toFixed()}`);
      }
    }
    // Each class of the prepared stack and its claim's total, read from what is drawn above.
    const claimTotals = prepared.map(({ role, units, claim }) => ({
      rule: 'claim_total',
      role,
      units,
      claim,
    }));
    cases.push({
      id: id++,
      kind: 'waterfall',
      tolerance: '0',
      input: { allocations, claimTotals, onDate: { rule: 'waterfall', ...record, values } },
      result: {
        allocations: allocations.map((allocation) =>
          figuresAsTheyTravel(allocateWaterfall(allocation)),
        ),
        claimTotals: claimTotals.map((row) => figuresAsTheyTravel({ claimTotal: claimTotal(row) })),
        onDate: onDate.map((answer) => figuresAsTheyTravel(answer)),
      },
    });
  }

  // The payoff curve and the mark (docs/08 rules 15.8 and 15.9), last again, on the stacks and the
  // records of the waterfall above. Each stack's curve at a reach, and the company value implied
  // by the cent of our payout somewhere along it, by the cent of every level of our curve and a
  // cent above it, by an amount drawn and by nothing; now and then we hold only the claims that
  // never share, so our curve ends level and a cent above that level is above the payoff. Each
  // record's curve, and its mark set against a reported company value at a tolerance: now and then
  // no mark is locked, or a reported figure is not on record.
  for (let i = 0; i < perKind; i++) {
    const drawn = stacks[i];
    const record = records[i];
    if (drawn === undefined || record === undefined) {
      throw new Error('the payoff curve has no stack of the waterfall to read');
    }
    const stack =
      rnd() < 0.3
        ? drawn.map((cls) =>
            cls.role === 'claim' && cls.ratio === null ? cls : { ...cls, ours: '0' },
          )
        : drawn;
    const reach = pick(['0.5', '0.25', '1', '2.5']);
    /** A value to the cent somewhere from nothing to a point past the end of a curve. */
    const somewhere = (end: Decimal | undefined, upTo: number): string =>
      (end ?? D('0')).times(int(0, upTo)).div(1000).toFixed(2);
    const cent = (paid: Decimal): string => toCents(paid).toFixed(2);

    const curve = payoffCurve({ classes: stack, reach });
    const along = allocateWaterfall({
      value: somewhere(curve.points.at(-1)?.value, 1000),
      classes: stack,
    }).ourPayout;
    const levels = curve.points.flatMap((point, at) => {
      const next = curve.points[at + 1]?.ourPayout;
      return point.ourPayout !== null && next?.eq(point.ourPayout) === true
        ? [cent(point.ourPayout), cent(point.ourPayout.plus('0.01'))]
        : [];
    });
    const marks = [
      ...new Set([...(along === null ? [] : [cent(along)]), ...levels]),
      amount(0, 9_000_000),
      '0',
    ];

    const onDate = payoffCurveOnDate({ ...record, reach });
    const far = onDate.points.at(-1)?.value;
    const held = waterfallOnDate({ ...record, value: somewhere(far, 1000) }).ourPayout;
    const netDebt = rnd() < 0.1 ? null : D(amount(0, 80_000_000)).minus('20000000').toFixed(2);
    const marked = {
      mark: rnd() < 0.1 ? null : held === null || rnd() < 0.2 ? amount(0, 9_000_000) : cent(held),
      ev:
        rnd() < 0.1
          ? null
          : D(somewhere(far, 1500))
              .plus(netDebt ?? '0')
              .toFixed(2),
      netDebt,
      tolerancePct: pick(['0.01', '0.05', '0']),
      toleranceUsd: pick(['25000.00', '100.00', '0']),
    };
    cases.push({
      id: id++,
      kind: 'payoff_and_mark',
      tolerance: '0',
      input: {
        curve: { rule: 'prepared', classes: stack, reach },
        implied: marks.map((mark) => ({ rule: 'implied', classes: stack, mark })),
        curveOnDate: { rule: 'curve', ...record, reach },
        mark: { rule: 'mark', ...record, ...marked },
      },
      result: {
        curve: figuresAsTheyTravel(curve),
        implied: marks.map((mark) =>
          figuresAsTheyTravel(impliedCompanyValue({ classes: stack, mark })),
        ),
        curveOnDate: figuresAsTheyTravel(onDate),
        mark: figuresAsTheyTravel(markOnDate({ ...record, ...marked })),
      },
    });
  }

  // A position's value and its cash on one date (docs/08 section 2), and pools of positions, last
  // again: flows of every kind before, on and after the date a mark is counted from; marks in every
  // state, of zero, given before the first payment, two on one date; cash back that uses a mark up;
  // positions sold, unmarked and with nothing paid in; and dates before, on and after them all.
  const allKinds: readonly FlowKind[] = [
    'contribution',
    'distribution',
    'interest',
    'principal',
    'recallable',
    'fee',
    'expense',
  ];
  const paidOut: readonly FlowKind[] = ['contribution', 'fee', 'expense'];
  const aQuarterEnd = (): string =>
    containingQuarterEnd(`${int(2021, 2026)}-${pick(['02', '05', '08', '11'])}-15`);
  const flowOf = (date: string, kind: FlowKind, size: string): TypedCashFlow => ({
    date,
    kind,
    amount: paidOut.includes(kind) ? `-${size}` : size,
  });
  /** A mark given days before the first payment, or one that only looks like it. */
  const markedBeforePaid = (quarterEnd: string): Omit<PositionOnDateInput, 'asOf'> => {
    const size = amount(1_000_000, 30_000_000);
    const flows = [
      flowOf(addDays(quarterEnd, pick([int(1, 29), 30, 31])), 'contribution', size),
      ...(rnd() < 0.3
        ? [flowOf(addDays(quarterEnd, int(1, 80)), pick(allKinds), amount(1_000, 900_000))]
        : []),
      ...(rnd() < 0.3
        ? [flowOf(addDays(quarterEnd, -int(0, 40)), pick(allKinds), pick(['0.00', '0.00', '5000']))]
        : []),
    ];
    const fairValue = D(size)
      .times(pick(['1', '1', '1.03', '0.5', '2', '0.49', '2.01']))
      .toFixed(2);
    return {
      exitDate: null,
      flows: shuffled(flows),
      marks: [{ periodEnd: quarterEnd, state: 'Locked', fairValue }],
    };
  };
  const positionAround = (quarterEnd: string): Omit<PositionOnDateInput, 'asOf'> => {
    if (rnd() < 0.15) return markedBeforePaid(quarterEnd);
    // Mostly funded well before the quarter end; now and then around it, up to the thirty days
    // in which a mark can have been given for the first payment and past them, or not at all.
    const first = addDays(quarterEnd, pick([-1, -1, -1, 1]) * int(0, pick([5, 900, 1800])));
    const funded =
      first > addDays(quarterEnd, 60)
        ? addDays(quarterEnd, pick([int(1, 60), int(1, 25), 30, 31]))
        : first;
    const flows: TypedCashFlow[] = [];
    if (rnd() > 0.05) {
      flows.push(flowOf(funded, 'contribution', amount(1_000_000, 30_000_000)));
      // Money that came back before the first payment on record: a history that starts part way.
      if (rnd() < 0.15)
        flows.push(
          flowOf(
            addDays(pick([funded, quarterEnd]), -int(0, 40)),
            pick(['distribution', 'interest', 'principal', 'recallable']),
            amount(1_000, 900_000),
          ),
        );
      for (let n = int(0, 7); n > 0; n--) {
        const size = amount(1_000, pick([900_000, 9_000_000, 40_000_000]));
        // Half of them near the quarter end, where a day decides on which side of a mark they are.
        const date =
          rnd() < 0.5
            ? addDays(quarterEnd, pick([-2, -1, 0, 0, 1, 2, 15, 40]))
            : addDays(funded, int(0, daysBetween(funded, addDays(quarterEnd, 90))));
        flows.push(flowOf(date, pick(allKinds), size));
      }
    }
    // A line of zero is on record now and then: it moves nothing, on whatever day it stands.
    if (rnd() < 0.2) flows.push(flowOf(addDays(quarterEnd, int(-120, 40)), pick(allKinds), '0.00'));
    const marks = Array.from({ length: int(0, 4) }, (_, n): ValuedMark => ({
      periodEnd: n === 0 ? quarterEnd : addDays(quarterEnd, pick([0, -1, 1, -92, -184, 30])),
      state: rnd() < 0.8 ? 'Locked' : pick(states),
      fairValue: rnd() < 0.1 ? '0.00' : amount(100_000, 40_000_000),
    }));
    const exitDate = rnd() < 0.85 ? null : addDays(quarterEnd, int(-150, 60));
    return { exitDate, flows: shuffled(flows), marks: shuffled(marks) };
  };
  for (let i = 0; i < perKind; i++) {
    const quarterEnd = aQuarterEnd();
    const positions: Record<string, Omit<PositionOnDateInput, 'asOf'>> = {};
    const names = Array.from({ length: int(1, 4) }, (_, n) => `p${n + 1}`);
    for (const name of names) positions[name] = positionAround(quarterEnd);
    const on = (name: string, asOf: string): ReturnType<typeof positionOnDate> => {
      const position = positions[name];
      if (position === undefined) throw new Error('unreachable: every name has its position');
      return positionOnDate({ ...position, asOf });
    };
    const dates = [quarterEnd, addDays(quarterEnd, int(1, 90)), addDays(quarterEnd, -int(1, 200))];
    const asked = names.flatMap((position) => dates.map((asOf) => ({ position, asOf })));
    const pools = dates.map((asOf) => ({ positions: names, asOf }));
    cases.push({
      id: id++,
      kind: 'position_on_date',
      tolerance: '0',
      input: { positions, cases: asked, pools },
      result: {
        cases: asked.map(({ position, asOf }) => {
          const held = on(position, asOf);
          return {
            ...pooledFigures(pooledOnDate([held])),
            reported: reportedAsItTravels(held.reported),
          };
        }),
        pools: pools.map((pool) =>
          pooledFigures(pooledOnDate(pool.positions.map((name) => on(name, pool.asOf)))),
        ),
      },
    });
  }

  // Totals stated without the dates of their payments (docs/08 section 18), last again: positions
  // as above with statements beside them, at the quarter ends and off them, of either source. What
  // a statement gives is what the record holds, that and a few percent, that with the fees or with
  // a payment made days later counted in, or a figure of its own; and it may leave any of it out.
  for (let i = 0; i < perKind; i++) {
    const quarterEnd = aQuarterEnd();
    const statementsBeside = ({ flows }: Pick<PositionOnDateInput, 'flows'>): StatedTotals[] =>
      Array.from({ length: pick([0, 1, 1, 2, 3]) }, (): StatedTotals => {
        const asOf = addDays(quarterEnd, pick([0, 0, 0, -92, -92, -1, 20, 60]));
        const countedTo = rnd() < 0.3 ? addDays(asOf, int(1, 40)) : asOf;
        const recorded = (...kinds: FlowKind[]): Decimal =>
          flows
            .filter((f) => f.date <= countedTo && kinds.includes(f.kind))
            .reduce((sum, f) => sum.plus(D(f.amount).abs()), D('0'));
        /** A total near what the record holds, or one of its own; now and then not stated. */
        const near = (held: Decimal, silent: number): string | null => {
          if (rnd() < silent) return null;
          if (rnd() < 0.25) return rnd() < 0.3 ? '0.00' : amount(100_000, 60_000_000);
          return held
            .times(pick(['1', '1', '1', '1.01', '1.019', '1.0205', '1.03', '0.97', '1.4']))
            .toFixed(2);
        };
        const paid = rnd() < 0.3 ? recorded(...paidOut) : recorded('contribution');
        return {
          asOf,
          source: pick(STATEMENT_SOURCES),
          paidIn: near(paid, 0.2),
          cost: near(paid, 0.5),
          distributions: near(recorded('distribution', 'interest', 'principal', 'recallable'), 0.2),
          recallable: near(recorded('recallable'), 0.4),
          unfunded: near(D(amount(1_000_000, 30_000_000)), 0.4),
        };
      });
    /**
     * What one source states quarter after quarter, beside a record that holds some of it. Chance
     * alone hardly ever makes a statement that counted a payment of the weeks after it, or two of
     * them, or the first ones of all, or one too small for the record to be short without it; one
     * that counts fees as paid in; two of them around a mark; one that is silent on what was paid in
     * and gives what is left at cost of it; or a next one, of either source, that comes before the
     * next value and may know of more received, or of less.
     */
    const statedEachQuarter = (): Omit<PositionOnDateInput, 'asOf'> => {
      // Now and then every payment is on record, the one counted ahead from its own day on.
      const whole = rnd() < 0.4;
      // A schedule of holdings may never say what was paid in, only what is left of it at cost.
      const onlyAtCost = rnd() < 0.3;
      const isNew = rnd() < 0.2;
      const isLarge = rnd() < 0.4;
      const side = (kind: 'contribution' | 'distribution' | 'interest') => {
        const held = isLarge ? amount(50_000_000, 90_000_000) : amount(5_000_000, 20_000_000);
        const before = isNew ? '0' : held;
        const parts = isNew ? 2 : pick([1, 1, 2]);
        const after = Array.from({ length: parts }, () =>
          isLarge ? amount(100_000, 2_500_000) : amount(1_000_000, 4_000_000),
        );
        const on = (share: number, days: number, size: string): TypedCashFlow[] =>
          rnd() < share ? [flowOf(addDays(quarterEnd, days), kind, size)] : [];
        const flows = [
          ...on(isNew ? 0 : whole ? 1 : onlyAtCost ? 0.5 : 0.9, -int(95, 900), before),
          ...after.flatMap((size) => on(whole ? 1 : 0.8, int(1, 32), size)),
          ...on(whole ? 0 : 0.3, int(1, 80), amount(1_000, 900_000)),
        ];
        // Money that comes back from a new position is hardly ever counted ahead, and a large one
        // often counts what goes in ahead and not what comes back, or the other way round.
        const counted = isNew && kind !== 'contribution' ? 0.2 : isLarge ? 0.5 : 0.8;
        const total = (rnd() < counted ? after : [])
          .reduce((sum, size) => sum.plus(size), D(before))
          .plus(!whole && rnd() < 0.3 ? amount(1_000_000, 9_000_000) : '0');
        return { flows, before: D(before), total };
      };
      // What a loan that has paid interest has at cost is not set against what was paid in.
      const [calls, receipts] = [
        side('contribution'),
        side(rnd() < 0.3 ? 'interest' : 'distribution'),
      ];
      const fee = rnd() < 0.3 ? amount(200_000, 900_000) : null;
      const own = pick(STATEMENT_SOURCES);
      const said = (asOf: string, paid: Decimal, back: Decimal, source = own): StatedTotals => {
        const paidIn = paid.plus(fee ?? '0');
        const silent = onlyAtCost || rnd() < 0.3;
        // What came back was gain, or capital, or some of each.
        const left = paidIn.minus(back.times(pick(['0', '0.05', '0.1', '1'])));
        return {
          asOf,
          source,
          paidIn: silent ? null : paidIn.toFixed(2),
          cost: silent && rnd() < 0.8 ? (left.isNegative() ? '0.00' : left.toFixed(2)) : null,
          distributions: rnd() < 0.1 ? null : back.toFixed(2),
          recallable: rnd() < 0.5 ? null : amount(1_000, 900_000),
          unfunded: rnd() < 0.5 ? null : amount(1_000_000, 30_000_000),
        };
      };
      const [earlier, first] = [addDays(quarterEnd, -92), addDays(quarterEnd, -183)];
      const next = addDays(quarterEnd, pick([int(1, 9), int(5, 60)]));
      const { total, before } = receipts;
      const backByThen = pick([total, total, total.times('1.5'), before]);
      return {
        exitDate: rnd() < 0.9 ? null : addDays(quarterEnd, int(-150, 60)),
        flows: shuffled([
          ...calls.flows,
          ...receipts.flows,
          ...(fee === null ? [] : [flowOf(addDays(quarterEnd, -int(95, 900)), 'fee', fee)]),
        ]),
        marks: [
          {
            periodEnd: rnd() < 0.6 ? quarterEnd : earlier,
            state: 'Locked',
            fairValue: rnd() < 0.1 ? '0.00' : amount(5_000_000, 40_000_000),
          },
        ],
        statements: shuffled([
          said(quarterEnd, calls.total, receipts.total),
          ...(rnd() < 0.7 ? [said(earlier, calls.before, receipts.before)] : []),
          ...(rnd() < 0.4 ? [said(first, calls.before.times('0.9'), D('0'))] : []),
          ...(rnd() < 0.7 ? [said(next, calls.total, backByThen, pick(STATEMENT_SOURCES))] : []),
        ]),
      };
    };
    /**
     * Totals stated later than the value, and the last word on them by its day: of their own
     * source, of the other one, or of both on one day. The two count alike, a little apart or not
     * alike at all, and of what moved since some is on record and some is not. Now and then all
     * that was said by a value of a later day is on record, and only the next statement, which
     * comes after every day asked about, can tell of more.
     */
    const statedAfterTheValue = (): Omit<PositionOnDateInput, 'asOf'> => {
      const isHeld = rnd() < 0.4;
      const valued = addDays(quarterEnd, -92);
      const lastWord = addDays(valued, pick(isHeld ? [-20, -90] : [0, 0, -20, -90]));
      const own = pick(STATEMENT_SOURCES);
      const other = STATEMENT_SOURCES.find((source) => source !== own) ?? own;
      const side = (kind: 'contribution' | 'distribution') => {
        const flows = [int(-19, 0), int(1, 90)].flatMap((days) =>
          rnd() < 0.6 ? [flowOf(addDays(valued, days), kind, amount(100_000, 3_000_000))] : [],
        );
        const then = amount(2_000_000, 20_000_000);
        const now = flows
          .filter((f) => f.date > lastWord)
          .reduce((sum, f) => sum.plus(D(f.amount).abs()), D(then))
          .plus(rnd() < 0.4 ? amount(1_000_000, 5_000_000) : '0');
        if (isHeld) flows.push(flowOf(addDays(valued, -int(95, 900)), kind, then));
        return { flows, then: D(then), now };
      };
      const [calls, receipts] = [side('contribution'), side('distribution')];
      const said = (
        asOf: string,
        source: StatementSource,
        paid: Decimal,
        back: Decimal,
      ): StatedTotals => ({
        asOf,
        source,
        paidIn: paid.toFixed(2),
        cost: null,
        distributions: back.toFixed(2),
        recallable: null,
        unfunded: isHeld ? amount(1_000_000, 30_000_000) : null,
      });
      const word = (source: StatementSource): StatedTotals => {
        const apart = (total: Decimal): Decimal =>
          total.times(pick(['1', '1.004', '0.996', ...(isHeld ? [] : ['0.7', '1.4'])]));
        return said(lastWord, source, apart(calls.then), apart(receipts.then));
      };
      return {
        exitDate: null,
        flows: shuffled([...calls.flows, ...receipts.flows]),
        marks: [{ periodEnd: valued, state: 'Locked', fairValue: amount(10_000_000, 40_000_000) }],
        statements: shuffled([
          said(addDays(quarterEnd, isHeld ? 91 : 0), own, calls.now, receipts.now),
          ...pick([[own], [other], [own, other]]).map(word),
          ...(rnd() < 0.5 ? [said(addDays(valued, -184), own, calls.then.div(2), D('0'))] : []),
        ]),
      };
    };
    /**
     * A statement that nothing was paid in, and what comes around and after it: a value of its own
     * day or a later one, a first call or a first receipt, and another statement that knows of money
     * received and is silent on what was paid in, or one that says what was. Now and then there is
     * no more than a value of nothing and two later ones that each know of more received. Chance
     * alone hardly ever leaves a record empty up to such a statement.
     */
    const statedBeforeAnyCall = (): Omit<PositionOnDateInput, 'asOf'> => {
      const began = addDays(quarterEnd, pick([0, -92, -183]));
      const isOnlyTold = rnd() < 0.2;
      const since = (kind: FlowKind, share: number): TypedCashFlow[] =>
        !isOnlyTold && rnd() < share
          ? [flowOf(addDays(began, int(-20, 200)), kind, amount(1_000_000, 9_000_000))]
          : [];
      const said = (
        days: number,
        paidIn: string | null,
        distributions: string | null,
      ): StatedTotals => ({
        asOf: addDays(began, days),
        source: pick(STATEMENT_SOURCES),
        paidIn,
        cost: null,
        distributions,
        recallable: null,
        unfunded: rnd() < 0.5 ? null : amount(1_000_000, 30_000_000),
      });
      return {
        exitDate: rnd() < 0.9 ? null : addDays(quarterEnd, int(-150, 60)),
        flows: shuffled([
          ...since('contribution', 0.6),
          ...since('distribution', 0.3),
          ...since('fee', 0.2),
        ]),
        marks: [began, addDays(began, int(1, 91)), quarterEnd]
          .filter(() => isOnlyTold || rnd() < 0.5)
          .map((periodEnd) => ({
            periodEnd,
            state: 'Locked',
            fairValue: isOnlyTold || rnd() < 0.1 ? '0.00' : amount(1_000_000, 9_000_000),
          })),
        statements: shuffled([
          said(0, '0.00', pick(['0.00', '0.00', null])),
          ...(isOnlyTold || rnd() < 0.4
            ? [said(int(1, 150), null, amount(100_000, 3_000_000))]
            : []),
          ...(isOnlyTold ? [said(int(60, 250), '0.00', amount(4_000_000, 6_000_000))] : []),
          ...(!isOnlyTold && rnd() < 0.2
            ? [said(int(60, 250), amount(1_000_000, 9_000_000), '0.00')]
            : []),
        ]),
      };
    };
    const positions: Record<string, Omit<PositionOnDateInput, 'asOf'>> = {};
    const names = Array.from({ length: int(1, 4) }, (_, n) => `p${n + 1}`);
    for (const name of names) {
      const drawn = rnd();
      if (drawn < 0.72) {
        positions[name] = drawn < 0.42 ? statedEachQuarter() : statedAfterTheValue();
        continue;
      }
      if (drawn < 0.86) {
        positions[name] = statedBeforeAnyCall();
        continue;
      }
      const position = positionAround(quarterEnd);
      // Now and then nothing at all is on record beside what is stated.
      const bare = rnd() < 0.25 ? { ...position, flows: [] } : position;
      positions[name] = { ...bare, statements: statementsBeside(position) };
    }
    const dates = [
      quarterEnd,
      addDays(quarterEnd, pick([int(1, 30), int(1, 90)])),
      addDays(quarterEnd, -int(1, 100)),
    ];
    const asked = names.flatMap((position) => dates.map((asOf) => ({ position, asOf })));
    const pools = dates.map((asOf) => ({ positions: names, asOf }));
    const accounts = names.map((name) => {
      const position = positions[name] ?? { flows: [], marks: [], exitDate: null };
      const asOf = pick(dates);
      return {
        commitment: amount(5_000_000, 60_000_000),
        asOf,
        exitDate: position.exitDate,
        flows: position.flows.map((f): FundFlow => ({
          ...f,
          character: paidOut.includes(f.kind) || rnd() < 0.3 ? null : pick(DISTRIBUTION_CHARACTERS),
        })),
        marks: rnd() < 0.1 ? null : position.marks,
        statements: position.statements ?? [],
      };
    });
    const input = { positions, cases: asked, pools, accounts };
    cases.push({
      id: id++,
      kind: 'stated_totals',
      tolerance: '0',
      input,
      result: statedAnswers(input),
    });
  }

  // What is still owed after a sale (docs/08 section 2, "After a sale"), the totals a period opened
  // with (rule 18.5) and what moved between two days (rule 18.10), last again. Each position has a
  // history of its own: a value, a sale on or near a quarter end, and money that came before, on and
  // after that day, a tenth of the value, half of it or all. The record holds all of it, some or
  // none; statements of both sources give its totals, exactly or a few percent off, with what moved
  // in their period or without; and values are given on every side of the sale, zero among them.
  // Others have totals of both sources quarter after quarter, sold or still held. The days asked
  // for lie around the sale and the end of the time it has to be paid in.
  const cameBack: readonly FlowKind[] = ['distribution', 'interest', 'principal', 'recallable'];
  for (let i = 0; i < perKind; i++) {
    const quarterEnd = aQuarterEnd();
    const sale = addDays(quarterEnd, pick([0, -1, 1, -2, int(-80, 10), int(-200, 40)]));
    const soldAround = (): Omit<PositionOnDateInput, 'asOf'> => {
      const worth = D(amount(1_000_000, 40_000_000));
      const shareOf = (shares: readonly string[]): string => worth.times(pick(shares)).toFixed(2);
      const first = addDays(sale, -int(150, 1500));
      const history: PositionOnDateInput['flows'][number][] = [];
      if (rnd() < 0.9)
        history.push({
          date: first,
          kind: 'contribution',
          amount: `-${amount(1_000_000, 40_000_000)}`,
        });
      // A price that came late, with a total on each side of it, the first one near the 90th day.
      const isLate = rnd() < 0.15;
      if (isLate)
        history.push({
          date: addDays(sale, int(120, 240)),
          kind: 'distribution',
          amount: worth.toFixed(2),
        });
      for (let n = isLate ? 0 : int(0, 3); n > 0; n--)
        history.push({
          date: addDays(sale, pick([0, 0, 1, -1, 12, int(1, 90), int(91, 140), -int(1, 120)])),
          kind: pick(cameBack),
          amount: shareOf(['0.03', '0.0999', '0.1', '0.1', '0.25', '0.49', '0.5', '0.5', '1']),
        });
      for (let n = pick([0, 0, 1, 2]); n > 0; n--)
        history.push({
          date: addDays(sale, int(-140, 60)),
          kind: pick(paidOut),
          amount: `-${amount(1_000, 2_000_000)}`,
        });
      const kept = pick(isLate ? [0, 0.5, 1] : [0, 0.5, 0.8, 1, 1, 1]);
      const marks: ValuedMark[] = [];
      if (rnd() < 0.85)
        marks.push({
          periodEnd: addDays(sale, -int(1, 120)),
          state: rnd() < 0.95 ? 'Locked' : pick(states),
          fairValue: rnd() < 0.06 ? '0.00' : worth.toFixed(2),
        });
      if (rnd() < 0.45)
        marks.push({
          periodEnd: addDays(sale, pick([0, 0, int(1, 40), int(1, 200)])),
          state: rnd() < 0.95 ? 'Locked' : pick(states),
          fairValue: rnd() < 0.25 ? '0.00' : shareOf(['0.05', '0.1', '0.25', '0.5', '1']),
        });
      const statedOn = Array.from({ length: isLate ? 0 : pick([0, 0, 1, 1, 2, 3]) }, () =>
        addDays(quarterEnd, pick([0, 0, -92, -92, -184, 92, 92, int(-200, 200)])),
      );
      if (isLate) statedOn.push(addDays(sale, int(86, 119)), addDays(sale, int(240, 320)));
      const statements = statedOn.map((asOf): StatedTotals => {
        const source = pick(STATEMENT_SOURCES);
        const periodStart = rnd() < 0.3 ? null : addDays(asOf, -pick([89, 91, 91, 364, 5, -1]));
        // A figure of the history as this source gives it, a little off or not at all.
        const says = (kinds: readonly FlowKind[], since: string, silent: number): string | null => {
          if (rnd() < silent) return null;
          return history
            .filter((f) => f.date >= since && f.date <= asOf && kinds.includes(f.kind))
            .reduce((sum, f) => sum.plus(D(f.amount).abs()), D('0'))
            .times(pick(['1', '1', '1', '1', '1.01', '0.97']))
            .toFixed(2);
        };
        const paid = source === 'capital_account' ? paidOut : ['contribution' as const];
        return {
          asOf,
          source,
          paidIn: says(paid, first, 0.1),
          cost: says(paid, first, 0.7),
          distributions: says(cameBack, first, 0.15),
          recallable: says(['recallable'], first, 0.5),
          unfunded: null,
          periodStart,
          contributionsInPeriod: periodStart === null ? null : says(paid, periodStart, 0.15),
          distributionsInPeriod: periodStart === null ? null : says(cameBack, periodStart, 0.15),
        };
      });
      return {
        exitDate: rnd() < 0.85 ? sale : null,
        flows: shuffled(history.filter(() => rnd() < kept)),
        marks: shuffled(marks),
        statements,
      };
    };
    /**
     * Two sources that each state the totals of a quarter end, near it or not at all. Each counts
     * a payment of the weeks after it ahead or does not, and is silent now and then on what came
     * back. Chance alone hardly ever has two that differ on one day, or one that is silent after
     * another that has the money of the sale; nor large sums that come in those weeks, which the
     * manager's totals had counted and a schedule leaves out (`isNet`).
     */
    const statedByTwo = (): Omit<PositionOnDateInput, 'asOf'> => {
      const ends = [-184, -92, 0, 92, 184].map((days) => addDays(quarterEnd, days));
      const isNet = rnd() < 0.35;
      const history = [
        flowOf(addDays(quarterEnd, -int(300, 900)), 'contribution', amount(5_000_000, 20_000_000)),
        ...ends.flatMap((day) =>
          rnd() < 0.6
            ? [
                flowOf(
                  addDays(day, isNet ? int(1, 20) : int(-60, 28)),
                  pick(['contribution', 'distribution', 'distribution'] as const),
                  isNet ? amount(5_000_000, 30_000_000) : amount(500_000, 9_000_000),
                ),
              ]
            : [],
        ),
      ];
      const isSold = rnd() < 0.7;
      if (isSold) {
        const days = pick([int(0, 90), int(0, 90), int(91, 200)]);
        history.push(flowOf(addDays(sale, days), 'distribution', amount(5_000_000, 40_000_000)));
      }
      const saidBy = (source: StatementSource): StatedTotals[] =>
        ends.flatMap((day) => {
          if (rnd() < 0.3) return [];
          const asOf = addDays(day, pick([0, 0, 0, 0, int(-12, 6)]));
          const isSilent = isNet && source === 'schedule';
          const countedTo = addDays(asOf, rnd() < (isNet ? 0.9 : 0.3) ? int(20, 30) : 0);
          const total = (kind: FlowKind, silent: number): string | null =>
            rnd() < silent
              ? null
              : history
                  .filter((f) => f.kind === kind && f.date <= countedTo)
                  .reduce((sum, f) => sum.plus(D(f.amount).abs()), D('0'))
                  .toFixed(2);
          const [paidIn, distributions] = [
            total('contribution', 0.05),
            total('distribution', isSilent ? 0.9 : 0.25),
          ];
          return [
            { asOf, source, paidIn, cost: null, distributions, recallable: null, unfunded: null },
          ];
        });
      const kept = pick([0.4, 0.7, 1]);
      return {
        exitDate: isSold ? sale : null,
        flows: shuffled(history.filter(() => rnd() < kept)),
        marks: ends
          .filter((day) => rnd() < 0.7 && (!isSold || day < sale || rnd() < 0.2))
          .map((periodEnd) => ({
            periodEnd,
            state: 'Locked' as const,
            fairValue: amount(5_000_000, 40_000_000),
          })),
        statements: shuffled(STATEMENT_SOURCES.flatMap(saidBy)),
      };
    };
    /**
     * A sale with no contribution on record by its day, as a list of investments that gives their
     * two dates alone has it: now and then with money since, a value, or a source that says that
     * nothing was paid in, says something else, or is silent on it.
     */
    const soldWithNothingPaidIn = (): Omit<PositionOnDateInput, 'asOf'> => {
      const since = pick(['contribution', 'distribution', 'distribution'] as const);
      const sums = (): string | null => pick([null, '0.00', '0.00', amount(1_000_000, 9_000_000)]);
      return {
        exitDate: sale,
        flows: rnd() < 0.7 ? [] : [flowOf(addDays(sale, int(1, 120)), since, amount(1_000, 9e6))],
        marks:
          rnd() < 0.7
            ? []
            : [
                {
                  periodEnd: addDays(sale, pick([0, int(-90, -1), int(1, 120)])),
                  state: 'Locked',
                  fairValue: rnd() < 0.7 ? '0.00' : amount(1_000_000, 9_000_000),
                },
              ],
        statements: STATEMENT_SOURCES.filter(() => rnd() < 0.3).map((source) => ({
          asOf: addDays(sale, pick([-1, 0, 1, int(-120, 120)])),
          source,
          paidIn: sums(),
          cost: pick([null, null, '0.00']),
          distributions: sums(),
          recallable: null,
          unfunded: null,
        })),
      };
    };
    const positions: Record<string, Omit<PositionOnDateInput, 'asOf'>> = {};
    const names = Array.from({ length: int(1, 3) }, (_, n) => `p${n + 1}`);
    for (const name of names) {
      const kind = rnd();
      if (kind < 0.12) positions[name] = soldWithNothingPaidIn();
      else positions[name] = kind < 0.45 ? statedByTwo() : soldAround();
    }
    const called = (name: string): Omit<PositionOnDateInput, 'asOf'> => {
      const position = positions[name];
      if (position === undefined) throw new Error('unreachable: every name has its position');
      return position;
    };
    const days = [-1, 0, int(1, 89), 90, 91, int(92, 300)].map((n) => addDays(sale, n));
    const asked = names.flatMap((position) =>
      [quarterEnd, ...days].map((asOf) => ({ position, asOf })),
    );
    const pools = [quarterEnd, pick(days)].map((asOf) => ({ positions: names, asOf }));
    const accounts = names.map((name) => {
      const { flows, ...rest } = called(name);
      return {
        ...rest,
        commitment: amount(5_000_000, 60_000_000),
        asOf: pick(days),
        flows: flows.map((f): FundFlow => ({
          ...f,
          character: paidOut.includes(f.kind) || rnd() < 0.3 ? null : pick(DISTRIBUTION_CHARACTERS),
        })),
        statements: rest.statements ?? [],
      };
    });
    const moves = names.flatMap((position) => {
      const from = pick([quarterEnd, sale, addDays(quarterEnd, int(-200, 60))]);
      return [
        { position, from: addDays(quarterEnd, -92), to: quarterEnd },
        { position, from: quarterEnd, to: addDays(quarterEnd, 92) },
        { position, from: addDays(quarterEnd, 92), to: addDays(quarterEnd, 184) },
        { position, from, to: addDays(from, int(1, 200)) },
        { position, from: null, to: pick([quarterEnd, ...days]) },
      ];
    });
    const input = { positions, cases: asked, pools, accounts, moves };
    cases.push({
      id: id++,
      kind: 'after_a_sale',
      tolerance: '0',
      input,
      result: afterASaleAnswers(input),
    });
  }

  // A sale recorded by a person (docs/08 section 27, rules 27.1 and 27.2), last again: a price near
  // the last value, far below it or none; paid on the day, before it, after it or not yet, with some
  // held back or not; money on record around the day; a value for the day itself or a later one; and
  // totals stated beside it. What is left at cost starts from a cost on one of them, before the day
  // asked about or after it, or from the payments, with a loan repaid in part and money given back.
  for (let i = 0; i < perKind; i++) {
    const soldOn = pick([aQuarterEnd(), addDays(aQuarterEnd(), -int(1, 80))]);
    const worth = D(amount(1_000_000, 40_000_000));
    const of = (shares: readonly string[]): string => worth.times(pick(shares)).toFixed(2);
    const bought = addDays(soldOn, -int(200, 1500));
    const paid = rnd() < 0.93 ? amount(1_000_000, 40_000_000) : null;
    const around = (): string => addDays(soldOn, pick([0, 0, 1, -1, int(1, 120), -int(1, 200)]));
    const flows: TypedCashFlow[] = shuffled([
      ...(paid === null ? [] : [flowOf(bought, 'contribution', paid)]),
      ...Array.from({ length: int(0, 3) }, () =>
        flowOf(around(), pick([...cameBack, 'contribution', 'fee'] as const), of(['0.02', '0.3'])),
      ),
    ]);
    const marks: ValuedMark[] = shuffled([
      ...(rnd() < 0.85
        ? [{ periodEnd: addDays(soldOn, -int(1, 120)), state: 'Locked', fairValue: of(['1']) }]
        : []),
      ...(rnd() < 0.4
        ? [
            {
              periodEnd: addDays(soldOn, pick([0, 0, int(1, 200)])),
              state: rnd() < 0.85 ? 'Locked' : pick(states),
              fairValue: of(['0', '0.1', '0.5', '1']),
            },
          ]
        : []),
    ]);
    const statements = Array.from({ length: pick([0, 0, 1, 1, 2]) }, (): StatedTotals => {
      const says = (silent: number, ...sums: string[]): string | null =>
        rnd() < silent ? null : pick(sums);
      return {
        asOf: addDays(soldOn, pick([0, -int(1, 200), -int(1, 200), int(1, 200)])),
        source: pick(STATEMENT_SOURCES),
        paidIn: says(0.4, paid ?? '0.00', of(['1.2'])),
        cost: says(
          0.4,
          paid ?? '0.00',
          D(paid ?? '0')
            .times('0.6')
            .toFixed(2),
        ),
        distributions: says(0.4, '0.00', of(['0.1', '0.5'])),
        recallable: null,
        unfunded: null,
      };
    });
    const sale: SaleOfAll = {
      flows,
      marks,
      statements,
      soldOn,
      received:
        rnd() < 0.2
          ? null
          : { date: around(), amount: of(['0', '0.05', '0.1', '0.4', '0.9', '1', '1.03', '1.6']) },
      toCome: rnd() < 0.5 ? '0.00' : of(['0.01', '0.1', '1']),
    };
    const held: PositionOnDateInput = {
      flows,
      marks,
      statements,
      asOf: addDays(soldOn, pick([-1, 0, int(1, 200), -int(1, 100)])),
      exitDate: rnd() < 0.8 ? null : soldOn,
    };
    const parts = Array.from({ length: int(0, 4) }, (): PartSold => {
      const costHeld = rnd() < 0.1 ? '0.00' : amount(100, 60_000_000);
      const share = D(String(int(1, 99_999_999))).div(1e8);
      const cost = D(costHeld)
        .times(rnd() < 0.8 ? share : 1)
        .toFixed(2);
      return {
        costHeld: rnd() < 0.15 ? null : costHeld,
        shareSold: share.toFixed(8),
        costSold: cost,
        received: rnd() < 0.15 ? null : of(['0', '0.2', '0.6', '1.4']),
        toCome: rnd() < 0.6 ? '0.00' : of(['0.05', '0.3']),
      };
    });
    cases.push({
      id: id++,
      kind: 'sale',
      tolerance: '0',
      input: { sale, held, parts },
      result: {
        sale: saleOfAll(sale),
        held: costHeldOn(held),
        parts: parts.map((part) => partSold(part)),
        together: partsSoldTogether(parts),
      },
    });
  }

  // Our part of what a fund holds (docs/08 rule 27.3): a fund some of our pools are in, or none,
  // with its size on record or not, and companies in its last report, in an older one or in none.
  for (let i = 0; i < perKind; i++) {
    const commitments = Array.from({ length: pick([0, 1, 1, 1, 2, 3]) }, () => ({
      amount: rnd() < 0.05 ? '0.00' : amount(1, 60_000_000),
      currency: rnd() < 0.05 ? 'EUR' : 'USD',
    }));
    const ours = commitments.reduce((sum, commitment) => sum.plus(commitment.amount), D('0'));
    const size = pick([null, '0.00', amount(1, 60_000_000), ...Array<string>(12).fill('more')]);
    const fundStatedOn = rnd() < 0.1 ? null : pick(['2025-09-30', '2025-12-31']);
    const fund = {
      commitments,
      finalSize: size === 'more' ? ours.plus(amount(0, 4_000_000_000)).toFixed(2) : size,
      currency: 'USD',
      fundStatedOn,
    };
    const companies = Array.from({ length: int(1, 5) }, (): HeldThroughFund => {
      const figure = (): string | null =>
        rnd() < 0.15 ? null : pick(['0.00', `-${amount(1, 9_000_000)}`, amount(1, 900_000_000)]);
      return {
        ...fund,
        stated:
          fundStatedOn === null || rnd() < 0.15
            ? null
            : {
                asOf: pick(['2025-06-30', fundStatedOn, fundStatedOn, fundStatedOn]),
                value: figure(),
                cost: rnd() < 0.15 ? null : amount(0, 900_000_000),
              },
      };
    });
    cases.push({
      id: id++,
      kind: 'through_fund',
      tolerance: '0',
      input: { companies },
      result: { companies: companies.map((company) => partThroughFund(company)) },
    });
  }

  // What a vehicle has left to invest (docs/08 rule 27.4): investments paid once, in parts, back and
  // called again, on one day or over years, or with payments nobody knows, beside what was committed
  // to them, what a schedule says is open and a call that is; commitments to funds with their
  // payments, with totals alone or with nothing known; clients with shares that are those of all, a
  // little off or not; and deals and a reserve, or none.
  for (let i = 0; i < perKind; i++) {
    const asOf = pick(['2025-12-31', '2026-06-30']);
    const paidAndBack = (most: number): TypedCashFlow[] => {
      const few = Array.from({ length: int(1, 4) }, () => addDays(asOf, -int(0, 900)));
      const kinds = ['contribution', 'contribution', 'recallable', 'distribution', 'fee'] as const;
      return Array.from({ length: int(0, 6) }, () =>
        flowOf(pick(few), pick([...kinds, 'interest', 'principal']), amount(0, most)),
      );
    };
    const known = (most: number, silent: number): PaymentsKnown | null => {
      if (rnd() < silent) return null;
      if (rnd() < 0.7) return { by: 'payments', flows: paidAndBack(most) };
      const paidIn = amount(0, most * 2);
      const recallable = pick([null, null, '0.00', D(paidIn).times('0.2').toFixed(2)]);
      const backSince = rnd() < 0.6 ? '0.00' : D(paidIn).times('0.1').toFixed(2);
      return { by: 'totals', paidIn, recallable, backSince };
    };
    const vehicles = Array.from({ length: 3 }, (): VehicleCase => {
      const investments = Array.from({ length: int(0, 4) }, (): InvestmentHeld => ({
        paid: known(15_000_000, 0.1),
        committed: rnd() < 0.3 ? null : amount(0, 40_000_000),
        open:
          rnd() < 0.7 ? null : pick(['0.00', `-${amount(0, 2_000_000)}`, amount(0, 20_000_000)]),
        atCost: rnd() < 0.3 ? null : amount(0, 40_000_000),
        called: rnd() < 0.8 ? '0.00' : amount(0, 9_000_000),
        isSold: rnd() < 0.2,
      }));
      const commitments = Array.from({ length: int(0, 3) }, (): CommitmentHeld => {
        const paid = known(15_000_000, 0.2);
        const open = pick([null, '0.00', `-${amount(0, 5_000_000)}`, amount(0, 30_000_000)]);
        return {
          amount: amount(0, 60_000_000),
          paid,
          unfunded: paid === null ? null : open,
          isSold: rnd() < 0.1,
        };
      });
      const clients = Array.from({ length: pick([0, 1, 1, 2, 2, 3]) }, (_, n, of = n + 1) => ({
        amount: amount(0, 150_000_000),
        date: addDays(asOf, pick([0, -1, 1, -int(1, 900), -int(1, 900), int(1, 200)])),
        share:
          rnd() < 0.15 ? null : pick(['0.5', '0.333', '0.995', '1', D('1').div(of).toFixed(8)]),
      }));
      return {
        asOf,
        clients,
        investments,
        commitments,
        deals: Array.from({ length: pick([0, 0, 1, 2]) }, () => amount(0, 30_000_000)),
        reserve: rnd() < 0.4 ? null : amount(0, 20_000_000),
      };
    });
    const [first] = vehicles;
    cases.push({
      id: id++,
      kind: 'capital',
      tolerance: '0',
      input: { vehicles },
      result: {
        vehicles: vehicles.map(capitalAnswer),
        investments: first?.investments.map(investmentTakes) ?? [],
        commitments: first?.commitments.map(commitmentTakes) ?? [],
      },
    });
  }

  // Limits (docs/08 rule 27.5): lines of one amount and of several, some at the limit to the cent, a
  // cent beside it or where near begins, with parts that are not on record and amounts nobody has
  // placed; over nothing committed too. And what an investment and a commitment count against one.
  for (let i = 0; i < perKind; i++) {
    const limits = Array.from({ length: 3 }, (): LimitInput => {
      const oneIn = D(String(int(1, 99_999_999))).div('100000000');
      const limit = pick(['0.05', '0.1', '0.15', '0.33333333', '1', oneIn.toString()]);
      const nearAt = pick(['0.9', '0.9', '0.75', '1']);
      const base = pick([null, '0.00', ...Array.from({ length: 6 }, () => amount(1, 200_000_000))]);
      const allowed = D(base ?? '100').times(limit);
      const edge = (): string =>
        allowed
          .times(pick(['1', '1', nearAt, '0.5']))
          .plus(pick(['0', '0.01', '-0.01']))
          .abs()
          .toString();
      const some = (few: number, silent: number): (string | null)[] =>
        Array.from({ length: int(0, few) }, () =>
          rnd() < silent ? null : pick([edge(), amount(0, 20_000_000), '0.00']),
        );
      return {
        limit,
        nearAt,
        base,
        lines: Array.from({ length: int(0, 5) }, (_, n) => ({
          key: `${pick(['cedar', 'fern', 'harbor'])}-${n}`,
          amounts: some(3, 0.08),
        })),
        unplaced: rnd() < 0.6 ? [] : some(2, 0.15),
      };
    });
    const paidOn = '2025-03-31';
    const known = (most: number): PaymentsKnown | null =>
      pick([
        null,
        { by: 'payments', flows: [flowOf(paidOn, 'contribution', amount(0, most))] },
        {
          by: 'payments',
          flows: [
            flowOf(paidOn, 'contribution', amount(0, most)),
            flowOf(paidOn, 'fee', amount(0, 200_000)),
            flowOf('2025-06-30', pick(['recallable', 'distribution']), amount(0, most)),
          ],
        },
        { by: 'totals', paidIn: amount(0, most), recallable: null, backSince: '0.00' },
      ]);
    const investments = Array.from({ length: 4 }, (): InvestmentHeld => ({
      paid: known(15_000_000),
      committed: rnd() < 0.4 ? null : amount(0, 30_000_000),
      open: rnd() < 0.6 ? null : pick(['0.00', amount(0, 9_000_000)]),
      atCost: rnd() < 0.2 ? null : amount(0, 20_000_000),
      called: rnd() < 0.7 ? '0.00' : amount(0, 5_000_000),
      isSold: rnd() < 0.15,
    }));
    const commitments = Array.from({ length: 3 }, (): CommitmentHeld => ({
      amount: amount(0, 30_000_000),
      paid: known(40_000_000),
      unfunded: rnd() < 0.5 ? null : amount(0, 20_000_000),
      isSold: rnd() < 0.15,
    }));
    cases.push({
      id: id++,
      kind: 'limits',
      tolerance: '0',
      input: { limits, investments, commitments },
      result: {
        limits: limits.map(againstLimit),
        investments: investments.map(investmentCounts),
        commitments: commitments.map(commitmentCounts),
      },
    });
  }
  return cases;
}

const [, , outPath, seedArg, perKindArg] = process.argv;
if (!outPath) {
  process.stderr.write('usage: generate.js <out.json> [seed] [casesPerKind]\n');
  process.exit(2);
}
const seed = Number(seedArg ?? '42');
const perKind = Number(perKindArg ?? '40');
const cases = run(seed, perKind);
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify({ calcVersion: CALC_VERSION, seed, cases }, null, 1));
process.stdout.write(`cross-check: wrote ${cases.length} cases to ${outPath} (seed ${seed})\n`);
