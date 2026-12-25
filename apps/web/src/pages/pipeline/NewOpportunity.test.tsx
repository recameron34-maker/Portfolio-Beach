import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, ok } from '../../test/api-mock.js';
import type { MockRoutes } from '../../test/api-mock.js';
import {
  OPP_ID,
  opportunityDetailFixture,
  PIPE_PATHS,
  taxonomyFixture,
} from '../../test/fixtures-pipeline.js';
import { refusalFixture, rolePrincipal, sentPosts } from '../../test/fixtures-valuations.js';
import {
  sponsorDetailFixture,
  sponsorPageFixture,
  VS_ID,
} from '../../test/fixtures-vehicles-sponsors.js';
import { renderWithQuery } from '../../test/render.js';
import { navigate } from '../../test/router-mock.js';
import { NewOpportunityPage } from './NewOpportunity.js';

const env = vi.hoisted(() => ({ privateMode: false }));
vi.mock('../../app/env.js', () => ({
  previewMode: true,
  get privateMode() {
    return env.privateMode;
  },
}));
vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

const TIMEOUT = { timeout: 15_000 };
const SPONSOR = `/api/v1/sponsors/${VS_ID.sponsorKelpwood}`;

function routes(roles: Parameters<typeof rolePrincipal>[0], extra: MockRoutes = {}): MockRoutes {
  return {
    [PIPE_PATHS.me]: ok(rolePrincipal(roles)),
    [PIPE_PATHS.taxonomy]: ok(taxonomyFixture()),
    [PIPE_PATHS.sponsors]: ok(sponsorPageFixture()),
    [SPONSOR]: ok(sponsorDetailFixture()),
    [PIPE_PATHS.create]: ok(opportunityDetailFixture({ id: OPP_ID.sourced, stage: 'Sourced' })),
    ...extra,
  };
}

async function pick(name: string | RegExp, option: string): Promise<void> {
  // A picker that fills from another choice is offered once its options have arrived.
  const box = screen.getByRole('combobox', { name });
  await waitFor(() => expect(box).toBeEnabled());
  await userEvent.click(box);
  await userEvent.click(await screen.findByRole('option', { name: option }, TIMEOUT));
}

