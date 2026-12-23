import type { BookKindSpec } from '@pb/validation';

/*
 * What each kind of paper is read for: one list, with the words a person sees beside each figure
 * and the field of the record it fills. The page that shows a reading, the record that keeps it
 * and the reader itself all go by this list. For the two papers the review page knows already the
 * keys, the labels and the kinds are those of `config/extraction_schema.json`, and a test holds
 * them together.
 */

export type PaperKind =
  'capital_account' | 'capital_call' | 'distribution' | 'company_report' | 'fund_report';

export type FigureKind = 'date' | 'money' | 'percent' | 'multiple' | 'count';

export interface PaperFigure {
  key: string;
  label: string;
  kind: FigureKind;
  /** The field of the team's own record it fills, or null when the record keeps no such figure. */
  record: { kind: BookKindSpec['kind']; field: string } | null;
}

/** The schemas of `config/extraction_schema.json`: what the two extraction prompts ask for. */
export type SchemaId = 'capital_account_statement' | 'quarterly_financials';

export interface PaperKindSpec {
  kind: PaperKind;
  label: string;
  /** The schema that asks for this kind, and the figures it asks for, when there is one. */
  schema: { id: SchemaId; keys: readonly string[] } | null;
  figures: readonly PaperFigure[];
}

const figure = (
  key: string,
  label: string,
  kind: FigureKind,
  record: PaperFigure['record'] = null,
): PaperFigure => ({ key, label, kind, record });
const into =
  (kind: BookKindSpec['kind']) =>
  (field: string): PaperFigure['record'] => ({ kind, field });

const statement = into('statement');
const notice = into('notice');
const quarter = into('quarter');
const held = into('fund_holding');

/** What the schema of a statement asks for. */
const STATEMENT: readonly PaperFigure[] = [
  figure('period_end', 'Period end', 'date', statement('asOf')),
  figure('total_commitment', 'Total commitment', 'money', statement('committed')),
  figure('contributions_to_date', 'Contributions to date', 'money', statement('paidIn')),
  figure('distributions_to_date', 'Distributions to date', 'money', statement('distributions')),
  figure('unfunded_commitment', 'Unfunded commitment', 'money', statement('unfunded')),
  figure('beginning_capital_balance', 'Beginning capital balance', 'money', statement('opening')),
  figure(
    'contributions_in_period',
    'Contributions in the period',
    'money',
    statement('contributionsInPeriod'),
  ),
  figure(
    'distributions_in_period',
    'Distributions in the period',
    'money',
    statement('distributionsInPeriod'),
  ),
  figure('net_gain_loss', 'Net gain or loss', 'money', statement('gainInPeriod')),
  figure('ending_capital_balance', 'Ending capital balance', 'money', statement('value')),
  figure('investor_share_pct', 'Our share of the vehicle', 'percent'),
];

/** What the schema of a company's report asks for: all the reader looks for. */
const COMPANY: readonly PaperFigure[] = [
  figure('period_end', 'Period end', 'date', quarter('periodEnd')),
  figure('revenue_ltm', 'Revenue LTM', 'money', quarter('revenueLtm')),
  figure('ebitda_ltm', 'EBITDA LTM', 'money', quarter('ebitdaLtm')),
  figure('revenue_ltm_prior_year', 'Revenue LTM prior year', 'money'),
  figure('ebitda_ltm_prior_year', 'EBITDA LTM prior year', 'money'),
  figure('enterprise_value', 'Enterprise value', 'money', quarter('ev')),
  figure('net_debt', 'Net debt', 'money', quarter('netDebt')),
  figure('cash', 'Cash', 'money', quarter('cash')),
  figure('total_equity', 'Total equity', 'money', quarter('totalEquity')),
  figure('gross_debt', 'Gross debt', 'money'),
  figure('capex_ltm', 'Capex LTM', 'money'),
  figure('sponsor_ownership_pct', 'Sponsor ownership', 'percent'),
  figure('fund_fair_value', 'Fund fair value', 'money'),
  figure('fund_cost', 'Fund cost', 'money'),
  figure('headcount', 'Headcount', 'count'),
];

const keysOf = (figures: readonly PaperFigure[]): string[] => figures.map(({ key }) => key);

