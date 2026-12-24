import type { CommitmentList, FundCommitmentRow } from '@pb/contracts';
import { labelOf } from '../../lib/format.js';
import { inOneCurrency, irrValue } from '../../lib/table-file.js';
import type { FileColumn, FileColumns } from '../../lib/table-file.js';
import { termsColumns } from '../../lib/terms.js';
import { paidInBasis } from '../../lib/value-words.js';

/*
 * A table of commitments as a file. What a cell of the page says in two lines, such as what was
 * committed and when, has two columns here.
 */

export interface CommitmentLine {
  /** Null in the total under the commitments. */
  of: FundCommitmentRow | null;
  /** What the total row holds: the API totals no value and no return. */
  total?: Partial<Pick<CommitmentList['totals'], 'amount' | 'called' | 'distributed' | 'unfunded'>>;
}

export const commitmentLines = (
  rows: readonly FundCommitmentRow[],
  total?: CommitmentLine['total'],
): CommitmentLine[] => [
  ...rows.map((row) => ({ of: row })),
  ...(total === undefined ? [] : [{ of: null, total }]),
];

const LEADING = {
  'Sponsor fund': (row: FundCommitmentRow) => row.sponsorFundName,
  Sponsor: (row: FundCommitmentRow) => row.sponsorName,
  Strategy: (row: FundCommitmentRow) => labelOf(row.strategy),
  Vehicle: (row: FundCommitmentRow) => row.vehicleName,
  Client: (row: FundCommitmentRow) => row.clientName,
} as const;

/**
 * The columns: what each commitment is, in the order its page has it, what its fund charges where
 * the page says so, and then its figures.
 */
export const commitmentColumns = (
  leading: readonly (keyof typeof LEADING | 'Vintage')[],
  { withTerms = false }: { withTerms?: boolean } = {},
): FileColumns<CommitmentLine> =>
  inOneCurrency(
    [
      ...leading.map((heading, i): FileColumn<CommitmentLine> => {
        if (heading === 'Vintage') return [heading, 'year', ({ of }) => of?.vintage];
        return [
          heading,
          'text',
          ({ of }) => (of === null ? (i === 0 ? 'Total' : null) : LEADING[heading](of)),
        ];
      }),
      ...(withTerms ? termsColumns<CommitmentLine>(({ of }) => of?.terms) : []),
      ['Committed', 'money', ({ of, total }) => (of ?? total)?.amount],
      [
        'Committed on',
        'day',
        ({ of }) => (of?.commitmentDateKnown === true ? of.commitmentDate : null),
      ],
      ['Called', 'money', ({ of, total }) => (of ?? total)?.called],
      ['Payments', 'text', ({ of }) => of && paidInBasis(of, [of.called, of.distributed])],
      ['Distributed', 'money', ({ of, total }) => (of ?? total)?.distributed],
      ['Recallable', 'money', ({ of }) => of?.recallable],
      ['Unfunded', 'money', ({ of, total }) => (of ?? total)?.unfunded],
      ['NAV', 'money', ({ of }) => of?.nav],
      ['Value reported for', 'day', ({ of }) => of?.reported?.date],
      ['TVPI', 'multiple', ({ of }) => of?.tvpi],
      ['DPI', 'multiple', ({ of }) => of?.dpi],
      ['IRR', 'percent', ({ of }) => of && irrValue({ grossIrr: of.irr, irrFlag: of.irrFlag })],
    ],
    ({ of }) => of,
  );
