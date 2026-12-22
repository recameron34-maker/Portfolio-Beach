import { API_PREFIX, bookFile } from '@pb/contracts';
import type { BookRow } from '@pb/contracts';
import { BOOK_KIND_SPECS } from '@pb/validation';
import { formatDate, formatUsdExact, joinList, labelOf } from '../lib/format.js';

/**
 * What a change was about, in the words of the pages: for the note of a saved version and for
 * the list of changes that no longer apply. By the start of the route's path, the longest first.
 */
const SUBJECTS: readonly (readonly [string, string])[] = [
  ['/approved-statistics', 'Approved statistics'],
  ['/book', 'Files and records'],
  ['/capital-notices', 'Capital activity'],
  ['/change-requests', 'Change requests'],
  ['/closings', 'Closing'],
  ['/data-exceptions', 'Data exceptions'],
  ['/disclosures', 'Disclosures'],
  ['/documents', 'Documents'],
  ['/expected-documents', 'Expected documents'],
  ['/extraction', 'Figures read from documents'],
  ['/flags', 'Settings'],
  ['/intake', 'Data intake'],
  ['/investments', 'Base cases'],
  ['/monitoring', 'Monitoring'],
  ['/opportunities', 'Pipeline'],
  ['/report-packages', 'Client packages'],
  ['/reports', 'Weekly report'],
  ['/underwriting-cases', 'Base cases'],
  ['/valuation-suggestions', 'Suggested values'],
  ['/valuations', 'Valuations'],
  ['/wire-instructions', 'Wire register'],
];

/** The words for a path no line above names; a test keeps every route of the contract named. */
export const OTHER_SUBJECT = 'Other changes';

export function subjectOf(path: string): string {
  const pathname = path.split('?')[0] ?? path;
  const under = pathname.startsWith(API_PREFIX) ? pathname.slice(API_PREFIX.length) : pathname;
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

/** What a form did, from its answer: a form is a file of one row. Null for any other answer. */
export function formRow(answer: unknown): BookRow | null {
  if (valueAt(answer, 'source') !== 'entry') return null;
  const file = bookFile.safeParse(answer);
  return file.success ? (file.data.rows[0] ?? null) : null;
}

/** As many changes as one line can say; the record itself shows the rest. */
const MOST_CHANGES = 4;

/** "Value at Sep 30, 2026 from $110.00 to $112.00 and Sector from no value to Software". */
export function changesOf({
  kind,
  values,
  changes,
}: Pick<BookRow, 'kind' | 'values' | 'changes'>): string {
  const { currency } = values;
  const textOf = (key: string, value: string | null): string => {
    if (value === null) return 'no value';
    const type = BOOK_KIND_SPECS[kind].fields.find((field) => field.key === key)?.type;
    if (type === 'date' || type === 'quarter_end') return formatDate(value);
    if (type === 'term') return labelOf(value);
    if (type !== 'amount' && type !== 'signed') return value;
    // A figure whose currency is not given carries no sign.
    const sign = currency === 'USD' ? '$' : currency ? `${currency} ` : '';
    return formatUsdExact(value).replace('$', sign);
  };
  const said = changes
    .slice(0, MOST_CHANGES)
    .map(
      ({ field, label, before, after }) =>
        `${label} from ${textOf(field, before)} to ${textOf(field, after)}`,
    );
  const more = changes.length - said.length;
  return joinList(more === 0 ? said : [...said, `${String(more)} more`]);
}

/** "Valuations (Trial Cedar Holdings, Sample Beach Co-Invest I, Jun 30, 2025)": which record. */
export function subjectWithRecord(subject: string, answer: unknown): string {
  const names = [
    formRow(answer)?.title,
    ...NAMES.map((key) => valueAt(answer, key)),
    valueAt(valueAt(answer, 'client'), 'name'),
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
