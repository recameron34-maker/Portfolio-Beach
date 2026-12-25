import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { investmentDetail, problemDetails } from '@pb/contracts';
import type { InvestmentDetail, OpportunityDetail } from '@pb/contracts';
import type { Response } from 'supertest';
import { CAST, dealKit } from './deal-kit.js';
import type { DealKit, NewDeal } from './deal-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * What a deal becomes when it closes (docs/18 section 4): one position for each vehicle that
 * received something of it, and for a deal into a fund the vehicle's commitment with it. Every
 * test walks its own deal, so none depends on another.
 */
describe('a closed deal and the positions it became (docs/18 section 4)', () => {
  let h: Harness;
  let kit: DealKit;
  beforeAll(async () => {
    h = await startHarness();
    kit = dealKit(h);
  });
  afterAll(async () => {
    await h.close();
  });

  const refusal = (res: Response, status = 422): string => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return problemDetails.parse(res.body).detail ?? '';
  };
  const position = async (who: string, id: string | null): Promise<InvestmentDetail> => {
    const res = await kit.send(who, 'get', `/api/v1/investments/${id}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return investmentDetail.parse(res.body);
  };
  const audits = (action: string, requestId: string) =>
    h.runtime.db.query<{ entity_id: string; details: Record<string, unknown> }>(
      'select entity_id, details from audit.event where action = $1 and request_id = $2 order by id',
      [action, requestId],
    );
  /** The co-invest fund, the CV fund and the vehicle with several clients, by the first letter of their names. */
  const vehicle = (type: string) =>
    h.dataset.vehicles.find((v) => v.vehicleType === `vehicle_type.${type}`)!;
  const aDeal = (label: string): NewDeal => {
    const fund = h.dataset.sponsorFunds.find((f) => f.strategy !== 'strategy.credit')!;
    return {
      name: `Project ${label}`,
      companyName: `${label} Holdings Co`,
      sponsorId: fund.sponsorId,
      sponsorFundId: fund.id,
      dealType: 'deal_type.co_invest_equity',
      sector: 'sector.software',
    };
  };

  describe('a deal into a company', () => {
    it('becomes a position in each vehicle that received something, and none in one that received nothing', async () => {
      const [a, b, c] = [vehicle('co_invest'), vehicle('cv'), vehicle('primary_program')];
      const closed = await kit.closed(
        aDeal('Breakwater'),
        [
          { vehicleId: a.id, received: '4000000.00' },
          { vehicleId: b.id, received: '9000000.00' },
          { vehicleId: c.id, received: '0.00' },
        ],
        'req-two-vehicles',
      );

      expect(closed.stage).toBe('Closed');
      const inOrder = [a, b].sort((x, y) => (x.name < y.name ? -1 : 1));
      expect(closed.positions.map((p) => [p.vehicle, p.amount, p.commitmentId])).toEqual(
        inOrder.map((v) => [
          { id: v.id, name: v.name },
          v.id === a.id ? '4000000.00' : '9000000.00',
          null,
        ]),
      );
      const [first, second] = closed.positions.map((p) => p.investmentNumber);
      expect(Number(second!.slice(4))).toBe(Number(first!.slice(4)) + 1);
      // The deal and its closing name the largest.
      const largest = closed.positions.find((p) => p.vehicle.id === b.id)!;
      expect(closed.investmentId).toBe(largest.investmentId);

      const opened = await Promise.all(
        closed.positions.map((p) => position('ops.one', p.investmentId)),
      );
      expect(new Set(opened.map((p) => p.companyId)).size).toBe(1);
      for (const [i, p] of opened.entries())
        expect(p).toMatchObject({
          companyName: 'Breakwater Holdings Co',
          vehicleId: inOrder[i]!.id,
          entryDate: h.dataset.asOf,
          isActive: true,
          invested: null,
          nav: null,
        });

      const created = await audits('investment.create', 'req-two-vehicles');
      expect(created.map((e) => e.entity_id)).toEqual(closed.positions.map((p) => p.investmentId));
      expect(created.map((e) => e.details.portfolioCompanyCreated)).toEqual([true, false]);
      expect((await audits('opportunity.advance', 'req-two-vehicles'))[0]!.details).toMatchObject({
        created: {
          investmentId: largest.investmentId,
          vehicleId: b.id,
          positions: closed.positions.map((p) => ({
            investmentId: p.investmentId,
            vehicleId: p.vehicle.id,
            amount: p.amount,
          })),
        },
      });
    });

    it('adds up the lines of the clients in one vehicle: one position for the vehicle', async () => {
      const v = vehicle('co_invest');
      const [one, two] = h.dataset.clients;
      const closed = await kit.closed(aDeal('Jetty'), [
        { vehicleId: v.id, clientId: one!.id, received: '2500000.00' },
        { vehicleId: v.id, clientId: two!.id, received: '1500000.50' },
      ]);
      expect(closed.positions).toEqual([
        expect.objectContaining({
          investmentId: closed.investmentId,
          vehicle: { id: v.id, name: v.name },
          amount: '4000000.50',
        }),
      ]);
      // A viewer is shown neither client's line, and is told the same of the vehicle.
      const seen = await kit.detail('viewer.one', closed.id);
      expect(seen.allocations).toEqual([]);
      expect(seen.positions).toEqual(closed.positions);
    });

    it('leads from every one of its positions back to the deal and its closing, whoever reads', async () => {
      const [a, b] = [vehicle('co_invest'), vehicle('cv')];
      const [client] = h.dataset.clients;
      const closed = await kit.closed(aDeal('Causeway'), [
        { vehicleId: a.id, received: '6000000.00' },
        { vehicleId: b.id, clientId: client!.id, received: '3000000.00' },
      ]);
      for (const who of ['ops.one', 'viewer.one'])
        for (const p of closed.positions)
          expect(await position(who, p.investmentId)).toMatchObject({
            opportunityId: closed.id,
            closingId: closed.closing!.id,
            closeDate: h.dataset.asOf,
          });
    });

    it('says which positions still wait for their payment and their first value', async () => {
      const [a, b] = [vehicle('co_invest'), vehicle('cv')];
      const { id, positions } = await kit.closed(aDeal('Slipway'), [
        { vehicleId: a.id, received: '6000000.00' },
        { vehicleId: b.id, received: '3000000.00' },
      ]);
      expect(positions.map((p) => [p.hasPayments, p.hasValue])).toEqual([
        [false, false],
        [false, false],
      ]);
      const enter = async (kind: string, investmentNumber: string, values: object) => {
        const res = await kit.send('ops.one', 'post', '/api/v1/book/entries', {
          kind,
          values: { investmentNumber, ...values },
        });
        expect(res.status, JSON.stringify(res.body)).toBe(201);
      };
      await enter('cash_flow', positions[0]!.investmentNumber, {
        date: h.dataset.asOf,
        flowType: 'flow_type.contribution',
        amount: positions[0]!.amount,
      });
      await enter('mark', positions[1]!.investmentNumber, {
        asOf: h.dataset.asOf,
        value: positions[1]!.amount,
        method: 'valuation_method.cost',
      });
      expect(
        (await kit.detail('viewer.one', id)).positions.map((p) => [p.hasPayments, p.hasValue]),
      ).toEqual([
        [true, false],
        [false, true],
      ]);
    });

    it('answers no position for a deal that has not closed', async () => {
      const open = h.dataset.opportunities!.find((o) => o.stage === 'Closing')!;
      expect((await kit.detail('ops.one', open.id)).positions).toEqual([]);
    });

    it('answers the one position of a deal that closed before', async () => {
      const seeded = h.dataset.opportunities!.find((o) => o.stage === 'Closed')!;
      const deal = await kit.detail('ops.one', seeded.id);
      expect(deal.positions).toHaveLength(1);
      expect(deal.positions[0]).toMatchObject({
        investmentId: seeded.investmentId,
        amount: deal.closing!.commitmentAmount,
        hasPayments: true,
        hasValue: true,
      });
    });
  });

  describe('a deal into a fund', () => {
    /** A fund, and a vehicle that has no commitment to it yet. */
    const aFund = (nth: number) => {
      const fund = h.dataset.sponsorFunds.filter((f) => f.strategy !== 'strategy.credit')[nth]!;
      const without = (type: string) =>
        h.dataset.vehicles.find(
          (v) =>
            v.vehicleType === `vehicle_type.${type}` &&
            !h.dataset.commitments.some(
              (c) => c.vehicleId === v.id && c.sponsorFundId === fund.id && c.clientId === null,
            ),
        )!;
      return { fund, a: without('co_invest'), b: without('cv') };
    };
    const intoFund = (label: string, fund: { id: string; sponsorId: string }): NewDeal => ({
      name: `Commitment ${label}`,
      companyName: `${label} display name`,
      sponsorId: fund.sponsorId,
      sponsorFundId: fund.id,
      dealType: 'deal_type.primary_fund',
    });
    const commitmentsOf = async (fundId: string) => {
      const res = await kit.send('ops.one', 'get', '/api/v1/commitments');
      expect(res.status).toBe(200);
      const { items } = res.body as {
        items: {
          id: string;
          vehicleId: string;
          sponsorFundId: string;
          positionId: string | null;
          amount: string;
          commitmentDate: string;
        }[];
      };
      return items.filter((c) => c.sponsorFundId === fundId);
    };

    it('writes the commitment of each vehicle and its position, and no company of the name on the deal', async () => {
      const { fund, a, b } = aFund(0);
      const before = await commitmentsOf(fund.id);
      const closed = await kit.closed(
        intoFund('Longshore', fund),
        [
          { vehicleId: a.id, received: '10000000.00' },
          { vehicleId: b.id, received: '15000000.00' },
        ],
        'req-into-fund',
      );
      expect(closed.stage).toBe('Closed');
      const written = (await commitmentsOf(fund.id)).filter(
        (c) => !before.some((x) => x.id === c.id),
      );
      expect(
        written
          .map((c) => [c.vehicleId, c.amount, c.commitmentDate, c.positionId])
          .sort((x, y) => String(x[0]).localeCompare(String(y[0]))),
      ).toEqual(
        closed.positions
          .map((p) => [p.vehicle.id, p.amount, h.dataset.asOf, p.investmentId])
          .sort((x, y) => String(x[0]).localeCompare(String(y[0]))),
      );
      expect(closed.positions.map((p) => p.commitmentId).sort()).toEqual(
        written.map((c) => c.id).sort(),
      );
      expect(closed.investmentId).toBe(
        closed.positions.find((p) => p.vehicle.id === b.id)!.investmentId,
      );
      for (const p of closed.positions)
        expect(await position('viewer.one', p.investmentId)).toMatchObject({
          dealType: 'deal_type.primary_fund',
          companyName: fund.name,
          sponsorFundId: fund.id,
          opportunityId: closed.id,
          closeDate: h.dataset.asOf,
        });
      expect(
        await h.runtime.db.query('select 1 from core.portfolio_company where name = $1', [
          'Longshore display name',
        ]),
      ).toEqual([]);
      expect(await audits('commitment.create', 'req-into-fund')).toEqual(
        closed.positions.map((p) => ({
          entity_id: p.commitmentId,
          details: expect.objectContaining({
            vehicleId: p.vehicle.id,
            sponsorFundId: fund.id,
            amount: p.amount,
            opportunityId: closed.id,
            closingId: closed.closing!.id,
          }) as Record<string, unknown>,
        })),
      );
    });

    it('asks for the fund before the closing opens, and again before the deal closes', async () => {
      const { fund, a } = aFund(1);
      const { sponsorFundId: _none, ...noFund } = intoFund('Sandbar', fund);
      const { id } = await kit.create(noFund);
      const lines = [{ vehicleId: a.id, received: '5000000.00' }];
      const approved = await kit.toApproved(id, '5000000.00');
      const NAME_IT = 'Name the fund this commitment is to.';
      expect(approved.gates.fundCommitment).toEqual({ ok: false, reason: NAME_IT });
      expect(refusal(await kit.open(id, '5000000.00'))).toBe(NAME_IT);

      // A deal into another fund, or into none, is looked at again for a conflict (section 4.1).
      const setFund = async (fundId: string | null): Promise<void> => {
        await h.runtime.db.query('update deal.opportunity set sponsor_fund_id = $1 where id = $2', [
          fundId,
          id,
        ]);
        await kit.noConflict(id);
      };
      await setFund(fund.id);
      expect((await kit.detail('ops.one', id)).gates.fundCommitment).toEqual({
        ok: true,
        reason: null,
      });
      await kit.allocate(id, lines);
      const opened = await kit.open(id, '5000000.00');
      expect(opened.status).toBe(200);
      await kit.confirm((opened.body as OpportunityDetail).closing!.id);
      await setFund(null);
      expect(refusal(await kit.close(id))).toBe(NAME_IT);
      await setFund(fund.id);
      expect((await kit.close(id)).status).toBe(200);
    });

    it('refuses a second commitment of one vehicle to one fund, at both steps, and says what to do', async () => {
      const { fund, a, b } = aFund(2);
      const first = await kit.closed(intoFund('Groyne', fund), [
        { vehicleId: a.id, received: '5000000.00' },
      ]);
      expect(first.stage).toBe('Closed');
      const { id } = await kit.create(intoFund('Groyne Two', fund));
      await kit.toApproved(id, '8000000.00');
      const twice = [
        { vehicleId: a.id, received: '3000000.00' },
        { vehicleId: b.id, received: '5000000.00' },
      ];
      await kit.allocate(id, twice);
      const ALREADY = `${a.name} already has a commitment to this fund. Raise the amount of that commitment instead, and leave the vehicle out of this deal.`;
      expect((await kit.detail('ops.one', id)).gates.fundCommitment).toEqual({
        ok: false,
        reason: ALREADY,
      });
      expect(refusal(await kit.open(id, '8000000.00'))).toBe(ALREADY);

      // Without that vehicle the closing opens; put back afterwards, it stops the deal again.
      await kit.allocate(id, [{ vehicleId: b.id, received: '8000000.00' }]);
      const opened = await kit.open(id, '8000000.00');
      expect(opened.status).toBe(200);
      await kit.allocate(id, twice);
      await kit.confirm((opened.body as OpportunityDetail).closing!.id);
      expect(refusal(await kit.close(id))).toBe(ALREADY);
      expect((await commitmentsOf(fund.id)).filter((c) => c.vehicleId === b.id)).toEqual([]);
    });

    it('asks nothing of the kind of a deal into a company, nor before a deal is approved', async () => {
      const closing = h.dataset.opportunities!.find((o) => o.stage === 'Closing')!;
      expect(closing.dealType).not.toBe('deal_type.primary_fund');
      expect((await kit.detail('ops.one', closing.id)).gates.fundCommitment).toBeNull();
      const { fund } = aFund(3);
      const sourced = await kit.create(intoFund('Shingle', fund));
      expect(sourced.gates.fundCommitment).toBeNull();
    });
  });

  describe('a walled deal (SEC-5.3)', () => {
    it('carries its walls to every position it becomes', async () => {
      const wall = h.dataset.walls[0]!;
      const member = h.dataset.users.find((u) => u.externalId === 'ops.two')!;
      await h.runtime.db.query(
        'insert into core.wall_member (wall_id, user_id) values ($1, $2) on conflict do nothing',
        [wall.id, member.id],
      );
      const inside = dealKit(h, { ...CAST, team: 'deal.three', ops: 'ops.two' });
      const [a, b] = [vehicle('co_invest'), vehicle('cv')];
      const { id } = await inside.create(aDeal('Seawall'));
      await h.runtime.db.query(
        "insert into core.walled_record (wall_id, entity, entity_id) values ($1, 'opportunity', $2)",
        [wall.id, id],
      );
      await inside.toApproved(id, '5000000.00');
      await inside.allocate(id, [
        { vehicleId: a.id, received: '2000000.00' },
        { vehicleId: b.id, received: '3000000.00' },
      ]);
      const opened = await inside.open(id, '5000000.00');
      await inside.confirm((opened.body as OpportunityDetail).closing!.id);
      const closed = (await inside.close(id)).body as OpportunityDetail;
      expect(closed.positions).toHaveLength(2);
      for (const p of closed.positions) {
        expect((await position('ops.two', p.investmentId)).opportunityId).toBe(id);
        for (const outside of ['ops.one', 'viewer.one', 'deal.one'])
          expect(
            (await kit.send(outside, 'get', `/api/v1/investments/${p.investmentId}`)).status,
            outside,
          ).toBe(404);
      }
    });
  });
});
