import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { FigureTrace, TraceLine } from '@pb/contracts';
import { failing, mockApi, ok } from '../../test/api-mock.js';
import type { MockRoutes } from '../../test/api-mock.js';
import { AS_OF, ID, openPooledFixture, principalFixture } from '../../test/fixtures.js';
import { MISSING } from '../../lib/format.js';
import { renderWithQuery } from '../../test/render.js';
import { setPlace } from '../../test/router-mock.js';
import { FigureTraces, TracedTile } from './FigureTraces.js';
import {
  BACK,
  CALL,
  MARK,
  ofPool,
  ofPosition,
  REC,
  traceFixture,
  tracedPosition,
} from './test-support.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMockWithSearch(),
);

const PATH = '/api/v1/figures/trace';
const OF_POSITION = `of=position&id=${ID.inv1}`;
const OF_VEHICLE = `of=vehicle&id=${ID.vehicle1}`;

/** The traces the API has, by what is asked; everything else is an error of the test. */
const having = (traces: Record<string, FigureTrace>, roles = ['deal_team']): MockRoutes => ({
  '/api/v1/auth/me': ok({ ...principalFixture(), roles }),
  ...Object.fromEntries(
    Object.entries(traces).map(([asked, trace]) => [`${PATH}?${asked}`, ok(trace)]),
  ),
});

const position = (): ReturnType<typeof renderWithQuery> =>
  renderWithQuery(
    <FigureTraces of="position" id={ID.inv1}>
      <TracedTile figure="invested" label="Invested capital" value="$6.9M" />
      <TracedTile figure="nav" label="Current NAV" value="$25.2M" title="Locked marks" />
      <TracedTile figure="grossMoic" label="Gross MOIC" value={MISSING} />
    </FigureTraces>,
  );
const vehicle = (): ReturnType<typeof renderWithQuery> =>
  renderWithQuery(
    <FigureTraces of="vehicle" id={ID.vehicle1}>
      <TracedTile figure="nav" label="NAV" value="$464.3M" />
      <TracedTile figure="grossIrr" label="Gross IRR" value="5.3%" />
    </FigureTraces>,
  );

/** Presses the figure of a tile and gives the panel that opened. */
async function open(tile: string): Promise<HTMLElement> {
  const group = await screen.findByRole('group', { name: tile });
  await userEvent.click(within(group).getByRole('button'));
  return screen.findByRole('dialog');
}
const cells = (row: HTMLElement): (string | null)[] =>
  [...row.children].map((cell) => cell.textContent);
