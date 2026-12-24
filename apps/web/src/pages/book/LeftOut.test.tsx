import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import type { BookFinding, BookSheet } from '@pb/contracts';
import { LeftOutSection, TotalsNotice } from './LeftOut.js';

/*
 * The totals a file states, each beside what its rows add up to (decision 0041, D23). "They agree"
 * is only said where they do.
 */

afterEach(cleanup);

type Total = BookSheet['totals'][number];
const total = (row: number, change: Partial<Total> = {}): Total => ({
  row,
  field: 'value',
  label: 'Total',
  stated: '20000000.00',
  added: '20000000.00',
  agrees: true,
  ...change,
});
const said = (row: number, code: string, severity: BookFinding['severity']): BookFinding => ({
  code,
  severity,
  message: 'What the reader says of it.',
  field: 'value',
  cell: `C${row}`,
});
const sheet = (totals: Total[], findings: BookFinding[]): BookSheet => ({
  name: 'Holdings',
  use: true,
  kind: 'holding',
  confidence: 'sure',
  headerRow: 1,
  scale: '1',
  columns: [{ letter: 'C', heading: 'Value', field: 'value', scale: '1', samples: [] }],
  fixed: [],
  needs: [],
  skipped: [],
  totals,
  findings,
  rowCount: 2,
});
const lines = (of: BookSheet): string[] => {
  render(<LeftOutSection sheets={[of]} rows={[]} paper={false} choices={{}} />);
  return within(screen.getByRole('list', { name: 'Totals in the file' }))
    .getAllByRole('listitem')
    .map((line) => line.textContent ?? '');
};

describe('a total that a file states', () => {
  it('has no sum beside it where its rows are in two currencies', () => {
    const of = sheet([total(4, { agrees: false })], [said(4, 'total_mixed', 'note')]);
    expect(lines(of)).toEqual([
      'Row 4Total, value: the file says 20,000,000. Its rows are in more than one currency, so there is no one sum to hold it against.Not compared',
    ]);
    cleanup();
    render(<TotalsNotice sheets={[of]} />);
    expect(screen.queryByTestId('totals-apart')).toBeNull();
  });

  it('is said to be apart by what rounding can explain, not that it does', () => {
    const near = total(4, { added: '19995000.00', agrees: false });
    const far = total(5, { added: '19975000.00', agrees: false });
    const of = sheet(
      [near, far, total(6)],
      [said(4, 'total_rounded', 'note'), said(5, 'total_disagrees', 'warning')],
    );
    expect(lines(of)).toEqual([
      'Row 5Total, value: the file says 20,000,000, the rows read from it add up to 19,975,000.25,000 apart',
      'Row 4Total, value: the file says 20,000,000, the rows read from it add up to 19,995,000.5,000 apart, which rounding can explain',
      'Row 6Total, value: the file says 20,000,000, the rows read from it add up to 20,000,000.They agree',
    ]);
  });
});

describe('a total that a paper prints', () => {
  it('is found by its page, since no line of it has a number', () => {
    expect(lines(sheet([total(1, { page: 3 })], []))).toEqual([
      'Page 3Total, value: the paper says 20,000,000, the rows read from it add up to 20,000,000.They agree',
    ]);
  });
});

describe('what a sheet that is laid out as a paper says besides', () => {
  const page: BookSheet = {
    ...sheet([], []),
    name: 'Q2 2026',
    headerRow: null,
    columns: [
      {
        letter: 'K',
        heading: 'Management fees',
        field: null,
        scale: '1',
        samples: ['x'],
        cell: 'B9',
      },
    ],
  };

  it('is said in the words of its reader, and not column by column', () => {
    const besides: BookFinding = {
      ...said(9, 'no_field', 'note'),
      message: 'The sheet also gives figures the book has no field for: management fees 75,000.',
    };
    render(
      <LeftOutSection
        sheets={[{ ...page, findings: [besides] }]}
        rows={[]}
        paper={false}
        choices={{}}
      />,
    );
    const [line, ...others] = within(screen.getByRole('list', { name: 'Left out' })).getAllByRole(
      'listitem',
    );
    expect(line).toHaveTextContent(`Other figures${besides.message}`);
    expect(others).toEqual([]);
  });

  it('is nothing where every figure has its place', () => {
    render(<LeftOutSection sheets={[page]} rows={[]} paper={false} choices={{}} />);
    expect(screen.getByText('Nothing: every figure found on it has its place')).toBeInTheDocument();
  });
});

describe('what a page of labels says and the portal keeps nowhere', () => {
  it('is named by the cell of its label', () => {
    const page: BookSheet = {
      ...sheet([], []),
      headerRow: null,
      columns: [{ letter: 'A7', heading: 'Hurdle', field: null, scale: '1', samples: ['8%'] }],
    };
    render(<LeftOutSection sheets={[page]} rows={[]} paper={false} choices={{}} />);
    expect(screen.getByText('Cell A7')).toBeInTheDocument();
    expect(screen.queryByText('Column A7')).toBeNull();
  });
});
