import { readFileSync, readdirSync } from 'node:fs';
import { HOLDINGS_PROBE_OUTCOMES, HOLDINGS_PROBE_RECORDS } from '@pb/contracts';
import type { ConnectionsConfig, HoldingsProbeOutcome } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import {
  DIAGNOSES,
  DiagnoseTeamHoldingsError,
  FAILURES,
  RUNBOOK,
  STEP_MARKERS,
  TEAM_HOLDINGS_CONNECTIONS,
  diagnoseTeamHoldings,
  outcomeOf,
  registryFrom,
} from './diagnose_team_holdings.js';
import type { TeamHoldingsConnection } from './diagnose_team_holdings.js';

/*
 * diagnose_team_holdings (decision 0034, slice A8) against the committed registry: every outcome
 * of the page's check, for both connections; denied, consent and CORS failures told apart, each
 * with the registry's step that fixes it; and nothing changed.
 */

const CONFIG_DIR = new URL('../../../config/', import.meta.url).pathname;
const registry = (): ConnectionsConfig => registryFrom(CONFIG_DIR);

const diagnose = (connection: TeamHoldingsConnection, outcome: HoldingsProbeOutcome) =>
  diagnoseTeamHoldings(registry(), connection, outcome);

/** The words of the steps a diagnosis names, as one text. */
const stepText = (connection: TeamHoldingsConnection, outcome: HoldingsProbeOutcome): string =>
  diagnose(connection, outcome)
    .steps.map((step) => step.text)
    .join(' ');

