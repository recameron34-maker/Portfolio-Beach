import type { BookKind } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, rowLines, saidLines, sheetOf } from './fixtures.js';
import { OTHER_LIST } from './other-lists.js';
import type { BookFileReading } from './reading.js';

/*
 * A team keeps more lists that hold no record of the book than lists that do. "Company, Sponsor,
 * Document, Due" became deals, "Company, Facility, Drawn" what we had paid in, and the initials
 * under "Owner" vehicles. Such a list is left out and called what it is.
 */

/** A sheet as it is drawn: what it is, the name of its tab, its lines, and the name of its file. */
type Drawn = readonly [is: string, tab: string, lines: string, file?: string];

const read = (tab: string, lines: string, file?: string): BookFileReading =>
  readSheets(drawnSheet(tab, `\n${lines.trim()}\n`), [], file ?? 'Sample file.xlsx');

const OTHER: readonly Drawn[] = [
  // The accounts of a whole vehicle, its bank and what it borrows.
  [
    'a statement of accounts',
    'BS',
    `Sample Beach Co-Invest II, L.P. | |
Statement of Assets, Liabilities and Partners' Capital | |
 | 2026-09-30 | 2025-12-31
Investments, at fair value | 127,750,000 | 120,297,665
Cash | 1,204,330 | 2,410,220
Accrued expenses | (142,600) | (118,250)
Partners' capital | 128,811,730 | 122,589,635`,
  ],
  [
    'a statement of accounts',
    'Balance sheet',
    `Sample Beach Co-Invest II, L.P. | |
 | 2026-09-30 | 2026-06-30
Investments | 127,750,000 | 124,150,000
Net assets | 128,468,255 | 125,002,118`,
  ],
  [
    'a statement of accounts',
    'Level 3',
    `Sample Beach Co-Invest II, L.P. | | |
Level 3 investments, nine months ended 30 September 2026 (USD) | | |
 | | |
 | Common | Preferred | Total
Balance at 1 January 2026 | 58,100,000 | 9,400,000 | 67,500,000
Purchases | 4,000,000 | 0 | 4,000,000
Change in unrealised gains | 8,150,000 | 1,100,000 | 9,250,000
Balance at 30 September 2026 | 70,250,000 | 10,500,000 | 80,750,000`,
  ],
  [
    'a list of the loans of companies or vehicles',
    'Sub line',
    `Subscription line - Sample Beach Co-Invest II, L.P. | | | | | |
Lender: Sample National Bank. Limit 25,000,000. Margin 1.85%. | | | | | |
 | | | | | |
Date | Draw | Repayment | Balance | Purpose | Rate set | Interest paid
2025-06-10 | 6,000,000 | | 6,000,000 | Bridge to an add-on | 6.31% |
2025-08-29 | | 6,000,000 | 0 | Repaid from call 5 | | 84,133.33`,
  ],
  [
    'a list of bank accounts',
    'Balances',
    `Cash by account, USD | | | |
 | | | |
Account | Bank | 2026-09-11 | 2026-09-18 | 2026-09-25
SBCI I operating | Sample National Bank | 1,310,220 | 1,298,410 | 1,284,511
SBCI II operating | Sample National Bank | 1,688,204 | 1,240,330 | 1,204,330`,
  ],
  [
    'a list of what moved on a bank account',
    'Rec',
    `Bank reconciliation | | |
As of 30 September 2026 | | |
 | | |
Date | Payee | Reference | Amount
2026-09-29 | Placeholder Audit LLP | PA-11021 | (36,000.00)
2026-09-30 | Trial Cedar Holdings | Wire 4471 | (64,000.00)`,
  ],
  [
    'a list of what moved on a bank account',
    'Cash book',
    `Sample Beach Co-Invest II, L.P. - cash book, operating account (USD) | | | | |
 | | | | |
Date | Paid to / received from | For | Money in | Money out | Balance
2026-01-12 | Sample National Bank | Draw on the line | 4,000,000.00 | | 5,410,220.14
2026-01-28 | Sample Beach Capital LLC | Management fee Q1 | | 361,875.00 | 5,048,345.14
2026-02-17 | Trial Pinecone Logistics | Follow-on | | 4,000,000.00 | 1,048,345.14`,
  ],
  [
    'a list of what moved on a bank account',
    'Bank statement 2026-09',
    `Date | Description | Debit | Credit | Balance
2026-09-01 | Opening balance | | | 2,410,220.14
2026-09-04 | WIRE OUT SAMPLE BEACH CAPITAL LLC | 361,875.00 | | 2,048,345.14
2026-09-15 | WIRE IN MOCK LANTERN HEALTH | | 839,806.80 | 2,888,151.94`,
  ],
  [
    'a list of what moved on a bank account',
    'Kontoauszug',
    `Datum | Buchungstext | Soll | Haben | Saldo
2026-09-04 | Gebühr | 361,875.00 | | 2,048,345.14
2026-09-15 | Dividende | | 839,806.80 | 2,888,151.94`,
  ],
  [
    'a list of names to watch',
    'Watch list',
    `Watch list | | | | | | |
Company | Vehicle | Date added | Reason | Action | Owner | Next review | Rating
Sample Birch Dental | Sample Beach Co-Invest II | 2025-11-12 | Covenant reset | Monthly call | ST | 2026-11-30 | Red
Trial Dogwood Foods | Sample Beach Co-Invest I | 2026-02-03 | Input costs | Ask for a reforecast | MR | 2026-12-15 | Amber`,
  ],
  [
    'a list of the customers of a company',
    'Customers',
    `Trial Birch - top five customers | | | | |
 | | | | |
Customer | FY24 ($m) | FY25 ($m) | Growth | % of FY25 | Contract end
Demo Grocers | 18.8 | 21.0 | 11.7% | 8.0% | 2028-12-31
Example Parcel Co | 14.0 | 16.3 | 16.4% | 6.2% | 2027-06-30`,
  ],
  // Tasks, questions and open points, whoever they are for.
  [
    'a list of tasks',
    'Actions',
    `Action | Deal | Owner | Due | Status
Call the CFO | Project Sample Birch | MJ | 2026-12-01 | Open
Send the model | Project Sample Birch | DA | 2026-12-03 | Done`,
  ],
  [
    'a list of tasks',
    'Q&A log',
    `No. | Workstream | Question | Priority | Asked | Answered | Owner | Status | Response
1 | Commercial | What drives churn? | High | 2026-11-20 | 2026-11-24 | DA | Closed | See page 14
2 | Tax | Any open audits? | Low | 2026-11-21 | | MJ | Open |`,
  ],
  [
    'a list of tasks',
    'Close',
    `Q3 2026 close calendar | | | | | |
# | Task | Entity | Owner | Due | Done | Comment
1 | Cash rec, all accounts | All | MJ | 2026-10-05 | 2026-10-05 |
2 | Client statements out | All | SO | 2026-11-28 | | Two want them early`,
  ],
  [
    'a list of tasks',
    'Open items',
    `Item | Due | Owner | Status
Renew the audit engagement | 2026-10-30 | MJ | open
Collect the tax form | 2026-10-16 | TR | waiting`,
  ],
  [
    'a list of tasks',
    'Workplan',
    `Trial Birch workplan | | | | |
Workstream | Owner | 2026-11-02 | 2026-11-09 | 2026-11-16 | 2026-11-23
Commercial | DA | 3 | 5 | 5 | 2
Legal | MJ | 1 | 1 | 4 | 5`,
  ],
  [
    'a list of tasks',
    'Aufgaben',
    `Aufgabe | Verantwortlich | Fällig | Stand
Bericht senden | MJ | 2026-10-30 | offen
Unterlagen holen | TR | 2026-10-16 | erledigt`,
  ],
  [
    'a list of tasks',
    'Sheet1',
    `Company | Issue | Raised by | Owner | Raised | Closed
Trial Cedar Holdings | Late accounts | SO | MJ | 2026-10-30 |
Trial Larkspur Software | Wrong bank details | SO | MJ | 2026-10-16 | 2026-10-20`,
  ],
  // Papers, and when they are due or came in.
  [
    'a list of documents',
    'Tracker',
    `Q3 2026 information tracker | | | | | | |
Company | Sponsor | Document | Due | Date received | Source | Status | Comment
Trial Cedar Holdings | Example Growth Partners | Board pack | 2026-10-31 | 2026-10-28 | Email | In |
Trial Larkspur Software | Trial Maple Capital | Accounts | 2026-11-14 | | Portal | Late | Asked twice`,
  ],
  [
    'a list of documents',
    'NDAs',
    `Project | Counterparty | Role | Signed | Expires | Standstill | Owner
Sample Birch | Example Growth Partners | Sponsor | 2026-09-01 | 2028-09-01 | None | DA
Sample Heron | Trial Maple Capital | Sponsor | 2026-10-02 | 2027-10-02 | 12 months | MJ`,
  ],
  [
    'a list of documents',
    'Sheet1',
    `Company | Agreement | Signed | Version | Link
Trial Cedar Holdings | Shareholders agreement | 2021-03-31 | Final | S:/deals/cedar
Trial Larkspur Software | Side letter | 2022-11-03 | Draft 3 | S:/deals/larkspur`,
  ],
  [
    'a list of papers and when they came in',
    'Q3 2026',
    `Statements received, Q3 2026 | | |
Fund | Due | Received | Status
Example Growth Partners IV | 2026-11-29 | 2026-11-20 | in
Mock Harbor Equity Partners III | 2026-11-29 | 2026-12-04 | late`,
  ],
  [
    'a list of papers and when they came in',
    '2025',
    `Fund | Auditor | Received | Opinion
Example Growth Partners IV | Placeholder Audit LLP | 2026-04-28 | clean
Mock Harbor Equity Partners III | Example Assurance LLP | 2026-05-04 | clean`,
  ],
  [
    'a list of papers and when they came in',
    'Sheet1',
    `Name of fund | Received | Comment
Example Growth Partners IV | 2026-04-28 |
Mock Harbor Equity Partners III | | asked again`,
  ],
  // What was said, and when it is said again.
  [
    'a list of what a meeting talked about',
    'Minutes',
    `Monday meeting, 7 December 2026 | | | |
Deal / sponsor | Update | Next step | Who | By when
Project Sample Birch | IC paper out | Vote on Thursday | DA | 2026-12-10
Trial Maple Capital | New fund in spring | Ask for the deck | MJ | 2026-12-18`,
  ],
  [
    'a list of meetings and calls',
    'Meetings',
    `Date | Manager | Type | Who | Notes
2026-10-06 | Example Growth Partners | Call | MJ | Fund closes in March
2026-10-13 | Trial Maple Capital | Lunch | DA | Two partners left`,
  ],
  [
    'a list of meetings and calls',
    'Log',
    `Date | GP | Meeting | With | From us | Notes | Follow up | Due | Done
2026-10-06 | Example Growth Partners | Annual meeting | Sample Morgan | MJ | Good quarter | Ask for the letter | 2026-10-20 | Y
2026-10-13 | Trial Maple Capital | Call | Sample Casey | DA | New head of finance | None | | `,
  ],
  [
    'a list of meetings and calls',
    'Calls',
    `Calls with sponsors, fourth quarter 2026 | | | | | |
Date | Sponsor | Company | Spoke to | By | Notes | Next step
2026-10-06 | Example Growth Partners | Trial Cedar Holdings | Sample Morgan | ST | Volumes down | Ask for October
2026-10-08 | Trial Maple Capital | Trial Larkspur Software | Sample Casey | ST | Banks picked | Send our view`,
  ],
  [
    'a list of news',
    'News',
    `Company news | | | | |
Date | Company | Sponsor | Headline | Source | In the weekly?
2026-10-06 | Trial Cedar Holdings | Example Growth Partners | Opens a site in Ohio | Press | Yes
2026-10-08 | Trial Larkspur Software | Trial Maple Capital | Names a new chief | Website | No`,
  ],
  [
    'a list of calls with experts',
    'Calls',
    `Expert calls - Trial Birch | | | | | |
Date | Expert | Company | Topic | Cost ($) | Booked by | Notes in
2026-11-03 | Sample Tanaka | Demo Freight Holdings | Pricing | 1,200 | DA | Yes
2026-11-05 | Mock Herrera | Trial Route Systems Inc | Churn | 950 | MJ | No`,
  ],
  // What is watched at the companies.
  [
    'a list of covenants',
    'Covenants',
    `Covenant monitoring | | | | | | | | |
Company | Sponsor | Facility | Covenant | Test date | Level | Actual | Headroom | Status | Comment
Trial Cedar Holdings | Example Growth Partners | TLB | Total net leverage (max) | 2026-09-30 | 7.00x | 5.42x | 22.6% | Green |
Trial Larkspur Software | Trial Maple Capital | RCF | Interest cover (min) | 2026-09-30 | 2.00x | 2.04x | 2.0% | Red |`,
  ],
  [
    'a list of boards and their meetings',
    'Boards',
    `Board meetings, first half of 2027 | | | | | |
Company | Sponsor | Seat | Who goes | Next meeting | Papers due | Notes
Trial Cedar Holdings | Example Growth Partners | Observer | ST | 2027-02-11 | 2027-02-04 | Budget
Trial Larkspur Software | Trial Maple Capital | Director | MR | 2027-02-18 | 2027-02-11 |`,
  ],
  [
    'a list of consents',
    'Consents',
    `Consents and amendments log | | | | | |
Date | Company | Vehicle | Request | Our answer | Signed by | Effective
2026-03-10 | Trial Cedar Holdings | Sample Beach Co-Invest I | Add-on above the limit | Agreed | DA | 2026-03-20
2026-06-22 | Trial Larkspur Software | Sample Beach Co-Invest II | New term loan | Agreed | MJ | 2026-07-01`,
  ],
  [
    'a list of the loans of companies or vehicles',
    'Maturities',
    `Leverage and maturities at 30-Sep-26 ($m) | | | | | | | |
Company | Vehicle | Facility | Drawn | Undrawn | Margin | Maturity | Net leverage | Comment
Trial Cedar Holdings | Sample Beach Co-Invest I | Term loan B | 245.0 | - | S + 475 | 2028-03-15 | 5.4x |
Trial Cedar Holdings | Sample Beach Co-Invest I | RCF | 34.7 | 15.3 | S + 425 | 2027-09-15 | |`,
  ],
  [
    'a list of the loans of companies or vehicles',
    'Sheet1',
    `Company | Facility | Lender | Drawn ($m) | Undrawn ($m) | Margin | Maturity | Hedged
Trial Cedar Holdings | Term loan B | Syndicated | 245.0 | | S + 475 | 2028-03-15 | 60%
Trial Larkspur Software | RCF | Club of 4 banks | 34.7 | 15.3 | S + 425 | 2027-09-15 |`,
  ],
  [
    'a list of the loans of companies or vehicles',
    'Debt',
    `Borrower | Lender | Commitment | Outstanding | Spread | Matures
Trial Cedar Holdings | Mock Direct Lending | 245.0 | 200.0 | 4.75% | 2028-03-15
Trial Larkspur Software | Placeholder Bank | 50.0 | 34.7 | 4.25% | 2027-09-15`,
  ],
  [
    'a list of what moved the values',
    'Drivers',
    `Drivers of the quarter | | |
Company | Contribution | Share of change | Main driver
Trial Cedar Holdings | 1.4 | 35% | EBITDA up 4%
Trial Larkspur Software | 2.6 | 65% | Multiple up half a turn`,
  ],
  [
    'a list of what moved the values',
    'Attribution',
    `What drove the return of the quarter | | | |
Company | Weight at start | Return | Contribution | Comment
Trial Cedar Holdings | 22.0% | 4.0% | 0.9% |
Trial Larkspur Software | 18.0% | -2.0% | -0.4% | Budget not met`,
  ],
  [
    'a list of what moved the values',
    'Sheet1',
    `Value drivers by company | | | | |
Company | EBITDA | Multiple | Net debt | FX | Total change
Trial Cedar Holdings | 0.6 | 0.4 | 0.4 | 0.0 | 1.4
Trial Larkspur Software | -1.9 | -2.2 | 0.0 | 0.0 | -4.1`,
  ],
  [
    'a list of exits still to come',
    'Exits',
    `Exit pipeline | | | | | | | |
Company | Sponsor | Route | Stage | Expected close | Our value ($m) | Expected proceeds ($m) | Adviser | Comment
Trial Cedar Holdings | Example Growth Partners | Trade sale | Signed | Q4-26 | 29.4 | 31.5 | Placeholder Advisers |
Trial Larkspur Software | Trial Maple Capital | IPO | Preparing | H1-27 | 61.4 | 70.0 | tbc | Dual track`,
  ],
  [
    'a list of companies that a company bought',
    'Add-ons',
    `Add-on acquisitions by our companies | | | | | | | |
Platform | Add-on | Sponsor | Closed | EV ($m) | EBITDA ($m) | Multiple | Funded by | Our money?
Trial Cedar Holdings | Trial Smile Group | Example Growth Partners | 2024-05-02 | 18.5 | 2.4 | 7.7x | RCF | No
Trial Larkspur Software | Trial Lease Tools | Trial Maple Capital | 2023-07-05 | 41.0 | 3.6 | 11.4x | Equity | Yes`,
  ],
  [
    'a list of companies that a company bought',
    'Sheet1',
    `Trial Birch - add-on acquisitions | | | | | |
Company | Closed | Revenue ($m) | EBITDA ($m) | EV ($m) | EV / EBITDA | Paid with
Sample Depot North | 2023-03-31 | 14.2 | 2.1 | 13.0 | 6.2x | Cash
Mock Towing | 2024-06-30 | 9.7 | 1.6 | 9.1 | 5.7x | Seller note`,
  ],
  // What a deal is compared with, and who else is in it.
  [
    'a list of listed companies to compare with',
    'Trading comps',
    `Company | Ticker | Country | Share price | Market cap | Net debt | EV | LTM revenue | LTM EBITDA | EV / revenue | EV / EBITDA | EBITDA margin
Sample Peer Logistics plc | SPL | UK | 14.20 | 2,310 | 560 | 2,870 | 1,940 | 248 | 1.5x | 11.6x | 12.8%
Demo Haulage Group | DHG | Germany | 22.10 | 1,125 | 390 | 1,515 | 1,310 | 139 | 1.2x | 10.9x | 10.6%
Mean | | | | | | | | | 1.3x | 11.2x | 11.7%`,
  ],
  [
    'a list of listed companies to compare with',
    'Sheet2',
    `Company | Market cap ($m) | EV ($m) | LTM revenue | LTM EBITDA | EV/EBITDA | NTM EV/EBITDA
Sample Peer Logistics plc | 2,310 | 2,870 | 1,940 | 248 | 11.6x | 10.8x
Demo Haulage Group | 1,125 | 1,515 | 1,310 | 139 | 10.9x | 10.2x
Average | 1,717 | 2,192 | 1,625 | 193 | 11.2x | 10.5x`,
  ],
  [
    'a list of deals other people did',
    'Precedents',
    `Announced | Target | Acquirer | Seller | EV ($m) | LTM EBITDA ($m) | EV / EBITDA | Stake | Source
2021-03-15 | Sample Depot Group | Demo Freight Holdings | Founders | 310 | 28.4 | 10.9x | 100% | Press
2022-06-14 | Trial Field Services | Example Buyout Partners IV | Mock Capital III | 720 | 61.0 | 11.8x | 100% | Press`,
  ],
  [
    'a list of deals other people did',
    'Sheet1',
    `Date | Target | Buyer | EV | EV/EBITDA
2021-03-15 | Sample Depot Group | Demo Freight Holdings | 310 | 10.9x
2022-06-14 | Trial Field Services | Example Buyout Partners IV | 720 | 11.8x`,
  ],
  [
    'a list of the customers of a company',
    'Top customers',
    `Trial Birch - largest clients, FY25 | | | | |
Client | Revenue ($m) | % of total | Client since | Contract end | Products
Sample Grocer Group | 31.0 | 11.8% | 2016 | 2027-12-31 | Routes
Demo Pharmacy Chain | 22.4 | 8.5% | 2019 | 2026-06-30 | Cold chain`,
  ],
  [
    'a list of the customers of a company',
    'Sheet1',
    `Customer | Sales | % of sales | Region
Sample Grocer Group | 31.0 | 11.8% | North
Demo Pharmacy Chain | 22.4 | 8.5% | South`,
  ],
  [
    'a list of the investors in a company or a deal',
    'Syndicate',
    `Investor | Type | Allocation ($m) | % of co-invest | Subscription docs | KYC
Sample Beach Co-Invest II | Fund | 60.0 | 48.0% | Signed | Done
Demo Teachers Retirement | Pension plan | 25.0 | 20.0% | Signed | Done`,
  ],
  [
    'a list of the investors in a company or a deal',
    'Series C',
    `Investor | Shares | Amount ($) | % of round | Board
Mock Ridge Capital III | 2,900,000 | 34,075,000 | 51.8% | Seat
Placeholder Ventures II | 1,848,936 | 21,725,000 | 33.0% | Observer`,
  ],
  [
    'a list of companies to look at',
    'Targets',
    `Route services - companies we would like to see | | | | | |
Company | HQ | Revenue est. ($m) | EBITDA est. ($m) | Owner | Owned since | Comment
Sample Van Rental | Ohio | 120 | 18 | Mock Ridge Capital | 2021 | CV candidate
Trial Pallet Pool | Texas | 85 | 14 | Family | 1998 | Not for sale`,
    'Route services target list.xlsx',
  ],
  [
    'a list of the entities of a group',
    'Entities',
    `Trial Birch - entities after closing | | | | |
Entity | Jurisdiction | Type | Owned by | % | Formed
Demo Birch Topco LP | Delaware | Limited partnership | Example Growth Partners V | 62.0% | 2026-11-02
Demo Birch Midco Inc | Delaware | Corporation | Demo Birch Topco LP | 100.0% | 2026-11-05
Demo Birch Borrower LLC | Delaware | LLC | Demo Birch Midco Inc | 100.0% | 2026-11-05`,
  ],
  // Money that is not between a vehicle of ours and an investment.
  [
    'a list of bank accounts',
    'Bank details',
    `Entity | Bank | Account name | Account no. | Reference
Demo Birch Co-Invest LP | Placeholder Bank | Demo Birch Co-Invest LP | 000111222 | Trial Birch
Sample Beach Co-Invest II | Mock Custody Bank | Sample Beach Co-Invest II LP | 000333444 | Trial Birch`,
  ],
  [
    'a list of bank accounts',
    'Accounts',
    `Bank accounts and wire instructions | | | | | | |
Account name | Bank | ABA / SWIFT | Account no. | Ccy | Purpose | Signatories | Balance 30-Sep-26
Sample Beach Co-Invest I, L.P. | Sample National Bank | ABA 0000-0001-8 | xxxx4410 | USD | Operating | DA, MJ | 1284511.20
Sample Beach Co-Invest II, L.P. | Sample National Bank | ABA 0000-0001-8 | xxxx5107 | USD | Operating | DA, MJ | 1204330.18`,
  ],
  [
    'a list of bank accounts',
    'Signers',
    `Who can sign for our bank accounts | | | |
Name | Title | Account | Limit | Since
Demo Avery | Finance director | SBCI II operating | 5,000,000 | 2021-03-01
Mock Jordan | Controller | SBCI II operating | 500,000 | 2022-06-15`,
  ],
  [
    'a list of bills and what they are for',
    'Invoices',
    `Invoice no. | Supplier | Deal | Invoice date | Amount ($) | Due date | Approved by
PA-11021 | Placeholder Audit LLP | Trial Birch | 2026-09-22 | 36,000 | 2026-10-22 | DA
DL-2318 | Demo Legal LLP | Trial Birch | 2026-08-07 | 11,480 | 2026-09-06 | MJ`,
  ],
  [
    'a list of bills and what they are for',
    'Broken deals',
    `Broken deal costs 2026 | | | | |
Paid | Deal | Adviser | For | Amount ($) | Borne by
2026-02-20 | Project Sample Heron | Demo Legal LLP | Legal | 48,000 | Co-Invest II
2026-05-29 | Project Trial Magnolia | Sample Tax Advisors | Tax | 22,400 | Manager`,
  ],
  [
    'a list of bills and what they are for',
    'Costs',
    `Sample Beach Co-Invest II, L.P. - transaction costs by deal (USD) | | | | |
Company | Closed | Legal | Due diligence | Other | Total cost
Trial Cedar Holdings | 2022-04-14 | 210,000 | 95,000 | 12,500 | 317,500
Trial Larkspur Software | 2022-11-03 | 145,000 | 60,000 | 8,000 | 213,000`,
  ],
  [
    'a list of bills and what they are for',
    'Vendors',
    `Contracts and renewals | | | | | |
Vendor | What it is | Start | Renewal | Notice | Annual cost | Owner
Mock Fund Services | Administration | 2019-03-01 | 2027-02-28 | 90 days | 90,000 | DA
Demo Cloud Office | Email and files | 2020-05-01 | 2027-04-30 | 30 days | 21,600 | MJ`,
  ],
  [
    'a list of payments still to come',
    'Expected',
    `Expected fundings Q1 2027 - for treasury, estimates | | | | |
Expected date | Deal | Vehicle | Amount ($) | Confidence | Comment
2027-01-15 | Project Sample Birch | Sample Beach Co-Invest II | 35,000,000 | High |
2027-02-28 | Project Trial Heron | Sample Beach Co-Invest II | 12,000,000 | Low | Subject to IC`,
  ],
  [
    'a list of currency forwards',
    'Forwards',
    `FX forwards outstanding | | | | | | | | |
Trade date | Value date | Counterparty | Vehicle | We buy | Amount | We sell | Amount | Rate | MTM 30-Sep-26
2026-03-16 | 2026-12-15 | Sample National Bank | SB FoF III | USD | 5,862,500 | EUR | 5,000,000 | 1.1725 | (31,500)
2026-06-22 | 2027-03-15 | Example Trust Bank | SB FoF III | USD | 3,545,100 | EUR | 3,000,000 | 1.1817 | 8,700`,
  ],
  [
    'a list of what lies in money market funds',
    'Sweep',
    `Overnight sweep into money market funds | | | | |
Fund | Vehicle | Units | NAV per unit | Market value | 7-day yield
Sample Government Money Market | SBCI II | 800000 | 1.00 | 800000.00 | 4.12%
Example Treasury Liquidity | SBCI I | 1000000 | 1.00 | 1000000.00 | 4.05%`,
  ],
  // Lists around the funds and the vehicles.
  [
    'a list of scores',
    'Scorecard',
    `Manager | Fund reviewed | Team | Strategy | Performance | Terms | Reporting | ESG | Total | Rating | Action
Example Growth Partners | Example Growth Partners IV | 4 | 4 | 5 | 3 | 4 | 3 | 3.9 | A | Re-up
Trial Maple Capital | Trial Maple Fund II | 3 | 3 | 2 | 3 | 2 | 3 | 2.7 | C | Watch`,
  ],
  [
    'a list of scores',
    'Scores',
    `Overall score by quarter (1 to 5) | | | | |
Manager | Q4 2025 | Q1 2026 | Q2 2026 | Q3 2026 | Trend
Example Growth Partners | 3.8 | 3.8 | 3.9 | 3.9 | Up
Trial Maple Capital | 3.1 | 3.0 | 2.8 | 2.7 | Down`,
  ],
  [
    'a calendar with a mark under each date',
    'Calendar',
    `Managers expected back in market | | | | | |
Manager | Strategy | Q4 2026 | Q1 2027 | Q2 2027 | 2028 | Comment
Example Growth Partners | Buyout | | X | | | Fund V
Trial Maple Capital | Growth | X | | X | | Fund III
Mock Harbor Equity | Buyout | | | | X |`,
  ],
  [
    'a list that adds up what several funds hold',
    'Top 10',
    `Rank | Company | Held through | Exposure | % of total NAV
1 | Trial Cedar Holdings | 2 funds, 1 co-investment | 41.2 | 5.1%
2 | Trial Larkspur Software | 1 fund | 30.0 | 3.7%`,
  ],
  [
    'a list that adds up what several funds hold',
    'Largest inside',
    `Largest companies inside our funds | | | |
Company | Held by | Our share of value ($m) | % of programme NAV
Trial Cedar Holdings | 1 fund | 3.9 | 4.9%
Trial Larkspur Software | 3 of our funds | 3.2 | 4.0%`,
  ],
  [
    'a list of limits and how far they are used',
    'Limits',
    `Investment restrictions, Sample Beach Co-Invest II | | | | |
Restriction | Limit | Actual | Headroom | Largest name | Result
Single company | 20.0% | 19.7% | 0.3% | Trial Cedar Holdings | Pass, close
Single sponsor | 35.0% | 29.8% | 5.2% | Example Growth Partners | Pass`,
  ],
  [
    'a list of exchange rates',
    'Rates',
    `Rates used | | |
Currency | 2026-03-31 | 2026-06-30 | 2026-09-30
EUR | 1.0790 | 1.0810 | 1.0842
GBP | 1.2610 | 1.2655 | 1.2701`,
  ],
  [
    'a list of side letter terms',
    'Terms',
    `Side letter terms, SBCI II | | | | |
Client | Vehicle | Fee | Carry | MFN | Reporting
Sample Teachers Retirement Plan | SBCI II | 0.75% | 8% | Yes | ILPA template
Mock County Pension Fund | SBCI II | 1.00% | 10% | No | Fee disclosure`,
  ],
  [
    'a list of share certificates',
    'Shares',
    `Company | Class | Number | % owned | Certificate | Held by
Trial Cedar Holdings | Class A common | 1,650,000 | 8.3% | CH-0117 | Placeholder Bank
Trial Larkspur Software | Series B preferred | 402,500 | 4.9% | electronic | us`,
  ],
  [
    'a list of staff',
    'Headcount',
    `Staff at 30 September 2026 | | | | | |
Name | Title | Team | Email | Start date | Location | FTE
Demo Alvarez | Controller | Finance | d.alvarez@samplebeach.example | 2018-03-05 | Chicago | 1.0
Mock Jensen | Senior accountant | Finance | m.jensen@samplebeach.example | 2020-09-14 | Chicago | 1.0`,
  ],
  [
    'a list of staff',
    'Management',
    `Trial Birch - management team | | | | |
Name | Position | Company | Joined | Rolls over ($m) | Email
Sample Novak | CEO | Trial Birch Holdings | 2018 | 6.0 | novak@trialbirch.example
Demo Whitman | CFO | Trial Birch Holdings | 2021 | 1.5 | whitman@trialbirch.example`,
  ],
  [
    'a list of staff',
    'Team',
    `Commitments of our own team to SBCI II (USD) | | | |
Name | Commitment | Called | Paid | Open
Demo Avery | 400,000 | 245,000 | 245,000 | 0
Mock Jordan | 150,000 | 91,875 | 91,875 | 0`,
  ],
];

