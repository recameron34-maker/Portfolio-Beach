// Walks the private portal as its people do: in a real browser, over the site's real Worker and
// store (decision 0041). An owner signs in, takes in a made-up workbook and a made-up statement,
// holds Home to figures worked out by hand below, takes a second look and signs out. The owner also
// searches, takes a list, everything and the audit trail away as files, and keeps a view. A colleague
// who may only read signs in, finds the task and the day on the schedule that the owner gave them
// before they came, searches and takes a list away too, and finds nothing to change. Every page of
// the menu is looked at on a screen and on a phone, and so are the pages and the rows of the portal
// that came before. The owner also opens every form and leaves it again, and then looks at every page
// once more: what one of them keeps may be what the next one stumbles over.
//   pnpm --filter @pb/site build:site-only
//   node apps/site/scripts/check-private-app.mjs [--in=webkit] [the folder of the built site]
// `--in` names another engine than Chromium: `webkit` is Safari's, `firefox` its own. There the
// full portal is walked, which is the one people are sent to. Nothing outside this machine is
// asked, and nothing is kept after it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { areas, portfolioTabs } from '../../../ChatGPT/hosting/portal/menu.mjs';
import { writePdf } from '../../../packages/pdf/dist/index.js';
import { left, page as paper, right } from '../../../packages/statements/dist/test/papers.js';
import { SENT_SHEETS } from '../../../packages/validation/dist/book/entry-workbook.sent.js';
import { readWorkbook, writeStyledWorkbook } from '../../../packages/xlsx/dist/index.js';
import { nodeInflateRaw } from '../../../packages/xlsx/dist/node.js';
import { ENGINES, launch } from './lib/browser.mjs';
import { AREA, ORIGIN, startPrivateWorker } from './lib/private-worker.mjs';
import { wayIn } from './lib/way-in.mjs';

const engine = process.argv.find((word) => word.startsWith('--in='))?.slice(5) ?? 'chromium';
assert.ok(ENGINES.includes(engine), `no engine is called "${engine}": ${ENGINES.join(', ')}`);
const dist = process.argv.slice(2).find((word) => !word.startsWith('--'));

/** What the owner made up in the Lab, and all they need to start with here. */
const PASSWORD = 'Harbor9';
const SCREEN = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
const started = Date.now();
/**
 * The keys and the codes of a run are made up and end with it, and still have no place in a log.
 * Six digits right after a colon are a place in a script, which a log is read for.
 */
const withoutCodes = (line) =>
  line.replace(/(?<![\w-])(?:[\w-]{43}|[A-Z2-7]{32}|(?<!:)\d{6})(?![\w-])/g, '(a code)');
const say = (line) =>
  process.stdout.write(
    `${((Date.now() - started) / 1000).toFixed(1).padStart(6)}s  ${withoutCodes(line)}\n`,
  );

// ---- What is taken in ----------------------------------------------------------------------------

/** The entry workbook as it was given out, with its made-up records: a figure is a number in it. */
const cell = (text) => {
  if (text === '') return { t: 'empty' };
  if (!/^-?\d+(?:\.\d+)?$/.test(text)) return { t: 'text', v: text };
  return { t: 'number', v: text, style: text.includes('.') ? 'money' : 'integer' };
};
const workbook = writeStyledWorkbook({
  sheets: SENT_SHEETS.map(({ name, over, headings, rows }) => ({
    name,
    rows: [[over], headings, ...rows].map((row) => row.map(cell)),
  })),
});

/** The one fund in it as its administrator writes it, which is not how the workbook does. */
const FUND_ON_PAPER = 'Example Pine Partners Fund V, L.P.';
/** The statement of that fund, as an administrator would lay it out. */
const statement = writePdf({
  pages: [
    paper((p) => {
      p.middle(FUND_ON_PAPER, { size: 16, font: 'Helvetica-Bold', leading: 24 });
      p.middle('Capital Account Statement', { size: 13, leading: 26 });
      p.text('Investor: Example Primary Program');
      p.text('For the quarter ended September 30, 2026');
      p.text('All amounts in US dollars');
      p.skip(12);
      p.stops([left(72), right(330), right(435), right(540)]);
      p.row('', 'Quarter to date', 'Year to date', 'Since inception');
      p.row('Opening capital balance', '35,900,000', '34,100,000', '0');
      p.row('Capital contributions', '0', '0', '31,500,000');
      p.row('Distributions', '0', '0', '(9,250,000)');
      p.row('Management fees', '(150,000)', '(450,000)', '(2,900,000)');
      p.row('Net investment income (loss)', '(20,000)', '(60,000)', '(400,000)');
      p.row('Realized gain (loss)', '0', '0', '4,100,000');
      p.row('Unrealized gain (loss)', '1,070,000', '3,210,000', '13,750,000');
      p.row('Closing capital balance', '36,800,000', '36,800,000', '36,800,000');
      p.skip(16);
      p.stops([left(72), right(330)]);
      p.row('Commitment summary', 'Amount');
      p.row('Total commitment', '40,000,000');
      p.row('Contributions to date', '31,500,000');
      p.row('Recallable distributions', '1,200,000');
      p.row('Unfunded commitment', '9,700,000');
    }),
  ],
});

// ---- What Home must say of it, by hand ------------------------------------------------------------

// Three rows of the workbook stand at September 30, 2026: two holdings and one fund commitment.
// In millions of US dollars, they give
//                    Cedar   Maple   Pine Partners V    together
//   paid in          14.0     8.0     31.5              53.5
//   distributions     3.2     0        9.25             12.45
//   value            21.75    9.1     36.8              67.65, shown as 67.7
//   DPI               12.45 / 53.5                      0.2327
//   TVPI             (67.65 + 12.45) / 53.5             1.4972
// and by vehicle 21.75 + 9.1 = 30.85, shown as 30.9, and 36.8.
const FROM = [
  ['14000000', '3200000', '21750000'],
  ['8000000', '0', '9100000'],
  ['31500000', '9250000', '36800000'],
];
const TILES = {
  'Active positions': '3',
  'Invested capital': '$53.5M',
  'Current NAV': '$67.7M',
  DPI: '0.23x',
  TVPI: '1.50x',
};
const BY_VEHICLE = ['$36.8M', '$30.9M'];
assert.deepEqual(
  ['Holdings', 'Fund commitments'].flatMap((name) => {
    const { headings, rows } = SENT_SHEETS.find((sheet) => sheet.name === name);
    const at = ['Paid in to date', 'Distributions to date', 'Value'].map((h) =>
      headings.indexOf(h),
    );
    return rows.map((row) => at.map((column) => row[column]));
  }),
  FROM,
  'the figures below were worked out from other rows than the workbook has',
);

// ---- The browser ---------------------------------------------------------------------------------

/** What was wrong on the way, all of it: a page that fails does not hide the next one. */
const faults = [];
function wrongHere(where, fault) {
  const line = `${where}: ${fault.replace(/\s*\n\s*/g, ' | ').slice(0, 300)}`;
  if (faults.includes(line)) return;
  faults.push(line);
  say(`  WRONG, ${line}`);
}
/** What is closed at the end, the browsers first. */
const browsers = [];
const offices = [];
const people = [];

/** The site's Worker with an empty store of its own. */
async function open() {
  const office = await startPrivateWorker(dist, { listen: true });
  const way = await wayIn(ORIGIN, office.port);
  offices.push({ stop: () => Promise.all([way.stop(), office.stop()]) });
  return { ...office, proxy: way.proxy };
}

