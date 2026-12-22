import { followChange, recordAt } from '../capital/settlement.js';
import type { Holder } from './model.js';
import type { ApprovedRow, Work } from './work.js';

/*
 * What an approval does to the capital notices beside what it writes (docs/18 section 3, decision
 * 0041 D14). A notice whose payment is on record now is settled, whichever of the two came with
 * these rows, and one whose payment does not answer it any more, or may be another's now, is open
 * again. These are steps of the system, inside the approval's own transaction, and each has an
 * audit event with the file, the sheet and the row that brought it.
 */

/** Runs the writes of an approval's flows and notices, then the steps they bring. */
export async function withSettlements(work: Work, write: () => Promise<void>): Promise<void> {
  const { tx, settlement: rule } = work.approval;
  const places = touchedBy(work);
  const at = [...places.keys()];
  const before = await recordAt(tx, at);
  await write();
  for (const step of await followChange(tx, rule, at, before)) {
    // The row that brought the payment, else the notice, else anything at its position.
    const { action, noticeId, place, cashFlowIds, details, reason } = step;
    const brought = [...cashFlowIds, noticeId].flatMap((id) => work.writtenBy.get(id) ?? []);
    const row = brought[0] ?? places.get(place);
    // No step goes untold: every position that was looked at has a row here.
    if (row === undefined) throw new Error('a notice was settled at a position no row writes at');
    work.event(action, 'mon.capital_notice', noticeId, row, details, reason);
  }
}

/** The positions these rows write a flow or a notice at, each with the first row that does. */
function touchedBy(work: Work): ReadonlyMap<string, ApprovedRow> {
  const places = new Map<string, ApprovedRow>();
  for (const row of work.approval.rows) {
    const touch = ({ id }: Holder): void => {
      if (!places.has(id)) places.set(id, row);
    };
    for (const write of row.writes) {
      if (write.what !== 'flow' && write.what !== 'notice') continue;
      touch(write.holder);
      if (write.movedFrom !== null) touch(write.movedFrom);
    }
  }
  return places;
}
