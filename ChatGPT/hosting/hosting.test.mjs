import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createHandler } from './routes.mjs';
import { quickStore } from './quick.mjs';
import { configuration, sample } from './config.mjs';
const file = (name) => readFile(new URL(name, import.meta.url), 'utf8');
const protocol = await file('protocol.txt');
// The source is the checked-in browser module at the fixed path above.
// eslint-disable-next-line no-unsanitized/method
const { readHoldings, query, checkConnection, units, amount, totals, reconcile } = await import(
  'data:text/javascript;base64,' + Buffer.from(protocol).toString('base64')
);
const pair = generateKeyPairSync('ed25519');
const key = pair.privateKey.export({ format: 'jwk' }).d;
const verifier = pair.publicKey.export({ format: 'jwk' }).x;
const fixture = JSON.parse(await file('../lab/secret/portal_fixture.json'));
const theme = JSON.parse(await file('../../config/brand.json'));
const files = {
  palette: theme.colors,
  displayFace: theme.fonts.display?.join(', '),
  protocol,
  verifier,
  fixture,
  series: theme.colors.chartSeries[0],
  styles:
    (await file('ledger.txt')) +
    (await file('portal-styles.txt')) +
    (await file('portfolio-styles.txt')),
  portfolio: await file('portfolio.txt'),
  comparison: theme.colors.chartSeries[1],
  portals: await file('portals.txt'),
  finance: await file('finance.txt'),
  outlook: await file('outlook.txt'),
  financeStyles: await file('finance-styles.txt'),
  lake: await file('lake.txt'),
  stamp: await file('stamp.txt'),
  close: JSON.parse(await file('close.json')),
  workflow: await file('workflow.txt'),
  workspaceScript: await file('workspace.txt'),
  book: await file('../previews/Finance.html'),
  onboarding: await file('../previews/Onboarding.html'),
  client: await file('client.txt'),
};
const origin = 'https://cameroncastle.com',
  pe = '/secret/pe-portal',
  endpoint = origin + pe + '/rehearsal';

