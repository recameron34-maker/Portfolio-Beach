import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { generateDataset } from '@pb/synthetic';
import { expectToFit, loadDataset, settled, signInAs } from './fixtures.js';

/**
 * Vehicles and sponsors (M17, M6): operations reads a vehicle's client commitments, and so does
 * the deal team (the investment team is entitled to every client by the owner's decision of
 * 2026-11-11); a viewer gets the entitlement empty state instead (SEC-5.2, SEC-5.4), and a
 * sponsor opens from the directory.
 */
const d = loadDataset();
const full = generateDataset({ profile: 'small', seed: 42 });
const CV_FUND = 'Beach CV Opportunities I';
const CLIENT_DATA_VISIBILITY =
  'Client commitments are visible to operations, the investment team (the deal team and approvers) and auditors, and to entitled investor relations users';

/** The sponsor with the most active positions, so its 360 page has every section filled. */
function busiestSponsor(): { id: string; name: string } {
  const ranked = full.sponsors
    .map((s) => ({
      sponsor: s,
      active: full.investments.filter((i) => i.sponsorId === s.id && i.isActive).length,
    }))
    .sort((a, b) => b.active - a.active);
  const top = ranked[0];
  if (top === undefined) throw new Error('dataset has no sponsor');
  return { id: top.sponsor.id, name: top.sponsor.name };
}

async function openVehicleFromList(page: Page, name: string): Promise<void> {
  await page.goto('/portfolio/vehicles');
  await page
    .getByRole('table', { name: 'Vehicles' })
    .getByRole('link', { name, exact: true })
    .click();
  await expect(page.getByTestId('vehicle-banner')).toContainText(name);
}

async function expectNoSeriousViolations(page: Page): Promise<void> {
  await settled(page);
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const serious = results.violations.filter(
    (v) => v.impact === 'critical' || v.impact === 'serious',
  );
  expect(serious.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
}

test('operations opens a vehicle from the list and reads its client commitments', async ({
  page,
}) => {
  await signInAs(page, 'ops.one', d);
  await openVehicleFromList(page, CV_FUND);
  await expect(page.getByRole('table', { name: 'Schedule of investments' })).toBeVisible();
  const clients = page.getByRole('table', { name: 'Client commitments' });
  await expect(clients).toBeVisible();
  await expect(clients).toContainText('Client Alpha Pension');
  await expect(clients).toContainText('Client Beta Endowment');
  await expect(clients).toContainText('60.0%');
  await expect(page.getByTestId('client-commitments-hidden')).toHaveCount(0);
});

test('the deal team reads the client commitments of a vehicle, as operations does', async ({
  page,
}) => {
  await signInAs(page, 'deal.one', d);
  await openVehicleFromList(page, CV_FUND);
  const clients = page.getByRole('table', { name: 'Client commitments' });
  await expect(clients).toBeVisible();
  await expect(clients).toContainText('Client Alpha Pension');
  await expect(clients).toContainText('Client Beta Endowment');
  await expect(page.getByTestId('client-commitments-hidden')).toHaveCount(0);
});

test('a viewer sees who may read client commitments instead of the table', async ({ page }) => {
  await signInAs(page, 'viewer.one', d);
  await page.goto('/portfolio/vehicles');
  await expect(page.getByTestId('vehicles-client-note')).toContainText(CLIENT_DATA_VISIBILITY);
  await openVehicleFromList(page, CV_FUND);
  await expect(page.getByTestId('client-commitments-hidden')).toContainText(CLIENT_DATA_VISIBILITY);
  await expect(page.getByRole('table', { name: 'Client commitments' })).toHaveCount(0);
  await expect(page.getByRole('table', { name: 'Schedule of investments' })).toBeVisible();
});

test('operations reads what a vehicle has left to invest, opens a line of it and keeps a reserve back', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const FUND = 'Beach Co-Invest Fund II';
  const millions = (text: string | null): number =>
    Number(/^-?\$([\d,.]+)M/.exec(text ?? '')?.[1]?.replaceAll(',', '') ?? Number.NaN);
  await signInAs(page, 'ops.one', d);
  await page.goto('/portfolio/vehicles');
  const row = page
    .getByRole('table', { name: 'Left to invest, by vehicle' })
    .getByRole('row')
    .filter({ has: page.getByRole('link', { name: FUND, exact: true }) });
  await expect(row).toContainText('$200.0M');
  const inList = millions(await row.getByRole('cell').nth(1).textContent());
  await row.getByRole('link', { name: FUND, exact: true }).click();

  const card = page.getByTestId('vehicle-capital-left');
  const left = card.getByRole('group', { name: 'Left to invest' }).locator('.pb-stat-value');
  await expect(left).toHaveText(`$${inList.toFixed(1)}M`);
  const lines = card.getByRole('list', { name: 'How what is left is worked out' });
  await lines.locator('summary', { hasText: 'Paid in' }).click();
  const paid = lines.getByRole('list', { name: 'Paid in' });
  await expect(paid.getByRole('link').first()).toHaveAttribute(
    'href',
    /^\/portfolio\/[\da-f-]{36}$/,
  );
  await expectToFit(page, 'the page of a vehicle with a line open');

  await card.getByRole('button', { name: 'Set a reserve' }).click();
  const panel = page.getByRole('dialog', { name: 'Set a reserve' });
  await panel.getByLabel('Kept from').fill('2025-01-31');
  await panel.getByRole('textbox', { name: 'Reserve' }).fill('12,000,000');
  await panel.getByRole('textbox', { name: 'Reason' }).fill('Follow-on investments');
  await panel.getByRole('button', { name: 'Set a reserve' }).click();
  await expect(panel).toHaveCount(0);
  const reserve = card.getByRole('group', { name: 'Reserve' });
  await expect(reserve).toContainText('$12.0M');
  await expect(left).toHaveText(`$${(inList - 12).toFixed(1)}M`);

  // It is put right where it stands, and what is left follows.
  await lines.locator('summary', { hasText: 'Reserve' }).click();
  await lines.getByRole('button', { name: 'Edit the reserve from Jan 31, 2025' }).click();
  const edit = page.getByRole('dialog');
  await edit.getByRole('textbox', { name: 'Reserve' }).fill('10,000,000');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(edit).toHaveCount(0);
  await expect(reserve).toContainText('$10.0M');
  await expect(left).toHaveText(`$${(inList - 10).toFixed(1)}M`);

  // A viewer is not told what clients committed, and so not what is left of it.
  await signInAs(page, 'viewer.one', d);
  await openVehicleFromList(page, FUND);
  await expect(page.getByRole('table', { name: 'Schedule of investments' })).toBeVisible();
  await expect(card).toHaveCount(0);
});

