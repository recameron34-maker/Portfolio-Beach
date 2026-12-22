// Walks the private portal as its people do: in a real browser, over the site's real Worker and
// store (decision 0041). An owner signs in, takes in a made-up workbook and a made-up statement,
// holds Home to figures worked out by hand below, takes a second look and signs out. A colleague
// who may only read signs in and finds nothing to change. Every page of the menu is looked at on a
// screen and on a phone, and so are the pages and the rows of the portal that came before.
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
import { writeStyledWorkbook } from '../../../packages/xlsx/dist/index.js';
import { ENGINES, launch } from './lib/browser.mjs';
import { AREA, ORIGIN, startPrivateWorker } from './lib/private-worker.mjs';
import { wayIn } from './lib/way-in.mjs';

const engine = process.argv.find((word) => word.startsWith('--in='))?.slice(5) ?? 'chromium';
assert.ok(ENGINES.includes(engine), `no engine is called "${engine}": ${ENGINES.join(', ')}`);
const dist = process.argv.slice(2).find((word) => !word.startsWith('--'));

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

/** The statement of the one fund in it, as an administrator would lay it out. */
const statement = writePdf({
  pages: [
    paper((p) => {
      p.middle('Example Pine Partners V, L.P.', { size: 16, font: 'Helvetica-Bold', leading: 24 });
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
  page.on('request', (request) => open.add(request));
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
    if (message.type() === 'error' && !message.text().startsWith('Failed to load resource'))
      complaints.push(`in the console: ${message.text()}`);
  });
  page.on('requestfailed', (request) => {
    open.delete(request);
    complaints.push(`${request.failure()?.errorText ?? 'failed'}: ${called(request)}`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400)
      complaints.push(`${String(response.status())}: ${called(response.request())}`);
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
    const says = (words) => words.exec(main.innerText)?.[0];
    return {
      headed: [...main.querySelectorAll('h1')].some((heading) => heading.innerText.trim() !== ''),
      // Against the page itself, which leaves room for a scroll bar where the screen does not.
      sideways: root.scrollWidth - Math.round(root.getBoundingClientRect().width),
      odd: says(/\bundefined\b|\bNaN\b|\bnull\b|\[object Object\]/),
      unnamed: [...main.querySelectorAll('input, select, textarea')].filter(
        (it) =>
          it.checkVisibility() &&
          it.labels.length === 0 &&
          it.ariaLabel === null &&
          !it.hasAttribute('aria-labelledby'),
      ).length,
      missing:
        main.querySelector('[data-testid="error-state"]')?.innerText ??
        says(/.*\bcould not (?:load|be loaded|be shown|be drawn|be opened)\b.*/),
    };
  });
  const wrong = complaints.splice(0);
  const fitted = fits.splice(0).length;
  if (fitted > MOST_FITS) wrong.push(`its parts changed size ${String(fitted)} times over`);
  if (!seen.headed) wrong.push('it has no heading');
  if (seen.sideways > 0) wrong.push(`${String(seen.sideways)} px wider than the screen`);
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

/** Signs in over the pages: the code, then a code from the authenticator that they pair. */
async function signIn(person, office, code, organization) {
  const { page, complaints } = person;
  await page.goto(`${AREA}/app/`);
  await page.getByLabel('PE access code').fill(code);
  await page.getByRole('button', { name: 'Login' }).click();
  const key = await page.locator('#setup-key').innerText();
  if (organization !== undefined) await page.getByLabel('Organization name').fill(organization);
  await page
    .getByLabel('Six-digit code')
    .fill(await office.timeCode(key, Math.floor(Date.now() / 30_000)));
  // The sign-in page itself comes with a refusal, which is right.
  complaints.splice(0);
  await page.getByRole('button', { name: 'Verify' }).click();
  await look(person, 'The portal as it opens');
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

// ---- The portal ----------------------------------------------------------------------------------

/** The owner on a phone, where the menu is behind a button. */
async function onPhone(phone) {
  const { page, main } = phone;
  await page.goto(`${AREA}/app/`);
  await holdHome(phone, 'the owner on a phone');
  await page.getByRole('button', { name: 'Open navigation' }).click();
  const menu = page.getByRole('navigation', { name: 'Main' });
  await menu.waitFor();
  const addresses = await menuOf(page);
  await menu.getByRole('link', { name: 'Portfolio', exact: true }).click();
  await main.getByRole('heading', { level: 1, name: 'Portfolio' }).waitFor();
  return everyPage(phone, addresses, (address) => look(phone, `${address} on a phone`));
}

/** A colleague who may only read: the same figures, and nothing to change on any page. */
async function asReader(reader, office, code) {
  const { page, context } = reader;
  await signIn(reader, office, code);
  await holdHome(reader, 'a colleague who may only read');
  // One page more than the menu leads them to: a form, by its address.
  const addresses = [...(await menuOf(page)), '/pipeline/new'];
  const count = await everyPage(reader, addresses, async (address) => {
    const where = `${address} for a reader`;
    await look(reader, where);
    for (const way of await waysToChange(reader)) wrongHere(where, `it offers "${way}"`);
  });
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
  await signIn(owner, office, office.ownerCode, 'Example Capital');
  await main.getByText('The portfolio is empty').waitFor();
  await look(owner, 'Home with nothing on record');
  say('signed in, and the book is empty');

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

  // The paper writes the fund's name another way than the workbook does.
  const name = 'Q3 2026 capital account statement.pdf';
  await give(owner, name, 'application/pdf', statement);
  await main.getByRole('button', { name: 'The same', exact: true }).click();
  await main.getByText('Opening to closing balance').waitFor();
  await look(owner, 'What was read of the statement');
  await main.getByRole('button', { name: 'Send for review' }).click();
  await main.getByText('1 row waits here').waitFor();

  // Its paper is kept: it opens in a tab, and it is the file that was given.
  await main.getByRole('link', { name: 'Kept among the documents' }).click();
  await main.getByText('Example Pine Partners V, L.P.').waitFor();
  await look(owner, 'The document of the statement');
  // The other engines show no PDF without a screen.
  if (engine === 'chromium') {
    const opened = page.waitForEvent('popup');
    await main.getByRole('button', { name: 'Open the file' }).click();
    const tab = await opened;
    await tab.waitForURL(/^blob:/);
    await tab.close();
  }
  const saved = page.waitForEvent('download');
  await main.getByRole('button', { name: 'Download' }).click();
  const file = await saved;
  // WebKit as it is built for this check writes an underscore for each space.
  const savedAs = file.suggestedFilename();
  assert.equal(engine === 'webkit' ? savedAs.replaceAll('_', ' ') : savedAs, name);
  assert.ok(readFileSync(await file.path()).equals(Buffer.from(statement)), 'another file');
  await page.goBack();
  await main.getByRole('button', { name: 'Add 1 row' }).waitFor();
  say('the statement was read, waits for a second look, and opens from its document');

  // What the owner prepared is approved from the owner's second seat.
  await page.getByRole('button', { name: 'Take a second look' }).click();
  await page.getByRole('banner').getByText('Owner, second look').waitFor();
  await main.getByRole('button', { name: 'Add 1 row' }).click();
  await main.getByText('1 row added to the book.').waitFor();
  await look(owner, 'The statement, in the second look');
  await page.getByRole('button', { name: 'Back to my seat' }).click();
  await page.getByRole('button', { name: 'Take a second look' }).waitFor();
  await go(owner, '/admin/audit');
  await main.getByText('Owner, second look').first().waitFor();
  say('the second look approved it, and the audit trail says so');

  await holdHome(owner, 'the owner');
  say('Home says what was worked out by hand');

  await go(owner, '/data/add');
  assert.ok((await waysToChange(owner)).length > 0, 'the look for ways to change sees none');
  await go(owner, '/team');
  await main.getByRole('textbox', { name: 'Name' }).first().fill('Colleague Example');
  await main.getByRole('combobox', { name: 'Role' }).selectOption('reader');
  await main.getByRole('button', { name: 'Invite' }).click();
  const code = await page.getByTestId('new-code').locator('code').nth(1).innerText();

  // Three look at every page at the same time, each in a browser of their own: what the phone
  // and the colleague see comes from the store alone.
  const [{ name: cookie, value }] = await owner.context.cookies();
  const session = `${cookie}=${value}`;
  const looked = await Promise.all([
    everyPage(owner, await menuOf(page), (address) => look(owner, `${address} on a screen`)),
    onPhone(await sit(office, PHONE, session)),
    asReader(await sit(office, SCREEN), office, code),
  ]);
  say(`pages looked at: ${looked.join(', ')} (on a screen, on a phone, by a reader)`);

  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByLabel('PE access code').waitFor();
  const late = await office.ask('GET', 'book', { cookie: session });
  assert.equal(late.status, 401, 'the book still opens after signing out');
  say('signed out');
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
const LIMIT_MINUTES = 10;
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