const handle = createHandler(() => new Response('public'), files);
function get(path, headers = {}, env = {}) {
  return handle(new Request(origin + path, { headers }), env);
}
function post(path, data, headers = {}, type = 'application/x-www-form-urlencoded') {
  return handle(
    new Request(origin + path, {
      method: 'POST',
      body: data,
      headers: { origin, 'content-type': type, ...headers },
    }),
    {},
  );
}
const login = await post('/secret/unlock', new URLSearchParams({ code: key }).toString());
const cookie = login.headers.get('set-cookie').split(';')[0];
const cfg = {
  ...sample,
  tenant: 'aaaaaaaa-1111-2222-3333-bbbbbbbbbbbb',
  client: 'bbbbbbbb-1111-2222-3333-cccccccccccc',
  origin: 'https://sample.crm4.dynamics.com',
};
test('public routing and locked endpoints', async () => {
  for (const p of ['/', '/secretary', '/demo/'])
    assert.equal(await (await get(p)).text(), 'public');
  for (const p of [
    '/secret',
    '/secret/',
    pe,
    pe + '/portfolio',
    pe + '/portfolio.js',
    pe + '/session',
    pe + '/config',
    pe + '/client.js',
    pe + '/protocol.js',
    '/secret/onboarding',
    '/secret/close.json',
    '/secret/workflow.js',
    '/secret/workspace.js',
    '/secret/portals.js',
    '/secret/finance.js',
    '/secret/outlook.js',
    '/secret/walkthrough',
  ]) {
    const r = await get(p);
    assert.equal(r.status, 401);
    assert.match(r.headers.get('cache-control'), /no-store/);
    assert.doesNotMatch(await r.text(), /Slate Harbor/);
  }
  assert.equal(
    (await handle(new Request('https://alternate.example/secret', { headers: { cookie } }), {}))
      .status,
    404,
  );
});
test('unlock, destination, wrong key, origin, expiry, key rotation', async () => {
  const form = new URLSearchParams({ code: key, next: pe }).toString();
  assert.equal(
    (await post('/secret/unlock', form, { origin: 'https://another.example' })).status,
    403,
  );
  assert.equal((await post('/secret/unlock', 'code=wrong')).status, 401);
  assert.equal(
    (await post('/secret/unlock', 'code=' + randomBytes(32).toString('base64url'))).status,
    401,
  );
  assert.ok(!cookie.includes(key));
  assert.equal(
    (await get('/secret', { cookie: cookie.replace(/=\d+/, '=1000000000000') })).status,
    401,
  );
  assert.equal((await get('/secret', { cookie: cookie.slice(0, -5) + 'badxx' })).status, 401);
  assert.equal((await post('/secret/unlock', 'z'.repeat(520))).status, 400);
  const r = await post('/secret/unlock', form);
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('location'), pe);
  assert.match(r.headers.get('set-cookie'), /Secure; HttpOnly; SameSite=Lax/);
  assert.equal(
    (
      await post(
        '/secret/unlock',
        new URLSearchParams({ code: key, next: '//outside.example' }).toString(),
      )
    ).headers.get('location'),
    '/secret',
  );
  assert.match(
    (await post('/secret/logout', '', { cookie })).headers.get('set-cookie'),
    /Max-Age=0/,
  );
  assert.equal((await get('/secret', { cookie }, { PE_OWNER_PUBLIC_KEY: 'invalid' })).status, 401);
});
function quickTrial() {
  let now = Date.now();
  const storage = new Map();
  const kv = {
    get: (k) => structuredClone(storage.get(k)),
    put: (k, v) => storage.set(k, structuredClone(v)),
    delete: (k) => storage.delete(k),
  };
  const env = {
    PE_TEAM: {
      getByName(name) {
        assert.equal(name, 'owner-quick-v1');
        return {
          async fetch(url, init) {
            assert.equal(url, 'https://quick.internal/');
            return Response.json(await quickStore(kv, JSON.parse(init.body), now));
          },
        };
      },
    },
  };
  function send(action, fields, credential = '', site = origin) {
    return handle(
      new Request(origin + '/secret/' + action, {
        method: 'POST',
        headers: { cookie: credential, origin: site },
        body: new URLSearchParams(fields),
      }),
      env,
    );
  }
  return {
    send,
    env,
    advance: (ms) => {
      now += ms;
    },
    record: () => storage.get('owner'),
  };
}
test('temporary owner access works across browsers but cannot replace the full owner credential', async () => {
  const { send, env, record } = quickTrial();
  const form = { code: 'T3' };
  assert.equal((await send('quick/setup', form)).status, 403);
  assert.equal((await send('quick/setup', form, cookie, 'https://another.example')).status, 403);
  assert.equal((await send('unlock', form)).status, 401);
  const setup = await send('quick/setup', form, cookie);
  assert.equal(setup.status, 200);
  assert.deepEqual(Object.keys(await setup.json()), ['expires']);
  assert.ok(record().proof && !Object.hasOwn(record(), 'code'));
  assert.equal((await send('unlock', { code: 't3' })).status, 401);
  const first = await send('unlock', { ...form, next: pe });
  assert.equal(first.status, 303);
  assert.equal(first.headers.get('location'), pe);
  assert.match(first.headers.get('set-cookie'), /Path=\/secret; Secure; HttpOnly; SameSite=Lax/);
  const session = first.headers.get('set-cookie').split(';')[0];
  const second = (await send('unlock', form)).headers.get('set-cookie').split(';')[0];
  assert.notEqual(session, second);
  assert.equal((await send('quick/setup', form, session)).status, 403);
  assert.equal((await send('quick/forget', {}, session)).status, 403);
  assert.equal(
    (await get(pe, { cookie: session.replace(/=\d+/, '=1100000000000') }, env)).status,
    401,
  );
  assert.equal((await get(pe, { cookie: session }, env)).status, 200);
  assert.equal(
    (await get(pe, { cookie: session }, { ...env, PE_OWNER_PUBLIC_KEY: 'rotated' })).status,
    401,
  );
  assert.equal((await get(pe, { cookie: session }, {})).status, 401);
  assert.equal((await send('logout', {}, session)).status, 303);
  assert.equal((await get(pe, { cookie: session }, env)).status, 401);
  assert.equal((await get(pe, { cookie: second }, env)).status, 200);
  assert.equal((await send('quick/forget', {}, cookie)).status, 200);
  assert.equal((await get(pe, { cookie: second }, env)).status, 401);
  assert.equal((await send('unlock', form)).status, 401);
  assert.equal((await get(pe, { cookie }, env)).status, 200);
});
test('failed attempts pause temporary access without blocking recovery, expiry caps all sessions', async () => {
  const { send, env, advance } = quickTrial();
  const form = { code: 'Z9' };
  assert.equal((await send('quick/setup', form, cookie)).status, 200);
  for (let i = 0; i < 4; i++) assert.equal((await send('unlock', { code: 'XX' })).status, 401);
  const pause = await send('unlock', { code: 'XX' });
  assert.equal(pause.status, 429);
  assert.equal(pause.headers.get('retry-after'), '900');
  assert.equal((await send('unlock', form)).status, 429);
  assert.equal((await send('unlock', { code: key })).status, 303);
  advance(900000);
  const first = await send('unlock', form);
  assert.equal(first.status, 303);
  const session = first.headers.get('set-cookie').split(';')[0];
  advance(8 * 3600000);
  assert.equal((await get(pe, { cookie: session }, env)).status, 401);
  advance(7 * 24 * 3600000 - 8 * 3600000 - 900000 - 60000);
  const last = await send('unlock', form);
  const finalCookie = last.headers.get('set-cookie').split(';')[0];
  assert.equal((await get(pe, { cookie: finalCookie }, env)).status, 200);
  advance(60000);
  assert.equal((await get(pe, { cookie: finalCookie }, env)).status, 401);
  assert.equal((await send('unlock', form)).status, 401);
});
test('private portfolio has a dedicated sign-in destination, no company connections or file upload route', async () => {
  const path = pe + '/portfolio';
  assert.ok((await (await get(path)).text()).includes('value="' + path + '"'));
  const opened = await post(
    '/secret/unlock',
    new URLSearchParams({ code: key, next: path }).toString(),
  );
  assert.equal(opened.headers.get('location'), path);
  const page = await get(path, { cookie }, { PE_DATAVERSE_CONFIG: JSON.stringify(cfg) });
  assert.equal(page.status, 200);
  assert.ok(page.headers.get('content-security-policy').includes("connect-src 'self';"));
  const html = await page.text();
  assert.match(html, /id="private-portfolio"/);
  assert.doesNotMatch(html, /workspace[.]js/);
  assert.equal(await (await get(pe + '/portfolio.js', { cookie })).text(), files.portfolio);
  assert.equal((await post(path, '', { cookie })).status, 405);
  const session = await (await get(pe + '/session', { cookie })).json();
  assert.deepEqual(Object.keys(session), ['remaining']);
  assert.ok(session.remaining > 0 && session.remaining <= 8 * 3600000);
});
test('book links, onboarding, HEAD and company configuration', async () => {
  assert.match(await (await get('/secret', { cookie })).text(), /href="\/secret\/pe-portal"/);
  assert.match(
    await (await get('/secret/onboarding', { cookie })).text(),
    /Onboarding walkthrough/,
  );
  const head = await handle(new Request(origin + pe, { method: 'HEAD', headers: { cookie } }), {});
  assert.equal(await head.text(), '');
  assert.equal(head.status, 200);
  assert.equal((await (await get(pe + '/config', { cookie })).json()).company, null);
  assert.match(
    await (await get(pe, { cookie }, { PE_DATAVERSE_CONFIG: 'bad' })).text(),
    /configuration needs correction/,
  );
  const live = await get(pe, { cookie }, { PE_DATAVERSE_CONFIG: JSON.stringify(cfg) });
  assert.match(live.headers.get('content-security-policy'), /https:\/\/sample.crm4.dynamics.com/);
  const markup = await live.text();
  assert.match(markup, /Configured. Sign in/);
  assert.ok(markup.includes('--bg:' + theme.colors.ui.bg));
});
test('mapping rejects untrusted origins, bad IDs and injected identifiers', () => {
  assert.deepEqual(configuration(JSON.stringify(cfg)), cfg);
  for (const change of [
    { tenant: [] },
    { secret: 'unexpected' },
    { columns: { ...sample.columns, extra: 'lab_extra' } },
    { client: 'common' },
    { origin: cfg.origin + '@other.example' },
    { origin: cfg.origin + '/x' },
    { table: 'holding; SELECT' },
    { columns: { ...sample.columns, id: 'lab_name' } },
  ])
    assert.throws(() => configuration(JSON.stringify({ ...cfg, ...change })));
  assert.throws(() => query(sample, '2026-02-30'));
  assert.throws(() => query(sample, "2026-01-01' OR 1=1"));
});
test('real HTTP rehearsal negotiates tools, reads the sample and rejects a write', async () => {
  const methods = [];
  const fetcher = async (url, options) => {
    methods.push(JSON.parse(options.body).method);
    return handle(
      new Request(url, { ...options, headers: { ...options.headers, cookie, origin } }),
      {},
    );
  };
  const rows = await readHoldings({ endpoint, mapping: sample, day: fixture.as_of, fetcher });
  assert.deepEqual(methods, [
    'initialize',
    'notifications/initialized',
    'tools/list',
    'tools/call',
  ]);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].fairValue, 9600000);
  assert.equal(rows[0].currency, 'USD');
  const bad = await post(
    pe + '/rehearsal',
    JSON.stringify({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'create_record', arguments: {} },
    }),
    { cookie },
    'application/json',
  );
  assert.ok((await bad.json()).error);
});
function remote(mode) {
  const calls = [];
  const fetcher = async (url, options) => {
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.headers.Authorization, 'Bearer synthetic-token');
    if (options.method === 'DELETE') {
      calls.push('delete');
      return new Response(null, { status: 204 });
    }
    const { id, method, params } = JSON.parse(options.body);
    calls.push(method);
    if (method === 'notifications/initialized') return new Response(null, { status: 202 });
    let result;
    const headers = { 'content-type': 'application/json' };
    if (method === 'initialize') {
      result = { protocolVersion: '2025-06-18', capabilities: { tools: {} } };
      headers['mcp-session-id'] = 'sample';
    } else if (method === 'tools/list') {
      assert.equal(options.headers['Mcp-Session-Id'], 'sample');
      assert.equal(options.headers['MCP-Protocol-Version'], '2025-06-18');
      const tool = {
        name: 'read_query',
        inputSchema: { type: 'object', properties: { sql: { type: 'string' } }, required: ['sql'] },
      };
      if (mode === 'drift') tool.inputSchema.required.push('environment');
      if (mode === 'ambiguous') tool.inputSchema.properties.query = { type: 'string' };
      result = params.cursor
        ? { tools: mode === 'missing' ? [] : [tool] }
        : { tools: [], nextCursor: 'second' };
    } else {
      assert.equal(params.name, 'read_query');
      assert.equal(params.arguments.sql, query(sample, fixture.as_of));
      if (mode === 'denied') return new Response(null, { status: 403 });
      let rows = fixture.records.map((row) => ({
        ...row,
        lab_currency: 'USD',
        lab_asof: fixture.as_of,
      }));
      if (mode === 'duplicate') rows.push(rows[0]);
      if (mode === 'null') rows[0].lab_fairvalueusd = null;
      if (mode === 'overflow') rows = Array(101).fill(rows[0]);
      if (mode === 'wrong-date') rows[0].lab_asof = '2025-09-30';
      if (mode === 'precision') rows[0].lab_costusd = '1.12345';
      result = { structuredContent: { rows } };
      if (mode === 'paged') result.structuredContent['@odata.nextLink'] = 'private';
      if (mode === 'partial') result.structuredContent.isTruncated = true;
      if (mode === 'outer') result.nextCursor = 'next';
      if (mode === 'conflict') result.structuredContent.value = [];
      if (mode === 'short') result.structuredContent.totalCount = 40;
      if (mode === 'text')
        result = { content: [{ type: 'text', text: JSON.stringify({ value: rows }) }] };
      if (mode === 'invalid') return new Response('private non-JSON content', { headers });
      if (mode === 'sse')
        return new Response(
          'data: ' +
            JSON.stringify({ jsonrpc: '2.0', method: 'notifications/progress' }) +
            '\r\n\r\ndata: ' +
            JSON.stringify({ jsonrpc: '2.0', id, result }) +
            '\r\n\r\n',
          { headers: { 'content-type': 'text/event-stream' } },
        );
    }
    return Response.json(
      { jsonrpc: '2.0', id: mode === 'wrong-id' ? 999 : id, result },
      { headers },
    );
  };
  return {
    calls,
    discover: (overrides = {}) =>
      checkConnection({
        endpoint: cfg.origin + '/api/mcp',
        token: 'synthetic-token',
        mapping: cfg,
        fetcher,
        ...overrides,
      }),
    run: () =>
      readHoldings({
        endpoint: cfg.origin + '/api/mcp',
        token: 'synthetic-token',
        mapping: cfg,
        day: fixture.as_of,
        fetcher,
      }),
  };
}
test('delegated transport handles SSE, sessions, pagination and structured rows', async () => {
  for (const mode of ['json', 'sse', 'text']) {
    const r = remote(mode);
    assert.equal((await r.run()).length, 3);
    assert.equal(r.calls.at(-1), 'delete');
  }
});
test('denial, drift, bad RPC ids and unsafe rows stop the import', async () => {
  for (const mode of [
    'denied',
    'missing',
    'wrong-id',
    'duplicate',
    'null',
    'overflow',
    'partial',
    'outer',
    'paged',
    'conflict',
    'short',
    'precision',
    'wrong-date',
  ]) {
    const r = remote(mode);
    await assert.rejects(r.run());
    assert.equal(r.calls.at(-1), 'delete');
  }
});

