import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { HOLDINGS_PROBE_RECORDS, connectionsConfig, holdingsProbeOutcome } from '@pb/contracts';
import type {
  ConnectStep,
  ConnectionsConfig,
  HoldingsProbeOutcome,
  HoldingsProbeRecord,
} from '@pb/contracts';

/*
 * diagnose_team_holdings (decision 0034, Option A, slice A8; CLAUDE.md section 3c): the runbook IT,
 * or a Beach Ops agent, runs on what a reader of the Team holdings page reports. The page checks
 * its own connection in the reader's browser and shows the outcome as a reference for IT (one
 * word of HOLDINGS_PROBE_OUTCOMES, @pb/contracts) beside the connection it reads through. Given
 * the two, this runbook says what kind of failure it is, telling denied, consent and CORS failures
 * apart, and names the registry's own steps of connecting (config/connections.json, connectSteps)
 * that fix it, quoted as the registry words them, so there is one set of steps and not two.
 *
 * It changes nothing (SEC-18.5): it reads the registry and prints, and grants no permission or
 * role, agrees to nothing and touches no tenant. The steps it names are for IT to take through
 * the firm's own processes. It reads no telemetry either: the page sends none, and the outcome
 * is what the reader reports, a word of a closed list that holds no id, address or row.
 */

export const RUNBOOK = 'diagnose_team_holdings';

/**
 * The registry's steps this runbook names, by connection and number, each with words its text
 * holds. When the registry's steps are reordered or reworded past these, the runbook refuses to
 * answer rather than name the wrong step, and its test fails first.
 */
export const STEP_MARKERS = {
  team_tables: {
    1: 'single-page application platform',
    2: 'agree to it for the firm',
    3: 'security role',
    4: "configuration of the page's host",
    5: 'Allow the page to reach',
  },
  team_workbooks: {
    1: 'single-page application platform',
    2: 'agree to it for the firm',
    3: 'read role on the one workbook',
    4: 'read access to the workbook',
    5: "configuration of the page's host",
    6: 'Allow the page to reach',
  },
} as const;

/** The two connections the page reads through, as the registry names them. */
export type TeamHoldingsConnection = keyof typeof STEP_MARKERS;
export const TEAM_HOLDINGS_CONNECTIONS = Object.keys(STEP_MARKERS) as TeamHoldingsConnection[];

type StepOf<C extends TeamHoldingsConnection> = keyof (typeof STEP_MARKERS)[C];

/**
 * What kind of failure an outcome is: none; one the reader puts right (signing in, a cancelled
 * sign-in) or that passes (a busy service); the organization's agreement (consent); access the
 * service refused (denied); a CORS failure, at the sign-in or at the service; a service the
 * browser could not reach; the page's app registration; or the page's configuration.
 */
export const FAILURES = [
  'none',
  'reader',
  'busy',
  'consent',
  'denied',
  'cors',
  'reach',
  'registration',
  'configuration',
] as const;
export type TeamHoldingsFailure = (typeof FAILURES)[number];

interface Diagnosis {
  failure: TeamHoldingsFailure;
  /** The registry's steps to confirm, in the order to confirm them. */
  steps: { [C in TeamHoldingsConnection]: StepOf<C>[] };
  /** What to do, in a sentence or two, for IT. */
  next: string;
}

const none = { team_tables: [], team_workbooks: [] };

/** Each outcome of the page's check, read for IT. */
export const DIAGNOSES: Record<HoldingsProbeOutcome, Diagnosis> = {
  connected: {
    failure: 'none',
    steps: none,
    next: "Nothing to fix: the service answered for the reader's sign-in. The check reads no rows, so for a table it does not prove the reader's role on the one table (a read refused as denied is that role), and for a workbook it does not prove the page reaches the host the file's bytes come from (a read that cannot reach it is that). Run this runbook again with denied or unreachable for those.",
  },
  signed_out: {
    failure: 'reader',
    steps: none,
    next: 'Nothing to fix: nobody was signed in on the page. Ask the reader to sign in with Microsoft on the page, then check again.',
  },
  sign_in_again: {
    failure: 'reader',
    steps: none,
    next: "Nothing to fix yet: Microsoft wants the reader at its sign-in page again. Ask the reader to sign in on the page, then check again; if it comes back, read the reader's sign-in log in Entra.",
  },
  sign_in_cancelled: {
    failure: 'reader',
    steps: { team_tables: [2], team_workbooks: [2] },
    next: "The reader stopped or refused the sign-in. If the reader says they did not, Microsoft refused it for them: read the reader's sign-in log in Entra, and confirm the step named.",
  },
  consent: {
    failure: 'consent',
    steps: { team_tables: [2], team_workbooks: [2] },
    next: "A consent failure: the firm has not agreed to the page's delegated permission. Agree to it for the firm (admin consent) through the firm's own process, then ask the reader to sign in again and check.",
  },
  sign_in_cors: {
    failure: 'cors',
    steps: { team_tables: [1, 5], team_workbooks: [1, 6] },
    next: "A CORS failure at the sign-in: the browser was not let collect the sign-in from Microsoft. Confirm that the page's address is a redirect address on the single-page application platform of the page's app registration (on any other platform Microsoft refuses to let a browser collect a sign-in), and that the page's host lets it reach Microsoft's sign-in host. Then ask the reader to sign in again.",
  },
  sign_in_failed: {
    failure: 'registration',
    steps: { team_tables: [1, 2], team_workbooks: [1, 2] },
    next: "The sign-in did not finish, for a reason the page does not tell apart. Read the reader's sign-in log in Entra, whose error code names it, and confirm the steps named.",
  },
  sign_in: {
    failure: 'registration',
    steps: { team_tables: [2, 3], team_workbooks: [1, 2] },
    next: "The service refused the reader's token, a renewed one too: confirm the steps named, then ask the reader to sign out, sign in again and check.",
  },
  denied: {
    failure: 'denied',
    steps: { team_tables: [3], team_workbooks: [3, 4] },
    next: "A denied failure: the service refused the signed-in reader. Give the access the steps name through the firm's own access process (this runbook grants nothing), then ask the reader to check again.",
  },
  // Microsoft may answer a file the page's app holds no role on as not there, so a workbook's
  // check names that role after the configuration.
  not_found: {
    failure: 'configuration',
    steps: { team_tables: [4], team_workbooks: [5, 3] },
    next: "The service found nothing at the configured address: the site's administrator confirms the ids and the address in the configuration of the page's host. For a workbook, a file the page's app holds no role on can answer the same way, so confirm that role too.",
  },
  // A workbook's check asks Microsoft's own fixed address, which its configuration cannot change.
  cors: {
    failure: 'cors',
    steps: { team_tables: [5, 4], team_workbooks: [6] },
    next: "A CORS failure at the service: the browser reached the service but was not let read its answer. Microsoft's services answer pages on any origin, so look for something between the reader and the service that answers in its place (a proxy or a filter), and confirm the steps named.",
  },
  unreachable: {
    failure: 'reach',
    steps: { team_tables: [5, 4], team_workbooks: [6] },
    next: "The browser could not reach the service at all. Rule out the reader's own network first, then confirm the steps named.",
  },
  busy: {
    failure: 'busy',
    steps: none,
    next: 'Nothing to fix: the service asked the page to wait. Ask the reader to check again in a few minutes.',
  },
  timeout: {
    failure: 'reach',
    steps: { team_tables: [5], team_workbooks: [6] },
    next: 'The service did not answer in time. Ask the reader to check again; if it stays, look at the network path between the reader and the service, and confirm the step named.',
  },
  unexpected: {
    failure: 'configuration',
    steps: { team_tables: [4], team_workbooks: [5] },
    next: "The service answered in a way the page does not read: the site's administrator confirms the configuration the step names; if it holds, ask the reader to check again later.",
  },
};

