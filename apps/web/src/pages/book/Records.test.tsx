import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { onlineManager } from '@tanstack/react-query';
import { EVERYTHING, isRelationKind } from '@pb/contracts';
import type { Principal } from '@pb/contracts';
import { BOOK_KIND_ORDER, BOOK_KIND_SPECS } from '@pb/validation';
import { ABOUT_SHEET } from '@pb/report-engine';
import { readWorkbook } from '@pb/xlsx';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { setCredential } from '../../app/session.js';
import type * as Download from '../../lib/download.js';
import { mockBookApi } from '../../test/book-api.js';
import type { BookApi } from '../../test/book-api.js';
import { EXPORT_MADE, shownTable } from '../../test/downloads.js';
import { sentPosts, sentRequests } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { differences, readTableFile } from '../../test/same-table.js';
import { kindsRead } from './book.js';
import { RecordsPage } from './Records.js';
import { RECORD_GROUPS } from './record-groups.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

/** What was handed to the browser as a file, in order. */
const downloads = vi.hoisted(() => [] as { name: string; bytes: Uint8Array; type: string }[]);
vi.mock('../../lib/download.js', async (original) => ({
  ...(await original<typeof Download>()),
  downloadBytes: (name: string, bytes: Uint8Array, type: string) =>
    downloads.push({ name, bytes, type }),
}));

/** A list that fails is asked for once more, after a moment. */
const SLOW = { timeout: 4_000 };
/** The list under a name is labelled with it as well. */
const INPUT = { selector: 'input' };

/** What operations read: every kind but the one kept by approvers. */
const KINDS = kindsRead(['operations']);
const plural = (kind: (typeof KINDS)[number]): string => BOOK_KIND_SPECS[kind].plural;
const line = async (name: string): Promise<HTMLElement> => {
  const row = (await screen.findByRole('link', { name })).closest('tr');
  if (row === null) throw new Error(`${name} has a line`);
  return row;
};
const onRecord = async (name: string): Promise<string> =>
  within(await line(name)).getAllByRole('cell')[1]?.textContent ?? '';
const status = (): HTMLElement => screen.getByTestId('records-status');

function show(roles: Principal['roles'] = ['operations'], empty = false): BookApi {
  const api = mockBookApi({ roles, empty });
  renderWithQuery(<RecordsPage />);
  return api;
}

beforeEach(() => {
  setCredential('ops.one');
  downloads.length = 0;
});
afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