test('discovery checks the read schema without invoking a tool and always closes its session', async () => {
  for (const mode of ['json', 'drift', 'ambiguous', 'missing']) {
    const r = remote(mode);
    if (mode === 'json')
      assert.deepEqual(await r.discover(), { version: '2025-06-18', parameter: 'sql' });
    else await assert.rejects(r.discover(), /read_query/);
    assert.deepEqual(r.calls, [
      'initialize',
      'notifications/initialized',
      'tools/list',
      'tools/list',
      'delete',
    ]);
  }
});
test('no transport on cancelled requests, missing tokens or changed destinations', async () => {
  const r = remote('json');
  for (const change of [
    { endpoint: origin + pe + '/rehearsal' },
    { endpoint: cfg.origin + '/api/mcp?other' },
    { endpoint: 'https://other.crm4.dynamics.com/api/mcp' },
    {
      mapping: { ...cfg, origin: 'https://other.invalid' },
      endpoint: 'https://other.invalid/api/mcp',
    },
    { token: '' },
    { signal: AbortSignal.abort() },
  ])
    await assert.rejects(r.discover(change));
  assert.deepEqual(r.calls, []);
  assert.throws(() => query({ ...cfg, table: 'other; UPDATE' }, fixture.as_of), /column/);
  assert.throws(
    () => query({ ...cfg, columns: { ...cfg.columns, id: 'x, other' } }, fixture.as_of),
    /column/,
  );
  await assert.rejects(remote('invalid').run(), {
    message: 'The MCP response was not valid JSON.',
  });
});
test('signed-in settings pin one destination, never accept a posted or query string override', async () => {
  const env = { PE_DATAVERSE_CONFIG: JSON.stringify(cfg) };
  const r = await get(pe + '/config?origin=https://other.crm.dynamics.com', { cookie }, env);
  const config = await r.json();
  assert.deepEqual(config.company, cfg);
  assert.ok(config.remaining > 0 && config.remaining <= 8 * 60 * 60 * 1000);
  assert.match(r.headers.get('cache-control'), /no-store/);
  assert.equal(
    (await post(pe + '/config', JSON.stringify(cfg), { cookie }, 'application/json')).status,
    405,
  );
  assert.equal((await get(pe + '/config', {}, env)).status, 401);
  assert.equal(await (await get('/', { cookie }, env)).text(), 'public');
  assert.doesNotMatch(await (await get(pe, {}, env)).text(), /sample.crm|lab_peholding/);
});
test('control totals compare the complete group per currency without floating point rounding', () => {
  const [eur, usd] = totals([
    { currency: 'USD', cost: 0.1, fairValue: '-0.0010' },
    { currency: 'EUR', cost: 700, fairValue: 800 },
    { currency: 'USD', cost: 0.2, fairValue: 1100.1111 },
  ]);
  assert.equal(eur.count, 1);
  assert.equal(amount(usd.cost), '0.30');
  assert.equal(amount(usd.fairValue), '1,100.1101');
  assert.equal(amount(units('-12.2')), '-12.20');
  assert.equal(units('1.23456'), null);
  const source = { count: '2', cost: '0.3000', fairValue: '1,100.1101' };
  assert.match(reconcile(usd, source), /three totals match/);
  assert.match(reconcile(usd, { ...source, fairValue: '1100.11' }), /fair value 0.0001/);
  assert.match(reconcile(usd, { ...source, count: '3' }), /count -1/);
  assert.match(reconcile(usd, { ...source, count: '' }), /Enter all/);
  assert.match(reconcile(usd, { ...source, cost: '1,00' }), /whole count/);
});

