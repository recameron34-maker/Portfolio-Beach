import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import type { QueryKey, UseMutationResult } from '@tanstack/react-query';
import { rowVersionEtag, scheduleEntriesAdded, scheduleEntryRow } from '@pb/contracts';
import type {
  ScheduleCommandBody,
  ScheduleEntriesAdded,
  ScheduleEntriesBody,
  ScheduleEntryBody,
  ScheduleEntryRow,
} from '@pb/contracts';
import { api, ApiError } from '../../api/client.js';
import { describeActionError, invalidate, post } from '../../app/mutations.js';
import { retryUnlessUnavailable } from '../../lib/unavailable.js';
import { sentence } from '../book/book.js';

/*
 * The team's own entries as they are written (docs/18 section 26). The days they fall on come with
 * everything else in the calendar, which is read again after every write (DUE_KEYS in
 * app/mutations.ts).
 */

const BASE = '/api/v1/schedule-entries';
const KEYS: QueryKey[] = [['schedule-entry'], ['audit']];

/** One entry with its note, its days left out and who wrote it. */
export const entryQuery = (id: string) =>
  queryOptions({
    queryKey: ['schedule-entry', id],
    queryFn: () => api(`${BASE}/${encodeURIComponent(id)}`, scheduleEntryRow),
    retry: retryUnlessUnavailable,
  });

/** What refuses a write is most often what somebody else did to the entry: it is read again. */
function useEntryWrite<V, R = ScheduleEntryRow>(
  write: (variables: V) => Promise<R>,
): UseMutationResult<R, Error, V> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: write,
    onSettled: () => invalidate(queryClient, KEYS),
  });
}

export const useAddEntry = (): UseMutationResult<ScheduleEntryRow, Error, ScheduleEntryBody> =>
  useEntryWrite((body: ScheduleEntryBody) => post(BASE, scheduleEntryRow, body));

/** Several in one go: all of them are added, or none is. */
export const useAddEntries = (): UseMutationResult<
  ScheduleEntriesAdded,
  Error,
  ScheduleEntriesBody
> =>
  useEntryWrite((body: ScheduleEntriesBody) => post(`${BASE}/batch`, scheduleEntriesAdded, body));

export interface EntryCommand {
  id: string;
  /** The version of the entry as the person was shown it. */
  rowVersion: number;
  body: ScheduleCommandBody;
}

export const useEntryCommand = (): UseMutationResult<ScheduleEntryRow, Error, EntryCommand> =>
  useEntryWrite(({ id, rowVersion, body }: EntryCommand) =>
    api(`${BASE}/${encodeURIComponent(id)}/commands`, scheduleEntryRow, {
      method: 'POST',
      headers: { 'if-match': rowVersionEtag(rowVersion) },
      body: JSON.stringify(body),
    }),
  );

/** Whether somebody else changed the entry after it was shown. */
export const isChangedMeanwhile = (error: unknown): boolean =>
  error instanceof ApiError && error.status === 412;

/** What the API would not take: under the field it names, or else in words of its own. */
export function entryRefusal<F extends string>(
  error: unknown,
  isField: (path: string) => path is F,
): { fields: Partial<Record<F, string>>; rest: string[] } {
  const issues =
    error instanceof ApiError && error.status === 400 ? (error.problem.errors ?? []) : [];
  const fields: Partial<Record<F, string>> = {};
  for (const { path, message } of issues) {
    const field = path.split('.')[0] ?? '';
    if (isField(field)) fields[field] ??= sentence(message);
  }
  return Object.keys(fields).length > 0
    ? { fields, rest: [] }
    : { fields, rest: [describeActionError(error)] };
}
