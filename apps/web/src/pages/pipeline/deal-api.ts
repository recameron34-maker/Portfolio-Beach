import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import type { QueryKey, UseMutationResult } from '@tanstack/react-query';
import type { z } from 'zod';
import {
  closingMonth,
  comingBackList,
  committee,
  dealDossier,
  decisionList,
  offerLog,
} from '@pb/contracts';
import type {
  BackgroundCheckBody,
  BackgroundCheckCommandBody,
  ClosingConfirmBody,
  ClosingMonth,
  Committee,
  CommitteeBody,
  ConflictCheckBody,
  DealDossier,
  DealFollowUpBody,
  DecisionList,
  IcVoteBody,
  OfferLogQuery,
  DealPaperKind,
  PaperPartBody,
  SplitBody,
  SplitCommandBody,
} from '@pb/contracts';
import type { DecisionSearch } from '@pb/workflows';
import { api, withFilters } from '../../api/client.js';
import { describeActionError, invalidate } from '../../app/mutations.js';
import { fetchNamedFile, LIST_LIMIT } from '../../app/queries.js';
import type { NamedFile } from '../../app/queries.js';
import { downloadBytes, downloadStartedWords } from '../../lib/download.js';
import { retryUnlessUnavailable } from '../../lib/unavailable.js';
import { blockedTitle, resultSuffix } from '../../lib/workflow.js';
import type { ActionLog } from '../../lib/workflow.js';
import type { MadeFile } from '../book/DownloadButton.js';
import { readAgainIfRefused } from './api.js';
import { mayUse, routeRoles } from './pipeline.js';

/*
 * Reads and writes of what stands beside a deal, and of what is learned from all of them (docs/04
 * M5, over DEAL_ROUTES). Every command on a deal answers with all that stands beside it again.
 */

const at = (id: string, ...parts: string[]): string =>
  ['/api/v1/opportunities', id, ...parts.map(encodeURIComponent)].join('/');

function read<T>(queryKey: readonly unknown[], path: string, schema: z.ZodType<T>) {
  return queryOptions({
    queryKey,
    queryFn: () => api(path, schema),
    retry: retryUnlessUnavailable,
  });
}

export const dossierQuery = (id: string) =>
  read(['opportunity-dossier', id], at(id, 'dossier'), dealDossier);

export const offerLogQuery = (search: OfferLogQuery = {}) =>
  read(['deal-lists', 'offers', search], withFilters('/api/v1/deals/offers', search), offerLog);

/** The decisions a search finds, the newest first, as many as one page of the list holds. */
export const decisionsPage = (search: DecisionSearch, cursor?: string): Promise<DecisionList> =>
  api(
    withFilters('/api/v1/deals/decisions', { limit: String(LIST_LIMIT), ...search, cursor }),
    decisionList,
  );
export const decisionsQuery = (search: DecisionSearch = {}) =>
  queryOptions({
    queryKey: ['deal-lists', 'decisions', search],
    queryFn: () => decisionsPage(search),
    retry: retryUnlessUnavailable,
  });

export const comingBackQuery = read(
  ['deal-lists', 'coming-back'],
  '/api/v1/deals/coming-back',
  comingBackList,
);

export const committeeQuery = read(['committee'], '/api/v1/committee', committee);

/** The closings of a month; '' for the one that asks for somebody first, which the API picks. */
export const closingMonthQuery = (month: string) =>
  read(
    ['deal-lists', 'closing-month', month],
    withFilters('/api/v1/closings', { month }),
    closingMonth,
  );

function send<T>(
  method: 'POST' | 'PUT',
  path: string,
  schema: z.ZodType<T>,
  body: unknown,
): Promise<T> {
  return api(path, schema, { method, body: JSON.stringify(body) });
}

/** One command on a deal, as `useDealCommand` sends it. */
export interface DealCommand {
  id: string;
  method: 'POST' | 'PUT';
  path: string;
  body: unknown;
}

const post = (id: string, path: string, body: unknown): DealCommand => ({
  id,
  method: 'POST',
  path,
  body,
});

