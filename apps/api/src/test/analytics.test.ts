import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, D } from '@pb/calc';
import type { StatedTotals } from '@pb/calc';
import { analyticsSummary, investmentPage, watchlist as watchlistSchema } from '@pb/contracts';
import type { AnalyticsSummary, ExposureBucket, Watchlist } from '@pb/contracts';
import { evaluateFlags, vehicleByDealType } from '../analytics/analytics.service.js';
import type { CreditInputs, Thresholds, WatchInputs } from '../analytics/analytics.service.js';
import { FUND_COMMITMENT_DEAL_TYPE } from '../portfolio/commitment-position.js';
import type { FlowRow, OperatingRow, ValuationRow } from '../portfolio/metrics.js';
import { asGiven } from '../portfolio/money.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';
import { expectedNavSeries } from './nav-oracle.js';

/** One year of cash, every figure of it known: only an exchange rate that is missing leaves one open. */
const readYear = (
  year: AnalyticsSummary['flowsByYear'][number],
): Record<'period' | 'contributions' | 'distributions' | 'net' | 'cumulativeNet', string> => {
  const { period, contributions, distributions, net, cumulativeNet, ratesMissing } = year;
  expect(ratesMissing, period).toBeUndefined();
  if (contributions === null || distributions === null || net === null || cumulativeNet === null)
    throw new Error(`${period} has an open figure`);
  return { period, contributions, distributions, net, cumulativeNet };
};

