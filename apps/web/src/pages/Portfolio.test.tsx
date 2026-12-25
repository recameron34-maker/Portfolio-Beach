import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createGrid } from 'ag-grid-community';
import type { ITooltipParams } from 'ag-grid-community';
import { parseCsv } from '@pb/validation';
import type { InvestmentSummary } from '@pb/contracts';
import { namesHold } from '@pb/workflows';
import { MISSING } from '../lib/format.js';
import { mockApi, ok } from '../test/api-mock.js';
import type { MockResponse } from '../test/api-mock.js';
import { downloadOf, EXPORT_MADE, exportRoute } from '../test/downloads.js';
import { AS_OF, ID, investmentFixture, openPositions, principalFixture } from '../test/fixtures.js';
import { euroRow, waitingRow } from '../test/fixtures-currency.js';
import { sentPosts } from '../test/fixtures-valuations.js';
import { renderWithQuery } from '../test/render.js';
import { searchNow, setSearch } from '../test/router-mock.js';
import { differences } from '../test/same-table.js';
import type { ShownTable } from '../test/same-table.js';
import { positionList } from './portfolio/positions.js';
import { columnsFor, PortfolioPage } from './Portfolio.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../test/router-mock.js')).routerMock(),
);

async function pick(combobox: string, option: string): Promise<void> {
  await userEvent.click(screen.getByRole('combobox', { name: combobox }));
  await userEvent.click(await screen.findByRole('option', { name: option }));
}

/** What the pointer is told over a figure of one position's row; null when nothing is. */
const told = (field: keyof InvestmentSummary, row: InvestmentSummary): string | null => {
  const getter = columnsFor(false).find((c) => c.field === field)?.tooltipValueGetter;
  if (getter === undefined) throw new Error(`${field} has no tooltip`);
  // The grid hands a getter more than it reads here: the row is all these take.
  const said: unknown = getter({
    data: row,
    value: row[field],
  } as unknown as ITooltipParams<InvestmentSummary>);
  return typeof said === 'string' ? said : null;
};

/** The grid of a set of positions as text, each cell as it is shown. */
const gridOf = (rows: InvestmentSummary[], mixed = false): ShownTable => {
  const api = createGrid(document.createElement('div'), {
    columnDefs: columnsFor(false, mixed),
    rowData: rows,
  });
  const { header, rows: shown } = parseCsv(api.getDataAsCsv() ?? '');
  api.destroy();
  return {
    headings: header,
    // The status is drawn as a badge, which a text export of the grid does not have.
    rows: shown.map((row) =>
      row.map((cell, c) =>
        header[c] === 'Status' ? (cell === 'true' ? 'Active' : 'Realized') : cell,
      ),
    ),
  };
};

