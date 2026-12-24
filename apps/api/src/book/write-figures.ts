import { positionOf } from './model.js';
import type { ValueWrite } from './model.js';
import { cameFrom, placeOf } from './staged.js';
import { lockStatedValues } from './stated-value.js';
import type { StatedValue } from './stated-value.js';
import { AS_STATED } from './stated.js';
import type { ApprovedRow, Work } from './work.js';
import { afterwards } from './write-positions.js';

/* The figures of the positions, written once their positions are on record (work.ts). */

interface ValueToLock {
  write: ValueWrite;
  row: ApprovedRow;
}

/** Locks the value of each position and date once, whichever rows state it, as the person who approves them. */
export async function writeValues(work: Work): Promise<void> {
  const { tx, principal, at, given, currency, suggestions, file } = work.approval;
  const values = new Map<string, ValueToLock>();
  const rowsOf = new Map<string, ApprovedRow[]>();
  for (const row of work.approval.rows)
    for (const write of row.writes) {
      if (write.what !== 'value') continue;
      const key = `${write.holder.id}|${write.asOf}`;
      const first = values.get(key);
      // Of two rows that state one value, the one that names a method says more.
      if (first === undefined || (first.write.method === null && write.method !== null))
        values.set(key, { write, row });
      rowsOf.set(key, [...(rowsOf.get(key) ?? []), row]);
    }
  const stated = [...values.values()].map(({ write, row }): StatedValue => {
    const position = positionOf(write.holder);
    const number = position === null ? null : afterwards(work, position, 'investmentNumber');
    if (position === null || number === null)
      throw new Error('a value was stated for something that carries none');
    return {
      investmentId: position.id,
      investmentNumber: number,
      asOf: write.asOf,
      value: write.value,
      method: write.method ?? AS_STATED,
      currency: row.currency ?? currency,
      inputs: {
        source: cameFrom(file, placeOf(row)),
        ...(write.note === null ? {} : { note: write.note }),
      },
      replaces: write.replaces,
      details: work.source(row),
    };
  });
  const ids = await lockStatedValues({
    tx,
    audit: work.audit,
    principal,
    at,
    reason: given,
    suggestions,
    values: stated,
  });
  [...values.keys()].forEach((key, i) => {
    const id = ids[i];
    for (const row of rowsOf.get(key) ?? [])
      if (row.kind === 'mark' && id !== undefined) work.figures.set(row, id);
  });
}
