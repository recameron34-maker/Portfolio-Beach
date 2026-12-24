import type {
  CompanyDetail,
  CompanyFund,
  CompanyList,
  CompanyPosition,
  CompanyRow,
  SeriesPoint,
} from '@pb/contracts';
import { AS_OF, investmentFixture, pooledFixture } from '../../test/fixtures.js';

/*
 * Companies as the API answers them, all made up: Cedar is held by a vehicle and through a fund,
 * Fern by two vehicles, Oak through the fund alone, Elm by a fund none of our vehicles is in, and
 * Moss was sold.
 */

const id = (last: string): string => `00000000-0000-4000-8000-0000000c0${last}`;
export const CO = {
  cedar: id('001'),
  fern: id('002'),
  oak: id('003'),
  elm: id('004'),
  moss: id('005'),
  coInvest: id('101'),
  coInvestTwo: id('102'),
  fund: id('201'),
  clientFund: id('202'),
  sponsor: id('301'),
} as const;

const VEHICLE_ONE = { id: CO.coInvest, name: 'Sample Beach Co-Invest I' };
const VEHICLE_TWO = { id: CO.coInvestTwo, name: 'Sample Beach Co-Invest II' };
const FUND = { id: CO.fund, name: 'Example Growth Partners IV' };
const SPONSOR = { id: CO.sponsor, name: 'Example Growth Partners' };

const NOTHING_HELD: CompanyRow['direct'] = {
  held: 0,
  sold: 0,
  vehicles: [],
  value: null,
  withoutValue: 0,
  cost: null,
  withoutCost: 0,
  share: null,
};
const NO_FUND: CompanyRow['through'] = { funds: [], estimated: 0, value: null, otherFunds: [] };

export const cedarRow = (over: Partial<CompanyRow> = {}): CompanyRow => ({
  id: CO.cedar,
  name: 'Trial Cedar Holdings',
  sector: 'sector.software',
  geography: 'geography.north_america',
  sponsors: [SPONSOR],
  direct: {
    ...NOTHING_HELD,
    held: 1,
    vehicles: [{ ...VEHICLE_ONE, holds: true }],
    value: '12000000',
    cost: '10000000',
    share: '0.3478260870',
  },
  through: { ...NO_FUND, funds: [FUND], estimated: 1, value: '3000000' },
  figures: {
    periodEnd: '2025-03-31',
    revenueLtm: '100000000.00',
    ebitdaLtm: '20000000.00',
    ev: '240000000.00',
    netDebt: '70000000.00',
    evToEbitda: '12.0000000000',
    netDebtToEbitda: '3.5000000000',
    ebitdaMargin: '0.2000000000',
    revenueYoy: '0.2500000000',
    ebitdaYoy: '-0.1000000000',
    priorYear: null,
  },
  flags: { bad: 1, watch: 2 },
  ...over,
});

export const fernRow = (over: Partial<CompanyRow> = {}): CompanyRow =>
  cedarRow({
    id: CO.fern,
    name: 'Trial Fern Logistics',
    sector: 'sector.industrials',
    direct: {
      ...NOTHING_HELD,
      held: 2,
      sold: 1,
      vehicles: [
        { ...VEHICLE_ONE, holds: true },
        { ...VEHICLE_TWO, holds: true },
      ],
      value: '13000000',
      cost: '10000000',
      share: '0.3768115942',
    },
    through: NO_FUND,
    figures: null,
    flags: { bad: 0, watch: 0 },
    ...over,
  });

export const oakRow = (over: Partial<CompanyRow> = {}): CompanyRow =>
  cedarRow({
    id: CO.oak,
    name: 'Trial Oak Group',
    geography: null,
    direct: NOTHING_HELD,
    through: { ...NO_FUND, funds: [FUND], estimated: 1, value: '800000' },
    figures: null,
    flags: { bad: 0, watch: 0 },
    ...over,
  });

