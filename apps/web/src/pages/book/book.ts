import type {
  BookChange,
  BookChoices,
  BookColumn,
  BookCommandBody,
  BookCounts,
  BookEffect,
  BookFinding,
  BookKind,
  BookLink,
  BookParty,
  BookReading,
  BookRow,
  BookScale,
  BookSheet,
  IntakeCounts,
} from '@pb/contracts';
import { DECIMAL_PATTERN } from '@pb/contracts';
import { D } from '@pb/calc';
import { BOOK_KIND_ORDER, BOOK_KIND_SPECS, bookField, bookFieldsOf } from '@pb/validation';
import type { BookField } from '@pb/validation';
import type { Tone } from '../../components/ui.js';
import {
  formatDate,
  formatUsdExact,
  groupThousands,
  joinList,
  labelOf,
  MISSING,
} from '../../lib/format.js';
import { mayUse, routeRoles } from '../pipeline/pipeline.js';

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
  open: rolesOf('GET', '/book/files/{id}', ['operations', 'deal_team']),
  /** See which files were taken in. */
  list: rolesOf('GET', '/intake/files', ['operations', 'deal_team', 'approver', 'auditor']),
  /** Add the rows of a file taken in to the book, or turn them down. */
  decide: rolesOf('POST', '/book/files/{id}/commands', ['operations', 'deal_team', 'approver']),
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

/* ---- Words ---- */

/** The words of a heading, in the middle of a sentence. */
export const lowerFirst = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);

/** A count as a person reads it: 2,000. */
export const count = (n: number): string => groupThousands(String(n));

/** A sentence with its period, whether it came with one or not. */
export function sentence(text: string): string {
  const words = text.trim();
  return words === '' || /[.!?]$/.test(words) ? words : `${words}.`;
}

/** "1 row", "2,000 rows". */
export const rowsText = (n: number): string => `${count(n)} ${n === 1 ? 'row' : 'rows'}`;

