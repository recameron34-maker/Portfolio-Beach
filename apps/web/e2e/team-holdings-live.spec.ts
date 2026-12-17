import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { GRAPH_ORIGIN, holdingsRefusal, teamHoldingsConfig } from '@pb/validation';
import { LIVE_PAGE, buildLivePage, checkLiveBundle } from '../scripts/lib/live-page.mjs';
import {
  STAND_IN_TOKEN,
  SYNTHETIC_AS_OF,
  SYNTHETIC_CELLS,
  holdingsResponder,
} from '../src/pages/holdings/responder.js';
import type { ResponderScenario } from '../src/pages/holdings/responder.js';
import { settled } from './fixtures.js';

/*
 * The live Team holdings page, walked end to end (decision 0034, slice A6; CLAUDE.md rule 13).
 * The page is built twice, as build:live builds it and with the stand-in sign-in, and both builds
 * pass the checks of scripts/lib/live-page.mjs. A host of the walk's own serves the stand-in build
 * and a made-up configuration beside it. In the browser the synthetic responder answers Microsoft's
 * two services and every other address is refused; no name resolves and no proxy is used, so
 * nothing leaves this machine. Each walk reads the made-up rows and then holds the host's log to
 * the page's promise: after the configuration is read, the host is asked only for the page's own
 * static files and its own address, each a GET with no body, and no row, finding or total reaches
 * it. The walk calls no API and changes nothing a later spec sees.
 */

test.use({
  launchOptions: {
    ...(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}),
    args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--no-proxy-server'],
  },
});

const madeUp = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../config/${name}`, import.meta.url), 'utf8'));
const WORKBOOK = madeUp('team_holdings_workbook.json');
const TABLE = madeUp('team_holdings_table.json');
/** Where the page reads its configuration: the file beside it (src/pages/holdings/live.ts). */
const CONFIGURATION = '/team-holdings.json';
const PAGE = `/${LIVE_PAGE}`;

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

/** A request as the host received it. */
interface Received {
  method: string;
  path: string;
  headers: string;
  bodyBytes: number;
}

/** The host: the stand-in build's files, the configuration the walk serves beside them, and its log. */
interface Host {
  server: Server;
  origin: string;
  /** The build's files, by their address on the host; a folder whose name starts with a dot is not served. */
  files: Set<string>;
  configuration: string;
  received: Received[];
}

/** A request as the browser sent it. */
interface Sent {
  method: string;
  url: string;
  headers: Record<string, string>;
  postData: string | null;
}

/** The files under a folder, by their path from it with forward slashes, without dot folders. */
function filesUnder(root: string, dir = ''): string[] {
  return readdirSync(join(root, dir)).flatMap((name) => {
    const path = dir === '' ? name : `${dir}/${name}`;
    if (name.startsWith('.')) return [];
    return statSync(join(root, path)).isDirectory() ? filesUnder(root, path) : [path];
  });
}

function startHost(root: string): Promise<Host> {
  const host: Host = {
    server: createServer(),
    origin: '',
    files: new Set(filesUnder(root).map((path) => `/${path}`)),
    configuration: '',
    received: [],
  };
  host.server.on('request', (request, response) => {
    let bodyBytes = 0;
    request.on('data', (chunk: Buffer) => {
      bodyBytes += chunk.length;
    });
    request.on('end', () => {
      const path = request.url ?? '';
      host.received.push({
        method: request.method ?? '',
        path,
        headers: JSON.stringify(request.headers),
        bodyBytes,
      });
      const send = (status: number, type: string, body: string | Buffer): void => {
        response.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
        response.end(body);
      };
      if (request.method !== 'GET') return send(405, 'text/plain', 'GET only');
      if (path === CONFIGURATION) return send(200, TYPES['.json']!, host.configuration);
      if (!host.files.has(path)) return send(404, 'text/plain', 'Not found');
      const file = resolve(root, `.${path}`);
      if (!file.startsWith(`${root}${sep}`)) return send(404, 'text/plain', 'Not found');
      send(200, TYPES[extname(file)] ?? 'application/octet-stream', readFileSync(file));
    });
  });
  return new Promise((done) => {
    host.server.listen(0, '127.0.0.1', () => {
      host.origin = `http://127.0.0.1:${(host.server.address() as AddressInfo).port}`;
      done(host);
    });
  });
}

let scratch = '';
let host: Host | undefined;
const builds = (): { live: string; standIn: string } => ({
  live: join(scratch, 'team-holdings-live'),
  standIn: join(scratch, 'team-holdings-stand-in'),
});

test.beforeAll(async () => {
  test.setTimeout(240_000);
  scratch = String(test.info().config.metadata.scratch);
  const { live, standIn } = builds();
  for (const [dir, isStandIn] of [
    [live, false],
    [standIn, true],
  ] as const) {
    buildLivePage(dir, { standIn: isStandIn });
    const { problems, notes } = checkLiveBundle(dir, { standIn: isStandIn });
    expect(
      problems,
      `${isStandIn ? 'the stand-in' : 'the live'} build: ${notes.join('; ')}`,
    ).toEqual([]);
  }
  host = await startHost(standIn);
});

