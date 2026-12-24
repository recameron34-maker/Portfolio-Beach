import { describe, expect, it } from 'vitest';
import { codesOf, gridOf, readSheets, saidLines, sheetOf } from './fixtures.js';
import type { BookFileReading } from './reading.js';
import { askedOfList, listQuestion } from './terms.js';

/*
 * What a file writes for a value of a list, and the list does not have (decision 0041, D7): it is
 * asked once for the whole file, and the answer holds wherever the file writes it. Every name is
 * invented.
 */

const SECTORS =
  'Software, Healthcare, Industrials, Consumer, Business services, Financial services or Energy transition';

const holdings = gridOf('Holdings', [
  ['Company', 'Vehicle', 'Sector', 'As of', 'Value'],
  ['Trial Cedar', 'Sample Beach Co-Invest I', 'Materials', '2026-09-30', '4700000'],
  ['Trial Oak', 'Sample Beach Co-Invest I', 'Software', '2026-09-30', '2100000'],
  ['Trial Birch', 'Sample Beach Co-Invest I', 'materials', '2026-09-30', '900000'],
]);
const companies = gridOf('Companies', [
  ['Company', 'Sector', 'Geography'],
  ['Trial Maple', 'Real Estate', 'Europe'],
  ['Trial Aspen', 'Materials', 'Global'],
]);
const sectorsOf = ({ rows }: BookFileReading): (string | null | undefined)[] =>
  rows.map(({ values }) => values.sector);

