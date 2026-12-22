import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { STAND_IN_FILES as FILES, standInBook } from '../src/pages/book/test-api.js';
import { loadDataset, seriousViolations, signInAs } from './fixtures.js';

/**
 * The way a person's files go (decision 0041), from dropping them to the records they became: every
 * state of it at a desk and on the narrowest phone, each with no serious accessibility finding
 * (docs/12 section 1) and no wider than the window. A stand-in answers for the book's API, so that
 * every state is there to be seen; the rest is this suite's own API.
 */
const d = loadDataset();
const NOBODY = '00000000-0000-4000-8000-00000000dead';

/** Puts the stand-in before the API, and says who signs in to it. */
async function openBook(
  page: Page,
  { empty = false }: { empty?: boolean } = {},
): Promise<(externalId: string) => Promise<void>> {
  let roles: readonly string[] = [];
  const book = standInBook({ empty, roles: () => roles });
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const sent: unknown = request.postData() === null ? undefined : request.postDataJSON();
    const answer = book.answer(request.method(), request.url(), sent);
    if (answer === null) return route.fallback();
    return route.fulfill({
      status: answer.status,
      contentType: answer.status >= 400 ? 'application/problem+json' : 'application/json',
      body: JSON.stringify(answer.body),
    });
  });
  return async (externalId) => {
    roles = d.users.find((user) => user.externalId === externalId)?.roles ?? [];
    await signInAs(page, externalId, d);
  };
}

/** Answers a read of the API with nothing on it, whatever this suite's own data hold. */
async function without(page: Page, path: string, nothing: object): Promise<void> {
  await page.route(path, async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as object;
    await route.fulfill({ response, json: { ...body, ...nothing } });
  });
}

/** Files as the person's computer holds them: the stand-in reads each by its name. */
const choose = (page: Page, names: readonly string[]): Promise<void> =>
  page.locator('input[type="file"]').setInputFiles(
    names.map((name) => ({
      name,
      mimeType: 'application/octet-stream',
      buffer: Buffer.from(`the content of ${name}`),
    })),
  );

/** What is wrong with the page as it stands, under the name of its state. */
async function look(page: Page, state: string): Promise<void> {
  const wider = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect.soft(await seriousViolations(page), state).toEqual([]);
  expect.soft(wider, `${state}: pixels wider than the window`).toBeLessThanOrEqual(0);
}