test.afterAll(async () => {
  await new Promise((done) => (host === undefined ? done(null) : host.server.close(done)));
  for (const dir of Object.values(builds())) rmSync(dir, { recursive: true, force: true });
});

/** What the walk saw of one page: the requests to the host, to Microsoft's services and to anywhere else. */
interface Walk {
  host: Host;
  toHost: Sent[];
  toServices: Sent[];
  elsewhere: string[];
  /** The services' addresses that take the reader's bearer; any other (the file host) takes none. */
  bearerOrigins: string[];
}

/**
 * Serves a configuration beside the page, answers the services it names with the responder in
 * the scenario given, refuses every other address, and opens the page. A configuration the page
 * cannot read names no service, so every address but the host's is refused.
 */
async function openWalk(page: Page, raw: unknown, scenario: ResponderScenario): Promise<Walk> {
  if (host === undefined) throw new Error('the host did not start');
  host.configuration = JSON.stringify(raw);
  host.received = [];
  const parsed = teamHoldingsConfig.safeParse(raw);
  const source = parsed.success ? parsed.data.source : null;
  const bearerOrigins =
    source === null
      ? []
      : source.connection === 'team_tables'
        ? [new URL(source.organization).origin]
        : [GRAPH_ORIGIN];
  const services =
    source?.connection === 'team_workbooks'
      ? [GRAPH_ORIGIN, `https://${source.fileHost}`]
      : bearerOrigins;
  const respond = parsed.success ? holdingsResponder(parsed.data, scenario) : null;
  const walk: Walk = { host, toHost: [], toServices: [], elsewhere: [], bearerOrigins };
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.protocol === 'data:') return;
    const sent: Sent = {
      method: request.method(),
      url: request.url(),
      headers: request.headers(),
      postData: request.postData(),
    };
    if (url.origin === walk.host.origin) walk.toHost.push(sent);
    else if (services.includes(url.origin)) walk.toServices.push(sent);
    else walk.elsewhere.push(`${sent.method} ${sent.url}`);
  });
  page.on('websocket', (socket) => walk.elsewhere.push(`websocket ${socket.url()}`));
  await page.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === walk.host.origin) return route.continue();
    if (respond === null || !services.includes(url.origin)) return route.abort('blockedbyclient');
    const answer = await respond(request.url(), {
      method: request.method(),
      headers: await request.allHeaders(),
    });
    // The services answer a page on another origin, as Microsoft's do, so the browser lets it read them.
    const origin = (await request.headerValue('origin')) ?? walk.host.origin;
    await route.fulfill({
      status: answer.status,
      headers: { ...Object.fromEntries(answer.headers), 'Access-Control-Allow-Origin': origin },
      body: Buffer.from(await answer.arrayBuffer()),
    });
  });
  await page.goto(`${host.origin}${PAGE}`);
  await expect(page.getByTestId('team-holdings')).toBeVisible();
  return walk;
}

/** Signs in through the stand-in and reads the made-up date; nothing is asked of a service before Read. */
async function signInAndRead(page: Page, walk: Walk): Promise<void> {
  await expect(page.getByTestId('team-holdings-made-up')).toContainText('stand-in');
  await page.getByRole('button', { name: 'Sign in with Microsoft' }).click();
  await page.getByLabel('As of').fill(SYNTHETIC_AS_OF);
  expect(walk.toServices, 'a service was asked before Read').toEqual([]);
  await page.getByRole('button', { name: 'Read', exact: true }).click();
}

