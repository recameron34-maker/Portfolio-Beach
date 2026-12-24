import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { LimitList, LimitOnRecord, Principal } from '@pb/contracts';
import { setCredential } from '../../app/session.js';
import { TablesOf } from '../../components/DownloadTable.js';
import { clearTaxonomyLabels, MISSING, registerTaxonomyLabels } from '../../lib/format.js';
import { failing, mockApi, ok } from '../../test/api-mock.js';
import type { MockRoutes } from '../../test/api-mock.js';
import { bookTaxonomy } from '../../test/book-api.js';
import { everyFile, exportRoute } from '../../test/downloads.js';
import { rolePrincipal, sentPosts, sentRequests } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { standInBook } from '../book/test-api.js';
import { ExposureLimits, LimitsToWatch } from './ExposureLimits.js';
import {
  CLIENT,
  LIMIT,
  VEHICLE,
  fundLimit,
  limitLine,
  limitListOf,
  limitRow,
  sectorLimit,
  sponsorLimit,
} from './limit-fixtures.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMockWithSearch(),
);

const LIMITS = '/api/v1/limits';
const said = vi.fn<(tone: string, words: string) => void>();

function mock(routes: MockRoutes, roles: Principal['roles']): void {
  const book = standInBook();
  mockApi(
    {
      '/api/v1/auth/me': ok(rolePrincipal(roles)),
      '/api/v1/taxonomy': ok(bookTaxonomy()),
      '/api/v1/exports': exportRoute,
      ...routes,
    },
    (url, method, body) => book.answer(method, url.pathname + url.search, body),
  );
}
const pathOf = ({ kind, id }: LimitOnRecord['holder']): string => `${LIMITS}?${kind}Id=${id}`;
function open(
  list: LimitList = limitListOf(),
  {
    holder = VEHICLE,
    roles = ['operations'],
    routes,
  }: { holder?: LimitOnRecord['holder']; roles?: Principal['roles']; routes?: MockRoutes } = {},
): void {
  mock({ [pathOf(holder)]: ok(list), ...routes }, roles);
  renderWithQuery(
    <TablesOf id={holder.id} name={holder.name}>
      <ExposureLimits holder={holder} onSaid={said} />
    </TablesOf>,
  );
}
const card = (kind: 'vehicle' | 'client' = 'vehicle'): HTMLElement =>
  screen.getByTestId(`${kind}-limits`);
const rows = async (label = 'Limits'): Promise<HTMLElement[]> =>
  within(await screen.findByRole('table', { name: label }))
    .getAllByRole('row')
    .slice(1);
const cellsOf = (row: HTMLElement): string[] =>
  [...row.querySelectorAll('td')].map((cell) => (cell.textContent ?? '').trim());

beforeEach(() => {
  setCredential('ops.one');
  registerTaxonomyLabels(bookTaxonomy().domains.flatMap(({ terms }) => terms));
  said.mockClear();
});
afterEach(() => {
  cleanup();
  clearTaxonomyLabels();
  vi.restoreAllMocks();
});

