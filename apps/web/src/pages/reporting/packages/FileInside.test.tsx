import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DECK_MEDIA_TYPE, DOCUMENT_MEDIA_TYPE, WORKBOOK_MEDIA_TYPE } from '@pb/contracts';
import { writeDocument } from '@pb/docx';
import { writeDeck } from '@pb/pptx';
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
      bytesKey={FILE.sha256}
      read={() => fetchPackageFile(PKG_ID.released, FILE)}
    />,
  );
}

/** The document of one vehicle, as the package's own template lays one out, with fictional names. */
const DOCUMENT = packageFileFixture({
  code: 'vehicle_quarterly_document',
  format: 'docx',
  vehicleRef: '2',
  fileName: '2025-q2-gross-v1-vehicle-2.docx',
  mediaType: DOCUMENT_MEDIA_TYPE,
});
const DOCUMENT_PATH = `/api/v1/report-packages/${PKG_ID.released}/files/${DOCUMENT.code}?vehicle=2`;
const DOCUMENT_BYTES = writeDocument({
  page: {
    width: 15840,
    height: 12240,
    margins: { top: 1080, right: 1080, bottom: 1080, left: 1080 },
  },
  font: 'Calibri',
  blocks: [
    { kind: 'paragraph', style: 'title', runs: [{ text: 'Quarterly report' }] },
    {
      kind: 'table',
      columnWidths: [3360, 10320],
      headerRows: 0,
      rows: [
        [{ text: 'Client', bold: true }, { text: 'Harbor Light Pension Plan' }],
        [{ text: 'Vehicle', bold: true }, { text: 'Beach CV Fund II' }],
      ],
    },
    { kind: 'paragraph', style: 'body', runs: [] },
    { kind: 'paragraph', style: 'note', runs: [{ text: 'Figures are gross of fees.' }] },
    { kind: 'paragraph', style: 'heading1', runs: [{ text: 'Positions' }] },
    {
      kind: 'table',
      columnWidths: [2400, 5280, 3000, 3000],
      headerRows: 1,
      rows: [
        [
          { text: 'Investment', bold: true },
          { text: 'Company', bold: true },
          { text: 'End NAV', bold: true, align: 'right' },
          { text: 'Notes', bold: true },
        ],
        [
          { text: 'INV-0002' },
          { text: 'Juniper Vale Group' },
          { text: '4,074,999.50', align: 'right' },
          { text: '1' },
        ],
        [
          { text: 'INV-0003' },
          { text: 'Cobalt Reef Holdings' },
          { text: '-', align: 'right' },
          { text: '' },
        ],
      ],
    },
  ],
});

function openDocument(routes: MockRoutes): void {
  mockApi(routes);
  renderWithQuery(
    <FileInside
      ownerId={PKG_ID.released}
      file={DOCUMENT}
      bytesKey={DOCUMENT.sha256}
      read={() => fetchPackageFile(PKG_ID.released, DOCUMENT)}
    />,
  );
}

/** The summary deck of a package, as its template lays a slide out, with fictional names. */
const DECK = packageFileFixture({
  code: 'client_summary_deck',
  format: 'pptx',
  title: 'Quarterly summary',
  fileName: '2025-q2-gross-v1.pptx',
  mediaType: DECK_MEDIA_TYPE,
});
const DECK_PATH = `/api/v1/report-packages/${PKG_ID.released}/files/${DECK.code}`;
const DECK_BYTES = writeDeck({
  size: { width: 12_192_000, height: 6_858_000 },
  font: 'Calibri',
  colors: { text: '1B2733', track: 'EEF0F3', bar: '4C72D9' },
  slides: [
    {
      shapes: [
        {
          kind: 'textBox',
          name: 'slide.1.title',
          offset: { x: 609_600, y: 457_200 },
          extent: { width: 10_972_800, height: 640_080 },
          anchor: 'middle',
          paragraphs: [
            { runs: [{ text: 'Quarterly summary', size: 'title', bold: true, color: 'text' }] },
          ],
        },
        {
          kind: 'textBox',
          name: 'field.1.value',
          offset: { x: 2_921_000, y: 1_097_280 },
          extent: { width: 5_956_300, height: 320_040 },
          paragraphs: [{ runs: [{ text: 'Harbor Light Pension Plan', size: 'body' }] }],
        },
      ],
    },
    {
      shapes: [
        {
          kind: 'textBox',
          name: 'slide.2.heading',
          offset: { x: 609_600, y: 457_200 },
          extent: { width: 10_972_800, height: 640_080 },
          paragraphs: [{ runs: [{ text: 'End NAV by position', size: 'heading', bold: true }] }],
        },
        {
          kind: 'textBox',
          name: 'row.1.4',
          offset: { x: 7_454_900, y: 1_417_320 },
          extent: { width: 1_600_200, height: 320_040 },
          anchor: 'middle',
          paragraphs: [{ align: 'right', runs: [{ text: '4,074,999.50', size: 'body' }] }],
        },
        {
          kind: 'rectangle',
          name: 'row.1.track',
          offset: { x: 9_144_000, y: 1_463_040 },
          extent: { width: 2_306_320, height: 228_600 },
          fill: 'track',
        },
        {
          kind: 'rectangle',
          name: 'row.1.bar',
          offset: { x: 9_144_000, y: 1_463_040 },
          extent: { width: 1_153_160, height: 228_600 },
          fill: 'bar',
        },
      ],
    },
  ],
});

