import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockBookApi } from '../../test/book-api.js';
import { comingBackFixture, DEAL_PATHS } from '../../test/fixtures-dossier.js';
import { renderWithQuery } from '../../test/render.js';
import { ComingBackPage } from './ComingBack.js';

vi.mock('../../app/env.js', () => ({ previewMode: false, privateMode: true }));
vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// The page asks for the next raise, and the form of a fund has thirteen fields before it.
it('opens a fund where its next raise is asked for', async () => {
  const others: Record<string, unknown> = {};
  const api = mockBookApi({ others });
  const fund = api.records('fund')[0];
  if (fund === undefined) throw new Error('no fund on record');
  const { items, ...list } = comingBackFixture();
  others[DEAL_PATHS.comingBack] = {
    ...list,
    items: [{ ...items[1]!, fund: { id: fund.id, name: fund.title } }],
  };
  renderWithQuery(<ComingBackPage />);
  await userEvent.click(await screen.findByRole('button', { name: `Edit ${fund.title}` }));
  await screen.findByRole('dialog');
  await waitFor(() => expect(screen.getByLabelText('Expected to raise next')).toHaveFocus());
});
