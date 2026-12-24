import { describe, expect, it } from 'vitest';
import { hintOf, typeByWords } from './flow-words.js';
import { readList } from './payment-fixtures.js';
import { termKey } from './terms.js';

const typeOf = (text: string): string | null =>
  typeByWords(termKey(text))?.replace('flow_type.', '') ?? null;

describe('the name of a payment that no list has whole', () => {
  it.each([
    ['Initial funding', 'contribution'],
    ['Add-on', 'contribution'],
    ['Add-on investment', 'contribution'],
    ['Draw', 'contribution'],
    ['Second draw', 'contribution'],
    ['Net capital call', 'contribution'],
    ['Capital call (net)', 'contribution'],
    ['CALL_INV', 'contribution'],
    ['Subscription', 'contribution'],
    ['Partial exit', 'distribution'],
    ['Partial sale', 'distribution'],
    ['Escrow release', 'distribution'],
    ['Release from escrow', 'distribution'],
    ['Earn-out', 'distribution'],
    ['Redemption', 'distribution'],
    ['Realised gains', 'distribution'],
    ['Net distribution', 'distribution'],
    ['Net proceeds', 'distribution'],
    ['DIST_ROC', 'distribution'],
    ['DIST_GAIN', 'distribution'],
    ['Return of unused equity', 'recallable'],
    ['Recallable distribution', 'recallable'],
    ['Payment to fund', 'contribution'],
    ['Wire out', 'contribution'],
    ['Outflow', 'contribution'],
    ['Received from fund', 'distribution'],
    ['Inflow', 'distribution'],
    ['CALL_FEE', 'fee'],
    ['Contribution - fees', 'fee'],
    ['Capital call for expenses', 'expense'],
    ['Legal costs at closing', 'expense'],
    ['Deal costs', 'expense'],
    ['Due diligence fees', 'expense'],
    ['Realised capital gain', 'distribution'],
    ['Distribution received', 'distribution'],
    ['Dividend received', 'distribution'],
    ['Capital returned', 'distribution'],
    ['Second close, money back', 'distribution'],
    ['Investment made', 'contribution'],
  ])('reads "%s" as a %s', (text, type) => {
    expect(typeOf(text)).toBe(type);
  });

  it.each([
    'Reversal of call 5',
    'Capital call received',
    'Contribution returned',
    'Distribution 3, correction',
    'Refund',
    'Equalisation',
    'True-up',
    'Escrow',
    'Unrealised gain',
    'Calls and distributions',
    'Capital call including fees',
    'Capital call less distribution',
    'Exit fee',
    'Net',
    'Total called',
    'Total distributions',
    'Capital',
    'Loss on sale',
    'Realised loss',
    'Realised value',
    'Fee due in January',
    'Management',
    'Withholding tax',
    'Carried interest',
    'V',
    '',
  ])('leaves "%s" open', (text) => {
    expect(typeOf(text)).toBeNull();
  });
});

describe('a list with such names', () => {
  it('needs no answer for them', () => {
    const read = readList(
      `Vehicle | Company | Date | Nature | Amount ($)
      Sample Beach Co-Invest III | Trial Foundry Group | 2025-12-19 | Sale proceeds | 19600000
      Sample Beach Co-Invest III | Example Rail Parts | 2026-01-14 | Initial funding | 12000000
      Sample Beach Co-Invest III | Example Rail Parts | 2026-01-14 | Legal costs at closing | 85000
      Sample Beach Co-Invest III | Example Rail Parts | 2026-02-20 | Return of unused equity | 340000
      Sample Beach Co-Invest III | Trial Foundry Group | 2026-04-07 | Escrow release | 750000`,
      'Flows',
    );
    expect(read.asked).toEqual([]);
    expect(read.rows).toEqual([
      '2025-12-19 flowType distribution amount 19600000.00',
      '2026-01-14 flowType contribution amount 12000000.00',
      '2026-01-14 flowType expense amount 85000.00',
      '2026-02-20 flowType recallable amount 340000.00',
      '2026-04-07 flowType distribution amount 750000.00',
    ]);
    expect(read.said).toContain('Column D: "Initial funding" is read as Contribution.');
  });

  it('is asked for no type where its columns say which way the money went', () => {
    const read = readList(
      `Date | Investment | What | Paid | Received
      2021-03-15 | Trial Foundry Group | Closing | 10000000 |
      2022-06-30 | Example Rail Parts | Closing | 7500000 |
      2023-07-03 | Trial Foundry Group | Follow-on for an add-on | 4000000 |
      2024-06-14 | Example Rail Parts | Dividend recap | | 9450000`,
      'Payments',
    );
    expect(read.asked).toEqual([]);
    expect(read.rows).toHaveLength(4);
  });

  it('leaves a remark for a remark', () => {
    const read = readList(
      `Account | Currency | Balance | Comment
      Sample Beach Primaries III, operating | USD | 6,412,118.40 |
      Sample Beach Co-Invest II, operating | USD | 1,024,777.12 | fee due in January`,
      'Bank',
    );
    expect(read.as).not.toBe('cash_flow');
  });

  it('asks for a reversal, which is no payment of its own', () => {
    const read = readList(
      `Fund | Pay date | Type | Amount
      Example Growth Partners IV | 2026-03-05 | Capital call 5 | 650000
      Example Growth Partners IV | 2026-03-05 | Capital call 5 | 650000
      Example Growth Partners IV | 2026-03-09 | Reversal of call 5 | -650000`,
    );
    expect(read.asked).toEqual(['flow_type:reversal of call 5']);
  });

  it.each([
    ['Equalisation', 'It is a contribution where you paid it'],
    ['True-up', 'It is a contribution where you paid it'],
    ['Refund', 'Money that came back is a distribution'],
    ['Reversal of call 5', 'Where it only takes back another row, leave both rows out.'],
    ['Escrow', 'Money put aside at a purchase is a contribution'],
    ['First closing', 'Money paid at a closing is a contribution.'],
  ])('says what helps to answer for "%s"', (text, hint) => {
    expect(hintOf(termKey(text))).toContain(hint);
  });

  it('says nothing more of a word it does not know', () => {
    expect(hintOf(termKey('Reclass'))).toBe('');
  });
});

