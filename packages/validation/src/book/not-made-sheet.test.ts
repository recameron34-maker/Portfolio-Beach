import type { BookSheetChoice } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';
import { isOnlyApproved } from './not-made.js';
import type { BookFileReading } from './reading.js';
import { isListAhead } from './still-to-come.js';

/*
 * A list is one of what is only meant where its title says that it was approved and no more, that it
 * is pro forma, or that it is of a time that has not begun (decision 0041, D51). Today is December
 * 23, 2026 here. Every name and figure is invented.
 */

const TODAY = '2026-12-23';
const read = (
  name: string,
  lines: readonly string[],
  choice?: Omit<BookSheetChoice, 'sheet'>,
): BookFileReading =>
  readSheets(
    drawnSheet(name, `\n${lines.join('\n')}\n`),
    choice === undefined ? [] : [{ sheet: name, ...choice }],
    'Book.xlsx',
    TODAY,
  );

const COMMITMENTS = [
  'Fund | Vehicle | Commitment',
  'Example Growth Partners V | Sample Beach Fund of Funds I | 20000000',
  'Trial Buyout Fund VI | Sample Beach Fund of Funds I | 15000000',
];
const SIGNED = [
  'Fund | Vehicle | Commitment | Signed on',
  'Example Growth Partners V | Sample Beach Fund of Funds I | 20000000 | 2026-11-20',
  'Trial Buyout Fund VI | Sample Beach Fund of Funds I | 15000000 | 2026-12-01',
];
const HOLDINGS = [
  'Company | Vehicle | Cost',
  'Trial Cedar Holdings | Sample Beach Co-Invest I | 20000000',
  'Demo Quartz Coatings | Sample Beach Co-Invest I | 12000000',
];
const VALUES = [
  'Company | Vehicle | Cost | Value',
  'Trial Cedar Holdings | Sample Beach Co-Invest I | 20000000 | 21000000',
  'Demo Quartz Coatings | Sample Beach Co-Invest I | 12000000 | 14000000',
];
const CLIENTS = [
  'Client | Vehicle | Commitment',
  'Placeholder Teachers Pension | Sample Beach Co-Invest II | 25000000',
  'Trial Family Office | Sample Beach Co-Invest II | 25000000',
];

describe('a list of what is only meant', () => {
  it.each([
    ['Approved at IC on 15 December 2026', COMMITMENTS, 'Approved is not yet signed'],
    ['Approved commitments', COMMITMENTS, 'Approved is not yet signed'],
    ['IC approvals', HOLDINGS, 'Approved is not yet invested'],
    ['Commitments 2027', COMMITMENTS, 'That time has not come yet'],
    ['Investments, Q1 2027', HOLDINGS, 'That time has not come yet'],
    ['Closing January 2027', CLIENTS, 'That time has not come yet'],
    [
      'Pro forma commitments',
      COMMITMENTS,
      'Pro forma is how it would stand once something else is done',
    ],
    [
      'Pro forma portfolio after Project Cedar',
      VALUES,
      'Pro forma is how it would stand once something else is done',
    ],
    [
      'Holdings at 30 September 2026, pro forma for the sale of Demo Quartz',
      VALUES,
      'Pro forma is how it would stand once something else is done',
    ],
    ['Proposed allocation of Project Cedar', CLIENTS, 'What is not signed yet is no commitment'],
    ['Draft allocation', CLIENTS, 'What is not signed yet is no commitment'],
    ['Target allocation', COMMITMENTS, 'What is not signed yet is no commitment'],
    [
      'Investors we are talking to for Sample Beach Co-Invest III',
      CLIENTS,
      'What is not signed yet is no commitment',
    ],
  ])('is left out with what it says: %s', (title, lines, why) => {
    const reading = read('List', [title, ...lines]);
    expect(reading.rows).toEqual([]);
    const made = lines === HOLDINGS || lines === VALUES ? 'invested' : 'signed';
    expect(saidLines(sheetOf(reading))).toEqual([
      `warning A1: The title in A1 says "${title}". ${why}, so nothing on it is read. If these are ${made}, say what its rows are and they are read.`,
    ]);
  });

  it('is known by its tab as well', () => {
    const reading = readSheets(
      [
        drawnSheet('2026', `\n${COMMITMENTS.join('\n')}\n`),
        drawnSheet('2027', `\n${COMMITMENTS.join('\n')}\n`),
      ],
      [],
      'Commitments.xlsx',
      TODAY,
    );
    expect(sheetOf(reading, '2026').rowCount).toBe(2);
    expect(saidLines(sheetOf(reading, '2027'))).toEqual([
      'warning: Its name is "2027". That time has not come yet, so nothing on it is read. If these are signed, say what its rows are and they are read.',
    ]);
  });

  it.each([
    ['Fund | Vehicle | Approved commitment', COMMITMENTS, 'Approved is not yet signed', 'signed'],
    ['Client | Vehicle | Approved amount', CLIENTS, 'Approved is not yet signed', 'signed'],
    ['Fund | Vehicle | Commitment 2027 ($m)', COMMITMENTS, 'That time has not come yet', 'signed'],
    ['Company | Vehicle | Investment 2027', HOLDINGS, 'That time has not come yet', 'invested'],
    ['Company | Vehicle | Value 2027', HOLDINGS, 'That time has not come yet', 'invested'],
  ])('is known by what stands over its only amounts: %s', (headings, [, ...rows], why, made) => {
    const reading = read('List', [headings, ...rows]);
    expect(reading.rows).toEqual([]);
    const [, , heading = ''] = headings.split(' | ');
    expect(saidLines(sheetOf(reading))).toEqual([
      `warning C1: Column C is called "${heading}". ${why}, so nothing on it is read. If these are ${made}, say what its rows are and they are read.`,
    ]);
  });

  it('is read once a person says what its rows are', () => {
    const choice = { use: true, kind: 'commitment' } as const;
    expect(read('List', ['Approved commitments', ...COMMITMENTS], choice).rows).toHaveLength(2);
    expect(read('List', ['Commitments 2027', ...COMMITMENTS], choice).rows).toHaveLength(2);
  });
});

