// Regenerate the workbook contract from the built main application schema.
// Only business inputs belong here. Permissions, approval authority, encrypted
// payment details, document bodies and workflow side effects never come from Excel.
import { additional } from './additional.mjs';
import { writeFileSync } from 'node:fs';
import { getTableConfig } from '../../../packages/db/node_modules/drizzle-orm/pg-core/index.js';

const areas = {
  Portfolio: {
    investment: 'Investment details',
    portfolioCompany: 'Companies',
    companyAlias: 'Company aliases',
    vehicle: 'Vehicles',
    fundHolding: 'Fund holdings',
    quarterlyPerformance: 'Quarterly financials',
    realizationOutlook: 'Realization outlook',
    task: 'Tasks',
  },
  Pipeline: {
    opportunity: 'Opportunities',
    opportunityStageHistory: 'Stage history',
    diligenceTask: 'Diligence',
    icDecision: 'IC decisions',
    allocation: 'Allocations',
    closing: 'Closings',
    closingItem: 'Closing items',
    legalTerm: 'Legal terms',
  },
  Sponsors: {
    sponsor: 'Sponsors',
    sponsorFund: 'Sponsor funds',
    fundAlias: 'Fund aliases',
    contact: 'Contacts',
    interaction: 'Interactions',
    interactionAttendee: 'Attendees',
  },
  Documents: {
    document: 'Document register',
    expectedDocument: 'Expected documents',
    extractionRun: 'Extraction runs',
    extractedValue: 'Extracted values',
  },
  Valuations: {
    valuation: 'Valuations',
    valuationApproval: 'Decision history',
    valuationSuggestion: 'Suggested marks',
    dealChangeRequest: 'Change requests',
    stagedValuation: 'Weekly values',
  },
  'Capital activity': {
    commitment: 'Commitments',
    lpCommitment: 'LP commitments',
    cashFlow: 'Cash flows',
    capitalNotice: 'Capital notices',
    tradeTicket: 'Trade tickets',
    wireInstruction: 'Wire register',
  },
  Reporting: {
    client: 'Clients',
    reportingPackage: 'Reporting packages',
    weeklyIssue: 'Weekly issues',
    disclosure: 'Disclosures',
    approvedStatistic: 'Statistics',
    qaResult: 'QA results',
    reportOverride: 'Report overrides',
    reportFile: 'File register',
  },
  Analytics: {
    creditTerms: 'Credit terms',
    creditPerformance: 'Credit performance',
    underwritingCase: 'Underwriting',
    underwritingCasePoint: 'Case points',
  },
  Data: {
    taxonomyTerm: 'Taxonomy',
    dataException: 'Exceptions',
    matchGuard: 'Match exclusions',
    systemsIssue: 'Systems issues',
  },
};
const skip = new Set(
  'created_at updated_at created_by updated_by row_version deleted_at bank_details_enc bank_details_masked email bytes text_excerpt search_text content content_hash lock_hash ai_summary source_message_id subject_hash callback_number_source external_id classifier_evidence prompt_id prompt_version model_id scenario_tag intake_file_id tokens_in tokens_out cost_usd transient_retries schema_retries calc_version'.split(
    ' ',
  ),
);
const refs = {
  sponsor_id: 'sponsor',
  sponsor_fund_id: 'sponsorFund',
  vehicle_id: 'vehicle',
  portfolio_company_id: 'portfolioCompany',
  client_id: 'client',
  investment_id: 'holdings',
  position_id: 'holdings',
  investment_number: 'holdings',
  opportunity_id: 'opportunity',
  closing_id: 'closing',
  commitment_id: 'commitment',
  capital_notice_id: 'capitalNotice',
  source_notice_id: 'capitalNotice',
  wire_instruction_id: 'wireInstruction',
  valuation_id: 'valuation',
  case_id: 'underwritingCase',
  document_id: 'document',
  evidence_document_id: 'document',
  memo_document_id: 'document',
  received_document_id: 'document',
  source_document_id: 'document',
  extraction_run_id: 'extractionRun',
  run_id: 'extractionRun',
  interaction_id: 'interaction',
  contact_id: 'contact',
  package_id: 'reportingPackage',
  weekly_issue_id: 'weeklyIssue',
  duplicate_of_id: 'document',
  parent_code: 'taxonomyTerm',
};
const tables = {};
Object.assign(tables, await import('../../../packages/db/dist/schema/core.js'));
Object.assign(tables, await import('../../../packages/db/dist/schema/mon.js'));
Object.assign(tables, await import('../../../packages/db/dist/schema/rel.js'));
Object.assign(tables, await import('../../../packages/db/dist/schema/doc.js'));
Object.assign(tables, await import('../../../packages/db/dist/schema/deal.js'));
Object.assign(tables, await import('../../../packages/db/dist/schema/ops.js'));
Object.assign(tables, await import('../../../packages/db/dist/schema/stg.js'));
Object.assign(tables, await import('../../../packages/db/dist/schema/rpt.js'));
const catalog = {};
for (const [area, items] of Object.entries(areas))
  for (const [key, title] of Object.entries(items)) {
    const table = getTableConfig(tables[key]);
    const cols = table.columns.filter(
      (c) => !skip.has(c.name) && !(key === 'investment' && c.name === 'id'),
    );
    catalog[key] = {
      area,
      title,
      source: table.schema + '.' + table.name,
      fields: cols.map((c) => {
        const t = c.columnType;
        const type =
          c.name === 'currency'
            ? 'currency'
            : t === 'PgDateString'
              ? 'date'
              : t === 'PgTimestamp' || t === 'PgTimestampString'
                ? 'timestamp'
                : t === 'PgBoolean'
                  ? 'boolean'
                  : t === 'PgInteger'
                    ? 'integer'
                    : t === 'PgNumeric'
                      ? 'decimal'
                      : t === 'PgJsonb'
                        ? 'json'
                        : 'text';
        const ref = refs[c.name];
        return [
          c.name,
          type,
          !!(
            c.primary ||
            (c.notNull && !c.hasDefault) ||
            (key === 'investment' && c.name === 'investment_number') ||
            type === 'currency'
          ),
          ref || '',
          c.enumValues?.length ? c.enumValues : null,
        ];
      }),
    };
  }
