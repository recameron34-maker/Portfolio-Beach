import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { capitalNoticeDetail, capitalNoticePage, documentPage } from '@pb/contracts';
import type { BookFile } from '@pb/contracts';
import { STAND_IN_FILES as FILES, standInBook } from '../src/pages/book/test-api.js';
import { givenOf, labelOf, papersByManagerFixture, UNFUNDED } from '../src/test/fixtures-labels.js';
import { oneAccountFixture, STATED, statementsFixture } from '../src/test/fixtures-statements.js';
import { apiCall, indexDocuments, loadDataset, seriousViolations, signInAs } from './fixtures.js';

/**
 * The way a person's files go (decision 0041), from dropping them to the records they became: every
 * state of it at a desk and on the narrowest phone, each with no serious accessibility finding
 * (docs/12 section 1) and no wider than the window. A stand-in answers for the book's API, so that
 * every state is there to be seen; the rest is this suite's own API.
 */
const d = loadDataset();
const NOBODY = '00000000-0000-4000-8000-00000000dead';

/** A fund of the stand-in's book, and the same under a name that is one long word. */
const FUND = 'Example Growth Partners III';
const LONG_NAME = 'Example Unternehmensbeteiligungsgesellschaft';

/** Puts the stand-in before the API, and says who signs in to it. */
async function openBook(
  page: Page,
  { empty = false, fund = FUND }: { empty?: boolean; fund?: string } = {},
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
      body: JSON.stringify(answer.body).replaceAll(FUND, fund),
    });
  });
  return async (externalId) => {
    roles = d.users.find((user) => user.externalId === externalId)?.roles ?? [];
    await signInAs(page, externalId, d);
  };
}

/** Answers a read of the API with this in it, whatever this suite's own data say of it. */
async function instead(page: Page, path: string, said: object): Promise<void> {
  await page.route(path, async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as object;
    await route.fulfill({ response, json: { ...body, ...said } });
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

/** What cannot be read as it is set: a figure broken over two lines, or words over the next cell. */
const badlySet = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const found: string[] = [];
    const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const part = document.createRange();
    for (let node = texts.nextNode(); node !== null; node = texts.nextNode())
      for (const match of (node.textContent ?? '').matchAll(
        /[-$(]*\d{1,3}(?:,\d{3})+(?:\.\d+)?\)?|\d+\.\d+[%x]/g,
      )) {
        part.setStart(node, match.index);
        part.setEnd(node, match.index + match[0].length);
        const lines = new Set([...part.getClientRects()].map(({ top }) => Math.round(top)));
        if (lines.size > 1) found.push(`${match[0]} is broken over two lines`);
      }
    for (const cell of document.querySelectorAll('td, th'))
      if (cell.scrollWidth > cell.clientWidth + 1)
        found.push(`${cell.textContent} runs over the next cell`);
    return found;
  });

/** What is wrong with the page as it stands, under the name of its state. */
async function look(page: Page, state: string): Promise<void> {
  const wider = await page.evaluate(() =>
    Math.max(
      ...[document.documentElement, ...document.querySelectorAll('.pb-drawer-body')].map(
        ({ scrollWidth, clientWidth }) => scrollWidth - clientWidth,
      ),
    ),
  );
  expect.soft(await seriousViolations(page), state).toEqual([]);
  expect.soft(wider, `${state}: pixels wider than its window or panel`).toBeLessThanOrEqual(0);
  expect.soft(await badlySet(page), state).toEqual([]);
}

/** Whether what has the focus can be seen: no bar or heading that stays in view lies over it. */
const isInSight = (page: Page): Promise<boolean> =>
  page.evaluate(() => {
    const focused = document.activeElement;
    if (focused === null || focused === document.body) return false;
    const { left, top, bottom } = focused.getBoundingClientRect();
    return [top + 2, bottom - 2].every((y) => {
      const at = document.elementFromPoint(left + 4, y);
      return at !== null && (at.contains(focused) || focused.contains(at));
    });
  });

