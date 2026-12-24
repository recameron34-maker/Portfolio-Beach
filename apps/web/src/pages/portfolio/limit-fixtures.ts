import type { DealLimit, DealLimits, LimitLine, LimitList, LimitRow } from '@pb/contracts';
import { AS_OF } from '../../test/fixtures.js';

/*
 * The limits of a made-up vehicle, as the API answers them. Its clients committed 200M: 15% of it
 * in one company is 30M, of which Cedar has 27.2M; 25% with one sponsor is 50M, and 52M stand
 * there; 35% in one sector is 70M, of which 40M are in healthcare and 9M in no sector on record.
 */

const id = (last: string): string => `00000000-0000-4000-8000-0000000e0${last}`;
export const LIMIT = {
  vehicle: id('001'),
  otherVehicle: id('002'),
  client: id('101'),
  company: id('201'),
  sponsor: id('202'),
  sector: id('203'),
  fund: id('204'),
  cedar: id('301'),
  fern: id('302'),
  moss: id('303'),
  growthPartners: id('401'),
  document: id('501'),
  deal: id('601'),
} as const;
export const VEHICLE = {
  kind: 'vehicle',
  id: LIMIT.vehicle,
  name: 'Sample Beach Co-Invest I',
} as const;
export const CLIENT = { kind: 'client', id: LIMIT.client, name: 'Example Pension Plan' } as const;

type Measured = NonNullable<DealLimit['after']>;
export const dealMeasured = (over: Partial<Measured> = {}): Measured => ({
  known: '27200000',
  amount: '27200000',
  share: '0.136',
  room: '2800000',
  standing: 'near',
  reason: null,
  ...over,
});
export const limitLine = ({
  id = LIMIT.cedar,
  name = 'Trial Cedar Holdings',
  ...over
}: Partial<LimitLine> = {}): LimitLine => ({ id, name, ...dealMeasured(over) });
const FERN = limitLine({
  id: LIMIT.fern,
  name: 'Trial Fern Logistics',
  known: '15000000',
  amount: '15000000',
  share: '0.075',
  room: '15000000',
  standing: 'within',
});

/** A limit and what it comes to, as a list and a deal both have it. */
const IN_FORCE = {
  id: LIMIT.company,
  holder: VEHICLE,
  measure: 'limit_measure.company',
  limit: '0.15',
  asOf: '2025-01-01',
  document: 'Limited partnership agreement',
  page: '24',
  documentId: LIMIT.document,
  note: null,
  currency: 'USD',
  committed: '200000000',
  allowed: '30000000',
} as const;
export const limitRow = (over: Partial<LimitRow> = {}): LimitRow => ({
  ...IN_FORCE,
  standing: 'near',
  reason: null,
  lines: [limitLine(), FERN],
  others: 3,
  unplaced: { known: '0', items: [] },
  withoutAmount: [],
  withoutShare: [],
  ...over,
});
export const sponsorLimit = (over: Partial<LimitRow> = {}): LimitRow =>
  limitRow({
    id: LIMIT.sponsor,
    measure: 'limit_measure.sponsor',
    limit: '0.25',
    documentId: null,
    allowed: '50000000',
    standing: 'over',
    lines: [
      limitLine({
        id: LIMIT.growthPartners,
        name: 'Example Growth Partners',
        known: '52000000',
        amount: '52000000',
        share: '0.26',
        room: '-2000000',
        standing: 'over',
      }),
    ],
    others: 0,
    ...over,
  });
export const sectorLimit = (over: Partial<LimitRow> = {}): LimitRow =>
  limitRow({
    id: LIMIT.sector,
    measure: 'limit_measure.sector',
    limit: '0.35',
    document: null,
    page: null,
    documentId: null,
    note: 'More with the consent of its committee',
    allowed: '70000000',
    standing: 'within',
    lines: [
      limitLine({
        id: null,
        name: 'sector.healthcare',
        known: '40000000',
        amount: '40000000',
        share: '0.2',
        room: '30000000',
        standing: 'within',
      }),
    ],
    others: 0,
    unplaced: {
      known: '9000000',
      items: [{ kind: 'investment', id: LIMIT.moss, name: 'Trial Moss Bakery' }],
    },
    ...over,
  });
/** One that nothing counts against yet. */
export const fundLimit = (over: Partial<LimitRow> = {}): LimitRow =>
  limitRow({
    id: LIMIT.fund,
    measure: 'limit_measure.fund',
    limit: '0.1',
    document: null,
    page: null,
    documentId: null,
    allowed: '20000000',
    standing: 'within',
    lines: [],
    others: 0,
    ...over,
  });

export const limitListOf = (
  items: LimitRow[] = [limitRow(), sponsorLimit(), sectorLimit(), fundLimit()],
  over: Partial<LimitList> = {},
): LimitList => ({
  asOf: AS_OF,
  nearAt: '0.9',
  items,
  ended: [],
  later: [],
  calcVersion: '1.0.0',
  ...over,
});

/** 14.6M more in a company of which the vehicle has 15M: 14.8% of what was committed. */
export const dealLimit = (over: Partial<DealLimit> = {}): DealLimit => ({
  ...IN_FORCE,
  place: { id: LIMIT.fern, name: 'Trial Fern Logistics' },
  takes: '14600000',
  basis: 'received',
  before: dealMeasured({
    known: '15000000',
    amount: '15000000',
    share: '0.075',
    room: '15000000',
    standing: 'within',
  }),
  after: dealMeasured({
    known: '29600000',
    amount: '29600000',
    share: '0.148',
    room: '400000',
  }),
  ...over,
});

export const dealLimitsOf = (
  items: DealLimit[] = [dealLimit()],
  over: Partial<DealLimits> = {},
): DealLimits => ({
  opportunityId: LIMIT.deal,
  asOf: AS_OF,
  nearAt: '0.9',
  open: null,
  items,
  withoutLimit: [],
  calcVersion: '1.0.0',
  ...over,
});
