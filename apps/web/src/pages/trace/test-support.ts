import type {
  FigureTrace,
  TracedFigure,
  TracedPosition,
  TraceLine,
  TracedSubject,
} from '@pb/contracts';
import { AS_OF, ID, investmentFixture, pooledFixture } from '../../test/fixtures.js';
import type { LineOf } from './trace-words.js';

/* Traces as the API answers them, on made-up records (docs/12 section 4: synthetic data only). */

const id = (tail: string): string => `00000000-0000-4000-8000-0000000${tail}`;

export const REC = {
  call: id('e0001'),
  back: id('e0002'),
  mark: id('e0003'),
  said: id('e0004'),
  file: id('f0001'),
  row: id('f0002'),
  paper: id('f0003'),
} as const;

export const CALL: LineOf<'payment'> = {
  kind: 'payment',
  amount: '6900000',
  on: '2018-11-15',
  id: REC.call,
  flowType: 'flow_type.contribution',
  source: 'Opening book.xlsx, row 4 of Cash flows',
  row: { fileId: REC.file, rowId: REC.row },
  notice: null,
};
export const BACK: LineOf<'payment'> = {
  kind: 'payment',
  amount: '-2200000',
  on: '2025-07-02',
  id: REC.back,
  flowType: 'flow_type.distribution',
  source: null,
  notice: { id: ID.notice1, noticeType: 'notice_type.distribution', dueDate: '2025-07-01' },
};
export const MARK: LineOf<'mark'> = {
  kind: 'mark',
  amount: '27400000',
  on: AS_OF,
  id: REC.mark,
  periodEnd: AS_OF,
  version: 2,
  method: 'valuation_method.sponsor_mark',
  source: 'Meridian Q2 2025.pdf, page 7',
  document: { id: REC.paper, page: 7 },
};

export const tracedPosition = (overrides: Partial<TracedPosition> = {}): TracedPosition => {
  const row = investmentFixture();
  return {
    id: row.id,
    investmentNumber: row.investmentNumber,
    companyName: row.companyName,
    sponsorFundName: row.sponsorFundName,
    vehicleId: row.vehicleId,
    vehicleName: row.vehicleName,
    dealType: row.dealType,
    isActive: row.isActive,
    exitDate: row.exitDate,
    payments: row.payments,
    invested: row.invested,
    distributions: row.distributions,
    nav: row.nav,
    grossMoic: row.grossMoic,
    ...overrides,
  };
};

export const ofPosition = (
  position: Partial<Parameters<typeof investmentFixture>[0]> = {},
): TracedSubject => ({ kind: 'position', position: investmentFixture(position) });

export const ofPool = (kind: 'vehicle' | 'portfolio', metrics = pooledFixture()): TracedSubject =>
  kind === 'vehicle'
    ? { kind, id: ID.vehicle1, name: 'Beach Co-Invest Fund I', positions: 'all', metrics }
    : { kind, positions: 'active', metrics };

export const traceFixture = (
  figure: TracedFigure,
  value: string | null,
  lines: TraceLine[],
  { of = ofPosition(), withNothing = 0 }: { of?: TracedSubject; withNothing?: number } = {},
): FigureTrace => ({ asOf: AS_OF, of, figure, value, lines, withNothing, calcVersion: '0.1.0' });
