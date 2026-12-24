import type {
  BookChange,
  BookChoices,
  BookColumn,
  BookCommandBody,
  BookCounts,
  BookEffect,
  BookFile,
  BookFinding,
  BookKind,
  BookLink,
  BookParty,
  BookReading,
  BookRecord,
  BookRow,
  BookScale,
  BookSheet,
  IntakeCounts,
} from '@pb/contracts';
import { DECIMAL_PATTERN, mayRecordKind } from '@pb/contracts';
import { D } from '@pb/calc';
import {
  BOOK_KIND_ORDER,
  BOOK_KIND_SPECS,
  SECOND_WAY,
  bookField,
  bookFieldsOf,
  countryNameOf,
  countsOf,
  isLaidOut,
  valueKindOf,
  pageOfRow,
} from '@pb/validation';
import type { BookField } from '@pb/validation';
import type { Tone } from '../../components/ui.js';
import { dayOf } from '../../lib/day.js';
import {
  formatDate,
  formatUsdExact,
  groupThousands,
  joinList,
  labelOf,
  lowerFirst,
  MISSING,
  upperFirst,
} from '../../lib/format.js';
import type { FileColumn } from '../../lib/table-file.js';
import { mayUse, routeRoles } from '../pipeline/pipeline.js';
import { answersTo, isAboutTotals, listAsked, mayBeEmpty } from './answers.js';
import { asTyped } from './form-values.js';

/*
 * What the pages of the team's own files and records say, worked out from the answers of the API
 * (decision 0041, D6 and D7). Pure: nothing here reads the network, the clock or the page.
 */

/* ---- Who may do what ---- */

/** The roles a route of the book admits: the contract's own list, or the one it is being built to. */
const rolesOf = (method: string, path: string, planned: readonly string[]): readonly string[] => {
  const listed = routeRoles(method, path);
  return listed.length === 0 ? planned : listed;
};

export const BOOK_ROLES = {
  /** Read a file and compare it with the record. */
  read: rolesOf('POST', '/book/readings', ['operations', 'deal_team']),
  /** Take a file in. */
  take: rolesOf('POST', '/book/files', ['operations']),
  /** Open a file taken in. */
  open: rolesOf('GET', '/book/files/{id}', ['operations', 'deal_team', 'approver', 'auditor']),
  /** See which files were taken in. */
  list: rolesOf('GET', '/intake/files', ['operations', 'deal_team', 'approver', 'auditor']),
  /** Add the rows of a file taken in to the book, or turn them down. */
  decide: rolesOf('POST', '/book/files/{id}/commands', ['operations', 'deal_team', 'approver']),
  /** Say what totals of a file taken in should be. */
  total: rolesOf('POST', '/book/files/{id}/totals', ['operations', 'deal_team', 'approver']),
  /** Add or change one record in a form. */
  enter: rolesOf('POST', '/book/entries', ['operations', 'deal_team', 'approver']),
  /** See what is on record. */
  records: rolesOf('GET', '/book/records/{kind}', [
    'operations',
    'deal_team',
    'approver',
    'auditor',
  ]),
  /** Turn down a row that was never settled (docs/18 section 2). */
  turnDownUnsettled: ['operations'],
  /** Change a value that is locked (decision 0041, D9). */
  unlock: ['approver'],
} as const;

export const canUse = (roles: readonly string[], what: keyof typeof BOOK_ROLES): boolean =>
  mayUse(roles, BOOK_ROLES[what]);

/** Whether a form for a record of the kind is there for these roles: a base case is the deal team's. */
export const mayEnterKind = (roles: readonly string[], kind: BookKind): boolean =>
  canUse(roles, 'enter') && mayRecordKind(kind, roles);

/* ---- Words ---- */

export { lowerFirst };

/** A count as a person reads it: 2,000. */
export const count = (n: number): string => groupThousands(String(n));

/** A sentence with its period, whether it came with one or not. */
export function sentence(text: string): string {
  const words = text.trim();
  return words === '' || /[.!?]$/.test(words) ? words : `${words}.`;
}

/** "1 row", "2,000 rows". */
export const rowsText = (n: number): string => `${count(n)} ${n === 1 ? 'row' : 'rows'}`;
export const paymentsText = (n: number): string =>
  `${count(n)} ${n === 1 ? 'payment' : 'payments'}`;

/**
 * A payment that an answer about a sheet's totals made (decision 0041, D23). It has the sheet and
 * the row of its holding, and no line of its own in the file.
 */
export const isFromAnswer = ({ kind, findings }: Pick<BookRow, 'kind' | 'findings'>): boolean =>
  kind === 'cash_flow' && findings.some(({ code }) => code === 'from_answer');

/** What the records of a kind are counted as, where that is not what the kind is called. */
const COUNTED: Partial<Record<BookKind, readonly [string, string]>> = {
  commitment_plan: ['planned year', 'planned years'],
};

/** "1 holding", "3 fund commitments", in the middle of a sentence. */
export function countOf(kind: BookKind, n: number): string {
  const { label, plural: many } = BOOK_KIND_SPECS[kind];
  const [one, several] = COUNTED[kind] ?? [lowerFirst(label), lowerFirst(many)];
  return `${count(n)} ${n === 1 ? one : several}`;
}

/** What a file of one kind is called; a kind not listed is called by its plural. */
const FILE_WORDS: Partial<Record<BookKind, string>> = {
  holding: 'Holdings schedule',
  quarter: 'Quarterly company figures',
  deal: 'Pipeline',
  client: 'Client list',
  sponsor: 'Sponsor list',
  contact: 'Contact list',
  fund: 'List of sponsor funds',
  company: 'Company list',
  vehicle: 'Vehicle list',
};

export const fileWord = (kind: BookKind): string =>
  FILE_WORDS[kind] ?? BOOK_KIND_SPECS[kind].plural;

/**
 * A PDF. Its figures are read one by one from the words they stand in, so a paper has no headings,
 * no column letters and no cells to speak of.
 */
export const isPaper = ({ fileName }: Pick<BookReading, 'fileName'>): boolean =>
  /\.pdf$/i.test(fileName);

/**
 * Whether a sheet was read by the words beside its figures, as a paper is: one of a PDF, or one of
 * a workbook that is laid out as a page (decision 0041, D41). Its figures go by what they are
 * called, and each stands in a place of its own.
 */
export const isReadByWords = (paper: boolean, sheet: BookSheet | undefined): boolean =>
  paper || (sheet !== undefined && isLaidOut(sheet));

/** Whether all a file gives was read so: a PDF, or a workbook of statements laid out as pages. */
export const givesPapers = (file: Pick<BookReading, 'fileName' | 'sheets'>): boolean => {
  const read = file.sheets.filter((sheet) => sheet.use && sheet.rowCount > 0);
  return isPaper(file) || (read.length > 0 && read.every(isLaidOut));
};