describe('analytics summary (M12, M13) and monitoring watchlist (M9)', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness();
  });
  afterAll(async () => {
    await h.close();
  });

  const walled = (): Set<string> => new Set(h.dataset.scenarios.walled_deal ?? []);
  const activeVisibleToViewer = (): number =>
    h.dataset.investments.filter((i) => i.isActive && !walled().has(i.id)).length;
  const summaryFor = async (who: string, requestId = 'req-analytics'): Promise<AnalyticsSummary> =>
    analyticsSummary.parse(
      (
        await h
          .http()
          .get(`/api/v1/analytics/summary?asOf=${h.dataset.asOf}`)
          .set('authorization', h.as(who))
          .set('x-request-id', requestId)
          .expect(200)
      ).body,
    );
  const watchlistFor = async (
    who: string,
    requestId = 'req-watchlist',
    asOf = h.dataset.asOf,
  ): Promise<Watchlist> =>
    watchlistSchema.parse(
      (
        await h
          .http()
          .get(`/api/v1/monitoring/watchlist?asOf=${asOf}`)
          .set('authorization', h.as(who))
          .set('x-request-id', requestId)
          .expect(200)
      ).body,
    );

  it('requires authentication on both routes', async () => {
    await h.http().get('/api/v1/analytics/summary').expect(401);
    await h.http().get('/api/v1/monitoring/watchlist').expect(401);
  });

  it('defaults the as-of date to the clock and rejects unknown query keys', async () => {
    const res = await h
      .http()
      .get('/api/v1/analytics/summary')
      .set('authorization', h.as('viewer'))
      .expect(200);
    expect(analyticsSummary.parse(res.body).asOf).toBe(h.dataset.asOf);
    await h
      .http()
      .get('/api/v1/analytics/summary?junk=1')
      .set('authorization', h.as('viewer'))
      .expect(400);
  });

  describe('summary', () => {
    it('pools metrics over the positions the caller can see (SEC-5.3)', async () => {
      const viewer = await summaryFor('viewer.one');
      const member = await summaryFor('deal.three');
      expect(viewer.active.count).toBe(activeVisibleToViewer());
      expect(member.active.count).toBe(h.dataset.investments.filter((i) => i.isActive).length);
      expect(member.active.count).toBe(viewer.active.count + 1);
      expect(viewer.activeInvestments).toBe(viewer.active.count);
      expect(viewer.realizedInvestments).toBe(viewer.realized.count);
      expect(viewer.totals.count).toBe(viewer.active.count + viewer.realized.count);
      expect(viewer.totals.invested).not.toBeNull();
      expect(D(viewer.totals.invested ?? '0').gt(0)).toBe(true);
      expect(viewer.active.nav).not.toBeNull();
      // Nothing is still owed on a sale of the made-up book, so the realized set is fully distributed.
      expect(viewer.realized.nav).toBe('0');
      expect(viewer.realized.rvpi).toBe('0');
      expect(viewer.realized.dpi).toBe(viewer.realized.tvpi);
      expect(viewer.calcVersion).toBe('0.1.0');
      // The wall member sees more NAV than the viewer, never less.
      expect(D(member.active.nav ?? '0').gt(viewer.active.nav ?? '0')).toBe(true);
      expect(viewer.topPositions.some((p) => walled().has(p.id))).toBe(false);
    });

    it('buckets exposures with taxonomy labels and NAV shares that sum to one', async () => {
      const s = await summaryFor('viewer.one');
      const activeNav = D(s.active.nav ?? '0');
      const dimensions = [
        'sector',
        'geography',
        'dealType',
        'vehicle',
        'sponsor',
        'vintage',
      ] as const;
      expect(Object.keys(s.exposures).sort()).toEqual([...dimensions, 'vehicleByDealType'].sort());
      for (const name of dimensions) {
        const buckets = s.exposures[name];
        expect(buckets.length, name).toBeGreaterThan(0);
        expect(
          buckets.reduce((n, b) => n + b.count, 0),
          name,
        ).toBe(s.activeInvestments);
        const share = buckets.reduce(
          (acc, b) => (b.navShare === null ? acc : acc.plus(b.navShare)),
          D('0'),
        );
        expect(share.minus(1).abs().lte('0.000001'), name).toBe(true);
        const navSum = buckets.reduce((acc, b) => (b.nav === null ? acc : acc.plus(b.nav)), D('0'));
        expect(navSum.eq(activeNav), name).toBe(true);
        for (let i = 1; i < buckets.length; i += 1) {
          const prev = buckets[i - 1]!;
          const cur = buckets[i]!;
          if (prev.nav !== null && cur.nav !== null)
            expect(D(prev.nav).gte(cur.nav), `${name} sorted by nav`).toBe(true);
          if (prev.nav === null) expect(cur.nav, `${name} nulls last`).toBeNull();
        }
      }
      for (const b of s.exposures.sector) {
        expect(b.key).toMatch(/^sector\./);
        expect(b.label).not.toMatch(/^sector\./);
      }
      for (const b of s.exposures.geography) expect(b.key).toMatch(/^geography\./);
      for (const b of s.exposures.dealType) {
        expect(b.key).toMatch(/^deal_type\./);
        expect(b.label).not.toMatch(/^deal_type\./);
      }
      for (const b of s.exposures.vintage) {
        expect(b.key).toMatch(/^\d{4}$/);
        expect(b.label).toBe(b.key);
      }
      expect(s.exposures.vehicle.every((b) => b.label.length > 0)).toBe(true);
      expect(s.exposures.sponsor.every((b) => b.label.length > 0)).toBe(true);
    });

    it('splits each vehicle NAV by deal type with Decimal sums that reconcile to the vehicle buckets', async () => {
      for (const who of ['viewer.one', 'deal.three']) {
        const s = await summaryFor(who);
        const rows = s.exposures.vehicleByDealType;
        const dealTypeOrder = s.exposures.dealType.map((b) => b.key);
        // One row per vehicle with a Locked NAV, keyed and labelled like its vehicle bucket.
        const withNav = s.exposures.vehicle.filter((b) => b.nav !== null);
        expect(rows.map((r) => r.key).sort(), who).toEqual(withNav.map((b) => b.key).sort());
        for (const r of rows) {
          const bucket = s.exposures.vehicle.find((b) => b.key === r.key)!;
          expect(r.label).toBe(bucket.label);
          expect(r.segments.length).toBeGreaterThan(0);
          // Segment NAVs sum exactly to the vehicle's NAV in exposures.vehicle.
          const navSum = r.segments.reduce((acc, seg) => acc.plus(seg.nav!), D('0'));
          expect(navSum.eq(bucket.nav!), `${who} ${r.label}`).toBe(true);
          // Segments are deal type buckets, in the order of exposures.dealType.
          const order = r.segments.map((seg) => dealTypeOrder.indexOf(seg.key));
          expect(order.every((i) => i >= 0)).toBe(true);
          expect(order).toEqual([...order].sort((a, b) => a - b));
          for (const seg of r.segments) {
            expect(seg.key).toMatch(/^deal_type\./);
            expect(seg.label).toBe(s.exposures.dealType.find((b) => b.key === seg.key)!.label);
            expect(seg.count).toBeGreaterThan(0);
            const share = D(seg.navShare!).minus(D(seg.nav!).div(s.active.nav!));
            expect(share.abs().lte('1e-9')).toBe(true);
          }
        }
        // Vehicles by total NAV, largest first.
        const totals = rows.map((r) => r.segments.reduce((acc, seg) => acc.plus(seg.nav!), D('0')));
        for (let i = 1; i < totals.length; i += 1)
          expect(totals[i - 1]!.gte(totals[i]!)).toBe(true);

        // Every active position with a Locked mark counts once, in its vehicle and deal type.
        const page = investmentPage.parse(
          (
            await h
              .http()
              .get(`/api/v1/investments?active=true&limit=200&asOf=${h.dataset.asOf}`)
              .set('authorization', h.as(who))
              .expect(200)
          ).body,
        );
        expect(page.nextCursor).toBeNull();
        expect(page.items.length).toBe(s.activeInvestments);
        const marked = page.items.filter((i) => i.nav !== null);
        const cells = new Map<string, { count: number; nav: ReturnType<typeof D> }>();
        for (const i of marked) {
          const key = `${i.vehicleName}|${i.dealType}`;
          const cell = cells.get(key) ?? { count: 0, nav: D('0') };
          cells.set(key, { count: cell.count + 1, nav: cell.nav.plus(i.nav!) });
        }
        const segments = rows.flatMap((r) => r.segments.map((seg) => ({ r, seg })));
        expect(segments.length).toBe(cells.size);
        for (const { r, seg } of segments) {
          const cell = cells.get(`${r.label}|${seg.key}`)!;
          expect(seg.count).toBe(cell.count);
          expect(D(seg.nav!).eq(cell.nav)).toBe(true);
        }
      }
    });

    it('builds the NAV series, flows by year and top positions from config', async () => {
      const s = await summaryFor('operations');
      expect(s.navSeries.length).toBeGreaterThan(0);
      expect(s.navSeries.length).toBeLessThanOrEqual(8);
      for (let i = 1; i < s.navSeries.length; i += 1)
        expect(s.navSeries[i]!.periodEnd > s.navSeries[i - 1]!.periodEnd).toBe(true);
      expect(s.navSeries[s.navSeries.length - 1]?.periodEnd).toBe(h.dataset.asOf);
      // A sponsor closing three days early (period_end_shift) folds into its calendar quarter.
      for (const point of s.navSeries) {
        expect(point.periodEnd).toMatch(/-(03-31|06-30|09-30|12-31)$/);
        expect(point.value).not.toBeNull();
      }
      expect(s.navSeries.length).toBe(8);
      // Point by point, every visible position held on each quarter end at its latest Locked mark:
      // a position exited since still counts at the quarter ends it was held at.
      const definitions = h.runtime.definitions as {
        priorYearPeriodEndToleranceDays: number;
        analytics: { navSeriesQuarters: number };
      };
      const expected = expectedNavSeries(
        h.dataset,
        new Set(h.dataset.investments.filter((i) => !walled().has(i.id)).map((i) => i.id)),
        definitions.analytics.navSeriesQuarters,
        definitions.priorYearPeriodEndToleranceDays,
      );
      expect(s.navSeries.map((p) => p.periodEnd)).toEqual(expected.map((p) => p.periodEnd));
      s.navSeries.forEach((p, i) =>
        expect(p.value === null ? null : D(p.value).toString()).toBe(
          expected[i]!.value?.toString() ?? null,
        ),
      );

      expect(s.flowsByYear.length).toBeGreaterThan(1);
      let running = D('0');
      for (let i = 0; i < s.flowsByYear.length; i += 1) {
        const y = readYear(s.flowsByYear[i]!);
        expect(y.period).toMatch(/^\d{4}$/);
        if (i > 0) expect(y.period > s.flowsByYear[i - 1]!.period).toBe(true);
        expect(D(y.contributions).gte(0)).toBe(true);
        expect(D(y.distributions).gte(0)).toBe(true);
        expect(D(y.net).eq(D(y.distributions).minus(y.contributions))).toBe(true);
        running = running.plus(y.net);
        expect(D(y.cumulativeNet).eq(running)).toBe(true);
      }
      const years = s.flowsByYear.map(readYear);
      const netSum = years.reduce((acc, y) => acc.plus(y.net), D('0'));
      expect(D(years.at(-1)!.cumulativeNet).eq(netSum)).toBe(true);
      // Flows pooled by year reconcile to the pooled totals.
      const contributed = years.reduce((acc, y) => acc.plus(y.contributions), D('0'));
      expect(contributed.eq(s.totals.invested ?? '0')).toBe(true);

      expect(s.topPositions.length).toBe(Math.min(10, s.activeInvestments));
      const activeNav = D(s.active.nav ?? '0');
      for (let i = 0; i < s.topPositions.length; i += 1) {
        const p = s.topPositions[i]!;
        expect(p.nav).not.toBeNull();
        expect(
          D(p.navShare ?? '0')
            .minus(D(p.nav ?? '0').div(activeNav))
            .abs()
            .lte('1e-9'),
        ).toBe(true);
        if (i > 0) expect(D(s.topPositions[i - 1]!.nav ?? '0').gte(p.nav ?? '0')).toBe(true);
      }
    });

    it('audits the summary read without business values (SEC-11.1)', async () => {
      await summaryFor('viewer.one', 'req-analytics-audit-1');
      const audit = await h.runtime.db.query<{ n: number; details: string }>(
        "select count(*)::int as n, min(details::text) as details from audit.event where action = 'analytics.read' and request_id = 'req-analytics-audit-1'",
      );
      expect(audit[0]?.n).toBe(1);
      expect(audit[0]?.details).toBe('{}');
    });
  });

  describe('watchlist', () => {
    const codesOf = (w: Watchlist, investmentNumber: string): string[] =>
      w.items.find((i) => i.investmentNumber === investmentNumber)?.flags.map((f) => f.code) ?? [];
    const codesById = (w: Watchlist, id: string): string[] =>
      w.items.find((i) => i.investmentId === id)?.flags.map((f) => f.code) ?? [];

    it('flags the seeded scenarios from config thresholds', async () => {
      const w = await watchlistFor('viewer.one');
      expect(w.thresholds).toEqual({
        netDebtToEbitdaMax: 6,
        ebitdaYoYDeclinePct: 0.15,
        markdownPct: 0.2,
        missingFinancialsDays: 75,
        missingValuationDays: 75,
        maturityWithinMonths: 12,
      });
      expect(w.calcVersion).toBe('0.1.0');

      expect(codesOf(w, 'INV-0004')).toContain('negative_ebitda');
      expect(codesOf(w, 'INV-0013')).toContain('covenant_waiver');
      expect(codesOf(w, 'INV-0013')).toContain('past_maturity');
      expect(codesOf(w, 'INV-0013')).not.toContain('covenant_breach');
      expect(codesOf(w, 'INV-0009')).not.toContain('maturity_within_12_months');
      expect(codesOf(w, 'INV-0009')).not.toContain('past_maturity');

      // The same expectations through the scenario tags, so a reseed cannot silently drift.
      expect(codesById(w, h.dataset.scenarios.negative_ebitda![0]!)).toContain('negative_ebitda');
      expect(codesById(w, h.dataset.scenarios.covenant_breach![0]!)).toContain('covenant_waiver');
      // The company with no figures since December is late with March's. The position with no mark
      // for June is not late: nobody owes June's value on June 30.
      expect(codesById(w, h.dataset.scenarios.figures_behind![0]!)).toEqual(['late_financials']);
      expect(codesById(w, h.dataset.scenarios.stale_valuation![0]!)).toEqual([]);
      // Nor is a sponsor that closes its books three days early: that is within the tolerance.
      expect(codesById(w, h.dataset.scenarios.period_end_shift![0]!)).toEqual([]);
      // Without the quarter a year earlier growth is not calculable. That is a gap in what is on
      // record, said where the growth is shown, and nothing to look at here.
      expect(codesById(w, h.dataset.scenarios.missing_prior_year![0]!)).toEqual([]);
      // The walled position never appears for a viewer outside the wall.
      expect(w.items.some((i) => walled().has(i.investmentId))).toBe(false);
      expect(w.items.some((i) => i.investmentNumber === 'INV-0010')).toBe(false);
    });

    it('writes messages the way docs/06 writes figures, and carries the figures as decimal strings', async () => {
      const w = await watchlistFor('viewer.one');
      const negative = w.items
        .find((i) => i.investmentNumber === 'INV-0004')
        ?.flags.find((f) => f.code === 'negative_ebitda');
      expect(negative?.severity).toBe('bad');
      expect(negative?.threshold).toBe('0');
      expect(D(negative?.value ?? '1').lte(0)).toBe(true);
      // Money as $M with one decimal, never the raw decimal string.
      expect(negative?.message).toMatch(
        /^EBITDA LTM of -\$\d+\.\dM for [A-Z][a-z]{2} \d{1,2}, \d{4} is at or below zero$/,
      );
      const maturity = w.items
        .find((i) => i.investmentNumber === 'INV-0013')
        ?.flags.find((f) => f.code === 'past_maturity');
      expect(maturity?.severity).toBe('bad');
      expect(maturity?.message).toMatch(/^Facility matured on [A-Z][a-z]{2} \d{1,2}, \d{4} and/);
      // Late names the quarter that is due, since when, and the newest one on record.
      expect(
        w.items.find((i) => i.investmentNumber === 'INV-0011')?.flags.map((f) => f.message),
      ).toEqual([
        'The figures for Mar 31, 2025 have been due since Jun 14, 2025, 75 days after the quarter ended; the newest approved ones are for Dec 31, 2024',
      ]);
      for (const item of w.items) {
        expect(item.flags.length).toBeGreaterThan(0);
        for (const f of item.flags) {
          expect(f.message).not.toMatch(new RegExp(`[${String.fromCharCode(0x2014, 0x2013)}]`));
          // No ISO date and no unformatted amount reaches the page.
          expect(f.message).not.toMatch(/\d{4}-\d{2}-\d{2}|\d{5,}/);
        }
      }
    });

    it('raises what is late on the day its quarter is due, and not on the days before', async () => {
      const lateOn = async (asOf: string): Promise<string[]> => {
        const w = await watchlistFor('viewer.one', 'req-watchlist-due', asOf);
        return w.items.flatMap((i) =>
          i.flags
            .filter((f) => f.code === 'stale_valuation' || f.code === 'late_financials')
            .map((f) => `${i.investmentNumber} ${f.code}`),
        );
      };
      const { due } = await watchlistFor('viewer.one');
      // On Jun 30 the quarter that is due is March's: nobody has June's figures on its last day.
      expect(due).toEqual({
        valuation: { quarterEnd: '2025-03-31', since: '2025-06-14', days: 75 },
        financials: { quarterEnd: '2025-03-31', since: '2025-06-14', days: 75 },
      });
      const numberOf = (scenario: string): string | undefined =>
        h.dataset.investments.find((i) => i.id === h.dataset.scenarios[scenario]?.[0])
          ?.investmentNumber;
      expect(numberOf('figures_behind')).toBe('INV-0011');
      expect(numberOf('stale_valuation')).toBe('INV-0007');
      // The company with no figures since December is late on the book's own as-of date, and
      // nobody else is: until June's quarter is due nobody owes June.
      for (const asOf of ['2025-06-30', '2025-09-12'])
        expect(await lateOn(asOf), asOf).toEqual(['INV-0011 late_financials']);
      // The 75th day after June's quarter end, and the 83rd, that raised every position before.
      for (const asOf of ['2025-09-13', '2025-09-21', '2025-12-13'])
        expect(await lateOn(asOf), asOf).toEqual([
          'INV-0007 stale_valuation',
          'INV-0011 late_financials',
        ]);
      // September's quarter is due and the book stops at June: every position is late with both.
      const all = await lateOn('2025-12-14');
      expect(all).toHaveLength(2 * activeVisibleToViewer());
      const w = await watchlistFor('viewer.one', 'req-watchlist-due', '2025-12-14');
      const flagOf = (number: string, code: string) =>
        w.items.find((i) => i.investmentNumber === number)?.flags.find((f) => f.code === code);
      expect(flagOf('INV-0007', 'stale_valuation')).toEqual({
        code: 'stale_valuation',
        severity: 'watch',
        message:
          'The value for Sep 30, 2025 has been due since Dec 14, 2025, 75 days after the quarter ended; the latest Locked valuation is for Mar 31, 2025',
        value: null,
        threshold: null,
      });
      expect(flagOf('INV-0007', 'late_financials')).toEqual({
        code: 'late_financials',
        severity: 'watch',
        message:
          'The figures for Sep 30, 2025 have been due since Dec 14, 2025, 75 days after the quarter ended; the newest approved ones are for Jun 30, 2025',
        value: null,
        threshold: null,
      });
      // The sponsor that closes its books three days early is late by the same day as the others.
      const early = h.dataset.investments.find(
        (i) => i.id === h.dataset.scenarios.period_end_shift![0],
      )!;
      expect(flagOf(early.investmentNumber, 'late_financials')?.message).toMatch(
        /the newest approved ones are for Jun 27, 2025$/,
      );
      // A loan's quarters are its figures.
      const loan = h.dataset.investments.find((i) => i.id === h.dataset.scenarios.pik_toggle![0])!;
      expect(flagOf(loan.investmentNumber, 'late_financials')?.message).toMatch(
        /the newest approved ones are for Jun 30, 2025$/,
      );
    });

    it('orders bad before watch, counts every active position once and audits the read', async () => {
      const w = await watchlistFor('viewer.one', 'req-watchlist-audit-1');
      const ranks = w.items.map((i) => (i.flags.some((f) => f.severity === 'bad') ? 0 : 1));
      expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
      for (let i = 1; i < w.items.length; i += 1) {
        if (ranks[i] === ranks[i - 1])
          expect(w.items[i]!.investmentNumber > w.items[i - 1]!.investmentNumber).toBe(true);
      }
      expect(w.counts.bad).toBe(ranks.filter((r) => r === 0).length);
      expect(w.counts.watch).toBe(ranks.filter((r) => r === 1).length);
      const { bad, watch, clear, unknown } = w.counts;
      expect(bad + watch + clear + unknown).toBe(activeVisibleToViewer());
      expect(clear).toBeGreaterThan(0);
      const audit = await h.runtime.db.query<{ n: number }>(
        "select count(*)::int as n from audit.event where action = 'watchlist.read' and request_id = 'req-watchlist-audit-1'",
      );
      expect(audit[0]?.n).toBe(1);
    });

    it('includes the walled position in the active count for a wall member', async () => {
      const { bad, watch, clear, unknown } = (await watchlistFor('deal.three')).counts;
      expect(bad + watch + clear + unknown).toBe(
        h.dataset.investments.filter((i) => i.isActive).length,
      );
    });
  });
});