/** The rows of the panel's table as text, its headings and its foot among them. */
const table = (panel: HTMLElement): (string | null)[][] =>
  within(panel)
    .getAllByRole('row')
    .map((row) => cells(row));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('a figure of a position', () => {
  it('lists every payment, each leading to the row of its file or the notice it settled', async () => {
    mockApi(
      having({ [`${OF_POSITION}&figure=nav`]: traceFixture('nav', '25200000', [MARK, BACK]) }),
    );
    position();
    const panel = await open('Current NAV');
    expect(await within(panel).findByRole('heading', { name: 'NAV' })).toBeInTheDocument();
    expect(table(await waitFor(() => (within(panel).getByRole('table'), panel)))).toEqual([
      ['What', 'Day', 'Amount'],
      ['Locked valueMeridian Q2 2025.pdf, page 7', 'Jun 30, 2025', '$27,400,000'],
      ['DistributionDistribution due Jul 1, 2025', 'Jul 2, 2025', '-$2,200,000'],
      ['NAV', '$25,200,000'],
    ]);
    // The paper opens at its page, the notice on its own page, the value at its versions.
    const link = (name: string): string | null =>
      within(panel).getByRole('link', { name }).getAttribute('href');
    expect(link('Meridian Q2 2025.pdf, page 7')).toBe(`/documents/${REC.paper}?page=7`);
    expect(link('Distribution due Jul 1, 2025')).toBe(`/capital-activity/${ID.notice1}`);
    expect(link('Locked value')).toBe(`/valuations/${REC.mark}`);
    // Whose it is and on which day; its own page has no link to itself.
    expect(within(panel).getByText('Meridian Data Partners')).toBeInTheDocument();
    expect(within(panel).queryByRole('link', { name: 'Meridian Data Partners' })).toBeNull();
    expect(within(panel).getByText(/^What an investment is worth on the day shown/)).toBeVisible();
    expect(within(panel).queryByText(/file, a form or a document/)).toBeNull();
  });

  it('leads a line that was loaded to its row', async () => {
    mockApi(
      having({ [`${OF_POSITION}&figure=invested`]: traceFixture('invested', '6900000', [CALL]) }),
    );
    position();
    const panel = await open('Invested capital');
    expect(
      await within(panel).findByRole('link', { name: 'Opening book.xlsx, row 4 of Cash flows' }),
    ).toHaveAttribute('href', `/data/files/${REC.file}?row=${REC.row}`);
  });

  it('says how many lines name no source, and to whom the files are shown', async () => {
    const untold: TraceLine = { ...BACK, notice: null };
    const trace = traceFixture('nav', '25200000', [MARK, untold]);
    mockApi(having({ [`${OF_POSITION}&figure=nav`]: trace }));
    position();
    let panel = await open('Current NAV');
    expect(await within(panel).findByText('1 line names no file, form or document.')).toBeVisible();
    cleanup();

    const outside = traceFixture('nav', '25200000', [
      { ...MARK, source: null, document: undefined },
      untold,
    ]);
    mockApi(having({ [`${OF_POSITION}&figure=nav`]: outside }, ['viewer']));
    position();
    panel = await open('Current NAV');
    expect(
      await within(panel).findByText(
        'The file and the row behind each line are shown to operations, the deal team, approvers and auditors.',
      ),
    ).toBeVisible();
  });

  it('says why a figure is open and lists what is on record of it, with no sum under it', async () => {
    const of = ofPosition({ nav: null, navDate: null, grossMoic: null });
    mockApi(
      having({
        [`${OF_POSITION}&figure=grossMoic`]: traceFixture(
          'grossMoic',
          null,
          [
            { kind: 'figure', figure: 'distributions', amount: '2200000' },
            { kind: 'figure', figure: 'nav', amount: null },
            { kind: 'figure', figure: 'invested', amount: '6900000' },
          ],
          { of },
        ),
        [`${OF_POSITION}&figure=nav`]: traceFixture('nav', null, [], { of }),
      }),
    );
    position();
    const panel = await open('Gross MOIC');
    expect(await within(panel).findByTestId('trace-open')).toHaveTextContent(
      'No Locked valuation. See what is missing',
    );
    expect(within(panel).getByRole('link', { name: 'See what is missing' })).toHaveAttribute(
      'href',
      '/data/missing',
    );
    expect(table(panel)).toEqual([
      ['Figure', 'Amount'],
      ['Distributions', '$2,200,000'],
      ['NAV', MISSING],
      ['Invested', '$6,900,000'],
    ]);
    // Down to the one that is open: nothing is on record for it.
    await userEvent.click(within(panel).getByRole('button', { name: 'NAV' }));
    expect(await within(panel).findByTestId('trace-nothing')).toHaveTextContent(
      'Nothing is on record for it yet.',
    );
  });

  it('says what a return runs over, money out below zero, and under it what the rate does', async () => {
    mockApi(
      having({
        [`${OF_POSITION}&figure=grossMoic`]: traceFixture('grossIrr', '0.25', [
          { ...CALL, amount: '-6900000' },
          { ...BACK, amount: '2200000.55' },
          { ...MARK, on: '2025-07-02' },
        ]),
      }),
    );
    position();
    const panel = await open('Gross MOIC');
    await within(panel).findByRole('table');
    expect(table(panel).map((row) => row.slice(-1)[0])).toEqual([
      'Amount',
      '-$6,900,000.00',
      '$2,200,000.55',
      '$27,400,000.00',
      '25.0%',
    ]);
    expect(within(panel).getByText('Of Jun 30, 2025')).toBeVisible();
    expect(
      within(panel).getByRole('rowheader', {
        name: 'The yearly rate that brings these to nothing',
      }),
    ).toBeVisible();
  });
});

