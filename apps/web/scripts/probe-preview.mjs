// Serves dist-preview statically and walks it in headless Chromium: journey 1 against the recorded
// preview, every route of src/app/router.tsx for six users with the recording-miss detector, and
// the simulated workflow journeys at the API level inside the page. One line per check, a summary,
// and a non-zero exit on any failure. Checks that need recordings an endpoint has not produced yet
// (it answered 501 when the preview was built) are skipped with a line that says so.
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { chromium } from '@playwright/test';
import {
  D,
  addDays,
  dateWords,
  latestQuarterEndOnOrBefore,
  nextQuarterEnd,
  toDollars,
  valueCreationRollup,
} from '@pb/calc';
import { canonicalJson, readsPipeline } from '@pb/contracts';
import { readDocumentLayout } from '@pb/docx';
import { contentVehicles, pdfFigure, runReportQa } from '@pb/report-engine';
import {
  accountingExports,
  failingPackageCase,
  generateDataset,
  withSalesCapitalAndLimits,
} from '@pb/synthetic';
import { readsRegister } from '@pb/workflows';
import { readPdf } from '@pb/pdf';
import { nodeInflate } from '@pb/pdf/node';
import { EMU_PER_POINT, readDeckLayout } from '@pb/pptx';
import { readWorkbook } from '@pb/xlsx';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { CALENDAR_MONTHS, calendarYears, keyFor } from './preview-plan.mjs';
import { bankDetailLeaks } from './preview-wires.mjs';

const root = resolve(process.env.PB_PREVIEW_OUT ?? 'dist-preview');
const shell = join(root, 'index.html');
const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.csv': 'text/csv',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
};
function requestedPath(url) {
  try {
    return resolve(root, `.${decodeURIComponent(url.split('?')[0])}`);
  } catch {
    return shell;
  }
}
const server = createServer((req, res) => {
  // Only files inside the preview directory are served; anything else (including path traversal
  // and unknown routes) gets the app shell, as a static host would.
  const requested = requestedPath(req.url ?? '/');
  const inside = requested.startsWith(root + sep);
  const file =
    inside && existsSync(requested) && !statSync(requested).isDirectory() ? requested : shell;
  res.setHeader('content-type', types[extname(file)] ?? 'application/octet-stream');
  createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;

/** Sends a raw request path (fetch would normalize the dot segments away before sending). */
function rawGet(path) {
  return new Promise((done, fail) => {
    const req = request({ host: '127.0.0.1', port: server.address().port, path }, (res) => {
      let body = '';
      res.on('data', (chunk) => {
        body += chunk;
      });
      res.on('end', () => done({ type: res.headers['content-type'], body }));
    });
    req.on('error', fail);
    req.end();
  });
}

const d = withSalesCapitalAndLimits(generateDataset({ profile: 'small', seed: 42 }));
const walledId = d.scenarios.walled_deal[0];
const walledName = d.portfolioCompanies.find(
  (c) => c.id === d.investments.find((i) => i.id === walledId).portfolioCompanyId,
).name;
const by = (id) => d.users.find((u) => u.externalId === id);

/** What the build recorded for a credential's GET, read straight from fixtures.json. */
const fixtures = JSON.parse(readFileSync(join(root, 'preview', 'fixtures.json'), 'utf8'));
/** The book the simulated intakes work over, for the dates and names of the bundled samples. */
const book = JSON.parse(readFileSync(join(root, 'preview', 'book.json'), 'utf8'));
/** The thresholds the pages and the simulation read (config/definitions.json). */
const definitions = JSON.parse(
  readFileSync(new URL('../../../config/definitions.json', import.meta.url), 'utf8'),
);
/** The missing-value placeholder a file writes where a figure is not on record (config/brand.json). */
const { missingValue } = JSON.parse(
  readFileSync(new URL('../../../config/brand.json', import.meta.url), 'utf8'),
);
function recorded(credential, path) {
  const response = fixtures.responses[keyFor(credential, 'GET', path)];
  if (response === undefined) return { status: undefined, json: undefined };
  const text = fixtures.bodies[response.body];
  return { status: response.status, json: response.status === 200 ? JSON.parse(text) : undefined };
}

const results = [];
const check = (name, ok, detail = '') =>
  results.push({ status: ok ? 'PASS' : 'FAIL', name, detail });
const skip = (name, reason) => results.push({ status: 'SKIP', name, detail: reason });
const NOT_RECORDED = 'skipped: endpoint not recorded';
/** SHA-256 as the API takes it, to verify a lock text the simulation hashed in the page. */
const sha256 = (text) => createHash('sha256').update(text).digest('hex');

const browser = await chromium.launch(
  process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
);
// The demo tells days where its visitor is; what this probe holds against them it counts in UTC.
const page = await browser.newPage({ timezoneId: 'UTC' });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});

async function signIn(externalId) {
  await page.goto(`${origin}/#/sign-in`);
  await page.getByRole('button', { name: new RegExp(by(externalId).displayName) }).click();
  await page
    .getByTestId('current-user')
    .filter({ hasText: by(externalId).displayName })
    .waitFor();
}

/**
 * The shim answers inside the page, so these requests never reach the network: wait until it has
 * nothing in flight and has answered nothing new for a quiet spell.
 */
async function settle(quietMs = 350, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  let last = -1;
  let quietSince = Date.now();
  while (Date.now() < deadline) {
    const a = await page.evaluate(
      () => globalThis.__pbPreviewActivity ?? { inflight: 0, total: 0 },
    );
    if (a.inflight > 0 || a.total !== last) {
      last = a.total;
      quietSince = Date.now();
    } else if (Date.now() - quietSince >= quietMs) return;
    await page.waitForTimeout(50);
  }
  throw new Error('the page did not settle');
}

const misses = () => page.evaluate(() => [...(globalThis.__pbPreviewMisses ?? [])]);

/** Takes the table of that name away and reads the workbook back: what its first sheet says, its headings and its rows. */
async function takenAway(title) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: `Download: ${title}`, exact: true }).click(),
  ]);
  const bytes = new Uint8Array(readFileSync(await download.path()));
  const { sheets, problem } = await sheetsOf(bytes);
  const [about, table] = sheets;
  const [headings = [], ...rows] = table?.rows ?? [];
  return {
    name: download.suggestedFilename(),
    problem,
    says: new Map((about?.rows ?? []).map(([label, words]) => [label, words])),
    headings,
    rows,
    text: JSON.stringify(sheets),
  };
}
/** The day a cell of a workbook holds, which it keeps as a count of days. */
const dayIn = (serial) =>
  new Date(Math.round((Number(serial) - 25_569) * 86_400_000)).toISOString().slice(0, 10);

// ---- Static server and journey 1 (the original checks) ------------------------------------

for (const path of ['/../package.json', '/%2e%2e/package.json', '/assets/../../package.json']) {
  const r = await rawGet(path);
  check(
    `server: ${path} stays inside the preview directory`,
    r.type === 'text/html' && !r.body.includes('"name": "@pb/web"'),
  );
}