/** What a paper can be, one and several, in the words such a document goes by. */
const PAPER_WORDS: Partial<Record<BookKind, readonly [string, string]>> = {
  statement: ['Capital account statement', 'capital account statements'],
  notice: ['Capital call or distribution notice', 'capital call or distribution notices'],
  quarter: ['Quarterly report of a company', 'quarterly reports of companies'],
  fund_holding: ['Quarterly report of a fund', 'quarterly reports of funds'],
};

/** The kinds a PDF is read as. */
export const PAPER_KINDS: readonly BookKind[] = BOOK_KIND_ORDER.filter(
  (kind) => PAPER_WORDS[kind] !== undefined,
);
export const paperWord = (kind: BookKind): string =>
  PAPER_WORDS[kind]?.[0] ?? BOOK_KIND_SPECS[kind].label;
/** Several of them, as a heading says it: "Capital account statements". */
export const papersWord = (kind: BookKind): string =>
  upperFirst(PAPER_WORDS[kind]?.[1] ?? BOOK_KIND_SPECS[kind].plural);

/** The records a row can name, one and several. */
const PARTY_WORDS: Readonly<Record<BookParty, readonly [string, string]>> = {
  vehicle: ['vehicle', 'vehicles'],
  sponsor: ['sponsor', 'sponsors'],
  fund: ['sponsor fund', 'sponsor funds'],
  company: ['company', 'companies'],
  client: ['client', 'clients'],
  investment: ['investment', 'investments'],
  commitment: ['commitment', 'commitments'],
};

export const partyWord = (party: BookParty): string => PARTY_WORDS[party][0];
export const partyCount = (party: BookParty, n: number): string =>
  `${count(n)} ${PARTY_WORDS[party][n === 1 ? 0 : 1]}`;

export const SCALE_WORDS: Readonly<Record<BookScale, string>> = {
  '1': 'As written',
  '1000': 'In thousands',
  '1000000': 'In millions',
};

/** What taking a row in would do, as a word with a dot; a problem says what it needs of a person. */
export const EFFECT_WORDS: Readonly<Record<BookEffect, string>> = {
  new: 'New',
  changed: 'Changed',
  problem: 'To settle',
  unchanged: 'On record',
};

export const EFFECT_TONES: Readonly<Record<BookEffect, Tone>> = {
  new: 'brand',
  changed: 'watch',
  problem: 'bad',
  unchanged: 'neutral',
};

/** Where a row of a file taken in stands. */
export type Standing = 'added' | 'on_record' | 'waiting' | 'to_settle' | 'turned_down';

/** A row that says what is on record already adds nothing, whether it was approved with the rest or waits. */
export function standingOf(row: Pick<BookRow, 'status' | 'effect'>): Standing {
  if (row.status === 'rejected') return 'turned_down';
  if (row.status === 'flagged') return 'to_settle';
  if (row.effect === 'unchanged') return 'on_record';
  return row.status === 'promoted' ? 'added' : 'waiting';
}

export const STANDING_WORDS: Readonly<Record<Standing, string>> = {
  added: 'Added',
  on_record: 'On record',
  waiting: 'Waiting',
  to_settle: 'To settle',
  turned_down: 'Turned down',
};

export const STANDING_TONES: Readonly<Record<Standing, Tone>> = {
  added: 'good',
  on_record: 'neutral',
  waiting: 'watch',
  to_settle: 'bad',
  turned_down: 'neutral',
};

/** "38 new, 3 changed, 1 to settle": what there is, and never a zero. */
export function countsWords(counts: BookCounts): string {
  const parts = [
    counts.new > 0 ? `${count(counts.new)} new` : '',
    counts.changed > 0 ? `${count(counts.changed)} changed` : '',
    counts.unchanged > 0 ? `${count(counts.unchanged)} already on record` : '',
    counts.problem > 0 ? `${count(counts.problem)} to settle` : '',
  ].filter((part) => part !== '');
  return parts.join(', ');
}

/** The kinds a reading holds rows of, in the order its sheets have. */
export function kindsIn(sheets: readonly BookSheet[]): BookKind[] {
  const kinds: BookKind[] = [];
  for (const sheet of sheets)
    if (sheet.use && sheet.kind !== null && sheet.rowCount > 0 && !kinds.includes(sheet.kind))
      kinds.push(sheet.kind);
  return kinds;
}

/** "Holdings schedule", or "Fund commitments, cash flows and 2 more kinds". */
export function whatItIs(sheets: readonly BookSheet[]): string {
  const [first, ...rest] = kindsIn(sheets);
  if (first === undefined) return 'Nothing to add';
  if (rest.length === 0) return fileWord(first);
  const words = rest.map((kind) => lowerFirst(BOOK_KIND_SPECS[kind].plural));
  const named = [BOOK_KIND_SPECS[first].plural, ...words];
  return named.length <= 3
    ? joinList(named)
    : joinList([...named.slice(0, 2), `${named.length - 2} more kinds`]);
}

/** "Capital account statement", or "2 capital account statements": what the papers of a file are. */
function whatPapersAre(sheets: readonly BookSheet[]): string {
  const kinds = kindsIn(sheets);
  const read = sheets.filter((sheet) => sheet.use && sheet.rowCount > 0);
  // The accounts of a paper are readings of one paper.
  const papersOf = (kind: BookKind): number => {
    const of = read
      .filter((sheet) => sheet.kind === kind)
      .map(({ account }) => account?.of ?? null);
    return of.filter((paper) => paper === null).length + new Set(of.filter(Boolean)).size;
  };
  const [only, ...more] = kinds;
  if (only === undefined) return 'Nothing to add';
  if (more.length === 0 && papersOf(only) === 1) return paperWord(only);
  return joinList(
    kinds.map((kind) => {
      const n = papersOf(kind);
      const many = PAPER_WORDS[kind]?.[1] ?? BOOK_KIND_SPECS[kind].plural;
      return `${count(n)} ${lowerFirst(n === 1 ? paperWord(kind) : many)}`;
    }),
  );
}

/**
 * Why a file gave no row at all, when the reading says so: the page's own sentence then. Rows that
 * are read and kept from this reader are such a reason too, and no fault of the file.
 */
export const whyNoRows = (
  reading: Pick<BookReading, 'rows' | 'findings'>,
): BookFinding | undefined =>
  reading.rows.length > 0
    ? undefined
    : (reading.findings.find((finding) => finding.severity === 'error') ??
      reading.findings.find((finding) => finding.code === 'rows_not_shown'));