describe('vehicleByDealType (the stacked NAV by vehicle and deal type)', () => {
  type Position = Parameters<typeof vehicleByDealType>[0][number];
  const CO = 'deal_type.co_invest_equity';
  const CV = 'deal_type.cv_single_asset';
  const CREDIT = 'deal_type.private_credit';
  const LABELS: Record<string, string> = {
    [CO]: 'Co-investment (equity)',
    [CV]: 'Continuation vehicle (single asset)',
    [CREDIT]: 'Direct loan',
  };
  /** Only the fields the breakdown reads; the rest of a position plays no part in it. */
  const position = (
    vehicleId: string,
    vehicleName: string,
    dealType: string,
    nav: string | null,
    invested: string | null,
    isActive = true,
  ): Position => ({
    row: { vehicleId, vehicleName, dealType, isActive } as Position['row'],
    summary: {
      nav,
      invested,
      payments: invested === null ? 'missing' : 'dated',
    } as Position['summary'],
    flows: [],
    valuations: [],
    exchange: asGiven('USD'),
  });
  const dealTypeOf = (p: Position): { key: string; label: string } => ({
    key: p.row.dealType,
    label: LABELS[p.row.dealType] ?? p.row.dealType,
  });
  const bucket = (key: string): ExposureBucket => ({
    key,
    label: LABELS[key] ?? key,
    count: 0,
    invested: null,
    nav: null,
    navShare: null,
    withoutValue: 0,
    withoutPayments: 0,
  });
  const A = '00000000-0000-4000-8000-00000000000a';
  const B = '00000000-0000-4000-8000-00000000000b';
  const C = '00000000-0000-4000-8000-00000000000c';
  const Z = '00000000-0000-4000-8000-00000000000d';

  it('sums Decimal NAV per vehicle and deal type, leaves out unmarked positions and orders both levels', () => {
    const active = [
      position(A, 'Beach Fund A', CO, '10.10', '5'),
      position(A, 'Beach Fund A', CV, '29.90', '20'),
      position(A, 'Beach Fund A', CO, null, '7'), // no Locked mark: left out
      position(B, 'Beach Fund B', CREDIT, '0.1', '1'),
      position(B, 'Beach Fund B', CREDIT, '49.9', null),
      position(C, 'Beach Fund C', CO, null, '3'), // no Locked mark at all: no row
      position(Z, 'Aardvark Fund', CO, '40', '30'), // the same NAV as Beach Fund A
    ];
    // The deal type buckets' order (largest NAV first) decides the segment order in every bar.
    const rows = vehicleByDealType(
      active,
      D('130'),
      [bucket(CREDIT), bucket(CV), bucket(CO)],
      dealTypeOf,
    );
    expect(rows.map((r) => r.key)).toEqual([B, Z, A]);
    expect(rows.map((r) => r.label)).toEqual(['Beach Fund B', 'Aardvark Fund', 'Beach Fund A']);
    expect(rows[0]!.segments).toEqual([
      {
        key: CREDIT,
        label: 'Direct loan',
        count: 2,
        invested: '1',
        nav: '50',
        navShare: '0.3846153846',
        withoutValue: 0,
        withoutPayments: 1, // what was paid into the second is not known, and is not a zero
      },
    ]);
    const fundA = rows[2]!;
    expect(fundA.segments.map((s) => s.key)).toEqual([CV, CO]);
    expect(fundA.segments.map((s) => s.label)).toEqual([
      'Continuation vehicle (single asset)',
      'Co-investment (equity)',
    ]);
    expect(fundA.segments.map((s) => [s.count, s.invested, s.nav])).toEqual([
      [1, '20', '29.9'],
      [1, '5', '10.1'],
    ]);
    // Shares are of the whole NAV, like every other exposure bucket.
    expect(fundA.segments.map((s) => s.navShare)).toEqual(['0.23', '0.0776923077']);
  });

  it('counts what is still owed on a sale in the NAV, and the sold position in no count', () => {
    const rows = vehicleByDealType(
      [
        position(A, 'Beach Fund A', CO, '10.10', '5'),
        position(A, 'Beach Fund A', CO, '1.40', '10', false),
      ],
      D('11.5'),
      [bucket(CO)],
      dealTypeOf,
    );
    expect(rows.flatMap((r) => r.segments)).toEqual([
      {
        key: CO,
        label: 'Co-investment (equity)',
        count: 1,
        invested: '5',
        nav: '11.5',
        navShare: '1',
        withoutValue: 0,
        withoutPayments: 0,
      },
    ]);
  });

  it('has no rows when no active position has a Locked mark', () => {
    expect(
      vehicleByDealType(
        [position(C, 'Beach Fund C', CO, null, '1')],
        null,
        [bucket(CO)],
        dealTypeOf,
      ),
    ).toEqual([]);
  });
});

