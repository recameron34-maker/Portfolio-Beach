import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { generateDataset, lookthroughExtract, weeklyValues } from '@pb/synthetic';
import { ANALYTICS_TABS, DEAL_TABS } from '../src/app/nav.js';
import {
  ensureExtractionOn,
  indexDocuments,
  latestQuarter,
  listRuns,
  loadDataset,
  seriousViolations,
  signInAs,
  startExtractionBatch,
  switchTo,
  walledDeal,
} from './fixtures.js';

/** WCAG 2.1 AA with zero critical or serious issues on every page (docs/12 section 1, docs/17 section 9). */
const d = loadDataset();
const full = generateDataset({ profile: 'small', seed: 42 });

/**
 * What the intake pages need before they can be scanned, built from the same dataset the API is
 * seeded with: the weekly values with defects (findings on the file page, and the exceptions its
 * unlinked names open) and a clean look-through extract for the record's as-of date (a run that
 * agrees). Neither is the file the intake journeys stage, so their first import stays no duplicate.
 */
const weeklyDefects = weeklyValues(full, { scenario: 'defects' });
const cleanExtract = lookthroughExtract(full, { scenario: 'clean' });

// Each of these tests signs in and stages what it needs by itself. Marked so, Playwright may deal
// them out over the parts CI runs side by side: the file alone takes 22 minutes there.
test.describe.configure({ mode: 'parallel' });

test.beforeAll(() => {
  // The e2e API reads the look-through folder under its scratch (scripts/e2e-api.mjs sets
  // PB_DROP_ROOT there); the folder provider reads <asOf>.json at request time.
  const scratch: unknown = test.info().config.metadata.scratch;
  if (typeof scratch !== 'string') throw new Error('the Playwright config names no scratch folder');
  const folder = join(scratch, 'drops', 'lookthrough');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, `${cleanExtract.asOf}.json`), cleanExtract.json);
});

async function expectNoSeriousViolations(page: Page): Promise<void> {
  expect(await seriousViolations(page)).toEqual([]);
}

test('sign-in page @a11y', async ({ page }) => {
  await page.goto('/sign-in');
  await page.getByTestId('mock-user-list').waitFor();
  await expectNoSeriousViolations(page);
});

test('home, portfolio and one-pager @a11y', async ({ page }) => {
  await signInAs(page, 'deal.three', d);
  await page.getByTestId('home-tiles').waitFor();
  await expectNoSeriousViolations(page);
  await page.goto('/portfolio');
  await page.getByTestId('portfolio-count').waitFor();
  await expectNoSeriousViolations(page);
  // A column's filter floats over the grid: it stands on the card, as a menu of the app does, and
  // its placeholder is the muted text (the grid's own menu grey and placeholder fail the brand).
  const grid = page.getByTestId('portfolio-grid');
  const company = grid.locator('.ag-header-cell[col-id="companyName"]');
  await company.hover();
  await company.locator('.ag-header-cell-filter-button').click();
  const filter = page.locator('.ag-popup .ag-filter');
  await filter.waitFor();
  const painted = await page.evaluate(() => {
    const token = (name: string): string => {
      const probe = document.body.appendChild(document.createElement('span'));
      probe.style.color = `var(${name})`;
      const colour = getComputedStyle(probe).color;
      probe.remove();
      return colour;
    };
    const menu = document.querySelector('.ag-popup .ag-menu');
    const input = document.querySelector('.ag-popup input.ag-input-field-input');
    return {
      card: token('--pb-card'),
      muted: token('--pb-muted'),
      menu: menu === null ? '' : getComputedStyle(menu).backgroundColor,
      field: input === null ? '' : getComputedStyle(input).backgroundColor,
      placeholder: input === null ? '' : getComputedStyle(input, '::placeholder').color,
      shadow: menu === null ? '' : getComputedStyle(menu).boxShadow,
    };
  });
  expect(painted.menu).toBe(painted.card);
  expect(painted.field).toBe(painted.card);
  expect(painted.placeholder).toBe(painted.muted);
  expect(painted.shadow).not.toContain('rgba(0, 0, 0');
  await expectNoSeriousViolations(page);
  await page.keyboard.press('Escape');
  await page.goto(`/portfolio/${walledDeal(d).id}`);
  await page.getByTestId('detail-banner').waitFor();
  await expectNoSeriousViolations(page);
});

