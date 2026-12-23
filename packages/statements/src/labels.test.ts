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
    label.aside === null ? null : `and "${label.aside}"`,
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
    ['Withdrawals and Distributions', 'distributions'],
    ['Repaid capital and dividends', 'distributions'],
    ['Repayments', 'distributions'],
    ['Dividends and repayments of capital', 'distributions'],
    ['Distributions of capital and income', 'distributions'],
    ['Distributions since first closing', 'distributions, to_date'],
    ['Contributions since commencement of operations', 'contributions, to_date'],
    ['Net IRR (SI)', 'net_irr, to_date'],
    ['Drawn down capital', 'contributions'],
    ['Net unfunded commitment', 'unfunded'],
    ['Capital commitment available to be called', 'unfunded'],
    ['Accrued carried interest to the General Partner', 'carried_interest'],
    ['GP carried interest', 'carried_interest'],
    ['Management Company fees', 'management_fees'],
    ['Net allocated income', 'gain'],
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
    ['Participation %', 'share'],
    // the same lines in other words
    ['Capital contributions - cash', 'contributions'],
    ['Distributions (cash)', 'distributions'],
    ['LTD contributions', 'contributions, to_date'],
    ['Balance forward', 'balance, bare, opening'],
    ['Last period balance', 'balance, bare, opening, prior period'],
    ['Subscribed amount', 'commitment'],
    ['Capital subscription', 'commitment'],
    ['Remaining callable commitment', 'unfunded'],
    ['Remaining uncalled', 'unfunded'],
    ['Fair value of your interest', 'balance'],
    ['Net allocation of profits', 'gain'],
    ['Income (loss) allocated', 'gain'],
    ['Your percentage', 'share'],
    ['Fair value of net assets', 'balance'],
    ['IRR, net of fees and carry', 'net_irr'],
    ['IRR (net of fees)', 'net_irr'],
    ['Net to LP IRR', 'net_irr'],
    ['IRR before fees', 'gross_irr'],
    ['Gross deal IRR', 'gross_irr'],
    ['TVPI ratio', 'tvpi'],
    ['Multiple of invested capital (net)', 'tvpi'],
    ['Distributed / paid-in', 'dpi'],
    ['DPI multiple', 'dpi'],
    ['Distribution multiple', 'dpi'],
    ['RVPI multiple', 'rvpi'],
    ['NAV to paid-in', 'rvpi'],
    ['Residual multiple', 'rvpi'],
    // the industry templates, their guidelines and what auditors print
    [
      'Beginning NAV - Net of Accrued/Earned/Paid Carried Interest',
      'balance, opening, net of carry',
    ],
    ['Ending NAV - Gross of Carried Interest', 'balance, closing, gross of carry'],
    ['Ending NAV After Potential Incentive Allocation', 'balance, closing, net of carry'],
    ['Capital Account at Fair Value as of 31 December 2025', 'balance, 2025-12-31'],
    ['Capital Account at Fair Value opening balance', 'balance, opening'],
    ['Balance, December 31, 2025', 'balance, bare, 2025-12-31'],
    ['Beginning Balance (Net Asset Value)', 'balance, opening'],
    ['Residual NAV', 'balance'],
    ['Contributions from Investor (Paid-in Capital)', 'contributions'],
    ['Paid in Capital from Investors', 'contributions'],
    ['Capital contributions/calls', 'contributions'],
    ['Cumulative Capital Called / Paid-in Capital', 'contributions, to_date'],
    ['Called/Drawn', 'contributions'],
    ['Distributions - Cash & Non-Cash (input positive values)', 'distributions'],
    ['Capital withdrawals/distributions', 'distributions'],
    ['Total Cash / Non-Cash Flows (Contributions, Less Distributions)', 'net_flows, total'],
    ['Net contributions', 'net_flows'],
    ['Less Management Fee Rebate (input positive values)', 'offsets, -'],
    ['Less Offsets to Management Fees (Applied During Period)', 'offsets, period, -'],
    ['(Management Fees - Net of Offsets, Waivers & Rebates)', 'management_fees'],
    ['Management fee, gross', 'management_fees'],
    ['Total Fees & Expenses: Net of Offsets, Waivers & Rebates', 'fees_and_expenses, total'],
    ['Net Operating Income / (Deficit)', 'income'],
    ['Realised portfolio gains/(losses)', 'realized'],
    ['Net Realized Gain / (Loss) due to F/X', 'other_movement'],
    ['Pro-rata allocation of net income/(loss)', 'gain'],
    ['Net change in provision for carried interest', 'carried_interest'],
    ['Accrued/Earned/Paid Carried Interest - Starting Period Balance', 'carried_interest, opening'],
    ['Unfunded Commitment available for Capital Calls at 31 December 2025', 'unfunded, 2025-12-31'],
    ['Unfunded Commitment / Remaining Commitment', 'unfunded'],
    ['(Less Expired/Released Commitments)', 'released, -'],
    ['+/- Other Unfunded Adjustment', 'released'],
    ['LP % of Fund', 'share'],
    ['Ownership % of Fund', 'share'],
    ['Internal rate of return, since inception', 'irr, to_date'],
    ['Total value to paid-in capital (TVPI)', 'tvpi'],
    ['Total value (NAV + distributions)', 'total_value'],
    ['NAV plus distributions', 'total_value'],
    ['Distributions and net asset value', 'total_value'],
    ['Residual Value to Paid-in Capital (RVPI)', 'rvpi'],
    // names met on real layouts, one for each family
    ['Unrealized loss on investments', 'unrealized, loss'],
    ['Change in unrealized value of investments', 'unrealized'],
    ['Realized gain on sale of investments', 'realized'],
    ['Net appreciation on investments', 'realized_and_unrealized'],
    ['Allocated share of P&L', 'nothing known'],
    ['Share of P&L', 'gain'],
    ['Profit / (loss) allocation', 'gain'],
    ['Foreign exchange gain (loss)', 'other_movement'],
    ['Capital previously called', 'contributions, opening, prior period'],
    ['Commitment paid-in', 'contributions'],
    ['Capital contributions received from the partner during the period', 'contributions, period'],
    ['Unrealized value', 'nothing known'],
    ['Remaining balance', 'nothing known'],
    // what a bracket adds that names nothing
    ['Distributions (including recallable distributions of $0)', 'distributions, with recallable'],
    ['Distributions (including recallable of USD 250,000)', 'distributions, with recallable'],
    ['Contributions (see note 2)', 'contributions'],
    ['Management fees (Note 4)', 'management_fees'],
    ['Management fees (July to December)', 'management_fees, and "July to December"'],
    ['Capital commitment (as amended)', 'commitment, and "as amended"'],
    ['Distributions (net of withholding tax)', 'distributions'],
    // further names of common lines
    ['Long-term capital gains', 'realized'],
    ['Short-term capital gain (loss)', 'realized'],
    ['State withholding tax', 'other_movement'],
    ['Non-resident withholding', 'other_movement'],
    ['Fair value adjustments', 'unrealized'],
    ['GP clawback', 'carried_interest'],
    ['Provision for carried interest', 'carried_interest'],
    ['Fair market value', 'balance, bare'],
    ['Remaining value', 'balance'],
    ['Return of capital distributions', 'distributions_part'],
    ["Partner's percentage", 'share'],
    ['Share of commitments', 'share'],
    ['Commitment balance', 'unclear'],
    ['Audit, tax and legal fees', 'partnership_expenses'],
    ['Organizational and operating expenses', 'partnership_expenses'],
    ['Insurance', 'partnership_expenses'],
    ['Offering costs', 'other_movement'],
    // the whole fund's, by the word before the name
    ['Fund NAV', 'balance, fund'],
    ['Fund size', 'commitment, bare, fund'],
    ['Fund net IRR', 'net_irr, fund'],
    ['Net IRR to LPs', 'net_irr'],
    ['Distributions to LPs', 'distributions'],
    ['Drawn down', 'contributions'],
    ['Total drawn down', 'contributions, total'],
    ['Amount drawn', 'contributions'],
    ['Capital drawn to date', 'contributions, to_date'],
  ])('takes "%s" apart', (text, expected) => {
    expect(said(text)).toBe(expected);
  });

  it.each([
    'Net contributions to escrow',
    'Paid-in Capital to Committed Capital (PiCC)',
    'Total fair value of the current portfolio',
    'Contributions to escrow',
    'Contributions (% of commitment)',
    'Contributions (value per unit)',
    'Contributions (unrealized gain)',
    'Contributions (rebalancing)',
    'Total (see below)',
    'Commitment fee income received from borrowers',
    'Net asset value per unit',
    'Non-recallable',
    'Dear Investor,',
    'Statement of changes',
    '',
  ])('knows no name in "%s"', (text) => {
    expect(readLabel(text, ACCOUNT_WORDS, null).name).toBeNull();
  });

  it.each([
    ['3 Months Ended', 'quarter'],
    ['3 months', 'quarter'],
    ['6 Months Ended', 'year'],
    ['9-Months Ended', 'year'],
    ['9 months', 'year'],
    ['12 Months Ended', 'ltm'],
    ['1 Month Ended', 'month'],
    ['Month', 'month'],
    ['Month ended', 'month'],
  ])('takes "%s" for as long as its number says', (words, when) => {
    expect(said(words)).toBe(`nothing known, ${when}`);
  });

  it.each([
    ['YTD 2026', 'year', 2026],
    ['2025 YTD', 'year', 2025],
    ['QTD 2026', 'quarter', 2026],
    ['2024', null, 2024],
    ['Year to date', 'year', null],
    ['Year to date September 30, 2026', 'year', null],
    ['Contributions 2026', null, null],
    ['Sample Beach Co-Invest 2021', null, null],
  ])('knows the year in "%s" where nothing else is named', (text, when, year) => {
    expect(readLabel(text, ACCOUNT_WORDS, null)).toMatchObject({ name: null, when, year });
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
    ['EBITDA (TTM)', 'ebitda, ltm'],
    ['Total Net Debt (B)', 'net_debt, total'],
    ['Total Enterprise Value (A+B+C)', 'enterprise_value'],
    ['Minority Interests and Other Net Assets (C)', 'minority'],
    ['Fund Ownership %', 'ownership'],
    ['Cash on Hand', 'cash'],
    ['Reported Value', 'fund_fair_value'],
    ['Total Invested (A)', 'fund_cost, total'],
    ['EBITDA margin (%)', 'ebitda_margin'],
    ['EBITDA (pre-IFRS 16)', 'ebitda, and "pre-IFRS 16"'],
    ['Net debt (excluding leases)', 'net_debt, and "excluding leases"'],
    ['Net debt (x EBITDA)', 'nothing known'],
    ['Adj. EBITDA as % of sales', 'adjusted_ebitda_margin'],
    ['Purchases of property, plant and equipment', 'capex'],
    ['Cash at bank', 'cash'],
    ['Concluded enterprise value', 'enterprise_value'],
    ['FD ownership', 'ownership'],
    ['Business enterprise value', 'enterprise_value'],
    ['Total debt, net of cash', 'net_debt, total'],
    ['Net third-party debt', 'net_debt'],
    ['Cash position', 'cash'],
    ['Fully diluted equity value', 'total_equity'],
    ['Total outstanding debt', 'gross_debt, total'],
    ['GP ownership', 'ownership'],
    ['Shareholding', 'ownership'],
    ['Value of fund investment', 'fund_fair_value'],
    ['Net asset value of investment', 'fund_fair_value'],
    ['Cost of fund investment', 'fund_cost'],
    ['Normalised EBITDA', 'adjusted_ebitda'],
    ['Implied EV', 'enterprise_value'],
    ['Purchase of PP&E', 'capex'],
    ['Net turnover', 'revenue'],
  ])('takes "%s" apart', (text, expected) => {
    expect(said(text, COMPANY_WORDS)).toBe(expected);
  });

  it.each(['Gross margin', 'EV / EBITDA', 'Net debt / EBITDA', 'Revenue growth', 'Cost of sales'])(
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
    expect(said('LP Total Net Amount Called / (Distributed)', CALL_WORDS)).toBe('amount, total');
    expect(said('LP Amount (Current Notice)', CALL_WORDS)).toBe('amount');
    expect(said('Capital Call: Investments', CALL_WORDS)).toBe('investments');
    expect(said('Call: Management Fee (inside commitment)', CALL_WORDS)).toBe('management_fees');
    expect(said('Amount due from you on this call', CALL_WORDS)).toBe('amount, ours, this call');
    expect(said('Net amount payable to you', PAYMENT_WORDS)).toBe('amount, ours');
    expect(said('Return of capital', PAYMENT_WORDS)).toBe('return_of_capital');
    expect(said('Distribution: Return of Capital - Cash', PAYMENT_WORDS)).toBe('return_of_capital');
    expect(said('Dist: Tax Withheld', PAYMENT_WORDS)).toBe('withheld');
    expect(said('Amount being distributed', PAYMENT_WORDS)).toBe('amount');
    expect(said('Net amount to be wired', PAYMENT_WORDS)).toBe('amount');
    expect(said('Gross distribution', PAYMENT_WORDS)).toBe('gross');
    expect(said('Management fees netted', PAYMENT_WORDS)).toBe('other');
    expect(said('GP carry', PAYMENT_WORDS)).toBe('carried_interest');
    expect(said('Paydown of credit facility', CALL_WORDS)).toBe('other');
  });

  it.each([
    ['Required contribution', 'amount'],
    ['Total payable', 'amount, total'],
    ['Total funding required', 'amount, total'],
    ['Your portion', 'amount, bare, ours'],
    ['Semi-annual management fee', 'management_fees'],
    ['Q3 2026 management fee', 'management_fees, from 2026-07-01, 2026-09-30'],
    ['Repay line of credit', 'other'],
    ['Bridge facility repayment', 'other'],
    ['Equalization payment', 'other'],
    ['Rebalancing', 'other'],
    ['Catch-up contribution', 'other'],
    ['Catch-up contribution for investments', 'investments'],
    ['Catch-up management fees', 'management_fees'],
    ['True-up of management fees', 'management_fees'],
    ['Equalisation contribution for expenses', 'partnership_expenses'],
    ['Fund operating costs', 'partnership_expenses'],
    ['Unfunded capital commitment post capital call', 'unfunded, after call'],
    ['Percentage of commitment called', 'nothing known'],
    ['Total to be wired', 'amount, total'],
    ['Total requested', 'amount, total'],
    ['Total due by July 15, 2026', 'amount, total, 2026-07-15'],
    ['Amount payable on or before July 15, 2026', 'amount, 2026-07-15'],
    ['Net due from investor', 'amount'],
    ['Net payable', 'amount'],
    ['Total capital due', 'amount, total'],
    ['Contribution for management fees', 'management_fees'],
    ['Remaining undrawn after this drawdown', 'unfunded, after call'],
    ['Remaining after this call', 'unfunded, after call'],
    ['Left to call', 'unfunded'],
    ['Called so far', 'contributions, to_date'],
    ['Already called', 'contributions, before call'],
    ['Now called', 'contributions, this call'],
    ['Called with this notice', 'contributions, this call'],
  ])('knows "%s" on a call', (text, expected) => {
    expect(said(text, CALL_WORDS)).toBe(expected);
  });

  it.each([
    ['Net cash to be distributed', 'amount'],
    ['Net amount', 'amount'],
    ['LT capital gain', 'realized_gain'],
    ['Section 1231 gain', 'realized_gain'],
    ['Qualified dividends', 'income'],
    ['Rental income', 'income'],
    ['Return of management fees', 'return_of_capital'],
    ['Tax withholding', 'withheld'],
    ['Blocker taxes', 'withheld'],
    ['GP carried interest', 'carried_interest'],
    ['Escrow holdback', 'other'],
    ['Recapitalization proceeds', 'gross'],
    ['Amount added to unfunded commitment', 'recallable'],
    ['Increase in unfunded commitment', 'impact'],
    ['Adjusted unfunded commitment', 'unfunded'],
    ['Repayment of capital', 'return_of_capital'],
    ['Repayment of acquisition cost', 'return_of_capital'],
    ['Withheld taxes', 'withheld'],
    ['Of which may be recalled', 'recallable'],
    ['Added to remaining commitment', 'recallable'],
    ['Preferred return', 'nothing known'],
  ])('knows "%s" on a payment', (text, expected) => {
    expect(said(text, PAYMENT_WORDS)).toBe(expected);
  });

  it.each([
    ['Return of capital: sale of Sample Tide Energy', 'return_of_capital'],
    ['Return of capital - Sample Tide Energy', 'return_of_capital'],
    ['Return of capital from Sample Tide Energy, Inc.', 'return_of_capital'],
    ['Realized gain on sale of Sample Tide Energy', 'realized_gain'],
    ['Sample Tide Energy: realized gain', 'realized_gain'],
    ['Dividend from Trial Cedar Holdings', 'income'],
    ['Interest income (Trial Cedar Holdings)', 'income'],
    ['Return of capital (recallable)', 'return_of_capital, with recallable'],
    ['Return of capital - non-recallable', 'return_of_capital, without recallable'],
    ['Realized gain - recallable', 'realized_gain, with recallable'],
    ['Distributions to date - return of capital', 'nothing known'],
    ['Sample Tide Energy', 'nothing known'],
  ])('knows the part of a payment in "%s"', (text, expected) => {
    expect(said(text, PAYMENT_WORDS)).toBe(expected);
  });

  it.each([
    ['Investment: Trial Cedar Holdings', 'investments'],
    ['Investments - follow-on in Trial Cedar Holdings', 'investments'],
    ['Purchase of Trial Cedar Holdings', 'investments'],
    ['Trial Cedar Holdings - follow-on investment', 'investments'],
    ['Management fees for the third quarter', 'management_fees'],
    ['Partnership expenses: audit and tax', 'partnership_expenses'],
    ['Partnership expenses (outside commitment)', 'partnership_expenses'],
    ['Remaining commitment for investments', 'nothing known'],
  ])('knows the part of a call in "%s"', (text, expected) => {
    expect(said(text, CALL_WORDS)).toBe(expected);
  });

  it('leaves a statement\u2019s own lines to their whole names', () => {
    expect(said('Capital contributions: Trial Cedar Holdings')).toBe('nothing known');
  });

  it('knows a balance before the notice from the same balance after it', () => {
    expect(said('LP Unfunded Balance (Prior to Current Notice)')).toBe('unfunded, before call');
    expect(said('LP Unfunded Balance (Including Current Notice)')).toBe('unfunded, after call');
    expect(said('Contributed before this call')).toBe('contributions, before call');
    expect(said('Unfunded commitment (not including this call)')).toBe('unfunded, before call');
    expect(said('Unfunded commitment before giving effect to this call')).toBe(
      'unfunded, before call',
    );
    expect(said('Unfunded commitment net of this drawdown')).toBe('unfunded, after call');
    const called = 'Capital contributions called to date, including this call';
    expect(said(called)).toBe('contributions, to_date, after call');
    expect(said(called, CALL_WORDS)).toBe('amount, to_date, after call');
    expect(said('Available for future drawdowns after this call', CALL_WORDS)).toBe(
      'unfunded, after call',
    );
    expect(said('Unfunded commitment following this capital call')).toBe('unfunded, after call');
  });
});

describe('vocabularyOf', () => {
  it('refuses a name that stands for two things', () => {
    expect(() => vocabularyOf({ amount: ['due'], other: ['Due'] })).toThrow(/names both/);
  });
});
