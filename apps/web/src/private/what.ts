import { API_PREFIX, bookFile } from '@pb/contracts';
import type { BookRow } from '@pb/contracts';
import { formatDate, joinList } from '../lib/format.js';
import { changeWords } from '../pages/book/book.js';
import { MOST_CHANGES } from '../pages/book/record-entry.js';
import { NOTES_TITLE } from '../pages/notes/notes.js';

/**
 * What a change was about, in the words of the pages: for the note of a saved version and for
 * the list of changes that no longer apply. By the start of the route's path, the longest first.
 */
const SUBJECTS: readonly (readonly [string, string])[] = [
  ['/approved-statistics', 'Approved statistics'],
  ['/audit', 'Audit trail'],
  ['/book', 'Files and records'],
  ['/capital-notices', 'Capital activity'],
  ['/change-requests', 'Change requests'],
  ['/closings', 'Closing'],
  ['/comments', 'Comments'],
  ['/data-exceptions', 'Data exceptions'],
  ['/disclosures', 'Disclosures'],
  ['/documents', 'Documents'],
  ['/expected-documents', 'Expected documents'],
  ['/exports', 'Downloads'],
  ['/extraction', 'Figures read from documents'],
  ['/flags', 'Settings'],
  ['/intake', 'Data intake'],
  ['/interactions', NOTES_TITLE],
  ['/investments', 'Base cases'],
  ['/monitoring', 'Monitoring'],
  ['/next-steps', 'Next steps'],
  ['/opportunities', 'Pipeline'],
  ['/remembered-labels', 'Papers by manager'],
  ['/report-packages', 'Client packages'],
  ['/reports', 'Weekly report'],
  ['/schedule-entries', 'Team schedule'],
  ['/tasks', 'Tasks'],
  ['/underwriting-cases', 'Base cases'],
  ['/valuation-suggestions', 'Suggested values'],
  ['/valuations', 'Valuations'],
  ['/views', 'Kept views'],
  ['/wire-instructions', 'Wire register'],
];

/** The words for a path no line above names; a test keeps every route of the contract named. */
export const OTHER_SUBJECT = 'Other changes';

export function subjectOf(path: string): string {
  const pathname = path.split('?')[0] ?? path;
  const under = pathname.startsWith(API_PREFIX) ? pathname.slice(API_PREFIX.length) : pathname;
  // A note is written under the record it is about: a sponsor, a deal or a position.
  if (under.endsWith('/interactions')) return NOTES_TITLE;
  return (
    SUBJECTS.find(([start]) => under === start || under.startsWith(`${start}/`))?.[1] ??
    OTHER_SUBJECT
  );
}

/** What an answer calls its record by, the most telling first. */
const NAMES = [
  'name',
  'title',
  'companyName',
  'investmentName',
  'sponsorFundName',
  'fileName',
] as const;
const valueAt = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined;
const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';

/**
 * What a form did, from its answer: a form is a file of one row. What only follows from it, such
 * as the day a position began, is not among its changes. Null for any other answer.
 */
export function formRow(answer: unknown): BookRow | null {
  if (valueAt(answer, 'source') !== 'entry') return null;
  const row = bookFile.safeParse(answer).data?.rows[0];
  if (row === undefined) return null;
  return { ...row, changes: row.changes.filter((change) => change.derived !== true) };
}

/** "Value at Sep 30, 2026 from $110 to $112 and Sector from no value to Software". */
export function changesOf(row: Pick<BookRow, 'kind' | 'values' | 'changes'>): string {
  const said = row.changes.slice(0, MOST_CHANGES).map((change) => changeWords(change, row));
  const more = row.changes.length - said.length;
  return joinList(more === 0 ? said : [...said, `${String(more)} more`]);
}

/** "Valuations (Trial Cedar Holdings, Sample Beach Co-Invest I, Jun 30, 2025)": which record. */
export function subjectWithRecord(subject: string, answer: unknown): string {
  const names = [
    formRow(answer)?.title,
    ...NAMES.map((key) => valueAt(answer, key)),
    valueAt(valueAt(answer, 'client'), 'name'),
    valueAt(valueAt(answer, 'manager'), 'name'),
  ];
  const periodEnd = valueAt(answer, 'periodEnd');
  const words = [
    names.find(isText),
    valueAt(answer, 'vehicleName'),
    isText(periodEnd) ? formatDate(periodEnd) : null,
  ].filter(isText);
  return words.length === 0 ? subject : `${subject} (${words.join(', ')})`;
}

/** "Valuations (3), Pipeline": what a save holds, in the order it was done. */
export function noteOf(subjects: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const subject of subjects) counts.set(subject, (counts.get(subject) ?? 0) + 1);
  return [...counts]
    .map(([subject, n]) => (n === 1 ? subject : `${subject} (${String(n)})`))
    .join(', ');
}