/** What these add up by is said as it is, by cuts.ts and under-dates.ts. */
const ADDS_UP: ReadonlySet<string> = new Set(['Balances', 'Customers', 'Largest inside']);

describe('a list about something else', () => {
  it.each(OTHER.map((one, i) => [`${i + 1}. ${one[0]} on "${one[1]}"`, one] as const))(
    'is left out and called what it is: %s',
    (_, [is, tab, lines, file]) => {
      const reading = read(tab, lines, file);
      expect(rowLines(reading)).toEqual([]);
      expect(sheetOf(reading)).toMatchObject({ use: false, kind: null, confidence: 'sure' });
      if (ADDS_UP.has(tab)) {
        expect(saidLines(sheetOf(reading))).toEqual([
          expect.stringMatching(
            /^note: It (?:adds|splits) .+, so there is nothing to record from it\.$/,
          ),
        ]);
        return;
      }
      expect(saidLines(sheetOf(reading))).toEqual([
        expect.stringMatching(
          /^note(?: [A-Z]+\d+)?: By .+ this is .+, so nothing on it is read\. If /,
        ),
      ]);
      expect(saidLines(sheetOf(reading))[0]).toContain(`this is ${is}. `);
    },
  );

  it('says by which headings it is known, and how to have it read all the same', () => {
    const [sheet] = read(
      'Sheet1',
      `
Company | Facility | Lender | Drawn ($m) | Undrawn ($m) | Margin | Maturity
Trial Cedar Holdings | Term loan B | Syndicated | 245.0 | | S + 475 | 2028-03-15
Trial Larkspur Software | RCF | Club of 4 banks | 34.7 | 15.3 | S + 425 | 2027-09-15`,
    ).sheets;
    expect(sheet?.findings).toEqual([
      {
        code: 'other_list',
        severity: 'note',
        message:
          'By its headings "Facility", "Drawn ($m)" and "Undrawn ($m)" this is a list of the loans of companies or vehicles. What is borrowed from a bank is no investment and no payment of one, so nothing on it is read. If its rows are a record all the same, say what they are.',
        field: null,
        cell: 'B1',
      },
    ]);
  });

  it('takes the page at its head with it, unless the page is a record of its own', () => {
    const checklist = `
Trial Birch Fund IV: closing checklist | | | |
Vehicle: Sample Beach Fund of Funds III | | Amount: $20.0m | | Target close: 2026-12-18
 | | | |
# | Item | Owner | Due | Done
1 | Subscription docs | Legal | 2026-12-01 | Y
2 | Wire set up | Ops | 2026-12-10 | `;
    const reading = readSheets(drawnSheet('Checklist', `${checklist}\n`));
    expect(rowLines(reading)).toEqual([]);
    expect(reading.sheets.map(({ name, use }) => [name, use])).toEqual([['Checklist', false]]);

    const page = `
Trial Cedar Holdings | | |
Vehicle | Sample Beach Co-Invest I | |
Cost | 25,000,000 | |
Fair value | 41,500,000 | |
As of | 2026-09-30 | |
 | | |
Open points | | |
Item | Owner | Due | Status
Ask for the budget | DA | 2026-12-01 | Open
Meet the new finance director | MJ | 2026-12-10 | Open`;
    const both = readSheets(drawnSheet('Cedar', `${page}\n`));
    expect(rowLines(both)).toEqual([expect.stringContaining('holding: ')]);
    expect(both.sheets.map(({ use }) => use)).toEqual([true, false]);
  });

  it('is read as what a person says it is', () => {
    const [, tab, lines] = OTHER.find(([, name]) => name === 'Boards') ?? ['', '', ''];
    const reading = readSheets(drawnSheet(tab, `\n${lines}\n`), [
      { sheet: tab, use: true, kind: 'company' },
    ]);
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'company' });
  });
});

