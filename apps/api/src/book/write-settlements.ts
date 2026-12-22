import {
  NO_LONGER_ANSWERS,
  clearNow,
  paidNow,
  reopenUnanswered,
  settleClear,
} from '../capital/settlement.js';
import type { MovedNotice } from '../capital/settlement.js';
import type { Holder } from './model.js';
import type { ApprovedRow, Work } from './work.js';

/*
 * What an approval does to the capital notices beside what it writes (docs/18 section 3, decision
 * 0041 D14). A notice whose payment is on record now is settled, whichever of the two came with
 * these rows, and one whose payment was corrected so that it does not answer it any more is open
 * again. Both are steps of the system, inside the approval's own transaction, and each has an audit
 * event with the file, the sheet and the row that brought it.
 */

/**
 * Runs the writes of an approval's flows and notices, then the steps they bring. An answer that was
 * clear before the writes and still open is one a person left open, so it stays open.
 */
export async function withSettlements(work: Work, write: () => Promise<void>): Promise<void> {
  const { tx, settlement: rule } = work.approval;
  const { places, answered } = touchedBy(work);
  const left = await clearNow(tx, rule, [...places.keys()]);
  const paid = await paidNow(tx, [...answered]);
  await write();
  const opened = await reopenUnanswered(tx, rule, paid);
  record(work, places, 'capital_notice.reopen', opened, NO_LONGER_ANSWERS);
  const settled = await settleClear(tx, rule, [...places.keys()], left);
  record(work, places, 'capital_notice.settle', settled);
}

/** The first row that writes at each position, by the id of the investment or the commitment. */
type Places = ReadonlyMap<string, ApprovedRow>;

/** Where the flows and the notices of these rows are written, and the notices that a flow they correct had answered. */
function touchedBy(work: Work): { places: Places; answered: ReadonlySet<string> } {
  const places = new Map<string, ApprovedRow>();
  const answered = new Set<string>();
  for (const row of work.approval.rows) {
    const touch = ({ id }: Holder): void => {
      if (!places.has(id)) places.set(id, row);
    };
    for (const write of row.writes) {
      if (write.what !== 'flow' && write.what !== 'notice') continue;
      touch(write.holder);
      if (write.movedFrom !== null) touch(write.movedFrom);
      const noticeId = write.what === 'flow' ? (write.corrects?.noticeId ?? null) : null;
      if (noticeId !== null) answered.add(noticeId);
    }
  }
  return { places, answered };
}

/** Each step in the trail, with the row that brought the payment, else the notice, else anything at its position. */
function record(
  work: Work,
  places: Places,
  action: string,
  moved: readonly MovedNotice[],
  reason?: string,
): void {
  for (const { noticeId, place, cashFlowIds, details } of moved) {
    const brought = [...cashFlowIds, noticeId].flatMap((id) => work.writtenBy.get(id) ?? []);
    const row = brought[0] ?? places.get(place);
    if (row !== undefined) work.event(action, 'mon.capital_notice', noticeId, row, details, reason);
  }
}
