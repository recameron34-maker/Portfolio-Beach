import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { readTableFile, shownIn } from '../src/test/same-table.js';
import type { ShownTable, TableFileRead } from '../src/test/same-table.js';

export { differences } from '../src/test/same-table.js';

/** Presses the button of a table and reads the workbook the browser was handed (decision 0041, D31). */
export async function downloadOf(
  page: Page,
  title: string,
): Promise<{ name: string; file: TableFileRead }> {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: `Download: ${title}`, exact: true }).click(),
  ]);
  const bytes = readFileSync(await download.path());
  return { name: download.suggestedFilename(), file: await readTableFile(new Uint8Array(bytes)) };
}

/** A table of the page as text. */
export const shownTable = (page: Page, name: string): Promise<ShownTable> =>
  page.getByRole('table', { name, exact: true }).evaluate(shownIn);