const thresholds: Thresholds = {
  raw: {},
  netDebtToEbitdaMax: D('6'),
  ebitdaYoYDeclinePct: D('0.15'),
  markdownPct: D('0.2'),
  missingFinancialsDays: 75,
  missingValuationDays: 75,
  maturityWithinMonths: 12,
  priorYearToleranceDays: 7,
};
const lockedMark = (periodEnd: string, fairValue: string): ValuationRow => ({
  periodEnd,
  version: 1,
  state: 'Locked',
  fairValue,
  method: 'valuation_method.sponsor_mark',
});
/** A co-investment held for years, before the figures a test gives it. */
const HELD = {
  dealType: 'deal_type.co_invest_equity',
  currency: 'USD',
  entryDate: '2021-05-17',
};

describe('late is judged by the quarter that is due (docs/04 M9, decision 0041 D15)', () => {
  const quarter = (periodEnd: string, over: Partial<OperatingRow> = {}): OperatingRow => ({
    periodEnd,
    status: 'record_status.approved',
    isEntrySnapshot: false,
    currency: 'USD',
    revenueLtm: '80000000.00',
    ebitdaLtm: '16000000.00',
    ev: '176000000.00',
    netDebt: '64000000.00',
    ...over,
  });
  const loanQuarter = (
    periodEnd: string,
    over: Partial<CreditInputs['rows'][number]> = {},
  ): CreditInputs['rows'][number] => ({
    periodEnd,
    status: 'record_status.approved',
    isEntrySnapshot: false,
    covenantStatus: 'covenant_status.compliant',
    paymentStatus: 'payment_status.current',
    ...over,
  });
  /** A position whose only quarter on record is the one to Sep 30, 2026, as a first book loads it. */
  const september = (over: Partial<WatchInputs> = {}): WatchInputs => ({
    ...HELD,
    flows: [{ flowDate: '2021-05-17', flowType: 'flow_type.contribution', amount: '-9000000.00' }],
    statements: [],
    valuations: [lockedMark('2026-09-30', '11000000.00')],
    operating: [quarter('2026-09-30')],
    credit: null,
    ...over,
  });
  const flagsOn = (asOf: string, input: WatchInputs, t = thresholds): string[] =>
    evaluateFlags(input, asOf, t, new Map()).map((f) => `${f.code} (${f.severity}): ${f.message}`);
  const codesOn = (asOf: string, input: WatchInputs, t = thresholds): string[] =>
    evaluateFlags(input, asOf, t, new Map()).map((f) => f.code);

  it.each([
    '2026-09-30',
    '2026-10-01',
    '2026-12-13',
    '2026-12-14',
    '2026-12-22',
    '2027-01-01',
    '2027-02-15',
    '2027-03-15',
  ])('a clean book of the September quarter raises nothing on %s', (asOf) => {
    // Nor does the quarter a year earlier that is not on record: nothing is wrong with the company.
    expect(flagsOn(asOf, september())).toEqual([]);
  });

  it.each([
    ['2027-03-16', 'Dec 31, 2026', 'Mar 16, 2027'],
    ['2027-03-31', 'Dec 31, 2026', 'Mar 16, 2027'],
    ['2027-04-01', 'Dec 31, 2026', 'Mar 16, 2027'],
    ['2027-06-13', 'Dec 31, 2026', 'Mar 16, 2027'],
    ['2027-06-14', 'Mar 31, 2027', 'Jun 14, 2027'],
    ['2027-06-15', 'Mar 31, 2027', 'Jun 14, 2027'],
    ['2027-12-13', 'Jun 30, 2027', 'Sep 13, 2027'],
    ['2027-12-14', 'Sep 30, 2027', 'Dec 14, 2027'],
    // A leap year brings the year end's quarter one day forward.
    ['2028-03-14', 'Sep 30, 2027', 'Dec 14, 2027'],
    ['2028-03-15', 'Dec 31, 2027', 'Mar 15, 2028'],
  ])('and on %s it is late for %s, due since %s', (asOf, quarterEnd, since) => {
    expect(flagsOn(asOf, september())).toEqual([
      `stale_valuation (watch): The value for ${quarterEnd} has been due since ${since}, 75 days after the quarter ended; the latest Locked valuation is for Sep 30, 2026`,
      `late_financials (watch): The figures for ${quarterEnd} have been due since ${since}, 75 days after the quarter ended; the newest approved ones are for Sep 30, 2026`,
    ]);
  });

  it('takes a sponsor that closes its books three days early as on time', () => {
    const early = september({
      valuations: [lockedMark('2026-09-27', '11000000.00')],
      operating: [quarter('2026-09-27')],
    });
    expect(flagsOn('2026-12-22', early)).toEqual([]);
    expect(flagsOn('2027-03-16', early)).toEqual([
      expect.stringContaining('the latest Locked valuation is for Sep 27, 2026'),
      expect.stringContaining('the newest approved ones are for Sep 27, 2026'),
    ]);
  });

  it('names each rule by its own: a value can be late while the figures are not, and the other way', () => {
    const june = lockedMark('2026-06-30', '11000000.00');
    expect(codesOn('2026-12-22', september({ valuations: [june] }))).toEqual(['stale_valuation']);
    expect(codesOn('2026-12-22', september({ operating: [quarter('2026-06-30')] }))).toEqual([
      'late_financials',
    ]);
  });

  it('reads approved quarters only, and none after the as-of date', () => {
    const waiting = quarter('2026-09-30', { status: 'record_status.draft' });
    const entry = quarter('2026-09-30', { isEntrySnapshot: true });
    for (const row of [waiting, entry])
      expect(codesOn('2026-12-22', september({ operating: [quarter('2026-06-30'), row] }))).toEqual(
        ['late_financials'],
      );
    // A quarter dated after the as-of date is not known on it.
    const later = september({ operating: [quarter('2026-06-30'), quarter('2026-12-31')] });
    expect(codesOn('2026-12-22', later)).toEqual(['late_financials']);
    expect(codesOn('2026-12-31', later)).toEqual([]);
  });

  it('takes no quarter of words alone for the figures of the company', () => {
    // A quarter can be approved with its commentary and no figure: "the company reports in January".
    const words = quarter('2026-09-30', {
      revenueLtm: null,
      ebitdaLtm: null,
      ev: null,
      netDebt: null,
    });
    const june = quarter('2026-06-30', { netDebt: '128000000.00' });
    expect(flagsOn('2026-12-22', september({ operating: [june, words] }))).toEqual([
      // What the last figures said is still the last that is known, and it names its quarter.
      'leverage_above_max (bad): Net debt to EBITDA of 8.00x for Jun 30, 2026 is above the 6.00x limit',
      'late_financials (watch): The figures for Sep 30, 2026 have been due since Dec 14, 2026, 75 days after the quarter ended; the newest approved ones are for Jun 30, 2026',
    ]);
    // One figure is enough for the quarter to have come.
    const revenue = { ...words, revenueLtm: '81000000.00' };
    expect(codesOn('2026-12-22', september({ operating: [june, revenue] }))).not.toContain(
      'late_financials',
    );
  });

  it('judges each limit by the newest quarter that gives its figures, and names that quarter', () => {
    // EBITDA of June is a third under the June before, and net debt is 8 times it.
    const before = quarter('2025-06-30', { ebitdaLtm: '24000000.00' });
    const june = quarter('2026-06-30', { netDebt: '128000000.00' });
    const leverage =
      'leverage_above_max (bad): Net debt to EBITDA of 8.00x for Jun 30, 2026 is above the 6.00x limit';
    const decline =
      'ebitda_decline (watch): EBITDA LTM for Jun 30, 2026 fell 33.3% against the same quarter last year (limit 15.0%)';
    const withSeptember = (over: Partial<OperatingRow>, ...others: OperatingRow[]): string[] =>
      flagsOn(
        '2026-12-22',
        september({
          operating: [
            before,
            june,
            quarter('2026-09-30', { ebitdaLtm: null, ev: null, netDebt: null, ...over }),
            ...others,
          ],
        }),
      );
    // September came with its revenue alone: nothing newer is known of EBITDA or of the debt.
    expect(withSeptember({})).toEqual([leverage, decline]);
    // With EBITDA and no net debt, the leverage is June's still, and with both it is September's.
    // A fall is measured against the same quarter last year: without that one June's stands too.
    const ebitdaLtm = '16000000.00';
    expect(withSeptember({ ebitdaLtm })).toEqual([leverage, decline]);
    const indebted = { ebitdaLtm, netDebt: '64000000.00' };
    expect(withSeptember(indebted)).toEqual([decline]);
    const lastSeptember = quarter('2025-09-30', { ebitdaLtm });
    expect(withSeptember(indebted, lastSeptember)).toEqual([]);
    // A loss last year is on record and gives no growth: nothing is missing, so June is past.
    const lossBefore = quarter('2025-09-30', { ebitdaLtm: '-2000000.00' });
    expect(withSeptember(indebted, lossBefore)).toEqual([]);
    // However many quarters have come since without last year's beside them.
    const march = [quarter('2025-03-31', { ebitdaLtm: '24000000.00' }), quarter('2026-03-31')];
    const since = [quarter('2026-06-30'), quarter('2026-09-30')];
    expect(flagsOn('2026-12-22', september({ operating: [...march, ...since] }))).toEqual([
      decline.replace('Jun 30', 'Mar 31'),
    ]);
  });

  it('keeps a loss on the list when the next quarter says nothing of EBITDA', () => {
    const loss = quarter('2026-06-30', { ebitdaLtm: '-2000000.00' });
    const silent = quarter('2026-09-30', { ebitdaLtm: null });
    expect(flagsOn('2026-12-22', september({ operating: [loss, silent] }))).toEqual([
      'negative_ebitda (bad): EBITDA LTM of -$2.0M for Jun 30, 2026 is at or below zero',
    ]);
  });

  it("keeps what a loan's last quarter said of its covenants and payments until a newer one says", () => {
    const loan = (over: Partial<CreditInputs['rows'][number]>): WatchInputs =>
      september({
        dealType: 'deal_type.private_credit',
        operating: [],
        credit: {
          maturityDate: null,
          rows: [
            loanQuarter('2026-06-30', {
              covenantStatus: 'covenant_status.breach',
              paymentStatus: 'payment_status.deferred',
            }),
            loanQuarter('2026-09-30', over),
          ],
        },
      });
    const breach =
      'covenant_breach (bad): Covenant status is covenant_status.breach for Jun 30, 2026';
    const unpaid =
      'payment_not_current (bad): Payment status is payment_status.deferred for Jun 30, 2026';
    expect(flagsOn('2026-12-22', loan({ covenantStatus: null, paymentStatus: null }))).toEqual([
      breach,
      unpaid,
    ]);
    expect(flagsOn('2026-12-22', loan({ covenantStatus: null }))).toEqual([breach]);
    expect(flagsOn('2026-12-22', loan({}))).toEqual([]);
  });

  it('asks a position entered in the quarter that is due for its value and not for figures', () => {
    // Bought on Aug 12 on the figures of June, and held at cost since.
    const bought = september({
      entryDate: '2026-08-12',
      flows: [
        { flowDate: '2026-08-12', flowType: 'flow_type.contribution', amount: '-9000000.00' },
      ],
      valuations: [lockedMark('2026-08-12', '9000000.00')],
      operating: [quarter('2026-06-30')],
    });
    expect(flagsOn('2026-12-22', bought)).toEqual([
      'stale_valuation (watch): The value for Sep 30, 2026 has been due since Dec 14, 2026, 75 days after the quarter ended; the latest Locked valuation is for Aug 12, 2026',
    ]);
    // From its first full quarter it owes figures as well.
    expect(codesOn('2027-03-16', bought)).toEqual(['stale_valuation', 'late_financials']);
  });

  it('asks a fund commitment for its value alone', () => {
    const fund = september({
      dealType: FUND_COMMITMENT_DEAL_TYPE,
      valuations: [lockedMark('2026-06-30', '11000000.00')],
      operating: [],
    });
    expect(codesOn('2026-12-22', fund)).toEqual(['stale_valuation']);
    expect(
      codesOn('2026-12-22', { ...fund, valuations: [lockedMark('2026-09-30', '11000000.00')] }),
    ).toEqual([]);
  });

  it("counts a loan's quarters as its figures", () => {
    const loan = (periodEnd: string): WatchInputs =>
      september({
        dealType: 'deal_type.private_credit',
        operating: [],
        credit: { maturityDate: null, rows: [loanQuarter(periodEnd)] },
      });
    expect(codesOn('2026-12-22', loan('2026-09-30'))).toEqual([]);
    expect(codesOn('2026-12-22', loan('2026-06-30'))).toEqual(['late_financials']);
  });

  it('is silent about figures that were never given: that is a gap, not a delay', () => {
    expect(codesOn('2027-03-15', september({ operating: [] }))).toEqual([]);
    // Without any value there is no NAV at all, which stays the harder flag of the two.
    expect(codesOn('2026-12-22', september({ valuations: [] }))).toEqual(['no_locked_valuation']);
  });

  it('flags one position on the right days of two years, and on no other', () => {
    // Held since May 2024, with the day each quarter's figures were approved and the day its value
    // was Locked: some early, some on the very day they are due, some late, and the last never.
    const given: readonly [quarterEnd: string, figures: string | null, value: string][] = [
      ['2024-09-30', '2024-11-22', '2024-12-05'],
      ['2024-12-31', '2025-04-08', '2025-03-10'],
      ['2025-03-31', '2025-05-29', '2025-06-20'],
      ['2025-06-30', '2025-09-13', '2025-09-12'],
      ['2025-09-30', '2026-01-20', '2025-12-14'],
      ['2025-12-31', '2026-03-31', '2026-04-02'],
      ['2026-03-31', '2026-06-10', '2026-06-13'],
      ['2026-06-30', '2026-08-25', '2026-10-01'],
      ['2026-09-30', null, '2026-12-20'],
    ];
    // Counted by hand on the calendar: from the 75th day after a quarter ended to the day before
    // it was approved.
    const byHand: readonly [first: string, last: string, code: string, due: string][] = [
      ['2025-03-16', '2025-04-07', 'late_financials', 'Dec 31, 2024'],
      ['2025-06-14', '2025-06-19', 'stale_valuation', 'Mar 31, 2025'],
      ['2025-12-14', '2026-01-19', 'late_financials', 'Sep 30, 2025'],
      ['2026-03-16', '2026-03-30', 'late_financials', 'Dec 31, 2025'],
      ['2026-03-16', '2026-04-01', 'stale_valuation', 'Dec 31, 2025'],
      ['2026-09-13', '2026-09-30', 'stale_valuation', 'Jun 30, 2026'],
      ['2026-12-14', '2026-12-19', 'stale_valuation', 'Sep 30, 2026'],
      ['2026-12-14', '2026-12-31', 'late_financials', 'Sep 30, 2026'],
    ];
    const days = { all: 0, late_financials: 0, stale_valuation: 0 };
    for (let day = '2025-01-01'; day <= '2026-12-31'; day = addDays(day, 1)) {
      // What was on record that evening.
      const onRecord = september({
        entryDate: '2024-05-20',
        flows: [
          { flowDate: '2024-05-20', flowType: 'flow_type.contribution', amount: '-9000000.00' },
        ],
        valuations: given
          .filter(([, , value]) => value <= day)
          .map(([quarterEnd]) => lockedMark(quarterEnd, '11000000.00')),
        operating: given
          .filter(([, figures]) => figures !== null && figures <= day)
          .map(([quarterEnd]) => quarter(quarterEnd)),
      });
      const flags = evaluateFlags(onRecord, day, thresholds, new Map());
      const due = byHand.filter(([first, last]) => first <= day && day <= last);
      expect(flags.map((f) => f.code).sort(), day).toEqual(due.map(([, , code]) => code).sort());
      for (const [, , code, quarterEnd] of due)
        expect(flags.find((f) => f.code === code)?.message, day).toMatch(
          new RegExp(`^The (value|figures) for ${quarterEnd} ha`),
        );
      days.all += 1;
      for (const { code } of flags)
        if (code === 'late_financials' || code === 'stale_valuation') days[code] += 1;
    }
    // 23 + 37 + 15 + 18 days of late figures, 6 + 17 + 18 + 6 of a late value.
    expect(days).toEqual({ all: 730, late_financials: 93, stale_valuation: 47 });
  });

  it('gives values and figures a number of days of their own', () => {
    const slow = { ...thresholds, missingFinancialsDays: 45, missingValuationDays: 120 };
    const june = september({
      valuations: [lockedMark('2026-06-30', '11000000.00')],
      operating: [quarter('2026-06-30')],
    });
    expect(codesOn('2026-11-13', june, slow)).toEqual([]);
    expect(flagsOn('2026-11-14', june, slow)).toEqual([
      'late_financials (watch): The figures for Sep 30, 2026 have been due since Nov 14, 2026, 45 days after the quarter ended; the newest approved ones are for Jun 30, 2026',
    ]);
    expect(codesOn('2027-01-27', june, slow)).toEqual(['late_financials']);
    expect(codesOn('2027-01-28', june, slow)).toEqual(['stale_valuation', 'late_financials']);
  });
});

