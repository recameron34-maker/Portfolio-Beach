import { schema } from '@pb/db';
import { entityName, holderName, keyOf } from './model.js';
import type { FundHeldWrite, PlanWrite, ReserveWrite, StatementWrite } from './model.js';
import { HELD_FIGURES } from './plan-held.js';
import { writeRestated } from './restated.js';
import type { StatedTable } from './restated.js';
import { STATED_FIGURES } from './stated.js';
import type { Work } from './work.js';

/* The tables of figures of which one row is in force for what it is about and a date (restated.ts). */

/** What is stated about a position of ours: one for a position, a date and a source. */
const STATEMENTS: StatedTable<StatementWrite> = {
  table: schema.positionStatement,
  entity: 'mon.position_statement',
  action: 'position_statement',
  called: 'A statement',
  figures: STATED_FIGURES,
  of: (write) => (write.what === 'statement' ? write : null),
  keyOf: ({ holder, kind, asOf }) => `${holder.id}|${kind}|${asOf}`,
  columns: ({ holder, kind, asOf }) => ({ ...keyOf(holder), asOf, sourceKind: kind }),
  about: ({ holder, kind, asOf }) => ({ about: holderName(holder), asOf, sourceKind: kind }),
  isRow: (row) => row.kind === 'statement',
};
export const writeStatements = (work: Work): Promise<void> => writeRestated(work, STATEMENTS);

/** What a sponsor's fund has in a company: one for a fund, a company and a date. */
const HELD: StatedTable<FundHeldWrite> = {
  table: schema.fundHoldingValue,
  entity: 'mon.fund_holding_value',
  action: 'fund_holding_value',
  called: 'What a fund holds',
  figures: HELD_FIGURES,
  of: (write) => (write.what === 'fund_held' ? write : null),
  keyOf: ({ holding, asOf }) => `${holding.id}|${asOf}`,
  columns: ({ holding, asOf }) => ({
    sponsorFundId: holding.fund.id,
    portfolioCompanyId: holding.company.id,
    asOf,
  }),
  about: ({ holding, asOf }) => ({ about: entityName(holding), asOf }),
};
export const writeHeld = (work: Work): Promise<void> => writeRestated(work, HELD);

/** What a vehicle plans to commit: one for a vehicle and a vintage year. */
const PLANS: StatedTable<PlanWrite> = {
  table: schema.pacingPlan,
  entity: 'mon.pacing_plan',
  action: 'pacing_plan',
  called: 'A commitment plan',
  figures: new Set(['targetCommitments']),
  of: (write) => (write.what === 'plan' ? write : null),
  keyOf: ({ vehicle, year }) => `${vehicle.id}|${year}`,
  columns: ({ vehicle, year }) => ({ vehicleId: vehicle.id, year: Number(year) }),
  about: ({ vehicle, year }) => ({ about: vehicle.name, year }),
  isRow: (row) => row.kind === 'commitment_plan',
};
export const writePlans = (work: Work): Promise<void> => writeRestated(work, PLANS);

/** What a vehicle keeps back: one for a vehicle and the day it counts from. */
const RESERVES: StatedTable<ReserveWrite> = {
  table: schema.vehicleReserve,
  entity: 'mon.vehicle_reserve',
  action: 'vehicle_reserve',
  called: 'A reserve',
  figures: new Set(['amount']),
  of: (write) => (write.what === 'reserve' ? write : null),
  keyOf: ({ vehicle, asOf }) => `${vehicle.id}|${asOf}`,
  columns: ({ vehicle, asOf }) => ({ vehicleId: vehicle.id, asOf }),
  about: ({ vehicle, asOf }) => ({ about: vehicle.name, asOf }),
  isRow: (row) => row.kind === 'reserve',
};
export const writeReserves = (work: Work): Promise<void> => writeRestated(work, RESERVES);
