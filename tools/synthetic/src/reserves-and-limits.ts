import { addMonths } from '@pb/calc';
import type { SyntheticDataset } from '@pb/db';
import { Rng } from './prng.js';

/*
 * What a vehicle keeps back, and the limits of two vehicles and of a client (docs/14 section 17,
 * docs/08 rules 27.4 and 27.5), so that the demo and a local start show what they do: limits kept,
 * near and over, one that is reached exactly, and what an open deal would do to them.
 *
 * It is laid over a generated dataset, as what the team has to do is (team-work.ts): the tests of
 * the rules and of the API set their own, and a vehicle nobody recorded one for has none.
 */

type Vehicle = SyntheticDataset['vehicles'][number];
export type MadeUpReserve = NonNullable<SyntheticDataset['vehicleReserves']>[number];
export type MadeUpLimit = NonNullable<SyntheticDataset['exposureLimits']>[number];
type Written = Pick<MadeUpLimit, 'document' | 'page'> & Partial<Pick<MadeUpLimit, 'note'>>;

/** Ids of its own, the same for a dataset every time: no other part of it draws from this. */
const SEED = 103;

/** The vehicle an open deal in a company is for. */
function withOpenDeal({
  vehicles,
  opportunities = [],
  allocations = [],
}: SyntheticDataset): Vehicle | undefined {
  const open = new Set<string | null>(
    opportunities
      .filter(
        ({ stage, dealType }) =>
          (stage === 'Approved' || stage === 'Closing') && dealType !== 'deal_type.primary_fund',
      )
      .map(({ id }) => id),
  );
  return vehicles.find(({ id }) =>
    allocations.some((line) => line.vehicleId === id && open.has(line.opportunityId)),
  );
}

/** Whoever has nothing to set one for has none: a dataset of another size or seed may have no open deal. */
export function withReservesAndLimits<T extends SyntheticDataset>(
  dataset: T,
): T & { vehicleReserves: MadeUpReserve[]; exposureLimits: MadeUpLimit[] } {
  const rng = new Rng(dataset.seed * 1000 + SEED);
  const approver = dataset.users.find(({ roles }) => roles.includes('approver'));
  if (approver === undefined) throw new Error('the dataset has nobody who approves');
  const asOf = addMonths(dataset.asOf, -18);
  const recorded = { asOf, approvedBy: approver.id, approvedAt: `${asOf}T09:00:00Z` };

  const investing = withOpenDeal(dataset);
  const program = dataset.vehicles.find(({ id }) =>
    dataset.commitments.some(({ vehicleId, clientId }) => vehicleId === id && clientId === null),
  );
  const client = dataset.clients.find(({ id }) =>
    dataset.lpCommitments.some((one) => one.clientId === id && one.vehicleId === investing?.id),
  );

  /** Limits of one vehicle or client: what each is on, how much of what was committed, and where it is written. */
  const limits = (
    holder: Partial<Pick<MadeUpLimit, 'vehicleId' | 'clientId'>>,
    each: readonly (readonly [on: string, share: string, written: Written])[],
  ): MadeUpLimit[] =>
    each.map(([on, share, written]) => ({
      ...{ id: rng.uuid(), vehicleId: null, clientId: null, ...holder },
      ...{ measure: `limit_measure.${on}`, share, note: null, ...written, ...recorded },
    }));
  const agreement = 'Limited partnership agreement';
  const guidelines = { document: 'Program guidelines', page: '3' };
  return {
    ...dataset,
    vehicleReserves:
      investing === undefined
        ? []
        : [
            {
              ...{ id: rng.uuid(), vehicleId: investing.id, amount: '15000000.00' },
              ...{ reason: 'Follow-on investments and the costs of the vehicle', ...recorded },
            },
          ],
    exposureLimits: [
      ...(investing === undefined
        ? []
        : limits({ vehicleId: investing.id }, [
            ['company', '0.2', { document: agreement, page: '24' }],
            [
              'sponsor',
              '0.35',
              {
                ...{ document: agreement, page: '24' },
                note: 'More with the consent of the advisory committee',
              },
            ],
            ['sector', '0.35', { document: agreement, page: '25' }],
          ])),
      ...(program === undefined
        ? []
        : limits({ vehicleId: program.id }, [
            ['fund', '0.25', guidelines],
            ['sponsor', '0.4', guidelines],
          ])),
      ...(client === undefined
        ? []
        : limits({ clientId: client.id }, [
            ['company', '0.1', { document: 'Side letter', page: '7' }],
          ])),
    ],
  };
}
