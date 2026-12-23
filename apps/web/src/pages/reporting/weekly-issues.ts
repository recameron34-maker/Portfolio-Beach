import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import type { UseMutationResult } from '@tanstack/react-query';
import { UTC } from '@pb/calc';
import { weeklyIssueDetail, weeklyIssueList } from '@pb/contracts';
import type { WeeklyIssueBody, WeeklyIssueDetail, WeeklyIssueSummary } from '@pb/contracts';
import { api } from '../../api/client.js';
import { invalidate, post } from '../../app/mutations.js';
import { retryUnlessUnavailable } from '../../lib/unavailable.js';
import { formatDate, formatDateTime } from '../../lib/format.js';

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

/** An issue goes by the time it was issued, in UTC for everybody: its files are named and print it so. */
export const issueTime = ({ issuedAt }: Pick<WeeklyIssueSummary, 'issuedAt'>): string =>
  formatDateTime(issuedAt, UTC);

/**
 * What an issue tells its reader of the positions it holds: how many it holds, and of how many
 * they can read on its as-of date, counted for them when they read it. Nothing says how many are
 * on record, so no reader learns of a position a wall keeps from them (decision 0031, D29 as
 * amended; SEC-5.3). The words below are the product's and the preview's alike.
 */
interface Counted {
  positionsHeld: number;
  positionsReadable: number;
}

/**
 * What an issue covers, worded once for the sentence of its page and for the line under its
 * footnotes. Not "the positions its issuer was entitled to see on the as-of date": a position
 * recorded after the issue with an earlier entry date makes that untrue (decision 0031, D29 as
 * amended, The words).
 */
export const ISSUE_COVERS = 'the positions its issuer could read when it was issued';

/** "all 15 positions you can read", "15 of the 16 positions you can read", "no positions". */
export function positionsWords({
  positionsHeld: held,
  positionsReadable: readable,
}: Counted): string {
  if (readable === 0) return 'no positions';
  if (held === readable)
    return readable === 1
      ? 'the one position you can read'
      : `all ${readable} positions you can read`;
  if (readable === 1) return 'not the one position you can read';
  if (held === 0) return `none of the ${readable} positions you can read`;
  return `${held} of the ${readable} positions you can read`;
}

/** The list's cell: "All 15 you can read", "15 of the 16 you can read", "None". */
export function positionsCell({
  positionsHeld: held,
  positionsReadable: readable,
}: Counted): string {
  if (readable === 0) return 'None';
  if (held === readable)
    return readable === 1 ? 'The one you can read' : `All ${readable} you can read`;
  if (readable === 1) return 'Not the one you can read';
  if (held === 0) return `None of the ${readable} you can read`;
  return `${held} of the ${readable} you can read`;
}

/**
 * What an issue holds of its reader's positions, as the start of a sentence: "It holds all 15
 * positions you can read". An issue that holds none of the one position its reader can read
 * says so in its own words: "It does not hold the one position you can read".
 */
function holdsWords(issue: Counted): string {
  return issue.positionsHeld === 0 && issue.positionsReadable === 1
    ? 'It does not hold the one position you can read'
    : `It holds ${positionsWords(issue)}`;
}

/** The sentence that confirms an issue: "It holds all 15 positions you can read." */
export function heldSentence(issue: Counted): string {
  return `${holdsWords(issue)}.`;
}

/**
 * The sentence of an issue's page: "It holds all 15 positions you can read as of Jun 30, 2025."
 * When it holds fewer than its reader can read, it says why: an issue holds what its issuer could
 * read, which a reader inside a wall the issuer was outside of can read more of.
 */
export function positionsSentence(issue: Counted & { asOf: string }): string {
  const holds = `${holdsWords(issue)} as of ${formatDate(issue.asOf)}.`;
  return issue.positionsHeld < issue.positionsReadable
    ? `${holds} An issue holds ${ISSUE_COVERS}.`
    : holds;
}
