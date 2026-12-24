import { expect, test } from '@playwright/test';
import type { Page, Request } from '@playwright/test';
import { LISTS, auditPage, mayCall, principal } from '@pb/contracts';
import type { ListDefinition, Principal } from '@pb/contracts';
import { generateDataset } from '@pb/synthetic';
import { z } from 'zod';
import { ANALYTICS_TABS, DEAL_TABS } from '../src/app/nav.js';
import type { TableFileRead } from '../src/test/same-table.js';
import { hasItsOwnTest, takeTables } from './downloads.js';
import type { Taken } from './downloads.js';
import {
  apiCall,
  ensureExtractionOn,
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
 * one event for each, no more. What only stands there once a file was read or a package was made is
 * held to its table where that is done (takeTables in the specs of the intakes, the packages, the
 * closing and the suggestions).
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
const client = idOf(full.clients, () => true);
const { sponsorId: sponsor = '', portfolioCompanyId: company = '' } =
  full.investments.find((i) => i.id === equity) ?? {};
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
  '/portfolio/companies',
  `/portfolio/companies/${company}`,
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
  '/capital-activity/cash-flows',
  '/capital-activity/wires',
  `/capital-activity/wires/${wire}`,
  '/capital-activity/tickets',
  '/reporting',
  '/reporting/clients',
  `/reporting/clients/${client}`,
  '/reporting/packages',
  ...ANALYTICS_TABS.map(({ to }) => to),
  '/admin/flags',
  '/admin/access',
  '/admin/health',
  '/data/missing',
  '/data/exceptions',
  '/data/weekly',
  '/data/dictionary',
  '/data/taxonomy',
  '/data/records',
  '/data/records/cash_flow',
];

/** What the pages asked the API: what is still under way, and every figure it answered. */
class Answers {
  private readonly bodies: Promise<unknown>[] = [];
  private figures: number[] = [];
  readonly underWay = new Set<Request>();

  constructor(page: Page) {
    const isApi = (request: Request): boolean =>
      new URL(request.url()).pathname.startsWith('/api/v1/');
    page.on('request', (request) => {
      if (isApi(request)) this.underWay.add(request);
    });
    page.on('requestfailed', (request) => {
      this.underWay.delete(request);
    });
    page.on('requestfinished', (request) => {
      if (!isApi(request)) return;
      this.underWay.delete(request);
      this.bodies.push(
        request
          .response()
          .then((response): Promise<unknown> | null => response?.json() ?? null)
          .catch(() => null),
      );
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
    for (const body of await Promise.all(this.bodies.splice(0))) walk(body);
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
/** What left us is below zero in an answer, and stands without its sign under this heading. */
const TURNED = 'Paid out';
/** The figures of a file the API did not give, an amount held to the cent. */
function workedOut(answers: Answers, { headings, rows }: TableFileRead): string[] {
  return rows.flatMap((row, r) =>
    row.flatMap(({ text, format }, c) => {
      if (format === 'text' || format === 'none' || format.startsWith('mmm')) return [];
      const figure = Number(text);
      const within = format === '#,##0.00' ? 0.005 : Math.abs(figure) * 1e-9 + 1e-12;
      const isGiven =
        answers.has(figure, within) || (headings[c] === TURNED && answers.has(-figure, within));
      return NUMBER.test(text) && isGiven
        ? []
        : [`row ${r + 1}, ${headings[c]}: ${text} is no figure of the API's`];
    }),
  );
}

const QUIET_CHECKS = 3;
/** Goes to a page as a link would, and waits until it has everything it asks for. */
async function open(page: Page, answers: Answers, path: string): Promise<void> {
  await page.evaluate((to) => window.history.pushState(null, '', to), path);
  const waiting = page.locator('[aria-busy="true"], .fui-Spinner');
  let quiet = 0;
  await expect
    .poll(
      async () => {
        quiet = answers.underWay.size === 0 && (await waiting.count()) === 0 ? quiet + 1 : 0;
        return quiet;
      },
      { message: `${path} has all it asks for`, intervals: [100], timeout: 20_000 },
    )
    .toBeGreaterThanOrEqual(QUIET_CHECKS);
}

/** The page of the weekly files shows those alone of all that were given to the intake. */
const PART_SHOWN: Readonly<Record<string, string>> = { '/intake/files': '?source=weekly' };

/** Whether a list holds anything for a person: one that does not has no table to take away. */
async function holdsAny(page: Page, who: string, route: string): Promise<boolean> {
  const asked = `/api/v1${route}${PART_SHOWN[route] ?? ''}`;
  const list = z.object({ items: z.array(z.unknown()) });
  return (await apiCall(page, 'GET', asked, who, list)).items.length > 0;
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
  // Documents and an extraction run are there once operations has asked for them.
  const page = await browser.newPage();
  await indexDocuments(page);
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
    // From before the first page asks for anything, or its figures would be nobody's.
    const answers = new Answers(page);
    await signInAs(page, who, d);
    const me = await apiCall(page, 'GET', '/api/v1/auth/me', who, principal);
    const before = await eventsOf(page, me);
    const files: (Taken & { path: string })[] = [];
    const wrong: string[] = [];
    for (const path of PAGES(run)) {
      await open(page, answers, path);
      const taken = await takeTables(page);
      await answers.read();
      for (const { title, file, wrong: unlike } of taken) {
        const says = file.about.get('Made by');
        wrong.push(
          ...[
            ...unlike,
            ...workedOut(answers, file).map((what) => `${title}: ${what}`),
            ...(says === me.displayName ? [] : [`${title}: made by ${says}`]),
          ].map((what) => `${path}, ${what}`),
        );
      }
      files.push(...taken.map((one) => ({ path, ...one })));
    }
    expect(wrong).toEqual([]);

    // Every page's own list was among them, of those this person reads and that hold anything.
    const missed: string[] = [];
    for (const { title, page: at, route } of Object.values<ListDefinition>(LISTS)) {
      if (at === undefined || hasItsOwnTest(title) || !mayCall(me.roles, 'GET', route)) continue;
      if (files.some((file) => file.title.startsWith(title))) continue;
      if (await holdsAny(page, who, route)) missed.push(title);
    }
    expect(missed).toEqual([]);

    const names = files.filter(({ file }) =>
      file.rows.flat().some(({ text }) => text.includes(walled.companyName)),
    );
    if (isInside) expect(names.map(({ title }) => title)).toContain('Positions');
    else expect(names.map(({ path, title }) => `${path}, ${title}`)).toEqual([]);

    expect((await eventsOf(page, me)) - before).toBe(files.length);
  });
