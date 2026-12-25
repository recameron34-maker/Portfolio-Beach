import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import type { BookFile, BookPool, BookRow } from '@pb/contracts';
import { mockApi } from '../../test/api-mock.js';
import { downloadOf, exportRoute } from '../../test/downloads.js';
import { renderWithQuery } from '../../test/render.js';
import { FiguresSection } from './Figures.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

const pool = (more: Partial<BookPool> = {}): BookPool => ({
  count: 3,
  held: 3,
  invested: '412000000',
  distributions: '61500000',
  nav: '560250000',
  grossMoic: '1.509',
  coverage: null,
  ...more,
});
const NOTHING = pool({ count: 0, held: 0, invested: null, distributions: null, nav: null });
const WITHOUT_A_VALUE = pool({
  count: 4,
  held: 4,
  invested: '420000000',
  nav: null,
  grossMoic: null,
  coverage: {
    withoutValue: 1,
    withoutPayments: 0,
    withoutDistributions: 0,
    withoutDates: 0,
    multiplesOver: {
      count: 3,
      invested: '412000000',
      distributions: '61500000',
      nav: '560250000',
      dpi: '0.149',
      rvpi: '1.360',
      tvpi: '1.509',
      grossMoic: '1.509',
    },
    irrOver: null,
  },
});
const VEHICLE = { id: '4f0c3b52-0000-4000-8000-000000000001', name: 'Sample Beach Co-Invest I' };

