import { useState } from 'react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { REASON_NEEDED, WORKBOOK_MEDIA_TYPE } from '@pb/contracts';
import type { ExportCommand } from '@pb/contracts';
import { everyRow } from '../lib/pages.js';
import { filterWords, tableFile } from '../lib/table-file.js';
import type { FileColumn, TableFile } from '../lib/table-file.js';
import { mockApi } from '../test/api-mock.js';
import type { MockResponse } from '../test/api-mock.js';
import { EXPORT_MADE, downloadOf, exportRoute, shownTable } from '../test/downloads.js';
import { sentPosts } from '../test/fixtures-valuations.js';
import { renderWithQuery } from '../test/render.js';
import { differences } from '../test/same-table.js';
import { DownloadTable, TablesOf } from './DownloadTable.js';
import { TableWrap } from './TableWrap.js';

const EXPORTS = '/api/v1/exports';
/** What the button says beside itself: read out when it changes, and no status of the page. */
const said = (): Element => document.querySelector('.pb-download [aria-live="polite"]')!;
interface Row {
  name: string;
  nav: string | null;
  irr: string | null;
  moic: string | null;
  vintage: number | null;
  held: string | null;
}
const ROWS: readonly Row[] = [
  {
    name: '=1+1',
    nav: '12450950.25',
    irr: '0.182736455463728191',
    moic: '1.5238',
    vintage: 2021,
    held: '2025-06-30',
  },
  { name: '@x, Trial Cedar', nav: null, irr: 'NM', moic: null, vintage: null, held: null },
  { name: '-5 Holdings', nav: '-0.10', irr: '-0.05', moic: '0', vintage: 1999, held: '2024-02-29' },
];
const COLUMNS: readonly FileColumn<Row>[] = [
  ['Company', 'text', (r) => r.name],
  ['NAV', 'money', (r) => r.nav],
  ['Gross IRR', 'percent', (r) => r.irr],
  ['Gross MOIC', 'multiple', (r) => r.moic],
  ['Vintage', 'year', (r) => r.vintage],
  ['Held since', 'day', (r) => r.held],
];

