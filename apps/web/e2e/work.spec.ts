import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { underwritingCaseVersion, underwritingWaiting } from '@pb/contracts';
import {
  apiCall,
  loadDataset,
  seriousViolations,
  signInAs,
  switchTo,
  walledDeal,
} from './fixtures.js';

/**
 * My work (decision 0041 D32) over the real API: a task is added from the list about a position,
 * stands on that position and nowhere for somebody outside its wall, is done with a note and found
 * again; a comment names a colleague, who comes from their own list to what was said and has it off
 * the list by reading it; and a phone opens on what waits. The specs share one API process, so
 * each looks for what it made itself.
 */
const d = loadDataset();
const walled = walledDeal(d);
const company = (id: string): string =>
  d.portfolioCompanies.find(
    (c) => c.id === d.investments.find((i) => i.id === id)?.portfolioCompanyId,
  )?.name ?? '';
const open = d.investments.find((i) => i.isActive && i.id !== walled.id)!;
const vehicleOf = ({ vehicleId }: typeof open): string =>
  d.vehicles.find((v) => v.id === vehicleId)!.name;
const nameOf = (externalId: string): string =>
  d.users.find((u) => u.externalId === externalId)!.displayName;

const lineOf = (page: Page, title: string): Locator =>
  page.getByTestId('work-line').filter({ hasText: title });

/**
 * A base case that waits to be confirmed: the seed's own, or, where a journey before this one
 * confirmed every one of them, a new one for the position whose case was withdrawn.
 */
async function oneBaseCaseWaits(page: Page): Promise<void> {
  const waiting = await apiCall(
    page,
    'GET',
    '/api/v1/underwriting-cases/waiting',
    'head.one',
    underwritingWaiting,
  );
  if (waiting.items.length > 0) return;
  const withdrawn = d.scenarios.underwriting_withdrawn?.[0] ?? '';
  await apiCall(
    page,
    'POST',
    `/api/v1/investments/${withdrawn}/underwriting`,
    'deal.one',
    underwritingCaseVersion,
    {
      caseDate: '2024-01-31',
      plannedExitDate: '2028-06-30',
      exitMultiple: '9.5',
      grossMoic: '2.5',
      grossIrr: '0.2',
      revisionReason: 'Entered again from the right model',
      // Without a source it would wait for whoever can name one, and not for the approver.
      sourceNote: 'The model of the deal team, sheet Returns',
    },
  );
}

