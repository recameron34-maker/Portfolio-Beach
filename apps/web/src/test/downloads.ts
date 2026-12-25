import { vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { exportCommand } from '@pb/contracts';
import type { ExportRecord } from '@pb/contracts';
import type { MockResponse } from './api-mock.js';
import { differences, readTableFile, shownIn, tableBy } from './same-table.js';
import type { ShownTable, TableFileRead } from './same-table.js';

/** What the API answers when a list is taken away (decision 0041, D31). */
export const EXPORT_MADE: ExportRecord = {
  at: '2025-08-15T14:05:09.250Z',
  by: 'Avery Example',
  currency: 'USD',
  classification: 'Highly Confidential: internal data, for the investment team only.',
};
/** Holds what is asked to the contract, as the API does: a list of a record says which. */
export function exportRoute(_url: URL, _method: string, body: unknown): MockResponse {
  const asked = exportCommand.safeParse(body);
  if (asked.success) return { status: 201, body: EXPORT_MADE };
  return {
    status: 400,
    body: {
      type: 'https://portfolio-beach.example/problems/validation',
      title: 'Bad request',
      status: 400,
      detail: asked.error.issues.map(({ message }) => message).join('; '),
      request_id: 'test',
    },
  };
}

export interface CaughtFile {
  name: string;
  file: TableFileRead;
}

/**
 * Presses the button of a table and reads back the file the page hands to the browser. `then` is
 * what is done while the file is made: a reason is given, or the page goes on to other rows.
 */
export async function downloadOf(
  title: string,
  then: () => Promise<void> = () => Promise.resolve(),
): Promise<CaughtFile> {
  const blobs: Blob[] = [];
  const names: string[] = [];
  Object.defineProperty(URL, 'createObjectURL', {
    value: (blob: Blob) => {
      blobs.push(blob);
      return 'blob:file';
    },
    configurable: true,
  });
  Object.defineProperty(URL, 'revokeObjectURL', { value: () => undefined, configurable: true });
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    names.push(this.download);
  });
  await userEvent.click(screen.getByRole('button', { name: `Download: ${title}` }));
  await then();
  await waitFor(() => {
    if (names.length > 0) return;
    const why = screen.queryByText(/^Nothing was downloaded/)?.textContent ?? 'no file came of it';
    throw new Error(`Download: ${title}: ${why}`);
  });
  click.mockRestore();
  const [blob] = blobs;
  if (blob === undefined) throw new Error('the page handed over no bytes');
  return {
    name: names[0] ?? '',
    file: await readTableFile(new Uint8Array(await blob.arrayBuffer())),
  };
}

export interface TakenTable {
  title: string;
  file: TableFileRead;
  /** Where the file is not the table on the page. */
  wrong: string[];
}
/** Every table of the page taken away, in the order they stand in. */
export async function tablesTaken(): Promise<TakenTable[]> {
  const LABEL = 'Download: ';
  const taken: TakenTable[] = [];
  for (const button of screen.getAllByRole('button', { name: new RegExp(`^${LABEL}`) })) {
    const title = (button.getAttribute('aria-label') ?? '').slice(LABEL.length);
    const table = tableBy(button);
    if (table === null) throw new Error(`${title}: a button with no table`);
    const { file } = await downloadOf(title);
    const wrong = differences(shownIn(table), file).map((what) => `${title}: ${what}`);
    taken.push({ title, file, wrong });
  }
  return taken;
}

/** Their titles in order, and where a file is not its table. */
export async function everyFile(): Promise<{ titles: string[]; wrong: string[] }> {
  const taken = await tablesTaken();
  return {
    titles: taken.map(({ title }) => title),
    wrong: taken.flatMap(({ wrong }) => wrong),
  };
}

/** The buttons of a card but the ones that take a table away: what changes something, or opens it. */
export const otherButtons = (card: HTMLElement): HTMLElement[] =>
  within(card)
    .queryAllByRole('button')
    .filter((button) => button.closest('.pb-download') === null);

/** A table of the page as text (`shownIn`). */
export const shownTable = (name: string | RegExp): ShownTable =>
  shownIn(screen.getByRole('table', { name }));
