import { pathToFileURL } from 'node:url';
import { HOLDINGS_PROBE_OUTCOMES } from '@pb/contracts';
import {
  DiagnoseTeamHoldingsError,
  RUNBOOK,
  TEAM_HOLDINGS_CONNECTIONS,
  diagnoseTeamHoldings,
  isTeamHoldingsConnection,
  outcomeOf,
  registryFrom,
} from './diagnose_team_holdings.js';

/*
 * The command of diagnose_team_holdings, `pnpm runbook:diagnose-team-holdings <connection>
 * <outcome>` from the repository's root (README.md beside this file): the two words the Team
 * holdings page shows as its reference for IT. The registry is read from PB_CONFIG_DIR's
 * connections.json (default `config`). The report goes to stdout as one line of JSON. Exit 0:
 * nothing for IT or the site's administrator to change. 1: a step is named. 2: nothing was
 * diagnosed, and stderr says why without repeating what it was given.
 */

export interface CommandOutput {
  out: (line: string) => void;
  err: (line: string) => void;
}

export function command(
  args: readonly string[],
  env: NodeJS.ProcessEnv,
  output: CommandOutput,
): number {
  const [connection, outcomeWord, ...rest] = args;
  if (connection === undefined || outcomeWord === undefined || rest.length > 0) {
    output.err(`${RUNBOOK}: give the two words the page shows: the connection and the outcome`);
    return 2;
  }
  if (!isTeamHoldingsConnection(connection)) {
    output.err(`${RUNBOOK}: the connection is one of ${TEAM_HOLDINGS_CONNECTIONS.join(', ')}`);
    return 2;
  }
  const outcome = outcomeOf(outcomeWord);
  if (outcome === null) {
    output.err(`${RUNBOOK}: the outcome is one of ${HOLDINGS_PROBE_OUTCOMES.join(', ')}`);
    return 2;
  }
  try {
    const report = diagnoseTeamHoldings(
      registryFrom(env.PB_CONFIG_DIR ?? 'config'),
      connection,
      outcome,
    );
    output.out(JSON.stringify(report));
    return report.fix ? 1 : 0;
  } catch (error) {
    if (!(error instanceof DiagnoseTeamHoldingsError)) throw error;
    output.err(`${RUNBOOK}: ${error.message}`);
    return 2;
  }
}

const invoked = process.argv[1];
if (invoked !== undefined && import.meta.url === pathToFileURL(invoked).href) {
  process.exitCode = command(process.argv.slice(2), process.env, {
    out: (line) => process.stdout.write(`${line}\n`),
    err: (line) => process.stderr.write(`${line}\n`),
  });
}