export const PAPER_KINDS: Readonly<Record<PaperKind, PaperKindSpec>> = {
  capital_account: {
    kind: 'capital_account',
    label: 'Capital account statement',
    schema: { id: 'capital_account_statement', keys: keysOf(STATEMENT) },
    figures: [
      ...STATEMENT,
      figure('period_start', 'Period start', 'date', statement('periodStart')),
      figure(
        'fees_in_period',
        'Fees and expenses in the period',
        'money',
        statement('feesInPeriod'),
      ),
      figure('management_fees', 'Management fees in the period', 'money'),
      figure('partnership_expenses', 'Partnership expenses in the period', 'money'),
      figure('investment_income', 'Investment income in the period', 'money'),
      figure('realized_gain', 'Realized gain or loss in the period', 'money'),
      figure('unrealized_gain', 'Unrealized gain or loss in the period', 'money'),
      figure('carried_interest', 'Carried interest in the period', 'money'),
      figure(
        'recallable_to_date',
        'Recallable distributions to date',
        'money',
        statement('recallable'),
      ),
      figure('net_irr', 'Net IRR', 'percent', statement('statedIrr')),
      figure('tvpi', 'Net multiple (TVPI)', 'multiple', statement('statedMultiple')),
      figure('dpi', 'DPI', 'multiple'),
      figure('rvpi', 'RVPI', 'multiple'),
    ],
  },
  capital_call: {
    kind: 'capital_call',
    label: 'Capital call notice',
    schema: null,
    figures: [
      figure('notice_date', 'Notice date', 'date', notice('issueDate')),
      figure('due_date', 'Due date', 'date', notice('dueDate')),
      figure('amount', 'Amount called', 'money', notice('amount')),
      figure('investments', 'For investments', 'money'),
      figure('management_fees', 'For management fees', 'money'),
      figure('partnership_expenses', 'For partnership expenses', 'money'),
      figure('other', 'For other purposes', 'money'),
      figure('total_commitment', 'Total commitment', 'money'),
      figure('cumulative_called', 'Called to date, with this call', 'money'),
      figure('remaining_commitment', 'Remaining commitment after this call', 'money'),
      figure('recallable', 'Recallable distributions', 'money'),
    ],
  },
  distribution: {
    kind: 'distribution',
    label: 'Distribution notice',
    schema: null,
    figures: [
      figure('notice_date', 'Notice date', 'date', notice('issueDate')),
      figure('due_date', 'Payment date', 'date', notice('dueDate')),
      figure('amount', 'Amount paid', 'money', notice('amount')),
      figure('return_of_capital', 'Return of capital', 'money'),
      figure('realized_gain', 'Realized gain', 'money'),
      figure('income', 'Income', 'money'),
      figure('other', 'Other proceeds', 'money'),
      figure('withheld', 'Tax withheld', 'money'),
      figure('carried_interest', 'Carried interest withheld', 'money'),
      figure('total_commitment', 'Total commitment', 'money'),
      figure('cumulative_distributed', 'Distributed to date, with this payment', 'money'),
      figure('remaining_commitment', 'Remaining commitment after this payment', 'money'),
      figure('recallable', 'Recallable part', 'money'),
    ],
  },
  company_report: {
    kind: 'company_report',
    label: 'Quarterly report on a company',
    schema: { id: 'quarterly_financials', keys: keysOf(COMPANY) },
    figures: COMPANY,
  },
  fund_report: {
    kind: 'fund_report',
    label: 'Quarterly report on a fund',
    schema: null,
    figures: [
      figure('period_end', 'Period end', 'date', held('asOf')),
      figure('net_asset_value', 'Net asset value', 'money'),
      figure('total_commitments', 'Total commitments', 'money'),
      figure('called_to_date', 'Called to date', 'money'),
      figure('distributed_to_date', 'Distributed to date', 'money'),
      figure('unfunded', 'Unfunded commitments', 'money'),
      figure('net_irr', 'Net IRR', 'percent'),
      figure('gross_irr', 'Gross IRR', 'percent'),
      figure('tvpi', 'Net multiple (TVPI)', 'multiple'),
      figure('dpi', 'DPI', 'multiple'),
      figure('rvpi', 'RVPI', 'multiple'),
    ],
  },
};
