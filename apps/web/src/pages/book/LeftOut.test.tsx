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

  it('is told from the total of the next vehicle on the same row', () => {
    const of = (cell: string, name: string, added: string): Total =>
      total(4, { cell, label: `Total (${name})`, added, agrees: false });
    const own = sheet(
      [
        of('C4', 'Sample Beach Co-Invest I', '19995000.00'),
        of('F4', 'Sample Beach Co-Invest II', '15000000.00'),
      ],
      [said(4, 'total_rounded', 'note'), { ...said(4, 'total_disagrees', 'warning'), cell: 'F4' }],
    );
    expect(lines(own)).toEqual([
      'Row 4Total (Sample Beach Co-Invest II), value: the file says 20,000,000, the rows read from it add up to 15,000,000.5,000,000 apart',
      'Row 4Total (Sample Beach Co-Invest I), value: the file says 20,000,000, the rows read from it add up to 19,995,000.5,000 apart, which rounding can explain',
    ]);
    cleanup();
    render(<TotalsNotice sheets={[own]} />);
    expect(screen.getByTestId('totals-apart').textContent).toContain(
      'A total in the file is not what its rows add up to.',
    );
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

describe('the columns of two entries over the same rows', () => {
  const column = (letter: string, heading: string, field: string | null) => ({
    letter,
    heading,
    field,
    scale: '1' as const,
    samples: ['30.1'],
  });
  const besides = (severity: BookFinding['severity'], message: string): BookFinding => ({
    code: 'second_kind',
    severity,
    message,
    field: null,
    cell: null,
  });
  const first: BookSheet = {
    ...sheet([], []),
    name: 'Monitoring',
    columns: [
      column('C', 'Cost', 'cost'),
      column('D', 'LTM EBITDA', null),
      column('E', 'Rating', null),
    ],
    findings: [
      { ...besides('warning', 'Nothing goes by that name.'), code: 'column_unknown', cell: 'E1' },
      besides('note', '"Monitoring, company figures" reads it.'),
    ],
  };
  const second: BookSheet = {
    ...first,
    name: 'Monitoring, company figures',
    kind: 'quarter',
    columns: [column('D', 'LTM EBITDA', 'ebitdaLtm'), column('E', 'Rating', null)],
    findings: [besides('note', 'It has the same rows as "Monitoring".')],
  };
  const left = (...sheets: BookSheet[]): string[] => {
    render(<LeftOutSection sheets={sheets} rows={[]} paper={false} choices={{}} />);
    return within(screen.getByRole('list', { name: 'Left out' }))
      .getAllByRole('listitem')
      .map((line) => line.textContent ?? '');
  };

  it('are left out only where neither of the two reads them, and once', () => {
    expect(left(first, second)).toEqual([
      'Monitoring, column ENothing goes by that name.Rating, 30.1',
    ]);
  });

  it('are left out with the reason where the second is not read', () => {
    const why = 'No date here is the end of a quarter.';
    const [unknown] = first.findings;
    if (unknown === undefined) throw new Error('no finding');
    const alone = { ...first, findings: [unknown, besides('warning', why)] };
    expect(left(alone)).toEqual([
      `Column D${why}LTM EBITDA, 30.1`,
      'Column ENothing goes by that name.Rating, 30.1',
    ]);
  });
});
