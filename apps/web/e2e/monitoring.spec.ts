import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';
import { addDays, latestQuarterEndOnOrBefore } from '@pb/calc';
import { investmentPage } from '@pb/contracts';
import type { InvestmentSummary } from '@pb/contracts';
import { generateDataset, generateDocuments } from '@pb/synthetic';
import type { DocumentSet } from '@pb/synthetic';
import brand from '../../../config/brand.json' with { type: 'json' };
import definitions from '../../../config/definitions.json' with { type: 'json' };
import { loadDataset, signInAs, switchTo, walledDeal } from './fixtures.js';

/**
 * The monitoring board (docs/04 M9, decision 0012) over the real API: after the document set is
 * indexed and a batch has run over the quarter's reports, operations reads the board under the Portfolio tabs, pins the quarter, moves the
 * as-of day past the grace period and past the missing threshold and sees the late_financials
 * investment turn late, then missing; the rows with a run show its state, its flags and a link
 * to its review; a quarter the record approved shows as approved (with the placeholder where the
 * seed recorded no time); the CSV export holds the header plus one line per row the reader sees;
 * the walled position is absent for a non-member and present for a wall member (SEC-5.3).
 * Everything is built from the dataset the API is seeded with (small profile, seed 42), so the
 * expectations name the rows; the positions on the board are read from the API at run time,
 * since the specs share one API process and a journey that runs earlier may have added one.
 */
const d = loadDataset();
const full = generateDataset({ profile: 'small', seed: 42 });
const set: DocumentSet = generateDocuments(full);
const quarterEnd = latestQuarterEndOnOrBefore(full.asOf);
const dueDate = addDays(quarterEnd, definitions.documents.expectedDueDaysAfterQuarterEnd);
const lateDay = addDays(dueDate, definitions.documents.lateAfterDays + 1);
const missingDay = addDays(dueDate, definitions.documents.missingAfterDays + 1);
const walled = walledDeal(d);
const leftOut = set.expectations.lateFinancials;
if (leftOut === null) throw new Error('the document set names no late_financials investment');

/** The positions the seed holds on the quarter end, as the API's loaders judge them: entered by then and not exited by then. */
const seededHeld = full.investments.filter(
  (i) => i.entryDate <= quarterEnd && (i.exitDate === null || i.exitDate > quarterEnd),
);

