import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor } from '@testing-library/react';
import type { KeptView, Principal } from '@pb/contracts';
import { clearCredential, setCredential } from '../app/session.js';
import { useFirstView } from '../lib/kept-views.js';
import { mockApi, ok } from '../test/api-mock.js';
import { rolePrincipal } from '../test/fixtures-valuations.js';
import { renderWithQuery } from '../test/render.js';
import { setPlace, setSearch } from '../test/router-mock.js';
import { ListBar } from './ListBar.js';

vi.mock('../app/env.js', () => ({ previewMode: false, privateMode: true }));
vi.mock('@tanstack/react-router', async () =>
  (await import('../test/router-mock.js')).routerMockWithSearch(),
);

const SHARED: KeptView = {
  id: '00000000-0000-4000-8000-00000000f001',
  page: '/portfolio',
  name: 'Entered in 2021',
  filters: { vintage: '2021' },
  leftOut: 0,
  shared: true,
  keptBy: 'Avery Example',
  first: false,
};

function Page() {
  useFirstView();
  return (
    <ListBar views="/portfolio" file={null} busy={false}>
      <span>The filters</span>
    </ListBar>
  );
}
async function open(roles: Principal['roles']): Promise<void> {
  setCredential('seat');
  setPlace({ pathname: '/portfolio' });
  mockApi({
    '/api/v1/auth/me': ok(rolePrincipal(roles)),
    '/api/v1/views': ok({ items: [SHARED] }),
  });
  renderWithQuery(<Page />);
  await screen.findByRole('link', { name: /^Entered in 2021/ });
}

describe('the views kept of a page of the private portal', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    clearCredential();
  });

  it('are kept and changed by whoever has their work saved', async () => {
    await open(['operations', 'deal_team']);
    setSearch({ vintage: '2021' });
    expect(await screen.findByRole('button', { name: 'Change this view' })).toBeVisible();
    setSearch({ vintage: '2019' });
    expect(await screen.findByRole('button', { name: 'Keep this view' })).toBeVisible();
  });

  it('are only opened by a seat that reads, since nothing it does is there the next time', async () => {
    await open(['viewer']);
    setSearch({ vintage: '2021' });
    await waitFor(() =>
      expect(screen.getByRole('link', { current: 'page' })).toHaveTextContent(SHARED.name),
    );
    expect(screen.queryByRole('button', { name: 'Change this view' })).not.toBeInTheDocument();
    setSearch({ vintage: '2019' });
    await waitFor(() =>
      expect(screen.queryByRole('link', { current: 'page' })).not.toBeInTheDocument(),
    );
    expect(screen.queryByRole('button', { name: 'Keep this view' })).not.toBeInTheDocument();
  });
});