/** "1 holding", "3 fund commitments", in the middle of a sentence. */
export function countOf(kind: BookKind, n: number): string {
  const { label, plural: many } = BOOK_KIND_SPECS[kind];
  return `${count(n)} ${lowerFirst(n === 1 ? label : many)}`;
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

/** "Holdings schedule, 42 rows: 38 new, 3 changed, 1 to settle." */
export function readingSentence(reading: Pick<BookReading, 'sheets' | 'rows' | 'counts'>): string {
  if (reading.rows.length === 0)
    return reading.sheets.some(isUnknown)
      ? 'Say what its rows are, and they are read.'
      : 'No row of this file could be read as a record.';
  const { counts } = reading;
  const rows = rowsText(reading.rows.length);
  if (counts.unchanged === reading.rows.length)
    return `${whatItIs(reading.sheets)}, ${rows}: ${
      reading.rows.length === 1 ? 'it is' : 'all of them are'
    } on record already.`;
  return `${whatItIs(reading.sheets)}, ${rows}: ${countsWords(counts)}.`;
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

export const addedWords = (n: number): string => `${rowsText(n)} added to the book.`;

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

/**
 * What is left to do with a file, from the counts of the list alone. They cannot tell a row that
 * was added from one that was on record already, so the list says no number for what is done.
 */
export function leftWords(counts: IntakeCounts): { words: string; tone: Tone } {
  const waiting = counts.new + counts.validated + counts.approved;
  const open = [
    waiting > 0 ? `${count(waiting)} waiting` : '',
    counts.flagged > 0 ? `${count(counts.flagged)} to settle` : '',
  ].filter((part) => part !== '');
  if (open.length > 0) return { words: open.join(', '), tone: 'watch' };
  if (counts.promoted > 0)
    return {
      words: counts.rejected > 0 ? `Added, ${count(counts.rejected)} turned down` : 'Added',
      tone: 'good',
    };
  return { words: counts.rejected > 0 ? 'Turned down' : 'No rows', tone: 'neutral' };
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

const isAmount = (field: Pick<BookField, 'type'> | undefined): boolean =>
  field?.type === 'amount' || field?.type === 'signed';

/** At least `places` decimals, and every further digit the figure has. */
function withPlaces(value: string, places: number): string {
  const figure = D(value);
  return figure.toFixed(Math.max(places, figure.decimalPlaces()));
}

/** One value as a person reads it. Text that is not what its field holds is shown as it came. */
export function valueText(
  field: Pick<BookField, 'type'> | undefined,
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
    case 'date':
    case 'quarter_end': {
      const date = formatDate(value);
      return date === MISSING ? value : date;
    }
    case 'term':
      return labelOf(value);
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
  vehicle: ['vehicleType', 'vintage'],
  sponsor: ['tier', 'geography'],
  fund: ['sponsor', 'vintage', 'strategy'],
  company: ['sector', 'geography'],
  client: [],
  client_commitment: ['committed', 'commitmentDate'],
  contact: ['title', 'sponsor', 'email'],
  deal: ['sponsor', 'dealType', 'targetCommitment'],
  fund_holding: ['fund', 'sector'],
};

export interface ToldFact {
  field: string;
  label: string;
  text: string;
}

/** The few facts a row is told by; one the row does not give is left out, not shown as a gap. */
export function toldBy(row: Pick<BookRow, 'kind' | 'values'>): ToldFact[] {
  const currency = currencyOf(row);
  return TOLD_BY[row.kind].flatMap((key) => {
    const field = bookField(row.kind, key);
    const value = row.values[key];
    return field === undefined || value === undefined || value === null
      ? []
      : [{ field: key, label: field.label, text: valueText(field, value, currency) }];
  });
}

/* ---- Where a value stands in the file ---- */

export const sheetOf = (
  sheets: readonly BookSheet[],
  row: Pick<BookRow, 'sheet'>,
): BookSheet | undefined => sheets.find((sheet) => sheet.name === row.sheet);

export const columnOf = (sheet: BookSheet | undefined, field: string): BookColumn | undefined =>
  sheet?.columns.find((column) => column.field === field);

/** "F12", or null for a value given once for the whole sheet or typed in a form. */
export function cellOf(
  sheet: BookSheet | undefined,
  row: Pick<BookRow, 'row'>,
  field: string,
): string | null {
  const column = columnOf(sheet, field);
  return column === undefined ? null : `${column.letter}${row.row}`;
}

/** Where a value that has no cell of its own came from: "The title in A2". */
export function fixedFrom(sheet: BookSheet | undefined, field: string): string | null {
  const from = sheet?.fixed.find((fact) => fact.field === field)?.from;
  return from === undefined ? null : from.charAt(0).toUpperCase() + from.slice(1);
}

/** What the reader says of a column: a finding on the cell of its heading ("H4"), not on a figure under it. */
export const columnFinding = (sheet: BookSheet, letter: string): BookFinding | undefined =>
  sheet.findings.find(({ cell }) => {
    const row = cell?.startsWith(letter) === true ? cell.slice(letter.length) : '';
    return /^\d+$/.test(row) && Number(row) <= (sheet.headerRow ?? 0);
  });

/** What the reader says of a sheet that is not about one of its columns. */
export const sheetFindings = (sheet: BookSheet): BookFinding[] =>
  sheet.findings.filter(
    (finding) => !sheet.columns.some((column) => columnFinding(sheet, column.letter) === finding),
  );

/** The currency every amount of a sheet is in, when the sheet has one for all of them. */
export const sheetCurrency = (sheet: BookSheet): string | null =>
  sheet.fixed.find((fact) => fact.field === 'currency')?.value ?? null;

/** Totals a file states that its rows do not add up to: a row was missed, or the file is wrong. */
export const totalsApart = (sheets: readonly BookSheet[]): number =>
  sheets
    .filter((sheet) => sheet.use)
    .flatMap((sheet) => sheet.totals)
    .filter((total) => !total.agrees).length;

/* ---- What is asked of the person ---- */

export interface NeedItem {
  is: 'need';
  key: string;
  sheet: string;
  field: string;
  label: string;
  reason: string;
}

export interface NameItem {
  is: 'name';
  key: string;
  party: BookParty;
  name: string;
  candidates: BookLink['candidates'];
}

/** What the rows of a sheet are, when its headings do not tell: nothing of it is read until then. */
export interface KindItem {
  is: 'kind';
  key: string;
  sheet: string;
}

export type SettleItem = KindItem | NeedItem | NameItem;

const isUnknown = (sheet: Pick<BookSheet, 'use' | 'confidence'>): boolean =>
  !sheet.use && sheet.confidence === 'unsure';

const needKey = (sheet: string, field: string): string => `need|${sheet}|${field}`;
export const nameKey = (party: BookParty, name: string): string => `name|${party}|${name}`;

/**
 * What a reading asks: what the rows of a sheet are and each fact a sheet needs, sheet by sheet,
 * then each name that is close to another, once.
 */
export function askedBy(reading: Pick<BookReading, 'sheets' | 'rows'>): SettleItem[] {
  const items: SettleItem[] = [];
  const seen = new Set<string>();
  for (const sheet of reading.sheets)
    if (isUnknown(sheet)) items.push({ is: 'kind', key: `kind|${sheet.name}`, sheet: sheet.name });
    else if (sheet.use)
      for (const need of sheet.needs)
        items.push({
          is: 'need',
          key: needKey(sheet.name, need.field),
          sheet: sheet.name,
          ...need,
        });
  for (const row of reading.rows)
    for (const link of row.links) {
      if (link.state !== 'near') continue;
      const key = nameKey(link.party, link.name);
      if (seen.has(key)) continue;
      seen.add(key);
      items.push({
        is: 'name',
        key,
        party: link.party,
        name: link.name,
        candidates: link.candidates,
      });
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

/**
 * A row that cannot be added for a reason of its own, a cell or a link only it has, rather than
 * for a question asked once above: a fact the sheet needs, or a name that is close to another.
 */
export function hasOwnProblem(row: BookRow, sheets: readonly BookSheet[]): boolean {
  if (row.effect !== 'problem') return false;
  const needs = (sheetOf(sheets, row)?.needs ?? []).map((need) => need.field);
  const asked = needs.length > 0 || row.links.some((link) => link.state === 'near');
  const own = row.findings.some(
    (finding) =>
      finding.severity === 'error' &&
      !needs.includes(finding.field ?? '') &&
      !isAboutNearName(finding, row),
  );
  return own || !asked;
}

/** Whether the person left a sheet out themselves: then nothing is asked about it any more. */
export const isSheetLeftOut = (choices: BookChoices, sheet: string): boolean =>
  choices.sheets?.find((one) => one.sheet === sheet)?.use === false;

/** How many things a file still needs of the person, as its line says it: "2 things to settle". */
export function thingsToSettle(reading: BookReading, choices: BookChoices): number {
  const rows = reading.rows.filter((row) => hasOwnProblem(row, reading.sheets)).length;
  const asked = askedBy(reading).filter(
    (item) => item.is !== 'kind' || !isSheetLeftOut(choices, item.sheet),
  );
  return asked.length + (rows > 0 ? 1 : 0);
}

/* ---- What can be added ---- */

/**
 * A row that would change a value that is locked: it needs an approver and a reason (decision
 * 0041, D9). The finding on the row says so; its code names the lock.
 */
export const changesLocked = (row: Pick<BookRow, 'effect' | 'findings'>): boolean =>
  row.effect === 'changed' && row.findings.some((finding) => finding.code.includes('locked'));

export interface Addable {
  /** The rows that would be added now, by someone with these roles. */
  rows: BookRow[];
  /** Rows left for an approver: they change a locked value. */
  forApprover: BookRow[];
  /** Rows on record already: nothing to add, and nothing to wait for. */
  unchanged: BookRow[];
  /** Rows left waiting until something is settled. */
  toSettle: BookRow[];
}

/** Sorts the rows of a reading, or of a file taken in, by what the person can do with them now. */
export function addable(rows: readonly BookRow[], roles: readonly string[]): Addable {
  const out: Addable = { rows: [], forApprover: [], unchanged: [], toSettle: [] };
  const mayUnlock = canUse(roles, 'unlock');
  for (const row of rows) {
    if (row.effect === 'problem') out.toSettle.push(row);
    else if (row.effect === 'unchanged') out.unchanged.push(row);
    else if (changesLocked(row) && !mayUnlock) out.forApprover.push(row);
    else out.rows.push(row);
  }
  return out;
}

/** A row of a file taken in that nobody has decided on yet and that can be added as it is. */
export const isWaiting = (row: Pick<BookRow, 'status'>): boolean =>
  row.status === 'new' || row.status === 'validated';

const idsOf = (rows: readonly BookRow[]): string[] =>
  rows.flatMap((row) => (row.id === null ? [] : [row.id]));

/**
 * What adds every waiting row of a file taken in that this person may add. The rows are named only
 * when some must stay for an approver; one that is on record already is closed with the others.
 */
export function approveBody(
  rows: readonly BookRow[],
  roles: readonly string[],
  reason?: string,
): BookCommandBody {
  const { rows: ready, unchanged, forApprover } = addable(rows.filter(isWaiting), roles);
  const named = new Set([...ready, ...unchanged]);
  return {
    command: 'approve',
    ...(forApprover.length === 0 ? {} : { rowIds: idsOf(rows.filter((row) => named.has(row))) }),
    ...(reason === undefined ? {} : { reason }),
  };
}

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

export type RowFilter = 'all' | BookEffect;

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
export function neededWords(kind: BookKind): string {
  const spec = BOOK_KIND_SPECS[kind];
  const required = bookFieldsOf(kind)
    .filter((field) => field.required === true)
    .map((field) => field.label);
  const groups = (spec.oneOf ?? []).map((group) => `one of ${oneOfWords(kind, group)}`);
  return joinList([...required, ...groups]);
}