describe('Records', () => {
  it('has every kind in one group, and each group in the order of its records', () => {
    const grouped = RECORD_GROUPS.flatMap(({ kinds }) => kinds);
    expect([...grouped].sort()).toEqual([...BOOK_KIND_ORDER].sort());
  });

  it('folds away the kinds nothing is on record of, and keeps the way to add one', async () => {
    const api = show();
    const more = await screen.findByTestId('folded');
    expect(more).not.toHaveAttribute('open');
    const none = KINDS.filter((kind) => api.records(kind).length === 0);
    expect(none.length).toBeGreaterThan(2);
    expect(more.querySelector('summary')).toHaveTextContent('Nothing on record yet');
    const table = within(more).getByRole('table', { name: 'Nothing on record yet', hidden: true });
    const names = [...table.querySelectorAll('a')].map((link) => link.textContent);
    expect([...names].sort()).toEqual(none.map(plural).sort());
    expect(
      within(table).getAllByRole('button', { name: /^Add /, hidden: true }).length,
    ).toBeGreaterThan(0);
    // The groups above have only what there is something of.
    const above = screen.getByRole('table', { name: 'Kinds of record' });
    expect(within(above).queryByRole('link', { name: plural(none[0] ?? 'vehicle') })).toBeNull();
  });

  it('lists every kind with what it is, how many are on record, and the way in', async () => {
    const api = show();
    const table = await screen.findByRole('table', { name: 'Kinds of record' });
    const there = KINDS.filter((kind) => api.records(kind).length > 0);
    const groups = RECORD_GROUPS.map(({ name, kinds }) => ({
      name,
      kinds: kinds.filter((kind) => there.includes(kind)),
    })).filter(({ kinds }) => kinds.length > 0);
    await waitFor(() =>
      expect(
        within(table)
          .getAllByRole('link')
          .map((link) => link.textContent),
      ).toEqual(groups.flatMap(({ kinds }) => kinds.map(plural))),
    );
    expect(
      [...table.querySelectorAll('th[scope="rowgroup"]')].map((head) => head.textContent),
    ).toEqual(groups.map(({ name }) => name));
    expect(screen.getByRole('link', { name: 'Holdings' })).toHaveAttribute(
      'href',
      '/data/records/holding',
    );
    expect(await line('Holdings')).toHaveTextContent(BOOK_KIND_SPECS.holding.says);
    for (const kind of KINDS)
      await waitFor(async () =>
        expect(await onRecord(plural(kind))).toBe(String(api.records(kind).length)),
      );
    expect(api.records('cash_flow').length).toBeGreaterThan(10);
    expect(screen.queryByText(/Nothing is on record yet/)).toBeNull();
  });

  it('takes away the table as it stands there: its groups in order, and no kind that is folded', async () => {
    show();
    await screen.findByTestId('folded');
    await userEvent.click(screen.getByRole('button', { name: 'Download: Kinds of record' }));
    await waitFor(() => expect(downloads).toHaveLength(1));
    const file = await readTableFile(downloads[0]?.bytes ?? new Uint8Array());
    expect(differences(shownTable('Kinds of record'), file)).toEqual([]);
  });

  it('counts a book of any length with one request, and reads none of its records', async () => {
    const api = mockBookApi();
    for (let n = 1; n <= 230; n += 1) api.add('client', { client: `Trial Client ${String(n)}` });
    renderWithQuery(<RecordsPage />);
    await waitFor(async () => expect(await onRecord('Clients')).toBe('232'));
    const asked = sentRequests().map(([url]) => url);
    expect(asked.filter((url) => url.includes('/book/records'))).toEqual(['/api/v1/book/records']);
  });

  it('says that they could not be counted and why, and not that the book is empty', async () => {
    const api = mockBookApi();
    api.fail(/\/book\/records$/, 'The count stopped');
    renderWithQuery(<RecordsPage />);
    await waitFor(async () => expect(await onRecord('Clients')).toMatch(/^Not counted/), SLOW);
    expect(await onRecord('Vehicles')).toMatch(/^Not counted/);
    expect(screen.getByText(/The count stopped/)).toBeInTheDocument();
    expect(screen.queryByText(/Nothing is on record yet/)).toBeNull();
    // Each kind still leads to its own list, and one more can be added.
    expect(await screen.findByRole('link', { name: 'Clients' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add client' })).toBeInTheDocument();
  });

  it('leads to Add files while nothing is on record', async () => {
    show(['operations'], true);
    expect(await screen.findByText(/Nothing is on record yet/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add files' })).toHaveAttribute('href', '/data/add');
    expect(await onRecord('Holdings')).toBe('0');
    expect(screen.queryByRole('button', { name: 'Download everything as Excel' })).toBeNull();
    expect(screen.queryByRole('link', { name: EVERYTHING.title })).toBeNull();
  });

  it('adds one record from its line, says so and counts it', async () => {
    show();
    await userEvent.click(
      within(await line('Clients')).getByRole('button', { name: 'Add client' }),
    );
    await userEvent.type(await screen.findByLabelText(/^Name/, INPUT), 'Trial Foundation');
    const dialog = screen.getByRole('dialog', { name: 'Add client' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add client' }));
    await waitFor(() => expect(status()).toHaveTextContent('Client added: Trial Foundation.'));
    await waitFor(async () => expect(await onRecord('Clients')).toBe('3'));
  });

  it('shows a role that only reads the records no way to add one', async () => {
    show(['auditor']);
    await waitFor(async () => expect(await onRecord('Vehicles')).toBe('3'));
    expect(screen.queryByRole('button', { name: /^Add / })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Download everything as Excel' }),
    ).toBeInTheDocument();
    // The file whose names stay, for a model of one's own, is a page away.
    expect(screen.getByRole('link', { name: EVERYTHING.title })).toHaveAttribute(
      'href',
      '/data/dictionary',
    );
  });

  it('lists the restricted names for an approver and an auditor, and for nobody else', async () => {
    const table = async (): Promise<string> =>
      (await screen.findByRole('table', { name: 'Kinds of record' })).textContent;
    show(['operations', 'deal_team']);
    expect(await table()).not.toMatch(/restricted/i);
    for (const role of ['approver', 'auditor'] as const) {
      cleanup();
      vi.restoreAllMocks();
      show([role]);
      await waitFor(async () => expect(await onRecord('Restricted names')).toBe('0'));
    }
  });

  it('tells a role that does not read them who does, and asks for none of them', async () => {
    show(['investor_relations']);
    expect(await screen.findByText(/Records are kept by operations/)).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
    expect(sentRequests().filter(([url]) => url.includes('/book/records'))).toEqual([]);
  });
});

describe('Download everything as Excel', () => {
  const press = async (): Promise<void> =>
    userEvent.click(await screen.findByRole('button', { name: 'Download everything as Excel' }));

  it('hands over one workbook with a sheet for each kind and every record in it', async () => {
    const api = show();
    await press();
    await waitFor(() => expect(downloads).toHaveLength(1));
    const [file] = downloads;
    expect(file?.name).toMatch(/^all-records-\d{4}-\d{2}-\d{2}\.xlsx$/);
    expect(file?.type).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    const {
      sheets: [about, ...sheets],
    } = await readWorkbook(file?.bytes ?? new Uint8Array(), { inflateRaw: nodeInflateRaw });
    // A line over the headings, the headings, then a row for each record.
    expect(sheets.map(({ name, rows }) => [name, rows.length - 2])).toEqual(
      // What investor relations keeps has one where something of it is on record.
      KINDS.filter((kind) => !isRelationKind(kind) || api.records(kind).length > 0).map((kind) => [
        plural(kind),
        api.records(kind).length,
      ]),
    );
    const all = KINDS.reduce((sum, kind) => sum + api.records(kind).length, 0);
    // In front of them, what the file is, as the trail was told before it was made.
    expect(about?.name).toBe(ABOUT_SHEET);
    expect(about?.rows).toContainEqual(['Made by', EXPORT_MADE.by]);
    expect(sentPosts()).toEqual([['/api/v1/exports', { list: 'book', rows: all }]]);
    await waitFor(() =>
      expect(status()).toHaveTextContent(
        `Download started: ${file?.name ?? ''}, ${String(all)} records.`,
      ),
    );
  });

  it('gives a kind only to who reads it, and says nothing of it to anybody else', async () => {
    const api = mockBookApi({ roles: ['approver'] });
    api.add('restricted_name', { name: 'Trial Harbour Mills', reason: 'We hold its bonds' });
    for (const [role, given] of [
      ['deal_team', false],
      ['approver', true],
    ] as const) {
      cleanup();
      downloads.length = 0;
      api.signIn([role]);
      renderWithQuery(<RecordsPage />);
      await press();
      await waitFor(() => expect(downloads).toHaveLength(1));
      const { sheets } = await readWorkbook(downloads[0]?.bytes ?? new Uint8Array(), {
        inflateRaw: nodeInflateRaw,
      });
      expect(sheets.some((sheet) => sheet.name === 'Restricted names')).toBe(given);
      expect(JSON.stringify(sheets).includes('Trial Harbour Mills')).toBe(given);
    }
  });

  it('reads a long list whole with one request', async () => {
    const api = mockBookApi();
    for (let n = 1; n <= 450; n += 1) api.add('client', { client: `Trial Client ${String(n)}` });
    renderWithQuery(<RecordsPage />);
    await press();
    await waitFor(() => expect(downloads).toHaveLength(1), SLOW);
    const asked = sentRequests().filter(([url]) => url.includes('/book/records/client?'));
    expect(asked).toHaveLength(1);
  });

  it('asks again for what is on record, so that a change made elsewhere is in it', async () => {
    const api = show();
    await waitFor(async () => expect(await onRecord('Clients')).toBe('2'));
    api.add('client', { client: 'Trial Foundation' });
    await press();
    await waitFor(() => expect(downloads).toHaveLength(1));
    const { sheets } = await readWorkbook(downloads[0]?.bytes ?? new Uint8Array(), {
      inflateRaw: nodeInflateRaw,
    });
    const clients = sheets.find((sheet) => sheet.name === 'Clients');
    expect(clients?.rows.flat()).toContain('Trial Foundation');
  });

  it('hands over nothing when one kind cannot be loaded, and says which', async () => {
    const api = show();
    await waitFor(async () => expect(await onRecord('Cash flows')).toBe('12'));
    api.fail(/\/book\/records\/cash_flow\?/, 'The list stopped');
    await press();
    await waitFor(
      () =>
        expect(status()).toHaveTextContent(
          'Nothing was downloaded: the cash flows could not be loaded. The list stopped.',
        ),
      SLOW,
    );
    expect(downloads).toEqual([]);
  });

  it('says at once that nothing answers when there is no connection', async () => {
    const api = show();
    const button = await screen.findByRole('button', { name: 'Download everything as Excel' });
    api.connect(false);
    onlineManager.setOnline(false);
    await userEvent.click(button);
    await waitFor(
      () =>
        expect(status()).toHaveTextContent(
          /^Nothing was downloaded: the \w+ could not be loaded\. The portal did not answer\./,
        ),
      SLOW,
    );
    expect(button).toHaveTextContent('Download everything as Excel');
  });
});
