/** Rows by what they belong to, each in the order it comes; one that belongs to nothing is left out. */
export function grouped<R, T>(
  rows: readonly R[],
  keyOf: (row: R) => string | null,
  of: (row: R) => T,
): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const row of rows) {
    const key = keyOf(row);
    if (key === null) continue;
    const list = out.get(key);
    if (list === undefined) out.set(key, [of(row)]);
    else list.push(of(row));
  }
  return out;
}