describe('the positions grid', () => {
  it('says over the amounts of a position whether they are payments or the totals of a statement', () => {
    const stated = investmentFixture({
      payments: 'stated',
      stated: {
        asOf: '2025-03-31',
        source: 'schedule',
        paidIn: '8000000',
        distributions: '0',
      },
      invested: '8000000',
      distributions: '0',
      grossIrr: null,
      irrFlag: 'undated_flows',
    });
    expect(told('invested', stated)).toBe('Stated for Mar 31, 2025');
    expect(told('distributions', stated)).toBe('Stated for Mar 31, 2025');
    expect(told('grossMoic', stated)).toBeNull();
    expect(told('grossIrr', stated)).toBe(
      'Not calculable: payments are known only as totals, without their dates',
    );
  });

  it('says over each figure of a position that its payments are missing', () => {
    const missing = investmentFixture({
      payments: 'missing',
      invested: null,
      distributions: null,
      grossMoic: null,
      grossIrr: null,
      irrFlag: 'payments_missing',
    });
    for (const field of ['invested', 'distributions', 'grossMoic'] as const)
      expect(told(field, missing), field).toBe('Payments missing from the record');
    expect(told('grossIrr', missing)).toBe('Not calculable: payments are missing from the record');
  });

  it('says of a sale whose money is not on record what is missing, and nothing over what was paid in', () => {
    const sale = investmentFixture({
      isActive: false,
      exitDate: '2024-06-14',
      payments: 'missing',
      distributions: null,
      nav: '0',
      navDate: null,
      reported: null,
      grossMoic: null,
      grossIrr: null,
      irrFlag: 'payments_missing',
    });
    expect(told('invested', sale)).toBeNull();
    for (const field of ['distributions', 'grossMoic'] as const)
      expect(told(field, sale), field).toBe('What was received is not on record');
    expect(told('nav', sale)).toBe(
      'Sold on Jun 14, 2024. What was received is not on record: add the payment, or a value of zero if nothing was.',
    );
  });

  it('does not call stated what the statement leaves out, and says when no value is Locked', () => {
    const [, costAlone, neverValued] = openPositions();
    expect(told('invested', costAlone!)).toBe('Stated for Mar 31, 2025');
    expect(told('distributions', costAlone!)).toBe('What was received is not on record');
    expect(told('grossMoic', costAlone!)).toBe('What was received is not on record');
    expect(told('invested', neverValued!)).toBeNull();
    expect(told('nav', neverValued!)).toBe('No Locked valuation');
    expect(told('grossMoic', neverValued!)).toBe('No Locked valuation');
  });

  it('names over a figure the exchange rate it waits for, and leaves the others alone', () => {
    const row = waitingRow();
    const waits = 'No exchange rate for EUR on Jun 30, 2022';
    for (const field of ['distributions', 'grossMoic', 'grossIrr'] as const)
      expect(told(field, row), field).toBe(waits);
    expect(told('invested', row)).toBeNull();
    expect(told('nav', row)).not.toContain('exchange rate');
  });

  it('says which currency each position is kept in, only where one is in another', () => {
    const { headings, rows } = gridOf([euroRow(), investmentFixture()], true);
    const kept = headings.indexOf('Kept in');
    expect(rows.map((row) => row[kept])).toEqual(['EUR', 'USD']);
    // The amounts of both are in US dollars.
    expect(rows.map((row) => row[headings.indexOf('Invested')])).toEqual(['$12.0M', '$6.9M']);
    expect(gridOf([investmentFixture()]).headings).not.toContain('Kept in');
  });

  it('shows no investment date where none is on record', () => {
    const [valueAlone] = openPositions();
    const given = investmentFixture({ entryDate: '2021-06-30' });
    const { headings, rows } = gridOf([valueAlone!, given]);
    expect(rows.map((row) => row[headings.indexOf('Entry')])).toEqual([MISSING, 'Jun 30, 2021']);
    expect(told('entryDate', valueAlone!)).toBe('No investment date on record');
    expect(told('entryDate', given)).toBeNull();
  });

  it('says what an IRR runs to and nothing over amounts whose payments are on record', () => {
    const dated = investmentFixture();
    for (const field of ['invested', 'distributions', 'grossMoic'] as const)
      expect(told(field, dated), field).toBeNull();
    expect(told('grossIrr', dated)).toBe('Position cash flows to Jun 30, 2025, XIRR');
  });
});

const EXPORTS = '/api/v1/exports';
/** The list of the API: what a search leaves of these positions, 2 on a page. */
const listOf =
  (all: readonly InvestmentSummary[]) =>
  (url: URL): MockResponse => {
    const words = url.searchParams.get('q');
    const after = Number(url.searchParams.get('cursor') ?? '0');
    const found = all.filter((p) => words === null || namesHold([p.companyName], words));
    return ok({
      items: found.slice(after, after + 2),
      nextCursor: found.length > after + 2 ? String(after + 2) : null,
      asOf: AS_OF,
    });
  };
const HELD = [
  investmentFixture({ nav: '9000000.25' }),
  investmentFixture({
    id: ID.inv2,
    investmentNumber: 'INV-0002',
    companyName: 'Trial Cedar Holdings',
    vehicleId: ID.vehicle2,
    vehicleName: 'Sample Beach Co-Invest II',
    nav: '12450950.10',
  }),
  investmentFixture({
    id: ID.inv3,
    investmentNumber: 'INV-0003',
    companyName: 'Trial Birch Tools',
    nav: '700000.00',
    irrFlag: 'short_period',
  }),
];
const SOLD = investmentFixture({
  id: ID.inv4,
  investmentNumber: 'INV-0004',
  companyName: 'Trial Alder Foods',
  isActive: false,
  exitDate: '2024-03-31',
  nav: '0',
  reported: null,
});