/** "Holdings schedule, 42 rows", or "Capital account statement": what a file is and what it holds. */
export function whatAndHowMany(file: Pick<BookReading, 'fileName' | 'sheets' | 'rows'>): string {
  const { sheets, rows } = file;
  if (!givesPapers(file)) {
    const made = rows.filter(isFromAnswer).length;
    const besides = made === 0 ? '' : ` and ${paymentsText(made)} from an answer`;
    return `${whatItIs(sheets)}, ${rowsText(rows.length - made)}${besides}`;
  }
  const read = sheets.filter((sheet) => sheet.use && sheet.rowCount > 0);
  const accounts = read.filter((sheet) => sheet.account !== undefined).length;
  const whose = accounts > 1 ? ` for ${count(accounts)} accounts` : '';
  // A paper is one record, unless it lists several: its rows are said only then.
  const many = rows.length === read.length ? '' : `, ${rowsText(rows.length)}`;
  return `${whatPapersAre(sheets)}${whose}${many}`;
}

/** "Holdings schedule, 42 rows: 38 new, 3 changed, 1 to settle.", "Capital account statement: 1 new." */
export function readingSentence(
  reading: Pick<BookReading, 'fileName' | 'sheets' | 'rows' | 'counts' | 'findings'>,
): string {
  const { sheets, counts } = reading;
  const n = reading.rows.length;
  if (n === 0) {
    const why = whyNoRows(reading);
    const unknown = sheets.find(isUnknown);
    // A sheet that waits for its answer gives rows yet; a file with too many of them does not.
    if (why?.code !== 'too_many_rows' && unknown !== undefined)
      return (
        (isPaper(reading) ? unknown.findings[0]?.message : undefined) ??
        'Say what its rows are, and they are read.'
      );
    return why?.message ?? 'No row of this file could be read as a record.';
  }
  const said =
    counts.unchanged === n
      ? `${n === 1 ? 'it is' : 'all of them are'} on record already`
      : countsWords(counts);
  return `${whatAndHowMany(reading)}: ${said}.`;
}

/** How many more rows are in the book after a command than before it: told by the answer, not the request. */
export function addedSince(
  before: readonly Pick<BookRow, 'status' | 'effect'>[],
  after: readonly Pick<BookRow, 'status' | 'effect'>[],
): number {
  const added = (rows: typeof before): number =>
    rows.filter((row) => standingOf(row) === 'added').length;
  return added(after) - added(before);
}

/** What adding did, from how many rows are in the book for it. */
export const addedWords = (n: number): string =>
  n === 0 ? 'Nothing was added.' : `${rowsText(n)} added to the book.`;

/** What became of the rows of a file taken in: "41 added, 1 to settle". */
export function takenWords(rows: readonly Pick<BookRow, 'status' | 'effect'>[]): string {
  const many = { added: 0, on_record: 0, waiting: 0, to_settle: 0, turned_down: 0 };
  for (const row of rows) many[standingOf(row)] += 1;
  const parts = [
    many.added > 0 ? `${count(many.added)} added` : '',
    many.on_record > 0 ? `${count(many.on_record)} already on record` : '',
    many.waiting > 0 ? `${count(many.waiting)} waiting` : '',
    many.to_settle > 0 ? `${count(many.to_settle)} to settle` : '',
    many.turned_down > 0 ? `${count(many.turned_down)} turned down` : '',
  ].filter((part) => part !== '');
  return parts.length === 0 ? 'No rows' : parts.join(', ');
}

/** "Holdings schedule, 42 rows: 41 added, 1 to settle. Taken in Dec 21, 2026 by Operations One." */
export function fileSentence(file: BookFile): string {
  const day = formatDate(dayOf(file.receivedAt));
  const by = `${day}${file.receivedBy === null ? '' : ` by ${file.receivedBy}`}`;
  const [first] = file.rows;
  if (file.source === 'entry')
    return `${first === undefined ? 'A record' : BOOK_KIND_SPECS[first.kind].label} entered in a form ${by}.`;
  return `${whatAndHowMany(file)}: ${takenWords(file.rows)}. Taken in ${by}.`;
}

/** How many rows a file taken in has, and how many stand where. */
export interface FileStanding {
  rowCount: number;
  counts: IntakeCounts;
}

export const standingOfFile = (rows: readonly Pick<BookRow, 'status'>[]): FileStanding => ({
  rowCount: rows.length,
  counts: countsOf(rows.map((row) => row.status)),
});

/** Rows of a file that nobody has decided on yet. */
const undecided = (counts: IntakeCounts): number => counts.new + counts.validated + counts.approved;

/**
 * Where a file stands, from the counts of the list alone. They cannot tell a row that was on
 * record already from one that waits or one that was added, so no number is said for either.
 */
export function leftWords(counts: IntakeCounts): { words: string; tone: Tone } {
  const { flagged, promoted, rejected } = counts;
  const waits = undecided(counts) > 0;
  const added = promoted > 0 ? (waits ? 'Partly added' : 'Added') : waits ? 'Not added yet' : '';
  if (waits || flagged > 0) {
    const toSettle = flagged > 0 ? `${count(flagged)} to settle` : '';
    return { words: [added, toSettle].filter((part) => part !== '').join(', '), tone: 'watch' };
  }
  if (promoted === 0) return { words: rejected > 0 ? 'Turned down' : 'No rows', tone: 'neutral' };
  return {
    words: rejected > 0 ? `${added}, ${count(rejected)} turned down` : added,
    tone: 'good',
  };
}

/** Said of a file with rows that wait for someone to add them, or null when it has none. */
export function notInBook({ rowCount, counts }: FileStanding): string | null {
  if (undecided(counts) === 0) return null;
  if (rowCount === 1) return 'It is not in the book until someone adds it.';
  return `${counts.promoted > 0 ? 'Some of its' : 'Its'} rows are not in the book until someone adds them.`;
}

/* ---- Values as a person reads them ---- */

/**
 * An amount in full in its own currency, with cents where it has some: it is read beside the cell
 * it came from, where a rounded million would hide a slip (docs/06 section 3). A figure with no
 * currency carries no sign, since none is known.
 */
export function amountText(value: string, currency: string | null, cents = false): string {
  if (!DECIMAL_PATTERN.test(value)) return value;
  const exact = formatUsdExact(value);
  const text = !cents && exact.endsWith('.00') ? exact.slice(0, -3) : exact;
  if (currency === 'USD') return text;
  return text.replace('$', currency === null ? '' : `${currency} `);
}

/** A field as far as its values are worded by it. */
type Worded = Pick<BookField, 'type' | 'counts'>;

const isAmount = (field: Worded | undefined): boolean =>
  field?.type === 'amount' || field?.type === 'signed';

/** At least `places` decimals, and every further digit the figure has. */
function withPlaces(value: string, places: number): string {
  const figure = D(value);
  return figure.toFixed(Math.max(places, figure.decimalPlaces()));
}

