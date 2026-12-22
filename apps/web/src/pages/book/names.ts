import { useQuery } from '@tanstack/react-query';
import type { BookKind, BookParty, BookRecord } from '@pb/contracts';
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
