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
  /** Counts the changes made through invalidate, so a reading begun before one is never kept. */
  private generation = 0;
  private reading: { generation: number; flags: Promise<Map<string, boolean>> } | null = null;
  constructor(private readonly handle: DbHandle) {}

  /**
   * One reading of the table at a time per change: a caller that finds one in flight for the
   * current generation shares it. The result is kept only if no change came in the meantime.
   */
  private read(now: number): Promise<Map<string, boolean>> {
    if (this.reading !== null && this.reading.generation === this.generation)
      return this.reading.flags;
    const generation = this.generation;
    const flags = this.handle
      .query<{ key: string; enabled: boolean }>('select key, enabled from ops.feature_flag')
      .then((rows) => {
        const read = new Map(rows.map((r) => [r.key, r.enabled]));
        if (generation === this.generation) this.cache = { at: now, flags: read };
        return read;
      });
    const entry = { generation, flags };
    this.reading = entry;
    const done = (): void => {
      if (this.reading === entry) this.reading = null;
    };
    flags.then(done, done);
    return flags;
  }

  /**
   * The current reading. Only the first reading (and the first after a change) is waited for;
   * once a reading is older than SWITCH_CACHE_MS it is still answered with, while the table is
   * read again behind it. A guarded call made inside an open transaction therefore never waits
   * on the database: on the in-process database a reading waits for the open transaction, and
   * the call would wait for itself (decision 0028, As built, the review's findings).
   */
  private async load(now: number): Promise<Map<string, boolean>> {
    const cache = this.cache;
    if (cache === null) return this.read(now);
    if (now - cache.at >= SWITCH_CACHE_MS)
      // A failed reading keeps the last one; the next call past the limit tries again.
      this.read(now).catch(() => undefined);
    return cache.flags;
  }

  /**
   * Forgets the reading after a change made through the flags route, and reads the table again
   * at once, outside the change's transaction, so the next call sees the change.
   */
  invalidate(): void {
    this.cache = null;
    this.generation += 1;
    this.read(Date.now()).catch(() => undefined);
  }

  /** On when its row says so; a key with no row reads as off. */
  async isEnabled(key: string, now: number = Date.now()): Promise<boolean> {
    return (await this.load(now)).get(key) ?? false;
  }
}