test("a vehicle's stamp keeps rows 32px and its paper lined up on both pages", async ({ page }) => {
  await signInAs(page, 'viewer.one', d);
  await page.goto('/portfolio/vehicles');
  const rows = page.getByRole('table', { name: 'Vehicles' }).locator('tbody tr');
  await rows.first().waitFor();
  // Row heights (a hairline under all but the last) and each paper's offset from the text edge.
  const measured = await rows.evaluateAll((trs) =>
    trs.map((tr) => {
      const [cell, stamp] = [tr.querySelector('td'), tr.querySelector('td svg')];
      if (cell === null || stamp === null) return [0, Number.NaN];
      const x = cell.getBoundingClientRect().left + parseFloat(getComputedStyle(cell).paddingLeft);
      const box = stamp.getBoundingClientRect();
      // Where a row starts is a fraction of a pixel, which leaves its trace in the height.
      const height = Math.round(tr.getBoundingClientRect().height * 1000) / 1000;
      return [height, Math.round(box.left + box.width / 8 - x)];
    }),
  );
  expect(measured.length).toBeGreaterThan(1);
  expect(measured).toEqual(measured.map((_, i) => [i < measured.length - 1 ? 33 : 32, 0]));
  await openVehicleFromList(page, CV_FUND);
  const title = await page.getByTestId('vehicle-banner').getByRole('heading').boundingBox();
  const stamp = await page.locator('.pb-vehicles-stamp > svg').boundingBox();
  const paper = (stamp?.x ?? 0) + (stamp?.width ?? 0) / 8;
  expect(Math.round(paper - (title?.x ?? 0) - (title?.width ?? 0))).toBe(12);
});

