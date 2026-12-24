import {
  D,
  isCalendarDate,
  isQuarterEnd,
  pooledFigures,
  pooledOnDate,
  poolCoverage,
} from '@pb/calc';
import type { Decimal, PositionOnDate } from '@pb/calc';
import { BOOK_PAGES_AT_ONCE, mayRecordKind } from '@pb/contracts';
import type {
  BookAccount,
  BookChange,
  BookChoices,
  BookCommandBody,
  BookEntryBody,
  BookFigures,
  BookFile,
  BookFinding,
  BookKeepAs,
  BookKind,
  BookLink,
  BookNameChoice,
  BookPage,
  BookPages,
  BookPagesBody,
  BookPiece,
  BookPool,
  BookPools,
  BookParty,
  BookReading,
  BookRecord,
  BookRecordCounts,
  BookRow,
  BookScale,
  BookSheet,
  BookSheetChoice,
  BookTotalKept,
  BookTotalsBody,
  BookUploadBody,
  BookValues,
  DocumentAddBody,
  DocumentAddResult,
  DocumentDetail,
  ProblemDetails,
} from '@pb/contracts';
import {
  BOOK_KIND_ORDER,
  BOOK_KIND_SPECS,
  bookField,
  bookFieldsOf,
  ControlTotals,
  isNearMiss,
  normalizeName,
  opensAloneInForm,
  readTotal,
  totalKey,
} from '@pb/validation';
import type { BookField } from '@pb/validation';

/*
 * A stand-in for the API of the book while it is written beside these pages (decision 0041), for
 * the tests and for a walk on this machine. It is a small working model and not a list of canned
 * answers: it keeps what is on record, reads a few made-up files by their names, takes what the
 * person says about them, compares, and writes what is approved. Every name in it is made up.
 * Nothing the app ships imports it, and it reads a cell by rules of its own, so a mistake in the
 * pages' own reading of what is typed cannot hide behind the same mistake here.
 */

export interface StandInAnswer {
  status: number;
  body: unknown;
}

export interface StandInBook {
  /** The answer to one request, or null for an address that is not the book's. */
  answer: (method: string, url: string, body?: unknown) => StandInAnswer | null;
  /** What is on record of a kind now. */
  records: (kind: BookKind) => readonly BookRecord[];
}

export interface StandInOptions {
  /** Nothing on record: the owner's first day. */
  empty?: boolean;
  /** Who asks, for the one rule that is about the row and not the route: a locked value. */
  roles?: () => readonly string[];
}

/** The files the stand-in can read, by name, and what each is there to show. */
export const STAND_IN_FILES = {
  /** Read without a doubt: 42 rows, 38 new, 3 changed, 1 with a name close to one on record. */
  holdings: 'holdings-q3.xlsx',
  /**
   * Five sheets: one that needs a date and a currency and has two new names that are close, one
   * unsure, two left out, a total that disagrees.
   */
  tracker: 'fund-tracker.xlsx',
  /** Two hundred rows, two of which cannot be read. */
  flows: 'cash-flows.csv',
  /** One value that is locked already and would change. */
  values: 'values-september.csv',
  /** Two base cases, one with two years of its plan. The deal team alone adds them. */
  baseCases: 'base-cases.xlsx',
  /** The same content as a file taken in before. */
  takenIn: 'holdings-q2.xlsx',
  /** A workbook with nothing in it to read. */
  charts: 'charts.xlsx',
  /** Two thousand rows. */
  large: 'all-positions.xlsx',
  /** Refused: it cannot be opened. */
  damaged: 'damaged.xlsx',
  /** A PDF read without a doubt: a statement of a commitment on record, with two lines of no field. */
  statement: 'statement-q2.pdf',
  /** A PDF of a fund with no commitment on record. Its balances do not add up, and it names no vehicle. */
  doubtful: 'statement-to-check.pdf',
  /** A PDF of a fund's quarterly report: four companies on one paper. */
  report: 'example_growth_partners_iii_quarterly_report_2026_q2_final.pdf',
  /** A PDF that does not say what it is. */
  letter: 'letter.pdf',
  /** Two statements in one PDF, a paper each. */
  bundle: 'two-statements.pdf',
  /** Two statements in a workbook, each laid out on a sheet of its own as its paper is. */
  laidOut: 'capital-accounts.xlsx',
  /** A capital call that says where to pay. */
  call: 'capital-call.pdf',
  /** A capital call that lists every partner of the fund: two of our vehicles stand among them. */
  list: 'capital-call-list.pdf',
  /** The same list for a fund none of whose partners goes by a name on record. */
  strangers: 'capital-call-strangers.pdf',
  /** Two sheets with words that no list has: two sectors, and what a cash flow is. */
  words: 'company-list.xlsx',
  /** Seven holdings with what was paid in and when, no payment, and no distribution given. */
  once: 'holdings-paid-once.xlsx',
  /** A Word file whose first page says what it is, and which deal on record it is about. */
  memo: 'investment-memo-cedar.docx',
  /** A PDF without a figure that says all there is to say: its type, its fund and its quarter. */
  quarterLetter: 'fund-iii-letter-q3.pdf',
  /** A PowerPoint file whose name alone says what it is. */
  deck: 'management-presentation.pptx',
  /** A scan: no page has a word on it, and its name says nothing. */
  scan: 'scan-0417.pdf',
} as const;

/* ---- Made-up names and lists ---- */

/** A line of a sheet, or a list, written as one line of text. */
const cells = (line: string): string[] => line.split('|').map((cell) => cell.trim());

const FIRST = cells('Example|Sample|Trial');
const PLACE = cells(
  'Cedar|Dune|Harbor|Maple|Quartz|Ridge|Willow|Lantern|Meadow|Orchard|Pebble|Summit|Tidal|Vale',
);
const TRADE = cells('Holdings|Foods|Software|Logistics|Health|Components|Services');

/** Forty-two company names, no two of them close to each other. */
const companyName = (i: number): string =>
  `${FIRST[i % 3] ?? ''} ${PLACE[i % 14] ?? ''} ${TRADE[((i % 14) + 2 * (i % 3)) % 7] ?? ''}`;

const VEHICLES = [
  'Sample Beach Co-Invest I',
  'Example Shore Income Fund',
  'Trial Primary Program 2021',
] as const;
const FUNDS = [
  { sponsor: 'Example Growth Partners', fund: 'Example Growth Partners III' },
  { sponsor: 'Sample Ridge Capital', fund: 'Sample Ridge Capital IV' },
  { sponsor: 'Trial Harbor Equity', fund: 'Trial Harbor Equity II' },
] as const;

/** The lists a coded value is chosen from, by the words a file uses. */
const TERMS: Readonly<Record<string, string>> = {
  'co-investment': 'deal_type.co_invest_equity',
  'continuation vehicle': 'deal_type.cv_single_asset',
  'primary fund': 'deal_type.primary_fund',
  'capital call': 'flow_type.contribution',
  distribution: 'flow_type.distribution',
  buyout: 'strategy.buyout',
  growth: 'strategy.growth',
  software: 'sector.software',
  industrials: 'sector.industrials',
  'north america': 'geography.north_america',
  europe: 'geography.europe',
};
/** Money without a direction is no record, so what it is cannot be left empty. */
const NEVER_EMPTY: ReadonlySet<string> = new Set(['flow_type', 'notice_type']);

const MONTH_NAMES = cells(
  'January|February|March|April|May|June|July|August|September|October|November|December',
);

const id = (n: number): string => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const grouped = (n: number): string => n.toLocaleString('en-US');

/* ---- The files ---- */

interface StandInSheet {
  name: string;
  kind: BookKind | null;
  confidence: BookSheet['confidence'];
  headerRow: number | null;
  /** The sheet's rows as they are shown, the first row first. */
  rows: readonly (readonly string[])[];
  /** The field each column is read as when nobody says otherwise, in the order of the columns. */
  fields: readonly (string | null)[];
  fixed?: BookSheet['fixed'];
  /** Facts the sheet needs and does not give. */
  asks?: BookSheet['needs'];
  /** Rows that are not records, by number, with why. */
  notRows?: Readonly<Record<number, string>>;
  /** Totals the sheet states, by row and column letter. */
  totals?: readonly { row: number; letter: string }[];
  scale?: BookScale;
  findings?: readonly BookFinding[];
  /**
   * Set on a page of a PDF, which has no headings: `rows` is then what each figure is called and
   * the values, and this is the words each value was read from.
   */
  quotes?: readonly string[];
  /** It is a sheet of a workbook all the same, laid out as a paper is: each figure has a cell. */
  isLaidOut?: true;
  /** The page of a paper each of its figures stands on. */
  pages?: readonly number[];
  /** The fields a paper contradicts itself in: a person says whether they stand as printed. */
  doubted?: readonly string[];
  /** The companies a fund's report lists, each a row of its own. They stand in no figure's words. */
  listed?: readonly string[];
  /** It is asked whether nothing came back, and then whether each holding was paid in once. */
  asksOfTotals?: true;
  /** What a paper gives that the book has no field for, as its reader words it. */
  besides?: string;
  /** Lines of its first page that were read for no field, over the ones that were. */
  prints?: readonly string[];
  /** The account of a paper it is the reading of, when the paper gives several figures of their own. */
  account?: BookAccount;
  /** Not read unless somebody says so: an account of others, or a paper that is read by its accounts. */
  isLeft?: true;
}

const note = (message: string, severity: BookFinding['severity'] = 'note'): BookFinding => ({
  code: 'about_sheet',
  severity,
  message,
  field: null,
  cell: null,
});

/** What a paper gives besides, as its reader says it. */
const unplaced = (what: string): BookFinding => ({
  ...note(`The paper also gives figures the book has no field for: ${what}.`),
  code: 'no_field',
});

const TOTAL_ROW = 'It is a total of other rows.';
const EMPTY_ROW = 'It is empty.';

/** What a line of a sheet says, its cells one after another. */
const textOf = (line: readonly string[]): string => line.filter((cell) => cell !== '').join(' ');

const costOf = (i: number): number => 5_000_000 + i * 750_000;

/** The note on the second position, as this quarter's schedule states it and as last quarter's did. */
const NOTE = {
  now: 'Orders came back in the third quarter and the company is on its plan for the year again. The manager holds its value and looks at it once more at year end, with the audited accounts.',
  before:
    'The manager reports a slow start to the year, with orders behind plan in two of three regions. It expects the second half to make up for it and keeps the value of the last quarter.',
};

/** Heading F of the schedule: the words under it are in the list of deal types, or they are not. */
const TYPE_NOT_KNOWN: BookFinding = {
  code: 'column_unknown',
  severity: 'warning',
  message: 'Column F ("Type") is not read: its words are in no list. It holds 2,000 cells.',
  field: null,
  cell: 'F4',
};

function holdingsSheet(
  count: number,
  named: (i: number) => string,
  { typed = true }: { typed?: boolean } = {},
): StandInSheet {
  const rows: string[][] = [
    ['Holdings schedule'],
    ['As of September 30, 2026, in USD'],
    [],
    cells(
      'Investment no.|Company|Vehicle|Manager|Fund|Type|Invested on|Cost|Distributions|Fair value|Own. %|MOIC|Desk code|Comment',
    ),
  ];
  let cost = 0;
  for (let i = 0; i < count; i++) {
    const via = FUNDS[i % 3] ?? FUNDS[0];
    const paid = costOf(i % 60);
    cost += paid;
    rows.push([
      `INV-${String(i + 1).padStart(4, '0')}`,
      named(i),
      i === 7 || i === 19
        ? 'Trial Shore Continuation Vehicle'
        : (VEHICLES[(i % 5) % 3] ?? VEHICLES[0]),
      via.sponsor,
      // One name the schedule writes in its own way.
      i === 30 ? 'Example Growth Prtnrs III' : via.fund,
      i % 6 === 5 ? 'Continuation vehicle' : 'Co-investment',
      `20${20 + (i % 5)}-0${1 + (i % 9)}-15`,
      grouped(paid),
      i % 4 === 0 ? '-' : grouped(400_000 + (i % 60) * 90_000),
      i === 11 ? 'n/a' : grouped(Math.round(paid * (0.8 + (i % 9) / 10))),
      `${(1.25 + (i % 12) * 0.75).toFixed(2)}%`,
      `${(0.8 + (i % 9) / 10).toFixed(2)}x`,
      `D${100 + i}`,
      i === 1 ? NOTE.now : '',
    ]);
  }
  const last = rows.length;
  rows.push(['Total', '', '', '', '', '', '', grouped(cost)]);
  rows.push(['Values are unaudited.']);
  return {
    name: 'Holdings',
    kind: 'holding',
    confidence: 'sure',
    headerRow: 4,
    rows,
    fields: [
      ...cells('investmentNumber|company|vehicle|sponsor|fund'),
      typed ? 'dealType' : null,
      ...cells('entryDate|cost|distributions|value|ownership|statedMultiple'),
      null,
      'note',
    ],
    ...(typed ? {} : { findings: [TYPE_NOT_KNOWN] }),
    fixed: [
      { field: 'asOf', value: '2026-09-30', from: 'the title in A2' },
      { field: 'currency', value: 'USD', from: 'the title in A2' },
    ],
    notRows: { [last + 1]: TOTAL_ROW, [last + 2]: 'It is a note, not a row.' },
    totals: [{ row: last + 1, letter: 'H' }],
  };
}