export const elmRow = (over: Partial<CompanyRow> = {}): CompanyRow =>
  oakRow({
    id: CO.elm,
    name: 'Trial Elm Foods',
    sector: null,
    sponsors: [{ id: id('302'), name: 'Sample Harvest Partners' }],
    through: { ...NO_FUND, otherFunds: [{ id: CO.clientFund, name: 'Sample Harvest Fund II' }] },
    ...over,
  });

export const mossRow = (over: Partial<CompanyRow> = {}): CompanyRow =>
  oakRow({
    id: CO.moss,
    name: 'Trial Moss Dairies',
    direct: { ...NOTHING_HELD, sold: 1, vehicles: [{ ...VEHICLE_TWO, holds: false }] },
    through: NO_FUND,
    ...over,
  });

export const companyListFixture = (
  items: CompanyRow[] = [fernRow(), cedarRow(), oakRow(), elmRow(), mossRow()],
  totals: Partial<CompanyList['totals']> = {},
): CompanyList => ({
  asOf: AS_OF,
  currency: 'USD',
  items,
  totals: {
    nav: '34500000',
    withoutValue: 0,
    inFunds: { positions: 1, value: '9500000' },
    direct: {
      companies: 2,
      value: '25000000',
      withoutValue: 0,
      cost: '20000000',
      withoutCost: 0,
      share: '0.7246376812',
    },
    through: { companies: 2, funds: 1, estimated: 2, holdings: 2, value: '3800000' },
    ...totals,
  },
  calcVersion: '2.0.0',
});

export const companyPositionFixture = (over: Partial<CompanyPosition> = {}): CompanyPosition => ({
  ...investmentFixture({
    investmentNumber: 'CB-001',
    companyId: CO.cedar,
    companyName: 'Trial Cedar Holdings',
    vehicleId: CO.coInvest,
    vehicleName: 'Sample Beach Co-Invest I',
    sponsorId: CO.sponsor,
    sponsorName: 'Example Growth Partners',
    nav: '12000000',
  }),
  cost: '10000000',
  flags: [],
  ...over,
});

export const companyFundFixture = (
  over: Partial<Omit<CompanyFund, 'ours'>> = {},
  ours: Partial<CompanyFund['ours']> = {},
): CompanyFund => ({
  ...FUND,
  sponsor: SPONSOR,
  asOf: '2025-03-31',
  currency: 'USD',
  cost: '100000000.00',
  value: '150000000.00',
  ownership: '0.40000000',
  statedOn: '2025-03-31',
  finalSize: { amount: '1000000000.00', currency: 'USD' },
  ...over,
  ours: {
    committed: [{ amount: '20000000', currency: 'USD' }],
    share: '0.02',
    cost: '2000000',
    value: '3000000',
    reason: null,
    ...ours,
  },
});

const point = (periodEnd: string, value: string | null): SeriesPoint => ({ periodEnd, value });
const { priorYear: _yearBefore, ...newestQuarter } = cedarRow().figures!;

export const companyDetailFixture = (over: Partial<CompanyDetail> = {}): CompanyDetail => ({
  ...cedarRow(),
  asOf: AS_OF,
  currency: 'USD',
  description: 'Makes trial boards for sample desks.',
  hq: null,
  metrics: pooledFixture({
    count: 1,
    invested: '10000000',
    distributions: '0',
    nav: '12000000',
    grossMoic: '1.2000000000',
    grossIrr: '0.0850000000',
    irrFlag: null,
  }),
  positions: [companyPositionFixture()],
  funds: [companyFundFixture()],
  deals: [],
  quarters: [
    {
      ...newestQuarter,
      investment: { id: companyPositionFixture().id, investmentNumber: 'CB-001' },
    },
  ],
  values: [point('2024-12-31', '11000000'), point('2025-03-31', '12000000')],
  calcVersion: '2.0.0',
  ...over,
});