test('team workbook passes are distinct from owner access and never authorize shared writes', async () => {
  const team = '/secret/team';
  const form = (value) => new URLSearchParams({ code: value }).toString();
  const issue = () => post(team + '/pass', form(key), { cookie });
  assert.equal((await get(team)).status, 401);
  assert.equal((await post(team + '/pass', form(key))).status, 403);
  assert.equal((await post(team + '/pass', form('invalid'), { cookie })).status, 401);
  assert.equal(
    (await post(team + '/pass', form(key), { cookie, origin: 'https://other.example' })).status,
    403,
  );
  const response = await issue();
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control'), /no-store/);
  const { pass, expires } = await response.json();
  assert.ok(expires > Date.now() && expires <= Date.now() + 8 * 3600000);
  assert.ok(pass !== (await (await issue()).json()).pass);
  assert.equal((await post(team + '/unlock', form(cookie.split('=')[1]))).status, 401);
  assert.equal((await post(team + '/unlock', form(key))).status, 401);
  const guest = await post(team + '/unlock', form(pass));
  assert.equal(guest.status, 303);
  const credentials = guest.headers.get('set-cookie');
  assert.match(credentials, /Path=\/secret\/team; Secure; HttpOnly; SameSite=Strict/);
  const guestHeaders = { cookie: credentials.split(';')[0] };
  const home = await get(team, guestHeaders);
  assert.equal(home.status, 200);
  assert.doesNotMatch(await home.text(), /owner-confirm/);
  assert.equal((await get(team, { cookie })).status, 200);
  assert.equal((await get('/secret', { cookie: cookie.split('=')[0] + '=' + pass })).status, 401);
  assert.equal((await get('/secret/pe-portal/config', guestHeaders)).status, 401);
  assert.equal((await get(team + '/members', guestHeaders)).status, 404);
  assert.equal((await post(team + '/pass', form(key), guestHeaders)).status, 403);
  assert.equal((await get(team, guestHeaders, { PE_OWNER_PUBLIC_KEY: 'unavailable' })).status, 401);
});