const commitmentsSheet: StandInSheet = {
  name: 'Commitments',
  kind: 'commitment',
  confidence: 'sure',
  headerRow: 3,
  rows: [
    ['Fund commitments'],
    [],
    cells('Vehicle|Fund|Manager|Commitment|Called|Distributed|NAV|Vintage|Strategy|Ref'),
    ...[0, 1, 2, 3, 4, 5].map((i): string[] => {
      const via = FUNDS[i % 3] ?? FUNDS[0];
      const committed = 20_000_000 + i * 5_000_000;
      return [
        VEHICLES[i < 3 ? 2 : 1] ?? VEHICLES[2],
        // Two new names that are close to each other, and to nothing on record.
        i === 5 ? 'Example Lagoon Fund I' : i === 4 ? 'Example Lagon Fund I' : via.fund,
        i >= 4 ? 'Example Lagoon Advisers' : via.sponsor,
        grouped(committed),
        grouped(committed * 0.6),
        grouped(committed * 0.2),
        grouped(committed * 0.65),
        String(2019 + i),
        i % 2 === 0 ? 'Buyout' : 'Growth',
        `R-${i + 1}`,
      ];
    }),
    ['Total', '', '', '196,000,000'],
  ],
  fields: [
    ...cells('vehicle|fund|sponsor|committed|paidIn|distributions|value|vintage|strategy'),
    null,
  ],
  asks: [
    {
      field: 'asOf',
      label: 'As of',
      reason: 'This sheet gives balances and not the date they are at.',
    },
    { field: 'currency', label: 'Currency', reason: 'This sheet names no currency.' },
  ],
  notRows: { 10: TOTAL_ROW },
  totals: [{ row: 10, letter: 'D' }],
};

const trackerFlowsSheet: StandInSheet = {
  name: 'Cash flows 2026',
  kind: 'cash_flow',
  confidence: 'likely',
  headerRow: 1,
  rows: [
    ['Date', 'Fund', 'Vehicle', 'Called (000s)', 'Paid out (000s)', 'Comment'],
    ...Array.from({ length: 12 }, (_, i): string[] => [
      i === 8 ? '31 Feb 2026' : `2026-0${1 + (i % 9)}-1${i % 9}`,
      FUNDS[i % 3]?.fund ?? '',
      i === 4 ? 'Trial Primry Program 2021' : (VEHICLES[2] ?? ''),
      i % 3 === 2 ? '' : grouped(850 + i * 125),
      i % 3 === 2 ? grouped(400 + i * 60) : '',
      i === 0 ? 'First call of the year' : '',
    ]),
  ],
  fields: ['date', 'fund', 'vehicle', 'contribution', 'distribution', 'note'],
  fixed: [{ field: 'currency', value: 'USD', from: "the vehicle's own currency" }],
  scale: '1000',
};

const peopleSheet: StandInSheet = {
  name: 'People',
  kind: null,
  confidence: 'unsure',
  headerRow: 1,
  rows: [
    ['Name', 'Firm', 'Role', 'Mail'],
    ['Pat Example', 'Example Growth Partners', 'Partner', 'pat@growth.example'],
    ['Sam Sample', 'Sample Ridge Capital', 'Principal', 'sam@ridge.example'],
    ['Toni Trial', 'Trial Harbor Equity', 'Investor relations', 'toni@harbor.example'],
  ],
  fields: [null, null, null, null],
  findings: [
    note(
      'The headings do not say what the rows are, so nothing on this sheet is read. Say what they are to have them read.',
      'warning',
    ),
  ],
};

const notRead = (name: string, message: string): StandInSheet => ({
  name,
  kind: null,
  confidence: 'sure',
  headerRow: null,
  rows: [],
  fields: [],
  findings: [note(message)],
});

const flowsSheet: StandInSheet = {
  name: STAND_IN_FILES.flows,
  kind: 'cash_flow',
  confidence: 'sure',
  headerRow: 1,
  rows: [
    ['Date', 'Company', 'Vehicle', 'Type', 'Amount', 'Currency'],
    ...Array.from({ length: 200 }, (_, i): string[] => [
      i === 57
        ? '2026-13-02'
        : `202${3 + Math.floor(i / 60)}-${String(1 + (Math.floor(i / 5) % 12)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}`,
      companyName(i % 3),
      VEHICLES[(i % 3) % 3] ?? '',
      i % 4 === 3 ? 'Distribution' : 'Capital call',
      i === 140
        ? 'see note'
        : `${grouped(120_000 + i * 3_250)}.${String(i % 100).padStart(2, '0')}`,
      'USD',
    ]),
  ],
  fields: ['date', 'company', 'vehicle', 'flowType', 'amount', 'currency'],
};

/** Companies whose sector is a word of the team's own, and flows of a type nobody else would know. */
const wordsSheets: readonly StandInSheet[] = [
  {
    name: 'Companies',
    kind: 'company',
    confidence: 'sure',
    headerRow: 1,
    rows: [
      ['Company', 'Sector', 'Region'],
      ['Trial Quarry Payments', 'Fintech', 'North America'],
      ['Sample Quarry Tools', 'Industrials', 'Europe'],
      ['Example Quarry Lending', 'Fintech', 'Europe'],
      ['Trial Quarry Power', 'Energy', 'North America'],
    ],
    fields: ['company', 'sector', 'geography'],
  },
  {
    name: 'Payments',
    kind: 'cash_flow',
    confidence: 'sure',
    headerRow: 1,
    rows: [
      ['Date', 'Company', 'Vehicle', 'Type', 'Amount', 'Currency'],
      ...['Capital call', 'Wire', 'Wire', 'Distribution'].map((type, i): string[] => [
        `2026-0${i + 2}-15`,
        companyName(0),
        VEHICLES[0],
        type,
        grouped(250_000 + i * 50_000),
        'USD',
      ]),
    ],
    fields: ['date', 'company', 'vehicle', 'flowType', 'amount', 'currency'],
  },
];

/** Holdings of a team that keeps no payment, and leaves the column of distributions empty. */
const onceSheet: StandInSheet = {
  name: 'Holdings',
  kind: 'holding',
  confidence: 'sure',
  headerRow: 3,
  rows: [
    ['Holdings as of September 30, 2026, in USD'],
    [],
    cells('Company|Vehicle|Type|Invested on|Paid in|Distributions|Fair value'),
    ...cells(
      'Sample Atrium Bakery|Trial Beacon Optics|Example Canal Freight|Sample Delta Clinics|' +
        'Trial Ember Kitchens|Example Fjord Textiles|Sample Grove Printing',
    ).map((name, i): string[] => [
      name,
      VEHICLES[i % 2] ?? VEHICLES[0],
      'Co-investment',
      `202${1 + (i % 4)}-0${1 + i}-15`,
      grouped(4_000_000 + i * 500_000),
      '',
      grouped(5_000_000 + i * 750_000),
    ]),
  ],
  fields: cells('company|vehicle|dealType|entryDate|paidIn|distributions|value'),
  fixed: [
    { field: 'asOf', value: '2026-09-30', from: 'the title in A1' },
    { field: 'currency', value: 'USD', from: 'the title in A1' },
  ],
  asksOfTotals: true,
};

const valuesSheet: StandInSheet = {
  name: STAND_IN_FILES.values,
  kind: 'mark',
  confidence: 'sure',
  headerRow: 1,
  rows: [
    ['Company', 'Vehicle', 'Date', 'Value', 'Currency'],
    [companyName(0), VEHICLES[0], '2026-06-30', '6,150,000', 'USD'],
    [companyName(1), VEHICLES[1], '2026-06-30', '7,400,000', 'USD'],
    [companyName(1), VEHICLES[1], '2026-09-30', '7,900,000.55', 'USD'],
    [companyName(2), VEHICLES[2], '2026-09-30', '6,025,000', 'USD'],
  ],
  fields: ['company', 'vehicle', 'asOf', 'value', 'currency'],
};

const caseSheets: readonly StandInSheet[] = [
  {
    name: 'Base cases',
    kind: 'base_case',
    confidence: 'sure',
    headerRow: 1,
    rows: [
      cells('Company|Vehicle|Case date|Planned exit|Exit multiple|Gross multiple|Gross IRR|Note'),
      [
        ...[companyName(0), VEHICLES[0]],
        ...cells('2023-06-30|2028-06-30|11|2.5|0.2|Kept in the deal folder'),
      ],
      [
        ...[companyName(1), VEHICLES[1]],
        ...cells('2024-03-31|2029-03-31|10|2.2|0.18|Kept in the deal folder'),
      ],
    ],
    fields: cells('company|vehicle|caseDate|plannedExit|exitMultiple|moic|irr|note'),
  },
  {
    name: 'Base case years',
    kind: 'base_case_year',
    confidence: 'sure',
    headerRow: 1,
    rows: [
      cells('Company|Vehicle|Case date|Year ending|EBITDA'),
      [companyName(0), VEHICLES[0], ...cells('2023-06-30|2024-12-31|18000000')],
      [companyName(0), VEHICLES[0], ...cells('2023-06-30|2025-12-31|21000000')],
    ],
    fields: cells('company|vehicle|caseDate|periodEnd|ebitdaLtm'),
  },
];

/** A paper from its figures: what each is called, its field, its value and the words it stands in. */
function paper(
  file: string,
  kind: BookKind | null,
  figures: string,
  more: Partial<StandInSheet> = {},
): StandInSheet {
  const lines = figures.split('\n').filter((line) => line.trim() !== '');
  const each = lines.map(cells);
  return {
    name: file.replace('.pdf', ''),
    kind,
    confidence: 'sure',
    headerRow: null,
    rows: [each.map(([heading = '']) => heading), each.map(([, , value = '']) => value)],
    fields: each.map(([, field = '']) => (field === '' ? null : field)),
    quotes: each.map(([, , , words = '']) => words),
    pages: each.map(([, , , , page = '1']) => Number(page)),
    fixed: [{ field: 'currency', value: 'USD', from: 'the paper' }],
    ...more,
  };
}

const statementPaper = paper(
  STAND_IN_FILES.statement,
  'statement',
  `
  Sponsor fund | fund | Sample Ridge Capital IV | Sample Ridge Capital IV
  Vehicle | vehicle | Trial Primary Program 2021 | Investor: Trial Primary Program 2021
  Period end | asOf | 2026-06-30 | For the quarter ended June 30, 2026
  Beginning capital balance | opening | 18,250,000 | Beginning capital account balance $18,250,000
  Contributions in the period | contributionsInPeriod | 1,750,000 | Capital contributions 1,750,000
  Distributions in the period | distributionsInPeriod | 800,000 | Distributions (800,000)
  Ending capital balance | value | 20,050,000 | Ending capital account balance $20,050,000
  Contributions to date | paidIn | 19,500,000 | Contributions since inception 19,500,000 | 2
  Distributions to date | distributions | 14,300,000.50 | Distributions since inception 14,300,000.50 | 2
  Management fees in the period | | | Management fees (75,000)
  Partnership expenses in the period | | | Partnership expenses (12,500)`,
  {
    besides: 'management fees in the period 75,000 and partnership expenses in the period 12,500',
  },
);