test('a sponsor opens from the Sponsors list', async ({ page }) => {
  const sponsor = busiestSponsor();
  await signInAs(page, 'viewer.one', d);
  await page.goto('/sponsors');
  await page.getByRole('searchbox', { name: 'Search' }).fill(sponsor.name.slice(0, 5));
  await page
    .getByRole('table', { name: 'Sponsors' })
    .getByRole('link', { name: sponsor.name })
    .click();
  await expect(page).toHaveURL(new RegExp(`/sponsors/${sponsor.id}$`));
  await expect(page.getByTestId('sponsor-banner')).toContainText(sponsor.name);
  await expect(page.getByTestId('sponsor-tiles')).toBeVisible();
  await expect(page.getByRole('group', { name: 'NAV by position' })).toBeVisible();
  // Beside it stands the table of what those funds hold, whose name has the word in it as well.
  await expect(page.getByRole('table', { name: 'Funds', exact: true })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Our positions' })).toBeVisible();
  // Contacts are personal data: a viewer is told who reads them, and sees none.
  await expect(page.getByTestId('sponsor-relationship')).toContainText(
    'Contacts and interactions: not visible to your role',
  );
  await expect(page.getByRole('table', { name: 'Contacts' })).toHaveCount(0);
  await page
    .getByRole('navigation', { name: 'Breadcrumb' })
    .getByRole('link', { name: 'Sponsors', exact: true })
    .click();
  await expect(page.getByRole('table', { name: 'Sponsors' })).toBeVisible();
});

test('the deal team reads the contacts and the interaction timeline of a sponsor', async ({
  page,
}) => {
  const sponsor = busiestSponsor();
  const contacts = (full.contacts ?? []).filter((c) => c.sponsorId === sponsor.id);
  const interactions = (full.interactions ?? [])
    .filter((i) => i.sponsorId === sponsor.id)
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || b.id.localeCompare(a.id));
  expect(contacts.length, 'the seed gives the sponsor contacts').toBeGreaterThan(0);
  expect(interactions.length, 'the seed gives the sponsor a history').toBeGreaterThan(0);
  await signInAs(page, 'deal.one', d);
  await page.goto(`/sponsors/${sponsor.id}`);
  const people = page.getByRole('table', { name: 'Contacts' });
  await expect(people.getByRole('row')).toHaveCount(contacts.length + 1);
  for (const c of contacts) await expect(people).toContainText(c.fullName);
  const entries = page.getByRole('list', { name: 'Interactions' }).getByRole('listitem');
  await expect(entries).toHaveCount(interactions.length);
  // Newest first, each summary a draft, and what M6 still owes said once under them.
  await expect(entries.first()).toContainText(interactions[0]!.aiSummary ?? '');
  await expect(entries.first()).toContainText('AI draft');
  await expect(page.getByTestId('sponsor-relationship-later')).toHaveCount(1);
  await expect(page.getByText('Not built yet')).toHaveCount(0);

  // The same people in brief on a deal with this sponsor.
  const position = full.investments.find((i) => i.sponsorId === sponsor.id && i.isActive);
  if (position === undefined) throw new Error('the busiest sponsor has no active position');
  await page.goto(`/portfolio/${position.id}/sponsor`);
  const brief = page.getByTestId('sponsor-relationship');
  await expect(brief.getByRole('table', { name: 'Contacts' }).getByRole('row')).toHaveCount(
    contacts.length + 1,
  );
  await expect(
    brief.getByRole('list', { name: 'Latest interactions' }).getByRole('listitem'),
  ).toHaveCount(Math.min(3, interactions.length));
});

