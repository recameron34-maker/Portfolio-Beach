import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import type { BookFile } from '@pb/contracts';
import { setCredential } from '../../app/session.js';
import { mockBookApi } from '../../test/book-api.js';
import { renderWithQuery } from '../../test/render.js';
import { arriveWith } from './arrival.js';
import { FileTakenInPage } from './FileTakenIn.js';
import { STAND_IN_FILES } from './test-api.js';

const at = vi.hoisted(() => ({ id: '' }));
vi.mock('../../app/env.js', () => ({ previewMode: false, privateMode: true }));
vi.mock('@tanstack/react-router', async () => {
  const { routerMock } = await import('../../test/router-mock.js');
  return { ...routerMock(), useParams: () => ({ id: at.id }) };
});
// The line itself is tested with the desk it reads (private/SavedLine).
vi.mock('../../private/SavedLine.js', () => ({ SavedLine: () => <p>Saved, or not yet.</p> }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

it('says beside what was added whether it is saved, and nothing of it on a later visit', async () => {
  setCredential('seat');
  const api = mockBookApi({ roles: ['operations'] });
  const body = { fileName: STAND_IN_FILES.holdings, contentBase64: 'AAAA' };
  const file = api.answer('POST', '/api/v1/book/files', body)?.body as BookFile;
  api.answer('POST', `/api/v1/book/files/${file.id}/commands`, { command: 'approve' });
  at.id = file.id;
  arriveWith({ fileId: file.id, tone: 'good', words: '41 rows added to the book.' });
  renderWithQuery(<FileTakenInPage />);
  await screen.findByText('41 rows added to the book.');
  expect(await screen.findByText('Saved, or not yet.')).toBeInTheDocument();
  cleanup();
  renderWithQuery(<FileTakenInPage />);
  await screen.findByTestId('rows');
  expect(screen.queryByText('Saved, or not yet.')).toBeNull();
});