test('sign-in settles once and is still under reduced motion @a11y', async ({ page }) => {
  await page.goto('/sign-in');
  await page.getByTestId('mock-user-list').waitFor();
  await movingThenStill(
    page,
    () =>
      animationNames(
        page.locator('.pb-signin-picker > :not(.pb-banner, .pb-signin-postcard), .pb-signin-row'),
      ),
    'pb-enter',
  );
  // The postcard and the page title never move, with motion allowed or not.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const still = page.locator(
    '.pb-signin-postcard, .pb-signin-postcard *, .pb-signin-picker > .pb-banner',
  );
  expect((await animationNames(still)).every((n) => n === 'none')).toBe(true);
  expect(await page.locator('.pb-signin-picker > .pb-banner').count()).toBe(1);
  await expect(page.getByRole('figure', { name: 'Greetings from Portfolio Beach.' })).toBeVisible();
});

test('the skip link takes the keyboard past the navigation to the page @a11y', async ({ page }) => {
  await signInAs(page, 'ops.one', d);
  await page.goto('/portfolio');
  await page.getByTestId('portfolio-count').waitFor();
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to content' });
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
  await expect(page).toHaveURL(/\/portfolio$/);
});

test('the phone bar and its navigation drawer @a11y', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signInAs(page, 'ops.one', d);
  // A phone opens on what waits for the person holding it (decision 0041 D32).
  await page.getByTestId('work-line').first().waitFor();
  // The data rule stays in the bar, the navigation waits in the drawer.
  await expect(page.getByRole('status').filter({ hasText: 'synthetic data only' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
  await expectNoSeriousViolations(page);
  await page.getByRole('button', { name: 'Open navigation' }).click();
  const drawer = page.getByRole('dialog', { name: 'Navigation' });
  await expect(drawer.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await expectNoSeriousViolations(page);
  // A link in the drawer opens its page and closes the drawer.
  await drawer.getByRole('link', { name: 'Sponsors' }).click();
  await expect(page).toHaveURL(/\/sponsors$/);
  await expect(drawer).toHaveCount(0);
  await expect(page.getByRole('table', { name: 'Sponsors' })).toBeVisible();
});

/** The fields in view whose text is under 16 pixels: an iPhone zooms the page in on each it is given. */
const fieldsThatZoom = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    [
      ...document.querySelectorAll<HTMLElement>(
        'input:not([type="checkbox"], [type="radio"], [type="file"]), textarea, select',
      ),
    ]
      .filter((field) => field.getClientRects().length > 0)
      .map(
        (field) =>
          `${field.getAttribute('aria-label') ?? field.id}: ${getComputedStyle(field).fontSize}`,
      )
      .filter((field) => Number.parseFloat(field.slice(field.lastIndexOf(' '))) < 16),
  );

test('a phone does not zoom the page in on a field that is tapped', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signInAs(page, 'ops.one', d);
  await page.goto('/documents');
  await page.getByRole('searchbox').or(page.getByLabel('Search')).first().waitFor();
  expect(await fieldsThatZoom(page), 'the filters of a list').toEqual([]);
  // A form beside the page: words, a date, a number, a list that is typed into and a long note.
  await page.goto('/portfolio');
  await page.getByTestId('portfolio-count').waitFor();
  await page.getByRole('button', { name: 'Add holding' }).click();
  const form = page.getByRole('dialog');
  await form.getByRole('button', { name: 'Add holding' }).waitFor();
  expect(await form.getByRole('textbox').count()).toBeGreaterThan(3);
  expect(await fieldsThatZoom(page), 'a form').toEqual([]);
});

/** The animation each element a locator finds would run, as the browser computes it. */
async function animationNames(locator: Locator): Promise<string[]> {
  return locator.evaluateAll((els) => els.map((el) => getComputedStyle(el).animationName));
}

/** The same, for a pseudo-element of each element ('::before', '::after'). */
async function pseudoAnimationNames(locator: Locator, pseudo: string): Promise<string[]> {
  return locator.evaluateAll(
    (els, which) => els.map((el) => getComputedStyle(el, which).animationName),
    pseudo,
  );
}

/** Reads a locator's animations with motion allowed and then under the setting. */
async function movingThenStill(
  page: Page,
  read: () => Promise<string[]>,
  name: string,
): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const moving = await read();
  expect(moving.length).toBeGreaterThan(0);
  expect(moving.every((n) => n === name)).toBe(true);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect((await read()).every((n) => n === 'none')).toBe(true);
}

