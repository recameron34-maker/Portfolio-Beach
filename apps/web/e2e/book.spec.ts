import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { documentPage } from '@pb/contracts';
import type { BookFile, OtherPaper } from '@pb/contracts';
import { STAND_IN_FILES as FILES, standInBook } from '../src/pages/book/test-api.js';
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

/** What a report changed in one before it, of a company under that name. */
const CHANGED = (
  [
    ['revenueLtm', '148300000.00', '151900000.00'],
    ['netDebt', null, '-60250000.00'],
  ] as const
).map(([field, earlier, later]) => ({
  kind: 'quarter' as const,
  about: `${LONG_NAME}, Jun 30, 2026`,
  field,
  earlier,
  later,
  currencies: { earlier: 'USD', later: 'USD' },
}));

/** Two more papers about the same as one: the figures decide on the first, a person on the second. */
const OTHER_PAPERS: readonly OtherPaper[] = [
  {
    id: NOBODY,
    title: `${LONG_NAME} second quarter report, corrected`,
    addedAt: '2026-08-20T09:00:00.000Z',
    isLater: true,
    stands: 'replaced',
    saidBy: null,
    saidAt: null,
    figures: { given: 6, again: 6, changed: 2 },
    changes: CHANGED,
  },
  {
    id: '00000000-0000-4000-8000-00000000beef',
    title: 'Letter to investors, second quarter',
    addedAt: '2026-08-12T09:00:00.000Z',
    isLater: false,
    stands: 'open',
    saidBy: null,
    saidAt: null,
    figures: { given: 2, again: 1, changed: 1 },
    changes: CHANGED.slice(0, 1),
  },
];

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

/** Whether this can be seen from top to bottom: no bar or heading that stays in view lies over it. */
const isUncovered = (place: Locator): Promise<boolean> =>
  place.evaluate((it) => {
    const { left, top, bottom } = it.getBoundingClientRect();
    return [top + 2, bottom - 2].every((y) => {
      const at = document.elementFromPoint(left + 4, y);
      return at !== null && (at.contains(it) || it.contains(at));
    });
  });

/** Whether what has the focus can be seen. */
const isInSight = async (page: Page): Promise<boolean> => {
  const focused = page.locator(':focus');
  return (await focused.count()) === 1 && (await isUncovered(focused));
};

/** A dialog that closes gives the page behind it back to a screen reader only a moment later. */
const dialogClosed = async (page: Page): Promise<void> => {
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('main').waitFor();
};

