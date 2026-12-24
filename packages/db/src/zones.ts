import type { DbHandle } from './client.js';

/** Postgres refuses a value it cannot use: a time zone it has no rules for, here. */
const INVALID_VALUE = '22023';

/**
 * Whether the database can turn a moment into a day in a time zone, by its name (decision 0041,
 * D47). It is asked for this one alone: the list of all it knows takes it two seconds to read.
 */
export async function knowsTimeZone(db: DbHandle, zone: string): Promise<boolean> {
  try {
    await db.query('select now() at time zone $1', [zone]);
    return true;
  } catch (error) {
    if ((error as { code?: unknown } | null)?.code === INVALID_VALUE) return false;
    throw error;
  }
}
