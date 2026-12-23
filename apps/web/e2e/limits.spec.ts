import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { dealLimits, limitList, opportunityDetail, opportunityPage } from '@pb/contracts';
import type { LimitRow } from '@pb/contracts';
import { apiCall, expectToFit, loadDataset, signInAs } from './fixtures.js';

/**
 * A limit of a vehicle over the real API (docs/08 rule 27.5; decision 0041, D27): none is assumed;
 * one is set with its document and page and says where it stands; the watchlist has it once it is
 * over; and a deal the vehicle takes a part of says what it would do to it. The journey sets one
 * limit, on what one company may be, which no other journey reads.
 */
const d = loadDataset();
const WHO = 'deal.three';

interface OpenDeal {
  id: string;
  vehicle: { id: string; name: string };
}

/** An open deal in a company of which a vehicle that holds companies takes a part, and the vehicle. */
async function openDeal(page: Page): Promise<OpenDeal> {
  const deals = await apiCall(page, 'GET', '/api/v1/opportunities?limit=200', WHO, opportunityPage);
  for (const { id, stage } of deals.items) {
    if (stage === 'Closed' || stage === 'Passed') continue;
    const deal = await apiCall(page, 'GET', `/api/v1/opportunities/${id}`, WHO, opportunityDetail);
    const line = deal.allocations.find(({ vehicle }) =>
      d.investments.some(({ vehicleId }) => vehicleId === vehicle.id),
    );
    if (line !== undefined) return { id, vehicle: line.vehicle };
  }
  throw new Error('no open deal is for a vehicle that holds companies');
}

/** An amount as the page shows it. */
function millions(amount: string | null | undefined): string {
  const inM = Number(amount) / 1e6;
  const digits = Math.abs(inM).toLocaleString('en-US', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  return `${inM < 0 ? '-' : ''}$${digits}M`;
}

test('a limit is set on the page of its vehicle, and the watchlist and an open deal are held against it', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await signInAs(page, WHO, d);
  const { id: dealId, vehicle } = await openDeal(page);
  const inForce = async (): Promise<LimitRow> => {
    const path = `/api/v1/limits?vehicleId=${vehicle.id}`;
    const { items } = await apiCall(page, 'GET', path, WHO, limitList);
    const [row] = items;
    if (row === undefined || items.length > 1) throw new Error(`${items.length} limits`);
    return row;
  };

  await page.goto(`/portfolio/vehicles/${vehicle.id}`);
  const card = page.getByTestId('vehicle-limits');
  await expect(card).toContainText('No limit is on record for this vehicle');
  await card.getByRole('button', { name: 'Set a limit' }).click();
  const panel = page.getByRole('dialog', { name: 'Set a limit' });
  await panel.getByRole('combobox', { name: 'Limit on' }).click();
  await page.getByRole('option', { name: 'One company' }).click();
  await panel.getByRole('textbox', { name: 'At most' }).fill('1%');
  await panel.getByLabel('Applies from').fill('2025-01-01');
  await panel.getByRole('textbox', { name: 'Document' }).fill('Limited partnership agreement');
  await panel.getByRole('textbox', { name: 'Page' }).fill('24');
  await panel.getByRole('button', { name: 'Set a limit' }).click();
  await expect(panel).toHaveCount(0);

  // More than 1% of what was committed is in one company: over, by what the API says.
  const row = card.getByRole('table', { name: 'Limits' }).getByRole('row').nth(1);
  await expect(row).toContainText('At most 1.0% in one company');
  await expect(row).toContainText('Limited partnership agreement, page 24');
  const over = await inForce();
  const [fullest] = over.lines;
  expect(over.standing).toBe('over');
  await expect(row.getByRole('link', { name: fullest?.name ?? '', exact: true })).toHaveAttribute(
    'href',
    `/portfolio/companies/${fullest?.id ?? ''}`,
  );
  await expect(row).toContainText(millions(fullest?.known));
  await expect(row.getByRole('cell').nth(4)).toHaveText(millions(fullest?.room));
  await expect(row.getByRole('cell').nth(1)).toHaveText('Over');
  await expectToFit(page, 'the page of a vehicle with a limit that is over');

  await page.goto('/portfolio/watchlist');
  const watched = page.getByRole('table', { name: 'Limits near or over' });
  await expect(watched.getByRole('row').nth(1)).toContainText(vehicle.name);
  await expect(page.getByTestId('watchlist-limits')).toContainText('1 of 1 limit');
  await expectToFit(page, 'the watchlist with a limit that is over');

  await page.goto(`/pipeline/${dealId}`);
  const ofDeal = page.getByTestId('opportunity-limits');
  const { items } = await apiCall(
    page,
    'GET',
    `/api/v1/opportunities/${dealId}/limits`,
    WHO,
    dealLimits,
  );
  expect(items.map(({ id }) => id)).toEqual([over.id]);
  await expect(ofDeal).toContainText(`This would take ${vehicle.name}`);
  await expect(ofDeal).toContainText('its limit is 1.0%');
  await expectToFit(page, 'a deal and what it would do to a limit');

  // It is put right where it stands, and a limit nobody comes near is on no watchlist.
  await page.goto(`/portfolio/vehicles/${vehicle.id}`);
  await row.getByRole('button', { name: /^Edit: At most 1\.0% in one company/ }).click();
  const edit = page.getByRole('dialog');
  await edit.getByRole('textbox', { name: 'At most' }).fill('95%');
  await edit.getByRole('button', { name: 'Save changes' }).click();
  await expect(edit).toHaveCount(0);
  await expect(row).toContainText('At most 95.0% in one company');
  await expect(row.getByRole('cell').nth(1)).toHaveText('Within');

  // A limit says what clients committed: a viewer is not told of it.
  await signInAs(page, 'viewer.one', d);
  await page.goto(`/portfolio/vehicles/${vehicle.id}`);
  await expect(page.getByRole('table', { name: 'Schedule of investments' })).toBeVisible();
  await expect(card).toHaveCount(0);
  await page.goto('/portfolio/watchlist');
  await expect(page.getByRole('table', { name: 'Flagged positions' })).toBeVisible();
  await expect(page.getByTestId('watchlist-limits')).toHaveCount(0);
});
