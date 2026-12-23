import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditPage, problemDetails } from '@pb/contracts';
import type { AuditPage } from '@pb/contracts';
import { schema, withUserContext } from '@pb/db';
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
        ('user', 'closing.item', 'deal.closing_item', '${h.dataset.sponsors[0]!.id}', 'req-audit-where-2', '{}'),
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
    const nameless = await page('closing.item');
    expect(nameless.items[0]?.record).toBeNull();
    expect(nameless.asked).toBe('');
    // An id inside a change says nothing of what it is one of.
    const link = await page('company.move');
    expect(link.items[0]?.changes).toEqual([
      { field: 'sponsor_id', before: h.dataset.sponsors[0]!.name, after: null },
    ]);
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
});
