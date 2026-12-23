import { Inject, Injectable } from '@nestjs/common';
import type { AdapterSet, Principal } from '@pb/adapters';
import { CALC_VERSION, capitalLeft } from '@pb/calc';
import type { CapitalLeft } from '@pb/calc';
import type { CapitalLeftDetail, CapitalLeftList, CapitalLeftRow } from '@pb/contracts';
import { ADAPTERS } from '../common/tokens.js';
import { compareDecimalDesc, compareText } from '../common/order.js';
import { ProblemError } from '../common/problem.js';
import { DbService } from '../db/db.service.js';
import { str } from '../portfolio/metrics.js';
import { loadVehicleHoldings } from './holdings.js';
import type { AgreedDeal, VehicleHoldings } from './holdings.js';

/** The reserve in force on the day: the newest that is not of a later one. */
const inForce = ({ reserves }: VehicleHoldings, asOf: string) =>
  reserves.find((reserve) => reserve.asOf <= asOf);

/** Rule 27.4 for one vehicle, over what it holds. */
const leftOf = (held: VehicleHoldings, asOf: string): CapitalLeft =>
  capitalLeft({
    asOf,
    clients: held.clients,
    holdings: [...held.investments, ...held.commitments].map(({ taken }) => taken),
    deals: held.deals.map(({ amount }) => amount),
    reserve: inForce(held, asOf)?.amount ?? null,
  });

function rowOf(held: VehicleHoldings, asOf: string): CapitalLeftRow {
  const { clients, ...left } = leftOf(held, asOf);
  const { id, name, currency, investmentPeriodEnd } = held.vehicle;
  return {
    ...left,
    vehicle: { id, name },
    currency,
    investmentPeriodEnd,
    clientsMissing: clients,
    withoutPayments: [...held.investments, ...held.commitments].filter(
      ({ taken }) => taken.takes === null,
    ).length,
  };
}

const agreedDeal = ({ row, stage }: AgreedDeal): CapitalLeftList['unplacedDeals'][number] => ({
  id: row.id,
  name: row.name,
  stage,
});

/** The parts of a vehicle's lines, each list with what takes most first. */
function partsOf(
  held: VehicleHoldings,
  asOf: string,
): Omit<CapitalLeftDetail, keyof CapitalLeftRow | 'asOf' | 'unplacedDeals' | 'calcVersion'> {
  const force = inForce(held, asOf);
  return {
    clients: held.clients.map((client) => ({ ...client, isLater: client.date > asOf })),
    investments: held.investments
      .map(({ position: { row }, knownBy, committed, open, atCost, called, taken }) => ({
        ...taken,
        id: row.id,
        investmentNumber: row.investmentNumber,
        companyName: row.companyName,
        isSold: !row.isActive,
        knownBy,
        committed: str(committed?.amount ?? null),
        committedBy: committed?.by ?? null,
        open: str(open),
        atCost: str(atCost),
        called: called.toString(),
      }))
      .sort(
        (a, b) =>
          compareDecimalDesc(a.takes, b.takes) ||
          compareText(a.investmentNumber, b.investmentNumber),
      ),
    commitments: held.commitments
      .map(({ commitment: { row, clientId }, knownBy, isSold, taken }) => ({
        ...taken,
        id: row.id,
        fund: { id: row.sponsorFundId, name: row.sponsorFundName },
        amount: row.amount,
        date: row.commitmentDate,
        isSold,
        knownBy,
        investment:
          row.positionId === null || row.investmentNumber === null
            ? null
            : { id: row.positionId, investmentNumber: row.investmentNumber },
        client:
          clientId === null || row.clientName === null
            ? null
            : { id: clientId, name: row.clientName },
      }))
      .sort(
        (a, b) =>
          compareDecimalDesc(a.takes, b.takes) ||
          compareText(a.fund.name, b.fund.name) ||
          compareText(a.id, b.id),
      ),
    outside: held.outside.flatMap(({ row, clientId }) =>
      clientId === null || row.clientName === null
        ? []
        : {
            id: row.id,
            fund: { id: row.sponsorFundId, name: row.sponsorFundName },
            amount: row.amount,
            client: { id: clientId, name: row.clientName },
          },
    ),
    agreedDeals: held.deals.map(({ deal, amount, basis }) => ({
      ...agreedDeal(deal),
      amount: amount.toString(),
      basis,
    })),
    reserves: held.reserves.map((reserve) => ({
      ...reserve,
      state: reserve === force ? 'in_force' : reserve.asOf > asOf ? 'later' : 'replaced',
    })),
  };
}

@Injectable()
export class CapitalLeftService {
  constructor(
    private readonly db: DbService,
    @Inject(ADAPTERS) private readonly adapters: AdapterSet,
  ) {}

  /** Every vehicle. What its clients committed stands in it: an audited read (SEC-11.1). */
  async list(principal: Principal, requestId: string, asOf: string): Promise<CapitalLeftList> {
    return this.db.run(principal, requestId, async (tx, audit) => {
      const { vehicles, unplacedDeals } = await loadVehicleHoldings(tx, {
        asOf,
        clock: this.adapters.clock,
      });
      await audit({ action: 'vehicle.read', entity: 'core.vehicle' });
      return {
        asOf,
        items: vehicles.map((held) => rowOf(held, asOf)),
        unplacedDeals: unplacedDeals.map(agreedDeal),
        calcVersion: CALC_VERSION,
      };
    });
  }

  /** One vehicle with what each of its lines is made of. */
  async detail(
    principal: Principal,
    requestId: string,
    id: string,
    asOf: string,
  ): Promise<CapitalLeftDetail> {
    return this.db.run(principal, requestId, async (tx, audit) => {
      const { vehicles, unplacedDeals } = await loadVehicleHoldings(tx, {
        asOf,
        clock: this.adapters.clock,
        vehicleId: id,
      });
      const held = vehicles[0];
      if (held === undefined) throw new ProblemError(404, 'not-found', 'Vehicle not found');
      await audit({ action: 'vehicle.read', entity: 'core.vehicle', entityId: id });
      return {
        ...rowOf(held, asOf),
        ...partsOf(held, asOf),
        asOf,
        unplacedDeals: unplacedDeals.map(agreedDeal),
        calcVersion: CALC_VERSION,
      };
    });
  }
}
