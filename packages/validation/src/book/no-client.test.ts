import type { BookSheetChoice } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf, skippedLines } from './fixtures.js';
import { readHeading } from './headings.js';
import { makingOfClients, noClientBy } from './no-client.js';
import type { BookFileReading } from './reading.js';

/*
 * Who is no client yet (decision 0041, D51): an investor expected at the next closing, a prospect
 * among the clients. Every name is invented.
 */

const read = (
  name: string,
  lines: readonly string[],
  { file = 'Book.xlsx', choice }: { file?: string; choice?: Omit<BookSheetChoice, 'sheet'> } = {},
): BookFileReading =>
  readSheets(
    drawnSheet(name, `\n${lines.join('\n')}\n`),
    choice === undefined ? [] : [{ sheet: name, ...choice }],
    file,
    '2026-12-23',
  );
const clients = ({ rows }: BookFileReading): string[] =>
  rows.map(({ kind, values }) => `${kind}: ${String(values.client)}`);

const TWO = [
  'Investor | Type | Country',
  'Placeholder Teachers Pension | Pension | US',
  'Trial Family Office | Family office | US',
];
const BOTH = ['client: Placeholder Teachers Pension', 'client: Trial Family Office'];

describe('a title over a list of clients', () => {
  it.each([
    'Expected for the final closing, December 2026',
    'Prospective investors',
    'Potential clients',
    'Target investors',
    'Investors expected',
    'Prospects',
    'Fundraising pipeline',
    'Investor pipeline',
    'Likely investors for the next closing',
    'Soft circles',
    'Teaser sent to',
    'LP outreach, autumn 2026',
    'Fundraising tracker',
    'Investors approached',
    'Investors in the data room',
  ])('leaves out who has not signed yet: %s', (title) => {
    const reading = read('Sheet1', [title, '', ...TWO]);
    expect(reading.rows).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([
      `warning A1: The title in A1 says "${title}". Who has not signed yet is no client, so nothing on it is read. If these are clients, say what its rows are and they are read.`,
    ]);
  });

  it.each([
    'Clients',
    'Our investors',
    'Investor list, December 2026',
    'New clients',
    'Investors at the first closing',
    'Investors admitted at the final closing',
    'LPs in Sample Beach Co-Invest II',
    'Clients and their expected commitments',
    'Clients with expected re-ups',
    'Re-ups expected in 2027',
    'Clients likely to re-up',
    'Final closing planned for March 2027: clients who have signed',
    'Client list, with upcoming meetings',
    'Client outreach 2026',
    'Quarterly report sent to',
    'Annual meeting, invitation list',
    'Investors by country',
  ])('is of clients all the same: %s', (title) => {
    expect(clients(read('Sheet1', [title, '', ...TWO]))).toEqual(BOTH);
  });

  it('is of both, and nothing says which', () => {
    const reading = read('Clients and prospects', TWO);
    expect(reading.rows).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([
      'warning: Its name is "Clients and prospects", and nothing on the sheet says which of its rows are clients, so none is read. If all of them are, say what its rows are and they are read.',
    ]);
  });

  it('can be the name of the file', () => {
    const reading = read('Sheet1', TWO, { file: 'Fundraising pipeline.xlsx' });
    expect(reading.rows).toEqual([]);
    expect(saidLines(sheetOf(reading)).join('\n')).toContain(
      'The file is called "Fundraising pipeline". Who has not signed yet is no client',
    );
  });

  it('gives way to the person who says that they are clients', () => {
    const choice = { use: true, kind: 'client' } as const;
    expect(clients(read('Prospects', TWO, { choice }))).toEqual(BOTH);
  });
});

describe('a column that tells the prospects from the clients', () => {
  it.each(['Status', 'Type', 'Relationship', 'Stage'])('is read under "%s"', (heading) => {
    const reading = read('Clients and prospects', [
      `Investor | ${heading} | Country`,
      'Placeholder Teachers Pension | Client | US',
      'Trial Family Office | Prospect | US',
      'Sample Foundation | Client | US',
    ]);
    expect(clients(reading)).toEqual([
      'client: Placeholder Teachers Pension',
      'client: Sample Foundation',
    ]);
    expect(skippedLines(sheetOf(reading))).toEqual([
      `3: Its ${heading.toLowerCase()} is "Prospect".`,
    ]);
    expect(saidLines(sheetOf(reading)).join('\n')).toContain(
      `Column B, "${heading}", is not read: it says how far each row is, and who has not signed yet is left out.`,
    );
  });

  it.each([
    ['how a client is', 'Status', ['Active', 'Inactive']],
    ['what kind of client it is', 'Type', ['Pension', 'Endowment']],
    ['a remark', 'Comments', ['Interested in co-investments', 'Prospective buyer of our stake']],
    ['what is still open with it', 'KYC', ['ok', 'pending']],
    ['a word nobody can place', 'Status', ['Tier 1', 'With JM']],
  ])('is none where it says %s', (_, heading, [first = '', second = '']) => {
    const reading = read('Clients', [
      `Investor | ${heading}`,
      `Placeholder Teachers Pension | ${first}`,
      `Trial Family Office | ${second}`,
    ]);
    expect(clients(reading)).toEqual(BOTH);
  });
});

describe('a line over some of the clients', () => {
  it('leaves out the prospects under it, and no other', () => {
    const reading = read('Clients', [
      'Client | Type | Country',
      'Existing clients',
      'Placeholder Teachers Pension | Pension | US',
      'Prospects',
      'Trial Family Office | Family office | US',
      'Demo Endowment | Endowment | US',
      'New clients',
      'Sample Foundation | Foundation | US',
    ]);
    expect(clients(reading)).toEqual([
      'client: Placeholder Teachers Pension',
      'client: Sample Foundation',
    ]);
    expect(skippedLines(sheetOf(reading))).toEqual([
      '2: It is a heading over the rows under it, and is no name.',
      '4: It is a heading over the rows under it, and says that they are no clients yet.',
      '5: It stands under "Prospects". Who has not signed yet is no client.',
      '6: It stands under "Prospects". Who has not signed yet is no client.',
      '7: It is a heading over the rows under it, and is no name.',
    ]);
  });

  it('does the same where there is nothing but names', () => {
    const reading = read('Clients', [
      'Client',
      'Placeholder Teachers Pension',
      'Prospective clients:',
      'Trial Family Office',
    ]);
    expect(clients(reading)).toEqual(['client: Placeholder Teachers Pension']);
  });

  it('is a name where it is one', () => {
    const reading = read('Clients', [
      'Client',
      'Prospect Park Pension',
      'Clients First Foundation',
      'Trial Family Office',
    ]);
    expect(clients(reading)).toEqual([
      'client: Prospect Park Pension',
      'client: Clients First Foundation',
      'client: Trial Family Office',
    ]);
  });
});

describe('the words', () => {
  it('say it of each row alone', () => {
    const texts = new Set(['Client', 'Hot prospect', 'Potential client', 'Not signed yet']);
    const isNone = noClientBy(readHeading('Status'), texts);
    expect([...texts].filter((text) => isNone?.(text))).toEqual([
      'Hot prospect',
      'Potential client',
      'Not signed yet',
    ]);
    expect(noClientBy(readHeading('Status'), new Set(['Active', 'Client']))).toBeNull();
  });

  it.each([
    ['Prospects', 'meant'],
    ['Investors and prospects', 'both'],
    ['Prospects + clients', 'both'],
    ['Signed investors', 'made'],
    ['Clients', null],
    ['Prospect Park Pension', null],
  ])('say of a whole list: %s', (text, making) => {
    expect(makingOfClients(text)).toBe(making);
  });
});