/** The page as it stands holds no serious or critical WCAG 2.1 AA finding (docs/12). */
async function expectNoSeriousViolations(page: Page): Promise<void> {
  await settled(page);
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const serious = results.violations.filter(
    (v) => v.impact === 'critical' || v.impact === 'serious',
  );
  expect(serious.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
}

/**
 * The page's promise, read from both ends of the wire. The browser's log: the host is asked for
 * the page, then for its configuration once, and after that only for the page's static files and
 * its own address, each a GET with no body, and nothing else leaves the page but the reads, each
 * a GET with no body and no referrer, with the bearer only where a service takes it. The host's
 * log: the same, as it received them. Neither holds a row, finding or total.
 */
async function expectQuietHost(page: Page, walk: Walk, { read }: { read: boolean }): Promise<void> {
  const shown = [
    ...(await page.getByTestId('team-holdings-rows').locator('td').allInnerTexts()),
    ...(await page.getByTestId('team-holdings-totals').locator('td').allInnerTexts()),
  ].map((text) => text.trim());
  const needles = [
    ...SYNTHETIC_CELLS.filter((cell) => cell.length >= 4),
    ...shown.filter((text) => text.length >= 5 && /[\d\s]/.test(text)),
  ];
  expect(needles.length, 'the walk has rows to look for').toBeGreaterThan(10);

  const kind = (path: string): string =>
    path === CONFIGURATION
      ? 'configuration'
      : path === PAGE
        ? 'page'
        : walk.host.files.has(path)
          ? 'static file'
          : `something else: ${path}`;
  const sentPaths = walk.toHost.map((sent) => {
    const url = new URL(sent.url);
    return url.pathname + url.search;
  });
  const kinds = sentPaths.map(kind);
  expect(kinds[0], 'the first request is the page').toBe('page');
  expect(
    kinds.filter((k) => k === 'configuration'),
    'the configuration is read once',
  ).toHaveLength(1);
  const after = kinds.slice(kinds.indexOf('configuration') + 1);
  expect(
    after.filter((k) => k !== 'static file' && k !== 'page'),
    `after the configuration the host was asked for: ${sentPaths.join(', ')}`,
  ).toEqual([]);
  expect(kinds.filter((k) => k.startsWith('something else'))).toEqual([]);
  expect(walk.toHost.map((sent) => [sent.method, sent.postData])).toEqual(
    walk.toHost.map(() => ['GET', null]),
  );

  const received = walk.host.received;
  expect(received.filter((r) => r.path === CONFIGURATION)).toHaveLength(1);
  expect(
    received.map((r) => [r.method, r.bodyBytes, kind(r.path).startsWith('something')]),
  ).toEqual(received.map(() => ['GET', 0, false]));

  const leaks = [
    ...walk.toHost.map((sent) => [sent.url, JSON.stringify(sent.headers), sent.postData ?? '']),
    ...received.map((r) => [r.path, r.headers]),
  ].flatMap((parts) =>
    needles
      .filter((needle) => parts.some((part) => part.includes(needle)))
      .map((n) => `${parts[0]}: ${n}`),
  );
  expect(leaks, 'a row, finding or total reached the host').toEqual([]);

  expect(walk.toServices.length > 0, 'the page asked a service for the rows').toBe(read);
  for (const sent of walk.toServices) {
    const bearer = walk.bearerOrigins.includes(new URL(sent.url).origin);
    expect([sent.method, sent.postData, sent.headers.referer], sent.url).toEqual([
      'GET',
      null,
      undefined,
    ]);
    expect(sent.headers.authorization, sent.url).toBe(
      bearer ? `Bearer ${STAND_IN_TOKEN}` : undefined,
    );
  }
  expect(walk.elsewhere, 'a request went somewhere the walk does not answer').toEqual([]);
}

test.describe('the live Team holdings page', () => {
  test('reads the made-up workbook and its layout, and its host sees only GETs of its own files @a11y', async ({
    page,
  }) => {
    const walk = await openWalk(page, WORKBOOK, 'rows');
    await signInAndRead(page, walk);
    await expect(page.getByTestId('team-holdings-rows')).toContainText('Kelpwood Health');
    await expect(page.getByTestId('team-holdings-totals')).toContainText('EUR');
    await expectNoSeriousViolations(page);
    await page.getByRole('button', { name: "Read the workbook's layout" }).click();
    await page.getByTestId('team-holdings-signature').waitFor();
    await expectNoSeriousViolations(page);
    await expectQuietHost(page, walk, { read: true });
  });

  test('reads the made-up table over pages, and its host sees only GETs of its own files', async ({
    page,
  }) => {
    const walk = await openWalk(page, TABLE, 'paging');
    await signInAndRead(page, walk);
    await expect(page.getByTestId('team-holdings-status')).toContainText(
      'from the table in 2 pages',
    );
    await expect(page.getByTestId('team-holdings-rows')).toContainText('Kelpwood Health');
    expect(walk.toServices).toHaveLength(2);
    await expectQuietHost(page, walk, { read: true });
  });

  test('says why when the table refuses the reader, and its host still sees only GETs of its own files', async ({
    page,
  }) => {
    const walk = await openWalk(page, TABLE, 'denied');
    await signInAndRead(page, walk);
    await expect(page.getByTestId('team-holdings-status')).toContainText(
      holdingsRefusal('denied').sentence,
    );
    await expect(page.getByTestId('team-holdings-rows')).toHaveCount(0);
    await expectQuietHost(page, walk, { read: true });
  });

  test('stops before any sign-in on a configuration it cannot read, and asks its host for nothing more @a11y', async ({
    page,
  }) => {
    const walk = await openWalk(page, { signIn: {}, source: {} }, 'rows');
    await expect(page.getByTestId('team-holdings-stopped')).toContainText('reads nothing');
    await expect(page.getByRole('button', { name: 'Sign in with Microsoft' })).toHaveCount(0);
    await expectNoSeriousViolations(page);
    await expectQuietHost(page, walk, { read: false });
  });
});
