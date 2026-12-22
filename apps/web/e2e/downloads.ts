import { readFileSync } from 'node:fs';
import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { EVERYTHING } from '@pb/contracts';
import { differences, readTableFile, shownIn } from '../src/test/same-table.js';
import type { ShownTable, TableFileRead } from '../src/test/same-table.js';

export { differences } from '../src/test/same-table.js';

const LABEL = 'Download: ';

/** Presses a button and reads the workbook the browser was handed (decision 0041, D31). */
async function press(page: Page, button: Locator): Promise<{ name: string; file: TableFileRead }> {
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
  const bytes = readFileSync(await download.path());
  return { name: download.suggestedFilename(), file: await readTableFile(new Uint8Array(bytes)) };
}

export const downloadOf = (
  page: Page,
  title: string,
): Promise<{ name: string; file: TableFileRead }> =>
  press(page, page.getByRole('button', { name: `${LABEL}${title}`, exact: true }));

/** A table of the page as text. */
export const shownTable = (page: Page, name: string): Promise<ShownTable> =>
  page.getByRole('table', { name, exact: true }).evaluate(shownIn);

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

export interface Taken {
  title: string;
  file: TableFileRead;
  /** Where the file is not the table on the page. */
  wrong: string[];
}

/**
 * Takes every table of the page away and holds each file to its table. The file of everything has
 * a test of its own (lists.spec.ts), and the positions stand in a grid, whose page has one too.
 */
export async function takeTables(page: Page): Promise<Taken[]> {
  const main = page.getByRole('main');
  // What is folded away is in the file as well, so it is opened to be held against it.
  const more = main.getByRole('button', { name: /^Show \d+ more$/ });
  while ((await more.count()) > 0) await more.first().click();
  const buttons = main.getByRole('button', { name: new RegExp(`^${LABEL}`) });
  const taken: Taken[] = [];
  for (let at = 0; at < (await buttons.count()); at += 1) {
    const button = buttons.nth(at);
    const title = ((await button.getAttribute('aria-label')) ?? '').slice(LABEL.length);
    if (title.startsWith(EVERYTHING.title)) continue;
    const shown = await tableOf(button);
    const { file } = await press(page, button);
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
