import type { CapitalLeftDetail, CapitalLeftList, CapitalLeftRow } from '@pb/contracts';
import { AS_OF } from '../../test/fixtures.js';

/*
 * What a made-up vehicle has left to invest, as the API answers it. Two clients committed 200M and
 * a third comes later. Cedar is paid and called for once more, Fern is a deal just closed with no
 * payment on record, Oak is known by a stated total, Moss was sold and gave 2M back to be called
 * again, and of a commitment of 25M to a fund 18M was called. A deal is agreed for 8M and 5M are
 * kept back: 200 - (10 + 6 + 4 + 18) - 0.02 + 2 - (2.5 + 7) - 15 - 8 - 5 = 126.48M.
 */

const id = (last: string): string => `00000000-0000-4000-8000-0000000d0${last}`;
export const LEFT = {
  vehicle: id('001'),
  other: id('002'),
  clientOne: id('101'),
  clientTwo: id('102'),
  clientThree: id('103'),
  cedar: id('201'),
  fern: id('202'),
  oak: id('203'),
  moss: id('204'),
  commitment: id('301'),
  clientCommitment: id('302'),
  fund: id('401'),
  deal: id('501'),
  reserve: id('601'),
  reserveBefore: id('602'),
} as const;

const NOTHING = { fees: '0', cameBack: '0', promised: '0' };
export type LeftInvestment = CapitalLeftDetail['investments'][number];
export const leftInvestment = (over: Partial<LeftInvestment> = {}): LeftInvestment => ({
  ...NOTHING,
  id: LEFT.cedar,
  investmentNumber: 'SB-001',
  companyName: 'Trial Cedar Holdings',
  isSold: false,
  knownBy: 'payments',
  paidIn: '10000000',
  committed: '10000000',
  committedBy: 'deal',
  open: null,
  atCost: '10000000',
  called: '2500000',
  promised: '2500000',
  takes: '12500000',
  ...over,
});

export const leftRow = (over: Partial<CapitalLeftRow> = {}): CapitalLeftRow => ({
  vehicle: { id: LEFT.vehicle, name: 'Sample Beach Co-Invest I' },
  currency: 'USD',
  investmentPeriodEnd: '2027-12-31',
  committed: '200000000',
  committedOnRecord: '200000000',
  clientsMissing: null,
  shares: '1',
  paidIn: '38000000',
  fees: '20000',
  cameBack: '2000000',
  promised: '9500000',
  countedWhole: '15000000',
  deals: '8000000',
  reserve: '5000000',
  taken: '73520000',
  left: '126480000',
  leftShare: '0.6324',
  withoutPayments: 0,
  ...over,
});

export const leftDetail = (over: Partial<CapitalLeftDetail> = {}): CapitalLeftDetail => ({
  ...leftRow(),
  asOf: AS_OF,
  clients: [
    {
      client: { id: LEFT.clientOne, name: 'Example Pension Plan' },
      amount: '120000000.00',
      date: '2022-09-30',
      closingNumber: 1,
      share: '0.60000000',
      isLater: false,
    },
    {
      client: { id: LEFT.clientTwo, name: 'Sample Insurance Company' },
      amount: '80000000.00',
      date: '2022-09-30',
      closingNumber: 1,
      share: '0.40000000',
      isLater: false,
    },
    {
      client: { id: LEFT.clientThree, name: 'Trial Endowment' },
      amount: '40000000.00',
      date: '2025-09-30',
      closingNumber: 2,
      share: null,
      isLater: true,
    },
  ],
  investments: [
    leftInvestment({
      id: LEFT.fern,
      investmentNumber: 'SB-002',
      companyName: 'Trial Fern Logistics',
      knownBy: null,
      paidIn: null,
      committed: '15000000',
      atCost: null,
      called: '0',
      promised: '15000000',
      takes: '15000000',
    }),
    leftInvestment(),
    leftInvestment({
      id: LEFT.moss,
      investmentNumber: 'SB-004',
      companyName: 'Trial Moss Bakery',
      isSold: true,
      paidIn: '6000000',
      fees: '20000',
      cameBack: '2000000',
      called: '0',
      promised: '0',
      takes: '4020000',
    }),
    leftInvestment({
      id: LEFT.oak,
      investmentNumber: 'SB-003',
      companyName: 'Trial Oak Diagnostics',
      knownBy: 'totals',
      paidIn: '4000000',
      committed: null,
      committedBy: null,
      called: '0',
      promised: '0',
      takes: '4000000',
    }),
  ],
  commitments: [
    {
      ...NOTHING,
      id: LEFT.commitment,
      fund: { id: LEFT.fund, name: 'Example Growth Partners IV' },
      amount: '25000000.00',
      date: '2023-01-15',
      isSold: false,
      knownBy: 'payments',
      paidIn: '18000000',
      promised: '7000000',
      takes: '25000000',
      investment: null,
      client: null,
    },
  ],
  outside: [],
  agreedDeals: [
    {
      id: LEFT.deal,
      name: 'Project Trial Alder',
      stage: 'Approved',
      amount: '8000000',
      basis: 'asked',
    },
  ],
  unplacedDeals: [],
  reserves: [
    {
      id: LEFT.reserve,
      asOf: '2025-01-01',
      amount: '5000000.00',
      reason: 'Follow-on for Trial Cedar Holdings',
      state: 'in_force',
    },
    {
      id: LEFT.reserveBefore,
      asOf: '2024-06-30',
      amount: '4000000.00',
      reason: 'Costs',
      state: 'replaced',
    },
  ],
  calcVersion: '1.0.0',
  ...over,
});

/** Nothing of its clients on record, and one investment nobody said the payments of. */
export const OPEN_ROW: Partial<CapitalLeftRow> = {
  clientsMissing: 'none',
  committed: null,
  committedOnRecord: '0',
  shares: null,
  paidIn: null,
  taken: null,
  left: null,
  leftShare: null,
  withoutPayments: 1,
};

export const leftList = (over: Partial<CapitalLeftList> = {}): CapitalLeftList => ({
  asOf: AS_OF,
  items: [
    leftRow(),
    leftRow({
      ...OPEN_ROW,
      vehicle: { id: LEFT.other, name: 'Trial Beach Primary Program' },
      investmentPeriodEnd: null,
      reserve: null,
    }),
  ],
  unplacedDeals: [],
  calcVersion: '1.0.0',
  ...over,
});
