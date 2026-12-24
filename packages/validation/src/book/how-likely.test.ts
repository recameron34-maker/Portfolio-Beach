import type { BookSheetChoice } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf, skippedLines } from './fixtures.js';
import { readHeading } from './headings.js';
import { isShortOfCertain, saysHowLikely, saysWhenItCloses } from './how-likely.js';
import type { BookFileReading } from './reading.js';

/*
 * A list of commitments with a probability or an expected closing beside each is one of what may
 * be, and not of what was signed (decision 0041, D51). Today is December 23, 2026 here. Every name
 * and figure is invented.
 */

const read = (
  name: string,
  lines: readonly string[],
  {
    today = '2026-12-23',
    choice,
  }: { today?: string; choice?: Omit<BookSheetChoice, 'sheet'> } = {},
): BookFileReading =>
  readSheets(
    drawnSheet(name, `\n${lines.join('\n')}\n`),
    choice === undefined ? [] : [{ sheet: name, ...choice }],
    'Book.xlsx',
    today,
  );
const values = ({ rows }: BookFileReading, field: string): string[] =>
  rows.map((row) => row.values[field] ?? 'none');

const commitments = (heading: string, one: string, two: string, three = ''): string[] => [
  `Fund | Vehicle | Commitment | ${heading}`,
  `Example Growth Partners V | Sample Beach Fund of Funds I | 20000000 | ${one}`,
  `Example Buyout Fund VI | Sample Beach Fund of Funds I | 15000000 | ${two}`,
  `Trial Secondaries III | Sample Beach Fund of Funds I | 10000000 | ${three}`,
];

describe('how likely each row is', () => {
  it('leaves out what is short of certain, with what it says', () => {
    const reading = read('Commitments', commitments('Probability', '75%', '50%', '100%'));
    expect(values(reading, 'fund')).toEqual(['Trial Secondaries III']);
    expect(skippedLines(sheetOf(reading))).toEqual([
      '2: Its probability is "75%".',
      '3: Its probability is "50%".',
    ]);
    expect(saidLines(sheetOf(reading)).join('\n')).toContain(
      'Column D, "Probability", is not read: it says how far each row is, and what is not signed yet is left out.',
    );
  });

  it.each([
    [
      'Client | Vehicle | Commitment | Likelihood',
      'Trial Family Office | Sample Beach Co-Invest II | 10,000,000 | Low',
    ],
    [
      'Company | Vehicle | Cost | Probability of closing',
      'Demo Quartz Coatings | Sample Beach Co-Invest I | 12000000 | 40%',
    ],
    ['Investor | Indicated | Probability', 'Trial Family Office | 10,000,000 | 40%'],
  ])('does so on a list of %s', (headings, line) => {
    const reading = read('List', [headings, line]);
    expect(reading.rows).toEqual([]);
    expect(skippedLines(sheetOf(reading))).toHaveLength(1);
  });

  it.each([
    [
      'what a loan may lose',
      [
        'Company | Vehicle | Cost | Fair value | Probability of default',
        'Trial Cedar Holdings | Sample Beach Co-Invest I | 20000000 | 21000000 | 2%',
      ],
    ],
    [
      'an investment with a value',
      [
        'Company | Vehicle | Cost | Fair value | Probability',
        'Trial Cedar Holdings | Sample Beach Co-Invest I | 20000000 | 21000000 | 60%',
      ],
    ],
    [
      'the likelihood of an exit',
      [
        'Company | Vehicle | Cost | Exit likelihood',
        'Trial Cedar Holdings | Sample Beach Co-Invest I | 20000000 | High',
      ],
    ],
    [
      'a deal',
      [
        'Deal | Company | Sponsor | Stage | Probability',
        'Project Cedar | Trial Cedar Holdings | Example Capital | Diligence | 60%',
      ],
    ],
  ])('says nothing against %s', (_, lines) => {
    expect(read('List', lines).rows).toHaveLength(1);
  });
});

