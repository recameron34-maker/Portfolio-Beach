import { schema } from '@pb/db';
import { entityName, holderName, keyOf } from './model.js';
import type { HeldWrite, StatementWrite } from './model.js';
import { HELD_FIGURES } from './plan-held.js';
import { writeRestated } from './restated.js';
import type { StatedTable } from './restated.js';
import { STATED_FIGURES } from './stated.js';
import type { Work } from './work.js';

/* The two tables of figures that somebody else states for a date (restated.ts). */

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
const HELD: StatedTable<HeldWrite> = {
  table: schema.fundHoldingValue,
  entity: 'mon.fund_holding_value',
  action: 'fund_holding_value',
  called: 'What a fund holds',
  figures: HELD_FIGURES,
  of: (write) => (write.what === 'held' ? write : null),
  keyOf: ({ holding, asOf }) => `${holding.id}|${asOf}`,
  columns: ({ holding, asOf }) => ({
    sponsorFundId: holding.fund.id,
    portfolioCompanyId: holding.company.id,
    asOf,
  }),
  about: ({ holding, asOf }) => ({ about: entityName(holding), asOf }),
};
export const writeHeld = (work: Work): Promise<void> => writeRestated(work, HELD);
