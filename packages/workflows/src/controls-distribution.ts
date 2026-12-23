import { dateWords } from '@pb/calc';

/*
 * The rules of the distribution log (docs/18 section 18, decision 0031 D27 and "As built: Group
 * E, S29 and S30"), written once for the API and for the static preview's routes: who records a
 * distribution of a package, and what refuses a record. The product sends nothing: a record is a
 * person's word that a kept file was sent. The database refuses the same records but for the day,
 * where it refuses only what is before the release in every time zone (migrations 0038 and 0091);
 * this is the check that answers with a sentence.
 */

/**
 * Whether a person records a distribution of a package of a client (decision 6): operations, or
 * investor relations entitled to the client, whatever second role lets them read it.
 */
export const mayRecordDistribution = (
  roles: readonly string[],
  clientIds: readonly string[],
  clientId: string,
): boolean =>
  roles.includes('operations') ||
  (roles.includes('investor_relations') && clientIds.includes(clientId));

/**
 * What a record is judged on: the package, the file it names, the day sent and the clock's day.
 * All days are of the clock's own zone: a file released and sent in the evening is sent that day.
 */
export interface DistributionFacts {
  state: string;
  /** The day the package was released, YYYY-MM-DD; null while it has not been. */
  releasedOn: string | null;
  /** Whether the file named is one the package serves: a file of its current approval. */
  fileServed: boolean;
  /** The day the file was sent, YYYY-MM-DD. */
  sentOn: string;
  /** The clock's day, YYYY-MM-DD. */
  today: string;
}

/**
 * The sentence that refuses a record, or null for one that stands: the package is Released, the
 * file is one it serves, and the day is neither after the clock's day nor before the release day.
 * Dates are YYYY-MM-DD, which order as text.
 */
export function distributionRefusal(facts: DistributionFacts): string | null {
  if (facts.state !== 'Released' || facts.releasedOn === null)
    return 'A distribution is recorded only for a Released package, and this package is not released yet.';
  if (!facts.fileServed)
    return 'The package serves no such file: record one of the files the package lists.';
  if (facts.sentOn > facts.today)
    return `${dateWords(facts.sentOn)} is after today, ${dateWords(facts.today)}: record a distribution once the file has been sent.`;
  if (facts.sentOn < facts.releasedOn)
    return `${dateWords(facts.sentOn)} is before the package was released on ${dateWords(facts.releasedOn)}: a file is not sent before its package is released.`;
  return null;
}