describe('diagnose_team_holdings against the committed registry', () => {
  it("finds every step it names in the registry's own words", () => {
    const read = registry();
    for (const connection of TEAM_HOLDINGS_CONNECTIONS) {
      const entry = read.connections.find((candidate) => candidate.key === connection);
      expect(entry, connection).toBeDefined();
      const markers: Record<number, string> = STEP_MARKERS[connection];
      for (const [number, marker] of Object.entries(markers))
        expect(entry?.connectSteps[Number(number) - 1]?.text, `${connection} ${number}`).toContain(
          marker,
        );
    }
  });

  it('answers every outcome for both connections, quoting the registry and naming no step twice', () => {
    for (const connection of TEAM_HOLDINGS_CONNECTIONS)
      for (const outcome of HOLDINGS_PROBE_OUTCOMES) {
        const report = diagnose(connection, outcome);
        expect(report).toMatchObject({ runbook: RUNBOOK, connection, outcome });
        expect(report.record).toEqual(HOLDINGS_PROBE_RECORDS[outcome]);
        expect(FAILURES).toContain(report.failure);
        const entry = registry().connections.find((candidate) => candidate.key === connection);
        for (const step of report.steps)
          expect(step, `${connection} ${outcome}`).toEqual({
            step: step.step,
            ...entry?.connectSteps[step.step - 1],
          });
        const numbers = report.steps.map((step) => step.step);
        expect(new Set(numbers).size).toBe(numbers.length);
        expect(report.next).not.toMatch(/[\u2013\u2014]/);
        // A fix is exactly a named step: the exit code says so to whoever runs the runbook.
        expect(report.fix).toBe(report.steps.length > 0);
      }
  });

  it('tells a consent failure apart: the agreement to the permission, for the firm', () => {
    for (const connection of TEAM_HOLDINGS_CONNECTIONS) {
      const report = diagnose(connection, 'consent');
      expect(report.failure).toBe('consent');
      expect(report.steps.map((step) => [step.step, step.who])).toEqual([[2, 'it_admin']]);
      expect(stepText(connection, 'consent')).toContain('agree to it for the firm');
    }
  });

  it("tells a denied failure apart: the reader's access, and for a workbook the page's grant on it", () => {
    const table = diagnose('team_tables', 'denied');
    expect(table.failure).toBe('denied');
    expect(table.steps.map((step) => step.step)).toEqual([3]);
    expect(stepText('team_tables', 'denied')).toContain('security role');
    const workbook = diagnose('team_workbooks', 'denied');
    expect(workbook.failure).toBe('denied');
    expect(workbook.steps.map((step) => step.step)).toEqual([3, 4]);
    expect(stepText('team_workbooks', 'denied')).toContain('read role on the one workbook');
    expect(stepText('team_workbooks', 'denied')).toContain('read access to the workbook');
  });

  it('tells a CORS failure apart, at the service and at the sign-in, from a service not reached', () => {
    for (const connection of TEAM_HOLDINGS_CONNECTIONS) {
      const service = diagnose(connection, 'cors');
      const signIn = diagnose(connection, 'sign_in_cors');
      const unreached = diagnose(connection, 'unreachable');
      expect([service.failure, signIn.failure, unreached.failure]).toEqual([
        'cors',
        'cors',
        'reach',
      ]);
      expect(stepText(connection, 'cors')).toContain('Allow the page to reach');
      expect(stepText(connection, 'sign_in_cors')).toContain('single-page application platform');
      expect(signIn.next).toContain('single-page application platform');
      expect(service.next).toContain('proxy');
    }
    // The three are told apart: no two name the same kind with the same steps.
    const kinds = (['consent', 'denied', 'cors', 'sign_in_cors'] as const).map((outcome) =>
      JSON.stringify([
        diagnose('team_tables', outcome).failure,
        diagnose('team_tables', outcome).steps,
      ]),
    );
    expect(new Set(kinds).size).toBe(kinds.length);
  });

  it("reads a source not found as the configuration, and for a workbook the page's role on it too", () => {
    expect(diagnose('team_tables', 'not_found').steps.map((step) => step.step)).toEqual([4]);
    const workbook = diagnose('team_workbooks', 'not_found');
    expect([workbook.failure, workbook.steps.map((step) => step.step)]).toEqual([
      'configuration',
      [5, 3],
    ]);
    expect(stepText('team_workbooks', 'not_found')).toContain('read role on the one workbook');
  });

  it("names the firm's agreement for a sign-in the reader says they did not cancel, and calls it a fix", () => {
    // Microsoft hands a refused agreement back as a cancelled sign-in when the reader leaves its
    // approval page, so the step is named and the runbook exits as one that names a step.
    for (const connection of TEAM_HOLDINGS_CONNECTIONS) {
      const report = diagnose(connection, 'sign_in_cancelled');
      expect(report.failure).toBe('reader');
      expect(report.steps.map((step) => [step.step, step.who])).toEqual([[2, 'it_admin']]);
      expect(report.fix).toBe(true);
    }
  });

  it('names nothing to change when the page was connected, nobody was signed in, or the service was busy', () => {
    for (const connection of TEAM_HOLDINGS_CONNECTIONS)
      for (const outcome of ['connected', 'signed_out', 'sign_in_again', 'busy'] as const) {
        const report = diagnose(connection, outcome);
        expect(report.steps).toEqual([]);
        expect(report.fix).toBe(false);
      }
    expect(diagnose('team_tables', 'connected').next).toContain('denied');
    expect(diagnose('team_workbooks', 'connected').next).toContain('unreachable');
  });

  it('holds no id, address or row: only the words it was given and the registry', () => {
    const text = JSON.stringify(
      TEAM_HOLDINGS_CONNECTIONS.flatMap((connection) =>
        HOLDINGS_PROBE_OUTCOMES.map((outcome) => diagnose(connection, outcome)),
      ),
    );
    expect(text).not.toMatch(/https?:|\.example|[0-9a-f]{8}-[0-9a-f]{4}-/i);
    for (const diagnosis of Object.values(DIAGNOSES))
      expect(diagnosis.next).not.toMatch(/https?:|\.example/);
  });

  it('refuses to answer when the registry no longer holds the steps it names, rather than name the wrong one', () => {
    const swapped = registry();
    const entry = swapped.connections.find((candidate) => candidate.key === 'team_tables');
    if (entry === undefined) throw new Error('the registry has the table');
    entry.connectSteps.reverse();
    expect(() => diagnoseTeamHoldings(swapped, 'team_tables', 'consent')).toThrow(
      DiagnoseTeamHoldingsError,
    );
    const shorter = registry();
    const workbooks = shorter.connections.find((candidate) => candidate.key === 'team_workbooks');
    workbooks?.connectSteps.pop();
    expect(() => diagnoseTeamHoldings(shorter, 'team_workbooks', 'connected')).toThrow(
      'update the runbook with the registry',
    );
    const without = registry();
    without.connections = without.connections.filter((c) => c.key !== 'team_workbooks');
    expect(() => diagnoseTeamHoldings(without, 'team_workbooks', 'denied')).toThrow(
      DiagnoseTeamHoldingsError,
    );
  });

  it('reads an outcome only as the page shows it', () => {
    expect(outcomeOf('consent')).toBe('consent');
    for (const word of ['Consent', 'consent.', 'refused', '', 'ok'])
      expect(outcomeOf(word)).toBeNull();
  });

  it('changes nothing: its code reads the registry and prints, and asks nothing of a network or a tenant', () => {
    const folder = new URL('./', import.meta.url);
    const code = readdirSync(folder)
      .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
      .map((name) => readFileSync(new URL(name, folder), 'utf8'))
      .join('\n');
    expect(code).not.toMatch(
      /\b(?:writeFile\w*|appendFile\w*|mkdir\w*|rmSync|unlink\w*|rename\w*|fetch|spawn\w*|exec\w*|request)\s*\(/,
    );
    expect(code).not.toMatch(/from 'node:(?:http|https|net|child_process|dgram)'/);
    expect(code).not.toMatch(/@pb\/db|@azure\//);
  });
});
