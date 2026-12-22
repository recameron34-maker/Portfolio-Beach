import {
  infiniteQueryOptions,
  queryOptions,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import type { UseMutationResult } from '@tanstack/react-query';
import { z } from 'zod';
import { bookFile, bookReading, bookRecordList, intakeFile } from '@pb/contracts';
import type {
  BookCommandBody,
  BookEntryBody,
  BookFile,
  BookKind,
  BookReading,
  BookRecord,
  BookUploadBody,
} from '@pb/contracts';
import { api, ApiError } from '../../api/client.js';
import { post } from '../../app/mutations.js';
import { LIST_LIMIT } from '../../app/queries.js';
import { retryUnlessUnavailable } from '../../lib/unavailable.js';

/*
 * The book's requests (decision 0041): read a file, take it in, add or turn down its rows, one
 * record from a form, and what is on record.
 */

/** Reads a file with what the person said about it and compares every row. It writes nothing. */
export const readBook = (body: BookUploadBody): Promise<BookReading> =>
  post('/api/v1/book/readings', bookReading, body);

export const takeBook = (body: BookUploadBody): Promise<BookFile> =>
  post('/api/v1/book/files', bookFile, body);

export const commandBook = (id: string, body: BookCommandBody): Promise<BookFile> =>
  post(`/api/v1/book/files/${encodeURIComponent(id)}/commands`, bookFile, body);

export const enterRecord = (body: BookEntryBody): Promise<BookFile> =>
  post('/api/v1/book/entries', bookFile, body);

export function bookFileQuery(id: string) {
  return queryOptions({
    queryKey: ['book-file', id],
    queryFn: () => api(`/api/v1/book/files/${encodeURIComponent(id)}`, bookFile),
    retry: retryUnlessUnavailable,
  });
}

/**
 * The files taken in, in the shape of the intake list they are part of. The source is read as
 * plain text: the list names every source there is, and these pages ask for their own.
 */
const takenInPage = z.object({
  items: z.array(intakeFile.extend({ source: z.string() })),
  nextCursor: z.string().nullable(),
});
export type TakenInFile = z.infer<typeof takenInPage>['items'][number];

export const takenInQuery = queryOptions({
  queryKey: ['intake-files', 'book'],
  queryFn: () => api(`/api/v1/intake/files?limit=${LIST_LIMIT}&source=book`, takenInPage),
  retry: retryUnlessUnavailable,
});

/** The API looks for this many characters at most; a name cut short finds its record as well. */
const MOST_SOUGHT = 200;

const recordsPath = (kind: BookKind, q: string, cursor: string | null, limit: number): string => {
  const params = new URLSearchParams({ limit: String(limit) });
  if (q !== '') params.set('q', q.slice(0, MOST_SOUGHT));
  if (cursor !== null) params.set('cursor', cursor);
  return `/api/v1/book/records/${kind}?${params.toString()}`;
};

/** How many records of a list are shown at first, and with each "Show more". */
export const RECORDS_SHOWN = 100;

/** What is on record of a kind, by name, page by page. */
export function recordsQuery(kind: BookKind, q: string) {
  return infiniteQueryOptions({
    queryKey: ['book-records', kind, 'list', q],
    queryFn: ({ pageParam }) => api(recordsPath(kind, q, pageParam, RECORDS_SHOWN), bookRecordList),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    retry: retryUnlessUnavailable,
  });
}

/** Whether anything of a kind is on record. */
export function anyRecordQuery(kind: BookKind) {
  return queryOptions({
    queryKey: ['book-records', kind, 'any'],
    queryFn: async () =>
      (await api(recordsPath(kind, '', null, 1), bookRecordList)).items.length > 0,
    retry: retryUnlessUnavailable,
  });
}

/** Every record of a kind that goes by these words, or all of them, however many pages they take. */
export async function everyRecord(kind: BookKind, q = ''): Promise<BookRecord[]> {
  const records: BookRecord[] = [];
  const asked = new Set<string>();
  let cursor: string | null = null;
  do {
    const page: z.infer<typeof bookRecordList> = await api(
      recordsPath(kind, q, cursor, LIST_LIMIT),
      bookRecordList,
    );
    records.push(...page.items);
    cursor = page.nextCursor;
    // A cursor that comes back would be read for ever; said instead of a count that never ends.
    if (cursor !== null && asked.has(cursor)) throw new Error('The list of records did not end.');
    if (cursor !== null) asked.add(cursor);
  } while (cursor !== null);
  return records;
}

/** Every record of a kind: the count on the Records page, the names a form suggests, the download. */
export function everyRecordQuery(kind: BookKind) {
  return queryOptions({
    queryKey: ['book-records', kind, 'all'],
    queryFn: () => everyRecord(kind),
    retry: retryUnlessUnavailable,
  });
}

/**
 * One record by its id, or null when it is not on record. The API finds records by their names, so
 * the page says a name this one goes by.
 */
export function oneRecordQuery(kind: BookKind, id: string, name: string) {
  return queryOptions({
    queryKey: ['book-records', kind, 'one', id],
    queryFn: async () => (await everyRecord(kind, name)).find((one) => one.id === id) ?? null,
    retry: retryUnlessUnavailable,
  });
}

/**
 * A change of the book is a change of every figure in the portal, and of what the files still
 * waiting on Add files are compared with, so everything on screen is asked for again.
 */
export function useBookWrite<V, R>(
  write: (value: V) => Promise<R>,
): UseMutationResult<R, Error, V> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: write,
    // Not awaited: the result is said at once, and the lists follow.
    onSettled: () => void queryClient.invalidateQueries(),
  });
}

export const useEnterRecord = (): UseMutationResult<BookFile, Error, BookEntryBody> =>
  useBookWrite(enterRecord);

/** Whether a write was refused only because it did not say why: a value that is locked would change. */
export const wantsReason = (error: unknown): boolean =>
  error instanceof ApiError && (error.problem?.errors ?? []).some((one) => one.path === 'reason');

export interface FileCommand {
  id: string;
  body: BookCommandBody;
}
/** The answer is the file as it now stands, so its page shows it at once and offers nothing twice. */
export function useFileCommand(): UseMutationResult<BookFile, Error, FileCommand> {
  const queryClient = useQueryClient();
  return useBookWrite(async ({ id, body }: FileCommand) => {
    const file = await commandBook(id, body);
    queryClient.setQueryData(bookFileQuery(id).queryKey, file);
    return file;
  });
}
