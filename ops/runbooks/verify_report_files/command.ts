import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createDb, dbConfigFromEnv } from '@pb/db';
import type { DbHandle } from '@pb/db';
import { RUNBOOK, renderersFromConfig, verifyReportFiles } from './verify_report_files.js';
import type { ReportFileRenderers } from './verify_report_files.js';

/*
 * The command of verify_report_files, `pnpm runbook:verify-report-files` from the repository's
 * root (README.md beside this file). The database is the one the environment names, as for the
 * API: PB_DATABASE_URL, or PB_PGLITE_DIR, a folder that must already hold one, so nothing is
 * created; config is PB_CONFIG_DIR's (default `config`). The report goes to stdout as one line
 * of JSON. Exit 0: every kept file checked and none named. 1: a file is named in the report.
 * 2: nothing was checked, and stderr says why without a value read from the database.
 */

export interface CommandOutput {
  out: (line: string) => void;
  err: (line: string) => void;
}

/** The kind and code of a failure (a SQLSTATE or a system error code), never its message. */
function failureOf(error: unknown): string {
  const kinds: string[] = [];
  for (let at: unknown = error; typeof at === 'object' && at !== null;) {
    const { name, code, cause } = at as { name?: unknown; code?: unknown; cause?: unknown };
    if (typeof code === 'string' && /^[A-Z0-9_]{1,40}$/.test(code)) return `code ${code}`;
    if (typeof name === 'string') kinds.push(name);
    at = cause;
  }
  return kinds[kinds.length - 1] ?? 'unknown';
}

export async function command(env: NodeJS.ProcessEnv, output: CommandOutput): Promise<number> {
  const database = dbConfigFromEnv(env);
  if (database.kind === 'pglite') {
    if (database.dataDir === undefined) {
      output.err(`${RUNBOOK}: name the database with PB_DATABASE_URL or PB_PGLITE_DIR`);
      return 2;
    }
    if (!existsSync(database.dataDir)) {
      output.err(`${RUNBOOK}: PB_PGLITE_DIR names a folder that does not exist`);
      return 2;
    }
    // Opening a folder with no database in it would make one there: the runbook makes nothing.
    if (!existsSync(join(database.dataDir, 'PG_VERSION'))) {
      output.err(`${RUNBOOK}: PB_PGLITE_DIR names a folder that holds no database`);
      return 2;
    }
  }
  let renderers: ReportFileRenderers;
  try {
    renderers = renderersFromConfig(env.PB_CONFIG_DIR ?? 'config');
  } catch (error) {
    // A config problem names its file and key, never a value of the database.
    output.err(`${RUNBOOK}: ${error instanceof Error ? error.message : 'config cannot be read'}`);
    return 2;
  }
  let handle: DbHandle | undefined;
  try {
    handle = await createDb(database);
    const report = await verifyReportFiles(handle, renderers);
    output.out(JSON.stringify(report));
    return report.ok ? 0 : 1;
  } catch (error) {
    // A database's message can quote what it read; only the kind of failure is told.
    output.err(`${RUNBOOK}: the database could not be read (${failureOf(error)})`);
    return 2;
  } finally {
    await handle?.close();
  }
}

const invoked = process.argv[1];
if (invoked !== undefined && import.meta.url === pathToFileURL(invoked).href) {
  process.exitCode = await command(process.env, {
    out: (line) => process.stdout.write(`${line}\n`),
    err: (line) => process.stderr.write(`${line}\n`),
  });
}
