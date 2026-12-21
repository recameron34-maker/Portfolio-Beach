// Compare the workbook to the application, independently of the template generator.
// Run after compiling @pb/db. New tables and unmapped business fields need a decision.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isTable } from '../../../packages/db/node_modules/drizzle-orm/table.js';
import * as schema from '../../../packages/db/dist/schema/index.js';
import { getTableConfig } from '../../../packages/db/node_modules/drizzle-orm/pg-core/index.js';
import { catalog, guideSheet } from './tables.mjs';
import { inputs } from './inputs.mjs';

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
const limited = {
  distributionLog: 'delivery',
  intakeFile: 'intakeSource',
  intakeRow: 'intakeLink',
};
const managed = new Set(
  'created_at updated_at deleted_at row_version updated_by created_by'.split(' '),
);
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
const seen = new Set();
let mapped = 0;
for (const [key, table] of Object.entries(schema)) {
  if (!isTable(table)) continue;
  const t = getTableConfig(table);
  seen.add(key);
  if (Object.hasOwn(outside, key)) continue;
  if (Object.hasOwn(limited, key)) {
    assert.equal(catalog[limited[key]].source, t.schema + '.' + t.name);
    continue;
  }
  const def = catalog[key];
  assert.ok(def, 'Unclassified table ' + key);
  assert.equal(def.source, t.schema + '.' + t.name);
  const fields = def.fields.map((f) => f[0]);
  const omit = (excluded[key] || '').split(' ');
  const expected = t.columns
    .map((c) => c.name)
    .filter((name) => !managed.has(name) && !omit.includes(name));
  assert.deepEqual(fields, expected, 'Unreviewed schema change in ' + key);
  mapped += fields.length;
}
assert.equal(seen.size, 67, 'Review the application schema inventory');
const planned = readFileSync(new URL('../../../docs/04_MODULES.md', import.meta.url), 'utf8');
const modules = [...planned.matchAll(/^## (M\d+)\./gm)].map((m) => m[1]);
assert.deepEqual([...new Set(inputs.map((r) => r[0]))], modules);
assert.deepEqual(
  new Set(inputs.flatMap((r) => (r[2] ? r[2].split(' ') : []))),
  new Set(Object.keys(catalog)),
);
process.stdout.write(
  JSON.stringify(
    {
      modules: modules.length,
      applicationTables: seen.size,
      mappedFields: mapped,
      directlyMappedTables: seen.size - Object.keys(outside).length - Object.keys(limited).length,
      aliasOrReferenceOnly: limited,
      externalOrManaged: outside,
      registers: Object.keys(catalog).length,
      guideFields: guideSheet().rows.length - 1,
    },
    null,
    2,
  ) + '\n',
);
