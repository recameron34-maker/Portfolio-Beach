import { expect, test } from '@playwright/test';
import { expectFilesOf } from './downloads.js';
import { expectToFit, loadDataset, signInAs } from './fixtures.js';

/**
 * The ledger over the real API (docs/04 M16; decision 0041, D27): narrowed to a vehicle, its
 * payments come to what the page of that vehicle shows; a payment entered by mistake is taken out
 * with a reason; and the file of the list is read again and changes nothing. The journey takes out
 * the payment it adds, so the figures the other journeys read stay as they are.
 */
const d = loadDataset();
const VEHICLE = 'Beach Co-Invest Fund III';
const NUMBER = 'INV-0014';

test('the payments of a vehicle come to its figures, one too many is taken out, and their file is on record', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await signInAs(page, 'ops.one', d);
  await page.goto('/capital-activity');
  await page.getByRole('link', { name: 'Cash flows' }).click();
  const totals = page.getByTestId('cash-flow-totals');
  await totals.waitFor();

  await page.getByRole('combobox', { name: 'Vehicle' }).click();
  await page.getByRole('option', { name: VEHICLE, exact: true }).click();
  const list = page.getByRole('table', { name: 'Cash flows' });
  const rows = list.getByRole('row');
  // Four payments, under their headings.
  await expect(rows).toHaveCount(5);
  await expect(totals).toContainText(
    'The pages show the same for 3 investments on Jun 30, 2025: $81,061,119.69 invested and $6,444,675.73 distributed.',
  );
  await totals.getByText('Totals by type').click();
  const net = totals.getByRole('table', { name: 'Totals by type' }).getByRole('row').last();
  await expect(net).toHaveText('Net-$74,616,443.96');
  await expectFilesOf(page, ['Totals by type', 'Cash flows']);
  await expectToFit(page, 'the payments of one vehicle');

  // One entered by mistake stands first and counts.
  await page.getByRole('button', { name: 'Add cash flow' }).click();
  const panel = page.getByRole('dialog', { name: 'Add cash flow' });
  await panel.getByLabel('Date').fill('2025-06-20');
  await panel.getByRole('textbox', { name: 'Investment number' }).fill(NUMBER);
  await panel.getByRole('textbox', { name: 'Amount', exact: true }).fill('-125,000');
  await panel.getByRole('button', { name: 'Add cash flow' }).click();
  await expect(panel).toHaveCount(0);
  await expect(rows).toHaveCount(6);
  await expect(rows.nth(1)).toContainText('$125,000.00');
  await expect(rows.nth(1)).toContainText('Cash flow form');
  await expect(totals).toContainText('$81,186,119.69 invested');

  // Taken out, with the reason that is kept, and the vehicle is back at what it was.
  await rows
    .nth(1)
    .getByRole('button', { name: /^Take out: / })
    .click();
  const why = page.getByRole('dialog', { name: 'Take this payment out' });
  await why.getByRole('textbox').fill('Entered twice');
  await why.getByRole('button', { name: 'Take this payment out' }).click();
  await expect(page.getByRole('main')).toContainText(`Taken out: contribution of $125,000`);
  await expect(rows).toHaveCount(5);
  await expect(totals).toContainText('$81,061,119.69 invested');

  // The file is read as any file of payments is, and every row of it is on record.
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download: Cash flows' }).click(),
  ]);
  const file = await download.path();
  await page.goto('/data/add');
  await page.locator('input[type="file"]').setInputFiles(file);
  await expect(page.getByRole('list', { name: 'Files to add' })).toContainText(
    'all of them are on record already',
    { timeout: 60_000 },
  );
});
