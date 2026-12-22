import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Server } from 'node:http';
import { ROUTES, documentAddResult, problemDetails } from '@pb/contracts';
import type { RouteDefinition } from '@pb/contracts';
import { FILE_BODY_LIMIT_BYTES, JSON_BODY_LIMIT_BYTES } from '@pb/api/dist/common/request-rules.js';
import { approveStatistic, startHarness } from '@pb/api/dist/test/harness.js';
import type { Harness } from '@pb/api/dist/test/harness.js';
import { createPageApp } from './page-app.js';
import type { PageApp } from './page-app.js';
import type { EngineRequest, EngineResponse } from './protocol.js';
import { comparable, jsonOf, meaningfulHeaders, overHttp } from './test/over-http.js';
import type { Send } from './test/over-http.js';

/*
 * The API through its own server (Express, apps/api/src/app.ts) and through the page adapter,
 * over one database: the same request gets the same status, the same body and the same
 * meaningful headers from both (decision 0041, D1).
 */

const NIL = '00000000-0000-4000-8000-000000000000';
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
const MOMENT = /\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z/g;

interface Asked extends Partial<EngineRequest> {
  path: string;
  /** A role or a person of the made-up dataset; left out, nobody is signed in. */
  who?: string;
}

type Compared = ReturnType<typeof comparable>;

