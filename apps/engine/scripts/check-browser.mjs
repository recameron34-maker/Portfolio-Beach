// Opens the built engine (dist-browser) in Chromium under the policy it is served with, and has it
// do what a team does. What it answers, and the books it saves, are compared with the same engine
// in Node. Prints times and sizes, and fails on any difference. PW_CHROMIUM_PATH names the browser,
// as for the end-to-end tests (apps/web/playwright.config.ts).
import { deepStrictEqual, match, ok, rejects, strictEqual } from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { chromium } from '@playwright/test';
import { createLogger } from '@pb/api/dist/common/logging.js';
import { loadMigrations } from '@pb/db';
import { generateDataset } from '@pb/synthetic';
import { openBook, writeBook } from '../dist/book-file.js';
import { Engine } from '../dist/engine.js';
import { HostClock } from '../dist/host-clock.js';
import { readyMadeOr } from '../dist/ready-made.js';
import { configFolder } from '../dist/test/configured.js';
import { addKeptDocument } from '../dist/test/kept-document.js';
import { LISTS, ask, makeReports, openFile, readLists } from '../dist/test/walk.js';

const engine = dirname(dirname(fileURLToPath(import.meta.url)));
const read = (...path) => readFileSync(join(engine, ...path));
const manifest = JSON.parse(read('dist-browser', 'manifest.json').toString());

// An answer that never comes would otherwise hold the job until it is ended from outside.
setTimeout(() => {
  console.error('The engine did not finish within three minutes.');
  process.exit(1);
}, 180_000).unref();

// ---- The site ----------------------------------------------------------------------------------

/** The policy the engine has to run under. Its last part forbids nothing: it has the browser tell. */
const POLICY =
  "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; report-uri /forbidden";
/** Everything the browser found wrong: errors, warnings, what was forbidden, requests elsewhere. */
const complaints = [];
/** What is at each address. */
const site = new Map([
  ['/', ['text/html', '<!doctype html><script type="module" src="/page.js"></script>']],
  ['/page.js', ['text/javascript', "globalThis.engineCode = await import('./client.js');"]],
  ['/client.js', ['text/javascript', read('dist', 'client.js')]],
  ['/favicon.ico', ['image/x-icon', '']],
]);
for (const name of [manifest.worker, ...manifest.files])
  site.set(`/engine/${name}`, [
    name.endsWith('.js') ? 'text/javascript' : 'application/octet-stream',
    read('dist-browser', name),
  ]);

// A person's computer keeps another time and speaks another language than a server. The days of
// what happened are those of its own time zone, so Node, which this is compared with, counts them
// there too; on nothing else of it may an answer depend.
const ELSEWHERE = { timeZone: 'America/Chicago', locale: 'de-DE' };
// This process is the host. The computer in front of it, where the browser runs, is seven minutes
// behind, and nothing on record may show that.
const clock = new HostClock(7 * 60_000, ELSEWHERE.timeZone);
Date.now = () => clock.nowMs();

/** What only a book from before the newest step needs, and everything that was asked for. */
const earlierBook = `/engine/${manifest.files.find((name) => name.startsWith('earlier-book.'))}`;
const asked = new Set();
const server = createServer((request, response) => {
  asked.add(request.url);
  if (request.url === '/forbidden')
    request.on('data', (report) => complaints.push(`forbidden: ${report}`));
  const [type, content] = site.get(request.url) ?? ['text/plain'];
  response.writeHead(content === undefined ? 404 : 200, {
    'content-type': type,
    'content-security-policy': POLICY,
    'x-content-type-options': 'nosniff',
    date: new Date(clock.nowMs()).toUTCString(),
  });
  response.end(content);
}).listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = `http://127.0.0.1:${server.address().port}`;

// ---- The page ----------------------------------------------------------------------------------

const browser = await chromium.launch({
  env: { ...process.env, TZ: ELSEWHERE.timeZone },
  ...(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}),
});
const page = await browser.newPage({ locale: ELSEWHERE.locale });
page.on('console', (message) => complaints.push(`${message.type()}: ${message.text()}`));
page.on('pageerror', (error) => complaints.push(`error: ${error.message}`));
page.on('request', (request) => {
  if (!request.url().startsWith(`${origin}/`)) complaints.push(`elsewhere: ${request.url()}`);
});
await page.goto(origin);
await page.waitForFunction(() => globalThis.engineCode !== undefined);

