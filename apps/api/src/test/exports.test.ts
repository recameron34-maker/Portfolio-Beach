import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LISTS, REASON_NEEDED, exportRecord } from '@pb/contracts';
import type { ExportCommand, ListDefinition } from '@pb/contracts';
import { isNamed } from '../audit/records.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * What an export owes (decision 0041, D31; SEC-5.5, SEC-11.1): the page makes the file, and this
 * route settles that the person may read the list, asks for a reason when it is large, and keeps
 * one event that says what was taken, never what was in it.
 */

let h: Harness;

beforeAll(async () => {
  h = await startHarness();
}, 120_000);
afterAll(async () => {
  await h.close();
});

const take = (who: string, command: ExportCommand | Record<string, unknown>) =>
  h.http().post('/api/v1/exports').set('authorization', h.as(who)).send(command);

interface Kept {
  action: string;
  entity: string;
  entity_id: string | null;
  reason: string | null;
  details: { list: string; filters: Record<string, string>; rows: number; bulk: boolean };
  at: string;
}
const lastEvent = async (): Promise<Kept | undefined> => {
  const rows = await h.runtime.db.query<Kept>(
    `select action, entity, entity_id::text, reason, details,
            to_char(at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as at
       from audit.event where action = 'list.export' order by at desc, id desc limit 1`,
  );
  return rows[0];
};
const events = async (): Promise<number> => {
  const rows = await h.runtime.db.query<{ n: number }>(
    `select count(*)::int as n from audit.event where action = 'list.export'`,
  );
  return rows[0]?.n ?? 0;
};