describe('the API through the page adapter', () => {
  let h: Harness;
  let page: PageApp;
  let server: Send;

  beforeAll(async () => {
    h = await startHarness();
    server = await overHttp(h.app.getHttpServer() as Server);
    page = await createPageApp(h.runtime);
  });
  afterAll(async () => {
    await page.close();
    await h.close();
  });

  let sent = 0;
  const asked = ({ who, headers, body, ...rest }: Asked): EngineRequest => ({
    method: 'GET',
    body: body ?? null,
    ...rest,
    headers: {
      'x-request-id': `req-parity-${++sent}`,
      ...(who === undefined ? {} : { authorization: h.as(who) }),
      ...(body === undefined || body === null ? {} : { 'content-type': 'application/json' }),
      ...headers,
    },
  });

  /** The page's answer, after it was found equal to the server's. */
  const same = async (request: Asked): Promise<Compared & { answer: EngineResponse }> => {
    const input = asked(request);
    const expected = comparable(await server(input));
    const answer = await page.handle(input);
    const given = comparable(answer);
    expect(given, `${input.method} ${input.path} as ${request.who ?? 'nobody'}`).toEqual(expected);
    return { ...given, answer };
  };

  /** Two writes make two records: their ids are compared by the order they appear in, and the moment of each is its own. */
  const recordOf = (compared: Compared): Compared => {
    const seen: string[] = [];
    const body = compared.body.replace(MOMENT, '<moment>').replace(UUID, (id) => {
      if (!seen.includes(id)) seen.push(id);
      return `<id ${seen.indexOf(id)}>`;
    });
    return { ...compared, body };
  };

  const reads = (withParams: boolean): RouteDefinition[] =>
    ROUTES.filter((r) => r.method === 'GET' && r.path.includes('{') === withParams);

  it.each(['operations', 'viewer', undefined])('answers every list for %s', async (who) => {
    const statuses = new Map<number, number>();
    for (const route of reads(false)) {
      const { status } = await same({ path: route.path, ...(who === undefined ? {} : { who }) });
      statuses.set(status, (statuses.get(status) ?? 0) + 1);
    }
    // Each kind of answer is among them, so the comparison is about more than one refusal.
    if (who === undefined) expect(statuses.get(401)).toBeGreaterThan(40);
    else expect(statuses.get(200)).toBeGreaterThan(30);
    if (who === 'viewer') expect(statuses.get(403)).toBeGreaterThan(5);
  });

  it('answers every detail, with its entity tag', async () => {
    let details = 0;
    let tagged = 0;
    for (const route of reads(true)) {
      const list = route.path.slice(0, route.path.indexOf('/{'));
      const rows = jsonOf(await page.handle(asked({ path: list, who: 'operations' }))) as
        { items?: { id?: string }[] } | { id?: string }[];
      const items = Array.isArray(rows) ? rows : (rows.items ?? []);
      const id = items.find((row) => typeof row.id === 'string')?.id ?? NIL;
      const path = route.path
        .replace(/\{(id|investmentId)\}/, id)
        .replace('{code}', 'client_quarterly_workbook')
        .replace('{format}', 'pdf');
      const { status, headers } = await same({ path, who: 'operations' });
      if (status === 200) details += 1;
      if (headers.etag !== undefined) tagged += 1;
    }
    expect(details).toBeGreaterThan(12);
    expect(tagged).toBeGreaterThan(3);
  });

  it('refuses the same requests in the same words', async () => {
    const investments = '/api/v1/investments';
    const json = { 'content-type': 'application/json' };
    const refused: [number, Asked][] = [
      [400, { path: `${investments}?limit=many`, who: 'viewer' }],
      [400, { path: `${investments}?limit=1&limit=2`, who: 'viewer' }],
      [400, { path: `${investments}?asOf=2025-02-31`, who: 'viewer' }],
      [404, { path: `${investments}/not-an-id`, who: 'viewer' }],
      [400, { path: `${investments}/%FF`, who: 'viewer' }],
      [400, { path: `${investments}/%ZZ`, who: 'viewer', headers: json }],
      [400, { method: 'POST', path: '/api/v1/opportunities', who: 'deal_team', body: '{}' }],
      [400, { method: 'POST', path: '/api/v1/opportunities', who: 'deal_team', body: '{"a":' }],
      [400, { method: 'POST', path: '/api/v1/opportunities', who: 'deal_team', body: '"text"' }],
      [400, { method: 'POST', path: '/api/v1/opportunities', who: 'deal_team', headers: json }],
      [400, { method: 'POST', path: '/api/v1/opportunities', who: 'deal_team' }],
      [
        400,
        {
          method: 'POST',
          path: '/api/v1/opportunities',
          who: 'deal_team',
          headers: { 'content-type': 'text/plain' },
          body: '{}',
        },
      ],
      [
        413,
        {
          method: 'POST',
          path: '/api/v1/opportunities',
          who: 'deal_team',
          body: JSON.stringify({ name: 'x'.repeat(JSON_BODY_LIMIT_BYTES) }),
        },
      ],
      [401, { path: investments }],
      [401, { path: investments, headers: { authorization: 'Bearer nobody.known' } }],
      [401, { path: investments, headers: { authorization: 'Basic abc' } }],
      [401, { path: '/api/v1/no-such-route/1' }],
      [403, { path: '/api/v1/audit/events', who: 'viewer' }],
      [403, { method: 'POST', path: '/api/v1/opportunities', who: 'viewer', body: '{}' }],
      [404, { path: `${investments}/${NIL}`, who: 'viewer' }],
      [404, { path: '/api/v1/no-such-route?x=1', who: 'viewer' }],
      [404, { path: '/', who: 'viewer' }],
      [404, { method: 'PUT', path: investments, who: 'viewer', body: '{}' }],
      [404, { method: 'DELETE', path: `${investments}/${NIL}`, who: 'viewer' }],
    ];
    for (const [expected, request] of refused) {
      const { status, headers, answer } = await same(request);
      if (request.path !== '/api/v1/no-such-route/1')
        expect(status, `${request.method ?? 'GET'} ${request.path}`).toBe(expected);
      expect(headers['content-type']).toBe('application/problem+json; charset=utf-8');
      const problem = problemDetails.parse(jsonOf(answer));
      expect(problem.request_id).toBe(headers['x-request-id']);
    }
    // One of them names what is wrong with the body, field by field.
    const { answer } = await same(refused[6]![1]);
    expect(problemDetails.parse(jsonOf(answer)).errors?.length).toBeGreaterThan(2);
  });

  it('reads a path in either case, with a slash at the end, and answers HEAD', async () => {
    for (const path of [
      '/API/v1/Investments',
      '/api/v1/investments/',
      '/api/v1/investments/?limit=1',
    ])
      expect((await same({ path, who: 'viewer' })).status).toBe(200);
    const head = await same({ method: 'HEAD', path: '/api/v1/investments', who: 'viewer' });
    expect(head.status).toBe(200);
    expect(head.body).toBe('');
  });

  it('gives each request an id of its own when it brings none that can be used', async () => {
    for (const headers of [{ 'x-request-id': '' }, { 'x-request-id': 'has a space' }]) {
      const input = asked({ path: '/health/live', headers });
      const [fromServer, fromPage] = [await server(input), await page.handle(input)];
      expect(fromPage.status).toBe(fromServer.status);
      expect(fromPage.headers['x-request-id']).toMatch(/^[\w-]{8,}$/);
      expect(fromPage.headers['x-request-id']).not.toBe(fromServer.headers['x-request-id']);
    }
  });

  it('hides nothing and tells nothing of a fault', async () => {
    const { documents } = h.runtime.adapters;
    const list = vi.spyOn(documents, 'list').mockRejectedValue(new Error('made-up fault'));
    const { status, body } = await same({
      method: 'POST',
      path: '/api/v1/documents/index',
      who: 'operations',
      body: '{}',
    });
    expect(status).toBe(500);
    expect(body).not.toContain('made-up fault');
    list.mockRestore();
  });

  const opportunity = (name: string): string => {
    const fund = h.dataset.sponsorFunds.find((f) => f.strategy !== 'strategy.credit')!;
    return JSON.stringify({
      name,
      companyName: 'Trial Cedar Holdings',
      sponsorId: fund.sponsorId,
      sponsorFundId: fund.id,
      dealType: 'deal_type.co_invest_equity',
      receivedDate: h.dataset.asOf,
      targetCommitment: '15000000.00',
    });
  };

  it('writes the same record, with its version, and refuses a stale one', async () => {
    const create = (key: string): EngineRequest =>
      asked({
        method: 'POST',
        path: '/api/v1/opportunities',
        who: 'deal_team',
        headers: { 'idempotency-key': key, 'x-request-id': 'req-parity-create' },
        body: opportunity('Trial Cedar, café and "quotes"'),
      });
    const made = [
      await server(create('parity-create-1')),
      await page.handle(create('parity-create-2')),
    ] as const;
    expect(made[1].status).toBe(201);
    expect(recordOf(comparable(made[1]))).toEqual(recordOf(comparable(made[0])));

    const [first, second] = made.map((answer) => (jsonOf(answer) as { id: string }).id);
    const detail = await same({ path: `/api/v1/opportunities/${second}`, who: 'deal_team' });
    expect(detail.headers.etag).toBe('"1"');
    // A read is never conditional, so the tag it was read at does not turn it into a 304.
    const again = await same({
      path: `/api/v1/opportunities/${second}`,
      who: 'deal_team',
      headers: { 'if-none-match': '"1"' },
    });
    expect(again.status).toBe(200);

    const change = (id: string | undefined, ifMatch: string): EngineRequest =>
      asked({
        method: 'PATCH',
        path: `/api/v1/opportunities/${id}`,
        who: 'deal_team',
        headers: { 'if-match': ifMatch, 'x-request-id': 'req-parity-change' },
        body: '{"nextStep":"Call the made-up sponsor"}',
      });
    const changed = [
      await server(change(first, '"1"')),
      await page.handle(change(second, '"1"')),
    ] as const;
    expect(recordOf(comparable(changed[1]))).toEqual(recordOf(comparable(changed[0])));

    const advance = (ifMatch: string): Asked => ({
      method: 'POST',
      path: `/api/v1/opportunities/${second}/commands`,
      who: 'deal_team',
      headers: { 'if-match': ifMatch },
      body: '{"command":"advance"}',
    });
    expect((await same(advance('"99"'))).status).toBe(412);
    expect((await same(advance('not a tag'))).status).toBe(400);
  });

  it('answers a repeated write with what the other carrier stored', async () => {
    const request = (key: string, name: string): EngineRequest =>
      asked({
        method: 'POST',
        path: '/api/v1/opportunities',
        who: 'deal_team',
        headers: { 'idempotency-key': key, 'x-request-id': 'req-parity-repeat' },
        body: opportunity(name),
      });
    const count = async (): Promise<number> =>
      (
        await h.runtime.db.query<{ n: number }>('select count(*)::int as n from deal.opportunity')
      )[0]!.n;
    for (const [firstBy, thenBy, key] of [
      [server, page.handle, 'parity-repeat-1'],
      [page.handle, server, 'parity-repeat-2'],
    ] as const) {
      const first = await firstBy(request(key, `Trial ${key}`));
      const after = await count();
      const repeat = await thenBy(request(key, `Trial ${key}`));
      expect(repeat.status).toBe(first.status);
      expect(meaningfulHeaders(repeat.headers)).toEqual({
        ...meaningfulHeaders(first.headers),
        'idempotency-replayed': 'true',
      });
      // The stored answer is the same record; the database keeps its fields in an order of its own.
      expect(jsonOf(repeat)).toEqual(jsonOf(first));
      expect(await count()).toBe(after);
      const reused = comparable(await thenBy(request(key, 'Another body')));
      expect(reused.status).toBe(422);
      expect(comparable(await firstBy(request(key, 'Another body')))).toEqual(reused);
    }
    expect((await same(request('bad key with spaces', 'Trial') as Asked)).status).toBe(400);
  });

  it('takes in a file larger than any other body, where a file is taken in, and gives it back', async () => {
    const bytes = Buffer.concat([
      Buffer.from('%PDF-1.7 made up'),
      Buffer.alloc(JSON_BODY_LIMIT_BYTES),
    ]);
    const add = (path: string, fileName: string): Asked => ({
      method: 'POST',
      path,
      who: 'operations',
      body: JSON.stringify({ fileName, contentBase64: bytes.toString('base64') }),
    });
    const made = jsonOf(await page.handle(asked(add('/API/v1/documents/', 'Café “one”.pdf'))));
    const { document } = documentAddResult.parse(made);
    // The same content again is the same document, whichever of the two is asked.
    const again = await same(add('/api/v1/documents?again=1', 'Another name.pdf'));
    expect(again.status).toBe(201);
    expect(documentAddResult.parse(jsonOf(again.answer))).toEqual({ document, alreadyHere: true });
    const file = await same({ path: `/api/v1/documents/${document!.id}/file`, who: 'viewer' });
    expect(file.status).toBe(200);
    expect(file.headers['content-disposition']).toMatch(/^attachment; filename="Caf_ _one_.pdf"; /);
    expect(Buffer.compare(Buffer.from(file.answer.body), bytes)).toBe(0);

    const over = JSON.stringify({
      fileName: 'a.pdf',
      contentBase64: 'A'.repeat(FILE_BODY_LIMIT_BYTES),
    });
    expect(
      (await same({ method: 'POST', path: '/api/v1/documents', who: 'operations', body: over }))
        .status,
    ).toBe(413);
    // The path below it takes no file, so it takes no larger body than any other.
    expect(
      (await same(add(`/api/v1/documents/${document!.id}/commands`, 'Café one.pdf'))).status,
    ).toBe(413);
  });

  it('downloads the same files', async () => {
    const csv = await same({
      path: '/api/v1/analytics/value-creation/export',
      who: 'operations',
    });
    expect(csv.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(csv.headers['content-disposition']).toMatch(/^attachment; filename="/);

    const post = async (path: string, who: string, body: object, key: string): Promise<unknown> => {
      const answer = await page.handle(
        asked({
          method: 'POST',
          path,
          who,
          headers: { 'idempotency-key': key },
          body: JSON.stringify(body),
        }),
      );
      expect(answer.status, `${path}: ${JSON.stringify(comparable(answer))}`).toBeLessThan(300);
      return jsonOf(answer);
    };
    // A reporting package taken to Approved through the page, and its files read through both.
    const clientId = h.dataset.users.find((u) => u.externalId === 'ir.one')!.clientIds[0]!;
    const periodEnd = '2024-12-31';
    await approveStatistic(h, periodEnd);
    const packages = '/api/v1/report-packages';
    const { id } = (await post(
      packages,
      'ir.one',
      { clientId, periodEnd, asOf: h.dataset.asOf, basis: 'gross', label: 'preliminary' },
      'parity-package',
    )) as { id: string };
    const command = (who: string, body: object, key: string): Promise<unknown> =>
      post(`${packages}/${id}/commands`, who, body, key);
    const generated = (await command('ir.one', { command: 'generate' }, 'parity-generate')) as {
      state: string;
    };
    if (generated.state === 'QAFailed')
      await command(
        'head.one',
        { command: 'overrideQa', reason: 'Reviewed with operations; the breaks are understood' },
        'parity-override',
      );
    await command('ir.one', { command: 'submit' }, 'parity-submit');
    const approved = (await command('head.one', { command: 'approve' }, 'parity-approve')) as {
      files: { code: string; vehicleRef: string | null }[];
    };
    expect(approved.files.length).toBeGreaterThanOrEqual(3);
    for (const file of approved.files) {
      const query = file.vehicleRef === null ? '' : `?vehicle=${file.vehicleRef}`;
      const { status, headers, answer } = await same({
        path: `${packages}/${id}/files/${file.code}${query}`,
        who: 'ir.one',
      });
      expect(status).toBe(200);
      expect(headers['content-disposition']).toMatch(/^attachment; filename=/);
      expect(Number(headers['content-length'])).toBe(answer.body.length);
      // A workbook, a document or a deck: a zip file, whole.
      expect([...answer.body.slice(0, 4)]).toEqual([0x50, 0x4b, 3, 4]);
    }
  });
});