const START = {
  seat: { id: 'trial-owner', name: 'Alex Example', role: 'owner' },
  organization: 'Example Capital',
  book: null,
  filesUrl: '/files',
};
/** Opens a worker in place of the one before it. */
const openWorker = (name) =>
  page.evaluate((address) => {
    globalThis.engine?.stop();
    const worker = new globalThis.Worker(address, { type: 'module' });
    globalThis.engine = new globalThis.engineCode.EngineClient(worker, (step) =>
      globalThis.performance.mark(step),
    );
  }, `/engine/${name}`);
/** Starts it, and gives how long each step took. */
const start = (input = {}) =>
  page.evaluate(
    async (given) => {
      const { milliseconds, migration } = await globalThis.engine.start(given);
      const at = (step) => globalThis.performance.getEntriesByName(step).at(-1).startTime;
      return { milliseconds, own: Math.round(at('opening') - at('starting')), migration };
    },
    { ...START, ...input },
  );
const send = (request) => page.evaluate((given) => globalThis.engine.request(given), request);
const book = () => page.evaluate(() => globalThis.engine.book());
const reopen = (bytes) => page.evaluate((given) => globalThis.engine.reopen(given), bytes);

// ---- What is said of it ------------------------------------------------------------------------

const say = (line) => console.error(line);
const size = (bytes) => `${(bytes / 1e6).toFixed(2)} MB`;
const started = (what, { milliseconds, own }) =>
  say(`${what}: ${milliseconds} ms, ${own} of them until its own files were there`);
const timed = async (what, run) => {
  const from = performance.now();
  const result = await run();
  say(`${what}: ${Math.round(performance.now() - from)} ms`);
  return result;
};
const contentOf = (bytes) => JSON.parse(gunzipSync(bytes).toString());
const rowsOf = (bytes) =>
  contentOf(bytes).tables.map(({ schema, name, rows }) => `${schema}.${name}: ${rows}`);