/* ---- What looks alike and is a record ---- */

/** A list that is a record: what its rows are, the name of its tab, and its lines. */
type Kept = readonly [kind: BookKind, tab: string, lines: string];

const RECORDS: readonly Kept[] = [
  [
    'quarter',
    'Income statement',
    `Trial Cedar Holdings: income statement (USD) | |
 | LTM Sep-26 | LTM Jun-26
Revenue | 310,000,000 | 301,000,000
EBITDA | 42,000,000 | 40,500,000`,
  ],
  [
    'holding',
    'SOI',
    `Sample Beach Co-Invest II, L.P.: balance sheet, schedule of investments | | |
Company | Cost | Fair value | As of
Trial Cedar Holdings | 16,500,000 | 29,800,000 | 2026-09-30
Trial Larkspur Software | 14,500,000 | 21,450,000 | 2026-09-30`,
  ],
  [
    'holding',
    'Level 3',
    `Level 3 investments at 30 September 2026 | |
Name | Cost | Fair value
Trial Cedar Holdings | 16,500,000 | 29,800,000
Trial Larkspur Software | 14,500,000 | 21,450,000`,
  ],
  [
    'quarter',
    'Cash',
    `Cash balances at portfolio companies | | | |
Company | Currency | Net debt | Cash balance | As of
Trial Cedar Holdings | USD | 84,000,000 | 12,000,000 | 2026-09-30
Trial Larkspur Software | USD | 20,000,000 | 8,000,000 | 2026-09-30`,
  ],
  [
    'cash_flow',
    'Cash book',
    `Cash book, payments with investments | | | | |
Date | Company | Vehicle | Type | Amount | Reference
2026-02-17 | Trial Pinecone Logistics | Sample Beach Co-Invest II | Capital call | 4,000,000 | W-0217
2026-06-12 | Mock Lantern Health | Sample Beach Co-Invest II | Distribution | 839,807 | W-0612`,
  ],
  [
    'deal',
    'Watchlist',
    `Company | Sponsor | Stage | Reason | Next review | Owner
Trial Birch Holdings | Example Growth Partners | Screening | Waits for the audit | 2027-01-15 | DA
Trial Heron Foods | Trial Maple Capital | Diligence | Price | 2027-01-20 | MJ`,
  ],
  [
    'holding',
    'Watch list',
    `Company | Vehicle | Cost | Fair value | As of | Reason | Rating | Next review
Sample Birch Dental | Sample Beach Co-Invest II | 25,000,000 | 17,200,000 | 2026-09-30 | Covenant reset | Red | 2026-11-30
Trial Dogwood Foods | Sample Beach Co-Invest I | 16,000,000 | 12,100,000 | 2026-09-30 | Input costs | Amber | 2026-12-15`,
  ],
  [
    'client',
    'Clients',
    `Top ten clients | |
Client | Type | Region
Sample Teachers Pension Plan | Public pension | Midwest
Demo University Endowment | Endowment | Northeast`,
  ],
  [
    'client',
    'Sheet1',
    `Our largest clients | | |
Client | Industry | Since | Share
Sample Teachers Pension Plan | Public pension | 2015 | 40%
Demo University Endowment | Endowment | 2018 | 60%`,
  ],
  [
    'client_commitment',
    'Clients',
    `Top five clients by commitment | | |
Client | Vehicle | Commitment | Share
Sample Teachers Retirement Plan | Sample Beach Co-Invest II | 75,000,000 | 39.5%
Mock County Pension Fund | Sample Beach Co-Invest II | 30,000,000 | 15.8%`,
  ],
  [
    'cash_flow',
    'SCF',
    `Statement of cash flows by investment | | | |
Date | Company | Vehicle | Type | Amount
2026-02-17 | Trial Pinecone Logistics | Sample Beach Co-Invest II | Capital call | 4,000,000
2026-05-31 | Trial Cedar Holdings | Sample Beach Co-Invest II | Distribution | 1,200,000`,
  ],
  [
    'statement',
    'Account',
    `Example Growth Partners IV, L.P. | |
Statement of changes in partners' capital for Sample Beach Fund of Funds III, 30 September 2026 | |
 | Quarter | Since inception
Opening balance | 12,000,000 |
Contributions | 500,000 | 13,900,000
Distributions | (250,000) | (1,750,000)
Net gain | 640,000 | 740,000
Closing balance | 12,890,000 | 12,890,000`,
  ],
  [
    'deal',
    'Pipeline',
    `Deal | Sponsor | Stage | Our commitment ($m) | Next step | Owner | Due | Status
Project Sample Birch | Example Growth Partners | IC | 35.0 | Vote | DA | 2026-12-10 | Open
Project Trial Heron | Trial Maple Capital | Screening | 20.0 | Call | MJ | 2026-12-18 | Open`,
  ],
  [
    'deal',
    'Sheet1',
    `Company | Sponsor | Sector | Stage | Received | Adviser | Expected close | Comment
Trial Birch Holdings | Example Growth Partners | Healthcare | IC | 2026-10-01 | Placeholder Advisers | 2026-12-20 |
Trial Heron Logistics | Trial Maple Capital | Industrials | Screening | 2026-11-12 | none | 2027-02-28 |`,
  ],
  [
    'deal',
    'Deal log',
    `Deal | Sponsor | Received | Update | Next step | Who | By when
Project Sample Birch | Example Growth Partners | 2026-10-01 | IC paper out | Vote | DA | 2026-12-10
Project Trial Heron | Trial Maple Capital | 2026-11-12 | First call held | Model | MJ | 2026-12-18`,
  ],
  [
    'deal',
    'Sheet1',
    `Target | Seller | Sponsor | Target commitment ($m) | Stage | Adviser
Trial Birch Holdings | Founders | Example Growth Partners | 35.0 | IC | Placeholder Advisers
Trial Heron Logistics | Family | Trial Maple Capital | 20.0 | Screening | none`,
  ],
  [
    'holding',
    'Holdings',
    `Company | Vehicle | Cost | Fair value | Board seat | Next meeting | As of
Trial Cedar Holdings | Sample Beach Co-Invest I | 25,000,000 | 41,500,000 | Observer | 2027-02-11 | 2026-09-30
Trial Larkspur Software | Sample Beach Co-Invest I | 12,000,000 | 18,200,000 | None | | 2026-09-30`,
  ],
  [
    'holding',
    'Sheet1',
    `Company | Vehicle | Facility | Margin | Maturity | Cost | Fair value | As of
Trial Cedar Holdings | Sample Beach Credit I | First lien term loan | S + 475 | 2028-03-15 | 25,000,000 | 24,800,000 | 2026-09-30
Trial Larkspur Software | Sample Beach Credit I | Unitranche | S + 550 | 2029-06-30 | 12,000,000 | 12,100,000 | 2026-09-30`,
  ],
  [
    'holding',
    'Sheet1',
    `Company | Vehicle | Commitment | Drawn | Undrawn | Margin | Maturity | Fair value | As of
Trial Cedar Holdings | Sample Beach Credit I | 30,000,000 | 25,000,000 | 5,000,000 | S + 475 | 2028-03-15 | 24,800,000 | 2026-09-30
Trial Larkspur Software | Sample Beach Credit I | 12,000,000 | 12,000,000 | 0 | S + 550 | 2029-06-30 | 12,100,000 | 2026-09-30`,
  ],
  [
    'holding',
    'Sheet1',
    `Company | Entity | Shares | Share price | Cost | Market value | As of
Trial Cedar Holdings | Sample Beach Co-Invest I | 1,650,000 | 14.20 | 20,000,000 | 23,430,000 | 2026-09-30
Trial Larkspur Software | Sample Beach Co-Invest I | 402,500 | 22.10 | 8,000,000 | 8,895,250 | 2026-09-30`,
  ],
  [
    'holding',
    'Sheet1',
    `Company | Initial cost | Add-on cost | Total cost | Fair value | As of
Trial Cedar Holdings | 20,000,000 | 5,000,000 | 25,000,000 | 41,500,000 | 2026-09-30
Trial Larkspur Software | 12,000,000 | 0 | 12,000,000 | 18,200,000 | 2026-09-30`,
  ],
  [
    'vehicle',
    'Vehicles',
    `Vehicle | Vehicle type | Vintage | Jurisdiction | Formed | Auditor | Bank
Sample Beach Co-Invest I, L.P. | Co-invest fund | 2021 | Delaware | 2021-01-15 | Placeholder Audit LLP | Placeholder Bank
Sample Beach Co-Invest II, L.P. | Co-invest fund | 2023 | Delaware | 2023-02-01 | Placeholder Audit LLP | Placeholder Bank`,
  ],
  [
    'vehicle',
    'Entities',
    `Entity | Type | Jurisdiction | Formed | EIN
Sample Beach Co-Invest I, L.P. | Co-invest fund | Delaware | 2021-01-15 | 00-0000001
Sample Beach Fund of Funds III, L.P. | Fund of funds | Delaware | 2023-02-01 | 00-0000002`,
  ],
  [
    'quarter',
    'Financials',
    `Company | Quarter | LTM revenue | LTM EBITDA | EV | EV / EBITDA | Net debt | Net leverage | Comment
Trial Cedar Holdings | 2026-09-30 | 120.0 | 24.0 | 290.0 | 12.1x | 96.0 | 4.0x | Budget met
Trial Larkspur Software | 2026-09-30 | 80.0 | 12.0 | 150.0 | 12.5x | 40.0 | 3.3x |
Median | | 100.0 | 18.0 | 220.0 | 12.3x | 68.0 | 3.7x |`,
  ],
  [
    'cash_flow',
    'Cash flows',
    `Date | Company | Vehicle | Type | Amount | Approved by | Notice
2026-03-15 | Trial Cedar Holdings | Sample Beach Co-Invest I | Contribution | 5,000,000 | DA | Call 3
2026-06-12 | Trial Larkspur Software | Sample Beach Co-Invest I | Distribution | 1,200,000 | MJ | Dist 1`,
  ],
  [
    'notice',
    'Call log',
    `Date | Fund | Type | Amount | Purpose | Due | Paid on | Status
2026-03-15 | Example Growth Partners IV | Capital call | 5,000,000 | Investments | 2026-03-29 | 2026-03-28 | Paid
2026-06-12 | Trial Maple Fund II | Capital call | 1,200,000 | Fees | 2026-06-26 | 2026-06-25 | Paid`,
  ],
  [
    'client_commitment',
    'Clients',
    `Investor | Vehicle | Commitment | Closing date | % | Subscription docs | KYC
Sample Teachers Retirement Plan | Sample Beach Co-Invest II | 75,000,000 | 2022-03-31 | 39.5% | Signed | Done
Mock County Pension Fund | Sample Beach Co-Invest II | 30,000,000 | 2022-03-31 | 15.8% | Signed | Done`,
  ],
  [
    'client',
    'Clients',
    `Client | Client since | Type | Contact at our side
Sample Teachers Retirement Plan | 2019 | Pension plan | DA
Mock County Pension Fund | 2021 | Pension plan | MJ`,
  ],
  [
    'sponsor',
    'Sponsors',
    `Sponsor | Tier | Region | Last meeting | Rating | Owner
Example Growth Partners | Core | North America | 2026-10-06 | A | DA
Trial Maple Capital | Emerging | Europe | 2026-10-13 | B | MJ`,
  ],
  [
    'contact',
    'Contacts',
    `Name | Sponsor | Title | Email | Phone | Last call
Sample Morgan | Example Growth Partners | General Counsel | morgan@example.com | +1 555 0100 | 2026-10-06
Sample Casey | Trial Maple Capital | Partner | casey@example.com | +1 555 0101 | 2026-10-13`,
  ],
  [
    'fund',
    'Funds',
    `Fund | Sponsor | Vintage | Strategy | Final close size | Management fee | Rating
Example Growth Partners IV | Example Growth Partners | 2021 | Buyout | 2,500,000,000 | 2.0% | A
Trial Maple Fund II | Trial Maple Capital | 2022 | Growth | 800,000,000 | 2.0% | B`,
  ],
  [
    'commitment',
    'Commitments',
    `Vehicle | Fund | Commitment | Commitment date | Side letter | MFN | Status
Sample Beach Fund of Funds III, L.P. | Example Growth Partners IV | 25,000,000 | 2021-05-14 | Yes | Yes | Closed
Sample Beach Fund of Funds III, L.P. | Trial Maple Fund II | 10,000,000 | 2022-08-30 | No | No | Closed`,
  ],
  [
    'statement',
    'Capital accounts',
    `Fund | Opening balance | Contributions | Distributions | Closing balance | Statement received | Auditor | As of
Example Growth Partners IV | 20,000,000 | 1,000,000 | 500,000 | 22,000,000 | 2026-11-20 | Placeholder Audit LLP | 2026-09-30
Trial Maple Fund II | 8,000,000 | 0 | 0 | 8,200,000 | 2026-11-25 | Placeholder Audit LLP | 2026-09-30`,
  ],
  [
    'mark',
    'NAV by quarter',
    `Company | Q1 2026 | Q2 2026 | Q3 2026
Trial Cedar Holdings | 40.0 | 41.0 | 41.5
Trial Larkspur Software | 17.5 | 18.0 | 18.2`,
  ],
];

