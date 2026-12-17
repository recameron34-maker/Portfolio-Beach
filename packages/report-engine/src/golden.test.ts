import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { runReportQa } from './qa.js';
import type { QaOverrides, QaRule, QaSettings, QaSnapshot } from './qa.js';
import { buildPackageSnapshot } from './snapshot.js';
import type { SnapshotRequest } from './snapshot.js';

/*
 * The report engine's golden file (docs/08 section 9, fixture 51; decision 0031, slice S15).
 * The engine's existing cases, written by hand: the line builder's branches over one package
 * (a mark for the quarter, a sponsor's close three days early with a flow after it, a stale mark
 * rolled forward one quarter and two, a position entered in the quarter, one with no begin mark,
 * one with no mark at all, one exited in the quarter and two the quarter does not hold), its
 * movers, footnotes and the client lines of two clients; and a passing and a failing case of
 * each of the twelve rules. The file lives with the calculation fixtures, because the Python
 * cross-check (`apps/worker-py/src/calc_check/package.py`) runs it too and agrees to ten places;
 * it is run here because the engine depends on `@pb/calc`, never the other way round.
 */

interface RuleCase {
  name: string;
  rule: QaRule;
  snapshot: Partial<QaSnapshot>;
  overrides?: QaOverrides;
}
interface Finding {
  rule: QaRule;
  entityRef: string;
  passed: boolean;
  expected: string | null;
  actual: string | null;
}
interface EngineFixture {
  id: string;
  function: string;
  input: {
    settings: QaSettings;
    snapshot: SnapshotRequest;
    base: QaSnapshot;
    rules: RuleCase[];
  };
  expected: {
    snapshot: Pick<QaSnapshot, 'lines' | 'movers' | 'footnotes' | 'clientLines'>;
    rules: Finding[][];
  };
}

const FIXTURE = JSON.parse(
  readFileSync(
    new URL('../../calc/fixtures/51_report_package_lines.json', import.meta.url),
    'utf8',
  ),
) as EngineFixture;

describe('the report engine against its golden file (fixture 51)', () => {
  it('is the engine fixture the calculation fixtures defer to', () => {
    expect(FIXTURE.id).toBe('51_report_package_lines');
    expect(FIXTURE.function).toBe('report_package_engine');
  });

  it('builds every line, the movers, the footnotes and the client lines as the file states them', () => {
    const { lines, movers, footnotes, clientLines } = buildPackageSnapshot(FIXTURE.input.snapshot);
    expect(lines).toEqual(FIXTURE.expected.snapshot.lines);
    expect(movers).toEqual(FIXTURE.expected.snapshot.movers);
    expect(footnotes).toEqual(FIXTURE.expected.snapshot.footnotes);
    expect(clientLines).toEqual(FIXTURE.expected.snapshot.clientLines);
  });

  it('has a passing and a failing case of every rule', () => {
    const { rules } = FIXTURE.input;
    const outcomes = new Map<QaRule, Set<boolean>>();
    rules.forEach((c, i) => {
      const seen = outcomes.get(c.rule) ?? new Set<boolean>();
      for (const f of FIXTURE.expected.rules[i]!) seen.add(f.passed);
      outcomes.set(c.rule, seen);
    });
    for (const [rule, seen] of outcomes)
      expect([rule, [...seen].sort()]).toEqual([rule, [false, true]]);
    expect(outcomes.size).toBe(12);
  });

  for (const [i, c] of FIXTURE.input.rules.entries()) {
    it(`${c.rule}: ${c.name}`, () => {
      const snapshot: QaSnapshot = { ...FIXTURE.input.base, ...c.snapshot };
      const found = runReportQa(snapshot, FIXTURE.input.settings, c.overrides)
        .filter((f) => f.rule === c.rule)
        .map(({ rule, entityRef, passed, expected, actual }) => ({
          rule,
          entityRef,
          passed,
          expected,
          actual,
        }));
      expect(found).toEqual(FIXTURE.expected.rules[i]);
    });
  }
});
