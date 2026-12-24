import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NavTrendCard } from './NavTrendCard.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../test/router-mock.js')).routerMock(),
);

const EM_DASH = String.fromCharCode(0x2014);

describe('NavTrendCard', () => {
  afterEach(cleanup);

  it('charts the calculable quarters, leaves a gap for the rest and names them under the chart', async () => {
    const { container } = render(
      <NavTrendCard
        points={[
          { periodEnd: '2024-09-30', value: '100000000.00' },
          { periodEnd: '2024-12-31', value: null },
          { periodEnd: '2025-03-31', value: '110000000.00' },
          { periodEnd: '2025-06-30', value: '125000000.00' },
        ]}
        testId="nav"
      />,
    );
    expect(screen.getByRole('group', { name: 'NAV by quarter' })).toBeInTheDocument();
    expect(
      screen.getByText('Each at its latest Locked mark with cash since, last 4 quarters'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('nav-gaps')).toHaveTextContent(
      'Not calculable for Q4 2024: a position held then, or one with no investment date on record, had no Locked mark for that quarter or an earlier one.',
    );
    // Two runs, a lone point at Q3 2024 and a line from Q1 2025: nothing is drawn across Q4 2024.
    expect(container.querySelectorAll('path[fill="none"]')).toHaveLength(1);
    expect(container.querySelectorAll('circle[r="2.5"]')).toHaveLength(1);
    expect(container.textContent).toContain('from $100.0M in Q3 2024 to $125.0M in Q2 2025');
    await userEvent.click(screen.getByRole('button', { name: 'Show table' }));
    const table = screen.getByRole('table', { name: 'NAV by quarter, as a table' });
    expect(table).toHaveTextContent('Q4 2024-');
    expect(container.textContent).not.toContain(EM_DASH);
  });

  it('counts the gaps once there are more than three', () => {
    render(
      <NavTrendCard
        points={[
          { periodEnd: '2024-03-31', value: null },
          { periodEnd: '2024-06-30', value: null },
          { periodEnd: '2024-09-30', value: null },
          { periodEnd: '2024-12-31', value: null },
          { periodEnd: '2025-03-31', value: '110000000.00' },
          { periodEnd: '2025-06-30', value: '125000000.00' },
        ]}
        testId="nav"
      />,
    );
    // The chart's title is the section's only title, and its heading.
    expect(screen.getAllByRole('heading')).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 2, name: 'NAV by quarter' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'NAV by quarter' })).toBeInTheDocument();
    expect(screen.getByTestId('nav-gaps')).toHaveTextContent(/^Not calculable for 4 quarters:/);
  });

  it('says there is no trend yet with fewer than two calculable quarters', () => {
    render(
      <NavTrendCard
        points={[
          { periodEnd: '2025-03-31', value: null },
          { periodEnd: '2025-06-30', value: '125000000.00' },
        ]}
        testId="nav"
        emptyTestId="nav-empty"
      />,
    );
    expect(screen.getByTestId('nav-empty')).toHaveTextContent(
      'No NAV trend yet' +
        'The trend needs at least two quarters in which every position held has a Locked mark. A position with no investment date on record counts as held.',
    );
    expect(screen.queryByRole('group', { name: 'NAV by quarter' })).not.toBeInTheDocument();
    // The section keeps its heading with no chart under it.
    expect(screen.getByRole('heading', { level: 2, name: 'NAV by quarter' })).toBeInTheDocument();
    expect(screen.queryByTestId('nav-gaps')).not.toBeInTheDocument();
    expect(screen.queryByTestId('nav-rates')).not.toBeInTheDocument();
  });

  it('says so where an exchange rate is all a trend waits for, and which', () => {
    const waits = { value: null, ratesMissing: [{ currency: 'EUR', days: ['2023-12-31'] }] };
    render(
      <NavTrendCard
        points={[
          { periodEnd: '2024-09-30', value: null },
          { periodEnd: '2024-12-31', ...waits },
          { periodEnd: '2025-03-31', ...waits },
        ]}
        testId="nav"
        emptyTestId="nav-empty"
      />,
    );
    expect(screen.getByTestId('nav-empty')).toHaveTextContent(
      'No NAV trend yet' +
        'The trend needs at least two quarters in which every position held has a Locked mark, and an exchange rate for one in another currency. A position with no investment date on record counts as held.',
    );
    const line = screen.getByTestId('nav-rates');
    expect(line).toHaveTextContent(
      'Not calculable for Q4 2024 and Q1 2025: no exchange rate for EUR on Dec 31, 2023. See what is missing.',
    );
    expect(within(line).getByRole('link', { name: 'See what is missing' })).toHaveAttribute(
      'href',
      '/data/missing',
    );
  });
});