/** One value as a person reads it. Text that is not what its field holds is shown as it came. */
export function valueText(
  field: Worded | undefined,
  value: string | null | undefined,
  currency: string | null,
): string {
  if (value === null || value === undefined || value === '') return MISSING;
  switch (field?.type) {
    case 'amount':
    case 'signed':
      return amountText(value, currency);
    case 'percent':
      return DECIMAL_PATTERN.test(value)
        ? `${withPlaces(D(value).times(100).toFixed(), 1)}%`
        : value;
    case 'multiple':
      return DECIMAL_PATTERN.test(value) ? `${withPlaces(value, 2)}x` : value;
    case 'quantity': {
      if (!DECIMAL_PATTERN.test(value)) return value;
      const text = asTyped(field, value);
      if (field.counts !== 'price' || currency === null) return text;
      return currency === 'USD' ? `$${text}` : `${currency} ${text}`;
    }
    case 'date':
    case 'quarter_end': {
      const date = formatDate(value);
      return date === MISSING ? value : date;
    }
    case 'term':
      return labelOf(value);
    case 'country':
      return countryNameOf(value);
    case 'flag':
      return value === 'true' ? 'Yes' : value === 'false' ? 'No' : value;
    case 'text':
    case 'name':
    case 'count':
    case 'year':
    case 'currency':
    case 'email':
    case undefined:
      return value;
  }
}

export const currencyOf = (row: Pick<BookRow, 'values'>): string | null =>
  row.values.currency ?? null;

/** What a change was and is, two amounts to the same places so that they compare. */
export function changeText(
  change: BookChange,
  row: Pick<BookRow, 'kind' | 'values'>,
): { before: string; after: string } {
  const field = bookField(row.kind, change.field);
  const currency = currencyOf(row);
  const { before, after } = change;
  const given = [before, after].filter((v): v is string => v !== null);
  if (isAmount(field) && given.every((v) => DECIMAL_PATTERN.test(v))) {
    const cents = given.some((v) => !formatUsdExact(v).endsWith('.00'));
    const text = (v: string | null): string =>
      v === null ? MISSING : amountText(v, currency, cents);
    return { before: text(before), after: text(after) };
  }
  return { before: valueText(field, before, currency), after: valueText(field, after, currency) };
}

/** "Cost at Sep 30, 2026 from $10,000,000 to $12,000,000": a change within a sentence. */
export function changeWords(change: BookChange, row: Pick<BookRow, 'kind' | 'values'>): string {
  const { before, after } = changeText(change, row);
  const from = change.before === null ? 'no value' : before;
  return `${change.label} from ${from} to ${change.after === null ? 'no value' : after}`;
}

/** What a row of each kind is told by: the figures and dates a person looks for first, a column each. */
export const TOLD_BY: Readonly<Record<BookKind, readonly string[]>> = {
  holding: ['asOf', 'cost', 'paidIn', 'distributions', 'value'],
  commitment: ['committed', 'paidIn', 'value', 'asOf'],
  cash_flow: [
    'date',
    'flowType',
    'amount',
    'contribution',
    'distribution',
    'recallable',
    'fee',
    'expense',
  ],
  quarter: ['periodEnd', 'revenueLtm', 'ebitdaLtm', 'netDebt'],
  mark: ['asOf', 'value', 'method'],
  statement: ['asOf', 'paidIn', 'distributions', 'value'],
  notice: ['noticeType', 'dueDate', 'amount'],
  vehicle: ['vehicleType', 'vintage', 'termEnd'],
  sponsor: ['tier', 'geography'],
  fund: ['sponsor', 'vintage', 'strategy', 'managementFee', 'termEnd'],
  company: ['sector', 'geography', 'headOfficeCity'],
  client: [],
  client_commitment: ['committed', 'commitmentDate'],
  contact: ['title', 'sponsor', 'email'],
  deal: ['sponsor', 'dealType', 'stage', 'targetCommitment'],
  fund_holding: ['fund', 'sector', 'asOf', 'cost', 'value', 'ownership'],
  base_case: ['caseDate', 'plannedExit', 'exitMultiple', 'moic', 'irr'],
  base_case_year: ['periodEnd', 'revenueLtm', 'ebitdaLtm', 'netDebt', 'caseDate'],
  commitment_plan: ['year', 'planned'],
  security: ['securityClass', 'securityType', 'sharesHeld', 'cost', 'costPerShare'],
  security_right: ['securityClass', 'rightType', 'summary'],
};

/** The columns of a list of a kind: what the kind is told by, each only where something stands in it. */
export const toldColumns = (kind: BookKind, hasOne: (key: string) => boolean): BookField[] =>
  TOLD_BY[kind].flatMap((key) => {
    const field = hasOne(key) ? bookField(kind, key) : undefined;
    return field === undefined ? [] : [field];
  });

/** The columns of a list of a kind as a file has them, with the currency beside the amounts. */
export function recordColumns(
  kind: BookKind,
  records: readonly BookRecord[],
): FileColumn<BookRecord>[] {
  const isUsed = (key: string): boolean =>
    records.some(({ values }) => typeof values[key] === 'string');
  return [
    [BOOK_KIND_SPECS[kind].label, 'text', (record) => record.title],
    ...(isUsed('currency')
      ? [['Currency', 'text', (record: BookRecord) => record.values.currency] as const]
      : []),
    ...toldColumns(kind, isUsed)
      .filter(({ key }) => key !== 'currency')
      .map((field): FileColumn<BookRecord> => {
        const as = valueKindOf(field);
        return as === 'text'
          ? [field.label, as, ({ values }) => valueText(field, values[field.key], null)]
          : [field.label, as, ({ values }) => values[field.key]];
      }),
    ['Came from', 'text', (record) => record.source],
    ['Last changed', 'day', ({ updatedAt }) => updatedAt && dayOf(updatedAt)],
  ];
}

/** A figure, which stands at the right of its column. */
export const isFigure = (field: Pick<BookField, 'type'>): boolean =>
  ['amount', 'signed', 'percent', 'multiple', 'quantity', 'count'].includes(field.type);

/**
 * The fields a form, a list or a sheet of these records has a place for. The second way to write a
 * flow stands only where a record uses it.
 */
export const fieldsUsed = (
  kind: BookKind,
  records: readonly Pick<BookRecord, 'values'>[],
): BookField[] =>
  bookFieldsOf(kind).filter(
    ({ key }) =>
      SECOND_WAY[kind]?.includes(key) !== true ||
      records.some(({ values }) => (values[key] ?? null) !== null),
  );

/* ---- Where a value stands in the file ---- */

export const sheetOf = (
  sheets: readonly BookSheet[],
  row: Pick<BookRow, 'sheet'>,
): BookSheet | undefined => sheets.find((sheet) => sheet.name === row.sheet);

export const columnOf = (sheet: BookSheet | undefined, field: string): BookColumn | undefined =>
  sheet?.columns.find((column) => column.field === field);

/**
 * "F12": the cell the row names for the value, or the one under its column in the row's own line.
 * Null for a value given once for the whole sheet or typed in a form.
 */
