import { describe, expect, it } from 'vitest';
import { FixedClock } from '@pb/adapters';
import type { Logger } from '../common/logging.js';
import { REFUSAL_LINE_MS, RefusalCounter } from './refusals.js';

function captured(): { logger: Logger; lines: unknown[] } {
  const lines: unknown[] = [];
  const logger = { warn: (fields: unknown) => lines.push(fields) } as unknown as Logger;
  return { logger, lines };
}

describe('connection.call_refused', () => {
  it('writes the first refusal at once, then one line a minute with the count since the last', () => {
    const { logger, lines } = captured();
    const clock = new FixedClock('2025-06-30T12:00:00Z');
    const counter = new RefusalCounter(logger, clock);
    counter.refused('documents', 'kill_switch');
    for (let i = 0; i < 4; i++) counter.refused('documents', 'kill_switch');
    counter.refused('documents', 'circuit_open');
    expect(lines).toEqual([
      { event: 'connection.call_refused', connection: 'documents', code: 'kill_switch', count: 1 },
      { event: 'connection.call_refused', connection: 'documents', code: 'circuit_open', count: 1 },
    ]);
    clock.advance(REFUSAL_LINE_MS);
    counter.refused('documents', 'kill_switch');
    expect(lines[2]).toEqual({
      event: 'connection.call_refused',
      connection: 'documents',
      code: 'kill_switch',
      count: 5,
    });
  });
});