describe('a figure of a pool', () => {
  const second = tracedPosition({
    id: ID.inv2,
    investmentNumber: 'INV-0002',
    companyName: 'Trial Elm Software',
    isActive: false,
    exitDate: '2025-06-16',
  });
  const ofVehicle = {
    [`${OF_VEHICLE}&figure=nav`]: traceFixture(
      'nav',
      '464322597.06',
      [
        { kind: 'position', amount: '462922597.06', position: tracedPosition() },
        { kind: 'position', amount: '1400000', position: second },
      ],
      { of: ofPool('vehicle'), withNothing: 3 },
    ),
    [`${OF_POSITION}&figure=nav`]: traceFixture('nav', '27400000', [MARK]),
  };

  it('lists its positions, follows one down to its records and comes back', async () => {
    mockApi(having(ofVehicle));
    vehicle();
    const panel = await open('NAV');
    await within(panel).findByRole('table');
    expect(table(panel)).toEqual([
      ['Position', 'Amount'],
      ['Meridian Data PartnersINV-0001', '$462,922,597.06'],
      ['Trial Elm SoftwareINV-0002Sold Jun 16, 2025', '$1,400,000.00'],
      ['NAV', '$464,322,597.06'],
    ]);
    expect(within(panel).getByText('3 other positions: nothing is left in them.')).toBeVisible();

    await userEvent.click(within(panel).getByRole('button', { name: 'Meridian Data Partners' }));
    expect(await within(panel).findByText('Meridian Q2 2025.pdf, page 7')).toBeVisible();
    // Come to from a pool, the position leads to its own page; the panel has the focus.
    expect(within(panel).getByRole('link', { name: 'Meridian Data Partners' })).toHaveAttribute(
      'href',
      `/portfolio/${ID.inv1}`,
    );
    expect(screen.getByTestId('figure-trace')).toHaveFocus();

    await userEvent.click(within(panel).getByRole('button', { name: 'Back to NAV' }));
    expect(
      await within(panel).findByRole('button', { name: 'Trial Elm Software' }),
    ).toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: /^Back to/ })).toBeNull();
  });

  it('shows the first of many positions, and all of them on demand', async () => {
    const many: TraceLine[] = Array.from({ length: 41 }, (_, i) => ({
      kind: 'position',
      amount: '1000000',
      position: tracedPosition({
        id: `${ID.inv1.slice(0, -4)}${1000 + i}`,
        companyName: `Trial ${i}`,
      }),
    }));
    mockApi(
      having({
        [`${OF_VEHICLE}&figure=nav`]: traceFixture('nav', '41000000', many, {
          of: ofPool('vehicle'),
        }),
      }),
    );
    vehicle();
    const panel = await open('NAV');
    expect(await within(panel).findByText('40 of 41 positions are shown.')).toBeVisible();
    expect(within(panel).queryByRole('button', { name: 'Trial 40' })).toBeNull();
    // The sum is of all of them, shown or not.
    expect(table(panel).at(-1)).toEqual(['NAV', '$41,000,000']);
    await userEvent.click(within(panel).getByRole('button', { name: 'Show all 41' }));
    expect(within(panel).getByRole('button', { name: 'Trial 40' })).toBeVisible();
  });

  it('names what each position puts into a return, and why one has none of its own', async () => {
    mockApi(
      having({
        [`${OF_VEHICLE}&figure=grossIrr`]: traceFixture(
          'grossIrr',
          null,
          [
            {
              kind: 'return',
              position: tracedPosition(),
              payments: 3,
              paid: '6900000',
              received: '2200000',
              end: { amount: '27400000', on: AS_OF },
              grossIrr: '0.25',
              irrFlag: null,
            },
            {
              kind: 'return',
              position: second,
              payments: 0,
              paid: '0',
              received: '0',
              end: null,
              grossIrr: null,
              irrFlag: 'payments_missing',
            },
          ],
          { of: ofPool('vehicle', openPooledFixture()) },
        ),
      }),
    );
    vehicle();
    const panel = await open('Gross IRR');
    await within(panel).findByRole('table');
    expect(table(panel)).toEqual([
      ['Position', 'Paid in, with fees', 'Received', 'Value at the end', 'Gross IRR'],
      [
        'Meridian Data PartnersINV-0001',
        '$6,900,000',
        '$2,200,000',
        '$27,400,000Jun 30, 2025',
        '25.0%',
      ],
      [
        'Trial Elm SoftwareINV-0002Sold Jun 16, 2025',
        '$0',
        '$0',
        MISSING,
        `${MISSING} Not calculable: payments are missing from the record`,
      ],
    ]);
    expect(within(panel).getByTestId('trace-open')).toBeVisible();
  });
});

describe('the panel', () => {
  it('stays with the page, and says so, when the list does not load', async () => {
    mockApi({
      '/api/v1/auth/me': ok(principalFixture()),
      [`${PATH}?${OF_POSITION}&figure=nav`]: failing(501, PATH),
    });
    position();
    const panel = await open('Current NAV');
    expect(await within(panel).findByText(/What the figure is made of/)).toBeVisible();
    await userEvent.click(within(panel).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // Focus goes back to the figure that opened it.
    expect(
      within(screen.getByRole('group', { name: 'Current NAV' })).getByRole('button'),
    ).toHaveFocus();
  });

  it('is open again on the way back from a link, and not once it was closed', async () => {
    mockApi(
      having({ [`${OF_POSITION}&figure=nav`]: traceFixture('nav', '25200000', [MARK, BACK]) }),
    );
    setPlace({ state: { __TSR_key: 'here' } });
    const first = position();
    await within(await open('Current NAV')).findByRole('table');
    first.unmount();

    // Another place of the history: nothing was open there.
    setPlace({ state: { __TSR_key: 'elsewhere' } });
    const other = position();
    expect(screen.queryByRole('dialog')).toBeNull();
    other.unmount();

    setPlace({ state: { __TSR_key: 'here' } });
    const again = position();
    const panel = await screen.findByRole('dialog');
    await within(panel).findByRole('table');
    await userEvent.click(within(panel).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    again.unmount();
    position();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('a tile that opens', () => {
  it('is the figure itself, and says what pressing it shows', () => {
    mockApi(having({}));
    position();
    const button = (tile: string): HTMLElement =>
      within(screen.getByRole('group', { name: tile })).getByRole('button');
    expect(button('Current NAV')).toHaveTextContent('$25.2M');
    expect(button('Current NAV')).toHaveAttribute('title', 'Locked marks. See what it is made of');
    expect(button('Gross MOIC')).toHaveAttribute('title', 'See what is on record for it');
    // Without a page that follows its figures a tile is as it was.
    cleanup();
    renderWithQuery(<TracedTile figure="nav" label="Alone" value="$1.0M" />);
    expect(within(screen.getByRole('group', { name: 'Alone' })).queryByRole('button')).toBeNull();
  });
});