const show = (file: TableFile): void => {
  renderWithQuery(
    <TablesOf id="00000000-0000-4000-8000-000000000001" name="INV-0001 Trial Cedar Holdings">
      <TableWrap label="Positions" file={file}>
        <table aria-label="Positions">
          <thead>
            <tr>
              {COLUMNS.map(([heading]) => (
                <th key={heading}>{heading}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>=1+1</td>
              <td>$12.5M</td>
              <td>18.3%</td>
              <td>1.52x</td>
              <td>2021</td>
              <td>Q2 2025</td>
            </tr>
            <tr>
              <td>@x, Trial Cedar</td>
              <td>-</td>
              <td>NM</td>
              <td>-</td>
              <td />
              <td>not recorded</td>
            </tr>
            <tr>
              <td>-5 Holdings</td>
              <td>-$0.10</td>
              <td>-5.0%</td>
              <td>0.00x</td>
              <td>1999</td>
              <td>Feb 29, 2024</td>
            </tr>
          </tbody>
        </table>
      </TableWrap>
    </TablesOf>,
  );
};

const sent = (): ExportCommand[] =>
  sentPosts().flatMap(([url, body]) => (url === EXPORTS ? [body as ExportCommand] : []));
/** How the portal asks what a large file is for. */
const asksWhy = (detail: string): MockResponse => ({
  status: 422,
  body: {
    type: `https://portfolio-beach.example/problems/${REASON_NEEDED}`,
    title: 'Unprocessable',
    status: 422,
    detail,
    request_id: 'test',
  },
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('a table that is taken away', () => {
  it('is a workbook of the same rows, figures as figures and names as text, behind a sheet that says what it is', async () => {
    mockApi({ [EXPORTS]: exportRoute });
    show(
      tableFile('positions', COLUMNS, ROWS, {
        filters: { q: 'trial', vehicle: '00000000-0000-4000-8000-000000000002' },
        narrowed: [
          ['Search', 'trial'],
          ['Vehicle', 'Sample Beach Co-Invest I'],
        ],
        asOf: '2025-06-30',
      }),
    );
    const { name, file } = await downloadOf('Positions');
    expect(name).toBe('positions-2025-08-15.xlsx');
    expect(file.sheet).toBe('Positions');
    expect(differences(shownTable('Positions'), file)).toEqual([]);
    expect(file.rows).toEqual([
      [
        { text: '=1+1', format: 'text' },
        { text: '12450950.25', format: '#,##0.00' },
        // A spreadsheet keeps fifteen digits; the sixteenth of a rate is nobody's figure.
        { text: '0.182736455463728', format: '0.00%' },
        { text: '1.5238', format: '0.00"x"' },
        { text: '2021', format: '0' },
        { text: '2025-06-30', format: 'mmm d, yyyy' },
      ],
      [
        { text: '@x, Trial Cedar', format: 'text' },
        { text: '', format: 'none' },
        { text: 'NM', format: 'text' },
        { text: '', format: 'none' },
        { text: '', format: 'none' },
        { text: '', format: 'none' },
      ],
      [
        { text: '-5 Holdings', format: 'text' },
        { text: '-0.10', format: '#,##0.00' },
        { text: '-0.05', format: '0.00%' },
        { text: '0', format: '0.00"x"' },
        { text: '1999', format: '0' },
        { text: '2024-02-29', format: 'mmm d, yyyy' },
      ],
    ]);
    expect(file.aboutLines).toEqual([
      ['Positions'],
      [EXPORT_MADE.classification],
      [],
      ['What it is', 'The rows of this list, as the person who made the file may see them.'],
      ['Filter: Search', 'trial'],
      ['Filter: Vehicle', 'Sample Beach Co-Invest I'],
      ['As of', '2025-06-30'],
      ['Currency', 'USD unless a column says otherwise, amounts in full'],
      ['Rows', '3'],
      ['Made by', 'Avery Example'],
      ['Made at (UTC)', EXPORT_MADE.at],
      ['An empty cell', 'Not on record, or not calculable. It never means zero.'],
    ]);
    expect(sent()).toEqual([
      {
        list: 'positions',
        filters: { q: 'trial', vehicle: '00000000-0000-4000-8000-000000000002' },
        rows: 3,
      },
    ]);
    await waitFor(() =>
      expect(said()).toHaveTextContent('Download started: positions-2025-08-15.xlsx, 3 rows.'),
    );
  });

  it('says which record it is of when it is a table of one', async () => {
    mockApi({ [EXPORTS]: exportRoute });
    show(tableFile('deal.valuations', COLUMNS, ROWS));
    const { name, file } = await downloadOf('Valuation versions');
    expect(name).toBe('valuation-versions-inv-0001-trial-cedar-holdings-2025-08-15.xlsx');
    expect(file.about.get('Record')).toBe('INV-0001 Trial Cedar Holdings');
    expect(file.about.get('Filters')).toBe('None: every row of the list');
    expect(sent()[0]).toMatchObject({ record: '00000000-0000-4000-8000-000000000001' });
  });

  it('asks what a large file is for, and makes none without an answer', async () => {
    const asks = 'This file has 2,001 rows. Above 2,000, say what it is for.';
    mockApi({
      [EXPORTS]: (...asked) =>
        sent().at(-1)?.reason === undefined ? asksWhy(asks) : exportRoute(...asked),
    });
    const read = vi.fn(() => Promise.resolve(ROWS));
    show(tableFile('positions', COLUMNS, read));
    const button = screen.getByRole('button', { name: 'Download: Positions' });
    await userEvent.click(button);
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(asks);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(said()).toBeEmptyDOMElement();

    await userEvent.click(button);
    await userEvent.type(await screen.findByRole('textbox', { name: /Reason/ }), 'Year end review');
    await userEvent.click(screen.getByRole('button', { name: 'Download' }));
    await waitFor(() => expect(said()).toHaveTextContent('3 rows'));
    expect(sent().map(({ reason }) => reason)).toEqual([undefined, undefined, 'Year end review']);
    // Asked for a reason, the page does not read the list a second time.
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('asks again, in the words of the portal, for a reason it cannot keep', async () => {
    const NAMED = 'This reason names Trial Cedar Holdings, which is behind a wall.';
    mockApi({
      [EXPORTS]: (...asked) => {
        const reason = sent().at(-1)?.reason;
        if (reason === undefined) return asksWhy('This file has 2,001 rows.');
        return String(reason).includes('Cedar') ? asksWhy(NAMED) : exportRoute(...asked);
      },
    });
    const read = vi.fn(() => Promise.resolve(ROWS));
    show(tableFile('positions', COLUMNS, read));
    await userEvent.click(screen.getByRole('button', { name: 'Download: Positions' }));
    const answer = async (words: string): Promise<void> => {
      await userEvent.type(await screen.findByRole('textbox', { name: /Reason/ }), words);
      await userEvent.click(screen.getByRole('button', { name: 'Download' }));
    };
    await answer('For the sale of Cedar');
    await waitFor(() => expect(screen.getByRole('dialog')).toHaveTextContent(NAMED));
    await answer('For the sale');
    await waitFor(() => expect(said()).toHaveTextContent('3 rows'));
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('is of the rows and the filters it was asked for, though the page has gone on to others', async () => {
    mockApi({
      [EXPORTS]: (...asked) =>
        sent().at(-1)?.reason === undefined
          ? asksWhy('This file has 2,001 rows.')
          : exportRoute(...asked),
    });
    let arrive = (_rows: readonly Row[]): void => undefined;
    const all = tableFile(
      'positions',
      COLUMNS,
      () => new Promise<readonly Row[]>((resolve) => (arrive = resolve)),
    );
    const trial = tableFile('positions', COLUMNS, ROWS.slice(1, 2), {
      filters: { q: 'trial' },
      narrowed: [['Search', 'trial']],
    });
    function Page(): ReactNode {
      const [file, setFile] = useState(all);
      return (
        <>
          <button onClick={() => setFile(trial)}>Search</button>
          <DownloadTable file={file} />
        </>
      );
    }
    renderWithQuery(<Page />);
    const { name, file } = await downloadOf('Positions', async () => {
      await userEvent.click(screen.getByRole('button', { name: 'Search' }));
      arrive(ROWS);
      await userEvent.type(await screen.findByRole('textbox', { name: /Reason/ }), 'Year end');
      await userEvent.click(screen.getByRole('button', { name: 'Download' }));
    });
    expect(name).toBe('positions-2025-08-15.xlsx');
    expect(file.rows).toHaveLength(3);
    expect(file.about.get('Filters')).toBe('None: every row of the list');
    expect(sent()).toEqual([
      { list: 'positions', filters: {}, rows: 3 },
      { list: 'positions', filters: {}, rows: 3, reason: 'Year end' },
    ]);
  });

  it('says that nothing was downloaded when the list cannot be read, or may not be taken away', async () => {
    mockApi({});
    show(tableFile('positions', COLUMNS, () => Promise.reject(new TypeError('Failed to fetch'))));
    await userEvent.click(screen.getByRole('button', { name: 'Download: Positions' }));
    await waitFor(() => expect(said()).toHaveTextContent(/^Nothing was downloaded: /));
    expect(sent()).toEqual([]);
    expect(WORKBOOK_MEDIA_TYPE).toContain('spreadsheetml');
  });
});

describe('what a file is made of', () => {
  it('reads on from the pages that are shown to the end of the list, in order', async () => {
    const pages: Record<string, { items: number[]; nextCursor: string | null }> = {
      b: { items: [3], nextCursor: 'c' },
      c: { items: [4], nextCursor: null },
    };
    const asked: string[] = [];
    const ask = (cursor: string) => {
      asked.push(cursor);
      return Promise.resolve(pages[cursor] ?? { items: [], nextCursor: null });
    };
    expect(await everyRow([{ items: [1, 2], nextCursor: 'b' }], ask)).toEqual([1, 2, 3, 4]);
    expect(asked).toEqual(['b', 'c']);
    // A list that is shown whole is not asked for again.
    expect(await everyRow([{ items: [1, 2], nextCursor: null }], ask)).toEqual([1, 2]);
    expect(asked).toHaveLength(2);
  });

  it('says the filters in words, in the order the list has them', () => {
    expect(
      filterWords(
        'notices',
        { vehicle: 'v1', q: 'trial', state: 'TicketDrafted' },
        { vehicle: () => 'Sample Beach Co-Invest I', state: () => 'Ticket drafted' },
      ),
    ).toEqual([
      ['Search', 'trial'],
      ['State', 'Ticket drafted'],
      ['Vehicle', 'Sample Beach Co-Invest I'],
    ]);
    expect(filterWords('documents', { period: '2025-06-30' })).toEqual([
      ['Period end', 'Jun 30, 2025'],
    ]);
  });
});
