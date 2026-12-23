import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { EVERYTHING, LISTS } from '@pb/contracts';
import { differences, readTableFile, shownIn } from '../src/test/same-table.js';
import type { ShownTable, TableFileRead } from '../src/test/same-table.js';

export { differences } from '../src/test/same-table.js';

const LABEL = 'Download: ';
const NO_FILE: TableFileRead = {
  about: new Map(),
  aboutLines: [],
  sheet: '',
  headings: [],
  rows: [],
};
const PATIENCE_MS = 30_000;

/** Presses a button and reads the workbook the browser was handed, or says why it got none. */
async function press(
  page: Page,
  button: Locator,
): Promise<{ name: string; file: TableFileRead } | string> {
  const file = page.waitForEvent('download', { timeout: PATIENCE_MS }).catch(() => null);
  // Where the portal refuses, the words beside the button say so and no file will come.
  const refusal = button.locator('xpath=..').getByText(/^Nothing was downloaded/);
  const refused = refusal.waitFor({ timeout: PATIENCE_MS }).then(
    () => null,
    () => file,
  );
  await button.click();
  const download = await Promise.race([file, refused]);
  if (download === null)
    return (await refusal.count()) > 0 ? refusal.innerText() : 'no file came of it';
  const bytes = readFileSync(await download.path());
  return { name: download.suggestedFilename(), file: await readTableFile(new Uint8Array(bytes)) };
}

/** The workbook of one table (decision 0041, D31). */
export async function downloadOf(
  page: Page,
  title: string,
): Promise<{ name: string; file: TableFileRead }> {
  const button = page.getByRole('button', { name: `${LABEL}${title}`, exact: true });
  const made = await press(page, button);
  if (typeof made === 'string') throw new Error(`${title}: ${made}`);
  return made;
}

/** A table of the page as text. */
export const shownTable = (page: Page, name: string): Promise<ShownTable> =>
  page.getByRole('table', { name, exact: true }).evaluate(shownIn);

/** The lists a page shows as cards, one for each row of the file, and the columns a card says. */
const CARDS: Readonly<Record<string, { card: string; says: readonly string[] }>> = {
  // A deal in flight is a card of the board, a closed one a row of the table after it.
  Pipeline: {
    card: '[data-testid^="opportunity-card-"], [data-testid^="opportunity-row-"]',
    says: ['Deal', 'Company', 'Sponsor', 'Deal type', 'Target', 'Deal lead', 'Days in stage'],
  },
  Clients: {
    card: '[data-testid^="client-"]',
    says: [
      'Client',
      'Reporting',
      'Commitment',
      'Invested share',
      'Distributions share',
      'NAV share',
      'Gross MOIC',
    ],
  },
};
async function cardsOf(page: Page, title: string): Promise<ShownTable | null> {
  const list = CARDS[title];
  if (list === undefined) return null;
  const cards = await page.getByRole('main').locator(list.card).allInnerTexts();
  const rows = cards.map((card) => list.says.map(() => card));
  return { headings: list.says, rows, isCards: true };
}

/** The table a button takes away: the one it stands under, or the first one after it. */
async function tableOf(button: Locator): Promise<ShownTable | null> {
  const table = await button.evaluateHandle((node) => {
    const foot = node.closest('.pb-table-foot');
    if (foot !== null) return foot.previousElementSibling?.querySelector('table') ?? null;
    const after = [...document.querySelectorAll('.pb-table-wrap table')].filter(
      (other) => (node.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
    );
    return after[0] ?? null;
  });
  const element = table.asElement();
  return element === null ? null : element.evaluate(shownIn);
}

/** The rows of a list that stands on the page a part at a time, from the first part to the last. */
async function throughPages(page: Page, first: ShownTable, button: Locator): Promise<ShownTable> {
  const turn = (name: string): Locator =>
    page.getByRole('main').getByRole('button', { name, exact: true });
  const next = turn('Next');
  const rows = [...first.rows];
  let last = first.rows;
  while ((await next.count()) === 1 && (await next.isEnabled())) {
    await next.click();
    const part = (await tableOf(button))?.rows ?? [];
    if (isDeepStrictEqual(part, last)) {
      // It was another table that turned its page: this one stands there whole.
      await turn('Previous').click();
      break;
    }
    rows.push(...part);
    last = part;
  }
  return { ...first, rows };
}

export interface Taken {
  title: string;
  file: TableFileRead;
  /** Where the file is not the table on the page. */
  wrong: string[];
}

/** The file of everything and the audit trail as evidence (lists.spec.ts): neither is a table of a page. */
export const hasItsOwnTest = (title: string): boolean =>
  title.startsWith(EVERYTHING.title) || title === LISTS.audit.title;

/**
 * Takes every table of the page away and holds each file to its table. The positions stand in a
 * grid that draws the rows in sight alone: the test of their page holds them to it.
 */
export async function takeTables(page: Page): Promise<Taken[]> {
  const main = page.getByRole('main');
  // What is folded away or not asked for yet is in the file as well: it is opened to be held to it.
  const more = main.getByRole('button', { name: /^(Show|Load) (\d+ )?more\b/ });
  const loading = main.getByRole('button', { name: /^Loading more/ });
  while ((await more.count()) > 0) {
    await more.first().click();
    await expect(loading).toHaveCount(0);
  }
  const buttons = main.getByRole('button', { name: new RegExp(`^${LABEL}`) });
  const taken: Taken[] = [];
  for (let at = 0; at < (await buttons.count()); at += 1) {
    const button = buttons.nth(at);
    const title = ((await button.getAttribute('aria-label')) ?? '').slice(LABEL.length);
    if (hasItsOwnTest(title)) continue;
    const table = (await cardsOf(page, title)) ?? (await tableOf(button));
    const made = await press(page, button);
    const shown = table === null ? null : await throughPages(page, table, button);
    if (typeof made === 'string') {
      taken.push({ title, file: NO_FILE, wrong: [`${title}: ${made}`] });
      continue;
    }
    const { file } = made;
    const wrong = shown === null ? [] : differences(shown, file);
    if (file.about.get('Rows') !== String(file.rows.length))
      wrong.push(`the first sheet says ${file.about.get('Rows')} rows, not ${file.rows.length}`);
    taken.push({ title, file, wrong: wrong.map((what) => `${title}: ${what}`) });
  }
  return taken;
}

/** The tables of the page by the titles of their files, each file the same as its table. */
export async function expectFilesOf(page: Page, titles: readonly string[]): Promise<void> {
  const taken = await takeTables(page);
  expect(taken.flatMap(({ wrong }) => wrong)).toEqual([]);
  expect(taken.map(({ title }) => title)).toEqual(titles);
}