export function cellOf(
  sheet: BookSheet | undefined,
  row: Pick<BookRow, 'row' | 'cells'>,
  field: string,
): string | null {
  const own = row.cells?.[field]?.cell;
  if (typeof own === 'string') return own;
  const column = columnOf(sheet, field);
  return column === undefined ? null : (column.cell ?? `${column.letter}${row.row}`);
}

/** The words of a paper a value was read from, or null for one that stands in no figure. */
export function wordsOnPaper(sheet: BookSheet | undefined, field: string): string | null {
  const figures = sheet?.columns.filter((column) => column.field === field) ?? [];
  if (figures.length === 0) return null;
  // Two figures of one field are added up: a person checks the sum against both.
  return figures.map(({ heading, samples }) => samples[0] ?? heading.trim()).join('; ');
}

/** How a value came from a page by a person's hand, or null for one that was read there. */
export const byHand = (pointed: boolean | undefined, words: string | null): string | null =>
  pointed !== true ? null : words === null ? 'Typed from the page' : 'Pointed at on the page';

/**
 * The words a value of a row was read from on its paper, and the page they stand on; or, where a
 * person gave it from the page, how (decision 0041, D41).
 */
export function placeOnPaper(
  sheet: BookSheet | undefined,
  row: Pick<BookRow, 'cells'>,
  field: string,
): { page: number | null; words: string | null; hand: string | null } {
  const own = row.cells?.[field];
  const page = own?.page ?? columnOf(sheet, field)?.page ?? null;
  const hand = byHand(own?.pointed, own?.words ?? null);
  // What was typed has no words on the paper: the page alone says where to look.
  if (hand !== null) return { page, words: own?.words ?? hand, hand };
  return { page, words: own?.words ?? wordsOnPaper(sheet, field) ?? own?.column ?? null, hand };
}

/** The page of a paper that the figures of a row stand on; null for a row of a sheet. */
export const pageOfFigures = ({
  kind,
  cells = {},
}: Pick<BookRow, 'kind' | 'cells'>): number | null =>
  pageOfRow(
    kind,
    Object.entries(cells).map(([field, { page }]) => [field, page] as const),
  );

/** What a paper gives besides, which the book has no field for, in the reader's own words. */
export const isUnplaced = ({ code }: Pick<BookFinding, 'code'>): boolean => code === 'no_field';

/**
 * Whether a second figure of a paper with this field is added to the first. The lines of a period
 * are, such as two of fees; a balance is one figure, and a second takes its place.
 */
export const addsUp = (paper: boolean, field: string | null): boolean =>
  paper && field?.endsWith('InPeriod') === true;

/** Where a fact of a sheet came from, within a sentence. The reader of papers says "you". */
export const factFrom = ({ from }: BookSheet['fixed'][number]): string =>
  from === 'you' ? 'your answer' : from;

/** Where a value that has no cell of its own came from: "The title in A2". */
export function fixedFrom(sheet: BookSheet | undefined, field: string): string | null {
  const fact = sheet?.fixed.find((one) => one.field === field);
  if (fact === undefined) return null;
  const from = factFrom(fact);
  return from.charAt(0).toUpperCase() + from.slice(1);
}

/**
 * What a column goes by for a person: its letter, or the cell of a figure on a sheet that is laid
 * out as a page. What is said of it still goes by its letter.
 */
export const columnName = ({ letter, cell }: Pick<BookColumn, 'letter' | 'cell'>): string =>
  cell ?? letter;

/** On a page that has a label and its value on each row, the place of a label is its own cell: "A7". */
const isLabelCell = (letter: string): boolean => /\d$/.test(letter);

/** The words for the place of a column: "column B", or "cell A7" for a label on a page of labels. */
export const columnPlace = (letter: string): string =>
  `${isLabelCell(letter) ? 'cell' : 'column'} ${letter}`;

/** What the reader says of a column: findings on the cell of its heading ("H4"), not on a figure under it. */
export const columnFindings = (sheet: BookSheet, letter: string): BookFinding[] =>
  sheet.findings.filter(({ cell }) => {
    if (isLabelCell(letter)) return cell === letter;
    const row = cell?.startsWith(letter) === true ? cell.slice(letter.length) : '';
    return /^\d+$/.test(row) && Number(row) <= (sheet.headerRow ?? 0);
  });

type StatedTotal = BookSheet['totals'][number];

/** What the reader says of a total: that rounding explains the difference, or that nothing does. */
export const totalFinding = (sheet: BookSheet, total: StatedTotal): BookFinding | undefined =>
  sheet.findings.find(
    ({ code, field, cell }) =>
      code.startsWith('total_') &&
      field === total.field &&
      cell?.replace(/^[A-Z]+/, '') === String(total.row),
  );

/** What the reader says of a sheet that is not about one of its columns or totals. */
export const sheetFindings = (sheet: BookSheet): BookFinding[] => {
  const elsewhere = new Set([
    ...sheet.columns.flatMap((column) => columnFindings(sheet, columnName(column))),
    ...sheet.totals.map((total) => totalFinding(sheet, total)),
  ]);
  return sheet.findings.filter((finding) => !elsewhere.has(finding));
};

/** The currency every amount of a sheet is in, when the sheet has one for all of them. */
export const sheetCurrency = (sheet: BookSheet): string | null =>
  sheet.fixed.find((fact) => fact.field === 'currency')?.value ?? null;

/** A total its rows do not add up to, when nothing the reader found explains it. */
export const isApart = (sheet: BookSheet, total: StatedTotal): boolean =>
  !total.agrees && totalFinding(sheet, total)?.severity !== 'note';

/** Totals a file states that its rows do not add up to: a row was missed, or the file is wrong. */
export const totalsApart = (sheets: readonly BookSheet[]): number =>
  sheets
    .filter((sheet) => sheet.use)
    .flatMap((sheet) => sheet.totals.filter((total) => isApart(sheet, total))).length;

/** Stretches of rows named one by one before the rest are only counted. */
const MOST_SPANS = 6;

/** Row numbers as a person says them: "row 4", "rows 4, 7 to 12 and 20", "rows 3, 5, 7, 9, 11, 13 and 40 more". */
export function rowsNamed(rows: readonly number[]): string {
  const runs: [number, number][] = [];
  for (const row of [...rows].sort((a, b) => a - b)) {
    const run = runs[runs.length - 1];
    if (run !== undefined && row <= run[1] + 1) run[1] = row;
    else runs.push([row, row]);
  }
  const shown = runs.length > MOST_SPANS + 1 ? runs.slice(0, MOST_SPANS) : runs;
  const words = shown.flatMap(([from, to]) =>
    to - from < 2 ? [...new Set([from, to])].map(count) : [`${count(from)} to ${count(to)}`],
  );
  const named = shown.reduce((sum, [from, to]) => sum + to - from + 1, 0);
  const more = rows.length - named;
  return `${rows.length === 1 ? 'row' : 'rows'} ${joinList(more > 0 ? [...words, `${count(more)} more`] : words)}`;
}

