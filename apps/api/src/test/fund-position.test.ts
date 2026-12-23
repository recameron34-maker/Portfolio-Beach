import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { D, moic, toDecimalString } from '@pb/calc';
import {
  analyticsSummary,
  capitalNoticePage,
  clientList,
  commitmentList,
  dataHealth,
  expectedDocumentPage,
  intakeImportResult,
  investmentDetail,
  investmentPage,
  monitoringBoard,
  reportPackageDetail,
  sponsorDetail,
  underwritingRead,
  valuationPage,
  valueCreation,
  vehicleDetail,
  watchlist,
  weeklyFileDetail,
  weeklyImportResult,
  weeklyReport,
} from '@pb/contracts';
import type {
  AnalyticsSummary,
  ClientList,
  DataHealth,
  ExposureBucket,
  InvestmentSummary,
  VehicleDetail,
  WeeklyReport,
} from '@pb/contracts';
import { fundPositionRefusal } from '@pb/validation';
import { CREDIT_FUND_CASE, writeCreditFundCase } from './credit-fund-case.js';
import type { CreditFundCase } from './credit-fund-case.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * A fund position is read like a position (docs/03 section 2, decision 0027: D3, D15). The
 * hand-built commitment to an outside credit fund is written to the seeded book, and every reader
 * of a position is asked the same question before and after: which side is it on. A reader that
 * counts a fund position moves by the case's own figures; one that leaves it out does not move;
 * exposure by sector and by geography carry it in one bucket of its own.
 *
 * The flows of a fund position are its commitment's, read by the one loader (loadPositionFlows):
 * paid in 23,500,000.00, distributed 3,315,000.00, value 22,180,000.00 at the as-of date.
 */

const FUND_TYPE = 'deal_type.primary_fund';
const C = CREDIT_FUND_CASE;

interface Readings {
  analytics: AnalyticsSummary;
  vehicle: VehicleDetail;
  clients: ClientList;
  weekly: WeeklyReport;
  health: DataHealth;
  positions: InvestmentSummary[];
  watchClear: number;
  boardRows: number;
  valueCreationRows: number;
}