describe('the limits of a vehicle, on its page', () => {
  it('stand one in a row, each at the line that is fullest, with the room it leaves', async () => {
    open();
    const [company, sponsor, sector, fund] = await rows();
    expect(cellsOf(company!).slice(0, 5)).toEqual([
      'At most 15.0% in one company$30.0M of the $200.0M committedLimited partnership agreement, page 24, since Jan 1, 2025',
      'Near',
      'Trial Cedar Holdings4 moreTrial Fern Logistics$15.0M7.5%and 3 smaller ones',
      '$27.2M13.6%',
      '$2.8M',
    ]);
    expect(cellsOf(sponsor!).slice(1, 5)).toEqual([
      'Over',
      'Example Growth Partners',
      '$52.0M26.0%',
      '-$2.0M',
    ]);
    expect(cellsOf(sector!).slice(0, 5)).toEqual([
      'At most 35.0% in one sector$70.0M of the $200.0M committedNo document on record, since Jan 1, 2025More with the consent of its committee',
      'Within',
      'Healthcare',
      '$40.0M20.0%',
      '$30.0M',
    ]);
    // Nothing counts against it yet, so all of it is left.
    expect(cellsOf(fund!).slice(1, 5)).toEqual([
      'Within',
      'None yet',
      `${MISSING} Nothing counts against it yet.`,
      '$20.0M',
    ]);
  });

  it('leads to the document that says so, at its page, and to what a line is about', async () => {
    open();
    const [company] = await rows();
    expect(
      within(company!).getByRole('link', { name: 'Limited partnership agreement, page 24' }),
    ).toHaveAttribute('href', `/documents/${LIMIT.document}?page=24`);
    expect(within(company!).getByRole('link', { name: 'Trial Cedar Holdings' })).toHaveAttribute(
      'href',
      `/portfolio/companies/${LIMIT.cedar}`,
    );
  });

  it('is in its file as on the page', async () => {
    open();
    await rows();
    expect(await everyFile()).toEqual({ titles: ['Limits'], wrong: [] });
  });

  it('names what is not on record, with a way to each', async () => {
    open(
      limitListOf([
        limitRow({
          standing: null,
          reason: 'no_amount',
          withoutAmount: [{ kind: 'investment', id: LIMIT.fern, name: 'Trial Fern Logistics' }],
          lines: [limitLine({ standing: null, amount: null, room: null, reason: 'no_amount' })],
          others: 0,
        }),
        sectorLimit(),
      ]),
    );
    const [company] = await rows();
    expect(cellsOf(company!).slice(1, 5)).toEqual([
      'Not knownAn amount that counts is not on record.',
      'Trial Cedar Holdings',
      '$27.2Mat least 13.6%',
      `${MISSING} An amount that counts is not on record.`,
    ]);
    expect(card()).toHaveTextContent(
      'What is not on record is what was paid for or committed to Trial Fern Logistics. More may count than stands here.',
    );
    expect(card()).toHaveTextContent('The sector of Trial Moss Bakery is not on record: $9.0M');
    expect(within(card()).getByRole('link', { name: 'Trial Moss Bakery' })).toHaveAttribute(
      'href',
      `/portfolio/${LIMIT.moss}`,
    );
  });

  it('says that none is on record, assumes none, and has the form that sets one', async () => {
    open(limitListOf([]));
    await screen.findByText('No limit is on record for this vehicle');
    expect(within(card()).queryByRole('table')).not.toBeInTheDocument();
    await userEvent.click(within(card()).getByRole('button', { name: 'Set a limit' }));
    const panel = await screen.findByRole('dialog', { name: 'Set a limit' });
    // The page has settled whose limit it is, and a limit is of one alone.
    expect(within(panel).queryByRole('combobox', { name: 'Vehicle' })).not.toBeInTheDocument();
    expect(within(panel).queryByRole('combobox', { name: 'Client' })).not.toBeInTheDocument();
    await userEvent.click(within(panel).getByRole('combobox', { name: 'Limit on' }));
    await userEvent.click(await screen.findByRole('option', { name: 'One company' }));
    await userEvent.type(within(panel).getByRole('textbox', { name: 'At most' }), '15%');
    fireEvent.change(within(panel).getByLabelText('Applies from', { exact: false }), {
      target: { value: '2025-01-01' },
    });
    await userEvent.type(within(panel).getByRole('textbox', { name: 'Document' }), 'Side letter');
    await userEvent.type(within(panel).getByRole('textbox', { name: 'Page' }), '3');
    await userEvent.click(within(panel).getByRole('button', { name: 'Set a limit' }));
    await waitFor(() => expect(said).toHaveBeenCalledWith('good', expect.any(String)));
    const [path, body] = sentPosts().at(-1)!;
    expect(path).toBe('/api/v1/book/entries');
    expect(body).toMatchObject({
      kind: 'limit',
      values: {
        vehicle: VEHICLE.name,
        asOf: '2025-01-01',
        document: 'Side letter',
        page: '3',
      },
    });
  });

  it('keeps beside them what ended and what is still to come', async () => {
    open(
      limitListOf([limitRow()], {
        ended: [sponsorLimit({ limit: '1', asOf: '2024-01-01' })],
        later: [fundLimit({ limit: '0.2', asOf: '2027-01-01' })],
      }),
    );
    await rows();
    const aside = screen.getByRole('list', { name: 'Limits not in force' });
    // Its day is said once, with what applies from it.
    expect(
      within(aside)
        .getAllByRole('listitem')
        .map((li) => li.querySelector('.pb-left-part')?.textContent),
    ).toEqual([
      'From Jan 1, 2027: 20.0% at most in one fundNo document on record',
      'No limit on one sponsor since Jan 1, 2024Limited partnership agreement, page 24',
    ]);
  });

  it('is there for those who read every client alone, and changed by those who enter records', async () => {
    open(limitListOf(), { roles: ['viewer'] });
    await waitFor(() =>
      expect(sentRequests().some(([url]) => url === '/api/v1/auth/me')).toBe(true),
    );
    expect(screen.queryByTestId('vehicle-limits')).not.toBeInTheDocument();
    expect(sentRequests().filter(([url]) => url.startsWith(LIMITS))).toEqual([]);
    cleanup();
    open(limitListOf(), { roles: ['auditor'] });
    await rows();
    expect(screen.queryByRole('button', { name: 'Set a limit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Edit/ })).not.toBeInTheDocument();
    cleanup();
    open();
    await rows();
    expect(
      await screen.findByRole('button', {
        name: 'Edit: At most 15.0% in one company, since Jan 1, 2025',
      }),
    ).toBeVisible();
  });

  it('says when they could not be read, in their own place', async () => {
    open(limitListOf(), { routes: { [pathOf(VEHICLE)]: failing(501, LIMITS) } });
    await waitFor(() => expect(card()).toHaveTextContent(/The limits/));
  });
});

describe('the limits of a client, on its page', () => {
  it('are there for whoever may open it, and say what of a vehicle counts for it', async () => {
    const vehicle = { id: LIMIT.otherVehicle, name: 'Sample Beach Co-Invest II' };
    open(
      limitListOf([
        limitRow({
          holder: CLIENT,
          standing: null,
          reason: 'no_amount',
          withoutShare: [vehicle],
        }),
      ]),
      { holder: CLIENT, roles: ['investor_relations'] },
    );
    await rows();
    expect(card('client')).toHaveTextContent(
      'Its share of Sample Beach Co-Invest II is not on record, so nothing says what it has of what is held there.',
    );
    expect(card('client')).toHaveTextContent('Of what a vehicle holds, the share of this client');
    expect(await everyFile()).toEqual({ titles: ['Limits'], wrong: [] });
  });

  it('say that none is on record', async () => {
    open(limitListOf([]), { holder: CLIENT, roles: ['investor_relations'] });
    expect(await screen.findByText('No limit is on record for this client')).toBeVisible();
  });
});

describe('the limits on the watchlist', () => {
  const watch = (list: LimitList, roles: Principal['roles'] = ['operations']): void => {
    mock({ [LIMITS]: ok(list) }, roles);
    renderWithQuery(<LimitsToWatch />);
  };

  it('are the ones near or over and the ones nobody can tell, with whose they are', async () => {
    watch(
      limitListOf([
        limitRow(),
        sponsorLimit(),
        sectorLimit(),
        limitRow({ id: LIMIT.fund, holder: CLIENT, standing: null, reason: 'no_amount' }),
      ]),
    );
    const found = await rows('Limits near or over');
    expect(found.map((row) => cellsOf(row)[0])).toEqual([VEHICLE.name, VEHICLE.name, CLIENT.name]);
    expect(within(found[0]!).getByRole('link', { name: VEHICLE.name })).toHaveAttribute(
      'href',
      `/portfolio/vehicles/${LIMIT.vehicle}`,
    );
    expect(within(found[2]!).getByRole('link', { name: CLIENT.name })).toHaveAttribute(
      'href',
      `/reporting/clients/${LIMIT.client}`,
    );
    expect(screen.getByTestId('watchlist-limits')).toHaveTextContent('3 of 4 limits');
    expect(await everyFile()).toEqual({ titles: ['Limits near or over'], wrong: [] });
  });

  it('stand by how pressing they are, and otherwise as the list has them', async () => {
    watch(
      limitListOf([
        limitRow({ id: LIMIT.fund, holder: CLIENT, standing: null, reason: 'no_amount' }),
        limitRow({ standing: 'near' }),
        sectorLimit(),
        sponsorLimit({ standing: 'over' }),
      ]),
    );
    const found = await rows('Limits near or over');
    expect(found.map((row) => cellsOf(row)[2])).toEqual([
      'Over',
      'Near',
      'Not knownAn amount that counts is not on record.',
    ]);
  });

  it('say that none is near, and from where one would be', async () => {
    watch(limitListOf([sectorLimit(), fundLimit()]));
    expect(await screen.findByTestId('watchlist-limits')).toHaveTextContent(
      'None of the 2 limits on record is near or over. Near is from 90.0% of what a limit allows.',
    );
  });

  it('say that none is on record to who reads every client, and nothing to who may not know', async () => {
    watch(limitListOf([]));
    expect(await screen.findByTestId('watchlist-limits')).toHaveTextContent(
      'No limit is on record',
    );
    cleanup();
    watch(limitListOf([]), ['viewer']);
    await waitFor(() => expect(sentRequests().some(([url]) => url === LIMITS)).toBe(true));
    expect(screen.queryByTestId('watchlist-limits')).not.toBeInTheDocument();
  });
});
