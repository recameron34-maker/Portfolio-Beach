import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import type { QueryClient, UseMutationResult } from '@tanstack/react-query';
import type { z } from 'zod';
import {
  closingMonth,
  comingBackList,
  committee,
  dealDossier,
  decisionList,
  offerLog,
  teamList,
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
  DecisionQuery,
  IcVoteBody,
  OfferLogQuery,
  PaperKind,
  PaperPartBody,
  SplitBody,
  SplitCommandBody,
} from '@pb/contracts';
import { api } from '../../api/client.js';
import { describeActionError } from '../../app/mutations.js';
import { fetchNamedFile } from '../../app/queries.js';
import { downloadBytes, downloadStartedWords } from '../../lib/download.js';
import { retryUnlessUnavailable } from '../../lib/unavailable.js';
import { blockedTitle, resultSuffix } from '../../lib/workflow.js';
import type { ActionLog } from '../../lib/workflow.js';
import { mayUse, routeRoles } from './pipeline.js';

/*
 * Reads and writes of what stands beside a deal, and of what is learned from all of them (docs/04
 * M5, over DEAL_ROUTES). Every command on a deal answers with all that stands beside it again.
 */

const at = (id: string, ...parts: string[]): string =>
  ['/api/v1/opportunities', id, ...parts.map(encodeURIComponent)].join('/');

/** `path` with what is set of a search, in the order it is given. */
function withSearch(path: string, search: Record<string, string | number | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(search))
    if (value !== undefined && value !== '') params.set(key, String(value));
  const text = params.toString();
  return text === '' ? path : `${path}?${text}`;
}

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
  read(['deal-lists', 'offers', search], withSearch('/api/v1/deals/offers', search), offerLog);

/** The decisions a search finds; the route's own limit where none is said. */
export type DecisionSearchQuery = Partial<DecisionQuery>;
export const decisionsQuery = (search: DecisionSearchQuery = {}) =>
  read(
    ['deal-lists', 'decisions', search],
    withSearch('/api/v1/deals/decisions', search),
    decisionList,
  );

export const comingBackQuery = read(
  ['deal-lists', 'coming-back'],
  '/api/v1/deals/coming-back',
  comingBackList,
);

/** The people a deal can be given to. */
export const teamQuery = read(['team'], '/api/v1/deals/team', teamList);
export const committeeQuery = read(['committee'], '/api/v1/committee', committee);

/** The closings of a month; '' for the one that asks for somebody first, which the API picks. */
export const closingMonthQuery = (month: string) =>
  read(
    ['deal-lists', 'closing-month', month],
    withSearch('/api/v1/closings', { month }),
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
  sendPaper: (id: string, kind: PaperKind): DealCommand => post(id, at(id, 'papers'), { kind }),
};

/** What a command on a deal can change besides what stands beside it. */
const CHANGED = [['opportunity'], ['opportunities'], ['deal-lists'], ['audit']] as const;

function refresh(queryClient: QueryClient, keys: readonly (readonly string[])[]): void {
  void Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}

export function useDealCommand(): UseMutationResult<DealDossier, Error, DealCommand> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ method, path, body }: DealCommand) => send(method, path, dealDossier, body),
    onSuccess: (dossier) => {
      queryClient.setQueryData(['opportunity-dossier', dossier.opportunityId], dossier);
      refresh(queryClient, CHANGED);
    },
  });
}

export function useSetCommittee(): UseMutationResult<Committee, Error, CommitteeBody> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CommitteeBody) => send('PUT', '/api/v1/committee', committee, body),
    onSuccess: (set) => {
      queryClient.setQueryData(['committee'], set);
      refresh(queryClient, [['opportunity-dossier'], ['audit']]);
    },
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
      refresh(queryClient, [['deal-lists', 'closing-month'], ['audit']]);
    },
  });
}

/* Files the API makes or kept: each is handed to the browser and said to have been started. */

async function save(path: string, fallbackName: string): Promise<string> {
  const { bytes, mediaType, fileName } = await fetchNamedFile(path, fallbackName);
  downloadBytes(fileName, bytes, mediaType);
  return downloadStartedWords(fileName);
}

export const savePaperDraft = (id: string, kind: PaperKind): Promise<string> =>
  save(
    withSearch(at(id, 'papers', 'draft'), { kind }),
    kind === 'committee' ? 'committee-paper-draft.docx' : 'first-look-draft.pptx',
  );
export const savePaper = (id: string, paper: { id: string; fileName: string }): Promise<string> =>
  save(at(id, 'papers', paper.id, 'file'), paper.fileName);
export const saveMinute = (id: string, decisionId: string): Promise<string> =>
  save(at(id, 'ic-decisions', decisionId, 'minute'), 'minute.docx');
export const saveClosingMemo = (closingId: string): Promise<string> =>
  save(`/api/v1/closings/${encodeURIComponent(closingId)}/memo`, 'closing-memo.docx');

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
