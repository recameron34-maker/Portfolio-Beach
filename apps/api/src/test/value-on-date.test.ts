import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { D, toDecimalString } from '@pb/calc';
import {
  analyticsSummary,
  commitmentList,
  investmentDetail,
  investmentPage,
  sponsorDetail,
  underwritingRead,
  valueCreation,
  vehicleDetail,
  watchlist,
  weeklyReport,
} from '@pb/contracts';
import { CREDIT_FUND_CASE, MARKS_BEFORE_AS_OF, writeCreditFundCase } from './credit-fund-case.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * A position's value and its cash are on one date (docs/08 section 2, decision 0042), whichever
 * page is asked. Money is moved between the March marks and the June ones and every reader that
 * shows a value, a multiple or a rate is asked before and after: what came back leaves the value
 * and joins what was received, a call joins both what was paid in and the value, and neither
 * moves a gain or a rate.
 */

/** After the March marks of the seeded book and before the June ones. */
const BETWEEN_MARKS = '2025-06-15';

interface Figures {
  invested: string | null;
  distributions: string | null;
  nav: string | null;
  grossMoic: string | null;
  grossIrr?: string | null;
  irrFlag?: string | null;
}

describe('money that moves after the last mark (docs/08 section 2)', () => {
  let h: Harness;

  const get = async (path: string): Promise<unknown> =>
    (
      await h
        .http()
        .get(path)
        .set('authorization', h.as('deal.three'))
        .set('x-request-id', 'req-value-on-date')
        .expect(200)
    ).body;
  const idOf = (number: string): string =>
    h.dataset.investments.find((i) => i.investmentNumber === number)!.id;
  /** An approved flow of a position, written as the record holds one. */
  const move = (number: string, date: string, type: string, amount: string): Promise<unknown> =>
    h.runtime.db.query(
      `insert into mon.cash_flow (investment_id, flow_date, flow_type, amount, status)
       values ($1, $2, $3, $4, 'record_status.approved')`,
      [idOf(number), date, `flow_type.${type}`, amount],
    );
  const figures = ({ invested, distributions, nav, grossMoic, ...rest }: Figures): Figures => ({
    invested,
    distributions,
    nav,
    grossMoic,
    ...('grossIrr' in rest ? { grossIrr: rest.grossIrr, irrFlag: rest.irrFlag } : {}),
  });
  /** The figures of a position and of every set that holds it, by the page they are on. */
  const read = async (number: string, asOf: string): Promise<Record<string, Figures>> => {
    const id = idOf(number);
    const at = `asOf=${asOf}`;
    const page = investmentDetail.parse(await get(`/api/v1/investments/${id}?${at}`));
    const grid = investmentPage.parse(await get(`/api/v1/investments?limit=200&${at}`));
    const created = valueCreation.parse(await get(`/api/v1/analytics/value-creation?${at}`));
    const plan = underwritingRead.parse(await get(`/api/v1/investments/${id}/underwriting?${at}`));
    const weekly = weeklyReport.parse(await get(`/api/v1/reports/weekly?${at}`));
    const vehicle = vehicleDetail.parse(await get(`/api/v1/vehicles/${page.vehicleId}?${at}`));
    const sponsor = sponsorDetail.parse(await get(`/api/v1/sponsors/${page.sponsorId}?${at}`));
    const summary = analyticsSummary.parse(await get(`/api/v1/analytics/summary?${at}`));
    const row = created.positions.find((p) => p.id === id)!;
    const cohort = created.cohorts.byEntryMultiple.find((c) => c.key === row.entryMultipleBand)!;
    return {
      page: figures(page),
      grid: figures(grid.items.find((i) => i.id === id)!),
      valueCreation: figures(row),
      plan: figures({ ...figures(page), ...plan.comparison!.returns }),
      weeklyLine: figures(
        weekly.schedule.flatMap((v) => v.lines).find((l) => l.investmentId === id)!,
      ),
      weeklyVehicle: figures(weekly.byVehicle.find((v) => v.vehicleId === page.vehicleId)!),
      weekly: figures(weekly.summary),
      vehicle: figures(vehicle.metrics),
      sponsor: figures(sponsor.metrics),
      cohort: figures(cohort),
      active: figures(summary.active),
      all: figures(summary.totals),
    };
  };
  const plus = (was: string | null, by: string): string | null => toDecimalString(D(was!).plus(by));

  beforeAll(async () => {
    h = await startHarness();
  });
  afterAll(async () => {
    await h.close();
  });

  it('moves money received from the value to what was received on every page, and no multiple or rate', async () => {
    const before = await read('INV-0004', BETWEEN_MARKS);
    await move('INV-0004', '2025-05-20', 'distribution', '3000000.00');
    const after = await read('INV-0004', BETWEEN_MARKS);
    for (const [page, was] of Object.entries(before)) {
      expect(was.grossMoic, page).not.toBeNull();
      expect(after[page], page).toEqual({
        ...was,
        distributions: plus(was.distributions, '3000000'),
        nav: plus(was.nav, '-3000000'),
      });
    }
  });

  it('adds a call to what was paid in and to the value on every page, and no gain or rate', async () => {
    const gain = (f: Figures): string =>
      D(f.nav!).plus(f.distributions!).minus(f.invested!).toString();
    const before = await read('INV-0004', BETWEEN_MARKS);
    await move('INV-0004', '2025-06-02', 'contribution', '-1250000.00');
    const after = await read('INV-0004', BETWEEN_MARKS);
    for (const [page, was] of Object.entries(before)) {
      const is = after[page]!;
      expect([is.invested, is.nav], page).toEqual([
        plus(was.invested, '1250000'),
        plus(was.nav, '1250000'),
      ]);
      expect(gain(is), page).toBe(gain(was));
      expect([is.grossIrr, is.irrFlag], page).toEqual([was.grossIrr, was.irrFlag]);
    }
  });

  it('says what the value rests on: the mark, its date and what moved since', async () => {
    const mark = h.dataset.valuations.find(
      (v) =>
        v.investmentId === idOf('INV-0004') && v.state === 'Locked' && v.periodEnd === '2025-03-31',
    )!;
    const at = `asOf=${BETWEEN_MARKS}`;
    const page = investmentDetail.parse(await get(`/api/v1/investments/${idOf('INV-0004')}?${at}`));
    const reported = {
      amount: toDecimalString(D(mark.fairValue)),
      date: '2025-03-31',
      countedFrom: '2025-03-31',
      paidInSince: '1250000',
      receivedSince: '3000000',
      usedUp: false,
    };
    expect(page).toMatchObject({ navDate: '2025-03-31', reported });
    expect(page.nav).toBe(plus(mark.fairValue, '-1750000'));
    const created = valueCreation.parse(await get(`/api/v1/analytics/value-creation?${at}`));
    expect(created.positions.find((p) => p.id === page.id)!.reported).toEqual(reported);
  });

  it("says so in the weekly report's footnotes, with the date its IRRs run to", async () => {
    const footnotes = async (asOf: string): Promise<string[]> =>
      weeklyReport.parse(await get(`/api/v1/reports/weekly?asOf=${asOf}`)).footnotes;
    const notes = await footnotes(BETWEEN_MARKS);
    const { companyName } = investmentDetail.parse(
      await get(`/api/v1/investments/${idOf('INV-0004')}?asOf=${BETWEEN_MARKS}`),
    );
    expect(notes.filter((n) => n.startsWith('INV-0004 '))).toEqual([
      `INV-0004 ${companyName}: NAV is the Locked valuation of $26.9M for Mar 31, 2025, with $1.3M paid in and $3.0M received since.`,
    ]);
    expect(notes).toContain(
      'An IRR runs to the date of the latest Locked valuation behind it, not to Jun 15, 2025.',
    );
    // With the June mark on record there is nothing to say of that position.
    expect((await footnotes(h.dataset.asOf)).filter((n) => n.startsWith('INV-0004 '))).toEqual([]);
  });

  it('says how long the cash flows of an IRR run, not how long the position was held', async () => {
    // First paid on 2024-06-13: held over a year by now, and under one at its March mark.
    const at = `asOf=${BETWEEN_MARKS}`;
    const page = investmentDetail.parse(await get(`/api/v1/investments/${idOf('INV-0015')}?${at}`));
    expect(D(page.holdingPeriodYears!).gte(1)).toBe(true);
    expect(page).toMatchObject({ navDate: '2025-03-31', irrFlag: 'short_period' });
    const { footnotes } = weeklyReport.parse(await get(`/api/v1/reports/weekly?${at}`));
    expect(footnotes.find((n) => n.startsWith('Gross IRR is shown as NM for '))).toContain(
      'INV-0015 (cash flows over less than one year)',
    );
  });

  /** The only position held on 2017-01-10: paid in on 2016-11-06, and valued here for the year end. */
  const YOUNG = { number: 'INV-0018', asOf: '2017-01-10' };

  it('says no pooled rate in the commentary where the report shows none', async () => {
    const approvers = ['ops.two', 'deal.two', 'head.one'].map(
      (externalId) => h.dataset.users.find((u) => u.externalId === externalId)!.id,
    );
    await h.runtime.db.query(
      `insert into mon.valuation (investment_id, period_end, version, method, fair_value, state, lock_hash, prepared_by, deal_team_approved_by, approved_by, approved_at)
       values ($1, '2016-12-31', 1, 'valuation_method.sponsor_mark', '16000000.00', 'Locked', 'hand-built-for-a-test', $2, $3, $4, now())`,
      [idOf(YOUNG.number), ...approvers],
    );
    const report = weeklyReport.parse(await get(`/api/v1/reports/weekly?asOf=${YOUNG.asOf}`));
    expect(report.summary).toMatchObject({ activeInvestments: 1, irrFlag: 'short_period' });
    expect(report.footnotes).toContain(
      'The portfolio gross IRR is shown as NM (cash flows over less than one year).',
    );
    expect(report.commentary.paragraphs.join(' ')).not.toContain('IRR');
  });

  it('dates no IRR by a valuation the cash used up: its rate counts the money alone', async () => {
    await move(YOUNG.number, '2017-01-05', 'distribution', '20000000.00');
    const { footnotes } = weeklyReport.parse(
      await get(`/api/v1/reports/weekly?asOf=${YOUNG.asOf}`),
    );
    expect(footnotes.filter((n) => n.includes('more than it holds, so NAV is zero'))).toHaveLength(
      1,
    );
    expect(footnotes.filter((n) => n.startsWith('An IRR runs to '))).toEqual([]);
  });

  it("shows a fund's value alike on its position's page and on its commitment's row, whichever key a flow carries", async () => {
    const fund = await writeCreditFundCase(h, { marks: MARKS_BEFORE_AS_OF });
    const flow = (key: string, id: string, date: string, type: string, amount: string) =>
      h.runtime.db.query(
        `insert into mon.cash_flow (${key}, flow_date, flow_type, amount, status)
         values ($1, $2, $3, $4, 'record_status.approved')`,
        [id, date, `flow_type.${type}`, amount],
      );
    await flow('commitment_id', fund.commitmentId, '2025-05-12', 'contribution', '-2000000.00');
    await flow('investment_id', fund.positionId, '2025-06-03', 'distribution', '750000.00');
    const at = `asOf=${BETWEEN_MARKS}`;
    const page = investmentDetail.parse(await get(`/api/v1/investments/${fund.positionId}?${at}`));
    // The March mark of 22,420,000.00, a call of 2,000,000.00 and 750,000.00 back.
    expect(page).toMatchObject({
      invested: plus(CREDIT_FUND_CASE.paidIn, '2000000'),
      nav: '23670000',
      navDate: '2025-03-31',
      reported: { amount: '22420000', paidInSince: '2000000', receivedSince: '750000' },
    });
    const vehicle = vehicleDetail.parse(await get(`/api/v1/vehicles/${fund.vehicleId}?${at}`));
    const sponsor = sponsorDetail.parse(await get(`/api/v1/sponsors/${fund.sponsorId}?${at}`));
    const board = commitmentList.parse(await get(`/api/v1/commitments?${at}`));
    for (const [where, rows] of [
      ['commitments', board.items],
      ['vehicle', vehicle.fundCommitments],
      ['sponsor', sponsor.commitments],
    ] as const)
      expect(
        rows.find((c) => c.id === fund.commitmentId),
        where,
      ).toMatchObject({
        called: page.invested,
        distributed: page.distributions,
        nav: page.nav,
        navDate: page.navDate,
        reported: page.reported,
      });
  });

  it('ends the NAV series at the value the tiles show, for a position with no mark for the quarter', async () => {
    // The stale position of the seed: a March mark, none for June.
    await move('INV-0007', '2025-05-20', 'distribution', '2500000.00');
    const asOf = h.dataset.asOf;
    const page = investmentDetail.parse(
      await get(`/api/v1/investments/${idOf('INV-0007')}?asOf=${asOf}`),
    );
    expect(page.reported).toMatchObject({ date: '2025-03-31', receivedSince: '2500000' });
    const vehicle = vehicleDetail.parse(
      await get(`/api/v1/vehicles/${page.vehicleId}?asOf=${asOf}`),
    );
    expect(vehicle.navSeries.at(-1)).toEqual({ periodEnd: asOf, value: vehicle.metrics.nav });
    const summary = analyticsSummary.parse(await get(`/api/v1/analytics/summary?asOf=${asOf}`));
    expect(summary.navSeries.at(-1)).toEqual({ periodEnd: asOf, value: summary.active.nav });
  });

  it('lists a held position the cash used up, for someone to set its exit or value it', async () => {
    const flagsOf = async (): Promise<unknown[]> =>
      watchlist
        .parse(await get(`/api/v1/monitoring/watchlist?asOf=${BETWEEN_MARKS}`))
        .items.filter((i) => i.investmentNumber === 'INV-0012')
        .flatMap((i) => i.flags)
        .filter((f) => f.code === 'value_used_up');
    expect(await flagsOf()).toEqual([]);
    await move('INV-0012', '2025-06-10', 'distribution', '900000000.00');
    const page = investmentDetail.parse(
      await get(`/api/v1/investments/${idOf('INV-0012')}?asOf=${BETWEEN_MARKS}`),
    );
    expect(page).toMatchObject({ isActive: true, nav: '0', reported: { usedUp: true } });
    expect(await flagsOf()).toEqual([
      {
        code: 'value_used_up',
        severity: 'bad',
        message: expect.stringMatching(
          /^Cash received since the Locked valuation for Mar 31, 2025 \(\$900\.0M\) is more than that value and what was paid in since \(\$[\d.]+M\), so no value is left: record the exit, or enter a new valuation$/,
        ) as string,
        value: '900000000',
        threshold: page.reported!.amount,
      },
    ]);
  });
});
