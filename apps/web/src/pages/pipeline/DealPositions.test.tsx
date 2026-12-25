import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { BookValues, DealPosition, OpportunityDetail } from '@pb/contracts';
import { FUND_COMMITMENT_DEAL_TYPE } from '@pb/workflows';
import { setCredential } from '../../app/session.js';
import { mockBookApi } from '../../test/book-api.js';
import type { BookApi } from '../../test/book-api.js';
import { otherButtons } from '../../test/downloads.js';
import {
  closingSummaryFixture,
  confirmedOpportunityFixture,
  PIPE_ID,
} from '../../test/fixtures-pipeline.js';
import { sentPosts } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { DealPositionsCard } from './DealPositions.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

const ALDER = { id: '00000000-0000-4000-8000-00000000d001', name: 'Sample Beach Co-Invest I' };
const BIRCH = { id: '00000000-0000-4000-8000-00000000d002', name: 'Sample Beach Co-Invest II' };

const position = (overrides: Partial<DealPosition> = {}): DealPosition => ({
  investmentId: PIPE_ID.investment,
  investmentNumber: 'INV-0101',
  commitmentId: null,
  vehicle: ALDER,
  amount: '15000000.00',
  hasPayments: false,
  hasValue: false,
  ...overrides,
});
const other = (overrides: Partial<DealPosition> = {}): DealPosition =>
  position({
    investmentId: '00000000-0000-4000-8000-00000000d102',
    investmentNumber: 'INV-0102',
    vehicle: BIRCH,
    amount: '5000000.50',
    ...overrides,
  });

const closed = (
  positions: DealPosition[],
  overrides: Partial<OpportunityDetail> = {},
): OpportunityDetail =>
  confirmedOpportunityFixture({
    stage: 'Closed',
    companyName: 'Trial Lagoon Holdings',
    investmentId: PIPE_ID.investment,
    closing: closingSummaryFixture({ closeDate: '2026-11-30', state: 'OpsConfirmed' }),
    positions,
    ...overrides,
  });

let api: BookApi;
const onSaid = vi.fn<(tone: 'good' | 'bad', words: string) => void>();
const show = (detail: OpportunityDetail): void => {
  renderWithQuery(<DealPositionsCard detail={detail} onSaid={onSaid} />);
};
const rows = (): HTMLElement[] =>
  within(screen.getByRole('table', { name: 'Positions' }))
    .getAllByRole('row')
    .slice(1);
const press = async (name: string): Promise<void> => {
  await userEvent.click(await screen.findByRole('button', { name }));
};
const entry = (): { kind: string; values: BookValues } | undefined =>
  sentPosts().find(([path]) => path === '/api/v1/book/entries')?.[1] as never;

beforeEach(() => {
  setCredential('ops.one');
  api = mockBookApi();
  api.add('holding', {
    investmentNumber: 'INV-0101',
    company: 'Trial Lagoon Holdings',
    vehicle: ALDER.name,
    dealType: 'deal_type.co_invest_equity',
    asOf: '2026-09-30',
    cost: '4000000',
  });
  onSaid.mockReset();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

describe('what a closed deal became, on its page', () => {
  it('is every position with its vehicle, its amount and the way to it', () => {
    api.signIn(['viewer']);
    show(closed([position({ hasPayments: true, hasValue: true }), other()]));
    expect(rows().map((row) => row.textContent)).toEqual([
      `${ALDER.name}INV-0101$15.0MOn recordOn record`,
      `${BIRCH.name}INV-0102$5.0MNone yetNone yet`,
    ]);
    expect(screen.getByRole('link', { name: 'INV-0102' })).toHaveAttribute(
      'href',
      '/portfolio/00000000-0000-4000-8000-00000000d102',
    );
    expect(document.body.textContent).not.toContain(String.fromCharCode(0x2014));
  });

  it('is nothing for a deal that has not closed, or whose positions are past a wall', () => {
    show(closed([]));
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByTestId('deal-positions')).toBeNull();
  });

  it('records the payment on the close date, for the amount, in one press after a look', async () => {
    show(closed([position()]));
    await press('Record the payment of INV-0101');
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Trial Lagoon Holdings in Sample Beach Co-Invest I');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add cash flow' }));
    await waitFor(() => expect(entry()).toBeDefined());
    expect(entry()).toMatchObject({
      kind: 'cash_flow',
      values: {
        investmentNumber: 'INV-0101',
        date: '2026-11-30',
        flowType: 'flow_type.contribution',
        amount: '15000000',
      },
    });
    await waitFor(() => expect(onSaid).toHaveBeenCalledWith('good', expect.any(String)));
  });

  it('records the value at cost on the close date', async () => {
    show(closed([other({ investmentNumber: 'INV-0101' })]));
    await press('Set the value of INV-0101 at cost');
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add value' }));
    await waitFor(() => expect(entry()).toBeDefined());
    expect(entry()).toMatchObject({
      kind: 'mark',
      values: {
        investmentNumber: 'INV-0101',
        asOf: '2026-11-30',
        value: '5000000.5',
        method: 'valuation_method.cost',
      },
    });
    // Nothing is said of a currency where the deal is in the one of the book.
    expect(entry()?.values.currency ?? null).toBeNull();
  });

  it('names the currency of a deal that is in another one than the book', async () => {
    const closing = closingSummaryFixture({ closeDate: '2026-11-30', currency: 'EUR' });
    show(closed([position()], { closing }));
    await press('Record the payment of INV-0101');
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add cash flow' }));
    await waitFor(() => expect(entry()).toBeDefined());
    expect(entry()?.values).toMatchObject({ amount: '15000000', currency: 'EUR' });
  });

  it('says why both are asked for, and stops saying so once both are on record', async () => {
    const why = 'Its figures start once its payment and its first value are on record.';
    show(closed([position()]));
    expect(await screen.findByText(new RegExp(why))).toBeInTheDocument();
    cleanup();
    show(closed([position({ hasPayments: true, hasValue: true })]));
    expect(screen.queryByText(new RegExp(why))).toBeNull();
  });

  it('offers nothing to a person who enters no records, and says what is missing all the same', async () => {
    api.signIn(['viewer']);
    show(closed([position({ hasPayments: true })]));
    await waitFor(() => expect(rows()[0]).toHaveTextContent('On recordNone yet'));
    await new Promise((done) => setTimeout(done, 20));
    expect(otherButtons(document.body)).toEqual([]);
  });

  it('asks for no payment and no value of a commitment, which is called over time', async () => {
    show(
      closed([position({ commitmentId: '00000000-0000-4000-8000-00000000d201' })], {
        dealType: FUND_COMMITMENT_DEAL_TYPE,
      }),
    );
    expect(rows()[0]).toHaveTextContent('INV-0101$15.0MNone yetNone yet');
    await new Promise((done) => setTimeout(done, 20));
    expect(otherButtons(document.body)).toEqual([]);
    expect(screen.getByTestId('deal-positions')).toHaveTextContent(
      'The fund calls a commitment over time: record each call and each value as it comes.',
    );
  });
});
