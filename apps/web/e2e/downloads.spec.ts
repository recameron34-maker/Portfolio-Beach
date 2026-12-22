import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import type { Locator, Page, Response } from '@playwright/test';
import { LISTS, auditPage, mayCall, principal } from '@pb/contracts';
import type { ListDefinition, Principal } from '@pb/contracts';
import { generateDataset } from '@pb/synthetic';
import { ANALYTICS_TABS, DEAL_TABS } from '../src/app/nav.js';
import { differences, readTableFile, shownIn } from '../src/test/same-table.js';
import type { ShownTable, TableFileRead } from '../src/test/same-table.js';
import {
  apiCall,
  ensureExtractionOn,
  generateExpectedDocuments,
  indexDocuments,
  latestQuarter,
  listRuns,
  loadDataset,
  signInAs,
  startExtractionBatch,
  walledDeal,
} from './fixtures.js';

/**
 * Every table of the portal, taken away by three people who may see different parts of one book
 * (decision 0041, D31). Each file is the table on the page row by row; each figure in it is one the
 * API gave this person, to the cent; nothing in it comes from past a wall; and the audit trail has
 * one event for each, no more.
 */
const d = loadDataset();
const full = generateDataset({ profile: 'small', seed: 42 });
const walled = walledDeal(d);

/** What stands behind the wall is in the files of the last of them and of nobody else. */
const PEOPLE = [
  { who: 'viewer.one', is: 'a viewer', isInside: false },
  { who: 'ops.one', is: 'operations', isInside: false },
  { who: 'deal.three', is: 'a deal team member inside the wall', isInside: true },
];

function idOf<T extends { id: string }>(rows: readonly T[], is: (row: T) => boolean): string {
  const found = rows.find((row) => row.id !== walled.id && is(row));
  if (found === undefined) throw new Error('the dataset has no such record');
  return found.id;
}
const equity = idOf(
  full.investments,
  (i) => i.isActive && i.dealType === 'deal_type.co_invest_equity',
);
const credit = idOf(
  full.investments,
  (i) => i.isActive && i.dealType === 'deal_type.private_credit',
);
const vehicle = idOf(full.vehicles, (v) => v.name === 'Beach CV Opportunities I');
const { sponsorId: sponsor = '' } = full.investments.find((i) => i.id === equity) ?? {};
const valuation = idOf(
  full.valuations,
  (v) => v.investmentId !== walled.id && v.state === 'Locked',
);
const notice = idOf(full.capitalNotices, (n) => n.scenarioTag === 'wire_change');
const wire = idOf(full.wireInstructions, (w) => w.state === 'Proposed');
const [closing = ''] = d.scenarios.closing_open ?? [];

/** Every page with a table; one record of each kind stands for the others. */
const PAGES = (run: string): string[] => [
  '/',
  '/portfolio',
  '/portfolio/vehicles',
  `/portfolio/vehicles/${vehicle}`,
  '/portfolio/watchlist',
  '/portfolio/monitoring',
  ...DEAL_TABS.map(({ path }) => `/portfolio/${equity}${path}`),
  `/portfolio/${credit}/performance`,
  '/pipeline',
  `/pipeline/${closing}`,
  `/pipeline/${closing}/closing`,
  '/sponsors',
  `/sponsors/${sponsor}`,
  '/documents',
  '/documents/review',
  '/documents/expected',
  '/documents/extraction',
  `/documents/extraction/${run}`,
  '/valuations',
  `/valuations/${valuation}`,
  '/valuations/changes',
  '/valuations/suggestions',
  '/capital-activity',
  `/capital-activity/${notice}`,
  '/capital-activity/commitments',
  '/capital-activity/wires',
  `/capital-activity/wires/${wire}`,
  '/capital-activity/tickets',
  '/reporting',
  '/reporting/clients',
  '/reporting/packages',
  ...ANALYTICS_TABS.map(({ to }) => to),
  '/admin/flags',
  '/admin/access',
  '/admin/health',
  '/data/missing',
  '/data/dictionary',
  '/data/taxonomy',
  '/data/records',
  '/data/records/cash_flow',
];

/** Every figure the API gave this page, to look one up in. */
class Given {
  private readonly answers: Promise<unknown>[] = [];
  private figures: number[] = [];

  constructor(page: Page) {
    page.on('response', (response: Response) => {
      if (new URL(response.url()).pathname.startsWith('/api/v1/'))
        this.answers.push(response.json().catch(() => null));
    });
  }

  async read(): Promise<void> {
    const found = new Set(this.figures);
    const walk = (value: unknown): void => {
      if (typeof value === 'number') found.add(value);
      else if (typeof value === 'string') {
        if (/^-?\d+(?:\.\d+)?$/.test(value)) found.add(Number(value));
      } else if (typeof value === 'object' && value !== null) Object.values(value).forEach(walk);
    };
    for (const answer of await Promise.all(this.answers.splice(0))) walk(answer);
    this.figures = [...found].sort((a, b) => a - b);
  }

  has(figure: number, within: number): boolean {
    let [low, high] = [0, this.figures.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((this.figures[middle] ?? 0) < figure - within) low = middle + 1;
      else high = middle;
    }
    return Math.abs((this.figures[low] ?? Infinity) - figure) <= within;
  }
}

