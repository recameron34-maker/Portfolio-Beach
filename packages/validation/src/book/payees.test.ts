import type { BookChoices } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, rowLines, saidLines, sheetOf, skippedLines } from './fixtures.js';
import { FileNames } from './names.js';
import { isWithWhom, whyNoInvestment } from './payees.js';
import type { BookFileReading } from './reading.js';

/*
 * A list of payments with whoever was paid on it (decision 0041, D51). The page advised to take the
 * whole column for the companies, and the auditor's bill went in as money paid into an investment.
 */

const read = (
  lines: string,
  choices: BookChoices['sheets'] = [],
  file = 'Payments.xlsx',
): BookFileReading => readSheets([drawnSheet('Payments', lines)], choices, file);
const paid = (reading: BookFileReading): string[] =>
  reading.rows.map(({ values: { company, fund, amount, flowType } }) =>
    [company ?? fund, amount, String(flowType).replace('flow_type.', '')].join(' '),
  );

const SEPTEMBER = `
  PAYMENTS SEPTEMBER 2026
  |
  | Value date | Payee | Purpose | Ccy | Amount | Bank ref
  Demo Headland Fund of Funds II
  | 2026-09-08 | Mock Lapwing Growth III | Capital call no. 6 | USD | 800000 | 88121
  | 2026-09-17 | Example Curlew Fund VII, L.P. | Capital call no. 3 | USD | 450000 | 88164
  | 2026-09-30 | Sample Audit LLP | Audit 2025, last bill | USD | 42500 | 88230
  | | | | | 1292500 |
  Sample Cove Co-Invest III
  | 2026-09-18 | Example Basil Health | Follow-on | USD | 2000000 | 88170
  | 2026-09-30 | Sample Counsel LLP | Legal, Basil follow-on | USD | 31000 | 88231
  | | | | | 2031000 |
`;

describe('a column of whoever a payment is with', () => {
  it('gives the investments among them, each by itself, and says why the others are left out', () => {
    const reading = read(SEPTEMBER);
    expect(paid(reading)).toEqual([
      'Mock Lapwing Growth III 800000.00 contribution',
      'Example Curlew Fund VII, L.P. 450000.00 contribution',
      'Example Basil Health 2000000.00 contribution',
    ]);
    expect(reading.rows.map(({ values }) => values.vehicle)).toEqual([
      'Demo Headland Fund of Funds II',
      'Demo Headland Fund of Funds II',
      'Sample Cove Co-Invest III',
    ]);
    const sheet = sheetOf(reading);
    expect(sheet.needs).toEqual([]);
    expect(skippedLines(sheet)).toEqual(
      expect.arrayContaining([
        '7: It is paid to "Sample Audit LLP" for "Audit 2025, last bill", which is a cost and no payment with an investment.',
        '8: It adds up the rows with the ones beside them that are left out.',
        '11: It is paid to "Sample Counsel LLP" for "Legal, Basil follow-on", which is a cost and no payment with an investment.',
        '12: It adds up the rows with the ones beside them that are left out.',
      ]),
    );
  });

  it('is never advised to be taken whole', () => {
    const reading = read(SEPTEMBER);
    const said = [
      ...saidLines(sheetOf(reading)),
      ...sheetOf(reading).needs.map(({ reason }) => reason),
    ].join(' ');
    expect(said).not.toMatch(/choose Company/i);
    expect(said).toContain(
      'Column C, "Payee", has whoever a payment is with. Only the investments among them are read, and each other row is left out with the reason.',
    );
  });

  it('knows a client, a vehicle of ours and a name the file has on another sheet', () => {
    const reading = readSheets([
      drawnSheet(
        'Holdings',
        `
        Company | Vehicle | Cost | Fair value | As of
        Trial Juniper | Sample Beach Co-Invest I | 5,000,000 | 6,000,000 | 2026-09-30
        `,
      ),
      drawnSheet(
        'Movements',
        `
        Date | Vehicle | Counterparty | Amount
        2026-07-14 | Sample Beach Co-Invest I | Trial Juniper | -1,000,000
        2026-07-20 | Sample Beach Co-Invest I | Sample Ferry County Pension | 1,500,000
        2026-08-12 | Sample Beach Co-Invest I | Demo Printers | -900
        2026-09-25 | Demo Beach SMA | Sample Beach Co-Invest I | -60,000
        `,
      ),
    ]);
    expect(rowLines(reading, 'Movements')).toHaveLength(1);
    expect(skippedLines(sheetOf(reading, 'Movements'))).toEqual([
      '3: "Sample Ferry County Pension" is a client, and what moves between us and a client is no payment with an investment.',
      '4: Nothing says that "Demo Printers" is an investment. If it is one, write "Investment" or "Distribution" beside it in the file.',
      '5: "Sample Beach Co-Invest I" is one of our own vehicles and no investment.',
    ]);
  });

  it('leaves the list out where none of them is an investment', () => {
    const reading = read(`
      Date | Payee | Amount | Vehicle
      2026-07-14 | Sample Audit LLP | 41,000 | Sample Beach Co-Invest I
      2026-08-02 | Placeholder Counsel LLP | 12,000 | Sample Beach Co-Invest I
    `);
    expect(reading.rows).toEqual([]);
    expect(sheetOf(reading)).toMatchObject({ use: false, needs: [] });
    expect(saidLines(sheetOf(reading))[0]).toContain(
      'none of "Sample Audit LLP" and "Placeholder Counsel LLP" is known as an investment',
    );
  });
});

