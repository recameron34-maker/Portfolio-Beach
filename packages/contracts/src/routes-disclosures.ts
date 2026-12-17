import * as d from './disclosures.js';
import type { RouteDefinition } from './route.js';
import { API_PREFIX } from './route.js';

/**
 * The routes of the disclosure library (docs/18 section 20, decision 0031 D25). Every signed-in
 * role lists the published wording, and investor relations and approvers the Drafts too;
 * investor relations write a Draft; an approver approves or retires a version, each command
 * narrowed by the state machine. Refusals map as on the control routes: 403 role, 409
 * transition, 422 precondition, 412 a stale If-Match. A command by anyone but an approver is 403
 * whatever the id, and 404 is for an id that names no version (an approver reads every version).
 */
export const DISCLOSURE_ROUTES: readonly RouteDefinition[] = [
  {
    method: 'GET',
    path: `${API_PREFIX}/disclosures`,
    summary:
      'The disclosure library: each code with its versions, their state, dates, scope and who wrote and approved them (a Draft only to investor relations and approvers)',
    tags: ['reporting'],
    roles: [],
    auth: true,
    response: d.disclosureLibrary,
  },
  {
    method: 'POST',
    path: `${API_PREFIX}/disclosures`,
    summary:
      "Write a Draft of a code the library holds, with the next version number of its code, in the writer's own name (investor relations; another person approves it)",
    tags: ['reporting'],
    roles: ['investor_relations'],
    auth: true,
    body: d.disclosureDraftBody,
    response: d.disclosureVersion,
    responseStatus: 201,
    idempotent: true,
  },
  {
    method: 'POST',
    path: `${API_PREFIX}/disclosures/{id}/commands`,
    summary:
      'Move a version through docs/18 section 20: approve a Draft (never its author, and only when no other version of its code is in effect on one of its days), retire an Approved version with an end date on or after its first day',
    tags: ['reporting'],
    roles: ['approver'],
    auth: true,
    body: d.disclosureCommandBody,
    response: d.disclosureVersion,
    idempotent: true,
    ifMatch: 'disclosure',
  },
];
