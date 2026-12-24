import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { capitalLeftDetail, capitalLeftList } from '@pb/contracts';
import type { CapitalLeftDetail, CapitalLeftList, Principal } from '@pb/contracts';
import { setCredential } from '../../app/session.js';
import { MISSING } from '../../lib/format.js';
import { failing, mockApi, ok } from '../../test/api-mock.js';
import type { MockRoutes } from '../../test/api-mock.js';
import { bookTaxonomy } from '../../test/book-api.js';
import { downloadOf, exportRoute, shownTable } from '../../test/downloads.js';
import { vehicleListFixture } from '../../test/fixtures-vehicles-sponsors.js';
import { rolePrincipal, sentPosts, sentRequests } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { differences } from '../../test/same-table.js';
import { standInBook } from '../book/test-api.js';
import { VehicleCapitalLeft } from './CapitalLeft.js';
import { VehiclesPage } from './Vehicles.js';
import { LEFT, OPEN_ROW, leftDetail, leftList, leftRow } from './capital-left-fixtures.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

const LIST = '/api/v1/capital-left';
const ONE = `${LIST}/${LEFT.vehicle}`;
const NAME = 'Sample Beach Co-Invest I';

function mock(routes: MockRoutes, roles: Principal['roles']): void {
  const book = standInBook();
  mockApi(
    {
      '/api/v1/auth/me': ok(rolePrincipal(roles)),
      '/api/v1/taxonomy': ok(bookTaxonomy()),
      '/api/v1/vehicles': ok(vehicleListFixture()),
      '/api/v1/exports': exportRoute,
      ...routes,
    },
    (url, method, body) => book.answer(method, url.pathname + url.search, body),
  );
}

const said = vi.fn<(tone: string, words: string) => void>();
function openVehicle(
  over: Partial<CapitalLeftDetail> = {},
  { routes, roles = ['operations'] }: { routes?: MockRoutes; roles?: Principal['roles'] } = {},
): void {
  mock({ [ONE]: ok(leftDetail(over)), ...routes }, roles);
  renderWithQuery(<VehicleCapitalLeft vehicle={{ id: LEFT.vehicle, name: NAME }} onSaid={said} />);
}
const lines = async (): Promise<HTMLElement> =>
  screen.findByRole('list', { name: 'How what is left is worked out' });
const tile = (label: string): HTMLElement =>
  within(screen.getByTestId('capital-left-tiles')).getByRole('group', { name: label });
const lineOf = (within_: HTMLElement, label: string): HTMLElement =>
  within(within_).getAllByText(label)[0]!.closest('li')!;

beforeEach(() => {
  setCredential('ops.one');
  said.mockClear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the fixtures', () => {
  it('are what the API answers', () => {
    expect(() => capitalLeftDetail.parse(leftDetail())).not.toThrow();
    expect(() => capitalLeftList.parse(leftList())).not.toThrow();
  });
});