/** One person at one screen: their page, and what the browser had to complain about it. */
async function sit(office, size, cookie) {
  const browser = await launch(engine, { proxy: office.proxy });
  browsers.push(browser);
  const context = await browser.newContext({
    viewport: size,
    ignoreHTTPSErrors: true,
    serviceWorkers: 'block',
    // Firefox knows no phone: its page is only as narrow as one.
    ...(size === PHONE
      ? { hasTouch: true, ...(engine === 'firefox' ? {} : { isMobile: true }) }
      : {}),
  });
  if (cookie !== undefined) {
    const [name, value] = cookie.split(/=(.*)/);
    const place = { domain: 'cameroncastle.com', path: '/secret/team' };
    await context.addCookies([
      { name, value, ...place, secure: true, httpOnly: true, sameSite: 'Strict' },
    ]);
  }
  const page = await context.newPage();
  const complaints = [];
  /** The requests that have no answer yet. */
  const open = new Set();
  page.on('request', (request) => {
    if (!isOfViewer(request)) open.add(request);
  });
  page.on('requestfinished', (request) => open.delete(request));
  const fits = [];
  page.on('pageerror', (error) => {
    if (error.message === STILL_FITTING) fits.push(error.message);
    else complaints.push(`an error: ${error.message}`);
  });
  // Only Firefox writes to the console that the page's policy stopped something it can go without.
  await page.addInitScript(() => {
    globalThis.addEventListener('securitypolicyviolation', ({ violatedDirective, blockedURI }) =>
      console.error(`stopped by the policy of the page: ${violatedDirective}, ${blockedURI}`),
    );
  });
  page.on('console', (message) => {
    // A request that failed is told below, with its address.
    if (
      message.type() === 'error' &&
      !message.text().startsWith('Failed to load resource') &&
      !OF_THE_BROWSER.test(message.location().url)
    )
      complaints.push(`in the console: ${message.text()}`);
  });
  page.on('requestfailed', (request) => {
    open.delete(request);
    if (!isOfViewer(request) && !isManifestInWebkit(request))
      complaints.push(`${request.failure()?.errorText ?? 'failed'}: ${called(request)}`);
  });
  page.on('response', (response) => {
    const status = response.status();
    if (status >= 400 && !(status === 401 && isManifestInWebkit(response.request())))
      complaints.push(`${String(status)}: ${called(response.request())}`);
  });
  const person = { page, complaints, fits, open, context, main: page.getByRole('main') };
  people.push(person);
  return person;
}
/**
 * What a browser says when a chart or a table fitted itself to its new width, which gave the page
 * another height, so that it looks once more in the next frame. WebKit alone hands it over as an
 * error. A page that says it again and again has two parts that keep changing each other's size.
 */
const STILL_FITTING = 'ResizeObserver loop completed with undelivered notifications.';
const MOST_FITS = 5;
const called = (request) => `${request.method()} ${request.url()}`;
const NEVER_CAME = 'it was not there after a minute';
/**
 * A browser hands a PDF that a page shows over to a viewer of its own: it loads the viewer and what
 * that is made of from addresses no page has, and breaks off the load of the paper in its frame.
 * WebKit as this walk has it, on Linux, has no such viewer. It says that it has one and then loads
 * no PDF in any frame, which Safari does. None of it is a request of ours that failed. A paper that
 * the rules of the page keep out of its frame is one: a browser says that in the console.
 */
const OF_THE_BROWSER = /^(?:chrome|chrome-extension|webkit-pdfjs-viewer):/;
const BROKEN_OFF = ['net::ERR_ABORTED', 'Load request cancelled', 'Frame load interrupted'];
const isOfViewer = (request) =>
  OF_THE_BROWSER.test(request.url()) ||
  (request.url().startsWith('blob:') &&
    request.isNavigationRequest() &&
    BROKEN_OFF.includes(request.failure()?.errorText));

/**
 * What a phone reads to keep the portal on its home screen. The page asks for it with the cookie of
 * the sign-in, and WebKit as this walk has it, on Linux, leaves the cookie out: it is refused like
 * anybody without a sign-in, and breaks the load off. That whoever is signed in gets it is asked for
 * by the walk itself, in every engine.
 */
const MANIFEST = `${AREA}/app/app.webmanifest`;
const isManifestInWebkit = (request) => engine === 'webkit' && request.url() === MANIFEST;

/**
 * Waits until the page has a heading, or says that it failed, has loaded nothing for a moment and
 * has an answer to all it asked. What never comes is told, and is not waited for again.
 */
async function settled({ page, open, complaints }) {
  if (complaints.includes(NEVER_CAME)) return;
  const until = Date.now() + 60_000;
  try {
    do {
      await page.waitForFunction(
        () => {
          const { document, performance } = globalThis;
          const busy =
            document.querySelector('main h1, main [data-testid="error-state"]') === null ||
            document.querySelector('.pb-skeleton, [aria-busy="true"]') !== null;
          if (busy) globalThis.quietSince = undefined;
          else globalThis.quietSince ??= performance.now();
          const quiet = !busy && performance.now() - globalThis.quietSince > 250;
          if (quiet) globalThis.quietSince = undefined;
          return quiet;
        },
        undefined,
        { timeout: 60_000, polling: 50 },
      );
    } while (open.size > 0 && Date.now() < until);
  } catch (error) {
    if (error.name !== 'TimeoutError') throw error;
    complaints.push(NEVER_CAME);
  }
  complaints.push(...[...open].map((request) => `no answer: ${called(request)}`));
  open.clear();
}

/** Goes to a page of the portal, as a click on a link does. */
async function go(person, address) {
  await person.page.evaluate((to) => {
    globalThis.location.hash = to;
  }, `#${address}`);
  await settled(person);
}

/** Looks at the page that is open: what anyone at it would call broken goes among the faults. */
async function look(person, where) {
  const { page, complaints, fits } = person;
  await settled(person);
  const seen = await page.evaluate(() => {
    const root = globalThis.document.documentElement;
    // An error can take the whole page away, and its frame with it.
    const main = globalThis.document.querySelector('main') ?? globalThis.document.body;
    // A form in a panel or a window of its own stands beside the page.
    const parts = [main, ...globalThis.document.querySelectorAll('[role="dialog"]')];
    const says = (words) => words.exec(parts.map((part) => part.innerText).join('\n'))?.[0];
    const all = (which) => parts.flatMap((part) => [...part.querySelectorAll(which)]);
    const texts = parts.flatMap((part) => {
      const walker = globalThis.document.createTreeWalker(part, globalThis.NodeFilter.SHOW_TEXT);
      const found = [];
      while (walker.nextNode()) found.push(walker.currentNode);
      return found;
    });
    const linesOf = (text, { index, 0: { length } }) => {
      const range = globalThis.document.createRange();
      range.setStart(text, index);
      range.setEnd(text, index + length);
      return new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size;
    };
    return {
      headed: [...main.querySelectorAll('h1')].some((heading) => heading.innerText.trim() !== ''),
      // Against the page itself, which leaves room for a scroll bar where the screen does not.
      sideways: root.scrollWidth - Math.round(root.getBoundingClientRect().width),
      // What a form holds, against the form: by how much it is wider, and which part of it is.
      over: parts
        .slice(1)
        .flatMap((form) => [form, ...form.querySelectorAll('*')])
        .filter((it) => ['auto', 'scroll'].includes(globalThis.getComputedStyle(it).overflowX))
        .filter((it) => it.scrollWidth > it.clientWidth)
        .map((it) => {
          const edge = (one) => one.getBoundingClientRect().right;
          const widest = [...it.querySelectorAll('*')].reduce((a, b) =>
            edge(b) > edge(a) ? b : a,
          );
          const which = widest.closest('[class*="pb-"]') ?? widest;
          return `${String(it.scrollWidth - it.clientWidth)} px wider than its frame, by <${widest.localName}> in ${which.className}`;
        })[0],
      // A button too low for its words, which then stand cut off.
      cut: parts
        .slice(1)
        .flatMap((form) => [...form.querySelectorAll('button')])
        .filter((it) => it.checkVisibility() && it.scrollHeight > it.clientHeight + 3)
        .map((it) => it.innerText.replace(/\s+/g, ' ').trim())[0],
      // A key figure wider than its cell, which the strip cuts off.
      clipped: all('.pb-tiles > *')
        .filter((it) => it.checkVisibility() && it.scrollWidth > it.clientWidth + 1)
        .map((it) => it.innerText.replace(/\s+/g, ' ').trim())[0],
      // Words that run out of their column, over the next.
      spilled: all('td, th')
        .filter((it) => it.checkVisibility() && it.scrollWidth > it.clientWidth + 1)
        .map((it) => it.innerText.replace(/\s+/g, ' ').trim())[0],
      // A figure that goes on in the next line reads as two.
      broken: texts.flatMap((text) =>
        [...text.data.matchAll(/[-$(]*\d{1,3}(?:,\d{3})+(?:\.\d+)?\)?|\d+\.\d+[%x]/g)]
          .filter((figure) => linesOf(text, figure) > 1)
          .map(([figure]) => figure),
      )[0],
      // Two of the words and controls of the top bar, one over the other.
      crowded: [
        ...globalThis.document.querySelectorAll('.pb-topbar :is(a, button, .pb-topbar-user)'),
      ]
        .filter((it) => it.checkVisibility() && it.getBoundingClientRect().width > 0)
        .map((it) => ({
          name: it.innerText.trim() || it.ariaLabel,
          at: it.getBoundingClientRect(),
        }))
        .flatMap((it, i, bar) =>
          i > 0 && it.at.left < bar[i - 1].at.right - 1 ? [`${bar[i - 1].name} / ${it.name}`] : [],
        )[0],
      odd: says(/\bundefined\b|\bNaN\b|\bnull\b|\[object Object\]/),
      unnamed: all('input, select, textarea').filter(
        (it) =>
          it.checkVisibility() &&
          it.labels.length === 0 &&
          it.ariaLabel === null &&
          !it.hasAttribute('aria-labelledby'),
      ).length,
      missing:
        all('[data-testid="error-state"]')[0]?.innerText ??
        says(/.*\bcould not (?:load|be loaded|be shown|be drawn|be opened)\b.*/),
    };
  });
  const wrong = complaints.splice(0);
  const fitted = fits.splice(0).length;
  if (fitted > MOST_FITS) wrong.push(`its parts changed size ${String(fitted)} times over`);
  if (!seen.headed) wrong.push('it has no heading');
  if (seen.sideways > 0) wrong.push(`${String(seen.sideways)} px wider than the screen`);
  if (seen.over !== undefined) wrong.push(`its form is ${seen.over}`);
  if (seen.cut !== undefined) wrong.push(`a button cuts off its words: "${seen.cut}"`);
  if (seen.clipped !== undefined) wrong.push(`a figure is cut off in its cell: "${seen.clipped}"`);
  if (seen.spilled !== undefined) wrong.push(`"${seen.spilled}" runs over the next column`);
  if (seen.broken !== undefined) wrong.push(`the figure ${seen.broken} is broken over two lines`);
  if (seen.crowded !== undefined) wrong.push(`the top bar has no room: ${seen.crowded}`);
  if (seen.unnamed > 0) wrong.push(`fields without a name: ${String(seen.unnamed)}`);
  if (seen.odd !== undefined) wrong.push(`it says "${seen.odd}"`);
  if (seen.missing !== undefined) wrong.push(`it says "${seen.missing}"`);
  for (const fault of wrong) wrongHere(where, fault);
}

