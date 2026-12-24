import type { BookCell, BookGrid } from './reading.js';

/*
 * The entry workbook as it was given out on 2026-12-22, with made-up records typed under its
 * headings: its sheets, the line over each one, its headings and what a person or a program
 * writes under them. Teams fill in the file they were given, so what is here is never changed to
 * suit the reader: a later workbook is another list beside this one.
 */

export interface SentSheet {
  name: string;
  /** The line over the headings. */
  over: string;
  headings: readonly string[];
  rows: readonly (readonly string[])[];
}

const sent = (name: string, over: string, table: string): SentSheet => {
  const [headings = [], ...rows] = table.split('\n').map((line) => line.split('|'));
  return { name, over, headings, rows };
};

const cellOf = (text: string): BookCell => {
  if (text === '') return { text, kind: 'empty', percent: false };
  const number = /^-?\d+(?:\.\d+)?$/.test(text);
  return { text, kind: number ? 'number' : 'text', percent: false };
};
export const gridOfLines = (name: string, lines: readonly (readonly string[])[]): BookGrid => ({
  name,
  rows: lines.map((line) => line.map(cellOf)),
});

/** A sheet as the workbook has it, with other rows when they are given. */
export const sentGrid = ({ name, over, headings, rows }: SentSheet, other = rows): BookGrid =>
  gridOfLines(name, [[over], headings, ...other]);

