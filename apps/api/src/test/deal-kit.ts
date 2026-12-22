import { expect } from 'vitest';
import { addDays } from '@pb/calc';
import { closingDetail, opportunityDetail } from '@pb/contracts';
import type { ClosingDetail, OpportunityDetail } from '@pb/contracts';
import type { Response } from 'supertest';
import type { Harness } from './harness.js';

/*
 * A deal from the day it is logged to the day it closes, through the API and as the people who do
 * it: the deal team moves it, the committee approves it, operations confirm its closing and close
 * it. Every required item is waived with a reason, so a test needs no document.
 */

/** The people of a deal. */
export interface Cast {
  team: string;
  approver: string;
  ops: string;
}
export const CAST: Cast = { team: 'deal.one', approver: 'head.one', ops: 'ops.one' };

/** One line of a deal's allocation: a vehicle, or a client in it, with what it got. */
export interface Line {
  vehicleId: string;
  clientId?: string;
  received: string;
}

export interface NewDeal {
  name: string;
  companyName: string;
  sponsorId: string;
  sponsorFundId?: string;
  dealType: string;
  sector?: string;
  geography?: string;
}

export interface DealKit {
  send(
    who: string,
    method: 'get' | 'post' | 'put',
    path: string,
    body?: object,
    requestId?: string,
  ): Promise<Response>;
  detail(who: string, id: string): Promise<OpportunityDetail>;
  create(deal: NewDeal): Promise<OpportunityDetail>;
  /** From Sourced to Approved, the decision dated the day before the made-up book's own day. */
  toApproved(id: string, amount: string): Promise<OpportunityDetail>;
  allocate(id: string, lines: readonly Line[]): Promise<void>;
  /** Asks for the closing to be opened, on the made-up book's own day. */
  open(id: string, amount: string): Promise<Response>;
  /** Every required item waived and the closing confirmed by operations. */
  confirm(closingId: string): Promise<ClosingDetail>;
  /** Asks for the deal to be closed. */
  close(id: string, requestId?: string): Promise<Response>;
  /** All of it: a new deal, its lines and its closing on the day of the made-up book. */
  closed(deal: NewDeal, lines: readonly Line[], requestId?: string): Promise<OpportunityDetail>;
}

const total = (lines: readonly Line[]): string =>
  lines.reduce((sum, line) => sum + Number(line.received), 0).toFixed(2);

export function dealKit(h: Harness, cast: Cast = CAST): DealKit {
  const send: DealKit['send'] = async (who, method, path, body, requestId = 'req-deal-kit') => {
    const asked = h
      .http()
      [method](path)
      .set('authorization', h.as(who))
      .set('x-request-id', requestId);
    return body === undefined ? asked : asked.send(body);
  };
  const read = async (asked: Promise<Response>, status = 200): Promise<OpportunityDetail> => {
    const res = await asked;
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return opportunityDetail.parse(res.body);
  };
  const advance = (who: string, id: string, extra: object = {}, requestId?: string) =>
    send(
      who,
      'post',
      `/api/v1/opportunities/${id}/commands`,
      { command: 'advance', ...extra },
      requestId,
    );

  const kit: DealKit = {
    send,
    detail: (who, id) => read(send(who, 'get', `/api/v1/opportunities/${id}`)),
    create: (deal) =>
      read(
        send(cast.team, 'post', '/api/v1/opportunities', { ...deal, receivedDate: h.dataset.asOf }),
        201,
      ),
    async toApproved(id, amount) {
      for (const stage of ['Screening', 'Prescreen', 'Diligence'])
        expect((await read(advance(cast.team, id))).stage).toBe(stage);
      const { diligenceTasks } = await kit.detail(cast.team, id);
      for (const task of diligenceTasks.filter((t) => t.requiredForIc && t.status === 'open'))
        await read(
          send(
            cast.team,
            'post',
            `/api/v1/opportunities/${id}/diligence-tasks/${task.id}/commands`,
            { command: 'complete' },
          ),
        );
      expect((await read(advance(cast.team, id))).stage).toBe('IC');
      await read(
        send(cast.approver, 'post', `/api/v1/opportunities/${id}/ic-decisions`, {
          decisionDate: addDays(h.dataset.asOf, -1),
          decision: 'approved',
          amount,
          conditions: [],
        }),
        201,
      );
      const approved = await read(advance(cast.approver, id));
      expect(approved.stage).toBe('Approved');
      return approved;
    },
    async allocate(id, lines) {
      await read(
        send(cast.team, 'put', `/api/v1/opportunities/${id}/allocations`, {
          allocations: lines.map((line) => ({ ...line, requested: line.received })),
        }),
      );
    },
    open: (id, amount) =>
      advance(cast.team, id, { closeDate: h.dataset.asOf, commitmentAmount: amount }),
    async confirm(closingId) {
      const path = `/api/v1/closings/${closingId}`;
      const { items } = closingDetail.parse((await send(cast.ops, 'get', path)).body);
      for (const item of items.filter((i) => i.required && i.status === 'open')) {
        const res = await send(cast.ops, 'post', `${path}/items/${item.itemCode}/commands`, {
          command: 'waive',
          reason: 'not needed for a made-up deal',
        });
        expect(res.status, JSON.stringify(res.body)).toBe(200);
      }
      const res = await send(cast.ops, 'post', `${path}/commands`, { command: 'confirm' });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      return closingDetail.parse(res.body);
    },
    close: (id, requestId) => advance(cast.ops, id, {}, requestId),
    async closed(deal, lines, requestId) {
      const { id } = await kit.create(deal);
      const amount = total(lines);
      await kit.toApproved(id, amount);
      await kit.allocate(id, lines);
      const { closing } = await read(kit.open(id, amount));
      await kit.confirm(closing?.id ?? '');
      return read(kit.close(id, requestId));
    },
  };
  return kit;
}
