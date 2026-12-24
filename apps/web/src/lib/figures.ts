/*
 * What each figure of the pages is, in the words a reader of them needs. The rule and its edge
 * cases are docs/08: a change there that a reader would notice changes the line here with it.
 */

/** One figure: a table's row, so its sentences carry no full stop. */
export interface Figure {
  name: string;
  /** The other names a page or a file gives it. */
  also: readonly string[];
  is: string;
  /** When a page shows the missing sign in its place, and never a 0 or a figure of another day. */
  open: string | null;
}

export interface FigureGroup {
  title: string;
  figures: readonly Figure[];
}

/** Said where nobody gave a figure of a company's quarter. */
const NOT_GIVEN = 'It is not on record for that quarter';
/** What the change of a company since entry is worked out from. */
const NO_DRIVERS =
  'EBITDA, enterprise value or net debt is missing at entry or in the latest quarter, or EBITDA is zero or less in one of them';
const NO_DRIVERS_OF_OURS = `${NO_DRIVERS}. At our entry stake also when our gain or that stake is open`;
/** Whose change each of the three is, on the two pages that show them. */
const WHOSE =
  "of the whole company on an investment's page, and at our entry stake on Value creation";
const NO_PLAN = 'No amount is planned for that year';

export const FIGURE_GROUPS: readonly FigureGroup[] = [
  {
    title: 'Money in and out',
    figures: [
      {
        name: 'Invested',
        also: ['Invested capital', 'Paid in', 'Contributions', 'Called'],
        is: 'Everything paid in to date. Fees and expenses paid beside an investment are not in it, but its IRR counts them, and so do the contributions of a year on Performance',
        open: 'Nothing was paid in yet, or a payment is neither on record nor held in a total that a schedule or a statement gives',
      },
      {
        name: 'Remaining cost',
        also: [],
        is: 'What is still invested in what is held: the last cost on record, and what was paid in since. The cost of a part that was sold is no longer in it',
        open: 'What was invested is not on record, or nothing of it is held any more',
      },
      {
        name: 'Distributions',
        also: ['Received', 'Distributed'],
        is: 'Everything received to date: distributions, interest, principal, and money that can be called again',
        open: 'What was invested is open, what came back is neither on record nor stated, a statement says that more came back than is on record, or the money of a sale is missing',
      },
      {
        name: 'Committed',
        also: ['Commitment', 'Our commitment', 'LP commitments'],
        is: 'What a vehicle has promised to pay into a fund, or a client into a vehicle or a fund. LP commitments are those of all the clients of a vehicle together',
        open: null,
      },
      {
        name: 'Unfunded',
        also: [],
        is: 'Committed, less what was called, plus what came back and can be called again. Where only a statement says what was called, it is what that statement says may still be called, brought up to date by the payments since. Below zero it is marked Over-called',
        open: 'No payment and no statement is on record yet, or a call is missing and no later statement says what may still be called',
      },
      {
        name: 'Fees and expenses',
        also: [],
        is: 'What was paid beside the contributions. It counts in what went out and in every IRR, never as invested',
        open: null,
      },
      {
        name: 'Paid out',
        also: [],
        is: 'Everything that went out: contributions, fees and expenses',
        open: null,
      },
      {
        name: 'Net',
        also: ['Cumulative net'],
        is: 'What was received less what was paid out, fees and expenses with it: of a year on Performance, of the payments listed on Cash flows. Cumulative net adds up the years so far. Only payments with a date are in any of them',
        open: null,
      },
    ],
  },
  {
    title: 'Value',
    figures: [
      {
        name: 'NAV',
        also: ['Current NAV'],
        is: 'What an investment is worth on the day shown: its last approved value, plus what was paid in and less what was received since that value, and never below zero',
        open: 'An investment has no approved value, and then a total it belongs to is open too. It is never counted as 0. The line below the figures says what the others come to, and Exposure adds up only those',
      },
      {
        name: 'Held directly',
        also: [],
        is: 'The NAV of the positions our vehicles have in companies themselves, with what is still owed for one that was sold. With the NAV of our positions in funds it is the NAV of everything',
        open: 'None of them has an approved value. Where only some have none, the figure is of the others and the line under it says so',
      },
      {
        name: 'Fair value',
        also: ['Mark'],
        is: 'The value given for one day. It counts once it is approved (Locked), and the NAV starts from the latest one that is',
        open: null,
      },
      {
        name: 'Prior fair value',
        also: [],
        is: 'The approved value for the end of the quarter before',
        open: 'No approved value is on record for that quarter. No other quarter is taken in its place',
      },
      {
        name: 'Change',
        also: [],
        is: 'A value against the one beside it, in percent: a fair value against the prior one, or a suggested value against the one on record',
        open: 'The value beside it is not on record, or is zero',
      },
      {
        name: 'Suggested mark',
        also: [],
        is: 'The value of our part that a statement or a report on file comes to. It counts for nothing until somebody takes it over and it is approved',
        open: null,
      },
      {
        name: 'Current mark',
        also: [],
        is: 'The approved value on record that a suggested one is set against',
        open: 'No approved value is on record',
      },
      {
        name: 'Net of flows',
        also: [],
        is: 'How far the value itself moved from the current mark to the suggested one: the change, less what was paid in and plus what was received in the quarter',
        open: 'The statement does not say what was paid in and received in the quarter, or does not start from our approved value of the quarter before',
      },
      {
        name: 'Still owed',
        also: [],
        is: 'What a sale has yet to pay: a value given since the sale, such as a part held back, or else the last value, for up to 90 days, until the money is on record. It counts in the NAV',
        open: 'No value is on record for it, or the 90 days are over and what the sale brought is not on record',
      },
      {
        name: 'Gain',
        also: ['Our gain'],
        is: 'Distributions plus NAV, less what was invested. The gain of a part that was sold is what it brought and still brings, less what it had cost',
        open: 'One of the three is open, or no money of the part is on record',
      },
    ],
  },
  {
    title: 'Returns',
    figures: [
      {
        name: 'DPI',
        also: [],
        is: 'Distributions / invested: what has come back for each dollar paid in',
        open: 'Either is open, or nothing was paid in',
      },
      {
        name: 'RVPI',
        also: [],
        is: 'NAV / invested: what is still held for each dollar paid in',
        open: 'Either is open, or nothing was paid in',
      },
      {
        name: 'TVPI',
        also: [],
        is: "(Distributions + NAV) / invested: DPI and RVPI together. For a commitment to a fund it is after the fund manager's own fees",
        open: 'One of the three is open, or nothing was paid in',
      },
      {
        name: 'Gross MOIC',
        also: ['MOIC', 'Multiple'],
        is: 'The same ratio as TVPI under its other name, for one investment or for all together. Gross is before the fees and the carry of our own vehicles. The multiple of a part that was sold is what it brought and still brings / what it had cost',
        open: 'Distributions, NAV or what was invested is open, or nothing was paid in. For a part: it had cost nothing, or no payment for it is on record',
      },
      {
        name: 'Gross IRR',
        also: ['IRR'],
        is: 'The yearly return over the dates and amounts of all payments, fees included, up to the last approved value and with that value at the end. Once a sale is paid, over the payments alone',
        open: 'Payments are known only as totals without their dates, a payment or a value is missing, or no rate fits the payments. It shows NM, not meaningful, while less than a year lies between the first payment and the last payment or value, or where more than one rate fits',
      },
      {
        name: 'Holding period',
        also: [],
        is: 'Years of 365 days from the first contribution to the exit, for an investment that was sold. Where payments are not all on record, from the investment date somebody gave',
        open: 'Nothing was paid in, or payments are not all on record and nobody gave an investment date',
      },
    ],
  },
  {
    title: 'A part that was sold',
    figures: [
      {
        name: 'Part sold',
        also: [],
        is: 'The share that went, of what was held just before the sale',
        open: null,
      },
      {
        name: 'Cost of the part',
        also: [],
        is: 'What the part had cost: in proportion to the share that went, unless our records say otherwise',
        open: null,
      },
      {
        name: 'Still to come',
        also: [],
        is: 'What a buyer holds back or pays later for the part, until its payment is on record',
        open: null,
      },
    ],
  },
  {
    title: "A company's figures",
    figures: [
      {
        name: 'LTM',
        also: ['Twelve months ending'],
        is: 'The twelve months up to the end of the quarter, for revenue and EBITDA. Enterprise value, net debt, cash and equity are those of its last day',
        open: null,
      },
      {
        name: 'Revenue',
        also: [],
        is: 'Sales of the twelve months, as the figures of the quarter give them',
        open: NOT_GIVEN,
      },
      {
        name: 'EBITDA',
        also: [],
        is: 'Earnings before interest, taxes, depreciation and amortization of the twelve months, as the figures of the quarter give them. An adjusted figure is taken as it is given',
        open: NOT_GIVEN,
      },
      {
        name: 'Enterprise value',
        also: ['EV'],
        is: 'The value of the whole company with its net debt, as the figures of the quarter give it',
        open: NOT_GIVEN,
      },
      {
        name: 'Net debt',
        also: [],
        is: 'Debt less cash, as the figures of the quarter give it',
        open: NOT_GIVEN,
      },
      {
        name: 'EV / EBITDA',
        also: ['EV / EBITDA at entry'],
        is: 'Enterprise value / EBITDA of the twelve months: the multiple the company is valued at',
        open: 'Enterprise value or EBITDA is not on record, or EBITDA is zero or less',
      },
      {
        name: 'Net debt / EBITDA',
        also: ['Leverage', 'Net debt / EBITDA at entry'],
        is: 'Net debt / EBITDA of the twelve months',
        open: 'Net debt or EBITDA is not on record, or EBITDA is zero or less',
      },
      {
        name: 'EBITDA margin',
        also: ['Margin'],
        is: 'EBITDA / revenue, both of the twelve months',
        open: 'EBITDA or revenue is not on record, or revenue is zero or less',
      },
      {
        name: 'Equity value',
        also: ['Company equity value'],
        is: 'Enterprise value less net debt, for the whole company and not our share',
        open: 'Either is not on record',
      },
      {
        name: 'Equity',
        also: [],
        is: 'The equity of the company as the figures of the quarter give it. It is not worked out, as the equity value is',
        open: NOT_GIVEN,
      },
      {
        name: 'Year on year',
        also: ['YoY'],
        is: "Revenue or EBITDA of the twelve months up to a quarter's end against those up to the same quarter's end a year earlier",
        open: 'That quarter is not on record, or its figure is missing, zero or less. No other quarter is taken in its place',
      },
    ],
  },
  {
    title: 'Since we invested',
    figures: [
      {
        name: 'Since entry',
        also: ['Change since entry'],
        is: 'The latest approved quarter against the quarter marked as the one at entry, which the pages call the entry snapshot. Value creation stops at the exit of an investment that was sold',
        open: 'No approved quarter is marked as the one at entry, no other approved quarter is on record, or the figure at entry is missing, zero or less',
      },
      {
        name: 'Revenue growth',
        also: [],
        is: 'The change in revenue since entry, in percent',
        open: 'Revenue is missing at entry or in the latest quarter, or was zero or less at entry',
      },
      {
        name: 'Multiple change',
        also: [],
        is: 'EV / EBITDA in the latest approved quarter less EV / EBITDA at entry',
        open: 'EV / EBITDA is open at entry or in the latest quarter',
      },
      {
        name: 'Mark growth',
        also: [],
        is: 'What an investment has gained, in percent of what was invested: Gross MOIC less 1',
        open: 'Gross MOIC is open',
      },
    ],
  },
  {
    title: 'Where our gain came from',
    figures: [
      {
        name: 'Entry stake',
        also: [],
        is: "What we invested / the company's equity value at entry: the share at which Value creation counts the growth of the company as ours",
        open: "What we invested is open, or the company's equity value at entry is not known, or is zero or less",
      },
      {
        name: 'EBITDA growth',
        also: [],
        is: `The change in EBITDA since entry, at the multiple paid at entry, in dollars: ${WHOSE}. Under Since entry the same name is the change in percent`,
        open: NO_DRIVERS_OF_OURS,
      },
      {
        name: 'Multiple expansion',
        also: [],
        is: `The change in EV / EBITDA since entry, times EBITDA of the latest approved quarter: ${WHOSE}, where its column is headed Multiple`,
        open: NO_DRIVERS_OF_OURS,
      },
      {
        name: 'Debt paydown',
        also: [],
        is: `Net debt at entry less net debt in the latest approved quarter: ${WHOSE}`,
        open: NO_DRIVERS_OF_OURS,
      },
      {
        name: 'Equity value change',
        also: [],
        is: "The company's equity value in the latest approved quarter less that at entry: EBITDA growth, multiple expansion and debt paydown together",
        open: NO_DRIVERS,
      },
      {
        name: 'Mark and timing',
        also: [],
        is: "What is left of our gain after EBITDA growth, multiple expansion and debt paydown: our value against the company's, later payments and sales",
        open: 'Our gain, the entry stake, EBITDA growth, multiple expansion or debt paydown is open',
      },
    ],
  },
  {
    title: 'What a vehicle has left',
    figures: [
      {
        name: 'Left to invest',
        also: [],
        is: 'What the clients of a vehicle committed, less what is invested and promised, less its reserve',
        open: 'A commitment of a client is not on record, the shares of the clients are more than half a percent off the whole, or neither what was paid for a holding nor what was committed to it is on record',
      },
      {
        name: 'Invested and promised',
        also: [],
        is: 'What the vehicle paid for its holdings with fees and expenses, less what came back and can be called again, plus what is still to be paid for them and for the deals approved and not closed. A holding whose payments are not on record counts with all that was committed to it',
        open: 'Neither what was paid for a holding nor what was committed to it is on record',
      },
      {
        name: 'Reserve',
        also: [],
        is: 'What is kept back and not invested, as it was set for the vehicle on a day and until another takes its place',
        open: 'Nobody set one. What is left then says that nothing is kept back',
      },
      {
        name: 'New investments until',
        also: [],
        is: 'The last day of the investment period of the vehicle',
        open: 'The vehicle has none on record',
      },
    ],
  },
  {
    title: 'Limits of a vehicle or a client',
    figures: [
      {
        name: 'Counts',
        also: [],
        is: 'What a limit is held against, where it is fullest: what is still invested there at cost, what is still to be paid and the deals agreed. The share under it is of what was committed',
        open: 'Neither what was paid for a holding nor what was committed to it is on record',
      },
      {
        name: 'Room left',
        also: [],
        is: 'What a limit allows less what counts against it where it is fullest. Below zero the limit is over',
        open: 'What was committed is not all on record, or an amount that counts is not',
      },
    ],
  },
  {
    title: 'Deals and plans',
    figures: [
      {
        name: 'Target commitment',
        also: [],
        is: 'What we mean to commit to a deal',
        open: 'Nobody gave it',
      },
      {
        name: 'Requested',
        also: [],
        is: 'What was asked for in a deal for each vehicle. Received beside it is what the vehicle was given',
        open: null,
      },
      {
        name: 'Allocation tie-out',
        also: [],
        is: 'Whether what the vehicles were given adds up to the commitment of the closing',
        open: 'The deal has no closing record yet',
      },
      {
        name: 'Planned',
        also: [],
        is: 'What a vehicle means to commit to the funds of one vintage year',
        open: NO_PLAN,
      },
      {
        name: 'Difference',
        also: [],
        is: 'Committed less planned: above zero is more than planned',
        open: NO_PLAN,
      },
      {
        name: 'Share of plan',
        also: [],
        is: 'Committed / planned',
        open: `${NO_PLAN}, or the amount is zero`,
      },
      {
        name: 'Target range',
        also: [],
        is: 'The least and the most share of the NAV that a sector or a region is meant to have',
        open: 'No range is set for it',
      },
      {
        name: 'Planned to exit',
        also: [],
        is: 'What the base case expects of EBITDA growth, multiple expansion and debt paydown from entry to the planned exit, for the whole company',
        open: 'The base case or the quarter at entry lacks EBITDA, enterprise value or net debt',
      },
      {
        name: 'Earned to date',
        also: [],
        is: 'What EBITDA growth, multiple expansion and debt paydown came to from entry to the latest approved quarter, for the whole company',
        open: NO_DRIVERS,
      },
      {
        name: 'Progress',
        also: [],
        is: 'Earned to date / planned to exit',
        open: 'Either is open, or what is planned is zero or less',
      },
    ],
  },
  {
    title: 'What a company has issued, and a sale of it',
    figures: [
      {
        name: 'We receive',
        also: [],
        is: 'What a sale of the company at the value typed would pay for the classes we hold: what each is owed ahead of the others, then its part of what is left',
        open: 'A term that a payment rests on is not on record, or our share of the vehicle that holds a class is not',
      },
      {
        name: 'We paid',
        also: [],
        is: 'What the classes we hold of the company cost us',
        open: 'The cost of a class we hold is not on record',
      },
      {
        name: 'A share of common is paid',
        also: [],
        is: 'What one share of common would be paid in that sale, once the claims ahead of it are met',
        open: 'No share of common, or of a class that is paid as common, is on record',
      },
      {
        name: 'Exit multiple',
        also: [],
        is: 'Enterprise value / EBITDA at the planned exit, as the base case gives it',
        open: null,
      },
    ],
  },
  {
    title: "What a sponsor's fund holds",
    figures: [
      {
        name: "Fund's cost",
        also: [],
        is: 'What the whole fund put into a company, as its report states it. It is not our part',
        open: 'No report of the fund gives it',
      },
      {
        name: "Fund's value",
        also: [],
        is: "What the whole fund's stake in a company is worth, as its report states it. It is not our part",
        open: 'No report of the fund gives it',
      },
      {
        name: 'Value / cost',
        also: [],
        is: "Fund's value / fund's cost, at the same date",
        open: 'Either is open, or the cost is zero',
      },
      {
        name: "Fund's ownership",
        also: [],
        is: "The fund's part of the company, as its report states it",
        open: 'No report of the fund gives it',
      },
      {
        name: 'Our share of the fund',
        also: [],
        is: "What our vehicles committed to a fund / the fund's final size, in percent",
        open: 'You can see no commitment of ours to the fund, its final size is not on record or is less than what we committed, or the two are not in one currency',
      },
      {
        name: 'Our part',
        also: ['Through funds, estimated'],
        is: "Our share of the fund x fund's value of a company. It is an estimate: the fees of the fund and what it holds besides are not in it. It is in no NAV, for our position in the fund is in the NAV already",
        open: 'Our share of the fund is open, the fund states no value of the company, or its latest figures leave the company out',
      },
    ],
  },
  {
    title: 'Beside a file that is loaded',
    figures: [
      {
        name: 'In the file',
        also: [],
        is: 'How many rows a sheet has, and what each of its amounts adds up to over all of them',
        open: null,
      },
      {
        name: 'Into the book',
        also: [],
        is: 'The same over the rows that the book holds once the file is approved: without the ones that have a problem or are left out',
        open: null,
      },
      {
        name: 'Should be',
        also: [],
        is: 'What the source of the file says it comes to, typed or pasted by whoever loads it. Where the two differ, the page asks why',
        open: 'Nobody gave it',
      },
    ],
  },
  {
    title: 'In reports and for clients',
    figures: [
      {
        name: 'Begin NAV',
        also: [],
        is: 'The NAV at the end of the quarter before, from an approved value for that quarter. An investment made in the quarter starts from nothing, and the line says so',
        open: 'No approved value is on record for the quarter before. No other quarter is taken in its place',
      },
      {
        name: 'End NAV',
        also: [],
        is: 'The NAV at the end of the quarter of the package. Where it rests on the value of an earlier quarter, the line names that quarter',
        open: 'No approved value is on record up to the end of the quarter',
      },
      {
        name: 'Gain or loss of the quarter',
        also: ['Gain or loss'],
        is: 'NAV at the end of the quarter less NAV at its start, less what was paid in and plus what was received in between',
        open: 'One of the four is open. The page of the package says which, and a check fails until it is on record',
      },
      {
        name: 'Client share',
        also: ['Ownership'],
        is: "The client's part of a vehicle, applied to the amounts of the vehicle. The multiple is the vehicle's own",
        open: "The client's ownership of the vehicle is not on record, or the vehicle's own figure is open",
      },
      {
        name: 'NAV share',
        also: ['Invested share', 'Distributions share', 'Client NAV'],
        is: "The client's part of that amount, in dollars: what it is for the vehicle or the investment, times the client's ownership",
        open: "The client's ownership of the vehicle is not on record, or the vehicle's own figure is open",
      },
      {
        name: 'Share of NAV',
        also: [],
        is: 'The NAV of one investment, sector or vehicle / the NAV of all investments that have a value, in percent',
        open: 'It has no NAV itself, or the NAV of all is zero',
      },
    ],
  },
];

/** The groups with the figures that have the words in a name or in what is said of them. */
export function figuresMatching(words: string): readonly FigureGroup[] {
  const needle = words.trim().toLowerCase();
  if (needle === '') return FIGURE_GROUPS;
  return FIGURE_GROUPS.map(({ title, figures }) => ({
    title,
    figures: figures.filter(({ name, also, is, open }) =>
      [name, ...also, is, open ?? ''].some((text) => text.toLowerCase().includes(needle)),
    ),
  })).filter(({ figures }) => figures.length > 0);
}
