import { D, isCalendarDate, isQuarterEnd } from '@pb/calc';
import type {
  BookChange,
  BookChoices,
  BookCommandBody,
  BookEntryBody,
  BookFile,
  BookFinding,
  BookKind,
  BookLink,
  BookNameChoice,
  BookParty,
  BookReading,
  BookRecord,
  BookRow,
  BookScale,
  BookSheet,
  BookSheetChoice,
  BookUploadBody,
  BookValues,
  ProblemDetails,
} from '@pb/contracts';
import {
  BOOK_KIND_SPECS,
  bookField,
  bookFieldsOf,
  isNearMiss,
  normalizeName,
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
  /** Five sheets: one that needs a date and a currency, one unsure, two left out, a total that disagrees. */
  tracker: 'fund-tracker.xlsx',
  /** Two hundred rows, two of which cannot be read. */
  flows: 'cash-flows.csv',
  /** One value that is locked already and would change. */
  values: 'values-september.csv',
  /** The same content as a file taken in before. */
  takenIn: 'holdings-q2.xlsx',
  /** A workbook with nothing in it to read. */
  charts: 'charts.xlsx',
  /** Two thousand rows. */
  large: 'all-positions.xlsx',
  /** Refused: it cannot be opened. */
  damaged: 'damaged.xlsx',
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
};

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
}

const note = (message: string, severity: BookFinding['severity'] = 'note'): BookFinding => ({
  code: 'about_sheet',
  severity,
  message,
  field: null,
  cell: null,
});

const costOf = (i: number): number => 5_000_000 + i * 750_000;

