import type { BookKind, BookValues, MissingGap, MissingItem, MissingRecord } from '@pb/contracts';
import { BOOK_KIND_ORDER } from '@pb/validation';

/*
 * What is missing as rows of the entry workbook (docs/04 M1, decision 0041 D17): one for each
 * record that closes a gap, with everything known of it. Two gaps that one record closes are one
 * row, so that nobody types a fact twice.
 */

export interface GapRow {
  kind: BookKind;
  /** Every field of the kind, null where nothing is known. */
  values: BookValues;
  /** The fields somebody has to fill in, by key. */
  open: string[];
}

/** The kinds in which what an investment or a commitment lacks stands on one row, whatever lacks it. */
const ONE_ROW_EACH: ReadonlySet<BookKind> = new Set(['holding', 'commitment', 'statement']);

const holderOf = ({ investmentId, commitmentId }: MissingItem): string =>
  `${investmentId ?? ''}|${commitmentId ?? ''}`;

interface Row extends GapRow {
  holder: string;
  id: string | null;
}

/** Whether a record is one with a row that is there already: the same one, or another part of it. */
function isOf(row: Row, holder: string, { kind, id, values }: MissingRecord): boolean {
  if (row.kind !== kind) return false;
  if (id !== null && row.id === id) return true;
  // The figures of two days stay two rows.
  return (
    ONE_ROW_EACH.has(kind) &&
    row.holder === holder &&
    Object.entries(values).every(([key, value]) => {
      const before = row.values[key] ?? null;
      return value === null || before === null || value === before;
    })
  );
}

function join(row: Row, { id, values, missing }: MissingRecord): void {
  for (const [key, value] of Object.entries(values))
    if ((row.values[key] ?? null) === null) row.values[key] = value;
  row.id ??= id;
  row.open = [...new Set([...row.open, ...missing])].filter(
    (key) => (row.values[key] ?? null) === null,
  );
}

/** The row for each record that the gaps ask for, in the order of the sheets. */
export function gapRows(gaps: readonly MissingGap[]): GapRow[] {
  const rows: Row[] = [];
  for (const { items } of gaps)
    for (const item of items) {
      const { record } = item;
      if (record === null) continue;
      const holder = holderOf(item);
      const same = rows.find((row) => isOf(row, holder, record));
      if (same !== undefined) join(same, record);
      else {
        const { kind, id, values, missing } = record;
        rows.push({ kind, id, holder, values: { ...values }, open: [...missing] });
      }
    }
  // A row of an investment is taken with a day and a figure, so one without either asks for its
  // value, and no other row asks for that again.
  const valued = new Set<string>();
  for (const row of rows)
    if (row.kind === 'holding' && (row.values.asOf ?? null) === null) {
      row.open.push('asOf', 'value');
      valued.add(row.holder);
    }
  return rows
    .filter(({ kind, holder }) => kind !== 'mark' || !valued.has(holder))
    .sort((a, b) => BOOK_KIND_ORDER.indexOf(a.kind) - BOOK_KIND_ORDER.indexOf(b.kind))
    .map(({ kind, values, open }) => ({ kind, values, open }));
}
