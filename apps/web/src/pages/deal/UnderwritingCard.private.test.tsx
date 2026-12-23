import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { clearCredential, getCredential, setCredential } from '../../app/session.js';
import { BookDesk } from '../../private/desk.js';
import { DeskContext } from '../../private/desk-context.js';
import type { PrivateServer } from '../../private/server.js';
import { SmallEngine, SmallStore } from '../../private/test-portal.js';
import { mockApi, ok } from '../../test/api-mock.js';
import { rolePrincipal } from '../../test/fixtures-valuations.js';
import { UnderwritingCard } from './UnderwritingCard.js';
import {
  draftFixture,
  readFixture,
  UW_INVESTMENT,
  UW_PATH,
  UW_PERSON,
} from './underwriting.fixtures.js';

vi.mock('../../app/env.js', () => ({ previewMode: false, privateMode: true }));
vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

afterEach(() => {
  cleanup();
  clearCredential();
  vi.restoreAllMocks();
});

describe('a base case the owner of the private portal entered', () => {
  it('is confirmed from the second look, which is taken on the card', async () => {
    const store = new SmallStore();
    store.seat = { ...store.seat, role: 'owner' };
    const desk = await BookDesk.open({
      server: store as unknown as PrivateServer,
      makeEngine: () => Promise.resolve(new SmallEngine()),
      onNewBook: () => undefined,
    });
    setCredential('seat');
    mockApi({
      '/api/v1/auth/me': () =>
        ok({
          ...rolePrincipal(['deal_team', 'approver']),
          userId: getCredential() === 'second-look' ? UW_PERSON.approver.id : UW_PERSON.entered.id,
        }),
      [UW_PATH]: ok(readFixture({ versions: [draftFixture()], compared: null })),
    });
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <DeskContext.Provider value={desk}>
          <main id="main" tabIndex={-1}>
            <UnderwritingCard id={UW_INVESTMENT} company="Saltmarsh Holdings" />
          </main>
        </DeskContext.Provider>
      </QueryClientProvider>,
    );
    expect(await screen.findByTestId('underwriting-own-figures')).toHaveTextContent(
      'You entered these figures.',
    );
    expect(screen.queryByRole('button', { name: 'Confirm' })).toBeNull();
    await userEvent.click(await screen.findByRole('button', { name: 'Take a second look' }));
    expect(await screen.findByRole('button', { name: 'Confirm' })).toBeInTheDocument();
    expect(screen.queryByTestId('underwriting-own-figures')).toBeNull();
  });
});
