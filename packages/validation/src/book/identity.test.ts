import { describe, expect, it } from 'vitest';
import { LISTS, gridOf } from './fixtures.js';
import { nameByContents } from './identity.js';
import { FileNames } from './names.js';
import { recognize } from './recognize.js';
import type { Recognition } from './recognize.js';
import { tablesOf } from './table.js';

/* The column that names what the rows are of, when no heading says so. Every name is invented. */

const found = (names: FileNames, ...details: string[]): Recognition => {
  const [table] = tablesOf(
    gridOf('Ledger', [
      ['Date', 'Contributions', 'Distributions', 'Description'],
      ...details.map((detail) => ['2026-01-15', '100', '', detail]),
    ]),
  );
  if (table === undefined) throw new Error('no table');
  const context = { lists: LISTS, bookCurrency: 'USD', terms: new Map() };
  const seen = recognize(table, { ...context, titles: [], fileName: 'Book.xlsx', only: false });
  return nameByContents(table, seen, names);
};
const last = ({ columns }: Recognition): unknown => {
  const { field, strength, either } = columns.at(-1) ?? {};
  return { field, strength, either };
};

describe('a ledger whose heading does not say whose flows they are', () => {
  it('is read by the names the file has elsewhere, or by their form', () => {
    const names = new FileNames();
    names.add('company', 'Trial Cedar');
    names.add('fund', 'Trial Oak');
    const either = { strength: 'weak', either: true };
    expect(last(found(names, 'Trial Cedar', 'Trial Oak'))).toEqual({ field: 'company', ...either });
    expect(last(found(new FileNames(), 'Trial Cedar Holdings', 'Trial Oak Group'))).toEqual({
      field: 'company',
      ...either,
    });
    expect(last(found(new FileNames(), 'Example Growth Partners III', 'Example Fund II'))).toEqual({
      field: 'fund',
      ...either,
    });
  });

  it('stays a remark otherwise', () => {
    const remark = { field: 'note', strength: 'weak', either: undefined };
    expect(last(found(new FileNames(), 'Initial close', 'Follow-on for an add-on'))).toEqual(
      remark,
    );
    expect(last(found(new FileNames(), 'Trial Cedar', 'Trial Oak'))).toEqual(remark);
    // Each has the word of a fund or of a company in it, and is a sentence.
    const plan = 'Two sales expected in the first half. The manager plans its next fund for 2027.';
    const work = 'The add-on was paid by the group itself, and nothing was called for it from us.';
    expect(last(found(new FileNames(), plan, work))).toEqual(remark);
  });
});
