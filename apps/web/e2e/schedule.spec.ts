import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { loadDataset, seriousViolations, signInAs, switchTo, walledDeal } from './fixtures.js';

/**
 * The team schedule (decision 0041 D50) over the real API, in the week the synthetic book ends in:
 * a meeting is added for two people while the form says that one of them is away, stands in both
 * their rows and in the calendar file, comes again, is left out on a day and is taken off; an entry
 * about a walled position is there for nobody outside; and on a phone the week is read down the
 * page. What the seed puts there is the team's own of tools/synthetic (withTeamWork).
 */
const d = loadDataset();
const walled = walledDeal(d);
const nameOf = (externalId: string): string =>
  d.users.find((u) => u.externalId === externalId)!.displayName;
const WEEK = 'Jun 30 to Jul 6, 2025';

const week = (page: Page): Locator => page.getByRole('main').getByRole('table').first();
const panelOf = (page: Page): Locator => page.getByRole('dialog');
const fromTheMenu = (page: Page): Promise<void> =>
  page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Team schedule' })
    .click();

/** In whose rows an entry stands: a person has as many rows of the table as their fullest day needs. */
const rowsOf = (entry: Locator): Promise<string[]> =>
  entry.evaluateAll((all) =>
    all.map((one) => {
      let row: Element | null = one.closest('tr');
      while (row !== null && row.querySelector('th[scope="row"]') === null)
        row = row.previousElementSibling;
      return row?.querySelector('th')?.textContent ?? '';
    }),
  );

/** Opens the form of a new entry; the keyboard is on its first field a moment after it is there. */
async function openForm(page: Page): Promise<Locator> {
  await page.getByRole('main').getByRole('button', { name: 'Add to the schedule' }).click();
  const form = page.getByRole('form', { name: 'Add to the schedule' });
  await expect(form.getByRole('combobox', { name: 'Kind' })).toBeFocused();
  return form;
}

test('a meeting is added for somebody who is away, comes again, and is taken off', async ({
  page,
}) => {
  const title = 'Call with the lender of the park';
  const [mine, away] = [nameOf('ops.one'), nameOf('ops.two')];
  await signInAs(page, 'ops.one', d);
  await fromTheMenu(page);
  await expect(page.getByRole('heading', { level: 2, name: WEEK })).toBeVisible();
  for (const { displayName } of d.users.filter(({ roles }) => roles.length > 0))
    await expect(week(page).getByRole('rowheader', { name: displayName })).toBeVisible();

  const form = await openForm(page);
  await form.getByLabel(/^What/).fill(title);
  await form.getByLabel(/^From/).fill('2025-07-03');
  await form.getByLabel(/^Starts at/).fill('11:00');
  await form.getByRole('combobox', { name: /^For whom/ }).click();
  await page.getByRole('menuitemcheckbox', { name: away }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('entry-away')).toContainText(`${away} is away on Jul 3, 2025`);
  await form.getByRole('combobox', { name: 'Repeats' }).click();
  await page.getByRole('option', { name: 'Every week' }).click();
  await form.getByLabel(/^Until/).fill('2025-07-31');
  expect(await seriousViolations(page)).toEqual([]);
  await panelOf(page).getByRole('button', { name: 'Add to the schedule' }).click();
  await expect(page.getByTestId('schedule-status')).toContainText(`"${title}" was added`);
  await expect(panelOf(page)).toHaveCount(0);

  const entry = week(page).getByRole('button', { name: new RegExp(title) });
  await expect(entry).toHaveCount(2);
  const rows = await rowsOf(entry);
  for (const name of [mine, away])
    expect(rows).toEqual(expect.arrayContaining([expect.stringContaining(name)]));

  // The file says the hour in the time zone of the portal, and the words the team wrote.
  const saved = page.waitForEvent('download');
  await page.getByRole('main').getByRole('button', { name: 'Calendar file' }).click();
  const file = await saved;
  expect(file.suggestedFilename()).toBe('calendar-2025-06-30-to-2025-07-06.ics');
  const lines = readFileSync(await file.path(), 'utf8').split('\r\n');
  expect(lines).toContain(`SUMMARY:${title}`);

  await entry.first().click();
  await panelOf(page).getByRole('button', { name: 'Leave out Jul 3, 2025' }).click();
  await expect(page.getByTestId('schedule-status')).toHaveText(
    `"${title}" is left out on Jul 3, 2025. Its other days stay.`,
  );
  // What is behind a panel is not there for anybody until it has gone.
  await expect(panelOf(page)).toHaveCount(0);
  await expect(entry).toHaveCount(0);
  await page.getByRole('button', { name: 'The week after' }).click();
  await expect(
    page.getByRole('heading', { level: 2, name: 'Jul 7 to Jul 13, 2025' }),
  ).toBeVisible();
  await expect(entry).toHaveCount(2);
  await entry.first().click();
  expect(await seriousViolations(page)).toEqual([]);
  await panelOf(page).getByRole('button', { name: 'Take it off the schedule' }).click();
  await panelOf(page).getByRole('button', { name: 'Take it off', exact: true }).click();
  await expect(page.getByTestId('schedule-status')).toHaveText(`"${title}" is off the schedule.`);
  await expect(panelOf(page)).toHaveCount(0);
  await expect(entry).toHaveCount(0);
});

