import { sql } from 'drizzle-orm';
import { asSystemActor } from '@pb/db';
import type { Tx } from '@pb/db';

/**
 * The next INV-nnnn after the highest on record, across the whole book. The count takes in every
 * position, walled ones included, so it is read as the system actor; nothing read there is
 * returned to the caller. Shared by the conversion of a closed deal (pipeline/convert.ts) and the
 * position of a pooled commitment (commitment-position.ts), so neither has to import the other.
 */
export async function nextInvestmentNumber(tx: Tx): Promise<string> {
  const highest = await asSystemActor(tx, async (sys) => {
    const result = await sys.execute<{ n: number }>(
      sql`select coalesce(max(substring(investment_number from 5)::int), 0)::int as n from core.investment where investment_number ~ '^INV-[0-9]+$'`,
    );
    return result.rows[0]?.n ?? 0;
  });
  return `INV-${String(highest + 1).padStart(4, '0')}`;
}