/** One of the registry's steps, as the registry words it. */
export interface NamedStep {
  step: number;
  who: ConnectStep['who'];
  text: string;
}

export interface DiagnoseTeamHoldingsReport {
  runbook: typeof RUNBOOK;
  connection: TeamHoldingsConnection;
  outcome: HoldingsProbeOutcome;
  /** The outcome in the registry's terms, as a recorded check of the connection would say it. */
  record: HoldingsProbeRecord;
  failure: TeamHoldingsFailure;
  /** The steps of connecting that fix it, quoted from the registry, in the order to confirm them. */
  steps: NamedStep[];
  next: string;
  /** True when a step is named for IT or the site's administrator to take (steps is not empty). */
  fix: boolean;
}

/** A problem that stops the runbook before it answers, said without a value it was given. */
export class DiagnoseTeamHoldingsError extends Error {
  override name = 'DiagnoseTeamHoldingsError';
}

/** Whether a word names one of the two connections. */
export function isTeamHoldingsConnection(value: string): value is TeamHoldingsConnection {
  return (TEAM_HOLDINGS_CONNECTIONS as readonly string[]).includes(value);
}

/** The registry, read against its contract, from the config folder given. */
export function registryFrom(configDir: string): ConnectionsConfig {
  const path = join(configDir, 'connections.json');
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    throw new DiagnoseTeamHoldingsError('connections.json cannot be read from the config folder');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new DiagnoseTeamHoldingsError('connections.json is not JSON');
  }
  const read = connectionsConfig.safeParse(parsed);
  if (!read.success)
    throw new DiagnoseTeamHoldingsError('connections.json does not meet the registry contract');
  return read.data;
}

/**
 * What an outcome of the page's check means for the connection, and the registry's steps that fix
 * it. Reads only the registry it is given; changes nothing.
 */
export function diagnoseTeamHoldings(
  registry: ConnectionsConfig,
  connection: TeamHoldingsConnection,
  outcome: HoldingsProbeOutcome,
): DiagnoseTeamHoldingsReport {
  const entry = registry.connections.find((candidate) => candidate.key === connection);
  if (entry === undefined)
    throw new DiagnoseTeamHoldingsError(`the registry has no connection ${connection}`);
  const markers: Record<number, string> = STEP_MARKERS[connection];
  for (const [number, marker] of Object.entries(markers)) {
    if (!entry.connectSteps[Number(number) - 1]?.text.includes(marker))
      throw new DiagnoseTeamHoldingsError(
        `step ${number} of ${connection} in the registry is not the step this runbook names: update the runbook with the registry`,
      );
  }
  const diagnosis = DIAGNOSES[outcome];
  const numbers: readonly number[] = diagnosis.steps[connection];
  const steps = numbers.map((number): NamedStep => {
    const step = entry.connectSteps[number - 1];
    // Checked above: every number a diagnosis names has a marker.
    if (step === undefined) throw new DiagnoseTeamHoldingsError(`step ${number} is missing`);
    return { step: number, who: step.who, text: step.text };
  });
  return {
    runbook: RUNBOOK,
    connection,
    outcome,
    record: HOLDINGS_PROBE_RECORDS[outcome],
    failure: diagnosis.failure,
    steps,
    next: diagnosis.next,
    // A fix is a named step, whatever the kind: a cancelled sign-in is the reader's own at
    // first, but Microsoft hands a refused agreement back the same way, so its step is named.
    fix: steps.length > 0,
  };
}

/** Reads an outcome as the page shows it, or null for a word that is not one. */
export function outcomeOf(value: string): HoldingsProbeOutcome | null {
  const read = holdingsProbeOutcome.safeParse(value);
  return read.success ? read.data : null;
}