const NUMBER = /^-?\d+(?:\.\d+)?(?:E[-+]?\d+)?$/i;
/** The figures of a file the API did not give, an amount held to the cent. */
function worked(given: Given, { headings, rows }: TableFileRead): string[] {
  return rows.flatMap((row, r) =>
    row.flatMap(({ text, format }, c) => {
      if (format === 'text' || format === 'none' || format.startsWith('mmm')) return [];
      const figure = Number(text);
      const within = format === '#,##0.00' ? 0.005 : Math.abs(figure) * 1e-9 + 1e-12;
      return NUMBER.test(text) && given.has(figure, within)
        ? []
        : [`row ${r + 1}, ${headings[c]}: ${text} is no figure of the API's`];
    }),
  );
}

/** The table a button takes away: the one it stands under, or the first one after it. */
async function tableOf(button: Locator): Promise<ShownTable | null> {
  const table = await button.evaluateHandle((node) => {
    const foot = node.closest('.pb-table-foot');
    if (foot !== null) return foot.previousElementSibling?.querySelector('table') ?? null;
    const after = [...document.querySelectorAll('.pb-table-wrap table')].filter(
      (other) => (node.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
    );
    return after[0] ?? null;
  });
  const element = table.asElement();
  return element === null ? null : element.evaluate(shownIn);
}

/** Waits until the page has everything it asked for. */
async function arrived(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle');
  await expect(page.locator('[aria-busy="true"], .fui-Spinner')).toHaveCount(0, {
    timeout: 20_000,
  });
}

interface Taken {
  path: string;
  title: string;
  file: TableFileRead;
  shown: ShownTable | null;
}

/** Presses every Download of a page and reads what came of it. */
async function takeAll(page: Page, path: string): Promise<Taken[]> {
  await page.goto(path);
  await arrived(page);
  // What is folded away is in the file too, so it is opened to be held against it.
  const more = page.getByRole('main').getByRole('button', { name: /^Show \d+ more$/ });
  while ((await more.count()) > 0) await more.first().click();
  const buttons = page.getByRole('main').getByRole('button', { name: /^Download: / });
  const taken: Taken[] = [];
  for (let at = 0; at < (await buttons.count()); at += 1) {
    const button = buttons.nth(at);
    const title = ((await button.getAttribute('aria-label')) ?? '').slice('Download: '.length);
    // The file of everything has a test of its own (lists.spec.ts).
    if (title.startsWith('Everything, for your own models')) continue;
    const shown = await tableOf(button);
    const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
    const bytes = readFileSync(await download.path());
    taken.push({ path, title, shown, file: await readTableFile(new Uint8Array(bytes)) });
  }
  return taken;
}

/** How many files the trail says a person took. */
async function eventsOf(page: Page, { userId }: Principal): Promise<number> {
  let count = 0;
  let older = '';
  do {
    const { items, nextCursor } = await apiCall(
      page,
      'GET',
      `/api/v1/audit/events?limit=100&action=list.export&actorId=${userId}${older}`,
      'audit.one',
      auditPage,
    );
    count += items.length;
    older = nextCursor === null ? '' : `&cursor=${encodeURIComponent(nextCursor)}`;
  } while (older !== '');
  return count;
}

let run = '';
test.beforeAll(async ({ browser }) => {
  // Documents, the expected ones and an extraction run are there once operations has asked for them.
  const page = await browser.newPage();
  await indexDocuments(page);
  await generateExpectedDocuments(page, latestQuarter(d));
  await ensureExtractionOn(page, d);
  const batch = await startExtractionBatch(page, {
    periodEnd: latestQuarter(d),
    docType: 'doc_type.quarterly_financials',
  });
  run = (await listRuns(page, `&batchId=${batch.id}`))[0]?.id ?? '';
  await page.close();
});

for (const { who, is, isInside } of PEOPLE)
  test(`every table that ${is} takes away is the table on the page`, async ({ page }) => {
    test.setTimeout(480_000);
    await signInAs(page, who, d);
    const me = await apiCall(page, 'GET', '/api/v1/auth/me', who, principal);
    const before = await eventsOf(page, me);
    const given = new Given(page);
    const files: Taken[] = [];
    const wrong: string[] = [];
    for (const path of PAGES(run)) {
      const taken = await takeAll(page, path);
      await given.read();
      for (const { title, file, shown } of taken) {
        const say = (what: string): string => `${path}, ${title}: ${what}`;
        if (shown !== null) wrong.push(...differences(shown, file).map(say));
        wrong.push(...worked(given, file).map(say));
        if (file.about.get('Made by') !== me.displayName) wrong.push(say('says another maker'));
        if (file.about.get('Rows') !== String(file.rows.length))
          wrong.push(say(`says ${file.about.get('Rows')} rows and has ${file.rows.length}`));
      }
      files.push(...taken);
    }
    expect(wrong).toEqual([]);

    // Every page's own list was among them, of those this person reads and that hold anything.
    const titles = new Set(files.map(({ title }) => title));
    const missed = Object.values<ListDefinition>(LISTS).filter(
      ({ title, page: at, route }) =>
        at !== undefined && mayCall(me.roles, 'GET', route) && !titles.has(title),
    );
    expect(missed.map(({ title }) => title)).toEqual([]);

    const names = files.filter(({ file }) =>
      file.rows.flat().some(({ text }) => text.includes(walled.companyName)),
    );
    if (isInside) expect(names.map(({ title }) => title)).toContain('Positions');
    else expect(names.map(({ path, title }) => `${path}, ${title}`)).toEqual([]);

    expect((await eventsOf(page, me)) - before).toBe(files.length);
  });