test('pages and loading states arrive composed under reduced motion @a11y', async ({ page }) => {
  await signInAs(page, 'ops.one', d);
  await page.goto('/sponsors');
  await page.getByRole('table', { name: 'Sponsors' }).waitFor();
  const sections = page.locator('.pb-main > section');
  // The page's sections rise in, which shows the rule reaches them; under the setting they do not.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const moving = await animationNames(sections);
  expect(moving.length).toBeGreaterThan(0);
  expect(moving.every((n) => n === 'pb-enter')).toBe(true);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect((await animationNames(sections)).every((n) => n === 'none')).toBe(true);

  // A page held pending: its skeleton neither fades in nor pulses.
  const SPONSOR_LIST = /\/api\/v1\/sponsors\?/;
  let release = (): void => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let asked = (): void => undefined;
  const requested = new Promise<void>((resolve) => {
    asked = resolve;
  });
  await page.route(SPONSOR_LIST, async (route) => {
    asked();
    await held;
    await route.continue();
  });
  await page.goto('/sponsors');
  await requested;
  const skeleton = page.locator('.pb-main > .pb-skeleton');
  await expect(skeleton).toHaveCount(1);
  expect(await animationNames(skeleton)).toEqual(['none']);
  const bars = await animationNames(skeleton.locator('.pb-skeleton-bar'));
  expect(bars.length).toBeGreaterThan(0);
  expect(bars.every((n) => n === 'none')).toBe(true);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  expect(await animationNames(skeleton)).toEqual(['pb-fade']);
  release();
  // Let the held request go on before the route is removed.
  await page.unrouteAll({ behavior: 'wait' });
  await page.getByRole('table', { name: 'Sponsors' }).waitFor();

  // The steps done fill their segments and the current tab draws its underline.
  await page.goto(`/pipeline/${closingDeal}`);
  const done = page.locator(".pb-steps > li[data-status='done']");
  await done.first().waitFor();
  await movingThenStill(page, () => pseudoAnimationNames(done, '::before'), 'pb-grow-x');
  await page.goto(`/portfolio/${openDeal}`);
  const tab = page.locator(".pb-tabs a[aria-current='page']");
  await tab.waitFor();
  await movingThenStill(page, () => pseudoAnimationNames(tab, '::after'), 'pb-tab-in');

  // The result of a command (refused here, so nothing is written) drops in beside the controls
  // and at the head of the log.
  await switchTo(page, 'deal.one', d);
  const COMMANDS = new RegExp(`/api/v1/opportunities/${sourcedDeal}/commands`);
  await page.route(COMMANDS, (route) =>
    route.fulfill({
      status: 422,
      contentType: 'application/problem+json',
      body: JSON.stringify({
        type: 'https://example.test/problems/workflow-precondition',
        title: 'Workflow precondition',
        status: 422,
        detail: 'Held back for the motion check.',
        request_id: 'motion-check',
      }),
    }),
  );
  await page.goto(`/pipeline/${sourcedDeal}`);
  await page
    .getByTestId('opportunity-stage-actions')
    .getByRole('button', { name: /^Advance/ })
    .click();
  const newest = page.locator('.pb-action-log > li:first-child');
  await expect(newest).toContainText('Held back for the motion check.');
  await movingThenStill(page, () => animationNames(newest), 'pb-drop');
  await movingThenStill(
    page,
    () => animationNames(page.locator('.pb-action-status > *')),
    'pb-drop',
  );
  await page.unrouteAll({ behavior: 'wait' });
});

