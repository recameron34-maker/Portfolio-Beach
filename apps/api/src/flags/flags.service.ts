import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { DbHandle } from '@pb/db';
import type { KillSwitchReader } from '@pb/adapters';
import { DB_HANDLE, SWITCHES } from '../common/tokens.js';
import type { SwitchCache } from './switches.js';

/**
 * Feature flags and kill switches from ops.feature_flag. Reading a switch goes to the process's one
 * cache (SwitchCache), which the guard on every connection reads too, so clearing it here after a
 * change reaches the guard at once (docs/17 section 5). Writes go through the caller's context so
 * only platform admins can change them.
 */
@Injectable()
export class FlagsService implements KillSwitchReader {
  constructor(
    @Inject(DB_HANDLE) private readonly handle: DbHandle,
    @Inject(SWITCHES) private readonly switches: SwitchCache,
  ) {}

  invalidate(): void {
    this.switches.invalidate();
  }

  async isEnabled(key: string, now: number = Date.now()): Promise<boolean> {
    return this.switches.isEnabled(key, now);
  }

  async list(): Promise<{ key: string; enabled: boolean; description: string }[]> {
    return this.handle.query<{ key: string; enabled: boolean; description: string }>(
      'select key, enabled, description from ops.feature_flag order by key',
    );
  }

  /** SQL fragment for updating a flag inside a user transaction (RLS applies). */
  updateSql(key: string, enabled: boolean): ReturnType<typeof sql> {
    return sql`update ops.feature_flag set enabled = ${enabled} where key = ${key} returning key, enabled, description`;
  }
}
