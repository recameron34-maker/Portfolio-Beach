import type { RouteDefinition } from './route.js';
import { API_PREFIX } from './route.js';
import * as st from './statistics.js';

/**
 * The routes of the approved statistics register (docs/18 section 21, decision 0031 D26).
 * Investor relations, approvers, operations and the auditor list it, and anyone else gets 404;
 * investor relations propose a statistic of the register, whose value the server computes; an
 * approver approves or withdraws one, each command narrowed by the state machine. Refusals map
 * as on the control routes: 403 role, 409 transition or a live statistic of the same name and
 * date, 422 precondition, 412 a stale If-Match, 404 a statistic the caller does not read.
 */
export const STATISTIC_ROUTES: readonly RouteDefinition[] = [
  {
    method: 'GET',
    path: `${API_PREFIX}/approved-statistics`,
    summary:
      'The approved statistics register, the newest as-of date first: each value, its dates and state, and who proposed, approved or withdrew it (investor relations, approvers, operations and the auditor; anyone else gets 404)',
    tags: ['reporting'],
    roles: [],
    auth: true,
    response: st.statisticRegister,
  },
  {
    method: 'POST',
    path: `${API_PREFIX}/approved-statistics`,
    summary:
      "Propose a statistic of the register as of a quarter end, with an expiry, in the proposer's own name; the server computes its value (investor relations; another person approves it)",
    tags: ['reporting'],
    roles: ['investor_relations'],
    auth: true,
    body: st.statisticProposalBody,
    response: st.approvedStatistic,
    responseStatus: 201,
    idempotent: true,
  },
  {
    method: 'POST',
    path: `${API_PREFIX}/approved-statistics/{id}/commands`,
    summary:
      'Move a statistic through docs/18 section 21: approve a Proposed one (never its proposer, and only while its expiry has not passed), withdraw a Proposed or Approved one with a reason',
    tags: ['reporting'],
    roles: ['approver'],
    auth: true,
    body: st.statisticCommandBody,
    response: st.approvedStatistic,
    idempotent: true,
    ifMatch: 'statistic',
  },
];