for (const width of [1280, 360]) {
  test.describe(`the book at ${width} pixels wide`, () => {
    test.use({ viewport: { width, height: width === 1280 ? 900 : 740 } });

    test('files are chosen, read and checked @a11y', async ({ page }) => {
      test.setTimeout(180_000);
      const signIn = await openBook(page);
      await signIn('ops.one');
      await page.goto('/data/add');
      await page.getByRole('button', { name: 'Choose files' }).waitFor();
      const before = page.getByTestId('taken-in');
      await expect(before).toContainText(FILES.takenIn);
      // What became of a file is said beside its name, also where the rest of the table is cut off.
      await before.getByRole('link', { name: FILES.takenIn }).scrollIntoViewIfNeeded();
      await expect(before.getByText('Added', { exact: true })).toBeInViewport({ ratio: 1 });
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

      // What a row changes stands beside what is on record, however much either of them says.
      await page.getByRole('main').getByRole('link', { name: 'Add files' }).first().click();
      await choose(page, [FILES.holdings]);
      await waiting.getByRole('button', { name: `Check and add, ${FILES.holdings}` }).click();
      await page.getByRole('button', { name: 'Changed 3' }).click();
      await look(page, 'the rows that change what is on record');
      // Old words start a line of their own, so that the new ones are seen to end.
      const startOf = (words: RegExp): Promise<number | undefined> =>
        page.getByText(words).evaluate((part) => part.getClientRects()[0]?.left);
      expect(await startOf(/^was The manager/)).toBe(await startOf(/^Note: Orders came back/));
      await page.getByRole('button', { name: /^Sample Dune Logistics in/ }).click();
      const changed = page.getByRole('dialog').getByRole('row', { name: /^Note/ });
      await expect(changed).toContainText('was The manager reports');
      await look(page, 'a note that changes, beside the page');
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
      // The last rows take their button with them, so what became of them has the focus: in sight,
      // also on a page that stands with half of it above the window's edge.
      const why = page.getByRole('dialog');
      await why.getByRole('textbox').fill('The audited statement came in');
      await why.getByRole('button', { name: /^Add/ }).click();
      const said = page.getByTestId('book-file-status');
      await expect(said).toBeFocused();
      await said.evaluate((place) => {
        place.blur();
        window.scrollBy(0, place.getBoundingClientRect().top + 10);
        place.focus();
      });
      expect(await isInSight(page)).toBe(true);

      await page.goto(`/data/files/${NOBODY}`);
      await page.getByTestId('no-file').waitFor();
      await look(page, 'a file that is not on record');
    });

    test('a long file is gone through with the keyboard, each row in sight', async ({ page }) => {
      test.setTimeout(120_000);
      const signIn = await openBook(page);
      await signIn('ops.one');
      await page.goto('/data/add');
      await choose(page, [FILES.large]);
      await page.getByRole('button', { name: `Check and add, ${FILES.large}` }).click();
      await page.locator('.pb-book-row-name').first().focus();
      const down = Array.from({ length: 16 }, () => 'ArrowDown');
      const up = Array.from({ length: 12 }, () => 'ArrowUp');
      for (const [press, key] of [...down, ...up].entries()) {
        await page.keyboard.press(key);
        expect(await isInSight(page), `press ${press + 1}, ${key}`).toBe(true);
      }
      await expect(page.locator('.pb-book-row-name').nth(4)).toBeFocused();
      // What stands under two thousand rows is one press away.
      await page.keyboard.press('Tab');
      await expect(page.getByRole('button', { name: 'Show more' })).toBeFocused();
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
      const signIn = await openBook(page, { fund: LONG_NAME });
      await signIn('ops.one');
      await page.goto('/data/add');
      const waiting = page.getByRole('list', { name: 'Files to add' });
      const back = (): Promise<void> =>
        page.getByRole('main').getByRole('link', { name: 'Add files' }).click();
      const unfold = (): Promise<void> =>
        page.evaluate(() => {
          for (const fold of document.querySelectorAll('main details'))
            fold.setAttribute('open', '');
        });
      const open = async (name: string): Promise<void> => {
        await waiting.getByRole('button', { name: `Check and add, ${name}` }).click();
        await page.getByTestId('add-bar').waitFor();
        await unfold();
      };
      await choose(page, [
        ...[FILES.statement, FILES.doubtful, FILES.letter, FILES.report],
        ...[FILES.memo, FILES.quarterLetter, FILES.deck, FILES.scan],
      ]);
      await expect(waiting.getByText('Reading', { exact: true })).toHaveCount(0);
      const papers = page.getByTestId('files-to-keep');
      await expect(papers.getByRole('rowheader')).toHaveCount(5);
      await look(page, 'papers read, with those that hold no figures');
      await open(FILES.report);
      await look(page, 'the report of a fund with a long name');
      await back();

      // A paper without a figure is asked about: it may be one of ours that says so nowhere.
      await papers.getByRole('button', { name: `Point at its figures, ${FILES.letter}` }).click();
      await page.getByTestId('keep-as-document').waitFor();
      await unfold();
      await expect(page.getByTestId('to-settle')).toContainText('This paper is');
      await look(page, 'a paper that does not say what it is');
      await back();
      // Those that say what they are are kept together; the others wait for a person.
      await papers.getByRole('button', { name: /^Keep the 3 that are ready/ }).click();
      await expect(papers.getByText('Kept', { exact: true })).toHaveCount(3);
      await look(page, 'files kept as documents');
      await open(FILES.doubtful);
      await expect(page.getByTestId('to-settle')).toContainText('do not add up');
      await look(page, 'a statement that does not add up');
      await page.getByRole('button', { name: 'Add fund commitment' }).click();
      const lacked = page.getByRole('dialog');
      await expect(lacked.getByRole('combobox', { name: 'Sponsor fund' })).not.toHaveValue('');
      await look(page, 'the commitment a paper lacks, in its form');
      await page.keyboard.press('Escape');
      await expect(lacked).toHaveCount(0);
      // The last answer takes the line under the buttons away: nothing moves, not even here at the
      // top of the page, where it cannot be scrolled back.
      await page.getByRole('button', { name: 'Take them as printed' }).press('Enter');
      const about = page.getByRole('button', { name: /^Trial Harbor Services in/ });
      const place = async (): Promise<number> => (await about.boundingBox())?.y ?? Number.NaN;
      await about.focus();
      await page.evaluate(() => window.scrollTo(0, 0));
      const before = await place();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('button', { name: 'Add to the book' })).toBeEnabled();
      expect(await place()).toBeCloseTo(before, 0);
      await back();
      await open(FILES.report);
      await page
        .getByRole('button', { name: `held by ${LONG_NAME}` })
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

    test('a figure is pointed at on its page, and one of a scan is typed beside it @a11y', async ({
      page,
    }) => {
      test.setTimeout(120_000);
      const signIn = await openBook(page);
      await signIn('ops.one');
      await page.goto('/data/add');
      await choose(page, [FILES.statement, FILES.scan]);
      const waiting = page.getByRole('list', { name: 'Files to add' });
      await waiting.getByRole('button', { name: `Check and add, ${FILES.statement}` }).click();
      await page.getByTestId('add-bar').waitFor();
      await page.getByRole('button', { name: 'Point at figures' }).first().click();
      const dialog = page.getByRole('dialog');
      const drawn = dialog.getByTestId('page-to-point');
      await drawn.waitFor();
      await look(page, 'the page of a paper, to be pointed at');
      await dialog.getByRole('combobox', { name: 'Goes to' }).click();
      await page.getByRole('option', { name: /^Opening balance/ }).click();
      await drawn.getByRole('button', { name: /^\$20,050,000/ }).click();
      const fields = dialog.getByRole('region', { name: 'The figures of the paper' });
      await expect(fields.getByRole('textbox', { name: 'Opening balance' })).toHaveValue(
        '20,050,000',
      );
      await look(page, 'a figure that was pointed at');
      // What cannot be the value of the field is refused, with what can.
      await drawn
        .getByRole('button', { name: /^June 30, 2026/ })
        .first()
        .click();
      await expect(dialog.getByText(/takes an amount/)).toBeVisible();
      await dialog.getByRole('button', { name: 'Done' }).click();
      await expect(dialog).toHaveCount(0);
      await expect(page.getByRole('main')).toContainText('Pointed at on the page');

      await page.getByRole('main').getByRole('link', { name: 'Add files' }).click();
      const papers = page.getByTestId('files-to-keep');
      await expect(papers).toContainText('It is a scan');
      await papers.getByRole('button', { name: `Type its figures, ${FILES.scan}` }).click();
      await page.getByRole('combobox', { name: 'This paper is' }).first().click();
      await page.getByRole('option', { name: 'Capital account statement' }).click();
      await page.getByRole('button', { name: 'Type it with the page beside it' }).first().click();
      await dialog.waitFor();
      await expect(dialog).toContainText('This page is a picture');
      const closing = dialog.getByRole('textbox', { name: 'Closing balance' });
      await closing.fill('12,500,000');
      await closing.blur();
      await expect(dialog).toContainText('You typed it');
      await look(page, 'the figures of a scan, typed beside its page');
      await dialog.getByRole('button', { name: 'Done' }).click();
      await expect(dialog).toHaveCount(0);
    });

    test('a workbook laid out as its papers is checked sheet by sheet @a11y', async ({ page }) => {
      test.setTimeout(180_000);
      const signIn = await openBook(page);
      await signIn('ops.one');
      await page.goto('/data/add');
      await choose(page, [FILES.laidOut]);
      const waiting = page.getByRole('list', { name: 'Files to add' });
      await waiting.getByRole('button', { name: `Check and add, ${FILES.laidOut}` }).click();
      // What is still to do stands in the bar with the buttons, or on a phone under them.
      const main = page.getByRole('main');
      await expect(main).toContainText('Check the figures of each sheet against the workbook');
      await page.evaluate(() => {
        for (const fold of document.querySelectorAll('main details')) fold.setAttribute('open', '');
      });
      await expect(page.getByRole('table', { name: 'Figures of Q2 2026' })).toBeVisible();
      await look(page, 'a workbook with two statements, each on a sheet of its own');
      // The rows are a table at a desk and a list on a phone.
      await main
        .getByRole('button', { name: /^Sample Ridge Capital IV/ })
        .first()
        .click();
      const panel = page.getByRole('dialog');
      await expect(panel.getByRole('row', { name: /^Closing balance/ })).toContainText('B7');
      await look(page, 'the figures of a sheet, each with its cell');
      await panel.getByRole('checkbox', { name: /^Checked: / }).check();
      await page.keyboard.press('Escape');
      await expect(panel).toHaveCount(0);
      await expect(main).toContainText('1 sheet is not checked yet and stays waiting.');
      await main.getByRole('button', { name: 'Add the one you checked' }).click();
      await expect(page.getByText('added to the book')).toBeVisible();
      await look(page, 'one of the two sheets taken in');
    });

    test('what was read from a document stands on its page @a11y', async ({ page }) => {
      test.setTimeout(120_000);
      const signIn = await openBook(page);
      await signIn('ops.one');
      // The stand-in takes a report in, and a report of the hub is the document it came as.
      const taken = await page.evaluate(async (fileName) => {
        const answer = await fetch('/api/v1/book/files', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ fileName, contentBase64: 'AAAA' }),
        });
        return (await answer.json()) as BookFile;
      }, FILES.report);
      await indexDocuments(page);
      const reports = '/api/v1/documents?docType=doc_type.quarterly_financials&limit=1';
      const { items } = await apiCall(page, 'GET', reports, 'ops.one', documentPage);
      const address = `/documents/${items[0]?.id ?? ''}`;
      await instead(page, `**/api/v1${address}`, {
        takenInAs: [{ fileId: taken.id, receivedAt: taken.receivedAt }],
      });
      await page.goto(`${address}?page=2`);
      await page.getByRole('link', { name: 'Open the file as it was taken in' }).waitFor();
      const rows = page.getByTestId('rows');
      await expect(rows.getByRole('button', { name: /held by Example Growth/ })).toHaveCount(4);
      await expect(page.getByTestId('document-pages')).toContainText('Page 2 of', {
        timeout: 20_000,
      });
      await look(page, 'a document with what was read from it');
      await rows
        .getByRole('button', { name: /held by Example Growth/ })
        .first()
        .click();
      await page.getByRole('dialog').waitFor();
      await look(page, 'a row of it beside the page');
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

    test('a statement stands beside the record, line by line @a11y', async ({ page }) => {
      const signIn = await openBook(page);
      await page.route('**/api/v1/data/statements*', (route) => {
        const one = new URL(route.request().url()).searchParams.has('account');
        return route.fulfill({ json: one ? oneAccountFixture() : statementsFixture() });
      });
      await signIn('ops.one');
      await page.goto('/data/statements');
      const growth = page.getByTestId(`checked-${STATED.growth}`);
      await expect(growth.getByText('$250,000 more')).toBeVisible();
      await look(page, 'every account');

      // The lines of an account that agrees are drawn once somebody asks for them.
      const agrees = page.getByTestId('statements-agrees');
      await expect(agrees.getByText('Contributions to date')).toHaveCount(0);
      await agrees.getByText('Line by line').click();
      await expect(agrees.getByText('Contributions to date')).toBeVisible();
      await look(page, 'the lines of an account that agrees');

      await growth.getByRole('link', { name: '1 other statement' }).click();
      await expect(page.getByRole('heading', { level: 3 })).toHaveCount(2);
      await look(page, 'one account');

      await growth.getByRole('button', { name: 'Add cash flow' }).click();
      const form = page.getByRole('dialog', { name: 'Add cash flow' });
      await expect(form.getByRole('textbox', { name: /^Amount/ })).toHaveValue('');
      await look(page, 'the payment that may be missing');
    });

    test('a figure given by hand is read by its label next time, once an approver agrees @a11y', async ({
      page,
    }) => {
      test.setTimeout(180_000);
      const signIn = await openBook(page);
      await signIn('ops.one');
      // A paper on record, two figures of which somebody pointed at.
      const taken = await page.evaluate(async (fileName) => {
        const send = async (path: string, body: object): Promise<BookFile> => {
          const answer = await fetch(`/api/v1/book/files${path}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
          });
          return (await answer.json()) as BookFile;
        };
        const { id } = await send('', { fileName, contentBase64: 'AAAA' });
        return send(`/${id}/commands`, { command: 'approve' });
      }, FILES.statement);
      const waits = labelOf();
      let isAsked = false;
      await page.route('**/api/v1/book/files/*/labels', (route) => {
        if (route.request().method() === 'POST') {
          isAsked = true;
          return route.fulfill({ status: 201, json: waits });
        }
        const closing = givenOf({ remembered: isAsked ? waits : null });
        return route.fulfill({
          json: { items: [closing, givenOf({ field: UNFUNDED })], kept: true },
        });
      });
      await page.goto(`/data/files/${taken.id}`);
      const card = page.getByTestId('read-next-time');
      await card.getByRole('button', { name: 'Read it here next time: Closing balance' }).waitFor();
      await look(page, 'what was given by hand of a paper');
      await card.getByRole('button', { name: 'Read it here next time: Closing balance' }).click();
      await expect(card.getByText('Waits for an approver')).toBeVisible();
      await expect(card).toContainText('Tried on 5 papers of this manager');
      await look(page, 'a label that was tried and waits');

      let isInUse = false;
      await page.route('**/api/v1/data/labels', (route) => {
        const papers = papersByManagerFixture();
        const [first, ...rest] = papers.labels;
        const now =
          isInUse && first !== undefined ? [{ ...first, state: 'in_use' }, ...rest] : null;
        return route.fulfill({ json: now === null ? papers : { ...papers, labels: now } });
      });
      await page.route('**/api/v1/remembered-labels/*/commands', (route) => {
        isInUse = true;
        return route.fulfill({ json: { ...waits, state: 'in_use' } });
      });
      await signIn('head.one');
      await page.goto('/data/labels');
      const waiting = page.getByTestId('labels-waiting');
      await waiting.getByRole('button', { name: /^Put it in use/ }).waitFor();
      await page.getByText('1 label not in use').click();
      await expect(page.getByText(/^Why: /)).toBeVisible();
      await look(page, 'the papers by manager, and every label');
      await waiting.getByRole('button', { name: /^Turn it down/ }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toContainText('Your reason stays with it');
      await look(page, 'why a label is turned down');
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await waiting.getByRole('button', { name: /^Put it in use/ }).click();
      await expect(page.getByTestId('labels-status')).toContainText('is in use.');
      await expect(waiting).toHaveCount(0);
      await expect(page.getByTestId('labels-remembered')).toContainText('2 labels');
    });

    test('a notice is held against the record, and reviewed with a reason @a11y', async ({
      page,
    }) => {
      const signIn = await openBook(page);
      await signIn('ops.one');
      const { items } = await apiCall(
        page,
        'GET',
        '/api/v1/capital-notices?limit=200',
        'ops.one',
        capitalNoticePage,
      );
      const address = `/capital-notices/${items.find(({ scenarioTag }) => scenarioTag === 'wire_change')?.id ?? ''}`;
      const share =
        'It is 10% of the commitment. Sample Beach Co-Invest II was asked for 8% (due Jul 9, 2025). At 8% it would be 2,000,000.';
      // What is read of it follows what was said of it.
      const said: Record<string, unknown> = {
        state: 'Extracted',
        ticket: null,
        checks: [
          { rule: 'same_share', answer: 'stands_out', says: share },
          {
            rule: 'time_to_pay',
            answer: 'not_known',
            says: "It gives 2 weekdays from the notice to the due date. What the fund's agreement asks for is not on record: add it to the fund to have this checked.",
          },
          {
            rule: 'may_be_called',
            answer: 'fits',
            says: 'It fits the commitment: 12,500,000 may still be called on its due date.',
          },
        ],
      };
      await instead(page, `**/api/v1${address}`, said);
      await page.goto(`/capital-activity/${address.split('/').at(-1) ?? ''}`);
      const held = page.getByRole('region', { name: 'Checked before it is paid' });
      await expect(held.getByRole('listitem')).toHaveCount(3);
      await expect(held.getByRole('listitem').first()).toContainText('Stands out');
      await look(page, 'what stands out about a notice');

      // The reason goes with the review, and stands on the page afterwards.
      const reason = 'The other vehicle joined at the second closing.';
      const sent: unknown[] = [];
      await page.route(`**/api/v1${address}/commands`, async (route) => {
        sent.push(route.request().postDataJSON());
        const notice = await apiCall(
          page,
          'GET',
          `/api/v1${address}`,
          'ops.one',
          capitalNoticeDetail,
        );
        const by = { id: NOBODY, name: 'Example Reviewer' };
        said.state = 'Reviewed';
        said.review = { by, at: '2025-06-30T14:05:00.000Z', reason };
        await route.fulfill({ json: { ...notice, ...said } });
      });
      await page.getByRole('button', { name: 'Review', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'Review' });
      await expect(dialog).toContainText(share);
      await look(page, 'why it is right');
      await dialog.getByLabel(/Reason/).fill(reason);
      await dialog.getByRole('button', { name: 'Review', exact: true }).click();
      await expect(dialog).toHaveCount(0);
      await expect(page.getByTestId('notice-action-status')).toContainText('is now Reviewed');
      expect(sent).toEqual([{ command: 'review', reason }]);
      await expect(page.getByTestId('notice-review')).toHaveText(
        `Reviewed by Example Reviewer on Jun 30, 2025: ${reason}`,
      );
      await look(page, 'who reviewed it and why');
      await page.unrouteAll({ behavior: 'wait' });
    });

    test('a book with nothing in it leads to the files that fill it @a11y', async ({ page }) => {
      test.setTimeout(120_000);
      const signIn = await openBook(page, { empty: true });
      await instead(page, '**/api/v1/analytics/summary*', {
        activeInvestments: 0,
        realizedInvestments: 0,
      });
      await instead(page, '**/api/v1/investments?*', { items: [], nextCursor: null });
      await signIn('ops.one');
      // A phone opens on My work; Home is one link away.
      if (width === 360) {
        await page.getByRole('button', { name: 'Open navigation' }).click();
        await page.getByRole('dialog').getByRole('link', { name: 'Home', exact: true }).click();
      }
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
