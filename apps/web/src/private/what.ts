import { API_PREFIX } from '@pb/contracts';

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

/** "Valuations (3), Pipeline": what a save holds, in the order it was done. */
export function noteOf(subjects: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const subject of subjects) counts.set(subject, (counts.get(subject) ?? 0) + 1);
  return [...counts]
    .map(([subject, n]) => (n === 1 ? subject : `${subject} (${String(n)})`))
    .join(', ');
}