/** The addresses of a row of links, in the order they stand in. */
const linked = (page, links) =>
  page
    .locator(links)
    .evaluateAll((all) => all.map((link) => (link.getAttribute('href') ?? '').split('#')[1] ?? ''));
/** Where the menu leads. */
async function menuOf(page) {
  const addresses = await linked(page, 'nav[aria-label="Main"] a[href]');
  assert.ok(addresses.length > 0, 'the menu leads nowhere');
  return addresses;
}

/** The windows a menu has to stand whole in: those of laptops, a browser's bars taken off, and desks. */
const WINDOWS = [
  [1536, 730],
  [1366, 768],
  [1440, 780],
  [1440, 900],
  [1680, 940],
  [1920, 1000],
];

/** The owner's menu, the longest there is, is in sight from its first line to its last. */
async function wholeMenu({ page }) {
  const cut = [];
  for (const [width, height] of WINDOWS) {
    await page.setViewportSize({ width, height });
    const over = await page.locator('.pb-rail .pb-nav-areas').evaluate((areas) => {
      const foot = areas.nextElementSibling?.getBoundingClientRect().bottom ?? Infinity;
      return Math.max(areas.scrollHeight - areas.clientHeight, foot - globalThis.innerHeight);
    });
    if (over > 0) cut.push(`${width} by ${height}: ${over}px`);
  }
  await page.setViewportSize(SCREEN);
  assert.deepEqual(cut, [], 'the menu does not fit the window');
}

/**
 * The pages at these addresses, with their tabs and the first record of each sort that a list on
 * them leads to. `at` is done on each. Gives how many there were.
 */
async function everyPage(person, addresses, at) {
  const { page } = person;
  const todo = [...addresses];
  const seen = new Set();
  const sorts = new Set();
  while (todo.length > 0) {
    const address = todo.shift();
    if (seen.has(address)) continue;
    seen.add(address);
    await go(person, address);
    await at(address);
    todo.unshift(...(await linked(page, 'main nav.pb-tabs a[href]')));
    for (const link of await linked(page, 'main a[href]')) {
      const sort = /^(\/[a-z/-]+\/)[0-9a-f-]{36}$/.exec(link)?.[1];
      if (sort === undefined || sorts.has(sort)) continue;
      sorts.add(sort);
      todo.push(link);
    }
  }
  return seen.size;
}

// ---- What a person does --------------------------------------------------------------------------

/**
 * Signs in over the pages: the owner with their own password, a colleague with the link they were
 * sent. Then each pairs an authenticator, whose key stands under the code to scan.
 */
async function signIn(person, office, { password, link, organization }) {
  const { page, complaints } = person;
  if (link !== undefined) {
    await page.goto(link.slice(0, -9));
    await page.getByText('This link is not whole.').waitFor();
  }
  // The whole link in the same tab changes only what stands behind the #.
  await page.goto(link ?? `${AREA}/app/`);
  if (password !== undefined) await page.getByLabel('Password or access code').fill(password);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('heading', { level: 1, name: 'Set up your authenticator' }).waitFor();
  assert.ok(await page.getByRole('img', { name: /^Code to scan/ }).isVisible());
  assert.ok(!page.url().includes('#'), 'the code of the link stands in the address bar');
  const key = await page.locator('#setup-key').textContent();
  if (organization !== undefined)
    await page.getByLabel('Name of your firm or team').fill(organization);
  await page
    .getByLabel('Six-digit code')
    .fill(await office.timeCode(key, Math.floor(Date.now() / 30_000)));
  // The sign-in page itself comes with a refusal, which is right.
  complaints.splice(0);
  // Pressed twice, as people do, while the first answer is on its way.
  await page.route('**/secret/team/verify', async (route) => {
    await new Promise((done) => setTimeout(done, 400));
    await route.continue();
  });
  await page.getByRole('button', { name: 'Finish' }).dblclick();
  await look(person, 'The portal as it opens');
  await page.unroute('**/secret/team/verify');
}