/* ---- What is asked of the person ---- */

export interface NeedItem {
  is: 'need';
  key: string;
  sheet: string;
  field: string;
  label: string;
  reason: string;
  /** Set when the question is what this column holds, and not what the sheet does not say. */
  column?: string;
  /** What the rows that do give it say, when that is one thing: the others may share it. */
  same?: string;
  /** The rows it is about, when it is not about all of them. */
  rows?: number[] | undefined;
}

/** What a sheet needs of the person: what the reading asks, and what these pages ask of a column. */
export type SheetNeed = BookSheet['needs'][number] & Pick<NeedItem, 'column'>;

/** Adds what the page itself asks of a sheet to what its reading asks. */
export function withNeeds(
  reading: BookReading,
  asks: (sheet: BookSheet) => SheetNeed[],
): BookReading {
  return {
    ...reading,
    sheets: reading.sheets.map((sheet) => {
      const more = asks(sheet);
      return more.length === 0 ? sheet : { ...sheet, needs: [...sheet.needs, ...more] };
    }),
  };
}

/** A cell the reading names, by its column: "F12". The page of a paper is no cell. */
const letterOf = (cell: string | null): string | undefined => /^([A-Z]+)\d+$/.exec(cell ?? '')?.[1];

/** From this many cells on that do not fit, a column is asked about; fewer are corrected one by one. */
const MISREAD_FROM = 2;

/**
 * Adds a question to a sheet for each column that was read as something most of its cells are not.
 * The heading was misread then, and correcting two hundred rows in the file would mend nothing:
 * one answer does, and the rows wait for it as they wait for any other fact.
 */
export function withMisreadColumns(reading: BookReading): BookReading {
  const misfits = new Map<string, { first: string; cells: Set<string> }>();
  const keyOf = (sheet: string, letter: string): string => `${letter}|${sheet}`;
  for (const { sheet, findings } of reading.rows)
    for (const { code, severity, field, cell, message } of findings) {
      const letter = letterOf(cell);
      if (severity !== 'error' || field === null || cell === null || letter === undefined) continue;
      // A cell that can be read two ways waits for the question about that, which the sheet has.
      if (code === 'asked') continue;
      const known = misfits.get(keyOf(sheet, letter)) ?? { first: message, cells: new Set() };
      known.cells.add(cell);
      misfits.set(keyOf(sheet, letter), known);
    }
  if (misfits.size === 0) return reading;
  const asks = (sheet: BookSheet): SheetNeed[] =>
    // On a page each figure stands by itself: none was misread with others under one heading.
    (isLaidOut(sheet) ? [] : sheet.columns).flatMap(({ letter, field, heading }): SheetNeed[] => {
      const misfit = misfits.get(keyOf(sheet.name, letter));
      if (misfit === undefined || field === null || misfit.cells.size < MISREAD_FROM) return [];
      const fits = reading.rows.filter(
        (row) => row.sheet === sheet.name && (row.values[field] ?? null) !== null,
      ).length;
      if (fits >= misfit.cells.size || sheet.needs.some((need) => need.field === field)) return [];
      const label =
        (sheet.kind === null ? undefined : bookField(sheet.kind, field)?.label) ?? field;
      const named = heading.trim() === '' ? '' : `, "${heading.trim()}",`;
      const reason = `Column ${letter}${named} is read as ${lowerFirst(label)}, and ${count(misfit.cells.size)} of its cells do not fit: ${sentence(misfit.first)}`;
      return [{ field, label, column: letter, reason }];
    });
  return withNeeds(reading, asks);
}

export interface NameItem {
  is: 'name';
  key: string;
  party: BookParty;
  name: string;
  /** The records it is close to; none when it is close to another new name of the same file. */
  candidates: BookLink['candidates'];
  /** What the reading says of two new names that are close. */
  reason?: string;
}

/** What the rows of a sheet are, when its headings do not tell: nothing of it is read until then. */
export interface KindItem {
  is: 'kind';
  key: string;
  sheet: string;
}

export type SettleItem = KindItem | NeedItem | NameItem;

export const isUnknown = (sheet: Pick<BookSheet, 'use' | 'confidence'>): boolean =>
  !sheet.use && sheet.confidence === 'unsure';

/** What every row of a sheet that gives a field says for it, or null when they differ or none does. */
function sharedValue(rows: readonly BookRow[], sheet: string, field: string): string | null {
  let shared: string | null = null;
  for (const row of rows) {
    const value = row.sheet === sheet ? (row.values[field] ?? null) : null;
    if (value === null || value === shared) continue;
    if (shared !== null) return null;
    shared = value;
  }
  return shared;
}

const needKey = (sheet: string, { field, column }: SheetNeed): string =>
  column === undefined ? `need|${sheet}|${field}` : `column|${sheet}|${column}`;
export const nameKey = (party: BookParty, name: string): string => `name|${party}|${name}`;

/** Two new names of one file that are close to each other: their rows are added as they are, if nobody looks. */
export const isNearInFile = ({ code }: Pick<BookFinding, 'code'>): boolean =>
  code === 'near_in_file';

/** What one account of a paper has for itself: who holds it, and its figures. */
const OF_ONE: ReadonlySet<string> = new Set(['investmentNumber', 'vehicle', 'client']);

/**
 * Whether a paper that gives several accounts says something once for all of them: a day, a
 * currency, or how it writes its amounts.
 */
export function isOfThePaper({ kind, account }: BookSheet, field: string): boolean {
  if (account === undefined || kind === null || OF_ONE.has(field)) return false;
  const known = bookField(kind, field);
  return field === 'scale' || (known !== undefined && !isFigure(known));
}

/**
 * What a reading asks: what the rows of a sheet are and each fact a sheet needs, sheet by sheet,
 * then each name that is close to another, once. What several accounts of a paper lack alike is
 * asked of the first of them, and the answer is said of each (accounts.ts).
 */
export function askedBy(reading: Pick<BookReading, 'sheets' | 'rows'>): SettleItem[] {
  const items: SettleItem[] = [];
  const seen = new Set<string>();
  const ofPapers = new Set<string>();
  const isAskedBefore = (sheet: BookSheet, { field, reason }: SheetNeed): boolean => {
    if (!isOfThePaper(sheet, field)) return false;
    const alike = JSON.stringify([sheet.account?.of, field, reason]);
    const before = ofPapers.has(alike);
    ofPapers.add(alike);
    return before;
  };
  const ask = (item: Omit<NameItem, 'is' | 'key'>): void => {
    const key = nameKey(item.party, item.name);
    if (!seen.has(key)) items.push({ is: 'name', key, ...item });
    seen.add(key);
  };
  for (const sheet of reading.sheets)
    if (isUnknown(sheet)) items.push({ is: 'kind', key: `kind|${sheet.name}`, sheet: sheet.name });
    else if (sheet.use)
      for (const need of sheet.needs) {
        if (isAskedBefore(sheet, need)) continue;
        const same = sharedValue(reading.rows, sheet.name, need.field);
        items.push({
          is: 'need',
          key: needKey(sheet.name, need),
          sheet: sheet.name,
          ...need,
          ...(same === null ? {} : { same }),
        });
      }
  for (const row of reading.rows) {
    for (const { state, party, name, candidates } of row.links)
      if (state === 'near') ask({ party, name, candidates });
    for (const finding of row.findings) {
      if (!isNearInFile(finding) || finding.field === null) continue;
      const party = bookField(row.kind, finding.field)?.party;
      const name = row.values[finding.field] ?? null;
      if (party !== undefined && name !== null)
        ask({ party, name, candidates: [], reason: finding.message });
    }
  }
  return items;
}