/** The sheets that take records. */
export const SENT_SHEETS: readonly SentSheet[] = [
  sent(
    'Vehicles',
    'One of our own funds or accounts. Needed: Vehicle.',
    `Vehicle|Type|Vintage|Currency|Final close|Investment period end|Term end
Example Co-Invest Fund I|Co-invest fund|2021|USD|2022-03-31|2026-03-31|2031-03-31
Example Primary Program|Primary program (fund of funds)|2019|USD|||`,
  ),
  sent(
    'Clients',
    'An investor in our vehicles. Needed: Client.',
    `Client
Example Pension Plan
Example Insurance Company`,
  ),
  sent(
    'Sponsors',
    'A private equity manager we invest with. Needed: Sponsor.',
    `Sponsor|Tier|Headquarters region|Description
Example Pine Partners|Core relationship|North America|Mid-market buyouts.
Example Oak Capital|Active|Europe|`,
  ),
  sent(
    'Sponsor funds',
    "One of a sponsor's funds. Needed: Sponsor fund and Sponsor.",
    `Sponsor fund|Sponsor|Vintage|Strategy|Target size|Hard cap|Final size|Currency|Management fee|Carried interest|Preferred return|Investment period end|Term end
Example Pine Partners V|Example Pine Partners|2020|Buyout|||2850000000|USD|1.75%|20%|8%||
Example Oak Capital IV|Example Oak Capital|2022|Growth|900000000|||USD|||||`,
  ),
  sent(
    'Companies',
    'A company we hold, directly or through a fund. Needed: Company.',
    `Company|Sector|Geography|Description|Also known as|Head office city|Head office country
Example Cedar Holdings|Software|North America|Scheduling software for clinics.|Cedar Topco LLC|Austin|United States
Example Maple Diagnostics|Healthcare|Europe||||`,
  ),
  sent(
    'Client commitments',
    'What a client committed to one of our vehicles. Needed: Client, Vehicle and Commitment.',
    `Client|Vehicle|Commitment|Currency|Commitment date|Closing|Share of the vehicle
Example Pension Plan|Example Co-Invest Fund I|50000000|USD|2021-02-15|1|62.5%
Example Insurance Company|Example Co-Invest Fund I|30000000|USD|2021-06-30|2|37.5%`,
  ),
  sent(
    'Fund commitments',
    "What one of our vehicles committed to a sponsor's fund and, when given, how it stands at a date. Needed: Vehicle, Sponsor fund and Commitment.",
    `Vehicle|Sponsor fund|Sponsor|Client|Commitment|Currency|Commitment date|Vintage|Strategy|As of|Paid in to date|Distributions to date|Recallable distributions to date|Unfunded|Value|Stated multiple|Stated IRR|Note
Example Primary Program|Example Pine Partners V|Example Pine Partners||40000000|USD|2020-06-30|2020|Buyout|2026-09-30|31500000|9250000|1200000|9700000|36800000|1.46|14.2%|Fund tracker.xlsx, Commitments, row 14`,
  ),
  sent(
    'Holdings',
    'What one of our investments cost, paid back and is worth at a date. Needed: Company, Vehicle, As of and one of Cost, Paid in to date, Value or Commitment.',
    `Investment number|Company|Vehicle|Sponsor|Sponsor fund|Deal type|Investment date|Exit date|Sector|Geography|Currency|As of|Commitment|Cost|Paid in to date|Distributions to date|Unfunded|Value|Ownership|Stated multiple|Stated IRR|Note
CI-014|Example Cedar Holdings|Example Co-Invest Fund I|Example Pine Partners|Example Pine Partners V|Co-investment (equity)|2021-05-14||Software|North America|USD|2026-09-30|15000000|12500000|14000000|3200000|1000000|21750000|4.2%|1.78|17.5%|Holdings Q3.xlsx, Summary, row 9
CI-015|Example Maple Diagnostics|Example Co-Invest Fund I|Example Oak Capital||Continuation vehicle (single asset)|2023-11-02||Healthcare|Europe|USD|2026-09-30||8000000|8000000|0||9100000||||`,
  ),
  sent(
    'Fund holdings',
    "A company a sponsor's fund holds. Needed: Sponsor fund and Company.",
    `Sponsor fund|Company|Sponsor|Sector|Geography|As of|Fund's cost|Fund's value|Fund's ownership|Currency
Example Pine Partners V|Example Birch Systems|Example Pine Partners|Software|North America|2026-06-30|120000000|185000000|62%|USD
Example Pine Partners V|Example Cedar Holdings|Example Pine Partners|Software||2026-06-30|300000000|510000000|55%|USD`,
  ),
  sent(
    'Cash flows',
    'Money that moved between one of our vehicles and an investment or a fund on a day. Needed: Date, one of Investment number, Company or Sponsor fund and Amount.',
    `Date|Investment number|Company|Sponsor fund|Vehicle|Client|Type|Amount|Currency|Note
2021-05-14|CI-014|Example Cedar Holdings||Example Co-Invest Fund I||Contribution|12000000|USD|Closing
2023-02-01|CI-014|Example Cedar Holdings||Example Co-Invest Fund I||Contribution|2000000|USD|
2025-06-20|CI-014|Example Cedar Holdings||Example Co-Invest Fund I||Distribution|3200000|USD|
2020-09-15|||Example Pine Partners V|Example Primary Program||Contribution|31500000|USD|
2024-12-18|||Example Pine Partners V|Example Primary Program||Distribution|8050000|USD|
2025-03-28|||Example Pine Partners V|Example Primary Program||Recallable distribution|1200000|USD|`,
  ),
  sent(
    'Values',
    'What an investment or a fund holding is worth at a date. Needed: As of, Value and one of Investment number, Company or Sponsor fund.',
    `Investment number|Company|Sponsor fund|Vehicle|As of|Value|Currency|Method|Note
CI-014|Example Cedar Holdings||Example Co-Invest Fund I|2025-12-31|19800000|USD|Sponsor mark|
CI-014|Example Cedar Holdings||Example Co-Invest Fund I|2026-03-31|20400000|USD|Sponsor mark|
CI-014|Example Cedar Holdings||Example Co-Invest Fund I|2026-06-30|20900000|USD|Sponsor mark|
||Example Pine Partners V|Example Primary Program|2026-06-30|36100000|USD|Sponsor mark|`,
  ),
  sent(
    'Capital account statements',
    "What a fund's administrator states about our account for a period (a PCAP). Needed: Period end, one of Investment number, Sponsor fund or Company and one of Closing balance, Contributions to date, Distributions to date, Unfunded or Opening balance.",
    `Investment number|Sponsor fund|Company|Vehicle|Client|Period end|Period start|Currency|Opening balance|Contributions in the period|Distributions in the period|Fees and expenses in the period|Net gain or loss in the period|Closing balance|Commitment|Contributions to date|Distributions to date|Recallable distributions to date|Unfunded|Stated multiple|Stated IRR|Note
|Example Pine Partners V||Example Primary Program||2026-06-30|2026-04-01|USD|34700000|1500000|800000|120000|820000|36100000|40000000|31500000|9250000|1200000|9700000|1.44|13.9%|Q2 statement.pdf, page 2`,
  ),
  sent(
    'Company quarters',
    "A company's own figures for one quarter. Needed: Quarter end, one of Investment number or Company and one of Revenue, last twelve months, EBITDA, last twelve months, Enterprise value, Net debt, Cash, Total equity value or Commentary.",
    `Investment number|Company|Vehicle|Quarter end|Revenue, last twelve months|EBITDA, last twelve months|Enterprise value|Net debt|Cash|Total equity value|Currency|Commentary|At entry
CI-014|Example Cedar Holdings||2021-06-30|41000000|8200000|98000000|36000000|4000000|62000000|USD||Yes
CI-014|Example Cedar Holdings||2026-09-30|84200000|19600000|245000000|71000000|9000000|174000000|USD|Two add-ons closed; margin up on pricing.|`,
  ),
  sent(
    'Capital notices',
    'A capital call or a distribution a sponsor gave notice of. Needed: Type, Vehicle, Notice date, Due date, Amount and one of Investment number, Sponsor fund or Company.',
    `Type|Investment number|Sponsor fund|Company|Vehicle|Notice date|Due date|Amount|Currency|Note
Capital call||Example Pine Partners V||Example Primary Program|2026-12-01|2026-12-15|1750000|USD|Notice of Dec 1, page 1`,
  ),
  sent(
    'Contacts',
    'A person at a sponsor. Needed: Name, Sponsor and Email.',
    `Name|Sponsor|Email|Title
Sam Example|Example Pine Partners|sam@example.com|Partner`,
  ),
  sent(
    'Deals',
    'An opportunity in the pipeline. Needed: Deal name and Sponsor.',
    `Deal name|Company|Sponsor|Sponsor fund|Deal type|Sector|Geography|Date received|Target commitment|Currency|Source|Stage
Project Example|Example Maple Labs|Example Pine Partners||Co-investment (equity)|Healthcare|North America|2026-11-03|20000000|USD|Sponsor call|Diligence`,
  ),
  sent(
    'Base cases',
    'What the sponsor planned for one investment when we made it, up to the planned exit. Needed: Company, Case date, Planned exit, Exit multiple, Gross multiple and Gross IRR. The portal reads this sheet next.',
    `Investment number|Company|Vehicle|Case date|Planned exit|Exit multiple|Gross multiple|Gross IRR|Currency|Note
CI-014|Example Cedar Holdings|Example Co-Invest Fund I|2021-05-14|2026-05-31|12.5|2.4|19%|USD|IC memo, page 18`,
  ),
  sent(
    'Base case years',
    'One date of a base case: what the company was planned to earn and owe by then. Needed: Company, Case date and Period end. The portal reads this sheet next.',
    `Investment number|Company|Vehicle|Case date|Period end|Revenue, last twelve months|EBITDA, last twelve months|Net debt|Currency
CI-014|Example Cedar Holdings|Example Co-Invest Fund I|2021-05-14|2022-12-31|45000000|9000000|60000000|USD
CI-014|Example Cedar Holdings|Example Co-Invest Fund I|2021-05-14|2023-12-31|56000000|11800000|55000000|USD
CI-014|Example Cedar Holdings|Example Co-Invest Fund I|2021-05-14|2024-12-31|67000000|14600000|50000000|USD
CI-014|Example Cedar Holdings|Example Co-Invest Fund I|2021-05-14|2025-12-31|78000000|17400000|45000000|USD`,
  ),
  sent(
    'Commitment plan',
    'How much a vehicle plans to commit to funds of one vintage year. Needed: Vehicle, Year and Planned commitments. The portal reads this sheet next.',
    `Vehicle|Year|Planned commitments|Currency
Example Primary Program|2026|50000000|USD
Example Primary Program|2027|50000000|USD`,
  ),
  sent(
    'Exchange rates',
    'What one unit of a currency was worth in US dollars on a day. Only for holdings in other currencies. Needed: Date, Currency and US dollars for one unit. The portal reads this sheet next.',
    `Date|Currency|US dollars for one unit|Note
2026-09-30|EUR|1.0832|Custodian`,
  ),
  sent(
    'Securities',
    'One class of shares or notes of a company we hold directly, with its terms and what we have of it. Needed: Company, Class and Type. The portal reads this sheet next.',
    `Investment number|Company|Vehicle|Class|Type|Terms from|Shares held|Cost|Cost per share|Issue price|Rank in a sale|Liquidation preference|Preference on|Participation|Participation cap|Dividend or interest rate|Cumulative|Dividend form|Compounding|Accrues from|Convertible|Conversion price|Conversion ratio|Accrued on conversion|Anti-dilution|Exercise price|Expiry|Maturity|Votes per share|Shares outstanding|Currency|Note
CI-014|Example Cedar Holdings|Example Co-Invest Fund I|Series B Preferred|Preferred|2021-05-14|1250000|12500000|10|10|1|1|Issue price and accrued dividends|Non-participating||8%|Yes|Accrues to the preference|Quarterly|2021-05-14|Yes||2||Weighted average||||1|30000000|USD|`,
  ),
  sent(
    'Security rights',
    'One right that comes with a class of shares, in plain words. Needed: Company, Class, Right and Summary. The portal reads this sheet next.',
    `Investment number|Company|Vehicle|Class|Right|Summary|Changes who is paid what|Note
CI-014|Example Cedar Holdings|Example Co-Invest Fund I|Series B Preferred|Board seat|Holders appoint one director while they hold 5%.|No|`,
  ),
];