/** Gives a file to Add files and opens what was read of it. */
async function give(person, name, mimeType, bytes) {
  await go(person, '/data/add');
  await person.page
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name, mimeType, buffer: Buffer.from(bytes) });
  await check(person, name);
}
async function check(person, name) {
  const { page } = person;
  await page
    .getByTestId('files-to-add')
    .getByRole('listitem')
    .filter({ hasText: name })
    .getByRole('button', { name: /^Check and add/ })
    .click();
  await page.getByRole('heading', { level: 1, name }).waitFor();
  await settled(person);
}
/** Adds the rows that were read, and waits for the page that says what became of them. */
async function add(person) {
  const { page, main } = person;
  await main.getByRole('button', { name: /^Add (?:to the book|[\d,]+ rows?)$/ }).click();
  await page.waitForURL(/#\/data\/files\/[0-9a-f-]{36}$/);
  await main.getByText(/rows? added to the book\./).waitFor();
  await settled(person);
}

/**
 * Takes back the file on the page, as somebody who works alone does: the owner asks with a reason,
 * and decides on it in the second look. Gives what the page says of it then.
 */
async function takeFileBack(owner) {
  const { page, main } = owner;
  await main.getByRole('button', { name: 'Take this file back', exact: true }).click();
  await main.getByRole('list', { name: 'Leaves the book' }).waitFor();
  await look(owner, 'What taking the workbook back would do');
  await main.getByRole('button', { name: 'Ask to take it back' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox').fill(REASON);
  await dialog.getByRole('button', { name: 'Ask to take it back' }).click();
  await main.getByTestId('take-back-asked').waitFor();
  await main
    .getByTestId('take-back-own')
    .getByRole('button', { name: 'Take a second look' })
    .click();
  await main.getByRole('button', { name: 'Approve: take the file back' }).click();
  await main.getByText('Nothing of it is in the book any more.').waitFor();
  await look(owner, 'The workbook, taken back');
  await takeSeat(owner, false);
}

/** Home, against the figures worked out by hand. */
async function holdHome(person, who) {
  await go(person, '/');
  const tiles = person.page.getByTestId('home-tiles');
  for (const [name, figure] of Object.entries(TILES))
    assert.equal(
      await tiles.getByRole('group', { name, exact: true }).locator('.pb-stat-value').innerText(),
      figure,
      `${who}: ${name} on Home`,
    );
  const text = await person.main.innerText();
  for (const figure of BY_VEHICLE)
    assert.ok(text.includes(figure), `${who}: ${figure} by vehicle on Home`);
  await look(person, `Home, ${who}`);
}

/** Takes a file by the button that gives it. */
async function takes({ page, main }, name) {
  const coming = page.waitForEvent('download');
  await main.getByRole('button', { name, exact: true }).click();
  const file = await coming;
  return { name: file.suggestedFilename(), bytes: new Uint8Array(readFileSync(await file.path())) };
}
/** Takes a workbook, and gives its sheets by their names, each as rows of text. */
async function takesSheets(person, name) {
  const { bytes } = await takes(person, name);
  const { sheets } = await readWorkbook(bytes, { inflateRaw: nodeInflateRaw });
  return new Map(sheets.map((sheet) => [sheet.name, sheet.rows]));
}

/** The one search, from the keyboard: it finds the company of the workbook and leads to it. */
async function finds(person, who) {
  const { page, main } = person;
  await go(person, '/');
  await page.keyboard.press('/');
  const box = page.getByRole('combobox', { name: 'Search', exact: true });
  await box.fill('ced');
  await page.getByRole('option', { name: /^Example Cedar Holdings\s*CI-014/ }).waitFor();
  await look(person, `The search, ${who}`);
  await box.press('Enter');
  await main.getByRole('heading', { level: 1, name: 'Example Cedar Holdings' }).waitFor();
  await look(person, `What was found, ${who}`);
}

/** The positions as a file: its first sheet says what it is, and the next has a row for each. */
async function takesPositions(person, who) {
  await go(person, '/portfolio');
  const sheets = await takesSheets(person, 'Download: Positions');
  const [about, positions] = [...sheets.values()];
  assert.equal([...sheets.keys()][0], 'About this file');
  assert.ok(
    about.some(([what, says]) => what === 'Rows' && says === TILES['Active positions']),
    `${who}: the file of the positions says ${JSON.stringify(about)}`,
  );
  assert.equal(positions.length - 1, Number(TILES['Active positions']), `${who}: other rows`);
  await look(person, `A list that was taken away, ${who}`);
}

/**
 * What the owner takes away and keeps: the positions, everything in one file, the trail that says
 * so, and a view of a list that is there again when the portal opens anew.
 */
async function takesAndKeeps(owner) {
  const { page, main } = owner;
  await takesPositions(owner, 'the owner');

  await go(owner, '/data/dictionary');
  const everything = await takesSheets(
    owner,
    'Download: Everything, for your own models, workbook',
  );
  for (const name of ['Positions', 'Flows with totals', 'Holdings', 'Cash flows'])
    assert.ok((everything.get(name) ?? []).length > 1, `everything has no rows under ${name}`);
  const { name, bytes } = await takes(
    owner,
    'Download: Everything, for your own models, CSV files for Power BI',
  );
  assert.equal(name, 'portfolio-beach-data-csv.zip');
  assert.equal(String.fromCharCode(...bytes.slice(0, 2)), 'PK', 'the CSV files are no zip');
  await look(owner, 'Everything, taken away');

  await go(owner, '/admin/audit');
  await main.getByText('Positions, 3 rows').first().waitFor();
  const [about] = [...(await takesSheets(owner, 'Download: Audit trail')).values()];
  assert.ok(
    about.flat().some((text) => /^[0-9a-f]{64}$/.test(text)),
    'the trail as a file has no hash',
  );

  await go(owner, '/portfolio?q=cedar');
  await main.getByRole('button', { name: 'Keep this view' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill('Cedar alone');
  await dialog.getByRole('button', { name: 'Keep', exact: true }).click();
  const views = main.getByRole('navigation', { name: 'Views of this list' });
  await views.getByRole('link', { name: 'Cedar alone' }).waitFor();
  await page.getByRole('banner').getByText('Saved', { exact: true }).waitFor();
  await page.goto(`${AREA}/app/#/portfolio`);
  await page.reload();
  await settled(owner);
  await views.getByRole('link', { name: 'Cedar alone' }).click();
  await main.getByText('1 of 3 positions shown').waitFor();
  await look(owner, 'A view that was kept');
}

/** How a button begins that changes something. */
const CHANGES =
  /^(?:add|advance|approve|archive|assign|change|choose|close|confirm|correct|delete|edit|extend|generate|go back to|import|invite|issue|leave out|link|lock|log|make|mark|merge|move|new|open a copy|pass|post|prepare|propose|record|reject|release|remove|rename|reopen|request|resolve|restore|retire|return|review|run|save|send|set|settle|sign|start|submit|take|turn down|undo|update|upload|withdraw|write)\b/i;

/**
 * What a person could change something with on the page, now: a button that says so, a file field
 * or a field for a text. What sorts a table, opens a part of the page or leads to a place on it
 * may begin with the same words ("Mark growth", a column) and changes nothing.
 */
const waysToChange = ({ main }) =>
  main
    .locator('button, a.fui-Button, [role="menuitem"], input[type="file"], textarea')
    .evaluateAll((all) =>
      all
        .filter((it) => it.checkVisibility() && !it.disabled && it.ariaDisabled !== 'true')
        .filter((it) => it.closest('nav, th') === null && !it.hasAttribute('aria-expanded'))
        .map((it) => ({
          field: it.matches('input, textarea'),
          says: (it.getAttribute('aria-label') ?? it.textContent ?? '').trim(),
        })),
    )
    .then((all) =>
      all
        .filter(({ field, says }) => field || CHANGES.test(says))
        .map(({ says }) => (says === '' ? 'a field' : says)),
    );

const REASON = 'Made up for this check';
/** Sits down at the owner's second seat, or goes back to the first. */
async function takeSeat({ page }, second) {
  const [go, back] = ['Take a second look', 'Back to my seat'];
  await page.getByRole('button', { name: second ? go : back }).click();
  await page.getByRole('button', { name: second ? back : go }).waitFor();
}

const NEXT_STEP = 'Ask for the cost sheet';
/**
 * What the deal of the workbook needs next is written once, in its form: its page, the board and
 * My work say it. Its first paper is made from the record and kept as it was sent.
 */
async function planTheDeal(owner) {
  const { page, main } = owner;
  const dialog = page.getByRole('dialog');
  await go(owner, '/pipeline');
  await main.getByRole('link', { name: 'Project Example' }).click();
  await main.getByTestId('deal-next-empty').waitFor();
  await look(owner, 'A deal with no next step');
  await main.getByRole('button', { name: 'Edit', exact: true }).first().click();
  // Who leads it is on record, so the part of the form with what comes next stands open.
  const soon = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  await dialog.getByLabel('Answer by').fill(soon);
  await dialog.getByLabel('Next step').fill(NEXT_STEP);
  await look(owner, 'The form of a deal, with what comes next');
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await dialog.waitFor({ state: 'hidden' });
  await main.getByTestId('deal-next').getByText(NEXT_STEP).waitFor();
  await main.getByRole('button', { name: 'Send the first look' }).click();
  await main.getByRole('table', { name: 'Papers sent' }).getByText('version 1').waitFor();
  await look(owner, 'A deal with its next step and its first paper');
  for (const [address, words] of [
    ['/pipeline', /^Answer by /],
    ['/work', `Next step: ${NEXT_STEP}`],
  ]) {
    await go(owner, address);
    await main.getByText(words).first().waitFor();
  }
}

/**
 * Takes the deal of the workbook to a position: the second look says that there is no conflict,
 * moves it on and decides, and the owner's own seat takes in the papers (`title` is that of one on
 * file), allocates, confirms and closes. Gives the position's address.
 */
async function closeTheDeal(owner, title) {
  const { page, main } = owner;
  const dialog = page.getByRole('dialog');
  const button = (name, where = main) => where.getByRole('button', { name, exact: true });
  const choose = async (list, option) => {
    await list.click();
    await page.getByRole('option', { name: option }).first().click();
  };
  const said = (words) => main.locator('[data-testid$="-action-status"]').getByText(words);
  const onTo = async (stage) => {
    await main.getByRole('button', { name: /^Advance to / }).click();
    if (stage === 'IC') {
      await dialog.getByLabel('Reason').fill(REASON);
      await button('Advance', dialog).click();
    }
    if (stage === 'Closing') {
      await dialog.getByLabel('Close date').fill('2026-12-01');
      await button('Open closing', dialog).click();
    }
    await said(new RegExp(`is now ${stage}\\b`)).waitFor();
  };

  await takeSeat(owner, true);
  await go(owner, '/pipeline');
  await main.getByRole('link', { name: 'Project Example' }).click();
  await main.getByRole('button', { name: /^Advance to / }).waitFor();
  const deal = new URL(page.url()).hash.slice(1);
  // It came in at the stage the workbook gives it, and its page says so.
  await main.getByText(/^Already at Diligence when it was recorded here/).waitFor();
  // The committee waits for the look for a conflict, and whoever leads the deal cannot answer it.
  const conflict = main.getByTestId('conflict-form');
  await choose(conflict.getByRole('combobox', { name: /^Is there a conflict/ }), 'No conflict');
  await button('Record it', conflict).click();
  await said(/^Conflict check recorded/).waitFor();
  await onTo('IC');
  const decision = main.getByTestId('ic-decision-form');
  await decision.getByLabel('Decision date').fill('2026-11-20');
  await choose(decision.getByRole('combobox', { name: /^Decision/ }), 'Approved');
  await decision.getByLabel('Amount (dollars)').fill('20000000.00');
  await button('Record decision', decision).click();
  await said(/IC decision recorded/).waitFor();
  for (const stage of ['Approved', 'Closing']) await onTo(stage);
  await look(owner, 'A deal at its closing, in the second look');

  await takeSeat(owner, false);
  await go(owner, `${deal}/closing`);
  await main
    .getByRole('button', { name: /^Receive, / })
    .first()
    .click();
  await choose(dialog.getByRole('combobox', { name: 'Document' }), title);
  await button('Receive', dialog).click();
  await said(/is now Received/).waitFor();
  const waive = main.getByRole('button', { name: /^Waive, / });
  // Each that is waived loses its button.
  for (let left = await waive.count(); left > 0; left -= 1) {
    await waive.first().click();
    await dialog.getByLabel('Reason').fill(REASON);
    await button('Waive', dialog).click();
    await dialog.waitFor({ state: 'hidden' });
    await waive.nth(left - 1).waitFor({ state: 'hidden' });
  }
  await go(owner, deal);
  await button('Add line').click();
  await choose(main.getByRole('combobox', { name: 'Vehicle, line 1' }), 'Example Co-Invest Fund I');
  for (const field of ['Requested, line 1', 'Received, line 1'])
    await main.getByLabel(field).fill('20000000.00');
  await button('Save allocations').click();
  await said(/tied out/).waitFor();
  await go(owner, `${deal}/closing`);
  await main.getByTestId('closing-confirm').click();
  await said(/Closing confirmed/).waitFor();
  await go(owner, deal);
  await onTo('Closed');
  await look(owner, 'A deal that was closed');
  const [position] = (await linked(page, 'main a[href]')).filter((address) =>
    /^\/portfolio\/[0-9a-f-]{36}$/.test(address),
  );
  assert.ok(position !== undefined, 'the closed deal leads to no position');
  // What became of it stands on the pages that look back.
  for (const [address, what] of [
    ['/pipeline/decisions', 'The decisions'],
    ['/pipeline/closings', 'The closings of a month'],
    ['/analytics/offers', 'The offers'],
  ]) {
    await go(owner, address);
    await main.getByText('Project Example').first().waitFor();
    await look(owner, `${what}, with a deal that was closed`);
  }
  return position;
}

/** How a button begins that opens a form, or asks for a reason first. */
const OPENS =
  /^(?:add|edit|enter|pass|paste|propose|record|reopen|retire|return|send back|start|withdraw|write)\b/i;
/** What gives a form on the page one more line. */
const ONE_MORE = /^Add (?:field|line)$/;

/** Where the keyboard is, and which of the forms that are open a screen reader is kept from. */
const outOfReach = (page) =>
  page.evaluate(() => {
    const { document } = globalThis;
    const { activeElement } = document;
    const forms = [...document.querySelectorAll('[role="dialog"], main form')];
    const hidden = forms.filter((form) => form.closest('[aria-hidden="true"]') !== null);
    const place = activeElement?.outerHTML.slice(0, 160) ?? 'nothing';
    return `${String(forms.length)} open, ${String(hidden.length)} hidden, the page ${document.hasFocus() ? 'has' : 'lacks'} the focus, which is on ${place}`;
  });

/**
 * Opens every list of the form or page before the person and looks at it. A list opens under its
 * field or over it: never beside it, at the far end of the page, and never out of the window. And
 * the page stays where it is.
 */
async function openLists(person, where) {
  const { page } = person;
  // The page behind a panel is out of reach, and its lists with it. A plain list is the browser's.
  const lists = page.getByRole('combobox').and(page.locator('[role="combobox"]'));
  for (const list of await lists.all()) {
    if (!(await list.isVisible()) || !(await list.isEnabled())) continue;
    await list.scrollIntoViewIfNeeded();
    const before = await page.evaluate(() => globalThis.scrollY);
    await list.click();
    // One that takes several answers opens as a menu of things to tick.
    const choices = page.getByRole('listbox').or(page.getByRole('menu')).first();
    // What is typed freely only suggests: with nothing on record like it, no list opens.
    const isTyped = await list.evaluate((it) => it.matches('input'));
    const nothing = page.locator('[role="listbox"]:not(:has([role="option"]))');
    await (isTyped ? choices.or(nothing).first() : choices).waitFor({ state: 'attached' });
    if (isTyped && !(await choices.isVisible()) && (await nothing.count()) > 0) continue;
    await choices.waitFor();
    await look(person, `a list of ${where}`);
    const fault = await list.evaluate((it, scrolled) => {
      const field = (it.closest('.fui-Dropdown, .fui-Combobox') ?? it).getBoundingClientRect();
      const box = globalThis.document
        .querySelector('[role="listbox"], [role="menu"]')
        .getBoundingClientRect();
      if (Math.abs(globalThis.scrollY - scrolled) > 1) return 'the page jumps when a list opens';
      if (box.left >= field.right - 1 || box.right <= field.left + 1)
        return 'a list opens beside its field';
      return box.top < -1 || box.bottom > globalThis.innerHeight + 1
        ? 'a list opens out of the window'
        : null;
    }, before);
    if (fault !== null) wrongHere(where, fault);
    await page.keyboard.press('Escape');
    await choices.waitFor({ state: 'hidden' });
  }
}

/**
 * Opens every form that the page has a button for, looks at it with each of its lists open, and
 * leaves it by its Cancel. The buttons of a record stand on each of its tabs: `opened` holds what
 * was opened before, and is not opened again.
 */
async function everyForm(person, address, opened) {
  const { page, main } = person;
  const record = /^.*?\/[0-9a-f-]{36}/.exec(address)?.[0] ?? address;
  const offered = await main.getByRole('button', { name: OPENS }).evaluateAll((all) =>
    all
      .filter((it) => it.checkVisibility() && !it.disabled && it.ariaDisabled !== 'true')
      .filter((it) => it.closest('nav, th') === null && !it.hasAttribute('aria-expanded'))
      .map((it) => (it.getAttribute('aria-label') ?? it.textContent ?? '').trim()),
  );
  for (const name of new Set(offered)) {
    if (ONE_MORE.test(name) || opened.has(`${record} ${name}`)) continue;
    opened.add(`${record} ${name}`);
    const where = `"${name}" on ${address}`;
    // The words of a reminder are to be copied, and nothing is lost with them: they are closed.
    const leave = page
      .getByRole('button', { name: 'Cancel', exact: true })
      .or(main.getByTestId('late-reminder').getByRole('button', { name: 'Close', exact: true }));
    // What asks for a file opens a window of the browser's own instead of a form, and what has a
    // page of its own leads there.
    const patience = { timeout: 15_000 };
    const answer = Promise.any([
      leave.waitFor(patience).then(() => 'a form'),
      page.waitForEvent('filechooser', patience).then(() => 'a file'),
      page.waitForURL((url) => url.hash !== `#${address}`, patience).then(() => 'a page'),
    ]).catch(() => 'nothing');
    await main.getByRole('button', { name, exact: true }).first().click();
    const what = await answer;
    if (what !== 'a form') {
      if (what === 'nothing') wrongHere(where, 'it opens no form');
      if (what === 'a page') {
        await look(person, where);
        await openLists(person, where);
      }
      await go(person, address);
      continue;
    }
    await look(person, where);
    await openLists(person, where);
    try {
      await leave.click({ timeout: 10_000 });
    } catch (error) {
      if (error.name !== 'TimeoutError') throw error;
      wrongHere(where, `its Cancel is out of reach: ${await outOfReach(page)}`);
      await page.goto(`${AREA}/app/#${address}`);
      await page.reload();
      continue;
    }
    await leave.waitFor({ state: 'hidden' });
    await look(person, `${address} after "${name}"`);
  }
}

// ---- The portal ----------------------------------------------------------------------------------

const COLLEAGUE = 'Colleague Example';
const TASK = 'Read the note on the fees';
const VISIT = 'Visit to the plant';
/**
 * A task and a day out for the colleague, who was invited a moment ago and has not signed in yet:
 * the book knows the team by its seats (decision 0041 D50).
 */
async function giveToColleague(owner) {
  const { page, main } = owner;
  await go(owner, '/work');
  await main.getByRole('button', { name: 'Add a task' }).click();
  await main.getByLabel(/^What/).fill(TASK);
  await main.getByRole('combobox', { name: 'For' }).click();
  await page.getByRole('option', { name: COLLEAGUE }).click();
  await main.getByRole('button', { name: 'Add the task' }).click();
  await main.getByText(`"${TASK}" was added. ${COLLEAGUE} has it.`).waitFor();
  await go(owner, '/schedule');
  await main.getByRole('button', { name: 'Add to the schedule' }).first().click();
  const form = page.getByRole('form', { name: 'Add to the schedule' });
  // The keyboard comes to the first field a moment after the form is there.
  await form.locator(':focus').waitFor();
  await form.getByLabel(/^What/).fill(VISIT);
  await form.getByRole('combobox', { name: /^For whom/ }).click();
  await page.getByRole('menuitemcheckbox', { name: COLLEAGUE }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').getByRole('button', { name: 'Add to the schedule' }).click();
  await main.getByText(`"${VISIT}" was added`).waitFor();
  // It is in the row of each of the two.
  await main.getByRole('button', { name: VISIT }).nth(1).waitFor();
  await look(owner, 'The week with what the team added');
}

const LOGO = '.pb-record-logo img';
/** The picture came: a policy could refuse it. */
const stands = (picture) => picture.evaluate((img) => img.decode());

/**
 * A file of logos (decision 0044): its list, then one picture for each name, as they are. Beside a
 * company stands which of the managers shows it.
 */
function logosOf(picture, managers, companies) {
  const part = (name, bytes) => {
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt32LE(bytes.length, 18);
    head.writeUInt32LE(bytes.length, 22);
    head.writeUInt16LE(name.length, 26);
    return Buffer.concat([head, Buffer.from(name), bytes]);
  };
  const parts = [...managers, ...companies].map((_name, at) => part(`p/${at}.png`, picture));
  let end = 0;
  const pictures = parts.map(({ length }) => [(end += length) - picture.length, picture.length, 0]);
  const list = {
    format: 'portfolio-beach-logos-1',
    made: '2026-12-24',
    pictures,
    managers: managers.map((name, at) => [name, at, []]),
    companies: companies.map(([name, manager], at) => [name, managers.length + at, [manager]]),
  };
  return Buffer.concat([part('logos.json', Buffer.from(JSON.stringify(list))), ...parts]);
}

/** Light letters in the middle of an empty drawing that says its shape and not its size. */
const LIGHT_LETTERS = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><text x="60" y="210" font-size="40" fill="#fff" textLength="280">CEDAR HOLDINGS</text></svg>',
);

/** The firm's logo stands in this part of the page, and its picture came: a policy could refuse it. */
async function logoIn(place) {
  const logo = place.getByRole('img', { name: 'Example Capital' });
  await logo.waitFor();
  await stands(logo);
}

/**
 * Opens the portal on a phone, where it begins with what waits for the person and not with Home.
 * Which page it begins with is settled when the book is open: another address before that is lost.
 */
async function openOnPhone(phone) {
  await phone.page.goto(`${AREA}/app/`);
  await settled(phone);
  await phone.main.getByRole('heading', { level: 1, name: 'My work' }).waitFor();
}

/** The owner on a phone, where the menu is behind a button. */
async function onPhone(phone) {
  const { page, main } = phone;
  await openOnPhone(phone);
  await holdHome(phone, 'the owner on a phone');
  await page.getByRole('button', { name: 'Open navigation' }).click();
  const menu = page.getByRole('navigation', { name: 'Main' });
  await menu.waitFor();
  await logoIn(page.getByRole('dialog', { name: 'Navigation' }));
  const addresses = await menuOf(page);
  await menu.getByRole('link', { name: 'Portfolio', exact: true }).click();
  await main.getByRole('heading', { level: 1, name: 'Portfolio' }).waitFor();
  // The longest form that is a page of its own: the lists at its end stand far down the page.
  await go(phone, '/pipeline');
  await main.getByRole('button', { name: 'New opportunity' }).first().click();
  await main.getByRole('heading', { level: 1, name: 'New opportunity' }).waitFor();
  await openLists(phone, '"New opportunity" on a phone');
  return everyPage(phone, addresses, (address) => look(phone, `${address} on a phone`));
}

/** Sits at a small screen and chooses the largest text, as whoever needs it does. */
async function withTheLargestText({ page }) {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.getByRole('button', { name: 'Text size' }).click();
  await page.getByRole('menuitemradio', { name: 'Largest' }).click();
  await page.keyboard.press('Escape');
  const rem = await page.evaluate(() =>
    Number.parseFloat(
      globalThis.getComputedStyle(globalThis.document.documentElement).fontSize,
    ).toFixed(1),
  );
  assert.equal(rem, '20.8', 'the largest text size does not hold');
}

/** Where each person changes how the portal looks to them alone, a reader too. */
const PREFERENCES = '/preferences';

/**
 * Likes a dark page better, and what comes next on Home (decision 0046): both are this person's own,
 * so a reader, who may save nothing to the book, has them like everybody else, and what they choose
 * stays between them and their browser.
 */
async function inTheEveningLook(person) {
  const { page, main } = person;
  const sent = [];
  const watch = (request) => {
    if (request.method() !== 'GET') sent.push(`${request.method()} ${request.url()}`);
  };
  page.on('request', watch);
  await go(person, PREFERENCES);
  await main.getByRole('radio', { name: 'Evening' }).check();
  await main.getByRole('button', { name: 'Show Coming up' }).click();
  await main.getByText('Coming up is on your Home page, at the end.').waitFor();
  await go(person, '/');
  await main.getByTestId('home-coming').getByRole('listitem').first().waitFor();
  const ground = await page.evaluate(() => globalThis.document.documentElement.dataset.ground);
  assert.equal(ground, 'dark', 'the look chosen under Preferences does not hold');
  page.off('request', watch);
  assert.deepEqual(sent, [], 'what a person likes left their browser');
}

/** A colleague who may only read, with the largest text: the same figures, and nothing to change on any page. */
async function asReader(reader, office, link) {
  const { page, main, context } = reader;
  await signIn(reader, office, { link });
  await withTheLargestText(reader);
  await holdHome(reader, 'a colleague who may only read');
  await inTheEveningLook(reader);
  await logoIn(page.getByRole('banner'));
  // What was given to them before they came is theirs: in their own work and in their own week.
  await go(reader, '/work');
  await main.getByText(TASK).first().waitFor();
  await go(reader, '/schedule?who=mine');
  await main.getByRole('button', { name: VISIT }).waitFor();
  // A week with nothing of theirs on it leads on to it.
  const earlier = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  await go(reader, `/schedule?who=mine&week=${earlier}`);
  await main.getByRole('button', { name: `Next for you: ${VISIT}` }).click();
  await page.getByTestId('schedule-empty').waitFor({ state: 'detached' });
  await main.getByRole('button', { name: VISIT }).waitFor();
  // One page more than the menu leads them to: a form, by its address.
  const addresses = [...(await menuOf(page)), '/pipeline/new'];
  const count = await everyPage(reader, addresses, async (address) => {
    const where = `${address} for a reader`;
    await look(reader, where);
    // Their own page is theirs to change (inTheEveningLook saw that nothing of it is sent).
    if (address === PREFERENCES) return;
    for (const way of await waysToChange(reader)) wrongHere(where, `it offers "${way}"`);
  });
  await finds(reader, 'a colleague who may only read');
  await takesPositions(reader, 'a colleague who may only read');
  const [{ name, value }] = await context.cookies();
  const refused = await office.ask('POST', 'book', {
    cookie: `${name}=${value}`,
    headers: { 'x-pb-base': '0' },
    body: Buffer.from([0x1f, 0x8b, 0]),
  });
  assert.equal(refused.status, 403, 'the store took a book from a reader');
  return count;
}

async function fullPortal() {
  const office = await open();
  const owner = await sit(office, SCREEN);
  const { page, main } = owner;
  await signIn(owner, office, {
    password: await office.passwordOfTheLab(PASSWORD),
    organization: 'Example Capital',
  });
  await main.getByText('The portfolio is empty').waitFor();
  await look(owner, 'Home with nothing on record');
  const forPhone = await page.locator('link[rel="manifest"]').evaluate(async ({ href }) => {
    const answer = await fetch(href, { credentials: 'include' });
    return { href, status: answer.status, icons: (await answer.json()).icons.length };
  });
  assert.deepEqual(forPhone, { href: MANIFEST, status: 200, icons: 3 });
  await wholeMenu(owner);
  say('signed in, the whole menu is in sight, and the book is empty');

  await give(owner, 'Entry workbook.xlsx', 'application/octet-stream', workbook);
  const read = await main.innerText();
  const [, rows, fresh] = /, (\d+) rows: (\d+) new\./.exec(read) ?? [];
  assert.ok(
    Number(rows) > 30 && rows === fresh,
    `not every row was read as new: ${read.slice(0, 400)}`,
  );
  await look(owner, 'What was read of the workbook');
  await add(owner);
  await main.getByText(`${rows} rows added to the book.`).waitFor();
  await look(owner, 'The workbook, taken in');
  say(`the workbook is in the book: ${rows} rows`);

  // Everything after this stands on the same workbook, taken back and added once more.
  await takeFileBack(owner);
  await go(owner, '/');
  await main.getByText('The portfolio is empty').waitFor();
  await look(owner, 'Home once the workbook was taken back');
  await give(owner, 'Entry workbook.xlsx', 'application/octet-stream', workbook);
  await add(owner);
  await main.getByText(`${rows} rows added to the book.`).waitFor();
  say('it was taken back, which left the book empty, and added again');

  // The paper writes the fund's name another way than the workbook does, and by more than the legal
  // form at its end, which the reader settles by itself.
  const name = 'Q3 2026 capital account statement.pdf';
  await give(owner, name, 'application/pdf', statement);
  await main.getByRole('button', { name: 'The same', exact: true }).click();
  await main.getByText('Opening to closing balance').waitFor();
  await look(owner, 'What was read of the statement');
  await main.getByRole('button', { name: 'Send for review' }).click();
  await main.getByText('1 row waits here').waitFor();

  // Its paper is kept: it opens in a tab, and it is the file that was given.
  await main.getByRole('link', { name: 'Kept among the documents' }).click();
  // It says what was read from it, each figure with its words, so the name stands there more than once.
  await main.getByText(FUND_ON_PAPER).first().waitFor();
  await look(owner, 'The document of the statement');
  // The other engines show no PDF without a screen.
  if (engine === 'chromium') {
    // The paper stands beside its figures, which the policy of the private area has to allow.
    await main.getByTitle(`${name}, page 1`).waitFor();
    const opened = page.waitForEvent('popup');
    await main.getByRole('button', { name: 'Open the file' }).click();
    const tab = await opened;
    await tab.waitForURL(/^blob:/);
    await tab.close();
  }
  const saved = page.waitForEvent('download');
  await main.getByRole('button', { name: 'Download', exact: true }).click();
  const file = await saved;
  // WebKit as it is built for this check writes an underscore for each space.
  const savedAs = file.suggestedFilename();
  assert.equal(engine === 'webkit' ? savedAs.replaceAll('_', ' ') : savedAs, name);
  assert.ok(readFileSync(await file.path()).equals(Buffer.from(statement)), 'another file');
  await page.goBack();
  await main.getByRole('button', { name: 'Add 1 row' }).waitFor();
  say('the statement was read, waits for a second look, and opens from its document');

  // What the owner prepared is approved from the owner's second seat.
  await takeSeat(owner, true);
  await page.getByRole('banner').getByText('Owner, second look').waitFor();
  await main.getByRole('button', { name: 'Add 1 row' }).click();
  await main.getByText('1 row added to the book.').waitFor();
  await look(owner, 'The statement, in the second look');
  await takeSeat(owner, false);
  await go(owner, '/admin/audit');
  await main.getByText('Owner, second look').first().waitFor();
  say('the second look approved it, and the audit trail says so');

  await holdHome(owner, 'the owner');
  say('Home says what was worked out by hand');

  await finds(owner, 'the owner');
  await takesAndKeeps(owner);
  say('the search finds, lists and everything are taken away, and a view is kept');

  await go(owner, '/data/add');
  assert.ok((await waysToChange(owner)).length > 0, 'the look for ways to change sees none');
  await go(owner, '/team');
  await main.getByRole('textbox', { name: 'Name' }).first().fill(COLLEAGUE);
  await main.getByRole('combobox', { name: 'Role' }).selectOption('reader');
  await main.getByRole('button', { name: 'Invite' }).click();
  const invitation = await page.getByTestId('invitation').innerText();
  const link = /^https:\S+\/join#[\w-]{43}$/m.exec(invitation)?.[0];
  assert.ok(link !== undefined, 'the invitation carries no link');
  await giveToColleague(owner);
  await go(owner, '/team');
  say('a colleague was invited, and has a task and a day on the schedule before they come');

  // The firm's logo: any picture will do, so it is one of the portal's own name.
  const picture = await page.getByRole('link', { name: 'Portfolio Beach' }).first().screenshot();
  await main
    .getByLabel('Add the logo')
    .setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: picture });
  await main.getByText('logo.png is the logo now.').waitFor();
  await logoIn(page.getByRole('banner'));
  say('the logo that the owner gave stands at the top');

  // The logos of sponsors and companies, from a made-up file: three names are sure, one is asked about.
  await go(owner, '/data/logos');
  const logos = logosOf(
    picture,
    ['Example Pine Partners', 'Example Oak Capital'],
    [
      ['Example Cedar Holdings', 0],
      ['Example Maple', 1],
    ],
  );
  await main
    .getByLabel('File of logos')
    .setInputFiles({ name: 'logos.zip', mimeType: 'application/zip', buffer: logos });
  await main.getByText('It has the logos of 2 managers and 2 companies.').waitFor();
  await main.getByText('3 of 5 sponsors and companies have a logo.').waitFor();
  await main.getByRole('button', { name: /^Yes, use it/ }).click();
  await main.getByText('4 of 5 sponsors and companies have a logo.').waitFor();
  await look(owner, 'The logos');
  // Pictures of their own, named as the records are: a drawing (SVG) is taken like any other.
  const last = await main
    .getByRole('table', { name: 'Without a logo' })
    .getByRole('button', { name: /^Add a logo: / })
    .getAttribute('aria-label');
  const nameless = last?.replace('Add a logo: ', '');
  await main.getByLabel('Many at once').setInputFiles([
    { name: `${nameless}.svg`, mimeType: 'image/svg+xml', buffer: LIGHT_LETTERS },
    { name: 'holiday.png', mimeType: 'image/png', buffer: picture },
  ]);
  await main.getByText(`1 logo added: ${nameless}.`).waitFor();
  await main.getByText(/^Not used: holiday\.png\./).waitFor();
  await main.getByText('5 of 5 sponsors and companies have a logo.').waitFor();
  say('a picture of their own is taken by the name of its file');
  await go(owner, '/portfolio');
  await stands(
    main
      .getByRole('row', { name: /Example Cedar Holdings/ })
      .locator(LOGO)
      .first(),
  );
  await main.getByText('Example Cedar Holdings').first().click();
  await main.getByRole('heading', { level: 1, name: 'Example Cedar Holdings' }).waitFor();
  await main.getByRole('button', { name: 'Change the logo' }).click();
  await page
    .getByLabel('A picture of your own')
    .setInputFiles({ name: 'cedar.svg', mimeType: 'image/svg+xml', buffer: LIGHT_LETTERS });
  // Light letters on nothing: the drawing was cut to them, and stands on a dark ground.
  const own = main.getByTestId('detail-banner').locator('.is-for-dark img');
  await stands(own);
  const [width, height] = await own.evaluate((img) => [img.naturalWidth, img.naturalHeight]);
  assert.ok(width <= 480 && height <= 192, `the logo is ${width} by ${height}`);
  assert.ok(width > 3 * height, `the drawing was not cut to what is seen: ${width} by ${height}`);
  await look(owner, 'An investment with a logo of their own');
  say('a logo is changed on the page of an investment');
  await go(owner, '/sponsors');
  await stands(
    main
      .getByRole('row', { name: /Example Pine Partners/ })
      .locator(LOGO)
      .first(),
  );
  say('a file of logos puts them beside the names of sponsors and companies');

  // Three look at every page at the same time, each in a browser of their own: what the phone
  // and the colleague see comes from the store alone.
  const [{ name: cookie, value }] = await owner.context.cookies();
  const session = `${cookie}=${value}`;
  const looked = await Promise.all([
    everyPage(owner, [...(await menuOf(page)), '/data/logos'], (address) =>
      look(owner, `${address} on a screen`),
    ),
    onPhone(await sit(office, PHONE, session)),
    asReader(await sit(office, SCREEN), office, link),
  ]);
  say(`pages looked at: ${looked.join(', ')} (on a screen, on a phone, by a reader)`);

  await planTheDeal(owner);
  say('the deal has a next step, on the board and in My work, and its first paper is kept');

  const position = await closeTheDeal(owner, name.replace(/\.pdf$/, ''));
  say('the deal went from the pipeline through its closing to a position');

  const state = async () => (await office.ask('GET', 'book/state', { cookie: session })).json();
  await page.getByRole('banner').getByText('Saved', { exact: true }).waitFor();
  const { book: before } = await state();
  const opened = new Set();
  const addresses = [...(await menuOf(page)), '/pipeline/new', position];
  // Safari is what a phone most likely has.
  const at = engine === 'webkit' ? await sit(office, PHONE, session) : owner;
  if (at !== owner) await openOnPhone(at);
  await everyPage(at, addresses, async (address) => {
    await look(at, `${address}, once more`);
    await everyForm(at, address, opened);
  });
  assert.ok(opened.size > 30, `only ${String(opened.size)} forms were found to open`);
  await everyPage(at, addresses, (address) => look(at, `${address} after the forms`));
  assert.equal((await state()).book.version, before.version, 'opening the forms changed the book');
  say(`forms opened and left again: ${String(opened.size)}, and the book is as it was`);

  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByLabel('Password or access code').waitFor();
  const late = await office.ask('GET', 'book', { cookie: session });
  assert.equal(late.status, 401, 'the book still opens after signing out');
  // The password was enough once. From then on it leads to the six digits and no further.
  await page.getByLabel('Password or access code').fill(PASSWORD);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('heading', { level: 1, name: 'Verify your sign-in' }).waitFor();
  assert.equal(await page.locator('#setup-key').count(), 0, 'the key is shown a second time');
  await page.goto(`${AREA}/app/`);
  await page.getByLabel('Password or access code').waitFor();
  say('signed out, and the password alone does not lead back in');
}

/** Without a connection the earlier portal says so, keeps what was typed and goes on once it is back. */
async function withoutConnection({ page, context, complaints }, menu) {
  await menu.getByRole('link', { name: 'Data', exact: true }).click();
  const search = page.getByLabel('Search these records');
  await search.fill('Cedar');
  const notice = page.getByText('The portal cannot be reached');
  await context.setOffline(true);
  // It asks every thirty seconds, and whenever the browser says that the connection changed.
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event('online')));
  await notice.waitFor();
  assert.equal(await search.inputValue(), 'Cedar', 'what was typed is gone');
  await context.setOffline(false);
  await notice.waitFor({ state: 'detached' });
  assert.equal(await search.inputValue(), 'Cedar', 'what was typed is gone');
  // The questions that got no answer meanwhile are all there is to complain about.
  const lost = /^net::ERR_INTERNET_DISCONNECTED: /;
  assert.deepEqual(
    complaints.splice(0).filter((complaint) => !lost.test(complaint)),
    [],
  );
}

/** The portal that came before: what is saved there opens, and its rows can be brought over. */
async function earlierPortal() {
  const { rows, tables } = JSON.parse(
    readFileSync(
      new URL('../../../ChatGPT/hosting/fixtures/earlier-portal.json', import.meta.url),
      'utf8',
    ),
  ).answers.state;
  const office = await open();
  const cookie = await office.signIn();
  const save = await office.ask('POST', 'save', {
    cookie,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ version: 0, peAuthorized: true, rows, tables }),
  });
  assert.equal(save.status, 200, 'the earlier portal did not save its rows');
  const state = async () => (await office.ask('GET', 'state', { cookie })).json();
  const before = await state();

  let pages = 0;
  for (const size of [SCREEN, PHONE]) {
    const person = await sit(office, size, cookie);
    const { page, main } = person;
    const where = size === PHONE ? 'on a phone' : 'on a screen';
    /** Clicks what `items` finds, one after the other, and looks at the page after each. */
    const through = async (items) => {
      const count = await items.count();
      assert.ok(count > 0, `nothing to click ${where}: ${items.toString()}`);
      for (let at = 0; at < count; at += 1) {
        const says = (await items.nth(at).innerText()).trim();
        await items.nth(at).click();
        await look(person, `The earlier portal, ${says}, ${where}`);
        pages += 1;
      }
    };
    /** Opens the pages of a list by their names in a row of links. */
    const each = async (row, list) => {
      for (const { label } of list)
        await through(row.getByRole('link', { name: label, exact: true }));
    };
    await page.goto(`${AREA}/portal`);
    await look(person, `The earlier portal ${where}`);
    const menu = page.getByRole('navigation', { name: 'Private equity' });
    await each(menu, areas);
    await each(menu, [{ label: 'Portfolio' }]);
    await each(main.getByRole('navigation', { name: 'Portfolio' }), portfolioTabs);
    await through(main.getByRole('link', { name: 'Trial Cedar Holdings' }).first());
    if (size === SCREEN) await withoutConnection(person, menu);
    await page.goto(AREA);
    await look(person, `The team book ${where}`);
    await through(page.getByRole('navigation', { name: 'Portfolio views' }).getByRole('button'));
    await through(page.getByRole('navigation', { name: 'Team workspace' }).getByRole('button'));
    await person.context.close();
  }
  say(
    `the earlier portal opens what it holds, on ${String(pages)} pages, and stays open without a connection`,
  );

  const owner = await sit(office, SCREEN, cookie);
  const { page, main } = owner;
  await page.goto(`${AREA}/app/#/data/add`);
  const card = page.getByTestId('earlier-portal');
  await card.getByRole('button', { name: 'Read these rows' }).click();
  await check(owner, 'earlier-portal-version-1.xlsx');
  await look(owner, 'What was read of the earlier portal');
  await add(owner);
  await look(owner, 'The rows of the earlier portal, taken in');
  await go(owner, '/data/add');
  // The file stays while a row in it is unsettled, or the card says when it was taken in.
  await card.getByText(/^They wait as |was taken in here/).waitFor();
  await look(owner, 'Add files after the rows were taken in');
  await go(owner, '/portfolio');
  for (const company of ['Trial Cedar Holdings', 'Trial Birch Systems', 'Trial Harbor Lending'])
    await main.getByText(company).first().waitFor();
  const after = await state();
  for (const what of ['version', 'phase', 'rows', 'tables'])
    assert.deepEqual(after[what], before[what], `${what} of the earlier portal changed`);
  say('its rows were read, checked and added, and nothing changed there');
}

