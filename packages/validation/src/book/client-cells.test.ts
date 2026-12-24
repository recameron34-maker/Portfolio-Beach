import { describe, expect, it } from 'vitest';
import { CLIENT_SHEETS } from './client-sheets.js';
import { drawnSheet, readSheets } from './fixtures.js';
import type { BookReadRow } from './reading.js';

/* What a cell of the investor relations workbook says beside its own column (decision 0041, D40). */

const CLIENT = 'Cedar Valley Pension Plan (Sample)';

/** The rows of one sheet, each given by the headings it fills. */
function rowsOf(name: string, rows: readonly Readonly<Record<string, string>>[]): BookReadRow[] {
  const { says = '', columns = [] } = CLIENT_SHEETS.find((sheet) => sheet.name === name) ?? {};
  const lines = rows.map((row) => columns.map(({ label }) => row[label] ?? '').join(' | '));
  const sheet = [says, columns.map(({ label }) => label).join(' | '), ...lines];
  const others = [
    drawnSheet('Read me', '\nInvestor relations workbook\n'),
    drawnSheet('Field guide', '\nSheet | Heading\n'),
  ];
  return readSheets([...others, drawnSheet(name, ['', ...sheet, ''].join('\n'))]).rows;
}

const interest = (row: Readonly<Record<string, string>>): Readonly<Record<string, string>> => ({
  Client: CLIENT,
  Vehicle: 'Co-Invest Fund III (Sample)',
  Stage: 'First talk',
  ...row,
});
const messages = ({ findings }: BookReadRow): string[] => findings.map(({ message }) => message);

describe('an amount written with its currency', () => {
  it.each([
    ['5,000,000 EUR', 'EUR'],
    ['EUR 5,000,000', 'EUR'],
    ['\u20ac5m', 'EUR'],
    ['\u00a35,000,000', 'GBP'],
    ['$5m', 'USD'],
  ])('fills the blank currency beside it: %s', (amount, currency) => {
    const [row] = rowsOf('Interest', [interest({ 'Likely amount': amount })]);
    expect(row?.values).toMatchObject({ likelyAmount: '5000000.00', inCurrency: currency });
    expect(row?.findings).toEqual([]);
  });

  it('says nothing new where its column says the same', () => {
    const [row] = rowsOf('Interest', [interest({ 'Likely amount': '\u20ac5m', Currency: 'EUR' })]);
    expect(row?.values.inCurrency).toBe('EUR');
    expect(row?.findings).toEqual([]);
  });

  it('holds the row where its column says another', () => {
    const [row] = rowsOf('Interest', [
      interest({ 'Likely amount': 'EUR 5,000,000', Currency: 'USD' }),
    ]);
    expect(row?.findings).toEqual([
      {
        code: 'currency_unsure',
        severity: 'error',
        message: 'Cell D3 says EUR and cell E3 says USD. Correct the one that is wrong.',
        field: 'inCurrency',
        cell: 'D3',
      },
    ]);
  });

  it('is left without a currency where nothing says one', () => {
    const [row] = rowsOf('Interest', [interest({ 'Likely amount': '5,000,000' })]);
    expect(row?.values).toMatchObject({ likelyAmount: '5000000.00', inCurrency: null });
    expect(row?.findings).toEqual([]);
  });

  it('is taken for the reporting currency of a client, which the row says', () => {
    const [row] = rowsOf('Clients', [
      { Client: CLIENT, 'Smallest commitment': 'EUR 5m', 'Largest commitment': 'EUR 20m' },
    ]);
    expect(row?.values).toMatchObject({
      smallestCommitment: '5000000.00',
      largestCommitment: '20000000.00',
      reportingCurrency: 'EUR',
    });
    expect(row?.findings).toEqual([
      {
        code: 'currency_taken',
        severity: 'note',
        message:
          'Cell L3 says EUR, and the reporting currency is blank, so it is taken for that too.',
        field: 'reportingCurrency',
        cell: 'L3',
      },
    ]);
  });

  it('holds a client whose two amounts are in two currencies', () => {
    const [row] = rowsOf('Clients', [
      { Client: CLIENT, 'Smallest commitment': 'EUR 5m', 'Largest commitment': '$20m' },
    ]);
    expect(row === undefined ? [] : messages(row)).toEqual([
      'Cell M3 says $ and cell L3 says EUR. Correct the one that is wrong.',
    ]);
  });
});

describe('a name written as a mail has it', () => {
  it.each([
    ['Kim Example <kim@cedar.example>', 'Kim Example'],
    ['"Example, Kim" <kim@cedar.example>', 'Example, Kim'],
  ])('gives the name and the address: %s', (text, name) => {
    const [row] = rowsOf('Client people', [{ Name: text, Client: CLIENT }]);
    expect(row?.values).toMatchObject({ fullName: name, email: 'kim@cedar.example' });
    expect(row?.findings).toEqual([]);
  });

  it('leaves the address that stands in its own column', () => {
    const [row] = rowsOf('Client people', [
      { Name: 'Kim Example <kim@cedar.example>', Client: CLIENT, Email: 'k.example@cedar.example' },
    ]);
    expect(row?.values).toMatchObject({
      fullName: 'Kim Example',
      email: 'k.example@cedar.example',
    });
  });

  it('is kept as it stands where what is behind it is no address', () => {
    const [row] = rowsOf('Client people', [{ Name: 'Kim Example <on leave>', Client: CLIENT }]);
    expect(row?.values).toMatchObject({ fullName: 'Kim Example <on leave>', email: null });
  });
});