/** Said at the end of a sheet's line in that workbook, where the portal did not read it yet. */
export const READ_NEXT = ' The portal reads this sheet next.';
/**
 * The lines that say more now: of such a sheet, what its rows hold and what each of them needs; of
 * notices, that one may be for a client's own account.
 */
export const SAID_ANEW: Readonly<Record<string, string>> = {
  'Capital notices':
    'A capital call or a distribution a sponsor gave notice of. Needed: Type, Notice date, Due date, Amount, one of Investment number, Sponsor fund or Company and one of Vehicle or Client.',
  'Base case years':
    'One date of a base case: what the company was planned to earn and owe by then. Needed: Company, Case date, Period end and one of Revenue, last twelve months, EBITDA, last twelve months or Net debt.',
  Securities:
    'One class of shares or notes of a company, what we hold of it and what it entitles to. Needed: Class, Type and one of Investment number or Company.',
  'Security rights':
    'One right that comes with a class of shares, in the words of the document. Needed: Class, Right, Summary and one of Investment number or Company.',
};
/** The line over a sheet of that workbook as the portal says it once it reads the sheet. */
export const lineNow = ({ name, over }: Pick<SentSheet, 'name' | 'over'>): string =>
  SAID_ANEW[name] ?? over.replace(READ_NEXT, '');