describe('when each row should be closed', () => {
  it.each(['Expected closing', 'Target close', 'Expected signing date', 'Closing (expected)'])(
    'leaves out what is still to close: %s',
    (heading) => {
      const reading = read('Commitments', commitments(heading, '2026-06-30', '2027-02-26'));
      expect(values(reading, 'fund')).toEqual([
        'Example Growth Partners V',
        'Trial Secondaries III',
      ]);
      expect(skippedLines(sheetOf(reading))).toEqual([
        `3: Its ${heading.charAt(0).toLowerCase()}${heading.slice(1)} is Feb 26, 2027, which has not come yet, so nothing is committed.`,
      ]);
    },
  );

  it('reads a quarter that has not begun the same way', () => {
    const reading = read('Investments', [
      'Company | Vehicle | Cost | Expected closing',
      'Trial Cedar Holdings | Sample Beach Co-Invest I | 20000000 | Q4 2026',
      'Demo Quartz Coatings | Sample Beach Co-Invest I | 12000000 | Q1 2027',
    ]);
    expect(values(reading, 'company')).toEqual(['Trial Cedar Holdings']);
    expect(skippedLines(sheetOf(reading))).toEqual([
      '3: Its expected closing is "Q1 2027", which has not come yet, so it is not held.',
    ]);
  });

  it('leaves the sheet out when every row is so', () => {
    const lines = commitments('Expected closing', '2027-01-29', '2027-02-26', '2027-02-26');
    const reading = read('Commitments', lines);
    expect(reading.rows).toEqual([]);
    expect(saidLines(sheetOf(reading)).join('\n')).toContain(
      'By its "Expected closing", every row on it is still to close, the first on Jan 29, 2027, so nothing is read. If one has closed already, write that day in the file and add the file again.',
    );
  });

  it.each([
    [
      'one that was signed before',
      [
        'Fund | Vehicle | Commitment | Commitment date | Expected closing',
        'Example Growth Partners V | Sample Beach Fund of Funds I | 20000000 | 2026-06-30 | 2027-02-26',
      ],
    ],
    [
      'one with money in it',
      [
        'Fund | Vehicle | Commitment | Called | Expected closing',
        'Example Growth Partners V | Sample Beach Fund of Funds I | 20000000 | 5000000 | 2027-02-26',
      ],
    ],
    [
      'the final close of the fund',
      [
        'Fund | Vehicle | Commitment | Expected final close',
        'Example Growth Partners V | Sample Beach Fund of Funds I | 20000000 | 2027-02-26',
      ],
    ],
    [
      'an expected exit',
      [
        'Company | Vehicle | Cost | Expected exit',
        'Trial Cedar Holdings | Sample Beach Co-Invest I | 20000000 | 2027-02-26',
      ],
    ],
    [
      'a deal',
      [
        'Deal | Company | Sponsor | Stage | Expected close',
        'Project Cedar | Trial Cedar Holdings | Example Capital | Diligence | 2027-02-26',
      ],
    ],
  ])('says nothing against %s', (_, lines) => {
    expect(read('List', lines).rows).toHaveLength(1);
  });
});

describe('a list of what is being sold', () => {
  const sold = (heading: string, value: string): string[] => [
    `Company | Vehicle | Cost | ${heading}`,
    `Trial Cedar Holdings | Sample Beach Co-Invest I | 20000000 | ${value}`,
    `Demo Quartz Coatings | Sample Beach Co-Invest I | 12000000 | ${value}`,
  ];
  it.each([
    ['Exits in progress', sold('Expected closing', '2027-02-26')],
    ['Exits 2027', sold('Probability', '60%')],
    ['Sale process', sold('Likelihood of closing', 'High')],
    ['List', sold('Buyer | Expected closing', 'Example Strategic Inc | 2027-02-26')],
    ['List', sold('Exit year | Probability', '2028 | 60%')],
  ])('says it of the sale: %s', (name, lines) => {
    expect(read(name, lines).rows).toHaveLength(2);
  });

  it('is none where the closing is of the purchase, whatever is planned for its exit', () => {
    const reading = read('List', sold('Exit year | Probability of closing', '2031 | 60%'));
    expect(reading.rows).toEqual([]);
  });
});

describe('the words', () => {
  it.each([
    'Probability',
    'Probability (%)',
    'Prob.',
    'Likelihood',
    'Likelihood of closing',
    'Probability of success',
    'Closing probability',
    'Estimated likelihood %',
  ])('are of what may be: %s', (heading) => {
    expect(saysHowLikely(readHeading(heading))).toBe(true);
  });
  it.each([
    'Probability of default',
    'Probability of loss',
    'Exit probability',
    'Probability weighted value',
    'Likelihood of extension',
    'Re-up likelihood',
    'Status',
  ])('are of something else: %s', (heading) => {
    expect(saysHowLikely(readHeading(heading))).toBe(false);
  });

  it.each(['75%', '0.75', '75', '0%', '99.5%', '50-75%', '50/50', 'High', 'very likely', 'Low'])(
    'are short of certain: %s',
    (text) => {
      expect(isShortOfCertain(text)).toBe(true);
    },
  );
  it.each(['100%', '1', '100', 'Closed', 'Signed', 'n/a', '', '2026-06-30'])(
    'are certain, or say nothing: %s',
    (text) => {
      expect(isShortOfCertain(text)).toBe(false);
    },
  );

  it.each([
    ['Expected closing', true],
    ['Est. close date', true],
    ['Closing, expected', false],
    ['Expected final close', false],
    ['Expected exit', false],
    ['Expected return', false],
    ['Closing date', false],
    ['Closing', false],
  ])('give the day it should be closed: %s', (heading, is) => {
    expect(saysWhenItCloses(readHeading(heading), 'commitment')).toBe(is);
    expect(saysWhenItCloses(readHeading(heading), 'deal')).toBe(false);
  });

  it('give way to the person who gives the day', () => {
    const lines = commitments('Expected closing', '2027-01-29', '2027-02-26', '2027-02-26');
    const choice = { use: true, fixed: { commitmentDate: '2026-12-01' } };
    expect(read('Commitments', lines, { choice }).rows).toHaveLength(3);
  });
});
