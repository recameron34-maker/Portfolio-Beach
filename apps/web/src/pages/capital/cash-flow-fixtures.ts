import type { CashFlowPage, CashFlowRow, CashFlowTotals } from '@pb/contracts';

/* Payments of a made-up book, as GET /cash-flows answers them. */

export const ID = {
  vehicle: '0197a000-0000-7000-8000-00000000c001',
  secondVehicle: '0197a000-0000-7000-8000-00000000c002',
  investment: '0197a000-0000-7000-8000-00000000c003',
  fund: '0197a000-0000-7000-8000-00000000c004',
  sponsor: '0197a000-0000-7000-8000-00000000c005',
  contribution: '0197a000-0000-7000-8000-00000000c006',
  distribution: '0197a000-0000-7000-8000-00000000c007',
  fundCall: '0197a000-0000-7000-8000-00000000c008',
  notice: '0197a000-0000-7000-8000-00000000c009',
  document: '0197a000-0000-7000-8000-00000000c00a',
  secondFund: '0197a000-0000-7000-8000-00000000c00b',
  secondSponsor: '0197a000-0000-7000-8000-00000000c00c',
} as const;

/** Paid in for an investment, from a row of a file, and the call it answered. */
export const contribution = (): CashFlowRow => ({
  id: ID.contribution,
  date: '2025-05-15',
  flowType: 'flow_type.contribution',
  amount: '-1800000.00',
  currency: 'USD',
  investmentNumber: 'INV-0001',
  companyName: 'Trial Cedar Holdings',
  sponsorFundName: 'Example Growth Partners III',
  sponsorName: 'Example Growth Partners',
  vehicleName: 'Sample Beach Co-Invest I',
  clientName: null,
  note: null,
  investmentId: ID.investment,
  vehicleId: ID.vehicle,
  sponsorId: ID.sponsor,
  sponsorFundId: ID.fund,
  source: 'holdings.xlsx, sheet Cash flows, row 12',
  notice: { id: ID.notice, noticeType: 'notice_type.capital_call', dueDate: '2025-05-14' },
});

/** Received from the same investment, as a page of a document says. */
export const distribution = (): CashFlowRow => ({
  ...contribution(),
  id: ID.distribution,
  date: '2025-06-20',
  flowType: 'flow_type.distribution',
  amount: '250000.50',
  note: 'First dividend',
  source: 'Distribution notice, page 2',
  document: { id: ID.document, page: 2 },
  notice: null,
});

/** Called by a fund of a commitment that has no value on record yet. */
export const fundCall = (): CashFlowRow => ({
  ...contribution(),
  id: ID.fundCall,
  date: '2025-04-01',
  amount: '-400000.00',
  investmentNumber: null,
  companyName: null,
  sponsorFundName: 'Trial Buyout Fund V',
  sponsorName: 'Trial Partners',
  vehicleName: 'Sample Beach Fund II',
  investmentId: null,
  vehicleId: ID.secondVehicle,
  sponsorId: ID.secondSponsor,
  sponsorFundId: ID.secondFund,
  source: 'Cash flow form',
  notice: null,
});

/** What the first two of them come to, unless said otherwise. */
export const totalsOf = (over: Partial<CashFlowTotals> = {}): CashFlowTotals => ({
  currency: 'USD',
  count: 2,
  paidIn: '1800000',
  received: '250000.5',
  feesAndExpenses: '0',
  paidOut: '1800000',
  net: '-1549999.5',
  types: [
    { flowType: 'flow_type.contribution', count: 1, paidOut: '1800000', received: '0' },
    { flowType: 'flow_type.distribution', count: 1, paidOut: '0', received: '250000.5' },
  ],
  apart: [],
  shown: null,
  ...over,
});

export const cashFlowPageOf = (
  items: readonly CashFlowRow[],
  over: Partial<Omit<CashFlowPage, 'items'>> = {},
): CashFlowPage => ({ items: [...items], nextCursor: null, totals: totalsOf(), ...over });
