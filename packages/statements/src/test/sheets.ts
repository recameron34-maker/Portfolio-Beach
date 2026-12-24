import type { BookGrid } from '@pb/validation';
import { gridOf } from './papers.js';

/*
 * Made-up sheets of a workbook that are laid out as papers, each as another house sends them, and
 * lists that are none. Every name and figure in them is invented.
 */

const FUND = 'Example Growth Partners III, L.P.';
const OURS = 'Sample Beach Co-Invest I, L.P.';
const OURS_TOO = 'Sample Beach Co-Invest II, L.P.';

/** Statements of six houses, and one kept as text. */
export const STATEMENT_SHEETS = {
  /** An administrator: three periods across, amounts in the format of dollars. */
  administrator: (): BookGrid =>
    gridOf('PCAP Q2 2026', [
      [FUND],
      ['Statement of Partner’s Capital'],
      ['For the quarter ended June 30, 2026'],
      ['Investor:', OURS],
      [],
      ['', 'Quarter to date', 'Year to date', 'Inception to date'],
      ['Beginning capital', '#18250000|$', '#16900000|$', '#0|$'],
      ['Capital contributions', '#1750000|$', '#3000000|$', '#19500000|$'],
      ['Distributions', '#-800000|$', '#-1250000|$', '#-4300000|$'],
      ['Management fees', '#-75000|$', '#-150000|$', '#-1200000|$'],
      ['Net realized gain', '#310000|$', '#500000|$', '#2100000|$'],
      ['Net unrealized gain', '#615000|$', '#1050000|$', '#3950000|$'],
      ['Ending capital', '#20050000|$', '#20050000|$', '#20050000|$'],
      [],
      ['Total commitment', '#25000000|$'],
      ['Unfunded commitment', '#5500000|$'],
    ]),
  /** The industry’s own form: headings merged over the periods, months without a day. */
  form: (): BookGrid =>
    gridOf('Reporting Template', [
      ['Capital Account Statement', '<', '<', '<'],
      ['Example Meadow Growth Fund V, L.P.', '<', '<', '<'],
      ['', `${OURS}’s allocation`, '<', '<'],
      ['', 'QTD', 'YTD', 'Since inception'],
      ['', '@2026-04-01|month', '@2026-01-01|month', '@2021-01-01|month'],
      ['', '@2026-06-01|month', '@2026-06-01|month', '@2026-06-01|month'],
      ['Beginning NAV', '#4000000', '#3700000', '#0'],
      ['Contributions', '#500000', '#900000', '#4200000'],
      ['Distributions', '#-100000', '#-200000', '#-600000'],
      ['Total net gain (loss)', '#150000', '#150000', '#950000'],
      ['Ending NAV', '#4550000', '#4550000', '#4550000'],
    ]),
  /** A letter: words over the whole width, a label in the first column and its amount in the last. */
  letter: (): BookGrid =>
    gridOf('Sheet1', [
      ['Trial Harbor Capital Partners II, L.P.\nCapital Account Statement'],
      ['Dear Investor, please find below your account as of June 30, 2026.'],
      ['Partner', '', '', OURS],
      [],
      ['Opening balance', '', '', '#4000000|€'],
      ['Drawdowns', '', '', '#500000|€'],
      ['Distributions', '', '', '#100000|€'],
      ['Net result for the period', '', '', '#150000|€'],
      ['Closing balance', '', '', '#4550000|€'],
    ]),
  /** Amounts that a format shows in thousands, which the cells hold in full. */
  shownInThousands: (): BookGrid =>
    gridOf('Statement', [
      ['Sample Quarry Credit Fund II, L.P.'],
      ['Partner Capital Statement'],
      ['As of', '@2026-06-30'],
      ['Limited partner', OURS],
      ['(in thousands of US dollars)'],
      [],
      ['Opening capital', '#6120000|k'],
      ['Contributions', '#480000|k'],
      ['Distributions', '#-225000|k'],
      ['Net gain', '#60000|k'],
      ['Closing capital', '#6435000|k'],
      ['Commitment', '#9000000|k'],
      ['Remaining commitment', '#2150000|k'],
    ]),
  /** The figures of the period beside those since inception, each with its own labels. */
  sideBySide: (): BookGrid =>
    gridOf('LP Statement', [
      ['Sample Cove Opportunities Fund, L.P.'],
      ['Investor Capital Statement', '', '', '', 'June 30, 2026'],
      [OURS],
      [],
      ['Capital account', '', '', 'Commitment'],
      ['Balance, March 31, 2026', '#3000000', '', 'Commitment', '#5000000'],
      ['Contributions', '#400000', '', 'Paid in to date', '#3600000'],
      ['Distributions', '#-250000', '', 'Distributed to date', '#900000'],
      ['Net gain', '#110000', '', 'Unfunded', '#1400000'],
      ['Balance, June 30, 2026', '#3260000'],
    ]),
  /** Several of our accounts across, and what they come to. */
  accountsAcross: (): BookGrid =>
    gridOf('Capital accounts', [
      [FUND],
      ['Capital Account Statements'],
      ['Quarter ended June 30, 2026'],
      [],
      ['', OURS, OURS_TOO, 'Total'],
      ['Opening balance', '#2000000', '#3000000', '#5000000'],
      ['Contributions', '#100000', '#150000', '#250000'],
      ['Distributions', '#0', '#0', '#0'],
      ['Net gain', '#40000', '#60000', '#100000'],
      ['Closing balance', '#2140000', '#3210000', '#5350000'],
    ]),
  /** A file kept as text has no formats and no days of its own. */
  asText: (): BookGrid =>
    gridOf('statement-q2', [
      ['Example Lantern Secondaries Fund, L.P.', ''],
      ['Capital Account Statement', ''],
      ['Investor', OURS],
      ['Period end', '30 June 2026'],
      ['Currency', 'GBP'],
      ['Opening balance', '7,400,000.00'],
      ['Contributions', '200,000.00'],
      ['Distributions', '(350,000.00)'],
      ['Net gain', '180,000.00'],
      ['Closing balance', '7,430,000.00'],
    ]),
} as const;

