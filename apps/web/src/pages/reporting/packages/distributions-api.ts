import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { UseMutationResult } from '@tanstack/react-query';
import { reportPackageDistribution } from '@pb/contracts';
import type { ReportDistributionBody, ReportPackageDistribution } from '@pb/contracts';
import { api } from '../../../api/client.js';
import { describeActionError, invalidate } from '../../../app/mutations.js';

/*
 * The write of the distribution log (docs/18 section 18, decision 0031 D27), beside the package
 * page that lists it. It is idempotent: the client names each request with a key, so a record
 * sent twice is kept once.
 */

export interface DistributionVariables {
  /** The package. */
  id: string;
  body: ReportDistributionBody;
}

/**
 * POST /report-packages/{id}/distributions: a person's record that a kept file of a Released
 * package was sent (operations, or investor relations entitled to its client). The package is
 * read again either way: after a record it lists it among the others in the order they were
 * sent, and after a refusal it shows where the package stands.
 */
export function useRecordDistribution(): UseMutationResult<
  ReportPackageDistribution,
  Error,
  DistributionVariables
> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: DistributionVariables) =>
      api(
        `/api/v1/report-packages/${encodeURIComponent(id)}/distributions`,
        reportPackageDistribution,
        { method: 'POST', body: JSON.stringify(body) },
      ),
    onSuccess: (_record, { id }) => invalidate(queryClient, [['report-package', id], ['audit']]),
    onError: (_error, { id }) => invalidate(queryClient, [['report-package', id]]),
  });
}

/** The fields of a record as the form names them, for a refusal of the request itself (400). */
const FIELD_WORDS: Readonly<Record<string, string>> = {
  code: 'File',
  vehicle: 'File',
  recipient: 'Sent to',
  sentOn: 'Sent on',
  note: 'Note',
};

/** The sentence for a refused record, worded as on every workflow page. */
export function describeDistributionError(error: unknown): string {
  return describeActionError(error, (path) => FIELD_WORDS[path.split('.')[0] ?? ''] ?? null);
}
