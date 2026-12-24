import { describe, expect, it } from 'vitest';
import { readList } from './payment-fixtures.js';
import { termKey } from './terms.js';
import { wayOfTitle } from './way-of-title.js';

describe('what a line over some payments says of them', () => {
  it.each([
    'Paid to funds',
    'Payments to funds',
    'Payments to the underlying funds (USD)',
    'What we paid to our funds',
    'Cash sent to companies',
    'Money put into deals',
    'Paid in to funds, 2021 to 2024',
    'Wires to investments',
  ])('is money paid in: %s', (line) => {
    expect(wayOfTitle(termKey(line))).toBe('flow_type.contribution');
  });

  it.each([
    'Received from funds',
    'Cash from funds',
    'Payments from portfolio companies',
    'Money back',
    'What came back',
    'Paid back to us',
    'Money back from funds, 2021 to 2024 (USD)',
    'Received back from deals',
  ])('is money that came back: %s', (line) => {
    expect(wayOfTitle(termKey(line))).toBe('flow_type.distribution');
  });

  it.each([
    // One team's money in is another's money out.
    'Money in',
    'Money out',
    'Cash in and out',
    'Paid',
    'Received',
    // Fees, and what is paid to whoever invests with us.
    'Payments to managers',
    'Paid to clients',
    'Distributions to investors',
    'Received from clients',
    // How a list is parted, and what it is about.
    'Payments by fund',
    'Paid by fund',
    'Commitments to funds',
    'Investments',
    'Paid to funds and received back',
    'Paid to Sample Growth Fund',
    'Notices received from funds',
    '2024',
    '',
  ])('says nothing for certain: %s', (line) => {
    expect(wayOfTitle(termKey(line))).toBeNull();
  });
});

const PAID = `
Date | Fund | Amount
2021-06-15 | Example Growth Partners IV | 3,750,000
2021-11-30 | Example Growth Partners IV | 2,500,000`;
const BACK = `
Date | Fund | Amount
2022-12-20 | Mock Harbor Equity Partners III | 1,100,000
2023-07-14 | Mock Harbor Equity Partners III | 4,250,000`;
const ALL = [
  '2021-06-15 amount 3750000.00 flowType contribution',
  '2021-11-30 amount 2500000.00 flowType contribution',
  '2022-12-20 amount 1100000.00 flowType distribution',
  '2023-07-14 amount 4250000.00 flowType distribution',
];

describe('two lists that say in plain words which way the money went', () => {
  it('are read by the lines over them, one under the other', () => {
    const list = readList(`Paid to funds${PAID}\n\nReceived from funds${BACK}`);
    expect(list.rows).toEqual(ALL);
    expect(list.asked).toEqual([]);
  });

  it('are read by the lines over them, side by side', () => {
    const list = readList(`
Paid to funds |  |  |  | Received from funds
Date | Fund | Amount |  | Date | Fund | Amount
2021-06-15 | Example Growth Partners IV | 3,750,000 |  | 2022-12-20 | Mock Harbor Equity Partners III | 1,100,000
2021-11-30 | Example Growth Partners IV | 2,500,000 |  | 2023-07-14 | Mock Harbor Equity Partners III | 4,250,000`);
    expect(list.rows).toEqual(ALL);
    expect(list.asked).toEqual([]);
  });

  it('are asked for their type where the line can be meant either way', () => {
    expect(readList(`Money out${PAID}`).asked).toContain('flowType');
  });

  it('are no calls where the line says that clients were paid', () => {
    expect(readList(`Paid to clients${PAID}`).rows.join()).not.toContain('contribution');
  });
});
