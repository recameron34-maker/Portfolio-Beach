import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import type { Principal } from '@pb/contracts';
import { mockApi, ok } from '../../test/api-mock.js';
import { rolePrincipal } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { waitingFixture } from './fixtures.js';
import { WaitingCases } from './WaitingCases.js';

// An owner who loads a book alone confirms its base cases from the second seat (decision 0041, D5).
vi.mock('../../app/env.js', () => ({ previewMode: false, privateMode: true }));
vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

const show = async (roles: Principal['roles']): Promise<HTMLElement> => {
  mockApi({
    '/api/v1/auth/me': ok(rolePrincipal(roles)),
    '/api/v1/underwriting-cases/waiting': ok({
      items: [waitingFixture({ held: 'own_figures' })],
    }),
  });
  renderWithQuery(<WaitingCases />);
  return screen.findByTestId('waiting-cases');
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the base cases that wait, in a private portal', () => {
  it('names the second seat to its owner', async () => {
    await show(['operations', 'deal_team', 'investor_relations', 'approver', 'platform_admin']);
    expect(
      await screen.findByText(/^If you work alone, choose "Take a second look"/),
    ).toBeVisible();
  });

  it('names it to nobody else, who has no such button', async () => {
    const card = await show(['operations', 'deal_team', 'investor_relations']);
    expect(card).toHaveTextContent('You entered its figures. A second person confirms it.');
    expect(card).not.toHaveTextContent('Take a second look');
  });
});