function holdingsSheet(count: number, named: (i: number) => string): StandInSheet {
  const rows: string[][] = [
    ['Holdings schedule'],
    ['As of September 30, 2026, in USD'],
    [],
    cells(
      'Investment no.|Company|Vehicle|Manager|Fund|Type|Invested on|Cost|Distributions|Fair value|Own. %|MOIC|Desk code',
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
      ...cells(
        'investmentNumber|company|vehicle|sponsor|fund|dealType|entryDate|cost|distributions|value|ownership|statedMultiple',
      ),
      null,
    ],
    fixed: [
      { field: 'asOf', value: '2026-09-30', from: 'the title in A2' },
      { field: 'currency', value: 'USD', from: 'the title in A2' },
    ],
    notRows: { [last + 1]: 'A total', [last + 2]: 'A note under the table' },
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
        i === 5 ? 'Example Lagoon Fund I' : via.fund,
        i === 5 ? 'Example Lagoon Advisers' : via.sponsor,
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
  notRows: { 10: 'A total' },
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

/** What is on record already, as last quarter's schedule states it. */
function lastQuarterSheet(): StandInSheet {
  const sheet = holdingsSheet(3, companyName);
  const rows = sheet.rows.map((line, at) =>
    at < 4 || at > 6
      ? [...line]
      : line.map((cell, c) => (c === 7 ? grouped(earlier(at - 4)) : cell)),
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

const FILES: Readonly<Record<string, () => readonly StandInSheet[]>> = {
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
  [STAND_IN_FILES.takenIn]: () => [lastQuarterSheet()],
  [STAND_IN_FILES.charts]: () => [
    notRead('Summary', 'This sheet holds a chart and no table.'),
    notRead('Notes', 'This sheet holds text and no table.'),
  ],
  [STAND_IN_FILES.large]: () => [
    holdingsSheet(2_000, (i) => `Trial Parcel ${String(i + 1).padStart(4, '0')} Storage`),
  ],
};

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
    case 'flag':
    case 'email':
      return { value: text };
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
const FIGURES: ReadonlySet<string> = new Set(cells('amount|signed|percent|multiple|count|year'));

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
  { method: 'POST', path: /^\/book\/files$/, roles: ['operations'] },
  { method: 'GET', path: /^\/book\/files\/[^/]+$/, roles: ['operations', 'deal_team'] },
  {
    method: 'POST',
    path: /^\/book\/files\/[^/]+\/commands$/,
    roles: ['operations', 'deal_team', 'approver'],
  },
  { method: 'POST', path: /^\/book\/entries$/, roles: ['operations', 'deal_team', 'approver'] },
  {
    method: 'GET',
    path: /^\/book\/records\/[^/]+$/,
    roles: ['operations', 'deal_team', 'approver', 'auditor'],
  },
];

const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');

/** A date in words, as the titles of records give it; any other text as it is. */
const dayWords = (text: string): string => {
  const [, year, month, day] = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text) ?? [];
  return year === undefined ? text : `${MONTHS[Number(month) - 1] ?? ''} ${Number(day)}, ${year}`;
};

export function standInBook(options: StandInOptions = {}): StandInBook {
  let next = 0x1000;
  const newId = (): string => id(next++);
  const held = new Map<BookKind, BookRecord[]>();
  const files = new Map<string, BookFile & { contentHash: string }>();
  /** Ids of the values that are locked. */
  const locked = new Set<string>();
  const of = (kind: BookKind): BookRecord[] => {
    const list = held.get(kind) ?? [];
    held.set(kind, list);
    return list;
  };

  const titleOf = (kind: BookKind, values: BookValues): string => {
    const what = values.company ?? values.fund ?? values.investmentNumber ?? '';
    /** The rest of a title, when the row gives what it says. */
    const and = (words: string, value: string | null | undefined): string =>
      value === null || value === undefined ? '' : `${words}${dayWords(value)}`;
    switch (kind) {
      case 'holding':
        return `${what}${and(' in ', values.vehicle)}`;
      case 'commitment':
        return `${values.vehicle ?? ''}${and(' to ', values.fund)}`;
      case 'client_commitment':
        return `${values.client ?? ''}${and(' to ', values.vehicle)}`;
      case 'cash_flow':
        return `${what}${and(', ', values.date)}`;
      case 'mark':
      case 'statement':
        return `${what}${and(', ', values.asOf)}`;
      case 'quarter':
        return `${what}${and(', quarter to ', values.periodEnd)}`;
      case 'notice':
        return `${what}${and(', due ', values.dueDate)}`;
      case 'vehicle':
      case 'sponsor':
      case 'fund':
      case 'company':
      case 'client':
      case 'contact':
      case 'deal':
      case 'fund_holding':
        return values[kind === 'contact' ? 'fullName' : (SAME_BY[kind][0] ?? '')] ?? '';
    }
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
      known.updatedAt = '2026-12-21T09:30:00.000Z';
      return known;
    }
    const made: BookRecord = {
      id: newId(),
      title: titleOf(kind, values),
      values: { ...values },
      source,
      updatedAt: '2026-12-21T09:30:00.000Z',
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

  const changesOf = (kind: BookKind, values: BookValues, before: BookRecord): BookChange[] =>
    given(values).flatMap(([key, after]): BookChange[] => {
      const field = bookField(kind, key);
      const was = before.values[key] ?? null;
      if (field === undefined || key === 'asOf' || field.party !== undefined) return [];
      const numeric = FIGURES.has(field.type);
      const same = was !== null && (numeric ? D(was).eq(D(after)) : was === after);
      // Last quarter's value stands: the new one is another date's, so there is nothing before it.
      return same ? [] : [{ label: field.label, field: key, before: was, after }];
    });

  const judge = (
    row: Pick<BookRow, 'sheet' | 'row' | 'kind' | 'values'>,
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
          message: `${link.name} is close to ${link.candidates.map((c) => c.name).join(' and ')}. Say whether it is the same.`,
          field: bookFieldsOf(row.kind).find((f) => f.party === link.party)?.key ?? null,
          cell: null,
        });
    const before = onRecord(row.kind, values);
    const changes = before === undefined ? [] : changesOf(row.kind, values, before);
    if (before !== undefined && locked.has(before.id) && changes.some((c) => c.field === 'value'))
      all.push({
        code: 'value_locked',
        severity: 'warning',
        message: 'This value is locked. Changing it takes an approver and a reason.',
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

  const readSheet = (
    sheet: StandInSheet,
    said: BookSheetChoice | undefined,
    names: readonly BookNameChoice[],
  ): { sheet: BookSheet; rows: BookRow[] } => {
    const kind = said?.kind ?? sheet.kind;
    const use = (said?.use ?? sheet.kind !== null) && kind !== null && sheet.rows.length > 0;
    const headerRow = said?.headerRow ?? sheet.headerRow;
    const scale = said?.scale ?? sheet.scale ?? '1';
    const asRead = kind === sheet.kind && headerRow === sheet.headerRow;
    const headings = headerRow === null ? [] : (sheet.rows[headerRow - 1] ?? []);
    const columns = headings.map((heading, at): BookSheet['columns'][number] => {
      const letter = LETTERS.charAt(at);
      const own = asRead ? (sheet.fields[at] ?? null) : kind === null ? null : guess(kind, heading);
      const chosen = said?.columns?.[letter];
      const samples = sheet.rows
        .slice(headerRow ?? 0)
        .map((line) => line[at] ?? '')
        .filter((cell) => cell !== '');
      return {
        letter,
        heading,
        field: chosen === undefined ? own : chosen,
        scale,
        samples: samples.slice(0, 3),
      };
    });
    const skipped: BookSheet['skipped'] = [];
    const rows: BookRow[] = [];
    const has = new Set(columns.map((column) => column.field));
    const fixed = [...(sheet.fixed ?? [])].filter((fact) => !has.has(fact.field));
    for (const [field, value] of Object.entries(said?.fixed ?? {})) {
      const at = fixed.findIndex((fact) => fact.field === field);
      if (at >= 0) fixed.splice(at, 1);
      fixed.push({ field, value, from: 'what you said' });
    }
    const known = new Set([...has, ...fixed.map((fact) => fact.field)]);
    const asked: BookSheet['needs'] = [
      ...(sheet.asks ?? []),
      ...(kind === null
        ? []
        : bookFieldsOf(kind)
            .filter((field) => field.required === true)
            .map((field) => ({
              field: field.key,
              label: field.label,
              reason: `This sheet has no column for ${field.label.toLowerCase()}.`,
            }))),
    ];
    const needs = asked.filter(
      (need, at) =>
        !known.has(need.field) && asked.findIndex((other) => other.field === need.field) === at,
    );
    if (use && headerRow !== null) {
      sheet.rows.slice(headerRow).forEach((line, offset) => {
        const at = headerRow + 1 + offset;
        const text = line.filter((cell) => cell !== '').join(' ');
        if (text === '') return;
        const why = said?.leaveOut?.includes(at) === true ? 'You left it out' : sheet.notRows?.[at];
        if (why !== undefined) {
          skipped.push({ row: at, reason: why, text });
          return;
        }
        const values: BookValues = {};
        const findings: BookFinding[] = [];
        const take = (key: string, cell: string, where: string | null): void => {
          const field = bookField(kind, key);
          if (field === undefined) return;
          const read = readCell(field, cell, scale);
          if ('value' in read) values[key] = read.value;
          else {
            values[key] = null;
            findings.push({
              code: 'not_read',
              severity: 'error',
              message: `${read.problem} Correct it in the file, or leave the row out.`,
              field: key,
              cell: where,
            });
          }
        };
        for (const fact of fixed) take(fact.field, fact.value, null);
        columns.forEach((column, c) => {
          if (column.field !== null) take(column.field, line[c] ?? '', `${column.letter}${at}`);
        });
        for (const need of needs)
          findings.push({
            code: 'needed',
            severity: 'error',
            message: need.reason,
            field: need.field,
            cell: null,
          });
        rows.push(judge({ sheet: sheet.name, row: at, kind, values }, names, findings));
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
          label: field.label,
          stated: figure,
          added,
          agrees: D(figure).eq(added),
        },
      ];
    });
    return {
      rows,
      sheet: {
        name: sheet.name,
        use,
        kind,
        confidence: said?.kind === undefined ? sheet.confidence : 'sure',
        headerRow,
        scale,
        columns,
        fixed: use ? fixed : [],
        needs: use ? needs : [],
        skipped,
        totals,
        findings: use && sheet.kind === null ? [] : [...(sheet.findings ?? [])],
        rowCount: rows.length,
      },
    };
  };

  const countsOf = (rows: readonly BookRow[]): BookReading['counts'] => {
    const counts = { new: 0, changed: 0, unchanged: 0, problem: 0 };
    for (const row of rows) counts[row.effect] += 1;
    return counts;
  };

  const read = (body: BookUploadBody): BookReading | StandInAnswer => {
    if (body.fileName === STAND_IN_FILES.damaged)
      return problem(
        422,
        'This workbook cannot be opened: the file is damaged. Open it in Excel, save a new copy and add that.',
      );
    const sheets = FILES[body.fileName]?.();
    if (sheets === undefined)
      return problem(
        422,
        `This made-up API reads ${Object.keys(FILES).join(', ')} and no other file.`,
      );
    const choices: BookChoices = body.choices ?? {};
    const read = sheets.map((sheet) =>
      readSheet(
        sheet,
        choices.sheets?.find((said) => said.sheet === sheet.name),
        choices.names ?? [],
      ),
    );
    const rows = read.flatMap((one) => one.rows);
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
    const before = [...files.values()].find((file) => file.contentHash === contentHash);
    return {
      fileName: body.fileName,
      contentHash,
      fileId: before?.id ?? null,
      sheets: read.map((one) => one.sheet),
      rows,
      counts: countsOf(rows),
      opens,
      findings:
        body.fileName === STAND_IN_FILES.tracker
          ? [
              note(
                'This workbook takes figures from another workbook. The figures saved in it were read.',
                'warning',
              ),
            ]
          : [],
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
      receivedAt: '2026-12-21T09:15:00.000Z',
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
      duplicate: false,
    };
    refresh(file);
    files.set(source === 'book' ? key : file.id, file);
    return file;
  };

  const promote = (row: BookRow, from: string): void => {
    const values = resolved(row.kind, row.values, row.links);
    openNames(row.kind, values, from);
    const made = record(row.kind, values, from);
    if (row.kind === 'mark') locked.add(made.id);
    row.status = 'promoted';
  };

  const mayUnlock = (): boolean => (options.roles?.() ?? ['approver']).includes('approver');
  const isLockedChange = (row: BookRow): boolean =>
    row.findings.some((finding) => finding.code === 'value_locked');

  const command = (file: BookFile, body: BookCommandBody): StandInAnswer => {
    const chosen = file.rows.filter((row) =>
      body.rowIds === undefined
        ? row.status === 'validated' || (body.command === 'reject' && row.status === 'flagged')
        : body.rowIds.includes(row.id ?? ''),
    );
    if (body.command === 'reject') {
      if (body.reason === undefined)
        return problem(422, 'Say why these rows are turned down.', [
          { path: 'reason', message: 'A reason is needed' },
        ]);
      for (const row of chosen) row.status = 'rejected';
      return { status: 200, body: refresh(file) };
    }
    if (chosen.some(isLockedChange)) {
      if (!mayUnlock())
        return problem(403, 'staging: approve requires one of: approver (a locked value changes)');
      if (body.reason === undefined)
        return problem(422, 'Say why the locked value changes.', [
          { path: 'reason', message: 'A reason is needed' },
        ]);
    }
    for (const row of chosen)
      if (row.status === 'validated')
        promote(row, `${file.fileName}, ${row.sheet}, row ${row.row}`);
    return { status: 200, body: refresh(file) };
  };

  const enter = (body: BookEntryBody): StandInAnswer => {
    const spec = BOOK_KIND_SPECS[body.kind];
    const errors = spec.fields
      .filter((field) => field.required === true && (body.values[field.key] ?? null) === null)
      .map((field) => ({ path: `values.${field.key}`, message: `${field.label} is needed` }));
    for (const group of spec.oneOf ?? [])
      if (group.every((key) => (body.values[key] ?? null) === null))
        errors.push({ path: `values.${group[0] ?? ''}`, message: 'One of these is needed' });
    if (errors.length > 0) return problem(422, 'Some facts are missing.', errors);
    const judged = judge(
      { sheet: 'Form', row: 1, kind: body.kind, values: body.values },
      body.names ?? [],
      [],
    );
    const near = judged.findings.filter((finding) => finding.severity === 'error');
    if (near.length > 0)
      return problem(
        422,
        near[0]?.message ?? '',
        near.map((finding) => ({
          path: `values.${finding.field ?? ''}`,
          message: finding.message,
        })),
      );
    if (isLockedChange(judged)) {
      if (!mayUnlock()) return problem(403, 'A locked value is changed by an approver.');
      if (body.reason === undefined)
        return problem(422, 'Say why the locked value changes.', [
          { path: 'reason', message: 'A reason is needed' },
        ]);
    }
    const known = of(body.kind).find((one) => one.id === body.recordId);
    if (body.recordId !== undefined && known === undefined) return problem(404, 'Not found');
    const file = stage(
      {
        fileName: `${spec.label}: ${judged.title}`,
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
      known.values = { ...body.values };
      known.title = titleOf(body.kind, body.values);
      known.source = 'a form';
      row.status = 'promoted';
    } else if (row !== undefined) promote(row, 'a form');
    return { status: 200, body: refresh(file) };
  };

  const listOf = (kind: BookKind, params: URLSearchParams): StandInAnswer => {
    const q = normalizeName(params.get('q') ?? '');
    const limit = Number(params.get('limit') ?? '100');
    const from = Number(params.get('cursor') ?? '0');
    const found = of(kind).filter((one) => q === '' || normalizeName(one.title).includes(q));
    const items = found.slice(from, from + limit);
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
    if (method === 'POST' && path === '/book/files') {
      const upload = body as BookUploadBody;
      const reading = read(upload);
      return 'status' in reading
        ? reading
        : { status: 200, body: stage(reading, JSON.stringify(upload.choices ?? {})) };
    }
    if (method === 'POST' && path === '/book/entries') return enter(body as BookEntryBody);
    const one = /^\/book\/files\/([0-9a-f-]+)(\/commands)?$/.exec(path);
    if (one !== null) {
      const file = [...files.values()].find((candidate) => candidate.id === one[1]);
      if (file === undefined) return problem(404, 'Not found');
      return one[2] === undefined
        ? { status: 200, body: file }
        : command(file, body as BookCommandBody);
    }
    const kind = /^\/book\/records\/([a-z_]+)$/.exec(path)?.[1];
    if (method === 'GET' && kind !== undefined && kind in BOOK_KIND_SPECS)
      return listOf(kind as BookKind, searchParams);
    return null;
  };

  if (options.empty !== true) {
    const lastQuarter = 'holdings-q2.xlsx, Holdings';
    for (const name of VEHICLES) record('vehicle', { vehicle: name, currency: 'USD' }, 'a form');
    for (const { sponsor, fund } of FUNDS) {
      record('sponsor', { sponsor }, 'a form');
      record('fund', { fund, sponsor }, 'a form');
    }
    for (const name of ['Example Pension Reserve', 'Sample Endowment'])
      record('client', { client: name }, 'a form');
    const taken = stage(
      read({ fileName: STAND_IN_FILES.takenIn, contentBase64: 'AAAA' }) as BookReading,
      '{}',
    );
    for (const row of taken.rows) promote(row, `${lastQuarter}, row ${row.row}`);
    refresh(taken);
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
        `${lastQuarter}, row ${5 + i}`,
      );
      locked.add(made.id);
    });
    // Twelve of the two hundred cash flows are on record already.
    const flows = read({ fileName: STAND_IN_FILES.flows, contentBase64: 'AAAA' }) as BookReading;
    for (const row of flows.rows.slice(0, 12))
      record('cash_flow', row.values, `a file of January, row ${row.row}`);
  }

  return { answer, records: of };
}
