import { queryOptions } from '@tanstack/react-query';
import { investmentValueCreation, valueCreation } from '@pb/contracts';
import { api } from '../../api/client.js';
import { retryUnlessUnavailable } from '../../lib/unavailable.js';

/*
 * The value creation reads (docs/04 M13 and M20). Each sends a fixed path with no parameters, so
 * scripts/preview-plan.mjs records exactly these keys; the tabs filter, roll up, sort and open
 * detail in the page over the one answer.
 */

export const VALUE_CREATION_PATH = '/api/v1/analytics/value-creation';

/**
 * Value creation by position, the roll-up of our gain by driver and the entry metric cohorts.
 * The key sits under 'analytics-summary', so every write that refreshes the analytics summary (a
 * Locked valuation, promoted quarterly figures, a closed deal: the key lists in app/mutations.ts)
 * refreshes this read with it.
 */
export const valueCreationQuery = queryOptions({
  queryKey: ['analytics-summary', 'value-creation'],
  queryFn: () => api(VALUE_CREATION_PATH, valueCreation),
  retry: retryUnlessUnavailable,
});

/**
 * One position's bridge, entry against current metrics and indexed series. The API audits every
 * open (SEC-11.1), so the answer stays fresh for a minute and a tab switch reads the cache. The
 * key sits under the position's 'investment-performance' key, so the writes that refresh its
 * performance refresh this read too.
 */
export function investmentValueCreationQuery(id: string) {
  return queryOptions({
    queryKey: ['investment-performance', id, 'value-creation'],
    queryFn: () =>
      api(`/api/v1/investments/${encodeURIComponent(id)}/value-creation`, investmentValueCreation),
    retry: false,
    staleTime: 60_000,
  });
}
