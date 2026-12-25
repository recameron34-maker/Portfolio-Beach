import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { loadDataset, seriousViolations, signInAs, walledDeal } from './fixtures.js';

/**
 * How the portal looks and opens for one person (decision 0046): chosen on one page, there at once,
 * kept in that browser, and undone with one button. Every look has to be as easy to read as the
 * standard one, which a11y.spec.ts reads on every page.
 */
const d = loadDataset();
/** The looks as they are configured, the standard one first. */
const { looks } = JSON.parse(
  readFileSync(new URL('../../../config/brand.json', import.meta.url), 'utf8'),
) as { looks: { key: string; name: string; colors: { ui: { bg: string } } }[] };
const [usual, ...others] = looks.map(({ name, colors }) => ({
  name,
  bg: colors.ui.bg.toUpperCase(),
}));
const evening = others.find(({ name }) => name === 'Evening');
const position = d.investments.find((i) => i.isActive && i.id !== walledDeal(d).id);

const answer = (page: Page, question: string, name: string): Locator =>
  page.getByRole('group', { name: question }).getByRole('radio', { name });
const ground = (page: Page): Promise<string> =>
  page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--pb-bg').trim().toUpperCase(),
  );

/** From the menu, as a person gets there: in sight at its foot, however low the window is. */
async function openPreferences(page: Page): Promise<void> {
  const link = page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Preferences' });
  const size = page.viewportSize() ?? { width: 1280, height: 720 };
  await page.setViewportSize({ width: size.width, height: 480 });
  await expect(link).toBeInViewport({ ratio: 1 });
  await page.setViewportSize(size);
  await link.click();
  await page.getByRole('heading', { level: 1, name: 'Preferences' }).waitFor();
}

test('a look is there at once, stays after a reload, and goes back to the standard', async ({
  page,
}) => {
  await signInAs(page, 'deal.one', d);
  expect(await ground(page)).toBe(usual?.bg);
  await openPreferences(page);
  await expect(page.getByRole('button', { name: 'Back to the standard' })).toHaveCount(0);
  await answer(page, 'Look', 'Evening').check();
  expect(await ground(page)).toBe(evening?.bg);
  await answer(page, 'Titles', 'Plain').check();
  await answer(page, 'Spacing', 'Compact').check();
  await answer(page, 'The portal opens on', 'Pipeline').check();
  await page.reload();
  expect(await ground(page)).toBe(evening?.bg);
  await expect(answer(page, 'Look', 'Evening')).toBeChecked();
  await expect(answer(page, 'Spacing', 'Compact')).toBeChecked();
  // The next time the portal is opened, it opens there.
  await page.goto('/');
  await expect(page).toHaveURL(/\/pipeline$/);
  await openPreferences(page);
  await page.getByRole('button', { name: 'Back to the standard' }).click();
  await expect(page.getByText('Everything is as the portal comes.')).toBeVisible();
  expect(await ground(page)).toBe(usual?.bg);
  await expect(answer(page, 'Look', 'Navy and ivory')).toBeChecked();
});

test('a dark look is under the page before the portal has loaded', async ({ page }) => {
  await signInAs(page, 'deal.one', d);
  await openPreferences(page);
  await answer(page, 'Look', 'Evening').check();
  // As on a slow connection: the page is there, its program is not.
  let load = (): void => undefined;
  const loaded = new Promise<void>((done) => {
    load = done;
  });
  await page.route('**/src/main.tsx*', async (route) => {
    await loaded;
    await route.continue();
  });
  await page.reload({ waitUntil: 'commit' });
  const under = (): Promise<string> =>
    page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
  const [red, green, blue] = [1, 3, 5].map((at) =>
    parseInt((evening?.bg ?? '').slice(at, at + 2), 16),
  );
  await expect.poll(under).toBe(`rgb(${red}, ${green}, ${blue})`);
  await expect(page.getByRole('main')).toHaveCount(0);
  load();
  // Then the look itself is there, and goes with the next choice.
  await page.getByRole('heading', { level: 1, name: 'Preferences' }).waitFor();
  await answer(page, 'Look', 'Light linen').check();
  const linen = others.find(({ name }) => name === 'Light linen');
  expect(await ground(page)).toBe(linen?.bg);
  expect(await under()).not.toBe(`rgb(${red}, ${green}, ${blue})`);
});

test('Home shows the cards a person chose, in their order', async ({ page }) => {
  await signInAs(page, 'deal.one', d);
  await openPreferences(page);
  const shown = page.getByRole('list', { name: 'On your Home page, in this order' });
  const names = (): Promise<string[]> => shown.locator('.pb-pref-name').allInnerTexts();
  const before = await names();
  for (const card of ['Waiting for you', 'Coming up', 'Deals in progress'])
    await page.getByRole('button', { name: `Show ${card}` }).click();
  expect(await names()).toEqual([...before, 'Waiting for you', 'Coming up', 'Deals in progress']);
  await page.getByRole('button', { name: 'Move Deals in progress up' }).press('Enter');
  expect((await names()).slice(-3)).toEqual(['Waiting for you', 'Deals in progress', 'Coming up']);
  // The keyboard stays on the card that moved.
  await expect(page.getByRole('button', { name: 'Move Deals in progress up' })).toBeFocused();
  await page.getByRole('link', { name: 'Open Home' }).click();
  for (const card of ['home-waiting', 'home-coming', 'home-deals'])
    await expect(page.getByTestId(card).getByRole('listitem').first()).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);
});

for (const { name, bg } of others)
  test(`"${name}" is as easy to read as the standard look @a11y`, async ({ page }) => {
    test.setTimeout(180_000);
    await signInAs(page, 'ops.one', d);
    await openPreferences(page);
    await answer(page, 'Look', name).check();
    const findings: string[] = [];
    for (const [path, ready] of [
      ['/preferences', answer(page, 'Look', name)],
      ['/work?who=everyone', page.getByTestId('work-line')],
      ['/portfolio', page.getByTestId('portfolio-grid').locator('.ag-row')],
      [`/portfolio/${position?.id ?? ''}`, page.getByTestId('detail-banner')],
      ['/portfolio/watchlist', page.getByRole('heading', { level: 1 })],
      ['/analytics', page.getByRole('heading', { level: 1 })],
      ['/analytics/performance', page.getByRole('heading', { level: 1 })],
      ['/pipeline', page.getByRole('heading', { level: 1 })],
      ['/valuations', page.getByRole('heading', { level: 1 })],
      ['/capital-activity', page.getByRole('heading', { level: 1 })],
      ['/data/intake', page.getByTestId('intake-upload')],
    ] as const) {
      await page.goto(path);
      await ready.first().waitFor();
      await page.waitForLoadState('networkidle');
      await expect(page.locator('[aria-busy="true"], .fui-Spinner')).toHaveCount(0, {
        timeout: 20_000,
      });
      expect(await ground(page), path).toBe(bg);
      for (const v of await seriousViolations(page)) findings.push(`${path} ${v}`);
    }
    expect(findings).toEqual([]);
  });
