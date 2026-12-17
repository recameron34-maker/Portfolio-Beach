import { describe, expect, it } from 'vitest';
import { connectionCheck } from './connections.js';
import {
  HOLDINGS_PROBE_OUTCOMES,
  HOLDINGS_PROBE_RECORDS,
  holdingsProbeOutcome,
} from './holdings-probe.js';

/*
 * The Team holdings page's check of its connection (decision 0034, slice A8): one closed list of
 * outcomes for the page and the runbook, each mapped onto one pair the registry's recorded checks
 * allow.
 */

describe('the Team holdings check outcomes', () => {
  it('are a closed list with no repeats', () => {
    expect(new Set(HOLDINGS_PROBE_OUTCOMES).size).toBe(HOLDINGS_PROBE_OUTCOMES.length);
    expect(holdingsProbeOutcome.safeParse('connected').success).toBe(true);
    expect(holdingsProbeOutcome.safeParse('ok').success).toBe(false);
    expect(holdingsProbeOutcome.safeParse('Connected').success).toBe(false);
  });

  it('each map onto a pair a recorded check allows', () => {
    expect(Object.keys(HOLDINGS_PROBE_RECORDS).sort()).toEqual([...HOLDINGS_PROBE_OUTCOMES].sort());
    for (const outcome of HOLDINGS_PROBE_OUTCOMES) {
      const record = HOLDINGS_PROBE_RECORDS[outcome];
      const check = connectionCheck.safeParse({
        id: '00000000-0000-4000-8000-000000000001',
        implementation: 'browser_web_api',
        outcome: record.outcome,
        reason: record.reason,
        latencyMs: null,
        trigger: 'manual',
        newestItemAt: null,
        checkedAt: '2026-12-17T09:00:00.000Z',
      });
      expect(check.success, outcome).toBe(true);
    }
  });

  it('pass only when the service answered, and skip only when nothing was asked of it', () => {
    const passed = HOLDINGS_PROBE_OUTCOMES.filter(
      (outcome) => HOLDINGS_PROBE_RECORDS[outcome].outcome === 'passed',
    );
    const skipped = HOLDINGS_PROBE_OUTCOMES.filter(
      (outcome) => HOLDINGS_PROBE_RECORDS[outcome].outcome === 'skipped',
    );
    expect(passed).toEqual(['connected']);
    expect(skipped).toEqual(['signed_out', 'sign_in_again']);
  });

  it('keep the two failures the registry calls refused or unreachable apart', () => {
    // The registry's own reasons cannot tell these apart; the page and the runbook can.
    expect(HOLDINGS_PROBE_RECORDS.consent.reason).toBe(HOLDINGS_PROBE_RECORDS.denied.reason);
    expect(HOLDINGS_PROBE_RECORDS.cors.reason).toBe(HOLDINGS_PROBE_RECORDS.unreachable.reason);
    expect(HOLDINGS_PROBE_OUTCOMES).toContain('consent');
    expect(HOLDINGS_PROBE_OUTCOMES).toContain('denied');
    expect(HOLDINGS_PROBE_OUTCOMES).toContain('cors');
    expect(HOLDINGS_PROBE_OUTCOMES).toContain('unreachable');
  });
});