/** Whether a finding is the question a near name already asks. */
const isAboutNearName = (finding: BookFinding, row: BookRow): boolean => {
  const near = row.links.filter((link) => link.state === 'near');
  if (near.length === 0) return false;
  if (finding.field === null) return finding.code.includes('near');
  const party = bookField(row.kind, finding.field)?.party;
  return near.some((link) => link.party === party);
};

/** What is missing when a row cannot be placed, by the code of what is said of it. */
export const RECORD_LACKED = { no_commitment: 'commitment', no_investment: 'holding' } as const;

/** The field that names an investment alone, whatever else a row says. */
export const INVESTMENT_NUMBER = 'investmentNumber';

/**
 * Whether a finding is what a question asks: its field, a group a row must give one of, or the
 * investment a row is about when what it names is not on record.
 */
export const isAskedBy = (
  finding: BookFinding,
  need: Pick<BookSheet['needs'][number], 'field'>,
  kind: BookKind,
): boolean =>
  need.field === finding.field ||
  (need.field === INVESTMENT_NUMBER && Object.hasOwn(RECORD_LACKED, finding.code)) ||
  (finding.code === 'missing' &&
    finding.field === null &&
    (BOOK_KIND_SPECS[kind].oneOf ?? []).some((group) => group.includes(need.field)));

type RowSays = Pick<BookRow, 'kind' | 'findings'>;

/** A word of the row that is not in the list its field takes its values from. */
const isUnlisted = ({ code }: Pick<BookFinding, 'code'>): boolean => code === 'unknown_term';

/** Whether a finding is about a word of the row that a question asks the meaning of. */
export function isWordAsked(
  { field }: Pick<BookFinding, 'field'>,
  needs: BookSheet['needs'],
  { kind, findings }: RowSays,
): boolean {
  const domain = field === null ? undefined : bookField(kind, field)?.domain;
  return (
    domain !== undefined &&
    needs.some((need) => listAsked(need.field) === domain) &&
    findings.some((one) => isUnlisted(one) && one.field === field)
  );
}

/**
 * Whether a finding is behind a question asked once over the rows: a fact its sheet needs, what a
 * word means, or how the sheet writes its dates and figures, which the reading puts on every cell
 * it holds.
 */
export const isAskedAbove = (
  finding: BookFinding,
  needs: BookSheet['needs'],
  row: RowSays,
): boolean =>
  needs.some((need) => isAskedBy(finding, need, row.kind)) ||
  isWordAsked(finding, needs, row) ||
  (finding.code === 'asked' && needs.some((need) => answersTo(need.field) !== undefined));

/**
 * What is asked that the rows of a sheet can wait for: what the sheet itself needs, and what the
 * words of the file mean, which is asked once under the first sheet that has them.
 */
export function needsOver(
  sheets: readonly BookSheet[],
  sheet: BookSheet | undefined,
): BookSheet['needs'] {
  const words = sheets
    .filter((one) => one !== sheet && one.use)
    .flatMap((one) => one.needs.filter((need) => listAsked(need.field) !== null));
  return [...(sheet?.needs ?? []), ...words];
}

/**
 * What holds a row for a reason of its own, a cell or a link only it has, rather than for a
 * question asked once above: a fact the sheet needs, or a name that is close to another.
 */
export function ownProblems(row: BookRow, sheets: readonly BookSheet[]): BookFinding[] {
  if (row.effect !== 'problem') return [];
  const needs = needsOver(sheets, sheetOf(sheets, row));
  return row.findings.filter(
    (finding) =>
      finding.severity === 'error' &&
      !isAskedAbove(finding, needs, row) &&
      !isAboutNearName(finding, row),
  );
}

/** Whether a row cannot be added for a reason of its own, or for one that nothing above asks about. */
export function hasOwnProblem(row: BookRow, sheets: readonly BookSheet[]): boolean {
  if (row.effect !== 'problem') return false;
  const asked =
    needsOver(sheets, sheetOf(sheets, row)).length > 0 ||
    row.links.some((link) => link.state === 'near');
  return ownProblems(row, sheets).length > 0 || !asked;
}

/** Whether the person left a sheet out themselves: then nothing is asked about it any more. */
export const isSheetLeftOut = (choices: BookChoices, sheet: string): boolean =>
  choices.sheets?.find((one) => one.sheet === sheet)?.use === false;

/** What a reading still asks. About a sheet the person left out nothing is asked any more. */
const stillAsked = (reading: BookReading, choices: BookChoices): SettleItem[] =>
  askedBy(reading).filter((item) => item.is !== 'kind' || !isSheetLeftOut(choices, item.sheet));

/** A paper that gives several accounts, none of a name on record: a person says which are ours (D41). */
export const asksWhose = ({ findings }: Pick<BookReading, 'findings'>): boolean =>
  findings.some(({ code }) => code === 'whose_accounts');

/** How many things a file still needs of the person, as its line says it: "2 things to settle". */
export function thingsToSettle(reading: BookReading, choices: BookChoices): number {
  const rows = reading.rows.filter((row) => hasOwnProblem(row, reading.sheets)).length;
  return stillAsked(reading, choices).length + (rows > 0 ? 1 : 0) + (asksWhose(reading) ? 1 : 0);
}

/**
 * How many open questions hold no row back: a sheet nobody has said the rows of is not read, nor a
 * paper whose accounts nobody has chosen from, two new names that are close are opened as two, a
 * word that is in no list is left empty, and a holding is added without what its totals leave open.
 */
export const openAnyway = (reading: BookReading, choices: BookChoices): number =>
  (asksWhose(reading) ? 1 : 0) +
  stillAsked(reading, choices).filter((item) => {
    if (item.is === 'kind') return true;
    if (item.is === 'name') return item.candidates.length === 0;
    if (isAboutTotals(item.field)) return true;
    const list = listAsked(item.field);
    return list !== null && mayBeEmpty(list);
  }).length;

/* ---- What can be added ---- */

/**
 * A row that would change a value that is locked: it needs an approver and a reason (decision
 * 0041, D9). The finding on the row says so; its code names the lock.
 */
