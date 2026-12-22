import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import { setCredential } from '../../app/session.js';
import { mockBookApi } from '../../test/book-api.js';
import { renderWithQuery } from '../../test/render.js';
import { StartHere } from './StartHere.js';

vi.mock('../../app/env.js', () => ({ previewMode: false, privateMode: true }));
vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

it('leads to the guide for all that comes after the first file', async () => {
  setCredential('seat');
  mockBookApi({ roles: ['operations'], empty: true });
  renderWithQuery(<StartHere />);
  const start = within(await screen.findByTestId('start-here'));
  expect(await start.findByRole('link', { name: 'Guide' })).toHaveAttribute('href', '/guide');
});
