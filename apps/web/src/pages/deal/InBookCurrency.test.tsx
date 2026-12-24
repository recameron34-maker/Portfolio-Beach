import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import type { InvestmentDetail } from '@pb/contracts';
import { mockApi, ok } from '../../test/api-mock.js';
import { commitmentFixture, commitmentListFixture } from '../../test/fixtures-capital.js';
import { euroDetail, waitingDetail } from '../../test/fixtures-currency.js';
import {
  DEAL_ID,
  DEAL_PATHS,
  dealDetailFixture,
  FUND_COMMITMENT_ID,
  fundDetailFixture,
} from '../../test/fixtures-deal.js';
import { renderWithQuery } from '../../test/render.js';
import { MISSING } from '../../lib/format.js';
import { DealWorkspace } from './DealWorkspace.js';

vi.mock('@tanstack/react-router', async () => {
  const { routerMock } = await import('../../test/router-mock.js');
  const { DEAL_ID: id } = await import('../../test/fixtures-deal.js');
  return { ...routerMock(), useParams: () => ({ id }) };
});

const show = async (detail: InvestmentDetail, more = {}): Promise<void> => {
  mockApi({ [DEAL_PATHS.detail]: ok(detail), ...more });
  renderWithQuery(<DealWorkspace />);
  await screen.findByTestId('detail-banner');
};
const tile = (name: string): HTMLElement =>
  within(screen.getByTestId('deal-tiles')).getByRole('group', { name });
const line = (): HTMLElement => screen.getByTestId('deal-in-book-currency');

describe('the page of a position that is kept in another currency', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('shows its own figures first, the ones of the lists beside each, and at which rates', async () => {
    await show(euroDetail());
    expect(screen.getByTestId('detail-banner')).toHaveTextContent('Kept in EUR');
    expect(tile('Invested capital')).toHaveTextContent('EUR 10.0M$12.0M');
    expect(tile('Current NAV')).toHaveTextContent('EUR 12.1M$13.3M');
    expect(tile('Gross MOIC')).toHaveTextContent('1.41x1.28x in USD');
    expect(tile('Gross IRR')).toHaveTextContent('14.3%10.2% in USD');
    expect(line()).toHaveTextContent(
      /^In US dollars: each payment at the exchange rate of its own day and the value at 1\.1000 US dollars for 1 EUR on Dec 29, 2023, the last before Dec 31, 2023\.$/,
    );
  });

  it('names the rate a figure waits for, with a way to what is missing, and shows no figure in its place', async () => {
    await show(waitingDetail());
    // In its own currency nothing is open.
    expect(tile('Gross MOIC')).toHaveTextContent('1.41x');
    expect(tile('Gross MOIC')).not.toHaveTextContent('USD');
    expect(tile('Gross IRR')).toHaveTextContent('14.3%');
    expect(tile('Gross IRR')).not.toHaveTextContent('USD');
    expect(line()).toHaveTextContent(
      'Not calculable in US dollars: what was received, the gross MOIC and the gross IRR. No exchange rate for EUR on Jun 30, 2022. See what is missing.',
    );
    expect(within(line()).getByRole('link', { name: 'See what is missing' })).toHaveAttribute(
      'href',
      '/data/missing',
    );
    expect(screen.getByTestId('deal-tiles')).not.toHaveTextContent(MISSING);
  });

  it('says nothing of a currency on the page of a position in the one of the book', async () => {
    await show(dealDetailFixture());
    expect(screen.getByTestId('detail-banner')).not.toHaveTextContent('Kept in');
    expect(screen.queryByTestId('deal-in-book-currency')).not.toBeInTheDocument();
    expect(tile('Invested capital')).toHaveTextContent('$6.9M');
  });

  it('shows a fund position by its own commitment, and the one of the list beside it', async () => {
    const own = commitmentFixture({
      id: FUND_COMMITMENT_ID,
      positionId: DEAL_ID,
      sponsorFundName: 'Example Dune Partners II',
      amount: '20000000.00',
      called: '12000000',
      distributed: '0',
      recallable: '0',
      unfunded: '8000000',
      nav: '12500000',
    });
    const usedOpen = {
      currency: 'EUR',
      day: '2025-06-30',
      date: '2025-06-27',
      dollars: '1.0900000000',
    };
    const listed = {
      ...own,
      amount: '21800000',
      called: '12960000',
      unfunded: '8720000',
      converted: { from: 'EUR', openAt: [usedOpen] },
    };
    const list = commitmentListFixture();
    const { inBookCurrency, reported } = euroDetail();
    if (inBookCurrency === undefined) throw new Error('the position is in another currency');
    await show(
      fundDetailFixture({
        currency: 'EUR',
        commitment: own,
        nav: '12500000',
        navDate: '2023-12-31',
        reported,
        inBookCurrency: { ...inBookCurrency, invested: '12960000', nav: '13750000' },
      }),
      { '/api/v1/commitments': ok({ ...list, items: [...list.items, listed] }) },
    );
    await vi.waitFor(() => expect(tile('Committed')).toHaveTextContent('EUR 20.0M$21.8M'));
    expect(tile('Called')).toHaveTextContent('EUR 12.0M$13.0M');
    expect(tile('Unfunded')).toHaveTextContent('EUR 8.0M$8.7M');
    expect(tile('NAV')).toHaveTextContent('EUR 12.5M$13.8M');
    expect(line()).toHaveTextContent(
      'what is still open at 1.0900 US dollars for 1 EUR on Jun 27, 2025, the last before Jun 30, 2025.',
    );
  });
});
