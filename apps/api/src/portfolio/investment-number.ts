import { sql } from 'drizzle-orm';
import { asSystemActor } from '@pb/db';
import type { Tx } from '@pb/db';

const inWords = (n: bigint): string => `INV-${n.toString().padStart(4, '0')}`;

/**
 * The next INV-nnnn after the highest on record, across the whole book, as many as are asked for.
 * The count takes in every position, walled ones included, so it is read as the system actor;
 * nothing read there is returned to the caller. A team may use the same form for its own numbers,
 * as long as it likes, so the number is never held in an integer that could run over; and the ones
 * it gives in the same write (`taken`) are left out.
 */
export async function nextInvestmentNumbers(
  tx: Tx,
  count: number,
  taken: ReadonlySet<string> = new Set(),
): Promise<string[]> {
  if (count === 0) return [];
  let last = await asSystemActor(tx, async (sys) => {
    const result = await sys.execute<{ n: string }>(
      sql`select coalesce(max(substring(investment_number from 5)::numeric), 0)::text as n from core.investment where investment_number ~ '^INV-[0-9]+$'`,
    );
    return BigInt(result.rows[0]?.n ?? '0');
  });
  const numbers: string[] = [];
  while (numbers.length < count) {
    last += 1n;
    if (!taken.has(inWords(last))) numbers.push(inWords(last));
  }
  return numbers;
}

/**
 * One number. Shared by the conversion of a closed deal (pipeline/convert.ts) and the position of a
 * pooled commitment (commitment-position.ts), so neither has to import the other.
 */
export async function nextInvestmentNumber(tx: Tx): Promise<string> {
  const [number] = await nextInvestmentNumbers(tx, 1);
  if (number === undefined) throw new Error('no investment number was given');
  return number;
}
