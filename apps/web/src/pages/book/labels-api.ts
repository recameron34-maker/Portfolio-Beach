import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import type { QueryClient, QueryKey, UseMutationResult } from '@tanstack/react-query';
import {
  labelsOfFile,
  mayCall,
  papersByManager,
  rememberedLabel,
  rowVersionEtag,
} from '@pb/contracts';
import type {
  LabelCommandBody,
  LabelProposalBody,
  LabelsOfFile,
  RememberedLabel,
} from '@pb/contracts';
import { api, ApiError } from '../../api/client.js';
import { describeActionError, invalidate, post } from '../../app/mutations.js';
import { AUDITED_READ_STALE_MS } from '../../app/queries.js';
import { retryUnlessUnavailable } from '../../lib/unavailable.js';

/*
 * What the papers of a manager call a figure (docs/18 section 29, decision 0041 D41): what was
 * given by hand of a file, every label by manager, and the steps a label takes. A step carries the
 * row version the person was shown, so one that somebody moved meanwhile is not moved twice.
 */

const LABELS: QueryKey = ['labels'];
const ofFile = (id: string): QueryKey => [...LABELS, 'file', id];

/** Whether these roles are asked, on the page of a file, what its manager calls a figure. */
export const readsLabels = (roles: readonly string[]): boolean =>
  mayCall(roles, 'GET', '/book/files/{id}/labels');
export const proposesLabels = (roles: readonly string[]): boolean =>
  mayCall(roles, 'POST', '/book/files/{id}/labels');

/** The papers by manager with what needed a hand, and every label. */
export const labelsQuery = queryOptions({
  queryKey: LABELS,
  queryFn: () => api('/api/v1/data/labels', papersByManager),
  retry: retryUnlessUnavailable,
  staleTime: AUDITED_READ_STALE_MS,
});

/** What was given by hand of one file whose rows are on record. */
export const fileLabelsQuery = (id: string) =>
  queryOptions({
    queryKey: ofFile(id),
    queryFn: () => api(`/api/v1/book/files/${encodeURIComponent(id)}/labels`, labelsOfFile),
    retry: retryUnlessUnavailable,
  });

/** What a step of a label changes: the label wherever it is shown, and the trail. */
const changed = (queryClient: QueryClient): void => invalidate(queryClient, [LABELS, ['audit']]);

/**
 * Has the label of a figure remembered. It is tried on the papers of the manager first, which
 * takes a moment each, so the answer may take a while.
 */
export function useRememberLabel(
  fileId: string,
): UseMutationResult<RememberedLabel, Error, LabelProposalBody> {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: 'always',
    mutationFn: (body: LabelProposalBody) =>
      post(`/api/v1/book/files/${encodeURIComponent(fileId)}/labels`, rememberedLabel, body),
    onSuccess: (label, { rowId, field }) => {
      // Shown at once, where it was asked for: the lists follow.
      queryClient.setQueryData<LabelsOfFile>(ofFile(fileId), (before) =>
        before === undefined
          ? before
          : {
              ...before,
              items: before.items.map((item) =>
                item.rowId === rowId && item.field.key === field
                  ? { ...item, remembered: label }
                  : item,
              ),
            },
      );
      changed(queryClient);
    },
  });
}

export interface LabelStep {
  label: Pick<RememberedLabel, 'id' | 'rowVersion'>;
  body: LabelCommandBody;
}

export function useLabelCommand(): UseMutationResult<RememberedLabel, Error, LabelStep> {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: 'always',
    mutationFn: ({ label: { id, rowVersion }, body }: LabelStep) =>
      api(`/api/v1/remembered-labels/${encodeURIComponent(id)}/commands`, rememberedLabel, {
        method: 'POST',
        headers: { 'if-match': rowVersionEtag(rowVersion) },
        body: JSON.stringify(body),
      }),
    // What refuses a step is most often what somebody else did meanwhile: it is read again.
    onSettled: () => changed(queryClient),
  });
}

/** Why a step was not taken, in the portal's own words. */
export const whyNoStep = (error: unknown): string =>
  error instanceof ApiError && error.status === 412
    ? 'Someone changed this label first, so nothing was done. The page now shows it as it stands.'
    : describeActionError(error);