/** Records that have a few headings of such a list, each beside what proves them. */
const WITH_ITS_HEADINGS: readonly Kept[] = [
  [
    'deal',
    'Pipeline',
    `Deal | Sponsor | Stage | Workstream | Owner | Due | Next step
Project Sample Birch | Example Growth Partners | IC | Legal | DA | 2026-12-10 | Vote
Project Trial Heron | Trial Maple Capital | Screening | Model | MJ | 2026-12-18 | Call`,
  ],
  [
    'deal',
    'Deals',
    `Deal | Sponsor | Sector | Status | Owner | Due | Comments
Project Sample Birch | Example Growth Partners | Healthcare | IC | DA | 2026-12-10 | Vote on Thursday
Project Trial Heron | Trial Maple Capital | Industrials | Passed | MJ | 2026-12-18 | Too levered`,
  ],
  [
    'deal',
    'Sheet1',
    `Deal | Sponsor | Amount ($m) | Confidence | Comment
Project Sample Birch | Example Growth Partners | 35.0 | High |
Project Trial Heron | Trial Maple Capital | 12.0 | Low | Subject to IC`,
  ],
  [
    'deal',
    'Deals',
    `Target | Sponsor | EV ($m) | EBITDA ($m) | EV / EBITDA | Our ask ($m) | Stage | Received
Trial Birch Holdings | Example Growth Partners | 310 | 28.4 | 10.9x | 35.0 | IC | 2026-10-01
Trial Heron Logistics | Trial Maple Capital | 720 | 61.0 | 11.8x | 20.0 | Screening | 2026-11-12`,
  ],
  [
    'holding',
    'Sheet1',
    `Company | Shares | % owned | Invested ($m) | As of
Trial Cedar Holdings | 1,650,000 | 8.3% | 25.0 | 2026-09-30
Trial Larkspur Software | 402,500 | 4.9% | 12.0 | 2026-09-30`,
  ],
  [
    'holding',
    'Sheet1',
    `Company | Vehicle | Cost | Adviser | Counsel
Trial Cedar Holdings | Sample Beach Co-Invest I | 25,000,000 | Placeholder Advisers | Demo Legal LLP
Trial Larkspur Software | Sample Beach Co-Invest I | 12,000,000 | none | Demo Legal LLP`,
  ],
  [
    'holding',
    'Sheet1',
    `Company | Opening value | Change | Closing value | Main driver | As of
Trial Cedar Holdings | 40.0 | 1.5 | 41.5 | Growth | 2026-09-30
Trial Larkspur Software | 18.0 | 0.2 | 18.2 | FX | 2026-09-30`,
  ],
  [
    'holding',
    'Seed',
    `Company | Vehicle | Round | Shares | Invested ($m) | % of company | Value ($m) | As of
Trial Cedar Labs | Sample Beach Co-Invest II | Series C | 402,500 | 5.0 | 4.9% | 6.1 | 2026-09-30
Trial Quince Labs | Sample Beach Co-Invest II | Series B | 120,000 | 3.0 | 6.2% | 3.4 | 2026-09-30`,
  ],
  [
    'quarter',
    'Covenants',
    `Company | Quarter | Net debt | LTM EBITDA | Net leverage | Covenant | Headroom
Trial Cedar Holdings | 2026-09-30 | 228.1 | 42.0 | 5.4x | 7.0x | 23%
Trial Larkspur Software | 2026-09-30 | 79.0 | 19.8 | 4.0x | 5.5x | 27%`,
  ],
  [
    'cash_flow',
    'Wires',
    `Date | Payee | Vehicle | Amount | Approved by
2026-03-15 | Trial Cedar Holdings | Sample Beach Co-Invest I | 5,000,000 | DA
2026-06-12 | Trial Larkspur Software | Sample Beach Co-Invest I | 1,200,000 | MJ`,
  ],
  [
    'cash_flow',
    'Sheet1',
    `Date | Fund | Vehicle | Type | Amount | Invoice
2026-03-15 | Example Growth Partners IV | Sample Beach Fund of Funds III | Management fee | 250,000 | 7
2026-06-12 | Trial Maple Fund II | Sample Beach Fund of Funds III | Management fee | 100,000 | 3`,
  ],
  [
    'mark',
    'Credit funds',
    `Fund | Vehicle | Units | NAV per unit | Market value | Yield | As of
Mock Credit Income Fund | Sample Beach Credit I | 100,000 | 10.20 | 1,020,000 | 9.1% | 2026-09-30
Trial Senior Loan Fund | Sample Beach Credit I | 50,000 | 9.90 | 495,000 | 8.4% | 2026-09-30`,
  ],
  [
    'fund',
    'Funds',
    `Fund | Manager | Strategy | Fees | Note
Example Growth Partners IV | Example Growth Partners | Buyout | 2.0% | Good
Trial Maple Fund II | Trial Maple Capital | Growth | 2.0% | New`,
  ],
  [
    'fund',
    'Fund terms',
    `Fund | Sponsor | Management fee | Carried interest | Preferred return | MFN | Key person
Example Growth Partners IV | Example Growth Partners | 2.0% | 20% | 8% | Yes | Yes
Trial Maple Fund II | Trial Maple Capital | 2.0% | 20% | 8% | No | Yes`,
  ],
  [
    'fund',
    'Funds',
    `Fund | Manager | Vintage | Strategy | Fund size | Audited accounts received | Auditor
Example Growth Partners IV | Example Growth Partners | 2021 | Buyout | 2,500 | 2026-04-28 | Placeholder Audit LLP
Trial Maple Fund II | Trial Maple Capital | 2022 | Growth | 800 | 2026-05-04 | Example Assurance LLP`,
  ],
  [
    'contact',
    'People',
    `Name | Firm | Role | Email | Joined | Office
Sample Morgan | Example Growth Partners | Partner | morgan@example.com | 2018 | Chicago
Sample Casey | Trial Maple Capital | Principal | casey@example.com | 2020 | London`,
  ],
  [
    'client_commitment',
    'Clients',
    `Client | Vehicle | Commitment | Side letter | MFN | Fee | Reporting
Sample Teachers Retirement Plan | Sample Beach Co-Invest II | 75,000,000 | Yes | Yes | 0.75% | ILPA
Mock County Pension Fund | Sample Beach Co-Invest II | 30,000,000 | No | No | 1.00% | Letter`,
  ],
];

describe('a list of the book that looks like one of them', () => {
  it.each(
    [...RECORDS, ...WITH_ITS_HEADINGS].map(
      (one, i) => [`${i + 1}. ${one[0]} on "${one[1]}"`, one] as const,
    ),
  )('is read as before: %s', (_, [kind, tab, lines]) => {
    const reading = read(tab, lines);
    expect(sheetOf(reading).findings.map(({ code }) => code)).not.toContain(OTHER_LIST);
    expect(sheetOf(reading)).toMatchObject({ use: true, kind });
    expect(reading.rows.length).toBeGreaterThan(0);
  });
});
