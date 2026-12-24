import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CompanyHq, InvestmentSummary } from '@pb/contracts';
import { clearTaxonomyLabels, registerTaxonomyLabels } from '../../../lib/format.js';
import { failing, mockApi, ok } from '../../../test/api-mock.js';
import {
  investmentFixture,
  investmentPageFixture,
  openPositions,
  reasonsIn,
} from '../../../test/fixtures.js';
import { renderWithQuery } from '../../../test/render.js';
import { MapTab } from './MapTab.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../../../test/router-mock.js')).routerMock(),
);

const LIST = '/api/v1/investments?limit=200';
const drawn = (city: string, country: string, latitude: number, longitude: number): CompanyHq => ({
  city,
  country,
  latitude,
  longitude,
  unplaced: null,
});
const AUSTIN = drawn('Austin', 'US', 30.2672, -97.7431);
const LONDON = drawn('London', 'GB', 51.5074, -0.1278);
const TOKYO = drawn('Tokyo', 'JP', 35.6762, 139.6503);
const CV = 'deal_type.cv_single_asset';

let n = 0;
const position = (overrides: Partial<InvestmentSummary>): InvestmentSummary => {
  n += 1;
  return investmentFixture({
    id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    investmentNumber: `INV-${String(n).padStart(4, '0')}`,
    ...overrides,
  });
};

const alder = position({ companyName: 'Alder Analytics', hq: AUSTIN, nav: '15200000.00' });
const birch = position({ companyName: 'Birch Brands', hq: AUSTIN, grossMoic: null });
const cedar = position({ companyName: 'Cedar Care', hq: LONDON, dealType: CV });
const dune = position({ companyName: 'Dune Data', hq: null });
const elm = position({
  companyName: 'Elm Energy',
  hq: TOKYO,
  isActive: false,
  exitDate: '2024-03-31',
});
const credit = position({
  companyName: 'Fir Finance',
  hq: LONDON,
  dealType: 'deal_type.private_credit',
});
const BOOK = [alder, birch, cedar, dune, elm, credit];

const open = (items: InvestmentSummary[] = BOOK): void => {
  mockApi({ [LIST]: ok(investmentPageFixture(items)) });
  renderWithQuery(<MapTab />);
};
const markers = (): HTMLElement[] => screen.queryAllByTestId('map-marker');
const marker = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name });
const tile = (label: string): HTMLElement =>
  within(screen.getByTestId('map-tiles')).getByRole('group', { name: label });

