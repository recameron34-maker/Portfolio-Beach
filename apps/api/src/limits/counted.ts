import { D, ONE, ZERO } from '@pb/calc';
import type { Decimal, LimitInput } from '@pb/calc';
import type { CountedOne, LimitMeasure, LimitPlace } from '@pb/contracts';
import { isNotStated } from '../book/model.js';
import { leftOf } from '../capital-left/holdings.js';
import type { CommitmentHolding, DealPart, VehicleHoldings } from '../capital-left/holdings.js';
import { canonicalName } from '../pipeline/convert.js';
import { NOT_VISIBLE } from '../pipeline/rows.js';
import type { LoadedOpportunity } from '../pipeline/rows.js';
import { FUND_COMMITMENT_DEAL_TYPE } from '../portfolio/commitment-position.js';
import type { InvestmentBaseRow } from '../portfolio/loaders.js';

/*
 * What counts against the limits of a vehicle and of a client, and where each of it belongs (docs/08
 * rule 27.5, decision 0041 D27). Pure over what holdings.ts read for the caller.
 */

/** A company, a sponsor, a sector, a region or a fund; `key` is the same for everything in it. */
export interface Place extends LimitPlace {
  key: string;
}

/**
 * Where something belongs, by what a limit is on: null while that is not on record. What it has
 * none of is left out: a fund has no company, no sector and no region of its own (decision 0027),
 * and a company no fund.
 */
export type Places = Readonly<Partial<Record<LimitMeasure, Place | null>>>;

export interface Counted extends CountedOne {
  vehicleId: string;
  places: Places;
  /** Null where it is not on record. */
  amount: Decimal | null;
}

/** All that is compared with the limits of one vehicle or one client. */
export interface Exposure {
  /** What was committed; null while that is not known to be all of it. */
  committed: Decimal | null;
  counted: readonly Counted[];
  /** The vehicles of which the share of the client is not on record, so that nothing says what it has of them. */
  withoutShare: readonly { id: string; name: string }[];
}

/* ---- where it belongs ---- */

const onRecord = (id: string, name: string): Place => ({ key: id, id, name });
const coded = (code: string | null): Place | null =>
  code === null ? null : { key: code, id: null, name: code };
/** A sponsor nobody has named is a gap, not one of the sponsors. */
const sponsorOf = (id: string, name: string): Place | null =>
  isNotStated(name) ? null : onRecord(id, name);
/** A company or a fund a deal names that nothing on record is known to be: the same for two deals that name it. */
const onlyNamed = (name: string): Place => ({ key: `name:${canonicalName(name)}`, id: null, name });

function placesOfInvestment(row: InvestmentBaseRow): Places {
  const sponsor = sponsorOf(row.sponsorId, row.sponsorName);
  if (row.dealType !== FUND_COMMITMENT_DEAL_TYPE)
    return {
      'limit_measure.company': onRecord(row.companyId, row.companyName),
      'limit_measure.sponsor': sponsor,
      'limit_measure.sector': coded(row.sector),
      'limit_measure.region': coded(row.geography),
    };
  // The value of a fund with no commitment beside it: its company stands in for the fund.
  const fund =
    row.sponsorFundId === null
      ? onlyNamed(row.companyName)
      : onRecord(row.sponsorFundId, row.sponsorFundName ?? row.companyName);
  return { 'limit_measure.fund': fund, 'limit_measure.sponsor': sponsor };
}

const placesOfCommitment = ({ row }: CommitmentHolding['commitment']): Places => ({
  'limit_measure.fund': onRecord(row.sponsorFundId, row.sponsorFundName),
  'limit_measure.sponsor': sponsorOf(row.sponsorId, row.sponsorName),
});

/** A company or a fund on record; `canonicalName` is the name as a deal's is compared with it. */
interface Named {
  id: string;
  name: string;
  canonicalName: string;
}
export interface KnownCompany extends Named {
  sector: string | null;
  geography: string | null;
}
/**
 * The companies and the funds on record, found by the id or by the name: a deal is linked to its
 * company only when it closes, and by that name it will be (convert.ts).
 */
