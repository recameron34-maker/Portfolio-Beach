import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor } from '@testing-library/react';
import type { IntakeFile, Principal } from '@pb/contracts';
import { setCredential } from '../../app/session.js';
import { mockBookApi } from '../../test/book-api.js';
import { sentRequests } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { RowsWaiting } from './RowsWaiting.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

const NONE = { new: 0, validated: 0, flagged: 0, approved: 0, rejected: 0, promoted: 0 };
const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const taken = (
  n: number,
  counts: Partial<IntakeFile['counts']>,
  over: Partial<IntakeFile> = {},
): IntakeFile => ({
  id: id(n),
  source: 'book',
  fileName: `Example list ${String(n)}.xlsx`,
  contentHash: 'a'.repeat(64),
  templateSignature: null,
  receivedAt: '2026-12-24T18:00:00.000Z',
  receivedBy: 'Operations One',
  rowCount: 5617,
  status: 'validated',
  counts: { ...NONE, ...counts },
  fileFindings: [],
  exceptions: 0,
  rowVersion: 1,
  ...over,
});

const show = (items: readonly IntakeFile[], roles: Principal['roles'] = ['operations']): void => {
  const api = mockBookApi({ roles });
  api.once(/\/intake\/files\?/, () => ({ status: 200, body: { items, nextCursor: null } }));
  renderWithQuery(<RowsWaiting />);
};

beforeEach(() => {
  setCredential('ops.one');
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the line over Home about rows of a file', () => {
  it('says how many wait for an answer, and leads to the file', async () => {
    show([taken(1, { promoted: 5383, flagged: 234 })]);
    expect(await screen.findByTestId('rows-waiting')).toHaveTextContent(
      /^234 rows of Example list 1\.xlsx wait for an answer\. Open the file$/,
    );
    expect(screen.getByRole('link', { name: 'Open the file' })).toHaveAttribute(
      'href',
      `/data/files/${id(1)}`,
    );
  });

  it('says which rows nobody has added yet, and that other files have some too', async () => {
    show([
      taken(1, { validated: 1 }),
      taken(2, { promoted: 3, flagged: 2 }),
      taken(3, { promoted: 3 }),
    ]);
    expect(await screen.findByTestId('rows-waiting')).toHaveTextContent(
      '1 row of Example list 1.xlsx is not in the book until someone adds it. Open the file. 1 more file has rows that wait: see all',
    );
    expect(screen.getByRole('link', { name: 'see all' })).toHaveAttribute('href', '/data/add');
  });

  it('says nothing of a file that is done, taken back or set aside by a later reading', async () => {
    show([
      taken(1, { promoted: 10, rejected: 3 }),
      taken(2, { flagged: 4 }, { outcome: 'taken_back' }),
      taken(3, { flagged: 4 }, { outcome: 'set_aside' }),
    ]);
    await waitFor(() =>
      expect(sentRequests().some(([url]) => url.includes('/intake/files'))).toBe(true),
    );
    await new Promise((done) => setTimeout(done, 20));
    expect(screen.queryByTestId('rows-waiting')).toBeNull();
  });

  it('asks nothing for a role that opens no file', async () => {
    show([taken(1, { flagged: 4 })], ['viewer']);
    await new Promise((done) => setTimeout(done, 20));
    expect(screen.queryByTestId('rows-waiting')).toBeNull();
    expect(sentRequests().filter(([url]) => url.includes('/intake/files'))).toEqual([]);
  });
});
