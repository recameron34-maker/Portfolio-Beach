import { describe, expect, it } from 'vitest';
import { readLabel } from './labels.js';
import type { Label } from './labels.js';
import {
  ACCOUNT_WORDS,
  CALL_WORDS,
  COMPANY_WORDS,
  PAYMENT_WORDS,
  vocabularyOf,
} from './vocabulary.js';
import type { Vocabulary } from './vocabulary.js';

/** What a label says, in one line: its concept, then everything said about it. */
const brief = (label: Label): string => {
  const parts = [
    label.name?.concept ?? 'nothing known',
    label.name?.loss === true ? 'loss' : null,
    label.name?.bare === true ? 'bare' : null,
    label.total ? 'total' : null,
    label.when,
    label.prior === null ? null : `prior ${label.prior}`,
    label.scope,
    label.sign,
    label.carry === null ? null : `${label.carry} of carry`,
    label.call === null ? null : `${label.call} call`,
    label.recall === null ? null : `${label.recall} recallable`,
    label.percent ? 'percent' : null,
    label.start === null ? null : `from ${label.start}`,
    label.asOf,
    label.note?.scale ?? null,
  ];
  return parts.filter((part) => part !== null).join(', ');
};
const said = (text: string, words: Vocabulary = ACCOUNT_WORDS): string =>
  brief(readLabel(text, words, null));

describe('readLabel on a statement', () => {
  it.each([
    // opening and closing balances
    ['Beginning capital account balance', 'balance, opening'],
    ['Opening NAV', 'balance, opening'],
    ['Net asset value, beginning of period', 'balance, opening'],
    ['NAV b/f', 'balance, opening'],
    ['Capital account - beginning balance', 'balance, opening'],
    ['Beginning balance', 'balance, bare, opening'],
    ['Balance at beginning of the quarter', 'balance, bare, opening'],
    ["Partners' capital, June 30, 2026", 'balance, 2026-06-30'],
    ["Partner's Capital at End of Period", 'balance, closing'],
    ['Net asset value (NAV) at period end', 'balance, closing'],
    ['Ending NAV - Net of Incentive Allocation', 'balance, closing, net of carry'],
    ['Ending NAV - Gross of Accrued Incentive Allocation', 'balance, closing, gross of carry'],
    ['Ending capital balance', 'balance, closing'],
    ['Capital account balance as of 30 June 2026', 'balance, 2026-06-30'],
    ['Prior period NAV', 'balance, opening, prior period'],
    ['Value of your interest in the Partnership', 'balance'],
    // contributions and distributions
    ['Capital contributions', 'contributions'],
    ['Contributions during the period', 'contributions, period'],
    ['Contributions in the period', 'contributions, period'],
    ['Capital called to date', 'contributions, to_date'],
    ['Total contributions to date', 'contributions, total, to_date'],
    ['Cumulative capital calls', 'contributions, to_date'],
    ['Paid-in capital (since inception)', 'contributions, to_date'],
    ['Drawdowns', 'contributions'],
    ['Plus: capital contributions', 'contributions, +'],
    ['Capital contributions for management fees', 'contributions_part'],
    ['Less: Distributions', 'distributions, -'],
    ['Distributions to partners', 'distributions'],
    ['Your distributions since inception ($000s)', 'distributions, to_date, ours, thousands'],
    ['Contributions - Cash & Non-Cash', 'contributions'],
    ['Distributions (recallable)', 'recallable'],
    ['Distributions subject to recall', 'recallable'],
    ['Distributions - non-recallable', 'distributions_part'],
    ['Contributions %', 'contributions, percent'],
    // commitment
    ['Total commitment', 'commitment, total'],
    ['Commitment to the Partnership', 'commitment'],
    ['Total fund commitments', 'commitment, fund'],
    ['Unfunded commitment', 'unfunded'],
    ['Remaining Commitment', 'unfunded'],
    ['Undrawn', 'unfunded'],
    ['Beginning Unfunded Commitment', 'unfunded, opening'],
    ['Ending unfunded commitment', 'unfunded, closing'],
    ['Unfunded commitment, including recallable distributions', 'unfunded, with recallable'],
    ['Unfunded commitment after this call', 'unfunded, after call'],
    // results
    ["Net increase (decrease) in partners' capital resulting from operations", 'gain'],
    ['Net increase in net assets from operations', 'gain'],
    ['Net gain or loss', 'gain'],
    ['Net income (loss)', 'gain'],
    ['Net loss', 'gain, loss'],
    ["Net decrease in partners' capital resulting from operations", 'gain, loss'],
    ["Net increase in partners' capital", 'net_change'],
    ['Net change in unrealized appreciation (depreciation) on investments', 'unrealized'],
    ['Net realised gain/(loss)', 'realized'],
    ['Net realized and unrealized gain (loss) on investments', 'realized_and_unrealized'],
    ['(Management Fees - Gross of Offsets, Waivers & Rebates)', 'management_fees'],
    ['(Partnership Expenses - Total)', 'partnership_expenses'],
    ['Net investment income (loss)', 'income'],
    ['Change in accrued carried interest', 'carried_interest'],
    ['Net IRR (%)', 'net_irr, percent'],
    ['Total Value to Paid-In (TVPI)', 'tvpi'],
    ['DPI', 'dpi'],
    ['Investor ownership percentage', 'share'],
    ['Our share of the vehicle', 'share, ours'],
  ])('takes "%s" apart', (text, expected) => {
    expect(said(text)).toBe(expected);
  });

  it.each([
    'Net contributions',
    'Contributions to escrow',
    'Commitment fee income received from borrowers',
    'Net asset value per unit',
    'Non-recallable',
    'Dear Investor,',
    'Statement of changes',
    '',
  ])('knows no name in "%s"', (text) => {
    expect(readLabel(text, ACCOUNT_WORDS, null).name).toBeNull();
  });

  it('says what a phrase without a name says', () => {
    expect(said('Year to date')).toBe('nothing known, year');
    expect(said('Your share')).toBe('share, bare, ours');
    expect(said('Three months ended June 30, 2026')).toBe(
      'nothing known, quarter, from 2026-04-01, 2026-06-30',
    );
  });
});