describe('what a vehicle has left to invest, on its page', () => {
  it('is said with what comes off it, line by line', async () => {
    openVehicle();
    const list = await lines();
    expect(tile('Left to invest')).toHaveTextContent('$126.5M63.2% of what its clients committed');
    expect(tile('Invested and promised')).toHaveTextContent('$68.5M');
    expect(tile('Reserve')).toHaveTextContent('$5.0MKept since Jan 1, 2025');
    expect(tile('New investments until')).toHaveTextContent('Dec 31, 2027');
    expect(
      [...list.children].map((li) => (li.querySelector('.pb-left-line')?.textContent ?? '').trim()),
    ).toEqual([
      'Committed by its clients2 clients$200.0M',
      'Paid in3 investments and 1 commitment-$38.0M',
      'Fees and expenses1 investment-$20,000',
      'Came back and may be called again1 investment+$2.0M',
      'Still to be paid1 investment and 1 commitment-$9.5M',
      'Committed, and payments not on record1 investment, counted whole-$15.0M',
      'Deals agreed and not closed1 deal-$8.0M',
      'ReserveSince Jan 1, 2025: Follow-on for Trial Cedar Holdings-$5.0M',
      'Left to invest$126.5M',
    ]);
    expect(screen.queryByTestId('capital-left-missing')).not.toBeInTheDocument();
  });

  it('opens each line to what it is made of, with a way to each', async () => {
    openVehicle();
    const paid = lineOf(await lines(), 'Paid in');
    const parts = within(paid).getByRole('list', { name: 'Paid in' });
    expect(parts).not.toBeVisible();
    await userEvent.click(within(paid).getByText('Paid in'));
    expect(parts).toBeVisible();
    expect(
      within(parts)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([
      'Example Growth Partners IVCommitment of $25.0M$18,000,000',
      'Trial Cedar HoldingsSB-001$10,000,000',
      'Trial Moss BakerySB-004, sold$6,000,000',
      'Trial Oak DiagnosticsSB-003, from a stated total$4,000,000',
    ]);
    expect(within(parts).getByRole('link', { name: 'Trial Cedar Holdings' })).toHaveAttribute(
      'href',
      `/portfolio/${LEFT.cedar}`,
    );
  });

  it('has no figure while what its clients committed is not on record, and asks for it', async () => {
    openVehicle({ ...leftRow(OPEN_ROW), clients: [] });
    const missing = await screen.findByTestId('capital-left-missing');
    expect(tile('Left to invest')).toHaveTextContent(`${MISSING}What is missing stands below`);
    expect(missing).toHaveTextContent('What its clients committed is not on record.');
    expect(missing).toHaveTextContent('What was paid for 1 of its holdings is not on record.');
    expect(
      within(missing).getByRole('link', { name: 'What is missing, investment by investment' }),
    ).toHaveAttribute('href', '/data/missing');
    await userEvent.click(
      await within(missing).findByRole('button', { name: 'Add what a client committed' }),
    );
    const panel = await screen.findByRole('dialog', { name: 'Add what a client committed' });
    expect(within(panel).getByRole('combobox', { name: 'Client' })).toBeInTheDocument();
    // The page has settled which vehicle it is.
    expect(within(panel).queryByRole('combobox', { name: 'Vehicle' })).not.toBeInTheDocument();
    expect(panel).toHaveTextContent(NAME);
  });

  it('sets a reserve with a day and a reason, and puts one right', async () => {
    openVehicle();
    await lines();
    await userEvent.click(await screen.findByRole('button', { name: 'Set a reserve' }));
    const panel = await screen.findByRole('dialog', { name: 'Set a reserve' });
    fireEvent.change(within(panel).getByLabelText('Kept from', { exact: false }), {
      target: { value: '2026-12-31' },
    });
    await userEvent.type(within(panel).getByRole('textbox', { name: 'Reserve' }), '6,000,000');
    await userEvent.type(within(panel).getByRole('textbox', { name: 'Reason' }), 'Costs');
    await userEvent.click(within(panel).getByRole('button', { name: 'Set a reserve' }));
    await waitFor(() => expect(said).toHaveBeenCalledWith('good', expect.any(String)));
    const [path, body] = sentPosts().at(-1)!;
    expect(path).toBe('/api/v1/book/entries');
    expect(body).toMatchObject({
      kind: 'reserve',
      values: { vehicle: NAME, asOf: '2026-12-31', reserve: '6000000', reason: 'Costs' },
    });
    const kept = lineOf(await lines(), 'Reserve');
    await userEvent.click(within(kept).getByText('Reserve'));
    expect(
      within(kept).getByRole('button', { name: 'Edit the reserve from Jan 1, 2025' }),
    ).toBeVisible();
  });

  it('says what stands beside it: one client alone, and a deal without a vehicle', async () => {
    openVehicle({
      outside: [
        {
          id: LEFT.clientCommitment,
          fund: { id: LEFT.fund, name: 'Sample Harvest Fund II' },
          amount: '10000000.00',
          client: { id: LEFT.clientOne, name: 'Example Pension Plan' },
        },
      ],
      unplacedDeals: [{ id: LEFT.deal, name: 'Project Trial Elm', stage: 'Closing' }],
    });
    await lines();
    const card = screen.getByTestId('vehicle-capital-left');
    expect(card).toHaveTextContent('$10.0M to Sample Harvest Fund II for Example Pension Plan');
    expect(card).toHaveTextContent(
      'Project Trial Elm (closing) is agreed and names no vehicle yet',
    );
    expect(card).toHaveTextContent('what was called from its clients');
  });

  it('is there for those who read every client alone, and asked for nobody else', async () => {
    for (const roles of [['viewer'], ['ir'], ['admin']] as Principal['roles'][]) {
      openVehicle({}, { roles });
      await waitFor(() =>
        expect(sentRequests().some(([url]) => url === '/api/v1/auth/me')).toBe(true),
      );
      expect(screen.queryByTestId('vehicle-capital-left')).not.toBeInTheDocument();
      expect(sentRequests().filter(([url]) => url.startsWith(LIST))).toEqual([]);
      cleanup();
    }
    // An auditor reads it and enters nothing.
    openVehicle({}, { roles: ['auditor'] });
    await lines();
    expect(screen.queryByRole('button', { name: 'Set a reserve' })).not.toBeInTheDocument();
  });

  it('says when it could not be read, in its own place', async () => {
    openVehicle({}, { routes: { [ONE]: failing(501, ONE) } });
    expect(await screen.findByTestId('vehicle-capital-left')).toHaveTextContent('Left to invest');
    await waitFor(() =>
      expect(screen.getByTestId('vehicle-capital-left')).toHaveTextContent(
        /What is left to invest/,
      ),
    );
  });
});

describe('what every vehicle has left to invest, under their list', () => {
  const open = (list: CapitalLeftList = leftList(), roles: Principal['roles'] = ['deal_team']) => {
    mock({ [LIST]: ok(list) }, roles);
    renderWithQuery(<VehiclesPage />);
  };
  const cellsOf = (row: HTMLElement): (string | null)[] =>
    [...row.querySelectorAll('th, td')].map((cell) => cell.textContent);

  it('is one row for each, with why there is no figure where there is none', async () => {
    open();
    const table = await screen.findByRole('table', { name: 'Left to invest, by vehicle' });
    const [, one, other] = within(table).getAllByRole('row');
    expect(cellsOf(one!)).toEqual([
      NAME,
      '$126.5M63.2%',
      '$200.0M',
      '$68.5M',
      '$5.0M',
      'Dec 31, 2027',
    ]);
    expect(cellsOf(other!)).toEqual([
      'Trial Beach Primary Program',
      `${MISSING} What its clients committed is not on record. What was paid for 1 of its holdings is not on record.`,
      `${MISSING} What its clients committed is not on record.`,
      `${MISSING} What was paid for 1 of its holdings is not on record.`,
      `${MISSING} No reserve is on record.`,
      `${MISSING} The end of its investment period is not on record`,
    ]);
    expect(within(table).getByRole('link', { name: NAME })).toHaveAttribute(
      'href',
      `/portfolio/vehicles/${LEFT.vehicle}`,
    );
  });

  it('is in its file as on the page, with what is missing of each', async () => {
    open();
    await screen.findByRole('table', { name: 'Left to invest, by vehicle' });
    const { file } = await downloadOf('Left to invest');
    expect(differences(shownTable('Left to invest, by vehicle'), file)).toEqual([]);
    expect(file.rows.map((row) => row.at(-1)?.text)).toEqual([
      '',
      'What its clients committed is not on record. What was paid for 1 of its holdings is not on record.',
    ]);
  });

  it('says that an investment period has ended, and which deals name no vehicle', async () => {
    open(
      leftList({
        items: [leftRow({ investmentPeriodEnd: '2024-12-31' })],
        unplacedDeals: [{ id: LEFT.deal, name: 'Project Trial Elm', stage: 'Approved' }],
      }),
    );
    const table = await screen.findByRole('table', { name: 'Left to invest, by vehicle' });
    expect(cellsOf(within(table).getAllByRole('row')[1]!).at(-1)).toBe('Dec 31, 2024It has ended');
    expect(screen.getByTestId('vehicles-capital-left')).toHaveTextContent(
      'Project Trial Elm (approved) is agreed and names no vehicle yet',
    );
  });

  it('is not asked for by one who does not read every client', async () => {
    open(leftList(), ['viewer']);
    await screen.findByRole('table', { name: 'Vehicles' });
    await waitFor(() =>
      expect(sentRequests().some(([url]) => url === '/api/v1/auth/me')).toBe(true),
    );
    expect(screen.queryByTestId('vehicles-capital-left')).not.toBeInTheDocument();
    expect(sentRequests().filter(([url]) => url.startsWith(LIST))).toEqual([]);
  });
});