describe('new opportunity form', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    navigate.mockClear();
    env.privateMode = false;
  });

  it('logs an opportunity for the deal team and opens its page', async () => {
    mockApi(routes(['deal_team']));
    renderWithQuery(<NewOpportunityPage />);
    const form = await screen.findByTestId('new-opportunity-form');
    expect(screen.getByRole('heading', { level: 1, name: 'New opportunity' })).toBeInTheDocument();
    await userEvent.type(within(form).getByLabelText(/Deal name/), 'Project Dune');
    await userEvent.type(within(form).getByLabelText(/Company name/), 'Dune Logistics Holdings');
    await pick(/Sponsor$/, 'Kelpwood Capital Partners');
    // The fund picker fills from the chosen sponsor's funds.
    await pick(/Sponsor fund/, 'Kelpwood Fund I');
    await pick(/Deal type/, 'Co-investment (equity)');
    await pick(/Sector/, 'Industrials');
    fireEvent.change(within(form).getByLabelText(/Received date/), {
      target: { value: '2025-03-10' },
    });
    await userEvent.type(within(form).getByLabelText(/Target commitment/), '15000000.00');
    expect(form).toHaveTextContent('Reads as $15.0M.');
    await userEvent.type(within(form).getByLabelText(/Source/), 'Sponsor introduction');
    await userEvent.click(within(form).getByRole('button', { name: 'Log opportunity' }));
    expect(await screen.findByText(/Project Dune logged at Sourced/)).toBeInTheDocument();
    expect(sentPosts()).toEqual([
      [
        PIPE_PATHS.create,
        {
          name: 'Project Dune',
          companyName: 'Dune Logistics Holdings',
          sponsorId: VS_ID.sponsorKelpwood,
          sponsorFundId: VS_ID.fundOne,
          dealType: 'deal_type.co_invest_equity',
          sector: 'sector.industrials',
          receivedDate: '2025-03-10',
          targetCommitment: '15000000.00',
          source: 'Sponsor introduction',
        },
      ],
    ]);
    expect(navigate).toHaveBeenCalledWith({ to: '/pipeline/$id', params: { id: OPP_ID.sourced } });
  }, 30_000);

  it('takes a deal in another currency, and says every amount in it', async () => {
    mockApi(routes(['deal_team']));
    renderWithQuery(<NewOpportunityPage />);
    const form = await screen.findByTestId('new-opportunity-form');
    expect(within(form).getByLabelText('Target commitment (dollars)')).toBeInTheDocument();
    await userEvent.type(within(form).getByLabelText(/Deal name/), 'Project Dune');
    await userEvent.type(within(form).getByLabelText(/Company name/), 'Dune Logistics Holdings');
    await pick(/Sponsor$/, 'Kelpwood Capital Partners');
    await pick(/Deal type/, 'Co-investment (equity)');
    fireEvent.change(within(form).getByLabelText(/Received date/), {
      target: { value: '2025-03-10' },
    });
    const currency = within(form).getByRole('combobox', { name: /Currency/ });
    expect(currency).toHaveValue('USD');
    await userEvent.clear(currency);
    await userEvent.type(currency, 'eu');
    await userEvent.type(within(form).getByLabelText(/Target commitment/), '15000000');
    await userEvent.click(within(form).getByRole('button', { name: 'Log opportunity' }));
    expect(form).toHaveTextContent('Type the three-letter code, such as USD.');
    expect(sentPosts()).toEqual([]);
    await userEvent.type(currency, 'r');
    await userEvent.tab();
    expect(currency).toHaveValue('EUR');
    expect(within(form).getByLabelText('Target commitment (EUR)')).toBeInTheDocument();
    expect(form).toHaveTextContent('Reads as EUR 15.0M.');
    await userEvent.click(within(form).getByText(/^What is offered/));
    await userEvent.type(within(form).getByLabelText('Offered to us (EUR)'), '20000000');
    expect(form).toHaveTextContent('Reads as EUR 20.0M.');
    await userEvent.click(within(form).getByRole('button', { name: 'Log opportunity' }));
    expect(await screen.findByText(/Project Dune logged at Sourced/)).toBeInTheDocument();
    expect(sentPosts()).toEqual([
      [
        PIPE_PATHS.create,
        expect.objectContaining({
          currency: 'EUR',
          targetCommitment: '15000000',
          offeredAmount: '20000000',
        }),
      ],
    ]);
  }, 30_000);

  it('brings in a deal at the stage it stands at, and one that was passed with why', async () => {
    mockApi(
      routes(['deal_team'], {
        [PIPE_PATHS.create]: ok(opportunityDetailFixture({ id: OPP_ID.sourced, stage: 'Passed' })),
      }),
    );
    renderWithQuery(<NewOpportunityPage />);
    const form = await screen.findByTestId('new-opportunity-form');
    expect(form).toHaveTextContent('Starts at Sourced.');
    expect(within(form).queryByLabelText(/Note|Why it was passed/)).toBeNull();
    await userEvent.click(within(form).getByRole('combobox', { name: /Stage/ }));
    const offered = await screen.findAllByRole('option', undefined, TIMEOUT);
    // Approved and after rest on a decision made here, so none of them is offered.
    expect(offered.map((one) => one.textContent)).toEqual([
      'Sourced',
      'Screening',
      'Prescreen',
      'Diligence',
      'IC',
      'Passed',
    ]);
    await userEvent.click(screen.getByRole('option', { name: 'Diligence' }));
    expect(form).toHaveTextContent('Starts at Diligence, with the standard diligence tasks');
    await pick(/Stage/, 'Passed');
    // Nothing is said for whoever says nothing: no reason of the list is given to it.
    expect(form).toHaveTextContent(
      'Stands under Decisions as passed, with no reason until somebody gives one.',
    );
    expect(form).not.toHaveTextContent(/pass log|the reason Other/);
    await userEvent.type(within(form).getByLabelText(/Deal name/), 'Project Dune');
    await userEvent.type(within(form).getByLabelText(/Company name/), 'Dune Logistics');
    await pick(/Sponsor$/, 'Kelpwood Capital Partners');
    await pick(/Deal type/, 'Co-investment (equity)');
    fireEvent.change(within(form).getByLabelText(/Received date/), {
      target: { value: '2025-03-10' },
    });
    await userEvent.type(within(form).getByLabelText(/Why it was passed/), 'Price above our range');
    expect(form).toHaveTextContent(
      'Stands under Decisions as passed, with these words as its reason.',
    );
    await userEvent.click(within(form).getByRole('button', { name: 'Log opportunity' }));
    expect(await screen.findByText(/logged at Passed/)).toBeInTheDocument();
    expect(sentPosts().map(([, body]) => body)).toEqual([
      expect.objectContaining({ stage: 'Passed', note: 'Price above our range' }),
    ]);
  }, 30_000);

  it('asks for the fund and for no company when the deal is a commitment to a fund', async () => {
    mockApi(routes(['deal_team']));
    renderWithQuery(<NewOpportunityPage />);
    const form = await screen.findByTestId('new-opportunity-form');
    await userEvent.type(within(form).getByLabelText(/Deal name/), 'Kelpwood re-up');
    await pick(/Deal type/, 'Fund commitment');
    expect(within(form).queryByLabelText(/Company name/)).toBeNull();
    await pick(/Sponsor$/, 'Kelpwood Capital Partners');
    expect(form).toHaveTextContent(
      'The fund this commitment is to. It can wait, and the closing opens only once it is named.',
    );
    fireEvent.change(within(form).getByLabelText(/Received date/), {
      target: { value: '2025-03-10' },
    });
    const log = (): Promise<void> =>
      userEvent.click(within(form).getByRole('button', { name: 'Log opportunity' }));
    // Not yet named, the deal goes by its own name; named, by the fund's.
    await log();
    await waitFor(() => expect(sentPosts()).toHaveLength(1));
    await pick(/Sponsor fund/, 'Kelpwood Fund I');
    await log();
    await waitFor(() => expect(sentPosts()).toHaveLength(2));
    expect(sentPosts().map(([, body]) => body)).toEqual([
      {
        name: 'Kelpwood re-up',
        companyName: 'Kelpwood re-up',
        sponsorId: VS_ID.sponsorKelpwood,
        dealType: 'deal_type.primary_fund',
        receivedDate: '2025-03-10',
      },
      {
        name: 'Kelpwood re-up',
        companyName: 'Kelpwood Fund I',
        sponsorId: VS_ID.sponsorKelpwood,
        sponsorFundId: VS_ID.fundOne,
        dealType: 'deal_type.primary_fund',
        receivedDate: '2025-03-10',
      },
    ]);
  }, 30_000);

  it('offers no direct loan in the private portal: the team makes none', async () => {
    env.privateMode = true;
    mockApi(routes(['deal_team']));
    renderWithQuery(<NewOpportunityPage />);
    await screen.findByTestId('new-opportunity-form');
    await userEvent.click(screen.getByRole('combobox', { name: /Deal type/ }));
    await screen.findByRole('option', { name: 'Fund commitment' }, TIMEOUT);
    expect(screen.queryByRole('option', { name: 'Direct loan' })).toBeNull();
  });

  it('refuses to send an incomplete or malformed form and says what is missing', async () => {
    mockApi(routes(['deal_team']));
    renderWithQuery(<NewOpportunityPage />);
    const form = await screen.findByTestId('new-opportunity-form');
    await userEvent.type(within(form).getByLabelText(/Target commitment/), '1,5');
    await userEvent.click(within(form).getByRole('button', { name: 'Log opportunity' }));
    expect(await screen.findByText('Give the deal a name.')).toBeInTheDocument();
    expect(form).toHaveTextContent('Name the company.');
    expect(form).toHaveTextContent('Choose the sponsor.');
    expect(form).toHaveTextContent('Choose the deal type.');
    expect(form).toHaveTextContent('Give the date the deal reached us.');
    expect(form).toHaveTextContent('Use digits with an optional decimal point, above zero');
    expect(sentPosts()).toEqual([]);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('goes to the first field that holds it back, after each try', async () => {
    mockApi(routes(['deal_team']));
    renderWithQuery(<NewOpportunityPage />);
    const form = await screen.findByRole('form', { name: 'New opportunity' });
    // The button stands at the foot of a long form, out of sight of what it waits for.
    const send = within(form).getByRole('button', { name: 'Log opportunity' });
    await userEvent.click(send);
    const name = within(form).getByRole('textbox', { name: /^Deal name/ });
    expect(name).toHaveFocus();
    await userEvent.type(name, 'Project Example');
    await userEvent.click(send);
    expect(within(form).getByRole('combobox', { name: /^Deal type/ })).toHaveFocus();
  });

  it('unfolds the terms when one of them holds the form back, until the person folds them again', async () => {
    mockApi(routes(['deal_team']));
    renderWithQuery(<NewOpportunityPage />);
    const offer = await screen.findByTestId<HTMLDetailsElement>('new-opportunity-offer');
    const fold = (): Promise<void> => userEvent.click(within(offer).getByText(/^What is offered/));
    const fee = within(offer).getByLabelText(/Fee offered/);
    await fold();
    await userEvent.type(fee, 'one');
    await fold();
    expect(offer.open).toBe(false);
    await userEvent.click(screen.getByRole('button', { name: 'Log opportunity' }));
    expect(offer.open).toBe(true);
    expect(offer).toHaveTextContent('Use a percentage from 0 to 100, such as 1.25.');
    expect(sentPosts()).toEqual([]);
    await fold();
    expect(offer.open).toBe(true);
    // Put right, it does not shut under the hands of whoever is typing in it.
    await userEvent.clear(fee);
    await userEvent.type(fee, '1.25');
    expect(offer.open).toBe(true);
    await fold();
    expect(offer.open).toBe(false);
  });

  it('shows the form read only to other roles and names the role it needs', async () => {
    mockApi(routes(['operations']));
    renderWithQuery(<NewOpportunityPage />);
    const button = await screen.findByRole('button', { name: 'Log opportunity' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('title', 'Needs deal team');
    expect(screen.getByTestId('new-opportunity-blocked')).toHaveTextContent('Needs deal team.');
  });

  it('reports a refusal from the API in the status region and stays on the page', async () => {
    mockApi(
      routes(['deal_team'], {
        [PIPE_PATHS.create]: {
          status: 403,
          body: refusalFixture(403, 'opportunity: create requires one of: deal_team'),
        },
      }),
    );
    renderWithQuery(<NewOpportunityPage />);
    const form = await screen.findByTestId('new-opportunity-form');
    await userEvent.type(within(form).getByLabelText(/Deal name/), 'Project Dune');
    await userEvent.type(within(form).getByLabelText(/Company name/), 'Dune Logistics');
    await pick(/Sponsor$/, 'Kelpwood Capital Partners');
    await pick(/Deal type/, 'Direct loan');
    fireEvent.change(within(form).getByLabelText(/Received date/), {
      target: { value: '2025-03-10' },
    });
    await userEvent.click(within(form).getByRole('button', { name: 'Log opportunity' }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'New opportunity: Your role cannot do this. Create requires one of: deal_team',
    );
    expect(navigate).not.toHaveBeenCalled();
  }, 30_000);
});
