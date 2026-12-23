import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { exposureAgainstRanges } from '@pb/calc';
import userEvent from '@testing-library/user-event';
import { pacingView } from '@pb/contracts';
import type { Principal } from '@pb/contracts';
import { ANALYTICS_TABS } from '../../app/nav.js';
import { labelOf, MISSING } from '../../lib/format.js';
import { failing, mockApi, ok } from '../../test/api-mock.js';
import { mockBookApi } from '../../test/book-api.js';
import { otherButtons } from '../../test/downloads.js';
import { sentPosts } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { PacingTab } from './PacingTab.js';
import { pacingFixture } from './pacing.fixtures.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

const PACING = '/api/v1/analytics/pacing';

const rowOf = (table: HTMLElement, name: string): HTMLElement =>
  within(table).getByRole('rowheader', { name }).closest('tr')!;
const cellsOf = (row: HTMLElement): string[] =>
  within(row)
    .getAllByRole('cell')
    .map((cell) => cell.textContent ?? '');

describe('the Pacing and targets tab (M17, decision 0033)', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('is the second tab of Analytics, and its fixture is an answer of the contract', () => {
    expect(ANALYTICS_TABS.map((tab) => tab.to).indexOf('/analytics/pacing')).toBe(1);
    expect(pacingView.safeParse(pacingFixture()).success).toBe(true);
  });

  it('says once that it shows actuals against plan and no forecast', async () => {
    mockApi({ [PACING]: ok(pacingFixture()) });
    renderWithQuery(<PacingTab />);
    expect(await screen.findByText(/Actuals against plan, not a forecast/)).toBeInTheDocument();
    expect(screen.getAllByText(/not a forecast/)).toHaveLength(1);
    expect(screen.getByText('As of Jun 30, 2025')).toBeInTheDocument();
  });

  it('says which positions are in no share of the held NAV', async () => {
    const { exposure } = pacingFixture();
    mockApi({ [PACING]: ok(pacingFixture({ exposure: { ...exposure, withoutValue: 2 } })) });
    renderWithQuery(<PacingTab />);
    expect(await screen.findByText(/Actuals against plan/)).toHaveTextContent(
      'you may read. 2 active positions have no Locked valuation, so they are in no NAV here.',
    );
  });

  it('sets each vintage beside its plan, with the flag in words and the missing plan as the placeholder', async () => {
    mockApi({ [PACING]: ok(pacingFixture()) });
    renderWithQuery(<PacingTab />);
    const table = await screen.findByRole('table', {
      name: 'Commitments by vintage against plan, Beach Primary Program',
    });
    expect(cellsOf(rowOf(table, '2015'))).toEqual([
      '$56.0M',
      '$50.0M',
      '+$6.0M',
      '112.0%',
      'Over plan',
    ]);
    expect(cellsOf(rowOf(table, '2016'))).toEqual([
      '$31.0M',
      '$40.0M',
      '-$9.0M',
      '77.5%',
      'Under plan',
    ]);
    expect(cellsOf(rowOf(table, '2018')).slice(2)).toEqual(['$0.0M', '100.0%', 'On plan']);
    // A year config leaves out has no plan: the placeholder, never a zero.
    expect(cellsOf(rowOf(table, '2014'))).toEqual([
      '$34.0M',
      MISSING,
      MISSING,
      MISSING,
      'No plan for this year',
    ]);
    // A year planned at zero has a difference and no share.
    expect(cellsOf(rowOf(table, '2020'))).toEqual([
      '$0.0M',
      '$0.0M',
      '$0.0M',
      MISSING,
      'Nothing planned',
    ]);
    // A plan year that has not begun shows its plan and is compared with nothing.
    expect(cellsOf(rowOf(table, '2026'))).toEqual([
      '$0.0M',
      '$50.0M',
      MISSING,
      MISSING,
      'Plan year ahead',
    ]);
    expect(cellsOf(rowOf(table, 'Total to date'))).toEqual([
      '$187.0M',
      '$190.0M',
      '-$3.0M',
      '98.4%',
      'Under plan',
    ]);
    const section = table.closest('section')!;
    expect(section).toHaveTextContent('The total covers the 4 plan years up to this date');
    expect(section).toHaveTextContent(
      '1 commitment of $5.0M is to a fund with no vintage on record and sits in no year.',
    );
    expect(section).toHaveTextContent(
      '2 commitments in another currency than the vehicle are not added.',
    );
  });

  it('counts beside the amount placed by vintage only the commitments that are in it', async () => {
    const view = pacingFixture();
    const [planned, alone] = view.vehicles;
    if (planned === undefined || alone === undefined) throw new Error('two vehicles are expected');
    // Every fund of this one is without a vintage on record: $0.0M in 2 commitments says nothing true.
    const unplaced = {
      ...alone,
      years: [],
      committedAllYears: '0',
      apart: { ...alone.apart, noVintage: { count: 2, amount: '28000000' } },
    };
    mockApi({ [PACING]: ok({ ...view, vehicles: [planned, unplaced] }) });
    renderWithQuery(<PacingTab />);
    const [first, second] = await screen.findAllByTestId('pacing-vehicle');
    // 11 commitments, of which 1 is to a fund with no vintage and 2 are in another currency.
    expect(first).toHaveTextContent('$221.0M in 8 commitments by fund vintage');
    expect(second).toHaveTextContent('No commitment placed by fund vintage');
    expect(second).not.toHaveTextContent('$0.0M');
    expect(second).toHaveTextContent('2 commitments of $28.0M are to funds with no vintage');
  });

  it('says at which exchange rate a commitment in another currency counts, and which has none', async () => {
    const view = pacingFixture();
    const [planned, alone] = view.vehicles;
    if (planned === undefined || alone === undefined) throw new Error('two vehicles are expected');
    const used = (currency: string, dollars: string) => ({
      currency,
      day: '2025-06-30',
      date: '2025-06-27',
      dollars,
    });
    const converted = { count: 1, openAt: [used('EUR', '1.0900000000')] };
    const waiting = {
      count: 0,
      openAt: [],
      ratesMissing: [{ currency: 'GBP', days: ['2025-06-30'] }],
    };
    mockApi({
      [PACING]: ok({
        ...view,
        vehicles: [
          { ...planned, converted },
          {
            ...alone,
            apart: { ...alone.apart, otherCurrency: { count: 1 } },
            converted: waiting,
          },
        ],
      }),
    });
    renderWithQuery(<PacingTab />);
    const [first, second] = await screen.findAllByTestId('pacing-vehicle');
    expect(first).toHaveTextContent(
      'Commitments in another currency are counted at 1.0900 US dollars for 1 EUR on Jun 27, 2025, the last before Jun 30, 2025.',
    );
    expect(second).toHaveTextContent(
      '1 commitment in another currency than the vehicle is not added: no exchange rate for GBP on Jun 30, 2025.',
    );
  });

  it('shows a vehicle with no plan with every plan figure missing and says why', async () => {
    mockApi({ [PACING]: ok(pacingFixture()) });
    renderWithQuery(<PacingTab />);
    const table = await screen.findByRole('table', {
      name: 'Commitments by vintage against plan, Client Gamma Separate Account',
    });
    expect(cellsOf(rowOf(table, '2018'))).toEqual([
      '$14.0M',
      MISSING,
      MISSING,
      MISSING,
      'No plan for this vehicle',
    ]);
    expect(within(table).queryByRole('rowheader', { name: /^Total/ })).not.toBeInTheDocument();
    expect(table.closest('section')).toHaveTextContent(
      'No plan is set for this vehicle, so its commitments are shown alone.',
    );
  });

  describe('the plan on record (decision 0041, D22)', () => {
    /** The first vehicle keeps its plan on record, the second has none. */
    const open = async (roles: Principal['roles']): Promise<HTMLElement[]> => {
      const view = pacingFixture();
      const [first, second] = view.vehicles;
      if (first === undefined || second === undefined) throw new Error('two vehicles are expected');
      mockBookApi({
        roles,
        others: { [PACING]: { ...view, vehicles: [{ ...first, planOnRecord: true }, second] } },
      });
      renderWithQuery(<PacingTab />);
      return screen.findAllByTestId('pacing-vehicle');
    };

    it('is added to a year at a time by the form of the book, on the card of its vehicle', async () => {
      const [first, second] = await open(['operations']);
      expect(within(second!).queryByRole('link', { name: 'Change it under Records' })).toBeNull();
      expect(
        await within(first!).findByRole('link', { name: 'Change it under Records' }),
      ).toHaveAttribute('href', '/data/records/commitment_plan');
      await userEvent.click(within(second!).getByRole('button', { name: 'Add a planned year' }));
      const panel = await screen.findByRole('dialog');
      expect(panel).toHaveTextContent('Client Gamma Separate Account');
      await userEvent.type(within(panel).getByLabelText(/^Year/), '2026');
      await userEvent.type(within(panel).getByLabelText(/^Planned commitments/), '25,000,000');
      await userEvent.click(within(panel).getByRole('button', { name: 'Add a planned year' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(screen.getByTestId('record-status')).toHaveTextContent('Commitment plan added');
      expect(sentPosts().at(-1)?.[1]).toMatchObject({
        kind: 'commitment_plan',
        values: { vehicle: 'Client Gamma Separate Account', year: '2026', planned: '25000000' },
      });
    });

    it('says that a year recorded here takes the place of a plan that is only in config', async () => {
      mockBookApi({ roles: ['operations'], others: { [PACING]: pacingFixture() } });
      renderWithQuery(<PacingTab />);
      const [first] = await screen.findAllByTestId('pacing-vehicle');
      expect(
        await within(first!).findByRole('button', { name: 'Add a planned year' }),
      ).toBeVisible();
      expect(first).toHaveTextContent(
        'This plan comes with the portal. The first year recorded here takes the place of all of it.',
      );
    });

    it('offers nothing to a role that only reads', async () => {
      const [first, second] = await open(['viewer']);
      await new Promise((done) => setTimeout(done, 20));
      for (const card of [first!, second!]) {
        expect(otherButtons(card)).toEqual([]);
        expect(within(card).queryByRole('link')).toBeNull();
      }
    });
  });

  it('sets each share of held NAV beside its range, out of range in words, no range as the placeholder', async () => {
    mockApi({ [PACING]: ok(pacingFixture()) });
    renderWithQuery(<PacingTab />);
    const table = await screen.findByRole('table', { name: 'Sector against target ranges' });
    expect(cellsOf(rowOf(table, 'Energy transition'))).toEqual([
      '$125.1M',
      '30.0%',
      'Up to 25.0%',
      'Above range',
    ]);
    expect(cellsOf(rowOf(table, 'Software'))).toEqual([
      '$23.9M',
      '5.7%',
      '10.0% to 30.0%',
      'Below range',
    ]);
    expect(cellsOf(rowOf(table, 'Financial services')).slice(2)).toEqual([
      'Up to 25.0%',
      'Within range',
    ]);
    expect(cellsOf(rowOf(table, 'Industrials')).slice(2)).toEqual([MISSING, 'No range set']);
    expect(screen.getByTestId('pacing-sector-outside')).toHaveTextContent(
      '2 of 3 sectors with a range are outside it.',
    );
    expect(screen.getByRole('group', { name: 'Share of held NAV by sector' })).toBeInTheDocument();

    const geography = screen.getByRole('table', { name: 'Geography against target ranges' });
    // A range with nothing held is a line of zero, inside a ceiling.
    expect(cellsOf(rowOf(geography, 'Other'))).toEqual([
      '$0.0M',
      '0.0%',
      'Up to 10.0%',
      'Within range',
    ]);
    expect(screen.getByTestId('pacing-geography-outside')).toHaveTextContent(
      'Every geography with a range is inside it.',
    );
    expect(screen.queryByText(/not shown to you/)).not.toBeInTheDocument();
  });

  it('gives a range no verdict that positions with no sector on record could change', async () => {
    /** One cut as the API answers it: the rule's own lines, each with its label. */
    const cut = (
      dimension: 'sector' | 'geography',
      amounts: Parameters<typeof exposureAgainstRanges>[0],
      ranges: Parameters<typeof exposureAgainstRanges>[1],
    ) => {
      const { lines, outOfRange } = exposureAgainstRanges(amounts, ranges);
      return {
        dimension,
        outOfRange,
        unplaced: lines.find((line) => line.key === 'unknown')?.share ?? null,
        lines: lines.map((line) => ({
          ...line,
          label: line.key === 'unknown' ? 'Not recorded' : labelOf(line.key),
        })),
      };
    };
    const show = async (dimensions: ReturnType<typeof cut>[]): Promise<void> => {
      cleanup();
      const { exposure } = pacingFixture();
      mockApi({ [PACING]: ok(pacingFixture({ exposure: { ...exposure, dimensions } })) });
      renderWithQuery(<PacingTab />);
      await screen.findByText(/Actuals against plan/);
    };
    const unknown = { key: 'unknown', amount: '30000000.00', unplaced: true };
    const ranges = {
      'sector.software': { low: '0.1', high: '0.3' },
      'sector.healthcare': { low: '0.05', high: '0.25' },
      'sector.consumer': { low: null, high: '0.4' },
    };
    await show([
      cut(
        'sector',
        [
          unknown,
          { key: 'sector.consumer', amount: '50000000.00' },
          { key: 'sector.software', amount: '20000000.00' },
        ],
        ranges,
      ),
      cut('geography', [unknown, { key: 'geography.europe', amount: '30000000.00' }], {
        'geography.europe': { low: '0.2', high: null },
        'geography.other': { low: null, high: '0.1' },
      }),
    ]);
    const table = screen.getByRole('table', { name: 'Sector against target ranges' });
    const verdict = (label: string): string | undefined => cellsOf(rowOf(table, label)).at(-1);
    expect(cellsOf(rowOf(table, 'Healthcare'))).toEqual([
      '$0.0M',
      '0.0%',
      '5.0% to 25.0%',
      'Not known',
    ]);
    // 20% of held NAV, and 50% with what has no sector on record; consumer is over its 40% as it is.
    expect(verdict('Software')).toBe('Not known');
    expect(verdict('Consumer')).toBe('Above range');
    expect(screen.getByTestId('pacing-sector-outside')).toHaveTextContent(
      '1 of 3 sectors with a range is outside it. For 2 of them it is not known: 30.0% of held NAV is in positions with no sector on record. Add their sector to see where each stands.',
    );
    expect(screen.getByTestId('pacing-geography-outside')).toHaveTextContent(
      '1 of 2 geographies with a range is inside it. For 1 of them it is not known: 50.0% of held NAV is in positions with no geography on record. Add their geography to see where each stands.',
    );

    // A first book that names no sector at all: nothing is below a floor on its account.
    await show([cut('sector', [unknown], ranges)]);
    expect(screen.queryByText('Below range')).not.toBeInTheDocument();
    expect(screen.getByTestId('pacing-sector-outside')).toHaveTextContent(
      'It is not known which sectors are inside their range: 100.0% of held NAV is in positions with no sector on record. Add their sector to see where each stands.',
    );
    expect(screen.getByTestId('pacing-sector')).not.toHaveTextContent(
      'Every share with a range is inside it',
    );

    // Where no range is set there is none to be inside of.
    await show([cut('sector', [{ key: 'sector.software', amount: '20000000.00' }], {})]);
    expect(screen.getByTestId('pacing-sector-outside')).toHaveTextContent(
      'No target range is set for any sector.',
    );
    expect(screen.getByTestId('pacing-sector')).not.toHaveTextContent(/inside|outside/);
  });

  it('tells every reader alike that the figures count only what that reader may read, and marks nothing as left out (SEC-5.3)', async () => {
    mockApi({ [PACING]: ok(pacingFixture()) });
    renderWithQuery(<PacingTab />);
    expect(
      await screen.findByText(
        /Every figure counts only the commitments and positions you may read\./,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Partial/)).not.toBeInTheDocument();
    expect(screen.queryByText(/not shown to you/)).not.toBeInTheDocument();
  });

  it('says so when nothing can be set beside a plan or a range', async () => {
    const view = pacingFixture({ vehicles: [] });
    view.exposure = { ...view.exposure, heldNav: null, activePositions: 0, dimensions: [] };
    mockApi({ [PACING]: ok(view) });
    renderWithQuery(<PacingTab />);
    expect(await screen.findByText('No fund commitments to show')).toBeInTheDocument();
    expect(screen.getByText('No held NAV to take shares of')).toBeInTheDocument();
  });

  it('shows the unavailable state when the read fails', async () => {
    mockApi({ [PACING]: failing(403, PACING) });
    renderWithQuery(<PacingTab />);
    expect(
      await screen.findByText('Pacing and targets: not visible to your role'),
    ).toBeInTheDocument();
  });
});