describe('a list that only sounds like it', () => {
  it.each([
    ['Commitments approved in 2026', SIGNED],
    ['Commitment schedule at 30 September 2026 (approved)', COMMITMENTS],
    ['Commitments signed, all approved by the committee', COMMITMENTS],
    ['Holdings at 30 September 2026, values approved by the committee', VALUES],
    ['Holdings at 30 September 2026, excluding pro forma adjustments', VALUES],
    ['Exits approved at IC in December', HOLDINGS],
    ['Exits 2027', HOLDINGS],
    ['EBITDA pro forma for acquisitions', VALUES],
    ['Commitments 2027', SIGNED],
    ['Commitments through 2027', COMMITMENTS],
    ['Program 2026-2027', COMMITMENTS],
    ['Commitments December 2026', COMMITMENTS],
    ['FY27 commitments', COMMITMENTS],
    ['Vintage 2027', COMMITMENTS],
    ['Final allocation of Project Cedar', CLIENTS],
    ['Target funds', COMMITMENTS],
    ['Commitments by 31 December 2026', COMMITMENTS],
  ])('is read as before: %s', (title, lines) => {
    expect(read('List', [title, ...lines]).rows).toHaveLength(2);
  });

  it.each([
    ['Fund | Vehicle | Commitment 2026 ($m)', COMMITMENTS],
    ['Fund | Vehicle | Approved commitment | Commitment date', SIGNED],
    ['Company | Vehicle | Approved amount | Cost', VALUES],
  ])('is read under %s', (headings, [, ...rows]) => {
    expect(read('List', [headings, ...rows]).rows).toHaveLength(2);
  });

  it('is read where a vehicle has the year in its name', () => {
    const lines = COMMITMENTS.map((line) => line.replace('Fund of Funds I', '2027'));
    expect(read('Sample Beach 2027', lines).rows).toHaveLength(2);
  });

  it('is asked for its day where that is the end of this year', () => {
    const sheet = sheetOf(read('31 December 2026', HOLDINGS));
    expect(sheet.rowCount).toBe(2);
    expect(sheet.needs.map(({ field }) => field)).toContain('asOf');
  });
});

describe('the words', () => {
  it.each([
    ['Approved', false],
    ['Approved by the investment committee', true],
    ['Agreed at IC', true],
    ['Approvals', true],
    ['Approved commitments, not signed', false],
    ['Signed commitments approved at IC', false],
    ['Not approved', false],
  ])('say that the rows were approved and no more: %s', (text, is) => {
    expect(isOnlyApproved(text, 'commitment')).toBe(is);
    expect(isOnlyApproved(text, 'cash_flow')).toBe(false);
  });

  it.each([
    ['2027', true],
    ['Q1 2027', true],
    ['H1 2027 commitments', true],
    ['January 2027', true],
    ['2026', false],
    ['Q4 2026', false],
    ['31 December 2026', false],
    ['2027-01-15', false],
    ['FY27', false],
    ['Example Growth Partners 2027', false],
    ['Commitments', false],
  ])('give a time that has not begun: %s', (text, is) => {
    expect(isListAhead(text, TODAY)).toBe(is);
    expect(isListAhead(text, undefined)).toBe(false);
  });
});
