import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import type { UseMutationResult } from '@tanstack/react-query';
import { weeklyIssueDetail, weeklyIssueList } from '@pb/contracts';
import type { WeeklyIssueBody, WeeklyIssueDetail } from '@pb/contracts';
import { api } from '../../api/client.js';
import { invalidate, post } from '../../app/mutations.js';
import { retryUnlessUnavailable } from '../../lib/unavailable.js';

/** The issued weekly reports (docs/04 M12, decision 0031 D29): the reads and the one write. */
const BASE = '/api/v1/reports/weekly/issues';

/** GET /reports/weekly/issues: the issues the caller reads whole, newest first. */
export const weeklyIssuesQuery = queryOptions({
  queryKey: ['weekly-issues'],
  queryFn: () => api(BASE, weeklyIssueList),
});

/** GET /reports/weekly/issues/{id}: one issue as it was issued; 404 for one the caller reads in part. */
export function weeklyIssueQuery(id: string) {
  return queryOptions({
    queryKey: ['weekly-issue', id],
    queryFn: () => api(`${BASE}/${encodeURIComponent(id)}`, weeklyIssueDetail),
    retry: retryUnlessUnavailable,
  });
}

/** POST /reports/weekly/issues: issue the report of a date as its issuer reads it (operations). */
export function useIssueWeeklyReport(): UseMutationResult<
  WeeklyIssueDetail,
  Error,
  WeeklyIssueBody
> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: WeeklyIssueBody) => post(BASE, weeklyIssueDetail, body),
    onSuccess: (detail) => {
      // The issue's page opens on the answer instead of a second read.
      queryClient.setQueryData(['weekly-issue', detail.id], detail);
      invalidate(queryClient, [['weekly-issues'], ['audit']]);
    },
    onError: () => invalidate(queryClient, [['weekly-issues']]),
  });
}

/** "3 of the 5 positions on record", or "all 5 positions on record" when nothing is left out. */
export function positionsSentence(issue: {
  positionsHeld: number;
  positionsOnRecord: number;
}): string {
  return issue.positionsHeld === issue.positionsOnRecord
    ? `all ${issue.positionsOnRecord} positions on record`
    : `${issue.positionsHeld} of the ${issue.positionsOnRecord} positions on record`;
}
