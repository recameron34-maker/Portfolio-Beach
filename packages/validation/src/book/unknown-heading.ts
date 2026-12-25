/*
 * A heading over some rows that the reader does not know (decision 0041, D51). "Energy" is on no
 * list of sectors here, and stands after the rows of "Software" where the next sector would. Its
 * rows got the sector of the heading before it. They get none: whatever it says, it is not that.
 * The vehicle or the company over them all stays, for nobody can tell that it is over.
 */

/** A heading in force, as far as it matters to one that nobody knows. */
export interface OverRows {
  /** What it gives of the rows under it, if it gives anything. */
  field: string | null;
  /** Nothing says what it is. */
  isUnknown?: true;
  /** What the heading gave whose place it has: the next one of that kind ends it. */
  inPlaceOf?: string;
}

const OF_A_PARTY: ReadonlySet<string> = new Set([
  'vehicle',
  'fund',
  'company',
  'sponsor',
  'client',
  'investmentNumber',
]);

/** What a heading gives, or what the one gave whose place it has. */
export const placeOf = ({ field, inPlaceOf }: OverRows): string | null =>
  field ?? inPlaceOf ?? null;

/**
 * The headings in force under one that nobody knows, where it ends a group that is told by a word
 * of a list; null where it ends none. Right under another heading it says more of its rows.
 */
export function besideLast<T extends OverRows>(
  open: readonly T[],
  next: T,
  isRightUnder: boolean,
): T[] | null {
  const last = open.at(-1);
  if (next.isUnknown !== true || isRightUnder || last === undefined) return null;
  // "Payments" and "Security", both unknown, inside "Software": the sector is still theirs.
  if (last.isUnknown === true && last.inPlaceOf === undefined) return null;
  const at = open.findLastIndex((one) => {
    const field = placeOf(one);
    return field !== null && !OF_A_PARTY.has(field);
  });
  const ended = open[at];
  const field = ended === undefined ? null : placeOf(ended);
  return field === null ? null : [...open.slice(0, at), { ...next, inPlaceOf: field }];
}
