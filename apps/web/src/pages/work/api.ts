import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import type { QueryClient, QueryKey, UseMutationResult } from '@tanstack/react-query';
import {
  commentPage,
  commentRow,
  commentsOpened,
  peopleList,
  rowVersionEtag,
  taskPage,
  taskRow,
  workPage,
} from '@pb/contracts';
import type {
  CommentCreateBody,
  CommentRow,
  CommentsOpened,
  RecordKey,
  TaskCommandBody,
  TaskCreateBody,
  TaskRow,
  WorkKind,
  WorkWho,
} from '@pb/contracts';
import { api, ApiError } from '../../api/client.js';
import { describeActionError, invalidate, post } from '../../app/mutations.js';
import { retryUnlessUnavailable } from '../../lib/unavailable.js';

/*
 * The reads and writes of My work, of tasks and of comments (docs/18 section 26). The list is read
 * again whenever its page is opened, and after a step that is taken on it (invalidate in
 * app/mutations.ts).
 */

const BASE = '/api/v1';

export interface WorkAsked {
  who: WorkWho;
  kind?: WorkKind | undefined;
  investmentId?: string | undefined;
  /** The reader's own day: near midnight it is not the clock's. */
  on: string;
}

/** Everything that waits, worked out as it is asked for: what is on screen stays while it is read again. */
export function workQuery({ who, kind, investmentId, on }: WorkAsked) {
  const asked = new URLSearchParams({ who });
  if (kind !== undefined) asked.set('kind', kind);
  if (investmentId !== undefined) asked.set('investmentId', investmentId);
  asked.set('on', on);
  const search = asked.toString();
  return queryOptions({
    queryKey: ['work', search],
    queryFn: () => api(`${BASE}/work?${search}`, workPage),
    retry: retryUnlessUnavailable,
  });
}

/** Whom a task or a deal can be given to, a comment can name and a committee can be made of. */
export const peopleQuery = queryOptions({
  queryKey: ['people'],
  queryFn: () => api(`${BASE}/people`, peopleList),
  retry: retryUnlessUnavailable,
});

const ofRecord = ({ entity, id }: RecordKey): string =>
  new URLSearchParams({ entity, entityId: id }).toString();

/** The most a page shows of a list that only grows: what is finished, what was said. */
const MOST = 200;

/** The tasks about a record, or every one the reader reads. */
export function tasksQuery(about: RecordKey | null, state: TaskRow['state']) {
  const which = about === null ? '' : `${ofRecord(about)}&`;
  return queryOptions({
    queryKey: ['tasks', about?.entity ?? 'any', about?.id ?? 'any', state],
    queryFn: () => api(`${BASE}/tasks?${which}state=${state}&limit=${String(MOST)}`, taskPage),
    retry: retryUnlessUnavailable,
  });
}

export function commentsQuery(about: RecordKey) {
  return queryOptions({
    queryKey: ['comments', about.entity, about.id],
    queryFn: () => api(`${BASE}/comments?${ofRecord(about)}&limit=${String(MOST)}`, commentPage),
    retry: retryUnlessUnavailable,
  });
}

const TASK_KEYS: QueryKey[] = [['tasks'], ['audit']];
const COMMENT_KEYS: QueryKey[] = [['comments'], ['audit']];

/** What refuses a write to a task is most often what somebody else did to it: it is read again. */
function useTaskWrite<V>(
  write: (variables: V) => Promise<TaskRow>,
): UseMutationResult<TaskRow, Error, V> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: write,
    onSettled: () => invalidate(queryClient, TASK_KEYS),
  });
}

export const useAddTask = (): UseMutationResult<TaskRow, Error, TaskCreateBody> =>
  useTaskWrite((body: TaskCreateBody) => post(`${BASE}/tasks`, taskRow, body));

export interface TaskCommandVariables {
  id: string;
  /** The version of the task as the person was shown it. */
  rowVersion: number;
  body: TaskCommandBody;
}

export const useTaskCommand = (): UseMutationResult<TaskRow, Error, TaskCommandVariables> =>
  useTaskWrite(({ id, rowVersion, body }: TaskCommandVariables) =>
    api(`${BASE}/tasks/${encodeURIComponent(id)}/commands`, taskRow, {
      method: 'POST',
      headers: { 'if-match': rowVersionEtag(rowVersion) },
      body: JSON.stringify(body),
    }),
  );

export function useAddComment(): UseMutationResult<CommentRow, Error, CommentCreateBody> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CommentCreateBody) => post(`${BASE}/comments`, commentRow, body),
    // A deal says how much was said about each of its diligence tasks.
    onSuccess: (_said, { about }) =>
      invalidate(
        queryClient,
        about.entity === 'deal.diligence_task' ? [...COMMENT_KEYS, ['opportunity']] : COMMENT_KEYS,
      ),
  });
}

/** The reader has the record open: the comments on it that name them stop waiting. */
export function openComments(queryClient: QueryClient, about: RecordKey): Promise<CommentsOpened> {
  return post(`${BASE}/comments/opened`, commentsOpened, { about }).then((done) => {
    invalidate(queryClient, []);
    return done;
  });
}

/** The fields of a task as its form names them, for a request that was not valid (400, 422). */
const TASK_FIELDS: Readonly<Record<string, string>> = {
  title: 'What',
  about: 'About',
  ownerId: 'For whom',
  dueDate: 'Due',
  question: 'Asked by',
  note: 'Note',
};

/** The sentence for a refused write of a task; one somebody moved first says so. */
export function describeTaskError(error: unknown): string {
  if (error instanceof ApiError && error.status === 412)
    return 'Someone changed this task first, so nothing was done. The page now shows it as it stands.';
  return describeActionError(error, (path) => TASK_FIELDS[path.split('.')[0] ?? ''] ?? null);
}
