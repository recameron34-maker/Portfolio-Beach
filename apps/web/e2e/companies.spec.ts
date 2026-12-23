import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { loadDataset, seriousViolations, signInAs, switchTo, walledDeal } from './fixtures.js';

/**
 * Companies over the real API (docs/04 M9; decision 0041, D27): every company once, their values
 * come to the NAV of Home; what a fund states of a company, entered on the company's page, gives
 * our estimated part of it and moves no NAV; and a company behind a wall is not there for whoever
 * stands outside. The journey adds a value a fund states, which no other journey reads.
 */
const d = loadDataset();
const NUMBER = 'INV-0004';
const position = d.investments.find((i) => i.investmentNumber === NUMBER);
const company = d.portfolioCompanies.find((c) => c.id === position?.portfolioCompanyId);
const NAME = company?.name ?? NUMBER;
const FUND = 'Marram Fund I';

const wider = (page: Page): Promise<number> =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const fits = async (page: Page, what: string): Promise<void> => {
  expect(await seriousViolations(page), what).toEqual([]);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await seriousViolations(page), `${what}, on a phone`).toEqual([]);
  expect(await wider(page), `${what} is wider than a 390px screen`).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 720 });
};

test('a company is found by who holds it, and what a fund states of it gives our estimated part', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await signInAs(page, 'ops.one', d);
  const nav = page.getByTestId('home-tiles').getByRole('group', { name: 'Current NAV' });
  const onHome = /\$[\d,.]+M/.exec(await nav.innerText())?.[0] ?? 'no NAV on Home';

  await page.goto('/portfolio');
  await page.getByRole('link', { name: 'Companies', exact: true }).click();
  const tiles = page.getByTestId('company-tiles');
  await tiles.waitFor();
  await expect(page.getByTestId('companies-tie')).toHaveText(
    `Held directly ${onHome}: that is the whole NAV on Home.`,
  );
  const through = tiles.getByRole('group', { name: 'Through funds, estimated' });
  await expect(through).toContainText('0 of 19 holdings, in no NAV');

  // By the name of a fund that holds it, and then on its own page.
  const list = page.getByRole('table', { name: 'Companies' });
  await page.getByRole('searchbox', { name: 'Search' }).fill('marram fund i');
  await expect(list.getByRole('row').filter({ hasText: NAME })).toHaveCount(1);
  await expect(page).toHaveURL(/q=marram/);
  await fits(page, 'the list of companies');
  await list.getByRole('link', { name: NAME }).click();
  const funds = page.getByRole('table', { name: 'Funds that hold it' });
  await expect(funds).toContainText('The fund has stated no value of it on or before this day');
  await fits(page, 'the page of a company');
  const direct = page.getByTestId('company-tiles').getByRole('group', { name: 'Held directly' });
  const before = (await direct.textContent()) ?? '';

  // $38,000,000 of a fund of $2,263,975,874.54, times $120,000,000: $2,014,155.74.
  await funds.getByRole('button', { name: `Add what ${FUND} states of ${NAME}` }).click();
  const panel = page.getByRole('dialog', { name: 'Add what the fund states' });
  await panel.getByLabel('As of').fill('2025-06-30');
  await panel.getByRole('textbox', { name: "Fund's value" }).fill('120,000,000');
  await panel.getByRole('button', { name: 'Add what the fund states' }).click();
  await expect(panel).toHaveCount(0);
  const line = funds.getByRole('row').filter({ hasText: FUND });
  await expect(line).toContainText('$120.0M');
  await expect(line).toContainText('$38.0M of $2,264.0M');
  await expect(line.getByRole('cell').last()).toHaveText('$2.0M');
  await expect(
    page.getByTestId('company-tiles').getByRole('group', { name: 'Through funds, estimated' }),
  ).toContainText('$2.0M');
  await expect(direct, 'an estimate is added to nothing').toHaveText(before);

  // Back in the list it stands beside what we hold, and the NAV is what it was.
  await page
    .getByRole('navigation', { name: 'Breadcrumb' })
    .getByRole('link', { name: 'Companies' })
    .click();
  await expect(through).toContainText('1 of 19 holdings, in no NAV');
  await expect(list.getByRole('row').filter({ hasText: NAME })).toContainText('$2.0M');
  await expect(page.getByTestId('companies-tie')).toContainText(`Held directly ${onHome}`);
});

test('a company behind a wall is there for whoever is inside it, and for nobody else', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { id, companyName } = walledDeal(d);
  const companyId = d.investments.find((i) => i.id === id)?.portfolioCompanyId ?? '';
  await signInAs(page, 'deal.three', d);
  await page.goto('/portfolio/companies');
  const list = page.getByRole('table', { name: 'Companies' });
  await list.getByRole('link', { name: companyName }).click();
  await expect(page.getByTestId('company-tiles')).toBeVisible();

  // The page it was found on does not say that it exists.
  await switchTo(page, 'viewer.one', d);
  await page.goto('/portfolio/companies?show=all');
  await list.waitFor();
  await expect(list.getByRole('link', { name: companyName })).toHaveCount(0);
  await page.goto(`/portfolio/companies/${companyId}`);
  await expect(page.getByRole('main')).toContainText('not found');
  await expect(page.getByRole('main')).not.toContainText(companyName);
});
