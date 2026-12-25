import type { BookFinding } from '@pb/contracts';
import type { DraftRow } from './model.js';

/*
 * What an answer leaves on the rows it holds for (decision 0041, D23 and D52): a note that is kept
 * as what was read of the row, because nobody is asked where the row is planned again.
 */

/** What payments are whose sign is the other one than the rest of their sheet has (plan-flows.ts). */
export type SignQuestion = 'paidOtherWay' | 'receivedOtherWay' | 'costOtherWay';

/** The note on what an answer gave: a figure of a holding, or a payment no line of the file has. */
export const FROM_ANSWER = 'from_answer';

/** The note on a line of the file whose amount an answer says how to read. */
export const READ_AS_SAID = 'read_as_said';

export function noteOfAnswer(
  row: DraftRow,
  code: string,
  message: string,
  field: string | null,
): void {
  const said: BookFinding = { code, severity: 'note', message, field, cell: null };
  row.findings.push(said);
  row.read.push(said);
}
