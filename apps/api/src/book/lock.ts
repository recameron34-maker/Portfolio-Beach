import { sql } from 'drizzle-orm';
import type { Tx } from '@pb/db';

/**
 * Commands and forms of the book run one at a time, so each is compared with what the one before
 * it wrote. So does whatever says which payment was a notice's (capital/settlement.ts): one payment
 * answers one notice. It is taken before any row is locked.
 */
const BOOK_LOCK = 'pb.book';

/** Held to the end of the transaction. */
export const lockBook = (tx: Tx): Promise<unknown> =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${BOOK_LOCK}, 0))`);
