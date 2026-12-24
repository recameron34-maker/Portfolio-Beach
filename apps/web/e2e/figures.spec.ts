import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { bookFile, figureTrace } from '@pb/contracts';
import type { FigureTrace } from '@pb/contracts';
import { apiCall, loadDataset, seriousViolations, signInAs, walledDeal } from './fixtures.js';

/**
 * Where a figure comes from (decision 0041, D28), as a person follows it: a total to its positions,
 * a position to its payments, a payment to the row of the file it was read from, and back to where
 * they were. That every list adds up to its figure is proven over the whole book by the API's own
 * test (apps/api/src/test/figure-trace.test.ts).
 */
const d = loadDataset();
const walled = walledDeal(d);
/** A held position nothing walls off, and its company. */
const open = d.investments.find((i) => i.isActive && i.id !== walled.id);
const openId = open?.id ?? '';
const openCompany = d.portfolioCompanies.find((c) => c.id === open?.portfolioCompanyId)?.name ?? '';

const panel = (page: Page): Locator => page.getByRole('dialog');
const figure = (page: Page, tiles: string, name: string): Locator =>
  page.getByTestId(tiles).getByRole('group', { name, exact: true }).getByRole('button');

const trace = (page: Page, who: string, asked: string): Promise<FigureTrace> =>
  apiCall(page, 'GET', `/api/v1/figures/trace?${asked}`, who, figureTrace);

/** No wider than the window, and nothing serious for somebody who cannot see it. */
async function look(page: Page): Promise<void> {
  expect(await seriousViolations(page)).toEqual([]);
  const wider = await page.evaluate(() =>
    Math.max(
      ...[document.documentElement, ...document.querySelectorAll('.pb-drawer-body')].map(
        ({ scrollWidth, clientWidth }) => scrollWidth - clientWidth,
      ),
    ),
  );
  expect(wider, 'pixels wider than its window or panel').toBeLessThanOrEqual(0);
}

test('a total of Home opens its positions, and each of them its payments @a11y', async ({
  page,
}) => {
  await signInAs(page, 'viewer.one', d);
  await figure(page, 'home-tiles', 'Invested capital').click();
  const asked = 'of=portfolio&positions=active&figure=invested';
  const { lines } = await trace(page, 'viewer.one', asked);
  await expect(panel(page).getByRole('heading', { level: 2 })).toHaveText('Invested');
  await expect(
    panel(page).getByRole('table', { name: 'What each position has in it' }),
  ).toBeVisible();
  // Every position is there or announced, and one behind a wall is in neither.
  const names = lines.flatMap((line) => (line.kind === 'position' ? [line.position] : []));
  expect(names.length).toBeGreaterThan(1);
  expect(names.map(({ id }) => id)).not.toContain(walled.id);
  await expect(panel(page)).toContainText(`${names.length} active positions`);
  await expect(panel(page).getByText(walled.companyName)).toHaveCount(0);
  await look(page);

  const [first] = names;
  await panel(page)
    .getByRole('button', { name: first?.companyName ?? '', exact: true })
    .first()
    .click();
  await expect(panel(page)).toContainText(first?.investmentNumber ?? '');
  await expect(
    panel(page)
      .getByRole('row', { name: /^Contribution/ })
      .first(),
  ).toBeVisible();
  await look(page);
  await panel(page).getByRole('button', { name: 'Back to Invested' }).click();
  await expect(panel(page)).toContainText(`${names.length} active positions`);
  // Escape leaves the page as it was, with the figure in focus.
  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0);
  await expect(figure(page, 'home-tiles', 'Invested capital')).toBeFocused();
});

for (const width of [1280, 360]) {
  test.describe(`a payment at ${width} pixels wide`, () => {
    test.use({ viewport: { width, height: width === 1280 ? 900 : 740 } });

    test('leads to the row of the file it came from, and back to its list @a11y', async ({
      page,
    }) => {
      test.setTimeout(120_000);
      const { of } = await trace(page, 'ops.one', `of=position&id=${openId}&figure=invested`);
      if (of.kind !== 'position') throw new Error('not a position');
      const { companyName, vehicleName } = of.position;
      // Operations add a file with one payment, as the team does, and it is written.
      const fileName = `Walk payments at ${width}.csv`;
      const day = width === 1280 ? '2023-02-14' : '2023-02-15';
      const csv = `Company,Vehicle,Date,Type,Amount\r\n${companyName},${vehicleName},${day},Contribution,125000\r\n`;
      const taken = await apiCall(page, 'POST', '/api/v1/book/files', 'ops.one', bookFile, {
        fileName,
        contentBase64: Buffer.from(csv).toString('base64'),
      });
      const commands = `/api/v1/book/files/${taken.id}/commands`;
      const added = await apiCall(page, 'POST', commands, 'ops.one', bookFile, {
        command: 'approve',
      });
      expect(added.status).toBe('promoted');

      await signInAs(page, 'ops.one', d);
      await page.goto(`/portfolio/${openId}`);
      await expect(page.getByTestId('detail-banner')).toContainText(openCompany);
      await figure(page, 'deal-tiles', 'Invested capital').click();
      const line = panel(page).getByRole('row', { name: new RegExp(fileName) });
      await expect(line).toContainText('$125,000');
      await look(page);
      await line.getByRole('link', { name: `${fileName}, row 2` }).click();
      // The file opens with that row in its panel.
      await expect(page).toHaveURL(new RegExp(`/data/files/${taken.id}\\?row=`));
      await expect(panel(page)).toContainText('125,000');
      // Going back opens the list where it was left.
      await page.goBack();
      await expect(page.getByTestId('detail-banner')).toContainText(openCompany);
      await expect(panel(page).getByRole('row', { name: new RegExp(fileName) })).toBeVisible();
    });
  });
}

test('who does not read loaded files is told who does', async ({ page }) => {
  await signInAs(page, 'viewer.one', d);
  await page.goto(`/portfolio/${openId}`);
  await figure(page, 'deal-tiles', 'Invested capital').click();
  // The payment of the first journey is there, without the file it came from.
  const line = panel(page).getByRole('row', { name: /Contribution Feb 14, 2023 \$125,000/ });
  await expect(line).toBeVisible();
  await expect(line.getByRole('link')).toHaveCount(0);
  await expect(panel(page)).not.toContainText('Walk payments');
  await expect(panel(page)).toContainText(
    'The file and the row behind each line are shown to operations, the deal team, approvers and auditors.',
  );
});