await page.goto(`${origin}/#/portfolio`);
await page.waitForURL(/#\/sign-in$/);
check('anonymous redirected to sign-in', page.url().includes('#/sign-in'));
await signIn('viewer.one');
check(
  'mock identity banner shown',
  await page
    .getByRole('status')
    .first()
    .innerText()
    .then((t) => t.includes('synthetic data only')),
);
await page.goto(`${origin}/#/portfolio`);
await page.getByTestId('portfolio-count').waitFor();
const viewerGrid = await page.getByTestId('portfolio-grid').innerText();
check(
  'viewer: grid rendered with positions',
  (await page.getByTestId('portfolio-count').innerText()).includes('positions shown'),
);
check('viewer: walled deal absent', !viewerGrid.includes(walledName), walledName);
await page.goto(`${origin}/#/portfolio/${walledId}`);
await page.getByTestId('error-state').waitFor();
check(
  'viewer: walled detail is not found',
  ((await page.getByTestId('error-state').textContent()) ?? '').includes('Investment not found'),
);
await page.goto(`${origin}/#/data/health`);
await page.getByTestId('data-health-checks').waitFor();
check('viewer: data health renders', true);
{
  // One rule for the two pages (issue 48, F2): Data health counts the Locked valuations of the
  // latest quarter as the valuation board does, the sponsor that closes its books a few days
  // early (period_end_shift) in the quarter it reports for.
  const health = recorded('viewer.one', '/api/v1/data-health').json;
  const board = recorded('viewer.one', '/api/v1/valuations?limit=200').json;
  const latest = board?.periods?.[0];
  const locked = (board?.items ?? []).filter(
    (row) => row.quarterEnd === latest && row.state === 'Locked',
  );
  check(
    "data health: the Locked valuations of the latest quarter are the valuation board's count, the early reporter among them",
    latest !== undefined &&
      health?.latestValuationQuarter === latest &&
      health?.lockedValuationsLatestQuarter === locked.length &&
      locked.some((row) => row.periodEnd !== row.quarterEnd),
    `data health ${health?.lockedValuationsLatestQuarter} for ${health?.latestValuationQuarter}, board ${locked.length} for ${latest}`,
  );
  const row = page
    .getByTestId('data-health-checks')
    .getByRole('row', { name: /Locked valuations, latest quarter/ });
  check(
    'data health: the row names the quarter it counts and shows the count',
    new RegExp(`\\b${locked.length}\\b[\\s\\S]*Quarter to `).test(await row.innerText()),
    await row.innerText(),
  );
}
{
  // What is missing (decision 0041 D17): the page shows the API's own counts and a group for each
  // gap, and the demo offers no form and no workbook, since nothing is added to it.
  await page.goto(`${origin}/#/data/missing`);
  await page.getByTestId('book-holds').waitFor();
  const { lines, gaps } = recorded('viewer.one', '/api/v1/data/missing').json;
  const rows = await page
    .getByRole('table', { name: 'What the book holds' })
    .locator('tbody tr')
    .allInnerTexts();
  const wrong = lines.flatMap(({ need, has, of }, at) =>
    (rows[at] ?? '').includes(has === of && of > 1 ? `All ${of}` : `${has} of ${of}`) ||
    (has === 0 && (rows[at] ?? '').includes(`None of ${of}`))
      ? []
      : [`${need}: ${rows[at]}`],
  );
  check(
    'what is missing: a line for each thing a position needs, with the count the API gives',
    lines.length > 0 && rows.length === lines.length && wrong.length === 0,
    wrong.join(' | '),
  );
  const groups = await page.locator('[data-testid^="gap-"]').count();
  // A long group has a button for the rest of its lines and the table one that takes it away;
  // there is nothing else to press.
  const buttons = await page.getByRole('main').getByRole('button').allInnerTexts();
  const offered = buttons.filter((words) => !/^(?:Show \d+ more|Download)$/.test(words.trim()));
  check(
    'what is missing: a group for each gap, with no form and no workbook in the demo',
    gaps.length > 0 && groups === gaps.length && offered.length === 0,
    `${groups} groups for ${gaps.length} gaps, offered: ${offered.join(', ') || 'nothing'}`,
  );
}
await page.goto(`${origin}/#/data/dictionary`);
await page.getByRole('table', { name: 'Definitions' }).waitFor();
check('viewer: data dictionary renders', true);
{
  // My work (decision 0041 D32): before anything is done in the session, the list the demo works
  // out for each person is the API's own, line by line: what waits, its one step, what it is for,
  // by when, and whether it is theirs.
  const told = (lines) =>
    new Map(
      lines.map(({ key, step, about, due, mine, barred }) => [
        key,
        JSON.stringify([step, about?.name ?? null, due, mine, barred]),
      ]),
    );
  for (const { externalId } of d.users.filter(({ roles }) => roles.length > 0)) {
    const own = told(recorded(externalId, '/api/v1/work?who=everyone').json?.lines ?? []);
    const shown = told(
      (await api(externalId, 'GET', '/api/v1/work?who=everyone')).json?.lines ?? [],
    );
    const apart = [...new Set([...own.keys(), ...shown.keys()])].filter(
      (key) => own.get(key) !== shown.get(key),
    );
    check(
      `my work: ${externalId} is shown the ${own.size} lines the API gives, and no other`,
      own.size > 0 && apart.length === 0,
      apart
        .slice(0, 3)
        .map((key) => `${key}: ${own.get(key)} and ${shown.get(key)}`)
        .join(' | '),
    );
  }
}
{
  // The team schedule (decision 0041 D32 and D50): before anything is done in the session, the days
  // the demo shows each person are the API's own, entry by entry, in every year that was recorded.
  for (const { externalId } of d.users.filter(({ roles }) => roles.length > 0)) {
    let days = 0;
    const apart = [];
    for (const month of calendarYears(fixtures.asOf)) {
      const path = `/api/v1/calendar?month=${month}&months=${CALENDAR_MONTHS}`;
      const own = recorded(externalId, path).json?.entries ?? [];
      const shown = (await api(externalId, 'GET', path)).json?.entries ?? [];
      days += own.length;
      for (let at = 0; at < Math.max(own.length, shown.length); at += 1)
        if (!isDeepStrictEqual(own[at], shown[at]))
          apart.push(`${month} ${at}: ${own[at]?.key} and ${shown[at]?.key}`);
    }
    check(
      `team schedule: ${externalId} is shown the ${days} entries the API gives, and no other`,
      days > 0 && apart.length === 0,
      apart.slice(0, 3).join(' | '),
    );
  }
}
{
  // The ledger (decision 0041 D27): one recorded answer holds every payment a person sees, and what
  // the demo takes out of it for each vehicle adds up to the whole, as the API's own figures do.
  for (const { externalId } of d.users.filter(({ roles }) => roles.length > 0)) {
    const path = '/api/v1/cash-flows?limit=200';
    const whole = recorded(externalId, path).json;
    const parts = [];
    for (const { id } of recorded(externalId, '/api/v1/vehicles').json.items)
      parts.push((await api(externalId, 'GET', `${path}&vehicleId=${id}`)).json.totals);
    const apart = [
      ['count', (t) => t.count],
      ['paid out', (t) => t.paidOut],
      ['received', (t) => t.received],
      ['invested on the pages', (t) => t.shown?.paidIn ?? 0],
      ['distributed on the pages', (t) => t.shown?.received ?? 0],
    ].filter(
      ([, of]) =>
        Math.abs(parts.reduce((sum, t) => sum + Number(of(t)), 0) - Number(of(whole.totals))) >
        0.005,
    );
    check(
      `ledger: ${externalId} is shown ${whole.items.length} payments, and those of each vehicle add up to them`,
      whole.items.length > 0 && whole.nextCursor === null && apart.length === 0,
      apart.map(([name]) => name).join(', '),
    );
  }
}
/** Who reads what every client committed (ALL_CLIENT_ROLES of @pb/contracts). */
const seesClients = ({ roles }) =>
  roles.some((role) => ['operations', 'deal_team', 'approver', 'auditor'].includes(role));
{
  // What each vehicle has left to invest (docs/08 rule 27.4): for those who read every client, a
  // row for each vehicle, the page of each saying the same and its lines adding up; 403 for others.
  for (const user of d.users) {
    const who = user.externalId;
    const list = recorded(who, '/api/v1/capital-left');
    if (!seesClients(user)) {
      check(
        `capital left: ${who} is not shown what the clients committed`,
        list.status === 403 &&
          d.vehicles.every(({ id }) => recorded(who, `/api/v1/capital-left/${id}`).status === 403),
        `${list.status}`,
      );
      continue;
    }
    const apart = list.json.items.filter((row) => {
      const own = recorded(who, `/api/v1/capital-left/${row.vehicle.id}`).json;
      const { investments, commitments, ...rest } = own;
      const cents = ({ committed, taken, left }) =>
        [committed, taken, left].map((amount) => Math.round(Number(amount) * 100));
      const [committed, taken, left] = cents(own);
      const takes = [...investments, ...commitments].reduce(
        (sum, one) => sum + Number(one.takes ?? 0),
        Number(own.deals) + Number(own.reserve ?? 0),
      );
      return (
        Object.keys(row).some((key) => !isDeepStrictEqual(row[key], rest[key])) ||
        (own.left !== null && left !== committed - taken) ||
        (own.taken !== null && Math.abs(takes - Number(own.taken)) > 0.005)
      );
    });
    const isKept = ({ vehicleId, amount }) =>
      list.json.items.some(
        ({ vehicle, reserve }) => vehicle.id === vehicleId && Number(reserve) === Number(amount),
      );
    check(
      `capital left: ${who} is shown what each of ${list.json.items.length} vehicles has left, its lines add up, and what is kept back is one of them`,
      list.json.items.length === d.vehicles.length &&
        list.json.items.some(({ left }) => left !== null) &&
        apart.length === 0 &&
        d.vehicleReserves.length > 0 &&
        d.vehicleReserves.every(isKept),
      apart.map(({ vehicle }) => vehicle.name).join(', '),
    );
  }
}
{
  // Where the limits stand (docs/08 rule 27.5): the watchlist and the page of each vehicle and
  // client say the same of a limit, one of a vehicle is told to those who read every client alone,
  // and what a deal would do to them is answered to nobody else. The made-up ones (docs/14 section
  // 17) are all there, and stand every way a limit can.
  const byId = (a, b) => (a.id < b.id ? -1 : 1);
  for (const user of d.users.filter(({ roles }) => roles.length > 0)) {
    const who = user.externalId;
    const every = seesClients(user);
    const all = recorded(who, '/api/v1/limits').json.items;
    const due = d.exposureLimits.filter(
      ({ clientId }) => every || user.clientIds.includes(clientId),
    );
    const pages = [
      ...d.vehicles.map(({ id }) => `vehicleId=${id}`),
      ...d.clients.map(({ id }) => `clientId=${id}`),
    ].flatMap((holder) => recorded(who, `/api/v1/limits?${holder}`).json.items);
    const deals = d.opportunities.map(
      ({ id }) => recorded(who, `/api/v1/opportunities/${id}/limits`).status,
    );
    check(
      `limits: ${who} is told of ${all.length}, each as the page of its vehicle or client has it, and ${every ? 'what the deals would do to them' : 'of no deal and no vehicle'}`,
      isDeepStrictEqual([...all].sort(byId), pages.sort(byId)) &&
        all.length === due.length &&
        (every
          ? deals.includes(200) &&
            deals.every((status) => status === 200 || status === 404) &&
            ['over', 'near', 'within'].every((one) => all.some(({ standing }) => standing === one))
          : deals.every((status) => status === 403) &&
            all.every(({ holder }) => holder.kind === 'client')),
      `${due.length} made up, ${pages.length} on the pages, deals ${[...new Set(deals)].join(', ')}`,
    );
  }
}
{
  // A part sold (docs/08 rule 27.2): the list says of it what the page of its investment says, it
  // brought the payment it names, and the cost that is left is what the page has as still at cost.
  const [part] = d.partsSold;
  const paid = d.cashFlows.find(({ id }) => id === part.saleFlowId);
  for (const { externalId } of d.users.filter(({ roles }) => roles.length > 0)) {
    const { items } = recorded(externalId, '/api/v1/analytics/parts-sold').json;
    const own = recorded(externalId, `/api/v1/investments/${part.investmentId}`).json;
    const [told] = items;
    const [onPage, second] = own.partsSold;
    const pairs = [
      [told.received, paid.amount],
      [told.costSold, part.costSold],
      [told.costLeft, part.cost],
      [told.stillAtCost, part.cost],
      [own.stillAtCost.amount, part.cost],
    ];
    check(
      `parts sold: ${externalId} is told of ${items.length}, as the page of its investment has it`,
      items.length === d.partsSold.length &&
        second === undefined &&
        Object.keys(onPage).every((key) => isDeepStrictEqual(onPage[key], told[key])) &&
        pairs.every(([shown, made]) => Number(shown) === Number(made)),
      JSON.stringify({ told, still: own.stillAtCost }),
    );
  }
}
{
  // Companies (decision 0041 D27): what is held directly and the positions in funds are the NAV of
  // Home, every row opens on a page with the same figures, and a company held behind a wall alone
  // is not there for whoever stands outside.
  for (const { externalId } of d.users.filter(({ roles }) => roles.length > 0)) {
    const list = recorded(externalId, '/api/v1/companies').json;
    const home = recorded(externalId, '/api/v1/analytics/summary').json;
    const { nav, withoutValue, inFunds, direct } = list.totals;
    const parts = [direct.value, inFunds.value].map((value) => Number(value ?? 0));
    const rows = list.items.reduce((sum, { direct: { value } }) => sum + Number(value ?? 0), 0);
    const apart = list.items.filter((row) => {
      const own = recorded(externalId, `/api/v1/companies/${row.id}`);
      return own.status !== 200 || !isDeepStrictEqual(own.json.direct, row.direct);
    });
    check(
      `companies: ${externalId} is shown ${list.items.length}, which with the positions in funds make the NAV of Home`,
      list.items.length > 0 &&
        apart.length === 0 &&
        Math.abs(rows - parts[0]) < 0.005 &&
        Math.abs(parts[0] + parts[1] - Number(nav)) < 0.005 &&
        (withoutValue > 0 || Math.abs(Number(home.totals.nav) - Number(nav)) < 0.005),
      `rows ${rows}, parts ${parts.join(' and ')}, NAV ${nav}, Home ${home.totals.nav}; ${apart.length} pages apart`,
    );
  }
  const walled = d.investments.find(({ id }) => id === walledId).portfolioCompanyId;
  const alone = d.investments.every(
    (one) => one.id === walledId || one.portfolioCompanyId !== walled,
  );
  const [inside, outside] = ['deal.three', 'viewer.one'].map((who) => ({
    page: recorded(who, `/api/v1/companies/${walled}`).status,
    listed: recorded(who, '/api/v1/companies').json.items.find(({ id }) => id === walled),
  }));
  check(
    'companies: one held behind a wall is a company to its members alone, and nothing of what is held shows to others',
    inside.page === 200 &&
      inside.listed?.direct.held > 0 &&
      (outside.listed?.direct.held ?? 0) === 0 &&
      (outside.listed !== undefined || !alone || outside.page === 404),
    `inside ${inside.page}, outside ${outside.page}, listed ${JSON.stringify(outside.listed?.direct ?? null)}`,
  );
}
{
  // What the team writes itself, from the page: somebody away is said before it is saved, a day of
  // a meeting that comes again is left out and put back, and one that is off is gone.
  await signIn('ops.one');
  await page.goto(`${origin}/#/schedule`);
  const main = page.getByRole('main');
  await main.getByRole('table').first().waitFor();
  const rows = await main.getByRole('table').first().getByRole('rowheader').allInnerTexts();
  const team = d.users.filter(({ roles }) => roles.length > 0);
  check(
    'team schedule: it opens on the week of the demo, with a row for everybody on the team',
    /Jun 30 to Jul 6, 2025/.test(await main.innerText()) &&
      team.every(({ displayName }) => rows.some((row) => row.includes(displayName))),
    rows.join(' | '),
  );
  const status = page.getByTestId('schedule-status');
  const panel = page.getByRole('dialog');
  const away = by('ops.two').displayName;
  await main.getByRole('button', { name: 'Add to the schedule' }).click();
  const form = page.getByRole('form', { name: 'Add to the schedule' });
  // The keyboard comes to the first field a moment after the form is there.
  await form.locator(':focus').waitFor();
  await form.getByLabel(/^What/).fill('Call with the lender');
  await form.getByLabel(/^From/).fill('2025-07-03');
  await form.getByLabel(/^Starts at/).fill('11:00');
  await form.getByRole('combobox', { name: /^For whom/ }).click();
  await page.getByRole('menuitemcheckbox', { name: away }).click();
  await page.keyboard.press('Escape');
  await page.getByTestId('entry-away').waitFor();
  const warned = await page.getByTestId('entry-away').innerText();
  await panel.getByRole('button', { name: 'Add to the schedule' }).click();
  await status.filter({ hasText: 'was added' }).waitFor();
  await panel.waitFor({ state: 'detached' });
  const added = main.getByRole('button', { name: /Call with the lender/ });
  check(
    'team schedule: the form says who is away that day, and the meeting stands in the row of both',
    warned.includes(`${away} is away on Jul 3, 2025`) && (await added.count()) === 2,
    `${warned}; ${await added.count()} rows`,
  );
  await added.first().click();
  await panel.getByRole('button', { name: 'Take it off the schedule' }).click();
  await panel.getByRole('button', { name: 'Take it off', exact: true }).click();
  await status.filter({ hasText: 'is off the schedule' }).waitFor();
  await panel.waitFor({ state: 'detached' });
  check('team schedule: what is taken off is gone from the week', (await added.count()) === 0);
  const weekly = main.getByRole('button', { name: /Weekly meeting of the team/ });
  await weekly.first().click();
  await panel.getByRole('button', { name: 'Leave out Jun 30, 2025' }).click();
  await status.filter({ hasText: 'is left out on Jun 30, 2025' }).waitFor();
  await panel.waitFor({ state: 'detached' });
  const without = await weekly.count();
  await main.getByRole('button', { name: 'The week after' }).click();
  await weekly.first().click();
  await panel.getByRole('button', { name: 'Put back Jun 30, 2025' }).click();
  await status.filter({ hasText: 'is back on Jun 30, 2025' }).waitFor();
  await panel.waitFor({ state: 'detached' });
  await main.getByRole('button', { name: 'Today' }).click();
  await main.getByRole('heading', { name: 'Jun 30 to Jul 6, 2025' }).waitFor();
  await weekly.first().waitFor();
  check(
    'team schedule: one day of a weekly meeting is left out and put back, and its other days stay',
    without === 0 && (await weekly.count()) === 1,
    `${without} on the day left out, ${await weekly.count()} once it is back`,
  );
  await switchUser('viewer.one');
  await page.goto(`${origin}/#/schedule`);
  await main.getByRole('table').first().waitFor();
  check(
    'team schedule: a viewer reads it and is offered nothing to write',
    (await weekly.count()) === 1 &&
      (await page.getByRole('button', { name: /^Add (to the schedule|a task)$/ }).count()) === 0,
  );
  // Between two quarters nothing of them is on the days of most weeks: the page leads on.
  await page.goto(`${origin}/#/schedule?week=2025-07-07&kinds=quarter`);
  const nearest = page.getByTestId('schedule-nearest');
  await nearest.waitFor();
  const leads = (await nearest.getByRole('button').allInnerTexts()).join('; ');
  await nearest.getByRole('button', { name: /^Next: / }).click();
  await main.getByRole('heading', { name: 'Sep 8 to Sep 14, 2025' }).waitFor();
  await nearest.waitFor({ state: 'detached' });
  check(
    'team schedule: a week with nothing on it says what comes next and what before it is still open, and goes there',
    leads ===
      'Next: Values for Q2 2025 due, Saturday, Sep 13, 2025; 1 entry before these days is still open',
    leads,
  );
}

// A client allocation line follows the client's entitlement (review finding D1-06). The deal at
// Closing holds client lines only: a viewer is shown none of them, reads the deal's own
// commitment and tie-out, and is told how many lines are not shown, on both pages.
const clientLineDeal = d.scenarios.closing_open[0];
const clientLineCount = d.allocations.filter(
  (a) => a.opportunityId === clientLineDeal && a.clientId !== null,
).length;
const hiddenNote = `${clientLineCount} client lines are not shown.`;
const namesAClient = (text) => d.clients.some((c) => text.includes(c.name));
await page.goto(`${origin}/#/pipeline/${clientLineDeal}`);
await page.getByTestId('allocations-hidden-lines').waitFor();
const viewerCard = await page.getByTestId('allocations-editor').innerText();
check(
  'viewer: the allocations card leads with the commitment and says how many client lines are not shown',
  clientLineCount > 1 &&
    viewerCard.includes(hiddenNote) &&
    /commitment/i.test(viewerCard) &&
    viewerCard.includes('Tied out') &&
    !namesAClient(viewerCard),
  viewerCard.replace(/\s+/g, ' ').slice(0, 160),
);
await page.goto(`${origin}/#/pipeline/${clientLineDeal}/closing`);
await page.getByTestId('allocations-hidden-lines').waitFor();
const viewerTieOut = await page.getByTestId('closing-tie-out').innerText();
check(
  'viewer: the closing page shows the tie-out of every line and the same count of lines not shown',
  viewerTieOut.includes(hiddenNote) &&
    viewerTieOut.includes('Tied out') &&
    !namesAClient(viewerTieOut),
  viewerTieOut.replace(/\s+/g, ' ').slice(0, 160),
);

await signIn('deal.three');
await page.goto(`${origin}/#/portfolio`);
await page.getByTestId('portfolio-count').waitFor();
check(
  'wall member: walled deal present',
  (await page.getByTestId('portfolio-grid').innerText()).includes(walledName),
);
await page.goto(`${origin}/#/portfolio/${walledId}`);
await page.getByTestId('detail-banner').waitFor();
check(
  'wall member: one-pager opens',
  (await page.getByTestId('detail-banner').innerText()).includes(walledName),
);
check(
  'one-pager: valuations table',
  await page.getByRole('table', { name: 'Valuations' }).isVisible(),
);

const credit = d.investments.find((i) => i.dealType === 'deal_type.private_credit' && i.isActive);
await page.goto(`${origin}/#/portfolio/${credit.id}`);
await page.getByTestId('detail-banner').waitFor();
check(
  'credit one-pager shows credit terms',
  await page.getByRole('table', { name: 'Credit terms' }).isVisible(),
);

const admin = d.users.find((u) => u.roles.includes('platform_admin'));
await page.getByTestId('role-switcher').click();
await page.getByRole('option', { name: new RegExp(admin.displayName) }).click();
await page.getByTestId('current-user').filter({ hasText: admin.displayName }).waitFor();
await page.goto(`${origin}/#/admin/flags`);
await page.getByText('You can change flags').waitFor();
await page.getByLabel('Reason for the next change').fill('preview demo');
await page.getByLabel('Kill switch for AI extraction calls', { exact: true }).click();
await page.getByTestId('flag-message').waitFor();
check(
  'admin: simulated flag change acknowledged',
  (await page.getByTestId('flag-message').innerText()).includes(
    'is now on (simulated in this preview',
  ),
);

// ---- Every route, six users, no recording misses ------------------------------------------

/** Route paths from src/app/router.tsx: the helper calls and the explicit createRoute paths. */
function routerPaths() {
  const source = readFileSync(new URL('../src/app/router.tsx', import.meta.url), 'utf8');
  const parents = {
    child: '',
    dealTab: '/portfolio/$id',
    analyticsTab: '/analytics',
    filteredAnalyticsTab: '/analytics',
    // The demo has none of these pages, and says so at their addresses.
    ofPrivatePortal: '',
  };
  const paths = new Set();
  for (const m of source.matchAll(/\b([A-Za-z]+)\(\s*'(\/[^']*)'/g)) {
    const [, helper, path] = m;
    if (!Object.hasOwn(parents, helper))
      throw new Error(`router.tsx calls ${helper}('${path}'); teach the probe its parent path`);
    paths.add(`${parents[helper]}${path === '/' ? '' : path}` || '/');
  }
  for (const m of source.matchAll(/createRoute\(\{[^}]*?path:\s*'([^']+)'/gs)) paths.add(m[1]);
  return [...paths].sort();
}

const firstId = (credential, path) => recorded(credential, path).json?.items[0]?.id;

// Intake files exist only once the simulation stages one: the clean sample, staged here as
// operations, gives the file route an id for every user (403 for the roles outside intake).
const stagedForWalk = await api('ops.one', 'POST', '/api/v1/intake/accounting', {
  exportId: 'accounting-clean.csv',
});
check(
  'intake: the clean sample is staged for the route walk (201, simulated)',
  stagedForWalk.status === 201 &&
    stagedForWalk.simulated &&
    stagedForWalk.json?.duplicate === false,
  stagedForWalk.status === 201
    ? ''
    : `got ${stagedForWalk.status}: ${stagedForWalk.json?.detail ?? ''}`,
);
const walkFileId = stagedForWalk.json?.id;
// The weekly file, reconcile run and data exception the route walk opens: the update weekly
// sample (nothing flagged), the clean extract of the quarter end before the as-of date (nothing
// opened), and an accounting row no position matches, whose exception every reviewer may see.
// None of them is what the journeys below stage, so those stage afresh rather than answering a duplicate.
const weeklyForWalk = await api('ops.one', 'POST', '/api/v1/intake/weekly', {
  dropId: 'weekly-values-update.csv',
});
check(
  'weekly: the update sample is staged for the route walk (201, simulated)',
  weeklyForWalk.status === 201 &&
    weeklyForWalk.simulated &&
    weeklyForWalk.json?.duplicate === false,
  weeklyForWalk.status === 201
    ? ''
    : `got ${weeklyForWalk.status}: ${weeklyForWalk.json?.detail ?? ''}`,
);
const walkWeeklyId = weeklyForWalk.json?.id;
const cleanExtract = book.lookthroughSamples.find((s) => s.scenario === 'clean');
const runForWalk = await api('ops.one', 'POST', '/api/v1/intake/lookthrough/reconcile', {
  asOf: cleanExtract.asOf,
});
check(
  `look-through: the clean extract of ${cleanExtract.asOf} is reconciled for the route walk (201, agrees)`,
  runForWalk.status === 201 &&
    runForWalk.json?.status === 'validated' &&
    runForWalk.json?.exceptions === 0,
  runForWalk.status === 201 ? '' : `got ${runForWalk.status}: ${runForWalk.json?.detail ?? ''}`,
);
const walkRunId = runForWalk.json?.id;
const exportHeader = accountingExports(d)[0].csv.split('\n')[0].split(',');
const unmatchedRow = exportHeader
  .map((column) =>
    column === 'InvestmentNumber'
      ? 'INV-9999'
      : column === 'CompanyName'
        ? 'Harbor Example Holdings'
        : column === 'PeriodEnd'
          ? fixtures.asOf
          : '',
  )
  .join(',');
const unmatchedForWalk = await api('ops.one', 'POST', '/api/v1/intake/accounting', {
  fileName: 'walk-unmatched.csv',
  csv: `${exportHeader.join(',')}\n${unmatchedRow}\n`,
});
check(
  'exceptions: an accounting row no position matches opens one exception for the route walk',
  unmatchedForWalk.status === 201 && unmatchedForWalk.json?.exceptions === 1,
  unmatchedForWalk.status === 201
    ? ''
    : `got ${unmatchedForWalk.status}: ${unmatchedForWalk.json?.detail ?? ''}`,
);
const walkExceptionId = (await api('ops.one', 'GET', '/api/v1/data-exceptions?limit=200')).json
  ?.items?.[0]?.id;

// ---- Documents, extraction and monitoring in the UI (Phase 2, decision 0012) ---------------
// Run before the route walk so the document and run pages have ids to visit for every user.

const quarterEnd = latestQuarterEndOnOrBefore(fixtures.asOf);
const docExpectations = book.documentExpectations;
const lateFinancials = docExpectations.lateFinancials;
const reportDue = addDays(quarterEnd, definitions.documents.expectedDueDaysAfterQuarterEnd);
/** The number a tile shows in a tile row, from its text (the label, the figure, the hint). */
const tileNumber = async (tiles, name) =>
  Number(
    (await page.getByTestId(tiles).getByRole('group', { name }).innerText()).match(/\d+/)?.[0] ??
      -1,
  );
async function switchUser(externalId) {
  await page.getByTestId('role-switcher').click();
  await page.getByRole('option', { name: new RegExp(by(externalId).displayName) }).click();
  await page
    .getByTestId('current-user')
    .filter({ hasText: by(externalId).displayName })
    .waitFor();
}

await signIn('ops.one');
await page.goto(`${origin}/#/documents`);
await page.getByRole('button', { name: 'Index documents' }).click();
await page
  .getByTestId('documents-action-status')
  .filter({ hasText: 'Indexed' })
  .waitFor({ timeout: 60_000 });
const indexPhrase = await page.getByTestId('documents-action-status').innerText();
check(
  'documents: ops.one indexes the bundled set from the hub; the counts equal the book (one duplicate pair)',
  indexPhrase.includes(
    `Indexed ${docExpectations.total - 1} documents, 1 duplicates, 0 unchanged`,
  ) && indexPhrase.includes('simulated'),
  indexPhrase,
);
await page.getByRole('table', { name: 'Documents' }).waitFor();
check(
  'documents: the hub lists every document outside the wall for operations, the walled ones absent',
  (await page.getByRole('table', { name: 'Documents' }).getByRole('row').count()) ===
    docExpectations.total - docExpectations.walledFiles.length + 1 &&
    !(await page.getByTestId('documents-card').innerText()).includes(walledName),
);
await page.goto(`${origin}/#/documents/review`);
await page.getByTestId('review-queue').waitFor();
check(
  'documents: the review queue holds the untitled scan alone',
  (await page.getByTestId('review-queue').getByRole('row').count()) === 2 &&
    (await page.getByTestId('review-queue').innerText()).includes('scan_0042'),
);
await page.getByTestId('review-queue').getByRole('link', { name: 'scan_0042' }).click();
await page.getByTestId('document-classify').waitFor();
const scanTruth = book.documents.find((d) => d.fileName === 'scan_0042.pdf')?.truth;
check(
  'documents: the scan page shows Needs review, its 30 percent confidence and its pages',
  (await page.getByTestId('document-banner').innerText()).includes('Needs review') &&
    (await page.getByTestId('document-detail').innerText()).includes('30%') &&
    (await page.getByTestId('document-pages').count()) === 1,
);
const classifyForm = page.getByTestId('document-classify');
await classifyForm.getByRole('combobox', { name: 'Document type' }).click();
await page.getByRole('option', { name: 'Quarterly financials' }).click();
await classifyForm.getByRole('combobox', { name: 'Investment' }).click();
await page
  .getByRole('option', { name: new RegExp(scanTruth?.investmentNumber ?? 'INV-') })
  .first()
  .click();
await classifyForm.getByLabel('Period end').fill(scanTruth?.periodEnd ?? quarterEnd);
await classifyForm
  .getByLabel('Reason')
  .fill('The financial summary names the company and the quarter');
await classifyForm.getByRole('button', { name: 'Classify' }).click();
await page.getByTestId('document-action-status').filter({ hasText: 'Classified as' }).waitFor();
check(
  'documents: operations classifies the scan by hand; the banner reads Classified and the form is gone',
  (await page.getByTestId('document-action-status').innerText()).includes(
    'Classified as Quarterly financials',
  ) &&
    (await page.getByTestId('document-banner').innerText()).includes('Classified') &&
    (await page.getByTestId('document-classify').count()) === 0,
);
await page.goto(`${origin}/#/documents/expected`);
await page.getByTestId('expected-table').waitFor();
const quartersCard = page.getByTestId('expected-quarters');
await quartersCard.waitFor();
check(
  'documents: the quarter that had last ended is followed without anybody opening it, and its figures on record count as received',
  (await quartersCard.innerText()).includes('beginning with Q1 2025') &&
    (await page.getByText(/^Figures on record since /).count()) > 0,
  await quartersCard.innerText(),
);
await quartersCard.getByRole('button', { name: 'Open this quarter' }).click();
await page.getByTestId('expected-action-status').filter({ hasText: 'Q4 2024' }).waitFor();
const openedPhrase = await page.getByTestId('expected-action-status').innerText();
check(
  'documents: operations opens the quarter before it by hand',
  /Q4 2024 opened: [1-9]\d* documents/.test(openedPhrase),
  openedPhrase,
);
const firstLate = page.getByTestId('late-manager').first();
const lateName = await firstLate.getByRole('heading', { level: 3 }).innerText();
await firstLate.getByRole('button', { name: `Write a reminder to ${lateName}` }).click();
const reminderBody = await page.getByRole('textbox', { name: /^Text/ }).inputValue();
await page.getByRole('button', { name: 'Record that you sent it' }).click();
await page.getByTestId('late-action-status').filter({ hasText: 'Recorded:' }).waitFor();
check(
  'documents: the reminder to a manager names papers and days on record and no amount, and that it was sent is kept',
  /due/.test(reminderBody) &&
    !/\$|INV-/.test(reminderBody) &&
    (await firstLate.innerText()).includes('last asked'),
  reminderBody,
);
const lateRow = page
  .getByTestId('expected-table')
  .getByRole('row')
  .filter({ hasText: lateFinancials?.investmentNumber ?? '' });
await page.getByLabel('Period end').fill(quarterEnd);
await page.getByLabel('Judged as of').fill(addDays(reportDue, 16));
await lateRow.filter({ hasText: 'Late' }).waitFor();
await page.getByLabel('Judged as of').fill(addDays(reportDue, 76));
await lateRow.filter({ hasText: 'Missing' }).waitFor();
check('documents: judged later, the absent report turns late, then missing', true);

// Extraction: refused while the switch is off, then a batch over the latest quarter's reports.
const flagOff = await api('admin.one', 'PATCH', '/api/v1/flags/ai.extraction', {
  enabled: false,
  reason: 'probe: the switch off',
});
check(
  'extraction: the admin turns ai.extraction off through the simulated flag route',
  flagOff.status === 200,
);
await page.goto(`${origin}/#/documents/extraction`);
const batchForm = page.getByTestId('extraction-batch-form');
await batchForm.getByLabel('Period end').waitFor();
await batchForm.getByLabel('Period end').fill(quarterEnd);
await batchForm.getByRole('button', { name: 'Start extraction', exact: true }).click();
await page
  .getByTestId('extraction-action-status')
  .filter({ hasText: 'Start extraction' })
  .waitFor();
check(
  'extraction: a batch is refused while the kill switch is off, with the problem in plain words',
  (await page.getByTestId('extraction-action-status').innerText()).includes('switched off'),
  await page.getByTestId('extraction-action-status').innerText(),
);
check(
  'extraction: the admin turns ai.extraction on again',
  (
    await api('admin.one', 'PATCH', '/api/v1/flags/ai.extraction', {
      enabled: true,
      reason: 'probe: the switch on',
    })
  ).status === 200,
);
await batchForm.getByRole('button', { name: 'Start extraction', exact: true }).click();
await page
  .getByTestId('extraction-action-status')
  .filter({ hasText: 'Batch started' })
  .waitFor({ timeout: 60_000 });
const batchPhrase = await page.getByTestId('extraction-action-status').innerText();
const opsRuns =
  (await api('ops.one', 'GET', '/api/v1/extraction/runs?limit=200')).json?.items ?? [];
check(
  'extraction: ops.one starts a batch for the latest quarter from the page; every run outside the wall succeeds',
  /Batch started: \d+ runs?/.test(batchPhrase) &&
    opsRuns.length > 0 &&
    opsRuns.every((r) => r.state === 'Succeeded' && r.batchId !== null) &&
    (await page.getByTestId('extraction-batches').getByRole('row').nth(1).innerText()).includes(
      'Succeeded',
    ),
  `${batchPhrase}; ${opsRuns.length} runs`,
);
const restatementFile = docExpectations.scenarioFiles.restatement?.[0];
const reviewed =
  opsRuns.find((r) => r.counts.flagged > 0) ??
  opsRuns.find((r) => r.fileName === restatementFile) ??
  opsRuns[0];
await page.goto(`${origin}/#/documents/extraction/${reviewed.id}`);
await page.getByTestId('run-fields').waitFor();
const detailBefore = (await api('ops.one', 'GET', `/api/v1/extraction/runs/${reviewed.id}`)).json;
const revenueValue = detailBefore?.values?.find((v) => v.field === 'revenue_ltm');
check(
  'extraction: the run page shows the values, the counts and the page layouts read from the PDF',
  (await page.getByTestId('run-banner').innerText()).includes(reviewed.documentTitle) &&
    (await tileNumber('run-tiles', 'Values')) === reviewed.counts.values &&
    (await page.getByTestId('run-fields').getByRole('row').count()) ===
      reviewed.counts.values + 1 &&
    detailBefore?.pages?.length > 0 &&
    revenueValue?.quote !== null,
);
await page
  .getByRole('button', { name: `Show Revenue LTM on page ${revenueValue?.page}`, exact: true })
  .click();
await page.getByTestId('run-page-drawing').waitFor();
check(
  'extraction: choosing the revenue page draws it and highlights the quote (click-to-source)',
  (await page.getByTestId('run-page-drawing').getAttribute('data-page')) ===
    String(revenueValue?.page) && (await page.getByTestId('run-page-highlight').count()) > 0,
);
// The reviewer is held to the validator's rules: dollars typed with the $M unit convert to a
// figure outside the configured revenue range and are refused naming it, as the API refuses them (FIN-1).
const rangeRefusal = await api(
  'ops.one',
  'POST',
  `/api/v1/extraction/runs/${reviewed.id}/commands`,
  {
    command: 'edit',
    field: 'revenue_ltm',
    value: '125400000',
    unit: 'USD_M',
    reason: 'probe: dollars typed with the millions unit',
  },
);
check(
  'extraction: a money edit outside the configured range is refused with 400 naming the range (FIN-1)',
  rangeRefusal.status === 400 &&
    rangeRefusal.simulated &&
    rangeRefusal.json?.errors?.[0]?.path === 'value' &&
    /outside the revenue range \d+ to \d+/.test(rangeRefusal.json?.errors?.[0]?.message ?? ''),
  rangeRefusal.status === 400
    ? (rangeRefusal.json?.errors?.[0]?.message ?? '')
    : `got ${rangeRefusal.status}: ${rangeRefusal.json?.detail ?? ''}`,
);
await page.getByRole('button', { name: 'Accept clean values', exact: true }).click();
await page.getByTestId('run-action-status').filter({ hasText: 'accepted' }).waitFor();
check(
  'extraction: the clean values are accepted in one go',
  /\d+ clean values? accepted/.test(await page.getByTestId('run-action-status').innerText()) &&
    (await tileNumber('run-tiles', 'Decided')) === reviewed.counts.clean,
);
const undecided = (
  (await api('ops.one', 'GET', `/api/v1/extraction/runs/${reviewed.id}`)).json?.values ?? []
).filter((v) => v.decision === null);
if (undecided.length === 0) {
  check(
    'extraction: no flagged or invalid value is left to edit on this run',
    true,
    reviewed.fileName,
  );
} else {
  /** A figure the validator flagged as outside the configured range: an edit to the same figure would be refused (FIN-1), so a reviewer who checked it accepts it knowingly. */
  const outOfRange = (v) => v.findings.some((f) => f.ruleId === 'EXT-UNIT-02');
  for (const [i, v] of undecided.entries()) {
    if (outOfRange(v)) {
      await page.getByRole('button', { name: `Accept, ${v.label}`, exact: true }).click();
      await page
        .getByTestId('run-action-status')
        .filter({ hasText: `${v.label} accepted` })
        .waitFor();
    } else if (i === 0 || v.required) {
      await page.getByRole('button', { name: `Edit, ${v.label}`, exact: true }).click();
      const editDialog = page.getByRole('dialog');
      // A date edit must be the quarter the run covers (FIN-2), which the batch over the quarter end gives every run.
      await editDialog.getByLabel('Value').fill(v.kind === 'date' ? quarterEnd : (v.value ?? '1'));
      await editDialog.getByLabel('Reason').fill('Checked against the synthetic report');
      await editDialog.getByRole('button', { name: 'Edit', exact: true }).click();
      await page
        .getByTestId('run-action-status')
        .filter({ hasText: `${v.label} edited` })
        .waitFor();
    } else {
      await page.getByRole('button', { name: `Reject, ${v.label}`, exact: true }).click();
      const rejectDialog = page.getByRole('dialog');
      await rejectDialog.getByLabel('Reason').fill('Not stated in the report');
      await rejectDialog.getByRole('button', { name: 'Reject', exact: true }).click();
      await page
        .getByTestId('run-action-status')
        .filter({ hasText: `${v.label} rejected` })
        .waitFor();
    }
  }
  check(
    `extraction: ${undecided.length} flagged or invalid value(s) accepted, edited or rejected through the page`,
    true,
  );
}
await page.getByRole('button', { name: 'Approve and promote', exact: true }).click();
const approveDialog = page.getByRole('dialog');
await approveDialog.getByLabel('Reason').fill('Reviewed against the synthetic report');
await approveDialog.getByRole('button', { name: 'Approve and promote', exact: true }).click();
await page.getByTestId('run-action-status').filter({ hasText: 'Approved' }).waitFor();
const approvedDetail = (await api('ops.one', 'GET', `/api/v1/extraction/runs/${reviewed.id}`)).json;
check(
  'extraction: approve and promote writes the approval on the run',
  (await page.getByTestId('run-action-status').innerText()).includes(
    'Approved: figures promoted for',
  ) &&
    approvedDetail?.run?.approvedBy === by('ops.one').displayName &&
    approvedDetail?.run?.promotedRecordId !== null,
);
const finalRevenue = approvedDetail?.values?.find((v) => v.field === 'revenue_ltm');
// An edited figure converts with the edit's own unit, the model's with the model's (WF-1).
const revenueDollars = (
  finalRevenue?.decision === 'edited'
    ? toDollars(finalRevenue.editedValue, finalRevenue.editedUnit ?? finalRevenue.unit)
    : toDollars(finalRevenue?.value, finalRevenue?.unit)
).toFixed();

// The Performance tab of the position, as the deal team: the promoted figure and its source.
await switchUser('deal.one');
await page.goto(`${origin}/#/portfolio/${reviewed.investmentId}/performance`);
const sourceLink = page.getByTestId(`performance-source-${quarterEnd}`);
await sourceLink.waitFor();
const perfAfter = (
  await api('deal.one', 'GET', `/api/v1/investments/${reviewed.investmentId}/performance`)
).json;
const promotedQuarter = perfAfter?.quarters?.find((q) => q.periodEnd === quarterEnd);
check(
  'performance: the quarter shows the promoted revenue in dollars with a source link to the document page',
  ((await sourceLink.getAttribute('href')) ?? '').includes(`/documents/${reviewed.documentId}`) &&
    (await sourceLink.innerText()).includes(`page ${revenueValue?.page}`) &&
    promotedQuarter?.revenueLtm === revenueDollars &&
    promotedQuarter?.source?.runId === reviewed.id &&
    promotedQuarter?.status === 'record_status.approved',
  `href ${await sourceLink.getAttribute('href')}, revenue ${promotedQuarter?.revenueLtm}`,
);
const outlookSet = await api(
  'deal.one',
  'PUT',
  `/api/v1/monitoring/outlook/${reviewed.investmentId}`,
  {
    outlook: 'partial',
    horizonMonths: 12,
    note: null,
    reason: 'probe: sale process started',
  },
);
check(
  'outlook: the deal team sets the realization outlook and reads it back',
  outlookSet.status === 200 &&
    (await api('viewer.one', 'GET', `/api/v1/monitoring/outlook/${reviewed.investmentId}`)).json
      ?.outlook === 'partial',
  outlookSet.status === 200 ? '' : `got ${outlookSet.status}: ${outlookSet.json?.detail ?? ''}`,
);

// The monitoring board: the counts, the late report, the approval and the file of it.
await page.goto(`${origin}/#/portfolio/monitoring`);
await page.getByTestId('monitoring-board').waitFor();
const boardNow = (await api('deal.one', 'GET', '/api/v1/monitoring/board')).json;
const boardRows = page.getByRole('table', { name: 'Monitoring board' }).getByRole('row');
check(
  'monitoring: the tiles carry the board counts; the absent report reads Expected with its due date; the approved run reads Approved',
  boardNow?.counts !== undefined &&
    (await tileNumber('monitoring-tiles', 'Received')) === boardNow.counts.received &&
    (await tileNumber('monitoring-tiles', 'Approved')) === boardNow.counts.approved &&
    (await tileNumber('monitoring-tiles', 'In review')) === boardNow.counts.inReview &&
    (await boardRows.count()) === boardNow.rows.length + 1 &&
    (
      await boardRows.filter({ hasText: lateFinancials?.investmentNumber ?? '' }).innerText()
    ).includes('Expected') &&
    (await boardRows.filter({ hasText: reviewed.investmentNumber }).innerText()).includes(
      'Approved',
    ) &&
    boardNow.rows.find((r) => r.investmentId === reviewed.investmentId)?.approvedAt !== null,
  JSON.stringify(boardNow?.counts),
);
const boardFile = await takenAway('Monitoring board');
check(
  'monitoring: Download holds the board row by row for its quarter, says how many rows it has, and names no walled company',
  boardFile.problem === '' &&
    /^monitoring-board-\d{4}-\d{2}-\d{2}\.xlsx$/.test(boardFile.name) &&
    boardFile.rows.length === boardNow.rows.length &&
    boardNow.rows.every((row, i) => boardFile.rows[i].includes(row.investmentNumber)) &&
    boardFile.says.get('Rows') === String(boardNow.rows.length) &&
    boardFile.says.get('Made by') === by('deal.one').displayName &&
    dayIn(boardFile.says.get('As of')) === boardNow.asOf &&
    !boardFile.text.includes(walledName),
  `${boardFile.name}: ${boardFile.rows.length} rows of ${boardNow.rows.length} ${boardFile.problem}`,
);

// The wall on the hub: a deal team user outside the wall finds nothing; a member finds the files.
await page.goto(`${origin}/#/documents`);
await page
  .getByTestId('documents-card')
  .getByRole('searchbox', { name: 'Search' })
  .fill(walledName);
await page.getByTestId('documents-empty').waitFor();
const memberSearch = (
  await api('deal.three', 'GET', `/api/v1/documents?limit=200&q=${encodeURIComponent(walledName)}`)
).json;
check(
  'documents: deal.one searching the walled company finds nothing; deal.three finds its files',
  (await page.getByTestId('documents-empty').innerText()).includes('No documents match') &&
    (await page.getByRole('table').count()) === 0 &&
    memberSearch?.items?.length === docExpectations.walledFiles.length,
  `member found ${memberSearch?.items?.length}`,
);
// Ids for the route walk: a document outside the wall and the reviewed run.
const walkDocumentId = reviewed.documentId;
const walkExtractionRunId = reviewed.id;

// The book seeds no reporting package: beside the one the demo opens on, which the simulation
// makes itself (checked after the reset below), a package exists only once somebody starts it.
// Investor relations starts one here and generates it, so the package route opens a real package
// with its figures and its checks for every user of the walk (a viewer is told who reads them).
// It is the net package of the client the generator names; the journey at the end of this file
// starts the gross one after a reset.
const packageCase = failingPackageCase(d);
const PACKAGES = '/api/v1/report-packages';
// The book seeds no issued weekly report either: the preview makes the one its page opens on,
// and operations issue the report here as a person does, so the issue's route opens a real issue
// for every user who reads each position in it.
const walkIssue = await api('ops.one', 'POST', '/api/v1/reports/weekly/issues', {});
const walkIssueId = walkIssue.json?.id;
/**
 * The name each file of an issue made now carries: its as-of date and its issue time, in UTC to
 * the second, and no number of the date's issues (decision 0031, D29 as amended, the version).
 */
const namedByTime = (issue) =>
  (issue?.files ?? []).length > 0 &&
  issue.files.every(
    (file) =>
      file.fileName ===
      `weekly-report-${issue.asOf}-issued-${issue.issuedAt.slice(0, 10).replace(/-/g, '')}-${issue.issuedAt.slice(11, 19).replace(/:/g, '')}-utc.${file.format}`,
  );
check(
  'weekly report: operations issue it for the route walk (201, its hash, simulated), named by its as-of date and issue time: no version in the answer, and its files named by that time',
  walkIssue.status === 201 &&
    walkIssue.json !== undefined &&
    !('version' in walkIssue.json) &&
    namedByTime(walkIssue.json) &&
    /^[0-9a-f]{64}$/.test(walkIssue.json?.contentHash ?? ''),
  `${walkIssue.status} ${walkIssue.json?.detail ?? ''} ${(walkIssue.json?.files ?? []).map((file) => file.fileName).join(', ')}`,
);
const walkPackage = await api(packageCase.user.externalId, 'POST', PACKAGES, {
  clientId: packageCase.client.id,
  periodEnd: quarterEnd,
  basis: 'net',
  label: 'preliminary',
});
const walkPackageId = walkPackage.json?.id;
const walkPackageRun = await api(
  packageCase.user.externalId,
  'POST',
  `${PACKAGES}/${walkPackageId}/commands`,
  { command: 'generate' },
  { 'if-match': `"${walkPackage.json?.rowVersion}"` },
);
check(
  'packages: one is started and generated for the route walk (201, then its checks, simulated)',
  walkPackage.status === 201 &&
    walkPackage.simulated &&
    walkPackageRun.status === 200 &&
    walkPackageRun.simulated &&
    walkPackageRun.json?.content?.lines?.length > 0 &&
    walkPackageRun.json.findings.length > 0,
  `start ${walkPackage.status}, generate ${walkPackageRun.status}: ${walkPackageRun.json?.detail ?? walkPackageRun.json?.state ?? ''}`,
);

/** Concrete addresses for one user, ids taken from that user's own recorded lists. */
function visitsFor(externalId, paths) {
  const positions =
    recorded(externalId, '/api/v1/investments?active=true&limit=200').json?.items ?? [];
  // Two positions; for the wall member the second is the walled deal.
  const ids = positions.map((i) => i.id);
  const investments =
    externalId === 'deal.three' ? [ids.find((id) => id !== walledId), walledId] : ids.slice(0, 2);
  const vehicle = firstId(externalId, '/api/v1/vehicles');
  const company = firstId(externalId, '/api/v1/companies');
  const sponsor = firstId(externalId, '/api/v1/sponsors?limit=200');
  const listed = firstId(externalId, '/api/v1/capital-notices?limit=200');
  // While the notices list is not recorded, a dataset id still exercises the detail route.
  const notice = listed ?? d.capitalNotices.find((n) => n.scenarioTag === 'wire_change').id;
  const visits = [];
  for (const path of paths) {
    if (!path.includes('$')) {
      visits.push(path);
    } else if (path.startsWith('/portfolio/$id')) {
      visits.push(path.replace('$id', investments[0]));
      if (path === '/portfolio/$id' && investments[1] !== undefined)
        visits.push(path.replace('$id', investments[1]));
    } else if (path === '/portfolio/vehicles/$id') {
      if (vehicle !== undefined) visits.push(path.replace('$id', vehicle));
    } else if (path === '/portfolio/companies/$id') {
      if (company !== undefined) visits.push(path.replace('$id', company));
    } else if (path === '/sponsors/$id') {
      if (sponsor !== undefined) visits.push(path.replace('$id', sponsor));
    } else if (path === '/reporting/clients/$id') {
      // A client of the reader's own list, else one they do not read: "Client not found".
      visits.push(path.replace('$id', firstId(externalId, '/api/v1/clients') ?? d.clients[0].id));
    } else if (path === '/capital-activity/$id') {
      visits.push(path.replace('$id', notice));
    } else if (path === '/valuations/$id') {
      // Phase 3 (decision 0013): a version of the credential's own board, else a dataset id.
      const valuation = firstId(externalId, '/api/v1/valuations?limit=200') ?? d.valuations[0].id;
      visits.push(path.replace('$id', valuation));
    } else if (path === '/capital-activity/wires/$id') {
      visits.push(path.replace('$id', d.wireInstructions[0].id));
    } else if (path === '/pipeline/$id') {
      const deal =
        firstId(externalId, '/api/v1/opportunities?limit=200') ?? d.scenarios.sourced_deal[0];
      visits.push(path.replace('$id', deal));
    } else if (path === '/pipeline/$id/closing') {
      visits.push(path.replace('$id', d.scenarios.closing_open[0]));
    } else if (path === '/data/intake/$id') {
      if (walkFileId !== undefined) visits.push(path.replace('$id', walkFileId));
    } else if (path === '/data/weekly/$id') {
      if (walkWeeklyId !== undefined) visits.push(path.replace('$id', walkWeeklyId));
    } else if (path === '/data/lookthrough/$id') {
      if (walkRunId !== undefined) visits.push(path.replace('$id', walkRunId));
    } else if (path === '/data/exceptions/$id') {
      if (walkExceptionId !== undefined) visits.push(path.replace('$id', walkExceptionId));
    } else if (path === '/documents/$id') {
      visits.push(path.replace('$id', walkDocumentId));
    } else if (path === '/documents/extraction/$id') {
      visits.push(path.replace('$id', walkExtractionRunId));
    } else if (path === '/reporting/packages/$id') {
      // The package started above, and the page of an id nobody started: "Package not found"
      // for a role that reads packages, "not visible" for the rest.
      if (walkPackageId !== undefined) visits.push(path.replace('$id', walkPackageId));
      visits.push(path.replace('$id', '00000000-0000-4000-8000-0000000000f0'));
    } else if (path === '/reporting/issues/$id') {
      // The issue made above ("Issued report not found" for a reader outside a wall on one of
      // its positions), and the page of an id nobody issued.
      if (walkIssueId !== undefined) visits.push(path.replace('$id', walkIssueId));
      visits.push(path.replace('$id', '00000000-0000-4000-8000-0000000000f1'));
    } else if (path === '/data/add/$key') {
      // The book's own pages (decision 0041): the demo keeps nobody's records, so each says in one
      // line where it belongs, whatever the address names.
      visits.push(path.replace('$key', 'a-file'));
    } else if (path === '/data/files/$id') {
      visits.push(path.replace('$id', '00000000-0000-4000-8000-0000000000f2'));
    } else if (path === '/data/records/$kind') {
      visits.push(path.replace('$kind', 'holding'));
    } else {
      throw new Error(`the probe does not know how to fill ${path}`);
    }
  }
  return visits;
}

const paths = routerPaths();
check(
  'router: route paths found in src/app/router.tsx',
  paths.length >= 40,
  `${paths.length} paths`,
);
for (const externalId of [
  'viewer.one',
  'deal.three',
  'ops.one',
  'head.one',
  'ir.one',
  'audit.one',
]) {
  await signIn(externalId);
  const visits = visitsFor(externalId, paths);
  const failures = [];
  for (const path of visits) {
    const missesBefore = (await misses()).length;
    const errorsBefore = errors.length;
    await page.goto(`${origin}/#${path}`);
    try {
      await settle();
    } catch {
      failures.push(`${path}: did not settle`);
    }
    const newMisses = (await misses()).slice(missesBefore);
    const newErrors = errors.slice(errorsBefore);
    if (newMisses.length > 0) failures.push(`${path}: not recorded ${newMisses.join(', ')}`);
    if (newErrors.length > 0) failures.push(`${path}: page error ${newErrors[0]}`);
  }
  check(
    `${externalId}: ${visits.length} routes render with no recording miss or page error`,
    failures.length === 0,
    failures.slice(0, 4).join(' | '),
  );
}

// ---- Finding, keeping and taking away (decision 0041, D31) ------------------------------------

const missesBeforeFinding = (await misses()).length;
const searchDialog = page.getByRole('dialog', { name: 'Search' });
const searchedFor = searchDialog.getByRole('combobox', { name: 'Search' });
const searchResults = searchDialog.getByRole('listbox', { name: 'Results' });
const searchAs = async (who, q) =>
  (await api(who, 'GET', `/api/v1/search?q=${encodeURIComponent(q)}`)).json?.groups ?? [];
const sought = recorded('deal.one', '/api/v1/investments?limit=200').json.items[0];
await signIn('deal.one');
await page.goto(`${origin}/#/`);
await settle();
await page.keyboard.press('/');
await searchedFor.fill(sought.investmentNumber.toLowerCase());
await searchResults
  .getByRole('option', { name: new RegExp(sought.investmentNumber) })
  .first()
  .waitFor();
await page.keyboard.press('Enter');
await page.getByTestId('detail-banner').waitFor();
check(
  'search: "/" opens it on any page, a number in small letters finds its position and Enter opens it',
  page.url().endsWith(`#/portfolio/${sought.id}`) && (await searchDialog.count()) === 0,
  page.url(),
);
await page.keyboard.press('Control+k');
await searchedFor.fill(walledName);
await searchDialog.getByText(`Nothing starts with "${walledName}"`).waitFor();
check(
  'search: a walled company is neither found nor counted outside its wall, and found inside',
  (await searchResults.getByRole('option').count()) === 0 &&
    (await searchAs('deal.one', walledName)).length === 0 &&
    (await searchAs('deal.three', walledName))
      .find(({ kind }) => kind === 'investment')
      ?.items.some(({ id }) => id === walledId) === true,
);
await searchedFor.fill('inv');
const everyFound = searchResults.getByRole('option', { name: /^All \d+ investments$/ });
await everyFound.waitFor();
const [foundInAll] = /\d+/.exec(await everyFound.innerText()) ?? [];
await everyFound.click();
await page.getByTestId('portfolio-count').filter({ hasText: foundInAll }).waitFor();
check(
  'search: all of a kind leads to its list, searched for the same words',
  /#\/portfolio\?q=inv/.test(page.url()) &&
    Number(foundInAll) ===
      (await searchAs('deal.one', 'inv')).find(({ kind }) => kind === 'investment')?.total,
  `${foundInAll} at ${page.url()}`,
);
// A word of a filed document that is in none of its names, so only its text can have found it.
const filedDocument = (await api('deal.one', 'GET', `/api/v1/documents/${reviewed.documentId}`))
  .json;
const filedPages = (await api('deal.one', 'GET', `/api/v1/documents/${reviewed.documentId}/pages`))
  .json;
const filedText = filedPages.pages[0].lines.join(' ');
const namedSo = `${filedDocument.title} ${filedDocument.fileName}`.toLowerCase();
const inTextOnly = (filedText.match(/[A-Za-z]{7,}/g) ?? []).find(
  (word) => !namedSo.includes(word.toLowerCase()),
);
const byItsText = (await searchAs('deal.one', `${filedDocument.title} ${inTextOnly}`)).find(
  ({ kind }) => kind === 'document',
);
check(
  'search: a document is found by a word of its text, which says the page and never the text',
  byItsText?.items.some(
    (hit) => hit.id === filedDocument.id && hit.foundIn === 'text' && hit.page === 1,
  ) === true && !JSON.stringify(byItsText).includes(inTextOnly),
  inTextOnly,
);

// A view that one person keeps and shares is there for the next one the demo is seen as.
await page.goto(`${origin}/#/valuations?state=Locked`);
await page.getByRole('button', { name: 'Keep this view' }).click();
const viewDialog = page.getByRole('dialog', { name: 'Keep this view' });
await viewDialog.getByLabel('Name').fill('Locked values');
await viewDialog.getByLabel('Share it with the team').check();
await viewDialog.getByRole('button', { name: 'Keep', exact: true }).click();
const viewsOfList = page.getByRole('navigation', { name: 'Views of this list' });
await viewsOfList.getByRole('link', { name: 'Locked values' }).waitFor();
await signIn('viewer.one');
await page.goto(`${origin}/#/valuations`);
await viewsOfList.getByRole('link', { name: 'Locked values' }).click();
await page.waitForURL(/#\/valuations\?state=Locked$/);
await settle();
// The page shows one quarter at a time: the latest with a value, while none is asked for.
const valuesOnRecord = (await api('viewer.one', 'GET', '/api/v1/valuations?limit=200')).json.items;
const valuesUntil = valuesOnRecord
  .map((value) => value.quarterEnd)
  .reduce((a, b) => (a > b ? a : b));
const lockedValues = valuesOnRecord.filter(
  ({ state, quarterEnd: until }) => state === 'Locked' && until === valuesUntil,
);
const lockedFile = await takenAway('Valuations');
check(
  'views: a shared view opens for someone else, and its file holds the rows it shows and says the filters',
  lockedValues.length > 0 &&
    lockedFile.rows.length === lockedValues.length &&
    lockedFile.says.get('Filter: State') === 'Locked' &&
    lockedFile.says.get('Filter: Period')?.includes(valuesUntil.slice(0, 4)) === true &&
    !lockedFile.text.includes(walledName),
  `${lockedFile.rows.length} rows of ${lockedValues.length} ${lockedFile.problem}`,
);
const [keptByNow] = (await api('deal.one', 'GET', '/api/v1/views')).json.items;
const removedView = await api('deal.one', 'DELETE', `/api/v1/views/${keptByNow?.id}`);
check(
  'views: the person who keeps one removes it for everybody',
  removedView.status === 200 &&
    (await api('viewer.one', 'GET', '/api/v1/views')).json.items.length === 0,
);

// Everything in one file, as the build recorded it for this reader.
await page.goto(`${origin}/#/data/dictionary`);
const [dataDownload] = await Promise.all([
  page.waitForEvent('download'),
  page
    .getByTestId('everything')
    .getByRole('button', { name: /, workbook$/ })
    .click(),
]);
const dataFile = await sheetsOf(new Uint8Array(readFileSync(await dataDownload.path())));
const viewerPositions = recorded('viewer.one', '/api/v1/investments?limit=200').json.items;
check(
  'data file: every position the reader sees under its fixed name, and none past a wall',
  dataDownload.suggestedFilename() === 'portfolio-beach-data.xlsx' &&
    rowsOf(dataFile.sheets, 'Positions').length === viewerPositions.length + 1 &&
    rowsOf(dataFile.sheets, 'Contacts').length === 1 &&
    !JSON.stringify(dataFile.sheets).includes(walledName),
  `${dataFile.sheets.map((sheet) => `${sheet.name} ${sheet.rows.length}`).join(', ')} ${dataFile.problem}`,
);

// The audit trail: the demo's holds no event, and is taken away with the hash of nothing.
await signIn('audit.one');
await page.goto(`${origin}/#/admin/audit`);
const trailFile = await takenAway('Audit trail');
await page.goto(`${origin}/#/admin/audit?q=example&from=2025-01-01`);
await settle();
check(
  'audit trail: taken away with the SHA-256 of its rows, and narrowed with no request the demo cannot answer',
  trailFile.problem === '' &&
    trailFile.rows.length === 0 &&
    trailFile.says.get('SHA-256 of the rows') === sha256(''),
  `${trailFile.rows.length} rows ${trailFile.problem}`,
);
{
  const missed = (await misses()).slice(missesBeforeFinding);
  check(
    'search, views and files: every request had its answer in the demo',
    missed.length === 0,
    missed.join(', '),
  );
}

// ---- Simulated workflow journeys at the API level, inside the page -------------------------

/** Sets the credential the way src/app/session.ts does, then sends as src/api/client.ts does. */
function api(credential, method, path, body, headers = {}) {
  return page.evaluate(
    async ({ credential, method, path, body, headers }) => {
      // The shim reads the signed-in credential from session storage; ask as this credential and
      // then put the page's own back, so a call as another user never changes whom the page acts as.
      let signedIn = null;
      try {
        signedIn = globalThis.sessionStorage.getItem('pb.credential');
        globalThis.sessionStorage.setItem('pb.credential', credential);
      } catch {
        // Storage blocked: the header below still carries the credential.
      }
      const h = { accept: 'application/json', authorization: `Bearer ${credential}`, ...headers };
      if (body !== null) h['content-type'] = 'application/json';
      let res;
      try {
        res = await globalThis.fetch(path, {
          method,
          headers: h,
          ...(body === null ? {} : { body: JSON.stringify(body) }),
        });
      } finally {
        try {
          if (signedIn === null) globalThis.sessionStorage.removeItem('pb.credential');
          else globalThis.sessionStorage.setItem('pb.credential', signedIn);
        } catch {
          // Storage blocked: nothing was changed.
        }
      }
      const text = await res.text();
      let json;
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
      return {
        status: res.status,
        json,
        text,
        simulated: res.headers.get('x-pb-simulated') === 'true',
      };
    },
    { credential, method, path, body: body ?? null, headers },
  );
}
/**
 * Asks for a file as src/app/queries.ts does and hands back its bytes with the headers a browser
 * reads. Same credential handling as `api`.
 */
async function fileOf(credential, path, accept) {
  const answer = await page.evaluate(
    async ({ credential, path, accept }) => {
      let signedIn = null;
      try {
        signedIn = globalThis.sessionStorage.getItem('pb.credential');
        globalThis.sessionStorage.setItem('pb.credential', credential);
      } catch {
        // Storage blocked: the header below still carries the credential.
      }
      let res;
      try {
        res = await globalThis.fetch(path, {
          headers: { accept, authorization: `Bearer ${credential}` },
        });
      } finally {
        try {
          if (signedIn === null) globalThis.sessionStorage.removeItem('pb.credential');
          else globalThis.sessionStorage.setItem('pb.credential', signedIn);
        } catch {
          // Storage blocked: nothing was changed.
        }
      }
      const bytes = new Uint8Array(await res.arrayBuffer());
      let binary = '';
      for (let at = 0; at < bytes.length; at += 0x8000)
        binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
      return {
        status: res.status,
        base64: globalThis.btoa(binary),
        mediaType: res.headers.get('content-type'),
        disposition: res.headers.get('content-disposition'),
        simulated: res.headers.get('x-pb-simulated') === 'true',
      };
    },
    { credential, path, accept },
  );
  return { ...answer, bytes: Buffer.from(answer.base64, 'base64') };
}
const expectStatus = (name, answer, status, extra = true) =>
  check(
    name,
    answer.status === status && extra,
    answer.status === status ? '' : `got ${answer.status}: ${answer.json?.detail ?? ''}`,
  );

const asOf = fixtures.asOf;
const staleId = d.scenarios.stale_valuation[0];
const staleDetail = recorded('ops.one', `/api/v1/investments/${staleId}`).json;
const versionsAt = async (credential) =>
  ((await api(credential, 'GET', `/api/v1/investments/${staleId}`)).json?.valuations ?? []).filter(
    (v) => v.periodEnd === asOf,
  );

if (staleDetail === undefined) {
  skip('valuation journey', 'skipped: the stale position detail is not recorded');
} else {
  // The draft carries the latest Locked mark's method and value, typed in as this quarter's input.
  const mark = staleDetail.valuations.filter((v) => v.state === 'Locked').at(-1);
  const createBody = {
    investmentId: staleId,
    periodEnd: asOf,
    method: mark.method,
    fairValue: mark.fairValue,
  };
  check(
    `valuation journey: the stale position has no ${asOf} mark before the journey`,
    (await versionsAt('ops.one')).length === 0,
  );
  expectStatus(
    'valuation: deal team cannot create a draft (403)',
    await api('deal.one', 'POST', '/api/v1/valuations', createBody),
    403,
  );
  const created = await api('ops.one', 'POST', '/api/v1/valuations', createBody);
  expectStatus(
    'valuation: ops.one creates a Draft (201, simulated)',
    created,
    201,
    created.simulated && created.json?.state === 'Draft' && created.json?.version === 1,
  );
  const id = created.json?.id;
  const run = (credential, body, headers) =>
    api(credential, 'POST', `/api/v1/valuations/${id}/commands`, body, headers);
  const prepared = await run('ops.one', { command: 'prepare' });
  // The hash is taken at the lock, over what the version holds then; none before, as the API.
  expectStatus(
    'valuation: ops.one prepares (200, no lock hash before the lock)',
    prepared,
    200,
    prepared.json?.state === 'OpsPrepared' && prepared.json?.lockHash === null,
  );
  expectStatus(
    'valuation: ops.one cannot approve as deal team (403)',
    await run('ops.one', { command: 'dealTeamApprove' }),
    403,
  );
  const approved = await run('deal.one', { command: 'dealTeamApprove' });
  expectStatus(
    'valuation: deal.one approves (200)',
    approved,
    200,
    approved.json?.state === 'DealTeamApproved',
  );
  expectStatus(
    'valuation: a stale If-Match is refused (412)',
    await run('head.one', { command: 'lock' }, { 'if-match': '"1"' }),
    412,
  );
  const locked = await run('head.one', { command: 'lock' });
  expectStatus(
    'valuation: head.one locks (200, the lock hash computed)',
    locked,
    200,
    locked.json?.state === 'Locked' &&
      locked.json?.approvedBy === by('head.one').displayName &&
      /^[0-9a-f]{64}$/.test(locked.json?.lockHash ?? ''),
  );
  const lockedDetail = (await api('viewer.one', 'GET', `/api/v1/valuations/${id}`)).json;
  check(
    'valuation detail: the lock text names the inputs (none) and hashes to the lock hash',
    lockedDetail?.lockText?.includes('"inputs":{}') === true &&
      sha256(lockedDetail.lockText) === locked.json?.lockHash,
  );
  const viewerVersions = await versionsAt('viewer.one');
  check(
    'valuation: viewer.one one-pager shows the Locked mark',
    viewerVersions.some((v) => v.version === 1 && v.state === 'Locked'),
  );
  if (recorded('viewer.one', '/api/v1/valuations?limit=200').status !== 200) {
    skip('valuation: viewer.one list shows the Locked row', NOT_RECORDED);
    skip('valuation: viewer.one list never shows the walled position', NOT_RECORDED);
  } else {
    const list = (await api('viewer.one', 'GET', '/api/v1/valuations?limit=200')).json;
    check(
      'valuation: viewer.one list shows the Locked row',
      list?.items?.some((r) => r.id === id && r.state === 'Locked') === true,
    );
    check(
      'valuation: viewer.one list never shows the walled position',
      list?.items?.every((r) => r.investmentId !== walledId) === true,
    );
  }
  expectStatus(
    'valuation: reopen without a reason is refused (422)',
    await run('head.one', { command: 'reopen' }),
    422,
  );
  const reopened = await run('head.one', {
    command: 'reopen',
    reason: 'sponsor restated the mark',
  });
  // The answer is the new Draft version the reopen created (docs/18 section 1, as the API answers).
  expectStatus(
    'valuation: head.one reopens with a reason (200); the answer is the new Draft version',
    reopened,
    200,
    reopened.json?.state === 'Draft' && reopened.json?.version === 2,
  );
  const afterReopen = await versionsAt('ops.one');
  check(
    'valuation: reopen created version 2 in Draft',
    afterReopen.some((v) => v.version === 1 && v.state === 'Reopened') &&
      afterReopen.some((v) => v.version === 2 && v.state === 'Draft'),
  );

  // The edit of a Draft (VAL-1): operations corrects the reopened version before preparing it.
  const draftId = reopened.json?.id;
  const edit = (credential, body, headers) =>
    api(credential, 'PATCH', `/api/v1/valuations/${draftId}`, body, headers);
  expectStatus(
    'valuation edit: the deal team cannot edit a Draft (403)',
    await edit('deal.one', { fairValue: '5.00' }),
    403,
  );
  const thirdDecimal = await edit('ops.one', { fairValue: '5.005' });
  expectStatus(
    'valuation edit: a value the column could not store is refused, naming the field (400)',
    thirdDecimal,
    400,
    thirdDecimal.json?.errors?.[0]?.path === 'fairValue' && !thirdDecimal.text.includes('5.005'),
  );
  expectStatus(
    'valuation edit: a stale If-Match is refused (412)',
    await edit('ops.one', { fairValue: '5.00' }, { 'if-match': '"99"' }),
    412,
  );
  const notADraft = await api('ops.one', 'PATCH', `/api/v1/valuations/${id}`, {
    fairValue: '5.00',
  });
  expectStatus(
    'valuation edit: the Reopened version is not edited (409, only a Draft can be edited)',
    notADraft,
    409,
    notADraft.json?.detail ===
      'valuation: edit is not allowed from Reopened; only a Draft can be edited',
  );
  const corrected = D(mark.fairValue).times('1.1').toFixed(2);
  const inputs = { multiple: 11.5, source: 'restated sponsor letter' };
  const edited = await edit('ops.one', { fairValue: corrected, inputs }, { 'if-match': '"1"' });
  expectStatus(
    'valuation edit: ops.one corrects the Draft (200): the value, the row version up, still a Draft',
    edited,
    200,
    edited.simulated &&
      edited.json?.state === 'Draft' &&
      edited.json?.fairValue === corrected &&
      edited.json?.rowVersion === 2,
  );
  const editedDetail = (await api('deal.one', 'GET', `/api/v1/valuations/${draftId}`)).json;
  check(
    'valuation detail: the edited Draft shows its inputs, with no approval and no lock',
    JSON.stringify(editedDetail?.inputs) === JSON.stringify(inputs) &&
      editedDetail?.approvals?.length === 0 &&
      editedDetail?.lockText === null &&
      editedDetail?.lockHash === null,
  );
}

// ---- The wire register in the published bundle (WEB-1, D1-05) --------------------------------

// Nothing published carries a full account number, a routing code or a payment reference of the
// register in clear: the book holds each version in its masked form, the recordings none at all.
{
  // A build to publish by hand lists its files; the website serves every file of its demo.
  const list = join(root, 'publish.json');
  const publishedFiles = existsSync(list)
    ? ['artifact.html', ...JSON.parse(readFileSync(list, 'utf8')).files]
    : readdirSync(root, { recursive: true, encoding: 'utf8' });
  const textFiles = publishedFiles.filter((f) => /\.(json|csv|js|css|html|txt|svg)$/.test(f));
  const leaks = textFiles.flatMap((f) =>
    bankDetailLeaks(d, readFileSync(join(root, f), 'utf8')).map(
      (leak) => `${f}: ${leak.field} of ${leak.id}`,
    ),
  );
  check(
    `preview bundle: no full account number, routing code or reference of the register in ${textFiles.length} published text files`,
    textFiles.includes('preview/book.json') &&
      textFiles.includes('preview/fixtures.json') &&
      leaks.length === 0,
    leaks.slice(0, 3).join(' | '),
  );
  check(
    'preview bundle: the book carries every wire instruction as its id and its masked form, nothing else',
    Array.isArray(book.wireInstructions) &&
      book.wireInstructions.length === d.wireInstructions.length &&
      book.wireInstructions.every(
        (w) =>
          Object.keys(w).sort().join() === 'bankDetailsMasked,id' &&
          /^.+ \*{4}\d{4}$/.test(w.bankDetailsMasked),
      ),
  );
  // The register's row, even masked, is recorded for the register's readers only (D1-05): the
  // notice detail, the ticket list and the ticket of every other role carry none.
  const outside = d.users.filter((u) => !readsRegister(u));
  const rowsOutside = [];
  for (const u of outside) {
    for (const n of d.capitalNotices) {
      const r = recorded(u.externalId, `/api/v1/capital-notices/${n.id}`);
      if (r.status !== 200) continue;
      if (
        r.json.activeWireInstruction !== null ||
        (r.json.ticket?.wireInstruction ?? null) !== null
      )
        rowsOutside.push(`${u.externalId} notice ${n.id}`);
    }
    const list = recorded(u.externalId, '/api/v1/trade-tickets?limit=200');
    if (list.status === 200 && list.json.items.some((t) => t.wireInstruction !== null))
      rowsOutside.push(`${u.externalId} ticket list`);
  }
  check(
    `recordings: no notice or ticket recorded for the ${outside.length} users outside the register carries a register row`,
    outside.length > 0 && rowsOutside.length === 0,
    rowsOutside.slice(0, 3).join(' | '),
  );
  // The page: the simulated reveal shows a clear reader the masked values of a recorded version
  // and says that the full details are not part of the preview.
  const shown = d.wireInstructions[0];
  const card = await (async () => {
    try {
      await signIn('ops.one');
      await page.goto(`${origin}/#/capital-activity/wires/${shown.id}`);
      await page.getByTestId('wire-details-reveal').click({ timeout: 15_000 });
      return await page.getByTestId('wire-instruction').innerText();
    } catch (error) {
      return `the reveal did not open: ${error instanceof Error ? error.message.split('\n')[0] : 'unknown error'}`;
    }
  })();
  check(
    'wire register page: the reveal shows operations the masked values and says full details are not part of the preview',
    card.includes(`Ends in ${shown.bankDetails.accountNumber.slice(-4)}`) &&
      card.includes('Not part of the preview') &&
      card.includes('Full bank details are not part of this preview') &&
      !card.includes(shown.bankDetails.accountNumber) &&
      !card.includes(shown.bankDetails.routingCode),
    card.startsWith('the reveal did not open') ? card : '',
  );
}

const wire = d.capitalNotices.find((n) => n.scenarioTag === 'wire_change');
const wireFund = d.investments.find((i) => i.id === wire.investmentId)?.sponsorFundId;
if (recorded('ops.one', `/api/v1/capital-notices/${wire.id}`).status !== 200) {
  skip('capital notice journey 4 (wire_change notice)', NOT_RECORDED);
} else {
  // Journey 4 (docs/12) over the simulated controls (decision 0013): review, the drafted ticket
  // and the alerts, dual control and the hold, the callback by a second person, approval,
  // funding and reconciliation.
  const run = (credential, body) =>
    api(credential, 'POST', `/api/v1/capital-notices/${wire.id}/commands`, body);
  const viewerSees = recorded('viewer.one', `/api/v1/capital-notices/${wire.id}`).status === 200;
  expectStatus(
    `capital notice: viewer.one cannot review (${viewerSees ? '403' : '404, not visible'})`,
    await run('viewer.one', { command: 'review' }),
    viewerSees ? 403 : 404,
  );
  const reviewed = await run('ops.one', { command: 'review' });
  expectStatus(
    'capital notice: ops.one reviews (200); the panel shows the Drafted ticket and the wire change alert',
    reviewed,
    200,
    reviewed.json?.state === 'Reviewed' &&
      reviewed.json?.ticket?.state === 'Drafted' &&
      reviewed.json?.alerts?.includes('wire_changed') === true,
  );
  const drafted = await run('ops.one', { command: 'draftTicket' });
  expectStatus(
    'capital notice: ops.one re-drafts the one ticket (200)',
    drafted,
    200,
    drafted.json?.state === 'TicketDrafted' &&
      drafted.json?.ticket?.id === reviewed.json?.ticket?.id,
  );
  const own = await run('ops.one', { command: 'approveTicket' });
  expectStatus(
    'capital notice: the drafter cannot approve (422, SEC-12.3)',
    own,
    422,
    /SEC-12\.3/.test(own.json?.detail ?? ''),
  );
  const held = await run('head.one', { command: 'approveTicket' });
  expectStatus(
    'capital notice: the changed instruction holds the approval (422, SEC-12.3)',
    held,
    422,
    /changed recently/.test(held.json?.detail ?? ''),
  );
  const proposed = (
    await api(
      'ops.one',
      'GET',
      `/api/v1/wire-instructions?limit=200&sponsorFundId=${wireFund}&state=Proposed`,
    )
  ).json?.items?.[0];
  check('wire register: the fund of the notice has a Proposed version', proposed !== undefined);
  const wireCommands = `/api/v1/wire-instructions/${proposed?.id}/commands`;
  const verifyBody = {
    command: 'verify',
    callbackNumberSource: 'prior_instruction',
    callbackResult: 'confirmed',
  };
  expectStatus(
    'wire register: the proposer cannot verify (422, SEC-12.2)',
    await api('ops.one', 'POST', wireCommands, verifyBody),
    422,
  );
  const verified = await api('ops.two', 'POST', wireCommands, verifyBody);
  expectStatus(
    'wire register: ops.two records the callback; the changed version is Verified and active (200)',
    verified,
    200,
    verified.json?.state === 'Verified' && verified.json?.active === true,
  );
  const afterCallback = (await api('head.one', 'GET', `/api/v1/capital-notices/${wire.id}`)).json;
  check(
    'capital notice: the hold lifts and the ticket may be released by a third person',
    afterCallback?.wireChangeHold === null && afterCallback?.ticket?.release?.allowed === true,
    JSON.stringify(afterCallback?.ticket?.release),
  );
  // Inside the hold window the change takes a third person (SEC-12.3): the person whose callback
  // verified it sees the blocker and is refused with the API's sentence.
  const verifierRelease = (await api('ops.two', 'GET', `/api/v1/capital-notices/${wire.id}`)).json
    ?.ticket?.release;
  check(
    'capital notice: the verifier of the change sees the third-person blocker',
    verifierRelease?.allowed === false &&
      verifierRelease?.blockers?.join() === 'verifier_within_hold',
    JSON.stringify(verifierRelease),
  );
  const byVerifier = await run('ops.two', { command: 'approveTicket' });
  expectStatus(
    'capital notice: the verifier of the change cannot approve the release (422, SEC-12.3)',
    byVerifier,
    422,
    byVerifier.json?.detail ===
      'capital_notice: the wire instruction changed recently: the person who verified the change cannot approve the release, a third person must (SEC-12.3)',
  );
  const approved = await run('head.one', { command: 'approveTicket' });
  expectStatus(
    'capital notice: head.one approves the ticket against the verified version (200)',
    approved,
    200,
    approved.json?.state === 'TicketApproved' &&
      approved.json?.ticket?.wireInstruction?.id === proposed?.id,
  );
  const funded = await run('ops.one', { command: 'confirmFunding' });
  expectStatus(
    'capital notice: ops.one confirms funding (200)',
    funded,
    200,
    funded.json?.state === 'Funded' && funded.json?.ticket?.state === 'Funded',
  );
  const reconciled = await run('ops.one', {
    command: 'reconcile',
    reason: 'Wire confirmed by the bank',
  });
  expectStatus(
    "capital notice: ops.one reconciles (200); one approved cash flow for the ticket's amount and no note",
    reconciled,
    200,
    reconciled.json?.state === 'Reconciled' &&
      reconciled.json?.cashFlows?.length === 1 &&
      reconciled.json?.cashFlows?.[0]?.amount === `-${reconciled.json?.ticket?.amount}` &&
      reconciled.json?.notes?.length === 0,
  );
  // The register's row, even masked, goes to the register's readers only (D1-05): a viewer gets
  // none on the notice or the ticket, and the alerts say a Verified instruction is on file.
  if (viewerSees) {
    const asViewer = (await api('viewer.one', 'GET', `/api/v1/capital-notices/${wire.id}`)).json;
    check(
      'capital notice: a viewer gets no register row on the notice or its ticket; the alerts say an instruction is on file',
      asViewer?.state === 'Reconciled' &&
        asViewer?.activeWireInstruction === null &&
        asViewer?.ticket?.wireInstruction === null &&
        asViewer?.alerts?.includes('unverified_instruction') === false &&
        !/\*{4}\d{4}/.test(JSON.stringify(asViewer)),
    );
  }
  const asOperations = (await api('ops.one', 'GET', `/api/v1/capital-notices/${wire.id}`)).json;
  check(
    'capital notice: operations get the active version and the version the ticket was approved against, masked',
    asOperations?.activeWireInstruction?.id === proposed?.id &&
      asOperations?.ticket?.wireInstruction?.id === proposed?.id &&
      /^.+ \*{4}\d{4}$/.test(asOperations?.activeWireInstruction?.bankDetailsMasked ?? ''),
  );
  // The preview holds the masked form of a recorded version only (WEB-1): the reveal answers
  // null to operations as to the auditor, and the page shows the masked values with a note.
  const revealed = (await api('ops.one', 'GET', `/api/v1/wire-instructions/${proposed?.id}`)).json;
  const maskedForAuditor = (
    await api('audit.one', 'GET', `/api/v1/wire-instructions/${proposed?.id}`)
  ).json;
  check(
    'wire register: the reveal of a recorded version answers the masked form only, to operations as to the auditor',
    revealed?.bankDetails === null &&
      maskedForAuditor?.bankDetails === null &&
      /^.+ \*{4}\d{4}$/.test(revealed?.bankDetailsMasked ?? ''),
  );
  check(
    'wire register: the recordings carry no bank details for any credential',
    d.users.every((u) =>
      d.wireInstructions.every((w) => {
        const r = recorded(u.externalId, `/api/v1/wire-instructions/${w.id}`);
        return r.status !== 200 || r.json?.bankDetails === null;
      }),
    ),
  );
  // A version a person types in the session is shown back to that session's clear readers,
  // and to nobody else; a version older than a Verified one is rejected, never verified.
  const typed = {
    bankName: 'Probe Street Bank',
    accountName: 'Probe account',
    accountNumber: '1234500099',
    routingCode: '900000017',
  };
  const proposeTyped = () =>
    api('ops.one', 'POST', '/api/v1/wire-instructions', {
      sponsorFundId: wireFund,
      counterpartyName: d.sponsorFunds.find((f) => f.id === wireFund)?.name ?? 'Probe fund',
      bankDetails: typed,
    });
  const older = await proposeTyped();
  const olderPath = `/api/v1/wire-instructions/${older.json?.id}`;
  expectStatus(
    'wire register: ops.one proposes a version by hand (201); what was typed is shown back to operations and the approver, never to the auditor',
    older,
    201,
    older.json?.bankDetails?.accountNumber === typed.accountNumber &&
      (await api('head.one', 'GET', olderPath)).json?.bankDetails?.routingCode ===
        typed.routingCode &&
      (await api('audit.one', 'GET', olderPath)).json?.bankDetails === null &&
      (await api('audit.one', 'GET', olderPath)).json?.bankDetailsMasked ===
        'Probe Street Bank ****0099',
  );
  const newer = await proposeTyped();
  expectStatus(
    'wire register: a newer version is proposed and verified while the older one still waits (200)',
    await api(
      'ops.two',
      'POST',
      `/api/v1/wire-instructions/${newer.json?.id}/commands`,
      verifyBody,
    ),
    200,
    newer.json?.version === (older.json?.version ?? 0) + 1,
  );
  const overNewer = await api('ops.two', 'POST', `${olderPath}/commands`, verifyBody);
  expectStatus(
    'wire register: the older Proposed version is not verified over the newer Verified one (422, SEC-12.2)',
    overNewer,
    422,
    overNewer.json?.detail ===
      'wire_instruction: a newer version of this counterparty is already Verified; reject this older version instead (SEC-12.2)',
  );
  const resultOnly = await api('ops.two', 'POST', `${olderPath}/commands`, {
    command: 'reject',
    callbackResult: 'not_confirmed',
    reason: 'Superseded before its callback',
  });
  expectStatus(
    'wire register: a failed callback without its number source is refused with the field (400, SEC-12.2)',
    resultOnly,
    400,
    resultOnly.json?.errors?.[0]?.path === 'callbackNumberSource',
  );
  const failedCallback = await api('ops.two', 'POST', `${olderPath}/commands`, {
    command: 'reject',
    callbackNumberSource: 'known_contact',
    callbackResult: 'not_confirmed',
    reason: 'Superseded before its callback',
  });
  expectStatus(
    'wire register: the older version is rejected with its failed callback logged (200)',
    failedCallback,
    200,
    failedCallback.json?.state === 'Rejected' &&
      failedCallback.json?.callback?.result === 'not_confirmed' &&
      failedCallback.json?.callback?.numberSource === 'known_contact',
  );
  const tickets = (await api('ops.one', 'GET', '/api/v1/trade-tickets?limit=200')).json;
  check(
    'trade tickets: the list carries the funded ticket with no release and every row masked',
    tickets?.items?.some((t) => t.capitalNoticeId === wire.id && t.state === 'Funded') === true &&
      !JSON.stringify(tickets).includes('accountNumber'),
  );
}

// ---- The valuation detail and the batch screen (M10), the change requests (M11) --------------

const draftVersion = (
  await api('ops.one', 'GET', `/api/v1/valuations?investmentId=${staleId}&limit=200`)
).json?.items?.find((r) => r.state === 'Draft');
if (draftVersion === undefined) {
  skip('valuation detail and batch', 'skipped: the reopen above left no Draft version');
} else {
  const detail = (await api('viewer.one', 'GET', `/api/v1/valuations/${draftVersion.id}`)).json;
  check(
    'valuation detail: the new Draft version reads with an empty trail and no lock text',
    detail?.approvals?.length === 0 && detail?.lockText === null,
  );
  const prepared = await api('ops.one', 'POST', `/api/v1/valuations/${draftVersion.id}/commands`, {
    command: 'prepare',
  });
  expectStatus('valuation: ops.one prepares version 2 (200)', prepared, 200);
  const batch = await api('deal.one', 'POST', '/api/v1/valuations/batch-commands', {
    command: 'dealTeamApprove',
    ids: [draftVersion.id, '00000000-0000-4000-8000-000000000000'],
  });
  expectStatus(
    'valuation batch: one result per id, the approval and a 404, in the order sent',
    batch,
    200,
    batch.json?.results?.[0]?.state === 'DealTeamApproved' &&
      batch.json?.results?.[1]?.problem?.status === 404,
  );
  const trail = (await api('viewer.one', 'GET', `/api/v1/valuations/${draftVersion.id}`)).json;
  check(
    'valuation detail: the trail carries the prepare and the deal team approval',
    trail?.approvals?.map((a) => a.step).join(',') === 'ops_prepared,deal_team',
  );
  expectStatus(
    'valuation edit: an approved version is not edited (409)',
    await api('ops.one', 'PATCH', `/api/v1/valuations/${draftVersion.id}`, { fairValue: '5.00' }),
    409,
  );
  // The corrected version locks: the hash covers the value and the inputs the edit gave it.
  const relocked = await api('head.one', 'POST', `/api/v1/valuations/${draftVersion.id}/commands`, {
    command: 'lock',
  });
  const relockedDetail = (await api('viewer.one', 'GET', `/api/v1/valuations/${draftVersion.id}`))
    .json;
  expectStatus(
    'valuation: the corrected version locks; its lock text names the inputs and hashes to the lock hash',
    relocked,
    200,
    relockedDetail?.lockText?.includes(
      '"inputs":{"multiple":11.5,"source":"restated sponsor letter"}',
    ) === true && sha256(relockedDetail.lockText) === relocked.json?.lockHash,
  );
}

// A recorded Locked version the build recorded no detail for (scripts/preview-plan.mjs records
// the first positions only): the simulation builds it from the list row, which carries the
// people and the real hash, so the lock text verifies as it does against the API (VAL-6).
const undetailed = (
  (await api('viewer.one', 'GET', '/api/v1/valuations?limit=200')).json?.items ?? []
).find(
  (r) =>
    r.state === 'Locked' &&
    r.investmentId !== staleId &&
    recorded('viewer.one', `/api/v1/valuations/${r.id}`).status === undefined,
);
if (undetailed === undefined) {
  skip('valuation detail: a recorded Locked version without a recorded detail', NOT_RECORDED);
} else {
  const built = (await api('viewer.one', 'GET', `/api/v1/valuations/${undetailed.id}`)).json;
  check(
    'valuation detail: a recorded Locked version without a recorded detail names its approver and verifies its lock',
    built?.approvedBy === by('head.one').displayName &&
      built?.approvedAt !== null &&
      JSON.stringify(built?.inputs) === '{}' &&
      sha256(built?.lockText ?? '') === built?.lockHash,
  );
}

const changeRequest = await api('deal.one', 'POST', '/api/v1/change-requests', {
  investmentId: staleId,
  changeType: 'change_type.add_on_acquisition',
  effectiveDate: asOf,
  summary: 'Add-on acquisition of a regional competitor closed',
  details: { target: 'A regional competitor' },
});
expectStatus(
  'change request: deal.one submits the one form (201, simulated)',
  changeRequest,
  201,
  changeRequest.simulated && changeRequest.json?.state === 'Submitted',
);
const changeRequestId = changeRequest.json?.id;
const routed = await api(
  'deal.one',
  'POST',
  `/api/v1/change-requests/${changeRequestId}/commands`,
  {
    command: 'route',
    ownerId: by('ops.one').id,
  },
);
expectStatus(
  'change request: routed to ops.one (200)',
  routed,
  200,
  routed.json?.state === 'Routed' && routed.json?.owner?.id === by('ops.one').id,
);
expectStatus(
  'change request: ops.one starts the work (200)',
  await api('ops.one', 'POST', `/api/v1/change-requests/${changeRequestId}/commands`, {
    command: 'start',
  }),
  200,
);

// The valuation screen lists a position's open requests for the roles the change request
// routes serve, and for nobody else (CR-5).
const staleLocked = (
  (await api('ops.one', 'GET', `/api/v1/valuations?investmentId=${staleId}&limit=200`)).json
    ?.items ?? []
).find((r) => r.state === 'Locked');
if (staleLocked === undefined) {
  skip('valuation detail: open change requests by role', 'skipped: no Locked version to open');
} else {
  const forOps = (await api('ops.one', 'GET', `/api/v1/valuations/${staleLocked.id}`)).json;
  const forViewer = (await api('viewer.one', 'GET', `/api/v1/valuations/${staleLocked.id}`)).json;
  check(
    'valuation detail: operations reads the open change request of the position, a viewer reads none',
    forOps?.openChangeRequests?.some((r) => r.id === changeRequestId) === true &&
      forViewer?.openChangeRequests?.length === 0,
  );
}

// A request on the walled position, by a member of the wall: the owner must be inside the wall
// (CR-3), and operations outside it never sees the request or its exception (CR-1, CR-2).
const walledRequest = await api('deal.three', 'POST', '/api/v1/change-requests', {
  investmentId: walledId,
  changeType: 'change_type.add_on_acquisition',
  effectiveDate: asOf,
  summary: 'Add-on acquisition behind the wall',
  details: {},
});
expectStatus(
  'change request: a wall member submits one on the walled position (201)',
  walledRequest,
  201,
);
const walledRequestId = walledRequest.json?.id;
const outsideOwner = await api(
  'deal.three',
  'POST',
  `/api/v1/change-requests/${walledRequestId}/commands`,
  { command: 'route', ownerId: by('ops.one').id },
);
expectStatus(
  'change request: an owner outside the wall is refused (422) in the API words',
  outsideOwner,
  422,
  outsideOwner.json?.detail ===
    'deal_change_request: the owner is outside the wall of this position and could not open the request; name an owner inside the wall',
);

const checked = await api('ops.one', 'POST', '/api/v1/change-requests/quarter-end-check', {
  periodEnd: quarterEnd,
});
expectStatus(
  'change request: the quarter-end check lists the unapplied request and opens exceptions',
  checked,
  200,
  checked.json?.unapplied?.some((r) => r.id === changeRequestId) === true &&
    checked.json?.exceptionsOpened >= 1,
);
const opsQueue = (
  await api('ops.one', 'GET', '/api/v1/data-exceptions?limit=200&source=change_request')
).json;
const memberQueue = (
  await api('head.one', 'GET', '/api/v1/data-exceptions?limit=200&source=change_request')
).json;
check(
  'change request: the walled request is counted as hidden, never listed, and its exception stays inside the wall',
  checked.json?.hidden === 1 &&
    checked.json?.unapplied?.every((r) => r.id !== walledRequestId) === true &&
    !checked.text.includes(walledRequestId) &&
    opsQueue?.items?.every((x) => x.entityId !== walledRequestId) === true &&
    memberQueue?.items?.some((x) => x.entityId === walledRequestId) === true,
);
const hiddenException = memberQueue?.items?.find((x) => x.entityId === walledRequestId);
expectStatus(
  'change request: the exception about the walled request is not found outside the wall (404)',
  await api('ops.one', 'GET', `/api/v1/data-exceptions/${hiddenException?.id}`),
  404,
);
// A change is applied in a quarter that has started: never one after the current quarter (CR-6).
const tooLate = await api(
  'ops.one',
  'POST',
  `/api/v1/change-requests/${changeRequestId}/commands`,
  { command: 'apply', appliedPeriod: nextQuarterEnd(asOf) },
);
expectStatus(
  'change request: applying in a quarter after the current one is refused (422)',
  tooLate,
  422,
  tooLate.json?.detail?.includes('is after the current quarter end') === true,
);

// ---- Contacts and interactions (M6): recorded reads, role-gated by the API ---------------------

const relationshipSponsor = d.sponsors[0].id;
const contactsOfSponsor = await api(
  'deal.one',
  'GET',
  `/api/v1/sponsors/${relationshipSponsor}/contacts`,
);
expectStatus(
  'relationships: deal.one reads the contacts of a sponsor (200, the recorded answer)',
  contactsOfSponsor,
  200,
  !contactsOfSponsor.simulated &&
    contactsOfSponsor.json?.items?.length ===
      (d.contacts ?? []).filter((c) => c.sponsorId === relationshipSponsor).length,
);
const interactionsOfSponsor = await api(
  'deal.one',
  'GET',
  `/api/v1/sponsors/${relationshipSponsor}/interactions?limit=200`,
);
const interactionDates = (interactionsOfSponsor.json?.items ?? []).map((i) => i.occurredAt);
expectStatus(
  'relationships: its interactions come newest first, each with a summary and no subject',
  interactionsOfSponsor,
  200,
  interactionDates.length > 0 &&
    interactionDates.every((at, i) => i === 0 || at <= interactionDates[i - 1]) &&
    interactionsOfSponsor.json.items.every(
      (i) => typeof i.aiSummary === 'string' && !('subject' in i) && !('subjectHash' in i),
    ),
);
expectStatus(
  "relationships: a viewer replays the API's own 403 for the contacts (personal data)",
  await api('viewer.one', 'GET', `/api/v1/sponsors/${relationshipSponsor}/contacts`),
  403,
);

// ---- Pacing and targets (M17, decision 0033): recorded reads, each reader's own figures ---------

const PACING = '/api/v1/analytics/pacing';
const pacingOf = {};
for (const who of ['viewer.one', 'ops.one', 'deal.three'])
  pacingOf[who] = await api(who, 'GET', PACING);
const sumOf = (amounts) => amounts.reduce((sum, amount) => sum.plus(amount), D('0'));
/** Every vehicle's commitments add up to the rows of the same reader's recorded commitments list. */
const pacingTiesToCommitments = (who) => {
  const rows = recorded(who, '/api/v1/commitments').json?.items ?? [];
  const vehicles = pacingOf[who].json?.vehicles ?? [];
  return (
    vehicles.length === new Set(rows.map((r) => r.vehicleId)).size &&
    vehicles.every((v) => {
      const own = rows.filter((r) => r.vehicleId === v.vehicleId);
      return (
        v.commitments === own.length &&
        D(v.committedAllYears)
          .plus(v.apart.noVintage.amount)
          .eq(sumOf(own.map((r) => r.amount)))
      );
    })
  );
};
expectStatus(
  'pacing: a viewer reads the recorded answer, built from the commitments a viewer may read (no client account)',
  pacingOf['viewer.one'],
  200,
  !pacingOf['viewer.one'].simulated &&
    pacingTiesToCommitments('viewer.one') &&
    (recorded('viewer.one', '/api/v1/commitments').json?.items ?? []).every(
      (r) => r.clientName === null,
    ),
);
const pacingAccount = (pacingOf['ops.one'].json?.vehicles ?? []).find((v) => !v.hasPlan);
expectStatus(
  'pacing: operations also reads the client account, with no plan: every plan figure missing, never zero',
  pacingOf['ops.one'],
  200,
  pacingTiesToCommitments('ops.one') &&
    pacingOf['ops.one'].json.vehicles.length > pacingOf['viewer.one'].json.vehicles.length &&
    pacingAccount !== undefined &&
    pacingAccount.total.planned === null &&
    pacingAccount.years.length > 0 &&
    pacingAccount.years.every((y) => y.planned === null && y.reason === 'no_plan'),
);
const pacingProgram = (pacingOf['viewer.one'].json?.vehicles ?? []).find((v) => v.hasPlan);
check(
  'pacing: a plan year after the as-of year is marked ahead and stays out of the total',
  pacingProgram !== undefined &&
    pacingProgram.years.some((y) => y.ahead) &&
    pacingProgram.years.every(
      (y) => y.ahead === y.year > Number(pacingOf['viewer.one'].json.asOf.slice(0, 4)),
    ) &&
    // A year ahead is compared with nothing: no shortfall for a year that has not begun.
    pacingProgram.years
      .filter((y) => y.ahead && y.planned !== null)
      .every(
        (y) => y.difference === null && y.shareOfPlan === null && y.reason === 'plan_year_ahead',
      ) &&
    pacingProgram.total.plannedYears ===
      pacingProgram.years.filter((y) => !y.ahead && y.planned !== null).length,
);
/** Every share is the Exposure tab's own, from the same reader's recorded summary. */
const pacingTiesToExposure = (who) => {
  const exposures = recorded(who, '/api/v1/analytics/summary').json?.exposures;
  const cuts = pacingOf[who].json?.exposure?.dimensions ?? [];
  return (
    exposures !== undefined &&
    cuts.length === 2 &&
    cuts.every(
      (cut) =>
        exposures[cut.dimension].every((bucket) => {
          const line = cut.lines.find((l) => l.key === bucket.key);
          return line?.share === bucket.navShare && line.amount === bucket.nav;
        }) &&
        cut.outOfRange ===
          cut.lines.filter((l) => l.status === 'above' || l.status === 'below').length,
    )
  );
};
/** The keys of an answer, at every depth of its objects: the shape a reader is given. */
const keysDeep = (value) =>
  Array.isArray(value)
    ? [...new Set(value.flatMap(keysDeep))].sort()
    : value !== null && typeof value === 'object'
      ? [
          ...new Set(
            Object.entries(value).flatMap(([key, inner]) => [
              key,
              ...keysDeep(inner).map((k) => `${key}.${k}`),
            ]),
          ),
        ].sort()
      : [];
check(
  'pacing: outside the wall the shares are those of the Exposure tab, in the shape a reader inside is given: nothing marks what is left out (SEC-5.3)',
  pacingTiesToExposure('viewer.one') &&
    !JSON.stringify(pacingOf['viewer.one'].json).includes('partial') &&
    JSON.stringify(keysDeep(pacingOf['viewer.one'].json.exposure)) ===
      JSON.stringify(keysDeep(pacingOf['deal.three'].json.exposure)),
);
check(
  'pacing: inside the wall the base is larger',
  pacingTiesToExposure('deal.three') &&
    D(pacingOf['deal.three'].json.exposure.heldNav).gt(
      pacingOf['viewer.one'].json.exposure.heldNav,
    ),
);

// ---- The pipeline (M5) and the closing (M8, M22) at the API level -----------------------------

const sponsor = d.sponsors[0];
const createdDeal = await api('deal.one', 'POST', '/api/v1/opportunities', {
  name: 'Project Probe',
  companyName: 'Probe Logistics Co',
  sponsorId: sponsor.id,
  dealType: 'deal_type.co_invest_equity',
  receivedDate: asOf,
  targetCommitment: '15000000.00',
});
expectStatus(
  'pipeline: deal.one creates a deal at Sourced (201, simulated)',
  createdDeal,
  201,
  createdDeal.simulated && createdDeal.json?.stage === 'Sourced',
);
const dealId = createdDeal.json?.id;
const screening = await api('deal.one', 'POST', `/api/v1/opportunities/${dealId}/commands`, {
  command: 'advance',
});
expectStatus(
  'pipeline: advanced to Screening (200)',
  screening,
  200,
  screening.json?.stage === 'Screening',
);
check(
  'pipeline: the board lists the new deal for a viewer',
  (await api('viewer.one', 'GET', '/api/v1/opportunities?limit=200')).json?.items?.some(
    (o) => o.id === dealId,
  ) === true,
);
const closingOpenId = d.scenarios.closing_open[0];
const closingOpen = d.closings.find((c) => c.opportunityId === closingOpenId);
const closingPath = `/api/v1/closings/${closingOpen.id}`;
const blocked = await api('ops.one', 'POST', `${closingPath}/commands`, { command: 'confirm' });
expectStatus(
  'closing: confirmation is refused while the wire confirmation is open (422, M8)',
  blocked,
  422,
  /required closing document/.test(blocked.json?.detail ?? ''),
);
const received = await api('ops.one', 'POST', `${closingPath}/items/wire_confirmation/commands`, {
  command: 'receive',
  documentId: walkDocumentId,
});
expectStatus(
  'closing: ops.one receives the wire confirmation from the hub (200)',
  received,
  200,
  received.json?.itemsRequiredOpen === 0,
);
const closingOpenPath = `/api/v1/opportunities/${closingOpenId}`;
const gatesOfClosingOpen = async () =>
  (await api('deal.one', 'GET', closingOpenPath)).json?.gates?.closing;
const advanceClosingOpen = () =>
  api('ops.one', 'POST', `${closingOpenPath}/commands`, { command: 'advance' });

// The tie-out sums received amounts only (M22): a line with none keeps the closing from confirming.
const recordedLines = (received.json?.allocations ?? []).map((a) => ({
  vehicleId: a.vehicle.id,
  ...(a.client === null ? {} : { clientId: a.client.id }),
  requested: a.requested,
  ...(a.received === null ? {} : { received: a.received }),
}));
const putLines = (lines) =>
  api('deal.one', 'PUT', `${closingOpenPath}/allocations`, { allocations: lines });
const withoutReceived = await putLines(
  recordedLines.map((line, i) =>
    i === 0
      ? {
          vehicleId: line.vehicleId,
          ...(line.clientId === undefined ? {} : { clientId: line.clientId }),
          requested: line.requested,
        }
      : line,
  ),
);
const receivedElsewhere = recordedLines
  .slice(1)
  .reduce((sum, line) => sum + Number(line.received ?? 0), 0);
expectStatus(
  'closing: a line with no received amount does not tie, whatever was requested (200, M22)',
  withoutReceived,
  200,
  recordedLines.length > 0 &&
    withoutReceived.json?.closing?.allocationTieOut?.tiedOut === false &&
    Math.abs(
      Number(withoutReceived.json?.closing?.allocationTieOut?.allocated) - receivedElsewhere,
    ) < 0.005,
);
// After the simulated replace the simulation holds every line: it still answers a viewer the
// lines a viewer may read, with the deal's totals and tie-out and the count of lines not shown.
const replacedForViewer = (await api('viewer.one', 'GET', closingOpenPath)).json;
const replacedClientLines = recordedLines.filter((line) => line.clientId !== undefined).length;
const sameFigures = (mine, theirs) =>
  JSON.stringify({ ...mine, hiddenLines: 0 }) === JSON.stringify({ ...theirs, hiddenLines: 0 });
check(
  'closing: after a simulated replace a viewer is shown no client line, the count not shown and the same tie-out',
  replacedClientLines > 0 &&
    replacedForViewer?.allocations?.every((a) => a.client === null) === true &&
    replacedForViewer?.allocationTotals?.hiddenLines === replacedClientLines &&
    replacedForViewer?.closing?.allocationTieOut?.hiddenLines === replacedClientLines &&
    withoutReceived.json?.allocationTotals?.hiddenLines === 0 &&
    sameFigures(replacedForViewer?.allocationTotals, withoutReceived.json?.allocationTotals) &&
    sameFigures(
      replacedForViewer?.closing?.allocationTieOut,
      withoutReceived.json?.closing?.allocationTieOut,
    ),
  JSON.stringify(replacedForViewer?.allocationTotals ?? null),
);
const missingReceived = await api('ops.one', 'POST', `${closingPath}/commands`, {
  command: 'confirm',
});
expectStatus(
  'closing: the confirmation says how many received amounts are missing (422, M22)',
  missingReceived,
  422,
  missingReceived.json?.detail === 'closing: received amounts are missing on 1 line (M22)',
);
expectStatus(
  'closing: the recorded lines, received in full, tie out again (200)',
  await putLines(recordedLines),
  200,
  (await gatesOfClosingOpen())?.allocationTiedOut === true,
);

// The gate reads clear only once operations confirmed (M8).
const beforeConfirmation = await gatesOfClosingOpen();
check(
  'closing: with the checklist in and the lines tying, the gate still waits for the confirmation',
  beforeConfirmation?.checklistComplete === true &&
    beforeConfirmation?.allocationTiedOut === true &&
    beforeConfirmation?.confirmed === false &&
    beforeConfirmation?.ok === false,
);
const unconfirmedAdvance = await advanceClosingOpen();
expectStatus(
  'pipeline: Closing to Closed is refused while the closing is not confirmed (422, M8)',
  unconfirmedAdvance,
  422,
  unconfirmedAdvance.json?.detail === 'the closing is not confirmed by operations (M8)',
);
const confirmedClosing = await api('ops.one', 'POST', `${closingPath}/commands`, {
  command: 'confirm',
});
const afterConfirmation = await gatesOfClosingOpen();
expectStatus(
  'closing: ops.one confirms (200); the deal gates read confirmed and ok',
  confirmedClosing,
  200,
  confirmedClosing.json?.state === 'OpsConfirmed' &&
    afterConfirmation?.confirmed === true &&
    afterConfirmation?.ok === true,
);

// What operations confirmed stays as confirmed until they reopen it with a reason.
const CONFIRMED_REFUSAL =
  'the closing is confirmed; change the close date or ask operations to reopen it';
const frozenLines = await putLines(recordedLines);
expectStatus(
  'closing: the allocation lines of a confirmed closing are refused (422)',
  frozenLines,
  422,
  frozenLines.json?.detail === CONFIRMED_REFUSAL,
);
const frozenItem = await api('ops.one', 'POST', `${closingPath}/items/wire_confirmation/commands`, {
  command: 'reopen',
});
expectStatus(
  'closing: the checklist items of a confirmed closing are refused (422)',
  frozenItem,
  422,
  frozenItem.json?.detail === CONFIRMED_REFUSAL,
);
const REOPEN_REASON = 'Probe: a line moves to the second vehicle';
expectStatus(
  'closing: the reopen is for operations (403 for the deal team)',
  await api('deal.one', 'POST', `${closingPath}/commands`, {
    command: 'reopen',
    reason: REOPEN_REASON,
  }),
  403,
);
const reopenedClosing = await api('ops.one', 'POST', `${closingPath}/commands`, {
  command: 'reopen',
  reason: REOPEN_REASON,
});
expectStatus(
  'closing: ops.one reopens with a reason (200): Open, the confirmation cleared, the gate waiting again',
  reopenedClosing,
  200,
  reopenedClosing.json?.state === 'Open' &&
    reopenedClosing.json?.opsConfirmedBy === null &&
    (await gatesOfClosingOpen())?.confirmed === false,
);
expectStatus(
  'closing: an Open closing is not reopened (409)',
  await api('ops.one', 'POST', `${closingPath}/commands`, {
    command: 'reopen',
    reason: REOPEN_REASON,
  }),
  409,
);
expectStatus(
  'closing: ops.one confirms again (200)',
  await api('ops.one', 'POST', `${closingPath}/commands`, { command: 'confirm' }),
  200,
);
const closedDeal = await advanceClosingOpen();
expectStatus(
  'pipeline: ops.one closes the deal; the position appears on the portfolio grid with its close date',
  closedDeal,
  200,
  closedDeal.json?.stage === 'Closed' &&
    (await api('viewer.one', 'GET', '/api/v1/investments?limit=100')).json?.items?.[0]?.id ===
      closedDeal.json?.investmentId &&
    (await api('viewer.one', 'GET', `/api/v1/investments/${closedDeal.json?.investmentId}`)).json
      ?.closeDate === closingOpen.closeDate,
);

// Once the position exists, the close date is its entry date: the closing no longer moves.
const POSITION_REFUSAL = 'the position exists; record the change through a deal change request';
for (const body of [
  { command: 'changeCloseDate', closeDate: asOf, reason: 'Probe: the signing date moved' },
  { command: 'reopen', reason: 'Probe: the signing date moved' },
]) {
  const refused = await api('ops.one', 'POST', `${closingPath}/commands`, body);
  expectStatus(
    `closing: ${body.command} is refused once the position exists (422)`,
    refused,
    422,
    refused.json?.detail === POSITION_REFUSAL,
  );
}

// ---- Intake journey in the UI: the defects sample through operations, the wall member and a viewer

check(
  'intake: the file staged for the route walk survived it (the simulation state lives in the page)',
  (await api('ops.one', 'GET', `/api/v1/intake/files/${walkFileId}`)).status === 200,
);
/** The number a tile shows, from its text ("Flagged", the figure, the hint). */
const tileValue = async (name) =>
  Number(
    (await page.getByTestId('intake-tiles').getByRole('group', { name }).innerText()).match(
      /\d+/,
    )?.[0] ?? -1,
  );
async function switchTo(externalId) {
  await page.getByTestId('role-switcher').click();
  await page.getByRole('option', { name: new RegExp(by(externalId).displayName) }).click();
  await page
    .getByTestId('current-user')
    .filter({ hasText: by(externalId).displayName })
    .waitFor();
}
await signIn('ops.one');
await page.goto(`${origin}/#/data/intake`);
await page.getByTestId('intake-sample-defects').click();
await page.waitForURL(/#\/data\/intake\/[0-9a-f-]{36}$/);
const fileUrl = page.url();
await page.getByTestId('intake-tiles').waitFor();
check(
  'intake: ops.one stages the defects sample; the file page counts flagged rows and exceptions',
  (await page.getByTestId('intake-banner').innerText()).includes('accounting-defects.csv') &&
    (await tileValue('Flagged')) > 0 &&
    (await tileValue('Exceptions')) > 0,
  `flagged ${await tileValue('Flagged')}, exceptions ${await tileValue('Exceptions')}`,
);
check(
  'intake: ops.one is told a row is linked to a position outside the wall, never shown it',
  (await page.getByTestId('intake-hidden-rows').innerText()).includes(
    'linked to positions you cannot see',
  ) && !(await page.getByTestId('intake-rows').innerText()).includes(walledName),
);
await page.getByRole('button', { name: 'Approve validated rows' }).click();
await page.getByTestId('intake-action-status').filter({ hasText: 'rows promoted' }).waitFor();
check(
  'intake: approving promotes the validated rows (simulated)',
  (await page.getByTestId('intake-action-status').innerText()).includes('simulated') &&
    (await tileValue('Promoted')) > 0,
);
await page.getByRole('button', { name: 'Reject flagged rows' }).click();
const dialog = page.getByRole('dialog');
await dialog
  .getByRole('textbox', { name: 'Reason' })
  .fill('Names sent back to the accounting team');
await dialog.getByRole('button', { name: 'Reject flagged rows' }).click();
await page.getByTestId('intake-action-status').filter({ hasText: 'rows rejected' }).waitFor();
check(
  'intake: rejecting with a reason rejects the flagged rows ops.one sees',
  (await tileValue('Rejected')) > 0,
);
// A switch lands on Home; back on the same file (a hash change, so the page and its simulation
// state stay), the wall member sees the walled position's row and no hidden-rows note.
await switchTo('deal.three');
await page.goto(fileUrl);
await page.getByTestId('intake-rows').filter({ hasText: walledName }).waitFor();
check(
  'intake: the wall member sees the walled position row and no hidden-rows note',
  (await page.getByTestId('intake-hidden-rows').count()) === 0,
);
await switchTo('viewer.one');
await page.goto(`${origin}/#/data/intake`);
await page.getByTestId('intake-unavailable').waitFor();
check(
  'intake: a viewer is told who intake is for',
  (await page.getByTestId('intake-unavailable').innerText()).includes(
    'Intake is for operations and reviewers',
  ),
);

// ---- Weekly values in the UI: the defects sample through operations, the Drafts on the board

/** The number a tile shows in a tile row, from its text (the label, the figure, the hint). */
const tileIn = async (tiles, name) =>
  Number(
    (await page.getByTestId(tiles).getByRole('group', { name }).innerText()).match(/\d+/)?.[0] ??
      -1,
  );
await signIn('ops.one');
await page.goto(`${origin}/#/data/weekly`);
await page.getByRole('button', { name: 'Stage, weekly-values-defects.csv' }).click();
await page.waitForURL(/#\/data\/weekly\/[0-9a-f-]{36}$/);
const weeklyUrl = page.url();
await page.getByTestId('weekly-tiles').waitFor();
check(
  'weekly: ops.one stages the defects sample; the file page counts flagged values and badges the move beyond the threshold',
  (await page.getByTestId('weekly-banner').innerText()).includes('weekly-values-defects.csv') &&
    (await tileIn('weekly-tiles', 'Flagged')) > 0 &&
    (await page.getByTestId('weekly-rows').innerText()).includes('Above threshold'),
  `flagged ${await tileIn('weekly-tiles', 'Flagged')}, exceptions ${await tileIn('weekly-tiles', 'Exceptions')}`,
);
check(
  'weekly: ops.one is told a value is linked to a position outside the wall, never shown it',
  (await page.getByTestId('weekly-hidden-rows').innerText()).includes(
    'linked to positions you cannot see',
  ) && !(await page.getByTestId('weekly-rows').innerText()).includes(walledName),
);
await page.getByRole('button', { name: 'Approve validated rows' }).click();
await page.getByTestId('weekly-action-status').filter({ hasText: 'Draft valuation' }).waitFor();
check(
  'weekly: approving promotes the validated values into Draft valuations (simulated)',
  /Draft valuations? created/.test(await page.getByTestId('weekly-action-status').innerText()) &&
    (await page.getByTestId('weekly-action-status').innerText()).includes('simulated') &&
    (await tileIn('weekly-tiles', 'Promoted')) > 0,
);
const weeklyFile = (
  await api('ops.one', 'GET', `/api/v1/intake/weekly/files/${weeklyUrl.split('/').pop()}`)
).json;
const promotedValue = weeklyFile?.rows?.find((r) => r.status === 'promoted');
await page.goto(`${origin}/#/valuations`);
const board = page.getByRole('table', { name: 'Valuations' });
await board.waitFor();
check(
  'weekly: the Draft valuation of a promoted value is on the valuations board, of method weekly report',
  promotedValue !== undefined &&
    (await board
      .locator('tr')
      .filter({ hasText: promotedValue.link.companyName })
      .filter({ hasText: 'Draft' })
      .filter({ hasText: /weekly/i })
      .count()) > 0,
  promotedValue === undefined ? 'no promoted value' : promotedValue.link.companyName,
);

// ---- Look-through and the exceptions queue in the UI --------------------------------------

await page.goto(`${origin}/#/data/lookthrough`);
await page.getByTestId('lookthrough-run').waitFor();
// The as-of input defaults to the record's as-of date (Data Health), the defects extract's date.
await page.getByRole('button', { name: 'Reconcile', exact: true }).click();
await page.waitForURL(/#\/data\/lookthrough\/[0-9a-f-]{36}$/);
const runUrl = page.url();
await page.getByTestId('lookthrough-tiles').waitFor();
check(
  `look-through: ops.one reconciles ${asOf}; the run counts differences against the record and the exceptions opened`,
  (await page.getByTestId('lookthrough-banner').innerText()).includes(`lookthrough-${asOf}.json`) &&
    (await tileIn('lookthrough-tiles', 'Differences')) > 0 &&
    (await tileIn('lookthrough-tiles', 'Exceptions')) > 0,
  `differences ${await tileIn('lookthrough-tiles', 'Differences')}, exceptions ${await tileIn('lookthrough-tiles', 'Exceptions')}`,
);
check(
  'look-through: ops.one is told a row is linked to a position outside the wall, never shown it',
  (await page.getByTestId('lookthrough-hidden-rows').innerText()).includes(
    'linked to positions you cannot see',
  ) && !(await page.getByTestId('lookthrough-rows').innerText()).includes(walledName),
);
await page.getByTestId('lookthrough-exceptions-link').click();
await page.waitForURL(/#\/data\/exceptions\?/);
await page.getByTestId('exceptions-table').waitFor();
check(
  'exceptions: the queue opens on the exceptions of the run',
  (await page.getByTestId('exceptions-file-note').innerText()).includes(
    `lookthrough-${asOf}.json`,
  ) && (await page.getByTestId('exceptions-table').locator('tbody tr').count()) > 1,
);
await page.getByTestId('exceptions-table').getByRole('link', { name: /^LT-/ }).first().click();
await page.waitForURL(/#\/data\/exceptions\/[0-9a-f-]{36}$/);
await page.getByTestId('exception-actions').waitFor();
await page.getByRole('button', { name: 'Acknowledge' }).click();
await page.getByTestId('exception-action-status').filter({ hasText: 'Acknowledged' }).waitFor();
check(
  'exceptions: ops.one acknowledges one and takes it (simulated)',
  (await page.getByTestId('exception-banner').innerText()).includes('Acknowledged') &&
    (await page.getByTestId('exception-action-status').innerText()).includes(
      by('ops.one').displayName,
    ),
);
await page.getByRole('button', { name: 'Resolve' }).click();
const reasonDialog = page.getByRole('dialog');
await reasonDialog.getByRole('textbox', { name: 'Reason' }).fill('Provider resent the row');
await reasonDialog.getByRole('button', { name: 'Resolve' }).click();
await page.getByTestId('exception-action-status').filter({ hasText: 'Resolved' }).waitFor();
check(
  'exceptions: resolving with a reason closes it; a final state lists no transition',
  (await page.getByTestId('exception-banner').innerText()).includes('Resolved') &&
    (await page.getByTestId('exception-terminal').count()) === 1,
);
await page.getByLabel('External ticket').fill('HD-1234');
await page.getByRole('button', { name: 'Set ticket' }).click();
await page
  .getByTestId('exception-action-status')
  .filter({ hasText: 'Ticket HD-1234 noted' })
  .waitFor();
check(
  'exceptions: a ticket is noted without a state change',
  (await page.getByTestId('exception-detail').innerText()).includes('HD-1234') &&
    (await page.getByTestId('exception-banner').innerText()).includes('Resolved'),
);
// Read as the signed-in user: api() sets the page's credential, and the UI steps below continue as ops.one.
const healthAfter = (await api('ops.one', 'GET', '/api/v1/data-health')).json;
const healthRecorded = recorded('ops.one', '/api/v1/data-health').json;
check(
  'data health: the open exception count carries the simulated intakes',
  healthAfter?.openExceptions > (healthRecorded?.openExceptions ?? 0),
  `recorded ${healthRecorded?.openExceptions}, now ${healthAfter?.openExceptions}`,
);

// ---- The operations workbook drop in the UI ------------------------------------------------

await page.goto(`${origin}/#/data/intake`);
await page.getByRole('button', { name: 'Stage, ops-drop-clean.xlsx' }).click();
await page.waitForURL(/#\/data\/intake\/[0-9a-f-]{36}$/);
const workbookUrl = page.url();
await page.getByTestId('intake-tiles').waitFor();
check(
  'ops drop: ops.one stages the clean workbook from the drop folder; the banner names the template it matched',
  (await page.getByTestId('intake-banner').innerText()).includes('ops-drop-clean.xlsx') &&
    (await page.getByTestId('intake-banner').innerText()).includes('Template: quarterly-figures') &&
    (await tileIn('intake-tiles', 'Validated')) > 0,
);
check(
  'ops drop: ops.one is told a row is linked to a position outside the wall, never shown it',
  (await page.getByTestId('intake-hidden-rows').innerText()).includes(
    'linked to positions you cannot see',
  ) && !(await page.getByTestId('intake-rows').innerText()).includes(walledName),
);
await page.getByRole('button', { name: 'Approve validated rows' }).click();
await page.getByTestId('intake-action-status').filter({ hasText: 'rows promoted' }).waitFor();
check(
  'ops drop: approving promotes the validated rows (simulated)',
  (await tileIn('intake-tiles', 'Promoted')) > 0,
);
await page.goto(`${origin}/#/data/intake`);
await page.getByRole('button', { name: 'Stage, ops-drop-unknown-template.xlsx' }).click();
await page.waitForURL(/#\/data\/intake\/[0-9a-f-]{36}$/);
await page.getByRole('list', { name: 'File findings' }).waitFor();
const findings = await page.getByRole('list', { name: 'File findings' }).innerText();
check(
  'ops drop: a workbook no template describes is refused with a finding naming the templates, and nothing is staged',
  findings.includes('LAYOUT-05') &&
    findings.includes('No template matches this workbook') &&
    findings.includes('quarterly-figures') &&
    (await page.getByTestId('intake-banner').innerText()).includes('Template: none matched') &&
    (await tileIn('intake-tiles', 'Rows')) === 0,
);

// ---- The wall member sees what was hidden; a viewer is told who each page is for -----------

await switchTo('deal.three');
await page.goto(weeklyUrl);
await page.getByTestId('weekly-rows').filter({ hasText: walledName }).waitFor();
check(
  'weekly: the wall member sees the walled position value and no hidden-rows note',
  (await page.getByTestId('weekly-hidden-rows').count()) === 0,
);
await page.goto(runUrl);
await page.getByTestId('lookthrough-rows').filter({ hasText: walledName }).waitFor();
check(
  'look-through: the wall member sees the walled position row and no hidden-rows note',
  (await page.getByTestId('lookthrough-hidden-rows').count()) === 0,
);
await page.goto(workbookUrl);
await page.getByTestId('intake-rows').filter({ hasText: walledName }).waitFor();
check(
  'ops drop: the wall member sees the walled position row and no hidden-rows note',
  (await page.getByTestId('intake-hidden-rows').count()) === 0,
);
await switchTo('viewer.one');
for (const [route, testId, text] of [
  ['/data/weekly', 'weekly-unavailable', 'Weekly values are for operations and reviewers'],
  ['/data/lookthrough', 'lookthrough-unavailable', 'Look-through is for operations and reviewers'],
  ['/data/exceptions', 'exceptions-unavailable', 'Exceptions are for operations and reviewers'],
]) {
  await page.goto(`${origin}/#${route}`);
  await page.getByTestId(testId).waitFor();
  check(
    `${route}: a viewer is told who the page is for`,
    (await page.getByTestId(testId).innerText()).includes(text),
  );
}
check(
  'data health: a viewer sees the same open exception count as operations',
  (await api('viewer.one', 'GET', '/api/v1/data-health')).json?.openExceptions ===
    healthAfter?.openExceptions,
);

const reset = await api('viewer.one', 'POST', '/api/v1/preview/reset');
expectStatus(
  'reset: answers 200 (simulated)',
  reset,
  200,
  reset.simulated && reset.json?.reset === true,
);
check(
  'reset: the simulated valuations are gone',
  staleDetail === undefined || (await versionsAt('viewer.one')).length === 0,
);
check(
  'reset: the intake list is empty again, every source',
  (await api('ops.one', 'GET', '/api/v1/intake/files?limit=200')).json?.items?.length === 0,
);
// What a quarter waits for is worked out, so the list is never empty: it is the opening one again,
// without the quarter that was opened by hand and with nothing received that is gone.
const waitedFor = (answer) =>
  answer.json?.items?.map(({ id, periodEnd, status }) => ({ id, periodEnd, status }));
const EXPECTED = '/api/v1/expected-documents?limit=200';
check(
  'reset: the documents, the quarter opened by hand, the runs and the promoted quarters are gone',
  (await api('ops.one', 'GET', '/api/v1/documents?limit=200')).json?.items?.length === 0 &&
    waitedFor(recorded('ops.one', EXPECTED)).length > 0 &&
    isDeepStrictEqual(
      waitedFor(await api('ops.one', 'GET', EXPECTED)),
      waitedFor(recorded('ops.one', EXPECTED)),
    ) &&
    (await api('ops.one', 'GET', '/api/v1/extraction/runs?limit=200')).json?.items?.length === 0 &&
    (await api('deal.one', 'GET', '/api/v1/monitoring/board')).json?.counts?.inReview === 0 &&
    (
      await api('deal.one', 'GET', `/api/v1/investments/${reviewed.investmentId}/performance`)
    ).json?.quarters?.find((q) => q.periodEnd === quarterEnd)?.source === null,
);
check(
  'reset: the weekly files, the reconcile runs and the exceptions are gone',
  (await api('ops.one', 'GET', '/api/v1/intake/files?limit=200&source=weekly')).json?.items
    ?.length === 0 &&
    (await api('ops.one', 'GET', '/api/v1/intake/files?limit=200&source=lookthrough')).json?.items
      ?.length === 0 &&
    (await api('ops.one', 'GET', '/api/v1/data-exceptions?limit=200')).json?.items?.length === 0 &&
    (await api('viewer.one', 'GET', '/api/v1/data-health')).json?.openExceptions ===
      healthRecorded?.openExceptions,
);
check(
  'reset: the created deal, the change request and the new wire version are gone',
  (await api('viewer.one', 'GET', '/api/v1/opportunities?limit=200')).json?.items?.every(
    (o) => o.id !== dealId,
  ) === true &&
    (await api('ops.one', 'GET', `/api/v1/change-requests/${changeRequestId}`)).status === 404 &&
    (await api('ops.one', 'GET', '/api/v1/wire-instructions?limit=200&state=Proposed')).json?.items
      ?.length === 1,
);
// ---- Value creation and entry metrics (M13, M20), from the recordings alone ------------------

const VALUE_CREATION = '/api/v1/analytics/value-creation';
/** Dollars as $M with one decimal, as the pages write them; a change carries its sign. */
const moneyM = (value) => {
  const millions = D(value).div(1_000_000);
  return `${millions.isNegative() ? '-' : ''}$${millions.abs().toFixed(1)}M`;
};
const signedM = (value) =>
  moneyM(value).startsWith('-') || D(value).isZero() ? moneyM(value) : `+${moneyM(value)}`;
const vcViewer = recorded('viewer.one', VALUE_CREATION).json;
const vcMember = recorded('deal.three', VALUE_CREATION).json;
check(
  'value creation: recorded for every user, with every position (200, 404 past the wall)',
  d.users.every(
    (u) =>
      recorded(u.externalId, VALUE_CREATION).status === 200 &&
      d.investments.every((i) =>
        [200, 404].includes(
          recorded(u.externalId, `/api/v1/investments/${i.id}/value-creation`).status,
        ),
      ),
  ) && recorded('viewer.one', `/api/v1/investments/${walledId}/value-creation`).status === 404,
);
check(
  'value creation: the wall member sees one position more than a viewer, as recorded (SEC-5.3)',
  vcMember.positions.length === vcViewer.positions.length + 1 &&
    vcMember.positions.some((p) => p.id === walledId) &&
    !JSON.stringify(vcViewer).includes(walledId),
  `viewer ${vcViewer.positions.length}, member ${vcMember.positions.length}`,
);
/**
 * The four parts of a recorded roll-up (the three drivers and mark and timing) are its gain
 * exactly, no driver outweighs the gain, and invested plus the gain is the value now.
 */
const partsOf = (g) => [g.ebitdaGrowth, g.multipleExpansion, g.debtPaydown, g.other];
const rollUpTies = (portfolio) =>
  portfolio.gainByDriver !== null &&
  partsOf(portfolio.gainByDriver)
    .reduce((acc, part) => acc.plus(part), D('0'))
    .eq(portfolio.gain) &&
  partsOf(portfolio.gainByDriver)
    .slice(0, 3)
    .every((part) => D(part).abs().lt(D(portfolio.gain).abs())) &&
  D(portfolio.invested).plus(portfolio.gain).eq(portfolio.totalValue) &&
  portfolio.positions + portfolio.notCalculable.reduce((n, r) => n + r.count, 0) > 0;
check(
  'value creation: the bridge with mark and timing sums to the headline exactly for a viewer and for the wall member (recorded)',
  rollUpTies(vcViewer.portfolio) && rollUpTies(vcMember.portfolio),
  `viewer gain ${vcViewer.portfolio.gain}, member gain ${vcMember.portfolio.gain}`,
);
/** A split row: each driver part is our entry stake times the company's driver, and the four parts are the gain. */
const rowTies = (p) =>
  p.gainByDriver === null ||
  (partsOf(p.gainByDriver)
    .reduce((acc, part) => acc.plus(part), D('0'))
    .eq(p.gain) &&
    ['ebitdaGrowth', 'multipleExpansion', 'debtPaydown'].every((key) =>
      D(p.invested)
        .times(p.bridge[key])
        .div(p.bridge.equityAtEntry)
        .minus(p.gainByDriver[key])
        .abs()
        .lte('1e-9'),
    ) &&
    D(p.invested).div(p.bridge.equityAtEntry).minus(p.stake).abs().lte('1e-9'));
check(
  'value creation: every split row is our entry stake times the company drivers plus the remainder (recorded)',
  vcMember.positions.every(rowTies) && vcMember.positions.some((p) => p.gainByDriver !== null),
);
const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const rolledFor = (view, rows = view.positions) => valueCreationRollup(rows, view.cohorts);
check(
  'value creation: the roll-up of the recorded rows is the recorded portfolio and cohorts, field for field (the one rule a page filters by)',
  [vcViewer, vcMember].every(
    (view) =>
      sameJson(rolledFor(view).portfolio, view.portfolio) &&
      sameJson(rolledFor(view).cohorts, view.cohorts),
  ),
);
check(
  'value creation: a realized position stops at its exit, and a forward-dated entry snapshot has its own reason (recorded)',
  vcMember.positions
    .filter((p) => p.status === 'realized')
    .every((p) => p.current === null || p.current.periodEnd <= p.exitDate) &&
    vcMember.positions.some((p) => p.status === 'realized' && p.current !== null) &&
    vcMember.positions.find((p) => p.id === d.scenarios.forward_entry_snapshot[0])
      ?.notCalculable === 'entry_snapshot_forward_dated' &&
    !JSON.stringify(vcMember).includes('no_equity_change'),
);
await signIn('viewer.one');
await page.goto(`${origin}/#/analytics/value-creation`);
await page.getByTestId('value-creation-tiles').waitFor();
const vcPortfolio = vcViewer.portfolio;
// What a chart's marks say. A chart is drawn once its width is known, a moment after the figures and
// the table beside it, so its first mark is waited for.
const marksOf = async (name) => {
  const marks = page.getByRole('group', { name }).getByRole('img');
  await marks.first().waitFor();
  return marks.evaluateAll((all) => all.map((m) => m.getAttribute('aria-label')));
};
const bridgeMarks = await marksOf('Our gain by driver');
check(
  'value creation tab: the headline is the recorded gain and the bridge shows the recorded steps',
  (
    await page
      .getByTestId('value-creation-tiles')
      .getByRole('group', { name: 'Our gain' })
      .innerText()
  ).includes(moneyM(vcPortfolio.gain)) &&
    JSON.stringify(bridgeMarks) ===
      JSON.stringify([
        `Invested: ${moneyM(vcPortfolio.invested)}`,
        `EBITDA growth: ${signedM(vcPortfolio.gainByDriver.ebitdaGrowth)}`,
        `Multiple expansion: ${signedM(vcPortfolio.gainByDriver.multipleExpansion)}`,
        `Debt paydown: ${signedM(vcPortfolio.gainByDriver.debtPaydown)}`,
        `Mark and timing: ${signedM(vcPortfolio.gainByDriver.other)}`,
        `Value now: ${moneyM(vcPortfolio.totalValue)}`,
      ]) &&
    (
      await page
        .getByTestId('value-creation-tiles')
        .getByRole('group', { name: 'Mark and timing' })
        .innerText()
    ).includes(signedM(vcPortfolio.gainByDriver.other)),
  bridgeMarks.join(' | '),
);
const pickOption = async (combobox, option) => {
  await page.getByRole('combobox', { name: combobox, exact: true }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
};
const growthMarks = () => marksOf('Valuation growth against EBITDA growth');
const onMark = await growthMarks();
await pickOption('Valuation measure', 'Enterprise value');
const onEv = await growthMarks();
const evPlotted = vcViewer.positions.filter(
  (p) => p.growth.evGrowth !== null && p.growth.ebitdaGrowth !== null,
);
const evAhead = evPlotted.filter((p) => D(p.growth.evGrowth).gt(p.growth.ebitdaGrowth)).length;
check(
  'value creation tab: the valuation chart compares our mark by default and the enterprise value on demand, where the companies fall on both sides of the line',
  onMark.length > 0 &&
    onMark.every((label) => label.includes('Growth in our mark')) &&
    onEv.length === evPlotted.length &&
    onEv.every((label) => label.includes('Enterprise value growth')) &&
    evAhead > 0 &&
    evAhead < evPlotted.length &&
    (await page.getByTestId('value-creation-growth-card').innerText()).includes(
      `${evAhead} of ${evPlotted.length} marks sit above the line`,
    ),
  `${evAhead} of ${evPlotted.length} above the line on enterprise value`,
);
await pickOption('Valuation measure', 'Our mark');
const vcRows = page.getByRole('table', { name: 'Value creation by position' }).locator('tbody tr');
check(
  'value creation tab: one row per recorded position, the valuation chart with its reference line, and no walled name for a viewer',
  (await vcRows.count()) === vcViewer.positions.length &&
    (await page.getByTestId('value-creation-scatter-equal-line').count()) === 1 &&
    !(await page.getByTestId('value-creation-positions').innerText()).includes(walledName),
  `${await vcRows.count()} rows`,
);
const vcFile = await takenAway('Value creation by position');
check(
  'value creation tab: Download holds the recorded rows, one per position, as of the day of the page, and no walled name',
  vcFile.problem === '' &&
    /^value-creation-by-position-\d{4}-\d{2}-\d{2}\.xlsx$/.test(vcFile.name) &&
    vcFile.rows.length === vcViewer.positions.length &&
    vcViewer.positions.every((p) => vcFile.rows.some((row) => row.includes(p.companyName))) &&
    dayIn(vcFile.says.get('As of')) === fixtures.asOf &&
    vcFile.says.get('Filters') === 'None: every row of the list' &&
    !vcFile.text.includes(walledName),
  `${vcFile.name}: ${vcFile.rows.length} rows ${vcFile.problem}`,
);
// The filters: one vehicle, in the page over the one recorded answer, with no new recording.
const vcCounts = new Map();
for (const p of vcViewer.positions) vcCounts.set(p.vehicleId, (vcCounts.get(p.vehicleId) ?? 0) + 1);
const vcVehicleId = [...vcCounts.entries()].sort((a, b) => b[1] - a[1])[0][0];
const vcVehicleRows = vcViewer.positions.filter((p) => p.vehicleId === vcVehicleId);
const vcVehicleRoll = rolledFor(vcViewer, vcVehicleRows);
// The gain of the vehicle summed here row by row, apart from the roll-up the page uses.
const vcVehicleGain = vcVehicleRows
  .filter((p) => p.gainByDriver !== null)
  .reduce((acc, p) => acc.plus(p.gain), D('0'));
const missesBeforeFilter = (await misses()).length;
await pickOption('Vehicle', vcVehicleRows[0].vehicleName);
await page
  .getByTestId('value-creation-filter-count')
  .filter({ hasText: `${vcVehicleRows.length} of ${vcViewer.positions.length} positions` })
  .waitFor();
const filteredMarks = await marksOf('Our gain by driver');
check(
  'value creation tab: a filter to one vehicle recomputes the headline and the bridge exactly, keeps the filter in the address and records nothing new',
  vcVehicleRows.length > 1 &&
    vcVehicleRows.length < vcViewer.positions.length &&
    D(vcVehicleRoll.portfolio.gain).eq(vcVehicleGain) &&
    (
      await page
        .getByTestId('value-creation-tiles')
        .getByRole('group', { name: 'Our gain' })
        .innerText()
    ).includes(moneyM(vcVehicleRoll.portfolio.gain)) &&
    JSON.stringify(filteredMarks) ===
      JSON.stringify([
        `Invested: ${moneyM(vcVehicleRoll.portfolio.invested)}`,
        `EBITDA growth: ${signedM(vcVehicleRoll.portfolio.gainByDriver.ebitdaGrowth)}`,
        `Multiple expansion: ${signedM(vcVehicleRoll.portfolio.gainByDriver.multipleExpansion)}`,
        `Debt paydown: ${signedM(vcVehicleRoll.portfolio.gainByDriver.debtPaydown)}`,
        `Mark and timing: ${signedM(vcVehicleRoll.portfolio.gainByDriver.other)}`,
        `Value now: ${moneyM(vcVehicleRoll.portfolio.totalValue)}`,
      ]) &&
    (await vcRows.count()) === vcVehicleRows.length &&
    page.url().includes(`vehicleId=${vcVehicleId}`) &&
    (await misses()).length === missesBeforeFilter,
  filteredMarks.join(' | '),
);
const vcFiltered = await takenAway('Value creation by position');
const vcRowsWhole = new Set(vcFile.rows.map((row) => JSON.stringify(row)));
check(
  'value creation tab: the file follows the filter and says so (the rows the view shows, each as it stood in the whole)',
  vcFiltered.rows.length === vcVehicleRows.length &&
    sameJson(vcFiltered.headings, vcFile.headings) &&
    vcFiltered.rows.every((row) => vcRowsWhole.has(JSON.stringify(row))) &&
    vcFiltered.says.get('Filter: Vehicle') === vcVehicleRows[0].vehicleName &&
    (await misses()).length === missesBeforeFilter,
  `${vcFiltered.rows.length} rows ${vcFiltered.problem}`,
);
// The filter carries to the Entry metrics tab, where each cohort is pooled over the vehicle's rows.
await page.getByRole('navigation', { name: 'Analytics' }).getByText('Entry metrics').click();
await page.getByRole('table', { name: 'Performance by entry purchase multiple' }).waitFor();
const filteredBars = await marksOf('Gross MOIC by entry purchase multiple');
check(
  'entry metrics tab: under the filter each band is pooled again over the rows that pass (MOIC bars as rolled up), and the filter came with the tab',
  page.url().includes(`vehicleId=${vcVehicleId}`) &&
    JSON.stringify(filteredBars) ===
      JSON.stringify(
        vcVehicleRoll.cohorts.byEntryMultiple
          .filter((c) => c.key !== 'not_calculable' && c.grossMoic !== null)
          .map((c) => `${c.label}: ${D(c.grossMoic).toFixed(2)}x`),
      ) &&
    !sameJson(vcVehicleRoll.cohorts.byEntryMultiple, vcViewer.cohorts.byEntryMultiple),
  filteredBars.join(' | '),
);
// A filter that leaves no position: the empty state, never zeros.
await page.goto(`${origin}/#/analytics/value-creation?entryYear=1999`);
await page.getByText('No position matches these filters').waitFor();
check(
  'value creation tab: a filter that leaves no position shows the empty state, not zeros',
  (await page.getByTestId('value-creation-tiles').count()) === 0 &&
    (await page.getByText('$0.0M').count()) === 0 &&
    (await page.getByTestId('value-creation-filter-count').innerText()).includes(
      `0 of ${vcViewer.positions.length} positions`,
    ),
);
await page.goto(`${origin}/#/analytics/entry-metrics`);
await page.getByRole('table', { name: 'Performance by entry net leverage' }).waitFor();
const bandsOk = async (metric, cohorts) => {
  const banded = cohorts.filter((c) => c.key !== 'not_calculable');
  const bars = await marksOf(`Gross MOIC by ${metric}`);
  const rows = await page
    .getByRole('table', { name: `Performance by ${metric}` })
    .locator('tbody tr')
    .count();
  return (
    banded.filter((c) => c.count > 0).length >= 3 &&
    JSON.stringify(bars) ===
      JSON.stringify(
        banded
          .filter((c) => c.grossMoic !== null)
          .map((c) => `${c.label}: ${D(c.grossMoic).toFixed(2)}x`),
      ) &&
    rows === cohorts.filter((c) => c.key !== 'not_calculable' || c.count > 0).length &&
    cohorts.reduce((n, c) => n + c.count, 0) === vcViewer.positions.length
  );
};
check(
  'entry metrics tab: MOIC bars and a row per band for entry multiple and entry leverage, at least three bands populated, every position counted',
  (await bandsOk('entry purchase multiple', vcViewer.cohorts.byEntryMultiple)) &&
    (await bandsOk('entry net leverage', vcViewer.cohorts.byEntryLeverage)) &&
    (await page
      .getByRole('group', { name: 'Entry purchase multiple against gross MOIC' })
      .count()) === 1,
);
const vcDeal = vcViewer.positions.find((p) => p.bridge !== null && p.isActive);
await page.goto(`${origin}/#/portfolio/${vcDeal.id}/performance`);
await page.getByTestId('deal-value-creation').waitFor();
const dealMarks = await marksOf('Value creation bridge');
check(
  'deal workspace: the value creation card shows the company bridge, the indexed lines and entry against current',
  JSON.stringify(dealMarks) ===
    JSON.stringify([
      `Equity value at entry: ${moneyM(vcDeal.bridge.equityAtEntry)}`,
      `EBITDA growth: ${signedM(vcDeal.bridge.ebitdaGrowth)}`,
      `Multiple expansion: ${signedM(vcDeal.bridge.multipleExpansion)}`,
      `Debt paydown: ${signedM(vcDeal.bridge.debtPaydown)}`,
      `Equity value now: ${moneyM(vcDeal.bridge.equityCurrent)}`,
    ]) &&
    D(vcDeal.bridge.ebitdaGrowth)
      .plus(vcDeal.bridge.multipleExpansion)
      .plus(vcDeal.bridge.debtPaydown)
      .minus(vcDeal.bridge.total)
      .abs()
      .lte('3e-10') &&
    (await page.getByRole('group', { name: 'Indexed since entry' }).count()) === 1 &&
    (await page.getByRole('table', { name: 'Entry against current' }).count()) === 1,
  dealMarks.join(' | '),
);
const vcCredit = d.investments.find((i) => i.dealType === 'deal_type.private_credit');
await page.goto(`${origin}/#/portfolio/${vcCredit.id}/performance`);
await page.getByTestId('deal-credit-terms').waitFor();
await settle();
check(
  'deal workspace: a credit position has no value creation row as recorded, and shows no card',
  recorded('viewer.one', `/api/v1/investments/${vcCredit.id}/value-creation`).json?.position ===
    null && (await page.getByTestId('deal-value-creation').count()) === 0,
);
// ---- The position against the sponsor's base case (decision 0022), as recorded ---------------

const underwritingPath = (id) => `/api/v1/investments/${id}/underwriting`;
const WAITING_CASES = '/api/v1/underwriting-cases/waiting';
const scenarioId = (name) => d.scenarios[name][0];
const STATUS_WORDS = { ahead: 'Ahead of plan', on_plan: 'On plan', behind: 'Behind plan' };
const loanRead = recorded('viewer.one', underwritingPath(vcCredit.id)).json;
check(
  'base case: recorded for every user and every position (200, 404 past the wall), a loan with the credit form and its case',
  d.users.every((u) =>
    d.investments.every((i) =>
      [200, 404].includes(recorded(u.externalId, underwritingPath(i.id)).status),
    ),
  ) &&
    recorded('viewer.one', underwritingPath(walledId)).status === 404 &&
    recorded('deal.three', underwritingPath(walledId)).json?.comparedVersion === 1 &&
    loanRead?.form === 'credit' &&
    loanRead.versions.length === 1 &&
    loanRead.versions[0].form === 'credit' &&
    loanRead.versions[0].points.length === 0 &&
    loanRead.comparedVersion === 1,
);
const statusOnPage = async (name) => {
  const id = scenarioId(name);
  await page.goto(`${origin}/#/portfolio/${id}/performance`);
  const tile = page
    .getByTestId('deal-underwriting-tiles')
    .getByRole('group', { name: 'EBITDA against plan' });
  await tile.waitFor();
  const headline = recorded('viewer.one', underwritingPath(id)).json?.comparison?.headline;
  return { headline, text: await tile.innerText() };
};
const seen = {};
for (const name of ['underwriting_ahead', 'underwriting_on_plan', 'underwriting_behind'])
  seen[name] = await statusOnPage(name);
check(
  'deal workspace: the base case card badges EBITDA ahead of, on and behind plan as the API judged each seeded position',
  seen.underwriting_ahead.headline === 'ahead' &&
    seen.underwriting_on_plan.headline === 'on_plan' &&
    seen.underwriting_behind.headline === 'behind' &&
    Object.values(seen).every((s) => s.text.includes(STATUS_WORDS[s.headline])),
  Object.values(seen)
    .map((s) => s.text.replaceAll('\n', ' '))
    .join(' | '),
);
check(
  'deal workspace: the base case card charts actual against plan and sets the drivers against the planned bridge',
  (await page.getByRole('group', { name: 'EBITDA, actual and plan' }).count()) === 1 &&
    (await page.getByRole('table', { name: 'Value creation against plan' }).count()) === 1 &&
    (await page.getByTestId('deal-underwriting-case').innerText()).includes('Entry case'),
);
const noCase = d.investments.find(
  (i) =>
    recorded('viewer.one', underwritingPath(i.id)).json?.form === 'equity' &&
    recorded('viewer.one', underwritingPath(i.id)).json.versions.length === 0,
);
await page.goto(`${origin}/#/portfolio/${noCase.id}/performance`);
await page.getByTestId('deal-underwriting-empty').waitFor();
const noCaseText = await page.getByTestId('deal-underwriting').innerText();
await page.goto(`${origin}/#/portfolio/${scenarioId('underwriting_draft')}/performance`);
await page.getByTestId('deal-underwriting-draft').waitFor();
const draftText = await page.getByTestId('deal-underwriting').innerText();
await page.goto(`${origin}/#/portfolio/${scenarioId('underwriting_withdrawn')}/performance`);
await page.getByTestId('deal-underwriting-versions').waitFor();
const withdrawnText = await page.getByTestId('deal-underwriting').innerText();
check(
  'deal workspace: no base case, a draft alone and a withdrawn case each say what they are, and none is compared',
  noCaseText.includes('No base case recorded.') &&
    draftText.includes('A draft base case waits for a second person to confirm it.') &&
    withdrawnText.includes('No base case stands') &&
    (await page.getByTestId('deal-underwriting-tiles').count()) === 0,
);
// A loan is judged on its IRR alone: its card shows the IRR as the API judged it and the yield
// to maturity of its own credit terms, with no company figure, no chart and no drivers.
await page.goto(`${origin}/#/portfolio/${vcCredit.id}/performance`);
await page.getByTestId('deal-credit-terms').waitFor();
await page.getByTestId('deal-underwriting-tiles').waitFor();
await settle();
const loanTiles = page.getByTestId('deal-underwriting-tiles');
const loanIrrText = await loanTiles
  .getByRole('group', { name: 'Gross IRR against plan' })
  .innerText();
const loanYieldText = await loanTiles.getByRole('group', { name: 'Yield to maturity' }).innerText();
const loanTerms = recorded('viewer.one', `/api/v1/investments/${vcCredit.id}/performance`).json
  ?.credit?.terms;
const loanYield = loanRead?.comparison?.yieldToMaturity ?? null;
check(
  'deal workspace: a loan is compared on its IRR alone, with the yield to maturity of its credit terms and no company plan',
  loanRead?.comparison?.metrics.length === 0 &&
    loanRead.comparison.valueCreation === null &&
    loanRead.comparison.returns.irrStatus !== null &&
    loanIrrText.includes(STATUS_WORDS[loanRead.comparison.returns.irrStatus]) &&
    loanYield !== null &&
    loanYield === loanTerms?.yieldToMaturity &&
    loanYieldText.includes(`${D(loanYield).times(100).toFixed(2)}%`) &&
    (await loanTiles.getByRole('group').count()) === 5 &&
    (await loanTiles.getByRole('group', { name: 'EBITDA against plan' }).count()) === 0 &&
    (await page.getByTestId('deal-underwriting-chart').count()) === 0 &&
    (await page.getByTestId('deal-underwriting-drivers').count()) === 0 &&
    (await page.getByTestId('deal-underwriting-yield-note').innerText()).includes(
      'Yield to maturity is priced on the fair value of the latest approved credit quarter, which our own mark does not change. It rises when that fair value falls, so it is not judged.',
    ) &&
    (await page.getByTestId('deal-underwriting-case').innerText()).includes('Expected repayment'),
  `${loanIrrText.replaceAll('\n', ' ')} | ${loanYieldText.replaceAll('\n', ' ')}`,
);
// Its card follows the terms of the facility and comes before its quarters: the three cards in
// the order the page holds them.
const loanCardOrder = await page
  .locator(
    '[data-testid="deal-credit-terms"], [data-testid="deal-underwriting"], [data-testid="deal-credit-quarters"]',
  )
  .evaluateAll((cards) => cards.map((card) => card.getAttribute('data-testid')));
check(
  'deal workspace: the loan card sits after the credit terms and before the credit quarters',
  loanCardOrder.join() === 'deal-credit-terms,deal-underwriting,deal-credit-quarters',
  loanCardOrder.join(', '),
);

// ---- The base case read worked out in the browser, and the simulated writes -----------------

// The shim works the comparison out again on every read (src/preview/routes/underwriting.ts),
// from the credential's recorded performance, one-pager and value creation answers. Before any
// simulated write it must give back what the API recorded, for every user and every position, and
// so must the list of those that wait for a second person.
const underwritingDiffs = [];
let underwritingCompared = 0;
for (const u of d.users) {
  const waited = recorded(u.externalId, WAITING_CASES);
  const waits = await api(u.externalId, 'GET', WAITING_CASES);
  if (waits.status !== 200 || !isDeepStrictEqual(waits.json, waited.json))
    underwritingDiffs.push(`${u.externalId} waiting: ${waits.status}`);
  for (const i of d.investments) {
    const was = recorded(u.externalId, underwritingPath(i.id));
    const now = await api(u.externalId, 'GET', underwritingPath(i.id));
    if ((was.json?.comparison ?? null) !== null) underwritingCompared += 1;
    if (now.status !== was.status || (was.status === 200 && !isDeepStrictEqual(now.json, was.json)))
      underwritingDiffs.push(`${u.externalId} ${i.investmentNumber}: ${now.status}`);
  }
}
check(
  'base case: the comparison worked out in the browser, and the list of those that wait, equal the API recording, for every user and every position',
  underwritingDiffs.length === 0 && underwritingCompared > 0,
  underwritingDiffs.length === 0
    ? `${underwritingCompared} comparisons`
    : underwritingDiffs.slice(0, 5).join(' | '),
);

// A version the reader picks was never recorded: the re-underwritten position answers both.
const reunderwrittenId = scenarioId('underwriting_reunderwritten');
const twoCases = recorded('viewer.one', underwritingPath(reunderwrittenId)).json;
const laterCase = twoCases.versions.find((v) => v.kind === 'reunderwrite');
const pickedRead = await api(
  'viewer.one',
  'GET',
  `${underwritingPath(reunderwrittenId)}?version=${laterCase.version}`,
);
await page.goto(`${origin}/#/portfolio/${reunderwrittenId}/performance`);
await page.getByTestId('deal-underwriting-tiles').waitFor();
const missesBeforePick = (await misses()).length;
const laterLabel = /Re-underwritten [A-Z][a-z]{2} \d{1,2}, \d{4}/.exec(
  await page.getByTestId('deal-underwriting-versions').innerText(),
)?.[0];
await pickOption('Compared with', laterLabel);
await page.getByRole('table', { name: `${laterLabel}, terms` }).waitFor();
check(
  'base case: the reader picks the re-underwritten case, the comparison is worked out for it and nothing is missed',
  pickedRead.status === 200 &&
    pickedRead.json?.comparedVersion === laterCase.version &&
    twoCases.comparedVersion !== laterCase.version &&
    pickedRead.json.comparison.returns.irrGap !== twoCases.comparison.returns.irrGap &&
    (await misses()).length === missesBeforePick,
  `${twoCases.comparedVersion} then ${pickedRead.json?.comparedVersion}`,
);
expectStatus(
  'base case: a version that never stood as the plan is not found',
  await api('viewer.one', 'GET', `${underwritingPath(reunderwrittenId)}?version=99`),
  404,
);

// The two-person rule, on a position with no base case whose page was not opened yet (the page
// holds a read for a minute): deal.one records a Draft and cannot confirm it, deal.two does, and
// only then is the position compared.
const journeyPosition = d.investments.find(
  (i) =>
    i.id !== noCase.id &&
    recorded('deal.one', underwritingPath(i.id)).json?.form === 'equity' &&
    recorded('deal.one', underwritingPath(i.id)).json.versions.length === 0,
);
const journeyPerf = recorded(
  'deal.one',
  `/api/v1/investments/${journeyPosition.id}/performance`,
).json;
const snapshot = journeyPerf.entry;
const plannedExit = `${Number(snapshot.periodEnd.slice(0, 4)) + 7}-12-31`;
const grown = (value, by) => (value === null ? null : D(value).times(by).toFixed(2));
const caseBody = {
  caseDate: snapshot.periodEnd,
  plannedExitDate: plannedExit,
  exitMultiple: '11',
  grossMoic: '2.5',
  grossIrr: '0.2',
  points: [
    {
      periodEnd: snapshot.periodEnd,
      revenueLtm: snapshot.revenueLtm,
      ebitdaLtm: snapshot.ebitdaLtm,
      netDebt: snapshot.netDebt,
    },
    {
      periodEnd: plannedExit,
      revenueLtm: grown(snapshot.revenueLtm, '1.8'),
      ebitdaLtm: grown(snapshot.ebitdaLtm, '2'),
      netDebt: grown(snapshot.netDebt, '0.6'),
    },
  ],
  sourceNote: 'Sponsor base case model, held in the deal folder',
};
const caseCommands = (id) => `/api/v1/underwriting-cases/${id}/commands`;
expectStatus(
  'base case: a viewer cannot record one',
  await api('viewer.one', 'POST', underwritingPath(journeyPosition.id), caseBody),
  403,
);
const draftCase = await api('deal.one', 'POST', underwritingPath(journeyPosition.id), caseBody);
expectStatus(
  'base case: the deal team records a Draft, which is shown and not compared',
  draftCase,
  201,
  draftCase.simulated &&
    draftCase.json?.state === 'Draft' &&
    (await api('viewer.one', 'GET', underwritingPath(journeyPosition.id))).json?.notCalculable ===
      'draft_only',
);
const ownConfirm = await api('deal.one', 'POST', caseCommands(draftCase.json.id), {
  command: 'confirm',
});
expectStatus(
  'base case: the person who entered the figures cannot confirm them',
  ownConfirm,
  422,
  (ownConfirm.json?.detail ?? '').includes('cannot confirm'),
);
const confirmedCase = await api(
  'deal.two',
  'POST',
  caseCommands(draftCase.json.id),
  { command: 'confirm' },
  { 'if-match': `"${draftCase.json.rowVersion}"` },
);
const comparedNow = (await api('viewer.one', 'GET', underwritingPath(journeyPosition.id))).json;
const casesOnRecord = (data) => data?.lines.find(({ need }) => need === 'base_case')?.has;
check(
  'base case: once it is confirmed, the position no longer lacks one under "What is missing"',
  casesOnRecord((await api('viewer.one', 'GET', '/api/v1/data/missing')).json) ===
    casesOnRecord(recorded('viewer.one', '/api/v1/data/missing').json) + 1,
);
const journeyDetail = recorded('viewer.one', `/api/v1/investments/${journeyPosition.id}`).json;
expectStatus(
  'base case: a second person confirms it, and the position is compared with it from its own recorded figures',
  confirmedCase,
  200,
  confirmedCase.json?.state === 'Confirmed' &&
    confirmedCase.json.confirmedBy?.name === by('deal.two').displayName &&
    comparedNow?.comparedVersion === 1 &&
    comparedNow.comparison?.returns.grossMoic === journeyDetail.grossMoic &&
    comparedNow.comparison.metrics.length === 3,
);
await page.goto(`${origin}/#/portfolio/${journeyPosition.id}/performance`);
await page.getByTestId('deal-underwriting-tiles').waitFor();
check(
  'deal workspace: the card compares the position with the case confirmed in this session',
  (await page.getByTestId('deal-underwriting-case').innerText()).includes(
    by('deal.two').displayName,
  ),
);

// The same rule through the page: deal.one records a base case with the form, which shows every
// figure back in full before it saves, and is told a second person confirms it; deal.two
// confirms, and the card compares the position for every reader.
const formPosition = d.investments.find(
  (i) =>
    i.id !== noCase.id &&
    i.id !== journeyPosition.id &&
    recorded('deal.one', underwritingPath(i.id)).json?.form === 'equity' &&
    recorded('deal.one', underwritingPath(i.id)).json.versions.length === 0,
);
if (formPosition === undefined) {
  skip('base case form', 'skipped: no third position without a base case in this dataset');
} else {
  const formSnapshot = recorded('deal.one', `/api/v1/investments/${formPosition.id}/performance`)
    .json.entry;
  const formExit = `${Number(formSnapshot.periodEnd.slice(0, 4)) + 7}-12-31`;
  const millions = (value, times = '1') => D(value).times(times).div(1_000_000).toFixed(1);
  const dollars = (typed) => Number(D(typed).times(1_000_000).toFixed(0)).toLocaleString('en-US');
  const inFull = (typed) => '$' + dollars(typed) + '.00';
  const entryRevenue = millions(formSnapshot.revenueLtm);
  await switchTo('deal.one');
  await page.goto(`${origin}/#/portfolio/${formPosition.id}/performance`);
  await page.getByRole('button', { name: 'Record base case' }).click();
  const caseForm = page.getByRole('form', { name: 'Record the base case' });
  await caseForm.getByLabel('Case date').fill(formSnapshot.periodEnd);
  await caseForm.getByLabel('Planned exit').fill(formExit);
  await caseForm.getByLabel('Exit multiple').fill('11');
  await caseForm.getByLabel('Underwritten gross MOIC').fill('2.5');
  await caseForm.getByLabel('Underwritten gross IRR').fill('20');
  await caseForm.getByLabel('Twelve months ending, plan date 1').fill(formSnapshot.periodEnd);
  const figure = (name, row) => caseForm.getByLabel(`${name} in US$ millions, plan date ${row}`);
  await figure('Revenue', 1).fill(entryRevenue);
  await figure('EBITDA', 1).fill(millions(formSnapshot.ebitdaLtm));
  await figure('Net debt', 1).fill(millions(formSnapshot.netDebt));
  await figure('Revenue', 2).fill(millions(formSnapshot.revenueLtm, '1.8'));
  await figure('EBITDA', 2).fill(millions(formSnapshot.ebitdaLtm, '2'));
  await figure('Net debt', 2).fill(millions(formSnapshot.netDebt, '0.6'));
  await caseForm.getByLabel('Where the model is held').fill('Sponsor model, in the deal folder');
  await caseForm.getByRole('button', { name: 'Review figures' }).click();
  const reviewText = await page.getByTestId('underwriting-review').innerText();
  await page.getByRole('button', { name: 'Save draft' }).click();
  await page.getByTestId('underwriting-own-figures').waitFor();
  const afterSave = await page.getByTestId('deal-underwriting').innerText();
  check(
    'base case form: the deal team records a Draft after seeing its figures in full, and is told a second person confirms it',
    reviewText.includes(inFull(entryRevenue)) &&
      reviewText.includes('Underwritten gross IRR') &&
      reviewText.includes('20%') &&
      afterSave.includes(
        'Draft recorded: a second person confirms it (simulated in this preview',
      ) &&
      afterSave.includes('You entered these figures. A second person confirms them.') &&
      afterSave.includes('A draft base case waits for a second person to confirm it.') &&
      (await page.getByRole('button', { name: 'Confirm', exact: true }).count()) === 0 &&
      (await page.getByRole('button', { name: 'Edit draft' }).count()) === 1,
    `${inFull(entryRevenue)} in the review: ${reviewText.includes(inFull(entryRevenue))}`,
  );
  await switchTo('deal.two');
  await page.goto(`${origin}/#/portfolio/${formPosition.id}/performance`);
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  await page.getByTestId('deal-underwriting-tiles').waitFor();
  const afterConfirm = await page.getByTestId('deal-underwriting').innerText();
  await switchTo('viewer.one');
  await page.goto(`${origin}/#/portfolio/${formPosition.id}/performance`);
  await page.getByTestId('deal-underwriting-tiles').waitFor();
  await settle();
  const card = page.getByTestId('deal-underwriting');
  check(
    'base case form: a second person confirms on the page, and every reader then sees the position compared, with nothing to act on',
    afterConfirm.includes('Base case confirmed (simulated in this preview') &&
      afterConfirm.toLowerCase().includes('ebitda against plan') &&
      (await page.getByTestId('deal-underwriting-case').innerText()).includes(
        by('deal.two').displayName,
      ) &&
      (await card.getByRole('button', { name: 'Revise' }).count()) === 0 &&
      (await card.getByRole('button', { name: 'Retire' }).count()) === 0,
  );
}

// A loan's base case through the page: deal.one revises the seeded case from its own rates in
// a loan's form (no exit multiple, no plan), an approver confirms the correction, and the loan
// is compared with it.
{
  const seededLoanCase = loanRead.versions[0];
  await switchTo('deal.one');
  await page.goto(`${origin}/#/portfolio/${vcCredit.id}/performance`);
  await page.getByTestId('deal-underwriting-tiles').waitFor();
  await page.getByTestId('deal-underwriting').getByRole('button', { name: 'Revise' }).click();
  const loanForm = page.getByRole('form', { name: 'Revise the base case' });
  const yieldTyped = await loanForm.getByLabel('Underwritten yield').inputValue();
  const loanFormShape =
    (await loanForm.getByLabel('Expected repayment').inputValue()) ===
      seededLoanCase.plannedExitDate &&
    (await loanForm.getByLabel('Exit multiple').count()) === 0 &&
    (await loanForm.getByRole('table').count()) === 0 &&
    (await loanForm.getByRole('button', { name: 'Add a plan date' }).count()) === 0;
  await loanForm.getByLabel('Annual loss rate').fill('2.5');
  await loanForm.getByLabel('Reason for the revision').fill('The loss rate was mistyped');
  await loanForm.getByRole('button', { name: 'Review figures' }).click();
  const loanReview = await page.getByTestId('underwriting-review').innerText();
  await page.getByRole('button', { name: 'Save draft' }).click();
  await page.getByTestId('underwriting-own-figures').waitFor();
  const loanDraft = await page.getByTestId('deal-underwriting-draft').innerText();
  check(
    "base case form: the deal team revises a loan's case in a loan's form, from its own rates, with no plan to type",
    D(yieldTyped).div(100).eq(seededLoanCase.underwrittenYield) &&
      loanFormShape &&
      loanReview.includes('Annual loss rate') &&
      loanReview.includes('2.5%') &&
      !loanReview.includes('Plan as it will be saved') &&
      loanDraft.includes('Draft correction of the case dated') &&
      loanDraft.includes('2.50%') &&
      (await page.getByTestId('deal-underwriting-tiles').count()) === 1,
    `yield typed ${yieldTyped}`,
  );
  await switchTo('head.one');
  await page.goto(`${origin}/#/portfolio/${vcCredit.id}/performance`);
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  await page.getByTestId('deal-underwriting-versions').waitFor();
  await page.getByTestId('deal-underwriting-case').getByText('2.50%').waitFor();
  const loanNow = (await api('viewer.one', 'GET', underwritingPath(vcCredit.id))).json;
  check(
    'base case form: an approver confirms the correction of a loan, which replaces the case it corrects and is the one compared',
    (await page.getByTestId('deal-underwriting').innerText()).includes(
      'Correction confirmed: it replaces the case it corrects (simulated in this preview',
    ) &&
      loanNow?.comparedVersion === 2 &&
      loanNow.versions.map((v) => v.state).join() === 'Superseded,Confirmed' &&
      loanNow.versions[1].annualLossRate === '0.02500000' &&
      loanNow.comparison.returns.grossIrr === loanRead.comparison.returns.grossIrr &&
      loanNow.comparison.yieldToMaturity === loanRead.comparison.yieldToMaturity &&
      (await page.getByTestId('deal-underwriting-tiles').getByRole('group').count()) === 5,
    loanNow?.versions.map((v) => `${v.version} ${v.state}`).join(', '),
  );
}
// The base cases that wait, on one page (decision 0041, D22): the seeded draft is there for
// everybody who sees its position, with a button only for a person who may confirm it, and
// confirmed from the list it is the case the position is compared with.
{
  const waitingId = scenarioId('underwriting_draft');
  const waitingFor = async (who) => (await api(who, 'GET', WAITING_CASES)).json?.items ?? [];
  const [seededDraft] = await waitingFor('head.one');
  const enteredBy = d.users.find((u) => u.id === seededDraft?.case.enteredBy.id);
  const heldFor = async (who) => (await waitingFor(who)).map(({ held }) => held ?? 'free').join();
  const holds = [];
  for (const who of ['head.one', enteredBy?.externalId, 'viewer.one'])
    holds.push(await heldFor(who));
  check(
    'monitoring: the draft that waits is listed for an approver, and says why for the person who entered it and for a reader',
    seededDraft?.case.investmentId === waitingId &&
      holds.join(' ') === 'free own_figures role' &&
      (await waitingFor('head.one')).length === 1,
    holds.join(' '),
  );
  await switchTo('viewer.one');
  await page.goto(`${origin}/#/portfolio/monitoring`);
  await page.getByTestId('waiting-cases').waitFor();
  const readerButtons = await page
    .getByTestId('waiting-cases')
    .getByRole('button', { name: /^Confirm/ })
    .count();
  await switchTo('head.one');
  await page.goto(`${origin}/#/portfolio/monitoring`);
  const waitingCard = page.getByTestId('waiting-cases');
  await waitingCard.waitFor();
  await waitingCard.getByRole('button', { name: `Confirm, ${seededDraft.companyName}` }).click();
  await page.getByTestId('waiting-cases-status').getByText('confirmed').waitFor();
  const afterConfirming = await waitingCard.innerText();
  const comparedAfter = (await api('viewer.one', 'GET', underwritingPath(waitingId))).json;
  check(
    'monitoring: an approver confirms it from the list, a reader is offered no button, and the position is compared with it',
    readerButtons === 0 &&
      afterConfirming.includes('(simulated in this preview') &&
      afterConfirming.includes('No base case waits.') &&
      comparedAfter?.comparedVersion === seededDraft.case.version &&
      (await waitingFor('viewer.one')).length === 0,
    afterConfirming.replaceAll('\n', ' ').slice(0, 200),
  );
}
await switchTo('deal.three');
await page.goto(`${origin}/#/analytics/value-creation`);
await page.getByTestId('value-creation-tiles').waitFor();
check(
  'value creation tab: the wall member sees the walled position row and the member headline',
  (await vcRows.count()) === vcMember.positions.length &&
    (await page.getByTestId('value-creation-positions').innerText()).includes(walledName) &&
    (
      await page
        .getByTestId('value-creation-tiles')
        .getByRole('group', { name: 'Our gain' })
        .innerText()
    ).includes(moneyM(vcMember.portfolio.gain)),
  `${await vcRows.count()} rows`,
);

// ---- Valuation suggestions (decision 0023): the example sequence in the built preview ------
// Nothing is recorded: a suggestion exists only once a statement or a sponsor report is approved
// in the session. The session starts afresh, so the sequence is the one the walkthrough names.
await api('viewer.one', 'POST', '/api/v1/preview/reset');
const SUGGESTIONS = '/api/v1/valuation-suggestions';
const suggestionsOf = async (who, query = '') =>
  (await api(who, 'GET', `${SUGGESTIONS}?limit=200${query}`)).json;
check(
  'suggestions: none before anything is approved, and a viewer is refused',
  (await suggestionsOf('ops.one', '&state=all'))?.items?.length === 0 &&
    (await api('viewer.one', 'GET', `${SUGGESTIONS}?limit=200`)).status === 403,
);
await api('ops.one', 'POST', '/api/v1/documents/index');
await api('admin.one', 'PATCH', '/api/v1/flags/ai.extraction', {
  enabled: true,
  reason: 'probe: valuation suggestions',
});
const staleDocuments =
  (await api('ops.one', 'GET', `/api/v1/documents?limit=200&investmentId=${staleId}`)).json
    ?.items ?? [];
const staleDocument = (docType) =>
  staleDocuments.find(
    (x) => x.docType === docType && x.periodEnd === quarterEnd && x.reviewStatus === 'Classified',
  );
/** One run for one document, as operations queue it (a batch covers one document type). */
const runFor = async (doc) => {
  const batch = await api('ops.one', 'POST', '/api/v1/extraction/batches', {
    documentIds: [doc.id],
  });
  const runs =
    (await api('ops.one', 'GET', `/api/v1/extraction/runs?limit=200&batchId=${batch.json?.id}`))
      .json?.items ?? [];
  return runs.find((r) => r.documentId === doc.id);
};
/** Decides every value of a run (clean and flagged accepted, the rest rejected) and approves it. */
const approveRun = async (who, runId) => {
  const commands = `/api/v1/extraction/runs/${runId}/commands`;
  const before = (await api(who, 'GET', `/api/v1/extraction/runs/${runId}`)).json;
  for (const v of before?.values ?? []) {
    if (v.decision !== null || v.validationState === 'clean') continue;
    await api(
      who,
      'POST',
      commands,
      v.validationState === 'flagged'
        ? { command: 'accept', field: v.field }
        : { command: 'reject', field: v.field, reason: 'probe: not read' },
    );
  }
  await api(who, 'POST', commands, { command: 'acceptClean' });
  return api(who, 'POST', commands, { command: 'approve' });
};
const staleReport = staleDocument('doc_type.quarterly_financials');
const staleStatement = staleDocument('doc_type.capital_account_statement');
const statementExpected = docExpectations.positionStatements.find(
  (p) => p.investmentId === staleId && p.periodEnd === quarterEnd,
);
if (staleReport === undefined || staleStatement === undefined || statementExpected === undefined) {
  check(
    'suggestions: the stale position has a report and a statement for the latest quarter',
    false,
    `report ${staleReport?.fileName}, statement ${staleStatement?.fileName}`,
  );
} else {
  const reportRun = await runFor(staleReport);
  const statementRun = await runFor(staleStatement);
  const reportApproved = await approveRun('ops.one', reportRun.id);
  const afterReport = await suggestionsOf('ops.one');
  const fromReport = afterReport?.items?.[0];
  check(
    'suggestions: approving the sponsor report opens one, the last Locked mark scaled by the equity value',
    reportApproved.status === 200 &&
      afterReport?.openCount === 1 &&
      fromReport?.investmentId === staleId &&
      fromReport.periodEnd === quarterEnd &&
      fromReport.basis === 'sponsor_equity_value' &&
      fromReport.method === 'valuation_method.report_indication' &&
      fromReport.suggestedValue !== null &&
      fromReport.currentMark?.previousQuarter === true &&
      fromReport.source.extractionRunId === reportRun.id &&
      fromReport.workings.inputs.map((i) => i.key).join() ===
        'reference_mark,reference_enterprise_value,reference_net_debt,enterprise_value,net_debt',
    `${reportApproved.status}: ${fromReport?.basis} ${fromReport?.suggestedValue}`,
  );
  // A deal team reviewer approves the statement: they stand behind its figure from here on.
  const statementApproved = await approveRun('deal.one', statementRun.id);
  const afterStatement = await suggestionsOf('ops.one');
  const fromStatement = afterStatement?.items?.[0];
  const replaced = (await api('ops.one', 'GET', `${SUGGESTIONS}/${fromReport?.id}`)).json;
  const beside = fromStatement?.crossChecks?.[0];
  check(
    'suggestions: approving the statement replaces it with the ending balance, the report indication beside it',
    statementApproved.status === 200 &&
      afterStatement?.openCount === 1 &&
      fromStatement?.basis === 'capital_account_balance' &&
      fromStatement.method === 'valuation_method.sponsor_mark' &&
      D(fromStatement.suggestedValue).eq(statementExpected.endingBalance) &&
      fromStatement.checks?.ties === true &&
      fromStatement.crossChecks.length === 1 &&
      beside.basis === 'sponsor_equity_value' &&
      D(beside.value).eq(fromReport.suggestedValue) &&
      beside.differs === false &&
      D(beside.difference).abs().lt(10_000) &&
      replaced?.state === 'Superseded' &&
      replaced.supersededReason === 'better_source' &&
      replaced.supersededById === fromStatement.id &&
      replaced.suggestedValue === fromReport.suggestedValue,
    `${fromStatement?.basis} ${fromStatement?.suggestedValue} beside ${beside?.value}; the first is ${replaced?.state}`,
  );
  const outcomes = {
    report: (await suggestionsOf('ops.one', `&extractionRunId=${reportRun.id}&state=all`))
      ?.runOutcome,
    statement: (await suggestionsOf('ops.one', `&extractionRunId=${statementRun.id}&state=all`))
      ?.runOutcome,
  };
  check(
    'suggestions: each run says what its approval did',
    outcomes.report?.outcome === 'opened' &&
      outcomes.statement?.outcome === 'replaced' &&
      outcomes.statement.suggestionId === fromStatement?.id,
    JSON.stringify(outcomes),
  );

  // The pages, as operations: the run, the list, the workings and the draft opened from them.
  await switchTo('ops.one');
  await page.goto(`${origin}/#/documents/extraction/${statementRun.id}`);
  await page.getByTestId('run-suggestion').waitFor();
  check(
    'suggestions: the statement run page says the suggestion was replaced, and what to do about a wrong position',
    (await page.getByTestId('run-suggestion').innerText()).includes(
      'Valuation suggestion replaced',
    ) && (await page.getByTestId('run-relink-note').isVisible()),
    await page.getByTestId('run-suggestion').innerText(),
  );
  await page.goto(`${origin}/#/valuations/suggestions`);
  await page.getByTestId('suggestions-table').waitFor();
  check(
    'suggestions: the tab lists the open suggestion with its position and its source',
    (await page.getByTestId('suggestions-table').innerText()).includes(staleDetail.companyName) &&
      (await page.getByTestId('suggestions-table').innerText()).includes(
        'Capital account statement',
      ),
    await page.getByTestId('suggestions-table').innerText(),
  );
  await page
    .getByRole('link', { name: /^Workings, / })
    .first()
    .click();
  await page.getByTestId('suggestion-detail').waitFor();
  check(
    'suggestions: the workings give the rule and the other source of the quarter',
    (await page.getByTestId('suggestion-rule').innerText()).includes('ending capital balance') &&
      (await page.getByTestId('suggestion-detail').innerText()).includes('Sponsor report'),
    await page.getByTestId('suggestion-rule').innerText(),
  );
  await page.getByRole('button', { name: 'Open a draft valuation' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Open a draft valuation' }).click();
  await page
    .getByTestId('suggestion-action-status')
    .filter({ hasText: 'Draft valuation opened' })
    .waitFor();
  const accepted = (await api('ops.one', 'GET', `${SUGGESTIONS}/${fromStatement?.id}`)).json;
  const draft = (await api('ops.one', 'GET', `/api/v1/valuations/${accepted?.valuationId}`)).json;
  check(
    'suggestions: Open a draft valuation opens a Draft at the suggested value, with where it came from',
    accepted?.state === 'Accepted' &&
      draft?.state === 'Draft' &&
      draft.investmentId === staleId &&
      draft.periodEnd === quarterEnd &&
      draft.method === 'valuation_method.sponsor_mark' &&
      draft.fairValue === fromStatement.suggestedValue &&
      draft.inputs?.['suggestion.id'] === fromStatement.id &&
      draft.inputs['suggestion.documentId'] === staleStatement.id &&
      (await suggestionsOf('ops.one'))?.openCount === 0,
    `${accepted?.state}; draft ${draft?.state} ${draft?.fairValue}`,
  );
  await page.getByRole('link', { name: 'Open the valuation it went onto' }).click();
  await page.getByTestId('valuation-from-suggestion').waitFor();
  check(
    'suggestions: the version screen says the valuation was started from a suggestion',
    (await page.getByTestId('valuation-from-suggestion').innerText()).includes(
      'Started from a suggestion of',
    ),
    await page.getByTestId('valuation-from-suggestion').innerText(),
  );
  // Whoever approved the run behind the figure cannot approve the valuation it went onto.
  const versionCommands = `/api/v1/valuations/${draft?.id}/commands`;
  await api('ops.two', 'POST', versionCommands, { command: 'prepare' });
  const barred = await api('deal.one', 'POST', versionCommands, { command: 'dealTeamApprove' });
  const another = await api('deal.two', 'POST', versionCommands, { command: 'dealTeamApprove' });
  check(
    'suggestions: the reviewer who approved the statement cannot approve the valuation; another deal team user can',
    barred.status === 422 &&
      (barred.json?.detail ?? '').includes('cannot approve the valuation') &&
      another.status === 200 &&
      another.json?.state === 'DealTeamApproved',
    `barred ${barred.status}: ${barred.json?.detail ?? ''}; another ${another.status}`,
  );
  await switchTo('viewer.one');
  await page.goto(`${origin}/#/valuations/suggestions`);
  await page.getByTestId('suggestions-not-shown').waitFor();
  check(
    'suggestions: a viewer is told who suggestions are for, and the tab is not in the row',
    !(await page.getByRole('navigation', { name: 'Valuations' }).innerText()).includes(
      'Suggestions',
    ),
  );
}

// ---- Reporting packages (decision 0024): the release gate in the built preview --------------
// Nothing is recorded: the session holds the package the demo opens on and those investor
// relations start in it. The session starts afresh, so the record is the recordings' own: the package the generator
// names as failing fails on the position with no Locked mark at the start of the quarter and,
// labelled final, on the stale mark no session has locked yet. That position's begin NAV also
// has nothing to tie with: the opening package is the same client's release of the quarter before.
await api('viewer.one', 'POST', '/api/v1/preview/reset');
const preparer = packageCase.user.externalId;
const breakRef = packageCase.positionNumber;
const breakCompany = d.portfolioCompanies.find(
  (c) => c.id === d.investments.find((i) => i.investmentNumber === breakRef).portfolioCompanyId,
).name;
const staleRef = d.investments.find((i) => i.id === staleId).investmentNumber;
const quarterWords = `Q${Math.ceil(Number(quarterEnd.slice(5, 7)) / 3)} ${quarterEnd.slice(0, 4)}`;
const packageWords = `${packageCase.client.name}, ${quarterWords}, gross, version 1`;
const SIMULATED = '(simulated in this preview, not audited)';
const packageStatus = page.getByTestId('package-action-status');
const packageActions = page.getByTestId('package-actions');
const packageOf = async (who, id) => (await api(who, 'GET', `${PACKAGES}/${id}`)).json;
const packageCommand = (who, id, body, headers) =>
  api(who, 'POST', `${PACKAGES}/${id}/commands`, body, headers);
/** A card's or a row's text on one line, for the detail of a check. */
const oneLine = (text) => text.replace(/\s+/g, ' ').slice(0, 160);
const WORKBOOK = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
/** A kept file read back with the product's own reader: its sheets, or why it will not read. */
async function sheetsOf(bytes) {
  try {
    return {
      sheets: (await readWorkbook(bytes, { inflateRaw: nodeInflateRaw })).sheets,
      problem: '',
    };
  } catch (error) {
    return { sheets: [], problem: error instanceof Error ? error.message : String(error) };
  }
}
function rowsOf(sheets, name) {
  return sheets.find((s) => s.name === name)?.rows ?? [];
}
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
/** A kept document read back with the product's own reader: its blocks, or why it will not read. */
async function blocksOf(bytes) {
  try {
    return {
      blocks: (await readDocumentLayout(bytes, { inflateRaw: nodeInflateRaw })).blocks,
      problem: '',
    };
  } catch (error) {
    return { blocks: [], problem: error instanceof Error ? error.message : String(error) };
  }
}
const PPTX = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
/** A kept deck read back with the product's own reader: its slides, or why it will not read. */
async function slidesOf(bytes) {
  try {
    const layout = await readDeckLayout(bytes, { inflateRaw: nodeInflateRaw });
    return { slides: layout.slides, size: layout.size, problem: '' };
  } catch (error) {
    return {
      slides: [],
      size: null,
      problem: error instanceof Error ? error.message : String(error),
    };
  }
}
/** The shape a slide names `name`, and the rows of its table: each the shapes named `row.<n>.<part>`. */
const shapeNamed = (slide, name) => slide.shapes.find((shape) => shape.name === name);
const slideRows = (slide) => {
  const rows = [];
  for (let n = 1; shapeNamed(slide, `row.${n}.1`) !== undefined; n += 1)
    rows.push((part) => shapeNamed(slide, `row.${n}.${part}`));
  return rows;
};
/** The first table of a document after the paragraph that reads `heading`, each row as the text of its cells. */
const tableUnder = (blocks, heading) => {
  const at = blocks.findIndex((b) => b.kind === 'paragraph' && b.text === heading);
  const table = at < 0 ? undefined : blocks.slice(at + 1).find((b) => b.kind === 'table');
  return (table?.rows ?? []).map((row) => row.map((cell) => cell.text));
};
const shown = (figure) => figure ?? missingValue;
/**
 * The figures of a file that are not the strings its content stores. Positions: investment
 * number, three names, then the five figures. Client share: the share and the NAV.
 */
const wrongFiguresOf = (content, sheets) =>
  [
    ...(content?.lines ?? []).map((line) => ({
      ref: line.ref,
      want: [line.beginNav, line.contributions, line.distributions, line.gainLoss, line.endNav].map(
        shown,
      ),
      got: (rowsOf(sheets, 'Positions').find((r) => r[0] === line.ref) ?? []).slice(4, 9),
    })),
    ...(content?.clientLines ?? []).map((line) => ({
      ref: `${line.ref} share`,
      want: [line.ownershipPct, line.nav],
      got: (rowsOf(sheets, 'Client share').find((r) => r[0] === line.ref) ?? []).slice(2, 4),
    })),
  ].filter((row) => !isDeepStrictEqual(row.want, row.got));
/** A finding as the engine states it, for comparing the page's answer with the rules. */
const findingKey = (f) => `${f.rule} ${f.entityRef}`;
const asEngine = (findings) =>
  findings
    .map(({ rule, entityRef, expected, actual, passed, detail }) => ({
      rule,
      entityRef,
      expected,
      actual,
      passed,
      detail,
    }))
    .sort((a, b) => (findingKey(a) < findingKey(b) ? -1 : findingKey(a) > findingKey(b) ? 1 : 0));
/** The cells of the Checks table row for a check about one thing: Result, Check, About, Expected, Found, Detail. */
const checkCells = (checkName, about) =>
  page
    .getByRole('table', { name: 'Checks' })
    .getByRole('row')
    .filter({ has: page.getByRole('cell', { name: checkName, exact: true }) })
    .filter({ hasText: about })
    .getByRole('cell')
    .allInnerTexts();

// The demo opens on a package (decision 0031, D34; docs/14 section 14): after the reset the
// simulation makes it again with its own commands when the reporting area first loads. It is the
// gross package of the quarter before the latest, Released with no check failed or overridden.
const priorQuarterEnd = latestQuarterEndOnOrBefore(addDays(quarterEnd, -1));
const openingList = (await api('ops.one', 'GET', PACKAGES)).json?.items ?? [];
const openingId = openingList[0]?.id;
const openingPackage = await packageOf('ops.one', openingId);
const openingFindings = openingPackage?.findings ?? [];
check(
  'packages: after a reset the list holds one package, the one the demo opens on: Released, gross, the quarter before the latest, every check passed, approved by someone who did not prepare it; a viewer and a platform admin are refused the list',
  openingList.length === 1 &&
    openingPackage?.state === 'Released' &&
    openingPackage.basis === 'gross' &&
    openingPackage.periodEnd === priorQuarterEnd &&
    openingPackage.version === 1 &&
    openingFindings.length > 0 &&
    openingFindings.every((f) => f.passed && f.override === null) &&
    d.users.find((u) => u.id === openingPackage.reviewer?.id)?.roles.includes('approver') &&
    openingPackage.reviewer.id !== openingPackage.preparedBy.id &&
    openingPackage.contentHash === sha256(canonicalJson(openingPackage.content)) &&
    (await api('viewer.one', 'GET', PACKAGES)).status === 403 &&
    (await api('admin.one', 'GET', PACKAGES)).status === 403,
  `${openingList.length} listed; ${openingPackage?.client?.name}, ${openingPackage?.periodEnd}, ${openingPackage?.basis}, ${openingPackage?.label}, ${openingPackage?.state}; ${openingFindings.length} findings`,
);
const openingFile = openingPackage?.files?.[0];
const openingAnswer = await fileOf(
  'ops.one',
  `${PACKAGES}/${openingId}/files/${openingFile?.code}`,
  WORKBOOK,
);
const opening = await sheetsOf(openingAnswer.bytes);
const openingWrong = wrongFiguresOf(openingPackage?.content, opening.sheets);
// The vehicles of the package's content, by the rule its files are made by: a document each.
const openingVehicles =
  openingPackage?.content?.names === undefined ? [] : contentVehicles(openingPackage.content);
check(
  'packages: the opening package has its workbook, whose bytes read back with every figure the string the package stores, inside reporting.fileMaxBytes, its summary deck, and a Word document for each vehicle of its content',
  openingVehicles.length > 0 &&
    isDeepStrictEqual(
      openingPackage?.files?.map((f) => [f.format, f.vehicleRef]),
      [['xlsx', null], ['pptx', null], ...openingVehicles.map((v) => ['docx', v.ref])],
    ) &&
    openingPackage.fileRefusal === null &&
    openingAnswer.status === 200 &&
    createHash('sha256').update(openingAnswer.bytes).digest('hex') === openingFile.sha256 &&
    openingAnswer.bytes.length === openingFile.bytes &&
    openingAnswer.bytes.length <= definitions.reporting.fileMaxBytes &&
    opening.problem === '' &&
    (openingPackage.content?.lines.length ?? 0) > 0 &&
    rowsOf(opening.sheets, 'Positions').length === openingPackage.content.lines.length + 1 &&
    rowsOf(opening.sheets, 'Client share').length ===
      openingPackage.content.clientLines.length + 1 &&
    openingWrong.length === 0,
  opening.problem !== ''
    ? opening.problem
    : `${openingFile?.fileName}, ${openingAnswer.bytes.length} bytes; ${opening.sheets.map((s) => `${s.name} ${s.rows.length}`).join(', ')}; wrong: ${oneLine(JSON.stringify(openingWrong.slice(0, 2)))}`,
);
// The document of each vehicle (decision 0031, "As built: S21"): the route answers it by the
// vehicle's place, and it reads back holding that vehicle's lines and no other's, each figure
// the package's own to the cent.
const openingDocuments = [];
for (const file of (openingPackage?.files ?? []).filter((f) => f.format === 'docx')) {
  const vehicle = openingVehicles.find((v) => v.ref === file.vehicleRef);
  const answer = await fileOf(
    'ops.one',
    `${PACKAGES}/${openingId}/files/${file.code}?vehicle=${file.vehicleRef}`,
    DOCX,
  );
  const read = await blocksOf(answer.bytes);
  const own = openingPackage.content.lines.filter(
    (l) => openingPackage.content.names.lines[l.ref]?.vehicle === vehicle?.name,
  );
  const positions = tableUnder(read.blocks, 'Positions').slice(1);
  const cellsOf = read.blocks.flatMap((b) =>
    b.kind === 'table' ? b.rows.flatMap((row) => row.map((cell) => cell.text)) : [],
  );
  openingDocuments.push({
    file,
    vehicle,
    read,
    positions,
    ok:
      answer.status === 200 &&
      answer.simulated &&
      answer.mediaType === DOCX &&
      answer.disposition === `attachment; filename="${file.fileName}"` &&
      answer.bytes.length === file.bytes &&
      createHash('sha256').update(answer.bytes).digest('hex') === file.sha256 &&
      read.problem === '' &&
      own.length > 0 &&
      isDeepStrictEqual(
        positions.map((row) => [row[0], row[7]]),
        own.map((l) => [l.ref, l.endNav === null ? missingValue : pdfFigure(l.endNav, 'money')]),
      ) &&
      cellsOf.includes(vehicle?.name) &&
      // No line of another vehicle is anywhere in it.
      !openingPackage.content.lines.some((l) => !own.includes(l) && cellsOf.includes(l.ref)),
  });
}
const documentPath = `${PACKAGES}/${openingId}/files/${openingDocuments[0]?.file.code}`;
check(
  'packages: the document of each vehicle is answered by its place in the query and reads back with that vehicle alone: its lines, each End NAV the figure the package stores to the cent, and no line of another vehicle; with no vehicle, another one or a name there is no file',
  openingDocuments.length === openingVehicles.length &&
    openingDocuments.every((document) => document.ok) &&
    openingDocuments.reduce((sum, document) => sum + document.positions.length, 0) ===
      openingPackage.content.lines.length &&
    (await fileOf('ops.one', documentPath, DOCX)).status === 404 &&
    (await fileOf('ops.one', `${documentPath}?vehicle=99`, DOCX)).status === 404 &&
    (await fileOf('ops.one', `${documentPath}?vehicle=first`, DOCX)).status === 400 &&
    (
      await fileOf(
        'ops.one',
        `${PACKAGES}/${openingId}/files/${openingFile?.code}?vehicle=1`,
        WORKBOOK,
      )
    ).status === 404 &&
    (await fileOf('viewer.one', `${documentPath}?vehicle=1`, DOCX)).status === 403,
  openingDocuments
    .map(
      (document) =>
        `${document.file.fileName}: ${document.read.problem || `${document.positions.length} positions`}${document.ok ? '' : ' (wrong)'}`,
    )
    .join('; '),
);
// The summary deck (decision 0031, "As built: S23"): one for the package, of no vehicle. Its
// slides read back with a row for every position, in the content's order, each End NAV the
// package's own figure to the cent, and a bar that is the line's share of the largest one.
const deckFile = openingPackage?.files?.find((f) => f.format === 'pptx');
const deckPath = `${PACKAGES}/${openingId}/files/${deckFile?.code}`;
const deckAnswer = await fileOf('ops.one', deckPath, PPTX);
const deck = await slidesOf(deckAnswer.bytes);
const titleOf = (slide) => slide.shapes[0]?.text ?? '';
const navRows = deck.slides
  .filter((slide) => titleOf(slide) === 'End NAV by position')
  .flatMap(slideRows);
const deckLines = openingPackage?.content?.lines ?? [];
const largestNav = deckLines.reduce(
  (largest, l) => (l.endNav !== null && Number(l.endNav) > largest ? Number(l.endNav) : largest),
  0,
);
const barsWrong = navRows.flatMap((row, i) => {
  const line = deckLines[i];
  const track = row('track')?.extent?.width ?? -1;
  const bar = row('bar')?.extent?.width ?? -1;
  // The engine rounds the share in decimal arithmetic; a float here is within a unit of it.
  const share = line?.endNav === null || largestNav === 0 ? 0 : Number(line?.endNav) / largestNav;
  const expected = share > 0 ? share * track : 0;
  return track > 0 && Math.abs(bar - expected) <= 1 ? [] : [`${line?.ref}: ${bar} of ${track}`];
});
check(
  'packages: the summary deck is answered under its name with the size and SHA-256 the package lists, and reads back with a row for every position in order, each End NAV the figure the package stores to the cent and each bar the share of the largest; with a vehicle in the query there is no file, and a viewer is refused',
  deckFile?.title === 'Quarterly summary' &&
    deckAnswer.status === 200 &&
    deckAnswer.simulated &&
    deckAnswer.mediaType === PPTX &&
    deckAnswer.disposition === `attachment; filename="${deckFile.fileName}"` &&
    deckAnswer.bytes.length === deckFile.bytes &&
    deckAnswer.bytes.length <= definitions.reporting.fileMaxBytes &&
    createHash('sha256').update(deckAnswer.bytes).digest('hex') === deckFile.sha256 &&
    deck.problem === '' &&
    titleOf(deck.slides[0] ?? { shapes: [] }) === deckFile.title &&
    deckLines.length > 0 &&
    isDeepStrictEqual(
      navRows.map((row) => [row('1')?.text, row('4')?.text]),
      deckLines.map((l) => [
        l.ref,
        l.endNav === null ? missingValue : pdfFigure(l.endNav, 'money'),
      ]),
    ) &&
    barsWrong.length === 0 &&
    (await fileOf('ops.one', `${deckPath}?vehicle=1`, PPTX)).status === 404 &&
    (await fileOf('viewer.one', deckPath, PPTX)).status === 403,
  deck.problem !== ''
    ? deck.problem
    : `${deckFile?.fileName}, ${deckAnswer.bytes.length} bytes; ${deck.slides.map(titleOf).join(', ')}; ${navRows.length} rows; bars wrong: ${oneLine(JSON.stringify(barsWrong.slice(0, 2)))}`,
);
await switchTo(preparer);
await page.goto(`${origin}/#/reporting/packages`);
// The first click of the reporting area reaches a file: the list's one row, then its Files card.
const openingRow = page.getByRole('table', { name: 'Client packages' }).getByRole('row').nth(1);
await openingRow.getByRole('link', { name: openingPackage?.client?.name }).click();
const openingFileRows = page.getByTestId('package-files').getByTestId('package-file');
const workbookRow = openingFileRows.first();
await workbookRow.getByRole('button', { name: 'Look inside' }).click();
await workbookRow.getByTestId('file-inside').getByRole('tab').first().waitFor();
check(
  'packages: the Packages list opens on that package, and one click reaches its files: Download and Look inside on each, with a tab per sheet of the workbook',
  new URL(page.url()).hash === `#/reporting/packages/${openingId}` &&
    (await openingFileRows.getByRole('button', { name: 'Download' }).count()) ===
      openingPackage.files.length &&
    (await openingFileRows.getByRole('button', { name: 'Look inside' }).count()) ===
      openingPackage.files.length &&
    isDeepStrictEqual(
      await workbookRow.getByTestId('file-inside').getByRole('tab').allInnerTexts(),
      opening.sheets.map((s) => s.name),
    ),
  `${new URL(page.url()).hash}; ${(await workbookRow.getByTestId('file-inside').getByRole('tab').allInnerTexts()).join(', ')}`,
);
// Under the workbook, the summary deck: Look inside draws each slide at scale, a tab per slide,
// every rectangle and text box of the same bytes at the place and with the size the file gives.
const deckRow = openingFileRows.nth(1);
await deckRow.getByRole('button', { name: 'Look inside' }).click();
const deckInside = deckRow.getByTestId('file-inside');
await deckInside.getByRole('tab').first().waitFor();
const slideTabs = await deckInside.getByRole('tab').allInnerTexts();
const inPoints = (emu) => Math.round((emu / EMU_PER_POINT) * 1000) / 1000;
/** What the page draws of one slide, and what the file holds of it, shape for shape. */
const drawnSlides = [];
for (const [i, slide] of deck.slides.entries()) {
  await deckInside.getByRole('tab', { name: `Slide ${i + 1}`, exact: true }).click();
  const sheet = deckInside.getByRole('group', { name: `Slide ${i + 1} of ${deckFile?.fileName}` });
  await sheet.waitFor();
  drawnSlides.push({
    drawn: await sheet.evaluate((svg) => ({
      box: svg.getAttribute('viewBox'),
      shapes: [...svg.querySelectorAll('[data-shape]')].map((shape) => [
        shape.getAttribute('data-shape'),
        shape.tagName.toLowerCase() === 'rect' ? 'rectangle' : 'textBox',
        ...['x', 'y', 'width', 'height'].map((a) => Number(shape.getAttribute(a))),
        shape.tagName.toLowerCase() === 'rect'
          ? (shape.getAttribute('fill') ?? '')
          : [...shape.querySelectorAll('text')].map((text) => text.textContent ?? '').join('\n'),
      ]),
    })),
    held: {
      box: `0 0 ${inPoints(deck.size?.width ?? 0)} ${inPoints(deck.size?.height ?? 0)}`,
      shapes: slide.shapes.map((shape) => [
        shape.name,
        shape.kind,
        inPoints(shape.offset?.x ?? 0),
        inPoints(shape.offset?.y ?? 0),
        inPoints(shape.extent?.width ?? 0),
        inPoints(shape.extent?.height ?? 0),
        shape.kind === 'rectangle'
          ? `#${shape.fill}`
          : shape.paragraphs
              .map((paragraph) => paragraph.text)
              .filter((text) => text !== '')
              .join('\n'),
      ]),
    },
  });
}
const slidesWrong = drawnSlides.flatMap(({ drawn, held }, i) =>
  isDeepStrictEqual(drawn, held) ? [] : [`slide ${i + 1}`],
);
check(
  'packages: the Files card lists the summary deck under the workbook as a PowerPoint deck, and Look inside draws each slide at scale: a tab per slide, every rectangle and text box of the same bytes at its own offset and extent, with its fill or its text',
  (await deckRow.locator('.pb-pkg-file-title').innerText()) === deckFile?.title &&
    (await deckRow.innerText()).includes('PowerPoint deck') &&
    deck.slides.length >= 3 &&
    isDeepStrictEqual(
      slideTabs,
      deck.slides.map((_, i) => `Slide ${i + 1}`),
    ) &&
    drawnSlides.every(({ drawn }) => drawn.shapes.length > 0) &&
    slidesWrong.length === 0,
  `${slideTabs.join(', ')}; ${drawnSlides.map(({ drawn }) => drawn.shapes.length).join(', ')} shapes; wrong: ${slidesWrong.join(', ') || 'none'}`,
);
// Under the deck, a Word document for each vehicle, with no click: named by the vehicle, and
// Look inside draws its headings and the rows of its tables as the same bytes hold them.
const documentRow = openingFileRows.nth(2);
await documentRow.getByRole('button', { name: 'Look inside' }).click();
const documentInside = documentRow.getByTestId('file-inside');
await documentInside.getByRole('table', { name: 'Positions' }).waitFor();
const fileTitles = await openingFileRows.locator('.pb-pkg-file-title').allInnerTexts();
const documentHeadings = await documentInside.getByRole('heading').allInnerTexts();
const documentRows = await documentInside
  .getByRole('table', { name: 'Positions' })
  .locator('tbody tr')
  .evaluateAll((rows) =>
    rows.map((row) => [...row.querySelectorAll('th, td')].map((cell) => cell.textContent ?? '')),
  );
check(
  'packages: the Files card lists a Word document for each vehicle under the workbook and the deck, by the name of the vehicle, and Look inside draws the headings and the table rows of the same bytes on the page',
  isDeepStrictEqual(
    fileTitles,
    openingPackage.files.map((f) =>
      f.vehicleRef === null
        ? f.title
        : `${f.title}: ${openingVehicles.find((v) => v.ref === f.vehicleRef)?.name}`,
    ),
  ) &&
    (await documentRow.innerText()).includes('Word document') &&
    isDeepStrictEqual(
      documentHeadings,
      openingDocuments[0]?.read.blocks
        .filter((b) => b.kind === 'paragraph' && b.style !== 'body' && b.style !== 'note')
        .map((b) => b.text),
    ) &&
    documentRows.length > 0 &&
    isDeepStrictEqual(documentRows, openingDocuments[0]?.positions),
  `${fileTitles.join(' | ')}; ${documentHeadings.join(', ')}; ${documentRows.length} rows`,
);
// The weekly report keeps its files the same way (decision 0031, D29), and its page opens on an
// issue as the Packages list opens on a package: after the reset the preview issues the report
// itself, as operations, when an issue is first asked for. Nobody issues anything below.
const PDF = 'application/pdf';
const ISSUES = '/api/v1/reports/weekly/issues';
const openingIssues = (await api('ops.one', 'GET', ISSUES)).json?.items ?? [];
const shownIssue = (await api('ops.one', 'GET', `${ISSUES}/${openingIssues[0]?.id}`)).json;
const shownPdf = shownIssue?.files?.find((file) => file.format === 'pdf');
const shownFile = shownIssue?.files?.find((file) => file.format === 'xlsx');
check(
  'weekly report: after a reset the list holds one issue, the one the demo opens on: issued by operations, named by its as-of date and issue time and by no number, with its content hash, a PDF and a workbook; a viewer reads it too',
  openingIssues.length === 1 &&
    !('version' in openingIssues[0]) &&
    shownIssue !== undefined &&
    !('version' in shownIssue) &&
    namedByTime(shownIssue) &&
    /^[0-9a-f]{64}$/.test(shownIssue.contentHash ?? '') &&
    d.users.find((u) => u.displayName === shownIssue.issuedBy)?.roles.includes('operations') &&
    shownIssue.files.length === 2 &&
    shownPdf?.code === 'weekly_pdf' &&
    shownFile?.code === 'weekly_workbook' &&
    (await api('viewer.one', 'GET', `${ISSUES}/${shownIssue.id}`)).status === 200,
  `${openingIssues.length} listed; issued ${shownIssue?.issuedAt} by ${shownIssue?.issuedBy}; ${(shownIssue?.files ?? []).map((file) => file.fileName).join(', ')}`,
);
const shownAnswer = await fileOf('ops.one', `${ISSUES}/${shownIssue?.id}/files/xlsx`, WORKBOOK);
const issueBook = await sheetsOf(shownAnswer.bytes);
const shownTotals = issueBook.sheets.find((sheet) => sheet.name === 'Totals')?.rows[1] ?? [];
const pdfAnswer = await fileOf('ops.one', `${ISSUES}/${shownIssue?.id}/files/pdf`, PDF);
let issuePdf = { pages: [], problem: '' };
try {
  issuePdf = { ...(await readPdf(pdfAnswer.bytes, { inflate: nodeInflate })), problem: '' };
} catch (error) {
  issuePdf.problem = error instanceof Error ? error.message : String(error);
}
/** A money figure as the PDF prints it: the stored decimal, its whole part in groups of three. */
const printed = (figure) => {
  if (figure === null || figure === undefined) return missingValue;
  const [whole = '', fraction] = figure.replace('-', '').split('.');
  const groups = [];
  for (let end = whole.length; end > 0; end -= 3)
    groups.unshift(whole.slice(Math.max(0, end - 3), end));
  return `${figure.startsWith('-') ? '-' : ''}${groups.join(',')}${fraction === undefined ? '' : `.${fraction}`}`;
};
const pdfTexts = issuePdf.pages.flatMap((p) => p.runs.map((run) => run.text));
check(
  "weekly report: both files of the opening issue are served as their own type with the bytes and the SHA-256 the issue lists, inside reporting.fileMaxBytes; the PDF reads back, and the NAV in each file is the issue's own figure",
  shownAnswer.status === 200 &&
    pdfAnswer.status === 200 &&
    [
      [shownAnswer, shownFile, WORKBOOK],
      [pdfAnswer, shownPdf, PDF],
    ].every(
      ([answer, file, type]) =>
        answer.bytes.length === file?.bytes &&
        answer.bytes.length <= definitions.reporting.fileMaxBytes &&
        createHash('sha256').update(answer.bytes).digest('hex') === file.sha256 &&
        file.mediaType === type,
    ) &&
    issueBook.problem === '' &&
    issuePdf.problem === '' &&
    issuePdf.pages.length > 0 &&
    shownTotals[3] === shown(shownIssue.report.summary.nav) &&
    pdfTexts.includes(printed(shownIssue.report.summary.nav)),
  `workbook ${shownAnswer.status}, ${shownAnswer.bytes?.length} bytes; PDF ${pdfAnswer.status}, ${pdfAnswer.bytes?.length} bytes, ${issuePdf.pages.length} pages ${issuePdf.problem}; NAV ${shownTotals[3]} and ${printed(shownIssue?.report?.summary?.nav)}`,
);
// Both files print the issue time where the files of an issue made before printed its version:
// the day in words, then the time to the second in UTC, as the issue's page shows it.
const openingIssueTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(shownIssue?.issuedAt ?? '')
  ? `${dateWords(shownIssue.issuedAt.slice(0, 10))} ${shownIssue.issuedAt.slice(11, 19)} UTC`
  : 'no issue time';
const issueSummary = new Map(
  (issueBook.sheets.find((sheet) => sheet.name === 'Summary')?.rows ?? []).map((row) => [
    row[0],
    row[1],
  ]),
);
check(
  'weekly report: the files of the opening issue print its issue time, to the second in UTC, and no version',
  issueSummary.get('Issue time') === openingIssueTime &&
    !issueSummary.has('Version') &&
    pdfTexts.includes('Issue time') &&
    pdfTexts.includes(openingIssueTime) &&
    !pdfTexts.includes('Version'),
  `expected ${openingIssueTime}; workbook: ${issueSummary.get('Issue time')}; PDF runs: ${pdfTexts.slice(0, 12).join(' | ')}`,
);
await switchTo('ops.one');
await page.goto(`${origin}/#/reporting`);
await page.getByRole('table', { name: 'Issued reports' }).waitFor();
const issueList = page.getByRole('table', { name: 'Issued reports' });
const issueRow = issueList.getByRole('row').nth(1);
const issueRowText = await issueRow.innerText();
const issueListHeaders = await issueList.getByRole('columnheader').allTextContents();
// The link opens the issue by its as-of date and its issue time, and no number names it. The
// words after the date are hidden from sight and out of the flow, so the browser's name of the
// link may put a space before their comma.
const issueLinkName = new RegExp(
  `^${dateWords(shownIssue?.asOf ?? '2000-01-01')} ?, issued ${openingIssueTime}$`,
);
const issueLinkNamed = await issueRow.getByRole('link', { name: issueLinkName }).count();
await issueRow.getByRole('link').click();
await page.getByTestId('weekly-issue-files').waitFor();
const issueHeaderText = (await page.getByTestId('weekly-issue-header').textContent()) ?? '';
check(
  "weekly report: the list and the issue's page name the opening issue by its as-of date and its issue time, and by no number: no Version column, its link named by the date and the time, and the page's header showing the issue time",
  isDeepStrictEqual(issueListHeaders, ['As of', 'Positions', 'Files', 'Issued by', 'Issued']) &&
    issueLinkNamed === 1 &&
    !/version/i.test(issueRowText) &&
    issueHeaderText.includes(`Issue time ${openingIssueTime}`) &&
    !/version/i.test(issueHeaderText),
  `${issueListHeaders.join(' | ')}; ${issueLinkNamed} link named by the time; row: ${oneLine(issueRowText)}; header: ${oneLine(issueHeaderText)}`,
);
const fileRows = page.getByTestId('weekly-issue-files').getByTestId('package-file');
const pdfRow = fileRows.filter({ hasText: shownPdf?.fileName ?? 'no PDF' });
const bookRow = fileRows.filter({ hasText: shownFile?.fileName ?? 'no workbook' });
await pdfRow.getByRole('button', { name: 'Look inside' }).click();
await pdfRow.getByTestId('file-inside').getByRole('tab').first().waitFor();
await bookRow.getByRole('button', { name: 'Look inside' }).click();
await bookRow.getByTestId('file-inside').getByRole('tab').first().waitFor();
check(
  'weekly report: the page lists the opening issue with its two files and one click reaches them: Download and Look inside on each, a tab per page of the PDF with the NAV on its first page, a tab per sheet of the workbook',
  issueRowText.includes('PDF, Excel workbook') &&
    new URL(page.url()).hash === `#/reporting/issues/${shownIssue?.id}` &&
    (await fileRows.count()) === 2 &&
    (await page
      .getByTestId('weekly-issue-files')
      .getByRole('button', { name: 'Download' })
      .count()) === 2 &&
    isDeepStrictEqual(
      await pdfRow.getByTestId('file-inside').getByRole('tab').allInnerTexts(),
      issuePdf.pages.map((p) => `Page ${p.number}`),
    ) &&
    (await pdfRow
      .getByRole('group', { name: `Page 1 of ${shownPdf?.fileName}` })
      .getByText(printed(shownIssue?.report?.summary?.nav), { exact: true })
      .count()) > 0 &&
    isDeepStrictEqual(
      await bookRow.getByTestId('file-inside').getByRole('tab').allInnerTexts(),
      issueBook.sheets.map((sheet) => sheet.name),
    ),
  `${issueRowText.replace(/\s+/g, ' ')}; ${new URL(page.url()).hash}; ${(await pdfRow.getByTestId('file-inside').getByRole('tab').allInnerTexts()).join(', ')}; ${(await bookRow.getByTestId('file-inside').getByRole('tab').allInnerTexts()).join(', ')}`,
);
// The pipeline section and the schedule of investments (decision 0031, As built: S38): the live
// report the build recorded for each reader carries both, under the reader's walls, but a role
// that does not read the pipeline has no pipeline section (SEC-5.4); the opening issue holds its
// issuer's as recorded; the issue page and the live page lay them out.
const WEEKLY = '/api/v1/reports/weekly';
const LIVE_STAGES = ['Sourced', 'Screening', 'Prescreen', 'Diligence', 'IC', 'Approved', 'Closing'];
const walledDeal = d.scenarios.walled_opportunity?.[0];
const liveOf = (externalId) => recorded(externalId, WEEKLY).json;
const dealsIn = (report) =>
  [...(report?.pipeline?.opportunities ?? []), ...(report?.pipeline?.moves ?? [])].map(
    (o) => o.opportunityId,
  );
const linesIn = (report) => (report?.schedule ?? []).flatMap((v) => v.lines);
/**
 * The sections are there: a line per position under byVehicle's vehicles and, for a role that
 * reads the pipeline, the seven live stages; for any other role, no pipeline section at all.
 */
const sectionsOf = (user, report) =>
  (readsPipeline(user.roles)
    ? isDeepStrictEqual(
        report?.pipeline?.stages?.map((s) => s.stage),
        LIVE_STAGES,
      )
    : report?.pipeline === null) &&
  isDeepStrictEqual(
    report?.schedule?.map((v) => v.vehicleId),
    report?.byVehicle?.map((v) => v.vehicleId),
  ) &&
  linesIn(report).length === report?.summary?.activeInvestments;
const withoutSections = d.users.filter((u) => !sectionsOf(u, liveOf(u.externalId)));
const noPipeline = d.users.filter((u) => !readsPipeline(u.roles));
check(
  "weekly report: every reader's live report carries the schedule of investments (a line per position held, under the vehicles of byVehicle) and, for a role that reads the pipeline, the pipeline (the seven live stages); a platform admin's has no pipeline section; the walled deal is in a wall member's pipeline and not in an outsider's",
  withoutSections.length === 0 &&
    noPipeline.some((u) => u.roles.includes('platform_admin')) &&
    walledDeal !== undefined &&
    dealsIn(liveOf('deal.three')).includes(walledDeal) &&
    !dealsIn(liveOf('ops.one')).includes(walledDeal) &&
    !dealsIn(liveOf('viewer.one')).includes(walledDeal),
  `sections not as the role reads them: ${withoutSections.map((u) => u.externalId).join(', ') || 'none'}; no pipeline for ${noPipeline.map((u) => u.externalId).join(', ') || 'nobody'}; ${dealsIn(liveOf('ops.one')).length} deals for ops.one, ${dealsIn(liveOf('deal.three')).length} for deal.three`,
);
const issuerLive = liveOf(d.users.find((u) => u.displayName === shownIssue?.issuedBy)?.externalId);
check(
  "weekly report: the opening issue holds its issuer's pipeline and schedule as the build recorded them, so it names no deal behind the wall and a viewer reads it, and a platform admin, who reads no pipeline, gets 404 for it",
  issuerLive !== undefined &&
    isDeepStrictEqual(shownIssue?.report?.pipeline, issuerLive.pipeline) &&
    isDeepStrictEqual(shownIssue?.report?.schedule, issuerLive.schedule) &&
    !dealsIn(shownIssue?.report).includes(walledDeal) &&
    (await api('viewer.one', 'GET', `${ISSUES}/${shownIssue?.id}`)).status === 200 &&
    (await api('admin.one', 'GET', `${ISSUES}/${shownIssue?.id}`)).status === 404,
  `${dealsIn(shownIssue?.report).length} deals, ${linesIn(shownIssue?.report).length} schedule lines`,
);
/** The rows each section shows on the page against what the report holds. */
async function sectionsShown(report) {
  const pipeline = page.getByTestId('weekly-pipeline');
  const schedule = page.getByTestId('weekly-schedule');
  await schedule.waitFor();
  const rows = (card, name) => card.getByRole('table', { name }).locator('tbody tr').count();
  const live = report.pipeline.opportunities.length;
  const moves = report.pipeline.moves.length;
  const shown = {
    stages: live === 0 ? 0 : await rows(pipeline, 'Pipeline by stage'),
    deals: live === 0 ? 0 : await rows(pipeline, 'Live deals'),
    liveEmpty: await pipeline.getByTestId('pipeline-live-empty').count(),
    moves: moves === 0 ? 0 : await rows(pipeline, 'Closed or passed'),
    movesEmpty: await pipeline.getByTestId('pipeline-moves-empty').count(),
    vehicles: await schedule.locator('tbody tr.pb-group-row').count(),
    lines: await schedule.locator('tbody tr:not(.pb-group-row)').count(),
  };
  const expected = {
    stages: live === 0 ? 0 : LIVE_STAGES.length,
    deals: live,
    liveEmpty: live === 0 ? 1 : 0,
    moves,
    movesEmpty: moves === 0 ? 1 : 0,
    vehicles: report.schedule.length,
    lines: linesIn(report).length,
  };
  return { ok: isDeepStrictEqual(shown, expected), detail: JSON.stringify(shown) };
}
const issueSections = await sectionsShown(shownIssue.report);
check(
  'weekly report: the issue page lays out the pipeline (a row a stage, a row a live deal, the closes and passes or a line saying there were none) and the schedule (a heading row a vehicle, a row a position)',
  issueSections.ok,
  issueSections.detail,
);
await page.goto(`${origin}/#/reporting`);
const liveSections = await sectionsShown(liveOf('ops.one'));
check(
  "weekly report: the live page lays out ops.one's pipeline and schedule of investments the same way",
  liveSections.ok,
  liveSections.detail,
);
// Each reader is told how many of the positions they can read on the as-of date the issue holds,
// counted for them, and nothing says how many are on record (decision 0031, D29 as amended;
// SEC-5.3): ops.one, outside the wall, is told the opening issue holds all they can read, and a
// member of the wall, that it holds one fewer than they can read, and why.
await page.goto(`${origin}/#/reporting/issues/${shownIssue?.id}`);
const opsRecord = await page.getByTestId('weekly-issue-record').innerText();
const held = shownIssue?.positionsHeld;
const summaryRows = issueBook.sheets.find((sheet) => sheet.name === 'Summary')?.rows ?? [];
check(
  'weekly report: ops.one, outside the wall, is told the opening issue holds all the positions they can read, on its row and its page, and no answer, row, page or file of it says how many are on record (decision 0031, D29 as amended)',
  Number.isInteger(held) &&
    shownIssue?.positionsReadable === held &&
    !('positionsOnRecord' in shownIssue) &&
    !('positionsOnRecord' in (openingIssues[0] ?? {})) &&
    issueRowText.includes(`All ${held} you can read`) &&
    opsRecord.includes(`It holds all ${held} positions you can read as of `) &&
    ![issueRowText, opsRecord].some((text) => /of the|on record/.test(text)) &&
    !summaryRows.some((row) => row.some((cell) => /on record/i.test(String(cell)))) &&
    !pdfTexts.some((text) => /on record/i.test(text)),
  `${issueRowText.replace(/\s+/g, ' ')}; ${opsRecord.replace(/\s+/g, ' ')}`,
);
let wallMember;
let memberIssue;
for (const user of d.users.filter((u) => d.walls[0]?.memberUserIds.includes(u.id))) {
  const answer = await api(user.externalId, 'GET', `${ISSUES}/${shownIssue?.id}`);
  if (answer.status !== 200) continue;
  [wallMember, memberIssue] = [user, answer.json];
  break;
}
let memberRecord = '';
let memberRow = '';
if (wallMember !== undefined) {
  await switchTo(wallMember.externalId);
  await page.goto(`${origin}/#/reporting/issues/${shownIssue?.id}`);
  memberRecord = await page.getByTestId('weekly-issue-record').innerText();
  await page.goto(`${origin}/#/reporting`);
  await page.getByRole('table', { name: 'Issued reports' }).waitFor();
  memberRow = await page
    .getByRole('table', { name: 'Issued reports' })
    .getByRole('row')
    .nth(1)
    .innerText();
}
check(
  'weekly report: a member of the wall is told the opening issue, made outside it, holds one position fewer than they can read, in words on its row and its page, with why',
  wallMember !== undefined &&
    memberIssue?.positionsHeld === held &&
    memberIssue?.positionsReadable === held + 1 &&
    memberRow.includes(`${held} of the ${held + 1} you can read`) &&
    memberRecord.includes(`It holds ${held} of the ${held + 1} positions you can read as of `) &&
    memberRecord.includes('An issue holds the positions its issuer could read when it was issued.'),
  `${wallMember?.externalId}: ${memberRow.replace(/\s+/g, ' ')}; ${memberRecord.replace(/\s+/g, ' ')}`,
);
await switchTo(preparer);
await page.goto(`${origin}/#/reporting/packages`);
await page.getByRole('table', { name: 'Client packages' }).waitFor();
await page.getByTestId('packages-card').getByRole('button', { name: 'Start package' }).click();
const startForm = page.getByTestId('package-start-form');
await startForm.getByRole('combobox', { name: 'Client' }).click();
await page.getByRole('option', { name: packageCase.client.name, exact: true }).click();
await startForm.getByRole('combobox', { name: 'Basis' }).click();
await page.getByRole('option', { name: 'Gross', exact: true }).click();
await startForm.getByRole('combobox', { name: 'Label' }).click();
await page.getByRole('option', { name: 'Final', exact: true }).click();
const quarterChosen = await startForm.getByRole('combobox', { name: 'Quarter' }).innerText();
await startForm.getByRole('button', { name: 'Start package' }).click();
await page.waitForURL(/#\/reporting\/packages\/[0-9a-f-]{36}$/);
const packageHash = new URL(page.url()).hash.slice(1);
const packageId = packageHash.split('/').pop();
await page.getByTestId('package-gate').waitFor();
const draftPackage = await packageOf(preparer, packageId);
check(
  'packages: investor relations starts a final package from the list; it opens as a Draft of the latest quarter with no figures',
  quarterChosen === quarterWords &&
    draftPackage?.state === 'Draft' &&
    draftPackage.periodEnd === quarterEnd &&
    draftPackage.asOf === fixtures.asOf &&
    draftPackage.label === 'final' &&
    draftPackage.content === null &&
    draftPackage.preparedBy.name === by(preparer).displayName &&
    (await page.getByTestId('package-checks').innerText()).includes('Not generated yet') &&
    (await page.getByTestId('package-positions').innerText()).includes('Not generated yet') &&
    (await packageActions.getByRole('button').allInnerTexts()).join() === 'Generate' &&
    (await packageActions.getByText('Simulated').isVisible()),
  `${quarterChosen}: ${draftPackage?.state} as of ${draftPackage?.asOf}`,
);

await packageActions.getByRole('button', { name: 'Generate' }).click();
await packageStatus.filter({ hasText: 'is now QA failed' }).waitFor();
const generatedPackage = await packageOf(preparer, packageId);
const packageFindings = generatedPackage?.findings ?? [];
const failedFindings = packageFindings.filter((f) => !f.passed);
check(
  'packages: Generate fails the gate on the position with no start mark, which also does not tie to the opening release, and on the final label over the stale mark',
  generatedPackage?.state === 'QAFailed' &&
    generatedPackage.rowVersion === draftPackage.rowVersion + 2 &&
    isDeepStrictEqual(failedFindings.map(findingKey).sort(), [
      'QA-LBL-01 status',
      `QA-QTD-01 ${breakRef}`,
      `QA-RF-01 ${breakRef}`,
      `QA-SIGN-01 ${breakRef}`,
      `QA-TIE-01 ${breakRef}`,
    ]) &&
    (await packageStatus.innerText()) ===
      `${packageWords} is now QA failed: 5 of ${packageFindings.length} checks failed in run 1 ${SIMULATED}`,
  await packageStatus.innerText(),
);
check(
  'packages: the findings are exactly what the report engine finds on the content the package shows',
  generatedPackage?.content !== null &&
    packageFindings.length > 0 &&
    isDeepStrictEqual(
      asEngine(packageFindings),
      asEngine(
        runReportQa(generatedPackage.content, {
          toleranceUsd: String(definitions.rollForwardToleranceUsd),
          moversCount: definitions.reporting.weeklyMoversCount,
        }),
      ),
    ),
  `${packageFindings.length} findings`,
);
const breakLine = generatedPackage?.content?.lines?.find((l) => l.ref === breakRef);
const staleLine = generatedPackage?.content?.lines?.find((l) => l.ref === staleRef);
const labelCells = await checkCells(
  'Preliminary or final, gross or net',
  'Preliminary or final label',
);
const startCells = await checkCells(
  'Quarter starts from the prior locked mark',
  `${breakRef} ${breakCompany}`,
);
const checksCard = await page.getByTestId('package-checks').innerText();
check(
  'packages: the failed checks show what each expected and found, in words, with no rule code and no identifier',
  (await page.getByRole('table', { name: 'Checks' }).locator('tbody tr').count()) === 5 &&
    labelCells[0] === 'Failed' &&
    labelCells[3] === 'Preliminary' &&
    labelCells[4] === 'Final' &&
    startCells[0] === 'Failed' &&
    startCells[3] === '-' &&
    startCells[4] === '-' &&
    !/QA-[A-Z]+-\d+/.test(checksCard) &&
    !/[0-9a-f]{8}-[0-9a-f]{4}-/.test(checksCard),
  `label ${labelCells.slice(3, 5).join(' / ')}; start ${startCells.slice(3, 5).join(' / ')}`,
);
const breakRow = page
  .getByTestId('package-positions')
  .getByRole('row')
  .filter({ hasText: breakRef });
const NO_START = 'Not calculable: no locked mark at the start of the quarter';
check(
  'packages: the line with no start mark shows no begin NAV and no gain, each saying why, never a zero',
  breakLine?.beginNav === null &&
    breakLine.gainLoss === null &&
    breakLine.endNav !== null &&
    (await breakRow.getByRole('cell').nth(0).getAttribute('title')) === NO_START &&
    (await breakRow.getByRole('cell').nth(3).getAttribute('title')) === NO_START &&
    (await breakRow.getByRole('cell').nth(0).innerText()).trim().startsWith('-') &&
    (await breakRow.getByRole('cell').nth(4).innerText()) === moneyM(breakLine.endNav),
  oneLine(await breakRow.innerText()),
);
// The page names the mark by the day it is dated; the quarter it reports for is what makes it stale.
const staleMarkWords = new Date(`${staleLine?.endNavMarkDate}T00:00:00Z`).toLocaleDateString(
  'en-US',
  { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' },
);
check(
  'packages: the stale position is carried at its last Locked mark and footnoted with that mark',
  staleLine?.endNavPeriodEnd < quarterEnd &&
    typeof staleLine?.endNavMarkDate === 'string' &&
    generatedPackage.content.footnotes.some((n) => n.ref === staleRef) &&
    (await page.getByTestId('package-footnotes').innerText()).includes(
      `Carried at the mark of ${staleMarkWords}, rolled forward for cash flows since.`,
    ) &&
    (await page.getByTestId('package-positions').innerText()).includes(
      `Rolled forward from ${staleMarkWords}`,
    ),
  oneLine(await page.getByTestId('package-footnotes').innerText()),
);
// What the gate refuses while the checks fail, in the API's own statuses.
const earlySubmit = await packageCommand(preparer, packageId, { command: 'submit' });
const ownOverride = await packageCommand(preparer, packageId, {
  command: 'overrideQa',
  reason: 'probe: not an approver',
});
const staleOverride = await packageCommand(
  'head.one',
  packageId,
  { command: 'overrideQa', reason: 'probe: a stale page' },
  { 'if-match': `"${draftPackage.rowVersion}"` },
);
const outsiderIr = d.users.find(
  (u) => u.roles.includes('investor_relations') && !u.clientIds.includes(packageCase.client.id),
);
const unseenPackage = await api(outsiderIr.externalId, 'GET', `${PACKAGES}/${packageId}`);
check(
  'packages: no Submit while the checks fail, no override by investor relations, none from a stale page, and no package for another client',
  (await packageActions.getByRole('button', { name: 'Submit' }).count()) === 0 &&
    (await packageActions.getByRole('button', { name: 'Override QA' }).isDisabled()) &&
    earlySubmit.status === 409 &&
    ownOverride.status === 403 &&
    staleOverride.status === 412 &&
    unseenPackage.status === 404 &&
    (await packageOf(preparer, packageId))?.rowVersion === generatedPackage.rowVersion,
  `submit ${earlySubmit.status}, override ${ownOverride.status}, stale ${staleOverride.status}, other client ${unseenPackage.status}`,
);

const overrideReason = 'probe: the breaks are disclosed in the cover letter';
await switchTo('head.one');
await page.goto(`${origin}/#${packageHash}`);
await packageActions.getByRole('button', { name: 'Override QA' }).click();
const overrideDialog = page.getByRole('dialog');
const overrideSubject = await overrideDialog.innerText();
await overrideDialog.getByRole('textbox', { name: /Reason/ }).fill(overrideReason);
await overrideDialog.getByRole('button', { name: 'Override QA' }).click();
await packageStatus.filter({ hasText: 'overridden' }).waitFor();
const overriddenPackage = await packageOf('head.one', packageId);
check(
  'packages: an approver overrides the failed checks with a reason, recorded against each with their name',
  overrideSubject.includes(
    'The reason is recorded against all 5 failed checks of this run, with your name.',
  ) &&
    overriddenPackage?.state === 'QAPassed' &&
    overriddenPackage.qa.overridden === 5 &&
    overriddenPackage.findings
      .filter((f) => !f.passed)
      .every(
        (f) =>
          f.override?.reason === overrideReason &&
          f.override.approver.name === by('head.one').displayName,
      ) &&
    isDeepStrictEqual(overriddenPackage.content, generatedPackage.content) &&
    (await packageStatus.innerText()) ===
      `${packageWords} is now QA passed: 5 failed checks overridden ${SIMULATED}` &&
    (await page.getByTestId('package-override').innerText()).includes(`Reason: ${overrideReason}`),
  await packageStatus.innerText(),
);

// The review copies (decision 0031, D19): until the approval the Files card lists a review copy
// of each file the package will have, made when it is asked for from the stored content with the
// review lock, and never kept. Read back, it is the file the approval will keep with the words
// below where the hash goes and no approval date.
const REVIEW_WORDS = 'Review copy, not approved';
const filesCard = page.getByTestId('package-files');
const listedFiles = filesCard.getByTestId('package-file');
const reviewCopies = overriddenPackage?.reviewCopies ?? [];
const reviewWorkbook = reviewCopies[0];
const reviewPath = `${PACKAGES}/${packageId}/files/${reviewWorkbook?.code}/review`;
const keptPath = `${PACKAGES}/${packageId}/files/${reviewWorkbook?.code}`;
await filesCard.getByTestId('package-file-review').first().waitFor();
const reviewAnswer = await fileOf('head.one', reviewPath, WORKBOOK);
const { sheets: reviewSheets, problem: reviewProblem } = await sheetsOf(reviewAnswer.bytes);
const reviewCover = (label) => rowsOf(reviewSheets, 'Cover').find((r) => r[0] === label)?.[1];
const keptTooEarly = await fileOf('head.one', keptPath, WORKBOOK);
check(
  'packages: at QA passed the Files card lists a review copy of each file the package will have, each marked as not approved, and the review route answers the workbook under a name that says review, with every figure the package stores, the review words where the hash goes and no approval date; nothing is kept',
  overriddenPackage?.files.length === 0 &&
    reviewCopies.length >= 3 &&
    reviewWorkbook.format === 'xlsx' &&
    reviewWorkbook.vehicleRef === null &&
    reviewCopies[1].format === 'pptx' &&
    reviewCopies.slice(2).every((c) => c.format === 'docx' && c.vehicleRef !== null) &&
    reviewCopies.every((c) => c.fileName.endsWith(`-review.${c.format}`)) &&
    (await listedFiles.count()) === reviewCopies.length &&
    isDeepStrictEqual(
      await filesCard.getByTestId('package-file-review').allInnerTexts(),
      reviewCopies.map(() => REVIEW_WORDS),
    ) &&
    (await filesCard.getByTestId('package-file-hash').count()) === 0 &&
    reviewAnswer.status === 200 &&
    reviewAnswer.simulated &&
    reviewAnswer.mediaType === WORKBOOK &&
    reviewAnswer.disposition === `attachment; filename="${reviewWorkbook.fileName}"` &&
    reviewProblem === '' &&
    wrongFiguresOf(overriddenPackage.content, reviewSheets).length === 0 &&
    reviewCover('Content hash (SHA-256)') === REVIEW_WORDS &&
    reviewCover('Approved on') === missingValue &&
    !reviewSheets.some((s) => s.rows.some((r) => r.some((cell) => /[0-9a-f]{64}/.test(cell)))) &&
    keptTooEarly.status === 404 &&
    (await packageOf('head.one', packageId))?.files.length === 0,
  `${reviewCopies.map((c) => c.fileName).join(', ')}; review ${reviewAnswer.status}, kept ${keptTooEarly.status}; ${reviewProblem}`,
);
await listedFiles.first().getByRole('button', { name: 'Look inside' }).click();
const reviewInside = listedFiles.first().getByTestId('file-inside');
await reviewInside.waitFor();
const reviewTabs = await reviewInside.getByRole('tab').allInnerTexts();
await reviewInside.getByRole('tab', { name: 'Cover' }).click();
const reviewCoverShown = await reviewInside.getByRole('tabpanel').innerText();
check(
  'packages: Look inside a review copy draws the sheets of the review route on the page, its cover with the review words and no hash',
  isDeepStrictEqual(
    reviewTabs,
    reviewSheets.map((s) => s.name),
  ) &&
    reviewCoverShown.includes(REVIEW_WORDS) &&
    !/[0-9a-f]{64}/.test(reviewCoverShown),
  `${reviewTabs.join(', ')}; ${oneLine(reviewCoverShown)}`,
);

await switchTo(preparer);
await page.goto(`${origin}/#${packageHash}`);
await packageActions.getByRole('button', { name: 'Submit' }).click();
await packageStatus.filter({ hasText: 'is now In review' }).waitFor();
const preparerApproves = await packageCommand(preparer, packageId, { command: 'approve' });
// At In review investor relations reads the same review copy: the same content, the same lock.
const reviewInReview = await fileOf(preparer, reviewPath, WORKBOOK);
await switchTo('head.one');
await page.goto(`${origin}/#${packageHash}`);
await filesCard.getByTestId('package-file-review').first().waitFor();
check(
  'packages: at In review the Files card still lists the review copies, and the review route answers the same bytes as at QA passed, to investor relations as to the approver',
  reviewInReview.status === 200 &&
    Buffer.compare(reviewInReview.bytes, reviewAnswer.bytes) === 0 &&
    (await filesCard.getByTestId('package-file-review').count()) === reviewCopies.length,
  `${reviewInReview.status}; ${reviewInReview.bytes.length} bytes against ${reviewAnswer.bytes.length}`,
);
await packageActions.getByRole('button', { name: 'Approve' }).click();
await packageStatus.filter({ hasText: 'is now Approved' }).waitFor();
const approvedPackage = await packageOf('head.one', packageId);
const hashShown = await page.getByTestId('package-hash').innerText();
check(
  'packages: submitted by investor relations and approved by an approver; the hash is the SHA-256 of the content shown, in full on the page',
  preparerApproves.status === 403 &&
    approvedPackage?.state === 'Approved' &&
    approvedPackage.reviewer?.name === by('head.one').displayName &&
    approvedPackage.contentHash === sha256(canonicalJson(approvedPackage.content)) &&
    isDeepStrictEqual(approvedPackage.content, generatedPackage.content) &&
    hashShown.includes('Content hash (SHA-256)') &&
    hashShown.includes(approvedPackage.contentHash),
  `${approvedPackage?.state}; ${approvedPackage?.contentHash}`,
);

// The file of the approval (decision 0031): the route's bytes as the page lists them, read back
// with the product's own reader, every figure the stored content's own string, and Look inside.
const packageFile = approvedPackage?.files?.[0];
const fileAnswer = await fileOf(
  'head.one',
  `${PACKAGES}/${packageId}/files/${packageFile?.code}`,
  WORKBOOK,
);
const fileHash = createHash('sha256').update(fileAnswer.bytes).digest('hex');
check(
  'packages: the file route answers the workbook the approval kept, under its name, with the size and SHA-256 the package lists, inside reporting.fileMaxBytes',
  approvedPackage?.files?.[0]?.vehicleRef === null &&
    approvedPackage.files[1]?.format === 'pptx' &&
    approvedPackage.files[1].vehicleRef === null &&
    approvedPackage.files.slice(2).every((f) => f.format === 'docx' && f.vehicleRef !== null) &&
    fileAnswer.status === 200 &&
    fileAnswer.simulated &&
    fileAnswer.mediaType === WORKBOOK &&
    fileAnswer.disposition === `attachment; filename="${packageFile.fileName}"` &&
    fileAnswer.bytes.length === packageFile.bytes &&
    fileHash === packageFile.sha256 &&
    Number.isInteger(definitions.reporting.fileMaxBytes) &&
    fileAnswer.bytes.length <= definitions.reporting.fileMaxBytes,
  `${fileAnswer.status}; ${fileAnswer.bytes.length} bytes of ${definitions.reporting.fileMaxBytes}; ${fileHash}`,
);
const { sheets: fileSheets, problem: fileProblem } = await sheetsOf(fileAnswer.bytes);
const sheetRows = (name) => rowsOf(fileSheets, name);
const fileContent = approvedPackage?.content;
const wrongFigures = wrongFiguresOf(fileContent, fileSheets);
const coverOf = (label) => sheetRows('Cover').find((r) => r[0] === label)?.[1];
check(
  'packages: the file reads back with every figure the string the package stores (a figure not on record as the placeholder), one row per position, and the hash of the content on its cover',
  fileProblem === '' &&
    (fileContent?.lines.length ?? 0) > 0 &&
    sheetRows('Positions').length === fileContent.lines.length + 1 &&
    sheetRows('Client share').length === fileContent.clientLines.length + 1 &&
    wrongFigures.length === 0 &&
    // The break position has no begin NAV: the file says so and never writes a zero.
    fileContent.lines.some((l) => l.beginNav === null) &&
    coverOf('Client') === packageCase.client.name &&
    coverOf('Content hash (SHA-256)') === approvedPackage.contentHash,
  fileProblem !== ''
    ? fileProblem
    : `${fileSheets.map((s) => `${s.name} ${s.rows.length}`).join(', ')}; wrong: ${oneLine(JSON.stringify(wrongFigures.slice(0, 2)))}`,
);
// The workbook is the first file listed; the deck and the documents of the vehicles follow it.
await filesCard.getByRole('button', { name: 'Look inside' }).first().click();
const fileInside = filesCard.getByTestId('file-inside');
await fileInside.waitFor();
const sheetTabs = await fileInside.getByRole('tab').allInnerTexts();
await fileInside.getByRole('tab', { name: 'Positions' }).click();
const insideRows = await fileInside
  .getByRole('tabpanel')
  .locator('tbody tr')
  .evaluateAll((rows) =>
    rows.map((row) => [...row.querySelectorAll('td')].map((cell) => cell.textContent ?? '')),
  );
check(
  'packages: Look inside shows a tab per sheet and the cells of the same bytes, on the page, with no download',
  isDeepStrictEqual(
    sheetTabs,
    fileSheets.map((s) => s.name),
  ) &&
    sheetTabs.length > 0 &&
    isDeepStrictEqual(
      insideRows.map((row) => row.filter((cell) => cell !== '')),
      sheetRows('Positions').map((row) => row.filter((cell) => cell !== '')),
    ),
  `${sheetTabs.join(', ')}; ${insideRows.length} rows`,
);

// Send back (decision 0031, D18): an approver who finds the approved package wrong sends it back
// to Draft with a reason, in the dialog an override uses. The files of that approval stay as
// records and are no longer listed or served; the reason stays in the package's history.
const sendBackReason = 'probe: the cover letter is to be redone';
const reviewWhenApproved = await fileOf('head.one', reviewPath, WORKBOOK);
await packageActions.getByRole('button', { name: 'Send back' }).click();
const sendBackDialog = page.getByRole('dialog');
const sendBackSubject = await sendBackDialog.innerText();
await sendBackDialog.getByRole('textbox', { name: /Reason/ }).fill(sendBackReason);
await sendBackDialog.getByRole('button', { name: 'Send back' }).click();
await packageStatus.filter({ hasText: 'is now Draft' }).waitFor();
const sentBackPackage = await packageOf('head.one', packageId);
const sentBackTable = page.getByRole('table', { name: 'Sent back' });
await sentBackTable.waitFor();
const oldFile = await fileOf('head.one', keptPath, WORKBOOK);
const reviewWhenDraft = await fileOf('head.one', reviewPath, WORKBOOK);
check(
  'packages: an approver sends the approved package back to Draft with a reason; the reason is in its history with their name and the step, the files of that approval are gone from the Files card and the file route, and there is no review copy until it is QA passed again',
  (approvedPackage?.reviewCopies?.length ?? -1) === 0 &&
    reviewWhenApproved.status === 422 &&
    sendBackSubject.includes(
      'The files of this approval are kept as records and can no longer be downloaded.',
    ) &&
    sentBackPackage?.state === 'Draft' &&
    sentBackPackage.contentHash === null &&
    sentBackPackage.reviewer === null &&
    sentBackPackage.files.length === 0 &&
    sentBackPackage.reviewCopies.length === 0 &&
    isDeepStrictEqual(
      sentBackPackage.sendBacks.map((b) => [b.by.name, b.from, b.reason]),
      [[by('head.one').displayName, 'Approved', sendBackReason]],
    ) &&
    (await sentBackTable.innerText()).includes(sendBackReason) &&
    (await sentBackTable.innerText()).includes(by('head.one').displayName) &&
    (await listedFiles.count()) === 0 &&
    oldFile.status === 404 &&
    reviewWhenDraft.status === 422,
  `${sentBackPackage?.state}; old file ${oldFile.status}; review copy ${reviewWhenApproved.status} then ${reviewWhenDraft.status}`,
);

// Generated, overridden, submitted and approved again: the new approval keeps its own files.
await switchTo(preparer);
await page.goto(`${origin}/#${packageHash}`);
await packageActions.getByRole('button', { name: 'Generate' }).click();
await packageStatus.filter({ hasText: 'is now QA failed' }).waitFor();
const overrideAgain = await packageCommand('head.one', packageId, {
  command: 'overrideQa',
  reason: overrideReason,
});
const submitAgain = await packageCommand(preparer, packageId, { command: 'submit' });
await switchTo('head.one');
await page.goto(`${origin}/#${packageHash}`);
await packageActions.getByRole('button', { name: 'Approve' }).click();
await packageStatus.filter({ hasText: 'is now Approved' }).waitFor();
await listedFiles.first().waitFor();
const approvedAgain = await packageOf('head.one', packageId);
const fileAgain = await fileOf('head.one', keptPath, WORKBOOK);
check(
  'packages: generated, overridden, submitted and approved again, the package lists the files of the new approval, of the same content under the same hash, and the send back stays in its history',
  overrideAgain.status === 200 &&
    submitAgain.status === 200 &&
    approvedAgain?.state === 'Approved' &&
    approvedAgain.contentHash === approvedPackage.contentHash &&
    isDeepStrictEqual(
      approvedAgain.files.map((f) => f.fileName),
      approvedPackage.files.map((f) => f.fileName),
    ) &&
    (await listedFiles.count()) === approvedAgain.files.length &&
    (await filesCard.getByTestId('package-file-review').count()) === 0 &&
    approvedAgain.sendBacks.length === 1 &&
    (await sentBackTable.innerText()).includes(sendBackReason) &&
    fileAgain.status === 200 &&
    createHash('sha256').update(fileAgain.bytes).digest('hex') === approvedAgain.files[0].sha256,
  `override ${overrideAgain.status}, submit ${submitAgain.status}; ${approvedAgain?.state}; file ${fileAgain.status}`,
);

await switchTo(preparer);
await page.goto(`${origin}/#${packageHash}`);
await packageActions.getByRole('button', { name: 'Release' }).click();
await packageStatus.filter({ hasText: 'is now Released' }).waitFor();
const releasedPackage = await packageOf(preparer, packageId);
const lateRegenerate = await packageCommand(preparer, packageId, { command: 'regenerate' });
const startBody = {
  clientId: packageCase.client.id,
  periodEnd: quarterEnd,
  basis: 'gross',
  label: 'final',
};
const unexplainedVersion = await api(preparer, 'POST', PACKAGES, startBody);
check(
  'packages: released by investor relations, the page is read only, nothing leaves Released and a new version needs a reason',
  releasedPackage?.state === 'Released' &&
    releasedPackage.releasedBy?.name === by(preparer).displayName &&
    releasedPackage.contentHash === approvedPackage.contentHash &&
    (await packageActions.count()) === 0 &&
    // What was sent back can still be taken away, and nothing else is offered there.
    isDeepStrictEqual(await page.getByTestId('package-gate').getByRole('button').allInnerTexts(), [
      'Download',
    ]) &&
    (await page.getByTestId('package-next').innerText()).includes(
      'Released packages are read only.',
    ) &&
    lateRegenerate.status === 409 &&
    unexplainedVersion.status === 422,
  `${releasedPackage?.state}; regenerate ${lateRegenerate.status}; start again ${unexplainedVersion.status}`,
);
// The distribution log (decision 0031 D27, S30): investor relations of the client record in the
// session, through the card, that a kept file was sent; the package lists it with the version and
// the hash of the file it names, and the shared rule refuses a day after the session's clock.
const distributionsCard = page.getByTestId('package-distributions');
await distributionsCard.getByRole('button', { name: 'Record a distribution' }).click();
const distributionForm = page.getByTestId('package-distribution-form');
await distributionForm.getByRole('combobox', { name: 'File' }).click();
await page.getByRole('option').first().click();
await distributionForm.getByRole('textbox', { name: 'Sent to' }).fill('Avery Lindqvist');
await distributionForm.getByRole('button', { name: 'Record', exact: true }).click();
await packageStatus.filter({ hasText: 'was recorded as sent on' }).waitFor();
const listedDistribution = distributionsCard.getByTestId('package-distribution');
await listedDistribution.waitFor();
const distributed = await packageOf(preparer, packageId);
const sentRecord = distributed?.distributions?.[0];
const sentFile = distributed?.files?.find(
  (f) => f.code === sentRecord?.code && f.vehicleRef === sentRecord?.vehicleRef,
);
const lateRecord = await api(preparer, 'POST', `${PACKAGES}/${packageId}/distributions`, {
  code: sentRecord?.code ?? '',
  recipient: 'Rowan Castellanos',
  sentOn: '2999-01-01',
});
check(
  'packages: investor relations of the client record through the card that a kept file was sent, the package lists it with the version and hash of that file, and a day after today is refused',
  distributed?.distributions?.length === 1 &&
    sentRecord?.recipient === 'Avery Lindqvist' &&
    sentRecord.version === distributed.version &&
    sentFile !== undefined &&
    sentRecord.sha256 === sentFile.sha256 &&
    sentRecord.recordedBy.name === by(preparer).displayName &&
    (await listedDistribution.innerText()).includes('Avery Lindqvist') &&
    (await distributionForm.count()) === 0 &&
    !(await packageStatus.innerText()).includes('Avery Lindqvist') &&
    lateRecord.status === 422 &&
    String(lateRecord.json?.detail ?? '').includes('is after today'),
  `${distributed?.distributions?.length} listed; late ${lateRecord.status} ${oneLine(String(lateRecord.json?.detail ?? ''))}`,
);
// The way to the corrected version: a link on the released package, for whoever may start one.
await page.getByTestId('package-correct').getByRole('link').click();
await startForm.getByRole('textbox', { name: 'Reason for the new version' }).waitFor();
check(
  'packages: a released package links investor relations to the start of its corrected version, with its client, quarter and basis filled in',
  new URL(page.url()).hash === `#/reporting/packages?correct=${packageId}` &&
    (await startForm.getByRole('combobox', { name: 'Client' }).innerText()) ===
      packageCase.client.name &&
    (await startForm.getByRole('combobox', { name: 'Quarter' }).innerText()) === quarterChosen &&
    (await startForm.getByRole('combobox', { name: 'Basis' }).innerText()) === 'Gross' &&
    // The packages of the list can be taken away meanwhile, and no other is started.
    isDeepStrictEqual(await page.getByTestId('packages-card').getByRole('button').allInnerTexts(), [
      'Download',
    ]),
  oneLine(await startForm.innerText()),
);
await startForm.getByRole('button', { name: 'Cancel' }).click();
await page.goto(`${origin}/#/reporting/packages`);
const packageListRow = page
  .getByRole('table', { name: 'Client packages' })
  .getByRole('row')
  .filter({ hasText: packageCase.client.name })
  // The opening package is the same client's: the journey's own is the latest quarter's.
  .filter({ hasText: quarterWords });
await packageListRow.waitFor();
check(
  'packages: the list shows the package Released, its checks as failed and overridden',
  (await packageListRow.innerText()).includes('Released') &&
    (await packageListRow.innerText()).includes('5 failed, overridden') &&
    (await page.getByTestId('package-count').innerText()).includes(
      'every package you can see is released',
    ),
  oneLine(await packageListRow.innerText()),
);
// Who else opens the package: the other investor relations user finds none, a viewer is told
// whom packages are for, and the deal team reads the released package with nothing to press.
await switchTo(outsiderIr.externalId);
await page.goto(`${origin}/#${packageHash}`);
await page.getByText('Package not found').waitFor();
await switchTo('viewer.one');
await page.goto(`${origin}/#${packageHash}`);
await page.getByTestId('package-unavailable').waitFor();
const viewerPackage = await page.getByTestId('package-unavailable').innerText();
await switchTo('deal.one');
await page.goto(`${origin}/#${packageHash}`);
await page.getByTestId('package-hash').waitFor();
check(
  'packages: not found for investor relations of another client, not visible to a viewer, read only for the deal team, who read the distribution log and record nothing',
  viewerPackage.includes('not visible to your role') &&
    (await page.getByTestId('package-banner').innerText()).includes('Released') &&
    (await packageActions.count()) === 0 &&
    (await page.getByTestId('package-correct').count()) === 0 &&
    (await page.getByTestId('package-distribution').count()) === 1 &&
    (await page.getByRole('button', { name: 'Record a distribution' }).count()) === 0,
  oneLine(viewerPackage),
);
// ---- The disclosure library (decision 0031, S28): the page lists it, and a version is written,
// approved and retired in the session by the same rules as the API ----
const LIBRARY = '/api/v1/disclosures';
const classificationOf = async (who) =>
  ((await api(who, 'GET', LIBRARY)).json?.codes ?? []).find((c) => c.code === 'classification')
    ?.versions ?? [];
const referenceWording = (await classificationOf(preparer))[0]?.text ?? '';
await switchTo(preparer);
await page.goto(`${origin}/#/reporting/disclosures`);
const classificationCard = page.getByTestId('disclosure-classification');
const libraryStatus = page.getByTestId('disclosure-action-status');
await classificationCard.waitFor();
await settle();
check(
  'disclosures: the library lists each code with its version, origin and wording in full, and the page promises nothing still to come',
  (await page.locator('[data-testid^="disclosure-"][data-testid$="-v1"]').count()) === 6 &&
    referenceWording !== '' &&
    (await classificationCard.innerText()).includes(referenceWording) &&
    (await classificationCard.innerText()).includes('Reference wording') &&
    (await page.getByTestId('disclosures-to-come').count()) === 0 &&
    (await page.getByText('Not built yet').count()) === 0 &&
    (await classificationCard.getByRole('button').count()) === 0,
  oneLine(await classificationCard.innerText()),
);
await page.getByRole('button', { name: 'Write a new version' }).click();
const writeForm = page.getByTestId('disclosure-write-form');
await writeForm.getByRole('combobox', { name: 'Code' }).click();
await page.getByRole('option', { name: 'Classification', exact: true }).click();
await writeForm
  .getByRole('textbox', { name: 'Wording' })
  .fill('Highly Confidential: prepared for the client named in this package, and for no one else.');
await writeForm.getByLabel('In effect from').fill('2025-01-01');
await writeForm.getByRole('button', { name: 'Save as a draft' }).click();
await libraryStatus.filter({ hasText: 'saved as a draft' }).waitFor();
await settle();
const writtenRow = page.getByTestId('disclosure-classification-v2');
check(
  'disclosures: investor relations write version 2 as a Draft in the session, which a viewer does not read and its author is offered no approval of',
  (await libraryStatus.innerText()).includes('Version 2 of Classification was saved as a draft') &&
    (await writtenRow.innerText()).includes('Draft') &&
    (await writtenRow.innerText()).includes(`Written by ${by(preparer).displayName}`) &&
    (await classificationCard.getByRole('button').count()) === 0 &&
    (await classificationOf('viewer.one')).length === 1,
  oneLine(await writtenRow.innerText()),
);
await switchTo('head.one');
await page.goto(`${origin}/#/reporting/disclosures`);
await writtenRow.waitFor();
await settle();
// While version 1 has no last day the page does not offer the approval: Approve is disabled and
// the sentence the session refuses it with sits under it, saying who does what next.
const HELD_APPROVAL =
  'Version 1 of this code has no last day, so it is in effect on Jan 1, 2025, the first day of this version, and a code has one version in effect on any day. An approver can retire version 1 with a last day before Jan 1, 2025. This version can be approved after that.';
const heldApprove = classificationCard.getByRole('button', {
  name: 'Approve version 2 of Classification',
});
const heldShown = await page.getByTestId('disclosure-classification-v2-held').innerText();
const heldOff =
  (await heldApprove.isDisabled()) && (await heldApprove.getAttribute('title')) === HELD_APPROVAL;
const heldVersion = (await classificationOf('head.one')).find((v) => v.version === 2);
const refusedFirst = await api(
  'head.one',
  'POST',
  `${LIBRARY}/${heldVersion?.id}/commands`,
  { command: 'approve' },
  { 'if-match': `"${heldVersion?.rowVersion}"` },
);
await classificationCard
  .getByRole('button', { name: 'Retire version 1 of Classification' })
  .click();
const retireDialog = page.getByRole('dialog', { name: 'Retire version 1 of Classification' });
const offeredEnd = await retireDialog.getByLabel('Last day in effect').inputValue();
await retireDialog.getByRole('button', { name: 'Retire version' }).click();
await libraryStatus.filter({ hasText: 'was retired' }).waitFor();
const retiredSaid = await libraryStatus.innerText();
await settle();
await classificationCard
  .getByRole('button', { name: 'Approve version 2 of Classification' })
  .click();
await libraryStatus.filter({ hasText: 'was approved' }).waitFor();
const approvedSaid = await libraryStatus.innerText();
await settle();
check(
  'disclosures: while version 1 has no last day the approver is not offered the approval and reads why and who does what next, in the sentence the session refuses it with; they retire version 1 on the day the dialog offers and approve version 2, in the session',
  heldShown === HELD_APPROVAL &&
    heldOff &&
    refusedFirst.status === 422 &&
    refusedFirst.json?.detail === `disclosure: ${HELD_APPROVAL}` &&
    offeredEnd === '2024-12-31' &&
    retiredSaid.includes(
      'Version 1 of Classification was retired: its last day in effect is Dec 31, 2024.',
    ) &&
    approvedSaid.includes(
      'Version 2 of Classification was approved: it is in effect from Jan 1, 2025.',
    ) &&
    (await writtenRow.innerText()).includes(`Approved by ${by('head.one').displayName}`) &&
    isDeepStrictEqual(
      (await classificationOf('head.one')).map((v) => [
        v.version,
        v.state,
        v.effectiveFrom,
        v.effectiveTo,
      ]),
      [
        [2, 'Approved', '2025-01-01', null],
        [1, 'Retired', '2000-01-01', '2024-12-31'],
      ],
    ),
  `${oneLine(heldShown)}; refused ${refusedFirst.status}; ${offeredEnd}; ${oneLine(approvedSaid)}`,
);
// ---- The approved statistics (decision 0031, S29): the section lists the seeded statistic,
// investor relations propose one as of the quarter end, an approver approves it, and the next
// generation cites it (the corrected version of the realization boxes below, generated after
// the approval), in the session by the same rules as the API ----
const STATISTICS = '/api/v1/approved-statistics';
const registerOf = async (who) => (await api(who, 'GET', STATISTICS)).json?.statistics ?? [];
const statisticsSection = page.getByTestId('statistics');
const [seededStatistic] = await registerOf(preparer);
const seededRow = statisticsSection.getByTestId(`statistic-${seededStatistic?.id}`);
await switchTo(preparer);
await page.goto(`${origin}/#/reporting/disclosures`);
await seededRow.waitFor();
await settle();
const seededText = await seededRow.innerText();
check(
  'statistics: the section lists the seeded statistic with its value, as-of date, state, people and expiry, and offers investor relations a proposal and nothing else',
  (await registerOf(preparer)).length === 1 &&
    seededStatistic.state === 'Approved' &&
    [
      'Co-investments completed',
      seededStatistic.value,
      'As of Mar 31, 2025',
      `Proposed by ${by('ir.one').displayName}`,
      `Approved by ${by('head.one').displayName}`,
      'Expires Jun 30, 2030',
    ].every((words) => seededText.includes(words)) &&
    (await seededRow.getByRole('button').count()) === 0 &&
    (await statisticsSection.getByRole('button').allInnerTexts()).join() ===
      'Propose a statistic' &&
    (await api('viewer.one', 'GET', STATISTICS)).status === 404,
  oneLine(seededText),
);
// The form offers only quarter ends that have ended, and the latest is the seeded statistic's
// own: an approver withdraws it, so investor relations propose it again (as the packages
// journey does).
const seededWithdrawn = await api(
  'head.one',
  'POST',
  `${STATISTICS}/${seededStatistic.id}/commands`,
  {
    command: 'withdraw',
    reason: 'probe: proposed again by the probe',
  },
);
const statisticAsOf = seededStatistic.asOf;
await page.goto(`${origin}/#/reporting/disclosures`);
await seededRow.waitFor();
await settle();
await statisticsSection.getByRole('button', { name: 'Propose a statistic' }).click();
const proposeForm = page.getByTestId('statistic-propose-form');
const offeredAsOf = await proposeForm.getByRole('combobox', { name: 'As of' }).innerText();
const offeredExpiry = await proposeForm.getByLabel('Expires').inputValue();
await proposeForm.getByRole('button', { name: 'Propose' }).click();
await libraryStatus.filter({ hasText: 'was proposed' }).waitFor();
const proposedSaid = await libraryStatus.innerText();
const proposedStatistic = (await registerOf(preparer)).find((x) => x.state === 'Proposed');
const proposedRow = statisticsSection.getByTestId(`statistic-${proposedStatistic?.id}`);
await proposedRow.waitFor();
await settle();
// The rule's count at the statistic's quarter end, made here by hand from the dataset: the
// co-investments entered by then that no wall covers, on their own or through their sponsor.
const walledIds = new Set(
  d.walls.flatMap((w) =>
    w.records.filter((r) => ['investment', 'sponsor'].includes(r.entity)).map((r) => r.entityId),
  ),
);
const countedByHand = d.investments.filter(
  (i) =>
    i.dealType === 'deal_type.co_invest_equity' &&
    !walledIds.has(i.id) &&
    !walledIds.has(i.sponsorId) &&
    i.entryDate <= statisticAsOf,
).length;
check(
  'statistics: once the seeded one is withdrawn, investor relations propose one as of the latest quarter end that has ended, with the configured expiry; the session counts its value by the rule, and its proposer approves nothing',
  seededWithdrawn.status === 200 &&
    offeredAsOf === 'Mar 31, 2025' &&
    offeredExpiry === addDays(asOf, definitions.reporting.statisticExpiryDays) &&
    proposedStatistic?.asOf === statisticAsOf &&
    proposedStatistic.expiresAt === offeredExpiry &&
    proposedStatistic.value === String(countedByHand) &&
    proposedSaid.includes(
      `Co-investments completed as of Mar 31, 2025 was proposed with the value ${countedByHand}.`,
    ) &&
    proposedStatistic.proposedBy.name === by(preparer).displayName &&
    (await proposedRow.getByRole('button').count()) === 0,
  `${offeredAsOf}; ${offeredExpiry}; ${oneLine(proposedSaid)}; by hand ${countedByHand}`,
);
await switchTo('head.one');
await page.goto(`${origin}/#/reporting/disclosures`);
await proposedRow.waitFor();
await settle();
await proposedRow
  .getByRole('button', { name: 'Approve Co-investments completed as of Mar 31, 2025' })
  .click();
await libraryStatus.filter({ hasText: 'was approved' }).waitFor();
const statisticApprovedSaid = await libraryStatus.innerText();
await settle();
// The row's words now, on this page: the next generation is the corrected version below.
const statisticApprovedRow = await proposedRow.innerText();
// ---- The realization boxes and their overrides (decision 0031, S24): on a corrected version of
// the journey's package, generation writes each position's box from the outlook on record;
// investor relations override one in the Overrides card with a value of the closed list and a
// reason, withdraw it and set it again; the session refuses what the API refuses; and only the
// next generation shows a change, never with its reason. Its first generation comes after the
// statistic's approval above, so it also cites that statistic (S29) ----
const boxReason = 'probe: a signed sale agreement was announced after the quarter end';
const corrected = await api(preparer, 'POST', PACKAGES, {
  ...startBody,
  correctionReason: 'probe: a corrected version for the realization boxes',
});
const boxedId = corrected.json?.id;
// A position the deal team may open, so the outlook it sets now is the box on record.
const boxRef = approvedPackage?.content?.lines?.find(
  (l) => d.investments.find((i) => i.investmentNumber === l.ref)?.id !== walledId,
)?.ref;
const boxInvestmentId = d.investments.find((i) => i.investmentNumber === boxRef)?.id;
const boxPath = `${PACKAGES}/${boxedId}/overrides/${encodeURIComponent(`realization:${boxRef}`)}`;
const overridesCard = page.getByTestId('package-overrides');
const boxesTable = overridesCard.getByRole('table', { name: 'Realization boxes' });
const boxRow = boxesTable.getByRole('row').filter({ hasText: boxRef });
const boxCells = () => boxRow.getByRole('cell').allInnerTexts();
const boxDialog = page.getByRole('dialog');
await switchTo(preparer);
await page.goto(`${origin}/#/reporting/packages/${boxedId}`);
await overridesCard.getByText('Not generated yet').waitFor();
const cardBeforeRun = await overridesCard.innerText();
const outlookForBox = await api(
  'deal.one',
  'PUT',
  `/api/v1/monitoring/outlook/${boxInvestmentId}`,
  { outlook: 'partial', horizonMonths: 12, note: null, reason: 'probe: a sale process started' },
);
await packageActions.getByRole('button', { name: 'Generate' }).click();
await packageStatus.filter({ hasText: 'version 2 is now QA failed' }).waitFor();
const boxedRun = await packageOf(preparer, boxedId);
const boxedLines = boxedRun?.content?.lines ?? [];
// The outlook on record of each position as investor relations read it, as generation reads it.
const onRecord = [];
for (const l of boxedLines) {
  const id = d.investments.find((i) => i.investmentNumber === l.ref)?.id;
  const answer = await api(preparer, 'GET', `/api/v1/monitoring/outlook/${id}`);
  onRecord.push(
    answer.status === 200 && typeof answer.json?.setAt === 'string'
      ? { value: answer.json.outlook, source: 'record' }
      : null,
  );
}
const firstCells = await boxCells();
check(
  'overrides: before the first generation the card says the boxes are those the generation finds; generated, each line holds the outlook on record as investor relations read it (none where there is none), and the card lists each position with its box and an Override button',
  corrected.status === 201 &&
    corrected.json?.version === 2 &&
    cardBeforeRun.includes('The boxes are those of the positions the generation finds') &&
    outlookForBox.status === 200 &&
    boxedRun?.state === 'QAFailed' &&
    boxedRun.content?.contentVersion === 5 &&
    boxedLines.length > 0 &&
    boxedLines.every((l, i) => isDeepStrictEqual(l.realization, onRecord[i])) &&
    isDeepStrictEqual(boxedLines.find((l) => l.ref === boxRef)?.realization, {
      value: 'partial',
      source: 'record',
    }) &&
    boxedRun.findings.some(
      (f) => f.rule === 'QA-OVR-01' && f.entityRef === 'package' && f.passed,
    ) &&
    (await boxesTable.locator('tbody tr').count()) === boxedLines.length &&
    (await overridesCard.getByRole('button', { name: /^Override, / }).count()) ===
      boxedLines.length &&
    isDeepStrictEqual(firstCells.slice(0, 4), ['Partial, outlook on record', 'None', '', '']),
  `${corrected.status} version ${corrected.json?.version}; ${onRecord.filter((b) => b !== null).length} of ${boxedLines.length} boxes on record; ${firstCells.join(' | ')}`,
);
const approvedStatisticNow = (await registerOf('head.one')).find(
  (x) => x.id === proposedStatistic?.id,
);
check(
  'statistics: an approver approves it in the session, and the next generation of a package for the quarter cites it',
  statisticApprovedSaid.includes(
    'Co-investments completed as of Mar 31, 2025 was approved. Reports cite it from that quarter end',
  ) &&
    statisticApprovedRow.includes(`Approved by ${by('head.one').displayName}`) &&
    approvedStatisticNow?.state === 'Approved' &&
    corrected.status === 201 &&
    boxedRun?.qa?.runNo === 1 &&
    isDeepStrictEqual(boxedRun.content?.statistics, [
      {
        id: approvedStatisticNow.id,
        name: 'co_investments_completed',
        value: approvedStatisticNow.value,
        unit: 'count',
        asOf: statisticAsOf,
        expiresAt: approvedStatisticNow.expiresAt,
      },
    ]),
  `${oneLine(statisticApprovedSaid)}; start ${corrected.status}, generated in run ${boxedRun?.qa?.runNo}; ${JSON.stringify(boxedRun?.content?.statistics)}`,
);

await boxRow.getByRole('button', { name: new RegExp(`^Override, ${boxRef} `) }).click();
const boxSubject = await boxDialog.innerText();
await boxDialog.getByRole('combobox', { name: /Realization/ }).click();
await page.getByRole('option', { name: 'Full', exact: true }).click();
await boxDialog.getByRole('textbox', { name: /Reason/ }).fill(boxReason);
await boxDialog.getByRole('button', { name: 'Override' }).click();
await packageStatus.filter({ hasText: 'the realization box shows Full from the next' }).waitFor();
await boxRow.getByText('from the next generation').waitFor();
const setPackage = await packageOf(preparer, boxedId);
const setCells = await boxCells();
check(
  'overrides: investor relations override the box with Full and a reason in the reason dialog; it is recorded with their name and listed in the change log, and the line keeps its box until the next generation, as the card says',
  boxSubject.includes(
    'the box shows Partial, the outlook on record when the package was generated',
  ) &&
    boxSubject.includes('no file shows it') &&
    (await packageStatus.innerText()).endsWith(`from the next generation ${SIMULATED}`) &&
    setPackage?.rowVersion === boxedRun.rowVersion + 1 &&
    isDeepStrictEqual(setPackage.content, boxedRun.content) &&
    isDeepStrictEqual(
      setPackage.overrides.map((o) => [o.elementId, o.value, o.reason, o.setBy.name, o.withdrawn]),
      [[`realization:${boxRef}`, 'full', boxReason, by(preparer).displayName, null]],
    ) &&
    setPackage.changeLog.some(
      (e) => e.override === 'set' && e.elementId === `realization:${boxRef}` && e.value === 'full',
    ) &&
    setCells[0] === 'Partial, outlook on record' &&
    setCells[1] === 'Full, from the next generation' &&
    setCells[2].startsWith(by(preparer).displayName) &&
    setCells[3] === boxReason &&
    (await overridesCard.innerText()).includes(
      'Until the package is generated again, its failed checks cannot be overridden and it cannot be submitted.',
    ),
  `${oneLine(await packageStatus.innerText())}; ${setCells.join(' | ')}`,
);

// What the session refuses, in the API's own statuses, and nothing changes.
const sendBox = (who, method, path, body, version = setPackage?.rowVersion) =>
  api(who, method, path, body, { 'if-match': `"${version}"` });
const setTwice = await sendBox(preparer, 'PUT', boxPath, { value: 'none', reason: 'probe: twice' });
const approverSets = await sendBox('head.one', 'PUT', boxPath, {
  value: 'none',
  reason: 'probe: an approver',
});
const outsiderSets = await sendBox(outsiderIr.externalId, 'PUT', boxPath, {
  value: 'none',
  reason: 'probe: another client',
});
const staleWithdraw = await sendBox(
  preparer,
  'DELETE',
  boxPath,
  { reason: 'probe: a stale page' },
  boxedRun?.rowVersion,
);
const offList = await sendBox(
  preparer,
  'PUT',
  `${PACKAGES}/${boxedId}/overrides/${encodeURIComponent(`realization:${breakRef}`)}`,
  { value: 'sometime', reason: 'probe: not on the closed list' },
);
const notHeld = await sendBox(
  preparer,
  'PUT',
  `${PACKAGES}/${boxedId}/overrides/${encodeURIComponent('realization:INV-9999')}`,
  { value: 'full', reason: 'probe: a position the package does not hold' },
);
const qaTooSoon = await packageCommand('head.one', boxedId, {
  command: 'overrideQa',
  reason: 'probe: before the next generation',
});
check(
  'overrides: a second override of the box, an approver, investor relations of another client, a stale page, a value off the closed list, a position the package does not hold, and the override of the failed checks before the next generation are each refused, and nothing changes',
  setTwice.status === 409 &&
    approverSets.status === 403 &&
    outsiderSets.status === 404 &&
    staleWithdraw.status === 412 &&
    offList.status === 422 &&
    notHeld.status === 422 &&
    qaTooSoon.status === 422 &&
    (await packageOf(preparer, boxedId))?.rowVersion === setPackage?.rowVersion,
  [setTwice, approverSets, outsiderSets, staleWithdraw, offList, notHeld, qaTooSoon]
    .map((r) => r.status)
    .join(', '),
);

// The approver's page does not offer the override of the failed checks while the box waits for
// the next generation: the command is disabled and the page says the sentence the session
// refuses it with, the box by its position and who generates the package again.
const boxCompany = setPackage?.content?.names?.lines?.[boxRef]?.company;
const HELD_OVERRIDE = `The override of the realization box of ${boxRef} ${boxCompany} was set or withdrawn after the package was last generated, so no file shows the change yet. Investor relations entitled to this client must generate the package again. An approver can override the checks that still fail after that.`;
await switchTo('head.one');
await page.goto(`${origin}/#/reporting/packages/${boxedId}`);
const heldNotice = page.getByTestId('package-held-notice');
await heldNotice.waitFor();
const heldNoticeSaid = await heldNotice.innerText();
const heldOverride = packageActions.getByRole('button', { name: 'Override QA' });
check(
  'overrides: while the box waits for the next generation the approver is not offered the override of the failed checks: the command is disabled and the page says why and who does what next, in the sentence the session refuses it with',
  typeof boxCompany === 'string' &&
    heldNoticeSaid === HELD_OVERRIDE &&
    (await heldOverride.isDisabled()) &&
    (await heldOverride.getAttribute('title')) === HELD_OVERRIDE &&
    (await heldOverride.getAttribute('aria-describedby')) ===
      (await heldNotice.getAttribute('id')) &&
    qaTooSoon.json?.detail === `reporting_package: ${HELD_OVERRIDE}`,
  `${oneLine(heldNoticeSaid)}; refused ${qaTooSoon.status}`,
);
await switchTo(preparer);
await page.goto(`${origin}/#/reporting/packages/${boxedId}`);
await boxRow.getByRole('button', { name: new RegExp(`^Withdraw, ${boxRef} `) }).waitFor();
// The preparer reads no such notice: they are the one who generates it again.
check(
  'overrides: investor relations, who generate the package again, read no held step and are offered Regenerate',
  (await heldNotice.count()) === 0 &&
    (await packageActions.getByRole('button', { name: 'Regenerate' }).isEnabled()),
  '',
);

// Withdrawn, then set again: the next generation shows the box of the override in force.
await boxRow.getByRole('button', { name: new RegExp(`^Withdraw, ${boxRef} `) }).click();
await boxDialog.getByRole('textbox', { name: /Reason/ }).fill('probe: the agreement fell through');
await boxDialog.getByRole('button', { name: 'Withdraw' }).click();
await packageStatus.filter({ hasText: 'the override is withdrawn' }).waitFor();
await boxRow.getByRole('button', { name: new RegExp(`^Override, ${boxRef} `) }).waitFor();
const withdrawnPackage = await packageOf(preparer, boxedId);
const withdrawnCells = await boxCells();
await boxRow.getByRole('button', { name: new RegExp(`^Override, ${boxRef} `) }).click();
await boxDialog.getByRole('combobox', { name: /Realization/ }).click();
await page.getByRole('option', { name: 'Full', exact: true }).click();
await boxDialog.getByRole('textbox', { name: /Reason/ }).fill(boxReason);
await boxDialog.getByRole('button', { name: 'Override' }).click();
await boxRow.getByRole('button', { name: new RegExp(`^Withdraw, ${boxRef} `) }).waitFor();
await packageActions.getByRole('button', { name: 'Regenerate' }).click();
// A tie-out that failed with no explanation on record asks for one first, and may be left empty.
const explanationsForm = page.getByTestId('package-explanations-form');
const runTwo = packageStatus.filter({ hasText: 'in run 2' });
await runTwo.or(explanationsForm).first().waitFor();
if (await explanationsForm.isVisible())
  await explanationsForm.getByRole('button', { name: 'Regenerate' }).click();
await runTwo.waitFor();
await boxRow.getByText('Full, override').waitFor();
const regenerated = await packageOf(preparer, boxedId);
const nextCells = await boxCells();
const qaAfterRun = await packageCommand(
  'head.one',
  boxedId,
  { command: 'overrideQa', reason: 'probe: the breaks are disclosed in the cover letter' },
  { 'if-match': `"${regenerated?.rowVersion}"` },
);
check(
  'overrides: withdrawn with a reason and set again, the next generation shows the box of the override in force as the only change to the content, never its reason; the check that each override shows passes, the failed checks may then be overridden, and the change log lists all three',
  isDeepStrictEqual(
    withdrawnPackage?.overrides?.[0]?.withdrawn?.by?.name,
    by(preparer).displayName,
  ) &&
    withdrawnPackage.overrides[0].withdrawn.reason === 'probe: the agreement fell through' &&
    isDeepStrictEqual(withdrawnCells.slice(0, 4), [
      'Partial, outlook on record',
      'None, from the next generation',
      '',
      '',
    ]) &&
    regenerated?.state === 'QAFailed' &&
    regenerated.qa.runNo === 2 &&
    isDeepStrictEqual(regenerated.content, {
      ...boxedRun.content,
      lines: boxedLines.map((l) =>
        l.ref === boxRef ? { ...l, realization: { value: 'full', source: 'override' } } : l,
      ),
    }) &&
    !JSON.stringify(regenerated.content).includes(boxReason) &&
    regenerated.findings.some(
      (f) => f.rule === 'QA-OVR-01' && f.entityRef === boxRef && f.passed,
    ) &&
    isDeepStrictEqual(nextCells.slice(0, 4), ['Full, override', 'Full', nextCells[2], boxReason]) &&
    nextCells[2].startsWith(by(preparer).displayName) &&
    (await page
      .getByRole('table', { name: 'Overrides set or withdrawn' })
      .locator('tbody tr')
      .count()) === 3 &&
    qaAfterRun.status === 200,
  `${regenerated?.state} run ${regenerated?.qa?.runNo}; ${nextCells.join(' | ')}; override of the checks ${qaAfterRun.status}`,
);

await api('viewer.one', 'POST', '/api/v1/preview/reset');
const afterReset = (await api(preparer, 'GET', PACKAGES)).json?.items ?? [];
const openingAgain = await packageOf(preparer, openingId);
check(
  'packages: a reset forgets every package of the session and makes the opening one again, under the same id, with the same content hash and file',
  afterReset.length === 1 &&
    afterReset[0].id === openingId &&
    (await api(preparer, 'GET', `${PACKAGES}/${packageId}`)).status === 404 &&
    openingAgain?.state === 'Released' &&
    openingAgain.contentHash === openingPackage.contentHash &&
    // The same approval date (the probe runs inside a day unless it straddles midnight UTC).
    (openingAgain.approvedAt.slice(0, 10) !== openingPackage.approvedAt.slice(0, 10) ||
      openingAgain.files?.[0]?.sha256 === openingFile.sha256),
  `${afterReset.length} listed; ${openingAgain?.contentHash}; file ${openingAgain?.files?.[0]?.sha256}`,
);
check(
  'statistics: a reset forgets the statistics of the session, and the register holds the seeded one again',
  isDeepStrictEqual(
    (await registerOf(preparer)).map((x) => [x.id, x.state, x.value]),
    [[seededStatistic.id, 'Approved', seededStatistic.value]],
  ),
  JSON.stringify((await registerOf(preparer)).map((x) => [x.asOf, x.state])),
);
check(
  'disclosures: a reset forgets the versions of the session, and the classification line is the reference wording again',
  isDeepStrictEqual(
    (await classificationOf(preparer)).map((v) => [v.version, v.state, v.origin, v.text]),
    [[1, 'Approved', 'reference', referenceWording]],
  ),
  JSON.stringify((await classificationOf(preparer)).map((v) => [v.version, v.state])),
);

check(
  'no recording misses in the whole session',
  (await misses()).length === 0,
  (await misses()).slice(0, 3).join(' | '),
);
check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));

// A bundle whose recordings are missing must say so instead of rendering nothing.
const broken = await browser.newPage();
await broken.route('**/preview/fixtures.json', (route) => route.fulfill({ status: 404, body: '' }));
await broken.goto(`${origin}/#/sign-in`);
await broken.getByText('could not load its recorded data').waitFor();
check('missing recordings: message shown instead of a blank page', true);
await broken.close();

await browser.close();
server.close();
for (const r of results)
  process.stdout.write(`${r.status} ${r.name}${r.detail ? ` (${r.detail})` : ''}\n`);
const count = (status) => results.filter((r) => r.status === status).length;
process.stdout.write(
  `probe: ${count('PASS')} passed, ${count('FAIL')} failed, ${count('SKIP')} skipped\n`,
);
process.exit(count('FAIL') === 0 ? 0 : 1);
