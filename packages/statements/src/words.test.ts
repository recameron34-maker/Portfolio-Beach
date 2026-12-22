import { describe, expect, it } from 'vitest';
import { plainWords, together } from './words.js';

const plain = (text: string): string => plainWords(text).join(' ');

describe('plainWords', () => {
  it.each([
    ["Net increase/(decrease) in Partners' Capital", 'net increase partner capital'],
    ["Net Increase in partner's capital", 'net increase partner capital'],
    ['Net realised and unrealised gain (loss)', 'net realized and unrealized gain'],
    ['Realized gains and losses', 'realized gain'],
    ['(Decrease)/increase in net assets', 'increase net asset'],
    ['Year-to-date', 'year todate'],
    ['Paid-in capital', 'paidin capital'],
    ['Draw-downs', 'drawdown'],
    ['Distributions (non-recallable)', 'distribution nonrecallable'],
    ['Re-callable distributions', 'recallable distribution'],
    ['Contribution(s)', 'contribution'],
    // A hyphen a word processor keeps for the end of a line, and letters drawn as one.
    ['Unfunded commit\u00adment', 'unfunded commitment'],
    ['Net pro\ufb01t', 'net profit'],
    ['Management fees (1)', 'management fee'],
    ['Management fees [a]*', 'management fee'],
    ['Capital contributions (see note 4)', 'capital contribution'],
    ['1. Capital contributions', 'capital contribution'],
    ['b) Distributions', 'distribution'],
    ['L.P. share of net income', 'lp share net income'],
    ['Pro forma Adj. EBITDA', 'proforma adjusted ebitda'],
    ['Fees & expenses', 'fee and expense'],
    ['Ownership %', 'ownership percent'],
    ['# of employees', 'number employee'],
    ['Beg. Bal.', 'beginning balance'],
    ['Net loss', 'net loss'],
    ['Interest expense', 'interest expense'],
    ['Other income/(expense)', 'other income'],
    ['', ''],
  ])('brings "%s" to its plain words', (text, expected) => {
    expect(plain(text)).toBe(expected);
  });
});

describe('lines that go on from one to the next', () => {
  it.each([
    [['Total', 'commitment'], 'Total commitment'],
    [['Manage-', 'ment fees'], 'Management fees'],
    [
      ['Unrealized appre\u2010', 'ciation on invest\u00ad', 'ments'],
      'Unrealized appreciation on investments',
    ],
    // A hyphen that is written wherever the word stands.
    [['Paid-', 'in capital'], 'Paid-in capital'],
    [['Sample Beach Co-', 'Invest I, L.P.'], 'Sample Beach Co-Invest I, L.P.'],
    [['Non-', 'recallable'], 'Non-recallable'],
    // One that ends the word, one that parts two names, and one before a figure.
    [['pre-', 'and post-money'], 'pre- and post-money'],
    [['Capital Account Statement -', 'Sample Beach'], 'Capital Account Statement - Sample Beach'],
    [['Series A-', '1'], 'Series A- 1'],
    [['Fees'], 'Fees'],
    [[], ''],
  ])('%j are read as "%s"', (lines, whole) => {
    expect(together(lines)).toBe(whole);
  });
});