function openDeck(routes: MockRoutes): void {
  mockApi(routes);
  renderWithQuery(
    <FileInside
      ownerId={PKG_ID.released}
      file={DECK}
      bytesKey={DECK.sha256}
      read={() => fetchPackageFile(PKG_ID.released, DECK)}
    />,
  );
}

/** Every row of a table shown, header rows too, each as the text of its cells. */
function cells(table: HTMLElement): string[][] {
  return within(table)
    .getAllByRole('row')
    .map((row) => [...row.querySelectorAll('th, td')].map((cell) => cell.textContent ?? ''));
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

  it('keeps the sheets in one row that scrolls on a phone, and draws a page at its full size there', () => {
    const dir = [
      resolve('apps/web/src/pages/reporting/packages'),
      resolve('src/pages/reporting/packages'),
    ].find((d) => existsSync(join(d, 'packages.css')));
    const css = readFileSync(join(dir ?? '', 'packages.css'), 'utf8');
    const phone = css.slice(css.indexOf('@media (max-width: 760px)'));
    // Five rows of tabs over the sheet read as a menu: one row scrolls, its ends shaded.
    expect(phone).toMatch(/\.pb-pkg-sheets \{\s*flex-wrap: nowrap;\s*overflow-x: auto;/);
    expect(phone).toMatch(/\.pb-pkg-sheets > button \{\s*flex: none;\s*white-space: nowrap;/);
    // A page at 720px set its 8pt figures under 7.5px: it is drawn as wide as it prints.
    expect(phone).toMatch(/\.pb-pkg-page \{\s*min-width: var\(--pb-page-full, 720px\);/);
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

  it("shows a Word document's headings, paragraphs and tables in the file's order, as read back from the bytes", async () => {
    openDocument({ [DOCUMENT_PATH]: okBytes(DOCUMENT_BYTES, DOCUMENT_MEDIA_TYPE) });
    const inside = await screen.findByTestId('file-inside');
    expect(inside).toHaveTextContent(
      'Read back from the file: its headings, paragraphs and tables, in the order the file holds them.',
    );
    // A document has no sheets and no pages to choose between.
    expect(within(inside).queryByRole('tablist')).not.toBeInTheDocument();
    // The document's title sits a level under the card's own heading, its sections a level under that.
    expect(
      within(inside)
        .getAllByRole('heading')
        .map((h) => [h.tagName, h.textContent]),
    ).toEqual([
      ['H3', 'Quarterly report'],
      ['H4', 'Positions'],
    ]);
    expect(within(inside).getByText('Figures are gross of fees.')).toHaveClass('pb-meta');
    // A table takes the name of the heading it stands under.
    const facts = within(inside).getByRole('table', { name: 'Quarterly report' });
    expect(cells(facts)).toEqual([
      ['Client', 'Harbor Light Pension Plan'],
      ['Vehicle', 'Beach CV Fund II'],
    ]);
    expect(
      within(facts)
        .getAllByRole('rowheader')
        .map((th) => th.textContent),
    ).toEqual(['Client', 'Vehicle']);
    const positions = within(inside).getByRole('table', { name: 'Positions' });
    expect(
      within(positions)
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual(['Investment', 'Company', 'End NAV', 'Notes']);
    // Each figure is the text the file holds, set right where the file sets it right.
    expect(cells(positions).slice(1)).toEqual([
      ['INV-0002', 'Juniper Vale Group', '4,074,999.50', '1'],
      ['INV-0003', 'Cobalt Reef Holdings', '-', ''],
    ]);
    expect(within(positions).getByText('4,074,999.50')).toHaveClass('num');
    expect(within(positions).getByText('End NAV')).toHaveClass('num');
    expect(within(positions).getByText('Juniper Vale Group')).not.toHaveClass('num');
    // The empty paragraph the file spaces its blocks with draws nothing.
    expect(inside.querySelectorAll('p:empty')).toHaveLength(0);
  });

  it('says in a sentence that a Word document will not read, and shows nothing of it', async () => {
    openDocument({
      [DOCUMENT_PATH]: okBytes(new Uint8Array([80, 75, 1, 2, 3]), DOCUMENT_MEDIA_TYPE),
    });
    const problem = await screen.findByTestId('file-inside-problem');
    expect(problem).toHaveTextContent(
      'This file could not be read back, so its text cannot be shown.',
    );
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('draws each slide of a deck at scale: a tab per slide, every box and its text where the file places it', async () => {
    openDeck({ [DECK_PATH]: okBytes(DECK_BYTES, DECK_MEDIA_TYPE) });
    const inside = await screen.findByTestId('file-inside');
    // The route is asked for the deck's own media type.
    const call = vi.mocked(globalThis.fetch).mock.calls.at(-1);
    expect(new Headers(call?.[1]?.headers).get('accept')).toBe(DECK_MEDIA_TYPE);
    expect(inside).toHaveTextContent(
      'Read back from the file: the shapes and the text of each slide, where the file places them.',
    );
    const tabs = within(screen.getByRole('tablist', { name: `Slides of ${DECK.fileName}` }));
    expect(tabs.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Slide 1', 'Slide 2']);
    // The slide keeps the file's proportions: 16 to 9, in points.
    const first = screen.getByRole('group', { name: `Slide 1 of ${DECK.fileName}` });
    expect(first.getAttribute('viewBox')).toBe('0 0 960 540');
    expect(within(first).getByText('Quarterly summary')).toBeInTheDocument();
    expect(within(first).getByText('Harbor Light Pension Plan')).toBeInTheDocument();
    // A text box stands at its offset with its extent; the run keeps its size, weight and colour.
    const title = first.querySelector('[data-shape="slide.1.title"]');
    expect(title?.tagName.toLowerCase()).toBe('svg');
    expect(['x', 'y', 'width', 'height'].map((a) => title?.getAttribute(a))).toEqual([
      '48',
      '36',
      '864',
      '50.4',
    ]);
    const run = within(first).getByText('Quarterly summary');
    expect(run.closest('text')?.getAttribute('font-size')).toBe('28');
    expect(run.getAttribute('font-weight')).toBe('600');
    expect(run.getAttribute('fill')).toBe('#1B2733');

    await userEvent.click(tabs.getByRole('tab', { name: 'Slide 2' }));
    const second = screen.getByRole('group', { name: `Slide 2 of ${DECK.fileName}` });
    // A bar and its track are rectangles of the file's own fill, the bar half the track here.
    const frame = (name: string): (string | null)[] => {
      const shape = second.querySelector(`[data-shape="${name}"]`);
      expect(shape?.tagName.toLowerCase(), name).toBe('rect');
      return ['x', 'y', 'width', 'height', 'fill'].map((a) => shape?.getAttribute(a) ?? null);
    };
    expect(frame('row.1.track')).toEqual(['720', '115.2', '181.6', '18', '#EEF0F3']);
    expect(frame('row.1.bar')).toEqual(['720', '115.2', '90.8', '18', '#4C72D9']);
    // A figure is the text the file holds, set against the right edge of its box.
    const figure = within(second).getByText('4,074,999.50').closest('text');
    expect(figure?.getAttribute('text-anchor')).toBe('end');
    expect(within(second).queryByText('Quarterly summary')).not.toBeInTheDocument();
  });

  it('says in a sentence that a deck will not read, and draws no slide', async () => {
    openDeck({ [DECK_PATH]: okBytes(new Uint8Array([80, 75, 1, 2, 3]), DECK_MEDIA_TYPE) });
    const problem = await screen.findByTestId('file-inside-problem');
    expect(problem).toHaveTextContent(
      'This file could not be read back, so its slides cannot be shown.',
    );
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
  });

  it('says so when the file is not there for the reader', async () => {
    // The mock answers 404 for a path it is not given.
    open({});
    const problem = await screen.findByTestId('file-inside-problem');
    expect(problem).toHaveTextContent('The file could not be fetched. Not found');
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
  });
});
