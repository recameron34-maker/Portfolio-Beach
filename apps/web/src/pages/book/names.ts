import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { BookKind, BookParty, BookRecord } from '@pb/contracts';
import type { BookField } from '@pb/validation';
import { teamQuery } from '../pipeline/deal-api.js';
import { everyRecordQuery } from './api.js';

/** The kind whose records a name stands for. An investment and a commitment have no name of their own. */
const KIND_OF: Partial<Record<BookParty, BookKind>> = {
  vehicle: 'vehicle',
  sponsor: 'sponsor',
  fund: 'fund',
  company: 'company',
  client: 'client',
};

const NONE: readonly BookRecord[] = [];

export interface KnownRecords {
  records: readonly BookRecord[];
  /** Every one of them is here, so a name that is not among them is a new one. */
  known: boolean;
}

/** What is on record of the sort a field names: its suggestions, and whether a name is new. */
export function useKnownRecords(party: BookParty | undefined): KnownRecords {
  const kind = party === undefined ? undefined : KIND_OF[party];
  const query = useQuery({ ...everyRecordQuery(kind ?? 'vehicle'), enabled: kind !== undefined });
  return kind === undefined
    ? { records: NONE, known: false }
    : { records: query.data ?? NONE, known: query.isSuccess };
}

/** Whether a field holds the name a record of the kind goes by, and not the name of another record. */
export const isOwnName = (kind: BookKind, party: BookParty | undefined): boolean =>
  party !== undefined && KIND_OF[party] === kind;

/** The name a record goes by. */
export const nameOf = (party: BookParty, record: BookRecord): string =>
  record.values[party] ?? record.title;

/** Plain text that nearly always names somebody of the team, or a fund on record. */
const SUGGESTS: Readonly<Record<string, 'people' | 'fund'>> = {
  owner: 'people',
  previousFund: 'fund',
};

/**
 * The names a field offers as it is typed in: the records of the sort it names, or what a plain
 * text field nearly always holds. Undefined for a field that offers nothing.
 */
export function useNamesOffered(
  { key, party }: BookField,
  records: readonly BookRecord[],
): readonly string[] | undefined {
  const suggests = party === undefined ? SUGGESTS[key] : undefined;
  const team = useQuery({ ...teamQuery, enabled: suggests === 'people' });
  const funds = useKnownRecords(suggests === 'fund' ? 'fund' : undefined).records;
  return useMemo(() => {
    if (party !== undefined) return records.map((one) => nameOf(party, one));
    if (suggests === undefined) return undefined;
    return suggests === 'people'
      ? (team.data?.items ?? []).map((person) => person.name)
      : funds.map((one) => nameOf('fund', one));
  }, [party, records, suggests, team.data, funds]);
}