export interface Known {
  companies: ReadonlyMap<string, KnownCompany>;
  funds: ReadonlyMap<string, Named>;
}
export const knownBy = (companies: readonly KnownCompany[], funds: readonly Named[]): Known => ({
  companies: new Map(
    companies.flatMap((one) => [[one.id, one] as const, [one.canonicalName, one] as const]),
  ),
  funds: new Map(funds.map((one) => [one.canonicalName, one])),
});

/** Where a deal will belong: with what is on record of its company, or else with what the deal says. */
export function placesOfDeal(deal: LoadedOpportunity, { companies, funds }: Known): Places {
  const sponsor = sponsorOf(deal.sponsorId, deal.sponsorName ?? NOT_VISIBLE);
  const name = canonicalName(deal.companyName);
  if (deal.dealType === FUND_COMMITMENT_DEAL_TYPE) {
    const known = funds.get(name);
    const named =
      known === undefined ? onlyNamed(deal.companyName) : onRecord(known.id, known.name);
    return {
      'limit_measure.fund':
        deal.sponsorFundId === null
          ? named
          : onRecord(deal.sponsorFundId, deal.sponsorFundName ?? NOT_VISIBLE),
      'limit_measure.sponsor': sponsor,
    };
  }
  const { portfolioCompanyId: id } = deal;
  const known = companies.get(id ?? name);
  const named = id === null ? onlyNamed(deal.companyName) : onRecord(id, deal.companyName);
  return {
    'limit_measure.company': known === undefined ? named : onRecord(known.id, known.name),
    'limit_measure.sponsor': sponsor,
    'limit_measure.sector': coded(known?.sector ?? deal.sector),
    'limit_measure.region': coded(known?.geography ?? deal.geography),
  };
}

/* ---- what counts ---- */

/** Of what one vehicle holds or has agreed to, how much counts: all of it, or the part of one client. */
interface Shares {
  /** Of what the vehicle holds for all of its clients. */
  pooled: (amount: Decimal | null) => Decimal | null;
  /** Of what is for one client alone. */
  own: (clientId: string, amount: Decimal) => Decimal;
}

const partOf = (
  { pooled, own }: Shares,
  clientId: string | null,
  amount: Decimal,
): Decimal | null => (clientId === null ? pooled(amount) : own(clientId, amount));

const partsOf = (shares: Shares, parts: readonly DealPart[]): Decimal | null =>
  parts.reduce<Decimal | null>((sum, { clientId, amount }) => {
    const part = partOf(shares, clientId, amount);
    return sum === null || part === null ? null : sum.plus(part);
  }, ZERO);

function countedOf(
  { vehicle, investments, commitments, deals }: VehicleHoldings,
  known: Known,
  shares: Shares,
): Counted[] {
  const vehicleId = vehicle.id;
  const all = [
    ...investments.map(({ position: { row }, counts }): Counted => ({
      vehicleId,
      kind: 'investment',
      id: row.id,
      name: row.companyName,
      places: placesOfInvestment(row),
      amount: shares.pooled(counts),
    })),
    ...commitments.map(({ commitment, counts }): Counted => ({
      vehicleId,
      kind: 'commitment',
      id: commitment.row.id,
      name: commitment.row.sponsorFundName,
      places: placesOfCommitment(commitment),
      amount: partOf(shares, commitment.clientId, counts),
    })),
    ...deals.map(({ deal: { row }, parts }): Counted => ({
      vehicleId,
      kind: 'deal',
      id: row.id,
      name: row.name,
      places: placesOfDeal(row, known),
      amount: partsOf(shares, parts),
    })),
  ];
  // One sold, paid back or another client's counts nothing: it is in no line.
  return all.filter(({ amount }) => amount?.isZero() !== true);
}