describe('the list of positions as its page has it', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });
  const opened = async (all: readonly InvestmentSummary[] = [...HELD, SOLD]): Promise<void> => {
    mockApi({
      '/api/v1/investments': listOf(all),
      [EXPORTS]: exportRoute,
      '/api/v1/auth/me': ok(principalFixture()),
    });
    renderWithQuery(<PortfolioPage />);
    await waitFor(() => expect(count()).toHaveTextContent(/positions? shown$/));
  };
  const count = (): HTMLElement => screen.getByTestId('portfolio-count');

  it('reads every page, counts what the address leaves and takes just that away', async () => {
    setSearch({ q: 'trial', sort: '-nav' });
    await opened();
    expect(count()).toHaveTextContent('2 of 3 positions shown');
    const { name, file } = await downloadOf('Positions');
    expect(name).toBe('positions-2025-08-15.xlsx');
    expect(differences(gridOf([HELD[1]!, HELD[2]!]), file)).toEqual([]);
    expect(file.rows.map((row) => row[4]?.text)).toEqual(['12450950.10', '700000.00']);
    expect(file.aboutLines.slice(0, 2)).toEqual([['Positions'], [EXPORT_MADE.classification]]);
    expect([...file.about].slice(0, 5)).toEqual([
      ['What it is', 'The rows of this list, as the person who made the file may see them.'],
      ['Filter: Status', 'Active'],
      ['Filter: Search', 'trial'],
      ['Filter: Sorted by', 'NAV, descending'],
      ['As of', AS_OF],
    ]);
    expect(sentPosts()).toEqual([
      [EXPORTS, { list: 'positions', filters: { q: 'trial', sort: '-nav' }, rows: 2 }],
    ]);
  });

  it('takes a position in euros away in US dollars, and says what it is kept in and waits for', async () => {
    const all = [waitingRow({ id: ID.inv2, nav: '13310000' }), investmentFixture()];
    await opened(all);
    expect(screen.getByText(/Every amount is in US dollars\./)).toBeInTheDocument();
    const { file } = await downloadOf('Positions');
    expect(differences(gridOf(all, true), file)).toEqual([]);
    expect(file.about.get('Currency')).toBe(
      'USD, amounts in full. What is kept in another currency is converted at the exchange rates on record',
    );
    const cell = (name: string): string | undefined =>
      file.rows[0]?.[file.headings.indexOf(name)]?.text;
    expect(cell('Kept in')).toBe('EUR');
    expect(cell('Invested')).toBe('12000000');
    expect(cell('Distributed')).toBe('');
    expect(cell('Notes')).toBe('No exchange rate for EUR on Jun 30, 2022');
  });

  it('keeps what a person picks in the address', async () => {
    await opened();
    expect(count()).toHaveTextContent('3 positions shown');
    await pick('Status', 'Active and realized');
    expect(count()).toHaveTextContent('4 positions shown');
    await pick('Vehicle', 'Sample Beach Co-Invest II');
    expect(count()).toHaveTextContent('1 of 4 positions shown');
    await userEvent.click(screen.getByRole('button', { name: 'More filters' }));
    await pick('Group by', 'Sponsor');
    expect(screen.getByRole('button', { name: 'More filters, 1 set' })).toBeVisible();
    expect(searchNow()).toEqual({ status: 'all', vehicle: ID.vehicle2, group: 'sponsor' });
  });
});

describe('the file of the positions', () => {
  it('has the columns of the grid and says in its last one what the figures of a row rest on', () => {
    const [valueAlone, costAlone, neverValued] = openPositions();
    const rows = [
      investmentFixture(),
      investmentFixture({
        payments: 'stated',
        stated: { asOf: '2025-03-31', source: 'schedule', paidIn: '8000000', distributions: '0' },
        invested: '8500000',
        distributions: '0',
        grossIrr: null,
        irrFlag: 'undated_flows',
      }),
      investmentFixture({ irrFlag: 'short_period' }),
      valueAlone!,
      costAlone!,
      neverValued!,
    ];
    expect(positionList(rows).map(([heading]) => heading)).toEqual([
      ...gridOf([]).headings,
      'Notes',
    ]);
    const undated =
      'gross IRR not calculable: payments are known only as totals, without their dates';
    const [, , notes] = positionList([]).at(-1)!;
    expect(rows.map(notes)).toEqual([
      '',
      `Stated for Mar 31, 2025, with the payments since; ${undated}`,
      'Gross IRR not meaningful: the cash flows cover less than the minimum period',
      'Payments missing from the record; no investment date on record',
      `Stated for Mar 31, 2025; what was received is not on record; ${undated}`,
      'No Locked valuation',
    ]);
  });

  it('says of a sale what is still owed, or what to add, and nothing once it is settled', () => {
    const sale = { isActive: false, exitDate: '2023-09-28' };
    const open = { grossMoic: null, grossIrr: null } as const;
    const [, , notes] = positionList([]).at(-1)!;
    const rows = [
      investmentFixture({ ...sale, nav: '0', navDate: null, reported: null }),
      investmentFixture({
        ...sale,
        nav: '1400000.00',
        reported: {
          amount: '1400000.00',
          date: '2023-12-31',
          countedFrom: '2023-12-31',
          paidInSince: '0',
          receivedSince: '0',
          usedUp: false,
        },
      }),
      investmentFixture({
        ...sale,
        ...open,
        nav: '0',
        reported: null,
        payments: 'missing',
        distributions: null,
        irrFlag: 'payments_missing',
      }),
      investmentFixture({
        ...sale,
        ...open,
        nav: null,
        navDate: null,
        reported: null,
        irrFlag: 'no_valuation',
      }),
    ];
    expect(rows.map(notes)).toEqual([
      '',
      'Sold on Sep 28, 2023. $1,400,000 is still owed, valued on Dec 31, 2023.',
      'Sold on Sep 28, 2023. What was received is not on record: add the payment, or a value of zero if nothing was.',
      'Sold on Sep 28, 2023. No value is on record: add the payment, or a value for what is still owed.',
    ]);
  });
});