describe('a list of payments that names its investments', () => {
  const lines = (...rows: string[]): string => `\n${rows.join('\n')}\n`;
  it('stays as it is, whoever else is on it and whatever they are called', () => {
    const beside = read(
      lines(
        'Fund | Payee | Date | Type | Amount',
        'Example Growth Partners IV | Example Bank | 2026-07-14 | Capital call | 1,000,000',
        'Example Growth Partners IV | Example Bank | 2026-09-14 | Capital call | 1,500,000',
      ),
    );
    expect(paid(beside)).toEqual([
      'Example Growth Partners IV 1000000.00 contribution',
      'Example Growth Partners IV 1500000.00 contribution',
    ]);
    expect(saidLines(sheetOf(beside)).join(' ')).toContain(
      'Column B, "Payee", is not read: it says who a payment is with, and column A names the investment.',
    );
    const named = read(
      lines(
        'Company | Date | Type | Amount',
        'Sample Audit Software | 2026-07-14 | Capital call | 1,000,000',
        'Demo Counsel LLP | 2026-09-14 | Distribution | 1,500,000',
      ),
    );
    expect(paid(named)).toEqual([
      'Sample Audit Software 1000000.00 contribution',
      'Demo Counsel LLP 1500000.00 distribution',
    ]);
  });

  it('is taken as a person says', () => {
    const list = `
      Date | Payee | Type | Amount | Vehicle
      2026-07-14 | Sample Audit LLP | Capital call | 41,000 | Sample Beach Co-Invest I
      2026-08-02 | Demo Printers | Audit | 12,000 | Sample Beach Co-Invest I
    `;
    const said = read(list, [{ sheet: 'Payments', use: true, columns: { B: 'company' } }]);
    expect(said.rows.map(({ values }) => values.company)).toEqual([
      'Sample Audit LLP',
      'Demo Printers',
    ]);
  });
});

describe('the headings over whoever a payment is with', () => {
  it.each([
    ...['Payee', 'PAYEE', 'Payee name', 'Name of payee', 'Counterparty', 'Counter-party'],
    ...['Beneficiary', 'Paid to', 'Paid to / received from', 'Received from', 'Payer/Payee'],
    ...['Recipient', 'To/From', 'Vendor', 'Third party'],
  ])('are %s', (heading) => {
    expect(isWithWhom(heading)).toBe(true);
  });
  it.each(['Received', 'Paid', 'To', 'From', 'Company', 'Party size', 'Transfer', 'Sent on'])(
    'are not %s',
    (heading) => {
      expect(isWithWhom(heading)).toBe(false);
    },
  );
});

describe('why a payment is with no investment', () => {
  const names = new FileNames();
  names.add('vehicle', 'Sample Beach Co-Invest I');
  names.add('client', 'Sample Alder');
  names.add('fund', 'Trial Wren');
  const why = (name: string, ...words: string[]): string | null =>
    whyNoInvestment(name, words, { names, types: new Map() });
  it.each([
    ['Trial Wren', ['Management fee']],
    ['Example Growth Partners IV', ['Management fee']],
    ['Demo Saltmarsh Mid-Market IV', []],
    ['Trial Cedar Holdings', []],
    ['Sample Thistle Packaging', []],
    ['Trial Juniper', ['Capital call 3']],
    ['Placeholder Audit LLP', ['Investment']],
  ])('is not said of %s', (name, words) => {
    expect(why(name, ...words)).toBeNull();
  });
  it.each([
    ['Sample Alder', [], 'is a client'],
    ['Sample Teachers Pension Plan', ['Distribution 10'], 'is a client'],
    ['Sample Beach Co-Invest I', ['Transfer'], 'is one of our own vehicles'],
    ['Sample Beach Capital LLC', ['Capital call'], 'has the name of our own vehicles'],
    ['Placeholder Audit LLP', [], 'a firm that is paid for its work'],
    ['Trial Cedar Holdings', ['Legal costs'], 'for "Legal costs", which is a cost'],
    ['Trial Juniper', [], 'Nothing says that "Trial Juniper" is an investment'],
    ['Total', [], 'is a total and no investment'],
  ])('is said of %s', (name, words, reason) => {
    expect(why(name, ...words)).toContain(reason);
  });
});
