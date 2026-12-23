import { describe, expect, it } from 'vitest';
import type { BookReading, BookRow } from '@pb/contracts';
import { bookReading } from '@pb/contracts';
import { addCheckedWords, checkedNow, checksOf, leftUnchecked, papersApart } from './checked.js';
import type { Checks } from './checked.js';
import { standInBook, STAND_IN_FILES } from './test-api.js';

const read = (fileName: string): BookReading =>
  bookReading.parse(
    standInBook().answer('POST', '/api/v1/book/readings', { fileName, contentBase64: 'AAAA' })
      ?.body,
  );
const pack = read(STAND_IN_FILES.bundle);
const [ONE, TWO] = ['two-statements, page 1', 'two-statements, page 2'];

/** The ticks of a file as a page holds them: what is ticked is read again with the next rows. */
function held(roles: readonly string[] = ['operations']) {
  let ticks: readonly string[] = [];
  const over = (file: Pick<BookReading, 'fileName' | 'rows'>): Checks => {
    const checks = checksOf(
      file,
      ticks,
      (next) => {
        ticks = next;
      },
      roles,
    );
    if (checks === null) throw new Error('the file has several papers');
    return checks;
  };
  return { over, ticks: () => ticks };
}

const withRow = (change: (row: BookRow) => Partial<BookRow>): BookReading => ({
  ...pack,
  rows: pack.rows.map((row) => (row.sheet === ONE ? { ...row, ...change(row) } : row)),
});

describe('the papers of a file, each checked by itself', () => {
  it('are the papers of a PDF that has more than one', () => {
    expect([...(papersApart(pack)?.keys() ?? [])]).toEqual([ONE, TWO]);
    for (const other of [STAND_IN_FILES.statement, STAND_IN_FILES.report, STAND_IN_FILES.tracker])
      expect(papersApart(read(other))).toBeNull();
  });

  it('are ticked and unticked by themselves', () => {
    const { over, ticks } = held();
    over(pack).onCheck(ONE, true);
    expect([ONE, TWO].map((sheet) => over(pack).isChecked(sheet))).toEqual([true, false]);
    over(pack).onCheck(TWO, true);
    over(pack).onCheck(ONE, false);
    expect([ONE, TWO].map((sheet) => over(pack).isChecked(sheet))).toEqual([false, true]);
    expect(ticks()).toHaveLength(1);
  });

  it('lose their tick when a figure of theirs is read otherwise, and only then', () => {
    const { over } = held();
    over(pack).onCheck(ONE, true);
    over(pack).onCheck(TWO, true);
    const other = withRow(({ values }) => ({ values: { ...values, value: '20050001' } }));
    expect(over(other).isChecked(ONE)).toBe(false);
    expect(over(other).isChecked(TWO)).toBe(true);
    // What the record says of it counts as well: it is no longer the change that was seen.
    const changed = withRow(() => ({
      effect: 'changed',
      changes: [{ label: 'Closing balance', field: 'value', before: '1', after: '20050000' }],
    }));
    expect(over(changed).isChecked(ONE)).toBe(false);
    // Read again to the same figures, it is as it was seen.
    expect(over(read(STAND_IN_FILES.bundle)).isChecked(ONE)).toBe(true);
    const sorted = withRow(({ values }) => ({
      values: Object.fromEntries(Object.entries(values).toReversed()),
    }));
    expect(over(sorted).isChecked(ONE)).toBe(true);
  });

  it('are not ticked while they wait for an answer, or have nothing new', () => {
    const { over } = held();
    expect(over(pack).mayCheck(ONE)).toBe(true);
    expect(over(withRow(() => ({ effect: 'problem' }))).mayCheck(ONE)).toBe(false);
    expect(over(withRow(() => ({ effect: 'unchanged' }))).mayCheck(ONE)).toBe(false);
    expect(over(withRow(() => ({ status: 'promoted' }))).mayCheck(ONE)).toBe(false);
    expect(over(pack).mayCheck('no such paper')).toBe(false);
  });

  it('are what a button adds, and it says which it leaves', () => {
    const { over } = held();
    expect(checkedNow(pack.rows, over(pack))).toEqual({ rows: [], papers: 0, open: 2 });
    over(pack).onCheck(TWO, true);
    expect(checkedNow(pack.rows, over(pack))).toMatchObject({
      rows: [{ sheet: TWO }],
      papers: 1,
      open: 1,
    });
    expect([1, 2].map(addCheckedWords)).toEqual([
      'Add the one you checked',
      'Add the 2 you checked',
    ]);
    expect([0, 1, 3].map(leftUnchecked)).toEqual([
      null,
      '1 paper is not checked yet and stays waiting.',
      '3 papers are not checked yet and stay waiting.',
    ]);
  });
});