const callPaper = paper(
  STAND_IN_FILES.call,
  'notice',
  `
  Type | noticeType | notice_type.capital_call | CAPITAL CALL NOTICE
  Sponsor fund | fund | Sample Ridge Capital IV | Sample Ridge Capital IV
  Vehicle | vehicle | Trial Primary Program 2021 | Limited Partner: Trial Primary Program 2021
  Notice date | issueDate | 2026-06-22 | Notice Date: June 22, 2026
  Due date | dueDate | 2026-07-07 | Due Date: July 7, 2026
  Amount called | amount | 2,250,000 | Total capital call $2,250,000
  Total commitment | | | Commitment $25,000,000`,
  {
    besides: 'total commitment 25,000,000',
    findings: [
      {
        ...note(
          'The paper says where to pay. Those lines are left out here: check them with the manager by phone before any money moves.',
        ),
        code: 'paper_note',
      },
    ],
  },
);

/** Every partner of a fund with what it pays on one call, in the order of the paper. */
const PARTNERS: readonly [name: string, amount: string, known: BookAccount['known']][] = [
  ['Trial Pension Trust', '1,000,000', null],
  ['Sample Beach Co-Invest I, L.P.', '500,000', { as: 'ours', name: 'Sample Beach Co-Invest I' }],
  ['Placeholder Endowment', '700,000', null],
  ['Trial Primary Program 2021', '300,000', { as: 'ours', name: 'Trial Primary Program 2021' }],
];

/** A capital call that lists the partners: the paper as one, and a reading for each of them. */
function listPapers(file: string, partners: typeof PARTNERS): StandInSheet[] {
  const name = file.replace('.pdf', '');
  const about = `
  Type | noticeType | notice_type.capital_call | CAPITAL CALL NOTICE
  Sponsor fund | fund | Sample Ridge Capital IV | Sample Ridge Capital IV
  Notice date | issueDate | 2026-09-01 | Notice Date: September 1, 2026
  Due date | dueDate | 2026-09-15 | Due Date: September 15, 2026`;
  const currency = {
    fixed: [{ field: 'currency', value: 'USD', from: 'the currency of the book' }],
    findings: [
      note(
        'The paper does not name its currency. Its amounts are taken in USD, the currency of the book.',
        'warning',
      ),
    ],
  };
  return [
    { ...paper(file, 'notice', about, currency), isLeft: true },
    ...partners.map(([account, amount, known]): StandInSheet => ({
      ...paper(
        file,
        'notice',
        `${about}
  Vehicle | vehicle | ${known?.name ?? account} | ${account}
  Amount called | amount | ${amount} | ${account} ${amount}`,
        currency,
      ),
      name: `${name}, ${account}`,
      account: {
        of: name,
        name: account,
        page: 1,
        amount: amount.replace(/,/g, ''),
        currency: 'USD',
        known,
      },
      ...(known === null ? { isLeft: true } : {}),
    })),
  ];
}

const doubtfulPaper = paper(
  STAND_IN_FILES.doubtful,
  'statement',
  `
  Sponsor fund | fund | Trial Harbor Equity II | Trial Harbor Equity II
  Period end | asOf | 2026-06-30 | As of June 30, 2026
  Beginning capital balance | opening | 1,000,000 | Opening balance 1,000,000
  Contributions in the period | contributionsInPeriod | 200,000 | Contributions 200,000
  Ending capital balance | value | 1,190,000 | Closing balance 1,190,000`,
  {
    doubted: ['opening', 'contributionsInPeriod', 'value'],
    asks: [
      {
        field: 'asPrinted',
        label: 'Figures to check on the paper',
        reason:
          'Beginning capital balance, contributions in the period and ending capital balance: The lines between the two balances do not add up.',
      },
    ],
  },
);

const reportPaper = paper(
  STAND_IN_FILES.report,
  'fund_holding',
  `
  Sponsor fund | fund | Example Growth Partners III | Example Growth Partners III
  Sponsor | sponsor | Example Growth Partners | General Partner: Example Growth Partners
  Net asset value | | | Net asset value 401.0
  Net IRR | | | IRR 21.4% 16.2%`,
  {
    fixed: [],
    scale: '1000000',
    listed: cells(
      'Trial Cedar Holdings|Sample Juniper Foods|Trial Harbor Software|Example Fern Clinics',
    ),
    besides: 'net asset value 401,000,000 and net IRR 16.2%',
  },
);

const letterPaper = paper(STAND_IN_FILES.letter, null, '', {
  confidence: 'unsure',
  fixed: [],
  findings: [
    {
      ...note(
        'Nothing on this paper says that it is a capital account statement, a capital call, a distribution or a quarterly report, so no figure was read. Choose what it is, or enter its figures by hand.',
        'warning',
      ),
      code: 'not_recognized',
    },
  ],
  prints: [
    'To the investors of Trial Harbor Equity II',
    'Your interest at the end of June 30, 2026',
    'stands in our books at $12,500,000',
  ],
});

const { prints: _prints, ...withoutWords } = letterPaper;
const scanPaper: StandInSheet = {
  ...withoutWords,
  name: 'scan-0417',
  findings: [
    {
      ...note(
        'No page of this paper has text on it that can be read: it is a scan or a picture. Ask the sender for the original file, or say what the paper is and type its figures with the page beside them.',
        'warning',
      ),
      code: 'only_pictures',
    },
  ],
};

/** Said of a Word or PowerPoint file, which has no sheet and no paper to read. */
const WORDS_ONLY =
  'Figures are not read from a Word or PowerPoint file. Keep it as a document, and add the PDF or the workbook with its figures.';

/** What is on record already, as last quarter's schedule states it. */
function lastQuarterSheet(): StandInSheet {
  const sheet = holdingsSheet(3, companyName);
  const rows = sheet.rows.map((line, at) =>
    at < 4 || at > 6
      ? [...line]
      : line.map((cell, c) =>
          c === 7 ? grouped(earlier(at - 4)) : cell === NOTE.now ? NOTE.before : cell,
        ),
  );
  const total = [0, 1, 2].reduce((sum, i) => sum + earlier(i), 0);
  rows[7] = ['Total', '', '', '', '', '', '', grouped(total)];
  return {
    ...sheet,
    rows,
    fixed: [
      { field: 'asOf', value: '2026-06-30', from: 'the title in A2' },
      { field: 'currency', value: 'USD', from: 'the title in A2' },
    ],
  };
}

/** The cost on record of the three positions the new schedule changes. */
const earlier = (i: number): number => costOf(i) - 500_000;

/** A file no row is read from, and what it says of itself where it is kept as a document. */
interface StandInPaper extends Partial<Pick<BookKeepAs, 'docType' | 'sure' | 'periodEnd'>> {
  /** The record on record it names. */
  about?: { kind: 'deal' | 'fund'; name: string };
}

const DEAL = 'Trial Cedar buyout';

const PAPERS: Readonly<Record<string, StandInPaper>> = {
  [STAND_IN_FILES.charts]: {},
  [STAND_IN_FILES.letter]: {},
  [STAND_IN_FILES.scan]: {},
  [STAND_IN_FILES.memo]: {
    docType: 'doc_type.investment_memo',
    sure: true,
    about: { kind: 'deal', name: DEAL },
  },
  [STAND_IN_FILES.quarterLetter]: {
    docType: 'doc_type.quarterly_letter',
    sure: true,
    periodEnd: '2026-09-30',
    about: { kind: 'fund', name: FUNDS[0].fund },
  },
  [STAND_IN_FILES.deck]: { docType: 'doc_type.management_presentation', sure: false },
};

/** A copy is read as the file it was made of: "cash-flows (2).csv" is one more "cash-flows.csv". */
const original = (fileName: string): string => fileName.replace(/ \(\d{1,3}\)\./, '.');

const FILES: Readonly<Record<string, () => readonly StandInSheet[]>> = {
  [STAND_IN_FILES.memo]: () => [],
  [STAND_IN_FILES.deck]: () => [],
  [STAND_IN_FILES.quarterLetter]: () => [{ ...letterPaper, name: 'fund-iii-letter-q3' }],
  [STAND_IN_FILES.scan]: () => [scanPaper],
  [STAND_IN_FILES.holdings]: () => [holdingsSheet(42, companyName)],
  [STAND_IN_FILES.tracker]: () => [
    notRead('Read me', 'This sheet holds instructions and no table.'),
    commitmentsSheet,
    trackerFlowsSheet,
    peopleSheet,
    notRead('Chart', 'This sheet holds a chart and no table.'),
  ],
  [STAND_IN_FILES.flows]: () => [flowsSheet],
  [STAND_IN_FILES.values]: () => [valuesSheet],
  [STAND_IN_FILES.baseCases]: () => caseSheets,
  [STAND_IN_FILES.takenIn]: () => [lastQuarterSheet()],
  [STAND_IN_FILES.charts]: () => [
    notRead('Summary', 'This sheet holds a chart and no table.'),
    notRead('Notes', 'This sheet holds text and no table.'),
  ],
  [STAND_IN_FILES.large]: () => [
    holdingsSheet(2_000, (i) => `Trial Parcel ${String(i + 1).padStart(4, '0')} Storage`, {
      typed: false,
    }),
  ],
  [STAND_IN_FILES.statement]: () => [statementPaper],
  [STAND_IN_FILES.doubtful]: () => [doubtfulPaper],
  [STAND_IN_FILES.report]: () => [reportPaper],
  [STAND_IN_FILES.letter]: () => [letterPaper],
  [STAND_IN_FILES.call]: () => [callPaper],
  [STAND_IN_FILES.list]: () => listPapers(STAND_IN_FILES.list, PARTNERS),
  [STAND_IN_FILES.strangers]: () =>
    listPapers(
      STAND_IN_FILES.strangers,
      PARTNERS.map(([name, amount]) => [name, amount, null] as const),
    ),
  [STAND_IN_FILES.words]: () => wordsSheets,
  [STAND_IN_FILES.once]: () => [onceSheet],
  [STAND_IN_FILES.bundle]: () => [
    { ...statementPaper, name: 'two-statements, page 1' },
    {
      ...statementPaper,
      name: 'two-statements, page 2',
      rows: statementPaper.rows.map((line) =>
        line.map((cell) => (cell === '2026-06-30' ? '2026-03-31' : cell)),
      ),
    },
  ],
  [STAND_IN_FILES.laidOut]: () =>
    ['2026-06-30', '2026-03-31'].map((day, at): StandInSheet => ({
      ...statementPaper,
      isLaidOut: true,
      name: `Q${2 - at} 2026`,
      rows: statementPaper.rows.map((line) =>
        line.map((cell) => (cell === '2026-06-30' ? day : cell)),
      ),
    })),
};

/* ---- The pages of a paper ---- */

const PAGE = { width: 612, height: 792 };
const TOP = 720;
const LINE = 18;
const SIZE = 10;
const wide = (text: string): number => text.length * 5;

