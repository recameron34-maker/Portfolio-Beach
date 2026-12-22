import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { coverageFixture, COVERAGE_LINE } from '../test/fixtures.js';
import { CoverageNote } from './CoverageNote.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../test/router-mock.js')).routerMock(),
);

describe('CoverageNote', () => {
  afterEach(cleanup);

  it('says nothing when every position has all of it', () => {
    const metrics = { count: 2, invested: '10000000', coverage: null };
    const { container } = render(<CoverageNote metrics={metrics} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('says what is missing and what the others come to', () => {
    render(<CoverageNote metrics={{ count: 2, invested: null, coverage: coverageFixture() }} />);
    expect(screen.getByTestId('coverage-note')).toHaveTextContent(COVERAGE_LINE);
  });

  it('leads to what would close it', () => {
    render(<CoverageNote metrics={{ count: 2, invested: null, coverage: coverageFixture() }} />);
    expect(screen.getByRole('link', { name: 'See what is missing' })).toHaveAttribute(
      'href',
      '/data/missing',
    );
  });

  it('leaves the IRR out where the figures above it show none', () => {
    const { container, rerender } = render(
      <CoverageNote
        metrics={{ count: 2, invested: null, coverage: coverageFixture() }}
        irr={false}
      />,
    );
    expect(screen.getByTestId('coverage-note')).not.toHaveTextContent('IRR');
    expect(screen.getByTestId('coverage-note')).toHaveTextContent('gross MOIC of 1.50x.');
    rerender(
      <CoverageNote
        metrics={{
          count: 2,
          invested: '10000000',
          coverage: coverageFixture({ withoutPayments: 0, withoutDates: 1, multiplesOver: null }),
        }}
        irr={false}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
