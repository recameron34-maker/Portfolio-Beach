import { describe, expect, it } from 'vitest';
import type { BookKind } from '@pb/contracts';
import { fieldOfHeading, fieldsOfHeading, knownHeading, readHeading } from './headings.js';

/* Headings of more words than the lists have (decision 0041, D7). */

const told = (kind: BookKind, text: string): string => {
  const [first] = fieldsOfHeading(kind, readHeading(text));
  if (first === undefined) return 'not known';
  return first.field === null
    ? `left out: ${first.reason ?? ''}`
    : `${first.field} ${first.strength}`;
};
/** Reads "what it is: heading | heading" lines, and gives every heading that is read as something else. */
const wrong = (kind: BookKind, lines: string): string[] =>
  lines
    .trim()
    .split('\n')
    .flatMap((line) => {
      const [want = '', heads = ''] = line.split(/: (.*)/);
      return heads
        .split(' | ')
        .map((head) => `${head}: ${told(kind, head)}`)
        .filter((said, i) => said !== `${heads.split(' | ')[i] ?? ''}: ${want.trim()}`);
    });

describe('a heading of more words than the lists have', () => {
  it('is the figure it names, with the words that say which reading of it', () => {
    expect(
      wrong(
        'holding',
        `
value strong: Unrealized FMV | Remaining Fair Value | Ending FMV | End. FMV | Residual NAV | FMV of Investment | Position Value | Fair Value at Quarter End | Unrealized Market Value
value weak: Unrealized | Total Unrealized | GP Mark | GP FMV | Fair Value (net) | Gross Fair Value | Implied Value | Carry Value | Asset Value | Book Value | Net Carrying Value
cost strong: Residual Cost | Cost at Quarter End | Current Investment Cost | Net Investment | Current Invested Capital
cost weak: Equity Cost | GP Cost | Basis | Cost / Invested Capital
paidIn strong: Capital Deployed | Deployed | Deployed Capital | Funded Equity | LP Contributions | Capital Calls to Date
paidIn weak: Net Contributions | Gross Invested Capital | Check Size | Equity Check | Investment Size | Equity Investment
distributions strong: LTD Distributions | Cumulative LP Distributions
distributions weak: Net Distributions | Cash Proceeds | Realized Gross Proceeds
unfunded strong: Ending Unfunded | LP Unfunded
unfunded weak: Net Unfunded | Unfunded Equity | Remaining Equity Commitment
committed strong: Commit. | LP Commitment | Equity Commitment | Committed Equity
committed weak: Approved Commitment | Revised Commitment | Approved Amount
statedMultiple strong: Investment MOIC | SI TVPI
statedMultiple weak: Deal MOIC | Fund TVPI
statedIrr strong: SI IRR | LTD IRR | XIRR | SI Net IRR | Position IRR
statedIrr weak: Deal IRR | Gross Deal IRR | Unlevered IRR
ownership strong: Vehicle Ownership | Current Ownership | Our % | FD %
ownership weak: Fund Ownership | Pro Rata %
asOf strong: Last Valuation Date | Valuation As Of | Data Date | Pricing Date | Last NAV Date | NAV as of | Last Statement Date
entryDate strong: Acq. Date | Investment Close Date
note strong: Status Update | Key Updates | Recent Developments | Highlights | Investment Update | Additional Notes
`,
      ),
    ).toEqual([]);
    expect(
      wrong(
        'commitment',
        `
value strong: Remaining NAV | Unrealized NAV
value weak: GP NAV | Net NAV | Rolled NAV | Roll-forward NAV | Est. NAV
paidIn strong: Drawn Down | Drawn-Down | ITD Capital Calls | LTD Contributions | Capital Calls
paidIn weak: Net Contributions | Cash Contributions
unfunded strong: Available for Drawdown | Remaining to be Called
commitmentDate strong: Commit Date | Commitment Closing Date
vintage strong: Vint.
`,
      ),
    ).toEqual([]);
    expect(
      wrong(
        'quarter',
        `
revenueLtm strong: Trailing Twelve Month Revenue | LTM PF Revenue | LTM Pro Forma Revenue | Adj. Revenue LTM | Rolling 12 Month Revenue
ebitdaLtm strong: LTM Normalized EBITDA | Trailing Twelve Month EBITDA
ebitdaLtm weak: LTM Covenant EBITDA | LTM Mgmt EBITDA | LTM Credit Agreement EBITDA
ev strong: Enterprise Value (EV) | EV at Quarter End
ev weak: GP EV | Marked EV
netDebt strong: Net debt (LTM) | Total Debt (net of cash) | Company Net Debt | Ending Net Debt | Debt, net of cash
cash strong: Balance Sheet Cash | B/S Cash | Cash on Balance Sheet | Company Cash
cash weak: Unrestricted Cash
totalEquity strong: Company Equity Value
periodEnd strong: LTM as of | LTM Period | LTM End | Financial Period
commentary strong: Operational Update | Recent Developments | Performance Summary | Key Updates | Narrative
`,
      ),
    ).toEqual([]);
    expect(
      wrong(
        'statement',
        `
opening strong: Beginning FMV | Beginning Fair Value | Beginning Partners' Capital | BoQ NAV | Opening Capital Account Balance
value strong: Ending Capital Account Balance | Ending FMV | Ending Fair Value | Partners' Capital, End of Period | EoQ NAV | Closing Capital Balance | Ending Bal. | Ending Market Value | Current Quarter NAV
unfunded strong: Unfunded Commitment (End of Period) | Unfunded, End of Period
contributionsInPeriod weak: Net Contributions
feesInPeriod strong: Total Fees | Fund Expenses | Other Expenses | Operating Expenses | Professional Fees | Admin Fees | Organizational Costs
feesInPeriod weak: Net Management Fees | Management Fees, net | Management Fees (net of offsets)
gainInPeriod strong: Realized Gain | Net Realized Gain/(Loss) | Net Change in Unrealized Appreciation | Net Investment Income (Loss) | P&L
`,
      ),
    ).toEqual([]);
    expect(
      wrong(
        'deal',
        `
targetCommitment strong: Potential Investment | Proposed Check | Proposed Check Size | Est. Commitment | Expected Check Size | Requested Amount | Max Check
targetCommitment weak: Equity Need | Equity Available | Co-Invest Opportunity ($mm)
receivedDate strong: Date Reviewed | Initial Contact | Date Opened | Teaser Date
source strong: Sourcing | Origination Source | Source Type | Sourcing Channel | How Sourced | Sell-Side Advisor
name strong: Deal Title | Pipeline Deal
name weak: Deal/Company
`,
      ),
    ).toEqual([]);
    expect(
      wrong(
        'cash_flow',
        `
date strong: Cash Date | Settle Date | Pmt Date | Booking Date | Accounting Date | GL Date
date weak: Entry Date
amount strong: Cash | Total Amount | Wire Amount | Settled Amount | Principal Amount | Cash Movement
contribution strong: Total Contributions | Capital Drawn | LP Contributions | Contributed | Amount Contributed | Total Capital Called | Capital In
contribution weak: Net Contributions
distribution strong: Total Distributions | Cash Received | Exit Proceeds | Capital Out | Total Distributed
distribution weak: Net Distributions | Returns | Sales | Receipts
flowType strong: Call/Dist | C/D | Contribution / Distribution | Classification | In / Out | Direction
`,
      ),
    ).toEqual([]);
  });

  it('says one thing twice, or two things', () => {
    const cases: [BookKind, string, string][] = [
      ['holding', 'NAV / Fair Value', 'value strong'],
      ['holding', 'Fair Value (NAV)', 'value strong'],
      ['holding', 'Company / Issuer', 'company strong'],
      ['holding', 'Comments / Notes', 'note strong'],
      ['holding', 'Called / Drawn', 'paidIn strong'],
      ['holding', 'Company (DBA)', 'company weak'],
      ['commitment', 'Fund / Partnership', 'fund strong'],
      ['deal', 'Deal / Project', 'name strong'],
      ['deal', 'Source / Referral', 'source strong'],
      // A column cannot be two figures at once, and a ratio of two is neither.
      ['holding', 'Cost / FMV', 'left out: it is worked out from other figures'],
      ['holding', 'Realized / Unrealized', 'not known'],
      ['holding', 'NAV / Unit', 'not known'],
      ['commitment', 'NAV / Commitment', 'not known'],
      ['holding', 'DPI / RVPI', 'left out: it is worked out from other figures'],
    ];
    for (const [kind, text, expected] of cases) expect(told(kind, text), text).toBe(expected);
  });

  it('is read past a footnote mark and past words of how a figure was checked', () => {
    const cases: [BookKind, string, string][] = [
      ['holding', 'Fair Value (1)', 'value strong'],
      ['holding', 'Fair Value [2]', 'value strong'],
      ['holding', 'Fair Value*', 'value strong'],
      ['holding', 'Fair Value\u00b2', 'value strong'],
      ['holding', 'Cost (a)', 'cost strong'],
      ['holding', 'NAV (unaudited)', 'value strong'],
      ['holding', 'Our Mark', 'value strong'],
      ['holding', 'GAAP Cost', 'cost strong'],
      ['holding', 'Cost ($000s omitted)', 'cost strong'],
      ['holding', 'Fair Value ($ in thousands, unaudited)', 'value strong'],
      ['holding', 'Our Ownership', 'ownership strong'],
      ['holding', 'Our fund', 'vehicle strong'],
      ['holding', 'Total value (unaudited)', 'left out: it is worked out from other figures'],
      // A lone number behind a figure is a footnote whose mark was lost; behind a fund it is its name.
      ['holding', 'Fair Value 1', 'value weak'],
      ['holding', 'Fund 1', 'not known'],
      ['contact', 'Email 1', 'email strong'],
    ];
    for (const [kind, text, expected] of cases) expect(told(kind, text), text).toBe(expected);
    expect(readHeading('Cost ($ in thousands, rounded)').unit).toBe('1000');
  });

  it('is one to check where it says what is counted in or left out', () => {
    const cases: [BookKind, string, string][] = [
      ['holding', 'Cost incl. Fees', 'cost weak'],
      ['holding', 'Cost (net of ROC)', 'cost weak'],
      ['commitment', 'Contributions (inc. fees)', 'paidIn weak'],
      ['commitment', 'Paid In (excluding recallable)', 'paidIn weak'],
      ['commitment', 'Unfunded (incl. recallable)', 'unfunded weak'],
      ['holding', 'NAV net of carry', 'value weak'],
      ['holding', 'IRR (before fees)', 'statedIrr weak'],
      ['quarter', 'EBITDA (excl. one-offs)', 'ebitdaLtm weak'],
    ];
    for (const [kind, text, expected] of cases) expect(told(kind, text), text).toBe(expected);
  });

  it('is not the figure when a word of it says that it is another', () => {
    const others = `
NAV per Share | NAV / Share | Cost per Unit | Price per Share | GP Commitment | Fund Size | Deal Costs | Transaction Costs | Commitment Fee | Enterprise Value | EV | Cost of Debt | Tax Cost | Debt | Entry Multiple | Exit Multiple | Deal Multiple | Company Multiple | Purchase Price | Exit Value | Projected Exit Value | Base Case Value | Expected Value | Value Driver | Fair Value Hierarchy | FV Level | Unrealized Proceeds | Remaining Proceeds | Fee Contributions | Sponsor Ownership | GP Ownership | Management Ownership | Hurdle IRR | IRR Rank | Follow-on Reserves | Return of Capital | Equity Value | Tax Basis | Total Fund NAV | GP Contributions
`;
    for (const text of others.trim().split(' | '))
      expect(fieldOfHeading('holding', readHeading(text))?.field ?? null, text).toBeNull();
    // What is worked out stays so with a word more, and a share of a figure is worked out too.
    for (const text of [
      'Net Total Value',
      'Gross DPI',
      'Unrealized MOIC',
      'Net Unrealized Gain',
      'FMV % of Total',
      'Cost %',
      '% of Total NAV',
      'Unfunded %',
    ])
      expect(told('holding', text), text).toBe('left out: it is worked out from other figures');
    for (const text of ['Target IRR', 'Underwritten MOIC', 'Base Case IRR', 'Expected Proceeds'])
      expect(told('holding', text), text).toBe(
        'left out: it is a forecast, not a figure on record',
      );
  });

  it.each(['holding', 'commitment', 'statement', 'client_commitment'] as const)(
    'is not what we have promised where it is what all partners of the fund have: %s',
    (kind) => {
      for (const head of ['Total Fund Commitments', 'Aggregate Commitments', 'Fund Size'])
        expect(told(kind, head), head).toBe(
          'left out: it is the size of the whole fund, not our part of it',
        );
    },
  );

  it('is no misspelling of a word that begins another way', () => {
    expect(told('holding', 'Unrealized Proceeds')).toBe('not known');
    expect(told('holding', 'Unrelized Value')).toBe('value near');
    expect(told('holding', 'Fairvalue')).toBe('value near');
  });

  it('counts as a heading when the table is looked for', () => {
    for (const text of ['Unrealized FMV', 'NAV (unaudited)', 'Fund / Partnership', 'GP EV'])
      expect(knownHeading(readHeading(text)), text).not.toBeNull();
    for (const text of ['Trial Cedar Holdings', 'Sample Beach Co-Invest I', 'New chief executive'])
      expect(knownHeading(readHeading(text)), text).toBeNull();
  });
});

describe('an amount that moved in one period', () => {
  it('is not the total to date', () => {
    const reason =
      'left out: it is what moved in one period, and the record keeps the total to date';
    for (const text of [
      'Distributions in the quarter',
      'Distributions this quarter',
      'Quarterly Distributions',
      'QTD Contributions',
      'YTD Contributions',
      'Latest Distribution',
      'Last Distribution',
      'Total Distributions this quarter',
    ]) {
      expect(told('commitment', text), text).toBe(reason);
      expect(told('holding', text), text).toBe(reason);
    }
    expect(told('holding', 'Current Distributions')).toBe('distributions weak');
    expect(told('holding', 'Q3 2026 Distributions')).toBe('distributions weak');
    expect(told('holding', 'Distributions to date (Q3 2026)')).toBe('distributions strong');
    expect(told('holding', 'Distributions as of quarter end')).toBe('distributions strong');
    expect(told('holding', 'Distributions as of 9/30/2026')).toBe('distributions strong');
    expect(told('statement', 'Distributions this quarter')).toBe('distributionsInPeriod strong');
  });
});