describe('a fund position is read like a position (docs/03 section 2, decision 0027)', () => {
  let h: Harness;
  let asOf: string;
  let fund: CreditFundCase;
  let before: Readings;
  let after: Readings;

  const get = (who: string, path: string) =>
    h.http().get(path).set('authorization', h.as(who)).set('x-request-id', 'req-fund-position');
  const post = (who: string, path: string, body: object, key?: string) => {
    const request = h
      .http()
      .post(path)
      .set('authorization', h.as(who))
      .set('x-request-id', 'req-fund-position');
    return (key === undefined ? request : request.set('idempotency-key', key)).send(body);
  };
  const creditVehicle = (): string => h.dataset.vehicles.find((v) => v.name === C.vehicleName)!.id;
  /** Every reader that is asked twice, as a member of every wall (deal.three) or, for clients, investor relations. */
  const read = async (): Promise<Readings> => ({
    analytics: analyticsSummary.parse(
      (await get('deal.three', `/api/v1/analytics/summary?asOf=${asOf}`).expect(200)).body,
    ),
    vehicle: vehicleDetail.parse(
      (await get('deal.three', `/api/v1/vehicles/${creditVehicle()}?asOf=${asOf}`).expect(200))
        .body,
    ),
    clients: clientList.parse(
      (await get('ir.one', `/api/v1/clients?asOf=${asOf}`).expect(200)).body,
    ),
    weekly: weeklyReport.parse(
      (await get('deal.three', `/api/v1/reports/weekly?asOf=${asOf}`).expect(200)).body,
    ),
    health: dataHealth.parse(
      (await get('deal.three', `/api/v1/data-health?asOf=${asOf}`).expect(200)).body,
    ),
    positions: investmentPage.parse(
      (await get('deal.three', `/api/v1/investments?limit=200&asOf=${asOf}`).expect(200)).body,
    ).items,
    watchClear: watchlist.parse(
      (await get('deal.three', `/api/v1/monitoring/watchlist?asOf=${asOf}`).expect(200)).body,
    ).counts.clear,
    boardRows: monitoringBoard.parse(
      (await get('deal.three', `/api/v1/monitoring/board?asOf=${asOf}`).expect(200)).body,
    ).rows.length,
    valueCreationRows: valueCreation.parse(
      (await get('deal.three', `/api/v1/analytics/value-creation?asOf=${asOf}`).expect(200)).body,
    ).positions.length,
  });
  /** A figure that moved by exactly the amount given. */
  const movedBy = (was: string | null, is: string | null, by: string): void => {
    expect(is).toBe(toDecimalString(D(was ?? '0').plus(by)));
  };
  const bucketOf = (buckets: ExposureBucket[], key: string): ExposureBucket | undefined =>
    buckets.find((b) => b.key === key);
  /** A setting of the definitions the running API reads, changed for one read and put back. */
  const withSetting = async <T>(
    group: 'analytics' | 'reporting',
    key: string,
    value: number,
    run: () => Promise<T>,
  ): Promise<T> => {
    const settings = (h.runtime.definitions as unknown as Record<string, Record<string, number>>)[
      group
    ]!;
    const kept = settings[key]!;
    settings[key] = value;
    try {
      return await run();
    } finally {
      settings[key] = kept;
    }
  };

  beforeAll(async () => {
    h = await startHarness();
    asOf = h.dataset.asOf;
    expect(asOf).toBe(C.asOf);
    before = await read();
    fund = await writeCreditFundCase(h);
    after = await read();
  });
  afterAll(async () => {
    await h.close();
  });

  describe("its flows are its commitment's", () => {
    it("the invested capital and the distributions of the position are the commitment's approved flows", async () => {
      const position = investmentDetail.parse(
        (await get('deal.three', `/api/v1/investments/${fund.positionId}?asOf=${asOf}`).expect(200))
          .body,
      );
      expect(position).toMatchObject({
        investmentNumber: fund.investmentNumber,
        dealType: FUND_TYPE,
        companyName: C.fund.name,
        commitmentId: fund.commitmentId,
        fundStrategy: C.fund.strategy,
        invested: C.paidIn,
        distributions: C.distributed,
        nav: C.nav,
        navDate: asOf,
        irrFlag: null,
      });
      // (3,315,000 + 22,180,000) / 23,500,000, by the one MOIC rule.
      expect(position.grossMoic).toBe(toDecimalString(moic(C.distributed, C.nav, C.paidIn)));
      expect(position.grossIrr).not.toBeNull();
      // Every flow of the commitment, oldest first, and no other.
      expect(position.cashFlows.map((f) => [f.date, f.flowType, f.amount])).toEqual(
        C.flows.map((f) => [f.date, f.flowType, f.amount]),
      );

      // The commitment's own row says the same, from the same flows, and names its position.
      const row = commitmentList
        .parse((await get('deal.three', `/api/v1/commitments?asOf=${asOf}`).expect(200)).body)
        .items.find((c) => c.id === fund.commitmentId);
      expect(row).toMatchObject({
        amount: '40000000.00',
        called: C.paidIn,
        distributed: C.distributed,
        recallable: C.recallable,
        unfunded: C.unfunded,
        positionId: fund.positionId,
        investmentNumber: fund.investmentNumber,
        nav: C.nav,
        navDate: asOf,
        markReason: null,
        // Worked example 2 of docs/08 section 13, and the multiple and IRR the position shows.
        dpi: '0.1410638298',
        tvpi: '1.084893617',
        irr: '0.1022458099',
        irrFlag: null,
      });
      expect([row!.tvpi, row!.irr]).toEqual([position.grossMoic, position.grossIrr]);
    });

    it("says why a commitment shows no value: no position yet, a client's separate account, no Locked mark by the date", async () => {
      const rows = (at: string) =>
        get('ir.two', `/api/v1/commitments?asOf=${at}`)
          .expect(200)
          .then((res) => commitmentList.parse(res.body).items);
      const today = await rows(asOf);
      // Every seeded commitment is without a position; a client-directed one says so in its own words.
      for (const row of today.filter((c) => c.id !== fund.commitmentId)) {
        expect(row.positionId).toBeNull();
        expect(row.investmentNumber).toBeNull();
        expect(row.nav).toBeNull();
        expect(row.navDate).toBeNull();
        expect(row.markReason).toBe(row.clientName === null ? 'no_position' : 'client_directed');
        // Without a value nothing but what came back is known of its return.
        expect([row.tvpi, row.irr, row.irrFlag]).toEqual([null, null, 'no_valuation']);
        expect(row.dpi === null).toBe(row.called === null);
      }
      expect(today.some((c) => c.markReason === 'client_directed')).toBe(true);
      expect(today.some((c) => c.markReason === 'no_position')).toBe(true);
      // Before the first Locked mark the position is there and its value is not: never the next mark.
      const early = (await rows('2024-05-31')).find((c) => c.id === fund.commitmentId);
      expect(early).toMatchObject({
        positionId: fund.positionId,
        nav: null,
        navDate: null,
        markReason: 'no_locked_mark',
        called: '6000000',
      });
      // A quarter with no mark of its own carries the latest Locked one before it, with the
      // 5,000,000.00 called and without the 1,760,000.00 received since (docs/08 section 2).
      const carried = (await rows('2024-12-31')).find((c) => c.id === fund.commitmentId);
      expect(carried).toMatchObject({
        nav: '16960000',
        navDate: '2024-06-30',
        reported: { amount: '13720000', paidInSince: '5000000', receivedSince: '1760000' },
        markReason: null,
      });
    });
  });

  describe("its notices are its commitment's", () => {
    it('the capital notices asked for by the position are the notices keyed by its commitment', async () => {
      const notices = async (investmentId: string) =>
        capitalNoticePage.parse(
          (
            await get(
              'deal.three',
              `/api/v1/capital-notices?investmentId=${investmentId}&limit=50&asOf=${asOf}`,
            ).expect(200)
          ).body,
        ).items;
      expect(await notices(fund.positionId)).toEqual([]);
      // A call of the fund, keyed by the commitment alone as every notice of a fund is.
      const [written] = await h.runtime.db.query<{ id: string }>(
        `insert into mon.capital_notice (notice_type, vehicle_id, commitment_id, issue_date, due_date, amount, state)
         values ('notice_type.capital_call', $1, $2, '2025-06-16', '2025-06-27', '1750000.00', 'Received')
         returning id`,
        [fund.vehicleId, fund.commitmentId],
      );
      const listed = await notices(fund.positionId);
      expect(listed).toHaveLength(1);
      expect(listed[0]).toMatchObject({
        id: written!.id,
        noticeType: 'notice_type.capital_call',
        investmentId: null,
        commitmentId: fund.commitmentId,
        sponsorFundName: C.fund.name,
        amount: '1750000.00',
        dueDate: '2025-06-27',
      });
      // No other position lists it: a company's position lists the notices keyed by itself only.
      const company = h.dataset.investments.find(
        (i) => i.dealType === 'deal_type.co_invest_equity',
      )!;
      const others = await notices(company.id);
      expect(others.map((n) => n.id)).not.toContain(written!.id);
      for (const n of others) expect(n.investmentId).toBe(company.id);
    });
  });

  describe('readers that count a fund position', () => {
    it('the Positions list', () => {
      expect(after.positions).toHaveLength(before.positions.length + 1);
      const row = after.positions.find((p) => p.id === fund.positionId);
      expect(row).toMatchObject({
        investmentNumber: fund.investmentNumber,
        dealType: FUND_TYPE,
        vehicleId: fund.vehicleId,
        sponsorId: fund.sponsorId,
        isActive: true,
        invested: C.paidIn,
        nav: C.nav,
        commitmentId: fund.commitmentId,
        fundStrategy: C.fund.strategy,
      });
      // No other position is a fund's: the two fields are null for a company and for a loan.
      for (const p of after.positions.filter((x) => x.id !== fund.positionId)) {
        expect(p.commitmentId).toBeNull();
        expect(p.fundStrategy).toBeNull();
      }
    });

    it("the pooled metrics of its vehicle, the vehicle's NAV series and its fund commitments table", () => {
      const was = before.vehicle;
      const is = after.vehicle;
      expect(is.metrics.count).toBe(was.metrics.count + 1);
      movedBy(was.metrics.invested, is.metrics.invested, C.paidIn);
      movedBy(was.metrics.distributions, is.metrics.distributions, C.distributed);
      movedBy(was.metrics.nav, is.metrics.nav, C.nav);
      expect(is.positions.map((p) => p.investmentNumber)).toContain(fund.investmentNumber);
      expect(is.fundCommitments.find((c) => c.id === fund.commitmentId)).toMatchObject({
        nav: C.nav,
        positionId: fund.positionId,
      });
      // Each quarter end carries the position at its latest Locked mark for that quarter or an
      // earlier one, brought to the quarter end by the cash since: 5,000,000.00 called and
      // 310,000.00 received in September 2024, 1,450,000.00 received in December. The quarter it
      // was held with no mark yet has no NAV, never a partial sum.
      const carried: Record<string, string | null> = {
        '2023-12-31': '0',
        '2024-03-31': null,
        '2024-06-30': '13720000',
        '2024-09-30': '18410000',
        '2024-12-31': '16960000',
        '2025-03-31': '22420000',
        '2025-06-30': C.nav,
      };
      for (const [periodEnd, by] of Object.entries(carried)) {
        const point = (v: VehicleDetail) => v.navSeries.find((p) => p.periodEnd === periodEnd)!;
        if (by === null) expect(point(is).value).toBeNull();
        else movedBy(point(was).value, point(is).value, by);
      }
    });

    it("a client's share of that vehicle", () => {
      const share = (list: ClientList, client: string) =>
        list.items
          .find((c) => c.name === client)!
          .vehicles.find((v) => v.vehicleId === fund.vehicleId)!;
      // 60% and 40% of the position, by each client's ownership of the vehicle.
      for (const [client, invested, nav] of [
        ['Client Alpha Pension', '14100000', '13308000'],
        ['Client Beta Endowment', '9400000', '8872000'],
      ] as const) {
        movedBy(
          share(before.clients, client).invested,
          share(after.clients, client).invested,
          invested,
        );
        movedBy(share(before.clients, client).nav, share(after.clients, client).nav, nav);
      }
    });

    it('the analytics summary: pooled figures and exposure by deal type, vehicle, sponsor and entry year', () => {
      const was = before.analytics;
      const is = after.analytics;
      expect(is.active.count).toBe(was.active.count + 1);
      expect(is.totals.count).toBe(was.totals.count + 1);
      movedBy(was.active.invested, is.active.invested, C.paidIn);
      movedBy(was.active.distributions, is.active.distributions, C.distributed);
      movedBy(was.active.nav, is.active.nav, C.nav);
      expect(bucketOf(was.exposures.dealType, FUND_TYPE)).toBeUndefined();
      expect(bucketOf(is.exposures.dealType, FUND_TYPE)).toMatchObject({
        label: 'Fund commitment',
        count: 1,
        invested: C.paidIn,
        nav: C.nav,
      });
      movedBy(
        bucketOf(was.exposures.vehicle, fund.vehicleId)!.nav,
        bucketOf(is.exposures.vehicle, fund.vehicleId)!.nav,
        C.nav,
      );
      expect(bucketOf(is.exposures.sponsor, fund.sponsorId)).toMatchObject({
        label: C.manager.name,
        count: 1,
        nav: C.nav,
      });
      movedBy(
        bucketOf(was.exposures.vintage, '2024')!.nav,
        bucketOf(is.exposures.vintage, '2024')!.nav,
        C.nav,
      );
      // The stacked chart: the credit vehicle gains a segment of the fund commitment's deal type.
      const segments = is.exposures.vehicleByDealType.find(
        (v) => v.key === fund.vehicleId,
      )!.segments;
      expect(bucketOf(segments, FUND_TYPE)).toMatchObject({ count: 1, nav: C.nav });
    });

    it('the NAV series', () => {
      const point = (s: AnalyticsSummary, periodEnd: string) =>
        s.navSeries.find((p) => p.periodEnd === periodEnd)!;
      movedBy(point(before.analytics, asOf).value, point(after.analytics, asOf).value, C.nav);
      movedBy(
        point(before.analytics, '2025-03-31').value,
        point(after.analytics, '2025-03-31').value,
        '22420000',
      );
      // Held from March 2024 with no Locked mark until June: that quarter's NAV is not calculable.
      expect(point(before.analytics, '2024-03-31').value).not.toBeNull();
      expect(point(after.analytics, '2024-03-31').value).toBeNull();
    });

    it('the largest positions', async () => {
      // It ranks just outside the configured ten, so the list is asked for one long enough to hold it.
      const ranked = after.positions
        .filter((p) => p.isActive && p.nav !== null)
        .sort((a, b) => D(b.nav!).comparedTo(a.nav!));
      const rank = ranked.findIndex((p) => p.id === fund.positionId) + 1;
      expect(rank).toBeGreaterThan(0);
      const top = await withSetting(
        'analytics',
        'topPositions',
        rank,
        async () =>
          analyticsSummary.parse(
            (await get('deal.three', `/api/v1/analytics/summary?asOf=${asOf}`).expect(200)).body,
          ).topPositions,
      );
      expect(top).toHaveLength(rank);
      expect(top.at(-1)).toMatchObject({ investmentNumber: fund.investmentNumber, nav: C.nav });
      expect(top.at(-1)!.navShare).toBe(toDecimalString(D(C.nav).div(after.analytics.active.nav!)));
    });

    it('the weekly report: its totals, its vehicle rows and its movers', async () => {
      expect(after.weekly.summary.count).toBe(before.weekly.summary.count + 1);
      movedBy(before.weekly.summary.nav, after.weekly.summary.nav, C.nav);
      const row = (w: WeeklyReport) => w.byVehicle.find((v) => v.vehicleId === fund.vehicleId)!;
      expect(row(after.weekly).count).toBe(row(before.weekly).count + 1);
      movedBy(row(before.weekly).nav, row(after.weekly).nav, C.nav);
      movedBy(row(before.weekly).invested, row(after.weekly).invested, C.paidIn);
      // Its move on the quarter is small, so every mover is asked for: it is among them.
      const movers = await withSetting(
        'reporting',
        'weeklyMoversCount',
        100,
        async () =>
          weeklyReport.parse(
            (await get('deal.three', `/api/v1/reports/weekly?asOf=${asOf}`).expect(200)).body,
          ).movers,
      );
      expect(movers.find((m) => m.investmentId === fund.positionId)).toMatchObject({
        periodEnd: asOf,
        priorFairValue: '22420000.00',
        fairValue: '22180000.00',
        // 22,180,000 / 22,420,000 - 1.
        changePct: '-0.0107047279',
      });
    });

    it("the lines of a client's reporting package", async () => {
      const client = h.dataset.clients.find((c) => c.name === 'Client Alpha Pension')!;
      const started = reportPackageDetail.parse(
        (
          await post(
            'ir.one',
            '/api/v1/report-packages',
            { clientId: client.id, periodEnd: asOf, asOf, basis: 'gross', label: 'preliminary' },
            'fund-position-package-1',
          ).expect(201)
        ).body,
      );
      const generated = reportPackageDetail.parse(
        (
          await post(
            'ir.one',
            `/api/v1/report-packages/${started.id}/commands`,
            { command: 'generate' },
            'fund-position-package-2',
          ).expect(200)
        ).body,
      );
      // The quarter of the position: it opens at the March mark, pays out 1,100,000.00 and closes at June's.
      expect(generated.content?.lines.find((l) => l.ref === fund.investmentNumber)).toMatchObject({
        enteredInPeriod: false,
        beginNav: '22420000',
        contributions: '0',
        distributions: '1100000',
        gainLoss: '860000',
        endNav: C.nav,
        endNavPeriodEnd: asOf,
      });
    });

    it('the valuation board, and the positions with a missing mark', async () => {
      const marks = valuationPage.parse(
        (
          await get(
            'deal.three',
            `/api/v1/valuations?investmentId=${fund.positionId}&limit=50&asOf=${asOf}`,
          ).expect(200)
        ).body,
      ).items;
      expect(marks.map((m) => [m.periodEnd, m.state, m.dealType])).toEqual(
        [...C.marks].reverse().map((m) => [m.periodEnd, 'Locked', FUND_TYPE]),
      );
      expect(marks[0]).toMatchObject({ priorFairValue: '22420000.00', changePct: '-0.0107047279' });
      // The board lists a position with no mark for the quarter from the Positions list: held in
      // March 2024, no Locked mark by then, so it is there with no NAV.
      const held = investmentPage.parse(
        (await get('deal.three', '/api/v1/investments?limit=200&asOf=2024-03-31').expect(200)).body,
      ).items;
      expect(held.find((p) => p.id === fund.positionId)).toMatchObject({
        isActive: true,
        nav: null,
        navDate: null,
        irrFlag: 'no_valuation',
      });
    });

    it('the watchlist', async () => {
      // Clear today. On Dec 31, 2024 the September quarter was the one due, and its newest mark
      // was for June: a fund commitment owes a value every quarter, and no figures of a company.
      expect(after.watchClear).toBe(before.watchClear + 1);
      const stale = watchlist.parse(
        (await get('deal.three', '/api/v1/monitoring/watchlist?asOf=2024-12-31').expect(200)).body,
      );
      const item = stale.items.find((i) => i.investmentId === fund.positionId);
      expect(item?.dealType).toBe(FUND_TYPE);
      expect(item?.flags.map((f) => f.code)).toEqual(['stale_valuation']);
    });

    it('the monitoring board', async () => {
      expect(after.boardRows).toBe(before.boardRows + 1);
      const board = monitoringBoard.parse(
        (await get('deal.three', `/api/v1/monitoring/board?asOf=${asOf}`).expect(200)).body,
      );
      expect(board.rows.find((r) => r.investmentId === fund.positionId)).toMatchObject({
        investmentNumber: fund.investmentNumber,
        dealType: FUND_TYPE,
        sponsorFundName: C.fund.name,
        periodEnd: asOf,
      });
    });

    it('the sponsor page of its manager', async () => {
      const manager = sponsorDetail.parse(
        (await get('deal.three', `/api/v1/sponsors/${fund.sponsorId}?asOf=${asOf}`).expect(200))
          .body,
      );
      expect(manager.metrics).toMatchObject({
        count: 1,
        invested: C.paidIn,
        distributions: C.distributed,
        nav: C.nav,
      });
      expect(manager.positions.map((p) => p.investmentNumber)).toEqual([fund.investmentNumber]);
      expect(manager.commitments).toHaveLength(1);
      expect(manager.commitments[0]).toMatchObject({ id: fund.commitmentId, nav: C.nav });
      expect(manager.funds[0]).toMatchObject({ ourPositions: 1, ourCommitment: C.committed });
    });
  });

  describe('readers that leave a fund position out', () => {
    it('value creation and the entry metrics', async () => {
      expect(after.valueCreationRows).toBe(before.valueCreationRows);
      const book = valueCreation.parse(
        (await get('deal.three', `/api/v1/analytics/value-creation?asOf=${asOf}`).expect(200)).body,
      );
      expect(book.positions.some((p) => p.id === fund.positionId)).toBe(false);
      expect(book.leftOut.find((l) => l.dealType === FUND_TYPE)).toMatchObject({ count: 1 });
    });

    it('the map: the company that stands for the fund has no head office', () => {
      const row = after.positions.find((p) => p.id === fund.positionId)!;
      expect(row.hq).toBeNull();
      expect(row.sector).toBeNull();
      expect(row.geography).toBeNull();
    });

    it('the base case: none can be recorded for it', async () => {
      const read = underwritingRead.parse(
        (await get('deal.three', `/api/v1/investments/${fund.positionId}/underwriting`).expect(200))
          .body,
      );
      expect(read.form).toBeNull();
      expect(read.versions).toEqual([]);
      expect(read.comparison).toBeNull();
    });

    it('the quarterly report rows of the tracker', async () => {
      await post('ops.one', '/api/v1/expected-documents/generate', { periodEnd: asOf }).expect(201);
      const rows = expectedDocumentPage.parse(
        (
          await get(
            'deal.three',
            `/api/v1/expected-documents?limit=200&periodEnd=${asOf}&asOf=${asOf}`,
          ).expect(200)
        ).body,
      ).items;
      // An equity position of the quarter waits for a report; the fund position waits for the
      // account of its commitment, once.
      expect(rows.some((r) => r.docType === 'doc_type.quarterly_financials')).toBe(true);
      expect(
        rows.filter(
          (r) =>
            r.investmentId === fund.positionId && r.docType === 'doc_type.quarterly_financials',
        ),
      ).toEqual([]);
      expect(
        rows.filter(
          (r) =>
            r.investmentId === fund.positionId &&
            r.docType === 'doc_type.capital_account_statement',
        ),
      ).toHaveLength(1);
    });

    it('the accounting import: a row for it is refused in words (XREF-05)', async () => {
      const csv = [
        'InvestmentNumber,CompanyName,PeriodEnd,RevenueLTM,EBITDALTM,EnterpriseValue,NetDebt,FairValue',
        `${fund.investmentNumber},${C.fund.name},${asOf},50000000.00,9000000.00,90000000.00,20000000.00,`,
      ].join('\n');
      const staged = intakeImportResult.parse(
        (
          await post('ops.one', '/api/v1/intake/accounting', {
            fileName: 'accounting-fund-position.csv',
            csv: `${csv}\n`,
          }).expect(201)
        ).body,
      );
      // The importer is outside no wall of this position, so the row is shown with its finding.
      const [row] = staged.rows;
      expect(row?.status).toBe('flagged');
      expect(row?.findings.find((f) => f.ruleId === 'XREF-05')).toMatchObject({
        severity: 'error',
        message: fundPositionRefusal(fund.investmentNumber),
      });
    });

    it('the weekly values intake: a value for it is never typed in (WK-XREF-05)', async () => {
      const valuations = async (): Promise<number> =>
        (
          await h.runtime.db.query<{ n: number }>(
            'select count(*)::int as n from mon.valuation where investment_id = $1',
            [fund.positionId],
          )
        )[0]!.n;
      const marks = await valuations();
      const csv = [
        'InvestmentNumber,CompanyName,ReportDate,ReportedValue',
        `${fund.investmentNumber},${C.fund.name},2025-06-27,22300000.00`,
      ].join('\n');
      const staged = weeklyImportResult.parse(
        (
          await post('ops.one', '/api/v1/intake/weekly', {
            fileName: 'weekly-fund-position.csv',
            csv: `${csv}\n`,
          }).expect(201)
        ).body,
      );
      const [row] = staged.rows;
      expect(row?.status).toBe('flagged');
      expect(row?.findings.map((f) => [f.ruleId, f.severity, f.message])).toEqual([
        ['WK-XREF-05', 'error', fundPositionRefusal(fund.investmentNumber)],
      ]);
      // Approval takes validated rows only, so the deal team's approve finds nothing to do and
      // the flagged row opens no Draft valuation.
      const approved = weeklyFileDetail.parse(
        (
          await post('deal.three', `/api/v1/intake/weekly/files/${staged.id}/commands`, {
            command: 'approve',
          }).expect(200)
        ).body,
      );
      expect(approved.counts.promoted).toBe(0);
      expect(approved.rows.map((r) => r.status)).toEqual(['flagged']);
      expect(await valuations()).toBe(marks);
    });

    it('the data health count of positions with stale quarterly figures', () => {
      // One more position is held, and it is not one whose quarterly figures can go stale.
      expect(after.health.activeInvestments).toBe(before.health.activeInvestments + 1);
      expect(after.health.staleInvestments).toBe(before.health.staleInvestments);
    });
  });

  describe('exposure by sector and by geography', () => {
    it('carry its NAV in one bucket, "Fund commitments", never spread and never as "Not recorded"', () => {
      for (const cut of ['sector', 'geography'] as const) {
        const was = before.analytics.exposures[cut];
        const is = after.analytics.exposures[cut];
        expect(bucketOf(was, 'fund_commitments')).toBeUndefined();
        expect(bucketOf(is, 'fund_commitments')).toEqual({
          key: 'fund_commitments',
          label: 'Fund commitments',
          count: 1,
          invested: C.paidIn,
          nav: C.nav,
          navShare: toDecimalString(D(C.nav).div(after.analytics.active.nav!)),
          withoutValue: 0,
          withoutPayments: 0,
        });
        // Every other bucket holds what it held; only its share of the larger total moved.
        expect(bucketOf(is, 'unknown')).toEqual(bucketOf(was, 'unknown'));
        expect(
          is.filter((b) => b.key !== 'fund_commitments').map((b) => [b.key, b.count, b.nav]),
        ).toEqual(was.map((b) => [b.key, b.count, b.nav]));
      }
    });
  });

  // Before the tests below, which write payments to the position and leave them.
  describe('a fund position sold by the date', () => {
    it("is worth what is still owed for it, on its own page and on its commitment's row alike", async () => {
      const row = async (at: string) =>
        commitmentList
          .parse((await get('deal.three', `/api/v1/commitments?asOf=${at}`).expect(200)).body)
          .items.find((c) => c.id === fund.commitmentId);
      const page = async (at: string) =>
        investmentDetail.parse(
          (await get('deal.three', `/api/v1/investments/${fund.positionId}?asOf=${at}`).expect(200))
            .body,
        );
      const sell = (day: string | null) =>
        h.runtime.db.query(
          'update core.investment set exit_date = $2, is_active = $3 where id = $1',
          [fund.positionId, day, day === null],
        );
      const both = async (at: string, figures: Record<string, unknown>): Promise<void> => {
        const position = await page(at);
        expect(position).toMatchObject(figures);
        expect(await row(at)).toMatchObject({
          positionId: fund.positionId,
          nav: position.nav,
          navDate: position.navDate,
          markReason: null,
          payments: position.payments,
        });
      };
      try {
        await sell('2025-06-20');
        // The June mark is dated after the sale: it says what is still owed.
        await both(asOf, { isActive: false, nav: C.nav, navDate: asOf });
        // Before it the mark of March stands, less the 1,100,000.00 received on June 27.
        await both('2025-06-29', { isActive: false, nav: '21320000', navDate: '2025-03-31' });
        // The day before the sale it is held, at the latest Locked mark by then.
        await both('2025-06-19', { isActive: true, nav: '22420000', navDate: '2025-03-31' });

        // Sold in July 2024 with 310,000.00 received in the 106 days since. The values of later
        // quarters say that something was still owed, so the last one before the sale stands.
        await sell('2024-07-01');
        await both('2024-10-15', { isActive: false, nav: '18410000', navDate: '2024-06-30' });

        // Sold the day after its last value, with nothing received or said in the 106 days since:
        // it holds nothing, and what the sale brought is missing. What was called stays known, and
        // with it what may still be.
        await sell('2025-07-01');
        const at = '2025-10-15';
        await both(at, {
          isActive: false,
          nav: '0',
          navDate: null,
          payments: 'missing',
          invested: C.paidIn,
          distributions: null,
          grossMoic: null,
          irrFlag: 'payments_missing',
        });
        expect(await row(at)).toMatchObject({
          called: C.paidIn,
          distributed: null,
          unfunded: C.unfunded,
          tvpi: null,
          irrFlag: 'payments_missing',
        });
      } finally {
        await sell(null);
      }
    });
  });

  describe("one reader of a position's flows", () => {
    it('counts a flow keyed both by the position and by its commitment once', async () => {
      await h.runtime.db.query(
        `insert into mon.cash_flow (investment_id, commitment_id, flow_date, flow_type, amount, status)
         values ($1, $2, '2025-06-20', 'flow_type.contribution', '-250000.00', 'record_status.approved')`,
        [fund.positionId, fund.commitmentId],
      );
      const position = investmentDetail.parse(
        (await get('deal.three', `/api/v1/investments/${fund.positionId}?asOf=${asOf}`).expect(200))
          .body,
      );
      // 23,500,000.00 + 250,000.00, not twice the 250,000.00.
      expect(position.invested).toBe('23750000');
      expect(position.cashFlows).toHaveLength(C.flows.length + 1);
      expect(position.cashFlows.filter((f) => f.date === '2025-06-20')).toHaveLength(1);
      // The commitment's own row reads the flows of its position, so the two never disagree.
      const row = commitmentList
        .parse((await get('deal.three', `/api/v1/commitments?asOf=${asOf}`).expect(200)).body)
        .items.find((c) => c.id === fund.commitmentId);
      expect(row).toMatchObject({ called: '23750000', nav: position.nav });
      // A position no commitment names still reads its own flows and no other.
      const loan = h.dataset.investments.find((i) => i.dealType === 'deal_type.private_credit')!;
      const own = h.dataset.cashFlows.filter(
        (f) => f.investmentId === loan.id && f.status === 'record_status.approved',
      );
      const detail = investmentDetail.parse(
        (await get('deal.three', `/api/v1/investments/${loan.id}?asOf=${asOf}`).expect(200)).body,
      );
      expect(detail.cashFlows).toHaveLength(own.filter((f) => f.flowDate <= asOf).length);
    });

    it("a flow keyed by one position and by a commitment that names another is the first position's, and counted once", async () => {
      const page = async (id: string) =>
        investmentDetail.parse(
          (await get('deal.three', `/api/v1/investments/${id}?asOf=${asOf}`).expect(200)).body,
        );
      const company = h.dataset.investments.find(
        (i) => i.dealType === 'deal_type.co_invest_equity' && i.entryDate <= '2025-06-01',
      )!;
      const was = { fund: await page(fund.positionId), company: await page(company.id) };
      await h.runtime.db.query(
        `insert into mon.cash_flow (investment_id, commitment_id, flow_date, flow_type, amount, status)
         values ($1, $2, '2025-06-24', 'flow_type.contribution', '-125000.00', 'record_status.approved')`,
        [company.id, fund.commitmentId],
      );
      const is = { fund: await page(fund.positionId), company: await page(company.id) };
      // The row is keyed by the company's position: it is that position's, as the read policy
      // takes it, and neither the fund position nor the commitment's own row counts it.
      movedBy(was.company.invested, is.company.invested, '125000');
      expect(is.company.cashFlows).toHaveLength(was.company.cashFlows.length + 1);
      expect(is.fund.invested).toBe(was.fund.invested);
      expect(is.fund.cashFlows).toEqual(was.fund.cashFlows);
    });

    it('lists the flows of one day in one order, whatever order they were written in', async () => {
      // Written last id first: the list is by date, then by id, so two reads never differ.
      for (const [id, amount] of [
        ['ffffffff-0000-4000-8000-000000000001', '1.00'],
        ['00000000-0000-4000-8000-000000000001', '2.00'],
      ] as const)
        await h.runtime.db.query(
          `insert into mon.cash_flow (id, commitment_id, flow_date, flow_type, amount, status)
           values ($1, $2, '2025-06-25', 'flow_type.distribution', $3, 'record_status.approved')`,
          [id, fund.commitmentId, amount],
        );
      const position = investmentDetail.parse(
        (await get('deal.three', `/api/v1/investments/${fund.positionId}?asOf=${asOf}`).expect(200))
          .body,
      );
      expect(
        position.cashFlows.filter((f) => f.date === '2025-06-25').map((f) => f.amount),
      ).toEqual(['2.00', '1.00']);
    });
  });
});