export const changesLocked = (row: Pick<BookRow, 'effect' | 'findings'>): boolean =>
  row.effect === 'changed' && row.findings.some((finding) => finding.code.includes('locked'));

/** What a changed value was, said after what it becomes. */
export const wasWords = (before: string): string =>
  before === MISSING ? 'not on record before' : `was ${before}`;

/** As many locked values as a question names one by one; the rows behind it show the rest. */
const MOST_NAMED = 3;

/**
 * Said over the reason locked values change for: each, with what it is and was, so that nobody
 * gives a reason for a change they have not seen.
 */
export function lockedWords(rows: readonly BookRow[]): string {
  const locked = rows.filter(changesLocked);
  const n = locked.length;
  const named = locked.slice(0, MOST_NAMED).map((row) => {
    const changes = row.changes.map((change) => {
      const { before, after } = changeText(change, row);
      return `${lowerFirst(change.label)} ${after}, ${wasWords(before)}`;
    });
    return `${row.title}: ${changes.join('; ')}.`;
  });
  return [
    `${rowsText(n)} ${n === 1 ? 'changes a value that is locked' : 'change values that are locked'}.`,
    ...named,
    ...(n > MOST_NAMED ? [`And ${count(n - MOST_NAMED)} more.`] : []),
  ].join(' ');
}

export const lockedSubject = (rows: readonly BookRow[]): string =>
  `${lockedWords(rows)} Your reason is kept with the change.`;

export interface Addable {
  /** The rows that would be added now, by someone with these roles. */
  rows: BookRow[];
  /** Rows left for an approver: they change a locked value. */
  forApprover: BookRow[];
  /** Rows left for the deal team, which alone records base cases. */
  forDealTeam: BookRow[];
  /** Rows on record already: nothing to add, and nothing to wait for. */
  unchanged: BookRow[];
  /** Rows left waiting until something is settled. */
  toSettle: BookRow[];
}

/** Sorts the rows of a reading, or of a file taken in, by what the person can do with them now. */
export function addable(rows: readonly BookRow[], roles: readonly string[]): Addable {
  const out: Addable = {
    rows: [],
    forApprover: [],
    forDealTeam: [],
    unchanged: [],
    toSettle: [],
  };
  const mayUnlock = canUse(roles, 'unlock');
  for (const row of rows) {
    if (row.effect === 'problem') out.toSettle.push(row);
    else if (row.effect === 'unchanged') out.unchanged.push(row);
    else if (!mayRecordKind(row.kind, roles)) out.forDealTeam.push(row);
    else if (changesLocked(row) && !mayUnlock) out.forApprover.push(row);
    else out.rows.push(row);
  }
  return out;
}

/** How many rows can be added as they are, by this person or by those they are left for. */
export const readyRows = ({ rows, forApprover, forDealTeam }: Addable): number =>
  rows.length + forApprover.length + forDealTeam.length;

/** A row of a file taken in that nobody has decided on yet and that can be added as it is. */
export const isWaiting = (row: Pick<BookRow, 'status'>): boolean =>
  row.status === 'new' || row.status === 'validated';

/**
 * What adds every waiting row of a file taken in that this person may add. The rows are not named:
 * the API leaves one that changes a locked value for an approver, and closes one that is on record
 * already with the others. Of a file with several papers in it the rows are named: the ones of the
 * papers that were checked (checked.ts).
 */
export const approveBody = (reason?: string, rows?: readonly BookRow[]): BookCommandBody => ({
  command: 'approve',
  ...(rows === undefined ? {} : { rowIds: rows.flatMap(({ id }) => (id === null ? [] : [id])) }),
  ...(reason === undefined ? {} : { reason }),
});

/** The open rows of a file taken in that this person may turn down: a row to settle, only operations. */
export const turnedDownBy = (rows: readonly BookRow[], roles: readonly string[]): BookRow[] =>
  canUse(roles, 'decide')
    ? rows.filter(
        (row) =>
          (isWaiting(row) && row.effect !== 'unchanged') ||
          (row.status === 'flagged' && canUse(roles, 'turnDownUnsettled')),
      )
    : [];

/** Records that will be opened, by sort, in the order a book is filled. */
export function openedByParty(
  opens: BookReading['opens'],
): { party: BookParty; names: string[] }[] {
  const order: readonly BookParty[] = [
    'vehicle',
    'client',
    'sponsor',
    'fund',
    'company',
    'investment',
    'commitment',
  ];
  return order.flatMap((party) => {
    const names = opens.filter((open) => open.party === party).map((open) => open.name);
    return names.length === 0 ? [] : [{ party, names }];
  });
}

/* ---- Rows as the list filters and finds them ---- */

export function matchesText(row: BookRow, search: string): boolean {
  const needle = search.trim().toLowerCase();
  if (needle === '') return true;
  return [row.title, ...Object.values(row.values)].some(
    (text) => text?.toLowerCase().includes(needle) ?? false,
  );
}

/** The words of what is wrong with a row: its errors first, then what it only points out. */
export function findingsInOrder(row: Pick<BookRow, 'findings'>): BookFinding[] {
  const rank = { error: 0, warning: 1, note: 2 } as const;
  return [...row.findings].sort((a, b) => rank[a.severity] - rank[b.severity]);
}

export const findingTone = (severity: BookFinding['severity']): Tone =>
  severity === 'error' ? 'bad' : severity === 'warning' ? 'watch' : 'neutral';

/** The band a finding about the whole file stands in. */
export const noticeTone = ({
  severity,
}: Pick<BookFinding, 'severity'>): 'bad' | 'watch' | 'info' =>
  severity === 'error' ? 'bad' : severity === 'warning' ? 'watch' : 'info';

/* ---- Kinds and their fields, as the forms and the workbooks list them ---- */

export const isBookKind = (text: string): text is BookKind =>
  (BOOK_KIND_ORDER as readonly string[]).includes(text);

/** The labels of a group of which one is needed: "Cost, Paid in to date, Value or Commitment". */
export function oneOfWords(kind: BookKind, group: readonly string[]): string {
  const labels = group.map((key) => bookField(kind, key)?.label ?? key);
  return labels.length < 2
    ? (labels[0] ?? '')
    : `${labels.slice(0, -1).join(', ')} or ${labels[labels.length - 1]}`;
}

/** What a record of a kind must say, in one line: its required fields, then one of each group. */
export function neededWords(kind: BookKind, fields = bookFieldsOf(kind)): string {
  const required = fields.filter((field) => field.required === true).map((field) => field.label);
  const groups = (BOOK_KIND_SPECS[kind].oneOf ?? [])
    .map((group) => group.filter((key) => fields.some((field) => field.key === key)))
    .map((group) => (group.length > 1 ? 'one of ' : '') + oneOfWords(kind, group));
  return joinList([...required, ...groups]);
}
