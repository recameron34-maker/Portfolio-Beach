import { dateWords } from '@pb/calc';

/*
 * The rules of the distribution log (docs/18 section 18, decision 0031 D27 and "As built: Group
 * E, S29 and S30"), written once for the API and for the static preview's routes: who records a
 * distribution of a package, the day a package was released, and what refuses a record. The
 * product sends nothing: a record is a person's word that a kept file was sent. The database
 * refuses the same records (migration 0038); this is the check that answers with a sentence.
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

/** The day a package was released, YYYY-MM-DD in UTC, as the API's clock counts days. */
export const releaseDay = (releasedAt: string): string =>
  new Date(releasedAt).toISOString().slice(0, 10);

/** What a record is judged on: the package, the file it names, the day sent and the clock's day. */
export interface DistributionFacts {
  state: string;
  /** When the package was released; null while it has not been. */
  releasedAt: string | null;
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
  if (facts.state !== 'Released' || facts.releasedAt === null)
    return 'A distribution is recorded only for a Released package, and this package is not released yet.';
  if (!facts.fileServed)
    return 'The package serves no such file: record one of the files the package lists.';
  if (facts.sentOn > facts.today)
    return `${dateWords(facts.sentOn)} is after today, ${dateWords(facts.today)}: record a distribution once the file has been sent.`;
  const released = releaseDay(facts.releasedAt);
  if (facts.sentOn < released)
    return `${dateWords(facts.sentOn)} is before the package was released on ${dateWords(released)}: a file is not sent before its package is released.`;
  return null;
}