for (const width of [1280, 360]) {
  test.describe(`the book at ${width} pixels wide`, () => {
    const height = width === 1280 ? 900 : 740;
    test.use({ viewport: { width, height } });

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

    test('a file is taken back: one person asks, another one approves @a11y', async ({ page }) => {
      test.setTimeout(180_000);
      const signIn = await openBook(page);
      await signIn('ops.one');
      await page.goto('/data/add');
      await choose(page, [FILES.holdings]);
      await page.getByRole('button', { name: `Check and add, ${FILES.holdings}` }).click();
      await page.getByRole('button', { name: 'Add 41 rows' }).click();
      await expect(page.getByText('41 rows added to the book')).toBeVisible();
      await page.getByRole('button', { name: 'Take this file back' }).click();
      const back = page.getByTestId('take-back');
      await back.getByRole('list', { name: 'Leaves the book' }).waitFor();
      // The section is taller than a phone's window: its heading is what has to be in sight.
      await expect(page.locator('#take-back')).toBeFocused();
      const heading = back.getByRole('heading', { name: 'Take this file back' });
      expect(await isUncovered(heading)).toBe(true);
      await look(page, 'what taking a file back would do');
      await back.getByRole('button', { name: 'Ask to take it back' }).click();
      const why = page.getByRole('dialog');
      await why.getByRole('textbox').fill('The wrong file was loaded');
      await look(page, 'the reason it is taken back for');
      await why.getByRole('button', { name: 'Ask to take it back' }).click();
      await expect(page.getByTestId('take-back-own')).toContainText('Somebody else decides');
      await dialogClosed(page);
      await look(page, 'a file that waits to be taken back');

      // Whoever decides finds it on the page they start from.
      await signIn('head.one');
      await page.goto('/data/add');
      const waits = page.getByTestId('take-backs-waiting');
      await waits.waitFor();
      await look(page, 'the files, with a request that waits');
      await waits.getByRole('link', { name: FILES.holdings }).click();
      await back.getByRole('button', { name: 'Approve: take the file back' }).click();
      await expect(page.getByTestId('taken-back')).toContainText('The wrong file was loaded');
      await expect(page.getByTestId('book-file-status')).toBeFocused();
      expect(await isInSight(page)).toBe(true);
      await look(page, 'a file that was taken back');
    });

    test('two records that are one are joined: one person asks, another one approves @a11y', async ({
      page,
    }) => {
      test.setTimeout(180_000);
      const [stays, closes] = ['Example Growth Partners', 'Example Growth Partners LLC'];
      const signIn = await openBook(page);
      await signIn('ops.one');
      // The same sponsor once more, as a form keeps it when a person says that it is a new one.
      const added = await page.evaluate(
        async (sponsor) =>
          (
            await fetch('/api/v1/book/entries', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({
                kind: 'sponsor',
                values: { sponsor, description: 'As the second one says' },
                names: [{ party: 'sponsor', name: sponsor, recordId: null }],
              }),
            })
          ).status,
        closes,
      );
      expect(added).toBe(201);
      await page.goto('/data/records');
      const line = page.getByTestId('doubles-line');
      await expect(line).toContainText('Two records may be one and the same.');
      await look(page, 'the kinds of record, of which two may be one');
      await line.getByRole('link', { name: 'Look at them' }).click();
      await page.getByTestId('doubles-likely').waitFor();
      await look(page, 'the records that may be one');
      await page.getByRole('link', { name: `Look at both: ${stays} and ${closes}` }).click();
      await page.getByRole('heading', { level: 1, name: 'Are these one sponsor?' }).waitFor();
      await look(page, 'two records side by side');
      await page.getByRole('button', { name: 'Ask to join them' }).click();
      const why = page.getByRole('dialog');
      await why.getByRole('textbox').fill('One manager under two names');
      await look(page, 'the reason they are joined for');
      await why.getByRole('button', { name: 'Ask to join them' }).click();
      await expect(page.getByTestId('pair-own')).toContainText('Somebody else decides');
      await dialogClosed(page);
      await expect(page.getByTestId('pair-status')).toBeFocused();
      expect(await isInSight(page)).toBe(true);
      await look(page, 'two records that wait to be joined');

      await signIn('head.one');
      await page.goto('/data/doubles');
      const waits = page.getByTestId('doubles-waiting');
      await expect(waits).toContainText('One manager under two names');
      await look(page, 'the list, with a request that waits');
      await waits.getByRole('link', { name: 'Look at both' }).click();
      await page.getByRole('button', { name: 'Approve: join them' }).click();
      await page
        .getByRole('heading', { level: 1, name: 'Two sponsors that were joined' })
        .waitFor();
      await expect(page.getByTestId('pair-status')).toBeFocused();
      expect(await isInSight(page)).toBe(true);
      await look(page, 'two records that were joined');

      // Whoever looks for the other name finds the one that stayed, and reads why.
      await page.goto('/data/records/sponsor');
      await page.getByLabel('Search by name').fill('llc');
      await expect(page.getByText('1 sponsor matches "llc"')).toBeVisible();
      const row = page.getByRole('row').filter({ has: page.getByRole('button', { name: stays }) });
      await expect(row).toContainText(`Also called ${closes}`);
      await look(page, 'a sponsor found by the name of the one it was joined with');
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
      await papers.getByRole('button', { name: `See how it was read, ${FILES.letter}` }).click();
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
      // top of the page, where it cannot be scrolled back. The window is tall enough to show both.
      const tall = 900;
      await page.setViewportSize({ width, height: tall });
      await page.getByRole('button', { name: 'Take them as printed' }).press('Enter');
      const about = page.getByRole('button', { name: /^Trial Harbor Services in/ });
      const place = async (): Promise<number> => (await about.boundingBox())?.y ?? Number.NaN;
      await about.focus();
      await page.evaluate(() => window.scrollTo(0, 0));
      const before = await place();
      expect(before, 'what is pressed is in sight').toBeLessThan(tall);
      await page.keyboard.press('Enter');
      await expect(page.getByRole('button', { name: 'Add to the book' })).toBeEnabled();
      expect(await place()).toBeCloseTo(before, 0);
      await page.setViewportSize({ width, height });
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
        replacedById: OTHER_PAPERS[0]?.id,
        otherPapers: OTHER_PAPERS,
      });
      await page.goto(`${address}?page=2`);
      await page.getByRole('link', { name: 'Open the file as it was taken in' }).waitFor();
      const rows = page.getByTestId('rows');
      await expect(rows.getByRole('button', { name: /held by Example Growth/ })).toHaveCount(4);
      await expect(page.getByTestId('document-pages')).toContainText('Page 2 of', {
        timeout: 20_000,
      });
      const others = page.getByTestId('other-papers');
      await expect(others.getByRole('table')).toHaveCount(2);
      await expect(others.getByRole('button', { name: 'Both count' })).toHaveCount(1);
      await expect(page.getByRole('link', { name: 'Replaced by a later one' })).toBeVisible();
      await look(page, 'a document that was replaced, with what was read from it');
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