test('the NAV sparkline draws in once and is still under reduced motion @a11y', async ({
  page,
}) => {
  await signInAs(page, 'ops.one', d);
  const line = page.getByTestId('home-tiles').locator('.pb-sparkline-line');
  await line.waitFor();
  await movingThenStill(page, () => animationNames(line), 'pb-draw');
  await movingThenStill(
    page,
    () => animationNames(page.getByTestId('home-tiles').locator('.pb-sparkline-dot')),
    'pb-fade',
  );
});

test('charts draw and grow in once and are still under reduced motion @a11y', async ({ page }) => {
  await signInAs(page, 'ops.one', d);
  await page.goto('/analytics');
  await page.getByTestId('exposure-nav').waitFor();
  // The entrance lasts about half a second and then clears itself; the document's animations are
  // slowed tenfold so it is still running when it is read. The tab is opened in the page, so the
  // slowed timeline is the one its charts start on.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Animation.enable');
  await cdp.send('Animation.setPlaybackRate', { playbackRate: 0.1 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page
    .getByRole('navigation', { name: 'Analytics' })
    .getByRole('link', { name: 'Performance' })
    .click();
  await page.locator('.pb-chart[data-entering] .pb-chart-line').first().waitFor();
  await page.locator('.pb-chart[data-entering] .pb-chart-bar').first().waitFor();
  const lines = page.locator('.pb-main .pb-chart-line');
  const bars = page.getByTestId('performance-contributions').locator('.pb-chart-bar');
  const moving = { lines: await animationNames(lines), bars: await animationNames(bars) };
  expect(moving.lines.length).toBeGreaterThan(0);
  expect(moving.lines.every((n) => n === 'pb-draw')).toBe(true);
  expect(moving.bars.length).toBeGreaterThan(0);
  expect(moving.bars.every((n) => n === 'pb-grow-x')).toBe(true);
  // Under the setting the entrance stops at once and its flag clears for good ...
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('.pb-chart[data-entering]')).toHaveCount(0);
  // ... and the stylesheet holds every mark still even while the flag is on.
  await page.evaluate(() => {
    for (const figure of document.querySelectorAll('.pb-chart')) {
      figure.setAttribute('data-entering', '');
    }
  });
  expect((await animationNames(lines)).every((n) => n === 'none')).toBe(true);
  expect((await animationNames(bars)).every((n) => n === 'none')).toBe(true);
  await cdp.send('Animation.setPlaybackRate', { playbackRate: 1 });
});

// ---- Every page added this round, at a laptop and a phone width --------------------------------

/** A page to scan and what shows once its own data has arrived. */
interface Visit {
  path: string;
  /** How it is opened, where its address alone does not lead there. */
  open?: (page: Page) => Promise<void>;
  ready: (page: Page) => Locator;
}

/** Home by its link: on a phone the portal's own address opens My work (decision 0041 D32). */
async function openHome(page: Page): Promise<void> {
  await page.goto('/work');
  await page.getByTestId('work-line').first().waitFor();
  const menu = page.getByRole('button', { name: 'Open navigation' });
  if (await menu.isVisible()) await menu.click();
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Home', exact: true })
    .click();
}

const heading = (page: Page): Locator => page.getByRole('heading', { level: 1 });
const banner = (page: Page): Locator => page.getByTestId('detail-banner');

function idOf<T>(item: T | undefined, what: string): T {
  if (item === undefined) throw new Error(`the dataset has no ${what}`);
  return item;
}

const walled = walledDeal(d).id;
/** An active equity position outside the wall, so operations sees every tab filled. */
const openDeal = idOf(
  full.investments.find(
    (i) => i.isActive && i.dealType === 'deal_type.co_invest_equity' && i.id !== walled,
  ),
  'active equity position outside the wall',
).id;
/** The vehicle with client commitments (two clients in one fund). */
const vehicle = idOf(
  full.vehicles.find((v) => v.name === 'Beach CV Opportunities I'),
  'CV fund',
).id;
/** The sponsor with the most active positions, so its 360 page has every section filled. */
const sponsor = idOf(
  [...full.sponsors]
    .map((s) => ({
      id: s.id,
      active: full.investments.filter((i) => i.sponsorId === s.id && i.isActive).length,
    }))
    .sort((a, b) => b.active - a.active || a.id.localeCompare(b.id))[0],
  'sponsor',
).id;
const client = idOf(full.clients[0], 'client').id;
const notice = idOf(
  full.capitalNotices.find((n) => n.scenarioTag === 'wire_change'),
  'wire change notice',
).id;
/** Phase 3 W2: the Proposed version of the wire change notice's counterparty, with its callback form. */
const wire = idOf(
  full.wireInstructions.find((w) => w.state === 'Proposed'),
  'proposed wire instruction',
).id;

const PORTFOLIO_PAGES: Visit[] = [
  { path: '/', open: openHome, ready: (p) => p.getByTestId('home-tiles') },
  { path: '/work?who=everyone', ready: (p) => p.getByTestId('work-line') },
  // The team schedule as a week, a month and a list (decision 0041 D50).
  ...['', '?view=month', '?view=list'].map((view) => ({
    path: `/schedule${view}`,
    ready: (p: Page) =>
      p.getByTestId('schedule-body').getByRole('button', { name: /Weekly meeting of the team/ }),
  })),
  ...ANALYTICS_TABS.map((t) => ({ path: t.to, ready: heading })),
  { path: '/portfolio/watchlist', ready: heading },
  { path: '/portfolio/monitoring', ready: (p) => p.getByTestId('monitoring-board') },
  { path: '/portfolio/vehicles', ready: (p) => p.getByRole('table', { name: 'Vehicles' }) },
  { path: `/portfolio/vehicles/${vehicle}`, ready: (p) => p.getByTestId('vehicle-banner') },
  { path: '/sponsors', ready: (p) => p.getByRole('table', { name: 'Sponsors' }) },
  { path: `/sponsors/${sponsor}`, ready: (p) => p.getByTestId('sponsor-banner') },
];
const WORKFLOW_PAGES: Visit[] = [
  { path: '/valuations', ready: heading },
  { path: '/capital-activity', ready: heading },
  { path: '/capital-activity/commitments', ready: heading },
  { path: `/capital-activity/${notice}`, ready: heading },
  // Phase 3 W2: capital activity (M16), the wire register, one instruction and the trade tickets.
  { path: '/capital-activity/wires', ready: (p) => p.getByTestId('wire-register') },
  { path: `/capital-activity/wires/${wire}`, ready: (p) => p.getByTestId('wire-instruction') },
  { path: '/capital-activity/tickets', ready: (p) => p.getByTestId('trade-tickets') },
  // The title stays while the report loads, so the scan waits for the report's own figures.
  { path: '/reporting', ready: (p) => p.getByTestId('weekly-tiles') },
  // Reporting packages (decision 0024): the list as operations reads it, with none started.
  { path: '/reporting/packages', ready: (p) => p.getByTestId('packages-card') },
  { path: '/reporting/clients', ready: heading },
  { path: `/reporting/clients/${client}`, ready: (p) => p.getByTestId('client-banner') },
  { path: '/assistants', ready: heading },
];
const ADMIN_PAGES: Visit[] = [
  { path: '/admin/audit', ready: heading },
  { path: '/admin/access', ready: heading },
  { path: '/admin/health', ready: heading },
  { path: '/data/taxonomy', ready: heading },
  { path: '/data/intake', ready: (p) => p.getByTestId('intake-upload') },
];
/** The rest of the router, so every route is scanned at both widths (the grid once its rows are in). */
const EARLIER_PAGES: Visit[] = [
  { path: '/portfolio', ready: (p) => p.getByTestId('portfolio-grid').locator('.ag-row') },
  { path: '/pipeline', ready: heading },
  { path: '/documents', ready: heading },
  { path: '/reporting/disclosures', ready: heading },
  { path: '/admin/flags', ready: heading },
  { path: '/data/missing', ready: (p) => p.getByTestId('what-to-add') },
  { path: '/data/health', ready: heading },
  { path: '/data/dictionary', ready: heading },
];
// Phase 3: W1 valuations (M10) and change requests (M11)
/** A Locked version outside the wall, so operations opens its screen with every card filled. */
const valuation = idOf(
  full.valuations.find((v) => v.investmentId !== walled && v.state === 'Locked'),
  'Locked valuation outside the wall',
).id;
const W1_PAGES: Visit[] = [
  { path: '/valuations/changes', ready: (p) => p.getByTestId('change-requests-card') },
  // Valuation suggestions (decision 0023): the tab as operations opens it, with none open.
  { path: '/valuations/suggestions', ready: (p) => p.getByTestId('suggestions-card') },
  { path: `/valuations/${valuation}`, ready: (p) => p.getByTestId('valuation-detail') },
];
// Phase 3: W3 pipeline (M5), diligence and closing (M8, M22)
/** The sourced deal (its template tasks all open) and the deal at Closing with its open checklist. */
const sourcedDeal = idOf(d.scenarios.sourced_deal?.[0], 'deal tagged sourced_deal');
const closingDeal = idOf(d.scenarios.closing_open?.[0], 'deal tagged closing_open');
/** A deal in Diligence behind a wall the approver is inside of. */
const diligenceDeal = idOf(d.scenarios.walled_opportunity?.[0], 'deal tagged walled_opportunity');
const W3_PAGES: Visit[] = [
  // Operations may not create, so the form shows under the notice that says so.
  { path: '/pipeline/new', ready: (p) => p.getByTestId('new-opportunity-form') },
  { path: `/pipeline/${sourcedDeal}`, ready: (p) => p.getByTestId('opportunity-detail') },
  { path: `/pipeline/${closingDeal}/closing`, ready: (p) => p.getByTestId('closing-panel') },
  // What was decided, the funds that come back and the closings of a month (decision 0041, D33).
  { path: '/pipeline/decisions', ready: (p) => p.getByRole('table', { name: 'Decisions' }) },
  {
    path: '/pipeline/coming-back',
    ready: (p) => p.getByRole('table', { name: 'Funds coming back' }),
  },
  { path: '/pipeline/closings', ready: (p) => p.getByTestId('closing-month').getByRole('table') },
  // The workspace tabs of a position that came through the pipeline (every seeded position has a
  // Closed opportunity and a confirmed closing), waited on the tab's own content, not the banner.
  { path: `/portfolio/${openDeal}/diligence`, ready: (p) => p.getByTestId('diligence-tasks') },
  { path: `/portfolio/${openDeal}/closing`, ready: (p) => p.getByTestId('closing-panel') },
];

const dealTabs = (id: string): Visit[] =>
  DEAL_TABS.map((t) => ({ path: `/portfolio/${id}${t.path}`, ready: banner }));

/**
 * Opens each page, waits for its own content and for every loading state to end (no busy
 * skeleton, no spinner), then scans it. Findings from every page are reported together.
 */
async function scanPages(page: Page, visits: readonly Visit[]): Promise<void> {
  const findings: string[] = [];
  for (const visit of visits) {
    await (visit.open === undefined ? page.goto(visit.path) : visit.open(page));
    await visit.ready(page).first().waitFor();
    await page.waitForLoadState('networkidle');
    await expect(page.locator('[aria-busy="true"], .fui-Spinner')).toHaveCount(0, {
      timeout: 20_000,
    });
    for (const v of await seriousViolations(page)) findings.push(`${visit.path} ${v}`);
  }
  expect(findings).toEqual([]);
}

/**
 * Stages what the intake pages need, as operations, and names them: the weekly list and the file
 * just staged, the look-through list and the run just reconciled, the queue and one exception on
 * it. Staged once per width, so the second time the same file is a duplicate and says so in the
 * search; the page is the same.
 */
async function stageIntakePages(page: Page): Promise<Visit[]> {
  await page.goto('/data/weekly');
  await page.getByLabel('Weekly values (CSV)').setInputFiles({
    name: weeklyDefects.fileName,
    mimeType: 'text/csv',
    buffer: Buffer.from(weeklyDefects.csv, 'utf8'),
  });
  await page.getByRole('button', { name: 'Stage weekly values' }).click();
  await expect(page).toHaveURL(/\/data\/weekly\/[0-9a-f-]{36}(\?duplicate=true)?$/);
  const weeklyFile = new URL(page.url()).pathname;

  await page.goto('/data/lookthrough');
  await page.getByTestId('lookthrough-run').getByRole('button', { name: 'Reconcile' }).click();
  await expect(page).toHaveURL(/\/data\/lookthrough\/[0-9a-f-]{36}(\?duplicate=true)?$/, {
    timeout: 30_000,
  });
  const run = new URL(page.url()).pathname;

  await page.goto('/data/exceptions');
  const exception = await page
    .getByRole('table', { name: 'Data exceptions' })
    .locator('a[href^="/data/exceptions/"]')
    .first()
    .getAttribute('href');
  if (exception === null) throw new Error('the queue lists no exception');

  return [
    { path: '/data/weekly', ready: (p) => p.getByTestId('weekly-upload') },
    { path: weeklyFile, ready: (p) => p.getByTestId('weekly-banner') },
    { path: '/data/lookthrough', ready: (p) => p.getByTestId('lookthrough-run') },
    { path: run, ready: (p) => p.getByTestId('lookthrough-banner') },
    { path: '/data/exceptions', ready: (p) => p.getByTestId('exceptions-table') },
    { path: exception, ready: (p) => p.getByTestId('exception-banner') },
  ];
}

/**
 * What the documents pages need before they can be scanned: the store indexed, as operations
 * through the API (idempotent). Then the hub, the newest document, the document waiting for review
 * with its classify form (the scan, until a journey classifies it), the review queue and the
 * expected-document tracker.
 */
async function documentPages(page: Page): Promise<Visit[]> {
  const headers = { authorization: 'Bearer ops.one' };
  expect((await page.request.post('/api/v1/documents/index', { headers })).ok()).toBe(true);
  const firstOf = async (path: string): Promise<string | undefined> => {
    const body = (await (await page.request.get(path, { headers })).json()) as {
      items: { id: string }[];
    };
    return body.items[0]?.id;
  };
  const newest = await firstOf('/api/v1/documents?limit=1');
  if (newest === undefined) throw new Error('the hub lists no document after the index');
  const queued = await firstOf('/api/v1/documents/review-queue?limit=1');
  return [
    { path: '/documents', ready: (p) => p.getByTestId('documents-table') },
    { path: `/documents/${newest}`, ready: (p) => p.getByTestId('document-banner') },
    ...(queued === undefined
      ? []
      : [{ path: `/documents/${queued}`, ready: (p: Page) => p.getByTestId('document-classify') }]),
    { path: '/documents/review', ready: heading },
    { path: '/documents/expected', ready: (p) => p.getByTestId('expected-table') },
  ];
}

/**
 * Indexes the hub and runs an extraction batch over the latest quarter's reports, as operations,
 * so the extraction pages have batches, runs and a run to review (the API processes the batch
 * before it answers). Run once per width; the index is idempotent and a second batch is one more.
 */
async function stageExtractionPages(page: Page): Promise<Visit[]> {
  await ensureExtractionOn(page, d);
  await indexDocuments(page);
  const batch = await startExtractionBatch(page, {
    periodEnd: latestQuarter(d),
    docType: 'doc_type.quarterly_financials',
  });
  const [run] = await listRuns(page, `&batchId=${batch.id}`);
  if (run === undefined) throw new Error('the extraction batch queued no run');
  return [
    { path: '/documents/extraction', ready: (p) => p.getByTestId('extraction-runs') },
    { path: `/documents/extraction/${run.id}`, ready: (p) => p.getByTestId('run-fields') },
  ];
}

for (const width of [1280, 390]) {
  test.describe(`at ${width} pixels wide`, () => {
    test.use({ viewport: { width, height: 900 } });

    test(`operations: home, analytics, watchlist, vehicles and sponsors @a11y`, async ({
      page,
    }) => {
      test.setTimeout(180_000);
      await signInAs(page, 'ops.one', d);
      await scanPages(page, PORTFOLIO_PAGES);
    });

    test(`operations: valuations, capital activity, reporting and assistants @a11y`, async ({
      page,
    }) => {
      test.setTimeout(180_000);
      await signInAs(page, 'ops.one', d);
      await scanPages(page, WORKFLOW_PAGES);
    });

    test(`operations: audit, access, integration health and taxonomy @a11y`, async ({ page }) => {
      test.setTimeout(120_000);
      await signInAs(page, 'ops.one', d);
      await scanPages(page, ADMIN_PAGES);
    });

    test(`operations: the positions grid and the earlier pages @a11y`, async ({ page }) => {
      test.setTimeout(120_000);
      await signInAs(page, 'ops.one', d);
      await scanPages(page, EARLIER_PAGES);
    });

    test(`operations: weekly values, look-through and the exceptions queue @a11y`, async ({
      page,
    }) => {
      test.setTimeout(180_000);
      await signInAs(page, 'ops.one', d);
      await scanPages(page, await stageIntakePages(page));
    });

    test(`operations: the document hub, a document, the review queue and the expected tracker @a11y`, async ({
      page,
    }) => {
      test.setTimeout(180_000);
      await signInAs(page, 'ops.one', d);
      await scanPages(page, await documentPages(page));
    });

    // Phase 3: W1 valuations and change requests
    test(`operations: the change request queue and a valuation version @a11y`, async ({ page }) => {
      test.setTimeout(120_000);
      await signInAs(page, 'ops.one', d);
      await scanPages(page, W1_PAGES);
    });

    // Phase 3: W3 pipeline, diligence and closing
    test(`operations: a new opportunity, an opportunity, a closing and the diligence and closing tabs @a11y`, async ({
      page,
    }) => {
      test.setTimeout(180_000);
      await signInAs(page, 'ops.one', d);
      await scanPages(page, W3_PAGES);
    });

    // Decision 0041, D33: only an approver answers whether there is a conflict and votes with every
    // other role, so the deal's cards are scanned once more with those forms open.
    test(`an approver: a deal in diligence with its conflict look, shares and papers @a11y`, async ({
      page,
    }) => {
      test.setTimeout(120_000);
      await signInAs(page, 'head.one', d);
      await scanPages(page, [
        {
          path: `/pipeline/${diligenceDeal}`,
          ready: (p) => p.getByTestId('conflict-form').getByRole('button', { name: 'Record it' }),
        },
      ]);
    });

    // Review finding D1-06: the allocation of the deal at Closing (three client lines) as a
    // reader who is shown none of them, and with the client breakdown opened from the keyboard.
    test(`a viewer and an auditor: the allocation with lines not shown and with the client breakdown open @a11y`, async ({
      page,
    }) => {
      test.setTimeout(180_000);
      const hidden = (p: Page): Locator => p.getByTestId('allocations-hidden-lines');
      await signInAs(page, 'viewer.one', d);
      await scanPages(page, [
        { path: `/pipeline/${closingDeal}`, ready: hidden },
        { path: `/pipeline/${closingDeal}/closing`, ready: hidden },
      ]);
      await signInAs(page, 'audit.one', d);
      for (const path of [`/pipeline/${closingDeal}`, `/pipeline/${closingDeal}/closing`]) {
        await page.goto(path);
        const toggle = page.getByRole('button', { name: /^Client breakdown \(3 lines\)/ });
        await toggle.focus();
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
        await page.keyboard.press('Enter');
        await expect(toggle).toHaveAttribute('aria-expanded', 'true');
        await expect(page.getByRole('row', { name: /Client Alpha Pension/ })).toBeVisible();
        await expect(hidden(page)).toHaveCount(0);
        await expectNoSeriousViolations(page);
      }
    });

    test(`operations: every deal workspace tab @a11y`, async ({ page }) => {
      test.setTimeout(180_000);
      await signInAs(page, 'ops.one', d);
      await scanPages(page, dealTabs(openDeal));
    });

    test(`approver: every deal workspace tab of the walled deal @a11y`, async ({ page }) => {
      test.setTimeout(180_000);
      await signInAs(page, 'head.one', d);
      await scanPages(page, dealTabs(walled));
    });

    test(`operations: extraction batches, runs and a run review @a11y`, async ({ page }) => {
      test.setTimeout(180_000);
      await signInAs(page, 'ops.one', d);
      await scanPages(page, await stageExtractionPages(page));
    });
  });
}
