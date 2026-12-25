import { sql } from 'drizzle-orm';
import { asSystemActor } from '@pb/db';
import type { Tx } from '@pb/db';
import { FROM_ANSWER } from './answered.js';
import { DECLINED_AS } from './asked.js';
import type { AskedQuestion, Declined } from './asked.js';
import { TARGET_ENTITY } from './staged.js';

interface Said extends Record<string, unknown> {
  id: string;
  some_received: boolean;
  not_paid_once: boolean;
}

const noted = (code: string): string => JSON.stringify([{ code }]);

/**
 * What somebody said no to before (asked.ts), by investment or commitment: the note stands on the
 * row that was approved with it, for as long as its file is not taken back. A holding that was
 * approved while the payment made for it was turned down was answered so too. Read as the system,
 * because whoever said it may have seen more than the reader; no word of it is answered.
 * The payments turned down are looked up once: joined as they are, the database looks through
 * every payment of the file again for each holding, which takes seconds in a large one.
 */
export async function declinedBefore(
  tx: Tx,
  ids: readonly string[],
  clientIds: readonly string[],
): Promise<Declined> {
  if (ids.length === 0) return new Map();
  const said = await asSystemActor(
    tx,
    async (stx) => {
      const { rows } = await stx.execute<Said>(sql`
        with turned_down as materialized (
          select intake_file_id, payload ->> 'sheet' as sheet, payload -> 'row' as "row"
            from stg.intake_row
           where status = 'rejected' and target_entity = ${TARGET_ENTITY.cash_flow}
             and validation @> ${noted(FROM_ANSWER)}::jsonb
        )
        select r.target_id as id,
               bool_or(r.validation @> ${noted(DECLINED_AS.noneReceived)}::jsonb) as some_received,
               bool_or(r.validation @> ${noted(DECLINED_AS.paidOnce)}::jsonb
                       or t.intake_file_id is not null) as not_paid_once
          from stg.intake_row r
          left join turned_down t
            on t.intake_file_id = r.intake_file_id
           and t.sheet = r.payload ->> 'sheet' and t."row" = r.payload -> 'row'
         where r.status = 'promoted' and r.taken_out_by is null
           and r.target_entity in (${TARGET_ENTITY.holding}, ${TARGET_ENTITY.commitment})
           and r.target_id in (
             select x::uuid from jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb) x)
         group by r.target_id`);
      return rows;
    },
    { clientIds },
  );
  return new Map(
    said.map((one) => {
      const questions = new Set<AskedQuestion>();
      if (one.some_received) questions.add('noneReceived');
      if (one.not_paid_once) questions.add('paidOnce');
      return [one.id, questions];
    }),
  );
}