for (const [key, title, source, fields] of [
  [
    'pacing',
    'Pacing plans',
    'config.pacing.plans',
    'id vehicle_id:vehicle vintage:integer currency:currency amount:decimal',
  ],
  [
    'exposure',
    'Exposure targets',
    'config.pacing.exposure',
    'id domain code low:decimal? high:decimal?',
  ],
  [
    'lookthrough',
    'Look-through',
    'lookthrough.extract',
    'id investment_id:holdings as_of:date company_name sector geography cost:decimal fair_value:decimal currency:currency',
  ],
])
  catalog[key] = {
    area: 'Analytics',
    title,
    source,
    fields: fields.split(' ').map((text) => {
      const [name, type = 'text'] = text.replace('?', '').split(':');
      const ref = ['holdings', 'vehicle'].includes(type);
      return [name, ref ? 'text' : type, !text.endsWith('?'), ref ? type : '', null];
    }),
  };
const types = new Set([
  'integer',
  'date',
  'timestamp',
  'currency',
  'decimal',
  'boolean',
  'json',
  'text',
]);
for (const [key, area, title, source, columns] of additional) {
  if (catalog[key]) throw Error('Duplicate register ' + key);
  catalog[key] = {
    area,
    title,
    source,
    fields: ('id ' + columns).split(/\s+/).map((col) => {
      const [name, type = 'text'] = col.replace('?', '').split(':');
      const ref = types.has(type) ? '' : type;
      return [name, ref ? 'text' : type, !col.endsWith('?'), ref, null];
    }),
  };
}
for (const { title, fields } of Object.values(catalog)) {
  if (new Set(fields.map((f) => f[0])).size !== fields.length)
    throw Error('Duplicate field in ' + title);
  for (const [name, , , ref] of fields)
    if (ref && ref !== 'holdings' && !catalog[ref]) throw Error('Bad link ' + title + ' ' + name);
}
writeFileSync(new URL('catalog.json', import.meta.url), JSON.stringify(catalog, null, 2) + '\n');
process.stdout.write('Wrote ' + Object.keys(catalog).length + ' PE sheet definitions.\n');