const file = (
  before: BookPool,
  after: BookPool,
  more: Partial<Pick<BookFile, 'rows' | 'findings'>> = {},
): BookFile => {
  const moment = { at: '2026-12-21T09:15:00.000Z', asOf: '2026-12-21' };
  return {
    id: '4f0c3b52-0000-4000-8000-000000000002',
    source: 'book',
    fileName: 'holdings-q3.xlsx',
    receivedAt: '2026-12-21T09:15:00.000Z',
    receivedBy: 'Operations One',
    status: 'promoted',
    sheets: [],
    rows: [],
    counts: { new: 0, changed: 0, unchanged: 0, problem: 0 },
    findings: [],
    duplicate: false,
    figures: {
      before: moment,
      after: moment,
      between: false,
      vehicles: [{ ...VEHICLE, before, after }],
      unchanged: 1,
      all: { before, after },
      held: { before, after },
    },
    ...more,
  };
};
const show = (of: BookFile): void => {
  renderWithQuery(<FiguresSection file={of} />);
};
const row = (name: RegExp): HTMLElement => screen.getByRole('row', { name });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the book before and after a file', () => {
  it('has each vehicle by its page, and what Home shows under them', () => {
    show(file(pool(), pool({ nav: '600000000', grossMoic: '1.6056' })));
    const table = screen.getByRole('table', { name: 'The book before and after this file' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((head) => head.textContent),
    ).toEqual(['Vehicle', 'Positions', 'Invested', 'Distributed', 'NAV', 'Gross MOIC']);
    expect(within(table).getByRole('link', { name: VEHICLE.name })).toHaveAttribute(
      'href',
      `/portfolio/vehicles/${VEHICLE.id}`,
    );
    expect(row(/^Sample Beach/)).toHaveTextContent('$600.0M was $560.3M');
    expect(row(/^All vehicles, as on Home/)).toHaveTextContent('1.61x was 1.51x');
    expect(within(table).getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/');
    expect(screen.getByText('1 other vehicle stands as it did.')).toBeInTheDocument();
  });

  it('is taken away with both sides of each figure in full', async () => {
    mockApi({ '/api/v1/exports': exportRoute });
    show(file(pool(), WITHOUT_A_VALUE));
    const { file: taken } = await downloadOf('The book before and after');
    const rows = taken.rows.map((row) =>
      row.map(({ text }, c) => `${taken.headings[c]}: ${text || 'open'}`),
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual([
      'Vehicle: Sample Beach Co-Invest I',
      'Positions, before: 3',
      'Positions, after: 4',
      'Active positions, before: 3',
      'Active positions, after: 4',
      'Invested, before: 412000000',
      'Invested, after: 420000000',
      'Distributed, before: 61500000',
      'Distributed, after: 61500000',
      'NAV, before: 560250000',
      'NAV, after: open',
      'Gross MOIC, before: 1.509',
      'Gross MOIC, after: open',
      'As of, before: 2026-12-21',
      'As of, after: 2026-12-21',
    ]);
    expect(rows[1]?.[0]).toBe('Vehicle: All vehicles');
  });

  it('says beside each vehicle which currency its figures are in, where one is kept in another', async () => {
    mockApi({ '/api/v1/exports': exportRoute });
    const taken = file(pool(), pool({ nav: '600000000' }));
    const [vehicle] = taken.figures!.vehicles;
    show({
      ...taken,
      figures: {
        ...taken.figures!,
        vehicles: [vehicle!, { ...vehicle!, name: 'Sample Harbor Fund', currency: 'EUR' }],
      },
    });
    expect(row(/^Sample Harbor/)).toHaveTextContent('EUR 600.0M was EUR 560.3M');
    const { file: away } = await downloadOf('The book before and after');
    expect(away.about.get('Currency')).toBe('The one beside each amount, amounts in full');
    const beside = away.headings.indexOf('Currency');
    expect(away.rows.map((cells) => [cells[0]?.text, cells[beside]?.text])).toEqual([
      ['Sample Beach Co-Invest I', 'USD'],
      ['Sample Harbor Fund', 'EUR'],
      ['All vehicles', 'USD'],
    ]);
  });

  it('says why a figure is open, and which positions leave it so', () => {
    show(file(pool(), WITHOUT_A_VALUE));
    const cell = within(row(/^Sample Beach/)).getAllByRole('cell')[3];
    expect(cell).toHaveAttribute(
      'title',
      'Not calculable: 1 of 4 positions has no Locked valuation',
    );
    expect(cell).toHaveTextContent('was $560.3M');
    expect(screen.getByTestId('coverage-note')).toHaveTextContent(
      '1 of 4 positions has no Locked valuation. The other 3: $412.0M invested, $61.5M distributed, NAV of $560.3M and gross MOIC of 1.51x. See what is missing.',
    );
  });

  it('says the same on a phone, a vehicle at a time', () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    show(file(NOTHING, pool()));
    const list = screen.getByRole('list', { name: 'The book with this file in it' });
    const [first, all] = within(list).getAllByRole('listitem');
    expect(first).toHaveTextContent(/^Sample Beach Co-Invest I/);
    expect(within(first!).getByText('NAV').parentElement).toHaveTextContent('NAV$560.3M');
    expect(all).toHaveTextContent(/^All vehicles, as on Home/);
  });

  it('says which commitments are in none of them', () => {
    const commitment = (
      client: string | null,
      status: BookRow['status'] = 'promoted',
    ): BookRow => ({
      id: '4f0c3b52-0000-4000-8000-000000000003',
      sheet: 'Commitments',
      row: 2,
      kind: 'commitment',
      title: 'Example Growth Partners III',
      values: { client },
      links: [],
      effect: 'new',
      changes: [],
      findings: [],
      status,
    });
    show(
      file(NOTHING, pool(), {
        rows: [
          commitment(null),
          commitment('Example Pension Reserve'),
          commitment('Example Pension Reserve', 'rejected'),
        ],
      }),
    );
    expect(
      screen.getByText('1 fund commitment belongs to one client and is in none of these figures.'),
    ).toBeInTheDocument();
  });

  it('is not there before a row of the file is in the book, nor for a book without a position', () => {
    const { figures: _none, ...waiting } = file(pool(), pool());
    show(waiting);
    show(file(NOTHING, NOTHING));
    expect(screen.queryByTestId('figures')).toBeNull();
  });
});
