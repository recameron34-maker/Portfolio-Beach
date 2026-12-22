import type {
  BookChange,
  BookColumn,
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
  joinList,
  labelOf,
  MISSING,
  plural,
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
  /** Change a value that is locked (decision 0041, D9). */
  unlock: ['approver'],
} as const;

export const canUse = (roles: readonly string[], what: keyof typeof BOOK_ROLES): boolean =>
  mayUse(roles, BOOK_ROLES[what]);

/* ---- Words ---- */

const lowerFirst = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);

/** "1 holding", "3 fund commitments", in the middle of a sentence. */
export function countOf(kind: BookKind, n: number): string {
  const { label, plural: many } = BOOK_KIND_SPECS[kind];
  return `${n} ${lowerFirst(n === 1 ? label : many)}`;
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
  `${n} ${PARTY_WORDS[party][n === 1 ? 0 : 1]}`;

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

/** What has become of a row of a file taken in. */
export const STATUS_WORDS: Readonly<Record<BookRow['status'], string>> = {
  new: 'Waiting',
  validated: 'Waiting',
  flagged: 'To settle',
  approved: 'Approved',
  promoted: 'Added',
  rejected: 'Turned down',
};

export const STATUS_TONES: Readonly<Record<BookRow['status'], Tone>> = {
  new: 'watch',
  validated: 'watch',
  flagged: 'bad',
  approved: 'neutral',
  promoted: 'good',
  rejected: 'neutral',
};

/** "38 new, 3 changed, 1 to settle": what there is, and never a zero. */
export function countsWords(counts: BookCounts): string {
  const parts = [
    counts.new > 0 ? `${counts.new} new` : '',
    counts.changed > 0 ? `${counts.changed} changed` : '',
    counts.unchanged > 0 ? `${counts.unchanged} already on record` : '',
    counts.problem > 0 ? `${counts.problem} to settle` : '',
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
  if (reading.rows.length === 0) return 'No row of this file could be read as a record.';
  const { counts } = reading;
  const rows = plural(reading.rows.length, 'row');
  if (counts.unchanged === reading.rows.length)
    return `${whatItIs(reading.sheets)}, ${rows}: ${
      reading.rows.length === 1 ? 'it is' : 'all of them are'
    } on record already.`;
  return `${whatItIs(reading.sheets)}, ${rows}: ${countsWords(counts)}.`;
}

/** What has been done with a file taken in, from its counts: "41 added, 1 to settle". */
export function takenWords(counts: IntakeCounts): string {
  const waiting = counts.new + counts.validated + counts.approved;
  const parts = [
    counts.promoted > 0 ? `${counts.promoted} added` : '',
    waiting > 0 ? `${waiting} waiting` : '',
    counts.flagged > 0 ? `${counts.flagged} to settle` : '',
    counts.rejected > 0 ? `${counts.rejected} turned down` : '',
  ].filter((part) => part !== '');
  return parts.length === 0 ? 'No rows' : parts.join(', ');
}

/** The counts of a file taken in, from its rows. */
export function statusCounts(rows: readonly Pick<BookRow, 'status'>[]): IntakeCounts {
  const counts: IntakeCounts = {
    new: 0,
    validated: 0,
    flagged: 0,
    approved: 0,
    rejected: 0,
    promoted: 0,
  };
  for (const row of rows) counts[row.status] += 1;
  return counts;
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

/** What a new row of each kind is told by, in one line: the figures and dates a person looks for first. */
const TOLD_BY: Readonly<Record<BookKind, readonly string[]>> = {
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

/** Where a value that has no cell of its own came from: "the title in A2". */
export const fixedFrom = (sheet: BookSheet | undefined, field: string): string | null =>
  sheet?.fixed.find((fact) => fact.field === field)?.from ?? null;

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

export type SettleItem = NeedItem | NameItem;

const needKey = (sheet: string, field: string): string => `need|${sheet}|${field}`;
export const nameKey = (party: BookParty, name: string): string => `name|${party}|${name}`;

/** What a reading asks: each fact a sheet needs, then each name that is close to another, once. */
export function askedBy(reading: Pick<BookReading, 'sheets' | 'rows'>): SettleItem[] {
  const items: SettleItem[] = [];
  const seen = new Set<string>();
  for (const sheet of reading.sheets)
    if (sheet.use)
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

/** How many things a file still needs of the person, as its line says it: "2 things to settle". */
export function thingsToSettle(reading: BookReading): number {
  const rows = reading.rows.filter((row) => hasOwnProblem(row, reading.sheets)).length;
  return askedBy(reading).length + (rows > 0 ? 1 : 0);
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