for (const width of [1280, 360]) {
  test.describe(`the book at ${width} pixels wide`, () => {
    test.use({ viewport: { width, height: width === 1280 ? 900 : 740 } });

    test('files are chosen, read and checked @a11y', async ({ page }) => {
      test.setTimeout(180_000);
      const signIn = await openBook(page);
      await signIn('ops.one');
      await page.goto('/data/add');
      await page.getByRole('button', { name: 'Choose files' }).waitFor();
      await expect(page.getByTestId('taken-in')).toContainText(FILES.takenIn);
      await look(page, 'nothing chosen');

      const waiting = page.getByRole('list', { name: 'Files to add' });
      await choose(page, [
        FILES.tracker,
        FILES.holdings,
        FILES.takenIn,
        FILES.charts,
        FILES.damaged,
      ]);
      await expect(waiting.getByText(/things to settle/)).toBeVisible();
      await expect(waiting.getByText('Reading', { exact: true })).toHaveCount(0);
      await look(page, 'files read');

      await waiting.getByRole('button', { name: `Check and add, ${FILES.tracker}` }).click();
      await page.getByTestId('add-bar').waitFor();
      // What is folded away is part of the page.
      await page.evaluate(() => {
        for (const fold of document.querySelectorAll('main details')) fold.setAttribute('open', '');
      });
      await look(page, 'a file with things to settle');
      await page
        .getByRole('button', { name: /^Sample Ridge Capital IV in .*May 14/ })
        .first()
        .click();
      await page.getByRole('dialog').waitFor();
      await look(page, 'a row beside the page');

      // A file is held by the page it was dropped on: a new page has it no longer.
      await page.goto('/data/add/gone');
      await page.getByTestId('file-gone').waitFor();
      await look(page, 'a file that is no longer held');
    });

    test('a file is taken in, and what is left of it settled @a11y', async ({ page }) => {
      test.setTimeout(180_000);
      const signIn = await openBook(page);
      await signIn('ops.one');
      await page.goto('/data/add');
      await choose(page, [FILES.holdings, FILES.values]);
      await page.getByRole('button', { name: `Check and add, ${FILES.holdings}` }).click();
      // What it should add up to, held against it before anything is added.
      const totals = page.getByTestId('control-totals');
      const cost = totals.getByRole('textbox', { name: 'Holdings, Cost, USD should be' });
      await cost.fill('855.75m');
      await cost.press('Enter');
      await expect(totals).toContainText('The total you gave differs.');
      await look(page, 'a total that differs, with why it could');
      await totals.getByRole('button', { name: 'Paste a list' }).click();
      await look(page, 'the place for a list of totals');
      await totals
        .getByRole('textbox', { name: 'The list of totals' })
        .fill(
          [
            'Sheet\tColumn\tCurrency\tSource',
            'Holdings\tCost\tUSD\t828,250,000',
            'Loans\tCost\tUSD\t5',
          ].join('\n'),
        );
      await totals.getByRole('button', { name: 'Compare' }).click();
      await expect(totals).toContainText('The total you gave agrees.');
      await look(page, 'a list of totals read, one line of it with no place');

      await page.getByRole('button', { name: 'Add 41 rows' }).click();
      await expect(page.getByText('41 rows added to the book')).toBeVisible();
      await expect(page.getByTestId('figures')).toContainText('as on Home');
      await look(page, 'a file taken in with one row left');
      await page.getByRole('link', { name: 'Settle it' }).click();
      await page.getByTestId('taken-before').waitFor();
      await look(page, 'the row left to settle');

      // A locked value waits for an approver, who says why it changes.
      await page.getByRole('link', { name: 'Add files' }).first().click();
      await page.getByRole('button', { name: `Check and add, ${FILES.values}` }).click();
      await page.getByRole('button', { name: 'Send for review' }).click();
      await page.getByTestId('for-approver').waitFor();
      await look(page, 'a locked value left for an approver');
      const address = new URL(page.url()).pathname;
      await signIn('head.one');
      await page.goto(address);
      await page.getByTestId('file-commands').getByRole('button', { name: /^Add/ }).click();
      await page.getByRole('dialog').waitFor();
      await look(page, 'the reason an approver gives');

      await page.goto(`/data/files/${NOBODY}`);
      await page.getByTestId('no-file').waitFor();
      await look(page, 'a file that is not on record');
    });

    test('what a file asks about its totals is answered once @a11y', async ({ page }) => {
      test.setTimeout(180_000);
      const signIn = await openBook(page);
      await signIn('ops.one');
      await page.goto('/data/add');
      await choose(page, [FILES.once]);
      await page.getByRole('button', { name: `Check and add, ${FILES.once}` }).click();
      const asked = page.getByTestId('to-settle');
      await asked.getByRole('button', { name: 'Show all 7' }).click();
      await look(page, 'a question about many rows');
      await asked.getByRole('button', { name: 'There were none so far' }).click();
      await asked.getByRole('button', { name: 'Yes, each in one payment' }).click();
      await expect(asked).toContainText('7 payments are made from it');
      await asked.getByRole('checkbox', { name: /^Trial Beacon Optics .* on / }).uncheck();
      await expect(asked).toContainText('6 payments are made from it');
      await look(page, 'two questions answered, one of them for all rows but one');

      await asked.getByRole('button', { name: 'Show them' }).click();
      const made = page.getByRole('button', { name: /^Sample Atrium Bakery in .*Jan 15, 2021$/ });
      await made.click();
      await page.getByRole('dialog').waitFor();
      await look(page, 'a payment made from an answer, beside the page');
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await page.getByRole('button', { name: 'Add to the book' }).click();
      await expect(page.getByText('13 rows added to the book')).toBeVisible();
      await look(page, 'payments made from an answer, taken in');
    });

    test('papers are read, and what one does not say is given @a11y', async ({ page }) => {
      test.setTimeout(180_000);
      const signIn = await openBook(page);
      await signIn('ops.one');
      await page.goto('/data/add');
      const waiting = page.getByRole('list', { name: 'Files to add' });
      const back = (): Promise<void> =>
        page.getByRole('main').getByRole('link', { name: 'Add files' }).click();
      const open = async (name: string): Promise<void> => {
        await waiting.getByRole('button', { name: `Check and add, ${name}` }).click();
        await page.getByTestId('add-bar').waitFor();
        await page.evaluate(() => {
          for (const fold of document.querySelectorAll('main details'))
            fold.setAttribute('open', '');
        });
      };
      await choose(page, [FILES.statement, FILES.doubtful, FILES.letter, FILES.report]);
      await expect(waiting.getByText('Reading', { exact: true })).toHaveCount(0);
      await look(page, 'papers read');

      await open(FILES.letter);
      await expect(page.getByTestId('to-settle')).toContainText('This paper is');
      await look(page, 'a paper that does not say what it is');
      await back();
      await open(FILES.doubtful);
      await expect(page.getByTestId('to-settle')).toContainText('do not add up');
      await look(page, 'a statement that does not add up');
      await page.getByRole('button', { name: 'Add fund commitment' }).click();
      const lacked = page.getByRole('dialog');
      await expect(lacked.getByRole('combobox', { name: 'Sponsor fund' })).not.toHaveValue('');
      await look(page, 'the commitment a paper lacks, in its form');
      await page.keyboard.press('Escape');
      await expect(lacked).toHaveCount(0);
      await back();
      await open(FILES.report);
      await page
        .getByRole('button', { name: /held by Example Growth/ })
        .first()
        .click();
      await page.getByRole('dialog').waitFor();
      await look(page, 'a company of a fund report beside the page');
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);

      await back();
      await open(FILES.statement);
      await page.getByRole('button', { name: 'Add to the book' }).click();
      await expect(page.getByText('added to the book')).toBeVisible();
      await look(page, 'a statement taken in');
    });

    test('the records and their form @a11y', async ({ page }) => {
      test.setTimeout(180_000);
      const signIn = await openBook(page);
      await signIn('ops.one');
      await page.goto('/data/records');
      await page.getByRole('table', { name: 'Kinds of record' }).waitFor();
      await look(page, 'the kinds of record');
      await page.goto('/data/records/holding');
      await page.getByRole('table', { name: 'Holdings' }).waitFor();
      await look(page, 'the records of a kind');
      await page
        .getByRole('button', { name: /in Sample Beach/ })
        .first()
        .click();
      const form = page.getByRole('dialog');
      await form.getByRole('button', { name: 'Save' }).waitFor();
      await look(page, 'a record in its form');
      await page.keyboard.press('Escape');
      await expect(form).toHaveCount(0);
      await page.getByRole('button', { name: 'Add holding' }).click();
      await form.getByRole('button', { name: 'Add holding' }).click();
      await expect(form.getByTestId('panel-refusal')).toBeVisible();
      await look(page, 'a form with facts missing');

      await page.goto('/data/records/notice');
      await expect(page.getByText(/on record yet/)).toBeVisible();
      await look(page, 'a kind with no records');
      await signIn('audit.one');
      await page.goto('/data/records/holding');
      await page
        .getByRole('button', { name: /in Sample Beach/ })
        .first()
        .click();
      await form.waitFor();
      await look(page, 'a record as an auditor reads it');
    });

    test('a book with nothing in it leads to the files that fill it @a11y', async ({ page }) => {
      test.setTimeout(120_000);
      const signIn = await openBook(page, { empty: true });
      await without(page, '**/api/v1/analytics/summary*', {
        activeInvestments: 0,
        realizedInvestments: 0,
      });
      await without(page, '**/api/v1/investments?*', { items: [], nextCursor: null });
      await signIn('ops.one');
      await page.getByTestId('start-here').waitFor();
      await look(page, 'Home with nothing on record');
      await page.goto('/portfolio');
      await page.getByTestId('portfolio-empty').waitFor();
      await look(page, 'Portfolio with nothing on record');
      await page.goto('/data/records');
      await expect(page.getByText('Nothing is on record yet')).toBeVisible();
      await look(page, 'Records with nothing on record');
    });

    test('the same form from the pages that list the records @a11y', async ({ page }) => {
      test.setTimeout(120_000);
      const signIn = await openBook(page);
      await signIn('ops.one');
      await page.goto('/portfolio');
      await page.getByTestId('portfolio-count').waitFor();
      await page.getByRole('button', { name: 'Add holding' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Add holding' }).waitFor();
      await look(page, 'a holding added from Portfolio');
      const held = d.investments.find((one) => one.isActive);
      await page.goto(`/portfolio/${held?.id ?? ''}`);
      await page.getByRole('button', { name: 'Add value' }).click();
      await page.getByRole('dialog').waitFor();
      await look(page, 'a value added from an investment');
    });
  });
}