/** The three that explain them, the long one cut to some of its lines. */
const EXPLAINS: readonly (readonly [string, string])[] = [
  [
    'Read me',
    `Portfolio Beach entry workbook||
One sheet for each kind of record. Fill the sheets you have data for and leave the rest empty.||
Then add the file in the portal. It shows you everything it read before anything is recorded.||
||
What helps most, in this order||
1|Holdings|Each company we invested in directly, one row for each vehicle that holds it, at the latest quarter end.
2|Fund commitments|Each sponsor's fund we committed to, one row for each vehicle, at the latest quarter end.
3|Cash flows|Every payment on its own date, from the first one. IRR cannot be worked out without them.
4|Values|What each holding and fund was worth at each past quarter end, as far back as you have it.
5|Company quarters|Each company's own figures: the quarter we invested and every quarter since.
6|Client commitments|What each client committed to each vehicle.
7|Base cases, Securities|What was planned when we invested, and the shares or notes we hold with their terms.
||
Rules||
1|Keep the sheet names and the headings as they are. Row 1 explains the sheet, row 2 has the headings, and records start in row 3, one record in each row.|
2|Copy figures. Never estimate one, round one or fill one in. When the source has no figure, leave the cell empty. Write 0 only where the source says 0.|
3|Two sums are allowed, when every part of them is in the source: twelve months from four quarters, and net debt from debt and cash. Say so in Note or Commentary.|
4|Write whole amounts: 12500000, never 12.5 or 12.5M. Keep each amount in its own currency and name it in Currency. Never convert.|
5|Write dates as 2026-09-30, percentages as 12.5% and multiples as 1.8.|
6|Spell a company, fund, sponsor, vehicle or client the same way on every sheet. When the source uses two names for one company, pick one and put the other in Also known as.|
7|A column with a list takes a value from the Lists sheet. When none fits, write what the source says: the portal asks you once what it means.|
8|A sponsor's fund goes on Fund commitments. A company we invested in directly goes on Holdings.|
9|No totals, no blank rows between records, no merged cells and no formulas.|
10|Say where each row comes from in Note: the file, the sheet and the row, or the page.|
||
Headings||
|Needed|A row cannot be recorded without it.
|When you have it|Fill it when the source gives it. Row 1 says where one of several is needed.
|Next|The portal reads these columns and sheets in the next version, and until then leaves them out and says so. Fill them if you have the data.
||
Statements, notices and reports in PDF||
Keep them as files and add them in the portal as they are. Nothing in them has to be typed in here.||
||
Field guide says what every column means, with an example. Lists has the values to choose from.||`,
  ],
  [
    'Field guide',
    `Sheet|Column|Needed|What it is|How to write it|Example|Read
Vehicles|Vehicle|Yes|The name of one of our own funds or accounts.|The name, spelled the same on every sheet.|Example Co-Invest Fund I|Now
Vehicles|Type||What sort of vehicle it is.|One of: Co-invest fund; CV fund; Primary program (fund of funds); Private credit vehicle; Client separately managed account.|Co-invest fund|Now
Vehicles|Vintage||The year it started investing.|Four digits.|2021|Now
Vehicles|Currency||The currency it keeps its books in.|Three letters: USD, EUR, GBP.|USD|Now
Vehicles|Final close||The date of its final close. Empty while it is still open.|Year, month, day: 2026-09-30.|2022-03-31|Now
Vehicles|Investment period end||The last day it can make new investments.|Year, month, day: 2026-09-30.|2026-03-31|Next
Vehicles|Term end||The day the vehicle ends, without extensions.|Year, month, day: 2026-09-30.|2031-03-31|Next
Sponsors|Sponsor|Yes|A private equity manager (GP) we invest with or are looking at.|The name, spelled the same on every sheet.|Example Pine Partners|Now
Sponsors|Tier||How close the relationship is, in your own judgment.|One of: Core relationship; Active; Watch; New.|Core relationship|Now
Sponsors|Headquarters region||Where its head office is.|One of: North America; Europe; Asia Pacific; Other.|North America|Now
Sponsors|Description||One or two sentences.|Text.|Mid-market buyouts in software and healthcare.|Now
Sponsor funds|Sponsor fund|Yes|One of a sponsor's funds, by its full name.|The name, spelled the same on every sheet.|Example Pine Partners V|Now
Sponsor funds|Sponsor|Yes|The manager of the fund.|The name, spelled the same on every sheet.|Example Pine Partners|Now
Sponsor funds|Vintage||The fund's vintage year.|Four digits.|2020|Now
Sponsor funds|Strategy||What the fund does.|One of: Buyout; Growth; Private credit; Secondaries.|Buyout|Now
Sponsor funds|Target size||The size it set out to raise.|The whole amount: 12500000. Never 12.5 or 12.5M.|2500000000|Now
Sponsor funds|Hard cap||The most it may raise.|The whole amount: 12500000. Never 12.5 or 12.5M.|3000000000|Now
Sponsor funds|Final size||The size at its final close.|The whole amount: 12500000. Never 12.5 or 12.5M.|2850000000|Now
Sponsor funds|Currency||The currency of the three sizes.|Three letters: USD, EUR, GBP.|USD|Now
Sponsor funds|Management fee||The yearly fee, as the fund's documents state it.|A percentage: 12.5%.|1.75%|Next
Sponsor funds|Carried interest||The manager's share of the profit.|A percentage: 12.5%.|20%|Next
Sponsor funds|Preferred return||The yearly return investors get before carried interest.|A percentage: 12.5%.|8%|Next
Sponsor funds|Investment period end||The last day the fund can make new investments.|Year, month, day: 2026-09-30.|2026-06-30|Next
Sponsor funds|Term end||The day the fund ends, without extensions.|Year, month, day: 2026-09-30.|2030-06-30|Next
Holdings|Investment number||Your own number or code for the investment, the same on every sheet. Leave it empty when you have none: the portal gives one.|Text.|CI-014|Now
Holdings|Company|Yes|The company we invested in.|The name, spelled the same on every sheet.|Example Cedar Holdings|Now
Holdings|Vehicle|Yes|The vehicle of ours that holds it. A company held by two vehicles is two rows.|The name, spelled the same on every sheet.|Example Co-Invest Fund I|Now
Holdings|Sponsor||The manager (GP) that leads the investment.|The name, spelled the same on every sheet.|Example Pine Partners|Now
Holdings|Sponsor fund||The manager's fund we invested beside, when there is one.|The name, spelled the same on every sheet.|Example Pine Partners V|Now
Holdings|Deal type||What sort of investment it is.|One of: Co-investment (equity); Continuation vehicle (single asset); Continuation vehicle (multi asset); Primary fund commitment; Private credit.|Co-investment (equity)|Now
Holdings|Investment date||The date we first invested.|Year, month, day: 2026-09-30.|2021-05-14|Now
Holdings|Exit date||The date we were fully out. Empty while we still hold it.|Year, month, day: 2026-09-30.||Now
Holdings|Sector||The company's sector.|One of: Software; Healthcare; Industrials; Consumer; Business services; Financial services; Energy transition.|Software|Now
Holdings|Geography||Where the company is run from.|One of: North America; Europe; Asia Pacific; Other.|North America|Now
Holdings|Currency||The currency of every amount in the row.|Three letters: USD, EUR, GBP.|USD|Now
Holdings|As of|Yes|The date of the figures in the row, normally the latest quarter end.|Year, month, day: 2026-09-30.|2026-09-30|Now
Holdings|Commitment|One of Cost, Paid in to date, Value or Commitment|What we committed to the investment.|The whole amount: 12500000. Never 12.5 or 12.5M.|15000000|Now
Holdings|Cost|One of Cost, Paid in to date, Value or Commitment|What is still invested at that date, at cost.|The whole amount: 12500000. Never 12.5 or 12.5M.|12500000|Now
Holdings|Paid in to date|One of Cost, Paid in to date, Value or Commitment|Everything paid in since the start.|The whole amount: 12500000. Never 12.5 or 12.5M.|14000000|Now
Holdings|Distributions to date||Everything received since the start.|The whole amount: 12500000. Never 12.5 or 12.5M.|3200000|Now
Holdings|Unfunded||What can still be called.|The whole amount: 12500000. Never 12.5 or 12.5M.|1000000|Now
Holdings|Value|One of Cost, Paid in to date, Value or Commitment|What our stake is worth at that date (fair value, NAV). 0 once it is sold.|The whole amount, with a minus sign when it is negative: -250000.|21750000|Now
Holdings|Ownership||Our share of the company.|A percentage: 12.5%.|4.2%|Now
Holdings|Stated multiple||The multiple the source states. The portal works out its own.|A number: 1.8.|1.78|Now
Holdings|Stated IRR||The IRR the source states. The portal works out its own.|A percentage: 12.5%.|17.5%|Now
Holdings|Note||Where the row comes from: file, sheet, row.|Text.|Holdings Q3.xlsx, Summary, row 9|Now`,
  ],
  [
    'Lists',
    `Vehicle type|Deal type|Sector|Geography|Strategy|Sponsor tier|Cash flow type|Notice type|Valuation method|Yes or no|Deal stage|Security type|Preference on|Participation|Dividend form|Compounding|Accrued on conversion|Anti-dilution|Security right
Co-invest fund|Co-investment (equity)|Software|North America|Buyout|Core relationship|Contribution|Capital call|Sponsor mark|Yes|Sourced|Common|Issue price|Non-participating|Paid in cash|Simple|Given up on conversion|None|Redemption
CV fund|Continuation vehicle (single asset)|Healthcare|Europe|Growth|Active|Distribution|Distribution|Market multiple|No|Screening|Preferred|Issue price and accrued dividends|Fully participating|Accrues to the preference|Monthly|Converts with the shares|Full ratchet|Mandatory conversion
Primary program (fund of funds)|Continuation vehicle (multi asset)|Industrials|Asia Pacific|Private credit|Watch|Fee|Equalization|Discounted cash flow||Prescreen|Shareholder loan note|Stated amount|Capped participation|Paid in shares|Quarterly|Paid on conversion|Weighted average|Pay to play
Private credit vehicle|Primary fund commitment|Consumer|Other|Secondaries|New|Expense|Interest payment|Cost||Diligence|Convertible note|||Chosen at each payment|Semiannual|||Protective provision
Client separately managed account|Private credit|Business services||||Interest|Principal repayment|Par plus accrued (credit)||IC|SAFE||||Annual|||Board seat
||Financial services||||Principal|Fee notice|Weekly report value||Approved|Warrant|||||||Pre-emptive right
||Energy transition||||Recallable distribution||Indication from sponsor report||Closing|Option|||||||Right of first refusal
||||||||||Closed|Profits interest|||||||Co-sale`,
  ],
];
export const SENT_EXPLAINS: readonly BookGrid[] = EXPLAINS.map(([name, table]) =>
  gridOfLines(
    name,
    table.split('\n').map((line) => line.split('|')),
  ),
);

/** The whole file, in its order. */
export const sentWorkbook = (): BookGrid[] => {
  const [readMe, ...others] = SENT_EXPLAINS;
  return [readMe ?? [], ...SENT_SHEETS.map((sheet) => sentGrid(sheet)), ...others].flat();
};
