import { describe, expect, it } from 'vitest';
import { D, ZERO } from '@pb/calc';
import { generateDataset } from './generate.js';
import { withSalesCapitalAndLimits } from './sales-capital-limits.js';

describe('a part sold, what a vehicle keeps back, and the limits of two vehicles and a client (docs/14 section 17)', () => {
  const plain = generateDataset({ profile: 'small', seed: 42 });
  const dataset = withSalesCapitalAndLimits(plain);
  const { partsSold, vehicleReserves, exposureLimits } = dataset;

  it('is laid over the dataset and changes nothing else of it', () => {
    const {
      partsSold: _parts,
      vehicleReserves: _reserves,
      exposureLimits: _limits,
      ...rest
    } = dataset;
    expect(rest).toEqual(plain);
    expect(plain.vehicleReserves).toBeUndefined();
    expect(withSalesCapitalAndLimits(plain)).toEqual(dataset);
    const ids = [...partsSold, ...vehicleReserves, ...exposureLimits].map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('is in force on the day of the dataset and approved by somebody who may', () => {
    const approvers = plain.users
      .filter(({ roles }) => roles.includes('approver'))
      .map(({ id }) => id);
    for (const { asOf, approvedBy, approvedAt } of [
      ...partsSold,
      ...vehicleReserves,
      ...exposureLimits,
    ]) {
      expect(asOf < plain.asOf && approvedAt.slice(0, 10) === asOf).toBe(true);
      expect(approvers).toContain(approvedBy);
    }
  });

  it('sells a part of a position that is held, for money it had received already', () => {
    expect(partsSold).toHaveLength(1);
    const { investmentId, asOf, shareSold, costSold, cost, saleFlowId } = partsSold[0]!;
    const position = plain.investments.find(({ id }) => id === investmentId);
    expect(position?.exitDate).toBeNull();
    const payments = plain.cashFlows.filter((one) => one.investmentId === investmentId);
    expect(payments.find(({ id }) => id === saleFlowId)).toMatchObject({
      flowDate: asOf,
      flowType: 'flow_type.distribution',
    });
    const paid = payments
      .filter(({ flowDate, amount }) => flowDate <= asOf && amount.startsWith('-'))
      .reduce((sum, { amount }) => sum.minus(amount), ZERO);
    expect(D(costSold).plus(cost).toFixed(2)).toBe(paid.toFixed(2));
    expect(costSold).toBe(paid.times(shareSold).toFixed(2));
  });

  it('is of the vehicle an open deal is for, of one that commits to funds, and of a client of the first', () => {
    const [reserve] = vehicleReserves;
    const [investing] = exposureLimits;
    expect(vehicleReserves).toHaveLength(1);
    expect(investing?.vehicleId).toBe(reserve?.vehicleId);
    const lines = plain.allocations.filter(({ vehicleId }) => vehicleId === reserve?.vehicleId);
    const stages = plain.opportunities
      .filter(({ id }) => lines.some(({ opportunityId }) => opportunityId === id))
      .map(({ stage }) => stage);
    expect(stages.some((stage) => stage === 'Approved' || stage === 'Closing')).toBe(true);

    const holders = new Set(exposureLimits.map(({ vehicleId, clientId }) => vehicleId ?? clientId));
    expect(holders.size).toBe(3);
    for (const { vehicleId, clientId } of exposureLimits)
      expect((vehicleId === null) !== (clientId === null)).toBe(true);
    const [client] = exposureLimits.flatMap(({ clientId }) => clientId ?? []);
    expect(
      plain.lpCommitments.some(
        (one) => one.clientId === client && one.vehicleId === reserve?.vehicleId,
      ),
    ).toBe(true);
  });

  it('has none for whom a dataset does not have', () => {
    const empty = withSalesCapitalAndLimits({
      ...plain,
      ...{ opportunities: [], commitments: [], cashFlows: [] },
    });
    expect([empty.partsSold, empty.vehicleReserves, empty.exposureLimits]).toEqual([[], [], []]);
  });
});
