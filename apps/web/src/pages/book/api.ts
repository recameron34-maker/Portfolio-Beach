import {
  infiniteQueryOptions,
  queryOptions,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import type { UseMutationResult } from '@tanstack/react-query';
import { z } from 'zod';
import {
  BOOK_RECORDS_AT_ONCE,
  bookFile,
  bookReading,
  bookRecordCounts,
  bookRecordList,
  bookSaleStart,
  intakeFile,
} from '@pb/contracts';
import type {
  BookCommandBody,
  BookEntryBody,
  BookFile,
  BookKind,
  BookReading,
  BookRecord,
  BookSaleBody,
  BookTotalsBody,
  BookUploadBody,
} from '@pb/contracts';
import { api, ApiError, withFilters } from '../../api/client.js';
import { describeActionError, post } from '../../app/mutations.js';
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

/** Keeps with a file what totals of it should be. Lines that are not named stay as they are. */
export const giveTotals = (id: string, body: BookTotalsBody): Promise<BookFile> =>
  post(`/api/v1/book/files/${encodeURIComponent(id)}/totals`, bookFile, body);

export const enterRecord = (body: BookEntryBody): Promise<BookFile> =>
  post('/api/v1/book/entries', bookFile, body);

/**
 * Asked for even when the browser says that there is no connection. The query library would wait
 * for one and say nothing; this way the page says at once that nothing answers, and asks again by
 * itself when the connection is back.
 */
export const ASKED_AT_ONCE = { networkMode: 'always', refetchOnReconnect: true } as const;

const askBookFile = (id: string): Promise<BookFile> =>
  api(`/api/v1/book/files/${encodeURIComponent(id)}`, bookFile);

export function bookFileQuery(id: string) {
  return queryOptions({
    ...ASKED_AT_ONCE,
    queryKey: ['book-file', id],
    queryFn: () => askBookFile(id),
    retry: retryUnlessUnavailable,
  });
}

/**
 * Whether the portal said no, and so did nothing. A failure on the way, or no answer at all, says
 * nothing of that: what was asked may have been done.
 */
export const isRefused = (error: unknown): boolean =>
  error instanceof ApiError && error.status < 500;

/** No answer came back, and there is no asking what became of it. */
export class OutcomeUnknownError extends Error {
  constructor() {
    super(
      'No answer came back, so it is not known whether that was done. Try again when the portal answers: nothing is added twice.',
    );
    this.name = 'OutcomeUnknownError';
  }
}

/** What a person is told when what they asked for was not done: how it stands, then why. */
export const whyNotDone = (error: unknown, stands: string): string =>
  error instanceof OutcomeUnknownError ? error.message : `${stands} ${describeActionError(error)}`;

const standings = (file: Pick<BookFile, 'rows'>): string =>
  JSON.stringify(file.rows.map(({ id, status }) => [id, status]));

/**
 * Adds or turns down rows of a file taken in. When the answer is lost it may have been done all the
 * same, so the file itself is asked: "Nothing was added" is only said when nothing was.
 */
export async function commandFile(
  file: Pick<BookFile, 'id' | 'rows'>,
  body: BookCommandBody,
): Promise<BookFile> {
  try {
    return await commandBook(file.id, body);
  } catch (error) {
    if (isRefused(error)) throw error;
    const now = await askBookFile(file.id).catch(() => null);
    if (now === null) throw new OutcomeUnknownError();
    if (standings(now) === standings(file)) throw error;
    return now;
  }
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

export const takenInFiles = (cursor?: string): Promise<z.infer<typeof takenInPage>> =>
  api(
    withFilters('/api/v1/intake/files', { limit: String(LIST_LIMIT), source: 'book', cursor }),
    takenInPage,
  );
export const takenInQuery = queryOptions({
  ...ASKED_AT_ONCE,
  queryKey: ['intake-files', 'book'],
  queryFn: () => takenInFiles(),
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

/** A page of what is on record of a kind, by name. */
export const recordsPage = (kind: BookKind, q: string, cursor: string | null) =>
  api(recordsPath(kind, q, cursor, RECORDS_SHOWN), bookRecordList);
/** What is on record of a kind, by name, page by page. */
export function recordsQuery(kind: BookKind, q: string) {
  return infiniteQueryOptions({
    ...ASKED_AT_ONCE,
    queryKey: ['book-records', kind, 'list', q],
    queryFn: ({ pageParam }) => recordsPage(kind, q, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    retry: retryUnlessUnavailable,
  });
}

/** Whether anything of a kind is on record. */
export function anyRecordQuery(kind: BookKind) {
  return queryOptions({
    ...ASKED_AT_ONCE,
    queryKey: ['book-records', kind, 'any'],
    queryFn: async () =>
      (await api(recordsPath(kind, '', null, 1), bookRecordList)).items.length > 0,
    retry: retryUnlessUnavailable,
  });
}

/** How many records of each kind are on record: one request, however many there are. */
export const recordCountsQuery = queryOptions({
  ...ASKED_AT_ONCE,
  queryKey: ['book-records', 'counts'],
  queryFn: () => api('/api/v1/book/records', bookRecordCounts),
  retry: retryUnlessUnavailable,
});

/** Every record of a kind that goes by these words, or all of them, however many pages they take. */
export async function everyRecord(kind: BookKind, q = ''): Promise<BookRecord[]> {
  const records: BookRecord[] = [];
  const asked = new Set<string>();
  let cursor: string | null = null;
  do {
    const page: z.infer<typeof bookRecordList> = await api(
      recordsPath(kind, q, cursor, BOOK_RECORDS_AT_ONCE),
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

/** Every record of a kind: the names a form suggests, the download. */
export function everyRecordQuery(kind: BookKind) {
  return queryOptions({
    ...ASKED_AT_ONCE,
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
    ...ASKED_AT_ONCE,
    queryKey: ['book-records', kind, 'one', id],
    queryFn: async () => (await everyRecord(kind, name)).find((one) => one.id === id) ?? null,
    retry: retryUnlessUnavailable,
  });
}

/**
 * A change of the book is a change of every figure in the portal, and of what the files still
 * waiting on Add files are compared with, so everything on screen is asked for again. What the
 * pages that are not on screen were told before is forgotten: opened next, they would show it
 * first, and say for a moment that nothing is there of what was only just added.
 */
export function useBookWrite<V, R>(
  write: (value: V) => Promise<R>,
): UseMutationResult<R, Error, V> {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: 'always',
    mutationFn: write,
    // Not awaited: the result is said at once, and the lists follow. When nothing answers they
    // would fail as well, and take down the page with the form on it and all that was typed: they
    // are asked for the next time they are looked at.
    onSettled: (_result, error) => {
      if (error === null) queryClient.removeQueries({ type: 'inactive' });
      void queryClient.invalidateQueries({
        refetchType: error === null || isRefused(error) ? 'active' : 'none',
      });
    },
  });
}

/** Keeps one record from a form. When no answer comes back, nobody knows whether it was kept. */
export const useEnterRecord = (): UseMutationResult<BookFile, Error, BookEntryBody> =>
  useBookWrite(async (body: BookEntryBody) => {
    try {
      return await enterRecord(body);
    } catch (error) {
      throw isRefused(error) ? error : new OutcomeUnknownError();
    }
  });

/** How an investment stands on record on a day it may have been sold; on the day of its exit, or today, with none given. */
export function saleStartQuery(investmentId: string, soldOn: string | null) {
  const params = new URLSearchParams({ investmentId, ...(soldOn === null ? {} : { soldOn }) });
  return queryOptions({
    ...ASKED_AT_ONCE,
    queryKey: ['book-sale-start', investmentId, soldOn],
    queryFn: () => api(`/api/v1/book/sales/start?${params.toString()}`, bookSaleStart),
    retry: retryUnlessUnavailable,
  });
}

/** Keeps a sale from its form: all of its rows, or none. */
export const useRecordSale = (): UseMutationResult<BookFile, Error, BookSaleBody> =>
  useBookWrite(async (body: BookSaleBody) => {
    try {
      return await post('/api/v1/book/sales', bookFile, body);
    } catch (error) {
      throw isRefused(error) ? error : new OutcomeUnknownError();
    }
  });

/**
 * What a write was refused with when it only did not say why, in the portal's own words: a value
 * that is locked would change, or a total differs. Null for any other refusal.
 */
export const reasonWanted = (error: unknown): string | null =>
  error instanceof ApiError && (error.problem.errors ?? []).some(({ path }) => path === 'reason')
    ? error.message
    : null;

export interface FileCommand {
  /** The file as the person sees it. */
  file: Pick<BookFile, 'id' | 'rows'>;
  body: BookCommandBody;
  /** What has to be kept before it: a total typed a moment ago. */
  after?: Promise<void> | undefined;
}
/** The answer is the file as it now stands, so its page shows it at once and offers nothing twice. */
export function useFileCommand(): UseMutationResult<BookFile, Error, FileCommand> {
  const queryClient = useQueryClient();
  return useBookWrite(async ({ file, body, after }: FileCommand) => {
    await after;
    const now = await commandFile(file, body);
    queryClient.setQueryData(bookFileQuery(file.id).queryKey, now);
    return now;
  });
}

/**
 * Keeps totals given on the page of a file. The book stays as it is, so nothing else is asked for
 * again. One after the other: the answer of an older one never takes the place of a newer one's.
 */
export function useGiveTotals(id: string): UseMutationResult<BookFile, Error, BookTotalsBody> {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: 'always',
    scope: { id: `totals-${id}` },
    mutationFn: (body: BookTotalsBody) => giveTotals(id, body),
    onSuccess: (file) => queryClient.setQueryData(bookFileQuery(id).queryKey, file),
  });
}
