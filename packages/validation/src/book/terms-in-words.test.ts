import type { BookSheetChoice } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import { columnLines, drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * Several terms of a security in one cell, and its type in the name of its class (decision 0041,
 * D51). Every name and every figure here is made up.
 */

const read = (lines: string, choice?: Omit<BookSheetChoice, 'sheet' | 'use'>): BookFileReading =>
  readSheets(
    drawnSheet('Securities', `\nTrial Birch Foods, Inc.: our securities (USD)\n${lines}\n`),
    choice === undefined ? [] : [{ sheet: 'Securities', use: true, ...choice }],
  );
const FIELDS = [
  'securityClass',
  'securityType',
  'preferenceMultiple',
  'preferenceBase',
  'participation',
  'dividendRate',
  'cumulative',
  'dividendForm',
  'convertsInto',
  'conversionRatio',
  'exercisePrice',
  'expiryDate',
];
/** What each row says of its class, without what it leaves empty. */
const termsOf = (reading: BookFileReading): string[] =>
  reading.rows.map(({ values }) =>
    FIELDS.flatMap((key) => {
      const value = values[key] ?? null;
      return value === null ? [] : [key === 'securityClass' ? value : `${key} ${value}`];
    }).join(', '),
  );
const asked = (reading: BookFileReading): string[] =>
  sheetOf(reading).needs.map(({ field, reason }) => `${field}: ${reason}`);

describe('several terms of a security in one cell', () => {
  const LIST = `
Class | Type | Shares held | Cost | Liquidation preference | Dividend | Converts into
Series C Preferred | Preferred | 1,250,000 | 10,000,000 | 1.0x, non-participating | 8% cumulative, cash | Common, 1:1
Series B Preferred | Preferred | 400,000 | 2,000,000 | 1.5x, capped | 6%, non-cumulative | Common, 1:1
Common | Common | 150,000 | 150,000 | - | none | -
Warrants | Warrant | 75,000 | 0 | | | Common at 8.00 until 31 Dec 2030
`;
  it('are each read for their own field', () => {
    const reading = read(LIST);
    expect(termsOf(reading)).toEqual([
      'Series C Preferred, securityType security_type.preferred, preferenceMultiple 1, participation participation.none, dividendRate 0.08, cumulative true, dividendForm dividend_form.cash, convertsInto Common, conversionRatio 1',
      'Series B Preferred, securityType security_type.preferred, preferenceMultiple 1.5, participation participation.capped, dividendRate 0.06, cumulative false, convertsInto Common, conversionRatio 1',
      'Common, securityType security_type.common',
      'Warrants, securityType security_type.warrant, convertsInto Common, exercisePrice 8, expiryDate 2030-12-31',
    ]);
    expect(asked(reading)).toEqual([]);
    expect(columnLines(sheetOf(reading)).slice(4)).toEqual([
      'E Liquidation preference: preferenceMultiple',
      'F Dividend: dividendRate',
      'G Converts into: convertsInto',
    ]);
    expect(saidLines(sheetOf(reading))).toContain(
      'note E3: Column E, "Liquidation preference", says more than one thing in a cell, and each part is read for its own field: "Liquidation preference" and "Participation".',
    );
  });

  it('ask what paid in kind means, and take the answer', () => {
    const lines = LIST.replace('cumulative, cash', 'cumulative, PIK');
    const reading = read(lines);
    expect(asked(reading)).toEqual([
      'dividend_form:pik: 1 row says "PIK" for the dividend form, and the list has no such value. Which is it: Paid in cash, Accrues to the preference, Paid in shares or Chosen at each payment? Say "none" to leave it empty.',
    ]);
    const told = read(lines, { fixed: { 'dividend_form:pik': 'Accrues to the preference' } });
    expect(termsOf(told)[0]).toContain('dividendForm dividend_form.pik_accrete');
    expect(asked(told)).toEqual([]);
  });

  it('say what is left out where another column has it', () => {
    const reading = read(`
Class | Shares held | Cost | Converts into | Strike
Preferred Warrants | 100,000 | 0 | Series A Preferred until 30 June 2029 | 2.50
Management options | 5,000 | 0 | Common at 1.25 |
`);
    expect(termsOf(reading)).toEqual([
      'Preferred Warrants, securityType security_type.warrant, convertsInto Series A Preferred, exercisePrice 2.5, expiryDate 2029-06-30',
      'Management options, securityType security_type.option, convertsInto Common',
    ]);
    expect(saidLines(sheetOf(reading))).toContain(
      'note D3: Column D, "Converts into", says more than one thing in a cell, and each part is read for its own field: "Converts into" and "Expiry". What it says for "Exercise price" is not: another column has that.',
    );
  });

  it('are left as they are where a part of a cell is no term, or a person chose the column', () => {
    const open = read(`
Class | Shares held | Cost | Converts into
Series A Preferred | 100,000 | 1,000,000 | Common, Class A
Series B Preferred | 200,000 | 4,000,000 | Common, 1:2
`);
    expect(open.rows.map(({ values }) => values.convertsInto)).toEqual([
      'Common, Class A',
      'Common, 1:2',
    ]);
    const plain = read(`
Class | Shares held | Cost | Liquidation preference | Participation | Preference on
Series A Preferred | 100,000 | 1,000,000 | 1.0x | Full | Issue price
Series B Preferred | 200,000 | 4,000,000 | 1.5x | None | Issue price and accrued dividends
`);
    expect(saidLines(sheetOf(plain)).join('\n')).not.toContain('says more than one thing');
    const chosen = read(LIST, { columns: { G: 'note' } });
    expect(chosen.rows[0]?.values).toMatchObject({ note: 'Common, 1:1' });
    expect(chosen.rows[0]?.values.convertsInto ?? null).toBeNull();
  });
});

describe('the type of a security', () => {
  const classes = (...names: readonly string[]): string =>
    `\nClass | Shares held | Cost\n${names.map((name) => `${name} | 100,000 | 1,000,000`).join('\n')}\n`;

  it('is taken from the name of each class where no column gives it', () => {
    const reading = read(
      classes('Series C Preferred', 'Class A Common', 'Penny warrants', 'Convertible notes'),
    );
    expect(termsOf(reading)).toEqual([
      'Series C Preferred, securityType security_type.preferred',
      'Class A Common, securityType security_type.common',
      'Penny warrants, securityType security_type.warrant',
      'Convertible notes, securityType security_type.convertible_note',
    ]);
    expect(asked(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading))).toContain(
      'note: No column gives the type, so it is taken from the name of each class: "Series C Preferred" as Preferred, "Class A Common" as Common, "Penny warrants" as Warrant and 1 more in the same way.',
    );
  });

  it('is asked for the classes whose names do not say it, and the answer is for those alone', () => {
    const lines = classes('Series A', 'Series B Preferred', 'Class A Common');
    const reading = read(lines);
    expect(asked(reading)).toEqual([
      'securityType: No column gives it, and the name of "Series A" does not say it. Give it here for that class; the others are read by their names.',
    ]);
    const told = read(lines, { fixed: { securityType: 'Preferred' } });
    expect(termsOf(told)).toEqual([
      'Series A, securityType security_type.preferred',
      'Series B Preferred, securityType security_type.preferred',
      'Class A Common, securityType security_type.common',
    ]);
    expect(asked(told)).toEqual([]);
  });

  it('is asked once where no name says it, as before', () => {
    expect(asked(read(classes('Series A', 'Series B')))).toEqual([
      'securityType: No column and no title gives the type.',
    ]);
  });

  it('is what its own column says, whatever the names are', () => {
    const reading = read(`
Class | Type | Shares held | Cost
Series A Preferred | Convertible note | 100,000 | 1,000,000
`);
    expect(termsOf(reading)).toEqual([
      'Series A Preferred, securityType security_type.convertible_note',
    ]);
  });
});