describe('a value that is not on its list', () => {
  it('is asked once for the file, with how many rows have it, and never guessed', () => {
    const reading = readSheets([holdings, companies]);
    expect(sheetOf(reading, 'Holdings').needs).toEqual([
      {
        field: 'sector:materials',
        label: 'Sector "Materials"',
        reason: `3 rows say "Materials" for the sector, and the list has no such value. Which is it: ${SECTORS}? Say "none" to leave it empty.`,
      },
    ]);
    expect(sheetOf(reading, 'Companies').needs).toEqual([
      {
        field: 'sector:real estate',
        label: 'Sector "Real Estate"',
        reason: `1 row says "Real Estate" for the sector, and the list has no such value. Which is it: ${SECTORS}? Say "none" to leave it empty.`,
      },
      {
        field: 'geography:global',
        label: 'Geography "Global"',
        reason:
          '1 row says "Global" for the geography, and the list has no such value. Which is it: North America, Europe, Asia Pacific or Other? Say "none" to leave it empty.',
      },
    ]);
    // Until then the field is a gap with a word about it, and the row can be taken in without it.
    expect(sectorsOf(reading)).toEqual([null, 'sector.software', null, null, null]);
    expect(reading.rows.map(({ findings }) => findings.map(({ severity }) => severity))).toEqual([
      ['warning'],
      [],
      ['warning'],
      ['warning'],
      ['warning', 'warning'],
    ]);
  });

  it('takes the answer for the whole file, whichever sheet it was given under', () => {
    const reading = readSheets(
      [holdings, companies],
      [
        {
          sheet: 'Holdings',
          use: true,
          fixed: { 'sector:materials': 'Industrials', 'geography:global': 'geography.other' },
        },
        { sheet: 'Companies', use: true, fixed: { 'sector:real estate': 'None' } },
      ],
    );
    expect(reading.sheets.map(({ needs }) => needs)).toEqual([[], []]);
    expect(sectorsOf(reading)).toEqual([
      'sector.industrials',
      'sector.software',
      'sector.industrials',
      null,
      'sector.industrials',
    ]);
    expect(reading.rows.at(-1)?.values.geography).toBe('geography.other');
    expect(reading.rows.flatMap(({ findings }) => findings)).toEqual([]);
    expect(saidLines(sheetOf(reading, 'Holdings'))).toContain(
      'note: Column C: "Materials" is read as Industrials, as you said.',
    );
    expect(saidLines(sheetOf(reading, 'Companies'))).toEqual([
      'note: Column B: "Real Estate" is left empty, as you said.',
      'note: Column B: "Materials" is read as Industrials, as you said.',
      'note: Column C: "Global" is read as Other, as you said.',
    ]);
  });

  it('asks again when the answer is on no list either', () => {
    const { needs } = sheetOf(
      readSheets(holdings, [
        { sheet: 'Holdings', use: true, fixed: { 'sector:materials': 'Basic stuff' } },
      ]),
    );
    expect(needs.map(({ reason }) => reason)).toEqual([
      `Your answer "Basic stuff" is not on the list. 2 rows say "Materials" for the sector. Which is it: ${SECTORS}? Say "none" to leave it empty.`,
    ]);
  });

  it('settles the type of cash flows, which their rows cannot do without', () => {
    const ledger = gridOf('Cash flows', [
      ['Date', 'Company', 'Vehicle', 'Type', 'Amount'],
      ['2021-01-15', 'Trial Cedar', 'Sample Beach Co-Invest I', 'Equalisation', '500000'],
      ['2022-01-15', 'Trial Cedar', 'Sample Beach Co-Invest I', 'Equalisation', '250000'],
      ['2025-03-31', 'Trial Cedar', 'Sample Beach Co-Invest I', 'Distribution', '900000'],
    ]);
    const asked = readSheets(ledger);
    expect(sheetOf(asked).needs).toEqual([
      {
        field: 'flow_type:equalisation',
        label: 'Type "Equalisation"',
        reason:
          '2 rows say "Equalisation" for the type, and the list has no such value. It is a contribution where you paid it, and a distribution where you received it. Which is it: Contribution, Distribution, Fee, Expense, Interest, Principal or Recallable distribution?',
      },
    ]);
    expect(codesOf(asked).filter((code) => code.endsWith('unknown_term'))).toEqual([
      '2 unknown_term',
      '3 unknown_term',
    ]);
    const answer = (text: string): BookFileReading =>
      readSheets(ledger, [
        { sheet: 'Cash flows', use: true, fixed: { 'flow_type:equalisation': text } },
      ]);
    const settled = answer('contribution');
    expect(sheetOf(settled).needs).toEqual([]);
    expect(settled.rows.map(({ values, findings }) => [values.flowType, findings])).toEqual([
      ['flow_type.contribution', []],
      ['flow_type.contribution', []],
      ['flow_type.distribution', []],
    ]);
    // Money without a direction is of no use, so "none" does not settle it.
    expect(sheetOf(answer('none')).needs).toHaveLength(1);
  });

  it('asks the most frequent ones by name and the others together', () => {
    const words = 'Alder Birch Cedar Dogwood Elm Fir Ginkgo Hazel Ironwood Juniper Kapok Larch';
    const rows = words
      .split(' ')
      .flatMap((word, i) =>
        Array.from({ length: i < 2 ? 1 : 2 }, (_, n) => [
          `Trial ${word} ${n + 1}`,
          `${word} trade`,
        ]),
      );
    const grid = gridOf('Companies', [['Company', 'Sector'], ...rows]);
    const { needs } = sheetOf(readSheets(grid));
    expect(needs.map(({ field }) => field)).toEqual([
      'sector:cedar trade',
      'sector:dogwood trade',
      'sector:elm trade',
      'sector:fir trade',
      'sector:ginkgo trade',
      'sector:hazel trade',
      'sector:ironwood trade',
      'sector:juniper trade',
      'sector:kapok trade',
      'sector:larch trade',
      'sector:*',
    ]);
    expect(needs.at(-1)).toEqual({
      field: 'sector:*',
      label: 'Sector of the others',
      reason: `2 more values are not on the list, in 2 rows: "Alder trade" and "Birch trade". Which are they: ${SECTORS}? Say "none" to leave them empty.`,
    });
    const answered = readSheets(grid, [
      {
        sheet: 'Companies',
        use: true,
        fixed: { 'sector:cedar trade': 'Consumer', 'sector:*': 'none' },
      },
    ]);
    expect(sheetOf(answered).needs).toEqual([]);
    expect(answered.rows.filter(({ values }) => values.sector !== null)).toHaveLength(2);
    expect(saidLines(sheetOf(answered))).toEqual([
      'note: Column B: What is not on the list is left empty, as you said. 19 more cells are like it.',
      'note: Column B: "Cedar trade" is read as Consumer, as you said. 1 more cell is like it.',
    ]);
  });

  it('is not asked where the words are a sentence, and is said on the row', () => {
    const long = 'Maker of coatings and adhesives for boats and small harbours';
    const reading = readSheets(
      gridOf('Companies', [
        ['Company', 'Sector'],
        ['Trial Maple', long],
      ]),
    );
    expect(sheetOf(reading).needs).toEqual([]);
    expect(reading.rows[0]?.findings.map(({ code, severity }) => [code, severity])).toEqual([
      ['unknown_term', 'warning'],
    ]);
  });

  it('is asked where a sheet only says more of the investments, and where a heading names it', () => {
    const schedule = gridOf('Schedule', [
      ['Investment ID', 'Company', 'Vehicle', 'As of', 'Cost', 'Fair value'],
      ['T1', 'Trial Cedar', 'Sample Beach Co-Invest I', '2026-09-30', '4000000', '4700000'],
    ]);
    const more = gridOf('Deal details', [
      ['Investment ID', 'Company', 'Sector', 'Geography', 'Deal type'],
      ['T1', 'Trial Cedar', 'Materials', 'Europe', 'Co-Invest'],
    ]);
    const details = readSheets([schedule, more]);
    expect(sheetOf(details, 'Deal details').needs.map(({ field }) => field)).toEqual([
      'sector:materials',
    ]);
    const settled = readSheets(
      [schedule, more],
      [{ sheet: 'Deal details', use: true, fixed: { 'sector:materials': 'Industrials' } }],
    );
    expect(settled.rows[0]?.values).toMatchObject({
      sector: 'sector.industrials',
      geography: 'geography.europe',
    });

    const grouped = gridOf('Holdings', [
      ['Company', 'Vehicle', 'As of', 'Value'],
      ['Materials'],
      ['Trial Cedar', 'Sample Beach Co-Invest I', '2026-09-30', '4700000'],
      ['Software'],
      ['Trial Oak', 'Sample Beach Co-Invest I', '2026-09-30', '2100000'],
    ]);
    const inGroups = readSheets(grouped, [
      { sheet: 'Holdings', use: true, fixed: { sections: 'sector' } },
    ]);
    expect(sheetOf(inGroups).needs.map(({ field }) => field)).toEqual(['sector:materials']);
    expect(inGroups.rows[0]?.findings.map(({ code, cell }) => [code, cell])).toEqual([
      ['unknown_term', 'A2'],
    ]);
  });
});

describe('the key of such a question', () => {
  it('tells the page which list its answer is from', () => {
    expect(listQuestion('sector', ' Real  Estate & Land')).toBe('sector:real estate and land');
    expect(askedOfList('sector:real estate and land')).toEqual({
      domain: 'sector',
      written: 'real estate and land',
    });
    expect(askedOfList('sector:*')).toEqual({ domain: 'sector', written: null });
    for (const other of ['scale', 'company', 'dateOrder']) expect(askedOfList(other)).toBeNull();
    // The answers go back under keys of sixty characters at most.
    expect(listQuestion('valuation_method', 'x'.repeat(43))).toHaveLength(60);
    expect(listQuestion('valuation_method', 'x'.repeat(44))).toBeNull();
  });
});
