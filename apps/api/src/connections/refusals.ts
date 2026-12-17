import type { AdapterErrorCode, Clock } from '@pb/adapters';
import type { Logger } from '../common/logging.js';

/** How often one line of connection.call_refused is written for a connection and a code, at most. */
export const REFUSAL_LINE_MS = 60_000;

/**
 * The telemetry event connection.call_refused (specification section 4.12): counted, not one
 * line per call. The first refusal of a connection with a code writes a line at once; later ones
 * are counted, and the next refusal after REFUSAL_LINE_MS writes one line with the count since
 * the last. The line holds the connection's key, the code and the count, and nothing of the call.
 */
export class RefusalCounter {
  private readonly windows = new Map<string, { since: number; count: number }>();
  constructor(
    private readonly logger: Logger,
    private readonly clock: Clock,
  ) {}

  refused(connection: string, code: AdapterErrorCode): void {
    const id = `${connection} ${code}`;
    const now = this.clock.nowMs();
    const window = this.windows.get(id);
    if (window !== undefined && now - window.since < REFUSAL_LINE_MS) {
      window.count += 1;
      return;
    }
    const count = (window?.count ?? 0) + 1;
    this.windows.set(id, { since: now, count: 0 });
    this.logger.warn(
      { event: 'connection.call_refused', connection, code, count },
      'connection call refused',
    );
  }
}
