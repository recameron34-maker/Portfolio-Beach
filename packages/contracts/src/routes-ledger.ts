import { cashFlowListQuery, cashFlowPage } from './ledger.js';
import type { RouteDefinition } from './route.js';
import { API_PREFIX } from './route.js';

/** One ledger, sales, companies across vehicles, capital left and limits (decision 0041, D27). */
export const LEDGER_ROUTES: readonly RouteDefinition[] = [
  {
    method: 'GET',
    path: `${API_PREFIX}/cash-flows`,
    summary:
      'Every payment on record, newest first, with where it came from and the notice it settled; the totals of what is asked for by type, beside what the investments, the vehicles and Home show as paid in and received (M16)',
    tags: ['capital'],
    roles: [],
    auth: true,
    query: cashFlowListQuery,
    response: cashFlowPage,
  },
];