const WHOLE: Shares = { pooled: (amount) => amount, own: (_client, amount) => amount };

/** What a client has of one vehicle: nothing of one it did not commit to, and not known without its share. */
function sharesOf(
  { clients }: VehicleHoldings,
  clientId: string,
  asOf: string,
): Shares & { committed: Decimal | null } {
  const its = clients.find(({ client, date }) => client.id === clientId && date <= asOf);
  const share = its === undefined ? ZERO : its.share === null ? null : D(its.share);
  return {
    committed: its === undefined ? null : D(its.amount),
    pooled: (amount) => {
      if (share?.isZero() === true) return ZERO;
      return share === null || amount === null ? null : amount.times(share);
    },
    own: (client, amount) => (client === clientId ? amount : ZERO),
  };
}

/** What counts for a vehicle: all it holds and has agreed to, beside what its clients committed. */
export function exposureOfVehicle(held: VehicleHoldings, known: Known, asOf: string): Exposure {
  const { committed } = leftOf(held, asOf);
  return {
    committed: committed === null ? null : D(committed),
    counted: countedOf(held, known, WHOLE),
    withoutShare: [],
  };
}

/**
 * What counts for a client: its share of what each vehicle it committed to holds and has agreed to,
 * and what is its own alone. Its own commitments to funds beside a pool are committed on top of what
 * it committed to the vehicle.
 */
export function exposureOfClient(
  all: readonly VehicleHoldings[],
  known: Known,
  clientId: string,
  asOf: string,
): Exposure {
  const each = all.map((held) => {
    const { vehicle, commitments, outside } = held;
    const shares = sharesOf(held, clientId, asOf);
    // One paid from what it committed to the vehicle is not committed a second time.
    const beside = (shares.committed === null ? [...commitments, ...outside] : outside).filter(
      ({ commitment, isSold }) => commitment.clientId === clientId && !isSold,
    );
    return {
      vehicle: { id: vehicle.id, name: vehicle.name },
      hasShare: shares.pooled(ONE) !== null,
      committed: beside.reduce(
        (sum, { commitment: { row } }) => sum.plus(row.amount),
        shares.committed ?? ZERO,
      ),
      counted: countedOf({ ...held, commitments: [...commitments, ...outside] }, known, shares),
    };
  });
  return {
    committed: each.reduce((sum, one) => sum.plus(one.committed), ZERO),
    counted: each.flatMap(({ counted }) => counted),
    withoutShare: each
      .filter(({ hasShare, counted }) => !hasShare && counted.some(({ amount }) => amount === null))
      .map(({ vehicle }) => vehicle),
  };
}

/** What a client takes of a deal by the lines of one vehicle. */
export const clientTakes = (
  held: VehicleHoldings,
  clientId: string,
  asOf: string,
  parts: readonly DealPart[],
): Decimal | null => partsOf(sharesOf(held, clientId, asOf), parts);

/* ---- the lines of one limit ---- */

export interface Lined {
  /** By the key of the line. */
  places: ReadonlyMap<string, Place>;
  lines: LimitInput['lines'];
  /** What counts and belongs to a line nobody has named. */
  unplaced: readonly Counted[];
}

/** What counts, by what a limit is on. */
export function linedBy(measure: LimitMeasure, counted: readonly Counted[]): Lined {
  const places = new Map<string, Place>();
  const amounts = new Map<string, (Decimal | null)[]>();
  const unplaced: Counted[] = [];
  for (const one of counted) {
    const place = one.places[measure];
    if (place === undefined) continue;
    if (place === null) {
      unplaced.push(one);
      continue;
    }
    places.set(place.key, places.get(place.key) ?? place);
    amounts.set(place.key, [...(amounts.get(place.key) ?? []), one.amount]);
  }
  return {
    places,
    lines: [...amounts].map(([key, its]) => ({ key, amounts: its })),
    unplaced,
  };
}