describe('the markdown flag measures the change with the one value change rule', () => {
  /** The payment every mark below rests on, made before the first of them. */
  const PAID: FlowRow[] = [
    { flowDate: '2024-01-15', flowType: 'flow_type.contribution', amount: '-1000.00' },
  ];
  const flagsFor = (prior: string, current: string): ReturnType<typeof evaluateFlags> =>
    evaluateFlags(
      {
        ...HELD,
        flows: PAID,
        statements: [],
        valuations: [lockedMark('2025-03-31', prior), lockedMark('2025-06-30', current)],
        operating: [],
        credit: null,
      },
      '2025-06-30',
      thresholds,
      new Map(),
    );

  it('flags a fall beyond the limit with the change as a decimal string', () => {
    expect(flagsFor('1000.00', '700.00')).toEqual([
      {
        code: 'markdown',
        severity: 'watch',
        message: 'Locked fair value for Jun 30, 2025 is 30.0% below Mar 31, 2025 (limit 20.0%)',
        value: '-0.3',
        threshold: '-0.2',
      },
    ]);
  });

  it('does not flag a fall within the limit, a rise, or a mark against a zero prior', () => {
    expect(flagsFor('1000.00', '800.00')).toEqual([]);
    expect(flagsFor('1000.00', '1200.00')).toEqual([]);
    expect(flagsFor('0', '500.00')).toEqual([]);
  });

  const markdownsFor = (valuations: ValuationRow[]) =>
    evaluateFlags(
      { ...HELD, flows: PAID, statements: [], valuations, operating: [], credit: null },
      '2025-06-30',
      thresholds,
      new Map(),
    ).filter((f) => f.code === 'markdown');

  it('measures only against the previous quarter, never across a quarter with no Locked mark', () => {
    // The roll_forward_break shape: no Locked mark for Mar 31, so there is no markdown to measure.
    expect(
      markdownsFor([lockedMark('2024-12-31', '1000.00'), lockedMark('2025-06-30', '700.00')]),
    ).toEqual([]);
  });

  it('takes a previous quarter mark reported a few days late, as the valuation board does', () => {
    const [flag] = markdownsFor([
      lockedMark('2024-12-31', '5000.00'),
      lockedMark('2025-04-03', '1000.00'),
      lockedMark('2025-06-30', '700.00'),
    ]);
    expect(flag?.message).toBe(
      'Locked fair value for Jun 30, 2025 is 30.0% below Apr 3, 2025 (limit 20.0%)',
    );
  });

  describe('what the cash says about the latest Locked mark (docs/08 section 2)', () => {
    const flow = (flowDate: string, kind: string, amount: string): FlowRow => ({
      flowDate,
      flowType: `flow_type.${kind}`,
      amount,
    });
    const cashFlagsOf = (
      fairValue: string,
      flows: FlowRow[],
      asOf = '2025-07-20',
    ): (string | null)[][] =>
      evaluateFlags(
        {
          ...HELD,
          flows,
          statements: [],
          valuations: [lockedMark('2025-06-30', fairValue)],
          operating: [],
          credit: null,
        },
        asOf,
        thresholds,
        new Map(),
      ).map((f) => [f.code, f.severity, f.message, f.value, f.threshold]);
    const paid = flow('2024-01-15', 'contribution', '-20000000.00');

    it('says nothing while the mark holds what came back since, to the last dollar', () => {
      expect(cashFlagsOf('25000000.00', [paid])).toEqual([]);
      expect(
        cashFlagsOf('25000000.00', [paid, flow('2025-07-10', 'distribution', '25000000.00')]),
      ).toEqual([]);
    });

    it('raises a value the cash used up, a later payment counted with the mark', () => {
      expect(
        cashFlagsOf('25000000.00', [
          paid,
          flow('2025-07-02', 'contribution', '-1000000.00'),
          flow('2025-07-10', 'distribution', '31500000.00'),
        ]),
      ).toEqual([
        [
          'value_used_up',
          'bad',
          'Cash received since the Locked valuation for Jun 30, 2025 ($31.5M) is more than that value and what was paid in since ($26.0M), so no value is left: record the exit, or enter a new valuation',
          '31500000',
          '26000000',
        ],
      ]);
      // The day before the money came the mark still stands.
      expect(
        cashFlagsOf(
          '25000000.00',
          [paid, flow('2025-07-10', 'distribution', '31500000.00')],
          '2025-07-09',
        ),
      ).toEqual([]);
    });

    it('raises a mark no payment on record stands before, and not one given for the first payment', () => {
      const missing = [
        [
          'payments_missing',
          'bad',
          'No payment is on record on or before the Locked valuation for Jun 30, 2025, so what was paid in, MOIC and IRR are not shown: add the payments made up to then, or what was paid in and received in total',
          null,
          null,
        ],
      ];
      expect(cashFlagsOf('25000000.00', [])).toEqual(missing);
      // A payment 31 days after the mark is a later one; within 30 days it is the one the mark is for.
      expect(
        cashFlagsOf(
          '25000000.00',
          [flow('2025-07-31', 'contribution', '-5000000.00')],
          '2025-08-15',
        ),
      ).toEqual(missing);
      expect(
        cashFlagsOf(
          '25000000.00',
          [flow('2025-07-30', 'contribution', '-25000000.00')],
          '2025-08-15',
        ),
      ).toEqual([]);
      // Fees are no payment for the holding, and a mark of zero rests on nothing.
      expect(cashFlagsOf('25000000.00', [flow('2025-01-10', 'fee', '-10000.00')])).toEqual(missing);
      expect(cashFlagsOf('0', [])).toEqual([]);
    });

    it('says of which payments a statement gives more than is on record', () => {
      const flagged = (says: Partial<StatedTotals>, asOf = '2025-07-20'): string | undefined =>
        evaluateFlags(
          {
            ...HELD,
            flows: [paid],
            statements: [
              {
                asOf: '2025-06-30',
                source: 'capital_account',
                paidIn: null,
                cost: null,
                distributions: null,
                recallable: null,
                unfunded: null,
                ...says,
              },
            ],
            valuations: [lockedMark('2025-06-30', '25000000.00')],
            operating: [],
            credit: null,
          },
          asOf,
          thresholds,
          new Map(),
        ).find((f) => f.code === 'payments_missing')?.message;
      const more = (of: string): string =>
        `The statement of Jun 30, 2025 says that more was ${of} than is on record, so what was paid in, MOIC and IRR are not shown: add the payments made up to then, or what was paid in and received in total`;
      expect(flagged({ distributions: '3000000.00' })).toBe(more('received'));
      expect(flagged({ cost: '22000000.00' })).toBe(more('paid in'));
      const both = { paidIn: '22000000.00', distributions: '3000000.00' };
      expect(flagged(both, '2025-05-31')).toBe(more('paid in and received'));
      // On its own day its totals count, and nothing is missing any more.
      expect(flagged(both)).toBeUndefined();
    });

    it('goes on asking for the payments before the first mark once later ones are on record', () => {
      // A history loaded part way: marks since 2023 and cash since May 2025 only. The latest mark
      // has a payment before it, and 13.0M over the 2.0M on record still reads 6.50x.
      const partWay = (marks: ValuationRow[], flows: FlowRow[]): string[] =>
        evaluateFlags(
          { ...HELD, flows, statements: [], valuations: marks, operating: [], credit: null },
          '2025-07-20',
          thresholds,
          new Map(),
        ).map((f) => `${f.code}: ${f.message}`);
      const followOn = flow('2025-05-12', 'contribution', '-2000000.00');
      const marks = [
        lockedMark('2023-09-30', '0'),
        lockedMark('2023-12-31', '11500000.00'),
        lockedMark('2024-12-31', '12000000.00'),
        lockedMark('2025-06-30', '13000000.00'),
      ];
      expect(partWay(marks, [followOn])).toEqual([
        'payments_missing: No payment is on record on or before the Locked valuation for Dec 31, 2023, so what was paid in, MOIC and IRR are not shown: add the payments made up to then, or what was paid in and received in total',
      ]);
      // The payment the first mark above zero rests on, before it or within 30 days after it.
      expect(
        partWay(marks, [flow('2023-11-02', 'contribution', '-10000000.00'), followOn]),
      ).toEqual([]);
      expect(
        partWay(marks, [flow('2024-01-10', 'contribution', '-10000000.00'), followOn]),
      ).toEqual([]);
      // A version that is not Locked is no mark yet, and one after the as-of date is not known.
      expect(
        partWay(
          [
            { ...lockedMark('2023-12-31', '11500000.00'), state: 'Draft' },
            lockedMark('2025-06-30', '13000000.00'),
          ],
          [followOn],
        ),
      ).toEqual([]);
      expect(
        partWay([lockedMark('2025-06-30', '0'), lockedMark('2025-09-30', '12000000.00')], []),
      ).toEqual([]);
    });
  });
});
