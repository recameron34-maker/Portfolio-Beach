import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { D, FIT_MEASURES, dealFit, median, toDecimalString } from '@pb/calc';
import {
  FIT_MEASURE_KEYS,
  analyticsSummary,
  commitmentList,
  investmentPage,
  opportunityDetail,
  opportunityFit,
  opportunityPage,
  problemDetails,
  sponsorDetail,
} from '@pb/contracts';
import type { OpportunityBoardRow, OpportunityFit } from '@pb/contracts';
import { fitFlagApplies, fundFitFlags } from '@pb/workflows';
import { CREDIT_FUND_CASE, openPositionOf, writeCreditFundCase } from './credit-fund-case.js';
import type { CreditFundCase } from './credit-fund-case.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

const NO_SUCH_ID = '00000000-0000-4000-8000-00000000abcd';
const FUND_TYPE = 'deal_type.primary_fund';

/**
 * Deal fit (docs/08 section 8, decision 0018): GET /opportunities/{id}/fit. The scores are
 * recomputed here from the figures and thresholds the answer carries, and those figures are
 * checked against what the portfolio, analytics and sponsor endpoints say on their own.
 */
describe('deal fit: how an opportunity sits against the portfolio', () => {
  let h: Harness;
  let asOf: string;
  let deals: OpportunityBoardRow[];

  beforeAll(async () => {
    h = await startHarness();
    asOf = h.dataset.asOf;
    deals = opportunityPage.parse(
      (await get('deal.three', '/api/v1/opportunities?limit=200').expect(200)).body,
    ).items;
  });
  afterAll(async () => {
    await h.close();
  });

  const get = (who: string, path: string) =>
    h.http().get(path).set('authorization', h.as(who)).set('x-request-id', 'req-fit');
  const fit = async (who: string, id: string, at = asOf): Promise<OpportunityFit> =>
    opportunityFit.parse(
      (await get(who, `/api/v1/opportunities/${id}/fit?asOf=${at}`).expect(200)).body,
    );

  it('keeps one list of measures in the contract and in the calculation', () => {
    expect([...FIT_MEASURE_KEYS]).toEqual([...FIT_MEASURES]);
  });

  it('answers the seven measures of every deal, each score the rule over the figures it returns', async () => {
    expect(deals.length).toBeGreaterThan(5);
    const configured = (h.runtime.definitions as unknown as { dealFit: Record<string, unknown> })
      .dealFit;
    let scored = 0;
    let unscored = 0;
    for (const deal of deals) {
      const answer = await fit('deal.three', deal.id);
      expect(answer.opportunityId).toBe(deal.id);
      expect(answer.asOf).toBe(asOf);
      expect(answer.measures.map((m) => m.key)).toEqual([...FIT_MEASURE_KEYS]);
      const i = answer.inputs;
      const again = dealFit(
        {
          sponsorTier: i.sponsorTier,
          sponsorMoic: i.sponsorMoic,
          commitment: i.commitment,
          sectorShare: i.sectorShare,
          sectorUnplaced: i.sectorUnplaced,
          sponsorShare: i.sponsorShare,
          geographyShare: i.geographyShare,
          geographyUnplaced: i.geographyUnplaced,
          // A target in another currency is never converted, so it is not compared.
          targetCommitment: i.currency === 'USD' ? i.targetCommitment : null,
          medianPosition: i.medianPosition,
        },
        answer.thresholds,
      );
      expect(answer.measures).toEqual(
        again.map((m) => ({ key: m.key, score: toDecimalString(m.score), missing: m.missing })),
      );
      for (const m of answer.measures) {
        if (m.score === null) unscored += 1;
        else scored += 1;
        expect(m.score === null).toBe(m.missing !== null);
      }
      // The thresholds are the configured ones, as decimal strings.
      expect(Number(answer.thresholds.caps.sector)).toBe(
        (configured.caps as { sector: number }).sector,
      );
      expect(Object.keys(answer.thresholds.tierScores).sort()).toEqual(
        Object.keys(configured.tierScores as object).sort(),
      );
      expect(i.targetCommitment).toBe(deal.targetCommitment);
      expect(i.currency).toBe(deal.currency);
      expect(i.sector).toBe(deal.sector);
      expect(i.geography).toBe(deal.geography);
    }
    expect(scored).toBeGreaterThan(deals.length * 3);
    expect(unscored).toBeGreaterThanOrEqual(0);
  });

  it('takes every figure from the book the caller may see, as the other pages report it', async () => {
    const who = 'deal.three';
    const book = investmentPage.parse(
      (await get(who, `/api/v1/investments?limit=200&asOf=${asOf}`).expect(200)).body,
    ).items;
    const analytics = analyticsSummary.parse(
      (await get(who, `/api/v1/analytics/summary?asOf=${asOf}`).expect(200)).body,
    );
    const commitments = commitmentList.parse(
      (await get(who, `/api/v1/commitments?asOf=${asOf}`).expect(200)).body,
    ).items;
    const shareOf = (
      buckets: { key: string; navShare: string | null }[],
      key: string | null,
    ): string | null => {
      if (key === null) return null;
      const bucket = buckets.find((b) => b.key === key);
      // Nothing held there is a share of zero, when the total itself is known.
      if (bucket === undefined) return buckets.some((b) => b.navShare !== null) ? '0' : null;
      return bucket.navShare;
    };
    let checked = 0;
    for (const deal of deals.slice(0, 6)) {
      const { inputs } = await fit(who, deal.id);
      expect(inputs.sectorShare, `${deal.name} sector`).toBe(
        shareOf(analytics.exposures.sector, deal.sector),
      );
      expect(inputs.geographyShare, `${deal.name} geography`).toBe(
        shareOf(analytics.exposures.geography, deal.geography),
      );
      expect(inputs.sponsorShare, `${deal.name} sponsor`).toBe(
        shareOf(analytics.exposures.sponsor, deal.sponsor.id),
      );
      // Every company of the seeded book has both on record, so no share could be another.
      const { sectorUnplaced, geographyUnplaced } = inputs;
      expect({ sectorUnplaced, geographyUnplaced }).toEqual({
        sectorUnplaced: shareOf(analytics.exposures.sector, 'unknown'),
        geographyUnplaced: shareOf(analytics.exposures.geography, 'unknown'),
      });

      const sponsor = sponsorDetail.parse(
        (await get(who, `/api/v1/sponsors/${deal.sponsor.id}?asOf=${asOf}`).expect(200)).body,
      );
      expect(inputs.sponsorTier).toBe(sponsor.tier);
      expect(inputs.sponsorPositions).toBe(sponsor.positions.length);
      expect(inputs.sponsorMoic).toBe(sponsor.metrics.grossMoic);
      const funds = new Set(sponsor.commitments.map((c) => c.sponsorFundId));
      const expected =
        deal.sponsorFund !== null && funds.has(deal.sponsorFund.id)
          ? 'fund'
          : funds.size > 0
            ? 'otherFund'
            : 'none';
      expect(inputs.commitment, deal.name).toBe(expected);

      // A fund commitment deal is sized against our fund commitments, any other deal against
      // what the held positions of its type have paid in.
      const sizes =
        deal.dealType === FUND_TYPE
          ? commitments.filter((c) => c.positionId !== null).map((c) => c.amount!)
          : book
              .filter((p) => p.isActive && p.dealType === deal.dealType && p.invested !== null)
              .map((p) => p.invested!);
      expect(inputs.comparablePositions).toBe(sizes.length);
      expect(inputs.medianPosition).toBe(toDecimalString(median(sizes)));
      const typical = median(sizes);
      expect(inputs.sizeRatio).toBe(
        deal.targetCommitment === null || deal.currency !== 'USD' || typical === null
          ? null
          : toDecimalString(D(deal.targetCommitment).div(typical)),
      );
      checked += 1;
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('gives a measure no score when its figure is not recorded, and says why', async () => {
    const sponsorId = deals[0]!.sponsor.id;
    const created = opportunityDetail.parse(
      (
        await h
          .http()
          .post('/api/v1/opportunities')
          .set('authorization', h.as('deal.one'))
          .set('x-request-id', 'req-fit-new')
          .set('idempotency-key', 'fit-test-bare-deal-0001')
          .send({
            name: 'Project Bare',
            companyName: 'Bare Holdings',
            sponsorId,
            dealType: 'deal_type.co_invest_equity',
            receivedDate: asOf,
          })
          .expect(201)
      ).body,
    );
    const answer = await fit('deal.one', created.id);
    const missing = Object.fromEntries(answer.measures.map((m) => [m.key, m.missing]));
    expect(missing.sector_room).toBe('no_exposure_figure');
    expect(missing.geography_room).toBe('no_exposure_figure');
    expect(missing.size_fit).toBe('no_target_commitment');
    expect(answer.inputs.sectorShare).toBeNull();
    expect(answer.inputs.geographyShare).toBeNull();
    // With no fund named, a commitment to any fund of the sponsor is "another fund".
    expect(answer.inputs.commitment).not.toBe('fund');
    // What is recorded still scores.
    expect(answer.measures.find((m) => m.key === 'fund_relationship')?.score).not.toBeNull();
  });

  it('reads the book as of the date asked for', async () => {
    const deal = deals[0]!;
    const early = await fit('deal.three', deal.id, '2015-01-01');
    // Before any position existed there is nothing to take a share of or to compare with.
    expect(early.asOf).toBe('2015-01-01');
    expect(early.inputs.sponsorPositions).toBe(0);
    expect(early.inputs.sponsorMoic).toBeNull();
    expect(early.inputs.sectorShare).toBeNull();
    expect(early.inputs.comparablePositions).toBe(0);
    expect(early.inputs.medianPosition).toBeNull();
    const bad = await get('deal.three', `/api/v1/opportunities/${deal.id}/fit?asOf=2025-02-30`);
    expect(bad.status).toBe(400);
  });

  it('answers 404 for a deal the caller cannot see and for one that does not exist', async () => {
    const walledId = h.dataset.scenarios.walled_opportunity?.[0];
    expect(walledId).toBeDefined();
    const member = await get('deal.three', `/api/v1/opportunities/${walledId}/fit`);
    expect([200, 404]).toContain(member.status);
    const visible = new Set(
      opportunityPage
        .parse((await get('viewer.one', '/api/v1/opportunities?limit=200').expect(200)).body)
        .items.map((o) => o.id),
    );
    expect(visible.has(walledId!)).toBe(false);
    const outsider = await get('viewer.one', `/api/v1/opportunities/${walledId}/fit`).expect(404);
    expect(problemDetails.parse(outsider.body).detail).not.toContain(walledId);
    await get('deal.three', `/api/v1/opportunities/${NO_SUCH_ID}/fit`).expect(404);
    await get('deal.three', '/api/v1/opportunities/not-a-uuid/fit').expect(404);
    await h.http().get(`/api/v1/opportunities/${deals[0]!.id}/fit`).expect(401);
  });

  it('refuses to answer without usable thresholds, and names the key', async () => {
    const definitions = h.runtime.definitions as unknown as { dealFit: Record<string, unknown> };
    const original = structuredClone(definitions.dealFit);
    try {
      for (const [key, value, named] of [
        ['caps', { sector: 0, sponsor: 0.2, geography: 0.7 }, 'dealFit.caps'],
        ['size', { low: 2, high: 1, limit: 3 }, 'dealFit.size'],
        ['trackRecord', { zeroAtMoic: 2, fullAtMoic: 2 }, 'dealFit.trackRecord'],
        ['tierScores', { 'sponsor_tier.core': 140 }, 'dealFit.tierScores'],
        ['fundRelationship', undefined, 'dealFit.fundRelationship'],
      ] as const) {
        definitions.dealFit = structuredClone(original);
        if (value === undefined) delete definitions.dealFit[key];
        else definitions.dealFit[key] = value;
        const res = await get('deal.three', `/api/v1/opportunities/${deals[0]!.id}/fit`).expect(
          500,
        );
        expect(problemDetails.parse(res.body).detail, key).toContain(named);
      }
    } finally {
      definitions.dealFit = original;
    }
    await fit('deal.three', deals[0]!.id);
  });

  it('flags a deal in flight by the shared rule over its own fit, and no settled deal', async () => {
    const floors = (
      h.runtime.definitions as unknown as { dealFit: { flagAtOrBelow: Record<string, number> } }
    ).dealFit.flagAtOrBelow;
    const asText = Object.fromEntries(Object.entries(floors).map(([k, v]) => [k, String(v)]));
    let flagged = 0;
    let clear = 0;
    for (const deal of deals) {
      if (!fitFlagApplies(deal.stage)) {
        expect(deal.fitFlags, deal.name).toBeNull();
        continue;
      }
      // No asOf: the board's flag reads the book as of today, as the fit card does by default.
      const answer = opportunityFit.parse(
        (await get('deal.three', `/api/v1/opportunities/${deal.id}/fit`).expect(200)).body,
      );
      expect(deal.fitFlags, deal.name).toEqual(
        fundFitFlags(answer.measures, asText, deal.dealType),
      );
      // A measure with no score is never a flag: a missing input is not a finding.
      for (const key of deal.fitFlags ?? [])
        expect(answer.measures.find((m) => m.key === key)?.score, `${deal.name} ${key}`).not.toBe(
          null,
        );
      if ((deal.fitFlags ?? []).length > 0) flagged += 1;
      else clear += 1;
    }
    // The seed shows both: a deal with a flag and a deal with none.
    expect(flagged).toBeGreaterThan(0);
    expect(clear).toBeGreaterThan(0);
  });

  it('flags only what the reader may see: a walled deal is absent for an outsider, flag and all', async () => {
    const walledId = h.dataset.scenarios.walled_opportunity?.[0];
    expect(walledId).toBeDefined();
    const member = deals.find((d) => d.id === walledId);
    expect(member).toBeDefined();
    expect(member?.fitFlags === null).toBe(!fitFlagApplies(member?.stage ?? ''));
    const outside = opportunityPage.parse(
      (await get('viewer.one', '/api/v1/opportunities?limit=200').expect(200)).body,
    ).items;
    expect(outside.some((d) => d.id === walledId)).toBe(false);
  });

  it('refuses the board without usable flag floors, and names the key', async () => {
    const definitions = h.runtime.definitions as unknown as { dealFit: Record<string, unknown> };
    const original = structuredClone(definitions.dealFit);
    try {
      for (const value of [undefined, { not_a_measure: 0 }, { size_fit: 140 }, { size_fit: 'x' }]) {
        definitions.dealFit = structuredClone(original);
        if (value === undefined) delete definitions.dealFit.flagAtOrBelow;
        else definitions.dealFit.flagAtOrBelow = value;
        const res = await get('deal.three', '/api/v1/opportunities?limit=200').expect(500);
        expect(problemDetails.parse(res.body).detail).toContain('dealFit.flagAtOrBelow');
      }
    } finally {
      definitions.dealFit = original;
    }
    await get('deal.three', '/api/v1/opportunities?limit=200').expect(200);
  });

  it('never turns a money amount into a JS number on the way', async () => {
    const answer = await fit('deal.three', deals[0]!.id);
    for (const m of answer.measures)
      if (m.score !== null) {
        expect(D(m.score).gte(0) && D(m.score).lte(100)).toBe(true);
        expect(m.score).toMatch(/^\d{1,3}(\.\d{1,10})?$/);
      }
  });
});

/**
 * A fund commitment in the fit (docs/08 section 8, decision 0027): a fund position is held NAV
 * like any other, so the three shares count it; and a deal that would be a fund commitment is
 * sized against what we commit to funds, never against what a position has paid in so far.
 */
describe('deal fit with a fund commitment on the book', () => {
  let h: Harness;
  let asOf: string;
  let oysterbed: OpportunityBoardRow;
  let other: OpportunityBoardRow;
  let before: { oysterbed: OpportunityFit; other: OpportunityFit };
  let fund: CreditFundCase;

  const get = (who: string, path: string) =>
    h.http().get(path).set('authorization', h.as(who)).set('x-request-id', 'req-fit-fund');
  const fit = async (id: string): Promise<OpportunityFit> =>
    opportunityFit.parse(
      (await get('deal.three', `/api/v1/opportunities/${id}/fit?asOf=${asOf}`).expect(200)).body,
    );
  const sizeOf = (answer: OpportunityFit) => answer.measures.find((m) => m.key === 'size_fit')!;

  beforeAll(async () => {
    h = await startHarness();
    asOf = h.dataset.asOf;
    const deals = opportunityPage.parse(
      (await get('deal.three', '/api/v1/opportunities?limit=200').expect(200)).body,
    ).items;
    // The seeded fund commitment deal with a target in the book's currency, and an equity deal
    // with a sector, a country and a target of its own.
    oysterbed = deals.find(
      (d) => d.dealType === FUND_TYPE && d.targetCommitment !== null && d.currency === 'USD',
    )!;
    other = deals.find(
      (d) =>
        d.dealType === 'deal_type.co_invest_equity' &&
        d.sector !== null &&
        d.geography !== null &&
        d.targetCommitment !== null &&
        d.currency === 'USD',
    )!;
    expect(oysterbed).toBeDefined();
    expect(other).toBeDefined();
    before = { oysterbed: await fit(oysterbed.id), other: await fit(other.id) };
    fund = await writeCreditFundCase(h);
  });
  afterAll(async () => {
    await h.close();
  });

  it('gives the size of a fund commitment deal no score while no commitment has a position', () => {
    // No seeded commitment has a position, so there is nothing of its kind to set it against.
    expect(before.oysterbed.inputs).toMatchObject({
      targetCommitment: oysterbed.targetCommitment,
      comparablePositions: 0,
      medianPosition: null,
      sizeRatio: null,
    });
    expect(sizeOf(before.oysterbed)).toEqual({
      key: 'size_fit',
      score: null,
      missing: 'no_comparable_position',
    });
  });

  it('sets the size of a fund commitment deal against the median of our fund commitments, not what a fund position has paid in', async () => {
    const after = await fit(oysterbed.id);
    // One pooled commitment with a position: 40,000,000.00 committed, of which 23,500,000.00
    // is paid in. The target is set against the commitment.
    expect(after.inputs.comparablePositions).toBe(1);
    expect(after.inputs.medianPosition).toBe(CREDIT_FUND_CASE.committed);
    expect(after.inputs.sizeRatio).toBe(
      toDecimalString(D(oysterbed.targetCommitment!).div(CREDIT_FUND_CASE.committed)),
    );
    expect(sizeOf(after).missing).toBeNull();
    expect(sizeOf(after).score).not.toBeNull();
  });

  it('still sizes any other deal against what the held positions of its type have paid in', async () => {
    const after = await fit(other.id);
    expect(after.inputs.comparablePositions).toBe(before.other.inputs.comparablePositions);
    expect(after.inputs.medianPosition).toBe(before.other.inputs.medianPosition);
    expect(after.inputs.sizeRatio).toBe(before.other.inputs.sizeRatio);
  });

  it('counts a fund position in the NAV the three shares are taken of', async () => {
    const after = await fit(other.id);
    const analytics = analyticsSummary.parse(
      (await get('deal.three', `/api/v1/analytics/summary?asOf=${asOf}`).expect(200)).body,
    );
    const share = (cut: 'sector' | 'geography' | 'sponsor', key: string): string =>
      analytics.exposures[cut].find((b) => b.key === key)?.navShare ?? '0';
    // The same held NAV as the Exposure tab: the fund position's 22,180,000.00 is in the total,
    // so every share of a company's sector, country and sponsor is smaller than it was.
    expect(after.inputs.sectorShare).toBe(share('sector', other.sector!));
    expect(after.inputs.geographyShare).toBe(share('geography', other.geography!));
    expect(after.inputs.sponsorShare).toBe(share('sponsor', other.sponsor.id));
    for (const key of ['sectorShare', 'geographyShare'] as const) {
      const was = before.other.inputs[key]!;
      expect(D(after.inputs[key]!).lt(was), key).toBe(D(was).gt(0));
    }
    // A deal with the fund's own manager: the manager's share is the fund position's NAV, its
    // pooled MOIC is the position's, and the commitment to this fund is on record.
    const created = opportunityDetail.parse(
      (
        await h
          .http()
          .post('/api/v1/opportunities')
          .set('authorization', h.as('deal.one'))
          .set('x-request-id', 'req-fit-fund-new')
          .set('idempotency-key', 'fit-test-fund-deal-0001')
          .send({
            name: 'Project Glasswort',
            companyName: 'Samphire Direct Lending Fund III',
            sponsorId: fund.sponsorId,
            sponsorFundId: fund.sponsorFundId,
            dealType: FUND_TYPE,
            receivedDate: asOf,
            targetCommitment: '20000000.00',
          })
          .expect(201)
      ).body,
    );
    const withManager = await fit(created.id);
    expect(withManager.inputs.sponsorShare).toBe(share('sponsor', fund.sponsorId));
    expect(D(withManager.inputs.sponsorShare!).gt(0)).toBe(true);
    expect(withManager.inputs.sponsorPositions).toBe(1);
    expect(withManager.inputs.commitment).toBe('fund');
    // (3,315,000 + 22,180,000) / 23,500,000.
    expect(withManager.inputs.sponsorMoic).toBe('1.084893617');
  });

  it('takes the median over every pooled commitment with a position, and over no other', async () => {
    // A commitment with no position is not one of them, whatever its amount.
    const second = '6c1d9a52-3f0e-4b7a-8d15-2e9b40c7a1f1';
    const vehicle = h.dataset.vehicles.find((v) => v.id !== fund.vehicleId)!;
    await h.runtime.db.query(
      `insert into core.commitment (id, vehicle_id, sponsor_fund_id, amount, commitment_date)
       values ($1, $2, $3, '10000000.00', '2024-03-15')`,
      [second, vehicle.id, fund.sponsorFundId],
    );
    expect((await fit(oysterbed.id)).inputs.medianPosition).toBe(CREDIT_FUND_CASE.committed);
    // With its position opened it is the second: the median is (40,000,000 + 10,000,000) / 2.
    await openPositionOf(h, second, '2024-03-15');
    const two = await fit(oysterbed.id);
    expect(two.inputs.comparablePositions).toBe(2);
    expect(two.inputs.medianPosition).toBe('25000000');
    expect(two.inputs.sizeRatio).toBe(
      toDecimalString(D(oysterbed.targetCommitment!).div('25000000')),
    );
  });
});