describe('a gain or a net amount for a type', () => {
  it('is what was paid out on its day', () => {
    const read = readList(
      `Date | Investment | Type | Amount
      2022-04-14 | Trial Foundry Group | Capital call | (18,500,000)
      2023-09-18 | Example Rail Parts | Net capital call | (15,250,000)
      2025-03-28 | Trial Foundry Group | Return of capital | 2,000,000
      2025-03-28 | Trial Foundry Group | Realised gain | 1,400,000
      2025-06-30 | Example Rail Parts | Net proceeds | 3,050,000
      | | Paid out | (33,750,000)
      | | Received | 6,450,000
      | | Net | (27,300,000)`,
      'Ledger',
    );
    expect(read.rows).toEqual([
      '2022-04-14 flowType contribution amount -18500000.00',
      '2023-09-18 flowType contribution amount -15250000.00',
      '2025-03-28 flowType distribution amount 2000000.00',
      '2025-03-28 flowType distribution amount 1400000.00',
      '2025-06-30 flowType distribution amount 3050000.00',
    ]);
    expect(read.left).toContain('9: It is worked out from other rows.');
  });

  it.each([
    ['without a day', ' | | Net distributions | 5,050,000'],
    ['without a name', '2025-12-31 | | Net distributions | 5,050,000'],
  ])('is the sum of the lines over it %s', (_, line) => {
    const read = readList(
      `Date | Investment | Type | Amount
      2022-04-14 | Trial Foundry Group | Capital call | (18,500,000)
      2025-03-28 | Trial Foundry Group | Distribution | 2,000,000
      2025-06-30 | Example Rail Parts | Distribution | 3,050,000
      ${line}`,
      'Ledger',
    );
    expect(read.rows).toHaveLength(3);
    expect(read.left).toEqual(['5: It is worked out from other rows.']);
  });

  it('is no payment where it is a loss or only on paper, and says so', () => {
    const read = readList(
      `Date | Investment | Type | Amount
      2022-04-14 | Trial Foundry Group | Capital call | (18,500,000)
      2025-03-28 | Trial Foundry Group | Return of capital | 2,000,000
      2025-03-28 | Trial Foundry Group | Realised loss | (400,000)
      2025-06-30 | Trial Foundry Group | Unrealised gain | 900,000`,
      'Ledger',
    );
    expect(read.rows).toHaveLength(2);
    const why =
      'It gives a gain or a loss, which is no payment. If money was paid out, write "Distribution" beside it in the file.';
    expect(read.left).toEqual([`4: ${why}`, `5: ${why}`]);
  });

  it('is a sum in a list of one investment where the amounts add up to it', () => {
    const sheet = (last: string): string => `Sample Beach Co-Invest II, Trial Foundry Group
      Date | Type | Amount
      2022-04-14 | Capital call | (18,500,000)
      2025-03-28 | Distribution | 2,000,000
      2025-06-30 | Distribution | 3,050,000
      2025-12-31 | Net distributions | ${last}`;
    expect(readList(sheet('5,050,000'), 'Ledger').rows).toHaveLength(3);
    expect(readList(sheet('1,200,000'), 'Ledger').rows).toHaveLength(4);
  });
});