describe('POST /exports', () => {
  it('says who takes the list, when, in which currency and how it is to be treated, and keeps one event', async () => {
    const vehicle = h.dataset.vehicles[0]?.id ?? '';
    const answer = await take('viewer.one', {
      list: 'positions',
      filters: { q: 'Trial Cedar', vehicle, dealType: 'deal_type.co_invest_equity' },
      rows: 12,
    }).expect(201);
    const said = exportRecord.parse(answer.body);
    expect(said).toEqual({
      at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/) as string,
      by: h.dataset.users.find((u) => u.externalId === 'viewer.one')?.displayName,
      currency: 'USD',
      classification: 'Highly Confidential: internal data, for the investment team only.',
    });
    const event = await lastEvent();
    expect(event).toEqual({
      action: 'list.export',
      entity: 'list',
      entity_id: null,
      reason: null,
      // The words may name a company, so the trail keeps only that there were some (docs/17).
      details: {
        list: 'positions',
        filters: { q: 'words typed', vehicle, dealType: 'deal_type.co_invest_equity' },
        rows: 12,
        bulk: false,
      },
      at: said.at,
    });
    expect(JSON.stringify(event)).not.toContain('Cedar');
  });

  it('refuses a list the role does not read, and keeps no event of it', async () => {
    const before = await events();
    const refused = await take('viewer.one', {
      list: 'records',
      filters: { kind: 'vehicle' },
      rows: 1,
    });
    expect(refused.status).toBe(403);
    expect(refused.body).toMatchObject({ detail: 'Records: your role does not read this list.' });
    await take('ops.one', { list: 'records', filters: { kind: 'vehicle' }, rows: 1 }).expect(201);
    expect(await events()).toBe(before + 1);
    // Whoever keeps the records reads every kind but the restricted names (SEC-5.3).
    const restricted = { list: 'records', filters: { kind: 'restricted_name' }, rows: 1 };
    await take('ops.one', restricted).expect(403);
    expect(await events()).toBe(before + 1);
    await take('head.one', restricted).expect(201);
  });

  it('asks what a large file is for, and keeps the reason with the event', async () => {
    const before = await events();
    const asked = await take('deal.one', { list: 'positions', rows: 2001 });
    expect(asked.status).toBe(422);
    expect(asked.body).toMatchObject({
      type: `https://portfolio-beach.example/problems/${REASON_NEEDED}`,
      detail:
        'This file has 2,001 rows. Above 2,000, say what it is for: the audit trail keeps the reason.',
    });
    expect(await events()).toBe(before);
    for (const reason of ['  ', 'x'])
      expect((await take('deal.one', { list: 'positions', rows: 2001, reason })).status).toBe(400);
    await take('deal.one', { list: 'positions', rows: 2001, reason: ' Year end review ' }).expect(
      201,
    );
    expect(await lastEvent()).toMatchObject({
      reason: 'Year end review',
      details: { rows: 2001, bulk: true },
    });
    await take('deal.one', { list: 'positions', rows: 2000 }).expect(201);
  });

  /** A position behind the first wall, by its company, and someone of the deal team inside. */
  const walledPosition = (): { id: string; company: string; insider: string } => {
    const id = h.dataset.scenarios.walled_deal?.[0] ?? '';
    const members = h.dataset.walls[0]?.memberUserIds ?? [];
    const companyId = h.dataset.investments.find((i) => i.id === id)?.portfolioCompanyId;
    return {
      id,
      company: h.dataset.portfolioCompanies.find((c) => c.id === companyId)?.name ?? '',
      insider:
        h.dataset.users.find((u) => members.includes(u.id) && u.roles.includes('deal_team'))
          ?.externalId ?? '',
    };
  };

  it('takes no reason that names what is behind a wall, which everyone who reads the trail would read', async () => {
    const { id, company, insider } = walledPosition();
    const before = await events();
    const large = { list: 'positions', rows: 2001, reason: `For the sale of ${company}` };
    const refused = await take(insider, large);
    expect(refused.status).toBe(422);
    expect(refused.body).toMatchObject({
      type: `https://portfolio-beach.example/problems/${REASON_NEEDED}`,
      detail: `This reason names ${company}, which is behind a wall, and everyone who reads the audit trail would read it. Say what the file is for in other words.`,
    });
    expect(await events()).toBe(before);
    await take(insider, { ...large, reason: 'For the sale we signed' }).expect(201);
    // About the record itself it is told to nobody who may not open the record.
    await take(insider, { ...large, list: 'deal.valuations', record: id }).expect(201);
    // To someone outside the wall nothing is said: the same words are only words.
    await take('deal.one', large).expect(201);
  });

  it('puts the table of a record on the record, and is not found for who may not see it', async () => {
    const { id: walled, insider } = walledPosition();
    const command = { list: 'deal.valuations', record: walled, rows: 4 };
    const inside = await take(insider, command);
    const outside = await take('viewer.one', command);
    // The same answer as for a record there is not: it says nothing about a wall (SEC-5.3).
    expect(outside.status).toBe(404);
    const never = await take('viewer.one', {
      ...command,
      record: '00000000-0000-4000-8000-000000000000',
    });
    const words = ({ body }: { body: unknown }): object => ({
      ...(body as object),
      request_id: 'any',
    });
    expect(words(outside)).toEqual(words(never));
    expect(inside.status).toBe(201);
    expect(await lastEvent()).toMatchObject({ entity: 'core.investment', entity_id: walled });
  });

  it('keeps the counterparty whose wire instructions were taken', async () => {
    const wire = h.dataset.wireInstructions?.[0];
    const command = { list: 'wire.versions', record: wire?.id, rows: 1 };
    await take('ops.one', command).expect(201);
    expect(await lastEvent()).toMatchObject({
      entity: 'mon.wire_instruction',
      entity_id: wire?.id,
    });
    expect((await take('viewer.one', command)).status).toBe(403);
  });

  it('takes a table only of a record of the kind it belongs to', async () => {
    const position = h.dataset.investments[0]?.id;
    const deal = h.dataset.opportunities?.[0]?.id;
    const command = { list: 'opportunity.checklist', rows: 3 };
    await take('deal.one', { ...command, record: deal }).expect(201);
    expect(await lastEvent()).toMatchObject({ entity: 'deal.opportunity', entity_id: deal });
    await take('deal.one', { ...command, record: position }).expect(404);
    // Every kind a list can belong to is one the trail can say by its name.
    const kinds = Object.values<ListDefinition>(LISTS).flatMap(({ of = [] }) => of);
    expect(new Set(kinds.filter((kind) => !isNamed(kind)))).toEqual(new Set());
  });

  it('takes the weekly report as it stands, before one is issued, of no record', async () => {
    await take('viewer.one', { list: 'weekly.movers', rows: 2 }).expect(201);
    expect(await lastEvent()).toMatchObject({ entity: 'list', entity_id: null });
  });

  it('refuses a list, a filter or a record it does not know', async () => {
    for (const command of [
      { list: 'everything', rows: 1 },
      { list: 'positions', rows: 1, filters: { owner: 'x' } },
      { list: 'positions', rows: 1, filters: { vehicle: 'not an id' } },
      { list: 'positions', rows: 1, filters: { constructor: 'x' } },
      { list: 'positions', rows: -1 },
      { list: 'positions', rows: 1, record: h.dataset.vehicles[0]?.id },
      { list: 'deal.valuations', rows: 1 },
      { list: 'positions', rows: 1, note: 'more than was asked' },
    ])
      expect((await take('ops.one', command)).status, JSON.stringify(command)).toBe(400);
    expect(
      (await h.http().post('/api/v1/exports').send({ list: 'positions', rows: 1 })).status,
    ).toBe(401);
  });
});
