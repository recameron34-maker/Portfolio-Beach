import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { mockBookApi } from '../../test/book-api.js';
import { renderWithQuery } from '../../test/render.js';
import { RecordsPage } from './Records.js';

vi.mock('../../app/env.js', () => ({ previewMode: false, privateMode: true }));
vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('leads to the logos of the sponsors and companies once there are any', async () => {
  const api = mockBookApi({ roles: ['operations'], empty: true });
  api.add('sponsor', { sponsor: 'Harborlight Partners' });
  renderWithQuery(<RecordsPage />);
  expect(await screen.findByRole('link', { name: 'Logos' })).toHaveAttribute('href', '/data/logos');
});

it('says nothing of logos while nothing is on record', async () => {
  mockBookApi({ roles: ['operations'], empty: true });
  renderWithQuery(<RecordsPage />);
  await screen.findByText('Nothing is on record yet');
  expect(screen.queryByRole('link', { name: 'Logos' })).toBeNull();
});
