import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DealLimits, OpportunityDetail, Principal } from '@pb/contracts';
import { setCredential } from '../../app/session.js';
import { mockApi, ok } from '../../test/api-mock.js';
import { rolePrincipal, sentRequests } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import {
  LIMIT,
  VEHICLE,
  dealLimit,
  dealLimitsOf,
  dealMeasured,
} from '../portfolio/limit-fixtures.js';
import { DealLimitsCard } from './DealLimits.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMockWithSearch(),
);

const PATH = `/api/v1/opportunities/${LIMIT.deal}/limits`;
function open(
  limits: DealLimits = dealLimitsOf(),
  {
    roles = ['deal_team'],
    stage = 'Diligence',
  }: { roles?: Principal['roles']; stage?: OpportunityDetail['stage'] } = {},
): void {
  mockApi({ '/api/v1/auth/me': ok(rolePrincipal(roles)), [PATH]: ok(limits) });
  renderWithQuery(<DealLimitsCard detail={{ id: LIMIT.deal, stage }} />);
}
const card = (): Promise<HTMLElement> => screen.findByTestId('opportunity-limits');
const asked = (): boolean => sentRequests().some(([url]) => url === PATH);

const room = dealMeasured({
  known: '16000000',
  amount: '16000000',
  share: '0.08',
  room: '34000000',
  standing: 'within',
});
const WITHIN = dealLimit({
  id: LIMIT.sponsor,
  measure: 'limit_measure.sponsor',
  limit: '0.25',
  allowed: '50000000',
  place: { id: LIMIT.growthPartners, name: 'Example Growth Partners' },
  after: room,
});

beforeEach(() => setCredential('deal.one'));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the limits a deal would come near, on its page', () => {
  it('are a sentence each, with what says so; the ones that keep room open under them', async () => {
    open(dealLimitsOf([dealLimit(), WITHIN]));
    const told = await screen.findByRole('list', { name: 'Limits to look at' });
    expect(told).toHaveTextContent(
      'NearThis would take Sample Beach Co-Invest I from 7.5% to 14.8% in one company, Trial Fern Logistics; its limit is 15.0%: $0.4M would be left.',
    );
    expect(
      within(told).getByRole('link', { name: 'Limited partnership agreement, page 24' }),
    ).toHaveAttribute('href', `/documents/${LIMIT.document}?page=24`);
    const fold = within(await card()).getByText('1 more limit keeps room');
    const kept = screen.getByRole('list', { name: 'Limits that keep room' });
    expect(kept).not.toBeVisible();
    await userEvent.click(fold);
    expect(kept).toBeVisible();
    expect(kept).toHaveTextContent('in one sponsor, Example Growth Partners; its limit is 25.0%');
  });

  // A position behind a wall may take a limit further than its reader is told.
  it('say what they are worked out from, once something is worked out', async () => {
    const restsOn = 'Worked out from the investments, commitments and deals you may open.';
    open(dealLimitsOf([WITHIN]));
    expect(await screen.findByText(restsOn)).toBeVisible();
    cleanup();
    open(dealLimitsOf([], { withoutLimit: [{ id: VEHICLE.id, name: VEHICLE.name }] }));
    expect(await screen.findByText(/No limit is on record for/)).toBeVisible();
    expect(screen.queryByText(restsOn)).not.toBeInTheDocument();
  });

  it('are said to keep room in one line where all of them do', async () => {
    open(dealLimitsOf([WITHIN, dealLimit({ after: room })]));
    expect(await card()).toHaveTextContent('Limits');
    expect(await screen.findByText('All 2 limits keep room')).toBeVisible();
    expect(screen.queryByRole('list', { name: 'Limits to look at' })).not.toBeInTheDocument();
  });

  it('are asked for once somebody takes a part of the deal, and none is assumed', async () => {
    open(dealLimitsOf([], { open: 'no_vehicle' }));
    expect(await screen.findByText('No vehicle takes a part of this deal yet')).toBeVisible();
    cleanup();
    open(dealLimitsOf([], { withoutLimit: [{ id: VEHICLE.id, name: VEHICLE.name }] }));
    await waitFor(async () =>
      expect(await card()).toHaveTextContent('No limit is on record for Sample Beach Co-Invest I.'),
    );
    expect(screen.getByRole('link', { name: VEHICLE.name })).toHaveAttribute(
      'href',
      `/portfolio/vehicles/${VEHICLE.id}`,
    );
  });

  it('say what they were counted with while nobody knows what was received', async () => {
    open(dealLimitsOf([dealLimit({ basis: 'asked' })]));
    await waitFor(async () =>
      expect(await card()).toHaveTextContent('Counted with what was asked for'),
    );
  });

  it('are there for those who read every client, while the deal is open', async () => {
    open(dealLimitsOf(), { roles: ['viewer'] });
    await waitFor(() =>
      expect(sentRequests().some(([url]) => url === '/api/v1/auth/me')).toBe(true),
    );
    expect(screen.queryByTestId('opportunity-limits')).not.toBeInTheDocument();
    cleanup();
    open(dealLimitsOf(), { stage: 'Closed' });
    await waitFor(() =>
      expect(sentRequests().some(([url]) => url === '/api/v1/auth/me')).toBe(true),
    );
    expect(screen.queryByTestId('opportunity-limits')).not.toBeInTheDocument();
    expect(asked()).toBe(false);
  });
});
