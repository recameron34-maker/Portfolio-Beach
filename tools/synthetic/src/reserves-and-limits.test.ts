import { describe, expect, it } from 'vitest';
import { generateDataset } from './generate.js';
import { withReservesAndLimits } from './reserves-and-limits.js';

describe('what a vehicle keeps back, and the limits of two vehicles and a client (docs/14 section 17)', () => {
  const plain = generateDataset({ profile: 'small', seed: 42 });
  const dataset = withReservesAndLimits(plain);
  const { vehicleReserves, exposureLimits } = dataset;

  it('is laid over the dataset and changes nothing else of it', () => {
    const { vehicleReserves: _reserves, exposureLimits: _limits, ...rest } = dataset;
    expect(rest).toEqual(plain);
    expect(plain.vehicleReserves).toBeUndefined();
    expect(withReservesAndLimits(plain)).toEqual(dataset);
    const ids = [...vehicleReserves, ...exposureLimits].map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('is in force on the day of the dataset and approved by somebody who may', () => {
    const approvers = plain.users
      .filter(({ roles }) => roles.includes('approver'))
      .map(({ id }) => id);
    for (const { asOf, approvedBy, approvedAt } of [...vehicleReserves, ...exposureLimits]) {
      expect(asOf < plain.asOf && approvedAt.slice(0, 10) === asOf).toBe(true);
      expect(approvers).toContain(approvedBy);
    }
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
    const empty = withReservesAndLimits({ ...plain, opportunities: [], commitments: [] });
    expect([empty.vehicleReserves, empty.exposureLimits]).toEqual([[], []]);
  });
});
