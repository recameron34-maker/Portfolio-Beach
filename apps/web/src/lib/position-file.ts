import type { InvestmentSummary, PooledMetrics } from '@pb/contracts';
import { labelOf } from './format.js';
import { inOneCurrency, irrValue } from './table-file.js';
import type { FileColumn, FileColumns } from './table-file.js';
import { entryDay } from './value-words.js';

/*
 * A table of positions as a file: the schedule of a vehicle, the positions with a sponsor and the
 * list of all of them have the same columns, and under them the same total where the page has one.
 */

type Figures = Pick<
  PooledMetrics,
  'invested' | 'distributions' | 'nav' | 'grossMoic' | 'grossIrr' | 'irrFlag'
>;
export interface PositionLine {
  /** Null in the total under the positions. */
  of: InvestmentSummary | null;
  figures: Figures;
}

export const statusWord = (active: boolean): string => (active ? 'Active' : 'Realized');

export const positionLines = (
  positions: readonly InvestmentSummary[],
  total?: Figures,
): PositionLine[] => [
  ...positions.map((position) => ({ of: position, figures: position })),
  ...(total === undefined ? [] : [{ of: null, figures: total }]),
];

const text = (
  heading: string,
  of: (position: InvestmentSummary) => string | null,
): FileColumn<PositionLine> => [heading, 'text', (line) => line.of && of(line.of)];

/** The columns, with whose the position is: the sponsor on a vehicle's page, the vehicle on a sponsor's. */
export const positionColumns = (
  whose: readonly ('Vehicle' | 'Sponsor')[],
  { distributed = true }: { distributed?: boolean } = {},
): FileColumns<PositionLine> =>
  inOneCurrency(
    [
      ['Inv #', 'text', ({ of }) => of?.investmentNumber ?? 'Total'],
      text('Company', (p) => p.companyName),
      ...whose.map((heading) =>
        text(heading, (p) => (heading === 'Vehicle' ? p.vehicleName : p.sponsorName)),
      ),
      text('Deal type', (p) => labelOf(p.dealType)),
      ['Entry', 'day', ({ of }) => of && entryDay(of)],
      ['Invested', 'money', ({ figures }) => figures.invested],
      ...(distributed
        ? [['Distributed', 'money', ({ figures }: PositionLine) => figures.distributions] as const]
        : []),
      ['NAV', 'money', ({ figures }) => figures.nav],
      ['Gross MOIC', 'multiple', ({ figures }) => figures.grossMoic],
      ['Gross IRR', 'percent', ({ figures }) => irrValue(figures)],
      text('Status', (p) => statusWord(p.isActive)),
    ],
    ({ of }) => of,
  );

/** The scheduled repayments of a loan, on its own page and in the credit book. */
export const AMORTIZATION: readonly FileColumn<{ date: string; amount: string }>[] = [
  ['Date', 'day', (a) => a.date],
  ['Amount', 'money', (a) => a.amount],
];
