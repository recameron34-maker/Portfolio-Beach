import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ActionLog } from '../../lib/workflow.js';
import { clearCredential, getCredential, setCredential } from '../../app/session.js';
import { BookDesk } from '../../private/desk.js';
import { DeskContext } from '../../private/desk-context.js';
import type { PrivateServer } from '../../private/server.js';
import { SmallEngine, SmallStore } from '../../private/test-portal.js';
import { mockApi, ok } from '../../test/api-mock.js';
import {
  DOSSIER_ID,
  dossierFixture,
  PEOPLE,
  splitVersionFixture,
} from '../../test/fixtures-dossier.js';
import { opportunityDetailFixture, PIPE_PATHS } from '../../test/fixtures-pipeline.js';
import { USER_ID, vehicleListFixture } from '../../test/fixtures-valuations.js';
import { BackgroundCard } from './DealBackground.js';
import { ConflictCard } from './DealConflict.js';
import { SplitCard } from './DealSplit.js';

vi.mock('../../app/env.js', () => ({ previewMode: false, privateMode: true }));
vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

const log: ActionLog = { latest: null, entries: [], record: vi.fn(), list: vi.fn() };
const own = { roles: ['deal_team', 'approver'], userId: USER_ID.deal, log };
const detail = opportunityDetailFixture();
const NAME = 'Kelpwood Capital Partners';

const conflict = <ConflictCard detail={detail} dossier={dossierFixture()} {...own} />;
const check = (
  <BackgroundCard
    detail={detail}
    background={{
      isRequired: true,
      subjects: [{ kind: 'sponsor', contactId: null, name: NAME }],
      checks: [
        {
          id: DOSSIER_ID.background,
          subject: 'sponsor',
          name: NAME,
          state: 'Open',
          madeBy: null,
          madeOn: null,
          outcome: null,
          requestedBy: PEOPLE.LEAD,
          reviewedBy: null,
        },
      ],
    }}
    {...own}
  />
);
const { split } = dossierFixture();
const shares = (
  <SplitCard
    detail={detail}
    dossier={dossierFixture({ split: { ...split, versions: [splitVersionFixture()] } })}
    {...own}
  />
);

async function showTo(role: 'owner' | 'editor', card: ReactElement): Promise<void> {
  const store = new SmallStore();
  store.seat = { ...store.seat, role };
  const desk = await BookDesk.open({
    server: store as unknown as PrivateServer,
    makeEngine: () => Promise.resolve(new SmallEngine()),
    onNewBook: () => undefined,
  });
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <DeskContext.Provider value={desk}>
        <main id="main" tabIndex={-1}>
          {card}
        </main>
      </DeskContext.Provider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  setCredential('seat');
  mockApi({ [PIPE_PATHS.vehicles]: ok(vehicleListFixture()) });
});
afterEach(() => {
  cleanup();
  clearCredential();
  vi.restoreAllMocks();
});

/*
 * Three answers on a deal are never given by the person they are about. Whoever works alone leads
 * every deal, so each of the three offers them the other seat where it says so.
 */
describe.each([
  {
    what: 'whether there is a conflict',
    card: conflict,
    open: null,
    alone:
      'You lead this deal. To say yourself whether there is a conflict, take a second look: the audit trail says that you did.',
    others: 'You lead this deal: somebody else says whether there is a conflict.',
  },
  {
    what: 'what came of a background check',
    card: check,
    open: `Record, ${NAME}`,
    alone:
      'You asked for this check. To record yourself what came of it, take a second look: the audit trail says that you did.',
    others: 'You asked for this check: somebody else records what came of it.',
  },
  {
    what: 'shares that are not the policy’s',
    card: shares,
    open: null,
    alone:
      'You sent these shares. To approve them yourself, take a second look: the audit trail says that you did.',
    others: 'You sent these shares: somebody else approves them.',
  },
])('$what', ({ card, open, alone, others }) => {
  it('is answered from the second look by an owner who works alone, who is offered it there', async () => {
    await showTo('owner', card);
    if (open !== null) await userEvent.click(screen.getByRole('button', { name: open }));
    expect(await screen.findByText(alone)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Take a second look' }));
    expect(getCredential()).toBe('second-look');
  });

  it('is said to wait for somebody else to everybody else', async () => {
    await showTo('editor', card);
    if (open !== null) await userEvent.click(screen.getByRole('button', { name: open }));
    expect(await screen.findByText(others)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Take a second look' })).toBeNull();
  });
});