/** What stands at the end of the words a figure was read from, when that is an amount or a date. */
function atTheEnd(words: string): { text: string; kind: 'amount' | 'date' } | null {
  const all = words.split(' ');
  const [month = '', day = '', year = ''] = all.slice(-3);
  if (MONTH_NAMES.includes(month) && /^\d{1,2},$/.test(day) && /^\d{4}$/.test(year))
    return { text: `${month} ${day} ${year}`, kind: 'date' };
  const last = all.at(-1) ?? '';
  // A plain number after words is part of them: "Trial Primary Program 2021".
  return /[$,.%(]/.test(last) && /^\$?\(?\d[\d,.]*%?\)?$/.test(last)
    ? { text: last, kind: 'amount' }
    : null;
}

/** The pieces of one figure's words: what it is called at the left, what it is worth at the right. */
function piecesOf(words: string, up: number): BookPiece[] {
  const end = atTheEnd(words);
  const start = end === null ? words : words.slice(0, -end.text.length).trim();
  const at = (text: string, left: number, kind: BookPiece['kind']): BookPiece[] =>
    text === '' ? [] : [{ text, kind, left, right: left + wide(text), up, size: SIZE }];
  return [
    ...at(start, 72, 'words'),
    ...(end === null ? [] : at(end.text, 540 - wide(end.text), end.kind)),
  ];
}

/** Where each figure of a paper stands: its line among those of its page. */
const linesOf = ({ quotes = [], pages = [] }: StandInSheet): { page: number; up: number }[] =>
  quotes.map((_quote, at) => {
    const page = pages[at] ?? 1;
    const before = pages.slice(0, at).filter((one) => one === page).length;
    return { page, up: TOP - before * LINE };
  });

/** A page of a paper as it is drawn: a scan has nothing on it. */
function drawn(sheets: readonly StandInSheet[], page: number): BookPage {
  const pieces = sheets.flatMap((sheet) => [
    ...(page === 1 ? (sheet.prints ?? []) : []).flatMap((words, at) =>
      piecesOf(words, TOP + ((sheet.prints?.length ?? 0) - at) * LINE),
    ),
    ...linesOf(sheet).flatMap((line, at) =>
      line.page === page ? piecesOf(sheet.quotes?.[at] ?? '', line.up) : [],
    ),
  ]);
  return { page, ...PAGE, state: pieces.length === 0 ? 'picture' : 'read', pieces };
}

/** The day a paper writes out, as the record has it. */
function isoOf(text: string): string {
  const [month = '', day = '', year = ''] = text.split(' ');
  const at = MONTH_NAMES.indexOf(month);
  if (at < 0) return text;
  return `${year}-${String(at + 1).padStart(2, '0')}-${day.replace(',', '').padStart(2, '0')}`;
}

/* ---- Reading a cell ---- */

const GAPS = new Set(['', '-', 'n/a', 'tbd']);

function readCell(
  field: BookField,
  cell: string,
  scale: BookScale,
): { value: string | null } | { problem: string } {
  const text = cell.trim();
  if (GAPS.has(text.toLowerCase())) return { value: null };
  const said = `"${text}"`;
  switch (field.type) {
    case 'amount':
    case 'signed':
    case 'percent':
    case 'multiple':
    case 'quantity':
    case 'count':
    case 'year': {
      const digits = text.replace(/[$,%x]/g, '').replace(/^\((.*)\)$/, '-$1');
      if (!/^-?\d+(?:\.\d+)?$/.test(digits)) return { problem: `${said} is not a number.` };
      const figure = D(digits);
      if (field.type === 'percent')
        return { value: (text.endsWith('%') ? figure.div(100) : figure).toFixed() };
      const money = field.type === 'amount' || field.type === 'signed';
      return { value: (money ? figure.times(scale) : figure).toFixed() };
    }
    case 'date':
      return isCalendarDate(text) ? { value: text } : { problem: `${said} is not a date.` };
    case 'quarter_end':
      return isCalendarDate(text) && isQuarterEnd(text)
        ? { value: text }
        : { problem: `${said} is not the last day of a quarter.` };
    case 'term': {
      const code = text.includes('.') ? text : TERMS[text.toLowerCase()];
      return code === undefined ? { problem: `${said} is not in the list.` } : { value: code };
    }
    case 'text':
    case 'name':
    case 'currency':
    case 'country':
    case 'flag':
    case 'email':
      return { value: text };
  }
}

/* ---- Words that no list has ---- */

/**
 * Asks about each such word once for the whole file, under the first sheet that has it, and reads
 * it as the person said wherever it stands. The question's key names the list: "sector:fintech".
 */
class UnlistedWords {
  private readonly met = new Map<
    string,
    { sheet: string; label: string; domain: string; text: string; rows: number }
  >();

  constructor(private readonly sheets: readonly BookSheetChoice[]) {}

  /** What a word was said to mean, or that it is asked about; null for a word its list has. */
  read(
    field: BookField,
    cell: string,
    sheet: string,
  ): { means: string } | { asked: Pick<BookFinding, 'code' | 'severity' | 'message'> } | null {
    const text = cell.trim();
    const { domain, label } = field;
    if (domain === undefined || text.includes('.') || GAPS.has(text.toLowerCase())) return null;
    if (Object.hasOwn(TERMS, text.toLowerCase())) return null;
    const question = `${domain}:${normalizeName(text)}`;
    const said = this.sheets.flatMap(({ fixed }) => fixed?.[question] ?? [])[0];
    if (said === 'none' && !NEVER_EMPTY.has(domain)) return { means: '' };
    if (said?.startsWith(`${domain}.`) === true) return { means: said };
    const known = this.met.get(question) ?? { sheet, label, domain, text, rows: 0 };
    this.met.set(question, { ...known, rows: known.rows + 1 });
    return {
      asked: {
        code: 'unknown_term',
        severity: NEVER_EMPTY.has(domain) ? 'error' : 'warning',
        message: `"${text}" is not on the list for this field, so it is left empty. The list has: ${this.listOf(domain).join(', ')}.`,
      },
    };
  }

  /** What a sheet is asked because of them. */
  needs(of: string): BookSheet['needs'] {
    return [...this.met].flatMap(([field, { sheet, label, domain, text, rows }]) => {
      if (sheet !== of) return [];
      const list = this.listOf(domain);
      const which = `${list.slice(0, -1).join(', ')} or ${list.at(-1) ?? ''}`;
      const none = NEVER_EMPTY.has(domain) ? '' : ' Say "none" to leave it empty.';
      return [
        {
          field,
          label: `${label} "${text}"`,
          reason: `${rows === 1 ? '1 row says' : `${rows} rows say`} "${text}" for the ${label.toLowerCase()}, and the list has no such value. Which is it: ${which}?${none}`,
        },
      ];
    });
  }

  private listOf(domain: string): string[] {
    const codes = new Set(Object.values(TERMS).filter((code) => code.startsWith(`${domain}.`)));
    return [...codes].map((code) => {
      const words = code.slice(domain.length + 1).replace(/_/g, ' ');
      return `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
    });
  }
}

/* ---- The model ---- */

/** The fields two rows of a kind must share to be about the same record. */
const SAME_BY: Readonly<Record<BookKind, readonly string[]>> = {
  holding: cells('company|vehicle'),
  commitment: cells('vehicle|fund'),
  cash_flow: cells('date|company|fund|vehicle|flowType|amount|contribution|distribution'),
  quarter: cells('company|vehicle|periodEnd'),
  mark: cells('company|fund|vehicle|asOf'),
  statement: cells('company|fund|vehicle|asOf'),
  notice: cells('noticeType|company|fund|vehicle|dueDate|amount'),
  vehicle: ['vehicle'],
  sponsor: ['sponsor'],
  fund: ['fund'],
  company: ['company'],
  client: ['client'],
  client_commitment: cells('client|vehicle'),
  contact: ['email'],
  deal: ['name'],
  fund_holding: cells('fund|company'),
  base_case: cells('company|vehicle|caseDate'),
  base_case_year: cells('company|vehicle|caseDate|periodEnd'),
  commitment_plan: cells('vehicle|year'),
  security: cells('company|vehicle|securityClass|termsFrom'),
  security_right: cells('company|vehicle|securityClass|rightType|summary'),
};

const GUESSES: Readonly<Record<string, string>> = {
  name: 'fullName',
  firm: 'sponsor',
  role: 'title',
  mail: 'email',
  manager: 'sponsor',
  nav: 'value',
  called: 'paidIn',
};

/** The field a heading most likely holds for a kind, when the person says what a sheet is. */
function guess(kind: BookKind, heading: string): string | null {
  const words = normalizeName(heading);
  const fields = bookFieldsOf(kind);
  const byGuess = GUESSES[words];
  return (
    fields.find((f) => normalizeName(f.label) === words || normalizeName(f.key) === words)?.key ??
    fields.find((f) => f.key === byGuess)?.key ??
    null
  );
}

/** The types whose values are compared as numbers: 1.80 is 1.8. */
const FIGURES: ReadonlySet<string> = new Set(
  cells('amount|signed|percent|multiple|quantity|count|year'),
);

/** The kind each party is a record of; an investment and a commitment are named by their rows. */
const RECORD_KIND: Partial<Record<BookParty, BookKind>> = {
  vehicle: 'vehicle',
  sponsor: 'sponsor',
  fund: 'fund',
  company: 'company',
  client: 'client',
};

const problem = (
  status: number,
  detail: string,
  errors?: { path: string; message: string }[],
): StandInAnswer => {
  const body: ProblemDetails = {
    type: `https://portfolio-beach.example/problems/${status === 403 ? 'forbidden' : status === 404 ? 'not-found' : 'validation'}`,
    title: status === 403 ? 'Forbidden' : status === 404 ? 'Not found' : 'Not accepted',
    status,
    detail,
    request_id: 'stand-in',
    ...(errors === undefined ? {} : { errors }),
  };
  return { status, body };
};

const given = (values: BookValues): [string, string][] =>
  Object.entries(values).filter((pair): pair is [string, string] => pair[1] !== null);

/** Who each route admits (decision 0041, D5). */
const GATES: readonly { method: string; path: RegExp; roles: readonly string[] }[] = [
  { method: 'POST', path: /^\/book\/readings$/, roles: ['operations', 'deal_team'] },
  { method: 'POST', path: /^\/book\/pages$/, roles: ['operations', 'deal_team'] },
  { method: 'POST', path: /^\/book\/files$/, roles: ['operations'] },
  { method: 'POST', path: /^\/documents$/, roles: ['operations', 'deal_team'] },
  {
    method: 'GET',
    path: /^\/book\/files\/[^/]+$/,
    roles: ['operations', 'deal_team', 'approver', 'auditor'],
  },
  {
    method: 'POST',
    path: /^\/book\/files\/[^/]+\/commands$/,
    roles: ['operations', 'deal_team', 'approver'],
  },
  {
    method: 'POST',
    path: /^\/book\/files\/[^/]+\/totals$/,
    roles: ['operations', 'deal_team', 'approver'],
  },
  { method: 'POST', path: /^\/book\/entries$/, roles: ['operations', 'deal_team', 'approver'] },
  {
    method: 'GET',
    path: /^\/book\/records(?:\/[^/]+)?$/,
    roles: ['operations', 'deal_team', 'approver', 'auditor'],
  },
];

/** The moment everything of the stand-in was written: it has no clock. */
const TODAY = '2026-12-21T09:30:00.000Z';

const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');

/** A date in words, as the titles of records give it; any other text as it is. */
const dayWords = (text: string): string => {
  const [, year, month, day] = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text) ?? [];
  return year === undefined ? text : `${MONTHS[Number(month) - 1] ?? ''} ${Number(day)}, ${year}`;
};

/** The date a figure is about, by the field that gives it. */
const DATE_OF: Partial<Record<BookKind, string>> = {
  cash_flow: 'date',
  mark: 'asOf',
  statement: 'asOf',
  quarter: 'periodEnd',
  notice: 'dueDate',
  base_case: 'caseDate',
  base_case_year: 'periodEnd',
};

/** A record of these shows its position at the latest date there are figures of. */
const isPosition = (kind: BookKind): boolean => kind === 'holding' || kind === 'commitment';

const listNames = (names: readonly string[]): string =>
  names.length < 2
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1] ?? ''}`;

export function standInBook(options: StandInOptions = {}): StandInBook {
  let next = 0x1000;
  const newId = (): string => id(next++);
  const held = new Map<BookKind, BookRecord[]>();
  const files = new Map<string, BookFile & { contentHash: string }>();
  /** The documents kept, by what is in them. */
  const documents = new Map<string, DocumentDetail>();
  /** Ids of the values that are locked. */
  const locked = new Set<string>();
  const of = (kind: BookKind): BookRecord[] => {
    const list = held.get(kind) ?? [];
    held.set(kind, list);
    return list;
  };

  const titleOf = (kind: BookKind, values: BookValues): string => {
    const vehicle = kind === 'vehicle' ? null : (values.vehicle ?? null);
    const what =
      (kind === 'deal' ? values.name : null) ??
      values.company ??
      values.fund ??
      values.fullName ??
      values.sponsor ??
      values.client ??
      values.investmentNumber ??
      values.vehicle ??
      'No name';
    const about =
      kind === 'fund_holding'
        ? `${what} held by ${values.fund ?? 'a fund'}`
        : kind === 'commitment'
          ? `${values.fund ?? 'A fund'} for ${values.vehicle ?? 'a vehicle'}`
          : vehicle === null || vehicle === what
            ? what
            : `${what} in ${vehicle}`;
    const date = values[DATE_OF[kind] ?? ''] ?? null;
    return date === null ? about : `${about}, ${dayWords(date)}`;
  };

  const onRecord = (kind: BookKind, values: BookValues): BookRecord | undefined =>
    of(kind).find((record) =>
      SAME_BY[kind].every(
        (key) => normalizeName(record.values[key] ?? '') === normalizeName(values[key] ?? ''),
      ),
    );

  const record = (kind: BookKind, values: BookValues, source: string): BookRecord => {
    const known = onRecord(kind, values);
    if (known !== undefined) {
      Object.assign(known.values, Object.fromEntries(given(values)));
      known.source = source;
      known.updatedAt = TODAY;
      return known;
    }
    const made: BookRecord = {
      id: newId(),
      title: titleOf(kind, values),
      values: { ...values },
      source,
      updatedAt: TODAY,
    };
    of(kind).push(made);
    return made;
  };

  /** Opens the records a row names that are not on record yet. */
  const openNames = (kind: BookKind, values: BookValues, source: string): void => {
    for (const field of bookFieldsOf(kind)) {
      const name = values[field.key];
      const as = field.party === undefined ? undefined : RECORD_KIND[field.party];
      if (typeof name !== 'string' || field.party === undefined || as === undefined) continue;
      if (as === kind) continue;
      if (onRecord(as, { [field.party]: name }) === undefined)
        record(
          as,
          as === 'fund' ? { fund: name, sponsor: values.sponsor ?? null } : { [field.party]: name },
          source,
        );
    }
  };

  const linksOf = (
    kind: BookKind,
    values: BookValues,
    names: readonly BookNameChoice[],
  ): BookLink[] =>
    bookFieldsOf(kind).flatMap((field): BookLink[] => {
      const name = values[field.key];
      const party = field.party;
      const as = party === undefined ? undefined : RECORD_KIND[party];
      if (typeof name !== 'string' || party === undefined || as === undefined) return [];
      const base = { party, name, recordId: null, recordName: null, candidates: [] };
      const exact = onRecord(as, { [party]: name });
      if (exact !== undefined)
        return [{ ...base, state: 'found', recordId: exact.id, recordName: exact.title }];
      const said = names.find((choice) => choice.party === party && choice.name === name);
      if (said !== undefined) {
        const meant = of(as).find((candidate) => candidate.id === said.recordId);
        return meant === undefined
          ? [{ ...base, state: 'new' }]
          : [{ ...base, state: 'found', recordId: meant.id, recordName: meant.title }];
      }
      const near = of(as).filter((candidate) => isNearMiss(candidate.title, name));
      return near.length === 0
        ? [{ ...base, state: 'new' }]
        : [
            {
              ...base,
              state: 'near',
              candidates: near.map((candidate) => ({ id: candidate.id, name: candidate.title })),
            },
          ];
    });

  /** A row's values with each name that was found written as it is on record. */
  const resolved = (kind: BookKind, values: BookValues, links: readonly BookLink[]): BookValues => {
    const out = { ...values };
    for (const field of bookFieldsOf(kind)) {
      const link = links.find((l) => l.party === field.party && l.name === values[field.key]);
      if (typeof link?.recordName === 'string') out[field.key] = link.recordName;
    }
    return out;
  };

  /** The investment a figure names by its number, which says alone which one that is. */
  const investmentOf = (kind: BookKind, values: BookValues): BookRecord | undefined => {
    const number = values.investmentNumber ?? null;
    return number === null || kind === 'holding'
      ? undefined
      : of('holding').find((one) => one.values.investmentNumber === number);
  };

  const isSame = (field: BookField, a: string | null, b: string | null): boolean =>
    a === null || b === null ? a === b : FIGURES.has(field.type) ? D(a).eq(D(b)) : a === b;

  const changesOf = (kind: BookKind, values: BookValues, before: BookRecord): BookChange[] =>
    given(values).flatMap(([key, after]): BookChange[] => {
      const field = bookField(kind, key);
      const was = before.values[key] ?? null;
      if (field === undefined || key === 'asOf' || field.party !== undefined) return [];
      const same = isSame(field, was, after);
      // Last quarter's value stands: the new one is another date's, so there is nothing before it.
      return same ? [] : [{ label: field.label, field: key, before: was, after }];
    });

  const judge = (
    row: Pick<BookRow, 'sheet' | 'row' | 'kind' | 'values' | 'cells'>,
    names: readonly BookNameChoice[],
    findings: readonly BookFinding[],
  ): BookRow => {
    const links = linksOf(row.kind, row.values, names);
    const values = resolved(row.kind, row.values, links);
    const all: BookFinding[] = [...findings];
    for (const link of links)
      if (link.state === 'near')
        all.push({
          code: 'near_name',
          severity: 'error',
          message: `"${link.name}" is close to ${listNames(link.candidates.map((c) => c.name))}. Say whether it is the same ${link.party} or a new one.`,
          field: bookFieldsOf(row.kind).find((f) => f.party === link.party)?.key ?? null,
          cell: null,
        });
    const before = onRecord(row.kind, values);
    if (
      row.kind === 'statement' &&
      investmentOf(row.kind, values) === undefined &&
      onRecord('commitment', values) === undefined
    )
      all.push({
        code: 'no_commitment',
        severity: 'error',
        message: `No commitment to ${values.fund ?? 'this fund'} by ${values.vehicle ?? 'a vehicle'} is on record. Add it as a fund commitment first, or put it in the same file.`,
        field: 'fund',
        cell: 'page 1',
      });
    if (row.kind === 'holding' && before === undefined && (values.dealType ?? null) === null)
      all.push({
        code: 'deal_type_assumed',
        severity: 'warning',
        message: 'No deal type is given: Co-invest equity is used, from the type of the vehicle.',
        field: 'dealType',
        cell: null,
      });
    const changes = before === undefined ? [] : changesOf(row.kind, values, before);
    if (before !== undefined && locked.has(before.id) && changes.some((c) => c.field === 'value'))
      all.push({
        code: 'value_locked',
        severity: 'warning',
        message: 'This value is locked. An approver changes it, with a reason.',
        field: 'value',
        cell: null,
      });
    const effect = all.some((f) => f.severity === 'error')
      ? 'problem'
      : before === undefined
        ? 'new'
        : changes.length > 0
          ? 'changed'
          : 'unchanged';
    return {
      id: null,
      ...row,
      title: titleOf(row.kind, values),
      links,
      effect,
      changes: effect === 'changed' ? changes : [],
      findings: all,
      status: 'new',
    };
  };

  /**
   * What a sheet of holdings is asked about its totals, with its answers taken (decision 0041,
   * D23): whether nothing came back, and then whether each was paid in once, which makes payments.
   */
  const askOfTotals = (
    rows: readonly BookRow[],
    said: BookSheetChoice | undefined,
    names: readonly BookNameChoice[],
  ): { needs: BookSheet['needs']; made: BookRow[] } => {
    const answerFor = (question: string, row: number): string | undefined => {
      const answer = said?.fixed?.[question];
      return answer === 'yes' && said?.except?.[question]?.includes(row) === true ? 'no' : answer;
    };
    const about = (code: string, message: string, field: string | null): BookFinding => ({
      ...note(message),
      code,
      field,
    });
    const open = { noneReceived: [] as number[], paidOnce: [] as number[] };
    const made: BookRow[] = [];
    for (const { row, sheet, values, findings } of rows) {
      const none = answerFor('noneReceived', row);
      if (none === 'yes') {
        values.distributions = '0';
        findings.push(
          about('from_answer', 'From the answer given for this sheet.', 'distributions'),
        );
      } else if (none === 'no')
        findings.push(about('some_received', 'By the answer there were some.', 'distributions'));
      else open.noneReceived.push(row);
      if (none !== 'yes') continue;
      const once = answerFor('paidOnce', row);
      if (once === undefined) open.paidOnce.push(row);
      else if (once === 'no')
        findings.push(about('not_paid_once', 'By the answer it was not paid in once.', 'paidIn'));
      else {
        const { company = null, vehicle = null, entryDate = null, paidIn = null } = values;
        const payment: BookValues = {
          company,
          vehicle,
          date: entryDate,
          flowType: 'flow_type.contribution',
          amount: paidIn,
          currency: 'USD',
          note: 'Paid in once, on the investment date: from the answer given for the file.',
        };
        const from = about('from_answer', 'From the answer given for this sheet.', null);
        made.push(judge({ sheet, row, kind: 'cash_flow', values: payment }, names, [from]));
      }
    }
    const { noneReceived, paidOnce } = open;
    return {
      made,
      needs: [
        ...(noneReceived.length === 0
          ? []
          : [
              {
                field: 'noneReceived',
                label: 'No distributions are given: were there none?',
                reason: `The sheet gives what was paid in for ${noneReceived.length} holdings and no distribution for any of them. An empty cell is not read as a zero, so they show no multiple.`,
                rows: noneReceived,
              },
            ]),
        ...(paidOnce.length === 0
          ? []
          : [
              {
                field: 'paidOnce',
                label: 'Were these paid in once, on the investment date?',
                reason: `${paidOnce.length} holdings have an investment date and a total paid in, and no payment with a date, so they have no IRR.`,
                rows: paidOnce,
              },
            ]),
      ],
    };
  };

  const readSheet = (
    sheet: StandInSheet,
    said: BookSheetChoice | undefined,
    names: readonly BookNameChoice[],
    words: UnlistedWords,
  ): { sheet: BookSheet; rows: BookRow[]; made: BookRow[] } => {
    const kind = said?.kind ?? sheet.kind;
    const isRead = sheet.kind !== null && sheet.isLeft !== true;
    const use = (said?.use ?? isRead) && kind !== null && sheet.rows.length > 0;
    const { quotes, listed, isLaidOut } = sheet;
    const isPaper = quotes !== undefined;
    /** Where a figure stands on a sheet that is laid out as a paper: beside its words. */
    const cellAt = (at: number): string => `B${at + 1}`;
    const headerRow = isPaper ? null : (said?.headerRow ?? sheet.headerRow);
    const scale = said?.scale ?? sheet.scale ?? '1';
    const asRead = kind === sheet.kind && headerRow === sheet.headerRow;
    const headings = isPaper
      ? (sheet.rows[0] ?? [])
      : headerRow === null
        ? []
        : (sheet.rows[headerRow - 1] ?? []);
    const lines = linesOf(sheet);
    const onPage = (at: number): Pick<BookSheet['columns'][number], 'page' | 'place'> => {
      const { page, up } = lines[at] ?? { page: 1, up: 0 };
      const last = piecesOf(quotes?.[at] ?? '', up).at(-1);
      if (last === undefined) return { page };
      const { left, right, size } = last;
      return { page, place: { left, right, up, size } };
    };
    /** What a person pointed at, as the text of a cell each. */
    const given: string[] = [];
    const columns = headings.map((heading, at): BookSheet['columns'][number] => {
      const letter = LETTERS.charAt(at);
      const own = asRead ? (sheet.fields[at] ?? null) : kind === null ? null : guess(kind, heading);
      const chosen = said?.columns?.[letter];
      const samples = isPaper
        ? [quotes[at] ?? '']
        : sheet.rows
            .slice(headerRow ?? 0)
            .map((line) => line[at] ?? '')
            .filter((cell) => cell !== '');
      return {
        letter,
        heading,
        field: chosen === undefined ? own : chosen,
        scale,
        samples: samples.slice(0, 3),
        ...(isLaidOut === true ? { cell: cellAt(at) } : isPaper ? onPage(at) : {}),
      };
    });
    // What a person pointed at goes to its field, and what was read for the field is left out.
    const pointed = said?.pointed ?? [];
    for (const { field, page, pieces, typed } of pointed) {
      for (const column of columns) if (column.field === field) column.field = null;
      const [piece] = pieces ?? [];
      const words = pieces?.map((one) => one.words).join(' ');
      columns.push({
        letter: `P${LETTERS.charAt(columns.length)}`,
        heading: kind === null ? field : (bookField(kind, field)?.label ?? field),
        field,
        scale: '1',
        samples: words === undefined ? [] : [words],
        page,
        pointed: true,
        ...(piece === undefined || words === undefined
          ? {}
          : {
              place: {
                left: piece.left,
                right: piece.left + wide(words),
                up: piece.up,
                size: SIZE,
              },
            }),
      });
      given.push(typed ?? isoOf(words ?? ''));
    }
    const skipped: BookSheet['skipped'] = [];
    const rows: BookRow[] = [];
    const has = new Set(columns.map((column) => column.field));
    const fixed = [...(sheet.fixed ?? [])].filter((fact) => !has.has(fact.field));
    for (const [field, value] of Object.entries(said?.fixed ?? {})) {
      const at = fixed.findIndex((fact) => fact.field === field);
      if (at >= 0) fixed.splice(at, 1);
      fixed.push({ field, value, from: 'your answer' });
    }
    const known = new Set([...has, ...fixed.map((fact) => fact.field)]);
    /** Groups a record gives one of, of which a paper gives none. */
    const lacking = (kind === null || !isPaper ? [] : (BOOK_KIND_SPECS[kind].oneOf ?? [])).filter(
      (group) => !group.some((key) => known.has(key)),
    );
    const ask = (field: BookField): BookSheet['needs'][number] => ({
      field: field.key,
      label: field.label,
      reason: isPaper
        ? 'It was not found on the paper.'
        : `This sheet has no column for ${field.label.toLowerCase()}.`,
    });
    const asked: BookSheet['needs'] = [
      ...(sheet.asks ?? []),
      ...(kind === null
        ? []
        : bookFieldsOf(kind)
            .filter(
              (field) =>
                (field.required === true && (listed === undefined || field.key !== 'company')) ||
                lacking.some((group) => field.key === (group.includes('fund') ? 'fund' : group[0])),
            )
            .map(ask)),
    ];
    const needs = asked.filter(
      (need, at) =>
        !known.has(need.field) && asked.findIndex((other) => other.field === need.field) === at,
    );
    if (use && (isPaper || headerRow !== null)) {
      const before = headerRow ?? 0;
      const records = isPaper
        ? (listed ?? ['']).map(() => [...(sheet.rows[1] ?? []), ...given])
        : sheet.rows.slice(before);
      sheet.rows.slice(0, Math.max(before - 1, 0)).forEach((line, at) => {
        const text = textOf(line);
        const reason = text === '' ? EMPTY_ROW : 'It stands over the table.';
        skipped.push({ row: at + 1, reason, text });
      });
      records.forEach((line, offset) => {
        const at = before + 1 + offset;
        const text = textOf(line);
        if (text === '' && !isPaper) {
          skipped.push({ row: at, reason: EMPTY_ROW, text });
          return;
        }
        const why = isPaper
          ? undefined
          : said?.leaveOut?.includes(at) === true
            ? 'You left it out.'
            : sheet.notRows?.[at];
        if (why !== undefined) {
          skipped.push({ row: at, reason: why, text });
          return;
        }
        // Every field of the kind, a gap where the file gives nothing for it.
        const values: BookValues = Object.fromEntries(
          bookFieldsOf(kind).map((field) => [field.key, null]),
        );
        const findings: BookFinding[] = [];
        /** Only a paper's: a value of a sheet stands under its column, in the row's own line. */
        const places: NonNullable<BookRow['cells']> = {};
        const take = (key: string, cell: string, where: string | null): void => {
          const field = bookField(kind, key);
          if (field === undefined) return;
          const word = words.read(field, cell, sheet.name);
          if (word !== null && 'asked' in word) {
            values[key] = null;
            findings.push({ ...word.asked, field: key, cell: where });
            return;
          }
          const read = readCell(field, word === null ? cell : word.means, scale);
          if ('value' in read) values[key] = read.value;
          else {
            values[key] = null;
            findings.push({
              code: 'not_read',
              severity: 'error',
              message: read.problem,
              field: key,
              cell: where,
            });
          }
        };
        for (const fact of fixed) take(fact.field, fact.value, null);
        columns.forEach((column, c) => {
          if (column.field === null) return;
          const { page = 1, place, pointed } = column;
          const where = column.cell ?? (isPaper ? `page ${page}` : `${column.letter}${at}`);
          take(column.field, line[c] ?? '', where);
          if (column.cell !== undefined)
            places[column.field] = {
              column: column.heading,
              page: null,
              cell: column.cell,
              words: null,
            };
          else if (isPaper)
            places[column.field] = {
              column: column.heading,
              page,
              cell: null,
              words: column.samples[0] ?? null,
              ...(place === undefined ? {} : { place }),
              ...(pointed === undefined ? {} : { pointed }),
            };
        });
        const company = listed?.[offset];
        if (company !== undefined) {
          values.company = company;
          places.company = { column: 'Company', page: 2, cell: null, words: `${company} 10.0` };
        }
        for (const need of needs)
          findings.push({
            code: need.field === 'asPrinted' ? 'asked' : 'needed',
            severity: 'error',
            message: need.reason,
            field: need.field,
            cell: null,
          });
        for (const group of lacking)
          findings.push({
            code: 'missing',
            severity: 'error',
            message: `Give at least one of: ${listNames(group.map((key) => bookField(kind, key)?.label.toLowerCase() ?? key))}.`,
            field: null,
            cell: null,
          });
        if (sheet.besides !== undefined && listed === undefined)
          findings.push(unplaced(sheet.besides));
        const { doubted } = sheet;
        const stands = said?.fixed?.asPrinted;
        if (doubted !== undefined && stands !== undefined) {
          const which = listNames(
            columns.flatMap(({ field, heading }) =>
              field !== null && doubted.includes(field) ? [heading.toLowerCase()] : [],
            ),
          );
          if (stands === 'no') for (const key of doubted) values[key] = null;
          findings.push({
            ...note(
              `${stands === 'no' ? 'Left out' : 'Taken as printed'} at your word: ${which}.`,
              stands === 'no' ? 'note' : 'warning',
            ),
            code: stands === 'no' ? 'left_out' : 'as_printed',
          });
        }
        const place = { sheet: sheet.name, row: at, ...(isPaper ? { cells: places } : {}) };
        rows.push(judge({ ...place, kind, values }, names, findings));
      });
    }
    const totals = (sheet.totals ?? []).flatMap((total): BookSheet['totals'] => {
      const column = columns.find((c) => c.letter === total.letter);
      const field =
        kind === null || typeof column?.field !== 'string'
          ? undefined
          : bookField(kind, column.field);
      const stated = sheet.rows[total.row - 1]?.[LETTERS.indexOf(total.letter)] ?? '';
      if (!use || field === undefined || stated === '') return [];
      const added = rows
        .reduce((sum, row) => sum.plus(row.values[field.key] ?? '0'), D('0'))
        .toFixed();
      const figure = D(stated.replace(/,/g, '')).times(scale).toFixed();
      return [
        {
          row: total.row,
          field: field.key,
          label: sheet.rows[total.row - 1]?.[0] ?? '',
          stated: figure,
          added,
          agrees: D(figure).eq(added),
        },
      ];
    });
    const ofTotals =
      sheet.asksOfTotals === true && kind === 'holding'
        ? askOfTotals(rows, said, names)
        : { needs: [], made: [] };
    return {
      rows,
      made: ofTotals.made,
      sheet: {
        name: sheet.name,
        use,
        kind,
        confidence: said?.kind === undefined ? sheet.confidence : 'sure',
        headerRow,
        scale,
        columns,
        fixed: use ? fixed : [],
        needs: use ? [...needs, ...ofTotals.needs] : [],
        skipped,
        totals,
        findings: [
          // What it is was asked and has been said; that it is a picture stays true.
          ...(sheet.findings ?? []).filter(
            ({ code }) => !use || sheet.kind !== null || code === 'only_pictures',
          ),
          ...(sheet.besides !== undefined && listed !== undefined ? [unplaced(sheet.besides)] : []),
        ],
        rowCount: rows.length,
        ...(sheet.account === undefined ? {} : { account: sheet.account }),
      },
    };
  };

  /** Warns of two new names of the file that are close. Funds and sponsors only: enough to show it. */
  const closeInFile = (rows: readonly BookRow[], names: readonly BookNameChoice[]): void => {
    const opened: { party: BookParty; name: string; row: number }[] = [];
    for (const row of rows)
      for (const { party, name, state } of row.links) {
        if (state !== 'new' || (party !== 'fund' && party !== 'sponsor')) continue;
        if (opened.some((one) => one.party === party && one.name === name)) continue;
        const near = opened.find((one) => one.party === party && isNearMiss(one.name, name));
        opened.push({ party, name, row: row.row });
        if (near === undefined || names.some((said) => said.party === party && said.name === name))
          continue;
        row.findings.push({
          code: 'near_in_file',
          severity: 'warning',
          message: `"${name}" is close to "${near.name}" in row ${near.row}. They are opened as two ${party} records. If they are one, write the same name in both rows.`,
          field: party,
          cell: null,
        });
      }
  };

  const countsOf = (rows: readonly BookRow[]): BookReading['counts'] => {
    const counts = { new: 0, changed: 0, unchanged: 0, problem: 0 };
    for (const row of rows) counts[row.effect] += 1;
    return counts;
  };

  /** What a file without a row says of itself, and the document it is already. */
  const keepAsOf = (fileName: string, contentHash: string): BookKeepAs | null => {
    const paper = PAPERS[original(fileName)];
    if (paper === undefined) return null;
    const { about } = paper;
    const kept = documents.get(contentHash);
    const named =
      about === undefined
        ? []
        : of(about.kind).flatMap(({ id, title }) =>
            title === about.name ? [{ kind: about.kind, id, name: title }] : [],
          );
    return {
      docType: paper.docType ?? null,
      sure: paper.sure ?? false,
      periodEnd: paper.periodEnd ?? null,
      about: named[0] ?? null,
      document: kept === undefined ? null : { id: kept.id, title: kept.title },
    };
  };

  /** Keeps a file as a document. The same content is the same document. */
  const keep = ({ fileName, filedAs }: DocumentAddBody): StandInAnswer => {
    const contentHash = `hash-of-${fileName}`;
    const before = documents.get(contentHash);
    const answer = (document: DocumentDetail, alreadyHere: boolean): StandInAnswer => ({
      status: 201,
      body: { document, alreadyHere } satisfies DocumentAddResult,
    });
    if (before !== undefined) return answer(before, true);
    const titled = (kind: BookKind, recordId: string | null | undefined): BookRecord | null =>
      of(kind).find((one) => one.id === recordId) ?? null;
    const deal = titled('deal', filedAs?.opportunityId);
    const fund = titled('fund', filedAs?.sponsorFundId);
    const holding = titled('holding', filedAs?.investmentId);
    const document: DocumentDetail = {
      id: newId(),
      title: fileName.slice(0, fileName.lastIndexOf('.')),
      fileName,
      folder: 'uploads',
      docType: filedAs?.docType ?? null,
      reviewStatus: filedAs?.docType === undefined ? 'NeedsReview' : 'Classified',
      sponsorId: null,
      sponsorFundId: fund?.id ?? null,
      sponsorFundName: fund?.title ?? null,
      investmentId: holding?.id ?? null,
      investmentNumber: holding?.values.investmentNumber ?? null,
      companyName: holding?.values.company ?? null,
      opportunityId: deal?.id ?? null,
      opportunityName: deal?.title ?? null,
      periodEnd: filedAs?.periodEnd ?? null,
      confidentiality: 'internal',
      contentHash,
      sizeBytes: 48_213,
      pageCount: null,
      receivedAt: TODAY,
      indexedAt: TODAY,
      classificationConfidence: null,
      classifierEvidence: { keywords: [], candidates: [] },
      classifiedBy: 'Operations One',
      classifiedAt: TODAY,
      duplicateOfId: null,
      latestRun: null,
      duplicates: [],
    };
    documents.set(contentHash, document);
    return answer(document, false);
  };

  const draw = ({ fileName, from }: BookPagesBody): StandInAnswer => {
    const sheets = FILES[original(fileName)]?.() ?? [];
    if (!fileName.endsWith('.pdf') || sheets.length === 0)
      return problem(422, 'Only a PDF has pages to point at.');
    const pageCount = Math.max(1, ...sheets.flatMap(({ pages = [] }) => pages));
    const pages = Array.from({ length: pageCount }, (_, at) => at + 1)
      .filter((page) => page >= from && page < from + BOOK_PAGES_AT_ONCE)
      .map((page) => drawn(sheets, page));
    return { status: 200, body: { pageCount, pages } satisfies BookPages };
  };

  /** What a file says of the accounts of its papers, as its reader words it. */
  const ofAccounts = (sheets: readonly BookSheet[]): BookFinding[] => {
    const papers = new Set(sheets.flatMap(({ account }) => account?.of ?? []));
    return [...papers].map((paper) => {
      const accounts = sheets.flatMap(({ account, use }) =>
        account?.of === paper ? [{ ...account, use }] : [],
      );
      const read = accounts.filter(({ use }) => use).map(({ name }) => name);
      const many = `The paper gives ${accounts.length} accounts figures of their own.`;
      const isAsOne = sheets.some(({ name, use }) => name === paper && use);
      const says = (code: string, words: string, severity: BookFinding['severity'] = 'note') => ({
        ...note(`${many} ${words}`, severity),
        code,
      });
      if (isAsOne) return says('accounts_listed', 'It is read as one paper, as you said.');
      if (read.length > 0)
        return says(
          'accounts_listed',
          `Each of yours is read by itself: ${listNames(read)}. The other ${accounts.length - read.length} are left out.`,
        );
      return accounts.some(({ known }) => known !== null)
        ? says('accounts_listed', 'You left yours out.')
        : says(
            'whose_accounts',
            'None goes by the name of a vehicle or a client of yours on record. Choose the ones that are yours.',
            'error',
          );
    });
  };

  const read = (body: BookUploadBody): BookReading | StandInAnswer => {
    if (body.fileName === STAND_IN_FILES.damaged)
      return problem(
        422,
        'This workbook cannot be opened: the file is damaged. Open it in Excel, save a new copy and add that.',
      );
    const sheets = FILES[original(body.fileName)]?.();
    if (sheets === undefined)
      return problem(
        422,
        `This made-up API reads ${Object.keys(FILES).join(', ')} and no other file.`,
      );
    const choices: BookChoices = body.choices ?? {};
    const words = new UnlistedWords(choices.sheets ?? []);
    /** Read as one by a person's word, a paper has the figures of its accounts already. */
    const isAsOne = (paper: string | undefined): boolean =>
      choices.sheets?.some(({ sheet, use }) => sheet === paper && use === true) === true;
    const read = sheets
      .map((sheet) =>
        readSheet(
          isAsOne(sheet.account?.of) ? { ...sheet, isLeft: true } : sheet,
          choices.sheets?.find((said) => said.sheet === sheet.name),
          choices.names ?? [],
          words,
        ),
      )
      .map(({ sheet, ...rows }) => ({
        ...rows,
        sheet: { ...sheet, needs: [...sheet.needs, ...words.needs(sheet.name)] },
      }));
    // What an answer made stands after every row of the file.
    const rows = [...read.flatMap((one) => one.rows), ...read.flatMap(({ made }) => made)];
    closeInFile(rows, choices.names ?? []);
    const opens: BookReading['opens'] = [];
    const seen = new Set<string>();
    const open = (party: BookParty, name: string): void => {
      const key = `${party}|${normalizeName(name)}`;
      if (!seen.has(key)) opens.push({ party, name });
      seen.add(key);
    };
    for (const row of rows) {
      if (row.effect === 'problem') continue;
      for (const link of row.links) if (link.state === 'new') open(link.party, link.name);
      if (row.kind === 'holding' && row.effect === 'new') open('investment', row.title);
      if (row.kind === 'commitment' && row.effect === 'new') open('commitment', row.title);
    }
    const contentHash = `hash-of-${body.fileName}`;
    // Read another way it is another taking in: the newest is the one that is named.
    const before = [...files.values()].filter((file) => file.contentHash === contentHash).at(-1);
    const keepAs = rows.length > 0 ? null : keepAsOf(body.fileName, contentHash);
    return {
      fileName: body.fileName,
      contentHash,
      fileId: before?.id ?? null,
      sheets: read.map((one) => one.sheet),
      rows,
      counts: countsOf(rows),
      opens,
      findings:
        original(body.fileName) === STAND_IN_FILES.tracker
          ? [
              note(
                'This workbook takes figures from another workbook. The figures saved in it were read.',
                'warning',
              ),
            ]
          : sheets.length === 0
            ? [{ ...note(WORDS_ONLY, 'error'), code: 'not_read' }]
            : ofAccounts(read.map(({ sheet }) => sheet)),
      ...(keepAs === null ? {} : { keepAs }),
    };
  };

  const statusOf = (rows: readonly BookRow[]): BookFile['status'] =>
    rows.some((row) => row.status === 'flagged')
      ? 'flagged'
      : rows.some((row) => row.status === 'validated')
        ? 'validated'
        : rows.every((row) => row.status === 'rejected')
          ? 'rejected'
          : 'promoted';

  const refresh = (file: BookFile): BookFile => {
    file.status = statusOf(file.rows);
    file.counts = countsOf(file.rows);
    return file;
  };

  const stage = (
    reading: BookReading,
    choices: string,
    source: BookFile['source'] = 'book',
  ): BookFile => {
    const contentHash = `${reading.contentHash}`;
    const key = `${contentHash}|${choices}`;
    const before = files.get(key);
    if (before !== undefined && source === 'book') return { ...before, duplicate: true };
    const file = {
      id: newId(),
      source,
      fileName: reading.fileName,
      contentHash,
      // Each a minute after the one before.
      receivedAt: new Date(Date.UTC(2026, 11, 21, 9, 15 + files.size)).toISOString(),
      receivedBy: 'Operations One',
      status: 'validated' as const,
      rows: reading.rows.map((row): BookRow => ({
        ...row,
        id: newId(),
        status: row.effect === 'problem' ? 'flagged' : 'validated',
      })),
      sheets: reading.sheets,
      counts: reading.counts,
      findings: reading.findings,
      expected: [],
      duplicate: false,
      // A paper is kept as the document it is; a workbook is not.
      ...(reading.fileName.endsWith('.pdf') ? { documentId: newId() } : {}),
    };
    refresh(file);
    files.set(source === 'book' ? key : file.id, file);
    return file;
  };

  /** Keeps what totals of a file should be, line by line. */
  const keepTotals = (file: BookFile, said: BookTotalsBody['totals']): StandInAnswer => {
    const wrong = said.flatMap(({ given: total }, at) =>
      total === null || readTotal(total) !== null
        ? []
        : [
            {
              path: `totals.${at}.given`,
              message: 'Write a total as a number: 412,000,000 or 412m.',
            },
          ],
    );
    if (wrong.length > 0) return problem(400, wrong[0]?.message ?? '', wrong);
    const now = new Map((file.expected ?? []).map((total) => [totalKey(total), total]));
    for (const total of said) {
      const key = totalKey(total);
      if (total.given === null) now.delete(key);
      else if (now.get(key)?.given !== total.given)
        now.set(key, {
          ...total,
          given: total.given,
          by: 'Operations One',
          at: TODAY,
          reason: null,
        });
    }
    file.expected = [...now.values()];
    return { status: 200, body: file };
  };

  /** A total that differs is added with a reason, once for the same sum. */
  const heldByTotals = (file: BookFile, reason?: string): StandInAnswer | null => {
    const control = new ControlTotals(file);
    const isOpen = (total: BookTotalKept): boolean => {
      const { agrees, inBook } = control.compare(total);
      return !agrees && total.reason?.inBook !== inBook;
    };
    const open = (file.expected ?? []).filter(isOpen);
    if (open.length > 0 && reason === undefined)
      return problem(
        422,
        `${open.length} of its totals should be another. Say why it goes into the book as it is.`,
        [{ path: 'reason', message: 'Say why the rows are added although a total differs.' }],
      );
    file.expected = (file.expected ?? []).map((total) =>
      isOpen(total)
        ? {
            ...total,
            reason: {
              text: reason ?? '',
              by: 'Head One',
              at: TODAY,
              inBook: control.compare(total).inBook,
            },
          }
        : total,
    );
    return null;
  };

  /** A position on record as the pools read it, with its vehicle. */
  interface Held {
    vehicle: string;
    position: PositionOnDate;
  }
  const holdsNow = (): Held[] =>
    [...of('holding'), ...of('commitment')].map(({ values }) => {
      const figure = (key: string): Decimal | null => {
        const value = values[key] ?? null;
        return value === null ? null : D(value);
      };
      const paidIn = figure('paidIn') ?? figure('cost');
      return {
        vehicle: values.vehicle ?? '',
        position: {
          payments: paidIn === null ? 'missing' : 'stated',
          missing: null,
          shortOf: { paidIn: null, received: null },
          totals: {
            contributions: paidIn,
            distributions: figure('distributions'),
            recallable: null,
            firstContributionDate: null,
          },
          stated: null,
          addedAfter: null,
          nav: figure('value'),
          reported: null,
          signed: [],
        },
      };
    });
  const poolOf = (held: readonly Held[]): BookPool => {
    const each = held.map(({ position }) => position);
    const { count, invested, distributions, nav, grossMoic } = pooledFigures(pooledOnDate(each));
    const coverage = poolCoverage(each);
    return {
      count,
      held: count,
      invested,
      distributions,
      nav,
      grossMoic,
      coverage: coverage === null ? null : { ...coverage, irrOver: null },
    };
  };
  /** What stood before the first rows of a file were added, by the file. */
  const stoodBefore = new Map<string, Held[]>();
  const figuresOf = (file: BookFile): BookFigures => {
    const [before, after] = [stoodBefore.get(file.id) ?? [], holdsNow()];
    const pools = (counts: (one: Held) => boolean): BookPools => ({
      before: poolOf(before.filter(counts)),
      after: poolOf(after.filter(counts)),
    });
    const names = [...new Set([...before, ...after].map(({ vehicle }) => vehicle))].sort();
    const vehicles = names.map((name) => ({
      id: onRecord('vehicle', { vehicle: name })?.id ?? newId(),
      name,
      ...pools(({ vehicle }) => vehicle === name),
    }));
    const moved = vehicles.filter(
      (one) => JSON.stringify(one.before) !== JSON.stringify(one.after),
    );
    const all = pools(() => true);
    const moment = { at: TODAY, asOf: TODAY.slice(0, 10) };
    return {
      before: moment,
      after: moment,
      between: false,
      vehicles: moved,
      unchanged: vehicles.length - moved.length,
      all,
      held: all,
    };
  };

  const promote = (row: BookRow, from: string): void => {
    const values = resolved(row.kind, row.values, row.links);
    openNames(row.kind, values, from);
    const made = record(row.kind, values, from);
    if (row.kind === 'mark') locked.add(made.id);
    row.recordId = made.id;
    row.status = 'promoted';
  };

  const mayUnlock = (): boolean => (options.roles?.() ?? ['approver']).includes('approver');
  const isLockedChange = (row: BookRow): boolean =>
    row.findings.some((finding) => finding.code === 'value_locked');

  /** A locked value is changed by an approver, who says why. */
  const heldByLock = (row: BookRow, from: string, reason?: string): StandInAnswer | null => {
    if (!isLockedChange(row)) return null;
    const what = `Row ${row.row} of ${from} changes a value that is locked.`;
    if (!mayUnlock()) return problem(403, `${what} An approver does that, with a reason.`);
    return reason === undefined
      ? problem(422, `${what} Say why it changes.`, [
          { path: 'reason', message: 'Say why the locked value changes.' },
        ])
      : null;
  };

  const isWaitingToAdd = ({ status }: BookRow): boolean => status === 'validated';
  const command = (file: BookFile, body: BookCommandBody): StandInAnswer => {
    const { command: what, rowIds, reason } = body;
    const chosen = file.rows.filter((row) => {
      if (rowIds !== undefined) return rowIds.includes(row.id ?? '');
      if (what === 'reject') return row.status === 'validated' || row.status === 'flagged';
      // "All" is every row that waits for this person.
      return (
        row.status === 'validated' &&
        (mayUnlock() || !isLockedChange(row)) &&
        mayRecordKind(row.kind, options.roles?.() ?? ['deal_team'])
      );
    });
    if (what === 'reject') {
      if (reason === undefined)
        return problem(422, 'Say why these rows are turned down.', [
          { path: 'reason', message: 'A reason is needed' },
        ]);
      for (const row of chosen) row.status = 'rejected';
      return { status: 200, body: refresh(file) };
    }
    const papers = new Set(file.rows.filter(isWaitingToAdd).map(({ sheet }) => sheet));
    if (rowIds === undefined && file.fileName.endsWith('.pdf') && papers.size > 1)
      return problem(400, 'Name the papers you have checked', [
        {
          path: 'rowIds',
          message: `This file has ${papers.size} papers in it. Each is approved by itself: name the rows of the ones that were checked`,
        },
      ]);
    for (const row of chosen) {
      const held = heldByLock(row, row.sheet, reason);
      if (held !== null) return held;
    }
    const apart = heldByTotals(file, reason);
    if (apart !== null) return apart;
    if (!stoodBefore.has(file.id)) stoodBefore.set(file.id, holdsNow());
    for (const row of chosen)
      if (row.status === 'validated')
        promote(row, `${file.fileName}, row ${row.row} of ${row.sheet}`);
    if (chosen.some(({ kind }) => isPosition(kind))) file.figures = figuresOf(file);
    return { status: 200, body: refresh(file) };
  };

  /** What is wrong with a form, each beside its field. Nothing of it is kept. */
  const toCorrect = (errors: { path: string; message: string }[]): StandInAnswer =>
    problem(
      400,
      errors.length === 1
        ? (errors[0]?.message ?? '')
        : 'Some of what was entered needs another look.',
      errors,
    );

  const enter = (body: BookEntryBody): StandInAnswer => {
    const spec = BOOK_KIND_SPECS[body.kind];
    const known = of(body.kind).find((one) => one.id === body.recordId);
    if (body.recordId !== undefined && known === undefined) return problem(404, 'Record not found');
    // What a form leaves out stays as the record has it, but the figures of a date stay with it.
    const keys = spec.fields.map(({ key }) => key);
    const figures = isPosition(body.kind) ? keys.slice(keys.indexOf('asOf') + 1) : [];
    const date = body.values.asOf ?? null;
    const isAnother = known !== undefined && date !== null && date !== known.values.asOf;
    const before: BookValues = {
      ...known?.values,
      ...(isAnother ? Object.fromEntries(figures.map((key) => [key, null])) : {}),
    };
    const values: BookValues = { ...before, ...body.values };
    const lacks = (key: string): boolean => (values[key] ?? null) === null;
    const numbered = investmentOf(body.kind, values);
    for (const key of ['company', 'vehicle'])
      if (numbered !== undefined && lacks(key)) values[key] = numbered.values[key] ?? null;
    const isAlone = known === undefined && opensAloneInForm(body.kind, (key) => !lacks(key));
    const errors = spec.fields
      .filter((field) => field.required === true && lacks(field.key))
      .filter((field) => !isAlone || field.key !== 'asOf')
      .map((field) => ({ path: `values.${field.key}`, message: `${field.label} is missing.` }));
    for (const group of isAlone ? [] : (spec.oneOf ?? []))
      if (group.every(lacks)) {
        const labels = group.map((key) => bookField(body.kind, key)?.label.toLowerCase() ?? key);
        errors.push({ path: 'values', message: `Give one of these: ${labels.join(', ')}.` });
      }
    if (errors.length > 0) return toCorrect(errors);
    const form = `${spec.label} form`;
    const judged = judge({ sheet: form, row: 1, kind: body.kind, values }, body.names ?? [], []);
    const wrong = judged.findings.filter((finding) => finding.severity === 'error');
    if (wrong.length > 0)
      return toCorrect(
        wrong.map(({ field, message }) => ({
          path: field === null ? 'values' : `values.${field}`,
          message,
        })),
      );
    const held = heldByLock(judged, form, body.reason);
    if (held !== null) return held;
    const file = stage(
      {
        fileName: form,
        contentHash: `form-${next}`,
        fileId: null,
        sheets: [],
        rows: [judged],
        counts: countsOf([judged]),
        opens: [],
        findings: [],
      },
      '',
      'entry',
    );
    const row = file.rows[0];
    if (known !== undefined && row !== undefined) {
      const now = resolved(body.kind, values, judged.links);
      openNames(body.kind, now, `Entered in the ${form}`);
      // A form that changes a record says what became of a name as well.
      row.effect = 'changed';
      row.changes = spec.fields.flatMap((field): BookChange[] => {
        const { key } = field;
        const [was, after] = [before[key] ?? null, now[key] ?? null];
        if (isSame(field, was, after) || (figures.length > 0 && key === 'asOf')) return [];
        const at = figures.includes(key) ? ` at ${dayWords(now.asOf ?? '')}` : '';
        return [{ label: `${field.label}${at}`, field: key, before: was, after }];
      });
      if (row.changes.length === 0) row.effect = 'unchanged';
      Object.assign(known, {
        values: now,
        title: titleOf(body.kind, now),
        source: `Entered in the ${form}`,
        updatedAt: TODAY,
      });
      row.status = 'promoted';
    } else if (row !== undefined) promote(row, `Entered in the ${form}`);
    return { status: 201, body: refresh(file) };
  };

  const listOf = (kind: BookKind, params: URLSearchParams): StandInAnswer => {
    const words = (params.get('q') ?? '').toLowerCase().split(/\s+/);
    const limit = Number(params.get('limit') ?? '100');
    const from = Number(params.get('cursor') ?? '0');
    /** The names a record can be found by. */
    const names = ({ title, values }: BookRecord): string =>
      [
        title,
        values.investmentNumber,
        ...bookFieldsOf(kind).map(({ key, type }) => (type === 'name' ? values[key] : '')),
      ]
        .join(' ')
        .toLowerCase();
    const found = of(kind)
      .filter((one) => words.every((word) => names(one).includes(word)))
      .sort((a, b) => a.title.localeCompare(b.title));
    // Every field of the kind, a gap where nothing is on record.
    const items = found.slice(from, from + limit).map((one): BookRecord => ({
      ...one,
      values: Object.fromEntries(
        bookFieldsOf(kind).map(({ key }) => [key, one.values[key] ?? null]),
      ),
    }));
    return {
      status: 200,
      body: { kind, items, nextCursor: from + limit < found.length ? String(from + limit) : null },
    };
  };

  const filesTakenIn = (): StandInAnswer => ({
    status: 200,
    body: {
      items: [...files.values()]
        .filter((file) => file.source === 'book')
        .reverse()
        .map((file) => {
          const count = (status: BookRow['status']): number =>
            file.rows.filter((row) => row.status === status).length;
          return {
            id: file.id,
            source: 'book',
            fileName: file.fileName,
            contentHash: file.contentHash,
            templateSignature: null,
            receivedAt: file.receivedAt,
            receivedBy: file.receivedBy,
            rowCount: file.rows.length,
            status: file.status,
            counts: {
              new: count('new'),
              validated: count('validated'),
              flagged: count('flagged'),
              approved: count('approved'),
              rejected: count('rejected'),
              promoted: count('promoted'),
            },
            fileFindings: [],
            exceptions: 0,
            rowVersion: 1,
          };
        }),
      nextCursor: null,
    },
  });

  const answer: StandInBook['answer'] = (method, url, body) => {
    const { pathname, searchParams } = new URL(url, 'http://stand-in.local');
    const path = pathname.replace(/^\/api\/v1/, '');
    const gate = GATES.find((one) => one.method === method && one.path.test(path));
    const roles = options.roles?.() ?? gate?.roles ?? [];
    if (gate !== undefined && !roles.some((role) => gate.roles.includes(role)))
      return problem(403, `This needs one of: ${gate.roles.join(', ')}`);
    if (method === 'GET' && path === '/intake/files' && searchParams.get('source') === 'book')
      return filesTakenIn();
    if (method === 'POST' && path === '/book/readings') {
      const reading = read(body as BookUploadBody);
      return 'status' in reading ? reading : { status: 200, body: reading };
    }
    if (method === 'POST' && path === '/book/pages') return draw(body as BookPagesBody);
    if (method === 'POST' && path === '/book/files') {
      const upload = body as BookUploadBody;
      const reading = read(upload);
      if ('status' in reading) return reading;
      const taken = stage(reading, JSON.stringify(upload.choices ?? {}));
      if (upload.expected !== undefined) {
        const file = [...files.values()].find(({ id }) => id === taken.id) ?? taken;
        keepTotals(file, upload.expected);
        taken.expected = file.expected;
      }
      return { status: 201, body: taken };
    }
    if (method === 'POST' && path === '/documents') return keep(body as DocumentAddBody);
    if (method === 'POST' && path === '/book/entries') return enter(body as BookEntryBody);
    const one = /^\/book\/files\/([0-9a-f-]+)(\/commands|\/totals)?$/.exec(path);
    if (one !== null) {
      const file = [...files.values()].find((candidate) => candidate.id === one[1]);
      if (file === undefined) return problem(404, 'Not found');
      if (one[2] === '/totals') return keepTotals(file, (body as BookTotalsBody).totals);
      return one[2] === undefined
        ? { status: 200, body: file }
        : command(file, body as BookCommandBody);
    }
    if (method === 'GET' && path === '/book/records')
      return {
        status: 200,
        body: {
          kinds: BOOK_KIND_ORDER.map((kind) => ({ kind, count: of(kind).length })),
        } satisfies BookRecordCounts,
      };
    const kind = /^\/book\/records\/([a-z_]+)$/.exec(path)?.[1];
    if (method === 'GET' && kind !== undefined && kind in BOOK_KIND_SPECS)
      return listOf(kind as BookKind, searchParams);
    return null;
  };

  if (options.empty !== true) {
    const lastQuarter = (row: number): string =>
      `${STAND_IN_FILES.takenIn}, row ${row} of Holdings`;
    for (const name of VEHICLES)
      record('vehicle', { vehicle: name, currency: 'USD' }, 'Entered in the Vehicle form');
    for (const { sponsor, fund } of FUNDS) {
      record('sponsor', { sponsor }, 'Entered in the Sponsor form');
      record('fund', { fund, sponsor }, 'Entered in the Sponsor fund form');
    }
    for (const name of ['Example Pension Reserve', 'Sample Endowment'])
      record('client', { client: name }, 'Entered in the Client form');
    record(
      'deal',
      { name: DEAL, sponsor: FUNDS[1].sponsor, receivedDate: '2026-11-02' },
      'Entered in the Deal form',
    );
    // The one commitment on record: a statement is of a commitment that is there already.
    record(
      'commitment',
      {
        vehicle: VEHICLES[2],
        fund: FUNDS[1].fund,
        sponsor: FUNDS[1].sponsor,
        committed: '25000000',
        currency: 'USD',
      },
      'Entered in the Fund commitment form',
    );
    const taken = stage(
      read({ fileName: STAND_IN_FILES.takenIn, contentBase64: 'AAAA' }) as BookReading,
      '{}',
    );
    command(taken, { command: 'approve' });
    // Two values of June, locked: the second is what the September file would change.
    [0, 1].forEach((i) => {
      const made = record(
        'mark',
        {
          company: companyName(i),
          vehicle: VEHICLES[i] ?? '',
          asOf: '2026-06-30',
          value: String(6_150_000 + i * 1_100_000),
          currency: 'USD',
        },
        lastQuarter(5 + i),
      );
      locked.add(made.id);
    });
    // Twelve of the two hundred cash flows are on record already.
    const flows = read({ fileName: STAND_IN_FILES.flows, contentBase64: 'AAAA' }) as BookReading;
    for (const row of flows.rows.slice(0, 12))
      record('cash_flow', row.values, `flows-january.csv, row ${row.row} of flows-january`);
  }

  return { answer, records: of };
}
