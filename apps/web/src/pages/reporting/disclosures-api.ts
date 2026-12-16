import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import type { QueryKey, UseMutationResult } from '@tanstack/react-query';
import { disclosureLibrary, disclosureVersion, rowVersionEtag } from '@pb/contracts';
import type { DisclosureCommandBody, DisclosureDraftBody, DisclosureVersion } from '@pb/contracts';
import { api, ApiError } from '../../api/client.js';
import { describeActionError, invalidate } from '../../app/mutations.js';
import { retryUnlessUnavailable } from '../../lib/unavailable.js';

/*
 * The reads and writes of the disclosure library (docs/18 section 20, decision 0031), beside the
 * page that shows them (the pattern of packages/api.ts). Both writes are idempotent (the client
 * names each with a key); a command carries the row version the person was shown as If-Match, so
 * a version somebody moved meanwhile is refused instead of being moved twice.
 */

const BASE = '/api/v1/disclosures';

/** Every code with the versions the reader reads, newest first (a Draft only to investor relations and approvers). */
export function disclosureLibraryQuery() {
  return queryOptions({
    queryKey: ['disclosures'],
    queryFn: () => api(BASE, disclosureLibrary),
    retry: retryUnlessUnavailable,
  });
}

const LIBRARY: QueryKey[] = [['disclosures']];

/** The reads a library write changes: the library, and the audit trail every write adds to. */
const LIBRARY_KEYS: QueryKey[] = [...LIBRARY, ['audit']];

/** POST /disclosures: a new version of a code, as a Draft (investor relations). */
export function useWriteDisclosure(): UseMutationResult<
  DisclosureVersion,
  Error,
  DisclosureDraftBody
> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: DisclosureDraftBody) =>
      api(BASE, disclosureVersion, { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: () => invalidate(queryClient, LIBRARY_KEYS),
    // What refuses a write is most often what somebody else wrote meanwhile: read it again.
    onError: () => invalidate(queryClient, LIBRARY),
  });
}

export interface DisclosureCommandVariables {
  id: string;
  /** The row version of the version as the person was shown it. */
  rowVersion: number;
  body: DisclosureCommandBody;
}

/** POST /disclosures/{id}/commands: approve or retire (an approver), the row version shown as If-Match. */
export function useDisclosureCommand(): UseMutationResult<
  DisclosureVersion,
  Error,
  DisclosureCommandVariables
> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, rowVersion, body }: DisclosureCommandVariables) =>
      api(`${BASE}/${encodeURIComponent(id)}/commands`, disclosureVersion, {
        method: 'POST',
        headers: { 'if-match': rowVersionEtag(rowVersion) },
        body: JSON.stringify(body),
      }),
    onSuccess: () => invalidate(queryClient, LIBRARY_KEYS),
    onError: () => invalidate(queryClient, LIBRARY),
  });
}

/** The fields of a write as the form names them, for a refusal of the request itself (400). */
const FIELD_WORDS: Readonly<Record<string, string>> = {
  code: 'Code',
  text: 'Wording',
  effectiveFrom: 'In effect from',
  effectiveTo: 'Last day in effect',
  appliesTo: 'May be cited for',
};

/**
 * The sentence for a refused write. A stale row version says that somebody moved the version
 * first and that the library was read again; anything else is worded as on every workflow page.
 */
export function describeDisclosureError(error: unknown): string {
  if (error instanceof ApiError && error.status === 412)
    return 'Someone changed this version first, so nothing was done. The page now shows it as it stands.';
  return describeActionError(error, (path) => FIELD_WORDS[path.split('.')[0] ?? ''] ?? null);
}
