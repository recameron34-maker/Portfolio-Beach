import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HoldingsLimitsError, holdingsLimitsFrom } from './limits.js';

/* The limits of the Team holdings read, from the committed definitions (decision 0034, slice A3). */

const DEFINITIONS = JSON.parse(
  readFileSync(new URL('../../../../config/definitions.json', import.meta.url), 'utf8'),
) as { teamHoldings: Record<string, unknown>; intake: Record<string, unknown> };

describe('holdingsLimitsFrom', () => {
  it('reads the committed limits, with times in milliseconds and the workbook limits of the intake', () => {
    expect(holdingsLimitsFrom(DEFINITIONS)).toEqual({
      maxRows: 5000,
      pageSize: 500,
      maxPageBytes: 4_000_000,
      maxWorkbookBytes: 3_000_000,
      requestTimeoutMs: 30_000,
      maxRetries: 2,
      maxRetryAfterMs: 30_000,
      workbook: {
        maxCells: DEFINITIONS.intake.workbookMaxCells,
        maxSheets: DEFINITIONS.intake.workbookMaxSheets,
        maxPartBytes: DEFINITIONS.intake.workbookMaxPartBytes,
      },
    });
  });

  it('names the key that is missing or unusable, and never falls back to a default', () => {
    const without = (block: 'teamHoldings' | 'intake', key: string): unknown => {
      const copy = structuredClone(DEFINITIONS);
      delete copy[block][key];
      return copy;
    };
    const withValue = (key: string, value: unknown): unknown => {
      const copy = structuredClone(DEFINITIONS);
      copy.teamHoldings[key] = value;
      return copy;
    };
    const keyOf = (definitions: unknown): string => {
      try {
        holdingsLimitsFrom(definitions);
      } catch (error) {
        if (error instanceof HoldingsLimitsError) return error.key;
        throw error;
      }
      return 'accepted';
    };
    expect(keyOf(without('teamHoldings', 'maxRows'))).toBe('teamHoldings.maxRows');
    expect(keyOf(without('intake', 'workbookMaxCells'))).toBe('intake.workbookMaxCells');
    expect(keyOf({})).toBe('teamHoldings');
    expect(keyOf(null)).toBe('teamHoldings');
    expect(keyOf(withValue('maxRows', 0))).toBe('teamHoldings.maxRows');
    expect(keyOf(withValue('maxRows', '5000'))).toBe('teamHoldings.maxRows');
    expect(keyOf(withValue('maxRows', 10.5))).toBe('teamHoldings.maxRows');
    // The Web API gives 5,000 rows a page at most.
    expect(keyOf(withValue('pageSize', 5001))).toBe('teamHoldings.pageSize');
    expect(keyOf(withValue('requestTimeoutSeconds', -1))).toBe(
      'teamHoldings.requestTimeoutSeconds',
    );
    expect(keyOf(withValue('maxRetries', 11))).toBe('teamHoldings.maxRetries');
    expect(keyOf(withValue('maxRetries', 0))).toBe('accepted');
  });
});
