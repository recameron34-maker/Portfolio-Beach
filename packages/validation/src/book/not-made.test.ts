import type { BookKind, BookSheetChoice } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';
import { isTakenBack, makingOf } from './not-made.js';
import type { BookFileReading } from './reading.js';

/*
 * Lists of what was never made (decision 0041, D51): approved and not funded, promised and not
 * signed, announced and not paid. The titles here are the words over them, and beside them those
 * that only sound like it. Every name and figure is invented.
 */

const said = (text: string): string =>
  (['cash_flow', 'commitment', 'client_commitment', 'holding'] as const)
    .map((kind) => makingOf(text, kind) ?? 'nothing')
    .join(', ');
const saidOf = (kind: BookKind, texts: readonly string[]): string[] =>
  texts.map((text) => `${text}: ${makingOf(text, kind) ?? 'nothing'}`);

describe('the words over a list', () => {
  it.each([
    ['Approved by the committee, not funded yet', 'not made, not made, not made, not made'],
    ['Approved but unfunded', 'not made, nothing, nothing, not made'],
    ['Not invested: what we passed on', 'nothing, meant, meant, not made'],
    ['VERBAL COMMITMENTS, NOT SIGNED', 'nothing, not made, not made, not made'],
    ['Commitments to be signed in January', 'nothing, not made, not made, nothing'],
    ['Approved, pending documentation', 'nothing, not made, not made, not made'],
    ['Subject to IC approval', 'not made, not made, not made, not made'],
    ['Soft circles for the final closing', 'nothing, meant, meant, meant'],
    ['Sample Beach Co-Invest IV: investor pipeline', 'meant, meant, meant, meant'],
    ['Investors in due diligence', 'nothing, nothing, meant, nothing'],
    ['Re-ups under review', 'nothing, meant, meant, meant'],
    ['Calls announced, not yet paid', 'not made, nothing, nothing, not made'],
    ['Payments to come, Q4 2026', 'meant, nothing, nothing, nothing'],
    ['Pending', 'meant, meant, meant, meant'],
    ['Outstanding capital calls', 'meant, nothing, nothing, nothing'],
  ])('say that its rows were not made: %s', (text, expected) => {
    expect(said(text)).toBe(expected);
  });

  it('say that they were made, and a signature is what makes a commitment', () => {
    expect(
      saidOf('commitment', ['Signed commitments', 'Signed, not closed', 'Closed after IC']),
    ).toEqual(['Signed commitments: made', 'Signed, not closed: made', 'Closed after IC: made']);
    expect(saidOf('holding', ['Funded deals', 'Closed after IC', 'Signed, not closed'])).toEqual([
      'Funded deals: made',
      'Closed after IC: made',
      'Signed, not closed: not made',
    ]);
    expect(saidOf('cash_flow', ['Distributions received, Q3 2026'])).toEqual([
      'Distributions received, Q3 2026: made',
    ]);
  });

  it('say that some were and some were not', () => {
    expect(
      saidOf('client_commitment', ['Signed and unsigned commitments', 'Signed and verbal']),
    ).toEqual(['Signed and unsigned commitments: both', 'Signed and verbal: both']);
    expect(saidOf('cash_flow', ['Paid and unpaid calls', 'Paid and announced'])).toEqual([
      'Paid and unpaid calls: both',
      'Paid and announced: both',
    ]);
    expect(makingOf('Closed deals and pipeline', 'holding')).toBe('both');
  });

  it.each([
    'Expected loss',
    'Investments not yet realized',
    'Unfunded',
    'Equity commitment letters outstanding',
    'Exit pipeline',
    'Exit candidates',
    'Audit pending',
    'Q4 values pending',
    'Next call: to be announced',
    'Next call to be announced in January',
    'Final closing to come',
    'Holdings at 30 September 2026 (under review)',
    'Trial Birch - lender proposals, $m',
    'Commitments are shown when signed, not when approved by the committee.',
    'Commitment plan, approved by the committee on 16 September 2026',
    'Deals approved by the committee in 2026',
    'Closed-end funds',
    'Sample Prospect Partners III',
    'Prospect Street Growth Fund II: commitments',
    'Estimates from manager calls, not notices',
    'Without soft circles',
    'No longer pending',
    'Commitments',
    'Holdings',
  ])('say nothing of it where they are of something else: %s', (text) => {
    expect(said(text)).toBe('nothing, nothing, nothing, nothing');
  });

  it('take a deed back, so that it names no figure', () => {
    expect(isTakenBack(['not', 'yet', 'funded'], 2)).toBe(true);
    expect(isTakenBack(['Approved', 'not', 'funded'], 2)).toBe(true);
    expect(isTakenBack(['to', 'be', 'called'], 2)).toBe(true);
    expect(isTakenBack(['approved', 'but', 'unfunded'], 2)).toBe(true);
    expect(isTakenBack(['invested', 'not', 'valued'], 0)).toBe(false);
    expect(isTakenBack(['unfunded', 'commitments'], 0)).toBe(false);
  });
});