test('the deal team writes a call down, does what comes next, and takes it back @a11y', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const sponsor = busiestSponsor();
  const position = full.investments.find((i) => i.sponsorId === sponsor.id && i.isActive);
  const contact = (full.contacts ?? []).find((c) => c.sponsorId === sponsor.id);
  if (position === undefined || contact === undefined)
    throw new Error('the busiest sponsor has no active position or no contact');
  await signInAs(page, 'deal.one', d);
  await page.goto(`/portfolio/${position.id}/activity`);
  await page.getByRole('button', { name: 'Add a note' }).click();
  const form = page.getByRole('dialog');
  await form.getByRole('button', { name: 'Call' }).click();
  await form.getByRole('checkbox', { name: contact.fullName }).check();
  await form
    .getByRole('textbox', { name: 'What was said' })
    .fill('The second add-on closes in the autumn.');
  await form.getByRole('button', { name: 'Add a next step' }).click();
  await form.getByRole('textbox', { name: 'What has to happen' }).fill('Ask for the new covenant');
  await form.getByRole('group', { name: 'Next step' }).getByLabel(/^By/).fill(d.asOf);
  await expectNoSeriousViolations(page);
  await form.getByRole('button', { name: 'Add a note' }).click();
  await expect(page.getByTestId('deal-timeline-status')).toContainText('Call of');
  const written = page.getByRole('listitem').filter({ hasText: 'The second add-on closes' });
  await expect(written).toContainText(contact.fullName);
  await expectNoSeriousViolations(page);

  // What comes next waits on Home for whose it is.
  await page.goto('/');
  const steps = page.getByTestId('home-next-steps');
  await expect(steps).toContainText('Ask for the new covenant');
  await expectNoSeriousViolations(page);
  const done = steps.getByRole('button', { name: 'Done, Ask for the new covenant' });
  await done.click();
  await expect(page.getByTestId('home-next-steps-status')).toContainText('is done');
  await expect(done).toHaveCount(0);

  // It stands with the sponsor too, is put right there, and leaves every list when it is taken back.
  await page.goto(`/sponsors/${sponsor.id}`);
  await page
    .getByRole('button', { name: /^Correct, Call of/ })
    .first()
    .click();
  await form
    .getByRole('textbox', { name: 'What was said' })
    .fill('The second add-on closes in October.');
  await form.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('closes in October')).toBeVisible();
  await page.getByRole('button', { name: /^What it said before, Call of/ }).click();
  await expect(page.getByText('closes in the autumn')).toBeVisible();
  await expectNoSeriousViolations(page);
  await page.getByRole('button', { name: /^Take back, Call of/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Take it back' }).click();
  await expect(page.getByText('closes in October')).toHaveCount(0);
});

test('a viewer reads commitments against plan and exposure against target ranges', async ({
  page,
}) => {
  await signInAs(page, 'viewer.one', d);
  await page.goto('/capital-activity/commitments');
  await page.getByRole('link', { name: 'Commitments against plan' }).click();
  await expect(page).toHaveURL(/\/analytics\/pacing$/);
  await expect(page.getByText('Actuals against plan, not a forecast')).toBeVisible();
  const plan = page.getByRole('table', {
    name: 'Commitments by vintage against plan, Beach Primary Program',
  });
  await expect(plan).toBeVisible();
  await expect(plan).toContainText('Plan year ahead');
  // The viewer is outside one deal's wall: the exposure is built from what the viewer may read.
  // The page tells every reader so in the same words and marks nothing as left out, because a
  // wall never reveals that a record exists (SEC-5.3; decision 0033, item 25).
  await expect(
    page.getByText('Every figure counts only the commitments and positions you may read.'),
  ).toBeVisible();
  await expect(page.getByText(/Partial|not shown to you/)).toHaveCount(0);
  const sector = page.getByRole('table', { name: 'Sector against target ranges' });
  await expect(sector).toContainText('Above range');
  await expect(page.getByTestId('pacing-sector-outside')).toContainText('outside');
  // A client account is not the viewer's to read, so it is not listed at all.
  await expect(page.getByText('Client Gamma Separate Account')).toHaveCount(0);
  await expectNoSeriousViolations(page);
});

test('vehicles and sponsors pages @a11y', async ({ page }) => {
  const sponsor = busiestSponsor();
  await signInAs(page, 'ops.one', d);
  await page.goto('/portfolio/vehicles');
  await page.getByRole('table', { name: 'Vehicles' }).waitFor();
  await expectNoSeriousViolations(page);
  await openVehicleFromList(page, CV_FUND);
  await page.getByRole('table', { name: 'Client commitments' }).waitFor();
  await expectNoSeriousViolations(page);
  await page.goto('/sponsors');
  await page.getByRole('table', { name: 'Sponsors' }).waitFor();
  await expectNoSeriousViolations(page);
  await page.goto(`/sponsors/${sponsor.id}`);
  await page.getByTestId('sponsor-banner').waitFor();
  await expectNoSeriousViolations(page);
});