test('rows of a sheet are pasted in, and pasted again they add nothing twice', async ({ page }) => {
  const [mine, theirs] = [nameOf('ops.one'), nameOf('deal.two')];
  const rows = [
    'Who\tWhat\tStart date\tEnd date\tTime\tLocation',
    `${mine}\tMeeting of the lenders\t7/1/2025\t\t2:00 - 3:30 PM\tRoom 4`,
    `${theirs}\tPTO\t7/1/2025\t7/2/2025\t\t`,
    'Casey Nobody\tTeam dinner\t7/2/2025\t\t\t',
  ].join('\n');
  await signInAs(page, 'ops.one', d);
  await fromTheMenu(page);
  const paste = async (): Promise<void> => {
    await page.getByRole('main').getByRole('button', { name: 'Paste from Excel' }).click();
    await panelOf(page).getByRole('textbox', { name: 'Rows from your sheet' }).fill(rows);
  };
  await paste();
  const table = panelOf(page).getByRole('table', { name: 'How each row is read' });
  await expect(table.getByRole('row').nth(1)).toContainText('Jul 1, 2025, 2:00 to 3:30 PM');
  await expect(table.getByRole('row').nth(3)).toContainText('Nobody on the team is called');
  await expect(table.getByText('Will be added')).toHaveCount(2);
  expect(await seriousViolations(page)).toEqual([]);
  await panelOf(page).getByRole('button', { name: 'Add 2 entries' }).click();
  await expect(page.getByTestId('schedule-status')).toContainText('2 entries were added');
  await expect(panelOf(page)).toHaveCount(0);
  const meeting = week(page).getByRole('button', { name: /Meeting of the lenders/ });
  await expect(meeting).toHaveCount(1);
  expect(await rowsOf(meeting)).toEqual([`${mine} (you)`]);

  await paste();
  await expect(table.getByText('It is on the schedule already.')).toHaveCount(2);
  await expect(panelOf(page)).toContainText(
    'None of 3 rows can be added. 2 rows are there already.',
  );
});

test('an entry about a walled position is there for nobody outside', async ({ page }) => {
  const title = 'Visit to the plant';
  await signInAs(page, 'deal.three', d);
  await fromTheMenu(page);
  const form = await openForm(page);
  await form.getByLabel(/^What/).fill(title);
  await form.getByRole('combobox', { name: 'About' }).fill(walled.companyName);
  await page.getByRole('option', { name: walled.companyName }).first().click();
  await panelOf(page).getByRole('button', { name: 'Add to the schedule' }).click();
  await expect(page.getByTestId('schedule-status')).toContainText(`"${title}" was added`);
  await expect(week(page)).toContainText(title);
  for (const who of ['deal.one', 'ops.one', 'audit.one']) {
    await switchTo(page, who, d);
    await fromTheMenu(page);
    for (const view of ['Week', 'Month', 'List']) {
      const look = page.getByRole('button', { name: view, exact: true });
      await look.click();
      await expect(look).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByTestId('schedule-body')).toContainText('Weekly meeting of the team');
      await expect(page.getByRole('main')).not.toContainText(title);
      await expect(page.getByRole('main')).not.toContainText(walled.companyName);
    }
  }
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the week is read down the page, and an entry opens over it', async ({ page }) => {
    await signInAs(page, 'viewer.one', d);
    await page.goto('/schedule');
    await expect(page.getByRole('heading', { level: 3, name: /Jun 30/ })).toBeVisible();
    await expect(page.getByRole('main').getByRole('table')).toHaveCount(0);
    const wider = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(wider, 'the week is wider than the screen').toBeLessThanOrEqual(0);
    expect(await seriousViolations(page)).toEqual([]);
    // Somebody who reads and writes nothing finds what an entry says, and nothing to do with it.
    await page
      .getByRole('button', { name: /Weekly meeting of the team/ })
      .first()
      .click();
    await expect(panelOf(page)).toContainText('Harbor room');
    await expect(panelOf(page).getByRole('button')).toHaveCount(1);
    await expect(page.getByRole('button', { name: /^Add (to the schedule|a task)$/ })).toHaveCount(
      0,
    );
  });
});
