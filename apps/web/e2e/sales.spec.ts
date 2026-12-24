import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { expectToFit, loadDataset, seriousViolations, signInAs } from './fixtures.js';

/**
 * "Record a sale" over the real API (decision 0041, D27; docs/18 section 1): a part of an
 * investment is sold at a desk, with what it had cost offered in proportion, and the same figures
 * then stand on its page, among the realizations and in capital activity; the form and the pages
 * also fit a phone. The position is one that no other journey reads the figures of, and only a part
 * of it is sold, so it stays one of those held.
 */
const d = loadDataset();
const NUMBER = 'INV-0005';
const position = d.investments.find((i) => i.investmentNumber === NUMBER);
const company =
  d.portfolioCompanies.find((c) => c.id === position?.portfolioCompanyId)?.name ?? NUMBER;

const wider = (page: Page): Promise<number> =>
  page.evaluate(() =>
    Math.max(
      ...[document.documentElement, ...document.querySelectorAll('.pb-drawer-body')].map(
        ({ scrollWidth, clientWidth }) => scrollWidth - clientWidth,
      ),
    ),
  );

test('a part of an investment is sold, and its figures stand wherever a sale is looked for', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await signInAs(page, 'ops.one', d);
  await page.goto(`/portfolio/${position?.id ?? ''}`);
  await page.getByRole('button', { name: 'Record a sale' }).click();
  const panel = page.getByRole('dialog', { name: 'Record a sale' });
  const box = (name: string) => panel.getByRole('textbox', { name, exact: true });
  await panel.getByRole('button', { name: 'A part of it' }).click();
  await panel.getByLabel('Sold on').fill('2025-06-16');
  await box('Part sold').fill('40');
  // 40% of the 36,337,045.55 it had cost: an offer, which a person can change.
  await expect(box('Cost of the part sold')).toHaveValue('14,534,818.22');
  await expect(panel).toContainText('Offered in proportion: 40% of the $36,337,045.55 at cost.');
  await box('Received').fill('16,500,000');
  await box('Still to come').fill('1,500,000');
  await expect(panel.getByTestId('part-made')).toHaveText(
    'The part brings $18,000,000 for what had cost $14,534,818.22: a gain of $3,465,181.78, 1.24x its cost.',
  );

  // The day of what is still to come is needed, and is said to be before anything is sent.
  await panel.getByRole('button', { name: 'Record a sale' }).click();
  await expect(panel.getByTestId('panel-refusal')).toContainText('Nothing was saved');
  await expect(panel.getByLabel('Expected on')).toBeFocused();
  expect(await seriousViolations(page), 'the form with an answer missing').toEqual([]);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await seriousViolations(page), 'the form on a phone').toEqual([]);
  expect(await wider(page), 'the form is wider than a 390px screen').toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 720 });
  await panel.getByLabel('Expected on').fill('2025-12-31');
  await panel.getByRole('button', { name: 'Record a sale' }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole('main')).toContainText(`Sale of a part recorded: ${company}`);

  const card = page.getByTestId('parts-sold');
  await expect(card.getByRole('row').nth(1).getByRole('cell')).toHaveText([
    'Jun 16, 2025',
    '40.0%',
    '$14.5M',
    '$16.5M',
    '$1.5M',
    '$3.5M',
    '1.24x',
    '$21.8M',
  ]);
  await expect(page.getByTestId('detail-banner')).toContainText('Active');
  // Opened anew, the page says the same, and fits a phone.
  await page.reload();
  await expect(card).toContainText('What is left is held at a cost of $21.8M.');
  await expectToFit(page, 'an investment with a part sold');

  await page.goto('/analytics/realizations');
  const parts = page.getByRole('table', { name: 'Parts sold' });
  const sold = parts.getByRole('row').filter({ hasText: NUMBER });
  await expect(sold).toContainText('$16.5M');
  await expect(sold).toContainText('1.24x');
  // It is still held, so it is not among what was realized.
  await expect(page.getByRole('table', { name: 'Realized positions' })).not.toContainText(NUMBER);
  await expectToFit(page, 'Realizations with a part sold');

  // What is still to come waits in capital activity as a distribution notice of its day.
  await page.goto('/capital-activity');
  const owed = page
    .getByTestId('notice-board')
    .getByRole('row')
    .filter({ hasText: company })
    .filter({ hasText: '$1.5M' });
  await expect(owed).toContainText('Dec 31, 2025');
});
