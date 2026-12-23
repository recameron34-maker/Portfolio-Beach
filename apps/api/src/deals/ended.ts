import { and, inArray, isNull } from 'drizzle-orm';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { DEAL_PASSED, DEAL_TAKEN } from '@pb/workflows';
import { loadAnswers } from './answers.js';
import { loadLines, money } from './offers.js';

const o = schema.opportunity;

/** How a deal ended, as a row of the book says it (decision 0041, D33). */
export interface DealEnd {
  outcome: string;
  decidedOn: string | null;
  askedAmount: string | null;
  receivedAmount: string | null;
}

/**
 * How each deal ended that was closed or passed on its page: read from its steps and its lines, so
 * the team's own workbook says it, and the deal is as finished in the next book that takes it in.
 * A deal that was brought in with its answer keeps that in its own columns, and is not here.
 */
export async function loadEnds(
  tx: Tx,
  zone: string,
  ids?: readonly string[],
): Promise<Map<string, DealEnd>> {
  const ended = await loadAnswers(
    tx,
    zone,
    and(
      isNull(o.outcome),
      inArray(o.stage, ['Closed', 'Passed']),
      ids === undefined ? undefined : inArray(o.id, [...ids]),
    ),
  );
  if (ended.length === 0) return new Map();
  const lines = await loadLines(tx);
  return new Map(
    ended.map(({ deal: { id, stage }, answeredOn }) => {
      const isTaken = stage === 'Closed';
      return [
        id,
        {
          outcome: isTaken ? DEAL_TAKEN : DEAL_PASSED,
          decidedOn: answeredOn,
          askedAmount: money(lines.get(id)?.asked),
          receivedAmount: isTaken ? money(lines.get(id)?.received) : null,
        },
      ];
    }),
  );
}
