/* eslint-disable @typescript-eslint/explicit-module-boundary-types -- plain JavaScript shared by the command and its tests */
// Compares the registers of the earlier portal with the application's own tables and says in plain
// words what changed. Run it after the database package is built: node ChatGPT/hosting/portal/audit.mjs
//
// The earlier portal takes no new registers and no new columns (decision 0041, D25). A saved book
// is arrays in the order of catalog.json, so one more column would make every saved book unreadable.
// A table or a column that the application gains is the full portal's own: it is named here, and
// stops nobody. What stops this check is a table or a column a register was made from that is gone.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { catalog, guideSheet } from './tables.mjs';
import { inputs } from './inputs.mjs';

const words = (text) => text.split(' ');
/** Tables that were never a register, because they are not a team's business records. */
const outside = {
  auditEvent: 'Server audit trail',
  appUser: 'Identity provider',
  wall: 'Access policy',
  wallMember: 'Access policy',
  walledRecord: 'Access policy',
  captureOptin: 'Consent from each participant',
  featureFlag: 'Administrator configuration',
  idempotencyKey: 'Server request log',
  job: 'Server queue',
  outbox: 'Server queue',
  schemaMigration: 'Database migrations',
};
/** Tables a register stands for with fewer or other columns. */
const limited = {
  distributionLog: 'delivery',
  intakeFile: 'intakeSource',
  intakeRow: 'intakeLink',
};
/** Registers made from docs/03, docs/08 and the settings, not from a table. */
const planned = new Set([
  ...words('pacing exposure lookthrough consentRequest backgroundCheck coverage agmEvent'),
  ...words('advisorySeat fundTerms fundReport fundReportFigure fundReportLine sublineFacility'),
  ...words(
    'sublineActivity distributionPart delivery construction benchmark marketIndex liquidity',
  ),
  ...words('securityClass securityClassVersion securityRight capitalTable capitalTableLine'),
  ...words('capitalEvent holdingMovement vehicleInterest intakeSource intakeLink'),
  'taxonomyExplanation',
]);
/** The registers that were made from a table of the application. */
export const made = Object.keys(catalog).filter((key) => !planned.has(key));
const managed = words('created_at updated_at deleted_at row_version updated_by created_by');
/** Columns that were left out of a register on purpose. */
const excluded = {
  investment: 'id',
  opportunity: 'scenario_tag',
  capitalNotice: 'scenario_tag',
  document: 'content_hash classifier_evidence text_excerpt search_text',
  extractionRun:
    'prompt_id prompt_version model_id tokens_in tokens_out cost_usd schema_retries transient_retries',
  cashFlow: 'prompt_version model_id',
  quarterlyPerformance: 'prompt_version model_id calc_version',
  creditPerformance: 'prompt_version model_id calc_version',
  valuation: 'lock_hash calc_version',
  valuationSuggestion: 'prompt_version model_id calc_version',
  wireInstruction: 'bank_details_enc bank_details_masked callback_number_source',
  contact: 'email',
  interaction: 'subject_hash ai_summary source_message_id prompt_id prompt_version model_id',
  reportFile: 'content_hash bytes',
  reportingPackage: 'content_hash content',
  weeklyIssue: 'content content_hash',
  stagedValuation: 'intake_file_id',
};
/** What the application gained after the earlier portal was finished: tables, and columns by table. */
const fullPortal = {
  tables: words('positionStatement recordAlias'),
  columns: { commitment: 'date_basis', investment: 'entry_date_basis' },
};
/** What a register was made from and the application gave up later: tables, and columns by table. */
const gone = { tables: [], columns: {} };

/**
 * The application's tables (`{ key: { source, columns } }`) and modules against the registers.
 * `added` is what is new and named nowhere, `missing` what a register was made from and is gone.
 */
export function compareRegisters(tables, modules, givenUp = gone) {
  const added = [],
    missing = [];
  let mapped = 0;
  for (const key of made)
    if (tables[key]?.source !== catalog[key].source && !givenUp.tables.includes(key))
      missing.push('the table ' + catalog[key].source);
  for (const [key, { source, columns }] of Object.entries(tables)) {
    if (outside[key] || limited[key] || fullPortal.tables.includes(key)) continue;
    if (!made.includes(key)) {
      added.push('the table ' + source);
      continue;
    }
    const fields = catalog[key].fields.map(([name]) => name);
    const known = [...fields, ...managed];
    known.push(...words(excluded[key] ?? ''), ...words(fullPortal.columns[key] ?? ''));
    mapped += fields.length;
    added.push(...columns.filter((c) => !known.includes(c)).map((c) => source + '.' + c));
    const without = words(givenUp.columns[key] ?? '');
    missing.push(
      ...fields
        .filter((name) => !columns.includes(name) && !without.includes(name))
        .map((name) => source + '.' + name),
    );
  }
  const covered = new Set(inputs.map(([module]) => module));
  added.push(...modules.filter((m) => !covered.has(m)).map((m) => 'the module ' + m));
  return { mapped, added, missing };
}

/** The outcome in the words of someone who has never seen this folder. */
export function outcome({ mapped, added, missing }) {
  const lines = [
    `The earlier portal has ${Object.keys(catalog).length} registers and a Field guide of ${guideSheet().rows.length - 1} columns. ` +
      `${made.length} registers and ${mapped} columns come from the application's own tables.`,
  ];
  if (added.length)
    lines.push(
      'New in the application since: ' + added.join(', ') + '.',
      'That needs nothing. It belongs to the full portal, and the earlier one takes no new registers or columns.',
      'To have it named, add it to `fullPortal` in ChatGPT/hosting/portal/audit.mjs. Never add it to catalog.json: saved books are read by the order of its columns.',
    );
  if (missing.length)
    lines.push(
      'Gone from the application, and still in a register: ' + missing.join(', ') + '.',
      'Leave catalog.json as it is, because saved books are read by it. See that the full portal still takes this from a file (packages/validation/src/book/template.ts), then name it in `gone` in ChatGPT/hosting/portal/audit.mjs.',
    );
  return lines.join('\n') + '\n';
}

async function run() {
  const { isTable } = await import('../../../packages/db/node_modules/drizzle-orm/table.js');
  const { getTableConfig } =
    await import('../../../packages/db/node_modules/drizzle-orm/pg-core/index.js');
  const schema = await import('../../../packages/db/dist/schema/index.js');
  const tables = {};
  for (const [key, table] of Object.entries(schema)) {
    if (!isTable(table)) continue;
    const { schema: area, name, columns } = getTableConfig(table);
    tables[key] = { source: area + '.' + name, columns: columns.map((c) => c.name) };
  }
  const plan = readFileSync(new URL('../../../docs/04_MODULES.md', import.meta.url), 'utf8');
  const result = compareRegisters(
    tables,
    [...plan.matchAll(/^## (M\d+)\./gm)].map(([, module]) => module),
  );
  process.stdout.write(outcome(result));
  if (result.missing.length) process.exitCode = 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await run();