/* ---- Whole sheets ---- */

const read = (
  title: string,
  lines: readonly string[],
  {
    name = 'List',
    file = 'Book.xlsx',
    ...choice
  }: Partial<BookSheetChoice & { name: string; file: string }> = {},
): BookFileReading =>
  readSheets(
    drawnSheet(name, `\n${[title, '', ...lines].join('\n')}\n`),
    Object.keys(choice).length === 0 ? [] : [{ sheet: name, use: true, ...choice }],
    file,
    '2026-12-23',
  );
const kindsOf = ({ rows }: BookFileReading): string[] => rows.map(({ kind }) => kind);
const amounts = ({ rows }: BookFileReading, field: string): string[] =>
  rows.map(({ values }) => String(values[field] ?? 'none'));
const warnings = (reading: BookFileReading): string[] =>
  saidLines(sheetOf(reading)).filter((line) => line.startsWith('warning'));

const DEALS = [
  'Company | Sponsor | Amount ($m)',
  'Trial Cedar Holdings | Example Northgate Partners | 17.5',
  'Trial Oak Holdings | Sample Ridge Partners | 8.0',
  'Trial Pine Holdings | Example Northgate Partners | 25.0',
  'Total | | 50.5',
];
const FUNDS = [
  'Fund | Manager | Commitment ($m) | Date',
  'Example Growth Partners IV | Example Growth Partners | 30.0 | 2026-11-18',
  'Example Buyout Fund V | Example Buyout Partners | 25.0 | 2026-11-18',
];
const CLIENTS = [
  'Sample Beach Co-Invest IV, L.P.',
  '',
  'Client | Commitment ($m) | Date',
  'Placeholder Teachers Pension | 25.0 | 2026-12-15',
  'Trial Family Office | 40.0 | 2026-12-15',
];
const CALLS = [
  'Sample Beach Fund of Funds I, USD',
  '',
  'Date | Fund | Type | Amount',
  '2026-12-15 | Example Growth Partners IV | Capital call | 2800000',
  '2026-12-18 | Example Buyout Fund V | Distribution | 1500000',
];
const HELD = [
  'Sample Beach Co-Invest III, 30 September 2026',
  '',
  'Company | Cost ($m) | Fair value ($m)',
  'Trial Cedar Holdings | 17.5 | 19.0',
  'Trial Oak Holdings | 8.0 | 8.0',
];

describe('deals the committee approved', () => {
  it.each([
    'Approved by the committee, not funded yet',
    'Approved, not funded',
    'Approved but unfunded',
    'To be funded in Q1 2027',
    'NOT YET FUNDED',
  ])('are paid in for nobody: %s', (title) => {
    const reading = read(title, ['Sample Beach Co-Invest III, 30 September 2026', '', ...DEALS]);
    expect(kindsOf(reading)).toEqual(['deal', 'deal', 'deal']);
    expect(amounts(reading, 'targetCommitment')).toEqual([
      '17500000.00',
      '8000000.00',
      '25000000.00',
    ]);
  });

  it('are committed to where the words say so, and not paid in', () => {
    const lines = ['Sample Beach Co-Invest III, 30 September 2026', '', ...DEALS];
    const committed = read('Committed, not yet drawn', lines);
    expect(kindsOf(committed)).toEqual(['holding', 'holding', 'holding']);
    expect(amounts(committed, 'committed')).toEqual(['17500000.00', '8000000.00', '25000000.00']);
    expect(amounts(committed, 'paidIn')).toEqual(['none', 'none', 'none']);
    const invested = read('Invested and not yet valued', lines);
    expect(amounts(invested, 'paidIn')).toEqual(['17500000.00', '8000000.00', '25000000.00']);
  });
});