export const dealCommand = {
  followUp: (id: string, body: DealFollowUpBody): DealCommand =>
    post(id, at(id, 'follow-ups'), body),
  conflictCheck: (id: string, body: ConflictCheckBody): DealCommand =>
    post(id, at(id, 'conflict-checks'), body),
  vote: (id: string, body: IcVoteBody): DealCommand => post(id, at(id, 'votes'), body),
  split: (id: string, body: SplitBody): DealCommand => post(id, at(id, 'splits'), body),
  answerSplit: (id: string, splitId: string, body: SplitCommandBody): DealCommand =>
    post(id, at(id, 'splits', splitId, 'commands'), body),
  backgroundCheck: (id: string, body: BackgroundCheckBody): DealCommand =>
    post(id, at(id, 'background-checks'), body),
  answerBackgroundCheck: (
    id: string,
    checkId: string,
    body: BackgroundCheckCommandBody,
  ): DealCommand => post(id, at(id, 'background-checks', checkId, 'commands'), body),
  writePart: (id: string, part: string, body: PaperPartBody): DealCommand => ({
    id,
    method: 'PUT',
    path: at(id, 'paper-parts', part),
    body,
  }),
  sendPaper: (id: string, kind: DealPaperKind): DealCommand => post(id, at(id, 'papers'), { kind }),
};

/** What a command on a deal can change besides what stands beside it. */
const CHANGED: QueryKey[] = [['opportunity'], ['opportunities'], ['deal-lists'], ['audit']];

export function useDealCommand(): UseMutationResult<DealDossier, Error, DealCommand> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ method, path, body }: DealCommand) => send(method, path, dealDossier, body),
    onSuccess: (dossier) => {
      queryClient.setQueryData(['opportunity-dossier', dossier.opportunityId], dossier);
      invalidate(queryClient, CHANGED);
    },
    onError: readAgainIfRefused(queryClient, [['opportunity-dossier'], ['opportunity']]),
  });
}

export function useSetCommittee(): UseMutationResult<Committee, Error, CommitteeBody> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CommitteeBody) => send('PUT', '/api/v1/committee', committee, body),
    onSuccess: (set) => {
      queryClient.setQueryData(['committee'], set);
      invalidate(queryClient, [['opportunity-dossier'], ['audit']]);
    },
    onError: readAgainIfRefused(queryClient, [['committee'], ['people']]),
  });
}

export function useConfirmClosing(): UseMutationResult<
  ClosingMonth,
  Error,
  { id: string; body: ClosingConfirmBody }
> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: ClosingConfirmBody }) =>
      send('POST', `/api/v1/closings/${encodeURIComponent(id)}/confirmations`, closingMonth, body),
    onSuccess: (month) => {
      queryClient.setQueryData(['deal-lists', 'closing-month', month.month], month);
      invalidate(queryClient, [['deal-lists', 'closing-month'], ['audit']]);
    },
    onError: readAgainIfRefused(queryClient, [['deal-lists', 'closing-month']]),
  });
}

/* Files the API makes or kept: each is handed to the browser and said to have been started. */

const fileAt = (path: string, fallbackName: string): MadeFile<NamedFile> => ({
  read: () => fetchNamedFile(path, fallbackName),
  make: ({ bytes, mediaType, fileName }) => {
    downloadBytes(fileName, bytes, mediaType);
    return Promise.resolve(downloadStartedWords(fileName));
  },
});

export const paperDraft = (id: string, kind: DealPaperKind): MadeFile<NamedFile> =>
  fileAt(
    withFilters(at(id, 'papers', 'draft'), { kind }),
    kind === 'committee' ? 'committee-paper-draft.docx' : 'first-look-draft.pptx',
  );
export const sentPaper = (
  id: string,
  paper: { id: string; fileName: string },
): MadeFile<NamedFile> => fileAt(at(id, 'papers', paper.id, 'file'), paper.fileName);
export const minuteOf = (id: string, decisionId: string): MadeFile<NamedFile> =>
  fileAt(at(id, 'ic-decisions', decisionId, 'minute'), 'minute.docx');
export const closingMemo = (closingId: string): MadeFile<NamedFile> =>
  fileAt(`/api/v1/closings/${encodeURIComponent(closingId)}/memo`, 'closing-memo.docx');

/** Sends a command on a deal and says what came of it in the page's one status line. */
export function useSay(log: ActionLog): {
  isBusy: boolean;
  say: (command: DealCommand, done: string, failed: string, after?: () => void) => void;
} {
  const send = useDealCommand();
  return {
    isBusy: send.isPending,
    say: (command, done, failed, after) =>
      send.mutate(command, {
        onSuccess: () => {
          log.record('good', `${done} ${resultSuffix()}`);
          after?.();
        },
        onError: (error) => log.record('bad', `${failed}: ${describeActionError(error)}`),
      }),
  };
}

/** Why a command on a deal is not for these roles, or null when it is. */
export function closedTo(
  roles: readonly string[],
  method: 'POST' | 'PUT',
  path: string,
): string | null {
  const allowed = routeRoles(method, path);
  return blockedTitle({ allowed: mayUse(roles, allowed), roles: allowed });
}
