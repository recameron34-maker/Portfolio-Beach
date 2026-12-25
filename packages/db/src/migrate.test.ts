import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb } from './client.js';
import type { DbHandle } from './client.js';
import { loadMigrations, migrate } from './migrate.js';

/** A rule as the database spells it, without its line breaks. */
const onOneLine = (rule: string | undefined): string => (rule ?? '').replace(/\s+/g, ' ').trim();

/**
 * What migration 0092 put beside the rules of every table where records are kept: its own test
 * below holds each of them to the same words, so the tests of the tables leave them out.
 */
const TAKING_BACK = ['in_the_book', 'read_in_correction', 'corrected', 'put_back'];
/**
 * What the system actor reads only in a correction: what belongs to a client, what is open to roles it
 * has not, and an issue by what stands in it. Every other table it reads by the rule the table has.
 */
const READ_IN_A_CORRECTION = [
  'audit.event',
  'core.client',
  'core.commitment',
  'core.lp_commitment',
  'core.record_alias',
  'rel.client_person',
  'rel.client_record',
  'rpt.approved_statistic',
  'rpt.disclosure',
  'rpt.weekly_issue',
];

describe('migrations', () => {
  let handle: DbHandle;
  beforeAll(async () => {
    handle = await createDb({ kind: 'pglite' });
  });
  afterAll(async () => {
    await handle.close();
  });

  it('apply in order on an empty database and are recorded', async () => {
    const migrations = loadMigrations();
    expect(migrations.length).toBeGreaterThanOrEqual(6);
    const first = await migrate(handle, migrations);
    expect(first.applied).toEqual(migrations.map((m) => m.id));
    const rows = await handle.query<{ id: string; hash: string }>(
      'select id, hash from ops.schema_migration order by id',
    );
    expect(rows.map((r) => r.id)).toEqual(migrations.map((m) => m.id));
  });

  it('are idempotent on a second run', async () => {
    const second = await migrate(handle);
    expect(second.applied).toEqual([]);
    expect(second.skipped.length).toBeGreaterThanOrEqual(6);
  });

  it('refuse a migration whose content changed after it was applied', async () => {
    const migrations = loadMigrations();
    const tampered = migrations.map((m, i) =>
      i === 0 ? { ...m, sql: m.sql + '\n-- edited', hash: 'deadbeef' } : m,
    );
    await expect(migrate(handle, tampered)).rejects.toThrow(/immutable/);
  });

  it('create every schema from docs/03 and the application role', async () => {
    const schemas = await handle.query<{ nspname: string }>(
      "select nspname from pg_namespace where nspname in ('core','deal','mon','doc','rel','rpt','ops','stg','audit','pb') order by 1",
    );
    expect(schemas.map((s) => s.nspname)).toEqual([
      'audit',
      'core',
      'deal',
      'doc',
      'mon',
      'ops',
      'pb',
      'rel',
      'rpt',
      'stg',
    ]);
    const role = await handle.query<{ rolname: string; rolsuper: boolean }>(
      "select rolname, rolsuper from pg_roles where rolname = 'pb_app'",
    );
    expect(role).toEqual([{ rolname: 'pb_app', rolsuper: false }]);
  });

  it('enable row-level security on every business table and force it on all but the tables a definer reads', async () => {
    const tables = await handle.query<{ name: string; enabled: boolean; forced: boolean }>(`
      select n.nspname || '.' || c.relname as name, c.relrowsecurity as enabled, c.relforcerowsecurity as forced
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind = 'r' and n.nspname in ('core','deal','mon','doc','ops','stg','audit')
        and c.relname <> 'schema_migration'
      order by 1`);
    expect(tables.length).toBeGreaterThan(30);
    expect(tables.filter((t) => !t.enabled)).toEqual([]);
    // pb.can_see_walled (security definer) reads the wall tables as their owner, the migration
    // role, which would read no row of them if forced: enabled keeps pb_app bound (migration
    // 0009). pb.client_position_counts reads the positions and the client commitments the same
    // way (migrations 0035, 0044 and 0056), pb.company_open the positions and the deals of a company,
    // and pb.book_since the first day a position or a commitment was recorded (migration 0096).
    // pb.taken_out asks whether a position or a deal was taken out of the book (migration 0092). A
    // sponsor that was joined with another stands behind the walls of that one, which
    // pb.can_see_walled reads in the join (migration 0095).
    expect(tables.filter((t) => !t.forced).map((t) => t.name)).toEqual([
      'core.book_correction',
      'core.commitment',
      'core.investment',
      'core.lp_commitment',
      'core.wall_member',
      'core.walled_record',
      'deal.opportunity',
    ]);
  });

  it('0010: company aliases, weekly values in valuation staging and the exception queue (decision 0010)', async () => {
    const aliasColumns = await handle.query<{ column_name: string }>(
      "select column_name from information_schema.columns where table_schema = 'core' and table_name = 'company_alias' order by ordinal_position",
    );
    expect(aliasColumns.map((c) => c.column_name)).toEqual([
      'id',
      'portfolio_company_id',
      'alias',
      'created_at',
      'created_by',
      'updated_at',
      'updated_by',
      'row_version',
      'taken_out_by',
    ]);
    const history = await handle.query<{ n: number }>(
      "select count(*)::int as n from information_schema.tables where table_schema = 'core' and table_name = 'company_alias_history'",
    );
    expect(history[0]?.n).toBe(1);
    // The alias is unique across companies, so an exact match is never ambiguous.
    const aliasUnique = await handle.query<{ n: number }>(
      "select count(*)::int as n from pg_indexes where schemaname = 'core' and tablename = 'company_alias' and indexdef like '%UNIQUE%(alias)%'",
    );
    expect(aliasUnique[0]?.n).toBe(1);
    // A file may repeat a key (DUP rules flag it); the row number is unique within a file.
    const constraints = await handle.query<{ conname: string; def: string }>(
      "select conname, pg_get_constraintdef(oid) as def from pg_constraint where conrelid = 'stg.valuation'::regclass and contype in ('u', 'c') order by conname",
    );
    expect(constraints.map((c) => c.conname)).not.toContain(
      'valuation_report_date_investment_number_key',
    );
    expect(constraints.find((c) => c.conname === 'valuation_intake_file_id_row_no_key')?.def).toBe(
      'UNIQUE (intake_file_id, row_no)',
    );
    expect(
      constraints.some((c) => c.def.includes("'locked_mark'") && c.def.includes("'weekly'")),
    ).toBe(true);
    const nullable = await handle.query<{ column_name: string; is_nullable: string }>(
      "select column_name, is_nullable from information_schema.columns where table_schema = 'stg' and table_name = 'valuation' and column_name in ('report_date', 'investment_number', 'reported_value', 'raw', 'link', 'findings') order by column_name",
    );
    expect(nullable).toEqual([
      { column_name: 'findings', is_nullable: 'NO' },
      { column_name: 'investment_number', is_nullable: 'YES' },
      { column_name: 'link', is_nullable: 'NO' },
      { column_name: 'raw', is_nullable: 'NO' },
      { column_name: 'report_date', is_nullable: 'YES' },
      { column_name: 'reported_value', is_nullable: 'YES' },
    ]);
    // Operations may update an exception's state, owner and ticket, and nothing else: the mark is
    // set by a correction alone (migration 0092), and so is the record it is about (migration 0095).
    const updatable = await handle.query<{ column_name: string }>(
      "select column_name from information_schema.column_privileges where grantee = 'pb_app' and table_schema = 'ops' and table_name = 'data_exception' and privilege_type = 'UPDATE' order by column_name",
    );
    expect(updatable.map((c) => c.column_name)).toEqual([
      'entity_id',
      'external_ticket',
      'owner_id',
      'state',
      'taken_out_by',
    ]);
    const term = await handle.query<{ label: string }>(
      "select label from core.taxonomy_term where code = 'valuation_method.weekly_report'",
    );
    expect(term).toEqual([{ label: 'Weekly report value' }]);
    const flags = await handle.query<{ key: string; enabled: boolean }>(
      "select key, enabled from ops.feature_flag where key in ('adapter.weekly_drop', 'adapter.ops_drop') order by key",
    );
    expect(flags).toEqual([
      { key: 'adapter.ops_drop', enabled: true },
      { key: 'adapter.weekly_drop', enabled: true },
    ]);
  });

  it('0011: the document hub tables, the doc_type taxonomy and the classifier switch (decision 0012)', async () => {
    const terms = await handle.query<{ code: string; label: string }>(
      "select code, label from core.taxonomy_term where domain = 'doc_type' order by sort_order",
    );
    expect(terms.map((t) => t.code)).toEqual([
      'doc_type.quarterly_financials',
      'doc_type.quarterly_letter',
      'doc_type.capital_call',
      'doc_type.distribution_notice',
      'doc_type.capital_account_statement',
      'doc_type.k1',
      'doc_type.audited_financials',
      'doc_type.cim',
      'doc_type.management_presentation',
      'doc_type.lpa',
      'doc_type.side_letter',
      'doc_type.subscription_docs',
      'doc_type.closing_set',
      'doc_type.valuation_support',
      'doc_type.agm_materials',
      // Migration 0064 (decision 0041, D24).
      'doc_type.investment_memo',
      'doc_type.other',
    ]);
    expect(terms.find((t) => t.code === 'doc_type.k1')?.label).toBe('K-1');
    const flags = await handle.query<{ key: string; enabled: boolean }>(
      "select key, enabled from ops.feature_flag where key in ('ai.classifier', 'ai.extraction') order by key",
    );
    expect(flags).toEqual([
      { key: 'ai.classifier', enabled: true },
      { key: 'ai.extraction', enabled: false },
    ]);
    // The search vector is generated from the title, the file name and the text excerpt.
    const generated = await handle.query<{ column_name: string; is_generated: string }>(
      "select column_name, is_generated from information_schema.columns where table_schema = 'doc' and table_name = 'document' and column_name = 'search_text'",
    );
    expect(generated).toEqual([{ column_name: 'search_text', is_generated: 'ALWAYS' }]);
    const indexes = await handle.query<{ indexname: string; indexdef: string }>(
      "select indexname, indexdef from pg_indexes where schemaname = 'doc' order by indexname",
    );
    const names = indexes.map((i) => i.indexname);
    expect(names).toEqual(
      expect.arrayContaining([
        'document_content_hash_idx',
        'document_investment_idx',
        'document_sponsor_fund_idx',
        'document_review_status_idx',
        'document_search_idx',
        'expected_document_investment_key',
        'expected_document_sponsor_fund_key',
        'extraction_run_document_idx',
        'extraction_run_state_idx',
        'extraction_run_batch_idx',
      ]),
    );
    expect(indexes.find((i) => i.indexname === 'document_search_idx')?.indexdef).toContain(
      'USING gin',
    );
    // One expected row per investment or per sponsor fund, period and type: partial unique indexes.
    for (const key of ['expected_document_investment_key', 'expected_document_sponsor_fund_key']) {
      const def = indexes.find((i) => i.indexname === key)?.indexdef ?? '';
      expect(def, key).toContain('UNIQUE');
      expect(def, key).toContain('IS NOT NULL');
    }
    const policies = await handle.query<{ table: string; policyname: string; cmd: string }>(
      "select schemaname || '.' || tablename as \"table\", policyname, cmd from pg_policies where (schemaname = 'doc' or tablename = 'extracted_value') and policyname <> all($1) order by 1, 2",
      [TAKING_BACK],
    );
    // Migration 0064 adds the wall of a deal beside them, on the document and what is read from it.
    expect(policies).toEqual([
      { table: 'doc.document', policyname: 'deal_wall', cmd: 'ALL' },
      { table: 'doc.document', policyname: 'read_visible', cmd: 'SELECT' },
      { table: 'doc.document', policyname: 'review_update', cmd: 'UPDATE' },
      { table: 'doc.document', policyname: 'write_insert', cmd: 'INSERT' },
      { table: 'doc.document', policyname: 'write_update', cmd: 'UPDATE' },
      // A line about a fund or a commitment follows its record (migration 0096), and so does what a
      // manager was reminded of.
      { table: 'doc.expected_document', policyname: 'follows_record', cmd: 'ALL' },
      { table: 'doc.expected_document', policyname: 'read_visible', cmd: 'SELECT' },
      { table: 'doc.expected_document', policyname: 'write_delete', cmd: 'DELETE' },
      { table: 'doc.expected_document', policyname: 'write_insert', cmd: 'INSERT' },
      { table: 'doc.expected_document', policyname: 'write_update', cmd: 'UPDATE' },
      { table: 'doc.expected_reminder', policyname: 'follows_record', cmd: 'INSERT' },
      { table: 'doc.expected_reminder', policyname: 'read_with_record', cmd: 'SELECT' },
      { table: 'doc.expected_reminder', policyname: 'record_own', cmd: 'INSERT' },
      { table: 'doc.extraction_run', policyname: 'follows_document', cmd: 'ALL' },
      { table: 'doc.extraction_run', policyname: 'read_visible', cmd: 'SELECT' },
      { table: 'doc.extraction_run', policyname: 'review_update', cmd: 'UPDATE' },
      { table: 'doc.extraction_run', policyname: 'write_insert', cmd: 'INSERT' },
      { table: 'doc.extraction_run', policyname: 'write_update', cmd: 'UPDATE' },
      // How two papers about the same stand (migration 0099).
      { table: 'doc.paper_pair', policyname: 'read_both', cmd: 'SELECT' },
      { table: 'doc.paper_pair', policyname: 'say', cmd: 'INSERT' },
      { table: 'doc.paper_pair', policyname: 'say_otherwise', cmd: 'UPDATE' },
      { table: 'doc.paper_pair_history', policyname: 'history_read', cmd: 'SELECT' },
      { table: 'stg.extracted_value', policyname: 'follows_document', cmd: 'ALL' },
      { table: 'stg.extracted_value', policyname: 'read_visible', cmd: 'SELECT' },
      { table: 'stg.extracted_value', policyname: 'review_update', cmd: 'UPDATE' },
      { table: 'stg.extracted_value', policyname: 'write_insert', cmd: 'INSERT' },
    ]);
    // No delete is granted on any of the four, so nothing an extraction staged can be erased.
    const deletes = await handle.query<{ table: string }>(`
      select table_schema || '.' || table_name as "table" from information_schema.role_table_grants
      where grantee = 'pb_app' and privilege_type = 'DELETE'
        and table_schema || '.' || table_name in ('doc.document', 'doc.expected_document', 'doc.extraction_run', 'stg.extracted_value')`);
    expect(deletes).toEqual([]);
  });

  it('0011: the checks refuse a two-parent expected document, a long quote and a repeated field', async () => {
    const insertDocument = `insert into doc.document (id, source_system, source_item_id, file_name, folder, title, content_hash, size_bytes, received_at)
      values ('a1000000-0000-4000-8000-000000000001', 'local_folder', 'inbox/check.pdf', 'check.pdf', 'inbox', 'check', 'hash-check', 10, now())`;
    await handle.exec(insertDocument);
    await expect(
      handle.exec(
        "insert into doc.expected_document (investment_id, sponsor_fund_id, period_end, doc_type, due_date) values (null, null, '2024-06-30', 'doc_type.quarterly_financials', '2024-08-14')",
      ),
    ).rejects.toThrow(/check constraint/);
    await expect(
      handle.exec(
        "insert into doc.document (source_system, source_item_id, file_name, folder, title, content_hash, size_bytes, received_at, review_status) values ('local_folder', 'inbox/other.pdf', 'other.pdf', 'inbox', 'other', 'hash-other', 10, now(), 'Pending')",
      ),
    ).rejects.toThrow(/check constraint/);
    await expect(
      handle.exec(
        "insert into doc.document (source_system, source_item_id, file_name, folder, title, content_hash, size_bytes, received_at) values ('local_folder', 'inbox/check.pdf', 'again.pdf', 'inbox', 'again', 'hash-again', 10, now())",
      ),
    ).rejects.toThrow(/unique/);
    await handle.exec(
      "insert into doc.extraction_run (id, document_id, schema_id, prompt_id, prompt_version) values ('a1000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000001', 'quarterly_financials', 'quarterly_extraction', '1')",
    );
    await expect(
      handle.exec(
        `insert into stg.extracted_value (run_id, field, value, unit, page, quote) values ('a1000000-0000-4000-8000-000000000002', 'revenue_ltm', '1', 'USD_M', 1, '${'x'.repeat(151)}')`,
      ),
    ).rejects.toThrow(/check constraint/);
    await handle.exec(
      "insert into stg.extracted_value (run_id, field, value, unit, page, quote) values ('a1000000-0000-4000-8000-000000000002', 'revenue_ltm', '1', 'USD_M', 1, 'one')",
    );
    await expect(
      handle.exec(
        "insert into stg.extracted_value (run_id, field, value, unit, page, quote) values ('a1000000-0000-4000-8000-000000000002', 'revenue_ltm', '2', 'USD_M', 1, 'two')",
      ),
    ).rejects.toThrow(/unique/);
    await expect(
      handle.exec(
        "insert into stg.extracted_value (run_id, field, value, unit) values ('a1000000-0000-4000-8000-000000000002', 'cash', '1', 'EUR')",
      ),
    ).rejects.toThrow(/check constraint/);
    const searched = await handle.query<{ n: number }>(
      "select count(*)::int as n from doc.document where search_text @@ plainto_tsquery('simple', 'check')",
    );
    expect(searched[0]?.n).toBe(1);
  });

  it("0012: exceptions about documents and runs read under their record's policy, and an edit keeps its own unit", async () => {
    // W2: the read policy on ops.data_exception walls doc.document and doc.extraction_run as it walls
    // the two staging tables (migration 0010), so a walled run's exception stays inside the wall.
    const policy = await handle.query<{ qual: string }>(
      "select qual from pg_policies where schemaname = 'ops' and tablename = 'data_exception' and policyname = 'read_all'",
    );
    expect(policy).toHaveLength(1);
    for (const entity of ['stg.intake_row', 'stg.valuation', 'doc.extraction_run', 'doc.document'])
      expect(policy[0]?.qual, entity).toContain(`'${entity}'`);
    // WF-1: the reviewer's unit sits beside the model's, never over it.
    const columns = await handle.query<{ column_name: string; is_nullable: string }>(
      "select column_name, is_nullable from information_schema.columns where table_schema = 'stg' and table_name = 'extracted_value' and column_name in ('unit', 'edited_value', 'edited_unit') order by column_name",
    );
    expect(columns).toEqual([
      { column_name: 'edited_unit', is_nullable: 'YES' },
      { column_name: 'edited_value', is_nullable: 'YES' },
      { column_name: 'unit', is_nullable: 'YES' },
    ]);
    await expect(
      handle.exec(
        "insert into stg.extracted_value (run_id, field, value, unit, edited_value, edited_unit) values ('a1000000-0000-4000-8000-000000000002', 'ev', '1', 'USD_M', '1000', 'EUR')",
      ),
    ).rejects.toThrow(/check constraint/);
  });

  it('0013: the control enums, the taxonomies, the history tables and the capital notice flags (decision 0013)', async () => {
    const enums = await handle.query<{ name: string; labels: string }>(`
      select n.nspname || '.' || t.typname as name, string_agg(e.enumlabel, ',' order by e.enumsortorder) as labels
      from pg_type t join pg_namespace n on n.oid = t.typnamespace join pg_enum e on e.enumtypid = t.oid
      where n.nspname || '.' || t.typname in ('mon.wire_instruction_state', 'mon.trade_ticket_state', 'mon.change_request_state', 'deal.stage', 'deal.closing_state')
      group by 1 order by 1`);
    expect(enums).toEqual([
      { name: 'deal.closing_state', labels: 'Open,OpsConfirmed' },
      {
        name: 'deal.stage',
        labels: 'Sourced,Screening,Prescreen,Diligence,IC,Approved,Closing,Closed,Passed',
      },
      { name: 'mon.change_request_state', labels: 'Submitted,Routed,InProgress,Applied,Rejected' },
      { name: 'mon.trade_ticket_state', labels: 'Drafted,Approved,Funded,Withdrawn' },
      { name: 'mon.wire_instruction_state', labels: 'Proposed,Verified,Rejected,Superseded' },
    ]);
    const domains = await handle.query<{ domain: string; n: number }>(
      "select domain, count(*)::int as n from core.taxonomy_term where domain in ('pass_reason', 'change_type', 'legal_term_type', 'diligence_workstream') group by domain order by domain",
    );
    expect(domains).toEqual([
      { domain: 'change_type', n: 9 },
      // Eight of migration 0013 and the background check of migration 0108.
      { domain: 'diligence_workstream', n: 9 },
      { domain: 'legal_term_type', n: 10 },
      { domain: 'pass_reason', n: 8 },
    ]);
    // Full row images where a number a client could see changes or money is released; the stage
    // history is the pipeline's own record, not an image table, and the rest keep no image.
    const history = await handle.query<{ name: string }>(
      "select table_schema || '.' || table_name as name from information_schema.tables where table_schema in ('deal', 'mon') and table_name in ('wire_instruction_history', 'trade_ticket_history', 'deal_change_request_history', 'closing_history', 'allocation_history', 'legal_term_history', 'opportunity_history', 'opportunity_stage_history_history', 'closing_item_history') order by 1",
    );
    expect(history.map((h) => h.name)).toEqual([
      'deal.allocation_history',
      'deal.closing_history',
      'deal.legal_term_history',
      'mon.trade_ticket_history',
      'mon.wire_instruction_history',
    ]);
    const stageHistoryImage = await handle.query<{ n: number }>(
      "select count(*)::int as n from information_schema.columns where table_schema = 'deal' and table_name = 'opportunity_stage_history' and column_name = 'row_image'",
    );
    expect(stageHistoryImage[0]?.n).toBe(0);
    const flags = await handle.query<{
      column_name: string;
      is_nullable: string;
      column_default: string | null;
    }>(
      "select column_name, is_nullable, column_default from information_schema.columns where table_schema = 'mon' and table_name = 'capital_notice' and column_name in ('urgency_flag', 'wire_change_flag', 'funded_at', 'funded_by') order by column_name",
    );
    expect(flags).toEqual([
      { column_name: 'funded_at', is_nullable: 'YES', column_default: null },
      { column_name: 'funded_by', is_nullable: 'YES', column_default: null },
      { column_name: 'urgency_flag', is_nullable: 'NO', column_default: 'false' },
      { column_name: 'wire_change_flag', is_nullable: 'NO', column_default: 'false' },
    ]);
  });

  it('0013: one active instruction and one line per allocation anchor (partial unique indexes), and the visibility functions', async () => {
    const indexes = await handle.query<{ indexname: string; indexdef: string }>(
      "select indexname, indexdef from pg_indexes where (schemaname = 'mon' and tablename = 'wire_instruction') or (schemaname = 'deal' and tablename = 'allocation') order by indexname",
    );
    const def = (name: string) => indexes.find((i) => i.indexname === name)?.indexdef ?? '';
    for (const name of [
      'wire_instruction_sponsor_fund_version_key',
      'wire_instruction_investment_version_key',
      'wire_instruction_sponsor_fund_active_idx',
      'wire_instruction_investment_active_idx',
    ]) {
      expect(def(name), name).toContain('UNIQUE');
      expect(def(name), name).toContain('IS NOT NULL');
    }
    expect(def('wire_instruction_sponsor_fund_active_idx')).toContain('active');
    expect(def('wire_instruction_investment_active_idx')).toContain('active');
    for (const name of ['allocation_opportunity_key', 'allocation_investment_key']) {
      expect(def(name), name).toContain('UNIQUE');
      expect(def(name), name).toContain('NULLS NOT DISTINCT');
      expect(def(name), name).toContain('IS NOT NULL');
    }
    const functions = await handle.query<{ proname: string }>(
      "select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'pb' and p.proname in ('opportunity_visible', 'closing_visible') order by 1",
    );
    expect(functions.map((f) => f.proname)).toEqual(['closing_visible', 'opportunity_visible']);
  });

  it('0013: the policies per control table, append-only stage history and decisions, delete on allocations only', async () => {
    const policies = await handle.query<{ table: string; policyname: string; cmd: string }>(
      "select schemaname || '.' || tablename as \"table\", policyname, cmd from pg_policies where ((schemaname = 'deal' and tablename in ('allocation', 'closing', 'closing_item', 'diligence_task', 'ic_decision', 'legal_term', 'opportunity', 'opportunity_stage_history')) or (schemaname = 'mon' and tablename in ('wire_instruction', 'trade_ticket', 'deal_change_request'))) and policyname <> all($1) order by 1, 2",
      [TAKING_BACK],
    );
    expect(policies).toEqual([
      { table: 'deal.allocation', policyname: 'read_visible', cmd: 'SELECT' },
      { table: 'deal.allocation', policyname: 'write_delete', cmd: 'DELETE' },
      { table: 'deal.allocation', policyname: 'write_insert', cmd: 'INSERT' },
      { table: 'deal.allocation', policyname: 'write_update', cmd: 'UPDATE' },
      { table: 'deal.closing', policyname: 'confirm_closing', cmd: 'UPDATE' },
      { table: 'deal.closing', policyname: 'open_closing', cmd: 'INSERT' },
      { table: 'deal.closing', policyname: 'read_visible', cmd: 'SELECT' },
      { table: 'deal.closing_item', policyname: 'read_visible', cmd: 'SELECT' },
      { table: 'deal.closing_item', policyname: 'write_delete', cmd: 'DELETE' },
      { table: 'deal.closing_item', policyname: 'write_insert', cmd: 'INSERT' },
      { table: 'deal.closing_item', policyname: 'write_update', cmd: 'UPDATE' },
      { table: 'deal.diligence_task', policyname: 'read_visible', cmd: 'SELECT' },
      { table: 'deal.diligence_task', policyname: 'write_delete', cmd: 'DELETE' },
      { table: 'deal.diligence_task', policyname: 'write_insert', cmd: 'INSERT' },
      { table: 'deal.diligence_task', policyname: 'write_update', cmd: 'UPDATE' },
      { table: 'deal.ic_decision', policyname: 'read_visible', cmd: 'SELECT' },
      { table: 'deal.ic_decision', policyname: 'record_decision', cmd: 'INSERT' },
      { table: 'deal.legal_term', policyname: 'read_visible', cmd: 'SELECT' },
      { table: 'deal.legal_term', policyname: 'write_delete', cmd: 'DELETE' },
      { table: 'deal.legal_term', policyname: 'write_insert', cmd: 'INSERT' },
      { table: 'deal.legal_term', policyname: 'write_update', cmd: 'UPDATE' },
      { table: 'deal.opportunity', policyname: 'create_deal', cmd: 'INSERT' },
      { table: 'deal.opportunity', policyname: 'move_deal', cmd: 'UPDATE' },
      { table: 'deal.opportunity', policyname: 'read_visible', cmd: 'SELECT' },
      { table: 'deal.opportunity_stage_history', policyname: 'read_visible', cmd: 'SELECT' },
      { table: 'deal.opportunity_stage_history', policyname: 'record_stage', cmd: 'INSERT' },
      { table: 'mon.deal_change_request', policyname: 'read_visible', cmd: 'SELECT' },
      { table: 'mon.deal_change_request', policyname: 'submit', cmd: 'INSERT' },
      { table: 'mon.deal_change_request', policyname: 'work', cmd: 'UPDATE' },
      { table: 'mon.trade_ticket', policyname: 'approve', cmd: 'UPDATE' },
      { table: 'mon.trade_ticket', policyname: 'draft', cmd: 'INSERT' },
      { table: 'mon.trade_ticket', policyname: 'read_visible', cmd: 'SELECT' },
      { table: 'mon.wire_instruction', policyname: 'propose', cmd: 'INSERT' },
      { table: 'mon.wire_instruction', policyname: 'read_register', cmd: 'SELECT' },
      { table: 'mon.wire_instruction', policyname: 'verify', cmd: 'UPDATE' },
    ]);
    // The register is read by the control roles only and is not under the investment wall.
    const register = await handle.query<{ qual: string }>(
      "select qual from pg_policies where schemaname = 'mon' and tablename = 'wire_instruction' and policyname = 'read_register'",
    );
    expect(register[0]?.qual).toContain('has_any_role');
    expect(register[0]?.qual).not.toContain('investment_visible');
    // DELETE is granted on allocations only (replaced as a set); the stage history and the IC
    // decisions are append-only, so no UPDATE is granted on them.
    const grants = await handle.query<{ table: string; privilege: string }>(`
      select table_schema || '.' || table_name as "table", privilege_type as privilege
      from information_schema.role_table_grants
      where grantee = 'pb_app' and (
        (privilege_type = 'DELETE' and (table_schema = 'deal' or table_schema || '.' || table_name in ('mon.wire_instruction', 'mon.trade_ticket', 'mon.deal_change_request')))
        or (privilege_type = 'UPDATE' and table_schema || '.' || table_name in ('deal.opportunity_stage_history', 'deal.ic_decision'))
      ) order by 1, 2`);
    expect(grants).toEqual([{ table: 'deal.allocation', privilege: 'DELETE' }]);
  });

  it("0014: exceptions about change requests read under the request's policy, and the wall question about a named person", async () => {
    // CR-1: the read policy on ops.data_exception walls mon.deal_change_request as it walls the
    // staging tables, the documents and the runs (migrations 0010 and 0012).
    const queue = await handle.query<{ qual: string }>(
      "select qual from pg_policies where schemaname = 'ops' and tablename = 'data_exception' and policyname = 'read_all'",
    );
    expect(queue).toHaveLength(1);
    for (const entity of [
      'stg.intake_row',
      'stg.valuation',
      'doc.extraction_run',
      'doc.document',
      'mon.deal_change_request',
    ])
      expect(queue[0]?.qual, entity).toContain(`'${entity}'`);
    // CR-3: the wall question about a named person is a definer with the pinned search path, as
    // pb.can_see_walled is (migration 0009).
    const fn = await handle.query<{ secdef: boolean; config: string[] | null; args: string }>(
      `select p.prosecdef as secdef, p.proconfig as config, pg_get_function_identity_arguments(p.oid) as args
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'pb' and p.proname = 'user_inside_wall'`,
    );
    expect(fn).toEqual([
      {
        secdef: true,
        config: ['search_path=pg_catalog, public'],
        args: 'entity_name text, record_id uuid, person_id uuid',
      },
    ]);
  });

  it('0016: a member reads the wall rows of their own walls, and the service role carries a wall to a position only', async () => {
    const policies = await handle.query<{
      name: string;
      cmd: string;
      qual: string | null;
      check: string | null;
    }>(
      `select policyname as name, cmd, qual, with_check as "check" from pg_policies
       where schemaname = 'core' and tablename = 'walled_record' and policyname in ('read_member', 'carry_read', 'carry_write')
       order by policyname`,
    );
    expect(policies.map((p) => `${p.name}:${p.cmd}`)).toEqual([
      'carry_read:SELECT',
      'carry_write:INSERT',
      'read_member:SELECT',
    ]);
    const byName = new Map(policies.map((p) => [p.name, p]));
    // The membership is compared with the wall of the row read, not with the member row itself
    // (the defect of migration 0006: an unqualified wall_id bound to core.wall_member).
    expect(byName.get('read_member')?.qual).toContain('m.wall_id = walled_record.wall_id');
    expect(byName.get('carry_read')?.qual).toContain("'service'");
    expect(byName.get('carry_write')?.check).toContain("'service'");
    expect(byName.get('carry_write')?.check).toContain("'investment'");
  });

  it('0017: the investment team reads every client, and a client allocation line is read by whoever reads its client', async () => {
    // The roles that read every client without an entitlement: operations, the deal team and
    // approvers (the investment team) and the auditor. A platform admin is still not one (SEC-5.4).
    const fn = await handle.query<{ src: string; secdef: boolean }>(
      `select p.prosrc as src, p.prosecdef as secdef from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'pb' and p.proname = 'sees_all_clients'`,
    );
    expect(fn).toHaveLength(1);
    expect(fn[0]?.secdef).toBe(false);
    for (const role of ['operations', 'deal_team', 'approver', 'auditor'])
      expect(fn[0]?.src, role).toContain(`'${role}'`);
    for (const role of ['viewer', 'investor_relations', 'platform_admin', 'service'])
      expect(fn[0]?.src, role).not.toContain(`'${role}'`);
    // The three client policies of migration 0006 still call the one function.
    const clientPolicies = await handle.query<{ table: string; qual: string }>(
      `select tablename as "table", qual from pg_policies
       where schemaname = 'core' and tablename in ('client', 'lp_commitment', 'commitment') and cmd = 'SELECT'
         and policyname <> all($1)
       order by tablename`,
      [TAKING_BACK],
    );
    expect(clientPolicies.map((p) => p.table)).toEqual(['client', 'commitment', 'lp_commitment']);
    for (const p of clientPolicies) {
      expect(p.qual, p.table).toContain('sees_all_clients()');
      expect(p.qual, p.table).toContain('entitled_client(');
    }
    // deal.allocation, read_visible: the deal's own visibility as migration 0013 has it (since
    // migration 0068 by reading the deal or the position itself), and for a client line the client
    // rule on top; the system actor reads every line for the totals.
    const read = await handle.query<{ qual: string; cmd: string }>(
      "select qual, cmd from pg_policies where schemaname = 'deal' and tablename = 'allocation' and policyname = 'read_visible'",
    );
    expect(read).toHaveLength(1);
    expect(read[0]?.cmd).toBe('SELECT');
    for (const part of [
      'EXISTS ( SELECT 1 FROM deal.opportunity o WHERE (o.id = allocation.opportunity_id))',
      'EXISTS ( SELECT 1 FROM core.investment i WHERE (i.id = allocation.investment_id))',
      'client_id IS NULL',
      "has_role('service'",
      'sees_all_clients()',
      'entitled_client(client_id)',
    ])
      expect(onOneLine(read[0]?.qual), part).toContain(part);
    // The write policies are the ones migration 0013 made: the deal team, operations and the
    // system actor, who all read every line.
    const writes = await handle.query<{ policyname: string; roles: string }>(
      `select policyname, coalesce(qual, with_check) as roles from pg_policies
       where schemaname = 'deal' and tablename = 'allocation' and cmd <> 'SELECT' order by policyname`,
    );
    // "corrected" lets a join of two clients give a line to the one that stays (migration 0095).
    expect(writes.map((w) => w.policyname)).toEqual([
      'corrected',
      'write_delete',
      'write_insert',
      'write_update',
    ]);
    for (const w of writes.filter((one) => one.policyname !== 'corrected'))
      expect(w.roles, w.policyname).toContain('{deal_team,operations,service}');
    // Row-level security stays forced on the table and no definer function reads it.
    const forced = await handle.query<{ forced: boolean }>(
      "select c.relforcerowsecurity as forced from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'deal' and c.relname = 'allocation'",
    );
    expect(forced).toEqual([{ forced: true }]);
  });

  it('0021 and 0022: the base case of a position and its plan points (decision 0022)', async () => {
    const enums = await handle.query<{ labels: string }>(`
      select string_agg(e.enumlabel, ',' order by e.enumsortorder) as labels
      from pg_type t join pg_namespace n on n.oid = t.typnamespace join pg_enum e on e.enumtypid = t.oid
      where n.nspname = 'mon' and t.typname = 'underwriting_case_state'`);
    expect(enums).toEqual([{ labels: 'Draft,Confirmed,Superseded,Withdrawn' }]);
    // Money in dollars to the cent, rates to eight places, multiples to six (docs/03 section 1).
    const numerics = await handle.query<{ col: string; precision: number; scale: number }>(`
      select table_name || '.' || column_name as col, numeric_precision as precision, numeric_scale as scale
      from information_schema.columns
      where table_schema = 'mon' and table_name in ('underwriting_case', 'underwriting_case_point') and data_type = 'numeric'
      order by 1`);
    expect(numerics).toEqual([
      { col: 'underwriting_case.annual_loss_rate', precision: 12, scale: 8 },
      { col: 'underwriting_case.exit_multiple', precision: 12, scale: 6 },
      { col: 'underwriting_case.gross_irr', precision: 12, scale: 8 },
      { col: 'underwriting_case.gross_moic', precision: 12, scale: 6 },
      { col: 'underwriting_case.underwritten_yield', precision: 12, scale: 8 },
      { col: 'underwriting_case_point.ebitda_ltm', precision: 20, scale: 2 },
      { col: 'underwriting_case_point.net_debt', precision: 20, scale: 2 },
      { col: 'underwriting_case_point.revenue_ltm', precision: 20, scale: 2 },
    ]);
    // One Draft per position and one Confirmed case per position and case date.
    const indexes = await handle.query<{ indexname: string; indexdef: string }>(
      "select indexname, indexdef from pg_indexes where schemaname = 'mon' and tablename = 'underwriting_case' order by indexname",
    );
    const def = (name: string) => indexes.find((i) => i.indexname === name)?.indexdef ?? '';
    expect(def('underwriting_case_one_draft_idx')).toContain('UNIQUE');
    expect(def('underwriting_case_one_draft_idx')).toContain('(investment_id)');
    expect(def('underwriting_case_one_draft_idx')).toContain("'Draft'");
    expect(def('underwriting_case_confirmed_date_idx')).toContain('UNIQUE');
    expect(def('underwriting_case_confirmed_date_idx')).toContain('(investment_id, case_date)');
    expect(def('underwriting_case_confirmed_date_idx')).toContain("'Confirmed'");
    // Policies by command: whoever can open the position reads; the deal team records a case and
    // writes its points; the deal team and approvers move a case on. Nobody else writes, the
    // system actor included.
    const policies = await handle.query<{
      table: string;
      policyname: string;
      cmd: string;
      rule: string;
    }>(
      "select tablename as \"table\", policyname, cmd, coalesce(qual, '') || ' ' || coalesce(with_check, '') as rule from pg_policies where schemaname = 'mon' and tablename in ('underwriting_case', 'underwriting_case_point') and policyname <> all($1) order by 1, 2",
      [TAKING_BACK],
    );
    expect(policies.map((p) => `${p.table}.${p.policyname}:${p.cmd}`)).toEqual([
      'underwriting_case.move_case:UPDATE',
      'underwriting_case.read_visible:SELECT',
      'underwriting_case.record_case:INSERT',
      'underwriting_case_point.read_visible:SELECT',
      'underwriting_case_point.write_delete:DELETE',
      'underwriting_case_point.write_insert:INSERT',
      'underwriting_case_point.write_update:UPDATE',
    ]);
    const rule = (table: string, name: string) =>
      policies.find((p) => p.table === table && p.policyname === name)?.rule ?? '';
    // Reading asks the position itself since migration 0068, and so does whoever reads it.
    expect(onOneLine(rule('underwriting_case', 'read_visible'))).toBe(
      '(EXISTS ( SELECT 1 FROM core.investment i WHERE (i.id = underwriting_case.investment_id)))',
    );
    expect(rule('underwriting_case', 'record_case')).toContain("has_role('deal_team'");
    expect(rule('underwriting_case', 'record_case')).toContain('investment_visible(investment_id)');
    expect(rule('underwriting_case', 'move_case')).toContain(
      "ARRAY['deal_team'::text, 'approver'::text]",
    );
    expect(rule('underwriting_case', 'move_case')).toContain('investment_visible(investment_id)');
    expect(onOneLine(rule('underwriting_case_point', 'read_visible'))).toBe(
      '(EXISTS ( SELECT 1 FROM mon.underwriting_case c WHERE (c.id = underwriting_case_point.case_id)))',
    );
    // A point is written by the deal team member its case names as the last person to change
    // the figures (migration 0022), no longer by anyone who can see the case.
    for (const name of ['write_insert', 'write_update', 'write_delete']) {
      expect(rule('underwriting_case_point', name), name).toContain('{deal_team}');
      expect(rule('underwriting_case_point', name), name).toContain(
        'underwriting_case_entered_by_me(case_id)',
      );
      expect(rule('underwriting_case_point', name), name).not.toContain(
        'underwriting_case_visible',
      );
    }
    for (const p of policies) expect(p.rule, p.policyname).not.toContain('service');
    // The visibility of a point is its case's, and so is the question of who entered it, both
    // asked as the caller (no definer): the wall and the role rules apply once, on the position.
    const fn = await handle.query<{ name: string; secdef: boolean }>(
      "select p.proname as name, p.prosecdef as secdef from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'pb' and p.proname in ('underwriting_case_visible', 'underwriting_case_entered_by_me') order by 1",
    );
    expect(fn).toEqual([
      { name: 'underwriting_case_entered_by_me', secdef: false },
      { name: 'underwriting_case_visible', secdef: false },
    ]);
    const forced = await handle.query<{ name: string; enabled: boolean; forced: boolean }>(
      "select c.relname as name, c.relrowsecurity as enabled, c.relforcerowsecurity as forced from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'mon' and c.relname in ('underwriting_case', 'underwriting_case_point', 'underwriting_case_history', 'underwriting_case_point_history') order by 1",
    );
    expect(forced).toEqual([
      { name: 'underwriting_case', enabled: true, forced: true },
      { name: 'underwriting_case_history', enabled: true, forced: true },
      { name: 'underwriting_case_point', enabled: true, forced: true },
      { name: 'underwriting_case_point_history', enabled: true, forced: true },
    ]);
    // A case is never deleted; its points are replaced as a set while it is a Draft.
    const grants = await handle.query<{ table: string; privileges: string }>(`
      select table_name as "table", string_agg(privilege_type, ',' order by privilege_type) as privileges
      from information_schema.role_table_grants
      where grantee = 'pb_app' and table_schema = 'mon' and table_name like 'underwriting_case%'
      group by table_name order by 1`);
    expect(grants).toEqual([
      { table: 'underwriting_case', privileges: 'INSERT,SELECT,UPDATE' },
      { table: 'underwriting_case_history', privileges: 'SELECT' },
      { table: 'underwriting_case_point', privileges: 'DELETE,INSERT,SELECT,UPDATE' },
      { table: 'underwriting_case_point_history', privileges: 'SELECT' },
    ]);
    // No existing table changed: the accounting import and export read what they read before.
    const added = await handle.query<{ n: number }>(
      "select count(*)::int as n from information_schema.columns where table_schema in ('core', 'mon', 'stg') and column_name like '%underwrit%' and table_name not like 'underwriting_case%'",
    );
    expect(added[0]?.n).toBe(0);
  });

  it('0024: who submitted a reporting package, and the reviewer the record refuses (decision 0024, SEC-5.6)', async () => {
    const columns = await handle.query<{ type: string; nullable: string }>(
      "select data_type as type, is_nullable as nullable from information_schema.columns where table_schema = 'rpt' and table_name = 'package' and column_name = 'submitted_by'",
    );
    // Null until the package is submitted, and on every package from before the column.
    expect(columns).toEqual([{ type: 'uuid', nullable: 'YES' }]);
    const checks = await handle.query<{ name: string }>(
      "select conname as name from pg_constraint where conrelid = 'rpt.package'::regclass and contype = 'c' and conname like 'package_reviewer_%' order by 1",
    );
    expect(checks.map((c) => c.name)).toEqual([
      'package_reviewer_not_generator',
      'package_reviewer_not_submitter',
    ]);
    // No policy changed: who reads, prepares and moves a package is what migration 0019 said.
    const policies = await handle.query<{ policyname: string }>(
      "select policyname from pg_policies where schemaname = 'rpt' and tablename = 'package' and policyname <> all($1) order by 1",
      [TAKING_BACK],
    );
    expect(policies.map((p) => p.policyname)).toEqual([
      'move_package',
      'prepare_package',
      'read_entitled',
    ]);
  });

  it('0025: the position of a pooled commitment, its guard, its wall and the four labels (decision 0027)', async () => {
    const columns = await handle.query<{ type: string; nullable: string }>(
      "select data_type as type, is_nullable as nullable from information_schema.columns where table_schema = 'core' and table_name = 'commitment' and column_name = 'position_id'",
    );
    // Null on every commitment from before the column, and on one with no position.
    expect(columns).toEqual([{ type: 'uuid', nullable: 'YES' }]);
    // One position is named by one commitment at most, and it is a position on record.
    const constraints = await handle.query<{ name: string; def: string }>(
      "select conname as name, pg_get_constraintdef(oid) as def from pg_constraint where conrelid = 'core.commitment'::regclass and conname like 'commitment_position_id_%' order by 1",
    );
    expect(constraints).toEqual([
      {
        name: 'commitment_position_id_fkey',
        def: 'FOREIGN KEY (position_id) REFERENCES core.investment(id)',
      },
    ]);
    // Among the commitments that are in the book (migration 0092).
    const onePosition = await handle.query<{ def: string }>(
      "select indexdef as def from pg_indexes where schemaname = 'core' and indexname = 'commitment_position_id_key'",
    );
    expect(onePosition).toEqual([
      {
        def: 'CREATE UNIQUE INDEX commitment_position_id_key ON core.commitment USING btree (position_id) WHERE (taken_out_by IS NULL)',
      },
    ]);
    // The guard runs before a commitment is written with a position, and again when the client,
    // the vehicle or the fund of a commitment changes. It runs with the rights of the writer.
    const triggers = await handle.query<{ def: string }>(
      "select pg_get_triggerdef(oid) as def from pg_trigger where tgrelid = 'core.commitment'::regclass and tgname = 'commitment_position_guard'",
    );
    expect(triggers).toHaveLength(1);
    expect(triggers[0]?.def).toContain(
      'BEFORE INSERT OR UPDATE OF position_id, client_id, vehicle_id, sponsor_fund_id ON core.commitment FOR EACH ROW',
    );
    const guard = await handle.query<{ definer: boolean }>(
      "select p.prosecdef as definer from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'core' and p.proname = 'commitment_position_guard'",
    );
    expect(guard).toEqual([{ definer: false }]);
    // The other side of the rule: a position a commitment names keeps the three facts the guard
    // judged. It too runs with the rights of the writer, who reads the commitment of any position
    // the write policy admits (every table it would read as a definer is under forced security).
    const positionSide = await handle.query<{ def: string; definer: boolean }>(
      `select pg_get_triggerdef(t.oid) as def, p.prosecdef as definer
       from pg_trigger t join pg_proc p on p.oid = t.tgfoid
       where t.tgrelid = 'core.investment'::regclass and t.tgname = 'investment_commitment_guard'`,
    );
    expect(positionSide).toHaveLength(1);
    expect(positionSide[0]?.def).toContain(
      'BEFORE UPDATE OF deal_type, vehicle_id, sponsor_fund_id ON core.investment FOR EACH ROW',
    );
    expect(positionSide[0]?.definer).toBe(false);
    // The read policy keeps the client rule of migration 0006 and gains the wall of the position;
    // the write policies are the ones migration 0006 made.
    const policies = await handle.query<{ policyname: string; cmd: string; qual: string }>(
      "select policyname, cmd, coalesce(qual, '') as qual from pg_policies where schemaname = 'core' and tablename = 'commitment' and policyname <> all($1) order by 1",
      [TAKING_BACK],
    );
    expect(policies.map((p) => `${p.policyname}:${p.cmd}`)).toEqual([
      'read_visible:SELECT',
      'write_delete:DELETE',
      'write_insert:INSERT',
      'write_update:UPDATE',
    ]);
    const read = policies.find((p) => p.policyname === 'read_visible')?.qual ?? '';
    expect(read).toContain('pb.is_authenticated()');
    expect(read).toContain('client_id IS NULL');
    expect(read).toContain('pb.sees_all_clients()');
    expect(read).toContain('pb.entitled_client(client_id)');
    expect(read).toContain('position_id IS NULL');
    expect(read).toContain("pb.can_see_walled('investment'::text, position_id)");
    for (const p of policies.filter((x) => x.policyname !== 'read_visible'))
      expect(p.qual, p.policyname).not.toContain('position_id');
    // History keeps the whole row as an image, so it holds the column with no change of its own.
    const history = await handle.query<{ col: string; type: string }>(
      "select column_name as col, data_type as type from information_schema.columns where table_schema = 'core' and table_name = 'commitment_history' and column_name = 'row_image'",
    );
    expect(history).toEqual([{ col: 'row_image', type: 'jsonb' }]);
    // The four labels (codes unchanged). The strategy of a credit fund keeps its own label.
    const labels = await handle.query<{ code: string; label: string }>(
      "select code, label from core.taxonomy_term where code in ('deal_type.primary_fund', 'deal_type.private_credit', 'vehicle_type.private_credit', 'valuation_method.par_plus_accrued', 'strategy.credit') order by code",
    );
    expect(labels).toEqual([
      { code: 'deal_type.primary_fund', label: 'Fund commitment' },
      { code: 'deal_type.private_credit', label: 'Direct loan' },
      { code: 'strategy.credit', label: 'Private credit' },
      { code: 'valuation_method.par_plus_accrued', label: 'Par plus accrued (direct loan)' },
      { code: 'vehicle_type.private_credit', label: 'Credit vehicle' },
    ]);
  });

  it('0023: valuation suggestions, their method and their switch (decision 0023)', async () => {
    const enums = await handle.query<{ labels: string }>(`
      select string_agg(e.enumlabel, ',' order by e.enumsortorder) as labels
      from pg_type t join pg_namespace n on n.oid = t.typnamespace join pg_enum e on e.enumtypid = t.oid
      where n.nspname = 'mon' and t.typname = 'valuation_suggestion_state'`);
    expect(enums).toEqual([{ labels: 'Open,Accepted,Dismissed,Superseded' }]);
    // The value is money in dollars to the cent (docs/03 section 1); who stood behind it is a list of people.
    const columns = await handle.query<{ col: string; type: string; nullable: string }>(`
      select column_name as col,
        case when data_type = 'numeric' then 'numeric(' || numeric_precision || ',' || numeric_scale || ')'
             when data_type = 'ARRAY' then udt_name else data_type end as type,
        is_nullable as nullable
      from information_schema.columns
      where table_schema = 'mon' and table_name = 'valuation_suggestion'
        and column_name in ('investment_id', 'period_end', 'suggested_value', 'reason_code', 'workings', 'source_document_id', 'extraction_run_id', 'source_reviewer_ids', 'calc_version', 'valuation_id')
      order by 1`);
    expect(columns).toEqual([
      { col: 'calc_version', type: 'text', nullable: 'NO' },
      { col: 'extraction_run_id', type: 'uuid', nullable: 'NO' },
      { col: 'investment_id', type: 'uuid', nullable: 'NO' },
      { col: 'period_end', type: 'date', nullable: 'NO' },
      { col: 'reason_code', type: 'text', nullable: 'YES' },
      { col: 'source_document_id', type: 'uuid', nullable: 'NO' },
      { col: 'source_reviewer_ids', type: '_uuid', nullable: 'NO' },
      { col: 'suggested_value', type: 'numeric(20,2)', nullable: 'YES' },
      { col: 'valuation_id', type: 'uuid', nullable: 'YES' },
      { col: 'workings', type: 'jsonb', nullable: 'NO' },
    ]);
    // One Open suggestion per position and quarter.
    const indexes = await handle.query<{ indexname: string; indexdef: string }>(
      "select indexname, indexdef from pg_indexes where schemaname = 'mon' and tablename = 'valuation_suggestion' order by indexname",
    );
    const open = indexes.find((i) => i.indexname === 'valuation_suggestion_one_open_idx');
    expect(open?.indexdef).toContain('UNIQUE');
    expect(open?.indexdef).toContain('(investment_id, period_end)');
    expect(open?.indexdef).toContain("'Open'");
    // The replacement is written after the suggestion it replaces is superseded, so that
    // reference alone is checked at commit.
    const deferred = await handle.query<{ column: string; deferred: boolean }>(`
      select a.attname as "column", c.condeferred as deferred
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
      where c.conrelid = 'mon.valuation_suggestion'::regclass and c.contype = 'f'
      order by 1`);
    expect(deferred).toEqual([
      { column: 'decided_by', deferred: false },
      { column: 'extraction_run_id', deferred: false },
      { column: 'investment_id', deferred: false },
      { column: 'method', deferred: false },
      { column: 'source_document_id', deferred: false },
      { column: 'superseded_by_id', deferred: true },
      { column: 'taken_out_by', deferred: false },
      { column: 'valuation_id', deferred: false },
    ]);
    // Policies by command. The four roles that work on valuations and the system actor read,
    // under the position's wall; the system actor inserts; operations accept or dismiss and the
    // system actor supersedes, each judged on the row as it will be.
    const policies = await handle.query<{
      policyname: string;
      cmd: string;
      qual: string;
      check: string;
    }>(
      "select policyname, cmd, coalesce(qual, '') as qual, coalesce(with_check, '') as \"check\" from pg_policies where schemaname = 'mon' and tablename = 'valuation_suggestion' and policyname <> all($1) order by 1",
      [TAKING_BACK],
    );
    expect(policies.map((p) => `${p.policyname}:${p.cmd}`)).toEqual([
      'decide_operations:UPDATE',
      'insert_service:INSERT',
      'read_reviewers:SELECT',
      'supersede_service:UPDATE',
    ]);
    const policy = (name: string) => {
      const found = policies.find((p) => p.policyname === name);
      if (found === undefined) throw new Error(`no policy ${name}`);
      return found;
    };
    for (const p of policies)
      expect(`${p.qual} ${p.check}`, p.policyname).toContain('investment_visible(investment_id)');
    expect(policy('read_reviewers').qual).toContain(
      "ARRAY['operations'::text, 'deal_team'::text, 'approver'::text, 'auditor'::text, 'service'::text]",
    );
    for (const absent of ['viewer', 'investor_relations', 'platform_admin'])
      for (const p of policies) expect(`${p.qual} ${p.check}`, p.policyname).not.toContain(absent);
    expect(policy('insert_service').check).toContain("has_role('service'");
    expect(policy('insert_service').check).not.toContain('operations');
    expect(policy('decide_operations').qual).toContain("has_role('operations'");
    expect(policy('decide_operations').check).toContain("has_role('operations'");
    expect(policy('decide_operations').check).toContain("'Accepted'");
    expect(policy('decide_operations').check).toContain("'Dismissed'");
    expect(policy('decide_operations').check).not.toContain("'Superseded'");
    expect(policy('supersede_service').qual).toContain("has_role('service'");
    expect(policy('supersede_service').check).toContain("'Superseded'");
    expect(policy('supersede_service').check).not.toContain("'Accepted'");
    expect(policy('supersede_service').check).not.toContain("'Dismissed'");
    const forced = await handle.query<{ name: string; enabled: boolean; forced: boolean }>(
      "select c.relname as name, c.relrowsecurity as enabled, c.relforcerowsecurity as forced from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'mon' and c.relname in ('valuation_suggestion', 'valuation_suggestion_history') order by 1",
    );
    expect(forced).toEqual([
      { name: 'valuation_suggestion', enabled: true, forced: true },
      { name: 'valuation_suggestion_history', enabled: true, forced: true },
    ]);
    // A suggestion is never deleted, and the application role sets its decision columns only.
    const grants = await handle.query<{ table: string; privileges: string }>(`
      select table_name as "table", string_agg(privilege_type, ',' order by privilege_type) as privileges
      from information_schema.role_table_grants
      where grantee = 'pb_app' and table_schema = 'mon' and table_name like 'valuation_suggestion%'
      group by table_name order by 1`);
    expect(grants).toEqual([
      { table: 'valuation_suggestion', privileges: 'INSERT,SELECT' },
      { table: 'valuation_suggestion_history', privileges: 'SELECT' },
    ]);
    const updatable = await handle.query<{ columns: string }>(`
      select string_agg(column_name, ',' order by column_name) as columns
      from information_schema.column_privileges
      where grantee = 'pb_app' and table_schema = 'mon' and table_name = 'valuation_suggestion' and privilege_type = 'UPDATE'`);
    expect(updatable).toEqual([
      {
        columns:
          'decided_at,decided_by,decision_reason,state,superseded_by_id,superseded_reason,taken_out_by,valuation_id',
      },
    ]);
    // The method a draft opened from a report-based suggestion carries, after the six before it.
    const methods = await handle.query<{ code: string; label: string; sort_order: number }>(
      "select code, label, sort_order from core.taxonomy_term where domain = 'valuation_method' order by sort_order",
    );
    expect(methods.map((m) => m.code)).toEqual([
      'valuation_method.sponsor_mark',
      'valuation_method.market_multiple',
      'valuation_method.dcf',
      'valuation_method.cost',
      'valuation_method.par_plus_accrued',
      'valuation_method.weekly_report',
      'valuation_method.report_indication',
    ]);
    expect(methods.at(-1)?.label).toBe('Indication from sponsor report');
    // The switch is on from the start.
    const flag = await handle.query<{ key: string; enabled: boolean }>(
      "select key, enabled from ops.feature_flag where key = 'valuation.suggestions'",
    );
    expect(flag).toEqual([{ key: 'valuation.suggestions', enabled: true }]);
    // No existing table changed: the accounting import and export read what they read before.
    const added = await handle.query<{ n: number }>(
      "select count(*)::int as n from information_schema.columns where table_schema in ('core', 'mon', 'stg', 'doc') and column_name like '%suggest%' and table_name not like 'valuation_suggestion%'",
    );
    expect(added[0]?.n).toBe(0);
  });

  it('0092: a row of any table the book writes can be taken out, is then read by nobody and frees its name', async () => {
    // Every table with the mark, and whether it keeps a history. A new table that an approval of the
    // book writes calls pb.may_be_taken_out in its own migration and joins this list.
    const marked = await handle.query<{ table: string; history: boolean }>(`
      select n.nspname || '.' || c.relname as "table",
        to_regclass(n.nspname || '.' || c.relname || '_history') is not null as history
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      join pg_attribute a on a.attrelid = c.oid and a.attname = 'taken_out_by'
      where c.relkind = 'r' order by 1`);
    const book = marked.filter((t) => !t.table.startsWith('stg.'));
    expect(book.map((t) => t.table)).toEqual([
      'core.client',
      'core.commitment',
      'core.company_alias',
      'core.exchange_rate',
      'core.fund_alias',
      'core.fund_holding',
      'core.investment',
      'core.lp_commitment',
      'core.portfolio_company',
      'core.record_alias',
      'core.restricted_name',
      'core.sponsor',
      'core.sponsor_fund',
      'core.vehicle',
      'deal.diligence_task',
      'deal.opportunity',
      'deal.opportunity_stage_history',
      'doc.document',
      'doc.expected_document',
      'doc.expected_reminder',
      'doc.paper_pair',
      'mon.capital_notice',
      'mon.capital_table',
      'mon.capital_table_line',
      'mon.cash_flow',
      'mon.fund_holding_value',
      'mon.holding_movement',
      'mon.pacing_plan',
      'mon.position_statement',
      'mon.quarterly_performance',
      'mon.security_class',
      'mon.security_class_version',
      'mon.security_right',
      'mon.trade_ticket',
      'mon.underwriting_case',
      'mon.underwriting_case_point',
      'mon.valuation',
      'mon.valuation_approval',
      'mon.valuation_suggestion',
      'ops.comment',
      'ops.data_exception',
      'ops.schedule_entry',
      'ops.task',
      'rel.client_answer',
      'rel.client_person',
      'rel.client_record',
      'rel.contact',
    ]);
    // Staged files and their rows carry the mark too, and stay readable: the page of a file says
    // what became of it.
    expect(marked.filter((t) => t.table.startsWith('stg.')).map((t) => t.table)).toEqual([
      'stg.intake_file',
      'stg.intake_row',
    ]);
    const policies = await handle.query<{ table: string; rule: string }>(
      `select schemaname || '.' || tablename as "table",
        policyname || ' ' || lower(permissive) || ' ' || cmd || ' ' || coalesce(qual, '') || ' ' || coalesce(with_check, '') as rule
       from pg_policies where policyname = any($1) order by 1, 2`,
      [TAKING_BACK],
    );
    const step = '( SELECT pb.in_correction() AS in_correction)';
    const corrects = '( SELECT pb.corrects() AS corrects)';
    const reads = `read_in_correction permissive SELECT ${step} `;
    for (const { table, history } of book) {
      expect(
        policies.filter((p) => p.table === table).map((p) => p.rule),
        table,
      ).toEqual([
        `corrected permissive UPDATE ${corrects} ${corrects}`,
        // What left is named on the audit trail: every other rule of its table asks as before.
        `in_the_book restrictive SELECT ((taken_out_by IS NULL) OR ( SELECT pb.reads_what_left() AS reads_what_left)) `,
        ...(table === 'mon.underwriting_case_point'
          ? [`put_back permissive INSERT  ${corrects}`]
          : []),
        ...(READ_IN_A_CORRECTION.includes(table) ? [reads] : []),
      ]);
      expect(
        policies.filter((p) => p.table === `${table}_history`).map((p) => p.rule),
        table,
      ).toEqual(history ? [reads] : []);
    }
    // The system actor reads the other tables whole by the rule each of them has: rls/taking-back.test.ts
    // counts every row of every table where records are kept, and names one that needs this rule too.
    const read = policies.filter((p) => p.rule === reads && !p.table.endsWith('_history'));
    expect(read.map((p) => p.table)).toEqual(READ_IN_A_CORRECTION);
    // Two rules that each let somebody read are joined by "or". Beside one that asks another table, the
    // other table is then asked for each row and no longer once for all of them (docs/05 SEC-5.3).
    const several = await handle.query<{ table: string }>(`
      select schemaname || '.' || tablename as "table" from pg_policies
      where permissive = 'PERMISSIVE' and cmd in ('SELECT', 'ALL') and tablename not like '%\\_history'
      group by 1 having count(*) > 1 and bool_or(qual ~* '\\mselect\\M.*\\mfrom\\M') order by 1`);
    expect(several.map((t) => t.table)).toEqual(['core.walled_record']);
    // A restrictive rule narrows that one too. Each of these asks for a record the system actor reads
    // in such a step, whatever wall it stands behind.
    const narrowed = await handle.query<{ rule: string }>(`
      select schemaname || '.' || tablename || ' ' || policyname as rule from pg_policies
      where permissive = 'RESTRICTIVE' and cmd in ('SELECT', 'ALL') and policyname <> 'in_the_book'
        and schemaname in ('core', 'deal', 'doc', 'mon', 'ops', 'rel', 'rpt') order by 1`);
    expect(narrowed.map((p) => p.rule)).toEqual([
      'doc.document deal_wall',
      'doc.expected_document follows_record',
      'doc.extraction_run follows_document',
      'ops.schedule_entry follows_record',
      'ops.task follows_record',
      'rel.interaction about_wall',
    ]);
    // The guards on the mark, and on what a correction may write where a history says what was so.
    const triggers = await handle.query<{ table: string; name: string }>(
      `select n.nspname || '.' || c.relname as "table", t.tgname as name
       from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
       where t.tgname in ('mark_never_new', 'mark_by_a_correction', 'put_back_only') order by 1, 2`,
    );
    for (const { table, history } of marked)
      expect(
        triggers.filter((t) => t.table === table).map((t) => t.name),
        table,
      ).toEqual(['mark_by_a_correction', 'mark_never_new', ...(history ? ['put_back_only'] : [])]);
    // A key that still counted a row taken out would refuse the right file for a name nobody sees.
    // Those left are keys of a staged row, which every file brings anew, the lines of one table, which
    // leave the book with it, and the pair a reference needs.
    const keys = await handle.query<{ name: string; def: string }>(`
      select i.relname as name, pg_get_indexdef(x.indexrelid) as def
      from pg_index x join pg_class i on i.oid = x.indexrelid
      join pg_attribute a on a.attrelid = x.indrelid and a.attname = 'taken_out_by'
      where x.indisunique and not x.indisprimary order by 1`);
    expect(keys.filter((k) => !k.def.includes('taken_out_by IS NULL')).map((k) => k.name)).toEqual([
      'capital_table_intake_row_id_key',
      'capital_table_line_capital_table_id_security_class_id_key',
      'contact_id_sponsor_id_key',
      'holding_movement_intake_row_id_record_key_key',
      'holding_movement_new_record_idx',
      'intake_row_intake_file_id_row_no_key',
      'security_class_intake_row_id_key',
      'security_class_version_intake_row_id_key',
      'security_right_intake_row_id_key',
    ]);
  });

  it('0096: a comment and a reminder can only be added, and what narrows a task or an expected document stands beside the policies there were (decision 0041 D32)', async () => {
    const grants = await handle.query<{ table: string; privileges: string }>(`
      select table_schema || '.' || table_name as "table", string_agg(privilege_type, ',' order by privilege_type) as privileges
      from information_schema.role_table_grants
      where grantee = 'pb_app' and table_name in ('comment', 'comment_mention', 'expected_reminder')
      group by table_schema, table_name order by 1`);
    expect(grants).toEqual([
      { table: 'doc.expected_reminder', privileges: 'INSERT,SELECT' },
      { table: 'ops.comment', privileges: 'INSERT,SELECT' },
      { table: 'ops.comment_mention', privileges: 'INSERT,SELECT' },
    ]);
    const opened = await handle.query<{ columns: string }>(`
      select string_agg(column_name, ',' order by column_name) as columns from information_schema.column_privileges
      where grantee = 'pb_app' and table_schema = 'ops' and table_name = 'comment_mention' and privilege_type = 'UPDATE'`);
    expect(opened).toEqual([{ columns: 'opened_at' }]);
    // A saved book takes this migration after all the others, so it may add a policy and never
    // write one again that a later number changed.
    const restrictive = await handle.query<{ table: string; policyname: string }>(
      `
      select schemaname || '.' || tablename as "table", policyname from pg_policies
      where permissive = 'RESTRICTIVE' and tablename in ('task', 'expected_document')
        and policyname <> all($1) order by 1, 2`,
      [TAKING_BACK],
    );
    expect(restrictive).toEqual([
      { table: 'doc.expected_document', policyname: 'follows_record' },
      { table: 'ops.task', policyname: 'follows_record' },
    ]);
    const strategy = await handle.query<{ label: string }>(
      "select label from core.taxonomy_term where code = 'strategy.fund_of_funds'",
    );
    expect(strategy).toEqual([{ label: 'Fund of funds' }]);
  });

  it('0097: an entry of the schedule is cancelled and never deleted, and what it is about cannot be changed (decision 0041 D50)', async () => {
    const grants = await handle.query<{ table: string; privileges: string }>(`
      select table_schema || '.' || table_name as "table", string_agg(privilege_type, ',' order by privilege_type) as privileges
      from information_schema.role_table_grants
      where grantee = 'pb_app' and table_name in ('schedule_entry', 'schedule_person')
      group by table_schema, table_name order by 1`);
    expect(grants).toEqual([
      { table: 'ops.schedule_entry', privileges: 'INSERT,SELECT' },
      { table: 'ops.schedule_person', privileges: 'DELETE,INSERT,SELECT' },
    ]);
    const kept = await handle.query<{ column: string }>(`
      select column_name as column from information_schema.columns c
      where table_schema = 'ops' and table_name = 'schedule_entry' and not exists (
        select 1 from information_schema.column_privileges p
        where p.grantee = 'pb_app' and p.table_schema = c.table_schema and p.table_name = c.table_name
          and p.column_name = c.column_name and p.privilege_type = 'UPDATE')
      order by 1`);
    // The record it is about is given by a join of two records alone (migration 0099): a trigger
    // refuses every other change of it.
    expect(kept.map(({ column }) => column)).toEqual([
      'created_at',
      'created_by',
      'id',
      'regarding_entity',
      'row_version',
      'updated_at',
      'updated_by',
    ]);
    const guard = await handle.query<{ says: string }>(`
      select pg_get_triggerdef(oid) as says from pg_trigger
      where tgrelid = 'ops.schedule_entry'::regclass and tgname = 'moved_by_a_correction'`);
    expect(guard.map(({ says }) => says)).toEqual([
      expect.stringContaining(
        'WHEN (((new.regarding_id IS DISTINCT FROM old.regarding_id) AND (NOT pb.corrects())))',
      ),
    ]);
    const policies = await handle.query<{ policyname: string; permissive: string }>(
      `
      select policyname, permissive from pg_policies
      where schemaname = 'ops' and tablename = 'schedule_entry' and policyname <> all($1) order by 1`,
      [TAKING_BACK],
    );
    expect(policies).toEqual([
      { policyname: 'follows_record', permissive: 'RESTRICTIVE' },
      { policyname: 'read_all', permissive: 'PERMISSIVE' },
      { policyname: 'write_insert', permissive: 'PERMISSIVE' },
      { policyname: 'write_update', permissive: 'PERMISSIVE' },
    ]);
  });

  it('never grant DELETE on financial tables or UPDATE/DELETE on the audit trail to the application role', async () => {
    const grants = await handle.query<{ table: string; privilege: string }>(`
      select table_schema || '.' || table_name as "table", privilege_type as privilege
      from information_schema.role_table_grants
      where grantee = 'pb_app' and (
        (privilege_type = 'DELETE' and table_schema || '.' || table_name in ('mon.valuation','mon.cash_flow','mon.quarterly_performance','core.investment','core.client','core.commitment','core.lp_commitment'))
        or (table_schema = 'audit' and privilege_type in ('UPDATE','DELETE','TRUNCATE'))
      )`);
    expect(grants).toEqual([]);
  });
});
