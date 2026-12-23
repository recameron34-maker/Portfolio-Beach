import { sql } from 'drizzle-orm';
import type { Tx } from '@pb/db';

/*
 * The step in which something is taken back (decision 0041 D39, migration 0092): the third way the
 * system acts inside a person's transaction, beside systemStep (system-step.ts) and asSystemActor
 * (@pb/db), and the only one that reads what the two others may not: the histories of the records,
 * the audit trail, what was taken out before and the records of every client. What a file wrote is
 * found by them, and a row nobody sees would be left behind without a word. Nothing read in it is
 * answered as such: what a person is told is held against what they may read (view.ts).
 *
 * With the id of a correction that was approved in this transaction it is also the one step that
 * takes a row out of the book or gives a final record the values it had before; the database asks
 * for that id again (pb.corrects). As in systemStep the person stays who acts.
 */

interface Settings {
  roles: string;
  correcting: string;
  correction: string;
}

export async function correctionStep<T>(
  tx: Tx,
  fn: () => Promise<T>,
  correctionId = '',
): Promise<T> {
  const entered = await tx.execute<Record<keyof Settings, string | null>>(
    sql`select current_setting('app.roles', true) as roles,
      current_setting('app.correcting', true) as correcting,
      current_setting('app.correction', true) as correction`,
  );
  const prior: Settings = {
    roles: entered.rows[0]?.roles ?? '',
    correcting: entered.rows[0]?.correcting ?? '',
    correction: entered.rows[0]?.correction ?? '',
  };
  const set = (to: Settings): Promise<unknown> =>
    tx.execute(
      sql`select set_config('app.roles', ${to.roles}, true),
        set_config('app.correcting', ${to.correcting}, true),
        set_config('app.correction', ${to.correction}, true)`,
    );
  await set({ roles: 'service', correcting: 'on', correction: correctionId });
  let result: T;
  try {
    result = await fn();
  } catch (error) {
    // The step's own failure is what the caller must see, as in systemStep.
    await set(prior).catch(() => undefined);
    throw error;
  }
  await set(prior);
  return result;
}
