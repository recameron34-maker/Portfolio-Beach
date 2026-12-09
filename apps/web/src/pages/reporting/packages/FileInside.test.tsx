import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { WORKBOOK_MEDIA_TYPE } from '@pb/contracts';
import { writeStyledWorkbook } from '@pb/xlsx';
import type { MockRoutes } from '../../../test/api-mock.js';
import { mockApi, okBytes } from '../../../test/api-mock.js';
import { packageFileFixture, PKG_ID } from '../../../test/fixtures-packages.js';
import { renderWithQuery } from '../../../test/render.js';
import { fetchPackageFile } from '../../../app/queries.js';
import { FileInside } from './FileInside.js';

/*
 * Look inside (decision 0031, D13): the sheets of a kept file as @pb/xlsx reads them back from
 * its bytes. The workbook here is written by the product's own writer, with fictional names and
 * figures as decimal strings, the way a package's file is.
 */

const FILE = packageFileFixture();
const PATH = `/api/v1/report-packages/${PKG_ID.released}/files/${FILE.code}`;

const BYTES = writeStyledWorkbook({
  sheets: [
    {
      name: 'Cover',
      columnWidths: [28, 44],
      rows: [
        [{ t: 'text', v: 'Quarterly report', style: 'title' }],
        [],
        [
          { t: 'text', v: 'Client', style: 'label' },
          { t: 'text', v: 'Harbor Light Pension Plan' },
        ],
      ],
    },
    {
      name: 'Positions',
      columnWidths: [16, 30, 18, 12],
      frozenRows: 1,
      rows: [
        [
          { t: 'text', v: 'Investment', style: 'header' },
          { t: 'text', v: 'Company', style: 'header' },
          { t: 'text', v: 'End NAV', style: 'header' },
          { t: 'text', v: 'Ownership', style: 'header' },
        ],
        [
          { t: 'text', v: 'INV-0001' },
          { t: 'text', v: 'Cobalt Reef Holdings' },
          { t: 'number', v: '12450950.25', style: 'money' },
          { t: 'number', v: '0.125', style: 'percent' },
        ],
        [
          { t: 'text', v: 'INV-0002' },
          { t: 'text', v: 'Juniper Vale Group' },
          { t: 'text', v: '-' },
          { t: 'number', v: '-0.5', style: 'percent' },
        ],
      ],
    },
  ],
});

function open(routes: MockRoutes): void {
  mockApi(routes);
  renderWithQuery(
    <FileInside
      ownerId={PKG_ID.released}
      file={FILE}
      read={() => fetchPackageFile(PKG_ID.released, FILE.code)}
    />,
  );
}

/** Every row of the sheet shown, each as the text of its cells after the row number. */
function grid(sheet: string): string[][] {
  return within(screen.getByRole('table', { name: sheet }))
    .getAllByRole('row')
    .slice(1)
    .map((row) => [...row.querySelectorAll('td')].map((cell) => cell.textContent ?? ''));
}

describe('Look inside', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("shows a tab per sheet and each sheet's cells as read back from the bytes", async () => {
    open({ [PATH]: okBytes(BYTES, WORKBOOK_MEDIA_TYPE) });
    const inside = await screen.findByTestId('file-inside');
    // Said once, whatever the number of sheets.
    expect(inside.textContent?.match(/Read back from the file/g)).toHaveLength(1);
    const tabs = within(inside).getByRole('tablist', { name: `Sheets of ${FILE.fileName}` });
    expect(
      within(tabs)
        .getAllByRole('tab')
        .map((tab) => tab.textContent),
    ).toEqual(['Cover', 'Positions']);
    const [cover, positions] = within(tabs).getAllByRole('tab');
    expect(cover).toHaveAttribute('aria-selected', 'true');
    expect(positions).toHaveAttribute('aria-selected', 'false');
    // The first sheet, to the width of its widest row; a row the file leaves empty stays empty.
    expect(grid('Cover')).toEqual([
      ['Quarterly report', ''],
      ['', ''],
      ['Client', 'Harbor Light Pension Plan'],
    ]);
    expect(screen.getByRole('tabpanel', { name: 'Cover' })).toBeInTheDocument();

    await userEvent.click(positions!);
    expect(positions).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('table', { name: 'Cover' })).not.toBeInTheDocument();
    // Each figure is the decimal string the file stores, and the placeholder is text.
    expect(grid('Positions')).toEqual([
      ['Investment', 'Company', 'End NAV', 'Ownership'],
      ['INV-0001', 'Cobalt Reef Holdings', '12450950.25', '0.125'],
      ['INV-0002', 'Juniper Vale Group', '-', '-0.5'],
    ]);
    const table = screen.getByRole('table', { name: 'Positions' });
    // The columns carry the letters and the rows the numbers a spreadsheet gives them.
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual(['Row', 'A', 'B', 'C', 'D']);
    expect(
      within(table)
        .getAllByRole('rowheader')
        .map((th) => th.textContent),
    ).toEqual(['1', '2', '3']);
    // A figure sits right, as figures do in every table; text and the placeholder do not.
    expect(within(table).getByText('12450950.25')).toHaveClass('num');
    expect(within(table).getByText('-0.5')).toHaveClass('num');
    expect(within(table).getByText('Cobalt Reef Holdings')).not.toHaveClass('num');
    expect(within(table).getByText('-')).not.toHaveClass('num');

    // The arrow keys move between the sheets, as on any row of tabs.
    await userEvent.keyboard('{ArrowLeft}');
    expect(cover).toHaveAttribute('aria-selected', 'true');
    expect(cover).toHaveFocus();
    await userEvent.keyboard('{End}');
    expect(positions).toHaveAttribute('aria-selected', 'true');
    expect(positions).toHaveFocus();
  });

  it('says in a sentence that a file will not read, and shows no sheet', async () => {
    open({ [PATH]: okBytes(new Uint8Array([80, 75, 1, 2, 3]), WORKBOOK_MEDIA_TYPE) });
    const problem = await screen.findByTestId('file-inside-problem');
    expect(problem).toHaveTextContent(
      'This file could not be read back, so its sheets cannot be shown.',
    );
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('says so when the file is not there for the reader', async () => {
    // The mock answers 404 for a path it is not given.
    open({});
    const problem = await screen.findByTestId('file-inside-problem');
    expect(problem).toHaveTextContent('The file could not be fetched. Not found');
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
  });
});
