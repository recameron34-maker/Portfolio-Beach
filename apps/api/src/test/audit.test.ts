import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  REASON_NEEDED,
  auditChoices,
  auditEvidence,
  auditPage,
  problemDetails,
  taskRow,
} from '@pb/contracts';
import type { AuditPage } from '@pb/contracts';
import { SYSTEM_USER_ID, schema, withUserContext } from '@pb/db';
import { isNamed, recordsOf } from '../audit/records.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';
import { askedBy } from './statements.js';

const EVENT_KEYS = [
  'action',
  'actorName',
  'actorType',
  'at',
  'changes',
  'entity',
  'entityId',
  'id',
  'reason',
  'record',
  'requestId',
  'taken',
];

describe('audit trail (SEC-11)', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness();
  });
  afterAll(async () => {
    await h.close();
  });

  const open = async (who: string, investmentId: string, requestId: string): Promise<void> => {
    await h
      .http()
      .get(`/api/v1/investments/${investmentId}`)
      .set('authorization', h.as(who))
      .set('x-request-id', requestId)
      .expect(200);
  };

  it('returns 403 from the role guard for roles outside the audit readers', async () => {
    for (const who of ['viewer', 'deal_team', 'investor_relations']) {
      const res = await h
        .http()
        .get('/api/v1/audit/events')
        .set('authorization', h.as(who))
        .expect(403);
      expect(problemDetails.parse(res.body).status).toBe(403);
    }
  });

  it('row-level security hides every event from a viewer even without the guard', async () => {
    const walled = h.dataset.scenarios.walled_deal![0]!;
    await open('deal.three', walled, 'req-audit-rls-1');
    const viewer = h.dataset.users.find((u) => u.externalId === 'viewer.one')!;
    const rows = await withUserContext(
      h.runtime.db.db,
      { userId: viewer.id, roles: ['viewer'], clientIds: [] },
      (tx) => tx.select({ id: schema.auditEvent.id }).from(schema.auditEvent),
    );
    expect(rows).toEqual([]);
    const owner = await h.runtime.db.query<{ n: number }>(
      "select count(*)::int as n from audit.event where request_id = 'req-audit-rls-1'",
    );
    expect(owner[0]?.n).toBe(1);
  });

  it('shows operations the investment.read event of a one-pager open, never details or hashes', async () => {
    const walled = h.dataset.scenarios.walled_deal![0]!;
    await open('deal.three', walled, 'req-audit-open-1');
    const res = await h
      .http()
      .get(`/api/v1/audit/events?action=investment.read&entityId=${walled}`)
      .set('authorization', h.as('operations'))
      .expect(200);
    const page = auditPage.parse(res.body);
    const event = page.items.find((e) => e.requestId === 'req-audit-open-1');
    expect(event).toBeDefined();
    const opener = h.dataset.users.find((u) => u.externalId === 'deal.three')!;
    expect(event!.actorName).toBe(opener.displayName);
    expect(event!.actorType).toBe('user');
    expect(event!.action).toBe('investment.read');
    expect(event!.entity).toBe('core.investment');
    expect(event!.entityId).toBe(walled);
    expect(event!.reason).toBeNull();
    expect(event!.id).toMatch(/^\d+$/);
    expect(event!.at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    const raw = res.body as { items: Record<string, unknown>[] };
    for (const item of raw.items) expect(Object.keys(item).sort()).toEqual(EVENT_KEYS);
    expect(JSON.stringify(res.body)).not.toMatch(
      /details|before_hash|after_hash|beforeHash|afterHash/,
    );
    for (const who of ['approver', 'auditor', 'platform_admin']) {
      const other = auditPage.parse(
        (
          await h
            .http()
            .get('/api/v1/audit/events?action=investment.read')
            .set('authorization', h.as(who))
            .expect(200)
        ).body,
      );
      expect(other.items.some((e) => e.requestId === 'req-audit-open-1')).toBe(true);
    }
  });

  it('names the record to a reader who may open it, and to nobody else', async () => {
    const walled = h.dataset.scenarios.walled_deal![0]!;
    const plain = h.dataset.investments.find(
      (i) => !(h.dataset.scenarios.walled_deal ?? []).includes(i.id) && i.isActive,
    )!;
    await open('deal.three', walled, 'req-audit-name-1');
    await open('ops.one', plain.id, 'req-audit-name-2');
    const recordOf = async (who: string, id: string): Promise<unknown> =>
      auditPage.parse(
        (
          await h
            .http()
            .get(`/api/v1/audit/events?action=investment.read&entityId=${id}`)
            .set('authorization', h.as(who))
            .expect(200)
        ).body,
      ).items[0]?.record;
    const company = h.dataset.portfolioCompanies.find((c) => c.id === plain.portfolioCompanyId)!;
    expect(await recordOf('ops.one', plain.id)).toEqual({
      name: `${plain.investmentNumber} ${company.name}`,
      date: null,
    });
    // The event itself is there for every audit reader; what it is about stays behind the wall.
    expect(await recordOf('ops.one', walled)).toBeNull();
  });

  it('names a task and says which day it had to a reader who may read it, and to nobody else', async () => {
    const send = async (who: string, path: string, body: object, status: number) => {
      const res = await h
        .http()
        .post(`/api/v1${path}`)
        .set('authorization', h.as(who))
        .send(body)
        .expect(status);
      return taskRow.parse(res.body);
    };
    const eventsOf = async (who: string, id: string) =>
      auditPage.parse(
        (
          await h
            .http()
            .get(`/api/v1/audit/events?action=task.change&entityId=${id}`)
            .set('authorization', h.as(who))
            .expect(200)
        ).body,
      ).items;
    const task = { title: 'Read the lease', dueDate: '2025-07-01' };
    const later = { command: 'change', dueDate: '2025-07-08' };
    const plain = await send('ops.one', '/tasks', task, 201);
    await send('ops.one', `/tasks/${plain.id}/commands`, later, 200);
    expect(await eventsOf('audit.one', plain.id)).toMatchObject([
      {
        record: { name: 'Read the lease', date: '2025-07-08' },
        changes: [{ field: 'dueDate', before: '2025-07-01', after: '2025-07-08' }],
      },
    ]);
    const about = { entity: 'core.investment', id: h.dataset.scenarios.walled_deal![0]! };
    const walled = await send('deal.three', '/tasks', { ...task, about }, 201);
    await send('deal.three', `/tasks/${walled.id}/commands`, later, 200);
    // The event is there for every reader of the trail; what the task says stays behind the wall.
    expect(await eventsOf('audit.one', walled.id)).toMatchObject([{ record: null, changes: [] }]);
  });

  it('names a record of every kind by what its event says it is as by its id alone', async () => {
    const auditor = h.dataset.users.find((u) => u.externalId === 'audit.one')!;
    const tables = await h.runtime.db.query<{ table: string }>(`
      select n.nspname || '.' || c.relname as "table" from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where c.relkind = 'r' and n.nspname in ('core', 'deal', 'doc', 'mon', 'ops', 'rel', 'rpt', 'stg') order by 1`);
    let named = 0;
    for (const { table } of tables.filter((t) => isNamed(t.table))) {
      const rows = await h.runtime.db.query<{ id: string }>(
        `select id::text as id from ${table} order by id limit 3`,
      );
      const asked = async (entity: string | null): Promise<unknown> =>
        withUserContext(
          h.runtime.db.db,
          { userId: auditor.id, roles: auditor.roles, clientIds: [] },
          (tx) => recordsOf(tx, new Map(rows.map(({ id }) => [id, entity]))),
        );
      const names = await asked(table);
      expect(names, table).toEqual(await asked(null));
      named += (names as Map<string, unknown>).size;
    }
    expect(named).toBeGreaterThan(30);
  });

  it('looks for a name only where the events of the page say the record is', async () => {
    const company = h.dataset.portfolioCompanies[0]!;
    await h.runtime.db.exec(`
      insert into audit.event (actor_type, action, entity, entity_id, request_id, details) values
        ('user', 'company.update', 'core.portfolio_company', '${company.id}', 'req-audit-where-1', '{"name": {"before": "Old name", "after": "New name"}}'),
        ('user', 'row.kept', 'stg.intake_row', '${h.dataset.sponsors[0]!.id}', 'req-audit-where-2', '{}'),
        ('user', 'company.move', 'core.portfolio_company', '${company.id}', 'req-audit-where-3', '{"sponsor_id": {"before": "${h.dataset.sponsors[0]!.id}", "after": null}}')`);
    const page = async (action: string): Promise<{ asked: string; items: AuditPage['items'] }> => {
      let items: AuditPage['items'] = [];
      const statements = await askedBy(h, async () => {
        const res = await h
          .http()
          .get(`/api/v1/audit/events?action=${action}`)
          .set('authorization', h.as('auditor'))
          .expect(200);
        items = auditPage.parse(res.body).items;
      });
      return { asked: statements.filter((s) => s.includes('from record')).join('\n'), items };
    };
    const one = await page('company.update');
    expect(one.items[0]?.record?.name).toBe(company.name);
    expect(one.asked).toContain('core.portfolio_company');
    expect(one.asked).not.toContain('mon.security_class');
    // A table whose records have no name has none anywhere.
    const nameless = await page('row.kept');
    expect(nameless.items[0]?.record).toBeNull();
    expect(nameless.asked).toBe('');
    // An id inside a change says nothing of what it is one of.
    const link = await page('company.move');
    expect(link.items[0]?.changes).toEqual([
      { field: 'sponsor_id', before: h.dataset.sponsors[0]!.name, after: null },
    ]);
  });

  it('says why a record of any kind was changed to a reader who may open it, and to nobody else', async () => {
    const walled = h.dataset.scenarios.walled_deal![0]!;
    const plain = h.dataset.investments.find((i) => i.id !== walled && i.isActive)!.id;
    const set = async (id: string, reason: string): Promise<void> => {
      await h
        .http()
        .put(`/api/v1/monitoring/outlook/${id}`)
        .set('authorization', h.as('deal.three'))
        .send({ outlook: 'partial', horizonMonths: 18, note: null, reason })
        .expect(200);
    };
    await set(plain, 'The board has set a date');
    await set(walled, 'Zebrawood Foods asked for the price twice');
    const why = async (who: string) => {
      const res = await h
        .http()
        .get('/api/v1/audit/events?action=realization_outlook.set&limit=2')
        .set('authorization', h.as(who))
        .expect(200);
      return auditPage.parse(res.body).items.map(({ reason }) => reason);
    };
    expect(await why('head.one')).toEqual([
      'Zebrawood Foods asked for the price twice',
      'The board has set a date',
    ]);
    expect(await why('ops.one')).toEqual([null, 'The board has set a date']);
  });

  it('leaves out what was only opened when asked for changes', async () => {
    const inv = h.dataset.investments[0]!;
    await open('deal.three', inv.id, 'req-audit-changes-1');
    const page = auditPage.parse(
      (
        await h
          .http()
          .get('/api/v1/audit/events?show=changes&limit=200')
          .set('authorization', h.as('operations'))
          .expect(200)
      ).body,
    );
    expect(page.items.filter((e) => e.action.endsWith('.read'))).toEqual([]);
    await h
      .http()
      .get('/api/v1/audit/events?show=anything')
      .set('authorization', h.as('operations'))
      .expect(400);
  });

  it('pages newest first with an opaque cursor, filters by equality and rejects a bad cursor', async () => {
    const visible = h.dataset.investments
      .filter((i) => !(h.dataset.scenarios.walled_deal ?? []).includes(i.id))
      .slice(0, 3);
    for (const [n, inv] of visible.entries())
      await open('operations', inv.id, `req-audit-page-${n}`);
    const first = auditPage.parse(
      (
        await h
          .http()
          .get('/api/v1/audit/events?limit=2')
          .set('authorization', h.as('auditor'))
          .expect(200)
      ).body,
    );
    expect(first.items.length).toBe(2);
    expect(first.nextCursor).not.toBeNull();
    expect(BigInt(first.items[0]!.id) > BigInt(first.items[1]!.id)).toBe(true);
    expect(first.items[0]!.requestId).toBe('req-audit-page-2');
    const second = auditPage.parse(
      (
        await h
          .http()
          .get(`/api/v1/audit/events?limit=2&cursor=${first.nextCursor}`)
          .set('authorization', h.as('auditor'))
          .expect(200)
      ).body,
    );
    expect(second.items.length).toBeGreaterThan(0);
    const firstIds = new Set(first.items.map((e) => e.id));
    for (const e of second.items) {
      expect(firstIds.has(e.id)).toBe(false);
      expect(BigInt(e.id) < BigInt(first.items[1]!.id)).toBe(true);
    }
    await h
      .http()
      .get('/api/v1/audit/events?cursor=%%%')
      .set('authorization', h.as('auditor'))
      .expect(400);
    const byEntity = auditPage.parse(
      (
        await h
          .http()
          .get(`/api/v1/audit/events?entity=core.investment&entityId=${visible[1]!.id}`)
          .set('authorization', h.as('auditor'))
          .expect(200)
      ).body,
    );
    expect(byEntity.items.length).toBe(1);
    expect(byEntity.items[0]!.requestId).toBe('req-audit-page-1');
    await h
      .http()
      .get('/api/v1/audit/events?entityId=not-a-uuid')
      .set('authorization', h.as('auditor'))
      .expect(400);
  });

  it('pages on event time then id, so an event stamped earlier but written later is never skipped', async () => {
    // An event carries its transaction's start time, so a slower transaction writes a higher id
    // with an earlier time; two events in one transaction share a time and page by id.
    await h.runtime.db.query(`insert into audit.event (at, actor_type, action, entity) values
      ('2001-01-01T00:00:03Z', 'service', 'test.cursor', 'test'),
      ('2001-01-01T00:00:01Z', 'service', 'test.cursor', 'test'),
      ('2001-01-01T00:00:02Z', 'service', 'test.cursor', 'test'),
      ('2001-01-01T00:00:02Z', 'service', 'test.cursor', 'test')`);
    const page = async (cursor: string | null) =>
      auditPage.parse(
        (
          await h
            .http()
            .get(
              `/api/v1/audit/events?action=test.cursor&limit=1${cursor === null ? '' : `&cursor=${cursor}`}`,
            )
            .set('authorization', h.as('auditor'))
            .expect(200)
        ).body,
      );
    const pages = [await page(null)];
    while (pages[pages.length - 1]!.nextCursor !== null && pages.length < 10)
      pages.push(await page(pages[pages.length - 1]!.nextCursor));
    const seen = pages.map((p) => p.items.map((e) => [e.at, e.id] as const)).flat();
    expect(seen.map(([at]) => at)).toEqual([
      '2001-01-01T00:00:03.000Z',
      '2001-01-01T00:00:02.000Z',
      '2001-01-01T00:00:02.000Z',
      '2001-01-01T00:00:01.000Z',
    ]);
    // The two events sharing a time page by id, higher first.
    expect(BigInt(seen[1]![1]) > BigInt(seen[2]![1])).toBe(true);
    expect(new Set(seen.map(([, id]) => id)).size).toBe(4);
  });

  it('rejects a malformed cursor with 400, including an id too large for the database', async () => {
    const nul = String.fromCharCode(0);
    const forged = [
      'garbage',
      Buffer.from('12').toString('base64url'),
      Buffer.from('2025-07-12T10:11:12.123456Z|9999999999999999999').toString('base64url'),
      Buffer.from('2025-02-30T10:11:12.123456Z|12').toString('base64url'),
      Buffer.from('2025-07-12T24:00:00.000000Z|12').toString('base64url'),
      Buffer.from(`2025-07-12T10:11:12.123456Z|12${nul}`).toString('base64url'),
    ];
    for (const cursor of forged) {
      const res = await h
        .http()
        .get(`/api/v1/audit/events?cursor=${cursor}`)
        .set('authorization', h.as('auditor'))
        .expect(400);
      expect(problemDetails.parse(res.body).detail).toBe('Invalid cursor');
    }
    // A filter with a control character is a 400 at the boundary, never a database error.
    const res = await h
      .http()
      .get('/api/v1/audit/events?entity=core.investment%00')
      .set('authorization', h.as('auditor'))
      .expect(400);
    expect(problemDetails.parse(res.body).type).toMatch(/\/validation$/);
  });

  const page = async (who: string, query: string): Promise<AuditPage> =>
    auditPage.parse(
      (
        await h
          .http()
          .get(`/api/v1/audit/events?${query}`)
          .set('authorization', h.as(who))
          .expect(200)
      ).body,
    );
  const ids = ({ items }: AuditPage): string[] => items.map((e) => e.id);
  const userId = (externalId: string): string =>
    externalId === 'system'
      ? SYSTEM_USER_ID
      : h.dataset.users.find((u) => u.externalId === externalId)!.id;
  interface Written {
    at: string;
    who?: string;
    /** The record it is about, an investment unless its kind is said. */
    on?: string;
    kind?: string;
    reason?: string;
    details?: object;
  }
  /** Events of one action at one time each, by the person and on the record given. */
  const written = async (action: string, events: readonly Written[]): Promise<string[]> => {
    const kept: string[] = [];
    for (const { at, who, on, kind, reason, details } of events) {
      const rows = await h.runtime.db.query<{ id: string }>(
        `insert into audit.event (at, actor_id, actor_type, action, entity, entity_id, reason, details)
         values ($1, $2, 'user', $3, $4, $5, $6, $7) returning id::text`,
        [
          at,
          who === undefined ? null : userId(who),
          action,
          kind ?? 'core.investment',
          on ?? null,
          reason ?? null,
          JSON.stringify(details ?? {}),
        ],
      );
      kept.push(rows[0]!.id);
    }
    return kept;
  };
  const personOf = (externalId: string): string =>
    h.dataset.users.find((u) => u.externalId === externalId)!.displayName;
  const companyOf = (investmentId: string): string => {
    const inv = h.dataset.investments.find((i) => i.id === investmentId)!;
    return h.dataset.portfolioCompanies.find((c) => c.id === inv.portfolioCompanyId)!.name;
  };

  it('is narrowed by who did it and by days in UTC, the first and the last among them', async () => {
    const [first, last, next] = await written('test.days', [
      { at: '2001-02-01T00:00:00Z', who: 'deal.three' },
      { at: '2001-02-01T23:59:59.999999Z', who: 'ops.one' },
      { at: '2001-02-02T00:00:00Z', who: 'deal.three' },
    ]);
    const under = async (query: string) => ids(await page('auditor', `action=test.days&${query}`));
    expect(await under('from=2001-02-01&to=2001-02-01')).toEqual([last, first]);
    expect(await under('from=2001-02-02')).toEqual([next]);
    expect(await under('to=2001-02-01')).toEqual([last, first]);
    expect(await under(`actorId=${userId('deal.three')}`)).toEqual([next, first]);
    await h
      .http()
      .get('/api/v1/audit/events?from=2001-02-30')
      .set('authorization', h.as('auditor'))
      .expect(400);
  });

  it('is searched by the name of the record, and never tells that a hidden one exists', async () => {
    const walled = h.dataset.scenarios.walled_deal![0]!;
    const plain = h.dataset.investments.find((i) => i.id !== walled && i.isActive)!.id;
    const [onPlain, onWalled] = await written('test.names', [
      { at: '2001-03-01T00:00:00Z', on: plain },
      { at: '2001-03-02T00:00:00Z', on: walled },
    ]);
    const named = async (who: string, words: string): Promise<AuditPage> =>
      page(who, `action=test.names&q=${encodeURIComponent(words)}`);
    expect(ids(await named('ops.one', companyOf(plain)))).toEqual([onPlain]);
    // Each word by how it begins, as every search of the portal finds a name.
    expect(ids(await named('ops.one', companyOf(plain).toUpperCase().slice(0, -2)))).toEqual([
      onPlain,
    ]);
    expect(ids(await named('head.one', companyOf(walled)))).toEqual([onWalled]);
    // The event is on the trail for everybody who reads it; the name it is asked by finds nothing.
    expect(ids(await page('ops.one', 'action=test.names'))).toEqual([onWalled, onPlain]);
    expect(await named('ops.one', companyOf(walled))).toEqual(
      await named('ops.one', 'no such company anywhere'),
    );
  });

  it('is read forward as well as back, and ends on a whole latest page', async () => {
    const [one, two, three, four, five] = await written(
      'test.newer',
      [1, 2, 3, 4, 5].map((day) => ({ at: `2001-04-0${day}T00:00:00Z` })),
    );
    const read = (key = ''): Promise<AuditPage> =>
      page('auditor', `action=test.newer&limit=2${key}`);
    const latest = await read();
    expect(ids(latest)).toEqual([five, four]);
    expect(latest.previousCursor).toBeNull();
    const older = await read(`&cursor=${latest.nextCursor}`);
    expect(ids(older)).toEqual([three, two]);
    const oldest = await read(`&cursor=${older.nextCursor}`);
    expect(ids(oldest)).toEqual([one]);
    expect(oldest.nextCursor).toBeNull();
    const back = await read(`&newer=${oldest.previousCursor}`);
    expect(back).toEqual(older);
    // One more came in the meantime: the page stays whole and says there is a newer one.
    const [six] = await written('test.newer', [{ at: '2001-04-06T00:00:00Z' }]);
    const between = await read(`&newer=${back.previousCursor}`);
    expect(ids(between)).toEqual([five, four]);
    expect(between.previousCursor).not.toBeNull();
    const top = await read(`&newer=${between.previousCursor}`);
    expect(ids(top)).toEqual([six, five]);
    expect(top.previousCursor).toBeNull();
    await h
      .http()
      .get(`/api/v1/audit/events?cursor=${older.nextCursor}&newer=${older.previousCursor}`)
      .set('authorization', h.as('auditor'))
      .expect(400);
  });

  it('offers the people and the actions that are on it', async () => {
    await written('test.choices', [
      { at: '2001-05-01T00:00:00Z', who: 'deal.three' },
      { at: '2001-05-02T00:00:00Z', who: 'system' },
    ]);
    const res = await h
      .http()
      .get('/api/v1/audit/choices')
      .set('authorization', h.as('platform_admin'))
      .expect(200);
    const { people, actions } = auditChoices.parse(res.body);
    const names = people.map(({ name }) => name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
    expect(people.map(({ id }) => id)).toContain(userId('deal.three'));
    // What the portal did by itself is somebody's too.
    expect(people).toContainEqual({ id: SYSTEM_USER_ID, name: 'Portfolio Beach system' });
    const byItself = await page('auditor', `action=test.choices&actorId=${SYSTEM_USER_ID}`);
    expect(byItself.items.map(({ actorName }) => actorName)).toEqual(['Portfolio Beach system']);
    // Someone who has done nothing yet is no choice.
    const rows = await h.runtime.db.query<{ id: string }>(
      'select distinct actor_id::text as id from audit.event where actor_id is not null',
    );
    expect(new Set(people.map(({ id }) => id))).toEqual(new Set(rows.map(({ id }) => id)));
    expect(actions).toContain('test.choices');
    expect(actions).toEqual([...new Set(actions)].sort());
  });

  it('calls a record of every kind by its name and its day, to a reader who may open it', async () => {
    const { closings, closingItems, legalTerms, diligenceTasks, icDecisions } = h.dataset;
    const { tradeTickets, changeRequests, capitalNotices, realizationOutlooks } = h.dataset;
    const deal = (id: string | null): string =>
      h.dataset.opportunities!.find((o) => o.id === id)!.name;
    const vehicle = (id: string): string => h.dataset.vehicles.find((v) => v.id === id)!.name;
    const position = (id: string): string =>
      `${companyOf(id)} in ${vehicle(h.dataset.investments.find((i) => i.id === id)!.vehicleId)}`;
    const open = <T extends { investmentId: string | null }>(rows: readonly T[] | undefined): T =>
      rows!.find((r) => r.investmentId !== null && r.investmentId !== walled)!;
    const walled = h.dataset.scenarios.walled_deal![0]!;
    const item = closingItems![0]!;
    const closing = closings!.find((c) => c.id === item.closingId)!;
    const term = legalTerms!.find((t) => t.closingId === closing.id)!;
    const [task, decision] = [diligenceTasks!.find((t) => t.dueDate !== null)!, icDecisions![0]!];
    const [request, outlook] = [open(changeRequests), open(realizationOutlooks)];
    const notice = capitalNotices.find(
      (n) =>
        n.investmentId !== null &&
        n.investmentId !== walled &&
        tradeTickets!.some((t) => t.capitalNoticeId === n.id),
    )!;
    const ticket = tradeTickets!.find((t) => t.capitalNoticeId === notice.id)!;
    const sponsor = h.dataset.sponsors[0]!;
    const q = async (text: string, params: unknown[] = []): Promise<Record<string, string>> =>
      (await h.runtime.db.query<Record<string, string>>(text, params))[0]!;
    const madeOn = `(created_at at time zone 'UTC')::date::text as day`;
    const comment = await q(
      `insert into ops.comment (entity, entity_id, body, created_by)
       values ('core.sponsor', $1, 'Ask for the plan', $2) returning id, ${madeOn}`,
      [sponsor.id, userId('deal.one')],
    );
    const exception = await q(
      `insert into ops.data_exception (source, entity, rule_id, severity)
       values ('accounting_import', 'stg.intake_file', 'TIE-01', 'exception_severity.high')
       returning id, ${madeOn}`,
    );
    const batch = await q(
      `insert into ops.job (job_type) values ('extraction_batch') returning id, ${madeOn}`,
    );
    const kept = (name: string, isShared: boolean) =>
      q(
        `insert into ops.kept_view (owner_id, page, name, filters, is_shared)
         values ($1, '/sponsors', $2, '{}', $3) returning id`,
        [userId('deal.one'), name, isShared],
      );
    const [shared, own] = [await kept('Tier one', true), await kept('Only mine', false)];
    const asked = await q(
      `insert into doc.expected_reminder
         (sending_id, sponsor_id, investment_id, period_end, doc_type, sent_on, created_by)
       select gen_random_uuid(), sponsor_id, id, '2025-03-31', 'doc_type.quarterly_letter', '2025-05-20', $2
         from core.investment where id = $1 returning sending_id as id, sponsor_id`,
      [request.investmentId, userId('ops.one')],
    );
    await q(
      `insert into doc.expected_reminder
         (sending_id, sponsor_id, investment_id, period_end, doc_type, sent_on, created_by)
       select sending_id, sponsor_id, investment_id, period_end, 'doc_type.quarterly_financials', sent_on, created_by
         from doc.expected_reminder where sending_id = $1 returning id`,
      [asked.id],
    );
    const statistic = await q('select id, name, as_of::text as day from rpt.approved_statistic');
    const sentence = await q('select id, code, version::text from rpt.disclosure order by code');
    const called: [kind: string, id: string, name: string, date: string | null][] = [
      ['deal.closing', closing.id, deal(closing.opportunityId), null],
      ['deal.closing_item', item.id, `${item.label}, ${deal(closing.opportunityId)}`, null],
      ['deal.legal_term', term.id, `Transfer restriction, ${deal(closing.opportunityId)}`, null],
      ['deal.diligence_task', task.id, `${task.title}, ${deal(task.opportunityId)}`, task.dueDate],
      ['deal.ic_decision', decision.id, deal(decision.opportunityId), decision.decisionDate],
      [
        'mon.deal_change_request',
        request.id,
        position(request.investmentId),
        request.effectiveDate,
      ],
      ['mon.realization_outlook', outlook.id, position(outlook.investmentId), null],
      ['mon.trade_ticket', ticket.id, position(notice.investmentId!), ticket.fundingDate],
      ['ops.comment', comment.id!, `Comment by ${personOf('deal.one')}`, comment.day!],
      ['ops.data_exception', exception.id!, 'Rule TIE-01', exception.day!],
      ['ops.job', batch.id!, 'Batch of documents', batch.day!],
      ['ops.kept_view', shared.id!, 'Tier one', null],
      [
        'doc.expected_reminder',
        asked.id!,
        h.dataset.sponsors.find((s) => s.id === asked.sponsor_id)!.name,
        '2025-05-20',
      ],
      ['rpt.approved_statistic', statistic.id!, statistic.name!, statistic.day!],
      ['rpt.disclosure', sentence.id!, `${sentence.code}, version ${sentence.version}`, null],
    ];
    await written(
      'test.called',
      called.map(([kind, on]) => ({
        at: '2001-05-01T10:00:00Z',
        kind,
        on,
        reason: `Said of ${kind}`,
      })),
    );
    const { items } = await page('auditor', 'action=test.called');
    expect(
      items.reverse().map(({ entity, record, reason }) => ({ entity, record, reason })),
    ).toEqual(
      called.map(([entity, , name, date]) => ({
        entity,
        record: { name, date },
        reason: `Said of ${entity}`,
      })),
    );
    // And a search of the trail finds each by that name.
    for (const [kind, , name] of called) {
      const found = await page('auditor', `action=test.called&q=${encodeURIComponent(name)}`);
      expect(
        found.items.map(({ entity }) => entity),
        kind,
      ).toContain(kind);
    }
    // A view somebody keeps for themselves is named to nobody else, and a record that is gone to nobody.
    const gone = '0f0e0d0c-0b0a-4908-8706-050403020100';
    await written('test.untold', [
      { at: '2001-05-02T10:00:00Z', kind: 'ops.kept_view', on: own.id!, reason: 'For myself' },
      { at: '2001-05-02T11:00:00Z', kind: 'deal.closing', on: gone, reason: 'Of a deal taken out' },
    ]);
    const untold = await page('auditor', 'action=test.untold');
    expect(untold.items.map(({ record, reason }) => ({ record, reason }))).toEqual([
      { record: null, reason: null },
      { record: null, reason: null },
    ]);
  });

  describe('as evidence', () => {
    const take = (who: string, body: object) =>
      h.http().post('/api/v1/audit/evidence').set('authorization', h.as(who)).send(body);

    it('is every event under the filters, with a hash anybody can work out again', async () => {
      const walled = h.dataset.scenarios.walled_deal![0]!;
      const plain = h.dataset.investments.find((i) => i.id !== walled && i.isActive)!;
      const details = {
        cost: { before: '10.00', after: '12.00' },
        note: { before: null, after: 'Agreed\twith the\nstatement' },
      };
      const [onPlain, onWalled] = await written('test.evidence', [
        { at: '2001-06-01T10:11:12.123Z', who: 'deal.three', on: plain.id, details },
        { at: '2001-06-02T00:00:00Z', who: 'head.one', on: walled, details },
      ]);
      const filters = { action: 'test.evidence', from: '2001-06-01', to: '2001-06-30' };
      const answer = auditEvidence.parse((await take('ops.one', { filters }).expect(201)).body);
      const shown = await page('ops.one', 'action=test.evidence');
      expect(answer.events).toEqual(shown.items);
      expect(answer.made.by).toBe(personOf('ops.one'));
      // The recipe of the first sheet, by hand: cells parted by a tab, each row ended by a line feed.
      const about = [
        onPlain,
        '2001-06-01T10:11:12.123Z',
        personOf('deal.three'),
        'test.evidence',
        'core.investment',
      ];
      const record = [`${plain.investmentNumber} ${companyOf(plain.id)}`, '', plain.id];
      const rows = [
        [
          onWalled,
          '2001-06-02T00:00:00.000Z',
          personOf('head.one'),
          'test.evidence',
          'core.investment',
          '',
          '',
          walled,
          '',
          '',
          '',
          '',
          '',
        ],
        [...about, ...record, 'cost', '10.00', '12.00', '', ''],
        [...about, ...record, 'note', '', 'Agreed with the statement', '', ''],
      ];
      expect(answer.sha256).toBe(
        createHash('sha256')
          .update(rows.map((row) => `${row.join('\t')}\n`).join(''))
          .digest('hex'),
      );
      // The trail keeps the hash with who took it, so a file can be held against it.
      const [event] = (await page('ops.one', 'action=list.export')).items;
      expect(event).toMatchObject({
        at: answer.made.at,
        actorName: answer.made.by,
        entity: 'list',
        entityId: null,
        taken: { list: 'audit', rows: 3, sha256: answer.sha256 },
      });
      // Someone who may open the walled record takes another file: it names it.
      const inside = auditEvidence.parse((await take('head.one', { filters }).expect(201)).body);
      expect(inside.events[0]!.record?.name).toContain(companyOf(walled));
      expect(inside.sha256).not.toBe(answer.sha256);
    });

    it('opens on what was changed, as its page does, and holds an empty trail as well', async () => {
      const inv = h.dataset.investments[0]!;
      await open('deal.three', inv.id, 'req-audit-evidence-1');
      const under = async (filters: object): Promise<string[]> =>
        auditEvidence
          .parse((await take('auditor', { filters }).expect(201)).body)
          .events.map((e) => e.requestId ?? '');
      expect(await under({ record: inv.id })).not.toContain('req-audit-evidence-1');
      expect(await under({ record: inv.id, opened: 'yes' })).toContain('req-audit-evidence-1');
      expect(await under({ action: 'investment.read', record: inv.id })).toContain(
        'req-audit-evidence-1',
      );
      expect(await under({ action: 'test.never' })).toEqual([]);
    });

    it('is for the four roles that read the trail, under filters its page has', async () => {
      for (const who of ['viewer', 'deal_team', 'investor_relations']) {
        await take(who, {}).expect(403);
        await h.http().get('/api/v1/audit/choices').set('authorization', h.as(who)).expect(403);
      }
      for (const who of ['operations', 'approver', 'auditor', 'platform_admin'])
        await take(who, { filters: { action: 'test.never' } }).expect(201);
      await take('auditor', { filters: { actorId: userId('ops.one') } }).expect(400);
      await take('auditor', { filters: { person: 'somebody' } }).expect(400);
      // Half of a character that takes two: the event of the file could not keep it.
      await take('auditor', { filters: { action: 'opened \u{1f332}'.slice(0, -1) } }).expect(400);
    });

    it('says what a large one is for, and is taken in parts when it is larger still', async () => {
      const many = (action: string, n: number) =>
        h.runtime.db.query(
          `insert into audit.event (at, actor_type, action, entity)
           select timestamptz '2001-07-01T00:00:00Z' + n * interval '1 second', 'service', $1, 'test'
             from generate_series(1, $2::int) n`,
          [action, n],
        );
      const kept = async (): Promise<number> => {
        const rows = await h.runtime.db.query<{ n: number }>(
          "select count(*)::int as n from audit.event where action = 'list.export'",
        );
        return rows[0]!.n;
      };
      await many('test.many', 2_001);
      const before = await kept();
      const filters = { action: 'test.many' };
      const refused = problemDetails.parse((await take('auditor', { filters }).expect(422)).body);
      expect(refused.type).toMatch(new RegExp(`/${REASON_NEEDED}$`));
      expect(await kept()).toBe(before);
      const answer = auditEvidence.parse(
        (await take('auditor', { filters, reason: 'Year-end review' }).expect(201)).body,
      );
      expect(new Set(answer.events.map((e) => e.id)).size).toBe(2_001);
      expect((await page('auditor', 'action=list.export')).items[0]!.reason).toBe(
        'Year-end review',
      );
      await many('test.more', 50_001);
      const tooMany = problemDetails.parse(
        (await take('auditor', { filters: { action: 'test.more' } }).expect(422)).body,
      );
      expect(tooMany.detail).toContain('a shorter span of dates');
    });
  });
});