describe('readLabel on a company report', () => {
  it.each([
    ['LTM revenue', 'revenue, ltm'],
    ['Prior-year LTM EBITDA', 'ebitda, ltm, prior year'],
    ['Revenue (LTM)', 'revenue, ltm'],
    ['Total revenue', 'revenue, total'],
    ['PF Adj. EBITDA', 'adjusted_ebitda'],
    ['Enterprise value (EV)', 'enterprise_value'],
    ['Cash and cash equivalents', 'cash'],
    ['Total debt', 'gross_debt, total'],
    ['LTM capex ($m)', 'capex, ltm, millions'],
    ['Fund fair value', 'fund_fair_value'],
    ['Cost basis', 'fund_cost'],
    ['Number of employees', 'headcount'],
    ['Sponsor ownership', 'ownership'],
    ['100% equity value', 'total_equity'],
  ])('takes "%s" apart', (text, expected) => {
    expect(said(text, COMPANY_WORDS)).toBe(expected);
  });

  it.each(['EBITDA margin', 'EV / EBITDA', 'Net debt / EBITDA', 'Revenue growth', 'Cost of sales'])(
    'does not take "%s" for one of its parts',
    (text) => {
      expect(readLabel(text, COMPANY_WORDS, null).name).toBeNull();
    },
  );
});

describe('readLabel on a notice', () => {
  it('knows the call and the payment by the names each goes by', () => {
    expect(said('Net amount due', CALL_WORDS)).toBe('amount');
    expect(said('Your share of this capital call', CALL_WORDS)).toBe('amount, ours');
    expect(said('Total amount due', CALL_WORDS)).toBe('amount, total');
    expect(said('Management fees (outside commitment)', CALL_WORDS)).toBe('management_fees');
    expect(said('Net amount payable to you', PAYMENT_WORDS)).toBe('amount, ours');
    expect(said('Return of capital', PAYMENT_WORDS)).toBe('return_of_capital');
  });
});

describe('vocabularyOf', () => {
  it('refuses a name that stands for two things', () => {
    expect(() => vocabularyOf({ amount: ['due'], other: ['Due'] })).toThrow(/names both/);
  });
});