test('a task is added about a position, stands on it, and is done with a note', async ({
  page,
}) => {
  const title = 'Ask for the fee table of the second quarter';
  await signInAs(page, 'ops.one', d);
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'My work' })
    .click();
  await expect(page.getByTestId('work-line').first()).toBeVisible();
  await page.getByRole('button', { name: 'Add a task' }).click();
  const form = page.getByTestId('work-add');
  await form.getByLabel(/^What/).fill(title);
  await form.getByLabel('Due').fill('2025-07-02');
  await form.getByRole('combobox', { name: 'About' }).fill(company(open.id));
  // The company of it has a page of its own, and stands above it in the list.
  await form.getByRole('option', { name: `${company(open.id)}, ${vehicleOf(open)}` }).click();
  expect(await seriousViolations(page)).toEqual([]);
  await form.getByRole('button', { name: 'Add the task' }).click();
  await expect(page.getByTestId('work-status')).toHaveText(
    `"${title}" was added. It is yours, due Jul 2, 2025.`,
  );
  // The day of the synthetic book is a Monday, so Wednesday is this week.
  await expect(page.getByTestId('work-this-week').getByText(title)).toBeVisible();

  await lineOf(page, title).getByRole('link', { name: title, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/portfolio/${open.id}$`));
  await page.goto(`/portfolio/${open.id}/tasks`);
  await lineOf(page, title)
    .getByRole('button', { name: /^Mark as done/ })
    .click();
  await page.getByLabel('Note').fill('It came with the report.');
  expect(await seriousViolations(page)).toEqual([]);
  await page.getByTestId('work-look').getByRole('button', { name: 'Mark as done' }).click();
  await expect(lineOf(page, title)).toHaveCount(0);

  await page.goto('/work');
  await page.getByRole('button', { name: 'Show finished tasks' }).click();
  await expect(page.getByRole('main')).toContainText('It came with the report.');
});

test('a comment that names a colleague leads them to what was said', async ({ page }) => {
  // Two people, six pages and a scan.
  test.setTimeout(120_000);
  const said = 'the closing papers name another date.';
  await signInAs(page, 'ops.one', d);
  await page.goto(`/portfolio/${open.id}`);
  const comments = page.getByTestId('record-comments');
  await comments.getByLabel('New comment').fill(`@${nameOf('deal.one').slice(0, 5)}`);
  await comments.getByRole('option', { name: nameOf('deal.one') }).click();
  await comments.getByLabel('New comment').pressSequentially(said);
  await comments.getByRole('button', { name: 'Add the comment' }).click();
  await expect(page.getByTestId('comments-status')).toHaveText(
    `Your comment was added. ${nameOf('deal.one')} finds it in their work.`,
  );
  expect(await seriousViolations(page)).toEqual([]);

  await switchTo(page, 'deal.one', d);
  await page.goto('/work?kind=mention');
  await lineOf(page, said).getByRole('link', { name: /^Read/ }).click();
  await expect(page).toHaveURL(new RegExp(`/portfolio/${open.id}#comments$`));
  // The comments are the last part of a long page, and the reader comes out at them.
  await expect(page.getByRole('list', { name: 'Comments, the newest first' })).toBeInViewport();
  await expect(comments.getByText('For you')).toBeVisible();
  await page.goto('/work?kind=mention');
  await expect(page.getByTestId('work-empty')).toBeVisible();
});

test('a task about a walled position is there for nobody outside', async ({ page }) => {
  const title = 'Check the price against the bid';
  await signInAs(page, 'deal.three', d);
  await page.goto('/work');
  await page.getByRole('button', { name: 'Add a task' }).click();
  const form = page.getByTestId('work-add');
  await form.getByLabel(/^What/).fill(title);
  await form.getByRole('combobox', { name: 'About' }).fill(walled.companyName);
  await form.getByRole('option', { name: walled.companyName }).first().click();
  await form.getByRole('button', { name: 'Add the task' }).click();
  await expect(lineOf(page, title)).toBeVisible();
  for (const who of ['deal.one', 'ops.one', 'audit.one']) {
    await switchTo(page, who, d);
    await page.goto('/work?who=everyone');
    await expect(page.getByTestId('work-line').first()).toBeVisible();
    await expect(page.getByRole('main')).not.toContainText(title);
    await expect(page.getByRole('main')).not.toContainText(walled.companyName);
  }
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the portal opens on what waits, and Home is one link away', async ({ page }) => {
    await signInAs(page, 'head.one', d);
    await expect(page).toHaveURL(/\/work$/);
    await expect(page.getByTestId('work-line').first()).toBeVisible();
    // Loaded again at its own address, it opens on what waits as well.
    await page.goto('/');
    await expect(page).toHaveURL(/\/work$/);
    const wider = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(wider, 'My work is wider than the screen').toBeLessThanOrEqual(0);
    await page.getByRole('button', { name: 'Open navigation' }).click();
    await page.getByRole('dialog').getByRole('link', { name: 'Home', exact: true }).click();
    await expect(page.getByTestId('home-tiles')).toBeVisible();
  });

  test('a base case is confirmed where it is listed', async ({ page }) => {
    await oneBaseCaseWaits(page);
    await signInAs(page, 'head.one', d);
    await page.goto('/work?kind=base_case');
    const line = page.getByTestId('work-line').first();
    const name = (await line.innerText()).split('\n')[1] ?? '';
    await line.getByRole('button', { name: /^Confirm/ }).click();
    const look = page.getByTestId('work-look');
    await expect(look.getByTestId('work-case')).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
    expect(name).not.toBe('');
  });
});