/** A date as the page shows it, for example "Aug 30, 2025" (written independently of src/lib/format.ts). */
const shownDate = (isoDate: string): string =>
  new Date(`${isoDate}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });

/** "Q2 2025 (Jun 30, 2025)": how the quarter picker names a quarter end. */
const quarterOption = (isoDate: string): string =>
  `Q${Math.ceil(Number(isoDate.slice(5, 7)) / 3)} ${isoDate.slice(0, 4)} (${shownDate(isoDate)})`;

/** A run state as the page words it ("Needs retry"); written independently of src/lib/states.ts. */
const shownState = (state: string): string => (state === 'NeedsRetry' ? 'Needs retry' : state);

interface IndexCounts {
  indexed: number;
  duplicates: number;
  unchanged: number;
}

interface BoardRow {
  investmentId: string;
  documentId: string | null;
  investmentNumber: string;
  companyName: string;
  documentStatus: string;
  runId: string | null;
  runState: string | null;
  flagsCount: number;
  approval: string;
  approvedAt: string | null;
}

interface Board {
  rows: BoardRow[];
  counts: Record<string, number>;
}

const asUser = (externalId: string): Record<string, string> => ({
  authorization: `Bearer ${externalId}`,
});

/**
 * What the board reads, staged through the API as the intake spec does: the document set that
 * scripts/e2e-api.mjs wrote into the store is indexed, ai.extraction is switched on (audited, as
 * platform_admin) and a batch runs over the quarter's reports so the rows carry runs. Every call
 * is idempotent or additive, since the specs share one API process: a second index finds
 * everything unchanged, a second batch adds newer runs.
 */
async function prepare(request: APIRequestContext): Promise<void> {
  const index = await request.post('/api/v1/documents/index', { headers: asUser('ops.one') });
  expect(index.ok(), `index answered ${index.status()}`).toBe(true);
  const counts = (await index.json()) as IndexCounts;
  expect(counts.indexed + counts.duplicates + counts.unchanged).toBe(set.expectations.total);

  const flag = await request.patch('/api/v1/flags/ai.extraction', {
    headers: asUser('admin.one'),
    data: { enabled: true, reason: 'monitoring journey: extraction on for the batch' },
  });
  expect(flag.ok(), `flag answered ${flag.status()}`).toBe(true);

  const batch = await request.post('/api/v1/extraction/batches', {
    headers: asUser('ops.one'),
    data: { periodEnd: quarterEnd, docType: 'doc_type.quarterly_financials' },
  });
  expect(batch.status(), `batch answered ${batch.status()}`).toBe(201);
}

async function boardFor(
  request: APIRequestContext,
  externalId: string,
  asOf: string,
): Promise<Board> {
  const res = await request.get(`/api/v1/monitoring/board?asOf=${asOf}&periodEnd=${quarterEnd}`, {
    headers: asUser(externalId),
  });
  expect(res.ok(), `board answered ${res.status()}`).toBe(true);
  return (await res.json()) as Board;
}

/**
 * The positions held on the quarter end as the API serves them to a reader: the portfolio list
 * under the board's own predicate (entered by the quarter end and not exited by it, the loaders'
 * heldOn), read at run time rather than taken from the seed, because a journey that runs earlier
 * may close a deal into a new position (journey 6 closes the sourced deal on the as-of date, the
 * quarter end here). The board is one row per position held on the quarter end that the reader
 * may see, so this list is what its row count must match.
 */
async function heldPositions(
  request: APIRequestContext,
  externalId: string,
): Promise<InvestmentSummary[]> {
  const res = await request.get(`/api/v1/investments?asOf=${quarterEnd}&active=true&limit=200`, {
    headers: asUser(externalId),
  });
  expect(res.ok(), `investments answered ${res.status()}`).toBe(true);
  const positions = investmentPage.parse(await res.json());
  expect(positions.nextCursor, 'the small profile fits in one page').toBeNull();
  return positions.items;
}

/**
 * A position whose report of the quarter has not come: the one the document set leaves out. A
 * journey that ran earlier may have added its figures from the update workbook, which answers the
 * report as well; then it is the position that a journey made of a deal, which has no report yet.
 */
async function withoutReport(request: APIRequestContext): Promise<BoardRow> {
  const { rows } = await boardFor(request, 'ops.one', quarterEnd);
  const open = rows.filter((row) => row.documentStatus === 'expected');
  const found = open.find((row) => row.investmentId === leftOut?.investmentId) ?? open[0];
  if (found === undefined) throw new Error('every position has its report of the quarter');
  return found;
}

const boardTable = (page: Page) => page.getByRole('table', { name: 'Monitoring board' });
const rowFor = (page: Page, investmentNumber: string) =>
  boardTable(page).getByRole('row').filter({ hasText: investmentNumber });
const tile = (page: Page, label: string) =>
  page.getByTestId('monitoring-tiles').getByRole('group', { name: label });

/** Pins the quarter in the picker and judges the board on the given day. */
async function judgeOn(page: Page, asOf: string): Promise<void> {
  await page.getByRole('combobox', { name: 'Quarter' }).click();
  await page.getByRole('option', { name: quarterOption(quarterEnd) }).click();
  // Exact: the header's postmark is named in a sentence that says "as of" too.
  await page.getByLabel('As of', { exact: true }).fill(asOf);
  await expect(page.getByText(`, as of ${shownDate(asOf)}`)).toBeVisible();
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
}

test('operations reads the board, sees the late report turn late then missing, the runs and approvals, and exports the rows it may see; a wall member sees one more', async ({
  page,
}) => {
  test.setTimeout(180_000);
  expect(leftOut.periodEnd, 'the absent report is the latest quarter').toBe(quarterEnd);
  await prepare(page.request);
  const late = await withoutReport(page.request);

  // The positions each reader is served: every seeded position outside the wall reaches
  // operations and the walled one never does; the wall member is served exactly one more, the
  // walled one (SEC-5.3).
  const heldOutsideWall = await heldPositions(page.request, 'ops.one');
  const held = await heldPositions(page.request, 'deal.three');
  const outsideIds = new Set(heldOutsideWall.map((i) => i.id));
  for (const i of seededHeld)
    expect(outsideIds.has(i.id), i.investmentNumber).toBe(i.id !== walled.id);
  expect(held.length).toBe(heldOutsideWall.length + 1);
  expect(held.map((i) => i.id).sort()).toEqual([...outsideIds, walled.id].sort());

  await signInAs(page, 'ops.one', d);
  await page.goto('/portfolio/monitoring');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Monitoring');
  await expect(
    page.getByRole('navigation', { name: 'Portfolio' }).getByRole('link', { name: 'Monitoring' }),
  ).toHaveAttribute('aria-current', 'page');
  await expect(page.getByTestId('monitoring-board')).toBeVisible();
  await expect(page.getByText(`Quarter ended ${shownDate(quarterEnd)}`)).toBeVisible();

  // One row per position held on the quarter end, the walled one absent for a non-member (SEC-5.3).
  await expect(boardTable(page).getByRole('row')).toHaveCount(heldOutsideWall.length + 1);
  await expect(boardTable(page)).not.toContainText(walled.companyName);
  await expect(page.getByText(`${heldOutsideWall.length} positions`)).toBeVisible();

  // On the clock's today the absent report is still expected and says when it is due.
  const lateRow = rowFor(page, late.investmentNumber);
  await expect(lateRow).toContainText(late.companyName);
  await expect(lateRow).toContainText('Expected');
  // The Due column holds the date and, under it, how far off it is.
  const dueCell = lateRow.locator('td').nth(5);
  await expect(dueCell).toHaveText(
    `${shownDate(dueDate)}due in ${definitions.documents.expectedDueDaysAfterQuarterEnd} days`,
  );
  await expect(lateRow.getByRole('link', { name: late.companyName })).toHaveAttribute(
    'href',
    `/portfolio/${late.investmentId}`,
  );
  // No report, so no run and no flags: the placeholder, never a zero (rule 10).
  await expect(lateRow.getByRole('link', { name: `Run, ${late.companyName}` })).toHaveCount(0);
  await expect(lateRow.locator('td').nth(7)).toHaveText(brand.missingValue);

  // Past the grace period the report is late; past the missing threshold it is missing.
  await judgeOn(page, lateDay);
  await expect(lateRow).toContainText('Late');
  await expect(lateRow).toContainText(`${definitions.documents.lateAfterDays + 1} days past due`);
  await expect(tile(page, 'Late')).toContainText(/[1-9]/);
  await judgeOn(page, missingDay);
  await expect(lateRow).toContainText('Missing');
  await expect(lateRow).toContainText(
    `${definitions.documents.missingAfterDays + 1} days past due`,
  );
  await expect(tile(page, 'Missing')).toContainText(/[1-9]/);

  // The API's own answer for the same day names the rows to check against the page.
  const board = await boardFor(page.request, 'ops.one', missingDay);
  expect(board.rows).toHaveLength(heldOutsideWall.length);
  for (const [label, key] of [
    ['Expected', 'expected'],
    ['Received', 'received'],
    ['Late', 'late'],
    ['Missing', 'missing'],
    ['In review', 'inReview'],
    ['Approved', 'approved'],
  ] as const) {
    await expect(tile(page, label)).toContainText(String(board.counts[key]));
  }

  // The batch gave every received report a run: its state, its flags and a link to its review.
  const withRuns = board.rows.filter((r) => r.runId !== null);
  expect(withRuns.length, 'the batch left runs on the board').toBeGreaterThan(0);
  for (const r of withRuns) {
    const row = rowFor(page, r.investmentNumber);
    await expect(row).toContainText(shownState(r.runState ?? ''));
    await expect(row.locator('td').nth(7)).toHaveText(String(r.flagsCount));
    await expect(row.getByRole('link', { name: `Run, ${r.companyName}` })).toHaveAttribute(
      'href',
      `/documents/extraction/${r.runId ?? ''}`,
    );
  }
  for (const r of board.rows.filter((row) => row.documentStatus === 'received')) {
    const row = rowFor(page, r.investmentNumber);
    await expect(row).toContainText('Received');
    const paper = row.getByRole('link', { name: `Document, ${r.companyName}` });
    // Where its figures were added without the report, there is no document to open.
    if (r.documentId === null) await expect(paper).toHaveCount(0);
    else await expect(paper).toHaveAttribute('href', `/documents/${r.documentId}`);
  }

  // A quarter the record approved reads as approved; the seed records no time, so the page says
  // the date is not recorded where the date would be (rule 10), and a run awaiting review reads
  // pending.
  const approved = board.rows.find((r) => r.approval === 'approved');
  expect(approved, 'the seed approves at least one quarter on the board').toBeDefined();
  if (approved !== undefined) {
    const row = rowFor(page, approved.investmentNumber);
    await expect(row).toContainText('Approved');
    await expect(row.locator('td').last()).toContainText(
      approved.approvedAt === null
        ? 'date not recorded'
        : shownDate(approved.approvedAt.slice(0, 10)),
    );
  }
  for (const r of board.rows.filter((row) => row.approval === 'pending'))
    await expect(rowFor(page, r.investmentNumber)).toContainText('Pending');

  // The export is the same rows as CSV: the header line plus one line per row, nothing else.
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export CSV' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe(`monitoring-board-${quarterEnd}.csv`);
  const saved = await download.path();
  const lines = readFileSync(saved, 'utf8').split('\n');
  expect(lines[0]).toBe(
    'investmentNumber,companyName,vehicleName,sponsorFundName,dealType,periodEnd,documentStatus,dueDate,ageDays,runState,flagsCount,approval,approvedAt,investmentId,expectedDocumentId,documentId,runId',
  );
  expect(lines[lines.length - 1]).toBe('');
  expect(lines).toHaveLength(board.rows.length + 2);
  expect(lines.some((line) => line.includes(walled.companyName))).toBe(false);
  const lateLine = lines.find((line) => line.startsWith(`${late.investmentNumber},`));
  expect(lateLine).toBeDefined();
  expect(lateLine).toContain(`,${quarterEnd},missing,${dueDate},`);
  await expect(page.getByTestId('monitoring-action-status')).toContainText(
    `Exported ${board.rows.length} rows to monitoring-board-${quarterEnd}.csv`,
  );

  // A wall member sees the walled position's row as well.
  await switchTo(page, 'deal.three', d);
  await page.goto('/portfolio/monitoring');
  await expect(page.getByTestId('monitoring-board')).toBeVisible();
  await expect(boardTable(page).getByRole('row')).toHaveCount(held.length + 1);
  await expect(boardTable(page)).toContainText(walled.companyName);
});

test('a viewer reads the board and may export it; nothing on it writes', async ({ page }) => {
  await signInAs(page, 'viewer.one', d);
  await page.goto('/portfolio/monitoring');
  await expect(page.getByTestId('monitoring-board')).toBeVisible();
  await expect(page.getByTestId('monitoring-tiles')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Export CSV' })).toBeEnabled();
  // The export in the page header is the only button: no command reaches a record from this page.
  await expect(page.getByTestId('monitoring-board').getByRole('button')).toHaveCount(0);
});
