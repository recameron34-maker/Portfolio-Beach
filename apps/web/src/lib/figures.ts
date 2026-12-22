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

const NO_EBITDA = 'EBITDA is not on record, or is zero or less';

export const FIGURE_GROUPS: readonly FigureGroup[] = [
  {
    title: 'Money in and out',
    figures: [
      {
        name: 'Invested',
        also: ['Invested capital', 'Paid in', 'Contributions', 'Called'],
        is: 'Everything paid in to date. Fees and expenses paid beside an investment are not in it, but its IRR counts them',
        open: 'A payment is neither on record nor held in a total that a schedule or a statement gives',
      },
      {
        name: 'Distributions',
        also: ['Received'],
        is: 'Everything received to date: distributions, interest, principal, and money that can be called again',
        open: 'As for what was invested, or the money of a sale is not on record',
      },
      {
        name: 'Committed',
        also: ['Commitment'],
        is: 'What a vehicle has promised to pay into a fund, or a client into a vehicle',
        open: null,
      },
      {
        name: 'Unfunded',
        also: [],
        is: 'Committed, less what was called, plus what came back and can be called again',
        open: 'What was committed or what was called is not known',
      },
    ],
  },
  {
    title: 'Value',
    figures: [
      {
        name: 'NAV',
        also: ['Current NAV'],
        is: 'What an investment is worth on the day shown: its last approved value, plus what was paid in and less what was received since that value',
        open: 'One of the investments has no approved value. It is never counted as 0',
      },
      {
        name: 'Fair value',
        also: ['Mark'],
        is: 'The value given for one day, as it was approved (Locked). The NAV starts from it',
        open: null,
      },
      {
        name: 'Still owed',
        also: [],
        is: 'What a sale has yet to pay: a value given since the sale, such as a part held back, or the last value until the money is on record. It counts in the NAV',
        open: null,
      },
      {
        name: 'Gain',
        also: ['Our gain'],
        is: 'Distributions plus NAV, less what was invested',
        open: 'One of the three is open',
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
        is: '(Distributions + NAV) / invested: DPI and RVPI together',
        open: 'One of the three is open, or nothing was paid in',
      },
      {
        name: 'Gross MOIC',
        also: ['MOIC'],
        is: 'The same sum as TVPI, under the name used for an investment in a company. Gross is before the fees and the carry of our own vehicles',
        open: 'As for TVPI',
      },
      {
        name: 'Gross IRR',
        also: ['IRR'],
        is: 'The yearly return over the dates and amounts of all payments, fees included, up to the last approved value and with that value at the end. Once a sale is paid, over the payments alone',
        open: 'Payments are known only as totals without their dates, a payment or a value is missing, or no single rate fits the payments',
      },
      {
        name: 'Holding period',
        also: [],
        is: 'Years from the first payment to the exit, or to the day shown while it is held',
        open: 'Neither the first payment nor an investment date is on record',
      },
    ],
  },
  {
    title: "A company's figures",
    figures: [
      {
        name: 'LTM',
        also: ['Twelve months ending'],
        is: 'The twelve months up to the end of the quarter, for revenue and EBITDA. Net debt is on the last day',
        open: null,
      },
      {
        name: 'EV / EBITDA',
        also: ['Multiple'],
        is: 'Enterprise value / EBITDA of the twelve months',
        open: NO_EBITDA,
      },
      {
        name: 'Net debt / EBITDA',
        also: ['Leverage'],
        is: 'Net debt / EBITDA of the twelve months',
        open: NO_EBITDA,
      },
      {
        name: 'EBITDA margin',
        also: ['Margin'],
        is: 'EBITDA / revenue, both of the twelve months',
        open: 'Revenue is not on record, or is zero or less',
      },
      {
        name: 'Equity value',
        also: ['Company equity value'],
        is: 'Enterprise value less net debt, for the whole company and not our share',
        open: 'Either is not on record',
      },
      {
        name: 'Growth over a year',
        also: ['Year over year'],
        is: 'A quarter against the same quarter one year earlier',
        open: 'That quarter is not on record. No other quarter is taken in its place',
      },
      {
        name: 'Since entry',
        also: [],
        is: 'The latest approved quarter against the quarter marked as the one at entry',
        open: 'No quarter is marked as the one at entry',
      },
    ],
  },
  {
    title: 'Where our gain came from',
    figures: [
      {
        name: 'Entry stake',
        also: [],
        is: "What we invested / the company's equity value at entry. It is our share of the three lines that follow",
        open: "The company's equity value at entry is not known, or is zero or less",
      },
      {
        name: 'EBITDA growth',
        also: [],
        is: 'The change in EBITDA since entry, at the multiple paid at entry',
        open: 'EBITDA, enterprise value or net debt is missing at entry or now',
      },
      {
        name: 'Multiple expansion',
        also: [],
        is: 'The change in EV / EBITDA since entry, on the EBITDA of today',
        open: 'As for EBITDA growth',
      },
      {
        name: 'Debt paydown',
        also: [],
        is: 'Net debt at entry less net debt now',
        open: 'As for EBITDA growth',
      },
      {
        name: 'Mark and timing',
        also: [],
        is: "What is left of our gain after those three: our value against the company's, later payments, sales and fees",
        open: 'As for EBITDA growth',
      },
    ],
  },
  {
    title: 'In reports and for clients',
    figures: [
      {
        name: 'Gain or loss of the quarter',
        also: ['QTD gain or loss'],
        is: 'NAV at the end of the quarter less NAV at its start, less what was paid in and plus what was received in between',
        open: 'One of the four is open. The line then says which, and what to add',
      },
      {
        name: 'Client share',
        also: ['Ownership'],
        is: "The client's part of a vehicle, applied to each figure of the vehicle",
        open: "The client's ownership of the vehicle is not on record",
      },
      {
        name: 'Share of NAV',
        also: [],
        is: 'The NAV of one investment, sector or vehicle / the NAV of all that is counted',
        open: 'The NAV of all is open or zero',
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
