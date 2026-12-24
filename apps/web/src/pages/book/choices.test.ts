import { describe, expect, it } from 'vitest';
import { bookChoices } from '@pb/contracts';
import type { BookChoices, BookPointed, BookSheet } from '@pb/contracts';
import {
  isExcept,
  isRowLeftOut,
  leaveFieldOut,
  saidFact,
  saidName,
  saidPointed,
  sayColumn,
  sayExcept,
  sayFact,
  sayHeaderRow,
  sayName,
  sayPointed,
  sayRowLeftOut,
  sayScale,
  saySheetKind,
  saySheetUsed,
  takePointedBack,
} from './choices.js';

const column = (letter: string, field: string | null): BookSheet['columns'][number] => ({
  letter,
  heading: letter,
  field,
  scale: '1',
  samples: [],
});
const sheet = {
  name: 'Positions',
  use: true,
  columns: [column('A', 'company'), column('B', 'cost'), column('C', null)],
};
const ID = '00000000-0000-4000-8000-000000000001';

describe('what a person says about a file', () => {
  it('adds up, sheet by sheet, and is what the API takes', () => {
    let choices: BookChoices = {};
    choices = sayFact(choices, sheet, 'currency', 'USD');
    choices = sayScale(choices, sheet, '1000');
    choices = sayHeaderRow(choices, sheet, 3);
    choices = saySheetUsed(choices, { ...sheet, name: 'Notes' }, false);
    choices = sayName(choices, 'fund', 'Example Growth Prtnrs III', ID);
    expect(bookChoices.parse(choices)).toEqual({
      sheets: [
        { sheet: 'Positions', use: true, fixed: { currency: 'USD' }, scale: '1000', headerRow: 3 },
        { sheet: 'Notes', use: false },
      ],
      names: [{ party: 'fund', name: 'Example Growth Prtnrs III', recordId: ID }],
    });
    expect(saidFact(choices, 'Positions', 'currency')).toBe('USD');
    expect(saidFact(choices, 'Notes', 'currency')).toBeNull();
  });

  it('leaves what was said before as it was', () => {
    const before: BookChoices = sayFact({}, sheet, 'currency', 'USD');
    const kept = JSON.stringify(before);
    sayFact(before, sheet, 'asOf', '2026-09-30');
    sayColumn(before, sheet, 'C', 'cost');
    sayName(before, 'fund', 'X', null);
    expect(JSON.stringify(before)).toBe(kept);
  });

  it('gives a field one column: the one that held it is left out', () => {
    expect(sayColumn({}, sheet, 'C', 'cost').sheets?.[0]?.columns).toEqual({ B: null, C: 'cost' });
    expect(sayColumn({}, sheet, 'A', null).sheets?.[0]?.columns).toEqual({ A: null });
    // The same field again moves nothing.
    expect(sayColumn({}, sheet, 'B', 'cost').sheets?.[0]?.columns).toEqual({ B: 'cost' });
  });

  it('drops what was said of the columns when the sheet is another kind, and keeps the facts both have', () => {
    let choices = sayColumn({}, sheet, 'C', 'cost');
    choices = sayFact(choices, sheet, 'currency', 'USD');
    choices = sayFact(choices, sheet, 'entryDate', '2024-01-31');
    choices = saySheetKind(choices, sheet, 'commitment');
    expect(choices.sheets).toEqual([
      { sheet: 'Positions', use: true, kind: 'commitment', fixed: { currency: 'USD' } },
    ]);
    // What a word of the file means, and how the sheet is written, holds for rows of any kind.
    let written = sayFact({}, sheet, 'sector:fintech', 'sector.software');
    written = sayFact(written, sheet, 'dateOrder', 'day first');
    expect(saySheetKind(written, sheet, 'commitment').sheets?.[0]?.fixed).toEqual({
      'sector:fintech': 'sector.software',
      dateOrder: 'day first',
    });
    // A sheet that was left out is read once the person says what it holds.
    expect(saySheetKind({}, { ...sheet, use: false }, 'contact').sheets?.[0]?.use).toBe(true);
  });

  it('takes a fact back, and lets a row left out come back', () => {
    const said = sayFact(sayFact({}, sheet, 'currency', 'USD'), sheet, 'currency', null);
    expect(said).toEqual({ sheets: [{ sheet: 'Positions', use: true }] });
    const out = sayRowLeftOut(sayRowLeftOut({}, sheet, 9, true), sheet, 9, true);
    expect(out.sheets?.[0]?.leaveOut).toEqual([9]);
    expect(isRowLeftOut(out, 'Positions', 9)).toBe(true);
    expect(isRowLeftOut(sayRowLeftOut(out, sheet, 9, false), 'Positions', 9)).toBe(false);
  });

  it('takes an answer back for some rows of a sheet, and lets it hold for them again', () => {
    let choices = sayFact({}, sheet, 'paidOnce', 'yes');
    choices = sayExcept(choices, sheet, 'paidOnce', 7, true);
    choices = sayExcept(choices, sheet, 'paidOnce', 5, true);
    choices = sayExcept(choices, sheet, 'paidOnce', 5, true);
    choices = sayExcept(choices, sheet, 'noneReceived', 5, true);
    expect(bookChoices.parse(choices).sheets).toEqual([
      {
        sheet: 'Positions',
        use: true,
        fixed: { paidOnce: 'yes' },
        except: { paidOnce: [7, 5], noneReceived: [5] },
      },
    ]);
    expect(isExcept(choices, 'Positions', 'paidOnce', 7)).toBe(true);
    expect(isExcept(choices, 'Positions', 'noneReceived', 7)).toBe(false);
    expect(isExcept(choices, 'Notes', 'paidOnce', 7)).toBe(false);
    choices = sayExcept(choices, sheet, 'paidOnce', 7, false);
    choices = sayExcept(choices, sheet, 'paidOnce', 5, false);
    expect(choices.sheets?.[0]?.except).toEqual({ noneReceived: [5] });
    choices = sayExcept(choices, sheet, 'noneReceived', 5, false);
    expect(choices).toEqual({
      sheets: [{ sheet: 'Positions', use: true, fixed: { paidOnce: 'yes' } }],
    });
  });

  it('keeps one answer for a name, a new one told apart from none', () => {
    const first = sayName({}, 'fund', 'X', null);
    expect(saidName(first, 'fund', 'X')).toBeNull();
    expect(saidName(first, 'sponsor', 'X')).toBeUndefined();
    const second = sayName(first, 'fund', 'X', ID);
    expect(second.names).toHaveLength(1);
    expect(saidName(second, 'fund', 'X')).toBe(ID);
  });
});

