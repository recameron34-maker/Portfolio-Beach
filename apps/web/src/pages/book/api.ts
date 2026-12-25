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
  bookOrigins,
  bookReading,
  bookRecordCounts,
  bookRecordList,
  doublePair,
  doubles,
  intakeFile,
  takeBack,
  takeBacksWaiting,
} from '@pb/contracts';
import type {
  BookCommandBody,
  BookEntryBody,
  BookFile,
  BookKind,
  BookReading,
  BookRecord,
  BookTotalsBody,
  BookUploadBody,
  RelationKind,
  DoubleCommandBody,
  DoubleKind,
  DoublePair,
  TakeBack,
  TakeBackCommandBody,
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

/** What was asked for came too late: by then it was asked for, decided or withdrawn already. */
class TooLateError extends Error {
  constructor() {
    super('Somebody was a moment quicker. How it stands now is shown here.');
    this.name = 'TooLateError';
  }
}

/**
 * Whether the portal said no, and so did nothing. A failure on the way, or no answer at all, says
 * nothing of that: what was asked may have been done.
 */
export const isRefused = (error: unknown): boolean =>
  error instanceof TooLateError || (error instanceof ApiError && error.status < 500);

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
  error instanceof OutcomeUnknownError || error instanceof TooLateError
    ? error.message
    : `${stands} ${describeActionError(error)}`;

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

const recordsPath = (
  kind: BookKind,
  q: string,
  cursor: string | null,
  limit: number,
  client?: string,
): string => {
  const params = new URLSearchParams({ limit: String(limit) });
  if (q !== '') params.set('q', q.slice(0, MOST_SOUGHT));
  if (client !== undefined) params.set('client', client);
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

/**
 * Every record of a kind that goes by these words, or all of them, however many pages they take;
 * with the id of a client, those about that client.
 */
export async function everyRecord(kind: BookKind, q = '', client?: string): Promise<BookRecord[]> {
  const records: BookRecord[] = [];
  const asked = new Set<string>();
  let cursor: string | null = null;
  do {
    const page: z.infer<typeof bookRecordList> = await api(
      recordsPath(kind, q, cursor, BOOK_RECORDS_AT_ONCE, client),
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

/** What is kept of one client: its people, the meetings with it, what it asked (decision 0041 D40). */
export function recordsOfClientQuery(kind: RelationKind, client: string) {
  return queryOptions({
    ...ASKED_AT_ONCE,
    queryKey: ['book-records', kind, 'of', client],
    queryFn: () => everyRecord(kind, '', client),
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

/* ---- Taking back what a file or a form wrote (decision 0041 D39) ---- */

const takeBackPath = (fileId: string): string =>
  `/api/v1/book/files/${encodeURIComponent(fileId)}/take-back`;

const askTakeBack = (fileId: string): Promise<TakeBack> => api(takeBackPath(fileId), takeBack);

/** What taking it back would do now. Never from memory: later work may rest on it by now. */
export function takeBackQuery(fileId: string) {
  return queryOptions({
    ...ASKED_AT_ONCE,
    queryKey: ['book-file', fileId, 'take-back'],
    queryFn: () => askTakeBack(fileId),
    staleTime: 0,
    retry: retryUnlessUnavailable,
  });
}

/** What was asked to be taken back and waits for somebody else. */
export const takeBacksQuery = queryOptions({
  ...ASKED_AT_ONCE,
  queryKey: ['book-take-backs'],
  queryFn: () => api('/api/v1/book/take-backs', takeBacksWaiting),
  retry: retryUnlessUnavailable,
});

/** The files and forms a record came from or was changed by. */
export function originsQuery(kind: BookKind, recordId: string) {
  return queryOptions({
    ...ASKED_AT_ONCE,
    queryKey: ['book-records', kind, 'origins', recordId],
    queryFn: () =>
      api(`/api/v1/book/records/${kind}/${encodeURIComponent(recordId)}/origins`, bookOrigins),
    retry: retryUnlessUnavailable,
  });
}

/** How many requests there were, and whether one waits: what a command of these changes. */
const asked = ({ open, earlier }: Pick<TakeBack | DoublePair, 'open' | 'earlier'>): string =>
  JSON.stringify([open?.id, earlier.length]);

/**
 * Asks, approves, refuses or withdraws. When the answer is lost it may have been done all the same,
 * and when it comes too late somebody else did it. So what stands is asked for, and "Nothing was
 * done" is only said when nothing was.
 */
async function decideOn<T extends TakeBack | DoublePair>(
  shown: T,
  send: () => Promise<T>,
  look: () => Promise<T>,
): Promise<T> {
  try {
    return await send();
  } catch (error) {
    const isLost = !isRefused(error);
    if (!isLost && !(error instanceof ApiError && error.status === 409)) throw error;
    const now = await look().catch(() => null);
    if (now === null) throw isLost ? new OutcomeUnknownError() : error;
    if (asked(now) === asked(shown)) throw error;
    if (!isLost) throw new TooLateError();
    return now;
  }
}

export function useTakeBackCommand(): UseMutationResult<
  TakeBack,
  Error,
  { shown: TakeBack; body: TakeBackCommandBody }
> {
  const queryClient = useQueryClient();
  return useBookWrite(async ({ shown, body }) => {
    const { fileId } = shown;
    const now = await decideOn(
      shown,
      () => post(`${takeBackPath(fileId)}/commands`, takeBack, body),
      () => askTakeBack(fileId),
    );
    queryClient.setQueryData(takeBackQuery(fileId).queryKey, now);
    return now;
  });
}

/* ---- Two records that are one (decision 0041 D39) ---- */

/** The records of a pair as the address names them: the one that would stay first. */
export interface PairIds {
  kind: DoubleKind;
  stays: string;
  leaves: string;
}
const pairPath = ({ kind, stays, leaves }: PairIds): string =>
  `/api/v1/book/doubles/${kind}/${encodeURIComponent(stays)}/${encodeURIComponent(leaves)}`;

const askPair = (ids: PairIds): Promise<DoublePair> => api(pairPath(ids), doublePair);

/** What is likely one, what waits for somebody else and what was joined. */
export const doublesQuery = queryOptions({
  ...ASKED_AT_ONCE,
  queryKey: ['book-doubles'],
  queryFn: () => api('/api/v1/book/doubles', doubles),
  retry: retryUnlessUnavailable,
});

/** The two side by side. Never from memory: what names them may be another today. */
export function pairQuery(ids: PairIds) {
  return queryOptions({
    ...ASKED_AT_ONCE,
    queryKey: ['book-doubles', ids.kind, ids.stays, ids.leaves],
    queryFn: () => askPair(ids),
    staleTime: 0,
    retry: retryUnlessUnavailable,
  });
}

/** One command on a pair. The answer is the pair as it now stands, under the address it is read at. */
export function usePairCommand(): UseMutationResult<
  DoublePair,
  Error,
  { ids: PairIds; shown: DoublePair; body: DoubleCommandBody }
> {
  const queryClient = useQueryClient();
  return useBookWrite(async ({ ids, shown, body }) => {
    const now = await decideOn(
      shown,
      () => post(`${pairPath(ids)}/commands`, doublePair, body),
      () => askPair(ids),
    );
    queryClient.setQueryData(pairQuery(ids).queryKey, now);
    return now;
  });
}

/** That two of the list are two: said there, without a look at both. */
export const useAreTwo = (): UseMutationResult<DoublePair, Error, PairIds> =>
  useBookWrite((ids: PairIds) =>
    post(`${pairPath(ids)}/commands`, doublePair, { command: 'apart' }),
  );