/** The notices of three houses. */
export const NOTICE_SHEETS = {
  call: (): BookGrid =>
    gridOf('Notice', [
      ['CAPITAL CALL NOTICE'],
      ['Fund', FUND],
      ['Limited partner', OURS],
      ['Notice date', '@2026-06-22'],
      ['Due date', '@2026-07-07'],
      [],
      ['Investments', '#1100000|$'],
      ['Management fees', '#150000|$'],
      ['Total amount due', '#1250000|$'],
      ['Unfunded commitment after this call', '#4250000|$'],
    ]),
  distribution: (): BookGrid =>
    gridOf('Sheet1', [
      ['Sample Oak Buyout Fund IV, L.P.'],
      ['Distribution Notice'],
      ['To:', OURS],
      ['Payment date:', '@2026-05-29'],
      [],
      ['', 'Amount'],
      ['Return of capital', '#600000|$'],
      ['Realized gain', '#250000|$'],
      ['Total distribution', '#850000|$'],
    ]),
  /** What each partner is asked for, ours among them. */
  allPartners: (): BookGrid =>
    gridOf('Call 7', [
      ['Capital Call Notice'],
      ['Fund:', FUND],
      ['Notice date:', '@2026-06-22'],
      ['Due date:', '@2026-07-07'],
      [],
      ['Partner', 'Commitment', 'Amount due'],
      ['Example Pension Plan', '#50000000|$', '#2500000|$'],
      [OURS, '#25000000|$', '#1250000|$'],
      ['Trial Endowment', '#10000000|$', '#500000|$'],
      ['Total', '#85000000|$', '#4250000|$'],
    ]),
} as const;

/** Sheets with a row for each record, which the reader of tables reads. */
export const LIST_SHEETS = {
  /** What each fund says of our account. */
  oneRowEach: (): BookGrid =>
    gridOf('Capital account statements', [
      ['Capital Account Statements'],
      ['Fund', 'Vehicle', 'As of', 'Opening balance', 'Contributions', 'Closing balance'],
      [FUND, OURS, '@2026-06-30', '#18250000', '#1750000', '#20050000'],
      ['Sample Oak Buyout Fund IV, L.P.', OURS, '@2026-06-30', '#10300000', '#750000', '#10990000'],
    ]),
  /** One account over the quarters. */
  overQuarters: (): BookGrid =>
    gridOf('Capital account', [
      ['Capital account statement'],
      [FUND],
      [OURS],
      ['Period end', 'Opening balance', 'Contributions', 'Distributions', 'Closing balance'],
      ['@2025-12-31', '#16000000', '#900000', '#0', '#16900000'],
      ['@2026-03-31', '#16900000', '#1350000', '#0', '#18250000'],
      ['@2026-06-30', '#18250000', '#1800000', '#0', '#20050000'],
    ]),
  /** A ledger of what was called and paid. */
  ledger: (): BookGrid =>
    gridOf('Capital calls', [
      ['Capital Call Notices'],
      ['Date', 'Fund', 'Vehicle', 'Type', 'Amount'],
      ['@2026-03-15', FUND, OURS, 'Capital call', '#1350000'],
      ['@2026-06-22', FUND, OURS, 'Capital call', '#1800000'],
    ]),
  /** The clients of one of our vehicles. */
  clients: (): BookGrid =>
    gridOf('Clients', [
      ['Partner capital accounts'],
      [OURS],
      ['Client', 'Commitment', 'Contributions', 'Distributions'],
      ['Example Pension Plan', '#10000000', '#7000000', '#1200000'],
      ['Trial Endowment', '#5000000', '#3500000', '#600000'],
    ]),
} as const;
