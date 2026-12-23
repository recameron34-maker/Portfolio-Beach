import { capitalLeft, commitmentTakes, investmentTakes } from '../capital.js';
import type { CapitalLeft, CapitalOfVehicle, CommitmentHeld, InvestmentHeld } from '../capital.js';

/*
 * A vehicle of rule 27.4 as a case states it: what it holds, rather than what each of them takes.
 * One reading of it for the golden file and for the cases made at random.
 */

export type VehicleCase = Omit<CapitalOfVehicle, 'holdings'> & {
  investments: readonly InvestmentHeld[];
  commitments: readonly CommitmentHeld[];
};

export function capitalAnswer({ investments, commitments, ...vehicle }: VehicleCase): CapitalLeft {
  const holdings = [...investments.map(investmentTakes), ...commitments.map(commitmentTakes)];
  return capitalLeft({ ...vehicle, holdings });
}