// An answer that never comes would otherwise hold the job until it is ended from outside.
const LIMIT_MINUTES = 15;
setTimeout(() => {
  say(`NOT DONE within ${String(LIMIT_MINUTES)} minutes`);
  process.exit(1);
}, LIMIT_MINUTES * 60_000).unref();

let failed;
try {
  await fullPortal();
  if (engine === 'chromium') await earlierPortal();
} catch (error) {
  failed = error;
  // Where it stopped, in the words on the screen (everything there is made up), and what the
  // browser had to complain of that no page was called wrong for yet.
  for (const { page, complaints } of people.filter((one) => !one.page.isClosed())) {
    const text = await page
      .locator('body')
      .innerText({ timeout: 2000 })
      .catch(() => '');
    say(`at ${page.url()}:\n${text.replace(/\n+/g, ' | ').slice(0, 1500)}`);
    for (const complaint of complaints) say(`  ${complaint}`);
  }
} finally {
  await Promise.all(browsers.map((browser) => browser.close()));
  await Promise.all(offices.map((office) => office.stop()));
}
if (failed !== undefined) say(`STOPPED: ${failed.stack}`);
if (faults.length > 0) say(`${String(faults.length)} faults:\n  ${faults.join('\n  ')}`);
if (failed === undefined && faults.length === 0)
  say(`private portal, in ${engine}: all checks passed`);
else process.exitCode = 1;
