import type { KillSwitchReader } from '@pb/adapters';
import type { DbHandle } from '@pb/db';

/** How long a reading of ops.feature_flag is used before it is read again, in milliseconds. */
export const SWITCH_CACHE_MS = 5000;

/**
 * The switches of ops.feature_flag, read with a short cache so every adapter call can check its
 * switch cheaply (docs/17 section 5). One per process, made at start: the guard on each connection
 * reads it on every call (decision 0028, D6) and FlagsService reads and clears the same one, so a
 * change made through the flags route reaches the guard on this replica at once. Reads bypass
 * row-level security (flags are internal); writes go through FlagsService, in the caller's own
 * context.
 */
export class SwitchCache implements KillSwitchReader {
  private cache: { at: number; flags: Map<string, boolean> } | null = null;
  constructor(private readonly handle: DbHandle) {}

  private async load(now: number): Promise<Map<string, boolean>> {
    if (this.cache !== null && now - this.cache.at < SWITCH_CACHE_MS) return this.cache.flags;
    const rows = await this.handle.query<{ key: string; enabled: boolean }>(
      'select key, enabled from ops.feature_flag',
    );
    const flags = new Map(rows.map((r) => [r.key, r.enabled]));
    this.cache = { at: now, flags };
    return flags;
  }

  /** Forgets the reading, so the next call reads the table again. */
  invalidate(): void {
    this.cache = null;
  }

  /** On when its row says so; a key with no row reads as off. */
  async isEnabled(key: string, now: number = Date.now()): Promise<boolean> {
    return (await this.load(now)).get(key) ?? false;
  }
}
