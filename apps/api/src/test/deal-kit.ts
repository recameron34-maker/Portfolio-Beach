import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { addDays } from '@pb/calc';
import { closingDetail, opportunityDetail } from '@pb/contracts';
import type { ClosingDetail, OpportunityDetail } from '@pb/contracts';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { readZipDirectory, readZipEntry } from '@pb/xlsx/package';
import type { Response } from 'supertest';
import type { Harness } from './harness.js';

/*
 * A deal from the day it is logged to the day it closes, through the API and as the people who do
 * it: the deal team moves it, an approver looks for a conflict, the committee approves it, and
 * operations confirm its closing and close it. Every required item is waived with a reason, so a
 * test needs no document.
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
  /** A file, as its bytes. */
  file(who: string, path: string): Promise<Response>;
  /** Puts a record behind a wall only the insider stands inside; what it answers takes it down. */
  wall(
    entity: 'investment' | 'sponsor' | 'opportunity',
    id: string,
    insider: string,
  ): Promise<() => Promise<void>>;
  detail(who: string, id: string): Promise<OpportunityDetail>;
  create(deal: NewDeal): Promise<OpportunityDetail>;
  /** An approver looks for a conflict and finds none. */
  noConflict(id: string): Promise<void>;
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

/** Where a Word file keeps its words, and a PowerPoint file those of each slide. */
const WORDS_IN = /^(?:word\/document|ppt\/slides\/slide\d+)\.xml$/;

/** The words of a Word or a PowerPoint file, one line for each run of them. */
export async function wordsOf(res: Response): Promise<string> {
  expect(res.status).toBe(200);
  const bytes = new Uint8Array(res.body as Buffer);
  const parts = [...readZipDirectory(bytes)].filter(([name]) => WORDS_IN.test(name));
  if (parts.length === 0) throw new Error('the file is neither a Word nor a PowerPoint file');
  const words: string[] = [];
  for (const [, entry] of parts) {
    const xml = await readZipEntry(bytes, entry, nodeInflateRaw, 10_000_000);
    const runs = new TextDecoder().decode(xml).matchAll(/<([wa]:t)(?: [^>]*)?>([^<]*)<\/\1>/g);
    words.push(...[...runs].map((run) => run[2] ?? ''));
  }
  return words.join('\n');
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
    file: (who, path) =>
      Promise.resolve(
        h
          .http()
          .get(path)
          .set('authorization', h.as(who))
          .buffer(true)
          .parse((res, done) => {
            const chunks: Buffer[] = [];
            res.on('data', (chunk: Buffer) => chunks.push(chunk));
            res.on('end', () => done(null, Buffer.concat(chunks)));
          }),
      ),
    async wall(entity, id, insider) {
      const wallId = randomUUID();
      const query = (sql: string, params: unknown[]) => h.runtime.db.query(sql, params);
      const member = h.dataset.users.find((u) => u.externalId === insider)!.id;
      await query('insert into core.wall (id, name) values ($1, $2)', [
        wallId,
        `Project Wall ${wallId}`,
      ]);
      await query('insert into core.wall_member (wall_id, user_id) values ($1, $2)', [
        wallId,
        member,
      ]);
      await query(
        'insert into core.walled_record (wall_id, entity, entity_id) values ($1, $2, $3)',
        [wallId, entity, id],
      );
      return async () => {
        await query('delete from core.walled_record where wall_id = $1', [wallId]);
      };
    },
    detail: (who, id) => read(send(who, 'get', `/api/v1/opportunities/${id}`)),
    create: (deal) =>
      read(
        send(cast.team, 'post', '/api/v1/opportunities', { ...deal, receivedDate: h.dataset.asOf }),
        201,
      ),
    async noConflict(id) {
      const looked = await send(
        cast.approver,
        'post',
        `/api/v1/opportunities/${id}/conflict-checks`,
        { result: 'none' },
      );
      expect(looked.status, JSON.stringify(looked.body)).toBe(201);
    },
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
      await kit.noConflict(id);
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