/** Every list answers, but for the two nobody is given here (engine.test.ts says why). */
const answered = (lists) => {
  const refused = [...lists].filter(([, answer]) => !answer.startsWith('200 '));
  deepStrictEqual(
    refused.map(([path, answer]) => `${answer.slice(0, 3)} ${path}`),
    ['404 /api/v1/auth/mock-users', '409 /api/v1/wire-instructions'],
  );
};
/** Reading leaves a trace, and the moment of that is each engine's own. */
const withoutMoments = (lists) =>
  [...lists].map(([path, answer]) => [path, answer.replaceAll(/"at":"[^"]*"/g, '"at":""')]);

const sizes = [...site]
  .filter(([at]) => at.startsWith('/engine/') && at !== earlierBook)
  .map(([, [, bytes]]) => bytes);
say(
  `to load: ${size(sizes.reduce((sum, { length }) => sum + length, 0))}; the program is ${size(sizes[0].length)} of it, and ${size(gzipSync(sizes[0]).length)} where the host compresses it`,
);

const migrations = loadMigrations();
const readyMade = read('dist-browser', manifest.files.at(-1));
const config = configFolder();
const inNode = {
  configDir: config.path,
  migrations,
  createDatabase: readyMadeOr(new Blob([readyMade], { type: 'application/x-gzip' }), migrations),
  logger: createLogger('silent'),
  clock,
};

try {
  await openWorker(manifest.worker);
  const empty = await start();
  strictEqual(empty.migration, manifest.migration);
  const settings = await page.workers()[0].evaluate(() => {
    const { timeZone, locale } = new Intl.DateTimeFormat().resolvedOptions();
    return { timeZone, locale };
  });
  deepStrictEqual(settings, ELSEWHERE);
  started('an empty book', empty);
  answered(await timed(`its ${LISTS.length} lists`, () => readLists(send)));

  // The made-up book: a write, a download, and one of each report file.
  const dataset = generateDataset({ profile: 'small', seed: 42 });
  await openWorker(manifest.worker);
  started('the made-up book', await start({ dataset }));
  answered(await timed(`its ${LISTS.length} lists`, () => readLists(send)));
  const { items } = (await ask(send, 'seat', 'GET', '/api/v1/sponsors', 200)).json();
  const opportunity = {
    name: 'Trial Harbor, café and "quotes"',
    companyName: 'Trial Harbor Holdings',
    sponsorId: items[0].id,
    dealType: 'deal_type.co_invest_equity',
    receivedDate: dataset.asOf,
  };
  const written = await ask(send, 'seat', 'POST', '/api/v1/opportunities', 201, opportunity);
  const board = await ask(send, 'seat', 'GET', '/api/v1/monitoring/board/export', 200);
  match(board.headers['content-disposition'], /^attachment; filename=".+\.csv"/);
  say(`${board.headers['content-disposition']}: ${board.bytes.length} bytes`);
  const files = await timed('the report files', () => makeReports(send, dataset));
  for (const file of files)
    say(`  ${file.name}: ${file.bytes.length} bytes, ${await openFile(file)}`);

  // Every moment is the host's, whether the database wrote it down or the API did.
  const newest = async (path) => (await ask(send, 'seat', 'GET', path, 200)).json().items[0];
  const { at } = await newest('/api/v1/audit/events?limit=1');
  const { issuedAt } = await newest('/api/v1/reports/weekly/issues?limit=1');
  for (const moment of [at, issuedAt])
    ok(Math.abs(Date.parse(moment) - Date.now()) < 60_000, `${moment} is not the host's time`);

  // Saved and opened again: nothing is lost, and Node makes the same of it.
  const saved = await timed('the book saved', book);
  say(`the book: ${size(saved.length)}`);
  await timed('the book opened again', () => reopen(saved));
  const again = await book();
  deepStrictEqual(contentOf(again), contentOf(saved));
  // The page tells by the bytes that nothing has changed (EngineClient.book).
  strictEqual(Buffer.compare(again, saved), 0);
  const { id } = written.json();
  const kept = await ask(send, 'seat', 'GET', `/api/v1/opportunities/${id}`, 200);
  strictEqual(kept.json().name, opportunity.name);
  await reopen(saved);
  const node = await Engine.start({ ...START, book: saved }, inNode);
  deepStrictEqual(contentOf(await node.book()), contentOf(saved));
  deepStrictEqual(
    withoutMoments(await readLists(send)),
    withoutMoments(await readLists((request) => node.request(request))),
  );
  await node.close();

  // A book from Node, with a document whose file is kept beside it.
  const db = await openBook(saved, inNode);
  const document = await addKeptDocument(db, ['A made-up page.', 'Total value 1,250,000.00']);
  site.set(`/files/${document.sha256}`, ['application/octet-stream', document.bytes]);
  await reopen(await writeBook(db));
  await db.close();
  const pages = await ask(send, 'seat', 'GET', `/api/v1/documents/${document.id}/pages`, 200);
  deepStrictEqual(pages.json().pages, [{ number: 1, lines: document.lines }]);

  // A book from an earlier version starts from the database of the first ones, which nobody else
  // has to load, and is brought forward. Node makes its tables step by step, and it is the same.
  const before = await openBook(null, { migrations: migrations.slice(0, -1) });
  const earlier = await writeBook(before);
  await before.close();
  ok(!asked.has(earlierBook), 'a book of this version loaded the database of the first ones');
  await timed('a book of an earlier version opened', () => reopen(earlier));
  ok(asked.has(earlierBook), 'a book of an earlier version was made step by step');
  const forward = await Engine.start({ ...START, book: earlier }, inNode);
  deepStrictEqual(rowsOf(await book()), rowsOf(await forward.book()));
  await forward.close();
  answered(await readLists(send));

  // A damaged one is refused, and the one before it stays open.
  await rejects(reopen(saved.slice(0, -100)), /damaged or incomplete/);
  await ask(send, 'seat', 'GET', '/api/v1/auth/me', 200);
  deepStrictEqual(complaints, [], 'the browser found something wrong');

  // A file that did not arrive is said to be missing, and asked for again by the next start.
  const missing = `/engine/${manifest.files[0]}`;
  const there = site.get(missing);
  site.delete(missing);
  await openWorker(manifest.worker);
  await rejects(start(), /could not be loaded\. Check your connection, then try again\./);
  site.set(missing, there);
  await start();
  // A worker that is not there is not waited for.
  await openWorker('no-such-worker.js');
  await rejects(start(), /could not be loaded\. Reload the page to go on\./);
  ok(
    complaints.every((complaint) => complaint.includes('404')),
    complaints.join('\n'),
  );

  say('The browser and Node agree.');
} finally {
  config.remove();
  await browser.close();
  server.close();
}
