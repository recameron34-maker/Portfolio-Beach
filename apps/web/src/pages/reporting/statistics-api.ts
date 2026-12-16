import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import type { QueryKey, UseMutationResult } from '@tanstack/react-query';
import { approvedStatistic, rowVersionEtag, statisticRegister } from '@pb/contracts';
import type { ApprovedStatistic, StatisticCommandBody, StatisticProposalBody } from '@pb/contracts';
import { api, ApiError } from '../../api/client.js';
import { describeActionError, invalidate } from '../../app/mutations.js';
import { retryUnlessUnavailable } from '../../lib/unavailable.js';

/*
 * The reads and writes of the approved statistics register (docs/18 section 21, decision 0031
 * S29), beside the Disclosures tab that shows them (the pattern of disclosures-api.ts). Both
 * writes are idempotent (the client names each with a key); a command carries the row version
 * the person was shown as If-Match, so a statistic somebody moved meanwhile is refused instead of
 * being moved twice.
 */

const BASE = '/api/v1/approved-statistics';

/**
 * The register, newest as-of date first, with the API clock's day. Asked for only by a role that
 * reads it (enabled), so no one else sends a request the API would answer 404.
 */
export function statisticRegisterQuery(enabled: boolean) {
  return queryOptions({
    queryKey: ['approved-statistics'],
    queryFn: () => api(BASE, statisticRegister),
    retry: retryUnlessUnavailable,
    enabled,
  });
}

const REGISTER: QueryKey[] = [['approved-statistics']];

/** The reads a register write changes: the register, and the audit trail every write adds to. */
const REGISTER_KEYS: QueryKey[] = [...REGISTER, ['audit']];

/** POST /approved-statistics: a statistic of the register, proposed (investor relations); the API counts its value. */
export function useProposeStatistic(): UseMutationResult<
  ApprovedStatistic,
  Error,
  StatisticProposalBody
> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: StatisticProposalBody) =>
      api(BASE, approvedStatistic, { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: () => invalidate(queryClient, REGISTER_KEYS),
    // What refuses a write is most often what somebody else wrote meanwhile: read it again.
    onError: () => invalidate(queryClient, REGISTER),
  });
}

export interface StatisticCommandVariables {
  id: string;
  /** The row version of the statistic as the person was shown it. */
  rowVersion: number;
  body: StatisticCommandBody;
}

/** POST /approved-statistics/{id}/commands: approve or withdraw (an approver), the row version shown as If-Match. */
export function useStatisticCommand(): UseMutationResult<
  ApprovedStatistic,
  Error,
  StatisticCommandVariables
> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, rowVersion, body }: StatisticCommandVariables) =>
      api(`${BASE}/${encodeURIComponent(id)}/commands`, approvedStatistic, {
        method: 'POST',
        headers: { 'if-match': rowVersionEtag(rowVersion) },
        body: JSON.stringify(body),
      }),
    onSuccess: () => invalidate(queryClient, REGISTER_KEYS),
    onError: () => invalidate(queryClient, REGISTER),
  });
}

/** The fields of a proposal as the form names them, for a refusal of the request itself (400). */
const FIELD_WORDS: Readonly<Record<string, string>> = {
  name: 'Statistic',
  asOf: 'As of',
  expiresAt: 'Expires',
  reason: 'Reason',
};

/**
 * The sentence for a refused write. A stale row version says that somebody moved the statistic
 * first and that the register was read again; anything else is worded as on every workflow page.
 */
export function describeStatisticError(error: unknown): string {
  if (error instanceof ApiError && error.status === 412)
    return 'Someone changed this statistic first, so nothing was done. The page now shows it as it stands.';
  return describeActionError(error, (path) => FIELD_WORDS[path.split('.')[0] ?? ''] ?? null);
}