describe('co-investment map', () => {
  beforeEach(() => {
    registerTaxonomyLabels([
      { code: 'deal_type.co_invest_equity', label: 'Co-investment (equity)' },
      { code: CV, label: 'Continuation vehicle (single asset)' },
    ]);
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
    clearTaxonomyLabels();
  });

  it('places held co-investments and single-asset CVs at their head offices and counts them', async () => {
    open();
    await screen.findByTestId('world-map');
    expect(markers().map((m) => m.getAttribute('aria-label'))).toEqual([
      'Austin, United States: 2 positions',
      'London, United Kingdom: 1 position',
    ]);
    expect(tile('Positions on the map')).toHaveTextContent('3');
    expect(tile('Cities')).toHaveTextContent('2');
    expect(tile('Countries')).toHaveTextContent('2');
    expect(tile('Not on the map')).toHaveTextContent('1');

    // The same positions as a table, for a reader who cannot use the map.
    const rows = within(screen.getByRole('table', { name: 'Positions on the map' }))
      .getAllByRole('row')
      .slice(1);
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining('Alder AnalyticsINV-0001Austin, United States'),
      expect.stringContaining('Birch Brands'),
      expect.stringContaining('Cedar CareINV-0003London, United Kingdom'),
    ]);
    expect(within(rows[0]!).getByRole('link', { name: 'Alder Analytics' })).toHaveAttribute(
      'href',
      `/portfolio/${alder.id}`,
    );
    // Private credit is not what this map is for; a realized position waits behind its filter.
    expect(document.body).not.toHaveTextContent('Fir Finance');
    expect(document.body).not.toHaveTextContent('Elm Energy');
    expect(document.body.textContent).not.toContain(String.fromCharCode(0x2014));
    // The outline's source in words, not its package and file.
    expect(screen.getByText('Map outline: Natural Earth, public domain.')).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('world-atlas');
  });

  it('lists a position with no head office apart and never places it', async () => {
    const several = investmentFixture({
      id: '7c000000-0000-4000-8000-000000000077',
      companyName: 'Hazel Health',
      hq: {
        city: 'Columbus',
        country: 'US',
        latitude: null,
        longitude: null,
        unplaced: 'several_cities',
      },
    });
    open([alder, cedar, dune, several]);
    const card = await screen.findByTestId('map-unplaced');
    expect(card).toHaveTextContent('a place is never guessed');
    const rows = within(within(card).getByRole('table', { name: 'Positions not on the map' }))
      .getAllByRole('row')
      .slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('Dune Data');
    expect(rows[0]).toHaveTextContent('Not recorded');
    expect(rows[1]).toHaveTextContent('Hazel Health');
    expect(rows[1]).toHaveTextContent(
      'Columbus, United StatesMore than one city there has this name.',
    );
    expect(
      within(screen.getByRole('table', { name: 'Positions on the map' })).queryByText('Dune Data'),
    ).toBeNull();
    // With every company placed the card is not there at all.
    cleanup();
    open([alder, cedar]);
    await screen.findByTestId('world-map');
    expect(screen.queryByTestId('map-unplaced')).toBeNull();
  });

  it('shows the positions at a marker, with the figures as the API gave them', async () => {
    open();
    await screen.findByTestId('world-map');
    expect(screen.getByTestId('map-panel-empty')).toBeInTheDocument();
    await userEvent.click(marker('Austin, United States: 2 positions'));
    const panel = screen.getByTestId('map-panel');
    expect(within(panel).getByRole('heading', { level: 3 })).toHaveTextContent(
      'Austin, United States2 positions',
    );
    const lines = within(panel).getAllByRole('listitem');
    expect(lines[0]).toHaveTextContent('Alder Analytics');
    expect(lines[0]).toHaveTextContent('NAV $15.2M');
    expect(lines[0]).toHaveTextContent('MOIC 4.29x');
    // A figure the API could not give is the missing placeholder, never a number.
    expect(lines[1]).toHaveTextContent('Birch Brands');
    expect(lines[1]).toHaveTextContent('MOIC -');
    expect(within(lines[0]!).getByRole('link', { name: 'Alder Analytics' })).toHaveAttribute(
      'href',
      `/portfolio/${alder.id}`,
    );
    expect(marker('Austin, United States: 2 positions')).toHaveAttribute('aria-pressed', 'true');
    expect(marker('London, United Kingdom: 1 position')).toHaveAttribute('aria-pressed', 'false');
  });

  it('says why the value or the multiple of a position is open, in the tables and at its marker', async () => {
    const [valueAlone, costAlone, neverValued] = openPositions();
    open([
      { ...valueAlone!, hq: AUSTIN },
      { ...costAlone!, hq: AUSTIN },
      { ...neverValued!, hq: null },
    ]);
    await screen.findByTestId('world-map');
    const table = screen.getByRole('table', { name: 'Positions on the map' });
    expect(reasonsIn(table, 'Trial Elm Software')).toEqual({
      'Gross MOIC': 'Payments missing from the record',
    });
    expect(reasonsIn(table, 'Trial Dune Foods')).toEqual({
      'Gross MOIC': 'What was received is not on record',
    });
    expect(
      reasonsIn(
        screen.getByRole('table', { name: 'Positions not on the map' }),
        'Trial Iris Tools',
      ),
    ).toEqual({ NAV: 'No Locked valuation' });

    await userEvent.click(marker('Austin, United States: 2 positions'));
    const panel = within(screen.getByTestId('map-panel'));
    const line = (company: string) => panel.getByRole('link', { name: company }).closest('li');
    expect(line('Trial Elm Software')).toHaveTextContent('Payments missing from the record');
    expect(line('Trial Dune Foods')).toHaveTextContent('What was received is not on record');
  });

  it('says what its values are in, and what a position is kept in, once one is in another currency', async () => {
    const converted = { from: 'EUR' };
    open([{ ...alder, converted }, cedar, { ...dune, converted }]);
    await screen.findByTestId('world-map');
    const context = () => document.querySelector('.pb-page-context');
    expect(context()).toHaveTextContent('In US dollars');
    const row = (table: string, company: string) =>
      within(screen.getByRole('table', { name: table }))
        .getByRole('link', { name: company })
        .closest('tr');
    expect(row('Positions on the map', 'Alder Analytics')).toHaveTextContent('Kept in EUR');
    expect(row('Positions on the map', 'Cedar Care')).not.toHaveTextContent('Kept in');
    expect(row('Positions not on the map', 'Dune Data')).toHaveTextContent('Kept in EUR');
    // With nothing on the map in another currency it reads as before: a loan is not on it.
    cleanup();
    open([...BOOK, { ...credit, converted }]);
    await screen.findByTestId('world-map');
    expect(context()).not.toHaveTextContent('In US dollars');
    expect(document.body.textContent).not.toContain('Kept in');
  });

  it('colours a marker by its deal type, and a marker of both types in the third chart series', async () => {
    const ash = position({ companyName: 'Ash Assets', hq: AUSTIN, dealType: CV });
    const fern = position({ companyName: 'Fern Foods', hq: TOKYO });
    open([alder, ash, cedar, fern]);
    await screen.findByTestId('world-map');
    const colours = (name: string): (string | null | undefined)[] => [
      marker(name).querySelector('.pb-map-dot')?.getAttribute('fill'),
      marker(name).querySelector('.pb-map-ripple')?.getAttribute('stroke'),
    ];
    // One type under a marker: that type's series, the dot and its ripple alike.
    expect(colours('Tokyo, Japan: 1 position')).toEqual(['var(--pb-chart-1)', 'var(--pb-chart-1)']);
    expect(colours('London, United Kingdom: 1 position')).toEqual([
      'var(--pb-chart-2)',
      'var(--pb-chart-2)',
    ]);
    // Both types under one marker: the third series. The brand's primary is the first series'
    // navy, so a mix drawn in it would read as co-investments only.
    expect(colours('Austin, United States: 2 positions')).toEqual([
      'var(--pb-chart-3)',
      'var(--pb-chart-3)',
    ]);
  });

  it('works from the keyboard: Enter chooses a marker, Escape lets go', async () => {
    open();
    const map = await screen.findByTestId('world-map');
    const london = marker('London, United Kingdom: 1 position');
    london.focus();
    await userEvent.keyboard('{Enter}');
    expect(screen.getByTestId('map-panel')).toHaveTextContent('Cedar Care');
    map.focus();
    await userEvent.keyboard('{Escape}');
    expect(screen.getByTestId('map-panel-empty')).toBeInTheDocument();
    // The zoom buttons and the keys move the view without losing the markers.
    await userEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    await userEvent.keyboard('{ArrowRight}+0');
    await userEvent.click(screen.getByRole('button', { name: 'Show the whole world' }));
    expect(markers()).toHaveLength(2);
  });

  it('narrows by deal type and status, and says so when nothing is left', async () => {
    open();
    await screen.findByTestId('world-map');
    const cv = screen.getByRole('button', { name: 'Continuation vehicle (single asset)' });
    expect(cv).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(cv);
    expect(cv).toHaveAttribute('aria-pressed', 'false');
    expect(markers().map((m) => m.getAttribute('aria-label'))).toEqual([
      'Austin, United States: 2 positions',
    ]);
    await userEvent.click(screen.getByRole('button', { name: 'Realized' }));
    expect(markers().map((m) => m.getAttribute('aria-label'))).toEqual([
      'Tokyo, Japan: 1 position',
    ]);
    await userEvent.click(screen.getByRole('button', { name: 'All' }));
    expect(markers()).toHaveLength(2);
    await userEvent.click(screen.getByRole('button', { name: 'Co-investment (equity)' }));
    expect(markers()).toHaveLength(0);
    expect(screen.getByTestId('map-empty')).toHaveTextContent(
      'No co-investment or single-asset CV matches these filters.',
    );
    expect(screen.getByRole('button', { name: 'Play tour' })).toBeDisabled();
  });

  it('shows a row of the table on the map', async () => {
    open();
    await screen.findByTestId('world-map');
    await userEvent.click(screen.getByRole('button', { name: 'Show Cedar Care on the map' }));
    expect(screen.getByTestId('map-panel')).toHaveTextContent('London, United Kingdom');
    // Closer in, the marker is still London's and is the one picked out.
    expect(marker('London, United Kingdom: 1 position')).toHaveAttribute('aria-pressed', 'true');
    // A region button moves the view and keeps what was chosen.
    await userEvent.click(screen.getByRole('button', { name: 'Europe' }));
    expect(screen.getByTestId('map-panel')).toHaveTextContent('Cedar Care');
  });

  it('tours the cities from west to east and comes back to the world', async () => {
    vi.useFakeTimers();
    mockApi({ [LIST]: ok(investmentPageFixture(BOOK)) });
    renderWithQuery(<MapTab />);
    await act(async () => {
      await vi.runOnlyPendingTimersAsync();
    });
    const tour = screen.getByRole('button', { name: 'Play tour' });
    fireEvent.click(tour);
    expect(screen.getByRole('button', { name: 'Stop tour' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByTestId('map-panel')).toHaveTextContent('Austin, United States');
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.getByTestId('map-panel')).toHaveTextContent('London, United Kingdom');
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    // The last city seen, the tour ends where it began: the whole world, nothing chosen.
    expect(screen.getByRole('button', { name: 'Play tour' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(screen.getByTestId('map-panel-empty')).toBeInTheDocument();

    // Taking hold of the map stops a tour where it is.
    fireEvent.click(screen.getByRole('button', { name: 'Play tour' }));
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(screen.getByRole('button', { name: 'Play tour' })).toBeInTheDocument();
    expect(screen.getByTestId('map-panel')).toHaveTextContent('Austin, United States');
  });

  it('says what the map is over once, under the tabs, and draws its controls flat', async () => {
    open();
    await screen.findByTestId('world-map');
    const context = document.querySelector('.pb-page-context');
    expect(
      [...(context?.querySelectorAll('.pb-page-context-items > span') ?? [])].map(
        (item) => item.textContent,
      ),
    ).toEqual(['As of Jun 30, 2025', 'Co-investments and single-asset CVs visible to you']);
    // No section title on the page repeats the tab; its name is a heading that is not shown, so
    // a reader who moves by headings reaches the figures and the map, which come before the
    // first section title. The tile says where the unplaced positions are listed.
    const tabHeading = screen.getByRole('heading', { level: 2, name: 'Co-investment map' });
    expect(tabHeading).toHaveClass('pb-visually-hidden');
    expect(
      tabHeading.compareDocumentPosition(screen.getByTestId('world-map')) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(tile('Not on the map')).toHaveTextContent('Listed under the table');
    // Deal types are two ticked squares in their marker colour; status one choice of three.
    const types = screen.getByRole('group', { name: 'Deal type' });
    expect(
      within(types)
        .getAllByRole('button')
        .map((b) => b.className),
    ).toEqual(['pb-map-check', 'pb-map-check']);
    const status = screen.getByRole('group', { name: 'Status' });
    expect(status).toHaveClass('pb-segmented');
    expect(within(status).getByRole('button', { name: 'Held' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    // The regions sit with the tour over the map; the whole world is the zoom group's button.
    const regions = screen.getByRole('group', { name: 'Jump to a region' });
    expect(
      within(regions)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['North America', 'Europe', 'Asia Pacific']);
    expect(regions.parentElement).toContainElement(
      screen.getByRole('button', { name: 'Play tour' }),
    );
    expect(screen.getByRole('button', { name: 'Show the whole world' })).toHaveTextContent('World');
    // The table's figures are headed as figures, and a row's place is one small locate button.
    const table = screen.getByRole('table', { name: 'Positions on the map' });
    for (const name of ['NAV', 'Gross MOIC'])
      expect(within(table).getByRole('columnheader', { name })).toHaveClass('num');
    const locate = within(table).getByRole('button', { name: 'Show Cedar Care on the map' });
    expect(locate).toHaveClass('pb-map-locate');
    expect(locate).toHaveTextContent('');
    expect(locate.querySelector('svg')).not.toBeNull();
    // Water, land, borders and coast: no grid of lines and no gradient.
    const map = screen.getByTestId('world-map');
    expect(map.querySelector('.pb-map-grid')).toBeNull();
    expect(map.querySelector('linearGradient')).toBeNull();
  });

  it('plays the opening once and briefly, and not at all when motion is reduced', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    try {
      mockApi({ [LIST]: ok(investmentPageFixture(BOOK)) });
      renderWithQuery(<MapTab />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      const map = screen.getByTestId('world-map');
      expect(map).toHaveClass('is-intro');
      // About a second: the coast, the land and the borders, then the markers in turn.
      act(() => {
        vi.advanceTimersByTime(1100);
      });
      expect(map).not.toHaveClass('is-intro');
    } finally {
      vi.unstubAllGlobals();
    }
    cleanup();
    // Less motion asked for (or a slow display): the map is simply there.
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce), (update: slow)',
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    try {
      mockApi({ [LIST]: ok(investmentPageFixture(BOOK)) });
      renderWithQuery(<MapTab />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(screen.getByTestId('world-map')).not.toHaveClass('is-intro');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('on a phone opens a squarer map on the cities, with the panel kept for a chosen marker', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(max-width: 760px)',
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    try {
      open();
      const map = await screen.findByTestId('world-map');
      const svg = map.querySelector('svg.pb-map-svg');
      const [, , width, height] = (svg?.getAttribute('viewBox') ?? '').split(' ').map(Number);
      // 4:3, and closer than the whole world (1000 units across), which leaves the cities apart.
      expect(height! / width!).toBeCloseTo(0.75, 5);
      expect(width).toBeLessThan(1000);
      expect(markers()).toHaveLength(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('on a phone keeps the wide map when the cities span the world, where a squarer box would be mostly water', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(max-width: 760px)',
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    try {
      // Held positions from Austin to Tokyo: the view that fits them is the whole world.
      const far = position({ companyName: 'Gorse Group', hq: TOKYO });
      open([...BOOK, far]);
      const map = await screen.findByTestId('world-map');
      const svg = map.querySelector('svg.pb-map-svg');
      const [, , width, height] = (svg?.getAttribute('viewBox') ?? '').split(' ').map(Number);
      // The frame's own shape (1000 by 442.4), so the land fills the box from edge to edge.
      expect(width).toBe(1000);
      expect(height! / width!).toBeCloseTo(0.4424, 4);
      expect(svg).not.toHaveClass('is-squarer');
      // Narrowing the positions afterwards does not reshape the box under the reader.
      await userEvent.click(screen.getByRole('button', { name: /^Filters/ }));
      await userEvent.click(screen.getByRole('button', { name: 'Realized' }));
      const [, , , after] = (svg?.getAttribute('viewBox') ?? '').split(' ').map(Number);
      expect(after! / 1000).toBeCloseTo(0.4424, 4);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('on a phone folds the four filters under one button that counts the ones set, so the map is on the first screen', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(max-width: 760px)',
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    try {
      open();
      await screen.findByTestId('world-map');
      const fold = screen.getByRole('button', { name: 'Filters' });
      expect(fold).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryByRole('group', { name: 'Deal type' })).toBeNull();
      expect(screen.queryByRole('group', { name: 'Status' })).toBeNull();
      expect(screen.queryByRole('combobox', { name: 'Vehicle' })).toBeNull();
      // The regions and the tour stay on the map: they move the view, they filter nothing.
      expect(screen.getByRole('group', { name: 'Jump to a region' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Play tour' })).toBeInTheDocument();

      await userEvent.click(fold);
      expect(fold).toHaveAttribute('aria-expanded', 'true');
      const fields = document.getElementById(fold.getAttribute('aria-controls') ?? '');
      expect(fields).not.toBeNull();
      expect(within(fields!).getByRole('group', { name: 'Deal type' })).toBeInTheDocument();
      expect(within(fields!).getByRole('group', { name: 'Status' })).toBeInTheDocument();
      expect(within(fields!).getByRole('combobox', { name: 'Vehicle' })).toBeInTheDocument();
      expect(within(fields!).getByRole('combobox', { name: 'Sector' })).toBeInTheDocument();

      // Each filter moved off its default counts once; back at the default it counts no more.
      await userEvent.click(screen.getByRole('button', { name: 'Realized' }));
      expect(fold).toHaveAccessibleName('Filters, 1 set');
      await userEvent.click(
        screen.getByRole('button', { name: 'Continuation vehicle (single asset)' }),
      );
      expect(fold).toHaveAccessibleName('Filters, 2 set');
      await userEvent.click(screen.getByRole('button', { name: 'Held' }));
      expect(fold).toHaveAccessibleName('Filters, 1 set');
      // Folded again, the count still says a filter is at work.
      await userEvent.click(fold);
      expect(screen.queryByRole('group', { name: 'Status' })).toBeNull();
      expect(fold).toHaveAccessibleName('Filters, 1 set');
      expect(markers().map((m) => m.getAttribute('aria-label'))).toEqual([
        'Austin, United States: 2 positions',
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('counts and draws every position, however many pages of them there are', async () => {
    open();
    await screen.findByTestId('world-map');
    const all = tile('Positions on the map').textContent;
    const drawn = markers().length;
    cleanup();

    const [first, ...rest] = BOOK;
    mockApi({
      [LIST]: ok(investmentPageFixture([first!], 'more')),
      [`${LIST}&cursor=more`]: ok(investmentPageFixture(rest)),
    });
    renderWithQuery(<MapTab />);
    await screen.findByTestId('world-map');
    expect(tile('Positions on the map').textContent).toBe(all);
    expect(markers()).toHaveLength(drawn);
  });

  it('says who may see the map when the read is refused, and reports a failure as one', async () => {
    mockApi({ [LIST]: failing(403, LIST) });
    renderWithQuery(<MapTab />);
    expect(await screen.findByText(/co-investment map/i)).toBeInTheDocument();
    expect(screen.queryByTestId('world-map')).toBeNull();
    expect(screen.queryByTestId('error-state')).toBeNull();
  });
});