describe('what a person points at on a page of a paper', () => {
  const paper = {
    name: 'Example statement',
    use: true,
    columns: [column('F', 'value'), column('G', null)],
  };
  const at = (field: string, words: string, page = 1): BookPointed => ({
    field,
    page,
    pieces: [{ left: 72, up: 640, words }],
  });

  it('is one thing for a field: the newest, in the place of what was typed', () => {
    let choices = sayFact({}, paper, 'value', '1000000');
    choices = sayFact(choices, paper, 'asOf', '2026-06-30');
    choices = sayPointed(choices, paper, at('value', '1,075,000'));
    choices = sayPointed(choices, paper, at('value', '1,086,000', 2));
    choices = sayPointed(choices, paper, { field: 'unfunded', page: 2, typed: '250000' });
    expect(bookChoices.parse(choices).sheets).toEqual([
      {
        sheet: 'Example statement',
        use: true,
        fixed: { asOf: '2026-06-30' },
        pointed: [at('value', '1,086,000', 2), { field: 'unfunded', page: 2, typed: '250000' }],
      },
    ]);
    expect(saidPointed(choices, 'Example statement', 'value')).toEqual(at('value', '1,086,000', 2));
    expect(saidPointed(choices, 'Example statement', 'asOf')).toBeNull();
    expect(saidPointed(choices, 'Another', 'value')).toBeNull();
  });

  it('leaves out every figure of a paper that goes to a field, and none a person gave it', () => {
    const paper = {
      name: 'Statement',
      use: true,
      columns: [
        column('A', 'feesInPeriod'),
        column('B', 'feesInPeriod'),
        column('C', 'value'),
        { ...column('D', 'feesInPeriod'), pointed: true as const },
      ],
    };
    expect(leaveFieldOut({}, paper, 'feesInPeriod').sheets?.[0]?.columns).toEqual({
      A: null,
      B: null,
    });
    expect(leaveFieldOut({}, paper, 'opening')).toEqual({});
  });

  it('gives way to what is said of the field after it', () => {
    const pointed = sayPointed({}, paper, at('value', '1,075,000'));
    const typed = sayFact(pointed, paper, 'value', '1080000');
    expect(typed.sheets).toEqual([
      { sheet: 'Example statement', use: true, fixed: { value: '1080000' } },
    ]);
    const chosen = sayColumn(pointed, paper, 'G', 'value');
    expect(chosen.sheets).toEqual([
      { sheet: 'Example statement', use: true, columns: { F: null, G: 'value' } },
    ]);
    // To leave out another figure, or to take a typed answer back, says nothing of this field.
    expect(sayColumn(pointed, paper, 'G', null).sheets?.[0]?.pointed).toHaveLength(1);
    expect(sayFact(pointed, paper, 'value', null).sheets?.[0]?.pointed).toHaveLength(1);
  });

  it('is taken back alone, and goes where the kind that is said has no such field', () => {
    let choices = sayPointed({}, paper, at('value', '1,075,000'));
    choices = sayPointed(choices, paper, at('asOf', 'June 30, 2026'));
    const back = takePointedBack(choices, paper, 'value');
    expect(back.sheets?.[0]?.pointed).toEqual([at('asOf', 'June 30, 2026')]);
    expect(takePointedBack(back, paper, 'asOf').sheets).toEqual([
      { sheet: 'Example statement', use: true },
    ]);
    // A notice has neither a closing balance nor the end of a period, and a fund's report has the
    // end of a period alone: its values are those of its companies.
    expect(saySheetKind(choices, paper, 'notice').sheets?.[0]).not.toHaveProperty('pointed');
    expect(saySheetKind(choices, paper, 'fund_holding').sheets?.[0]?.pointed).toEqual([
      at('asOf', 'June 30, 2026'),
    ]);
    expect(saySheetKind(choices, paper, 'statement').sheets?.[0]?.pointed).toHaveLength(2);
  });
});
