import { vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ExportRecord } from '@pb/contracts';
import type { MockResponse } from './api-mock.js';
import { readTableFile, shownIn } from './same-table.js';
import type { ShownTable, TableFileRead } from './same-table.js';

/** What the API answers when a list is taken away (decision 0041, D31). */
export const EXPORT_MADE: ExportRecord = {
  at: '2025-08-15T14:05:09.250Z',
  by: 'Avery Example',
  currency: 'USD',
  classification: 'Highly Confidential: internal data, for the investment team only.',
};
export const exportRoute = (): MockResponse => ({ status: 201, body: EXPORT_MADE });

export interface CaughtFile {
  name: string;
  file: TableFileRead;
}

/** Presses the button of a table and reads back the file the page hands to the browser. */
export async function downloadOf(title: string): Promise<CaughtFile> {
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
  await waitFor(() => {
    if (names.length === 0) throw new Error(`no file came of "Download: ${title}"`);
  });
  click.mockRestore();
  const [blob] = blobs;
  if (blob === undefined) throw new Error('the page handed over no bytes');
  return {
    name: names[0] ?? '',
    file: await readTableFile(new Uint8Array(await blob.arrayBuffer())),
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
