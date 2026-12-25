import { expect } from 'vitest';
import type { DbHandle } from './client.js';

/** Drizzle wraps driver errors ("Failed query: ...") with the Postgres error as the cause. */
export function errorChain(error: unknown): string {
  const parts: string[] = [];
  let current: unknown = error;
  for (let depth = 0; depth < 10 && current !== undefined && current !== null; depth++) {
    if (current instanceof Error) {
      parts.push(current.message);
      current = current.cause;
    } else {
      parts.push(typeof current === 'string' ? current : JSON.stringify(current));
      break;
    }
  }
  return parts.join(' <- ');
}

/** Asserts that a database operation is rejected with a message (anywhere in the cause chain) matching the pattern. */
export async function expectDbRejection(
  operation: Promise<unknown>,
  pattern: RegExp,
): Promise<void> {
  let caught: unknown = null;
  try {
    await operation;
  } catch (error) {
    caught = error;
  }
  expect(caught, 'expected the operation to be rejected').not.toBeNull();
  expect(errorChain(caught)).toMatch(pattern);
}

/** The parts a database is made of: everything a migration can write but rows. */
const PARTS: Record<string, string> = {
  policies: `select format('%I.%I %I', schemaname, tablename, policyname) as name,
      concat_ws(' | ', permissive, roles::text, cmd, qual, with_check) as made from pg_policies`,
  'row-level security': `select c.oid::regclass::text as name, format('%s %s', relrowsecurity, relforcerowsecurity) as made
      from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind = 'r' and n.nspname !~ '^(pg_|information)'`,
  functions: `select p.oid::regprocedure::text as name, pg_get_functiondef(p.oid) as made
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('core', 'deal', 'mon', 'doc', 'rel', 'rpt', 'ops', 'stg', 'audit', 'pb') and p.prokind in ('f', 'p')`,
  triggers: `select format('%s %s', tgrelid::regclass, tgname) as name, format('%s %s', tgenabled, pg_get_triggerdef(oid)) as made
      from pg_trigger where not tgisinternal`,
  constraints: `select format('%s %s', conrelid::regclass, conname) as name, pg_get_constraintdef(oid) as made
      from pg_constraint where conrelid <> 0`,
  columns: `select format('%I.%I %I', table_schema, table_name, column_name) as name,
      concat_ws(' ', data_type, character_maximum_length, numeric_precision, numeric_scale, is_nullable, column_default) as made
      from information_schema.columns where table_schema !~ '^(pg_|information)'`,
  indexes: `select format('%I.%I', schemaname, indexname) as name, indexdef as made
      from pg_indexes where schemaname !~ '^(pg_|information)'`,
  'grants on tables': `select format('%I.%I', table_schema, table_name) as name, string_agg(privilege_type, ', ' order by privilege_type) as made
      from information_schema.role_table_grants where grantee = 'pb_app' group by 1`,
  'grants on columns': `select format('%I.%I %I', table_schema, table_name, column_name) as name, string_agg(privilege_type, ', ' order by privilege_type) as made
      from information_schema.role_column_grants where grantee = 'pb_app' group by 1`,
  switches: `select key as name, format('%s %s', enabled, description) as made from ops.feature_flag`,
  words: `select code as name, concat_ws(' | ', domain, label, sort_order, to_jsonb(t)->>'plain_words') as made from core.taxonomy_term t`,
};
/** What a database is made of, each part by name: two that took their steps in another order are held against each other. */
export const madeOf = async (db: DbHandle): Promise<Record<string, Record<string, string>>> => {
  const made: Record<string, Record<string, string>> = {};
  for (const [part, query] of Object.entries(PARTS)) {
    const rows = await db.query<{ name: string; made: string }>(`${query} order by 1`);
    made[part] = Object.fromEntries(rows.map((r) => [r.name, r.made]));
  }
  return made;
};
