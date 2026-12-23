import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { EVERYTHING, EVIDENCE_COLUMNS, auditPage } from '@pb/contracts';
import { readWorkbook } from '@pb/xlsx';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { downloadOf, shownTable } from './downloads.js';
import {
  apiCall,
  loadDataset,
  seriousViolations,
  signInAs,
  switchTo,
  walledDeal,
} from './fixtures.js';

/**
 * Finding a record from any page, keeping a view of a list, the trail as evidence and everything in
 * one file (decision 0041, D31), as a person does each in a browser. Every table's own file is
 * proven in downloads.spec.ts.
 */
const d = loadDataset();
const walled = walledDeal(d);
/** A held position nothing walls off, and its company. */
const open = d.investments.find((i) => i.isActive && i.id !== walled.id);
const openCompany = d.portfolioCompanies.find((c) => c.id === open?.portfolioCompanyId)?.name ?? '';

const box = (page: Page) => page.getByRole('combobox', { name: 'Search', exact: true });
const results = (page: Page) => page.getByRole('listbox', { name: 'Results' });

test('one search finds a record from any page, by the keyboard alone', async ({ page }) => {
  await signInAs(page, 'viewer.one', d);
  await page.goto('/analytics');
  await page.getByRole('heading', { level: 1 }).waitFor();
  await page.keyboard.press('/');
  await expect(box(page)).toBeFocused();
  // Every word by how it begins, whatever its capitals.
  const words = openCompany
    .split(' ')
    .map((word) => word.slice(0, 4).toLowerCase())
    .join(' ');
  await page.keyboard.type(words);
  const found = results(page)
    .getByRole('group', { name: /investment/i })
    .getByRole('option', { name: new RegExp(openCompany) })
    .first();
  await expect(found).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);
  // The first line is taken; the arrows move on from it and Enter opens it.
  await expect(results(page).getByRole('option', { selected: true })).toHaveCount(1);
  while ((await found.getAttribute('aria-selected')) !== 'true')
    await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/portfolio/${open?.id}$`));
  await expect(page.getByTestId('detail-banner')).toContainText(openCompany);
  await expect(box(page)).toHaveCount(0);

  // Escape leaves the page as it was, and "/" typed into a field is a sign like any other.
  await page.keyboard.press('Control+k');
  await expect(box(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(box(page)).toHaveCount(0);
  await page.goto('/sponsors');
  await page.getByRole('main').getByRole('searchbox', { name: 'Search' }).press('/');
  await expect(box(page)).toHaveCount(0);
});

test('a search says nothing of what stands behind a wall', async ({ page }) => {
  await signInAs(page, 'viewer.one', d);
  await page.keyboard.press('Control+k');
  await box(page).fill(walled.companyName);
  await expect(page.getByText(`Nothing starts with "${walled.companyName}"`)).toBeVisible();
  await page.keyboard.press('Escape');
  await switchTo(page, 'deal.three', d);
  await page.keyboard.press('Control+k');
  await box(page).fill(walled.companyName);
  await expect(
    results(page)
      .getByRole('option', { name: new RegExp(walled.companyName) })
      .first(),
  ).toBeVisible();
});

test('the search of a phone leads to the whole list', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signInAs(page, 'viewer.one', d);
  await page.getByRole('heading', { level: 1 }).waitFor();
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await box(page).fill('beach');
  const all = results(page).getByRole('option', { name: /^All \d+ investments$/ });
  await expect(all).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);
  const count = /\d+/.exec((await all.textContent()) ?? '')?.[0];
  await all.click();
  // The list is searched for the same words, and has as many rows as the box said.
  await expect(page).toHaveURL(/\/portfolio\?q=beach/);
  await expect(page.getByTestId('portfolio-count')).toContainText(`${count} of `);
});

test('a view is kept, shared and opened by someone else, who is told nothing past a wall', async ({
  page,
}) => {
  // Three people and fourteen pages, each loaded in full.
  test.setTimeout(180_000);
  await signInAs(page, 'deal.three', d);
  await page.goto('/valuations?state=Locked');
  await page.getByRole('main').getByRole('searchbox', { name: 'Search' }).waitFor();
  const rows = await shownTable(page, 'Valuations');
  await page.getByRole('button', { name: 'Keep this view' }).click();
  const dialog = page.getByRole('dialog', { name: 'Keep this view' });
  await dialog.getByLabel('Name').fill('Locked, as the walk keeps it');
  await dialog.getByLabel('Share it with the team').check();
  expect(await seriousViolations(page)).toEqual([]);
  await dialog.getByRole('button', { name: 'Keep', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const views = page.getByRole('navigation', { name: 'Views of this list' });
  await expect(views.getByRole('link', { name: 'Locked, as the walk keeps it' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  expect(rows.rows.length).toBeGreaterThan(0);

  // One whose filter is a position behind the wall: its name is the reader's own choice of words.
  await page.goto(`/valuations/changes?position=${walled.id}`);
  await page.getByRole('button', { name: 'Keep this view' }).click();
  await dialog.getByLabel('Name').fill('The one the walk looks at');
  await dialog.getByLabel('Share it with the team').check();
  await dialog.getByRole('button', { name: 'Keep', exact: true }).click();
  await expect(dialog).toHaveCount(0);

  await switchTo(page, 'ops.one', d);
  await page.goto('/valuations');
  await views.getByRole('link', { name: 'Locked, as the walk keeps it' }).click();
  await expect(page).toHaveURL(/\/valuations\?state=Locked$/);
  await expect(page.getByRole('main').getByRole('combobox', { name: 'State' })).toHaveText(
    'Locked',
  );
  await page.goto('/valuations/changes');
  await views.getByRole('link', { name: 'The one the walk looks at' }).click();
  await expect(
    page.getByText('One filter of this view names a record you may not see'),
  ).toBeVisible();
  expect(await page.content()).not.toContain(walled.id);

  // The page that opens on a view is each person's own to say, and the whole list is one step away.
  await page.goto('/valuations?state=Locked');
  await page.getByRole('button', { name: 'Change this view' }).click();
  const theirs = page.getByRole('dialog', { name: 'Locked, as the walk keeps it' });
  await expect(theirs.getByLabel('Name')).toHaveCount(0);
  await theirs.getByLabel('Show it first when I open this page').check();
  await theirs.getByRole('button', { name: 'Save' }).click();
  await expect(theirs).toHaveCount(0);
  await page.goto('/valuations');
  await expect(page).toHaveURL(/\/valuations\?state=Locked$/);
  await views.getByRole('link', { name: 'All' }).click();
  await expect(page).toHaveURL(/\/valuations\?view=all$/);
  await expect(page.getByRole('main').getByRole('combobox', { name: 'State' })).not.toHaveText(
    'Locked',
  );

  // Whoever keeps a view takes it away for everybody, and the page opens as it did before.
  await switchTo(page, 'deal.three', d);
  for (const [address, name] of [
    ['/valuations?state=Locked', 'Locked, as the walk keeps it'],
    [`/valuations/changes?position=${walled.id}`, 'The one the walk looks at'],
  ] as const) {
    await page.goto(address);
    await page.getByRole('button', { name: 'Change this view' }).click();
    const mine = page.getByRole('dialog', { name: 'Change this view' });
    await expect(mine.getByLabel('Name')).toHaveValue(name);
    await mine.getByRole('button', { name: 'Remove for everyone' }).click();
    await expect(mine).toHaveCount(0);
    await expect(page.getByRole('link', { name })).toHaveCount(0);
  }
  await switchTo(page, 'ops.one', d);
  await page.goto('/valuations');
  await page.getByRole('main').getByRole('searchbox', { name: 'Search' }).waitFor();
  await expect(page).toHaveURL(/\/valuations$/);
  await expect(page.getByRole('navigation', { name: 'Views of this list' })).toHaveCount(0);
});

test('the audit trail is taken away with a hash that anybody can work out again', async ({
  page,
}) => {
  await signInAs(page, 'audit.one', d);
  await page.goto('/admin/audit');
  // Whoever signed in last is on the trail; one person's part of it is asked for.
  await page.getByRole('main').getByRole('combobox', { name: 'What was done' }).waitFor();
  const { file } = await downloadOf(page, 'Audit trail');
  const of = file.rows.map((row) =>
    row
      .slice(0, EVIDENCE_COLUMNS.length)
      .map(({ text }) => text)
      .join('\t'),
  );
  const text = of.map((line) => `${line}\n`).join('');
  const sha256 = createHash('sha256').update(text, 'utf8').digest('hex');
  expect(file.about.get('SHA-256 of the rows')).toBe(sha256);
  // The trail keeps the same hash with the download itself.
  const { items } = await apiCall(
    page,
    'GET',
    '/api/v1/audit/events?limit=100&action=list.export',
    'audit.one',
    auditPage,
  );
  expect(items.find(({ taken }) => taken?.list === 'audit')?.taken?.sha256).toBe(sha256);
});

test('everything is one file, for the person who asks', async ({ page }) => {
  await signInAs(page, 'viewer.one', d);
  await page.goto('/data/dictionary');
  const card = page.getByTestId('everything');
  await card.waitFor();
  const take = async (which: string): Promise<{ name: string; bytes: Uint8Array }> => {
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      card.getByRole('button', { name: `Download: ${EVERYTHING.title}, ${which}` }).click(),
    ]);
    const bytes = new Uint8Array(readFileSync(await download.path()));
    return { name: download.suggestedFilename(), bytes };
  };
  const taken = await take('workbook');
  expect(taken.name).toBe('portfolio-beach-data.xlsx');
  const { sheets } = await readWorkbook(taken.bytes, { inflateRaw: nodeInflateRaw });
  const [about, positions] = sheets;
  expect(about?.name).toBe('About this file');
  expect(positions?.name).toBe('Positions');
  const names = positions?.rows.map((row) => row.join(' ')).join('\n') ?? '';
  expect(names).toContain(openCompany);
  expect(sheets.flatMap(({ rows }) => rows.flat()).join('\n')).not.toContain(walled.companyName);
  // A viewer does not read the contacts: the sheet is there for a model that links to it, empty.
  expect(sheets.find(({ name }) => name === 'Contacts')?.rows).toHaveLength(1);
  // The dictionary names each column of each sheet.
  const columns = await shownTable(page, 'Columns of the data file');
  expect(columns.rows).toHaveLength(
    sheets.slice(1).reduce((sum, { rows: [headings = []] }) => sum + headings.length, 0),
  );
  expect((await take('CSV files for Power BI')).name).toBe('portfolio-beach-data-csv.zip');
});