describe('commitments that nobody signed', () => {
  it.each([
    'Approved by the committee, not yet signed',
    'Commitments not yet signed',
    'Candidates for 2027',
    'Proposals for the meeting of 16 December',
    'Re-ups under review',
  ])('are none, whatever else the rows could be: %s', (title) => {
    const reading = read(title, FUNDS);
    expect(reading.rows).toEqual([]);
    expect(warnings(reading)).toEqual([
      `warning A1: The title in A1 says "${title}". What is not signed yet is no commitment, so nothing on it is read. If these are signed, say what its rows are and they are read.`,
    ]);
  });

  it.each([
    'Verbal commitments, not signed',
    'Soft circles for the final closing',
    'Prospects',
    'Investors in due diligence',
  ])('are none of a client either: %s', (title) => {
    const reading = read(title, CLIENTS);
    expect(reading.rows).toEqual([]);
    expect(sheetOf(reading)).toMatchObject({ use: false, kind: 'client_commitment' });
  });

  it('are read once a person says that they are signed', () => {
    const reading = read('Soft circles', CLIENTS, { use: true, kind: 'client_commitment' });
    expect(amounts(reading, 'committed')).toEqual(['25000000.00', '40000000.00']);
  });

  it('are named by the tab, or by a file of one sheet', () => {
    const [first = '', ...more] = CLIENTS;
    expect(read(first, more.slice(1), { name: 'Prospects' }).rows).toEqual([]);
    const byFile = read(first, more.slice(1), { file: 'Soft circles SBCI IV.xlsx' });
    expect(byFile.rows).toEqual([]);
    expect(warnings(byFile)[0]).toContain('The file is called "Soft circles SBCI IV".');
  });

  it('are told from the signed ones by a column, and not by the title', () => {
    const reading = read('Signed and verbal commitments', [
      ...CLIENTS.slice(0, 2),
      'Client | Commitment ($m) | Date | Status',
      'Placeholder Teachers Pension | 25.0 | 2026-12-15 | Signed',
      'Trial Family Office | 40.0 | 2026-12-15 | Verbal',
    ]);
    expect(amounts(reading, 'committed')).toEqual(['25000000.00']);
  });

  it('are not told where nothing says which they are', () => {
    const reading = read('Signed and verbal commitments', CLIENTS);
    expect(reading.rows).toEqual([]);
    expect(warnings(reading)[0]).toBe(
      'warning A1: The title in A1 says "Signed and verbal commitments", and nothing on the sheet says which of its rows are signed, so none is read. If all of them are, say what its rows are and they are read.',
    );
  });
});

describe('payments that nobody made', () => {
  it.each(['Calls announced, not yet paid', 'Pending', 'Payments to come', 'Open', 'Outstanding'])(
    'are none, also of a day that has come: %s',
    (title) => {
      const reading = read(title, CALLS);
      expect(reading.rows).toEqual([]);
      expect(warnings(reading)[0]).toBe(
        `warning A1: The title in A1 says "${title}". What is not paid yet is no payment, so nothing on it is read. If these are paid, say what its rows are and they are read.`,
      );
    },
  );

  it('are none of an investment still open, whose payments go back years', () => {
    const [first = '', ...more] = CALLS;
    const reading = read(
      first,
      [...more.slice(1), '2023-03-15 | Example Growth Partners IV | Capital call | 4000000'],
      { name: 'Open' },
    );
    expect(reading.rows).toHaveLength(3);
  });
});

describe('what is held, whatever its title sounds like', () => {
  it.each([
    'Proposals',
    'Invested and not yet valued',
    'Closed after IC',
    'Expected loss',
    'Investments not yet realized',
    'Exit candidates',
    'Holdings under review',
    'Holdings against targets',
    'Company outlook, Q3 2026',
    'Placeholder Outlook Fund II: holdings',
  ])('%s', (title) => {
    const reading = read(title, HELD);
    expect(kindsOf(reading)).toEqual(['holding', 'holding']);
    expect(amounts(reading, 'value')).toEqual(['19000000.00', '8000000.00']);
    expect(warnings(reading)).toEqual([]);
  });

  it.each(['Commitments', 'Signed commitments', 'Signed, not closed', 'Closings 1 and 2'])(
    'and what is signed: %s',
    (title) => {
      expect(amounts(read(title, CLIENTS), 'committed')).toEqual(['25000000.00', '40000000.00']);
    },
  );
});

describe('figures of a case or a model', () => {
  const YEARS = [
    'Company | Dec-24 | Dec-25',
    'Trial Cedar Holdings | 21.0 | 24.0',
    'Trial Oak Holdings | 9.0 | 11.0',
  ];
  it.each([
    'EBITDA per IC model ($m)',
    'EBITDA, deal model ($m)',
    'LTM EBITDA, what we expect ($m)',
  ])('are expected, and none is read: %s', (title) => {
    const reading = read(title, YEARS);
    expect(reading.rows).toEqual([]);
    expect(warnings(reading)[0]).toContain('What is planned or expected is not on record');
  });

  it.each(['EBITDA in the IC case by year end ($m)', 'EBITDA in the investment case ($m)'])(
    'are read as the base case where that is what they are: %s',
    (title) => {
      const reading = read(title, YEARS);
      expect(kindsOf(reading)).toEqual(Array(4).fill('base_case_year'));
      expect(sheetOf(reading).needs.map(({ field }) => field)).toContain('caseDate');
    },
  );

  it.each(['LTM EBITDA by year end ($m)', 'LTM EBITDA of the companies we hold ($m)'])(
    'and those that came true are: %s',
    (title) => {
      expect(kindsOf(read(title, YEARS))).toEqual(['quarter', 'quarter', 'quarter', 'quarter']);
    },
  );
});
